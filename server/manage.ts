// Managing a group from Pigeon: « Manage the group » is descaps-common's (manageApi, the same screen and rules in every
// app of descaps.ca), mounted under /api/groups/:gid/manage. What stays Pigeon's own: a member who took part in an
// exchange stays, inactive, when removed; a member's new name follows into the exchanges. And creating a group.
// The groups are Potluck's (database PL): what is changed here shows in Potluck too.
import * as rules from 'descaps-common';
import { manageApi } from 'descaps-common';
import { json, fail } from './util.ts';
import { needAccount } from './groups.ts';
import { requestLang, IMAGE_BASE } from './potluck.ts';
import type { Env, Body } from './types.ts';

function pl(env: Env): D1Database {
  return env.PL || fail(503, 'group.unavailable');
}

/** /api/groups/:gid/manage…: descaps-common's « Manage the group ». Null: not one of its routes. */
export async function manage(env: Env, req: Request, gid: string, path: string, body: Body | undefined): Promise<Response | null> {
  const db = pl(env);
  return manageApi(db, req, {
    app: 'pigeon',
    groupId: gid,
    path,
    body,
    imageBase: IMAGE_BASE,
    account: await needAccount(env, req),
    // A member who took part in an exchange keeps their past: removed, they stay inactive.
    keep: async (_ctx, id) => !!(await env.DB.prepare('SELECT 1 FROM people_members WHERE member_id=? LIMIT 1').bind(id).first()),
    // Exchanges keep each member's name: it follows.
    changed: async (_ctx, id, change) => {
      if (change.name === undefined) return;
      const name = (await db.prepare('SELECT name FROM members WHERE id=?').bind(id).first<{ name: string }>())?.name;
      if (name) await env.DB.prepare('UPDATE people_members SET name=? WHERE member_id=?').bind(name, id).run();
    },
  });
}

/** POST /api/groups: a new group, owned by the signed-in account. */
export async function newGroup(env: Env, req: Request, b: Body): Promise<Response> {
  const acc = await needAccount(env, req);
  return json(await rules.createGroup(pl(env), acc, { name: b.name, memberName: b.memberName }, await requestLang(env, req)));
}
