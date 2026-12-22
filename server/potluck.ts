// One account for every app of descaps.ca: the shared accounts of descaps-common, in Potluck's database (binding PL).
// Pigeon signs people up and in itself (server/accounts.ts); this module reads who is signed in (the pl_session cookie,
// for the whole domain) and their groups. A participant linked to members of a group (people_members) finds their
// exchanges without an invitation link; the managers of the group (members.is_admin) manage its exchanges
// (groups.pl_group). Membership goes by the account's confirmed addresses (descaps-common's MINE).
import type { SessionView, SessionExchange } from '../shared/api.ts';
import { json, now, rid, placeholders } from './util.ts';
import {
  pickLang,
  setAccountLang,
  isLang,
  sessionAccount,
  accountMembers,
  needsEmail,
  memberImageIds,
  appImageIds,
  imageUrl,
  type Lang,
  type SessionAccount,
  type MemberOfAccount,
} from 'descaps-common';
import { myGroups } from './groups.ts';
import type { Env, Body, GroupRow, PersonRow, Slot } from './types.ts';

/** The signed-in account: its id, primary address (null for an old link-only account), language, and session. */
export type PlAccount = SessionAccount;
/** One lookup per request, however many handlers ask (the account and its language). */
const looked = new WeakMap<Request, Promise<PlAccount | null>>();
/** The account signed in on this browser, or null. Without PL, nobody: Pigeon works with its personal links. */
export function plAccount(env: Env, req: Request): Promise<PlAccount | null> {
  if (!env.PL) return Promise.resolve(null);
  let found = looked.get(req);
  // The database unreachable (or, locally, without its tables): nobody is signed in, Pigeon works with its links.
  if (!found)
    looked.set(
      req,
      (found = sessionAccount(env.PL, req).catch(e => {
        console.log('Accounts:', (e as Error).message);
        return null;
      })),
    );
  return found;
}
/** Where the accounts' images are served: GET /api/account/images/:id (descaps-common's « My account », no session). */
export const IMAGE_BASE = '/api/account/images';
/** The image each member of a Potluck group shows in Pigeon (their account's choice for Pigeon, else its default), by
 *  member id, as an address. Members without an account or an image are left out. */
export async function memberImages(env: Env, groupId: string | null): Promise<Record<string, string>> {
  if (!env.PL || !groupId) return {};
  try {
    const ids = await memberImageIds(env.PL, groupId, 'pigeon');
    return Object.fromEntries(Object.entries(ids).map(([m, id]) => [m, imageUrl(IMAGE_BASE, id)]));
  } catch (e) {
    console.log('Potluck:', (e as Error).message);
    return {};
  }
}
/** The account already looked up for this request (never a new lookup): to refresh its cookie once a day. */
export function lookedUp(req: Request): Promise<PlAccount | null> | undefined {
  return looked.get(req);
}
/** The language of a request: the lang cookie, then the account's choice (when signed in), then the browser, then English. */
export async function requestLang(env: Env, req: Request): Promise<Lang> {
  return pickLang(req, (await plAccount(env, req))?.lang);
}
/** PUT /lang { lang }: a language picked in the menu, kept on the account when signed in (the cookie is the page's).
 *  Anything but a language forgets the account's choice. */
export async function saveLang(env: Env, req: Request, b: Body): Promise<Response> {
  const lang = isLang(b.lang) ? b.lang : null; // anything else forgets the choice
  const acc = await plAccount(env, req);
  if (acc && env.PL) await setAccountLang(env.PL, acc.id, lang);
  return json({ ok: true, saved: !!acc });
}
/** The account's active members in every group: by a confirmed address (or an old personal link), the shared rule. */
export async function plMembers(env: Env, a: PlAccount): Promise<MemberOfAccount[]> {
  if (!env.PL) return [];
  return accountMembers(env.PL, a.id);
}
/** The members' couples and families, read in Potluck every time: an exchange of a group keeps no copy of them. */
export async function plTies(
  env: Env,
  memberIds: (string | null)[],
): Promise<{ partner: Record<string, string>; families: Record<string, string[]> }> {
  const list = memberIds.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return { partner: {}, families: {} };
  const [p, f] = await env.PL.batch([
    env.PL.prepare(`SELECT member_id, partner_id FROM partners WHERE member_id IN (${placeholders(list.length)})`).bind(...list),
    env.PL.prepare(`SELECT member_id, family_id FROM member_families WHERE member_id IN (${placeholders(list.length)})`).bind(...list),
  ]);
  const families: Record<string, string[]> = {};
  for (const r of f.results as { member_id: string; family_id: string }[]) (families[r.member_id] ||= []).push(r.family_id);
  return {
    partner: Object.fromEntries((p.results as { member_id: string; partner_id: string }[]).map(r => [r.member_id, r.partner_id])),
    families,
  };
}
/** For the draw: in an exchange of a group, the partner and the families come from Potluck (not the spouse/excl columns).
 *  A participant's partner is the participant their members' partner is in (not themselves: a couple taking part
 *  together is one participant); their families are those of all their members. */
