// The organizer's side: creating a group, its settings and its participants.
import { cleanRule } from '../shared/budget.ts';
import type { AdminView, CreateGroupResponse, Opts } from '../shared/api.ts';
import { now, rid, json, fail, clip, parseOpts } from './util.ts';
import { groupByAdmin, peopleOf, personOf, nextPos, publicGroup } from './access.ts';
import { insertIntoDraw, removeFromDraw, isManual, declaredCount, leaveDeclared, refreshComplete } from './draw.ts';
import { lastSeenOf, plTies } from './potluck.ts';
import type { Env, GroupRow, CreateGroupBody, GroupBody, PersonBody, DeleteGroupBody } from './types.ts';

export async function adminView(env: Env, g: GroupRow): Promise<AdminView> {
  const people = await peopleOf(env, g.id);
  const counts = await env.DB.prepare('SELECT person, COUNT(*) n FROM wishes WHERE person IN (SELECT id FROM people WHERE group_id=?) GROUP BY person').bind(g.id).all<{ person: string; n: number }>();
  const wc = Object.fromEntries(counts.results.map(c => [c.person, c.n]));
  // L'organisateur ne voit que le nombre d'exclusions personnelles, jamais qui exclut qui.
  const av = await env.DB.prepare('SELECT COUNT(*) n FROM avoid a JOIN people p ON p.id=a.person JOIN people o ON o.id=a.other WHERE p.group_id=? AND p.active=1 AND o.active=1').bind(g.id).first<{ n: number }>();
  // Pige manuelle : qui a indiqué sa pige, jamais qui il a pigé.
  const manual = isManual(g);
  const givers = manual ? new Set((await env.DB.prepare('SELECT giver FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition).all<{ giver: string }>()).results.map(r => r.giver)) : null;
  // Pige d'un groupe : on ajoute quelqu'un parmi les membres du groupe qui n'y sont pas encore.
  const inPige = new Set(people.map(p => p.member_id).filter(Boolean));
  const candidates = g.pl_group && env.PL ? (await env.PL.prepare('SELECT id, name FROM members WHERE group_id=? AND active=1 AND in_memory=0 ORDER BY name')
    .bind(g.pl_group).all<{ id: string; name: string }>().catch(() => ({ results: [] as { id: string; name: string }[] }))).results.filter(m => !inPige.has(m.id)) : undefined;
  // Dernière connexion : la plus récente entre Pigeon et Potluck (les deux apps la notent sur le membre).
  const pl = g.pl_group ? await lastSeenOf(env, people.map(p => p.member_id)) : {};
  // Couples et familles : ceux de Potluck, lus maintenant. Rien n'est copié dans la pige.
  const ties = g.pl_group ? await plTies(env, people.map(p => p.member_id)) : null;
  const names = new Map(people.filter(p => p.member_id).map(p => [p.member_id as string, p.name]));
  const families = g.pl_group && env.PL ? (await env.PL.prepare('SELECT id, name FROM families WHERE group_id=? ORDER BY pos, name').bind(g.pl_group)
    .all<{ id: string; name: string }>().catch(() => ({ results: [] as { id: string; name: string }[] }))).results : undefined;
  const plNames = ties && env.PL ? new Map((await env.PL.prepare('SELECT id, name FROM members WHERE group_id=?').bind(g.pl_group).all<{ id: string; name: string }>()).results.map(m => [m.id, m.name])) : new Map<string, string>();
  const latest = (a: string | null, b?: string) => (!a ? b || null : !b ? a : Date.parse(a) > Date.parse(b) ? a : b);
  return {
    ...(candidates ? { candidates } : {}),
    ...(families ? { families } : {}),
    group: { ...publicGroup(g), join_code: g.join_code, avoidCount: av?.n || 0, declared: manual ? await declaredCount(env, g) : 0 },
    people: people.map(p => ({
      id: p.id, name: p.name, spouse: p.spouse, excl: p.excl, active: !!p.active, is_admin: !!p.is_admin,
      invite: p.invite, joined: p.joined, seen: latest(p.seen, p.member_id ? pl[p.member_id] : undefined), wishes: wc[p.id] || 0, token: p.is_admin ? (p.token ?? undefined) : undefined,
      ...(givers ? { declared: givers.has(p.id) } : {}),
      ...(ties ? { spouse: null, excl: null, partner: p.member_id && ties.partner[p.member_id] ? names.get(ties.partner[p.member_id]) || plNames.get(ties.partner[p.member_id]) || null : null,
        families: p.member_id ? ties.families[p.member_id] || [] : [] } : {})
    }))
  };
}
/** The organizer's view read again after a change, with the note about the draw if there is one. */
const refreshed = async (env: Env, req: Request, note: string | null): Promise<Response> =>
  json({ ...(await adminView(env, await groupByAdmin(env, req))), note });

export async function createGroup(env: Env, body: CreateGroupBody): Promise<Response> {
  const name = clip(body.name, 80) || fail(400, 'Donnez un nom au groupe');
  const org = clip(body.organizer, 60) || fail(400, 'Indiquez votre prénom');
  const g = { id: rid(9), admin: rid(), join_code: rid(9) };
  const opts: Opts = { noSpouse: true, noMutual: !!body.noMutual, noRepeat: true, hideLists: false, openJoin: true, selfExcl: true, ...cleanRule(body) };
  const stmts = [env.DB.prepare('INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(g.id, g.admin, g.join_code, name, clip(body.date, 10), clip(body.budget, 30), clip(body.message, 500), JSON.stringify(opts), now())];
  const meToken = rid();
  const plays = body.plays !== false;
  stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,token,is_admin,active,joined,pos) VALUES (?,?,?,?,1,?,?,0)')
    .bind(rid(9), g.id, org, meToken, plays ? 1 : 0, now()));
  const list = Array.isArray(body.people) ? body.people : [];
  const names = [...new Set(list.map(x => clip(x, 60)).filter((x): x is string => !!x))].slice(0, 200);
  names.forEach((n, i) => stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)').bind(rid(9), g.id, n, rid(12), i + 1)));
  await env.DB.batch(stmts);
  return json({ admin: g.admin, me: meToken, id: g.id, name } satisfies CreateGroupResponse);
}
export async function getAdmin(env: Env, req: Request): Promise<Response> {
  return json(await adminView(env, await groupByAdmin(env, req)));
}
export async function updateGroup(env: Env, req: Request, b: GroupBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const before = parseOpts(g);
  const asked = (b.opts && typeof b.opts === 'object' ? b.opts : {}) as Record<string, unknown>;
  const opts: Opts = { ...before, ...asked };
  if ('reserveFrom' in asked) opts.reserveFrom = /^\d{4}-\d{2}-\d{2}$/.test(String(asked.reserveFrom ?? '')) ? String(asked.reserveFrom) : null;
  if ('families' in asked) opts.families = Array.isArray(asked.families) ? [...new Set(asked.families.map(String))].slice(0, 50) : [];
  if (g.drawn && !before.manualDraw && 'families' in asked && JSON.stringify(opts.families) !== JSON.stringify(before.families || [])) fail(409, 'Annulez la pige avant de changer les familles qui comptent : sinon la pige ne les respecterait plus.');
  // Le budget : ses réglages sont vérifiés, et remplacés ensemble quand l'organisateur en change un.
  if (['taxes', 'taxRate', 'taxRegion'].some(k => k in asked)) {
    delete opts.taxes; delete opts.taxRate; delete opts.taxRegion;
    Object.assign(opts, cleanRule(asked));
  }
  const switching = !!opts.manualDraw !== !!before.manualDraw;
  if (switching && g.drawn) fail(409, 'La pige de cette édition est faite : annulez-la avant de changer la façon de piger.');
  // Passer de la pige manuelle à la pige par Pigeon efface les réponses déjà données.
  if (switching && !opts.manualDraw) await env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition).run();
  await env.DB.prepare('UPDATE groups SET name=?, date=?, budget=?, message=?, opts=? WHERE id=?')
    .bind(clip(b.name ?? g.name, 80) || g.name, b.date !== undefined ? clip(b.date, 10) : g.date, b.budget !== undefined ? clip(b.budget, 30) : g.budget,
      b.message !== undefined ? clip(b.message, 500) : g.message, JSON.stringify(opts), g.id).run();
  return json(await adminView(env, await groupByAdmin(env, req)));
}
export async function addPerson(env: Env, req: Request, b: PersonBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const id = rid(9);
  if (g.pl_group) {
    // Pige d'un groupe : un membre du groupe, qui y entrera en se connectant. Son conjoint, s'il participe, ne le pigera pas.
    const m = env.PL && await env.PL.prepare('SELECT id, name, (SELECT partner_id FROM partners WHERE member_id=members.id) partner FROM members WHERE id=? AND group_id=? AND active=1')
      .bind(String(b.member || ''), g.pl_group).first<{ id: string; name: string; partner: string | null }>() || fail(400, 'Choisissez un membre du groupe.');
    if (await env.DB.prepare('SELECT 1 FROM people WHERE group_id=? AND member_id=?').bind(g.id, m.id).first()) fail(409, `${m.name} participe déjà.`);
    await env.DB.prepare('INSERT INTO people (id,group_id,name,member_id,pos) VALUES (?,?,?,?,?)').bind(id, g.id, m.name, m.id, await nextPos(env, g.id)).run();
  } else {
    const name = clip(b.name, 60) || fail(400, 'Prénom manquant');
    await env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)').bind(id, g.id, name, rid(12), await nextPos(env, g.id)).run();
  }
  let note = null;
  if (g.drawn) note = await insertIntoDraw(env, g, id);
  return json({ ...(await adminView(env, g)), note });
}
export async function updatePerson(env: Env, req: Request, id: string, b: PersonBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  let note = null;
  if (g.pl_group && ('spouse' in b || 'excl' in b)) fail(409, 'Les couples et les familles sont ceux du groupe : on les change dans le groupe, pas dans la pige.');
  if (g.drawn && ('spouse' in b || 'excl' in b)) fail(409, 'Annulez la pige avant de changer les conjoints ou les exclusions : sinon la pige ne les respecterait plus.');
  if ('spouse' in b) {
    const s = b.spouse ? String(b.spouse) : null;
    // lien réciproque
    if (p.spouse) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=? AND spouse=?').bind(p.spouse, p.id).run();
    if (s) {
      const other = await personOf(env, g, s, 'Conjoint introuvable');
      if (other.spouse && other.spouse !== p.id) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=?').bind(other.spouse).run();
      await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(p.id, s).run();
    }
    await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(s, p.id).run();
  }
  if ('excl' in b) await env.DB.prepare('UPDATE people SET excl=? WHERE id=?').bind(clip(b.excl, 40), p.id).run();
  if ('name' in b) await env.DB.prepare('UPDATE people SET name=? WHERE id=?').bind(clip(b.name, 60) || p.name, p.id).run();
  if ('active' in b && !!b.active !== !!p.active) {
    if (isManual(g)) {
      if (!b.active) note = await leaveDeclared(env, g, p.id);
      await env.DB.prepare('UPDATE people SET active=? WHERE id=?').bind(b.active ? 1 : 0, p.id).run();
      if (g.drawn && b.active) note = await insertIntoDraw(env, g, p.id);
      await refreshComplete(env, g);
    } else {
      if (g.drawn) note = b.active ? null : await removeFromDraw(env, g, p.id);
      await env.DB.prepare('UPDATE people SET active=? WHERE id=?').bind(b.active ? 1 : 0, p.id).run();
      if (g.drawn && b.active) note = await insertIntoDraw(env, g, p.id);
    }
  }
  return refreshed(env, req, note);
}
export async function removePerson(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  if (p.is_admin) fail(400, 'L\'organisateur ne peut pas être supprimé ; décochez plutôt « participe ».');
  let note = null;
  if (isManual(g)) { if (p.active) note = await leaveDeclared(env, g, p.id); }
  else if (g.drawn && p.active) note = await removeFromDraw(env, g, p.id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, p.id, p.id),
    env.DB.prepare('UPDATE people SET spouse=NULL WHERE spouse=?').bind(p.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=?').bind(p.id),
    env.DB.prepare('DELETE FROM wishes WHERE person=?').bind(p.id),
    env.DB.prepare('DELETE FROM avoid WHERE person=? OR other=?').bind(p.id, p.id),
    env.DB.prepare('DELETE FROM people WHERE id=?').bind(p.id)
  ]);
  if (isManual(g)) await refreshComplete(env, g);
  return refreshed(env, req, note);
}
/** Deletes the whole exchange, for good: its people, lists, draws, messages and exclusions, every edition.
 *  The organizer types its name again, so a slip cannot do it. */
