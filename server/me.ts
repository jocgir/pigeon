// A participant's space: their draw, the lists, their personal exclusions and the anonymous messages.
import type { MeView, Message, AvoidResponse } from '../shared/api.ts';
import { maxAvoid } from '../shared/draw.ts';
import { now, rid, json, fail, clip, parseOpts, marks } from './util.ts';
import { meByToken, peopleOf, drawMap, publicGroup } from './access.ts';
import { isManual, declaredCount } from './draw.ts';
import { wishOut } from './wishes.ts';
import { touchMembers } from './potluck.ts';
import type { Env, WishRow, IdsBody, MessageBody } from './types.ts';

export async function meView(env: Env, req: Request): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  await env.DB.prepare('UPDATE people SET seen=? WHERE id=?').bind(now(), p.id).run();
  await touchMembers(env, [p.member_id]);
  const opts = parseOpts(g);
  const people = await peopleOf(env, g.id);
  const ids = people.map(x => x.id);
  const wishes = ids.length ? (await env.DB.prepare(`SELECT * FROM wishes WHERE person IN (${marks(ids)}) ORDER BY pos, created`).bind(...ids).all<WishRow>()).results : [];
  // Pige manuelle : chacun voit sa personne dès qu'il l'a indiquée, sans attendre les autres.
  const manual = isManual(g);
  const map = g.drawn || manual ? await drawMap(env, g) : {};
  const rec = map[p.id] || null;
  const santa = Object.keys(map).find(k => map[k] === p.id) || null;
  const byId = Object.fromEntries(people.map(x => [x.id, x]));
  const lists = people.filter(x => x.active && x.id !== p.id && (!opts.hideLists || x.id === rec))
    .map(x => ({ id: x.id, name: x.name, wishes: wishes.filter(w => w.person === x.id).map(w => wishOut(w, p.id, x.id)) }));
  const avoid = (await env.DB.prepare('SELECT other FROM avoid WHERE person=?').bind(p.id).all<{ other: string }>()).results.map(x => x.other).filter(id => byId[id]?.active);
  const thread = async (giver: string | null, receiver: string | null): Promise<Message[]> => giver && receiver
    ? (await env.DB.prepare('SELECT from_giver, body, at FROM messages WHERE group_id=? AND edition=? AND giver=? AND receiver=? ORDER BY at').bind(g.id, g.edition, giver, receiver).all<Message>()).results
    : [];
  return json({
    me: { id: p.id, name: p.name, is_admin: !!p.is_admin, active: !!p.active, changed: !!p.changed, avoid, maxAvoid: maxAvoid(people.filter(x => x.active).length) },
    group: { ...publicGroup(g), count: people.filter(x => x.active).length, declared: manual ? await declaredCount(env, g) : 0 },
    people: people.filter(x => x.active).map(x => ({ id: x.id, name: x.name, joined: !!x.joined })),
    mine: wishes.filter(w => w.person === p.id).map(w => wishOut(w, p.id, p.id)),
    recipient: rec ? { id: rec, name: byId[rec]?.name } : null,
    lists,
    toRecipient: await thread(p.id, rec),
    fromSanta: await thread(santa, p.id),
    hasSanta: !!santa
  } satisfies MeView);
}
/** « Compris » : the person saw that their recipient changed. */
export async function seenChange(env: Env, req: Request): Promise<Response> {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('UPDATE people SET changed=NULL WHERE id=?').bind(p.id).run();
  return json({ ok: true });
}
/** Personal exclusions: replaces the whole list. */
export async function setAvoid(env: Env, req: Request, b: IdsBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (parseOpts(g).selfExcl === false) fail(403, 'L\'organisateur a désactivé les exclusions personnelles.');
  if (g.drawn) fail(409, 'La pige est faite : vos exclusions sont verrouillées jusqu\'à la prochaine pige.');
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))];
  const active = ((await env.DB.prepare('SELECT COUNT(*) n FROM people WHERE group_id=? AND active=1').bind(g.id).first<{ n: number }>()) as { n: number }).n;
  const max = maxAvoid(active);
  if (ids.length > max) fail(400, `Vous pouvez exclure au plus ${max} personnes.`);
  if (ids.includes(p.id)) fail(400, 'Vous ne pouvez pas vous exclure vous-même.');
  if (ids.length) {
    const ok = (await env.DB.prepare(`SELECT id FROM people WHERE group_id=? AND active=1 AND id IN (${marks(ids)})`).bind(g.id, ...ids).all()).results;
    if (ok.length !== ids.length) fail(404, 'Participant introuvable');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM avoid WHERE person=?').bind(p.id),
    ...ids.map(id => env.DB.prepare('INSERT INTO avoid (person, other) VALUES (?,?)').bind(p.id, id))
  ]);
  return json({ ok: true, avoid: ids } satisfies AvoidResponse);
}
/** An anonymous message, to the person one drew (to: 'recipient') or to one's secret Santa (to: 'santa'). */
export async function sendMessage(env: Env, req: Request, b: MessageBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (!g.drawn && !isManual(g)) fail(400, 'La pige n\'est pas encore faite.');
  const body = clip(b.body, 1000) || fail(400, 'Message vide');
  const map = await drawMap(env, g);
  let giver: string | undefined, receiver: string | undefined, fromGiver: number;
  if (b.to === 'recipient') { giver = p.id; receiver = map[p.id]; fromGiver = 1; }
  else { giver = Object.keys(map).find(k => map[k] === p.id); receiver = p.id; fromGiver = 0; }
  if (!giver || !receiver) fail(400, 'Personne à qui écrire');
  await env.DB.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?)').bind(rid(9), g.id, g.edition, giver, receiver, fromGiver, body, now()).run();
  return json({ ok: true });
}