export async function withTies<T extends Slot>(
  env: Env,
  g: { pl_group: string | null; opts: string | null },
  people: T[],
): Promise<(T & { families?: string[] })[]> {
  if (!g.pl_group) return people;
  const ties = await plTies(
    env,
    people.flatMap(p => p.members.map(m => m.id)),
  );
  const slotOf = new Map(people.flatMap(p => p.members.map(m => [m.id, p.id] as const)));
  const counted = new Set<string>(
    (() => {
      try {
        return JSON.parse(g.opts || '{}').families || [];
      } catch {
        return [];
      }
    })(),
  );
  return people.map(p => {
    const partners = p.members.map(m => ties.partner[m.id]).filter((x): x is string => !!x);
    return {
      ...p,
      spouse: partners.map(x => slotOf.get(x)).find(x => x && x !== p.id) || null,
      excl: null,
      families: [...new Set(p.members.flatMap(m => ties.families[m.id] || []))].filter(f => counted.has(f)),
    };
  });
}
/** The last visit, shared by every app: Potluck keeps it on the member (members.last_seen), to the minute. */
export async function touchMembers(env: Env, ids: (string | null)[]): Promise<void> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return;
  const t = new Date(),
    before = new Date(t.getTime() - 60000).toISOString();
  try {
    await env.PL.prepare(
      `UPDATE members SET last_seen=? WHERE id IN (${placeholders(list.length)}) AND (last_seen IS NULL OR last_seen < ?)`,
    )
      .bind(t.toISOString(), ...list, before)
      .run();
  } catch (e) {
    console.log('Potluck:', (e as Error).message);
  }
}
/** Each member's last login, by id. */
export async function lastSeenOf(env: Env, ids: (string | null)[]): Promise<Record<string, string>> {
  const list = ids.filter((x): x is string => !!x);
  if (!env.PL || !list.length) return {};
  try {
    const r = await env.PL.prepare(`SELECT id, last_seen FROM members WHERE id IN (${placeholders(list.length)}) AND last_seen IS NOT NULL`)
      .bind(...list)
      .all<{ id: string; last_seen: string }>();
    return Object.fromEntries(r.results.map(m => [m.id, m.last_seen]));
  } catch {
    return {};
  }
}

export async function sessionView(env: Env, req: Request): Promise<Response> {
  const out: SessionView = {
    enabled: !!(env.PL && env.ACCOUNTS_SECRET),
    signedIn: false,
    email: null,
    image: null,
    needsEmail: false,
    lang: null,
    exchanges: [],
    groups: [],
  };
  const acc = await plAccount(env, req);
  if (!acc || !env.PL) return json(out);
  out.signedIn = true;
  out.email = acc.email;
  out.lang = acc.lang;
  const image = (await appImageIds(env.PL, [acc.id], 'pigeon').catch(() => ({}) as Record<string, string>))[acc.id];
  out.image = image ? imageUrl(IMAGE_BASE, image) : null;
  // An old account made by a member's personal link: it has no address yet, the page asks for one.
  out.needsEmail = await needsEmail(env.PL, acc.id);
  const members = await plMembers(env, acc);
  await touchMembers(
    env,
    members.map(m => m.id),
  );
  const ids = members.map(m => m.id),
    managed = [...new Set(members.filter(m => m.is_admin).map(m => m.group_id))];
  const ex = new Map<string, SessionExchange>();
  const mine = ids.length
    ? (
        await env.DB.prepare(`SELECT DISTINCT p.*, g.name gname, g.date gdate, g.admin gadmin FROM people p JOIN people_members pm ON pm.person_id=p.id
      JOIN groups g ON g.id=p.group_id WHERE pm.member_id IN (${placeholders(ids.length)})`)
          .bind(...ids)
          .all<PersonRow & { gname: string; gdate: string | null; gadmin: string }>()
      ).results
    : [];
  for (const p of mine) {
    let token = p.token;
    // No need to open an invitation: the Potluck account is enough. The invitation link is no longer used.
    if (!token) {
      token = rid();
      await env.DB.prepare('UPDATE people SET token=?, invite=NULL, joined=COALESCE(joined,?) WHERE id=?').bind(token, now(), p.id).run();
    }
    ex.set(p.group_id, { id: p.group_id, name: p.gname, date: p.gdate, me: token, ...(p.is_admin ? { admin: p.gadmin } : {}) });
  }
  if (managed.length) {
    const gs = (
      await env.DB.prepare(`SELECT * FROM groups WHERE pl_group IN (${placeholders(managed.length)})`)
        .bind(...managed)
        .all<GroupRow>()
    ).results;
    for (const g of gs) ex.set(g.id, { ...(ex.get(g.id) || { id: g.id, name: g.name, date: g.date }), admin: g.admin });
  }
  out.groups = await myGroups(env, acc, await requestLang(env, req));
  out.exchanges = [...ex.values()].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return json(out);
}
