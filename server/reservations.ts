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
import { ANSWER_DAYS, ASK_AGAIN_DAYS, CANCEL_FREES } from './rules.ts';

export type HolderKind = 'account' | 'link' | 'person';
export interface Holder {
  kind: HolderKind;
  id: string;
}
export type NoticeKind = 'removed' | 'released' | 'exchange';

const HELD_BY = 'holder_kind=? AND holder_id=?';
/** What freeing an idea writes. A request to free it belongs to the reservation: it goes with it. */
export const FREE = 'holder_kind=NULL, holder_id=NULL, exchange=NULL, reserved_at=NULL, asked_at=NULL, refused_at=NULL';
/** A request without an answer. */
const OPEN = 'asked_at IS NOT NULL AND refused_at IS NULL';
const ago = (days: number): string => new Date(Date.now() - days * 864e5).toISOString();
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

// ---------- asking for a taken idea (server/rules.ts, rule 4) ----------
// Who may ask is checked by the caller. The rest is in each WHERE: of a no and a freeing at the same instant, one wins.

/** Asks whoever has an idea to free it. Their name as a holder, for the one call that opens the request, to tell them;
 *  'waiting' when one is open already: nothing changes, its date neither. Null when the idea is free or received, held by
 *  who asks, or refused less than ASK_AGAIN_DAYS ago. */
export async function ask(db: D1Database, idea: string, by: Holder): Promise<Holder | 'waiting' | null> {
  const opened = await db
    .prepare(
      `UPDATE gift_ideas SET asked_at=?, refused_at=NULL WHERE id=? AND received_on IS NULL AND holder_kind IS NOT NULL
        AND NOT (${HELD_BY}) AND (asked_at IS NULL OR refused_at<=?) RETURNING holder_kind kind, holder_id id`,
    )
    .bind(new Date().toISOString(), idea, by.kind, by.id, ago(ASK_AGAIN_DAYS))
    .first<Holder>();
  if (opened) return opened;
  const open = await db
    .prepare(`SELECT 1 FROM gift_ideas WHERE id=? AND received_on IS NULL AND NOT (${HELD_BY}) AND ${OPEN}`)
    .bind(idea, by.kind, by.id)
    .first();
  return open ? 'waiting' : null;
}

/** The holder answers: yes frees the idea, no keeps it. False when no request waits for them (any more). */
export async function answer(db: D1Database, idea: string, who: Holder, yes: boolean): Promise<boolean> {
  const r = await db
    .prepare(`UPDATE gift_ideas SET ${yes ? FREE : 'refused_at=?'} WHERE id=? AND received_on IS NULL AND ${HELD_BY} AND ${OPEN}`)
    .bind(...(yes ? [] : [new Date().toISOString()]), idea, who.kind, who.id)
    .run();
  return r.meta.changes === 1;
}

/** Frees an idea asked for ANSWER_DAYS ago or more, without an answer, and tells whoever had it. False otherwise, and then
 *  nobody is told: both statements ask for the same thing, in one transaction. */
export async function force(db: D1Database, idea: string, by: Holder): Promise<boolean> {
  const where = 'i.id=? AND i.asked_at<=? AND i.refused_at IS NULL AND NOT (i.holder_kind=? AND i.holder_id=?)',
    binds = [idea, ago(ANSWER_DAYS), by.kind, by.id];
  const [, freed] = await db.batch([
    tell(db, 'released', where, ...binds),
    db.prepare(`UPDATE gift_ideas AS i SET ${FREE} WHERE i.received_on IS NULL AND ${where}`).bind(...binds),
  ]);
  return freed.meta.changes === 1;
}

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
