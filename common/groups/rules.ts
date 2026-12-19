// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// The group rules, the same in every app of descaps.ca: who belongs, who manages, members, couples,
// responsible parents and families. They read and write the group database (Potluck's); each app adds what is
// its own (dishes and dietary needs for Potluck, gift draws for Pigeon) and returns the answers its own way.
// A refusal is thrown as Refusal(status, key, params): a message key from messages.ts, shown in the person's language.
//
// A group has an owner (the account that created it, groups.created_by) and managers (members.is_admin),
// the same in every app. Only the owner can take the manager role away from the owner, deactivate them or
// remove them from the group.
import { refuse, now, rid, clip, normEmail, validEmail, placeholders, defaultCategories } from './utils.ts';
import { freezePast, familyMap } from './freeze.ts';
import { DEFAULT_LANG, type Lang } from './messages.ts';
import type { Account, Ctx, GroupRow, MemberRow, MemberChange, FamilyChange, GroupView } from './types.ts';

export const MAX_MEMBERS = 200;
export const MAX_FAMILIES = 20;

// ---------- who belongs to the group, who manages it ----------

/** A member belongs to an account by their personal link (account_id) or by their confirmed email. */
export const MINE = '(m.account_id=?1 OR (m.email IS NOT NULL AND m.email=?2))';
/** My membership in a group (active member), or a refusal. Does not record the login: each app does. */
export async function membership(db: D1Database, a: Account, groupId: string): Promise<Ctx> {
  const m = await db.prepare(`SELECT m.* FROM members m WHERE m.group_id=?3 AND m.active=1 AND ${MINE} ORDER BY (m.account_id=?1) DESC LIMIT 1`)
    .bind(a.id, a.email, groupId).first<MemberRow>();
  if (!m) return refuse(403, 'group.notMember');
  const g = await db.prepare('SELECT * FROM groups WHERE id=?').bind(groupId).first<GroupRow>();
  if (!g) return refuse(404, 'group.gone');
  return { m, g };
}
/** My groups (where I am an active member), with my role. */
export async function myGroups(db: D1Database, a: Account): Promise<{ id: string; name: string; member: string; admin: boolean; owner: boolean }[]> {
  const rows = (await db.prepare(`SELECT g.id, g.name, g.created_by, m.id mid, m.is_admin, m.account_id FROM members m JOIN groups g ON g.id=m.group_id
    WHERE m.active=1 AND ${MINE} ORDER BY g.name COLLATE NOCASE`).bind(a.id, a.email)
    .all<{ id: string; name: string; created_by: string | null; mid: string; is_admin: number; account_id: string | null }>()).results;
  const seen = new Set<string>();
  return rows.filter(r => !seen.has(r.id) && !!seen.add(r.id))
    .map(r => ({ id: r.id, name: r.name, member: r.mid, admin: !!r.is_admin, owner: !!r.created_by && r.created_by === a.id }));
}
export const needAdmin = (m: Pick<MemberRow, 'is_admin'>): void => { if (!m.is_admin) refuse(403, 'group.adminOnly'); };
/** The owner: the member linked to the account that created the group. */
export const isOwner = (g: Pick<GroupRow, 'created_by'>, m: Pick<MemberRow, 'account_id'>): boolean => !!g.created_by && m.account_id === g.created_by;
export async function memberOf(db: D1Database, groupId: string, id: string): Promise<MemberRow> {
  const p = await db.prepare('SELECT * FROM members WHERE id=? AND group_id=?').bind(id, groupId).first<MemberRow>();
  if (!p) return refuse(404, 'member.notFound');
  return p;
}
export const adminCount = async (db: D1Database, groupId: string): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) n FROM members WHERE group_id=? AND is_admin=1 AND active=1 AND email IS NOT NULL').bind(groupId).first<{ n: number }>())!.n;
export const isGuardian = async (db: D1Database, parentId: string, childId: string): Promise<boolean> =>
  !!(await db.prepare('SELECT 1 FROM guardians WHERE child_id=? AND parent_id=?').bind(childId, parentId).first());
export const isPartner = async (db: D1Database, a: string, b: string): Promise<boolean> =>
  !!(await db.prepare('SELECT 1 FROM partners WHERE member_id=? AND partner_id=?').bind(a, b).first());
/** Manages another member's entries: responsible parent of that child, or their partner. */
export const actsFor = async (db: D1Database, actorId: string, memberId: string): Promise<boolean> =>
  (await isGuardian(db, actorId, memberId)) || (await isPartner(db, actorId, memberId));

// ---------- members ----------

