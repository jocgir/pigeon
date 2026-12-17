// Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.
// Les règles des groupes, les mêmes dans chaque app de descaps.ca : qui en fait partie, qui les gère, les membres,
// les couples, les parents responsables et les familles. Elles lisent et écrivent la base des groupes (celle de
// Potluck) ; chaque app y ajoute ce qui lui est propre (les plats et les besoins alimentaires pour Potluck, les piges
// pour Pigeon) et rend les réponses à sa façon. Un refus est lancé comme Refus(statut, message).
//
// Un groupe a un propriétaire (le compte qui l'a créé, groups.created_by) et des gestionnaires (members.is_admin),
// les mêmes dans toutes les apps. Seul le propriétaire peut retirer le rôle de gestionnaire au propriétaire,
// le désactiver ou le retirer du groupe.
import { refuse, now, rid, clip, normEmail, validEmail, marks, DEFAULT_CATEGORIES } from './outils.ts';
import { freezePast, familyMap } from './figer.ts';
import type { Account, Ctx, GroupRow, MemberRow, MemberChange, FamilyChange, GroupView } from './types.ts';

export const MAX_MEMBERS = 200;
export const MAX_FAMILIES = 20;

// ---------- qui fait partie du groupe, qui le gère ----------

/** Un membre appartient à un compte par son lien personnel (account_id) ou par son courriel confirmé. */
export const MINE = '(m.account_id=?1 OR (m.email IS NOT NULL AND m.email=?2))';
/** Mon adhésion à un groupe (membre actif), ou un refus. Ne note pas la connexion : chaque app le fait. */
export async function membership(db: D1Database, a: Account, groupId: string): Promise<Ctx> {
  const m = await db.prepare(`SELECT m.* FROM members m WHERE m.group_id=?3 AND m.active=1 AND ${MINE} ORDER BY (m.account_id=?1) DESC LIMIT 1`)
    .bind(a.id, a.email, groupId).first<MemberRow>();
  if (!m) return refuse(403, 'Tu ne fais pas partie de ce groupe. Demande une invitation à son organisateur.');
  const g = await db.prepare('SELECT * FROM groups WHERE id=?').bind(groupId).first<GroupRow>();
  if (!g) return refuse(404, 'Ce groupe n\'existe plus');
  return { m, g };
}
/** Mes groupes (où je suis un membre actif), avec mon rôle. */
export async function myGroups(db: D1Database, a: Account): Promise<{ id: string; name: string; member: string; admin: boolean; owner: boolean }[]> {
  const rows = (await db.prepare(`SELECT g.id, g.name, g.created_by, m.id mid, m.is_admin, m.account_id FROM members m JOIN groups g ON g.id=m.group_id
    WHERE m.active=1 AND ${MINE} ORDER BY g.name COLLATE NOCASE`).bind(a.id, a.email)
    .all<{ id: string; name: string; created_by: string | null; mid: string; is_admin: number; account_id: string | null }>()).results;
  const seen = new Set<string>();
  return rows.filter(r => !seen.has(r.id) && !!seen.add(r.id))
    .map(r => ({ id: r.id, name: r.name, member: r.mid, admin: !!r.is_admin, owner: !!r.created_by && r.created_by === a.id }));
}
export const needAdmin = (m: Pick<MemberRow, 'is_admin'>): void => { if (!m.is_admin) refuse(403, 'Réservé aux organisateurs du groupe'); };
/** Le propriétaire : le membre lié au compte qui a créé le groupe. */
export const isOwner = (g: Pick<GroupRow, 'created_by'>, m: Pick<MemberRow, 'account_id'>): boolean => !!g.created_by && m.account_id === g.created_by;
export async function memberOf(db: D1Database, groupId: string, id: string): Promise<MemberRow> {
  const p = await db.prepare('SELECT * FROM members WHERE id=? AND group_id=?').bind(id, groupId).first<MemberRow>();
  if (!p) return refuse(404, 'Membre introuvable');
  return p;
}
export const adminCount = async (db: D1Database, groupId: string): Promise<number> =>
  (await db.prepare('SELECT COUNT(*) n FROM members WHERE group_id=? AND is_admin=1 AND active=1 AND email IS NOT NULL').bind(groupId).first<{ n: number }>())!.n;
