// Who is calling (organizer link or personal link), and reading a group's people, draw and exclusions.
//   X-Admin : jeton de l'organisateur (lien d'administration)
//   X-Me    : jeton personnel d'un participant (créé à l'ouverture de son invitation)
import type { PublicGroup } from '../shared/api.ts';
import type { DrawMap, AvoidSet } from '../shared/draw.ts';
import { fail, parseOpts } from './util.ts';
import type { Env, GroupRow, PersonRow, MeCtx } from './types.ts';

export async function groupByAdmin(env: Env, req: Request): Promise<GroupRow> {
  const t = req.headers.get('x-admin');
  if (!t) fail(401, 'Lien d\'organisateur manquant');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE admin=?').bind(t).first<GroupRow>();
  if (!g) fail(404, 'Ce lien d\'organisateur n\'existe pas');
  return g;
}
export async function meByToken(env: Env, req: Request): Promise<MeCtx> {
  const t = req.headers.get('x-me');
  if (!t) fail(401, 'Lien personnel manquant');
  const p = await env.DB.prepare('SELECT * FROM people WHERE token=?').bind(t).first<PersonRow>();
  if (!p) fail(404, 'Ce lien personnel n\'est plus valide. Demandez un nouveau lien à l\'organisateur.');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE id=?').bind(p.group_id).first<GroupRow>();
  if (!g) fail(404, 'Ce groupe n\'existe plus');
  return { p, g };
}
export const peopleOf = async (env: Env, gid: string): Promise<PersonRow[]> =>
  (await env.DB.prepare('SELECT * FROM people WHERE group_id=? ORDER BY pos, rowid').bind(gid).all<PersonRow>()).results;
/** A person of the group, or 404. */
export const personOf = async (env: Env, g: GroupRow, id: string, msg = 'Participant introuvable'): Promise<PersonRow> =>
  await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(id, g.id).first<PersonRow>() || fail(404, msg);
export async function drawMap(env: Env, g: GroupRow, edition = g.edition): Promise<DrawMap> {
  const r = await env.DB.prepare('SELECT giver, receiver FROM draws WHERE group_id=? AND edition=?').bind(g.id, edition).all<{ giver: string; receiver: string }>();
  return Object.fromEntries(r.results.map(d => [d.giver, d.receiver]));
}
export async function avoidSet(env: Env, gid: string): Promise<AvoidSet> {
  const r = await env.DB.prepare('SELECT a.person, a.other FROM avoid a JOIN people p ON p.id=a.person WHERE p.group_id=?').bind(gid).all<{ person: string; other: string }>();
  return new Set(r.results.map(x => x.person + '|' + x.other));
}
export const nextPos = async (env: Env, gid: string): Promise<number> =>
  ((await env.DB.prepare('SELECT COALESCE(MAX(pos),0)+1 p FROM people WHERE group_id=?').bind(gid).first<{ p: number }>()) as { p: number }).p;
export const publicGroup = (g: GroupRow): PublicGroup => ({ id: g.id, name: g.name, date: g.date, budget: g.budget, message: g.message, edition: g.edition, drawn: !!g.drawn, opts: parseOpts(g), potluck: !!g.pl_group });
