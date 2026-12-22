// Small helpers: responses, errors, ids and validation.
import type { Opts } from '../shared/api.ts';
import { taxesOf } from '../shared/budget.ts';
import type { MessageKey, Params } from './i18n.ts';
import type { Env, GroupRow } from './types.ts';

export const now = (): string => new Date().toISOString();
export const rid = (n = 18): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};
export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
/** A refusal to show the person: an HTTP status and a message key. The router sends it in the request's language. */
export class HttpError extends Error {
  status: number;
  key: MessageKey;
  params: Params;
  constructor(status: number, key: MessageKey, params: Params = {}) {
    super(key);
    this.status = status;
    this.key = key;
    this.params = params;
  }
}
export function fail(status: number, key: MessageKey, params?: Params): never {
  throw new HttpError(status, key, params);
}
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
/** A group's settings. Values stored before the code was in English are read as their English names. */
export const parseOpts = (g: Pick<GroupRow, 'opts'>): Opts => {
  let o: Opts;
  try {
    o = JSON.parse(g.opts || '{}') || {};
  } catch {
    return {};
  }
  if (o.taxes !== undefined) {
    const taxes = taxesOf(o.taxes);
    if (taxes) o.taxes = taxes;
    else delete o.taxes;
  }
  return o;
};
/** A web address: « example.com/x » becomes https://example.com/x ; anything else (javascript:, data:…) is dropped. */
export const safeUrl = (raw: unknown): string | null => {
  let u = clip(raw, 600);
  if (!u) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:/i.test(u)) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try {
    const x = new URL(u);
    return x.hostname.includes('.') ? x.href : null;
  } catch {
    return null;
  }
};
/** `?,?,?` for an IN (…) list of n values. */
export const placeholders = (n: number): string => Array(n).fill('?').join(',');
/** Fixed-window counter (as in Potluck): past `limit` calls in `windowMs` for `key`, a 429 with the message `key`. */
export async function throttle(env: Env, key: string, limit: number, windowMs: number, msg: MessageKey): Promise<void> {
  const t = Date.now();
  const row = await env.DB.prepare('SELECT n, start FROM pigeon_throttle WHERE key=?').bind(key).first<{ n: number; start: number }>();
  if (row && row.start > t - windowMs) {
    if (row.n >= limit) fail(429, msg);
    await env.DB.prepare('UPDATE pigeon_throttle SET n=n+1 WHERE key=?').bind(key).run();
  } else {
    await env.DB.prepare(
      'INSERT INTO pigeon_throttle (key,n,start) VALUES (?,1,?) ON CONFLICT(key) DO UPDATE SET n=1, start=excluded.start',
    )
      .bind(key, t)
      .run();
  }
}
