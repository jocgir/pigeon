// One login for every app of the domain: Pigeon reads Potluck's session (cookie pl_session, set for
// the whole domain) in Potluck's database (binding PL), never writing to it. A participant linked to a
// Potluck member (people.member_id) finds their exchanges without an invitation link; the managers of the
// Potluck group (members.is_admin) manage its exchanges (groups.pl_group).
import type { SessionView, SessionExchange } from '../shared/api.ts';
import { json, now, rid } from './util.ts';
import { myGroups } from './groupes.ts';
import type { Env, GroupRow, PersonRow } from './types.ts';

const COOKIE = 'pl_session', SESSION_DAYS = 180;

async function sha256(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}
/** Every pl_session value: while Potluck moves to a cookie for the whole domain, a browser may send two. */
function sessionTokens(req: Request): string[] {
  return (req.headers.get('cookie') || '').split(';').map(p => p.trim()).filter(p => p.startsWith(COOKIE + '='))
    .map(p => { try { return decodeURIComponent(p.slice(COOKIE.length + 1)); } catch { return ''; } }).filter(Boolean);
}
export interface PlAccount { id: string; email: string | null }
/** The Potluck account of this browser, or null. */
export async function plAccount(env: Env, req: Request): Promise<PlAccount | null> {
  if (!env.PL) return null;
  // Potluck injoignable (ou base sans ses tables, en local) : personne n'est connecté, Pigeon fonctionne avec ses liens.
  try { return await findAccount(env, env.PL, req); } catch (e) { console.log('Potluck :', (e as Error).message); return null; }
}
async function findAccount(env: Env, PL: D1Database, req: Request): Promise<PlAccount | null> {
  for (const t of sessionTokens(req)) {
    const s = await PL.prepare('SELECT account_id, seen FROM sessions WHERE hash=?').bind(await sha256(t)).first<{ account_id: string; seen: string }>();
    if (!s || Date.parse(s.seen) < Date.now() - SESSION_DAYS * 86400000) continue;
    const a = await PL.prepare('SELECT id, email FROM accounts WHERE id=?').bind(s.account_id).first<PlAccount>();
    if (a) return a;
  }
  return null;
}
/** The Potluck members of an account: by its personal link (account_id) or its confirmed email, like Potluck does. */
export async function plMembers(env: Env, a: PlAccount): Promise<{ id: string; group_id: string; is_admin: number }[]> {
  if (!env.PL) return [];
  return (await env.PL.prepare('SELECT id, group_id, is_admin FROM members WHERE active=1 AND (account_id=?1 OR (email IS NOT NULL AND email=?2))')
    .bind(a.id, a.email).all<{ id: string; group_id: string; is_admin: number }>()).results;
}
const marks = (n: number): string => Array(n).fill('?').join(',');
/** Les couples et les familles des membres, lus dans Potluck à chaque fois : une pige de groupe n'en garde aucune copie. */
export async function plTies(env: Env, memberIds: (string | null)[]): Promise<{ partner: Record<string, string>; families: Record<string, string[]> }> {
  const list = memberIds.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return { partner: {}, families: {} };
  const [p, f] = await env.PL.batch([
    env.PL.prepare(`SELECT member_id, partner_id FROM partners WHERE member_id IN (${marks(list.length)})`).bind(...list),
    env.PL.prepare(`SELECT member_id, family_id FROM member_families WHERE member_id IN (${marks(list.length)})`).bind(...list)
  ]);
  const families: Record<string, string[]> = {};
  for (const r of f.results as { member_id: string; family_id: string }[]) (families[r.member_id] ||= []).push(r.family_id);
  return { partner: Object.fromEntries((p.results as { member_id: string; partner_id: string }[]).map(r => [r.member_id, r.partner_id])), families };
}
/** Pour piger : dans une pige de groupe, le conjoint et les familles viennent de Potluck (pas des colonnes spouse/excl). */
export async function withTies<T extends { id: string; member_id: string | null; spouse: string | null; excl: string | null }>(env: Env, g: { pl_group: string | null; opts: string | null }, people: T[]): Promise<(T & { families?: string[] })[]> {
  if (!g.pl_group) return people;
  const ties = await plTies(env, people.map(p => p.member_id));
  const byMember = new Map(people.filter(p => p.member_id).map(p => [p.member_id as string, p.id]));
  const counted = new Set<string>((() => { try { return JSON.parse(g.opts || '{}').families || []; } catch { return []; } })());
  return people.map(p => {
    const partner = p.member_id ? ties.partner[p.member_id] : undefined;
    return { ...p, spouse: (partner && byMember.get(partner)) || null, excl: null,
      families: (p.member_id ? ties.families[p.member_id] || [] : []).filter(f => counted.has(f)) };
  });
}
/** La dernière connexion, commune aux deux apps : Potluck la garde sur le membre (members.last_seen), à la minute près. */
export async function touchMembers(env: Env, ids: (string | null)[]): Promise<void> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return;
  const t = new Date(), before = new Date(t.getTime() - 60000).toISOString();
  try { await env.PL.prepare(`UPDATE members SET last_seen=? WHERE id IN (${marks(list.length)}) AND (last_seen IS NULL OR last_seen < ?)`).bind(t.toISOString(), ...list, before).run(); }
  catch (e) { console.log('Potluck :', (e as Error).message); }
}
/** La dernière connexion de chaque membre, par id. */
export async function lastSeenOf(env: Env, ids: (string | null)[]): Promise<Record<string, string>> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return {};
  try {
    const r = await env.PL.prepare(`SELECT id, last_seen FROM members WHERE id IN (${marks(list.length)}) AND last_seen IS NOT NULL`).bind(...list).all<{ id: string; last_seen: string }>();
    return Object.fromEntries(r.results.map(m => [m.id, m.last_seen]));
  } catch { return {}; }
}

