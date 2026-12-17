// Small helpers: responses, errors, ids and validation.
import type { Opts } from '../shared/api.ts';
import type { GroupRow } from './types.ts';

export const now = (): string => new Date().toISOString();
export const rid = (n = 18): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const json = (data: unknown, status = 200): Response => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
// Un refus du code commun des groupes (descaps-commun) est aussi un HttpError : le routeur les rend pareil.
import { Refus } from '../commun/groupes/outils.ts';
export { Refus };
export class HttpError extends Refus {}
export function fail(status: number, msg: string): never { throw new HttpError(status, msg); }
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
export const parseOpts = (g: Pick<GroupRow, 'opts'>): Opts => { try { return JSON.parse(g.opts || '{}'); } catch { return {}; } };
/** A web address: « exemple.com/x » becomes https://exemple.com/x ; anything else (javascript:, data:…) is dropped. */
export const safeUrl = (raw: unknown): string | null => {
  let u = clip(raw, 600);
  if (!u) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:/i.test(u)) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try { const x = new URL(u); return x.hostname.includes('.') ? x.href : null; } catch { return null; }
};
/** `?,?,?` for an IN (…) list. */
export const marks = (a: unknown[]): string => a.map(() => '?').join(',');
