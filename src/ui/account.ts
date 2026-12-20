// Signing up and in, in Pigeon itself (the shared accounts of descaps.ca, the same as in Potluck): an email address,
// then its password or a code sent to it; a new account may choose a password at the code step. A forgotten password
// is replaced with a code (it never signs in). The account page (#account): addresses, password, signing out.
// Locally (DEV=1), codes are not emailed: the API gives them back and the page shows them.
import type { AccountView, CodeSent, StartSignIn } from '../../shared/api.ts';
import { $, $$, val, esc, app, toast } from './dom.ts';
import { api } from './api.ts';
import { top, footer, fatal } from './layout.ts';
import { redraw } from './nav.ts';
import { h, tx } from './lang.ts';

const PASSWORD_MIN = 8;
const devLine = (code?: string): string => code ? `<p class="tag wait mt" id="devCode">${h('account.devCode', { code })}</p>` : '';
const pw = (id: string, label: 'account.password' | 'account.newPassword' | 'account.choosePassword' | 'account.currentPassword', auto: string, required = true): string =>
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

export async function viewAccount(): Promise<void> {
  let v: AccountView;
  try { v = await api<AccountView>('GET', '/account'); } catch (e) { return fatal((e as Error).message); }
  document.title = tx('account.title') + ' · Pigeon';
  const row = (e: { email: string; primary: boolean }) => `<li><b>${esc(e.email)}</b>${e.primary ? `<span class="tag ok">${h('account.primary')}</span>`
    : `<span class="row"><button class="btn sm ghost" data-primary="${esc(e.email)}">${h('account.makePrimary')}</button><button class="btn sm ghost danger" data-remove="${esc(e.email)}">${h('account.remove')}</button></span>`}</li>`;
  const pending = (e: string) => `<li><b>${esc(e)}</b><span class="tag wait">${h('account.pending')}</span><button class="btn sm ghost" data-code="${esc(e)}">${h('account.enterCode')}</button></li>`;
  app.innerHTML = top(`<a class="l" href="#">${h('groups.title')}</a>`) + `<main class="wrap narrow stack">
   <h1>${h('account.title')}</h1>
   ${v.needsEmail ? `<div class="banner">${h('account.needsEmail')}</div>` : ''}
   <section class="card"><h2>${h('account.emails')}</h2><p class="hint">${h('account.emailsHint')}</p>
    <ul class="people mt" id="emails">${v.emails.map(row).join('')}${v.pending.map(pending).join('')}</ul>
    <form id="fAdd" class="mt"><label class="f" for="addEmail">${h('account.addEmail')}</label>
     <div class="row"><input type="email" id="addEmail" autocomplete="email" required maxlength="200" style="flex:1"><button class="btn">${h('account.addButton')}</button></div>
     <p class="err" role="alert"></p></form>
    <div id="confirm"></div></section>
   <section class="card"><h2>${h('account.passwordTitle')}</h2><p class="hint">${h(v.password ? 'account.passwordSet' : 'account.passwordNone')}</p>
    <form id="fSetPw"><input type="text" autocomplete="username" value="${esc(v.emails[0]?.email || '')}" hidden>
     ${v.password ? pw('curPw', 'account.currentPassword', 'current-password') : ''}${pw('setPw', 'account.newPassword', 'new-password')}
     <p class="hint">${h('account.passwordHint', { min: PASSWORD_MIN })}</p>
     <p class="err" role="alert"></p><button class="btn mt">${h('account.setPassword')}</button></form></section>
   <section class="card"><button class="btn ghost" id="signOut">${h('account.signOut')}</button></section>
  </main>${footer()}`;
  const confirmForm = (email: string, devCode?: string): void => {
    $('#confirm').innerHTML = `<form id="fConfirm" class="mt"><p>${h('account.codeSent', { email })}</p>${devLine(devCode)}${codeInput('addCode')}
      <p class="err" role="alert"></p><button class="btn mt">${h('account.confirm')}</button></form>`;
    $<HTMLInputElement>('#addCode').focus();
    onSubmit('#fConfirm', async () => { await api('POST', '/account/emails/confirm', { email, code: val('#addCode') }); toast(tx('account.toast.added')); redraw(); });
  };
  onSubmit('#fAdd', async () => {
    const email = val('#addEmail').trim();
    const r = await api<CodeSent>('POST', '/account/emails', { email });
    $<HTMLButtonElement>('#fAdd button').disabled = false;
    confirmForm(email.toLowerCase(), r.devCode);
  });
  for (const b of $$<HTMLButtonElement>('[data-code]')) b.onclick = () => confirmForm(b.dataset.code as string);
  for (const b of $$<HTMLButtonElement>('[data-primary]')) b.onclick = async () => {
    try { await api('POST', '/account/emails/primary', { email: b.dataset.primary }); toast(tx('account.toast.primary')); redraw(); } catch (x) { toast((x as Error).message, 4000); }
  };
  for (const b of $$<HTMLButtonElement>('[data-remove]')) b.onclick = async () => {
    if (!confirm(tx('account.removeConfirm', { email: b.dataset.remove as string }))) return;
    try { await api('POST', '/account/emails/remove', { email: b.dataset.remove }); toast(tx('account.toast.removed')); redraw(); } catch (x) { toast((x as Error).message, 4000); }
  };
  onSubmit('#fSetPw', async () => {
    await api('PUT', '/account/password', { password: val('#setPw'), ...(v.password ? { current: val('#curPw') } : {}) });
    toast(tx('account.toast.password')); redraw();
  });
  $('#signOut').onclick = async () => {
    await api('POST', '/account/signout').catch(() => {});
    history.replaceState(null, '', location.pathname); location.reload();
  };
}
