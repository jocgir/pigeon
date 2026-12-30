// Taking part together: a couple (two partners of the Potluck group) can be one participant of an exchange, giving
// one gift and receiving one, with the usual budget. A participant (one slot of the draw) has one or more members
// (people_members); there is no « couple » flag: one code path for everyone, solo or not.
//
// Joining merges two participants into one: the members, the lists (each idea marked for the member it came from),
// the personal exclusions (the union of both), the reservations. Splitting gives a member their own participant
// again, with the ideas marked for them. Either is only possible before the draw, or, for a draw made elsewhere,
// before either of them declared whom they drew (and, splitting, before anyone declared them).
// The couple does it themselves from their space (POST /me/together, /me/split), or the organizer from the list.
// The same call links a participant to the members they are (a couple imported as one entry from a draw made
// elsewhere, then linked to the group): that changes nothing to the draw, so it is possible at any time.
import type { DrawMap } from '../shared/draw.ts';
import type { TokenResponse } from '../shared/api.ts';
import { now, rid, fail, json } from './util.ts';
import { meByToken, peopleOf, personOf, drawMap, namesOf, nameOf } from './access.ts';
import { isManual, refreshComplete } from './draw.ts';
import { plAccount, plMembers, plTies } from './potluck.ts';
import { joinGifts } from './gifts.ts';
import type { LangChoice } from 'descaps-common/i18n';
import type { Env, GroupRow, Slot } from './types.ts';

/** Links a participant to a member of the Potluck group. */
export const memberStmt = (env: Env, personId: string, memberId: string, name: string): D1PreparedStatement =>
  env.DB.prepare('INSERT INTO people_members (person_id, member_id, name) VALUES (?,?,?)').bind(personId, memberId, name);

/** An active member of the exchange's Potluck group, with their partner, or 400. */
export async function groupMember(env: Env, g: GroupRow, id: string): Promise<{ id: string; name: string; partner: string | null }> {
  const m =
    g.pl_group && env.PL
      ? await env.PL.prepare(
          'SELECT id, name, (SELECT partner_id FROM partners WHERE member_id=members.id) partner FROM members WHERE id=? AND group_id=? AND active=1',
        )
          .bind(id, g.pl_group)
          .first<{ id: string; name: string; partner: string | null }>()
      : null;
  return m || fail(400, 'person.chooseMember');
}

/** Too late to change who these participants are with: the draw is made; or, for a draw made elsewhere, one of them
 *  declared whom they drew, or someone declared them (joining: both of them, since only one can stay declared). */
export function tooLate(g: GroupRow, map: DrawMap, ids: string[], joining: boolean): boolean {
  if (!isManual(g)) return !!g.drawn;
  const received = new Set(Object.values(map));
  return ids.some(id => id in map) || ids.filter(id => received.has(id)).length > (joining ? 1 : 0);
}

/** The participant a solo participant could take part with: the one their partner is alone in, both taking part. */
export function partnerSlot(p: Slot, people: Slot[], partner: string | null | undefined): Slot | null {
  if (!partner || p.members.length !== 1 || !p.active) return null;
  return people.find(x => x.id !== p.id && x.active && x.members.length === 1 && x.members[0].id === partner) || null;
}

/** The participant `p`'s partner (in Potluck) is in, alone and taking part: joined already, or only invited. */
export async function partnerOf(env: Env, g: GroupRow, p: Slot, people?: Slot[]): Promise<Slot | null> {
  if (!g.pl_group || p.members.length !== 1) return null;
  const partner = (await plTies(env, [p.members[0].id])).partner[p.members[0].id];
  return partnerSlot(p, people || (await peopleOf(env, g.id)), partner);
}
/** « We take part as a couple » is offered to `p`: their partner's name, or null (none, or too late). */
export async function offerName(env: Env, g: GroupRow, p: Slot, lang: LangChoice, people?: Slot[]): Promise<string | null> {
  const other = await partnerOf(env, g, p, people);
  return other && !tooLate(g, await drawMap(env, g), [p.id, other.id], true) ? nameOf(lang, other) : null;
}
/** The partner's participant `p` can take part with now, or the refusal. */
async function offerOrFail(env: Env, g: GroupRow, p: Slot): Promise<Slot> {
  const other = (await partnerOf(env, g, p)) || fail(409, 'joint.noPartner');
  if (tooLate(g, await drawMap(env, g), [p.id, other.id], true)) fail(409, 'joint.tooLate', { name: namesOf(p) });
  return other;
}
/** Getting in (an invitation, the sign-up link): `enter` claims participant `p`; with `together`, they take part as a
 *  couple with their partner right away. Checked before `enter`, so a refusal leaves the invitation unused.
 *  Returns the personal link of the participant they are now. */
