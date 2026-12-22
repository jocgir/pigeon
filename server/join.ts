// Getting in: a personal invite link (used once), or the group's sign-up link.
import type { JoinInfo, TokenResponse } from '../shared/api.ts';
import { now, rid, json, fail, clip, parseOpts } from './util.ts';
import { peopleOf, nextPos, nameOf } from './access.ts';
import { requestLang } from './potluck.ts';
import type { Env, GroupRow, PersonRow, ClaimBody, JoinBody } from './types.ts';

export async function claimInvite(env: Env, b: ClaimBody): Promise<Response> {
  const p = await env.DB.prepare('SELECT * FROM people WHERE invite=?').bind(String(b.invite || '')).first<PersonRow>();
  if (!p) fail(404, 'join.inviteUsed');
  const token = rid();
  await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
  return json({ token } satisfies TokenResponse);
}
async function openGroup(env: Env, code: string): Promise<GroupRow> {
  const g = await env.DB.prepare('SELECT * FROM groups WHERE join_code=?').bind(code).first<GroupRow>() || fail(404, 'join.unknown');
  if (!parseOpts(g).openJoin) fail(403, 'join.closed');
  return g;
}
export async function joinInfo(env: Env, req: Request, code: string): Promise<Response> {
  const g = await openGroup(env, code);
  const ppl = await peopleOf(env, g.id), lang = await requestLang(env, req);
  const { taxes, taxRate, taxRegion } = parseOpts(g);
  return json({ name: g.name, date: g.date, budget: g.budget, rule: { taxes, taxRate, taxRegion }, drawn: !!g.drawn,
    unclaimed: ppl.filter(p => p.invite && p.active).map(p => ({ id: p.id, name: nameOf(lang, p) })) } satisfies JoinInfo);
}
export async function join(env: Env, code: string, b: JoinBody): Promise<Response> {
  const g = await openGroup(env, code);
  const token = rid();
  if (b.claim) { // « I am Kim » in the list of the invited people who have not joined yet
    const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=? AND invite IS NOT NULL').bind(String(b.claim), g.id).first<PersonRow>() || fail(404, 'join.alreadyJoined');
    await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
    return json({ token } satisfies TokenResponse);
  }
  if (g.drawn) fail(409, 'join.drawn');
  const name = clip(b.name, 60) || fail(400, 'person.yourNameRequired');
  await env.DB.prepare('INSERT INTO people (id,group_id,name,token,joined,pos) VALUES (?,?,?,?,?,?)').bind(rid(9), g.id, name, token, now(), await nextPos(env, g.id)).run();
  return json({ token } satisfies TokenResponse);
}
