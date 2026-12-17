// Running the draw, cancelling it, starting a new edition, and fixing it when someone joins or leaves.
import { solveDraw, allowedPair, shuffle } from '../shared/draw.ts';
import { now, fail, json, parseOpts } from './util.ts';
import { groupByAdmin, peopleOf, drawMap, avoidSet } from './access.ts';
import { adminView } from './groups.ts';
import type { Env, GroupRow } from './types.ts';

export async function runDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const people = (await peopleOf(env, g.id)).filter(p => p.active);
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
export async function deleteDraw(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}
export async function newEdition(env: Env, req: Request): Promise<Response> {
  const g = await groupByAdmin(env, req);
  if (!g.drawn) fail(400, 'La pige de cette édition n\'a pas encore été faite.');
  await env.DB.batch([
    env.DB.prepare('UPDATE groups SET edition=edition+1, drawn=0 WHERE id=?').bind(g.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
}

/** Adds someone to a draw already made without redoing it: A→B becomes A→N→B. Returns the note for the organizer. */
export async function insertIntoDraw(env: Env, g: GroupRow, nid: string): Promise<string> {
  const people = (await peopleOf(env, g.id)).filter(p => p.active || p.id === nid);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const last = await drawMap(env, g, g.edition - 1);
  const opts = parseOpts(g);
  const avoid = await avoidSet(env, g.id);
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
  const people = (await peopleOf(env, g.id)).filter(p => p.active);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid), b = map[pid];
  const last = await drawMap(env, g, g.edition - 1);
  const avoid = await avoidSet(env, g.id);
  if (a && b) {
    const m = { ...map, [a]: b }; delete m[pid];
    if (people.length > 3 && allowedPair(byId, parseOpts(g), last, avoid, m, a, b)) {
      await env.DB.batch([
        env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
        env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid),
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
