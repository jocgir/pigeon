// Wish lists: one's own list, and reserving an idea on someone else's (never shown to its owner).
import { MAX_LINKS, type Wish, type WishLink } from '../shared/api.ts';
import { now, rid, json, fail, clip, safeUrl, parseOpts } from './util.ts';
import { othersLocked } from '../shared/budget.ts';
import { meByToken, drawMap } from './access.ts';
import type { Env, WishRow, WishBody, IdsBody } from './types.ts';

export const MAX_WISHES = 60;

const readLinks = (w: Pick<WishRow, 'links'>): WishLink[] => { try { const l = JSON.parse(w.links || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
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
/** A wish as `viewer` sees it: the reservation is hidden from the list's owner. */
export function wishOut(w: WishRow, viewer: string, owner: string): Wish {
  const o: Wish = { id: w.id, title: w.title, links: readLinks(w), image: imageOut(w), price: w.price, note: w.note };
  if (w.image_suggested) o.imageSuggested = true;
  if (viewer !== owner) o.reserved = w.reserved_by ? (w.reserved_by === viewer ? 'me' : 'other') : null;
  return o;
}
export async function addWish(env: Env, req: Request, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const title = clip(b.title, 140) || fail(400, 'Décrivez le cadeau');
  const n = ((await env.DB.prepare('SELECT COUNT(*) n FROM wishes WHERE person=?').bind(p.id).first<{ n: number }>()) as { n: number }).n;
  if (n >= MAX_WISHES) fail(400, `Votre liste est pleine (${MAX_WISHES} idées).`);
  await env.DB.prepare('INSERT INTO wishes (id,person,title,links,image,price,note,pos,created) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(rid(9), p.id, title, JSON.stringify(linksOf(b)), safeUrl(b.image), clip(b.price, 30), clip(b.note, 400), n, now()).run();
  return json({ ok: true });
}
/** Edits one of my wishes. Fields left out keep their value; links given by the owner are no longer « suggested ». */
export async function updateWish(env: Env, req: Request, id: string, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const w = await env.DB.prepare('SELECT * FROM wishes WHERE id=? AND person=?').bind(id, p.id).first<WishRow>() || fail(404, 'Idée introuvable');
  const links = 'links' in b || 'url' in b ? linksOf(b) : b.confirm ? readLinks(w).map(l => ({ url: l.url })) : readLinks(w);
  const image = 'image' in b ? safeUrl(b.image) : w.image;
  const imageSuggested = 'image' in b || b.confirm ? 0 : w.image_suggested;
  await env.DB.prepare('UPDATE wishes SET title=?, links=?, image=?, image_suggested=?, price=?, note=? WHERE id=?')
    .bind(clip(b.title, 140) || w.title, JSON.stringify(links), image, image ? imageSuggested : 0,
      'price' in b ? clip(b.price, 30) : w.price, 'note' in b ? clip(b.note, 400) : w.note, id).run();
  return json({ ok: true });
}
/** An imported image. No link needed (an <img> sends no header): a wish's id is random, and the image says nothing more than its list. */
export async function wishImage(env: Env, id: string): Promise<Response> {
  const w = await env.DB.prepare('SELECT image FROM wishes WHERE id=?').bind(id).first<{ image: string | null }>();
  const m = w?.image?.match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
  if (!m) fail(404, 'Image introuvable');
  const bytes = Uint8Array.from(atob(m[2]), c => c.charCodeAt(0));
  return new Response(bytes, { headers: { 'content-type': m[1], 'cache-control': 'public, max-age=31536000, immutable', 'x-content-type-options': 'nosniff' } });
}
export async function deleteWish(env: Env, req: Request, id: string): Promise<Response> {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('DELETE FROM wishes WHERE id=? AND person=?').bind(id, p.id).run();
  return json({ ok: true });
}
export async function reorderWishes(env: Env, req: Request, b: IdsBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const ids = (Array.isArray(b.ids) ? b.ids : []).slice(0, MAX_WISHES).map(String);
  if (ids.length) await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE wishes SET pos=? WHERE id=? AND person=?').bind(i, id, p.id)));
  return json({ ok: true });
}
/** « Je m'en occupe » : reserves an idea, or gives it back. */
export async function reserve(env: Env, req: Request, id: string): Promise<Response> {
  const { p, g } = await meByToken(env, req);
  const w = await env.DB.prepare('SELECT w.*, pe.group_id gid FROM wishes w JOIN people pe ON pe.id=w.person WHERE w.id=?').bind(id).first<WishRow & { gid: string }>() || fail(404, 'Idée introuvable');
  if (w.gid !== g.id) fail(404, 'Idée introuvable');
  if (w.person === p.id) fail(400, 'C\'est votre propre liste !');
  if (w.reserved_by && w.reserved_by !== p.id) fail(409, 'Quelqu\'un s\'en occupe déjà.');
  // Avant la date choisie par l'organisateur, chacun ne réserve que dans la liste de sa personne pigée :
  // personne ne prend les plus belles idées d'une liste avant celui qui l'a pigée. (Rendre une idée reste toujours possible.)
  const o = parseOpts(g);
  if (!w.reserved_by && othersLocked(o) && (await drawMap(env, g))[p.id] !== w.person)
    fail(403, `Dans les listes des autres, on peut réserver à partir du ${new Date(o.reserveFrom + 'T12:00:00').toLocaleDateString('fr-CA', { day: 'numeric', month: 'long' })}. D'ici là, chaque liste est réservée à la personne qui l'a pigée.`);
  await env.DB.prepare('UPDATE wishes SET reserved_by=? WHERE id=?').bind(w.reserved_by ? null : p.id, id).run();
  return json({ ok: true });
}
