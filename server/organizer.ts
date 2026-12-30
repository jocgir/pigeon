// The organizer's side of an exchange: creating it, its settings and its participants.
// (The D1 table of exchanges is called `groups`: a Potluck group is something else, see groups.ts.)
import { cleanRule } from '../shared/budget.ts';
import type { AdminView, CreateExchangeResponse, Opts } from '../shared/api.ts';
import { t } from './i18n.ts';
import { now, rid, json, fail, clip, parseOpts, throttle } from './util.ts';
import { groupByAdmin, peopleOf, personOf, nextPos, publicGroup, nameOf } from './access.ts';
import { insertIntoDraw, removeFromDraw, isManual, declaredCount, leaveDeclared, refreshComplete, type Note } from './draw.ts';
import { lastSeenOf, plTies, memberImages, requestLang } from './potluck.ts';
import { groupMember, memberStmt, partnerSlot, addMember, splitOff } from './joint.ts';
import { freeForDeletion, freeForLeaving, hasGifts, shownSql } from './gifts.ts';
import type { Env, GroupRow, CreateExchangeBody, ExchangeBody, PersonBody, MemberBody, DeleteExchangeBody } from './types.ts';

export async function adminView(env: Env, req: Request, g: GroupRow): Promise<AdminView> {
  const lang = await requestLang(env, req);
  const people = await peopleOf(env, g.id);
  const memberIds = people.flatMap(p => p.members.map(m => m.id));
  const counts = await env.DB.prepare(
    `SELECT person, COUNT(*) n FROM wishes w WHERE person IN (SELECT id FROM people WHERE group_id=?) AND ${shownSql(await hasGifts(env))} GROUP BY person`,
  )
    .bind(g.id)
    .all<{ person: string; n: number }>();
  const wc = Object.fromEntries(counts.results.map(c => [c.person, c.n]));
  // The organizer only sees how many personal exclusions there are, never who excludes whom.
  const av = await env.DB.prepare(
    'SELECT COUNT(*) n FROM avoid a JOIN people p ON p.id=a.person JOIN people o ON o.id=a.other WHERE p.group_id=? AND p.active=1 AND o.active=1',
  )
    .bind(g.id)
    .first<{ n: number }>();
  // Draw made elsewhere: who declared, never whom they drew.
  const manual = isManual(g);
  const givers = manual
    ? new Set(
        (
          await env.DB.prepare('SELECT giver FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition).all<{ giver: string }>()
        ).results.map(r => r.giver),
      )
    : null;
  // Exchange of a group: someone is added from the group's members who are not in it yet.
  const inExchange = new Set(memberIds);
  const candidates =
    g.pl_group && env.PL
      ? (
          await env.PL.prepare('SELECT id, name FROM members WHERE group_id=? AND active=1 AND in_memory=0 ORDER BY name')
            .bind(g.pl_group)
            .all<{ id: string; name: string }>()
            .catch(() => ({ results: [] as { id: string; name: string }[] }))
        ).results.filter(m => !inExchange.has(m.id))
      : undefined;
  // Last login: the latest of Pigeon and Potluck (both apps note it on the member).
  const pl = g.pl_group ? await lastSeenOf(env, memberIds) : {};
  // Couples and families: Potluck's, read now. Nothing is copied into the exchange.
  const ties = g.pl_group ? await plTies(env, memberIds) : null;
  const names = new Map(people.flatMap(p => p.members.map(m => [m.id, m.name] as const)));
  const families =
    g.pl_group && env.PL
      ? (
          await env.PL.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name')
            .bind(g.pl_group)
            .all<{ id: string; name: string }>()
            .catch(() => ({ results: [] as { id: string; name: string }[] }))
        ).results
      : undefined;
  const plNames =
    ties && env.PL
      ? new Map(
          (
            await env.PL.prepare('SELECT id, name FROM members WHERE group_id=?').bind(g.pl_group).all<{ id: string; name: string }>()
          ).results.map(m => [m.id, m.name]),
        )
      : new Map<string, string>();
  // Exchange of a group: each person's image, their account's (« My account »), when they have one.
  const images = await memberImages(env, g.pl_group);
  const latest = (a: string | null, b?: string | null) => (!a ? b || null : !b ? a : Date.parse(a) > Date.parse(b) ? a : b);
  const nameOfMember = (id: string) => names.get(id) || plNames.get(id) || null;
  return {
    ...(candidates ? { candidates } : {}),
    ...(families ? { families } : {}),
    group: { ...publicGroup(g), join_code: g.join_code, avoidCount: av?.n || 0, declared: manual ? await declaredCount(env, g) : 0 },
    people: people.map(p => {
      const ids = new Set(p.members.map(m => m.id));
      // The partner outside this participant (a couple taking part together has none), and whether they can join it.
      const partner = ties ? p.members.map(m => ties.partner[m.id]).find(x => x && !ids.has(x)) : undefined;
      const theirs = partner ? people.find(x => x.members.some(m => m.id === partner)) : undefined;
      const together = partner && p.active && p.members.length === 1 && (!theirs || (!g.drawn && partnerSlot(p, people, partner)));
      return {
        id: p.id,
        name: nameOf(lang, p),
        members: p.members.map(m => ({ id: m.id, name: m.name, image: images[m.id] || null })),
        spouse: p.spouse,
        excl: p.excl,
        active: !!p.active,
        is_admin: !!p.is_admin,
        invite: p.invite,
        joined: p.joined,
        seen: p.members.reduce((s, m) => latest(s, pl[m.id]), p.seen),
        wishes: wc[p.id] || 0,
        image: (p.members[0] && images[p.members[0].id]) || null,
        token: p.is_admin ? (p.token ?? undefined) : undefined,
        ...(givers ? { declared: givers.has(p.id) } : {}),
        ...(ties
          ? {
              spouse: null,
              excl: null,
              partner: partner ? nameOfMember(partner) : null,
              families: [...new Set(p.members.flatMap(m => ties.families[m.id] || []))],
              ...(together && partner ? { together: { member: partner, name: nameOfMember(partner) || '?' } } : {}),
            }
          : {}),
      };
    }),
  };
}
/** The organizer's view read again after a change, with the note about the draw if there is one, in the request's language. */
export const refreshed = async (env: Env, req: Request, note: Note | null = null): Promise<Response> =>
  json({
    ...(await adminView(env, req, await groupByAdmin(env, req))),
    note: note ? t(await requestLang(env, req), note.key, note.params) : null,
  });

export async function createExchange(env: Env, req: Request, body: CreateExchangeBody): Promise<Response> {
  const name = clip(body.name, 80) || fail(400, 'exchange.nameRequired');
  const org = clip(body.organizer, 60) || fail(400, 'person.yourNameRequired');
  // No credential is needed to create one, and each writes up to 200 people: at most 10 an hour from one address.
  await throttle(env, 'create-exchange:' + (req.headers.get('cf-connecting-ip') || 'local'), 10, 3600000, 'exchange.tooMany');
  const g = { id: rid(9), admin: rid(), join_code: rid(9) };
  const opts: Opts = {
    noSpouse: true,
    noMutual: !!body.noMutual,
    noRepeat: true,
    hideLists: false,
    openJoin: true,
    selfExcl: true,
    ...cleanRule(body),
  };
  const stmts = [
    env.DB.prepare('INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created) VALUES (?,?,?,?,?,?,?,?,?)').bind(
      g.id,
      g.admin,
      g.join_code,
      name,
      clip(body.date, 10),
      clip(body.budget, 30),
      clip(body.message, 500),
      JSON.stringify(opts),
      now(),
    ),
  ];
  const meToken = rid();
  const plays = body.plays !== false;
  stmts.push(
    env.DB.prepare('INSERT INTO people (id,group_id,name,token,is_admin,active,joined,pos) VALUES (?,?,?,?,1,?,?,0)').bind(
      rid(9),
      g.id,
      org,
      meToken,
      plays ? 1 : 0,
      now(),
    ),
  );
  const list = Array.isArray(body.people) ? body.people : [];
  const names = [...new Set(list.map(x => clip(x, 60)).filter((x): x is string => !!x))].slice(0, 200);
  names.forEach((n, i) =>
    stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)').bind(rid(9), g.id, n, rid(12), i + 1)),
  );
  await env.DB.batch(stmts);
  return json({ admin: g.admin, me: meToken, id: g.id, name } satisfies CreateExchangeResponse);
}
export async function getAdmin(env: Env, req: Request): Promise<Response> {
  return refreshed(env, req);
}
export async function updateExchange(env: Env, req: Request, b: ExchangeBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const before = parseOpts(g);
  const asked = (b.opts && typeof b.opts === 'object' ? b.opts : {}) as Record<string, unknown>;
  const opts: Opts = { ...before, ...asked };
  if ('reserveFrom' in asked)
    opts.reserveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(asked.reserveFrom ?? '')) ? String(asked.reserveFrom) : null;
  if ('families' in asked) opts.families = Array.isArray(asked.families) ? [...new Set(asked.families.map(String))].slice(0, 50) : [];
  if (g.drawn && !before.manualDraw && 'families' in asked && JSON.stringify(opts.families) !== JSON.stringify(before.families || []))
    fail(409, 'exchange.familiesLocked');
  // The budget: its settings are checked, and replaced together when the organizer changes one.
  if (['taxes', 'taxRate', 'taxRegion'].some(k => k in asked)) {
    delete opts.taxes;
    delete opts.taxRate;
    delete opts.taxRegion;
    Object.assign(opts, cleanRule(asked));
  }
  const switching = !!opts.manualDraw !== !!before.manualDraw;
  if (switching && g.drawn) fail(409, 'exchange.drawModeLocked');
  // Going from a draw made elsewhere to a draw by Pigeon clears the answers already given.
  if (switching && !opts.manualDraw) await env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition).run();
  await env.DB.prepare('UPDATE groups SET name=?, date=?, budget=?, message=?, opts=? WHERE id=?')
    .bind(
      clip(b.name ?? g.name, 80) || g.name,
      b.date !== undefined ? clip(b.date, 10) : g.date,
      b.budget !== undefined ? clip(b.budget, 30) : g.budget,
      b.message !== undefined ? clip(b.message, 500) : g.message,
      JSON.stringify(opts),
      g.id,
    )
    .run();
  return refreshed(env, req);
}
export async function addPerson(env: Env, req: Request, b: PersonBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const id = rid(9);
  if (g.pl_group) {
    // Exchange of a group: a member of the group, who gets in by logging in. Their partner, if taking part, will not draw them.
    const m = await groupMember(env, g, String(b.member || ''));
    if (
      await env.DB.prepare('SELECT 1 FROM people_members pm JOIN people p ON p.id=pm.person_id WHERE p.group_id=? AND pm.member_id=?')
        .bind(g.id, m.id)
        .first()
    )
      fail(409, 'person.alreadyIn', { name: m.name });
    await env.DB.batch([
      env.DB.prepare('INSERT INTO people (id,group_id,name,pos) VALUES (?,?,?,?)').bind(id, g.id, m.name, await nextPos(env, g.id)),
      memberStmt(env, id, m.id, m.name),
    ]);
  } else {
    const name = clip(b.name, 60) || fail(400, 'person.nameRequired');
    await env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)')
      .bind(id, g.id, name, rid(12), await nextPos(env, g.id))
      .run();
  }
  return refreshed(env, req, g.drawn ? await insertIntoDraw(env, g, id) : null);
}
export async function updatePerson(env: Env, req: Request, id: string, b: PersonBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  let note: Note | null = null;
  if (g.pl_group && ('spouse' in b || 'excl' in b)) fail(409, 'person.tiesFromGroup');
  if (g.drawn && ('spouse' in b || 'excl' in b)) fail(409, 'person.tiesLocked');
  if ('spouse' in b) {
    const s = b.spouse ? String(b.spouse) : null;
    // both ways
    if (p.spouse) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=? AND spouse=?').bind(p.spouse, p.id).run();
    if (s) {
      const other = await personOf(env, g, s, 'person.spouseNotFound');
      if (other.spouse && other.spouse !== p.id) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=?').bind(other.spouse).run();
      await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(p.id, s).run();
    }
    await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(s, p.id).run();
  }
  if ('excl' in b) await env.DB.prepare('UPDATE people SET excl=? WHERE id=?').bind(clip(b.excl, 40), p.id).run();
  if ('name' in b)
    await env.DB.prepare('UPDATE people SET name=? WHERE id=?')
      .bind(clip(b.name, 60) || p.name, p.id)
      .run();
  if ('active' in b && !!b.active !== !!p.active) {
    if (isManual(g)) {
      if (!b.active) note = await leaveDeclared(env, g, p.id);
      await env.DB.prepare('UPDATE people SET active=? WHERE id=?')
        .bind(b.active ? 1 : 0, p.id)
        .run();
      if (g.drawn && b.active) note = await insertIntoDraw(env, g, p.id);
      await refreshComplete(env, g);
    } else {
      if (g.drawn) note = b.active ? null : await removeFromDraw(env, g, p.id);
      await env.DB.prepare('UPDATE people SET active=? WHERE id=?')
        .bind(b.active ? 1 : 0, p.id)
        .run();
      if (g.drawn && b.active) note = await insertIntoDraw(env, g, p.id);
    }
  }
  return refreshed(env, req, note);
}
export async function removePerson(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  if (p.is_admin) fail(400, 'person.organizerStays');
  let note: Note | null = null;
  if (isManual(g)) {
    if (p.active) note = await leaveDeclared(env, g, p.id);
  } else if (g.drawn && p.active) note = await removeFromDraw(env, g, p.id);
  await freeForLeaving(env, g, p);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, p.id, p.id),
    env.DB.prepare('UPDATE people SET spouse=NULL WHERE spouse=?').bind(p.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=?').bind(p.id),
    env.DB.prepare('DELETE FROM wishes WHERE person=?').bind(p.id),
    env.DB.prepare('DELETE FROM avoid WHERE person=? OR other=?').bind(p.id, p.id),
    env.DB.prepare('DELETE FROM people_members WHERE person_id=?').bind(p.id),
    env.DB.prepare('DELETE FROM people WHERE id=?').bind(p.id),
  ]);
  if (isManual(g)) await refreshComplete(env, g);
  return refreshed(env, req, note);
}
/** POST /admin/people/:id/members { member }: « Take part together » with their partner, or links someone not linked
 *  to a member yet (server/joint.ts). */
