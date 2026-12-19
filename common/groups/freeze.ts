// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// Before families or members change, the guest list of every past meal that depends on them is frozen:
// a baby or a new partner must not show up in the meals before they arrived.
// It is a rule of the shared database: every app that changes a group follows it.
import { fixedList, today, inPastList, dependsOnFamilies, type FamilyMap } from './audience.ts';
import type { MemberRow } from './types.ts';

/** member id → ids of their families in a group. */
export async function familyMap(db: D1Database, groupId: string): Promise<FamilyMap> {
  const rows = (await db.prepare('SELECT mf.member_id, mf.family_id FROM member_families mf JOIN families f ON f.id=mf.family_id WHERE f.group_id=?')
    .bind(groupId).all<{ member_id: string; family_id: string }>()).results;
  const map: FamilyMap = {};
  for (const r of rows) (map[r.member_id] ||= []).push(r.family_id);
  return map;
}
/** Freezes the guest list of the group's past meals that still depend on its families or members. */
export async function freezePast(db: D1Database, groupId: string): Promise<void> {
  const evs = (await db.prepare('SELECT id, audience FROM events WHERE group_id=? AND date IS NOT NULL AND date < ?').bind(groupId, today())
    .all<{ id: string; audience: string | null; date: string | null }>()).results.filter(dependsOnFamilies);
  if (!evs.length) return;
  const members = (await db.prepare('SELECT id, active, in_memory FROM members WHERE group_id=?').bind(groupId)
    .all<Pick<MemberRow, 'id' | 'active' | 'in_memory'>>()).results;
  const familiesOf = await familyMap(db, groupId);
  const stmts: D1PreparedStatement[] = [];
  for (const e of evs) {
    const ids = members.filter(p => inPastList(e, p, familiesOf)).map(p => p.id);
    if (ids.length) stmts.push(db.prepare('UPDATE events SET audience=? WHERE id=?').bind(JSON.stringify(fixedList(ids)), e.id));
  }
  if (stmts.length) await db.batch(stmts);
}
