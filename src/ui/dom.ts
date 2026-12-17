// DOM helpers, the groups remembered on this device, toasts, dates and sharing.

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]);
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
export const toast = (m: string, ms = 2400): void => {
  const t = $('#toast'); t.textContent = m; t.classList.add('on');
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms);
};

/** A group this device knows: its organizer link and/or the personal link. */
export interface Saved {
  name?: string;
  admin?: string;
  me?: string;
}
/** The groups remembered on this device (localStorage 'pigeon'). */
export const store = {
  get(): { groups: Record<string, Saved> } { try { return JSON.parse(localStorage.getItem('pigeon') as string) || { groups: {} }; } catch { return { groups: {} }; } },
  set(v: { groups: Record<string, Saved> }): void { try { localStorage.setItem('pigeon', JSON.stringify(v)); } catch {} },
  put(id: string, patch: Saved): void { const s = this.get(); s.groups[id] = { ...(s.groups[id] || {}), ...patch }; this.set(s); }
};

/** The page's address without the hash: links are base() + '#…'. */
export const base = (): string => location.origin + location.pathname;
const COLORS = ['#a3123a', '#1f8a63', '#d9822b', '#3d5bd9', '#8b3fb5', '#0f8a9c', '#c2410c', '#b8326b'];
/** A round avatar: the initial on a color picked from the id. */
export const av = (name: string, id?: string): string => {
  let h = 0; for (const c of String(id || name)) h = (h * 31 + c.charCodeAt(0)) | 0;
  return `<span class="av" style="background:${COLORS[Math.abs(h) % COLORS.length]}" aria-hidden="true">${esc((name || '?').trim()[0]?.toUpperCase() || '?')}</span>`;
};
export const fmtDate = (d: string | null): string => {
  if (!d) return '';
  const [y, m, j] = d.split('-').map(Number);
  return new Date(y, m - 1, j).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
};
/** Days from today to a date (AAAA-MM-JJ), or null. */
export const daysTo = (d: string | null): number | null => {
  if (!d) return null;
  const [y, m, j] = d.split('-').map(Number); const t = new Date();
  return Math.round((new Date(y, m - 1, j).getTime() - new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime()) / 864e5);
};
/** Date et heure exactes d'une connexion : « mer. 17 déc. à 14 h 32 », avec l'année si ce n'est pas celle-ci. */
export const lastSeen = (iso: string): string => {
  const d = new Date(iso), y = d.getFullYear() !== new Date().getFullYear();
  const day = d.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short', ...(y ? { year: 'numeric' } : {}) });
  return `${day} à ${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}`;
};
export const when = (iso: string): string => new Date(iso).toLocaleString('fr-CA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export async function copy(text: string, msg = 'Lien copié'): Promise<void> {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { prompt?.('Copiez ce lien :', text); }
}
/** The phone's share sheet, or a copy of the message when there is none. */
export async function share(text: string, url: string, title: string): Promise<void> {
  if (navigator.share) {
    try { await navigator.share({ title, text, url }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  copy(text + ' ' + url, 'Message copié : collez-le dans un texto ou un courriel');
}
