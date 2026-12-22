// Getting in: a personal invite link (used once), or the group's sign-up link.
// Either way, someone whose partner (in Potluck) takes part on their own may take part with them as a couple right
// away (« We take part as a couple », server/joint.ts).
import type { JoinInfo, ClaimInfo, TokenResponse } from '../shared/api.ts';
import { now, rid, json, fail, clip, parseOpts } from './util.ts';
import { peopleOf, personOf, nextPos, nameOf } from './access.ts';
import { requestLang } from './potluck.ts';
import { enterAs, offerName } from './joint.ts';
import type { Env, GroupRow, PersonRow, Slot, ClaimBody, JoinBody } from './types.ts';

/** The participant of an invitation not used yet, and their exchange. */
async function invited(env: Env, invite: unknown): Promise<{ p: Slot; g: GroupRow }> {
  const row =
    (await env.DB.prepare('SELECT * FROM people WHERE invite=?')
      .bind(String(invite || ''))
      .first<PersonRow>()) || fail(404, 'join.inviteUsed');
  const g =
    (await env.DB.prepare('SELECT * FROM groups WHERE id=?').bind(row.group_id).first<GroupRow>()) || fail(404, 'access.exchangeGone');
  return { p: await personOf(env, g, row.id), g };
}
/** Claims an invited participant: their personal link (the one they have, if their couple already got in). */
const claimStmt = (env: Env, p: PersonRow): D1PreparedStatement =>
  env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=COALESCE(joined, ?) WHERE id=?').bind(p.token || rid(), now(), p.id);

/** GET /claim/:invite: whose invitation it is, before it is used, and whether to offer taking part as a couple. */
export async function claimInfo(env: Env, req: Request, invite: string): Promise<Response> {
  const { p, g } = await invited(env, invite),
    lang = await requestLang(env, req);
  return json({ exchange: g.name, name: nameOf(lang, p), partner: await offerName(env, g, p, lang) } satisfies ClaimInfo);
}
export async function claimInvite(env: Env, b: ClaimBody): Promise<Response> {
  const { p, g } = await invited(env, b.invite);
  return json({
    token: await enterAs(env, g, p, b.together === true, async () => {
      await claimStmt(env, p).run();
    }),
  } satisfies TokenResponse);
}
async function openGroup(env: Env, code: string): Promise<GroupRow> {
  const g = (await env.DB.prepare('SELECT * FROM groups WHERE join_code=?').bind(code).first<GroupRow>()) || fail(404, 'join.unknown');
  if (!parseOpts(g).openJoin) fail(403, 'join.closed');
  return g;
}
export async function joinInfo(env: Env, req: Request, code: string): Promise<Response> {
  const g = await openGroup(env, code);
  const ppl = await peopleOf(env, g.id),
    lang = await requestLang(env, req);
  const { taxes, taxRate, taxRegion } = parseOpts(g);
  return json({
    name: g.name,
    date: g.date,
    budget: g.budget,
    rule: { taxes, taxRate, taxRegion },
    drawn: !!g.drawn,
    unclaimed: await Promise.all(
      ppl
        .filter(p => p.invite && p.active)
        .map(async p => ({ id: p.id, name: nameOf(lang, p), partner: await offerName(env, g, p, lang, ppl) })),
    ),
  } satisfies JoinInfo);
}
export async function join(env: Env, code: string, b: JoinBody): Promise<Response> {
  const g = await openGroup(env, code);
  const token = rid();
  if (b.claim) {
    // « I am Kim » in the list of the invited people who have not joined yet
    const row =
      (await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=? AND invite IS NOT NULL')
        .bind(String(b.claim), g.id)
        .first<PersonRow>()) || fail(404, 'join.alreadyJoined');
    const p = await personOf(env, g, row.id);
    return json({
      token: await enterAs(env, g, p, b.together === true, async () => {
        await claimStmt(env, p).run();
      }),
    } satisfies TokenResponse);
  }
  if (g.drawn) fail(409, 'join.drawn');
  const name = clip(b.name, 60) || fail(400, 'person.yourNameRequired');
  await env.DB.prepare('INSERT INTO people (id,group_id,name,token,joined,pos) VALUES (?,?,?,?,?,?)')
    .bind(rid(9), g.id, name, token, now(), await nextPos(env, g.id))
    .run();
  return json({ token } satisfies TokenResponse);
}
