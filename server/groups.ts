// Pigeon starts from the groups of descaps.ca (Potluck's database): whoever is signed in sees their groups (members, couples, families,
// read in Potluck's database) and each group's exchanges. The managers of a group (members.is_admin) create
// and delete its exchanges, choosing who takes part among its members. Potluck's tables are only read here
// (managing the group itself is in manage.ts).
import type { GroupExchange, GroupView, MyGroup, GroupMember, Opts } from '../shared/api.ts';
import { cleanRule } from '../shared/budget.ts';
import { locale, refuse, type Lang } from 'descaps-common';
import { t } from './i18n.ts';
import { json, fail, now, rid, clip, placeholders } from './util.ts';
import { plAccount, plMembers, memberImages, requestLang, type PlAccount } from './potluck.ts';
import { memberStmt } from './joint.ts';
import type { Env, GroupRow, PersonRow } from './types.ts';

type Mine = { id: string; group_id: string; is_admin: number };

/** The signed-in account, or 401 (the page offers to sign in). */
export async function needAccount(env: Env, req: Request): Promise<PlAccount> {
  return (await plAccount(env, req)) || fail(401, 'account.loginRequired');
}
/** My membership in a Potluck group, or 403. */
async function memberOf(env: Env, acc: PlAccount, gid: string): Promise<Mine> {
  return (await plMembers(env, acc)).find(m => m.group_id === gid) || refuse(403, 'group.notMember');
}
/** The exchanges of these Potluck groups, with my tokens: personal when I take part, organizer when I manage. */
async function exchangesOf(env: Env, gids: string[], mine: Mine[]): Promise<Map<string, GroupExchange[]>> {
  const out = new Map<string, GroupExchange[]>(gids.map(g => [g, []]));
  if (!gids.length) return out;
  const gs = (
    await env.DB.prepare(`SELECT * FROM groups WHERE pl_group IN (${placeholders(gids.length)}) ORDER BY COALESCE(date, created) DESC`)
      .bind(...gids)
      .all<GroupRow>()
  ).results;
  if (!gs.length) return out;
  const ids = mine.map(m => m.id);
  const people = ids.length
    ? (
        await env.DB.prepare(`SELECT DISTINCT p.* FROM people p JOIN people_members pm ON pm.person_id=p.id
      WHERE p.group_id IN (${placeholders(gs.length)}) AND pm.member_id IN (${placeholders(ids.length)})`)
          .bind(...gs.map(g => g.id), ...ids)
          .all<PersonRow>()
      ).results
    : [];
  for (const g of gs) {
    const p = people.find(x => x.group_id === g.id);
    const manages = mine.some(m => m.group_id === g.pl_group && m.is_admin) || !!p?.is_admin;
    let token = p?.token || null;
    // No invitation to open: the Potluck account is enough. The personal link is made on the first visit.
    if (p && p.active && !token) {
      token = rid();
      await env.DB.prepare('UPDATE people SET token=?, invite=NULL, joined=COALESCE(joined,?) WHERE id=?').bind(token, now(), p.id).run();
    }
    out.get(g.pl_group as string)?.push({
      id: g.id,
      name: g.name,
      date: g.date,
      budget: g.budget,
      edition: g.edition,
      ...(p && p.active && token ? { me: token } : {}),
      ...(manages ? { admin: g.admin } : {}),
    });
  }
  return out;
}
/** My Potluck groups and their exchanges. */
export async function myGroups(env: Env, acc: PlAccount, lang: Lang): Promise<MyGroup[]> {
  const mine = await plMembers(env, acc);
  if (!mine.length || !env.PL) return [];
  const gids = [...new Set(mine.map(m => m.group_id))];
  const names = (
    await env.PL.prepare(`SELECT id, name FROM groups WHERE id IN (${placeholders(gids.length)})`)
      .bind(...gids)
      .all<{ id: string; name: string }>()
  ).results;
  const exchanges = await exchangesOf(env, gids, mine);
  return names
    .map(g => ({ id: g.id, name: g.name, admin: mine.some(m => m.group_id === g.id && m.is_admin), exchanges: exchanges.get(g.id) || [] }))
    .sort((a, b) => a.name.localeCompare(b.name, locale(lang)));
}

