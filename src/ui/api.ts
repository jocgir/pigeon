// Calls to the API. auth: the organizer link ({ admin }) or a personal link ({ me }), sent as X-Admin / X-Me.
// Response types are in shared/api.ts. The server answers in the language of the `lang` cookie, which the browser sends.
import type { ErrorResponse, Ok } from '../../shared/api.ts';
import { tx } from './lang.ts';

export interface Auth {
  admin?: string;
  me?: string;
}
/** A refusal of the API: its text (in the page's language) and its message key (e.g. account.confirmedEmailRequired). */
export class ApiError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}
export async function api<T = Ok>(method: string, path: string, body?: unknown, auth: Auth = {}): Promise<T> {
  const h: Record<string, string> = { 'content-type': 'application/json' };
  if (auth.admin) h['x-admin'] = auth.admin;
  if (auth.me) h['x-me'] = auth.me;
  const r = await fetch('/api' + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  let d: unknown = {};
  try {
    d = await r.json();
  } catch {}
  if (!r.ok) throw new ApiError((d as ErrorResponse).error || tx('common.serverDown'), (d as ErrorResponse).code);
  return d as T;
}