export async function deleteGroup(env: Env, req: Request, b: DeleteGroupBody): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const same = (s: unknown) => String(s ?? '').trim().toLocaleLowerCase('fr');
  if (same(b.confirm) !== same(g.name)) fail(400, `Pour confirmer, tapez le nom exact de la pige : « ${g.name} ».`);
  const people = 'SELECT id FROM people WHERE group_id=?1';
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM wishes WHERE person IN (${people})`).bind(g.id),
    env.DB.prepare(`DELETE FROM avoid WHERE person IN (${people}) OR other IN (${people})`).bind(g.id),
    env.DB.prepare('DELETE FROM messages WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM draws WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM people WHERE group_id=?').bind(g.id),
    env.DB.prepare('DELETE FROM groups WHERE id=?').bind(g.id)
  ]);
  return json({ ok: true });
}
/** A new invite link for someone: the old link and their personal link stop working. */
export async function reinvite(env: Env, req: Request, id: string): Promise<Response> {
  const g = await groupByAdmin(env, req);
  const p = await personOf(env, g, id);
  if (p.is_admin) fail(400, 'Votre propre lien est dans « Mon espace ».');
  await env.DB.prepare('UPDATE people SET invite=?, token=NULL, joined=NULL WHERE id=?').bind(rid(12), p.id).run();
  return json(await adminView(env, g));
}
