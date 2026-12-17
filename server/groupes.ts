// Pigeon starts from Potluck's groups: whoever is logged in sees their groups (members, couples, families,
// read in Potluck's database) and each group's piges. The managers of a group (members.is_admin) create
// and delete its piges, choosing who takes part among its members. Potluck's tables are only read here.
import type { GroupPige, GroupView, MyGroup, GroupMember, Opts } from '../shared/api.ts';
import { cleanRule } from '../shared/budget.ts';
import { json, fail, now, rid, clip } from './util.ts';
import { plAccount, plMembers, type PlAccount } from './potluck.ts';
import type { Env, GroupRow, PersonRow } from './types.ts';

const marks = (n: number): string => Array(n).fill('?').join(',');
type Mine = { id: string; group_id: string; is_admin: number };

/** The logged-in account, or 401 with where to log in. */
export async function needAccount(env: Env, req: Request): Promise<PlAccount> {
  return await plAccount(env, req) || fail(401, 'Connectez-vous avec votre compte Potluck.');
}
/** My membership in a Potluck group, or 403. */
async function memberOf(env: Env, acc: PlAccount, gid: string): Promise<Mine> {
  return (await plMembers(env, acc)).find(m => m.group_id === gid) || fail(403, 'Vous ne faites pas partie de ce groupe.');
}
/** The piges of these Potluck groups, with my tokens: personal when I take part, organizer when I manage. */
async function pigesOf(env: Env, gids: string[], mine: Mine[]): Promise<Map<string, GroupPige[]>> {
  const out = new Map<string, GroupPige[]>(gids.map(g => [g, []]));
  if (!gids.length) return out;
  const gs = (await env.DB.prepare(`SELECT * FROM groups WHERE pl_group IN (${marks(gids.length)}) ORDER BY COALESCE(date, created) DESC`).bind(...gids).all<GroupRow>()).results;
  if (!gs.length) return out;
  const ids = mine.map(m => m.id);
  const people = ids.length ? (await env.DB.prepare(`SELECT * FROM people WHERE group_id IN (${marks(gs.length)}) AND member_id IN (${marks(ids.length)})`)
    .bind(...gs.map(g => g.id), ...ids).all<PersonRow>()).results : [];
  for (const g of gs) {
    const p = people.find(x => x.group_id === g.id);
    const manages = mine.some(m => m.group_id === g.pl_group && m.is_admin) || !!p?.is_admin;
    let token = p?.token || null;
    // Pas d'invitation à ouvrir : le compte Potluck suffit. Le lien personnel est créé à la première visite.
    if (p && p.active && !token) {
      token = rid();
      await env.DB.prepare('UPDATE people SET token=?, invite=NULL, joined=COALESCE(joined,?) WHERE id=?').bind(token, now(), p.id).run();
    }
    out.get(g.pl_group as string)?.push({ id: g.id, name: g.name, date: g.date, budget: g.budget, edition: g.edition,
      ...(p && p.active && token ? { me: token } : {}), ...(manages ? { admin: g.admin } : {}) });
  }
  return out;
}
/** My Potluck groups and their piges. */
export async function myGroups(env: Env, acc: PlAccount): Promise<MyGroup[]> {
  const mine = await plMembers(env, acc);
  if (!mine.length || !env.PL) return [];
  const gids = [...new Set(mine.map(m => m.group_id))];
  const names = (await env.PL.prepare(`SELECT id, name FROM groups WHERE id IN (${marks(gids.length)})`).bind(...gids).all<{ id: string; name: string }>()).results;
  const piges = await pigesOf(env, gids, mine);
  return names.map(g => ({ id: g.id, name: g.name, admin: mine.some(m => m.group_id === g.id && m.is_admin), piges: piges.get(g.id) || [] }))
    .sort((a, b) => a.name.localeCompare(b.name, 'fr'));
}

