// Signing up and in, in Pigeon itself (the shared accounts of descaps.ca, the same as in Potluck): an email address,
// then its password or a code sent to it; a new account may choose a password at the code step. A forgotten password
// is replaced with a code (it never signs in). The account page (#account) is descaps-common's « My account ».
// Locally (DEV=1), codes are not emailed: the API gives them back and the page shows them.
import type { CodeSent, StartSignIn } from '../../shared/api.ts';
import { mountAccountPage, type AccountPageClasses } from 'descaps-common/ui/account';
import { $, val, esc, app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { refreshSession } from './menu.ts';
import { h, tx, lang } from './lang.ts';

const PASSWORD_MIN = 8;
const devLine = (code?: string): string => code ? `<p class="tag wait mt" id="devCode">${h('account.devCode', { code })}</p>` : '';
const pw = (id: string, label: 'account.password' | 'account.newPassword' | 'account.choosePassword', auto: string, required = true): string =>
  `<label class="f" for="${id}">${h(label)}</label><input type="password" id="${id}" autocomplete="${auto}" ${required ? `required minlength="${PASSWORD_MIN}"` : ''} maxlength="200">`;
const codeInput = (id: string): string =>
  `<label class="f" for="${id}">${h('account.code')}</label><input type="text" id="${id}" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required>`;

/** Once signed in: the page is drawn again from the start, with the account's groups and language. */
const signedIn = (): void => { location.reload(); };

/** A form's submit: the button waits, a refusal shows in the form's .err line. */
function onSubmit(sel: string, run: () => Promise<void>): void {
  const f = $<HTMLFormElement>(sel);
  f?.addEventListener('submit', async e => {
    e.preventDefault();
    const b = $<HTMLButtonElement>('button[type=submit], button:not([type])', f), err = $('.err', f);
    if (b) b.disabled = true; if (err) err.textContent = '';
    try { await run(); } catch (x) { if (err) err.textContent = (x as Error).message; if (b) b.disabled = false; }
  });
}

// ---------- signing up and in (the home page, when nobody is signed in) ----------

/** The sign-in card; bindSignIn() makes it work. */
export const signInCard = (): string => `<div class="card" id="signIn"></div>`;

export function bindSignIn(): void { stepEmail(''); }
const box = (): HTMLElement => $('#signIn');

function stepEmail(email: string): void {
  box().innerHTML = `<h2>${h('account.signIn.title')}</h2><p class="hint">${h('account.signIn.hint')}</p>
   <form id="fEmail" class="mt">
    <label class="f" for="aEmail">${h('account.email')}</label><input type="email" id="aEmail" autocomplete="email" required maxlength="200" value="${esc(email)}" placeholder="${h('account.emailPlaceholder')}">
    <p class="err" role="alert"></p><button class="btn big mt" style="width:100%">${h('account.continue')}</button></form>`;
  $<HTMLInputElement>('#aEmail').focus();
  onSubmit('#fEmail', async () => {
    const email = val('#aEmail').trim();
    const r = await api<StartSignIn>('POST', '/account/start', { email });
    if (r.method === 'password') stepPassword(email); else stepCode(r.email, r.known, r.devCode);
  });
}
const who = (email: string): string => `<p class="row hint"><b>${esc(email)}</b><a href="#" id="other">${h('account.otherEmail')}</a></p>`;
function bindOther(email: string): void {
  $('#other').onclick = e => { e.preventDefault(); stepEmail(email); };
}

function stepPassword(email: string): void {
  box().innerHTML = `<h2>${h('account.signIn.title')}</h2>${who(email)}
   <form id="fPw"><input type="email" autocomplete="username" value="${esc(email)}" hidden>${pw('aPw', 'account.password', 'current-password')}
    <p class="err" role="alert"></p><button class="btn big mt" style="width:100%">${h('account.signInButton')}</button></form>
   <p class="mt"><a href="#" id="forgot">${h('account.forgot')}</a></p>`;
  bindOther(email);
  $<HTMLInputElement>('#aPw').focus();
  onSubmit('#fPw', async () => { await api('POST', '/account/signin', { email, password: val('#aPw') }); signedIn(); });
  $('#forgot').onclick = async e => {
    e.preventDefault();
    try { stepReset(email, (await api<CodeSent>('POST', '/account/reset', { email })).devCode); }
    catch (x) { $('#fPw .err').textContent = (x as Error).message; }
  };
}

function stepCode(email: string, known: boolean, devCode?: string): void {
  box().innerHTML = `<h2>${h(known ? 'account.signIn.title' : 'account.newAccount.title')}</h2>${who(email)}
   <p>${h('account.codeSent', { email })}</p>${known ? '' : `<p class="hint">${h('account.newAccount.hint')}</p>`}${devLine(devCode)}
   <form id="fCode">${codeInput('aCode')}
    ${known ? '' : `<input type="email" autocomplete="username" value="${esc(email)}" hidden>${pw('aNewPw', 'account.choosePassword', 'new-password', false)}<p class="hint">${h('account.choosePasswordHint', { min: PASSWORD_MIN })}</p>`}
    <p class="err" role="alert"></p><button class="btn big mt" style="width:100%">${h(known ? 'account.signInButton' : 'account.createButton')}</button></form>
   <p class="mt"><button class="btn sm ghost" id="resend" type="button">${h('account.resend')}</button></p>`;
  bindOther(email);
  $<HTMLInputElement>('#aCode').focus();
  onSubmit('#fCode', async () => {
    const password = known ? '' : val('#aNewPw');
    await api('POST', '/account/code', { email, code: val('#aCode'), ...(password ? { password } : {}) });
    signedIn();
  });
  $('#resend').onclick = async () => {
    try {
      const r = await api<StartSignIn>('POST', '/account/start', { email });
      if (r.method === 'password') stepPassword(email); else { stepCode(r.email, r.known, r.devCode); toast(tx('account.toast.codeSent')); }
    } catch (x) { $('#fCode .err').textContent = (x as Error).message; }
  };
}

function stepReset(email: string, devCode?: string): void {
  box().innerHTML = `<h2>${h('account.reset.title')}</h2>${who(email)}
   <p>${h('account.reset.sent', { email })}</p>${devLine(devCode)}
   <form id="fReset">${codeInput('aRCode')}<input type="email" autocomplete="username" value="${esc(email)}" hidden>${pw('aRPw', 'account.newPassword', 'new-password')}
    <p class="hint">${h('account.passwordHint', { min: PASSWORD_MIN })}</p>
    <p class="err" role="alert"></p><button class="btn big mt" style="width:100%">${h('account.reset.button')}</button></form>`;
  bindOther(email);
  $<HTMLInputElement>('#aRCode').focus();
  onSubmit('#fReset', async () => {
    await api('POST', '/account/reset/finish', { email, code: val('#aRCode'), password: val('#aRPw') });
    // The code never signs in: the person signs in with the new password.
    stepPassword(email); toast(tx('account.toast.reset'), 4000);
  });
}

// ---------- the account page ----------

/** The prompt shown to an old account made by a personal link: it has no address yet. */
export const needsEmailBanner = (): string => `<div class="banner">${h('account.needsEmail')}<a class="btn sm" href="#account">${h('account.needsEmailLink')}</a></div>`;

/** The account page's parts in Pigeon's look: its cards, buttons, fields, hints and tags. */
const CLASSES: Partial<AccountPageClasses> = {
  section: 'card', button: 'btn', secondary: 'btn ghost', small: 'btn sm ghost', label: 'f',
  hint: 'hint', error: 'err', notice: 'banner', tag: 'tag'
};
let page: { destroy: () => void } | null = null;

/** #account: « My account », descaps-common's page (the same in every app), in Pigeon's frame. A change of language
 *  (its menu, as the top bar's) draws the whole view again, so the page is mounted again in the new language. */
export async function viewAccount(): Promise<void> {
  page?.destroy(); page = null;
  document.title = tx('account.title') + ' · Pigeon';
  app.innerHTML = top(`<a class="l" href="#">${h('groups.title')}</a>`) + `<main class="wrap narrow stack"><div id="accountPage"></div>
   <section class="card"><button class="btn ghost" type="button" data-signout>${h('account.signOut')}</button></section>
  </main>${footer()}`;
  try {
    page = await mountAccountPage($('#accountPage'), {
      api: '/api/account', lang: lang(), classes: CLASSES,
      // Pigeon's API helper: the refusal's text, in the page's language.
      request: (method, url, body) => api(method, url.replace(/^\/api/, ''), body),
      notify: m => toast(m, 3000),
      // The primary address and the image of the account menu.
      onChange: () => { refreshSession(); },
      onSignedOut: () => { history.replaceState(null, '', location.pathname); location.reload(); }
    });
  } catch (e) { fatal((e as Error).message); }
}
