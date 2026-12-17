// Wish lists: one's own list, and reserving an idea on someone else's (never shown to its owner).
import type { Wish } from '../shared/api.ts';
import { now, rid, json, fail, clip, safeUrl } from './util.ts';
import { meByToken } from './access.ts';
import type { Env, WishRow, WishBody, IdsBody } from './types.ts';

export const MAX_WISHES = 60;

/** A wish as `viewer` sees it: the reservation is hidden from the list's owner. */
export function wishOut(w: WishRow, viewer: string, owner: string): Wish {
  const o: Wish = { id: w.id, title: w.title, url: w.url, price: w.price, note: w.note };
  if (viewer !== owner) o.reserved = w.reserved_by ? (w.reserved_by === viewer ? 'me' : 'other') : null;
  return o;
}
export async function addWish(env: Env, req: Request, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const title = clip(b.title, 140) || fail(400, 'Décrivez le cadeau');
  const n = ((await env.DB.prepare('SELECT COUNT(*) n FROM wishes WHERE person=?').bind(p.id).first<{ n: number }>()) as { n: number }).n;
  if (n >= MAX_WISHES) fail(400, `Votre liste est pleine (${MAX_WISHES} idées).`);
  await env.DB.prepare('INSERT INTO wishes (id,person,title,url,price,note,pos,created) VALUES (?,?,?,?,?,?,?,?)')
    .bind(rid(9), p.id, title, safeUrl(b.url), clip(b.price, 30), clip(b.note, 400), n, now()).run();
  return json({ ok: true });
}
export async function updateWish(env: Env, req: Request, id: string, b: WishBody): Promise<Response> {
  const { p } = await meByToken(env, req);
  const w = await env.DB.prepare('SELECT * FROM wishes WHERE id=? AND person=?').bind(id, p.id).first<WishRow>() || fail(404, 'Idée introuvable');
  await env.DB.prepare('UPDATE wishes SET title=?, url=?, price=?, note=? WHERE id=?')
    .bind(clip(b.title, 140) || w.title, 'url' in b ? safeUrl(b.url) : w.url, 'price' in b ? clip(b.price, 30) : w.price, 'note' in b ? clip(b.note, 400) : w.note, id).run();
  return json({ ok: true });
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
  await env.DB.prepare('UPDATE wishes SET reserved_by=? WHERE id=?').bind(w.reserved_by ? null : p.id, id).run();
  return json({ ok: true });
}
