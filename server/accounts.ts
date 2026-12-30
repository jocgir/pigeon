// Accounts, served by Pigeon itself in its own look, with descaps-common's handlers: signing up and in (a password, or a
// code sent by email), a forgotten password and signing out (signInApi, under /api/auth), and « My account »
// (accountApi, under /api/account). Pigeon gives them its email frame. The rules and the tables are descaps-common's
// (one account for every app of descaps.ca, in the shared database, binding PL); Pigeon never changes their schema. The personal and organizer links need no account: they do not go through here.
import {
  accountsConfig,
  sessionCookies,
  signInApi,
  accountApi,
  accountMail,
  sendAccountMail,
  type AccountsConfig,
  type CodePurpose,
} from 'descaps-common';
import { plAccount, requestLang, IMAGE_BASE } from './potluck.ts';
import type { Env, Body } from './types.ts';

const APP = 'Pigeon';

function cfgOf(env: Env): AccountsConfig {
  // Locally (DEV=1, which also shows the codes on the page) new passwords are not checked against Have I Been Pwned,
  // so the local server and the tests work offline. Never so in production.
  const dev = env.DEV === '1';
  return accountsConfig(env.PL, env.ACCOUNTS_SECRET, dev, { breachCheck: !dev });
}
const ipOf = (req: Request): string | null => req.headers.get('cf-connecting-ip');

/** A JSON answer that also sets (token) or removes ('') the session cookie. */
export function withSession(env: Env, req: Request, res: Response, token: string): Response {
  for (const c of sessionCookies(req, token, env.COOKIE_DOMAIN)) res.headers.append('set-cookie', c);
  return res;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** Pigeon's email frame around the shared text: the red band with the name, the text on white. */
const frame = (
  inner: string,
  host: string,
): string => `<!doctype html><html><body style="margin:0;background:#fbf0f3;font-family:'Nunito Sans',system-ui,sans-serif;color:#2b1220">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fff;border-radius:18px;overflow:hidden;border:1px solid #efdde4">
<tr><td style="background:#a3123a;color:#fff;padding:16px 24px;font:700 24px Fredoka,'Nunito Sans',sans-serif">Pigeon</td></tr>
<tr><td style="padding:22px 24px 8px;font-size:16px;line-height:1.55">${inner}</td></tr>
<tr><td style="padding:0 24px 20px;color:#7a5d6a;font-size:12px">${esc(host)}</td></tr>
</table></td></tr></table></body></html>`;

/** Emails a code in the request's language. Locally without a mail key, nothing is sent: the code comes back for the page. */
async function sendCode(
  env: Env,
  req: Request,
  cfg: AccountsConfig,
  purpose: CodePurpose,
  to: string,
  code: string,
): Promise<string | undefined> {
  const host = new URL(req.url).host;
  const mail = accountMail(purpose, { code, app: APP, host }, await requestLang(env, req));
  const r = await sendAccountMail(cfg, to, { ...mail, html: frame(mail.html, host) }, APP);
  return r.simulated ? code : undefined;
}

// ---------- signing up, signing in, a forgotten password, signing out ----------

/** /api/auth/…: descaps-common's sign-in handler (the routes of its shared form): /start, /code, /password, /reset,
 *  /reset/finish, /signout. `path` is the rest after /auth. Null for a path it does not own. */
export function signIn(env: Env, req: Request, path: string, body: Body | undefined): Promise<Response | null> {
  const cfg = cfgOf(env);
  return signInApi(cfg, req, {
    path,
    body,
    domain: env.COOKIE_DOMAIN,
    ip: ipOf(req),
    sendCode: async (purpose, to, code) => {
      const devCode = await sendCode(env, req, cfg, purpose, to, code);
      return devCode ? { devCode } : {};
    },
  });
}

// ---------- « My account » ----------

/** /api/account/…: « My account », descaps-common's handler (addresses, password, language, images, sign out of every
 *  device), the same in every app. `path` is the rest after /account ('' for the view). Null for a path it does not own.
 *  The image GET needs no session; any other route reads the session once (so its cookie is refreshed as elsewhere). */
export async function accountPage(env: Env, req: Request, path: string, body: Body | undefined): Promise<Response | null> {
  const cfg = cfgOf(env);
  const image = req.method === 'GET' && path.startsWith('/images/');
  return accountApi(cfg, req, {
    app: 'pigeon',
    path,
    body,
    domain: env.COOKIE_DOMAIN,
    imageBase: IMAGE_BASE,
    ip: ipOf(req),
    ...(image ? {} : { account: await plAccount(env, req) }),
    sendCode: async (purpose, to, code) => {
      const devCode = await sendCode(env, req, cfg, purpose, to, code);
      return devCode ? { devCode } : {};
    },
    sendNotice: (to, mail) => {
      const { host } = new URL(req.url);
      return sendAccountMail(cfg, to, { ...mail, html: frame(mail.html, host) }, APP);
    },
  });
}

/** The session is extended once a day: the cookie is set again with it, on whatever answer read the account. */
export async function refreshCookie(
  env: Env,
  req: Request,
  res: Response,
  looked: Promise<{ token: string; refresh: boolean } | null> | undefined,
): Promise<Response> {
  const acc = looked && (await looked);
  if (!acc?.refresh || res.headers.has('set-cookie')) return res;
  return withSession(env, req, new Response(res.body, res), acc.token);
}
