// DOM helpers, the exchanges remembered on this device, toasts, dates and sharing.
import { lang, tx } from './lang.ts';
import { formatDate } from 'descaps-common/i18n';

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c],
  );
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
/** A short message at the bottom of the page; error: in red. */
export const toast = (m: string, ms = 2400, error = false): void => {
  const t = $('#toast');
  t.textContent = m;
  t.classList.add('on');
  t.classList.toggle('bad', error);
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), ms);
};

/** An exchange this device knows: its organizer link and/or the personal link. */
export interface Saved {
  name?: string;
  admin?: string;
  me?: string;
}
/** The exchanges remembered on this device (localStorage 'pigeon'; the key `groups` predates the word « exchange »). */
export const store = {
  get(): { groups: Record<string, Saved> } {
    try {
      return JSON.parse(localStorage.getItem('pigeon') as string) || { groups: {} };
    } catch {
      return { groups: {} };
    }
  },
  set(v: { groups: Record<string, Saved> }): void {
    try {
      localStorage.setItem('pigeon', JSON.stringify(v));
    } catch {}
  },
  put(id: string, patch: Saved): void {
    const s = this.get();
    s.groups[id] = { ...(s.groups[id] || {}), ...patch };
    this.set(s);
  },
};

/** The page's address without the hash: links are base() + '#…'. */
export const base = (): string => location.origin + location.pathname;
const COLORS = ['#a3123a', '#1f8a63', '#d9822b', '#3d5bd9', '#8b3fb5', '#0f8a9c', '#c2410c', '#b8326b'];
/** A round avatar: the person's account image in Pigeon (« My account ») when they have one, else the initial on a
 *  color picked from the id. */
export const av = (name: string, id?: string, image?: string | null): string => {
  if (image) return `<img class="av" src="${esc(image)}" alt="" loading="lazy" width="36" height="36">`;
  let h = 0;
  for (const c of String(id || name)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return `<span class="av" style="background:${COLORS[Math.abs(h) % COLORS.length]}" aria-hidden="true">${esc((name || '?').trim()[0]?.toUpperCase() || '?')}</span>`;
};
/** Someone shown with their avatar: a couple taking part together (two members or more) shows both images side by
 *  side and the 👫 mark. */
export interface Face {
  id: string;
  name: string;
  image?: string | null;
  members?: { id: string; name: string; image: string | null }[];
}
export const together = (p: Face): boolean => (p.members?.length || 0) > 1;
export const faces = (p: Face): string =>
  together(p) ? `<span class="avs">${(p.members || []).map(m => av(m.name, m.id, m.image)).join('')}</span>` : av(p.name, p.id, p.image);
/** The small « take part together » mark, after a couple's names. */
export const jointMark = (p: Face): string =>
  together(p) ? ` <span class="joint" title="${esc(tx('joint.mark'))}" role="img" aria-label="${esc(tx('joint.mark'))}">👫</span>` : '';
/** « mercredi 24 décembre » / « Wednesday, December 24 ». */
export const fmtDate = (d: string | null): string => (d ? formatDate(lang(), d, { weekday: 'long', day: 'numeric', month: 'long' }) : '');
/** « 24 décembre » / « December 24 ». */
export const dayMonth = (d: string): string => formatDate(lang(), d, { day: 'numeric', month: 'long' });
/** Days from today to a date (YYYY-MM-DD), or null. */
export const daysTo = (d: string | null): number | null => {
  if (!d) return null;
  const [y, m, j] = d.split('-').map(Number);
  const t = new Date();
  return Math.round((new Date(y, m - 1, j).getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 864e5);
};
/** The exact date and time of a login: « mer. 17 déc., 14 h 32 » / « Wed, Dec 17, 2:32 p.m. », with the year if not this one. */
export const lastSeen = (iso: string): string => {
  const y = new Date(iso).getFullYear() !== new Date().getFullYear();
  return formatDate(lang(), iso, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(y ? { year: 'numeric' } : {}),
    hour: 'numeric',
    minute: '2-digit',
  });
};
export const when = (iso: string): string =>
  formatDate(lang(), iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export async function copy(text: string, msg = tx('common.linkCopied')): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    prompt?.(tx('common.copyThis'), text);
  }
}
/** The phone's share sheet, or a copy of the message when there is none. */
export async function share(text: string, url: string, title: string): Promise<void> {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
    }
  }
  void copy(text + ' ' + url, tx('common.messageCopied'));
}
