// Gérer un groupe depuis Pigeon : ses membres, couples, parents, familles, son nom, et créer un groupe.
// Les groupes sont ceux de Potluck (base PL) et les règles sont le code commun de descaps.ca (commun/groupes/),
// les mêmes que dans Potluck : on gère un groupe dans l'une ou l'autre app, sans aller dans l'autre.
import * as groupes from '../commun/groupes/index.ts';
import type { GroupView as Gestion } from '../commun/groupes/index.ts';
import { json, fail } from './util.ts';
import { needAccount } from './groupes.ts';
import { lastSeenOf } from './potluck.ts';
import type { Env, Body } from './types.ts';

function pl(env: Env): D1Database {
  return env.PL || fail(503, 'Les groupes ne sont pas disponibles pour l\'instant.');
}
/** Qui agit, dans quel groupe : le compte connecté, membre actif du groupe. */
async function ctxOf(env: Env, req: Request, gid: string): Promise<groupes.Ctx> {
  return groupes.membership(pl(env), await needAccount(env, req), gid);
}

/** GET /api/groupes/:gid/gestion : le groupe tel qu'on le gère (membres, rôles, couples, parents, familles). */
export async function gestionView(env: Env, req: Request, gid: string): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const v: Gestion = await groupes.readGroup(pl(env), ctx);
  if (v.admin) {
    // La dernière connexion est commune aux deux apps (members.last_seen) ; Pigeon la tient à jour aussi.
    const seen = await lastSeenOf(env, v.members.map(m => m.id));
    for (const m of v.members) m.lastSeen = seen[m.id] || m.lastSeen || null;
  }
  return json(v);
}
/** POST /api/groupes : un nouveau groupe, dont le compte connecté est le propriétaire. */
export async function newGroup(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  return json(await groupes.createGroup(pl(env), acc, { name: b.name, memberName: b.memberName }));
}
/** PUT /api/groupes/:gid : renommer le groupe. */
export async function renameGroup(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  return json({ name: await groupes.renameGroup(pl(env), await ctxOf(env, req, gid), b.name) });
}
/** POST /api/groupes/:gid/membres : ajouter un membre (gestionnaires). */
export async function addMember(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  const m = await groupes.addMember(pl(env), await ctxOf(env, req, gid), { name: b.name, email: b.email, admin: b.admin });
  return json({ id: m.id });
}
/** PATCH /api/groupes/:gid/membres/:mid : nom, courriel, rôle, actif, parents, conjoint. */
export async function updateMember(env: Env, req: Request, gid: string, mid: string, b: Body): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const change: groupes.MemberChange = {};
  for (const k of ['name', 'email', 'admin', 'active', 'memory', 'parents', 'partner'] as const) if (b[k] !== undefined) change[k] = b[k];
  await groupes.updateMember(pl(env), ctx, mid, change);
  // Les piges gardent le nom de chaque participant : on le suit.
  if (change.name !== undefined) {
    const name = (await pl(env).prepare('SELECT name FROM members WHERE id=?').bind(mid).first<{ name: string }>())?.name;
    if (name) await env.DB.prepare('UPDATE people SET name=? WHERE member_id=?').bind(name, mid).run();
  }
  return json({ ok: true });
}
/** DELETE /api/groupes/:gid/membres/:mid : un membre qui a pris part à une pige reste, inactif. */
export async function removeMember(env: Env, req: Request, gid: string, mid: string): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const inPige = !!(await env.DB.prepare('SELECT 1 FROM people WHERE member_id=? LIMIT 1').bind(mid).first());
  return json(await groupes.removeMember(pl(env), ctx, mid, inPige));
}
/** PUT /api/groupes/:gid/familles : les familles du groupe, leur ordre et leurs membres. */
export async function saveFamilies(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  await groupes.saveFamilies(pl(env), await ctxOf(env, req, gid), b.families);
  return json({ ok: true });
}
