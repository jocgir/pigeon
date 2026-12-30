// « Pick from my list »: ideas of Pochette, the gift lists' app, shown in an exchange. Pochette's tables (gift_…) are in
// the same database; Pigeon reads them, and changes only who takes care of an idea (server/reservations.ts, shared).
// Without those tables, Pigeon is as it was before.
//
// A linked wish (wishes.gift_idea_id) keeps nothing but its place: the title, links, price, note and photo are the
// idea's, read each time. Once the idea is removed or received in Pochette, it is no longer in the exchange.
//
// Whoever will receive the gift must never learn that an idea is taken, whichever participant's space they look from:
// see relation(). What they may not do is refused before the reservation is looked at.
import type { GiftNotice, GiftPicker, GiftsView, PickIdea, Wish } from '../shared/api.ts';
import { accountMembers } from 'descaps-common';
import { peopleOf, meByToken, nameOf } from './access.ts';
import { plAccount, requestLang, type PlAccount } from './potluck.ts';
import { answer, cancelExchange, dismiss, FREE, release, reserve, takeAgain, tell, type Holder } from './reservations.ts';
import { ANSWER_DAYS, takenFor } from './rules.ts';
import { fail, json, now, rid } from './util.ts';
import type { AnswerBody, Env, GroupRow, IdsBody, Slot, WishRow } from './types.ts';

export const MAX_WISHES = 60;
const TABLES = ['gift_ideas', 'gift_lists', 'gift_list_people', 'gift_notices', 'gift_photos'];
const inJson = 'IN (SELECT value FROM json_each(?))';
const uniq = (xs: string[]): string[] => [...new Set(xs)];
const parse = (s: string): string[] => {
  try {
    const x = JSON.parse(s || '[]');
    return Array.isArray(x) ? x : [];
  } catch {
    return [];
  }
};

const found = new WeakSet<D1Database>();
/** Whether Pochette's tables are in this database, up to date: with those of before its 0002 (asking to free an idea), the
 *  shared SQL would fail, so it is as if they were not there. */
export async function hasGifts(env: Env): Promise<boolean> {
  if (found.has(env.DB)) return true;
  const r = await env.DB.prepare(`SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name ${inJson}
      AND (name<>'gift_ideas' OR (instr(sql, 'asked_at') AND instr(sql, 'refused_at')))`)
    .bind(JSON.stringify(TABLES))
    .first<{ n: number }>();
  if (r?.n !== TABLES.length) return false;
  found.add(env.DB);
  return true;
}
/** SQL on `wishes w`: only the wishes that still have something to show. */
export const shownSql = (on: boolean): string =>
  on
    ? '(w.gift_idea_id IS NULL OR EXISTS (SELECT 1 FROM gift_ideas gi WHERE gi.id=w.gift_idea_id AND gi.received_on IS NULL))'
    : 'w.gift_idea_id IS NULL';

/** A reservation is marked with its exchange (groups.id). Once a new edition starts, those of before are marked
 *  « groups.id:edition »: the gifts are given, or bought, and drawing again must not free them. This is SQL for both,
 *  binding OF(g). */
const OF_EXCHANGE = '(exchange=? OR substr(exchange, 1, ?)=?)';
const OF = (g: Pick<GroupRow, 'id'>): [string, number, string] => [g.id, g.id.length + 1, g.id + ':'];

// ---------- who is looking ----------