/** A member's name and email, validated; an email belongs to one member per group. */
export async function memberFields(db: D1Database, groupId: string, body: { name?: unknown; email?: unknown }, id?: string): Promise<{ name: string; email: string | null }> {
  const name = clip(body.name, 60);
  if (!name) return refuse(400, 'member.nameRequired');
  const email = body.email ? normEmail(body.email) : null;
  if (email && !validEmail(email)) refuse(400, 'member.emailInvalid');
  if (email) {
    const other = await db.prepare('SELECT name FROM members WHERE group_id=? AND email=? AND id<>?').bind(groupId, email, id || '').first<{ name: string }>();
    if (other) refuse(409, 'member.emailTaken', { name: other.name });
  }
  return { name, email };
}
/** Adds a member (managers). A manager must have an email. */
export async function addMember(db: D1Database, ctx: Ctx, body: { name?: unknown; email?: unknown; admin?: unknown }): Promise<{ id: string; name: string; email: string | null }> {
  needAdmin(ctx.m);
  const f = await memberFields(db, ctx.g.id, body);
  const n = (await db.prepare('SELECT COUNT(*) n FROM members WHERE group_id=?').bind(ctx.g.id).first<{ n: number }>())!.n;
  if (n >= MAX_MEMBERS) refuse(400, 'group.full', { max: MAX_MEMBERS });
  await freezePast(db, ctx.g.id);
  const id = rid(9);
  await db.prepare('INSERT INTO members (id,group_id,name,email,is_admin,active,created) VALUES (?,?,?,?,?,1,?)')
    .bind(id, ctx.g.id, f.name, f.email, body.admin && f.email ? 1 : 0, now()).run();
  return { id, ...f };
}
/**
 * Changes a member: oneself (one's name), or anyone for a manager (name, email, role, active, "in memory",
 * responsible parents, partner). Returns the statements to run together; the app may add its own
 * (e.g. Potluck: dietary needs, avatar) before running them with db.batch.
 */
export async function updateMemberStmts(db: D1Database, ctx: Ctx, id: string, body: MemberChange): Promise<D1PreparedStatement[]> {
  const p = await memberOf(db, ctx.g.id, id);
  const admin = !!ctx.m.is_admin;
  if (id !== ctx.m.id && !admin) needAdmin(ctx.m);
  if (admin) await freezePast(db, ctx.g.id);
  const f = await memberFields(db, ctx.g.id, { name: body.name ?? p.name, email: admin && body.email !== undefined ? body.email : p.email }, id);
  let isAdmin = p.is_admin, active = p.active, memory = p.in_memory;
  if (admin) {
    // "In memory": only for a former member; they can no longer be reactivated by mistake.
    if (body.memory !== undefined) { memory = body.memory ? 1 : 0; if (memory) { active = 0; isAdmin = 0; } }
    if (memory && body.active) refuse(400, 'member.unsetMemoryFirst');
    if (body.admin !== undefined) isAdmin = body.admin && f.email ? 1 : 0;
    if (body.active !== undefined) active = body.active ? 1 : 0;
    if (isOwner(ctx.g, p) && !isOwner(ctx.g, ctx.m) && (!isAdmin || !active || memory))
      refuse(403, 'member.ownerOnly');
    if (p.is_admin && p.active && p.email && (!isAdmin || !active || !f.email) && (await adminCount(db, ctx.g.id)) <= 1)
      refuse(400, 'member.lastAdmin');
  }
  const stmts = [db.prepare('UPDATE members SET name=?, email=?, is_admin=?, active=?, link_hash=CASE WHEN ?5=1 THEN link_hash END, in_memory=?7, account_id=CASE WHEN ?7=1 THEN NULL ELSE account_id END WHERE id=?6')
    .bind(f.name, memory ? null : f.email, isAdmin, active, active, id, memory)];
  if (admin && Array.isArray(body.parents)) {
    const ids = [...new Set(body.parents.map(String))].filter(x => x !== id).slice(0, 6);
    for (const x of ids) {
      const q = await memberOf(db, ctx.g.id, x);
      if (!q.active || !(q.email || q.account_id)) refuse(400, 'member.parentCannotLogin', { name: q.name });
    }
    stmts.push(db.prepare('DELETE FROM guardians WHERE child_id=?').bind(id));
    for (const x of ids) stmts.push(db.prepare('INSERT INTO guardians (child_id,parent_id) VALUES (?,?)').bind(id, x));
  }
  if (admin && body.partner !== undefined) stmts.push(...(await partnerStmts(db, ctx, id, body.partner)));
  return stmts;
}
export async function updateMember(db: D1Database, ctx: Ctx, id: string, body: MemberChange): Promise<void> {
  await db.batch(await updateMemberStmts(db, ctx, id, body));
}
/** Partners (managers only): undoes both people's former links, then links them both ways. */
async function partnerStmts(db: D1Database, ctx: Ctx, id: string, partner: unknown): Promise<D1PreparedStatement[]> {
  const x = partner ? String(partner) : null;
  if (x === id) refuse(400, 'partner.self');
  if (x && !(await memberOf(db, ctx.g.id, x)).active) refuse(400, 'partner.inactive');
  const ids = x ? [id, x] : [id];
  return [
    db.prepare(`DELETE FROM partners WHERE member_id IN (${placeholders(ids.length)}) OR partner_id IN (${placeholders(ids.length)})`).bind(...ids, ...ids),
    ...(x ? [db.prepare('INSERT INTO partners (member_id,partner_id) VALUES (?,?),(?,?)').bind(id, x, x, id)] : [])
  ];
}
/**
 * Removes a member (managers). If they have a past in the group (dishes brought, or what the app flags with
 * `keep`, e.g. a gift draw), they stay in the history, inactive and without access; otherwise they disappear.
 */
