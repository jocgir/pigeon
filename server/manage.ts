// Managing a group from Pigeon: its members, couples, parents, families, its name, and creating a group.
// The groups are Potluck's (database PL) and the rules are descaps.ca's shared code (descaps-common), the same
// as in Potluck: a group is managed in either app, without going to the other.
import * as rules from 'descaps-common';
import { type GroupView as ManagedGroup } from 'descaps-common';
import { json, fail } from './util.ts';
import { needAccount } from './groups.ts';
import { lastSeenOf, memberImages, requestLang } from './potluck.ts';
import type { Env, Body } from './types.ts';

function pl(env: Env): D1Database {
  return env.PL || fail(503, 'group.unavailable');
}
/** Who acts, in which group: the logged-in account, an active member of the group. */
async function ctxOf(env: Env, req: Request, gid: string): Promise<rules.Ctx> {
  return rules.membership(pl(env), await needAccount(env, req), gid);
}

/** GET /api/groups/:gid/manage: the group as it is managed (members, roles, couples, parents, families). */
export async function manageView(env: Env, req: Request, gid: string): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const v: ManagedGroup & { members: { image?: string | null }[] } = await rules.readGroup(pl(env), ctx);
  // Each member's image in Pigeon: their account's (« My account »), when they have one.
  const images = await memberImages(env, gid);
  for (const m of v.members) m.image = images[m.id] || null;
  if (v.admin) {
    // The last login is shared by both apps (members.last_seen); Pigeon keeps it up to date too.
    const seen = await lastSeenOf(env, v.members.map(m => m.id));
    for (const m of v.members) m.lastSeen = seen[m.id] || m.lastSeen || null;
  }
  return json(v);
}
/** POST /api/groups: a new group, owned by the logged-in account. */
export async function newGroup(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  return json(await rules.createGroup(pl(env), acc, { name: b.name, memberName: b.memberName }, (await requestLang(env, req))));
}
/** PUT /api/groups/:gid: renames the group. */
export async function renameGroup(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  return json({ name: await rules.renameGroup(pl(env), await ctxOf(env, req, gid), b.name) });
}
/** POST /api/groups/:gid/members: adds a member (managers). */
export async function addMember(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  const m = await rules.addMember(pl(env), await ctxOf(env, req, gid), { name: b.name, email: b.email, admin: b.admin });
  return json({ id: m.id });
}
/** PATCH /api/groups/:gid/members/:mid: name, email, role, active, parents, partner. */
export async function updateMember(env: Env, req: Request, gid: string, mid: string, b: Body): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const change: rules.MemberChange = {};
  for (const k of ['name', 'email', 'admin', 'active', 'memory', 'parents', 'partner'] as const) if (b[k] !== undefined) change[k] = b[k];
  await rules.updateMember(pl(env), ctx, mid, change);
  // Exchanges keep each participant's name: it follows.
  if (change.name !== undefined) {
    const name = (await pl(env).prepare('SELECT name FROM members WHERE id=?').bind(mid).first<{ name: string }>())?.name;
    if (name) await env.DB.prepare('UPDATE people SET name=? WHERE member_id=?').bind(name, mid).run();
  }
  return json({ ok: true });
}
/** DELETE /api/groups/:gid/members/:mid: a member who took part in an exchange stays, inactive. */
export async function removeMember(env: Env, req: Request, gid: string, mid: string): Promise<Response> {
  const ctx = await ctxOf(env, req, gid);
  const inExchange = !!(await env.DB.prepare('SELECT 1 FROM people WHERE member_id=? LIMIT 1').bind(mid).first());
  return json(await rules.removeMember(pl(env), ctx, mid, inExchange));
}
/** PUT /api/groups/:gid/families: the group's families, their order and their members. */
export async function saveFamilies(env: Env, req: Request, gid: string, b: Body): Promise<Response> {
  await rules.saveFamilies(pl(env), await ctxOf(env, req, gid), b.families);
  return json({ ok: true });
}
