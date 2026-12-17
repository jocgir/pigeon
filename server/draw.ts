// Running the draw, cancelling it, starting a new edition, and fixing it when someone joins or leaves.
//
// Pige manuelle (opts.manualDraw) : la pige a été faite ailleurs, par exemple dans Pikkado, et personne ne
// sait qui a pigé qui. Chaque participant indique alors la personne qu'il a pigée (declareDraw), une seule
// fois. Une personne ne peut être indiquée qu'une fois (index unique draws_receiver). La pige est complète
// (groups.drawn=1) quand chaque participant actif a indiqué la sienne : chacun donne alors à une personne et
// reçoit d'une personne. Les règles de pige (conjoints, exclusions…) ne s'appliquent pas : la pige est déjà faite.
import type { Opts } from '../shared/api.ts';
import { solveDraw, allowedPair, shuffle, type DrawMap } from '../shared/draw.ts';
import { now, fail, json, parseOpts } from './util.ts';
import { groupByAdmin, meByToken, peopleOf, personOf, drawMap, avoidSet } from './access.ts';
import { adminView } from './groups.ts';
import { withTies } from './potluck.ts';
import type { Env, GroupRow, ReceiverBody } from './types.ts';

export const isManual = (g: GroupRow): boolean => !!parseOpts(g).manualDraw;
/** The rules for changing a draw already made: none for a declared draw, which happened elsewhere. */
const rules = (g: GroupRow): Opts => isManual(g) ? { noSpouse: false, selfExcl: false } : parseOpts(g);

export async function runDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (isManual(g)) fail(409, 'En pige manuelle, chaque participant indique lui-même la personne qu\'il a pigée.');
  const people = await withTies(env, g, (await peopleOf(env, g.id)).filter(p => p.active));
  if (people.length < 3) fail(400, 'Il faut au moins trois participants actifs.');
  const opts = parseOpts(g);
  const last = await drawMap(env, g, g.edition - 1);
  const avoid = await avoidSet(env, g.id);
  const map = solveDraw(people, opts, last, avoid);
  if (!map) {
    // On dit seulement si ce sont les exclusions personnelles qui bloquent, jamais lesquelles.
    if (opts.selfExcl !== false && avoid.size && solveDraw(people, opts, last, null))
      fail(409, 'Les exclusions personnelles des participants rendent la pige impossible. Désactivez-les, ou assouplissez une autre règle (pas de réciprocité, pas la même personne que l\'an dernier, groupes d\'exclusion).');
    fail(409, 'Impossible de faire une pige qui respecte toutes les règles. Assouplissez une règle (pas de réciprocité, pas la même personne que l\'an dernier) ou revoyez les groupes d\'exclusion.');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    ...Object.entries(map).map(([a, r]) => env.DB.prepare('INSERT INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, a, r)),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id),
    env.DB.prepare('UPDATE groups SET drawn=1 WHERE id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}
/** Cancels the draw (or, for a declared draw, clears every declaration). */
export async function deleteDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}
/** The next edition: a new draw to make, by Pigeon (a declared draw is for one edition). */
export async function newEdition(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (!g.drawn) fail(400, 'La pige de cette édition n\'a pas encore été faite.');
  const opts = { ...parseOpts(g), manualDraw: false };
  await env.DB.batch([
    env.DB.prepare('UPDATE groups SET edition=edition+1, drawn=0, opts=? WHERE id=?').bind(JSON.stringify(opts), g.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}

// ---------- pige manuelle ----------
/** How many active participants have declared whom they drew. */
export async function declaredCount(env: Env, g: GroupRow): Promise<number> {
  const r = await env.DB.prepare('SELECT COUNT(*) n FROM draws d JOIN people p ON p.id=d.giver WHERE d.group_id=? AND d.edition=? AND p.active=1')
    .bind(g.id, g.edition).first<{ n: number }>();
  return r?.n || 0;
}
/** A declared draw is complete (drawn=1) when every active participant has declared. */
const completeStmt = (env: Env, g: GroupRow): D1PreparedStatement => env.DB.prepare(
  `UPDATE groups SET drawn = (
     (SELECT COUNT(*) FROM people WHERE group_id=?1 AND active=1) >= 2 AND
     (SELECT COUNT(*) FROM people WHERE group_id=?1 AND active=1) =
     (SELECT COUNT(*) FROM draws d JOIN people p ON p.id=d.giver AND p.active=1 JOIN people r ON r.id=d.receiver AND r.active=1
       WHERE d.group_id=?1 AND d.edition=?2)
   ) WHERE id=?1`).bind(g.id, g.edition);
export const refreshComplete = async (env: Env, g: GroupRow): Promise<void> => { await completeStmt(env, g).run(); };

/** « J'ai pigé… » : a participant declares whom they drew elsewhere. Once only: the organizer can clear it. */
export async function declareDraw(env: Env, req: Request, b: ReceiverBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (!isManual(g)) fail(409, 'C\'est Pigeon qui fait la pige de ce groupe.');
  if (!p.active) fail(403, 'Vous ne participez pas à la pige de cette édition.');
  const mine = await env.DB.prepare('SELECT receiver FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, p.id).first();
  if (mine) fail(409, 'Vous avez déjà indiqué la personne que vous avez pigée. Si c\'est une erreur, demandez à l\'organisateur d\'effacer votre réponse.');
  const rid = String(b.receiver || '');
  if (rid === p.id) fail(400, 'Vous ne pouvez pas vous piger vous-même.');
  const r = await personOf(env, g, rid);
  if (!r.active) fail(400, `${r.name} ne participe pas à la pige.`);
  const taken = await env.DB.prepare('SELECT 1 FROM draws WHERE group_id=? AND edition=? AND receiver=?').bind(g.id, g.edition, r.id).first();
  // Rare, et seulement en cas d'erreur : quelqu'un d'autre a déjà indiqué la même personne.
  if (taken) fail(409, `Quelqu'un a déjà indiqué avoir pigé ${r.name}. Vérifiez votre pige ; si vous êtes certain·e, prévenez l'organisateur.`);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, p.id, r.id),
    completeStmt(env, g)
  ]);
  return json({ ok: true });
}
/** The organizer clears someone's declaration (a mistake): they declare again. Never says whom they had drawn. */
export async function clearDeclaration(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (!isManual(g)) fail(409, 'C\'est Pigeon qui fait la pige de ce groupe.');
  const p = await personOf(env, g, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, p.id),
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, p.id),
    completeStmt(env, g)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}
/**
 * Someone leaves a declared draw (complete or not): A→P→B becomes A→B, as people do when someone drops out
 * (« prends la personne que j'avais pigée »). If only part of the chain is known, the missing link is cleared
 * and its giver declares again. Returns the note for the organizer. The caller deactivates or removes P, then
 * calls refreshComplete.
 */
export async function leaveDeclared(env: Env, g: GroupRow, pid: string): Promise<string | null> {
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid), b = map[pid];
  const name = (await personOf(env, g, pid)).name;
  const stmts = [
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, pid, pid),
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid)
  ];
  let note: string | null = null;
  if (a && b && a !== b) {
    stmts.push(env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
      env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a));
    note = `${name} ne participe plus : la personne qui l'avait pigé·e donne maintenant à celle que ${name} avait pigée. Elle en sera avertie.`;
  } else if (a) {
    stmts.push(env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, a));
    note = a === b
      // A et P s'étaient pigés l'un l'autre : A n'a plus personne à qui donner.
      ? `${name} ne participe plus, et la personne qui l'avait pigé·e avait aussi été pigée par ${name} : elle n'a plus personne à qui donner. Retirez-la aussi de la pige, ou effacez toutes les réponses.`
      : `${name} ne participe plus : la personne qui l'avait pigé·e devra indiquer de nouveau sa pige.`;
  }
  await env.DB.batch(stmts);
  return note;
}

