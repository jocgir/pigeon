// A participant's space: their draw, the lists, their personal exclusions and the anonymous messages.
import type { MeView, MePerson, Message, AvoidResponse } from '../shared/api.ts';
import { maxAvoid } from '../shared/draw.ts';
import { now, rid, json, fail, clip, parseOpts, placeholders } from './util.ts';
import { meByToken, peopleOf, drawMap, publicGroup, nameOf } from './access.ts';
import { isManual, declaredCount } from './draw.ts';
import { wishOut } from './wishes.ts';
import { giftOut, giftsView, hasGifts, isGift, readWishes, viewerOf, type AnyWish } from './gifts.ts';
import { touchMembers, memberImages, requestLang } from './potluck.ts';
import { offerName, tooLate } from './joint.ts';
import type { Env, Slot, IdsBody, MessageBody } from './types.ts';

export async function meView(env: Env, req: Request): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  const lang = await requestLang(env, req);
  await env.DB.prepare('UPDATE people SET seen=? WHERE id=?').bind(now(), p.id).run();
  // The last visit is the member's: a couple shares this space, and each one's account notes their own visits.
  if (p.members.length === 1) await touchMembers(env, [p.members[0].id]);
  const opts = parseOpts(g);
  const people = await peopleOf(env, g.id);
  const ids = people.map(x => x.id);
  const on = await hasGifts(env);
  const wishes = await readWishes(env, on, 'person', ids);
  const viewer = on ? await viewerOf(env, req, p) : null;
  const out = (w: AnyWish, owner: string) => (viewer && isGift(w) ? giftOut(w, viewer, owner === p.id) : wishOut(w, p.id, owner));
  // Draw made elsewhere: each person sees whom they drew as soon as they declared it, without waiting for the others.
  const manual = isManual(g);
  const map = g.drawn || manual ? await drawMap(env, g) : {};
  const rec = map[p.id] || null;
  const santa = Object.keys(map).find(k => map[k] === p.id) || null;
  // Exchange of a group: each person's image, their account's (« My account »), when they have one.
  const images = await memberImages(env, g.pl_group);
  const imageOf = (x: Slot): string | null => (x.members[0] && images[x.members[0].id]) || null;
  const person = (x: Slot): MePerson => ({
    id: x.id,
    name: nameOf(lang, x),
    members: x.members.map(m => ({ id: m.id, name: m.name, image: images[m.id] || null })),
  });
  const byId = Object.fromEntries(people.map(x => [x.id, x]));
  const lists = people
    .filter(x => x.active && x.id !== p.id && (!opts.hideLists || x.id === rec))
    .map(x => ({ ...person(x), image: imageOf(x), wishes: wishes.filter(w => w.person === x.id).map(w => out(w, x.id)) }));
  const shown = new Set(wishes.filter(w => isGift(w) && lists.some(l => l.id === w.person)).map(w => w.gift_idea_id as string));
  // Taking part as a couple: offered while my partner takes part on their own and it is not too late; or undone.

  const avoid = (await env.DB.prepare('SELECT other FROM avoid WHERE person=?').bind(p.id).all<{ other: string }>()).results
    .map(x => x.other)
    .filter(id => byId[id]?.active);
  const thread = async (giver: string | null, receiver: string | null): Promise<Message[]> =>
    giver && receiver
      ? (
          await env.DB.prepare(
            'SELECT from_giver, body, at FROM messages WHERE group_id=? AND edition=? AND giver=? AND receiver=? ORDER BY at',
          )
            .bind(g.id, g.edition, giver, receiver)
            .all<Message>()
        ).results
      : [];
  return json({
    me: {
      ...person(p),
      is_admin: !!p.is_admin,
      active: !!p.active,
      changed: !!p.changed,
      avoid,
      maxAvoid: maxAvoid(people.filter(x => x.active).length),
      partner: await offerName(env, g, p, lang, people),
      canSplit: p.members.length > 1 && !tooLate(g, map, [p.id], false),
    },
    group: { ...publicGroup(g), count: people.filter(x => x.active).length, declared: manual ? await declaredCount(env, g) : 0 },
    people: people.filter(x => x.active).map(x => ({ ...person(x), joined: !!x.joined })),
    mine: wishes.filter(w => w.person === p.id).map(w => out(w, p.id)),
    recipient: rec && byId[rec] ? person(byId[rec]) : null,
    lists,
    toRecipient: await thread(p.id, rec),
    fromSanta: await thread(santa, p.id),
    hasSanta: !!santa,
    ...(viewer ? { gifts: await giftsView(env, req, p, g, people, wishes, viewer, shown) } : {}),
  } satisfies MeView);
}
/** « Got it »: the person saw that their recipient changed. */
export async function seenChange(env: Env, req: Request): Promise<Response> {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('UPDATE people SET changed=NULL WHERE id=?').bind(p.id).run();
  return json({ ok: true });
}
/** Personal exclusions: replaces the whole list. */
export async function setAvoid(env: Env, req: Request, b: IdsBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (parseOpts(g).selfExcl === false) fail(403, 'avoid.off');
  if (g.drawn) fail(409, 'avoid.locked');
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))];
  const active = (
    (await env.DB.prepare('SELECT COUNT(*) n FROM people WHERE group_id=? AND active=1').bind(g.id).first<{ n: number }>()) as { n: number }
  ).n;
  const max = maxAvoid(active);
  if (ids.length > max) fail(400, 'avoid.tooMany', { max });
  if (ids.includes(p.id)) fail(400, 'avoid.notYourself');
  if (ids.length) {
    const ok = (
      await env.DB.prepare(`SELECT id FROM people WHERE group_id=? AND active=1 AND id IN (${placeholders(ids.length)})`)
        .bind(g.id, ...ids)
        .all()
    ).results;
    if (ok.length !== ids.length) fail(404, 'person.notFound');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM avoid WHERE person=?').bind(p.id),
    ...ids.map(id => env.DB.prepare('INSERT INTO avoid (person, other) VALUES (?,?)').bind(p.id, id)),
  ]);
  return json({ ok: true, avoid: ids } satisfies AvoidResponse);
}
/** An anonymous message, to the person one drew (to: 'recipient') or to one's secret Santa (to: 'santa'). */
export async function sendMessage(env: Env, req: Request, b: MessageBody): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  if (!g.drawn && !isManual(g)) fail(400, 'message.notDrawn');
  const body = clip(b.body, 1000) || fail(400, 'message.empty');
  const map = await drawMap(env, g);
  let giver: string | undefined, receiver: string | undefined, fromGiver: number;
  if (b.to === 'recipient') {
    giver = p.id;
    receiver = map[p.id];
    fromGiver = 1;
  } else {
    giver = Object.keys(map).find(k => map[k] === p.id);
    receiver = p.id;
    fromGiver = 0;
  }
  if (!giver || !receiver) fail(400, 'message.nobody');
  await env.DB.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?)')
    .bind(rid(9), g.id, g.edition, giver, receiver, fromGiver, body, now())
    .run();
  return json({ ok: true });
}