/** GET /api/groupes/:gid : the group's members, couples and families (from Potluck), and its piges. */
export async function groupView(env: Env, req: Request, gid: string): Promise<Response> {
  return json(await readGroup(env, await needAccount(env, req), gid));
}
async function readGroup(env: Env, acc: PlAccount, gid: string): Promise<GroupView> {
  const me = await memberOf(env, acc, gid);
  const PL = env.PL as D1Database;
  const g = await PL.prepare('SELECT id, name FROM groups WHERE id=?').bind(gid).first<{ id: string; name: string }>() || fail(404, 'Ce groupe n\'existe plus');
  const members = (await PL.prepare(`SELECT m.id, m.name, m.last_seen, (m.email IS NOT NULL OR m.account_id IS NOT NULL) account,
      (SELECT partner_id FROM partners WHERE member_id=m.id) partner, EXISTS(SELECT 1 FROM guardians WHERE child_id=m.id) child,
      (SELECT group_concat(family_id) FROM member_families WHERE member_id=m.id) fams
    FROM members m WHERE m.group_id=? AND m.active=1 AND m.in_memory=0 ORDER BY m.name`).bind(gid)
    .all<{ id: string; name: string; last_seen: string | null; account: number; partner: string | null; child: number; fams: string | null }>()).results;
  const families = (await PL.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name').bind(gid).all<{ id: string; name: string }>()).results;
  const all = await plMembers(env, acc);
  return {
    id: g.id, name: g.name, admin: !!me.is_admin, me: me.id, families,
    members: members.map((m): GroupMember => ({ id: m.id, name: m.name, partner: m.partner, families: m.fams ? m.fams.split(',') : [], child: !!m.child, account: !!m.account, ...(me.is_admin ? { lastSeen: m.last_seen } : {}) })),
    piges: (await pigesOf(env, [gid], all)).get(gid) || []
  };
}

export interface PigeBody {
  name?: unknown; date?: unknown; budget?: unknown; message?: unknown;
  members?: unknown;        // ids des membres qui participent
  manualDraw?: unknown;     // la pige a été faite ailleurs
  noMutual?: unknown;       // pas de réciprocité
  reserveFrom?: unknown;    // AAAA-MM-JJ : avant, on ne réserve que dans la liste de sa personne pigée
  families?: unknown;       // les familles du groupe dont les membres ne se pigent pas entre eux
  hideLists?: unknown;
  taxes?: unknown; taxRegion?: unknown; taxRate?: unknown;
}
/** POST /api/groupes/:gid/piges : a manager creates a pige; its people are members of the group.
 *  Couples and families are never copied: the draw reads them from Potluck (Potluck's partners never draw each other,
 *  nor do members of the families chosen here). */
export async function createPige(env: Env, req: Request, gid: string, b: PigeBody): Promise<Response> {
  const acc = await needAccount(env, req);
  const view = await readGroup(env, acc, gid);
  if (!view.admin) fail(403, 'Seuls les gestionnaires du groupe créent une pige.');
  const name = clip(b.name, 80) || fail(400, 'Donnez un nom à la pige');
  const ids = new Set(Array.isArray(b.members) ? b.members.map(String) : []);
  const chosen = view.members.filter(m => ids.has(m.id));
  if (chosen.length < 2) fail(400, 'Choisissez au moins deux participants.');
  const opts: Opts = { noSpouse: true, noMutual: !!b.noMutual, noRepeat: false, hideLists: !!b.hideLists, openJoin: false, selfExcl: true,
    manualDraw: !!b.manualDraw, reserveFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(b.reserveFrom ?? '')) ? String(b.reserveFrom) : null, families: (Array.isArray(b.families) ? b.families.map(String) : []).filter(f => view.families.some(x => x.id === f)), ...cleanRule(b) };
  const g = { id: rid(9), admin: rid(), join_code: rid(9) };
  const pid = new Map(chosen.map(m => [m.id, rid(9)]));
  const stmts = [env.DB.prepare('INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created,pl_group) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(g.id, g.admin, g.join_code, name, clip(b.date, 10), clip(b.budget, 30), clip(b.message, 500), JSON.stringify(opts), now(), gid)];
  // L'organisateur de la pige est celui qui la crée ; s'il n'y participe pas, il y est quand même, inactif.
  if (!pid.has(view.me)) {
    const me = (await env.PL?.prepare('SELECT name FROM members WHERE id=?').bind(view.me).first<{ name: string }>())?.name || 'Organisateur';
    stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,active,is_admin,member_id,pos) VALUES (?,?,?,0,1,?,0)').bind(rid(9), g.id, me, view.me));
  }
  chosen.forEach((m, i) => {
    stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,active,is_admin,member_id,pos) VALUES (?,?,?,1,?,?,?)')
      .bind(pid.get(m.id), g.id, m.name, m.id === view.me ? 1 : 0, m.id, i + 1));
  });
  await env.DB.batch(stmts);
  return json({ id: g.id, admin: g.admin, name });
}