/** GET /api/groups/:gid: the group's members, couples and families (from Potluck), and its exchanges. */
export async function groupView(env: Env, req: Request, gid: string): Promise<Response> {
  return json(await readGroup(env, await needAccount(env, req), gid));
}
async function readGroup(env: Env, acc: PlAccount, gid: string): Promise<GroupView> {
  const me = await memberOf(env, acc, gid);
  const PL = env.PL as D1Database;
  const g =
    (await PL.prepare('SELECT id, name FROM groups WHERE id=?').bind(gid).first<{ id: string; name: string }>()) ||
    refuse(404, 'group.gone');
  const members = (
    await PL.prepare(`SELECT m.id, m.name, m.last_seen, (m.email IS NOT NULL OR m.account_id IS NOT NULL) account,
      (SELECT partner_id FROM partners WHERE member_id=m.id) partner, EXISTS(SELECT 1 FROM guardians WHERE child_id=m.id) child,
      (SELECT group_concat(family_id) FROM member_families WHERE member_id=m.id) fams
    FROM members m WHERE m.group_id=? AND m.active=1 AND m.in_memory=0 ORDER BY m.name`)
      .bind(gid)
      .all<{
        id: string;
        name: string;
        last_seen: string | null;
        account: number;
        partner: string | null;
        child: number;
        fams: string | null;
      }>()
  ).results;
  const families = (
    await PL.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name').bind(gid).all<{ id: string; name: string }>()
  ).results;
  const all = await plMembers(env, acc),
    images = await memberImages(env, gid);
  return {
    id: g.id,
    name: g.name,
    admin: !!me.is_admin,
    me: me.id,
    families,
    members: members.map(
      (m): GroupMember => ({
        id: m.id,
        name: m.name,
        partner: m.partner,
        families: m.fams ? m.fams.split(',') : [],
        child: !!m.child,
        account: !!m.account,
        image: images[m.id] || null,
        ...(me.is_admin ? { lastSeen: m.last_seen } : {}),
      }),
    ),
    exchanges: (await exchangesOf(env, [gid], all)).get(gid) || [],
  };
}

export interface GroupExchangeBody {
  name?: unknown;
  date?: unknown;
  budget?: unknown;
  message?: unknown;
  members?: unknown; // ids of the members who take part
  manualDraw?: unknown; // the draw was made elsewhere
  noMutual?: unknown; // no reciprocity
  reserveFrom?: unknown; // YYYY-MM-DD: before it, one reserves only in the list of the person one drew
  families?: unknown; // the group's families whose members do not draw each other
  hideLists?: unknown;
  taxes?: unknown;
  taxRegion?: unknown;
  taxRate?: unknown;
}
/** POST /api/groups/:gid/exchanges: a manager creates an exchange; its people are members of the group.
 *  Couples and families are never copied: the draw reads them from Potluck (Potluck's partners never draw each other,
 *  nor do members of the families chosen here). */
export async function createGroupExchange(env: Env, req: Request, gid: string, b: GroupExchangeBody): Promise<Response> {
  const acc = await needAccount(env, req);
  const view = await readGroup(env, acc, gid);
  if (!view.admin) fail(403, 'group.managersCreate');
  const name = clip(b.name, 80) || fail(400, 'exchange.nameRequired');
  const ids = new Set(Array.isArray(b.members) ? b.members.map(String) : []);
  const chosen = view.members.filter(m => ids.has(m.id));
  if (chosen.length < 2) fail(400, 'exchange.needTwo');
  const opts: Opts = {
    noSpouse: true,
    noMutual: !!b.noMutual,
    noRepeat: false,
    hideLists: !!b.hideLists,
    openJoin: false,
    selfExcl: true,
    manualDraw: !!b.manualDraw,
    reserveFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(b.reserveFrom ?? '')) ? String(b.reserveFrom) : null,
    families: (Array.isArray(b.families) ? b.families.map(String) : []).filter(f => view.families.some(x => x.id === f)),
    ...cleanRule(b),
  };
  const g = { id: rid(9), admin: rid(), join_code: rid(9) };
  const pid = new Map(chosen.map(m => [m.id, rid(9)]));
  const stmts = [
    env.DB.prepare(
      'INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created,pl_group) VALUES (?,?,?,?,?,?,?,?,?,?)',
    ).bind(g.id, g.admin, g.join_code, name, clip(b.date, 10), clip(b.budget, 30), clip(b.message, 500), JSON.stringify(opts), now(), gid),
  ];
  // Whoever creates the exchange organizes it; if they do not take part, they are in it anyway, inactive.
  if (!pid.has(view.me)) {
    const me =
      (await env.PL?.prepare('SELECT name FROM members WHERE id=?').bind(view.me).first<{ name: string }>())?.name ||
      t(await requestLang(env, req), 'person.organizer');
    const id = rid(9);
    stmts.push(
      env.DB.prepare('INSERT INTO people (id,group_id,name,active,is_admin,pos) VALUES (?,?,?,0,1,0)').bind(id, g.id, me),
      memberStmt(env, id, view.me, me),
    );
  }
  chosen.forEach((m, i) => {
    const id = pid.get(m.id) as string;
    stmts.push(
      env.DB.prepare('INSERT INTO people (id,group_id,name,active,is_admin,pos) VALUES (?,?,?,1,?,?)').bind(
        id,
        g.id,
        m.name,
        m.id === view.me ? 1 : 0,
        i + 1,
      ),
      memberStmt(env, id, m.id, m.name),
    );
  });
  await env.DB.batch(stmts);
  return json({ id: g.id, admin: g.admin, name });
}