// ---------- pige faite par Pigeon ----------
/** Adds someone to a draw already made without redoing it: A→B becomes A→N→B. Returns the note for the organizer. */
export async function insertIntoDraw(env: Env, g: GroupRow, nid: string): Promise<string> {
  const people = await withTies(env, g, (await peopleOf(env, g.id)).filter(p => p.active || p.id === nid));
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const manual = isManual(g);
  const last: DrawMap | null = manual ? null : await drawMap(env, g, g.edition - 1);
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
        env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=? AND person=?').bind(a, b)
      ]);
      return `${byId[nid].name} a été ajouté·e à la pige. Une seule personne voit son nom changer ; elle en sera avertie à sa prochaine visite.`;
    }
  }
  await cancelDraw(env, g);
  return `Impossible d'ajouter ${byId[nid].name} sans briser une règle : la pige a été annulée. Relancez-la.`;
}
/** Removes someone: A→P→B becomes A→B. Returns the note for the organizer. */
export async function removeFromDraw(env: Env, g: GroupRow, pid: string): Promise<string> {
  const people = await withTies(env, g, (await peopleOf(env, g.id)).filter(p => p.active));
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid), b = map[pid];
  const last = await drawMap(env, g, g.edition - 1);
  const avoid = await avoidSet(env, g.id);
  if (a && b) {
    const m = { ...map, [a]: b }; delete m[pid];
    if (people.length > 3 && allowedPair(byId, parseOpts(g), last, avoid, m, a, b)) {
      await env.DB.batch([
        // P's own pair goes first: B can only be received once.
        env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid),
        env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
        env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, pid, pid),
        env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a)
      ]);
      return `${byId[pid]?.name || 'La personne'} a été retiré·e de la pige. Une seule personne voit son nom changer ; elle en sera avertie.`;
    }
  }
  await cancelDraw(env, g);
  return 'Impossible de retirer cette personne sans briser une règle : la pige a été annulée. Relancez-la.';
}
async function cancelDraw(env: Env, g: GroupRow): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id)
  ]);
}