export async function removeMember(db: D1Database, ctx: Ctx, id: string, keep = false): Promise<{ kept: boolean }> {
  needAdmin(ctx.m);
  const p = await memberOf(db, ctx.g.id, id);
  if (isOwner(ctx.g, p)) refuse(403, 'member.ownerStays');
  if (p.is_admin && p.active && p.email && (await adminCount(db, ctx.g.id)) <= 1) refuse(400, 'member.lastAdmin');
  await freezePast(db, ctx.g.id);
  const used = keep || (await db.prepare('SELECT COUNT(*) n FROM dishes WHERE member_id=?').bind(id).first<{ n: number }>())!.n > 0;
  const unpartner = db.prepare('DELETE FROM partners WHERE member_id=?1 OR partner_id=?1').bind(id);
  if (used) await db.batch([db.prepare('UPDATE members SET active=0, email=NULL, is_admin=0, account_id=NULL, link_hash=NULL WHERE id=?').bind(id), unpartner]);
  else await db.batch([
    db.prepare('DELETE FROM members WHERE id=?').bind(id),
    db.prepare('DELETE FROM guardians WHERE child_id=?1 OR parent_id=?1').bind(id),
    db.prepare('DELETE FROM member_families WHERE member_id=?').bind(id),
    unpartner
  ]);
  return { kept: used };
}

// ---------- families, name, creation ----------

/** Replaces the group's families (managers): their names, order and members. */
export async function saveFamilies(db: D1Database, ctx: Ctx, families: unknown): Promise<void> {
  needAdmin(ctx.m);
  await freezePast(db, ctx.g.id);
  const list = (Array.isArray(families) ? families as FamilyChange[] : []).slice(0, MAX_FAMILIES);
  const current = (await db.prepare('SELECT id FROM families WHERE group_id=?').bind(ctx.g.id).all<{ id: string }>()).results.map(f => f.id);
  const memberIds = new Set((await db.prepare('SELECT id FROM members WHERE group_id=?').bind(ctx.g.id).all<{ id: string }>()).results.map(r => r.id));
  const keep = new Set<string>(), stmts: D1PreparedStatement[] = [];
  list.forEach((f, i) => {
    const name = clip(f.name, 40);
    if (!name) refuse(400, 'family.nameRequired');
    const id = typeof f.id === 'string' && current.includes(f.id) ? f.id : rid(6);
    keep.add(id);
    stmts.push(db.prepare('INSERT INTO families (id,group_id,name,pos) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name, pos=excluded.pos').bind(id, ctx.g.id, name, i));
    stmts.push(db.prepare('DELETE FROM member_families WHERE family_id=?').bind(id));
    for (const mid of new Set(Array.isArray(f.members) ? f.members.map(String) : []))
      if (memberIds.has(mid)) stmts.push(db.prepare('INSERT INTO member_families (member_id,family_id) VALUES (?,?)').bind(mid, id));
  });
  for (const id of current) if (!keep.has(id)) stmts.push(
    db.prepare('DELETE FROM member_families WHERE family_id=?').bind(id),
    db.prepare('DELETE FROM families WHERE id=?').bind(id));
  if (stmts.length) await db.batch(stmts);
}
export async function renameGroup(db: D1Database, ctx: Ctx, name: unknown): Promise<string> {
  needAdmin(ctx.m);
  const n = clip(name, 80);
  if (!n) return refuse(400, 'member.nameRequired');
  await db.prepare('UPDATE groups SET name=? WHERE id=?').bind(n, ctx.g.id).run();
  return n;
}
/**
 * A new group: the group (its owner is the account), its first member (a manager) and the dish categories,
 * named in `lang` (French by default). Returns the statements; the app adds its own (e.g. Potluck: the first
 * meal, the session).
 */
