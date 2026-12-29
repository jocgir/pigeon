// Running the draw, cancelling it, starting a new edition, and fixing it when someone joins or leaves.
//
// A draw made elsewhere (opts.manualDraw): the draw happened elsewhere, for example in Pikkado, and nobody
// knows who drew whom. Each participant then declares the person they drew (declareDraw), once. A person
// can only be declared once (unique index draws_receiver). The draw is complete (groups.drawn=1) when every
// active participant has declared theirs: each then gives to one person and receives from one person. The
// draw rules (spouses, exclusions…) do not apply: the draw is already made.
//
// The notes for the organizer (after someone joins or leaves) are message keys: the caller shows them in
// the request's language.
import type { Opts } from '../shared/api.ts';
import { solveDraw, allowedPair, shuffle, type PairSet } from '../shared/draw.ts';
import { now, fail, json, parseOpts } from './util.ts';
import { groupByAdmin, meByToken, peopleOf, personOf, drawMap, avoidSet, lastPairs, namesOf } from './access.ts';
import { refreshed } from './organizer.ts';
import { withTies } from './potluck.ts';
import { freeBetween, freeForDraw, keepForEdition } from './gifts.ts';
import type { Env, GroupRow, ReceiverBody } from './types.ts';
import type { MessageKey, Params } from './i18n.ts';

/** A note for the organizer about the draw, translated by the caller. */
export type Note = { key: MessageKey; params?: Params };

export const isManual = (g: GroupRow): boolean => !!parseOpts(g).manualDraw;
/** The rules for changing a draw already made: none for a declared draw, which happened elsewhere. */
const rules = (g: GroupRow): Opts => (isManual(g) ? { noSpouse: false, selfExcl: false } : parseOpts(g));

export async function runDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (isManual(g)) fail(409, 'draw.manualNoDraw');
  const people = await withTies(
    env,
    g,
    (await peopleOf(env, g.id)).filter(p => p.active),
  );
  if (people.length < 3) fail(400, 'draw.needThree');
  const opts = parseOpts(g);
  const last = await lastPairs(env, g, people);
  const avoid = await avoidSet(env, g.id);
  const map = solveDraw(people, opts, last, avoid);
  if (!map) {
    // Only say whether personal exclusions are what blocks it, never which ones.
    if (opts.selfExcl !== false && avoid.size && solveDraw(people, opts, last, null)) fail(409, 'draw.impossibleAvoid');
    fail(409, 'draw.impossible');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    ...Object.entries(map).map(([a, r]) => env.DB.prepare('INSERT INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, a, r)),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id),
    env.DB.prepare('UPDATE groups SET drawn=1 WHERE id=?').bind(g.id),
  ]);
  await freeForDraw(env, g);
  return refreshed(env, req);
}
/** Cancels the draw (or, for a declared draw, clears every declaration). */
export async function deleteDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id),
  ]);
  return refreshed(env, req);
}
/** The next edition: a new draw to make, by Pigeon (a declared draw is for one edition). */
export async function newEdition(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (!g.drawn) fail(400, 'draw.notYet');
  const opts = { ...parseOpts(g), manualDraw: false };
  await keepForEdition(env, g);
  await env.DB.batch([
    // Who each participant was in the edition that ends: « not the same person as last year » follows the members.
    env.DB.prepare(
      'INSERT OR IGNORE INTO edition_members (group_id, edition, person_id, member_id) SELECT ?, ?, pm.person_id, pm.member_id FROM people_members pm JOIN people p ON p.id=pm.person_id WHERE p.group_id=?',
    ).bind(g.id, g.edition, g.id),
    env.DB.prepare('UPDATE groups SET edition=edition+1, drawn=0, opts=? WHERE id=?').bind(JSON.stringify(opts), g.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id),
  ]);
  return refreshed(env, req);
}

// ---------- draw made elsewhere ----------
/** How many active participants have declared whom they drew. */
export async function declaredCount(env: Env, g: GroupRow): Promise<number> {
  const r = await env.DB.prepare(
    'SELECT COUNT(*) n FROM draws d JOIN people p ON p.id=d.giver WHERE d.group_id=? AND d.edition=? AND p.active=1',
  )
    .bind(g.id, g.edition)
    .first<{ n: number }>();
  return r?.n || 0;
}
/** A declared draw is complete (drawn=1) when every active participant has declared. */
const completeStmt = (env: Env, g: GroupRow): D1PreparedStatement =>
  env.DB.prepare(
    `UPDATE groups SET drawn = (
     (SELECT COUNT(*) FROM people WHERE group_id=?1 AND active=1) >= 2 AND
     (SELECT COUNT(*) FROM people WHERE group_id=?1 AND active=1) =
     (SELECT COUNT(*) FROM draws d JOIN people p ON p.id=d.giver AND p.active=1 JOIN people r ON r.id=d.receiver AND r.active=1
       WHERE d.group_id=?1 AND d.edition=?2)
   ) WHERE id=?1`,
  ).bind(g.id, g.edition);
export const refreshComplete = async (env: Env, g: GroupRow): Promise<void> => {
  await completeStmt(env, g).run();
};

