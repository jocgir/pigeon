// The account menu of the top bar (signed in: My account, Sign out). Sign-in is shared by every app of descaps.ca:
// signing out here signs out of all of them. The session is fetched once per page (loadSession); views drawn before it
// answers get their menu filled in place when it does. (The other apps of descaps.ca open from the logo: layout.ts.)
import { signOut } from 'descaps-common/ui/signin';
import type { SessionView } from '../../shared/api.ts';
import { esc } from './dom.ts';
import { api } from './api.ts';
import { h } from './lang.ts';

/** undefined: not known yet; null: nobody signed in; else the signed-in account. */
let who: { email: string | null; image: string | null } | null | undefined;
let loading: Promise<SessionView | null> | null = null;

/** GET /api/session, once per page load. Null when Pigeon does not answer. */
export function loadSession(): Promise<SessionView | null> {
  return loading ||= api<SessionView>('GET', '/session').then(s => s, () => null).then(s => {
    if (s) setWho(s.signedIn ? { email: s.email, image: s.image ?? null } : null);
    return s;
  });
}
/** Reads the session again (after a change on « My account »: the primary address, the image) and fills the menu. */
export function refreshSession(): Promise<SessionView | null> {
  loading = null;
  return loadSession();
}
function setWho(w: typeof who): void {
  who = w;
  for (const el of document.querySelectorAll('[data-slot=account]')) el.innerHTML = accountMenu();
}

/** Signed in: the account's image in Pigeon (if any) and address (or « My account »), opening My account and Sign out. */
const accountMenu = (): string => who ? `<details class="acct"><summary aria-label="${h('account.menu')}">${who.image ? `<img class="acct-img" src="${esc(who.image)}" alt="">` : ''}${esc(who.email || '') || h('account.title')}</summary>
  <div class="acct-pop"><a class="item" href="#account">${h('account.title')}</a><button class="item" type="button" data-signout>${h('account.signOut')}</button></div></details>` : '';

/** The slot that top() draws. */
export const accountSlot = (): string => `<span data-slot="account">${accountMenu()}</span>`;

/** Sign out (the menu's entry, and the account page's button): the session ends in every app of descaps.ca. */
export async function signOutEverywhere(): Promise<void> {
  await signOut('/api/auth');
  history.replaceState(null, '', location.pathname); location.reload();
}