export interface Viewer {
  /** The signed-in account, when it is this participant's (in an exchange with links: whoever is signed in). */
  me: PlAccount | null;
  accounts: string[];
  /** Their member rows, in every group, and those of the children they are a responsible parent of. */
  members: string[];
  children: string[];
  /** Every way a reservation can be theirs, and the one they reserve with. */
  holders: Holder[];
  actor: Holder;
  /** The signed-in account's own member rows (a couple's participant has two people's). */
  mine: string[];
  /** Their account could not be read: they are told nothing, as they may be the one who receives. */
  blind: boolean;
}
/** The accounts of these member rows of Potluck (descaps-common's MINE, the other way around). */
async function accountsOf(pl: D1Database, members: string[]): Promise<string[]> {
  if (!members.length) return [];
  const r = await pl
    .prepare(
      `SELECT COALESCE((SELECT e.account_id FROM account_emails e WHERE e.email=m.email),
        CASE WHEN m.email IS NULL OR NOT EXISTS (SELECT 1 FROM account_emails e WHERE e.account_id=m.account_id) THEN m.account_id END) id
      FROM members m WHERE m.id ${inJson}`,
    )
    .bind(JSON.stringify(members))
    .all<{ id: string | null }>();
  return uniq(r.results.flatMap(a => a.id ?? []));
}
/** Every way a participant holds a reservation, their accounts first: the same person is the same holder on every device,
 *  signed in or not. (In an exchange with links, the account of whoever is signed in is only known while they are.) */
async function holdersOf(env: Env, p: Slot): Promise<Holder[]> {
  const ids = env.PL
    ? await accountsOf(
        env.PL,
        p.members.map(m => m.id),
      )
    : [];
  return [...ids.map((id): Holder => ({ kind: 'account', id })), { kind: 'person', id: p.id }];
}
export async function viewerOf(env: Env, req: Request, p: Pick<Slot, 'id' | 'members'>): Promise<Viewer> {
  const acc = await plAccount(env, req),
    slot = p.members.map(m => m.id),
    person: Holder = { kind: 'person', id: p.id };
  const v: Viewer = { me: null, accounts: [], members: slot, children: [], holders: [person], actor: person, mine: [], blind: false };
  if (!env.PL) return v;
  try {
    const theirs = await accountsOf(env.PL, slot);
    v.me = acc && (!slot.length || theirs.includes(acc.id)) ? acc : null;
    v.accounts = uniq([...(v.me ? [v.me.id] : []), ...theirs]);
    for (const a of v.accounts) {
      const ids = (await accountMembers(env.PL, a)).map(m => m.id);
      if (a === v.me?.id) v.mine = ids;
      v.members = uniq([...v.members, ...ids]);
    }
    if (v.members.length)
      v.children = (
        await env.PL.prepare(`SELECT DISTINCT g.child_id id FROM guardians g JOIN members m ON m.id=g.child_id
          WHERE m.active=1 AND g.parent_id ${inJson}`)
          .bind(JSON.stringify(v.members))
          .all<{ id: string }>()
      ).results.map(c => c.id);
    const held = v.accounts.map((id): Holder => ({ kind: 'account', id }));
    v.holders = [...held, person];
    v.actor = held[0] ?? person;
  } catch (e) {
    console.log('Potluck:', (e as Error).message);
    v.me = null;
    v.blind = true;
  }
  return v;
}

interface ListRef {
  owner: string;
  child: number;
  hide: number;
  /** JSON: the child's member rows. */
  people: string;
}
/** Someone and a list of Pochette, as in Pochette (its server/access.ts): « own » receives the gifts, « manage » keeps a
 *  child's list, « read » is anyone else. */
function relation(l: ListRef, v: Viewer): 'own' | 'manage' | 'read' {
  const child = parse(l.people);
  if (l.child ? child.some(id => v.members.includes(id)) : v.accounts.includes(l.owner)) return 'own';
  return v.accounts.includes(l.owner) || child.some(id => v.children.includes(id)) ? 'manage' : 'read';
}
/** Whether the signed-in account may change this list, as in Pochette: its owner, or a responsible parent of its child. */
const mayEdit = (l: ListRef, v: Viewer): boolean => l.owner === v.me?.id || parse(l.people).some(id => v.children.includes(id));
/** Whether they may know that ideas of this list are taken: never whoever receives, nor parents who keep the surprise. */
const maySee = (l: ListRef, v: Viewer): boolean => {
  if (v.blind) return false;
  const r = relation(l, v);
  return r !== 'own' && !(r === 'manage' && l.hide);
};