export const isGuardian = async (db: D1Database, parentId: string, childId: string): Promise<boolean> =>
  !!(await db.prepare('SELECT 1 FROM guardians WHERE child_id=? AND parent_id=?').bind(childId, parentId).first());
export const isPartner = async (db: D1Database, a: string, b: string): Promise<boolean> =>
  !!(await db.prepare('SELECT 1 FROM partners WHERE member_id=? AND partner_id=?').bind(a, b).first());
/** Gère les entrées d'un autre membre : parent responsable de cet enfant, ou son conjoint. */
export const actsFor = async (db: D1Database, actorId: string, memberId: string): Promise<boolean> =>
  (await isGuardian(db, actorId, memberId)) || (await isPartner(db, actorId, memberId));

// ---------- les membres ----------

/** Le nom et le courriel d'un membre, validés ; un courriel ne sert qu'à un membre par groupe. */
export async function memberFields(db: D1Database, groupId: string, body: { name?: unknown; email?: unknown }, id?: string): Promise<{ name: string; email: string | null }> {
  const name = clip(body.name, 60);
  if (!name) return refuse(400, 'Il faut un nom');
  const email = body.email ? normEmail(body.email) : null;
  if (email && !validEmail(email)) refuse(400, 'Ce courriel ne semble pas valide');
  if (email) {
    const other = await db.prepare('SELECT name FROM members WHERE group_id=? AND email=? AND id<>?').bind(groupId, email, id || '').first<{ name: string }>();
    if (other) refuse(409, `Ce courriel est déjà utilisé par ${other.name}`);
  }
  return { name, email };
}
/** Ajoute un membre (gestionnaires). Un gestionnaire doit avoir un courriel. */
export async function addMember(db: D1Database, ctx: Ctx, body: { name?: unknown; email?: unknown; admin?: unknown }): Promise<{ id: string; name: string; email: string | null }> {
  needAdmin(ctx.m);
  const f = await memberFields(db, ctx.g.id, body);
  const n = (await db.prepare('SELECT COUNT(*) n FROM members WHERE group_id=?').bind(ctx.g.id).first<{ n: number }>())!.n;
  if (n >= MAX_MEMBERS) refuse(400, `Ce groupe a atteint ${MAX_MEMBERS} membres`);
  await freezePast(db, ctx.g.id);
  const id = rid(9);
  await db.prepare('INSERT INTO members (id,group_id,name,email,is_admin,active,created) VALUES (?,?,?,?,?,1,?)')
    .bind(id, ctx.g.id, f.name, f.email, body.admin && f.email ? 1 : 0, now()).run();
  return { id, ...f };
}
/**
 * Change un membre : soi-même (son nom), ou n'importe qui pour un gestionnaire (nom, courriel, rôle, actif,
 * « en mémoire », parents responsables, conjoint). Rend les instructions à exécuter ensemble ; l'app peut y
 * ajouter les siennes (ex. Potluck : besoins alimentaires, avatar) avant de les exécuter avec db.batch.
 */
