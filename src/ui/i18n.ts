// The page's language: the `lang` cookie (shared with Potluck across the domain), else the browser's languages,
// else French: the same choice as the server's (shared/i18n.ts). The switch in the top bar sets the cookie.
// tx(): plain text (for textContent, toasts, titles). h(): HTML, for templates: the catalog's markup is kept and
// the params are escaped.
import { t, tn, langOfCookie, langOfAccept, DEFAULT_LANG, type Lang, type MessageKey, type Params } from '../../shared/i18n.ts';

let current: Lang = langOfCookie(document.cookie) ?? langOfAccept(navigator.languages || [navigator.language]) ?? DEFAULT_LANG;
document.documentElement.lang = current;

export const lang = (): Lang => current;
export const tx = (key: MessageKey, params?: Params): string => t(current, key, params);
export const txn = (key: string, n: number, params?: Params): string => tn(current, key, n, params);
/** Escapes text for HTML (the same as dom.ts's esc, here to keep this module free of imports from the UI). */
const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
const escAll = (p: Params = {}): Params => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, typeof v === 'number' ? v : esc(v)]));
export const h = (key: MessageKey, params?: Params): string => t(current, key, escAll(params));
export const hn = (key: string, n: number, params?: Params): string => tn(current, key, n, escAll(params));

/** The domain the cookie is set for: descaps.ca from pigeon.descaps.ca, so Potluck reads it too. Not on a shared suffix (pages.dev). */
function cookieDomain(): string {
  const host = location.hostname;
  if (/^[\d.]+$/.test(host) || !host.includes('.') || /\.(pages|workers)\.dev$/.test(host)) return '';
  return '; Domain=' + host.split('.').slice(-2).join('.');
}
/** Changes the language for this browser (one year), on the whole domain. */
export function setLang(l: Lang): void {
  current = l;
  document.documentElement.lang = l;
  document.cookie = `lang=${l}; Path=/; Max-Age=34560000; SameSite=Lax${cookieDomain()}${location.protocol === 'https:' ? '; Secure' : ''}`;
}
