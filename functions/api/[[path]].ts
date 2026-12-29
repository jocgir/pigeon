// Pigeon: the API (Cloudflare Pages Functions + D1)
//
// No passwords: the organizer has an organizer link (X-Admin header), each participant a personal link
// (X-Me header), made when they open their invitation or sign up. Or a descaps.ca account, signed up and in here
// (server/accounts.ts, /auth and /account), shared with Potluck and the other apps.
//
// The code lives in server/ (one module per area) and shared/ (rules shared with the UI). This file only routes requests.
// Errors are { error, code }: `error` in the request's language (server/i18n.ts, locales/server/), `code` the message key.

import { json, fail, HttpError } from '../../server/util.ts';
import { Refusal } from 'descaps-common';
import { sessionView, saveLang, requestLang, lookedUp } from '../../server/potluck.ts';
import * as accounts from '../../server/accounts.ts';
import { t } from '../../server/i18n.ts';
import type { ErrorResponse } from '../../shared/api.ts';
import {
  createExchange,
  getAdmin,
  updateExchange,
  addPerson,
  updatePerson,
  removePerson,
  reinvite,
  deleteExchange,
  addPersonMember,
  splitPerson,
} from '../../server/organizer.ts';
import { together, split } from '../../server/joint.ts';
import { runDraw, deleteDraw, newEdition, declareDraw, clearDeclaration } from '../../server/draw.ts';
import { claimInfo, claimInvite, joinInfo, join } from '../../server/join.ts';
import { meView, seenChange, setAvoid, sendMessage } from '../../server/me.ts';
import { addWish, updateWish, deleteWish, reorderWishes, reserve, wishImage } from '../../server/wishes.ts';
import { answerAsked, answerNotice, picker, pickerPhoto, releaseHeld, savePicks } from '../../server/gifts.ts';
import { groupView, createGroupExchange } from '../../server/groups.ts';
import { manage, newGroup } from '../../server/manage.ts';
import type { Env, Body } from '../../server/types.ts';

type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler }[] = [];
/** A route; `aliases` are the older paths (from before the code was in English) that still work. */
const on = (method: string, pattern: string | string[], fn: Handler): void => {
  for (const p of ([] as string[]).concat(pattern))
    routes.push({ method, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });
};

// ---------- organizer (an exchange with links) ----------
on('POST', '/exchanges', (env, req, b) => createExchange(env, req, b));
on('GET', '/admin', (env, req) => getAdmin(env, req));
on('PATCH', '/admin', (env, req, b) => updateExchange(env, req, b));
on('POST', ['/admin/delete', '/admin/supprimer'], (env, req, b) => deleteExchange(env, req, b)); // POST: the name typed again is in the body
on('POST', '/admin/people', (env, req, b) => addPerson(env, req, b));
on('PATCH', '/admin/people/:id', (env, req, b, { id }) => updatePerson(env, req, id, b));
on('DELETE', '/admin/people/:id', (env, req, b, { id }) => removePerson(env, req, id));
on('POST', '/admin/people/:id/invite', (env, req, b, { id }) => reinvite(env, req, id));
on('POST', '/admin/people/:id/undeclare', (env, req, b, { id }) => clearDeclaration(env, req, id));
on('POST', '/admin/people/:id/members', (env, req, b, { id }) => addPersonMember(env, req, id, b)); // take part together, or link a member
on('POST', '/admin/people/:id/split', (env, req, b, { id }) => splitPerson(env, req, id)); // take part separately
on('POST', '/admin/draw', (env, req) => runDraw(env, req));
on('DELETE', '/admin/draw', (env, req) => deleteDraw(env, req));
on('POST', '/admin/edition', (env, req) => newEdition(env, req));

// ---------- participants ----------
on('GET', '/claim/:invite', (env, req, b, { invite }) => claimInfo(env, req, invite));
on('POST', '/claim', (env, req, b) => claimInvite(env, b));
on('GET', '/join/:code', (env, req, b, { code }) => joinInfo(env, req, code));
on('POST', '/join/:code', (env, req, b, { code }) => join(env, code, b));
on('GET', '/me', (env, req) => meView(env, req));
on('POST', '/me/seen-change', (env, req) => seenChange(env, req));
on('PUT', '/me/avoid', (env, req, b) => setAvoid(env, req, b));
on('PUT', '/me/draw', (env, req, b) => declareDraw(env, req, b));
on('POST', '/me/together', (env, req) => together(env, req)); // « We take part as a couple »
on('POST', '/me/split', (env, req) => split(env, req)); // « Take part separately »
on('POST', '/me/wishes', (env, req, b) => addWish(env, req, b));
on('PATCH', '/me/wishes/:id', (env, req, b, { id }) => updateWish(env, req, id, b));
on('DELETE', '/me/wishes/:id', (env, req, b, { id }) => deleteWish(env, req, id));
on('POST', '/me/wishes-order', (env, req, b) => reorderWishes(env, req, b));
on('POST', '/wishes/:id/reserve', (env, req, b, { id }) => reserve(env, req, id));
on('GET', '/wishes/:id/image', (env, req, b, { id }) => wishImage(env, id));
// « Pick from my list »: the ideas of Pochette (server/gifts.ts). :person: me, or my child in the exchange.
on('GET', '/me/gifts/:person', (env, req, b, { person }) => picker(env, req, person));
on('PUT', '/me/gifts/:person', (env, req, b, { person }) => savePicks(env, req, person, b));
on('GET', '/gift-photos/:idea', (env, req, b, { idea }) => pickerPhoto(env, req, idea));
on('DELETE', '/me/held/:idea', (env, req, b, { idea }) => releaseHeld(env, req, idea));
on('POST', '/me/held/:idea/answer', (env, req, b, { idea }) => answerAsked(env, req, idea, b));
on('POST', '/me/notices/:id/keep', (env, req, b, { id }) => answerNotice(env, req, id, true));
on('DELETE', '/me/notices/:id', (env, req, b, { id }) => answerNotice(env, req, id, false));
on('POST', '/me/messages', (env, req, b) => sendMessage(env, req, b));