export async function updateMemberStmts(db: D1Database, ctx: Ctx, id: string, body: MemberChange): Promise<D1PreparedStatement[]> {
  const p = await memberOf(db, ctx.g.id, id);
  const admin = !!ctx.m.is_admin;
  if (id !== ctx.m.id && !admin) needAdmin(ctx.m);
  if (admin) await freezePast(db, ctx.g.id);
  const f = await memberFields(db, ctx.g.id, { name: body.name ?? p.name, email: admin && body.email !== undefined ? body.email : p.email }, id);
  let isAdmin = p.is_admin, active = p.active, memory = p.in_memory;
  if (admin) {
    // « En mémoire » : seulement pour un ancien membre ; on ne peut plus le réactiver par erreur.
    if (body.memory !== undefined) { memory = body.memory ? 1 : 0; if (memory) { active = 0; isAdmin = 0; } }
    if (memory && body.active) refuse(400, 'Retire d\'abord la mention « en mémoire »');
    if (body.admin !== undefined) isAdmin = body.admin && f.email ? 1 : 0;
    if (body.active !== undefined) active = body.active ? 1 : 0;
    if (isOwner(ctx.g, p) && !isOwner(ctx.g, ctx.m) && (!isAdmin || !active || memory))
      refuse(403, 'Seul le propriétaire du groupe peut se retirer le rôle d\'organisateur ou se désactiver.');
    if (p.is_admin && p.active && p.email && (!isAdmin || !active || !f.email) && (await adminCount(db, ctx.g.id)) <= 1)
      refuse(400, 'Il doit rester au moins un organisateur');
  }
  const stmts = [db.prepare('UPDATE members SET name=?, email=?, is_admin=?, active=?, link_hash=CASE WHEN ?5=1 THEN link_hash END, in_memory=?7, account_id=CASE WHEN ?7=1 THEN NULL ELSE account_id END WHERE id=?6')
    .bind(f.name, memory ? null : f.email, isAdmin, active, active, id, memory)];
  if (admin && Array.isArray(body.parents)) {
    const ids = [...new Set(body.parents.map(String))].filter(x => x !== id).slice(0, 6);
    for (const x of ids) {
      const q = await memberOf(db, ctx.g.id, x);
      if (!q.active || !(q.email || q.account_id)) refuse(400, `${q.name} ne peut pas être responsable : il faut un membre actif qui se connecte`);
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
/** Conjoints (gestionnaires seulement) : défait les anciens liens des deux personnes, puis lie dans les deux sens. */
async function partnerStmts(db: D1Database, ctx: Ctx, id: string, partner: unknown): Promise<D1PreparedStatement[]> {
  const x = partner ? String(partner) : null;
  if (x === id) refuse(400, 'Une personne ne peut pas être son propre conjoint');
  if (x && !(await memberOf(db, ctx.g.id, x)).active) refuse(400, 'Le conjoint doit être un membre actif');
  const ids = x ? [id, x] : [id];
  return [
    db.prepare(`DELETE FROM partners WHERE member_id IN (${marks(ids.length)}) OR partner_id IN (${marks(ids.length)})`).bind(...ids, ...ids),
    ...(x ? [db.prepare('INSERT INTO partners (member_id,partner_id) VALUES (?,?),(?,?)').bind(id, x, x, id)] : [])
  ];
}
/**
 * Retire un membre (gestionnaires). S'il a un passé dans le groupe (des plats apportés, ou ce que l'app signale avec
 * `keep`, ex. une pige), il reste dans l'historique, inactif et sans accès ; sinon il disparaît.
 */
export async function removeMember(db: D1Database, ctx: Ctx, id: string, keep = false): Promise<{ kept: boolean }> {
  needAdmin(ctx.m);
  const p = await memberOf(db, ctx.g.id, id);
  if (isOwner(ctx.g, p)) refuse(403, 'Le propriétaire du groupe ne peut pas en être retiré.');
  if (p.is_admin && p.active && p.email && (await adminCount(db, ctx.g.id)) <= 1) refuse(400, 'Il doit rester au moins un organisateur');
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

// ---------- les familles, le nom, la création ----------

/** Remplace les familles du groupe (gestionnaires) : leur nom, leur ordre et leurs membres. */
export async function saveFamilies(db: D1Database, ctx: Ctx, families: unknown): Promise<void> {
  needAdmin(ctx.m);
  await freezePast(db, ctx.g.id);
  const list = (Array.isArray(families) ? families as FamilyChange[] : []).slice(0, MAX_FAMILIES);
  const current = (await db.prepare('SELECT id FROM families WHERE group_id=?').bind(ctx.g.id).all<{ id: string }>()).results.map(f => f.id);
  const memberIds = new Set((await db.prepare('SELECT id FROM members WHERE group_id=?').bind(ctx.g.id).all<{ id: string }>()).results.map(r => r.id));
  const keep = new Set<string>(), stmts: D1PreparedStatement[] = [];
  list.forEach((f, i) => {
    const name = clip(f.name, 40);
    if (!name) refuse(400, 'Chaque famille doit avoir un nom');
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
  if (!n) return refuse(400, 'Il faut un nom');
  await db.prepare('UPDATE groups SET name=? WHERE id=?').bind(n, ctx.g.id).run();
  return n;
}
/**
 * Un nouveau groupe : le groupe (son propriétaire est le compte), son premier membre (gestionnaire) et les
 * catégories de plats. Rend les instructions ; l'app y ajoute les siennes (ex. Potluck : le premier repas, la session).
 */
export function newGroupStmts(db: D1Database, o: { accountId: string; name: unknown; memberName: unknown; email?: string | null; mailKey?: string | null; mailFrom?: string | null }):
  { groupId: string; memberId: string; stmts: D1PreparedStatement[] } {
  const name = clip(o.name, 80), memberName = clip(o.memberName, 60);
  if (!name) refuse(400, 'Donne un nom à ton groupe');
  if (!memberName) refuse(400, 'Indique ton nom');
  const g = rid(9), m = rid(9), t = now();
  const stmts = [
    db.prepare('INSERT INTO groups (id,name,created,created_by,mail_key,mail_from) VALUES (?,?,?,?,?,?)').bind(g, name, t, o.accountId, o.mailKey ?? null, o.mailFrom ?? null),
    db.prepare('INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,created,last_seen) VALUES (?,?,?,?,?,1,1,?,?)').bind(m, g, memberName, o.email ?? null, o.accountId, t, t),
    ...DEFAULT_CATEGORIES.map(([n, em], i) => db.prepare('INSERT INTO categories (id,group_id,name,emoji,pos) VALUES (?,?,?,?,?)').bind(rid(6), g, n, em, i))
  ];
  return { groupId: g, memberId: m, stmts };
}

// ---------- lire un groupe pour le gérer ----------

export async function readGroup(db: D1Database, ctx: Ctx): Promise<GroupView> {
  const g = ctx.g.id, admin = !!ctx.m.is_admin;
  const [members, guards, pairs, fams] = await Promise.all([
    db.prepare('SELECT * FROM members WHERE group_id=? ORDER BY name COLLATE NOCASE').bind(g).all<MemberRow>(),
    db.prepare('SELECT x.child_id, x.parent_id FROM guardians x JOIN members c ON c.id=x.child_id WHERE c.group_id=?').bind(g).all<{ child_id: string; parent_id: string }>(),
    db.prepare('SELECT x.member_id, x.partner_id FROM partners x JOIN members p ON p.id=x.member_id WHERE p.group_id=?').bind(g).all<{ member_id: string; partner_id: string }>(),
    db.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name').bind(g).all<{ id: string; name: string }>()
  ]);
  const fam = await familyMap(db, g);
  const parentsOf: Record<string, string[]> = {};
  for (const x of guards.results) (parentsOf[x.child_id] ||= []).push(x.parent_id);
  const partnerOf = Object.fromEntries(pairs.results.map(x => [x.member_id, x.partner_id]));
  const owner = members.results.find(p => isOwner(ctx.g, p));
  return {
    id: g, name: ctx.g.name, me: ctx.m.id, admin, owner: owner?.id ?? null,
    families: fams.results.map(f => ({ id: f.id, name: f.name, members: Object.keys(fam).filter(id => fam[id].includes(f.id)) })),
    members: members.results.map(p => ({
      id: p.id, name: p.name, active: !!p.active, memory: !!p.in_memory, admin: !!p.is_admin, owner: p.id === owner?.id,
      partner: partnerOf[p.id] || null, parents: parentsOf[p.id] || [], families: fam[p.id] || [], canLogin: !!(p.email || p.account_id),
      ...(admin ? { email: p.email, lastSeen: p.last_seen, invited: p.invited, linked: !!p.account_id, linkPending: !!p.link_hash } : {})
    }))
  };
}
/** Crée un groupe pour un compte connecté (ex. depuis Pigeon) : le compte en est le propriétaire et le premier gestionnaire. */
export async function createGroup(db: D1Database, a: Account, body: { name?: unknown; memberName?: unknown }): Promise<{ id: string; member: string }> {
  const mine = (await db.prepare('SELECT COUNT(*) n FROM groups WHERE created_by=? AND created > ?').bind(a.id, new Date(Date.now() - 86400000).toISOString()).first<{ n: number }>())!.n;
  if (mine >= 10) refuse(429, 'Trop de groupes créés aujourd\'hui. Réessaie demain.');
  const n = newGroupStmts(db, { accountId: a.id, name: body.name, memberName: body.memberName, email: a.email });
  await db.batch(n.stmts);
  return { id: n.groupId, member: n.memberId };
}
