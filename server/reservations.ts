// COPY of Pochette's server/reservations.ts (github.com/jocgir/pochette): the two apps share these tables. Change it
// there and copy it here; test/reservations.test.ts compares them when both repositories are side by side.
// The reservation of an idea: one per idea, whoever asks and wherever from (Pochette, a personal link, an exchange of
// Pigeon). This module only needs the database. Pigeon has a copy of it (its server/reservations.ts), checked by its
// tests: change both. It passes its exchange (groups.id).
//
// Reserving is one UPDATE that asks for a free idea: of two people at the same instant, one changes a row and the other
// none. Never read first and write next.
//
// The holder is the person, not the place: a Pigeon participant signed in with an account must be passed as that account,
// or they would be « someone else » in Pochette; people.id is for a participant without one.
import { CANCEL_FREES } from './rules.ts';

export type HolderKind = 'account' | 'link' | 'person';
export interface Holder {
  kind: HolderKind;
  id: string;
}
export type NoticeKind = 'removed' | 'released' | 'exchange';

const HELD_BY = 'holder_kind=? AND holder_id=?';
const FREE = 'holder_kind=NULL, holder_id=NULL, exchange=NULL, reserved_at=NULL';
const newId = (): string => crypto.randomUUID();

/** Takes an idea. False when someone else has it, or when it is received or gone. Taking it twice changes nothing. */
export async function reserve(db: D1Database, idea: string, who: Holder, exchange: string | null = null): Promise<boolean> {
  const r = await db
    .prepare(
      `UPDATE gift_ideas SET exchange=CASE WHEN holder_kind IS NULL THEN ? ELSE exchange END,
        reserved_at=COALESCE(reserved_at, ?), holder_kind=?, holder_id=?
      WHERE id=? AND received_on IS NULL AND (holder_kind IS NULL OR (${HELD_BY}))`,
    )
    .bind(exchange, new Date().toISOString(), who.kind, who.id, idea, who.kind, who.id)
    .run();
  return r.meta.changes === 1;
}

/** Gives an idea back: free everywhere. Only whoever took it may; false for anyone else. */
export async function release(db: D1Database, idea: string, who: Holder): Promise<boolean> {
  const r = await db
    .prepare(`UPDATE gift_ideas SET ${FREE} WHERE id=? AND received_on IS NULL AND ${HELD_BY}`)
    .bind(idea, who.kind, who.id)
    .run();
  return r.meta.changes === 1;
}

/**
 * Tells whoever holds the ideas that match `where` (SQL on gift_ideas i). With no holder it adds nothing, and says so to
 * nobody: the caller runs it whether or not an idea is taken, so its answer cannot tell.
 * A removed idea is received or not: once received, there is nothing left to tell.
 */
export const tell = (db: D1Database, what: NoticeKind, where: string, ...binds: string[]): D1PreparedStatement =>
  db
    .prepare(
      `INSERT INTO gift_notices (id, holder_kind, holder_id, what, idea_id, title, list_name, own, exchange, created)
      SELECT ? || i.id, i.holder_kind, i.holder_id, ?, i.id, i.title, l.name, 1-l.child, i.exchange, ?
      FROM gift_ideas i JOIN gift_lists l ON l.id=i.list_id WHERE i.holder_kind IS NOT NULL AND i.received_on IS NULL AND ${where}`,
    )
    .bind(`${newId()}-`, what, new Date().toISOString(), ...binds);

/** Frees an idea whoever has it, and tells them. */
export const free = (db: D1Database, idea: string): D1PreparedStatement[] => [
  tell(db, 'released', 'i.id=?', idea),
  db.prepare(`UPDATE gift_ideas SET ${FREE} WHERE id=? AND received_on IS NULL`).bind(idea),
];

/** An exchange of Pigeon is cancelled: what was reserved in it is free again everywhere (server/rules.ts, rule 2). */
export async function cancelExchange(db: D1Database, exchange: string): Promise<void> {
  if (!CANCEL_FREES) return;
  await db.batch([
    tell(db, 'exchange', 'i.exchange=?', exchange),
    db.prepare(`UPDATE gift_ideas SET ${FREE} WHERE exchange=? AND received_on IS NULL`).bind(exchange),
  ]);
}

/** « I am giving it anyway », from a notice: takes the idea again, as it was taken. False when it is gone or taken. */
export async function takeAgain(db: D1Database, notice: string, who: Holder): Promise<boolean> {
  const n = await db
    .prepare(`SELECT idea_id, exchange FROM gift_notices WHERE id=? AND ${HELD_BY}`)
    .bind(notice, who.kind, who.id)
    .first<{ idea_id: string | null; exchange: string | null }>();
  if (!n?.idea_id || !(await reserve(db, n.idea_id, who, n.exchange))) return false;
  await dismiss(db, notice, who);
  return true;
}
export const dismiss = (db: D1Database, notice: string, who: Holder): Promise<unknown> =>
  db.prepare(`DELETE FROM gift_notices WHERE id=? AND ${HELD_BY}`).bind(notice, who.kind, who.id).run();