export async function enterAs(env: Env, g: GroupRow, p: Slot, together: boolean, enter: () => Promise<void>): Promise<string> {
  const other = together ? await offerOrFail(env, g, p) : null;
  await enter();
  return tokenOf(env, other ? await addMember(env, g, await personOf(env, g, p.id), other.members[0].id) : p.id);
}

/**
 * Puts a member of the group in participant `p`, and returns the participant they are now in:
 * - `p` has no member yet (imported as one entry, or added by name): the member is linked to it;
 * - otherwise the member must be the partner of `p`'s only member: if the partner takes part on their own, both
 *   participants become one (the organizer's, if either is, stays: its links do); else the partner joins `p`.
 */
export async function addMember(env: Env, g: GroupRow, p: Slot, memberId: string): Promise<string> {
  if (!g.pl_group) fail(409, 'joint.groupOnly');
  const m = await groupMember(env, g, memberId);
  if (p.members.some(x => x.id === m.id)) fail(409, 'person.alreadyIn', { name: m.name });
  if (p.members.length && (p.members.length > 1 || m.partner !== p.members[0].id))
    fail(400, 'joint.notPartners', { names: [...namesOf(p), m.name] });
  const people = await peopleOf(env, g.id);
  const other = people.find(x => x.members.some(y => y.id === m.id));
  if (other && other.members.length > 1) fail(400, 'joint.notPartners', { names: [...namesOf(p), m.name] });
  if (other && (!other.active || !p.active)) fail(409, 'joint.notPlaying', { name: namesOf(other.active ? p : other) });
  // Two participants becoming one changes the draw: only while it can. Linking someone who is not taking part on
  // their own changes nothing to it (a couple imported as one entry, which may already have declared).
  if (other && tooLate(g, await drawMap(env, g), [p.id, other.id], true)) fail(409, 'joint.tooLate', { name: namesOf(p) });
  if (!other) {
    await memberStmt(env, p.id, m.id, m.name).run();
    return p.id;
  }
  const [keep, gone] = other.is_admin && !p.is_admin ? [other, p] : [p, other];
  await merge(env, g, keep, gone);
  if (isManual(g)) await refreshComplete(env, g);
  return keep.id;
}
/** `gone` joins `keep`: its members, ideas, exclusions, reservations, and its declaration as a receiver if any. */
async function merge(env: Env, g: GroupRow, keep: Slot, gone: Slot): Promise<void> {
  await joinGifts(env, g, keep, gone);
  const DB = env.DB;
  const last =
    (await DB.prepare('SELECT COALESCE(MAX(pos),-1)+1 n FROM wishes WHERE person=?').bind(keep.id).first<{ n: number }>())?.n || 0;
  await DB.batch([
    // The members, in order: keep's first. Each list's ideas are marked for the member whose list it was.
    DB.prepare(
      'INSERT INTO people_members (person_id, member_id, name) SELECT ?, member_id, name FROM people_members WHERE person_id=? ORDER BY rowid',
    ).bind(keep.id, gone.id),
    DB.prepare('DELETE FROM people_members WHERE person_id=?').bind(gone.id),
    DB.prepare('UPDATE wishes SET for_member=? WHERE person=? AND for_member IS NULL').bind(keep.members[0]?.id ?? null, keep.id),
    DB.prepare('UPDATE wishes SET person=?, for_member=COALESCE(for_member, ?), pos=pos+? WHERE person=?').bind(
      keep.id,
      gone.members[0]?.id ?? null,
      last,
      gone.id,
    ),
    DB.prepare('UPDATE wishes SET reserved_by=? WHERE reserved_by=?').bind(keep.id, gone.id),
    DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person=? AND reserved_by=?').bind(keep.id, keep.id),
    // Personal exclusions: the union of both, both ways; never oneself.
    DB.prepare('INSERT OR IGNORE INTO avoid (person, other) SELECT ?, other FROM avoid WHERE person=?').bind(keep.id, gone.id),
    DB.prepare('INSERT OR IGNORE INTO avoid (person, other) SELECT person, ? FROM avoid WHERE other=?').bind(keep.id, gone.id),
    DB.prepare('DELETE FROM avoid WHERE person=? OR other=? OR (person=? AND other=?)').bind(gone.id, gone.id, keep.id, keep.id),
    // A draw made elsewhere: whoever declared one of them now has the couple (tooLate allows one declaration only).
    DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND receiver=?').bind(keep.id, g.id, g.edition, gone.id),
    DB.prepare('UPDATE messages SET receiver=? WHERE group_id=? AND edition=? AND receiver=?').bind(keep.id, g.id, g.edition, gone.id),
    DB.prepare('UPDATE people SET spouse=NULL WHERE spouse=?').bind(gone.id),
    DB.prepare('DELETE FROM people WHERE id=?').bind(gone.id),
    // The links of both lead to the couple: an invitation not used yet opens it (claiming keeps its personal link).
    DB.prepare(
      'UPDATE people SET token=COALESCE(token, ?), invite=COALESCE(invite, ?), joined=COALESCE(joined, ?), is_admin=MAX(is_admin, ?) WHERE id=?',
    ).bind(gone.token, gone.invite, gone.joined, gone.is_admin, keep.id),
  ]);
}