export async function addPersonMember(env: Env, req: Request, id: string, b: MemberBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  await addMember(env, g, await personOf(env, g, id), String(b.member || ''));
  return refreshed(env, req);
}
/** POST /admin/people/:id/split: « Take part separately »: the last member who joined gets their own participant. */
export async function splitPerson(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  await splitOff(env, g, p, p.members[p.members.length - 1]?.id ?? '');
  return refreshed(env, req);
}
/** Deletes the whole exchange, for good: its people, lists, draws, messages and exclusions, every edition.
 *  The organizer types its name again, so a slip cannot do it. */
export async function deleteExchange(env: Env, req: Request, b: DeleteExchangeBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const same = (s: unknown) =>
    String(s ?? '')
      .trim()
      .toLocaleLowerCase();
  if (same(b.confirm) !== same(g.name)) fail(400, 'exchange.deleteConfirm', { name: g.name });
  const people = 'SELECT id FROM people WHERE group_id=?1';
  await freeForDeletion(env, g);
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM wishes WHERE person IN (${people})`).bind(g.id),
    env.DB.prepare(`DELETE FROM avoid WHERE person IN (${people}) OR other IN (${people})`).bind(g.id),
    env.DB.prepare('DELETE FROM messages WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM draws WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM edition_members WHERE group_id=?').bind(g.id),
    env.DB.prepare(`DELETE FROM people_members WHERE person_id IN (${people})`).bind(g.id),
    env.DB.prepare('DELETE FROM people WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM groups WHERE id=?').bind(g.id),
  ]);
  return json({ ok: true });
}
/** A new invite link for someone: the old link and their personal link stop working. */
export async function reinvite(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  if (p.is_admin) fail(400, 'person.ownLink');
  await env.DB.prepare('UPDATE people SET invite=?, token=NULL, joined=NULL WHERE id=?').bind(rid(12), p.id).run();
  return refreshed(env, req);
}
