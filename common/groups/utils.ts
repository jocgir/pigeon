// Copy of descaps-common (groups/). Do not edit here: change descaps-common, then copy again.
// Small dependency-free helpers: refusals, ids, text.
import { message, DEFAULT_LANG, type Lang, type MessageKey, type Params } from './messages.ts';

/**
 * A refusal to show the person (HTTP status and message key). The apps return it as JSON, with
 * `refusal.text(lang)` in the person's language. The Error message is the French text, for logs.
 */
export class Refusal extends Error {
  status: number;
  key: MessageKey;
  params: Params;
  constructor(status: number, key: MessageKey, params: Params = {}) {
    super(message(key, params, DEFAULT_LANG));
    this.status = status;
    this.key = key;
    this.params = params;
  }
  /** The message in a language (French fallback). */
  text(lang: Lang = DEFAULT_LANG): string { return message(this.key, this.params, lang); }
}
export function refuse(status: number, key: MessageKey, params?: Params): never { throw new Refusal(status, key, params); }

export const now = (): string => new Date().toISOString();
export const rid = (n = 12): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const clip = (s: unknown, n: number): string | null => (s == null ? null : String(s).trim().slice(0, n)) || null;
export const normEmail = (e: unknown): string => String(e || '').trim().toLowerCase();
export const validEmail = (e: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200;
/** "?,?,?" for an SQL list. */
export const placeholders = (n: number): string => Array(n).fill('?').join(',');

/** The dish categories of a new group (message key, emoji): it is ready for Potluck, wherever it was created. */
export const DEFAULT_CATEGORIES: [MessageKey, string][] = [
  ['category.starters', '🥗'], ['category.mains', '🍲'], ['category.sides', '🥔'], ['category.salads', '🥬'],
  ['category.desserts', '🍰'], ['category.drinks', '🥤'], ['category.other', '🧺']
];
/** The default categories as stored for a new group: [name, emoji] in a language. */
export const defaultCategories = (lang: Lang = DEFAULT_LANG): [string, string][] =>
  DEFAULT_CATEGORIES.map(([key, emoji]) => [message(key, {}, lang), emoji]);