// ---------- the wishes ----------

/** An idea of Pochette with its list. */
export interface GiftRow extends ListRef {
  gift_id: string;
  list_id: string;
  list_name: string;
  g_title: string;
  g_links: string;
  g_price: string | null;
  g_note: string | null;
  g_photo: number;
  holder_kind: string | null;
  holder_id: string | null;
  exchange: string | null;
  asked_at: string | null;
  refused_at: string | null;
}
const GIFT = `gi.id gift_id, gi.list_id, gl.name list_name, gi.title g_title, gi.links g_links, gi.price g_price, gi.note g_note,
  gi.photo g_photo, gi.holder_kind, gi.holder_id, gi.exchange, gi.asked_at, gi.refused_at, gl.owner, gl.child, gl.hide,
  (SELECT json_group_array(member_id) FROM gift_list_people WHERE list_id=gl.id) people`;
export type AnyWish = WishRow & Partial<GiftRow>;
export const isGift = (w: AnyWish): w is WishRow & GiftRow => !!w.gift_id;

/** The wishes of these participants, or one wish, with the ideas of Pochette they show. */
export async function readWishes(env: Env, on: boolean, where: 'person' | 'id', ids: string[]): Promise<AnyWish[]> {
  if (!ids.length) return [];
  const sql = on
    ? `SELECT w.*, ${GIFT} FROM wishes w LEFT JOIN gift_ideas gi ON gi.id=w.gift_idea_id LEFT JOIN gift_lists gl ON gl.id=gi.list_id`
    : 'SELECT w.* FROM wishes w';
  return (
    await env.DB.prepare(`${sql} WHERE w.${where} ${inJson} AND ${shownSql(on)} ORDER BY w.pos, w.created`)
      .bind(JSON.stringify(ids))
      .all<AnyWish>()
  ).results;
}
/** A linked wish as `v` sees it. `mine`: in the list of the participant they are, or of their child: it says nothing. */
export function giftOut(w: WishRow & GiftRow, v: Viewer, mine: boolean): Wish {
  const o: Wish = {
    id: w.id,
    title: w.g_title,
    links: parse(w.g_links).map(url => ({ url })),
    image: w.g_photo ? `/api/wishes/${encodeURIComponent(w.id)}/image?v=${w.g_photo}` : null,
    price: w.g_price,
    note: w.g_note,
    gift: true,
  };
  if (w.for_member) o.for = w.for_member;
  if (mine || relation(w, v) === 'own') return o;
  const taken = takenFor(w, v.holders);
  if (maySee(w, v) || taken === 'me') o.reserved = taken;
  return o;
}
/** « I'll get it » on a linked wish: takes the idea everywhere, or gives it back. `locked`: refuses, before the
 *  organizer's date, to whoever did not draw this person (giving back is always possible). */
export async function reserveGift(env: Env, req: Request, p: Slot, g: GroupRow, w: WishRow & GiftRow, locked: () => Promise<void>) {
  const v = await viewerOf(env, req, p);
  if (relation(w, v) === 'own') fail(400, 'wish.ownList');
  if (v.blind) fail(503, 'request.serverError');
  const held = v.holders.find(h => h.kind === w.holder_kind && h.id === w.holder_id);
  if (held) await release(env.DB, w.gift_id, held);
  else {
    if (!maySee(w, v)) fail(403, 'wish.surprise');
    await locked();
    if (!(await reserve(env.DB, w.gift_id, v.actor, g.id))) fail(409, 'wish.taken');
  }
  return json({ ok: true });
}

