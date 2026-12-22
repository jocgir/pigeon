// Who is calling (organizer link or personal link), and reading a group's people, draw and exclusions.
//   X-Admin: the organizer's token (organizer link)
//   X-Me:    a participant's personal token (made when they open their invitation)
import type { PublicGroup } from '../shared/api.ts';
import { pastPairs, type DrawMap, type PairSet } from '../shared/draw.ts';
import { formatList, type LangChoice } from 'descaps-common/i18n';
import { fail, parseOpts } from './util.ts';
import type { MessageKey } from './i18n.ts';
import type { Env, GroupRow, PersonRow, MemberRef, Slot, MeCtx } from './types.ts';

export async function groupByAdmin(env: Env, req: Request): Promise<GroupRow> {
  const t = req.headers.get('x-admin');
  if (!t) fail(401, 'access.adminMissing');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE admin=?').bind(t).first<GroupRow>();
  if (!g) fail(404, 'access.adminUnknown');
  return g;
}
export async function meByToken(env: Env, req: Request): Promise<MeCtx> {
  const t = req.headers.get('x-me');
  if (!t) fail(401, 'access.meMissing');
  const p = await env.DB.prepare('SELECT * FROM people WHERE token=?').bind(t).first<PersonRow>();
  if (!p) fail(404, 'access.meUnknown');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE id=?').bind(p.group_id).first<GroupRow>();
  if (!g) fail(404, 'access.exchangeGone');
  return { p: (await withMembers(env, g.id, [p]))[0], g };
}
/** The participants of an exchange (rows of `people`) with their members, read in one query for the whole exchange. */
export async function withMembers(env: Env, gid: string, rows: PersonRow[]): Promise<Slot[]> {
  if (!rows.length) return [];
  const r = await env.DB.prepare(
    'SELECT pm.person_id, pm.member_id id, pm.name FROM people_members pm JOIN people p ON p.id=pm.person_id WHERE p.group_id=? ORDER BY pm.rowid',
  )
    .bind(gid)
    .all<MemberRef & { person_id: string }>();
  const by = new Map<string, MemberRef[]>();
  for (const m of r.results) {
    const list = by.get(m.person_id) || [];
    list.push({ id: m.id, name: m.name });
    by.set(m.person_id, list);
  }
  return rows.map(p => ({ ...p, members: by.get(p.id) || [] }));
}
export const peopleOf = async (env: Env, gid: string): Promise<Slot[]> =>
  withMembers(
    env,
    gid,
    (await env.DB.prepare('SELECT * FROM people WHERE group_id=? ORDER BY pos, rowid').bind(gid).all<PersonRow>()).results,
  );
/** A person of the group, or 404. */
export async function personOf(env: Env, g: GroupRow, id: string, key: MessageKey = 'person.notFound'): Promise<Slot> {
  const p = (await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(id, g.id).first<PersonRow>()) || fail(404, key);
  return (await withMembers(env, g.id, [p]))[0];
}
/** A participant's names: their members' (both, for a couple), or the name given in an exchange with links. */
export const namesOf = (s: Slot): string[] => (s.members.length ? s.members.map(m => m.name) : [s.name]);
/** A participant's name in a language: « Fanny et Guy » for a couple taking part together. */
export const nameOf = (lang: LangChoice, s: Slot): string => formatList(lang, namesOf(s));
export async function drawMap(env: Env, g: GroupRow, edition = g.edition): Promise<DrawMap> {
  const r = await env.DB.prepare('SELECT giver, receiver FROM draws WHERE group_id=? AND edition=?')
    .bind(g.id, edition)
    .all<{ giver: string; receiver: string }>();
  return Object.fromEntries(r.results.map(d => [d.giver, d.receiver]));
}
/** Last year's draw as pairs of these participants, following their members (shared/draw.ts, pastPairs). */
export async function lastPairs(env: Env, g: GroupRow, now: Slot[]): Promise<PairSet> {
  const e = g.edition - 1;
  const then: Record<string, string[]> = {};
  const r = await env.DB.prepare('SELECT person_id, member_id FROM edition_members WHERE group_id=? AND edition=?')
    .bind(g.id, e)
    .all<{ person_id: string; member_id: string }>();
  for (const m of r.results) (then[m.person_id] ||= []).push(m.member_id);
  return pastPairs(
    await drawMap(env, g, e),
    then,
    now.map(s => ({ id: s.id, members: s.members.map(m => m.id) })),
  );
}
export async function avoidSet(env: Env, gid: string): Promise<PairSet> {
  const r = await env.DB.prepare('SELECT a.person, a.other FROM avoid a JOIN people p ON p.id=a.person WHERE p.group_id=?')
    .bind(gid)
    .all<{ person: string; other: string }>();
  return new Set(r.results.map(x => x.person + '|' + x.other));
}
export const nextPos = async (env: Env, gid: string): Promise<number> =>
  ((await env.DB.prepare('SELECT COALESCE(MAX(pos),0)+1 p FROM people WHERE group_id=?').bind(gid).first<{ p: number }>()) as { p: number })
    .p;
export const publicGroup = (g: GroupRow): PublicGroup => ({
  id: g.id,
  name: g.name,
  date: g.date,
  budget: g.budget,
  message: g.message,
  edition: g.edition,
  drawn: !!g.drawn,
  opts: parseOpts(g),
  potluck: !!g.pl_group,
});