/** Member `memberId` takes part on their own again, with the ideas marked for them. Returns their new participant.
 *  Both get a new personal link: the one the couple shared would open the other's space. */
export async function splitOff(env: Env, g: GroupRow, p: Slot, memberId: string): Promise<string> {
  if (p.members.length < 2) fail(409, 'joint.single', { name: namesOf(p) });
  const m = p.members.find(x => x.id === memberId) || fail(404, 'person.notFound');
  if (tooLate(g, await drawMap(env, g), [p.id], false)) fail(409, 'joint.tooLate', { name: namesOf(p) });
  const id = rid(9),
    DB = env.DB;
  await DB.batch([
    DB.prepare('INSERT INTO people (id,group_id,name,token,active,is_admin,joined,pos) VALUES (?,?,?,?,1,0,?,?)').bind(
      id,
      g.id,
      m.name,
      rid(),
      p.joined || now(),
      p.pos,
    ),
    DB.prepare('DELETE FROM people_members WHERE person_id=? AND member_id=?').bind(p.id, m.id),
    memberStmt(env, id, m.id, m.name),
    DB.prepare('UPDATE wishes SET person=?, for_member=NULL WHERE person=? AND for_member=?').bind(id, p.id, m.id),
    // Alone again: the marks of the other's ideas say nothing more.
    ...(p.members.length === 2 ? [DB.prepare('UPDATE wishes SET for_member=NULL WHERE person=?').bind(p.id)] : []),
    // The personal exclusions of the couple stay with both, both ways.
    DB.prepare('INSERT OR IGNORE INTO avoid (person, other) SELECT ?, other FROM avoid WHERE person=?').bind(id, p.id),
    DB.prepare('INSERT OR IGNORE INTO avoid (person, other) SELECT person, ? FROM avoid WHERE other=?').bind(id, p.id),
    DB.prepare('UPDATE people SET token=? WHERE id=?').bind(rid(), p.id),
  ]);
  if (isManual(g)) await refreshComplete(env, g);
  return id;
}

/** A participant's personal link, after a change. */
export const tokenOf = async (env: Env, id: string): Promise<string> =>
  (await env.DB.prepare('SELECT token FROM people WHERE id=?').bind(id).first<{ token: string | null }>())?.token ||
  fail(404, 'access.meUnknown');

/** POST /me/together: « We take part as a couple »: my partner, taking part on their own, joins me (or I join them).
 *  The answer is my personal link from now on. */
export async function together(env: Env, req: Request): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  const other = await offerOrFail(env, g, p);
  return json({ token: await tokenOf(env, await addMember(env, g, p, other.members[0].id)) } satisfies TokenResponse);
}
/** POST /me/split: « Take part separately ». Whoever asks (known by their account) gets their own participant; without
 *  an account, the last member who joined does. The answer is the asker's new personal link. */
export async function split(env: Env, req: Request): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  const acc = await plAccount(env, req);
  const mine = new Set(acc ? (await plMembers(env, acc)).map(m => m.id) : []);
  const leaving = p.members.find(m => mine.has(m.id)) || p.members[p.members.length - 1];
  const id = await splitOff(env, g, p, leaving?.id ?? '');
  return json({ token: await tokenOf(env, mine.has(leaving.id) ? id : p.id) } satisfies TokenResponse);
}
