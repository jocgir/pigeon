// Getting in: a personal invite link (used once), or the group's sign-up link.
import type { JoinInfo, TokenResponse } from '../shared/api.ts';
import { now, rid, json, fail, clip, parseOpts } from './util.ts';
import { peopleOf, nextPos } from './access.ts';
import type { Env, GroupRow, PersonRow, ClaimBody, JoinBody } from './types.ts';

export async function claimInvite(env: Env, b: ClaimBody): Promise<Response> {
  const p = await env.DB.prepare('SELECT * FROM people WHERE invite=?').bind(String(b.invite || '')).first<PersonRow>();
  if (!p) fail(404, 'Ce lien d\'invitation a déjà servi ou a été remplacé. Si c\'est le vôtre et que vous l\'avez déjà ouvert sur un autre appareil, utilisez votre lien personnel ; sinon, demandez un nouveau lien à l\'organisateur.');
  const token = rid();
  await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
  return json({ token } satisfies TokenResponse);
}
async function openGroup(env: Env, code: string): Promise<GroupRow> {
  const g = await env.DB.prepare('SELECT * FROM groups WHERE join_code=?').bind(code).first<GroupRow>() || fail(404, 'Ce lien d\'inscription n\'existe pas.');
  if (!parseOpts(g).openJoin) fail(403, 'L\'organisateur a fermé les inscriptions.');
  return g;
}
export async function joinInfo(env: Env, code: string): Promise<Response> {
  const g = await openGroup(env, code);
  const ppl = await peopleOf(env, g.id);
  const { taxes, taxRate, taxRegion } = parseOpts(g);
  return json({ name: g.name, date: g.date, budget: g.budget, rule: { taxes, taxRate, taxRegion }, drawn: !!g.drawn,
    unclaimed: ppl.filter(p => p.invite && p.active).map(p => ({ id: p.id, name: p.name })) } satisfies JoinInfo);
}
export async function join(env: Env, code: string, b: JoinBody): Promise<Response> {
  const g = await openGroup(env, code);
  const token = rid();
  if (b.claim) { // « Je suis Marie » dans la liste des invités qui n'ont pas encore rejoint
    const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=? AND invite IS NOT NULL').bind(String(b.claim), g.id).first<PersonRow>() || fail(404, 'Cette personne a déjà rejoint le groupe.');
    await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
    return json({ token } satisfies TokenResponse);
  }
  if (g.drawn) fail(409, 'La pige est déjà faite : demandez à l\'organisateur de vous ajouter.');
  const name = clip(b.name, 60) || fail(400, 'Indiquez votre prénom');
  await env.DB.prepare('INSERT INTO people (id,group_id,name,token,joined,pos) VALUES (?,?,?,?,?,?)').bind(rid(9), g.id, name, token, now(), await nextPos(env, g.id)).run();
  return json({ token } satisfies TokenResponse);
}
