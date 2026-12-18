// Languages: every sentence the server or the UI shows comes from a catalog (shared/locales/), by key.
// French is the default and the fallback. The language is the `lang` cookie (fr or en, set for the whole domain,
// so Pigeon and Potluck agree), else the best of fr/en in Accept-Language, else French.
// TODO: once common/groups/ (descaps-common) replaces commun/, use its Lang, isLang and pickLang instead of these.
import { fr } from './locales/fr.ts';
import { en } from './locales/en.ts';

export type Lang = 'fr' | 'en';
export const LANGS: readonly Lang[] = ['fr', 'en'];
export const DEFAULT_LANG: Lang = 'fr';
export type MessageKey = keyof typeof fr;
export type Params = Record<string, string | number>;

/** The catalogs: the French one defines the keys, the English one must have them all (tsc checks it). */
export const MESSAGES: Record<Lang, Record<MessageKey, string>> = { fr, en };

export const isLang = (x: unknown): x is Lang => typeof x === 'string' && (LANGS as readonly string[]).includes(x);

/** The text of a key, `{param}` replaced. Falls back to French, then to the key itself. */
export function t(lang: Lang, key: MessageKey, params: Params = {}): string {
  const text = MESSAGES[lang]?.[key] ?? MESSAGES[DEFAULT_LANG][key] ?? key;
  return text.replace(/\{(\w+)\}/g, (m, p: string) => (p in params ? String(params[p]) : m));
}
/** A key with a count: `key.one` for 1 (and 0 in French), `key.other` otherwise. `{n}` is the count. */
export function tn(lang: Lang, key: string, n: number, params: Params = {}): string {
  const one = lang === 'fr' ? n < 2 : n === 1;
  return t(lang, `${key}.${one ? 'one' : 'other'}` as MessageKey, { n, ...params });
}

/** The `lang` cookie of a Cookie header, if it names a language. */
export function langOfCookie(cookie: string | null | undefined): Lang | null {
  const c = /(?:^|;\s*)lang=([^;]*)/.exec(cookie || '')?.[1]?.trim().toLowerCase();
  return isLang(c) ? c : null;
}
/** The best of fr/en in an Accept-Language header (or a list of tags, in order), if any. */
export function langOfAccept(header: string | readonly string[]): Lang | null {
  const parts = typeof header === 'string' ? header.split(',') : header;
  let best: Lang | null = null, bestQ = 0;
  for (const part of parts) {
    const [tag, ...attrs] = part.trim().split(';');
    const base = tag.trim().toLowerCase().split('-')[0];
    if (!isLang(base)) continue;
    const qAttr = attrs.map(a => a.trim()).find(a => a.startsWith('q='));
    const q = qAttr ? Number(qAttr.slice(2)) : 1;
    if (Number.isFinite(q) && q > bestQ) { best = base; bestQ = q; }
  }
  return best;
}
/** The language of a request: the `lang` cookie, then Accept-Language, else French. */
export const pickLang = (req: Request): Lang =>
  langOfCookie(req.headers.get('cookie')) ?? langOfAccept(req.headers.get('accept-language') || '') ?? DEFAULT_LANG;

// ---------- formatting ----------
/** The locale for Intl: the Canadian variants (Pigeon's families are in Canada). */
export const locale = (lang: Lang): string => (lang === 'en' ? 'en-CA' : 'fr-CA');
/** A date (YYYY-MM-DD) at noon local time, so no time zone moves it to the day before. */
const day = (d: string): Date => { const [y, m, j] = d.split('-').map(Number); return new Date(y, m - 1, j, 12); };
/** « 24 décembre » / « December 24 ». */
export const dayMonth = (lang: Lang, d: string): string => day(d).toLocaleDateString(locale(lang), { day: 'numeric', month: 'long' });
/** « mercredi 24 décembre » / « Wednesday, December 24 ». */
export const longDate = (lang: Lang, d: string | null): string =>
  d ? day(d).toLocaleDateString(locale(lang), { weekday: 'long', day: 'numeric', month: 'long' }) : '';
/** A number with the language's decimal mark: 14,975 / 14.975. */
export const decimal = (lang: Lang, n: number): string => (lang === 'fr' ? String(n).replace('.', ',') : String(n));
/** A percentage: « 14,975 % » / « 14.975% ». */
export const percent = (lang: Lang, n: number): string => (lang === 'fr' ? `${decimal(lang, n)} %` : `${n}%`);
/** An amount in dollars, cents only when there are some: « 70 $ », « 70,50 $ » / « $70 », « $70.50 ». */
export const money = (lang: Lang, n: number): string => {
  const s = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return lang === 'fr' ? `${s.replace('.', ',')} $` : `$${s}`;
};