export function newGroupStmts(db: D1Database, o: { accountId: string; name: unknown; memberName: unknown; email?: string | null; mailKey?: string | null; mailFrom?: string | null; lang?: Lang }):
  { groupId: string; memberId: string; stmts: D1PreparedStatement[] } {
  const name = clip(o.name, 80), memberName = clip(o.memberName, 60);
  if (!name) refuse(400, 'group.nameRequired');
  if (!memberName) refuse(400, 'member.yourNameRequired');
  const g = rid(9), m = rid(9), t = now();
  const stmts = [
    db.prepare('INSERT INTO groups (id,name,created,created_by,mail_key,mail_from) VALUES (?,?,?,?,?,?)').bind(g, name, t, o.accountId, o.mailKey ?? null, o.mailFrom ?? null),
    db.prepare('INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created,last_seen) VALUES (?,?,?,?,?,1,1,?,?)').bind(m, g, memberName, o.email ?? null, o.accountId, t, t),
    ...defaultCategories(o.lang ?? DEFAULT_LANG).map(([n, em], i) => db.prepare('INSERT INTO categories (id,group_id,name,emoji,pos) VALUES (?,?,?,?,?)').bind(rid(6), g, n, em, i))
  ];
  return { groupId: g, memberId: m, stmts };
}

// ---------- reading a group to manage it ----------

export async function readGroup(db: D1Database, ctx: Ctx): Promise<GroupView> {
  const g = ctx.g.id, admin = !!ctx.m.is_admin;
  const [members, guards, pairs, fams] = await Promise.all([
    db.prepare('SELECT * FROM members WHERE group_id=? ORDER BY name COLLATE NOCASE').bind(g).all<MemberRow>(),
    db.prepare('SELECT x.child_id, x.parent_id FROM guardians x JOIN members c ON c.id=x.child_id WHERE c.group_id=?').bind(g).all<{ child_id: string; parent_id: string }>(),
    db.prepare('SELECT x.member_id, x.partner_id FROM partners x JOIN members p ON p.id=x.member_id WHERE p.group_id=?').bind(g).all<{ member_id: string; partner_id: string }>(),
    db.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name').bind(g).all<{ id: string; name: string }>()
  ]);
  const familiesOf = await familyMap(db, g);
  const parentsOf: Record<string, string[]> = {};
  for (const x of guards.results) (parentsOf[x.child_id] ||= []).push(x.parent_id);
  const partnerOf = Object.fromEntries(pairs.results.map(x => [x.member_id, x.partner_id]));
  const owner = members.results.find(p => isOwner(ctx.g, p));
  return {
    id: g, name: ctx.g.name, me: ctx.m.id, admin, owner: owner?.id ?? null,
    families: fams.results.map(f => ({ id: f.id, name: f.name, members: Object.keys(familiesOf).filter(id => familiesOf[id].includes(f.id)) })),
    members: members.results.map(p => ({
      id: p.id, name: p.name, active: !!p.active, memory: !!p.in_memory, admin: !!p.is_admin, owner: p.id === owner?.id,
      partner: partnerOf[p.id] || null, parents: parentsOf[p.id] || [], families: familiesOf[p.id] || [], canLogin: !!(p.email || p.account_id),
      ...(admin ? { email: p.email, lastSeen: p.last_seen, invited: p.invited, linked: !!p.account_id, linkPending: !!p.link_hash } : {})
    }))
  };
}
/**
 * Creates a group for a logged-in account (e.g. from Pigeon): the account is its owner and first manager.
 * `lang` names the default dish categories.
 */
export async function createGroup(db: D1Database, a: Account, body: { name?: unknown; memberName?: unknown }, lang: Lang = DEFAULT_LANG): Promise<{ id: string; member: string }> {
  const mine = (await db.prepare('SELECT COUNT(*) n FROM groups WHERE created_by=? AND created > ?').bind(a.id, new Date(Date.now() - 86400000).toISOString()).first<{ n: number }>())!.n;
  if (mine >= 10) refuse(429, 'group.tooManyToday');
  const n = newGroupStmts(db, { accountId: a.id, name: body.name, memberName: body.memberName, email: a.email, lang });
  await db.batch(n.stmts);
  return { id: n.groupId, member: n.memberId };
}
