// One login for every app of the domain: Pigeon reads Potluck's session (cookie pl_session, set for
// the whole domain) in Potluck's database (binding PL), never writing to it. A participant linked to a
// Potluck member (people.member_id) finds their exchanges without an invitation link; the managers of the
// Potluck group (members.is_admin) manage its exchanges (groups.pl_group).
import type { SessionView, SessionExchange } from '../shared/api.ts';
import { json, now, rid, placeholders } from './util.ts';
import { pickLang, setAccountLang, isLang, type Lang } from 'descaps-common';
import { myGroups } from './groups.ts';
import type { Env, Body, GroupRow, PersonRow } from './types.ts';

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
/** lang: the language chosen on the account (accounts.lang, shared by every app of the domain), or null. */
export interface PlAccount { id: string; email: string | null; lang: string | null }
/** One lookup per request, however many handlers ask (the account and its language). */
const looked = new WeakMap<Request, Promise<PlAccount | null>>();
/** The Potluck account of this browser, or null. */
export function plAccount(env: Env, req: Request): Promise<PlAccount | null> {
  if (!env.PL) return Promise.resolve(null);
  let found = looked.get(req);
  // Potluck unreachable (or, locally, a database without its tables): nobody is logged in, Pigeon works with its links.
  if (!found) looked.set(req, found = findAccount(env, env.PL, req).catch(e => { console.log('Potluck:', (e as Error).message); return null; }));
  return found;
}
/** The language of a request: the lang cookie, then the account's choice (when logged in), then the browser, then English. */
export async function requestLang(env: Env, req: Request): Promise<Lang> {
  return pickLang(req, (await plAccount(env, req))?.lang);
}
/** PUT /lang { lang }: a language picked in the menu, kept on the account when logged in (the cookie is the page's).
 *  Anything but a language forgets the account's choice. */
export async function saveLang(env: Env, req: Request, b: Body): Promise<Response> {
  const lang = isLang(b.lang) ? b.lang : null; // anything else forgets the choice
  const acc = await plAccount(env, req);
  if (acc && env.PL) await setAccountLang(env.PL, acc.id, lang);
  return json({ ok: true, saved: !!acc });
}
async function findAccount(env: Env, PL: D1Database, req: Request): Promise<PlAccount | null> {
  for (const t of sessionTokens(req)) {
    const s = await PL.prepare('SELECT account_id, seen FROM sessions WHERE hash=?').bind(await sha256(t)).first<{ account_id: string; seen: string }>();
    if (!s || Date.parse(s.seen) < Date.now() - SESSION_DAYS * 86400000) continue;
    const a = await PL.prepare('SELECT id, email, lang FROM accounts WHERE id=?').bind(s.account_id).first<PlAccount>();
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
/** The members' couples and families, read in Potluck every time: an exchange of a group keeps no copy of them. */
export async function plTies(env: Env, memberIds: (string | null)[]): Promise<{ partner: Record<string, string>; families: Record<string, string[]> }> {
  const list = memberIds.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return { partner: {}, families: {} };
  const [p, f] = await env.PL.batch([
    env.PL.prepare(`SELECT member_id, partner_id FROM partners WHERE member_id IN (${placeholders(list.length)})`).bind(...list),
    env.PL.prepare(`SELECT member_id, family_id FROM member_families WHERE member_id IN (${placeholders(list.length)})`).bind(...list)
  ]);
  const families: Record<string, string[]> = {};
  for (const r of f.results as { member_id: string; family_id: string }[]) (families[r.member_id] ||= []).push(r.family_id);
  return { partner: Object.fromEntries((p.results as { member_id: string; partner_id: string }[]).map(r => [r.member_id, r.partner_id])), families };
}
/** For the draw: in an exchange of a group, the partner and the families come from Potluck (not the spouse/excl columns). */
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
/** The last login, shared by both apps: Potluck keeps it on the member (members.last_seen), to the minute. */
export async function touchMembers(env: Env, ids: (string | null)[]): Promise<void> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return;
  const t = new Date(), before = new Date(t.getTime() - 60000).toISOString();
  try { await env.PL.prepare(`UPDATE members SET last_seen=? WHERE id IN (${placeholders(list.length)}) AND (last_seen IS NULL OR last_seen < ?)`).bind(t.toISOString(), ...list, before).run(); }
  catch (e) { console.log('Potluck:', (e as Error).message); }
}
/** Each member's last login, by id. */
export async function lastSeenOf(env: Env, ids: (string | null)[]): Promise<Record<string, string>> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return {};
  try {
    const r = await env.PL.prepare(`SELECT id, last_seen FROM members WHERE id IN (${placeholders(list.length)}) AND last_seen IS NOT NULL`).bind(...list).all<{ id: string; last_seen: string }>();
    return Object.fromEntries(r.results.map(m => [m.id, m.last_seen]));
  } catch { return {}; }
}

export async function sessionView(env: Env, req: Request): Promise<Response> {
  const out: SessionView = { enabled: !!env.PL, login: env.POTLUCK_URL || null, site: env.PIGEON_URL || null, email: null, lang: null, exchanges: [], groups: [] };
  const acc = await plAccount(env, req);
  if (!acc) return json(out);
  out.email = acc.email;
  out.lang = isLang(acc.lang) ? acc.lang : null;
  const members = await plMembers(env, acc);
  await touchMembers(env, members.map(m => m.id));
  const ids = members.map(m => m.id), managed = [...new Set(members.filter(m => m.is_admin).map(m => m.group_id))];
  const ex = new Map<string, SessionExchange>();
  const mine = ids.length ? (await env.DB.prepare(`SELECT p.*, g.name gname, g.date gdate, g.admin gadmin FROM people p JOIN groups g ON g.id=p.group_id WHERE p.member_id IN (${placeholders(ids.length)})`)
    .bind(...ids).all<PersonRow & { gname: string; gdate: string | null; gadmin: string }>()).results : [];
  for (const p of mine) {
    let token = p.token;
    // No need to open an invitation: the Potluck account is enough. The invitation link is no longer used.
    if (!token) { token = rid(); await env.DB.prepare('UPDATE people SET token=?, invite=NULL, joined=COALESCE(joined,?) WHERE id=?').bind(token, now(), p.id).run(); }
    ex.set(p.group_id, { id: p.group_id, name: p.gname, date: p.gdate, me: token, ...(p.is_admin ? { admin: p.gadmin } : {}) });
  }
  if (managed.length) {
    const gs = (await env.DB.prepare(`SELECT * FROM groups WHERE pl_group IN (${placeholders(managed.length)})`).bind(...managed).all<GroupRow>()).results;
    for (const g of gs) ex.set(g.id, { ...(ex.get(g.id) || { id: g.id, name: g.name, date: g.date }), admin: g.admin });
  }
  out.groups = await myGroups(env, acc, await requestLang(env, req));
  out.exchanges = [...ex.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return json(out);
}