export async function sessionView(env: Env, req: Request): Promise<Response> {
  const out: SessionView = { enabled: !!env.PL, login: env.POTLUCK_URL || null, site: env.PIGEON_URL || null, email: null, exchanges: [], groups: [] };
  const acc = await plAccount(env, req);
  if (!acc) return json(out);
  out.email = acc.email;
  const members = await plMembers(env, acc);
  await touchMembers(env, members.map(m => m.id));
  const ids = members.map(m => m.id), managed = [...new Set(members.filter(m => m.is_admin).map(m => m.group_id))];
  const ex = new Map<string, SessionExchange>();
  const mine = ids.length ? (await env.DB.prepare(`SELECT p.*, g.name gname, g.date gdate, g.admin gadmin FROM people p JOIN groups g ON g.id=p.group_id WHERE p.member_id IN (${marks(ids.length)})`)
    .bind(...ids).all<PersonRow & { gname: string; gdate: string | null; gadmin: string }>()).results : [];
  for (const p of mine) {
    let token = p.token;
    // Pas besoin d'ouvrir une invitation : le compte Potluck suffit. Le lien d'invitation ne sert plus.
    if (!token) { token = rid(); await env.DB.prepare('UPDATE people SET token=?, invite=NULL, joined=COALESCE(joined,?) WHERE id=?').bind(token, now(), p.id).run(); }
    ex.set(p.group_id, { id: p.group_id, name: p.gname, date: p.gdate, me: token, ...(p.is_admin ? { admin: p.gadmin } : {}) });
  }
  if (managed.length) {
    const gs = (await env.DB.prepare(`SELECT * FROM groups WHERE pl_group IN (${marks(managed.length)})`).bind(...managed).all<GroupRow>()).results;
    for (const g of gs) ex.set(g.id, { ...(ex.get(g.id) || { id: g.id, name: g.name, date: g.date }), admin: g.admin });
  }
  out.groups = await myGroups(env, acc);
  out.exchanges = [...ex.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return json(out);
}
