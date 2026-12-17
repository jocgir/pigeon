// Pigeon : API (Cloudflare Pages Functions + D1)
//
// Sans mot de passe : l'organisateur a un lien d'administration (en-tête X-Admin), chaque participant
// un lien personnel (en-tête X-Me), créé quand il ouvre son invitation ou s'inscrit.
//
// The code lives in server/ (one module per area) and shared/ (rules shared with the UI). This file only routes requests.

import { json, fail, Refus } from '../../server/util.ts';
import { createGroup, getAdmin, updateGroup, addPerson, updatePerson, removePerson, reinvite, deleteGroup } from '../../server/groups.ts';
import { runDraw, deleteDraw, newEdition, declareDraw, clearDeclaration } from '../../server/draw.ts';
import { claimInvite, joinInfo, join } from '../../server/join.ts';
import { meView, seenChange, setAvoid, sendMessage } from '../../server/me.ts';
import { addWish, updateWish, deleteWish, reorderWishes, reserve, wishImage } from '../../server/wishes.ts';
import { sessionView } from '../../server/potluck.ts';
import { groupView, createPige } from '../../server/groupes.ts';
import { gestionView, newGroup, renameGroup, addMember, updateMember, removeMember, saveFamilies } from '../../server/gestion.ts';
import type { Env, Body } from '../../server/types.ts';

type Handler = (env: Env, req: Request, body: Body, params: Record<string, string>) => Promise<Response>;
const routes: { method: string; re: RegExp; fn: Handler }[] = [];
const on = (method: string, pattern: string, fn: Handler): void => {
  routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });
};

// ---------- organisateur ----------
on('POST', '/groups', (env, req, b) => createGroup(env, b));
on('GET', '/admin', (env, req) => getAdmin(env, req));
on('PATCH', '/admin', (env, req, b) => updateGroup(env, req, b));
on('POST', '/admin/supprimer', (env, req, b) => deleteGroup(env, req, b)); // POST : le nom retapé est dans le corps
on('POST', '/admin/people', (env, req, b) => addPerson(env, req, b));
on('PATCH', '/admin/people/:id', (env, req, b, { id }) => updatePerson(env, req, id, b));
on('DELETE', '/admin/people/:id', (env, req, b, { id }) => removePerson(env, req, id));
on('POST', '/admin/people/:id/invite', (env, req, b, { id }) => reinvite(env, req, id));
on('POST', '/admin/people/:id/undeclare', (env, req, b, { id }) => clearDeclaration(env, req, id));
on('POST', '/admin/draw', (env, req) => runDraw(env, req));
on('DELETE', '/admin/draw', (env, req) => deleteDraw(env, req));
on('POST', '/admin/edition', (env, req) => newEdition(env, req));

// ---------- participants ----------
on('POST', '/claim', (env, req, b) => claimInvite(env, b));
on('GET', '/join/:code', (env, req, b, { code }) => joinInfo(env, code));
on('POST', '/join/:code', (env, req, b, { code }) => join(env, code, b));
on('GET', '/me', (env, req) => meView(env, req));
on('GET', '/session', (env, req) => sessionView(env, req));
on('GET', '/groupes/:gid', (env, req, b, { gid }) => groupView(env, req, gid));
on('POST', '/groupes/:gid/piges', (env, req, b, { gid }) => createPige(env, req, gid, b));
// Gérer un groupe (le même que dans Potluck, avec les règles communes de descaps-commun)
on('POST', '/groupes', (env, req, b) => newGroup(env, req, b));
on('GET', '/groupes/:gid/gestion', (env, req, b, { gid }) => gestionView(env, req, gid));
on('PUT', '/groupes/:gid', (env, req, b, { gid }) => renameGroup(env, req, gid, b));
on('POST', '/groupes/:gid/membres', (env, req, b, { gid }) => addMember(env, req, gid, b));
on('PATCH', '/groupes/:gid/membres/:mid', (env, req, b, { gid, mid }) => updateMember(env, req, gid, mid, b));
on('DELETE', '/groupes/:gid/membres/:mid', (env, req, b, { gid, mid }) => removeMember(env, req, gid, mid));
on('PUT', '/groupes/:gid/familles', (env, req, b, { gid }) => saveFamilies(env, req, gid, b));
on('POST', '/me/seen-change', (env, req) => seenChange(env, req));
on('PUT', '/me/avoid', (env, req, b) => setAvoid(env, req, b));
on('PUT', '/me/draw', (env, req, b) => declareDraw(env, req, b));
on('POST', '/me/wishes', (env, req, b) => addWish(env, req, b));
on('PATCH', '/me/wishes/:id', (env, req, b, { id }) => updateWish(env, req, id, b));
on('DELETE', '/me/wishes/:id', (env, req, b, { id }) => deleteWish(env, req, id));
on('POST', '/me/wishes-order', (env, req, b) => reorderWishes(env, req, b));
on('POST', '/wishes/:id/reserve', (env, req, b, { id }) => reserve(env, req, id));
on('GET', '/wishes/:id/image', (env, req, b, { id }) => wishImage(env, id));
on('POST', '/me/messages', (env, req, b) => sendMessage(env, req, b));

// ---------- routeur ----------
export async function onRequest({ request, env, params }: EventContext<Env, 'path', unknown>): Promise<Response> {
  const path = '/' + ([] as string[]).concat(params.path || []).join('/');
  try {
    for (const r of routes) {
      if (r.method !== request.method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      // Untrusted JSON: each handler declares the fields it reads (server/types.ts) and checks them.
      let body: Body = {};
      if (request.method !== 'GET' && request.method !== 'DELETE') {
        const t = await request.text();
        if (t.length > 20000) fail(413, 'Requête trop grosse');
        try { body = t ? JSON.parse(t) : {}; } catch { fail(400, 'JSON invalide'); }
        if (!body || typeof body !== 'object') body = {};
      }
      return await r.fn(env, request, body, m.groups || {});
    }
    return json({ error: 'Introuvable' }, 404);
  } catch (e) {
    if (e instanceof Refus) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Erreur du serveur' }, 500);
  }
}
