// Signing up and in (the shared accounts of descaps.ca, the same in every app): descaps-common's form, in Pigeon's look
// (mountSignIn, on /api/auth): an address, then its password or a code sent to it (a new account may choose a password
// at the code step), « Forgot password » (a code that only sets a new one), « Use another address ». The account page
// (#account) is descaps-common's « My account ». Locally (DEV=1), codes are not emailed: the API gives them back and the
// page shows them.
import { mountAccountPage, type AccountPageClasses } from 'descaps-common/ui/account';
import { mountSignIn } from 'descaps-common/ui/signin';
import { $, app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { refreshSession } from './menu.ts';
import { h, tx, lang } from './lang.ts';

/** The account page's and the sign-in form's parts in Pigeon's look: its cards, buttons, fields, hints and tags. */
const CLASSES: Partial<AccountPageClasses> = {
  section: 'card',
  button: 'btn',
  secondary: 'btn ghost',
  small: 'btn sm ghost',
  label: 'f',
  hint: 'hint',
  error: 'err',
  notice: 'banner',
  tag: 'tag',
};
/** Pigeon's API helper for descaps-common's pages: they give full addresses (/api/…), api() adds /api itself. */
const request = <T>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<T> => api<T>(method, url.replace(/^\/api/, ''), body);
/** Their messages: Pigeon's toast, red and longer for an error. */
const notify = (text: string, error?: boolean): void => toast(text, error ? 4500 : 3000, error);

// ---------- signing up and in (the home page, when nobody is signed in) ----------

let form: { destroy: () => void } | null = null;
/** The sign-in card; bindSignIn() makes it work. */
export const signInCard = (): string => `<div class="card" id="signIn"></div>`;

/** Draws the form in the card. resume: the page showed the form just before (a change of language): keep its step. */
export async function bindSignIn(resume: boolean): Promise<void> {
  form?.destroy();
  form = null;
  form = await mountSignIn($('#signIn'), {
    api: '/api/auth',
    account: '/api/account', // where a passkey offered after a code is added
    lang: lang(),
    classes: CLASSES,
    heading: 2,
    resume,
    request,
    notify,
    // Once signed in, the page is drawn again from the start, with the account's groups and language.
    onSignedIn: async () => {
      await refreshSession();
      location.reload();
    },
  });
}

// ---------- the account page ----------

/** The prompt shown to an old account made by a personal link: it has no address yet. */
export const needsEmailBanner = (): string =>
  `<div class="banner">${h('account.needsEmail')}<a class="btn sm" href="#account">${h('account.needsEmailLink')}</a></div>`;

let page: { destroy: () => void } | null = null;

/** #account: « My account », descaps-common's page (the same in every app), in Pigeon's frame. A change of language
 *  (its menu, as the top bar's) draws the whole view again, so the page is mounted again in the new language. */
export async function viewAccount(): Promise<void> {
  page?.destroy();
  page = null;
  document.title = tx('account.title') + ' · Pigeon';
  app.innerHTML =
    top(`<a class="l" href="#">${h('groups.title')}</a>`) +
    `<main class="wrap narrow stack"><div id="accountPage"></div>
   <section class="card"><button class="btn ghost" type="button" data-signout>${h('account.signOut')}</button></section>
  </main>${footer()}`;
  try {
    page = await mountAccountPage($('#accountPage'), {
      api: '/api/account',
      lang: lang(),
      classes: CLASSES,
      request,
      notify,
      // The primary address and the image of the account menu.
      onChange: () => {
        void refreshSession();
      },
      onSignedOut: () => {
        history.replaceState(null, '', location.pathname);
        location.reload();
      },
    });
  } catch (e) {
    fatal((e as Error).message);
  }
}
