// Accounts, served by Pigeon itself in its own look: signing up and in (a password, or a code sent by email), a
// forgotten password, signing out, and the account page (addresses, password). The rules and the tables are
// descaps-common's (one account for every app of descaps.ca, in the shared database, binding PL); Pigeon never changes
// their schema. The personal and organizer links need no account: they do not go through here.
import {
  accountsConfig, openSession, signOut as sharedSignOut, sessionCookies, startSignIn, finishSignIn, passwordSignIn,
  startReset, finishReset, setPassword, accountEmails, startAddEmail, finishAddEmail, removeEmail, makePrimary, needsEmail,
  accountMail, sendAccountMail, type AccountsConfig, type CodePurpose
} from 'descaps-common';
import type { AccountView, CodeSent, StartSignIn } from '../shared/api.ts';
import { json } from './util.ts';
import { needAccount } from './groups.ts';
import { requestLang } from './potluck.ts';
import type { Env, Body } from './types.ts';

const APP = 'Pigeon';

function cfgOf(env: Env): AccountsConfig {
  return accountsConfig(env.PL, env.ACCOUNTS_SECRET, env.DEV === '1');
}
const ipOf = (req: Request): string | null => req.headers.get('cf-connecting-ip');

/** A JSON answer that also sets (token) or removes ('') the session cookie. */
export function withSession(env: Env, req: Request, res: Response, token: string): Response {
  for (const c of sessionCookies(req, token, env.COOKIE_DOMAIN)) res.headers.append('set-cookie', c);
  return res;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Pigeon's email frame around the shared text: the red band with the name, the text on white. */
const frame = (inner: string, host: string): string => `<!doctype html><html><body style="margin:0;background:#fbf0f3;font-family:'Nunito Sans',system-ui,sans-serif;color:#2b1220">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #efdde4">
<tr><td style="background:#a3123a;color:#fff;padding:16px 24px;font:700 24px Fredoka,'Nunito Sans',sans-serif">Pigeon</td></tr>
<tr><td style="padding:22px 24px 8px;font-size:16px;line-height:1.55">${inner}</td></tr>
<tr><td style="padding:0 24px 20px;color:#7a5d6a;font-size:12px">${esc(host)}</td></tr>
</table></td></tr></table></body></html>`;

/** Emails a code in the request's language. Locally without a mail key, nothing is sent: the code comes back for the page. */
async function sendCode(env: Env, req: Request, cfg: AccountsConfig, purpose: CodePurpose, to: string, code: string): Promise<string | undefined> {
  const host = new URL(req.url).host;
  const mail = accountMail(purpose, { code, app: APP, host }, await requestLang(env, req));
  const r = await sendAccountMail(cfg, to, { ...mail, html: frame(mail.html, host) }, APP);
  return r.simulated ? code : undefined;
}
/** Opens a session for an account and answers with its cookie. */
async function signIn(env: Env, req: Request, accountId: string, extra: Record<string, unknown> = {}): Promise<Response> {
  const s = await openSession(cfgOf(env).db, req, accountId);
  await s.stmt.run();
  return withSession(env, req, json({ ok: true, ...extra }), s.token);
}

// ---------- signing up, signing in, signing out ----------

/** POST /api/account/start { email }: the password field, or a code sent to the address (known or new). */
export async function start(env: Env, req: Request, b: Body): Promise<Response> {
  const cfg = cfgOf(env);
  const r = await startSignIn(cfg, { email: b.email, ip: ipOf(req) });
  if (r.method === 'password') return json({ method: 'password' } satisfies StartSignIn);
  const devCode = await sendCode(env, req, cfg, 'signin', r.email, r.code);
  return json({ method: 'code', email: r.email, known: r.known, ...(devCode ? { devCode } : {}) } satisfies StartSignIn);
}
/** POST /api/account/code { email, code, password? }: signs in, or signs up (a new account may choose a password). */
export async function enterCode(env: Env, req: Request, b: Body): Promise<Response> {
  const r = await finishSignIn(cfgOf(env), { email: b.email, code: b.code, password: b.password });
  return signIn(env, req, r.accountId, { created: r.created });
}
/** POST /api/account/signin { email, password } */
export async function signInWithPassword(env: Env, req: Request, b: Body): Promise<Response> {
  const r = await passwordSignIn(cfgOf(env), { email: b.email, password: b.password, ip: ipOf(req) });
  return signIn(env, req, r.accountId);
}
/** POST /api/account/signout: descaps-common's shared handler. This browser's sessions end, and pl_session is removed
 *  for the whole domain and for the host: signed out of every app of descaps.ca. */
export function signOut(env: Env, req: Request): Promise<Response> {
  return sharedSignOut(env.PL, req, env.COOKIE_DOMAIN);
}

// ---------- a forgotten password ----------

/** POST /api/account/reset { email }: a code to choose a new password. The same answer whether the account exists or not
 *  (only locally, the code shows). */
export async function reset(env: Env, req: Request, b: Body): Promise<Response> {
  const cfg = cfgOf(env);
  const r = await startReset(cfg, { email: b.email, ip: ipOf(req) });
  const devCode = r ? await sendCode(env, req, cfg, 'reset', r.email, r.code) : undefined;
  return json({ ok: true, ...(devCode ? { devCode } : {}) } satisfies CodeSent);
}
/** POST /api/account/reset/finish { email, code, password }: the new password. Never signs in: the person then signs in with it. */
export async function finishPasswordReset(env: Env, req: Request, b: Body): Promise<Response> {
  await finishReset(cfgOf(env), { email: b.email, code: b.code, password: b.password });
  return json({ ok: true });
}

// ---------- the account page ----------

/** GET /api/account: the addresses (primary first), those waiting for their code, and whether it has a password. */
export async function accountView(env: Env, req: Request): Promise<Response> {
  const acc = await needAccount(env, req), db = cfgOf(env).db;
  const e = await accountEmails(db, acc.id);
  return json({ ...e, needsEmail: await needsEmail(db, acc.id) } satisfies AccountView);
}
/** POST /api/account/emails { email }: a code is sent to the new address. */
export async function addEmail(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req), cfg = cfgOf(env);
  const r = await startAddEmail(cfg, acc.id, { email: b.email, ip: ipOf(req) });
  const devCode = await sendCode(env, req, cfg, 'add', r.email, r.code);
  return json({ ok: true, ...(devCode ? { devCode } : {}) } satisfies CodeSent);
}
/** POST /api/account/emails/confirm { email, code }: the address counts from now on (groups by that address too). */
export async function confirmEmail(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  await finishAddEmail(cfgOf(env), acc.id, { email: b.email, code: b.code });
  return json({ ok: true });
}
/** POST /api/account/emails/remove { email } (not the primary one). */
export async function dropEmail(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  await removeEmail(cfgOf(env).db, acc.id, b.email);
  return json({ ok: true });
}
/** POST /api/account/emails/primary { email } */
export async function primaryEmail(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  await makePrimary(cfgOf(env).db, acc.id, b.email);
  return json({ ok: true });
}
/** PUT /api/account/password { current?, password }: sets or changes it; the account's other sessions end, this one stays. */
export async function changePassword(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  await setPassword(cfgOf(env), acc.id, { current: b.current, password: b.password }, acc.hash);
  return json({ ok: true });
}

/** The session is extended once a day: the cookie is set again with it, on whatever answer read the account. */
export async function refreshCookie(env: Env, req: Request, res: Response, looked: Promise<{ token: string; refresh: boolean } | null> | undefined): Promise<Response> {
  const acc = looked && await looked;
  if (!acc?.refresh || res.headers.has('set-cookie')) return res;
  return withSession(env, req, new Response(res.body, res), acc.token);
}
