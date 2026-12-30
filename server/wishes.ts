// Wish lists: one's own list, and reserving an idea on someone else's (never shown to its owner).
import { MAX_LINKS, type Wish, type WishLink } from '../shared/api.ts';
import { now, rid, json, fail, clip, safeUrl, parseOpts } from './util.ts';
import { formatDate } from 'descaps-common';
import { requestLang } from './potluck.ts';
import { othersLocked } from '../shared/budget.ts';
import { meByToken, drawMap } from './access.ts';
import { MAX_WISHES, hasGifts, isGift, readWishes, reserveGift, shownSql, wishPhoto } from './gifts.ts';
import type { Env, Slot, WishRow, WishBody, IdsBody } from './types.ts';

const readLinks = (w: Pick<WishRow, 'links'>): WishLink[] => {
  try {
    const l = JSON.parse(w.links || '[]');
    return Array.isArray(l) ? l : [];
  } catch {
    return [];
  }
};
/** Links typed by the owner: an array, or text with one address per line. Up to MAX_LINKS, without duplicates. */
export function parseLinks(raw: unknown): WishLink[] {
  const list = Array.isArray(raw) ? raw : String(raw ?? '').split(/\s*\n\s*/);
  const urls = list.map(x => safeUrl(typeof x === 'object' && x ? (x as { url?: unknown }).url : x)).filter((u): u is string => !!u);
  return [...new Set(urls)].slice(0, MAX_LINKS).map(url => ({ url }));
}
/** The links of a request: `links`, or `url` from older pages. */
const linksOf = (b: WishBody): WishLink[] => parseLinks('links' in b ? b.links : b.url);

/** An imported image (data:…) is served by its own address, so the lists stay light; an address is kept as is. */
const imageOut = (w: Pick<WishRow, 'id' | 'image'>): string | null =>
  w.image?.startsWith('data:') ? `/api/wishes/${encodeURIComponent(w.id)}/image?v=${w.image.length}` : w.image;
/** Whom an idea of a shared list is for: one of its members, or both (null). */
const forOf = (p: Slot, raw: unknown): string | null => (p.members.length > 1 && p.members.some(m => m.id === raw) ? String(raw) : null);
/** A wish as `viewer` sees it: the reservation is hidden from the list's owner. */
export function wishOut(w: WishRow, viewer: string, owner: string): Wish {
  const o: Wish = { id: w.id, title: w.title, links: readLinks(w), image: imageOut(w), price: w.price, note: w.note };
  if (w.image_suggested) o.imageSuggested = true;
  if (w.for_member) o.for = w.for_member;
  if (viewer !== owner) o.reserved = w.reserved_by ? (w.reserved_by === viewer ? 'me' : 'other') : null;
  return o;
}
export async function addWish(env: Env, req: Request, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const title = clip(b.title, 140) || fail(400, 'wish.titleRequired');
  const n = (
    (await env.DB.prepare(`SELECT COUNT(*) n FROM wishes w WHERE person=? AND ${shownSql(await hasGifts(env))}`)
      .bind(p.id)
      .first<{ n: number }>()) as { n: number }
  ).n;
  if (n >= MAX_WISHES) fail(400, 'wish.full', { max: MAX_WISHES });
  await env.DB.prepare('INSERT INTO wishes (id,person,title,links,image,price,note,pos,created,for_member) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind(
      rid(9),
      p.id,
      title,
      JSON.stringify(linksOf(b)),
      safeUrl(b.image),
      clip(b.price, 30),
      clip(b.note, 400),
      n,
      now(),
      forOf(p, b.for),
    )
    .run();
  return json({ ok: true });
}
/** Edits one of my wishes. Fields left out keep their value; links given by the owner are no longer « suggested ». */
export async function updateWish(env: Env, req: Request, id: string, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const w =
    (await env.DB.prepare('SELECT * FROM wishes WHERE id=? AND person=?').bind(id, p.id).first<WishRow>()) || fail(404, 'wish.notFound');
  if (w.gift_idea_id) fail(409, 'wish.inPochette');
  const links = 'links' in b || 'url' in b ? linksOf(b) : b.confirm ? readLinks(w).map(l => ({ url: l.url })) : readLinks(w);
  const image = 'image' in b ? safeUrl(b.image) : w.image;
  const imageSuggested = 'image' in b || b.confirm ? 0 : w.image_suggested;
  await env.DB.prepare('UPDATE wishes SET title=?, links=?, image=?, image_suggested=?, price=?, note=?, for_member=? WHERE id=?')
    .bind(
      clip(b.title, 140) || w.title,
      JSON.stringify(links),
      image,
      image ? imageSuggested : 0,
      'price' in b ? clip(b.price, 30) : w.price,
      'note' in b ? clip(b.note, 400) : w.note,
      'for' in b ? forOf(p, b.for) : w.for_member,
      id,
    )
    .run();
  return json({ ok: true });
}
/** An imported image. No link needed (an <img> sends no header): a wish's id is random, and the image says nothing more than its list. */
export async function wishImage(env: Env, id: string): Promise<Response> {
  const linked = await wishPhoto(env, id);
  if (linked) return linked;
  const w = await env.DB.prepare('SELECT image FROM wishes WHERE id=?').bind(id).first<{ image: string | null }>();
  const m = w?.image?.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
  if (!m) fail(404, 'wish.imageNotFound');
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  return new Response(bytes, {
    headers: { 'content-type': m[1], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' },
  });
}
export async function deleteWish(env: Env, req: Request, id: string): Promise<Response> {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('DELETE FROM wishes WHERE id=? AND person=?').bind(id, p.id).run();
  return json({ ok: true });
}
export async function reorderWishes(env: Env, req: Request, b: IdsBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, MAX_WISHES).map(String);
  if (ids.length)
    await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE wishes SET pos=? WHERE id=? AND person=?').bind(i, id, p.id)));
  return json({ ok: true });
}
/** « I'll get it »: reserves an idea, or gives it back. */
export async function reserve(env: Env, req: Request, id: string): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  const w =
    (await env.DB.prepare('SELECT w.*, pe.group_id gid FROM wishes w JOIN people pe ON pe.id=w.person WHERE w.id=?')
      .bind(id)
      .first<WishRow & { gid: string }>()) || fail(404, 'wish.notFound');
  if (w.gid !== g.id) fail(404, 'wish.notFound');
  if (w.person === p.id) fail(400, 'wish.ownList');
  // Before the organizer's date, each person reserves only in the list of the person they drew: nobody takes
  // the best ideas of a list before whoever drew it. (Giving an idea back is always possible.)
  const open = async () => {
    const o = parseOpts(g);
    if (othersLocked(o) && (await drawMap(env, g))[p.id] !== w.person)
      fail(403, 'wish.reserveLater', {
        date: formatDate(await requestLang(env, req), o.reserveFrom as string, { day: 'numeric', month: 'long' }),
      });
  };
  // An idea of Pochette: its one reservation is kept with it, not here.
  if (w.gift_idea_id) {
    const [x] = (await hasGifts(env)) ? await readWishes(env, true, 'id', [id]) : [];
    return x && isGift(x) ? reserveGift(env, req, p, g, x, open) : fail(404, 'wish.notFound');
  }
  if (w.reserved_by && w.reserved_by !== p.id) fail(409, 'wish.taken');
  if (!w.reserved_by) await open();
  await env.DB.prepare('UPDATE wishes SET reserved_by=? WHERE id=?')
    .bind(w.reserved_by ? null : p.id, id)
    .run();
  return json({ ok: true });
}