/** « I drew… »: a participant declares whom they drew elsewhere. Once only: the organizer can clear it. */
export async function declareDraw(env: Env, req: Request, b: ReceiverBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (!isManual(g)) fail(409, 'draw.byPigeon');
  if (!p.active) fail(403, 'draw.notPlaying');
  const mine = await env.DB.prepare('SELECT receiver FROM draws WHERE group_id=? AND edition=? AND giver=?')
    .bind(g.id, g.edition, p.id)
    .first();
  if (mine) fail(409, 'draw.alreadyDeclared');
  const rid = String(b.receiver || '');
  if (rid === p.id) fail(400, 'draw.notYourself');
  const r = await personOf(env, g, rid);
  if (!r.active) fail(400, 'draw.receiverNotPlaying', { name: namesOf(r) });
  const taken = await env.DB.prepare('SELECT 1 FROM draws WHERE group_id=? AND edition=? AND receiver=?')
    .bind(g.id, g.edition, r.id)
    .first();
  // Rare, and only by mistake: someone else already declared the same person.
  if (taken) fail(409, 'draw.receiverTaken', { name: namesOf(r) });
  await env.DB.batch([env.DB.prepare('INSERT INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, p.id, r.id), completeStmt(env, g)]);
  return json({ ok: true });
}
/** The organizer clears someone's declaration (a mistake): they declare again. Never says whom they had drawn. */
export async function clearDeclaration(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (!isManual(g)) fail(409, 'draw.byPigeon');
  const p = await personOf(env, g, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, p.id),
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, p.id),
    completeStmt(env, g),
  ]);
  return refreshed(env, req);
}
/**
 * Someone leaves a declared draw (complete or not): A→P→B becomes A→B, as people do when someone drops out
 * (« take the person I had drawn »). If only part of the chain is known, the missing link is cleared
 * and its giver declares again. Returns the note for the organizer. The caller deactivates or removes P, then
 * calls refreshComplete.
 */
export async function leaveDeclared(env: Env, g: GroupRow, pid: string): Promise<Note | null> {
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid),
    b = map[pid];
  const name = namesOf(await personOf(env, g, pid));
  const stmts = [
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, pid, pid),
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid),
  ];
  let note: Note | null = null;
  if (a && b && a !== b) {
    stmts.push(
      env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
      env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a),
    );
    note = { key: 'note.leftChain', params: { name } };
  } else if (a) {
    stmts.push(env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, a));
    note =
      a === b
        ? // A and P had drawn each other: A has nobody left to give to.
          { key: 'note.leftMutual', params: { name } }
        : { key: 'note.leftRedeclare', params: { name } };
  }
  await env.DB.batch(stmts);
  return note;
}

// ---------- draw made by Pigeon ----------
/** Adds someone to a draw already made without redoing it: A→B becomes A→N→B. Returns the note for the organizer. */
export async function insertIntoDraw(env: Env, g: GroupRow, nid: string): Promise<Note> {
  const people = await withTies(
    env,
    g,
    (await peopleOf(env, g.id)).filter(p => p.active || p.id === nid),
  );
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const manual = isManual(g);
  const last: PairSet | null = manual ? null : await lastPairs(env, g, people);
  const opts = rules(g);
  const avoid = manual ? null : await avoidSet(env, g.id);
  const edges = shuffle(Object.entries(map).filter(([a]) => byId[a]));
  for (const [a, b] of edges) {
    const m = { ...map, [a]: nid, [nid]: b };
    if (allowedPair(byId, opts, last, avoid, m, a, nid) && allowedPair(byId, opts, last, avoid, m, nid, b)) {
      await env.DB.batch([
        env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(nid, g.id, g.edition, a),
        env.DB.prepare('INSERT OR REPLACE INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, nid, b),
        env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a),
        env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=? AND person=?').bind(a, b),
      ]);
      await freeBetween(env, g, byId[a], b);
      return { key: 'note.added', params: { name: namesOf(byId[nid]) } };
    }
  }
  await cancelDraw(env, g);
  return { key: 'note.addCancelled', params: { name: namesOf(byId[nid]) } };
}
/** Removes someone: A→P→B becomes A→B. Returns the note for the organizer. */
export async function removeFromDraw(env: Env, g: GroupRow, pid: string): Promise<Note> {
  const people = await withTies(
    env,
    g,
    (await peopleOf(env, g.id)).filter(p => p.active),
  );
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid),
    b = map[pid];
  const last = await lastPairs(env, g, people);
  const avoid = await avoidSet(env, g.id);
  if (a && b) {
    const m = { ...map, [a]: b };
    delete m[pid];
    if (people.length > 3 && allowedPair(byId, parseOpts(g), last, avoid, m, a, b)) {
      await env.DB.batch([
        // P's own pair goes first: B can only be received once.
        env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid),
        env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
        env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, pid, pid),
        env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a),
      ]);
      return { key: 'note.removed', params: { name: byId[pid] ? namesOf(byId[pid]) : '?' } };
    }
  }
  await cancelDraw(env, g);
  return { key: 'note.removeCancelled' };
}
async function cancelDraw(env: Env, g: GroupRow): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id),
  ]);
}
