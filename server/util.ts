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
export class HttpError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}
export function fail(status: number, msg: string): never { throw new HttpError(status, msg); }
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
export const parseOpts = (g: Pick<GroupRow, 'opts'>): Opts => { try { return JSON.parse(g.opts || '{}'); } catch { return {}; } };
/** A link: « exemple.com/x » becomes https://exemple.com/x ; anything that is not an address is dropped. */
export const safeUrl = (raw: unknown): string | null => {
  let u = clip(raw, 600);
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  try { return new URL(u).href; } catch { return null; }
};
/** `?,?,?` for an IN (…) list. */
export const marks = (a: unknown[]): string => a.map(() => '?').join(',');