async function photo(env: Env, idea: string): Promise<Response> {
  const f = await env.DB.prepare("SELECT type, data FROM gift_photos WHERE idea_id=? AND kind='idea'")
    .bind(idea)
    .first<{ type: string; data: ArrayBuffer | number[] }>();
  if (!f) return fail(404, 'wish.imageNotFound');
  return new Response(new Uint8Array(f.data), {
    headers: { 'content-type': f.type, 'cache-control': 'private, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
/** GET /gift-photos/:idea: a photo in the picker, for whoever may change its list (known by their account). */
export async function pickerPhoto(env: Env, req: Request, idea: string): Promise<Response> {
  if (!(await hasGifts(env))) return fail(404, 'request.notFound');
  const v = await viewerOf(env, req, { id: '', members: [] });
  const l = await env.DB.prepare(`SELECT ${GIFT} FROM gift_ideas gi JOIN gift_lists gl ON gl.id=gi.list_id WHERE gi.id=?`)
    .bind(idea)
    .first<GiftRow>();
  return l && v.me && mayEdit(l, v) ? photo(env, idea) : fail(404, 'wish.imageNotFound');
}
/** The photo of a linked wish, or null when the wish is not linked. Like an imported image, its address is random. */
export async function wishPhoto(env: Env, id: string): Promise<Response | null> {
  if (!(await hasGifts(env))) return null;
  const [w] = await readWishes(env, true, 'id', [id]);
  return w && isGift(w) ? photo(env, w.gift_id) : null;
}

// ---------- in a participant's space ----------

/** The part of GET /me about Pochette. `shown`: the ideas drawn in the others' lists. */
export async function giftsView(
  env: Env,
  req: Request,
  p: Slot,
  g: GroupRow,
  people: Slot[],
  all: AnyWish[],
  v: Viewer,
  seen: Set<string>,
) {
  const lang = await requestLang(env, req);
  const kids = v.me ? childrenOf(p, people, v) : [];
  const held = v.blind
    ? []
    : (
        await env.DB.prepare(`SELECT ${GIFT} FROM gift_ideas gi JOIN gift_lists gl ON gl.id=gi.list_id
      WHERE gi.received_on IS NULL AND ${OF_EXCHANGE} AND gi.holder_id ${inJson} ORDER BY gi.reserved_at`)
          .bind(...OF(g), JSON.stringify(v.holders.map(h => h.id)))
          .all<GiftRow>()
      ).results.filter(i => takenFor(i, v.holders) === 'me' && relation(i, v) !== 'own');
  return {
    pochette: env.POCHETTE_URL || 'https://pochette.descaps.ca',
    signedIn: !!v.me,
    children: kids.map(c => ({
      id: c.id,
      name: nameOf(lang, c),
      wishes: all
        .filter(w => w.person === c.id && isGift(w) && relation(w, v) !== 'read')
        .map(w => giftOut(w as WishRow & GiftRow, v, true)),
    })),
    // No list's name here: it could say whom they drew to someone behind them. Nor an idea of the list of someone who
    // looks from this space (a couple's other half).
    held: held.filter(i => !seen.has(i.gift_id)).map(i => ({ id: i.gift_id, title: i.g_title })),
    asked: held
      .filter(i => i.asked_at && !i.refused_at)
      .map(i => ({
        id: i.gift_id,
        title: i.g_title,
        next: new Date(Date.parse(i.asked_at as string) + ANSWER_DAYS * 864e5).toISOString(),
      })),
    notices: await noticesOf(env, p, g, v),
  } satisfies GiftsView;
}
/** Those told in this space: the signed-in account's, about this exchange, and the participant's own. Never the notices
 *  of a couple's other half: they could be about one's own list. */
const told = (p: Slot, v: Viewer): Holder[] => [...(v.me ? [{ kind: 'account', id: v.me.id } as const] : []), { kind: 'person', id: p.id }];
async function noticesOf(env: Env, p: Slot, g: GroupRow, v: Viewer): Promise<GiftNotice[]> {
  const out: GiftNotice[] = [];
  if (v.blind) return out;
  for (const h of told(p, v))
    out.push(
      ...(
        await env.DB.prepare(`SELECT n.id, n.what, n.title, i.id idea, i.received_on, l.owner, l.child, l.hide,
            (SELECT json_group_array(member_id) FROM gift_list_people WHERE list_id=l.id) people
          FROM gift_notices n LEFT JOIN gift_ideas i ON i.id=n.idea_id LEFT JOIN gift_lists l ON l.id=i.list_id
          WHERE n.holder_kind=? AND n.holder_id=? AND ${OF_EXCHANGE.replaceAll('exchange', 'n.exchange')} ORDER BY n.created DESC`)
          .bind(h.kind, h.id, ...OF(g))
          .all<ListRef & { id: string; what: string; title: string; idea: string | null; received_on: string | null }>()
      ).results
        // A couple who joined after one of them took an idea of the other's: nothing of it in the space they share.
        .filter(n => !(p.members.length > 1 && (n.idea ? relation(n, v) === 'own' : h.kind === 'person')))
        .map(n => ({ id: n.id, title: n.title, removed: n.what === 'removed', again: !!n.idea && !n.received_on })),
    );
  return out;
}
/** POST /me/notices/:id/keep (« I am giving it anyway ») and DELETE /me/notices/:id. */
export async function answerNotice(env: Env, req: Request, id: string, keep: boolean): Promise<Response> {
  const { p } = await meByToken(env, req);
  if (!(await hasGifts(env))) return fail(404, 'request.notFound');
  const who = told(p, await viewerOf(env, req, p));
  if (!keep) for (const h of who) await dismiss(env.DB, id, h);
  else {
    let done = false;
    for (const h of who) done ||= await takeAgain(env.DB, id, h);
    if (!done) fail(409, 'wish.taken');
  }
  return json({ ok: true });
}
/** Which of the holders this participant is has this idea; 404 when none. Whoever receives it gets that 404 too, taken or
 *  not: in a couple, the other half may be the one who holds it. */
async function holderHere(env: Env, req: Request, idea: string): Promise<Holder> {
  const { p } = await meByToken(env, req);
  if (!(await hasGifts(env))) return fail(404, 'request.notFound');
  const v = await viewerOf(env, req, p);
  if (v.blind) fail(503, 'request.serverError');
  const i = await env.DB.prepare(`SELECT ${GIFT} FROM gift_ideas gi JOIN gift_lists gl ON gl.id=gi.list_id WHERE gi.id=?`)
    .bind(idea)
    .first<GiftRow>();
  const who = i && relation(i, v) !== 'own' && v.holders.find(h => h.kind === i.holder_kind && h.id === i.holder_id);
  return who || fail(404, 'wish.notFound');
}
/** DELETE /me/held/:idea: gives back an idea taken here that the exchange no longer shows. */
export async function releaseHeld(env: Env, req: Request, idea: string): Promise<Response> {
  return (await release(env.DB, idea, await holderHere(env, req, idea))) ? json({ ok: true }) : fail(404, 'wish.notFound');
}
/** POST /me/held/:idea/answer { free }: someone asks for an idea I took to be freed (in Pochette); yes, or no. */
export async function answerAsked(env: Env, req: Request, idea: string, b: AnswerBody): Promise<Response> {
  const who = await holderHere(env, req, idea),
    yes = typeof b.free === 'boolean' ? b.free : fail(400, 'wish.noRequest');
  return (await answer(env.DB, idea, who, yes)) ? json({ ok: true }) : fail(409, 'wish.noRequest');
}

// ---------- picking ----------

/** The children of `p` who take part in this exchange on their own. */
const childrenOf = (p: Slot, people: Slot[], v: Viewer): Slot[] =>
  people.filter(x => x.id !== p.id && x.active && x.members.length > 0 && x.members.every(m => v.children.includes(m.id)));

/** The lists `v` may change that can be shown for participant `t`: one's own; a child's, for that child. In an exchange
 *  with links nobody knows who `t` is but whoever holds their link, who chooses among all their lists. */
async function listsFor(env: Env, v: Viewer, t: Slot, own: boolean): Promise<(ListRef & { id: string; name: string })[]> {
  if (!v.me) return [];
  const at = t.members.map(m => m.id);
  const rows = (
    await env.DB.prepare(`SELECT l.id, l.name, l.owner, l.child, l.hide,
        (SELECT json_group_array(member_id) FROM gift_list_people WHERE list_id=l.id) people FROM gift_lists l
      WHERE l.owner=? OR EXISTS (SELECT 1 FROM gift_list_people p WHERE p.list_id=l.id AND p.member_id ${inJson}) ORDER BY l.created, l.id`)
      .bind(v.me.id, JSON.stringify(v.children))
      .all<ListRef & { id: string; name: string }>()
  ).results.filter(l => mayEdit(l, v));
  if (!at.length) return rows;
  const theirs = rows.filter(l => l.child && parse(l.people).some(c => at.includes(c)));
  if (own) return [...rows.filter(l => !l.child), ...theirs];
  // A child's list not tied to the child in this group yet: their parent knows whose it is.
  return theirs.length ? theirs : rows.filter(l => l.child && !parse(l.people).some(c => v.children.includes(c)));
}
/** The participant whose list is filled: me, or my child in this exchange. */
async function target(env: Env, req: Request, id: string): Promise<{ v: Viewer; t: Slot; own: boolean }> {
  const { p, g } = await meByToken(env, req);
  if (!(await hasGifts(env))) return fail(404, 'request.notFound');
  const v = await viewerOf(env, req, p);
  if (!v.me) return fail(401, 'account.loginRequired');
  if (id === p.id) return { v, t: p, own: true };
  const t = childrenOf(p, await peopleOf(env, g.id), v).find(x => x.id === id) || fail(404, 'person.notFound');
  return { v, t, own: false };
}
const ideasOf = async (env: Env, lists: { id: string }[]): Promise<(GiftRow & { picked?: number })[]> =>
  (
    await env.DB.prepare(`SELECT ${GIFT} FROM gift_ideas gi JOIN gift_lists gl ON gl.id=gi.list_id
      WHERE gi.received_on IS NULL AND gi.list_id ${inJson} ORDER BY gi.pos, gi.created, gi.id`)
      .bind(JSON.stringify(lists.map(l => l.id)))
      .all<GiftRow>()
  ).results;

/** GET /me/gifts/:person: the ideas to choose from. */
export async function picker(env: Env, req: Request, id: string): Promise<Response> {
  const { v, t, own } = await target(env, req, id);
  const lists = await listsFor(env, v, t, own),
    ideas = await ideasOf(env, lists);
  const on = new Set(
    (
      await env.DB.prepare('SELECT gift_idea_id id FROM wishes WHERE person=? AND gift_idea_id IS NOT NULL')
        .bind(t.id)
        .all<{ id: string }>()
    ).results.map(w => w.id),
  );
  // The other exchanges showing them, among those I or my children are in: another parent's stay theirs.
  const also = (
    await env.DB.prepare(`SELECT DISTINCT w.gift_idea_id idea, g.name FROM wishes w JOIN people_members pm ON pm.person_id=w.person
      JOIN people p ON p.id=w.person JOIN groups g ON g.id=p.group_id
      WHERE p.group_id<>? AND w.gift_idea_id ${inJson} AND pm.member_id ${inJson} ORDER BY g.name`)
      .bind(t.group_id, JSON.stringify(ideas.map(i => i.gift_id)), JSON.stringify([...v.mine, ...v.children]))
      .all<{ idea: string; name: string }>()
  ).results;
  const out = (i: GiftRow): PickIdea => ({
    id: i.gift_id,
    title: i.g_title,
    price: i.g_price,
    image: i.g_photo ? `/api/gift-photos/${encodeURIComponent(i.gift_id)}?v=${i.g_photo}` : null,
    picked: on.has(i.gift_id),
    also: also.filter(a => a.idea === i.gift_id).map(a => a.name),
    // A child's parents learn that it is taken, and only that; the names are Pochette's to tell.
    ...(relation(i, v) === 'manage' && !i.hide
      ? { taken: !i.holder_kind ? null : i.exchange || i.holder_kind === 'person' ? 'exchange' : 'other' }
      : {}),
  });
  return json({
    lists: lists.map(l => ({
      id: l.id,
      name: l.name,
      own: relation(l, v) === 'own',
      ideas: ideas.filter(i => i.list_id === l.id).map(out),
    })),
  } satisfies GiftPicker);
}
/** PUT /me/gifts/:person { ids }: the ideas shown, among the lists I may change; those another person picked stay.
 *  A reservation is not touched, nor looked at: an idea taken is picked and unpicked like any other. */
export async function savePicks(env: Env, req: Request, id: string, b: IdsBody): Promise<Response> {
  const { v, t, own } = await target(env, req, id);
  const ideas = await ideasOf(env, await listsFor(env, v, t, own)),
    may = new Map(ideas.map(i => [i.gift_id, i]));
  const ids = uniq((Array.isArray(b.ids) ? b.ids : []).map(String));
  if (ids.some(i => !may.has(i))) fail(404, 'wish.notFound');
  const before = (
    await env.DB.prepare(`SELECT w.id, w.gift_idea_id gift, w.pos FROM wishes w WHERE w.person=? AND ${shownSql(true)}`)
      .bind(t.id)
      .all<{ id: string; gift: string | null; pos: number }>()
  ).results;
  const stay = before.filter(w => !w.gift || !may.has(w.gift) || ids.includes(w.gift)),
    add = ids.filter(i => !before.some(w => w.gift === i));
  if (add.length && stay.length + add.length > MAX_WISHES) fail(400, 'wish.full', { max: MAX_WISHES });
  const last = Math.max(-1, ...before.map(w => w.pos));
  // A couple's shared list: whose idea it is.
  const mine = own && t.members.length > 1 ? (t.members.find(m => v.mine.includes(m.id))?.id ?? null) : null;
  await env.DB.batch([
    ...before.filter(w => !stay.includes(w)).map(w => env.DB.prepare('DELETE FROM wishes WHERE id=?').bind(w.id)),
    // Rows of ideas that no longer exist.
    env.DB.prepare(
      'DELETE FROM wishes WHERE person=? AND gift_idea_id IS NOT NULL AND gift_idea_id NOT IN (SELECT id FROM gift_ideas)',
    ).bind(t.id),
    ...add.map((i, n) =>
      env.DB.prepare('INSERT OR IGNORE INTO wishes (id,person,title,pos,created,for_member,gift_idea_id) VALUES (?,?,?,?,?,?,?)').bind(
        rid(9),
        t.id,
        may.get(i)?.g_title ?? '',
        last + 1 + n,
        now(),
        mine,
        i,
      ),
    ),
  ]);
  return json({ ok: true });
}

// ---------- what happens to an exchange ----------
// Every path that clears the reservations of handwritten wishes has its own here, called beside it (draw.ts, joint.ts,
// organizer.ts). Those that keep them (cancelling the draw, pausing someone, an idea no longer shown) keep these too.
// An answer to the organizer never depends on what was freed: they may be the one who receives.

const isOne = (hs: Holder[]): string => `(${hs.map(() => '(i.holder_kind=? AND i.holder_id=?)').join(' OR ')})`;
const flat = (hs: Holder[]): string[] => hs.flatMap(h => [h.kind, h.id]);
/** Frees the ideas matching `where` (SQL on gift_ideas i) and tells whoever held them (« I am giving it anyway »). */
async function freeWhere(env: Env, where: string, ...binds: string[]): Promise<void> {
  await env.DB.batch([
    tell(env.DB, 'released', where, ...binds),
    env.DB.prepare(
      `UPDATE gift_ideas SET ${FREE} WHERE id IN (SELECT i.id FROM gift_ideas i WHERE i.received_on IS NULL AND ${where})`,
    ).bind(...binds),
  ]);
}
const SHOWN_BY = 'i.id IN (SELECT gift_idea_id FROM wishes WHERE person=? AND gift_idea_id IS NOT NULL)';

/** The draw is made, or made again: everyone gives to someone else, so what this edition reserved is free again. */
export async function freeForDraw(env: Env, g: GroupRow): Promise<void> {
  if (await hasGifts(env)) await freeWhere(env, 'i.exchange=?', g.id);
}
/** `giver` no longer gives to `receiver` (someone came in between). */
export async function freeBetween(env: Env, g: GroupRow, giver: Slot, receiver: string): Promise<void> {
  if (!(await hasGifts(env))) return;
  const hs = await holdersOf(env, giver);
  await freeWhere(env, `i.exchange=? AND ${isOne(hs)} AND ${SHOWN_BY}`, g.id, ...flat(hs), receiver);
}
/** A new edition: the gifts of the one that ends stay taken, marked with their edition. */
export async function keepForEdition(env: Env, g: GroupRow): Promise<void> {
  if (!(await hasGifts(env))) return;
  for (const table of ['gift_ideas', 'gift_notices'])
    await env.DB.prepare(`UPDATE ${table} SET exchange=? WHERE exchange=?`).bind(`${g.id}:${g.edition}`, g.id).run();
}
/** Someone leaves the exchange for good, before their wishes are deleted: what they took in it is free, and so is what
 *  others took in it for them. Their own notices go with their space. */
export async function freeForLeaving(env: Env, g: GroupRow, p: Slot): Promise<void> {
  if (!(await hasGifts(env))) return;
  const hs = await holdersOf(env, p);
  await freeWhere(env, `i.exchange=? AND (${isOne(hs)} OR ${SHOWN_BY})`, g.id, ...flat(hs), p.id);
  // Of an earlier edition: only they could give it back, from the space they lose.
  await freeWhere(env, "i.holder_kind='person' AND i.holder_id=?", p.id);
  await env.DB.prepare("DELETE FROM gift_notices WHERE holder_kind='person' AND holder_id=?").bind(p.id).run();
}
/** The exchange is deleted, every edition: free everywhere, and each person with an account is told in Pochette. Those
 *  without one had only this exchange to read it in. Before the people are deleted. */
export async function freeForDeletion(env: Env, g: GroupRow): Promise<void> {
  if (!(await hasGifts(env))) return;
  const marks = await env.DB.prepare(`SELECT DISTINCT exchange FROM gift_ideas WHERE ${OF_EXCHANGE}`)
    .bind(...OF(g))
    .all<{ exchange: string }>();
  for (const m of marks.results) await cancelExchange(env.DB, m.exchange);
  await env.DB.prepare("DELETE FROM gift_notices WHERE holder_kind='person' AND holder_id IN (SELECT id FROM people WHERE group_id=?)")
    .bind(g.id)
    .run();
}
/** `gone` joins `keep` (a couple), before their wishes are put together: their reservations are the couple's, but not
 *  those in each other's list, and an idea both show is shown once. A request to free one stays: the holder is the same. */
export async function joinGifts(env: Env, g: GroupRow, keep: Slot, gone: Slot): Promise<void> {
  if (!(await hasGifts(env))) return;
  const hs = [...(await holdersOf(env, keep)), ...(await holdersOf(env, gone))];
  for (const p of [keep, gone]) await freeWhere(env, `i.exchange=? AND ${isOne(hs)} AND ${SHOWN_BY}`, g.id, ...flat(hs), p.id);
  await env.DB.batch([
    ...['gift_ideas', 'gift_notices'].map(t =>
      env.DB.prepare(`UPDATE ${t} SET holder_id=? WHERE holder_kind='person' AND holder_id=?`).bind(keep.id, gone.id),
    ),
    env.DB.prepare(
      'DELETE FROM wishes WHERE person=? AND gift_idea_id IN (SELECT gift_idea_id FROM wishes WHERE person=? AND gift_idea_id IS NOT NULL)',
    ).bind(gone.id, keep.id),
  ]);
}
