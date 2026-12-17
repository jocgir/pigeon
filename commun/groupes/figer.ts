// Copie de descaps-commun (groupes/). Ne pas modifier ici : modifier descaps-commun, puis recopier.
// Avant de changer les familles ou les membres, on fige la liste des repas passés qui en dépendent :
// un bébé ou un nouveau conjoint ne doit pas apparaître dans les repas d'avant son arrivée.
// C'est une règle de la base commune : toute app qui change un groupe la respecte.
import { fixedList, today, inPastList, dependsOnFamilies, type FamilyMap } from './audience.ts';
import type { MemberRow } from './types.ts';

export async function familyMap(db: D1Database, groupId: string): Promise<FamilyMap> {
  const rows = (await db.prepare('SELECT mf.member_id, mf.family_id FROM member_families mf JOIN families f ON f.id=mf.family_id WHERE f.group_id=?')
    .bind(groupId).all<{ member_id: string; family_id: string }>()).results;
  const map: FamilyMap = {};
  for (const r of rows) (map[r.member_id] ||= []).push(r.family_id);
  return map;
}
export async function freezePast(db: D1Database, groupId: string): Promise<void> {
  const evs = (await db.prepare('SELECT id, audience FROM events WHERE group_id=? AND date IS NOT NULL AND date < ?').bind(groupId, today())
    .all<{ id: string; audience: string | null; date: string | null }>()).results.filter(dependsOnFamilies);
  if (!evs.length) return;
  const members = (await db.prepare('SELECT id, active, in_memory FROM members WHERE group_id=?').bind(groupId)
    .all<Pick<MemberRow, 'id' | 'active' | 'in_memory'>>()).results;
  const fam = await familyMap(db, groupId);
  const stmts: D1PreparedStatement[] = [];
  for (const e of evs) {
    const ids = members.filter(p => inPastList(e, p, fam)).map(p => p.id);
    if (ids.length) stmts.push(db.prepare('UPDATE events SET audience=? WHERE id=?').bind(JSON.stringify(fixedList(ids)), e.id));
  }
  if (stmts.length) await db.batch(stmts);
}
