// The end of the top bar: the account menu (signed in: My account, Sign out), or the language menu. Sign-in is shared by every app of descaps.ca:
// signing out here signs out of all of them. The session is fetched once per page (loadSession); views drawn before it
// answers get their menu filled in place when it does. (The other apps of descaps.ca open from the logo: layout.ts.)
import { headerEnd } from 'descaps-common/ui/header-end';
import { signOut } from 'descaps-common/ui/signin';
import type { SessionView } from '../../shared/api.ts';
import { api } from './api.ts';
import { lang, tx } from './lang.ts';

/** undefined: not known yet; null: nobody signed in; else the signed-in account. */
let who: { email: string | null; image: string | null } | null | undefined;
let loading: Promise<SessionView | null> | null = null;

/** GET /api/session, once per page load. Null when Pigeon does not answer. */
export function loadSession(): Promise<SessionView | null> {
  return (loading ||= api<SessionView>('GET', '/session')
    .then(
      s => s,
      () => null,
    )
    .then(s => {
      // Pigeon did not answer: who was known stays, else nobody, for the language menu.
      if (s) setWho(s.signedIn ? { email: s.email, image: s.image ?? null } : null);
      else if (who === undefined) setWho(null);
      return s;
    }));
}
/** Reads the session again (after a change on « My account »: the primary address, the image) and fills the menu. */
export function refreshSession(): Promise<SessionView | null> {
  loading = null;
  return loadSession();
}
function setWho(w: typeof who): void {
  who = w;
  for (const el of document.querySelectorAll('[data-slot=account]')) el.innerHTML = drawn();
}

/** The end of the bar (descaps-common/ui/header-end): signed in, the account menu (My account, Sign out), « My account »
 *  holding the language; signed out, the language menu (main.ts handles the choice); not known yet, nothing. */
const drawn = (): string =>
  headerEnd({
    lang: lang(),
    account: who && {
      image: who.image,
      email: who.email,
      account: { href: '#account', current: location.hash.startsWith('#account') },
    },
    picker: { label: tx('layout.language'), className: 'lang' },
  });

/** The slot that top() draws. */
export const headerSlot = (): string => `<span data-slot="account">${drawn()}</span>`;

/** Sign out (the menu's entry, and the account page's button): the session ends in every app of descaps.ca. */
export async function signOutEverywhere(): Promise<void> {
  await signOut('/api/auth');
  history.replaceState(null, '', location.pathname);
  location.reload();
}