// ---------- accounts (the shared accounts of descaps.ca): see the router below ----------
// /auth/… is signing up and in, a forgotten password and signing out (descaps-common's signInApi and its shared form);
// /account/… is « My account » (descaps-common's accountApi). The sign-in paths of before (/account/start, /account/code,
// /account/signin, /account/signout, /account/reset, /account/reset/finish) still work, for a page loaded before.
const OLD_SIGN_IN: Record<string, string> = {
  '/account/start': '/start',
  '/account/code': '/code',
  '/account/signin': '/password',
  '/account/signout': '/signout',
  '/account/reset': '/reset',
  '/account/reset/finish': '/reset/finish',
};

// ---------- groups (signed in with a descaps.ca account) ----------
on('GET', '/session', (env, req) => sessionView(env, req));
on('PUT', '/lang', (env, req, b) => saveLang(env, req, b));
on('GET', ['/groups/:gid', '/groupes/:gid'], (env, req, b, { gid }) => groupView(env, req, gid));
on('POST', ['/groups/:gid/exchanges', '/groupes/:gid/piges'], (env, req, b, { gid }) => createGroupExchange(env, req, gid, b));
// Creating a group (the same as in Potluck, with the shared rules of descaps-common)
// POST /groups used to create an exchange with links (now POST /exchanges): a body with `organizer` still does.
on('POST', '/groups', (env, req, b) => ('organizer' in b ? createExchange(env, req, b) : newGroup(env, req, b)));
on('POST', '/groupes', (env, req, b) => newGroup(env, req, b));
// « Manage the group » (descaps-common's manageApi, the same in every app): see the router below.

// ---------- router ----------
/** Untrusted JSON: each handler declares the fields it reads (server/types.ts) and checks them. */
async function readBody(request: Request, max = 20000): Promise<Body> {
  if (request.method === 'GET' || request.method === 'HEAD') return {};
  // Protects against other sites' forms (they cannot send JSON without a CORS preflight): only JSON is accepted,
  // DELETE included. Imported images travel inside the JSON, as data: addresses.
  if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) fail(415, 'request.jsonExpected');
  const text = request.method === 'DELETE' ? '' : await request.text();
  if (text.length > max) fail(413, 'request.tooBig');
  let body: Body = {};
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    fail(400, 'request.badJson');
  }
  return body && typeof body === 'object' ? body : {};
}
export async function onRequest(ctx: EventContext<Env, 'path', unknown>): Promise<Response> {
  // A session read by this request and due for its daily extension: its cookie is set again too.
  return accounts.refreshCookie(ctx.env, ctx.request, await handle(ctx), lookedUp(ctx.request));
}
async function handle({ request, env, params }: EventContext<Env, 'path', unknown>): Promise<Response> {
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  try {
    for (const r of routes) {
      if (r.method !== request.method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      return await r.fn(env, request, await readBody(request), m.groups || {});
    }
    // Signing in (descaps-common): /auth/start, /auth/code… and the older /account/start… Null: not one of its routes.
    const auth = /^\/auth(\/.*)$/.exec(path)?.[1] ?? OLD_SIGN_IN[path];
    if (auth && request.method === 'POST') {
      const res = await accounts.signIn(env, request, auth, await readBody(request));
      if (res) return res;
    }
    // « My account » (descaps-common): /account, /account/emails…, /account/images/:id. Null: not one of its routes.
    const mine = /^\/account(\/.*)?$/.exec(path);
    if (mine && ['GET', 'POST', 'PUT'].includes(request.method)) {
      const rest = mine[1] || '';
      // An image added travels as a data: address (48 KB at most, so about 65,000 characters).
      const body = request.method === 'GET' ? undefined : await readBody(request, rest === '/images' ? 70000 : 20000);
      const res = await accounts.accountPage(env, request, rest, body);
      if (res) return res;
    }
    // « Manage the group » (descaps-common): /groups/:gid/manage, /name, /members… (and the older /groupes/:gid/gestion).
    const group = /^\/(?:groups\/([^/]+)\/manage|groupes\/([^/]+)\/gestion)(\/.*)?$/.exec(path);
    if (group && ['GET', 'POST', 'PUT'].includes(request.method)) {
      const res = await manage(
        env,
        request,
        group[1] ?? group[2],
        group[3] || '',
        request.method === 'GET' ? undefined : await readBody(request),
      );
      if (res) return res;
    }
    fail(404, 'request.notFound');
  } catch (e) {
    const lang = await requestLang(env, request);
    if (e instanceof HttpError) return json({ error: t(lang, e.key, e.params), code: e.key } satisfies ErrorResponse, e.status);
    // A refusal of the shared group code: its own catalog, the same key in every app.
    if (e instanceof Refusal) return json({ error: e.text(lang), code: e.key } satisfies ErrorResponse, e.status);
    console.error(e);
    return json({ error: t(lang, 'request.serverError'), code: 'request.serverError' } satisfies ErrorResponse, 500);
  }
}
