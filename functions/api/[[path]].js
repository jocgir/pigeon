// Pigeon : API (Cloudflare Pages Functions + D1)
// Authentification sans mot de passe :
//   X-Admin : jeton de l'organisateur (lien d'administration)
//   X-Me    : jeton personnel d'un participant (créé à l'ouverture de son invitation)

const now = () => new Date().toISOString();
const rid = (n = 18) => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }
});
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const fail = (status, msg) => { throw new HttpError(status, msg); };
const clip = (s, n) => (s == null ? null : String(s).trim().slice(0, n)) || null;
const parseOpts = g => { try { return JSON.parse(g.opts || '{}'); } catch { return {}; } };

// ---------- pige ----------
// Exclusions personnelles : jusqu'à la moitié des autres participants (arrondie au-dessus), au moins 2.
const maxAvoid = activeCount => Math.max(2, Math.ceil((activeCount - 1) / 2));
// Règles qui ne dépendent pas du reste de la pige. avoid : Set de « donneur|receveur » à éviter.
function baseAllowed(byId, opts, lastYear, avoid, a, b) {
  if (a === b) return false;
  const A = byId[a], B = byId[b];
  if (opts.noSpouse !== false && (A.spouse === b || B.spouse === a)) return false;
  if (A.excl && B.excl && A.excl.toLowerCase() === B.excl.toLowerCase()) return false;
  if (opts.noRepeat && lastYear && lastYear[a] === b) return false;
  if (opts.selfExcl !== false && avoid && avoid.has(a + '|' + b)) return false;
  return true;
}
// Retourne { giver: receiver } ou null si impossible.
function solveDraw(people, opts, lastYear, avoid) {
  const ids = people.map(p => p.id);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const allowed = (a, b) => baseAllowed(byId, opts, lastYear, avoid, a, b);
  const n = ids.length;
  if (n < 2) return null;
  for (let attempt = 0; attempt < 30; attempt++) {
    const givers = shuffle([...ids]);
    // les plus contraints d'abord
    givers.sort((a, b) => ids.filter(x => allowed(a, x)).length - ids.filter(x => allowed(b, x)).length);
    const res = {}, used = new Set();
    let steps = 0;
    const bt = i => {
      if (++steps > 20000) return false;
      if (i === n) return true;
      const g = givers[i];
      for (const r of shuffle(ids.filter(x => !used.has(x) && allowed(g, x)))) {
        if (opts.noMutual && n > 2 && res[r] === g) continue;
        res[g] = r; used.add(r);
        if (bt(i + 1)) return true;
        delete res[g]; used.delete(r);
      }
      return false;
    };
    if (bt(0)) return res;
  }
  return null;
}
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
function allowedPair(byId, opts, lastYear, avoid, map, a, b) {
  if (!baseAllowed(byId, opts, lastYear, avoid, a, b)) return false;
  if (opts.noMutual && map[b] === a) return false;
  return true;
}

// ---------- accès aux données ----------
async function groupByAdmin(env, req) {
  const t = req.headers.get('x-admin');
  if (!t) fail(401, 'Lien d\'organisateur manquant');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE admin=?').bind(t).first();
  if (!g) fail(404, 'Ce lien d\'organisateur n\'existe pas');
  return g;
}
async function meByToken(env, req) {
  const t = req.headers.get('x-me');
  if (!t) fail(401, 'Lien personnel manquant');
  const p = await env.DB.prepare('SELECT * FROM people WHERE token=?').bind(t).first();
  if (!p) fail(404, 'Ce lien personnel n\'est plus valide. Demandez un nouveau lien à l\'organisateur.');
  const g = await env.DB.prepare('SELECT * FROM groups WHERE id=?').bind(p.group_id).first();
  return { p, g };
}
const peopleOf = (env, gid) => env.DB.prepare('SELECT * FROM people WHERE group_id=? ORDER BY pos, rowid').bind(gid).all().then(r => r.results);
async function drawMap(env, g, edition = g.edition) {
  const r = await env.DB.prepare('SELECT giver, receiver FROM draws WHERE group_id=? AND edition=?').bind(g.id, edition).all();
  return Object.fromEntries(r.results.map(d => [d.giver, d.receiver]));
}
async function avoidSet(env, gid) {
  const r = await env.DB.prepare('SELECT a.person, a.other FROM avoid a JOIN people p ON p.id=a.person WHERE p.group_id=?').bind(gid).all();
  return new Set(r.results.map(x => x.person + '|' + x.other));
}
const publicGroup = g => ({ id: g.id, name: g.name, date: g.date, budget: g.budget, message: g.message, edition: g.edition, drawn: !!g.drawn, opts: parseOpts(g) });

async function adminView(env, g) {
  const people = await peopleOf(env, g.id);
  const counts = await env.DB.prepare('SELECT person, COUNT(*) n FROM wishes WHERE person IN (SELECT id FROM people WHERE group_id=?) GROUP BY person').bind(g.id).all();
  const wc = Object.fromEntries(counts.results.map(c => [c.person, c.n]));
  // L'organisateur ne voit que le nombre d'exclusions personnelles, jamais qui exclut qui.
  const av = await env.DB.prepare('SELECT COUNT(*) n FROM avoid a JOIN people p ON p.id=a.person JOIN people o ON o.id=a.other WHERE p.group_id=? AND p.active=1 AND o.active=1').bind(g.id).first();
  return {
    group: { ...publicGroup(g), join_code: g.join_code, avoidCount: av.n },
    people: people.map(p => ({
      id: p.id, name: p.name, spouse: p.spouse, excl: p.excl, active: !!p.active, is_admin: !!p.is_admin,
      invite: p.invite, joined: p.joined, seen: p.seen, wishes: wc[p.id] || 0, token: p.is_admin ? p.token : undefined
    }))
  };
}

// ---------- routes ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

on('POST', '/groups', async (env, req, body) => {
  const name = clip(body.name, 80) || fail(400, 'Donnez un nom au groupe');
  const org = clip(body.organizer, 60) || fail(400, 'Indiquez votre prénom');
  const g = { id: rid(9), admin: rid(), join_code: rid(9) };
  const opts = { noSpouse: true, noMutual: !!body.noMutual, noRepeat: true, hideLists: false, openJoin: true, selfExcl: true };
  const stmts = [env.DB.prepare('INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(g.id, g.admin, g.join_code, name, clip(body.date, 10), clip(body.budget, 30), clip(body.message, 500), JSON.stringify(opts), now())];
  const meToken = rid();
  const plays = body.plays !== false;
  stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,token,is_admin,active,joined,pos) VALUES (?,?,?,?,1,?,?,0)')
    .bind(rid(9), g.id, org, meToken, plays ? 1 : 0, now()));
  const names = [...new Set((body.people || []).map(x => clip(x, 60)).filter(Boolean))].slice(0, 200);
  names.forEach((n, i) => stmts.push(env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)').bind(rid(9), g.id, n, rid(12), i + 1)));
  await env.DB.batch(stmts);
  return json({ admin: g.admin, me: meToken, id: g.id, name });
});

on('GET', '/admin', async (env, req) => json(await adminView(env, await groupByAdmin(env, req))));

on('PATCH', '/admin', async (env, req, b) => {
  const g = await groupByAdmin(env, req);
  const opts = { ...parseOpts(g), ...(b.opts || {}) };
  await env.DB.prepare('UPDATE groups SET name=?, date=?, budget=?, message=?, opts=? WHERE id=?')
    .bind(clip(b.name ?? g.name, 80) || g.name, b.date !== undefined ? clip(b.date, 10) : g.date, b.budget !== undefined ? clip(b.budget, 30) : g.budget,
      b.message !== undefined ? clip(b.message, 500) : g.message, JSON.stringify(opts), g.id).run();
  return json(await adminView(env, await groupByAdmin(env, req)));
});

on('POST', '/admin/people', async (env, req, b) => {
  const g = await groupByAdmin(env, req);
  const name = clip(b.name, 60) || fail(400, 'Prénom manquant');
  const id = rid(9);
  const pos = (await env.DB.prepare('SELECT COALESCE(MAX(pos),0)+1 p FROM people WHERE group_id=?').bind(g.id).first()).p;
  await env.DB.prepare('INSERT INTO people (id,group_id,name,invite,pos) VALUES (?,?,?,?,?)').bind(id, g.id, name, rid(12), pos).run();
  let note = null;
  if (g.drawn) note = await insertIntoDraw(env, g, id);
  return json({ ...(await adminView(env, g)), note });
});

on('PATCH', '/admin/people/:id', async (env, req, b, { id }) => {
  const g = await groupByAdmin(env, req);
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(id, g.id).first() || fail(404, 'Participant introuvable');
  let note = null;
  if (g.drawn && ('spouse' in b || 'excl' in b)) fail(409, 'Annulez la pige avant de changer les conjoints ou les exclusions : sinon la pige ne les respecterait plus.');
  if ('spouse' in b) {
    const s = b.spouse || null;
    // lien réciproque
    if (p.spouse) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=? AND spouse=?').bind(p.spouse, p.id).run();
    if (s) {
      const other = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(s, g.id).first() || fail(404, 'Conjoint introuvable');
      if (other.spouse && other.spouse !== p.id) await env.DB.prepare('UPDATE people SET spouse=NULL WHERE id=?').bind(other.spouse).run();
      await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(p.id, s).run();
    }
    await env.DB.prepare('UPDATE people SET spouse=? WHERE id=?').bind(s, p.id).run();
  }
  if ('excl' in b) await env.DB.prepare('UPDATE people SET excl=? WHERE id=?').bind(clip(b.excl, 40), p.id).run();
  if ('name' in b) await env.DB.prepare('UPDATE people SET name=? WHERE id=?').bind(clip(b.name, 60) || p.name, p.id).run();
  if ('active' in b && !!b.active !== !!p.active) {
    if (g.drawn) note = b.active ? null : await removeFromDraw(env, g, p.id);
    await env.DB.prepare('UPDATE people SET active=? WHERE id=?').bind(b.active ? 1 : 0, p.id).run();
    if (g.drawn && b.active) note = await insertIntoDraw(env, g, p.id);
  }
  return json({ ...(await adminView(env, await groupByAdmin(env, req))), note });
});

on('DELETE', '/admin/people/:id', async (env, req, b, { id }) => {
  const g = await groupByAdmin(env, req);
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(id, g.id).first() || fail(404, 'Participant introuvable');
  if (p.is_admin) fail(400, 'L\'organisateur ne peut pas être supprimé ; décochez plutôt « participe ».');
  let note = null;
  if (g.drawn && p.active) note = await removeFromDraw(env, g, p.id);
  await env.DB.batch([
    env.DB.prepare('UPDATE people SET spouse=NULL WHERE spouse=?').bind(p.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=?').bind(p.id),
    env.DB.prepare('DELETE FROM wishes WHERE person=?').bind(p.id),
    env.DB.prepare('DELETE FROM avoid WHERE person=? OR other=?').bind(p.id, p.id),
    env.DB.prepare('DELETE FROM people WHERE id=?').bind(p.id)
  ]);
  return json({ ...(await adminView(env, await groupByAdmin(env, req))), note });
});

on('POST', '/admin/people/:id/invite', async (env, req, b, { id }) => {
  const g = await groupByAdmin(env, req);
  const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=?').bind(id, g.id).first() || fail(404, 'Participant introuvable');
  if (p.is_admin) fail(400, 'Votre propre lien est dans « Mon espace ».');
  await env.DB.prepare('UPDATE people SET invite=?, token=NULL, joined=NULL WHERE id=?').bind(rid(12), p.id).run();
  return json(await adminView(env, g));
});

on('POST', '/admin/draw', async (env, req) => {
  const g = await groupByAdmin(env, req);
  const people = (await peopleOf(env, g.id)).filter(p => p.active);
  if (people.length < 3) fail(400, 'Il faut au moins trois participants actifs.');
  const opts = parseOpts(g);
  const last = await drawMap(env, g, g.edition - 1);
  const avoid = await avoidSet(env, g.id);
  const map = solveDraw(people, opts, last, avoid);
  if (!map) {
    // On dit seulement si ce sont les exclusions personnelles qui bloquent, jamais lesquelles.
    if (opts.selfExcl !== false && avoid.size && solveDraw(people, opts, last, null))
      fail(409, 'Les exclusions personnelles des participants rendent la pige impossible. Désactivez-les, ou assouplissez une autre règle (pas de réciprocité, pas la même personne que l\'an dernier, groupes d\'exclusion).');
    fail(409, 'Impossible de faire une pige qui respecte toutes les règles. Assouplissez une règle (pas de réciprocité, pas la même personne que l\'an dernier) ou revoyez les groupes d\'exclusion.');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    ...Object.entries(map).map(([a, r]) => env.DB.prepare('INSERT INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, a, r)),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id),
    env.DB.prepare('UPDATE groups SET drawn=1 WHERE id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
});

on('DELETE', '/admin/draw', async (env, req) => {
  const g = await groupByAdmin(env, req);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
});

on('POST', '/admin/edition', async (env, req) => {
  const g = await groupByAdmin(env, req);
  if (!g.drawn) fail(400, 'La pige de cette édition n\'a pas encore été faite.');
  await env.DB.batch([
    env.DB.prepare('UPDATE groups SET edition=edition+1, drawn=0 WHERE id=?').bind(g.id),
    env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE person IN (SELECT id FROM people WHERE group_id=?)').bind(g.id),
    env.DB.prepare('UPDATE people SET changed=NULL WHERE group_id=?').bind(g.id)
  ]);
  return json(await adminView(env, await groupByAdmin(env, req)));
});

// Ajoute quelqu'un à une pige existante sans tout refaire : A→B devient A→N→B.
async function insertIntoDraw(env, g, nid) {
  const people = (await peopleOf(env, g.id)).filter(p => p.active || p.id === nid);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const last = await drawMap(env, g, g.edition - 1);
  const opts = parseOpts(g);
  const avoid = await avoidSet(env, g.id);
  const edges = shuffle(Object.entries(map).filter(([a]) => byId[a]));
  for (const [a, b] of edges) {
    const m = { ...map, [a]: nid, [nid]: b };
    if (allowedPair(byId, opts, last, avoid, m, a, nid) && allowedPair(byId, opts, last, avoid, m, nid, b)) {
      await env.DB.batch([
        env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(nid, g.id, g.edition, a),
        env.DB.prepare('INSERT OR REPLACE INTO draws VALUES (?,?,?,?)').bind(g.id, g.edition, nid, b),
        env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a),
        env.DB.prepare('UPDATE wishes SET reserved_by=NULL WHERE reserved_by=? AND person=?').bind(a, b)
      ]);
      return `${byId[nid].name} a été ajouté·e à la pige. Une seule personne voit son nom changer ; elle en sera avertie à sa prochaine visite.`;
    }
  }
  await cancelDraw(env, g);
  return `Impossible d'ajouter ${byId[nid].name} sans briser une règle : la pige a été annulée. Relancez-la.`;
}
// Retire quelqu'un : A→P→B devient A→B.
async function removeFromDraw(env, g, pid) {
  const people = (await peopleOf(env, g.id)).filter(p => p.active);
  const byId = Object.fromEntries(people.map(p => [p.id, p]));
  const map = await drawMap(env, g);
  const a = Object.keys(map).find(k => map[k] === pid), b = map[pid];
  const last = await drawMap(env, g, g.edition - 1);
  const m = { ...map, [a]: b }; delete m[pid];
  const avoid = await avoidSet(env, g.id);
  if (a && b && people.length > 3 && allowedPair(byId, parseOpts(g), last, avoid, m, a, b)) {
    await env.DB.batch([
      env.DB.prepare('UPDATE draws SET receiver=? WHERE group_id=? AND edition=? AND giver=?').bind(b, g.id, g.edition, a),
      env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=? AND giver=?').bind(g.id, g.edition, pid),
      env.DB.prepare('DELETE FROM messages WHERE group_id=? AND edition=? AND (giver=? OR receiver=?)').bind(g.id, g.edition, pid, pid),
      env.DB.prepare('UPDATE people SET changed=? WHERE id=?').bind(now(), a)
    ]);
    return `${byId[pid]?.name || 'La personne'} a été retiré·e de la pige. Une seule personne voit son nom changer ; elle en sera avertie.`;
  }
  await cancelDraw(env, g);
  return 'Impossible de retirer cette personne sans briser une règle : la pige a été annulée. Relancez-la.';
}
async function cancelDraw(env, g) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM draws WHERE group_id=? AND edition=?').bind(g.id, g.edition),
    env.DB.prepare('UPDATE groups SET drawn=0 WHERE id=?').bind(g.id)
  ]);
}

// ---------- participants ----------
on('POST', '/claim', async (env, req, b) => {
  const p = await env.DB.prepare('SELECT * FROM people WHERE invite=?').bind(String(b.invite || '')).first();
  if (!p) fail(404, 'Ce lien d\'invitation a déjà servi ou a été remplacé. Si c\'est le vôtre et que vous l\'avez déjà ouvert sur un autre appareil, utilisez votre lien personnel ; sinon, demandez un nouveau lien à l\'organisateur.');
  const token = rid();
  await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
  return json({ token });
});

on('GET', '/join/:code', async (env, req, b, { code }) => {
  const g = await env.DB.prepare('SELECT * FROM groups WHERE join_code=?').bind(code).first() || fail(404, 'Ce lien d\'inscription n\'existe pas.');
  const o = parseOpts(g);
  if (!o.openJoin) fail(403, 'L\'organisateur a fermé les inscriptions.');
  const ppl = await peopleOf(env, g.id);
  return json({ name: g.name, date: g.date, budget: g.budget, drawn: !!g.drawn,
    unclaimed: ppl.filter(p => p.invite && p.active).map(p => ({ id: p.id, name: p.name })) });
});

on('POST', '/join/:code', async (env, req, b, { code }) => {
  const g = await env.DB.prepare('SELECT * FROM groups WHERE join_code=?').bind(code).first() || fail(404, 'Ce lien d\'inscription n\'existe pas.');
  if (!parseOpts(g).openJoin) fail(403, 'L\'organisateur a fermé les inscriptions.');
  const token = rid();
  if (b.claim) { // « Je suis Marie » dans la liste des invités qui n'ont pas encore rejoint
    const p = await env.DB.prepare('SELECT * FROM people WHERE id=? AND group_id=? AND invite IS NOT NULL').bind(b.claim, g.id).first() || fail(404, 'Cette personne a déjà rejoint le groupe.');
    await env.DB.prepare('UPDATE people SET invite=NULL, token=?, joined=? WHERE id=?').bind(token, now(), p.id).run();
    return json({ token });
  }
  if (g.drawn) fail(409, 'La pige est déjà faite : demandez à l\'organisateur de vous ajouter.');
  const name = clip(b.name, 60) || fail(400, 'Indiquez votre prénom');
  const pos = (await env.DB.prepare('SELECT COALESCE(MAX(pos),0)+1 p FROM people WHERE group_id=?').bind(g.id).first()).p;
  await env.DB.prepare('INSERT INTO people (id,group_id,name,token,joined,pos) VALUES (?,?,?,?,?,?)').bind(rid(9), g.id, name, token, now(), pos).run();
  return json({ token });
});

const wishOut = (w, viewer, owner) => {
  const o = { id: w.id, title: w.title, url: w.url, price: w.price, note: w.note };
  if (viewer !== owner) o.reserved = w.reserved_by ? (w.reserved_by === viewer ? 'me' : 'other') : null;
  return o;
};

on('GET', '/me', async (env, req) => {
  const { p, g } = await meByToken(env, req);
  await env.DB.prepare('UPDATE people SET seen=? WHERE id=?').bind(now(), p.id).run();
  const opts = parseOpts(g);
  const people = await peopleOf(env, g.id);
  const ids = people.map(x => x.id);
  const wishes = ids.length ? (await env.DB.prepare(`SELECT * FROM wishes WHERE person IN (${ids.map(() => '?').join(',')}) ORDER BY pos, created`).bind(...ids).all()).results : [];
  const map = g.drawn ? await drawMap(env, g) : {};
  const rec = map[p.id] || null;
  const santa = Object.keys(map).find(k => map[k] === p.id) || null;
  const byId = Object.fromEntries(people.map(x => [x.id, x]));
  const lists = people.filter(x => x.active && x.id !== p.id && (!opts.hideLists || x.id === rec))
    .map(x => ({ id: x.id, name: x.name, wishes: wishes.filter(w => w.person === x.id).map(w => wishOut(w, p.id, x.id)) }));
  const avoid = (await env.DB.prepare('SELECT other FROM avoid WHERE person=?').bind(p.id).all()).results.map(x => x.other).filter(id => byId[id]?.active);
  const thread = async (giver, receiver) => giver && receiver ? (await env.DB.prepare('SELECT from_giver, body, at FROM messages WHERE group_id=? AND edition=? AND giver=? AND receiver=? ORDER BY at').bind(g.id, g.edition, giver, receiver).all()).results : [];
  return json({
    me: { id: p.id, name: p.name, is_admin: !!p.is_admin, active: !!p.active, changed: !!p.changed, avoid, maxAvoid: maxAvoid(people.filter(x => x.active).length) },
    group: { ...publicGroup(g), count: people.filter(x => x.active).length },
    people: people.filter(x => x.active).map(x => ({ id: x.id, name: x.name, joined: !!x.joined })),
    mine: wishes.filter(w => w.person === p.id).map(w => wishOut(w, p.id, p.id)),
    recipient: rec ? { id: rec, name: byId[rec]?.name } : null,
    lists,
    toRecipient: await thread(p.id, rec),
    fromSanta: await thread(santa, p.id),
    hasSanta: !!santa
  });
});

on('POST', '/me/seen-change', async (env, req) => {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('UPDATE people SET changed=NULL WHERE id=?').bind(p.id).run();
  return json({ ok: true });
});

// Exclusions personnelles : remplace la liste complète.
on('PUT', '/me/avoid', async (env, req, b) => {
  const { p, g } = await meByToken(env, req);
  if (parseOpts(g).selfExcl === false) fail(403, 'L\'organisateur a désactivé les exclusions personnelles.');
  if (g.drawn) fail(409, 'La pige est faite : vos exclusions sont verrouillées jusqu\'à la prochaine pige.');
  const ids = [...new Set((Array.isArray(b.ids) ? b.ids : []).map(String))];
  const max = maxAvoid((await env.DB.prepare('SELECT COUNT(*) n FROM people WHERE group_id=? AND active=1').bind(g.id).first()).n);
  if (ids.length > max) fail(400, `Vous pouvez exclure au plus ${max} personnes.`);
  if (ids.includes(p.id)) fail(400, 'Vous ne pouvez pas vous exclure vous-même.');
  if (ids.length) {
    const ok = (await env.DB.prepare(`SELECT id FROM people WHERE group_id=? AND active=1 AND id IN (${ids.map(() => '?').join(',')})`).bind(g.id, ...ids).all()).results;
    if (ok.length !== ids.length) fail(404, 'Participant introuvable');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM avoid WHERE person=?').bind(p.id),
    ...ids.map(id => env.DB.prepare('INSERT INTO avoid (person, other) VALUES (?,?)').bind(p.id, id))
  ]);
  return json({ ok: true, avoid: ids });
});

on('POST', '/me/wishes', async (env, req, b) => {
  const { p } = await meByToken(env, req);
  const title = clip(b.title, 140) || fail(400, 'Décrivez le cadeau');
  const n = (await env.DB.prepare('SELECT COUNT(*) n FROM wishes WHERE person=?').bind(p.id).first()).n;
  if (n >= 60) fail(400, 'Votre liste est pleine (60 idées).');
  await env.DB.prepare('INSERT INTO wishes (id,person,title,url,price,note,pos,created) VALUES (?,?,?,?,?,?,?,?)')
    .bind(rid(9), p.id, title, safeUrl(b.url), clip(b.price, 30), clip(b.note, 400), n, now()).run();
  return json({ ok: true });
});
const safeUrl = u => { u = clip(u, 600); if (!u) return null; if (!/^https?:\/\//i.test(u)) u = 'https://' + u; try { return new URL(u).href; } catch { return null; } };

on('PATCH', '/me/wishes/:id', async (env, req, b, { id }) => {
  const { p } = await meByToken(env, req);
  const w = await env.DB.prepare('SELECT * FROM wishes WHERE id=? AND person=?').bind(id, p.id).first() || fail(404, 'Idée introuvable');
  await env.DB.prepare('UPDATE wishes SET title=?, url=?, price=?, note=? WHERE id=?')
    .bind(clip(b.title, 140) || w.title, 'url' in b ? safeUrl(b.url) : w.url, 'price' in b ? clip(b.price, 30) : w.price, 'note' in b ? clip(b.note, 400) : w.note, id).run();
  return json({ ok: true });
});
on('DELETE', '/me/wishes/:id', async (env, req, b, { id }) => {
  const { p } = await meByToken(env, req);
  await env.DB.prepare('DELETE FROM wishes WHERE id=? AND person=?').bind(id, p.id).run();
  return json({ ok: true });
});
on('POST', '/me/wishes-order', async (env, req, b) => {
  const { p } = await meByToken(env, req);
  const ids = (b.ids || []).slice(0, 60).map(String);
  await env.DB.batch(ids.map((id, i) => env.DB.prepare('UPDATE wishes SET pos=? WHERE id=? AND person=?').bind(i, id, p.id)));
  return json({ ok: true });
});

on('POST', '/wishes/:id/reserve', async (env, req, b, { id }) => {
  const { p, g } = await meByToken(env, req);
  const w = await env.DB.prepare('SELECT w.*, pe.group_id gid FROM wishes w JOIN people pe ON pe.id=w.person WHERE w.id=?').bind(id).first() || fail(404, 'Idée introuvable');
  if (w.gid !== g.id) fail(404, 'Idée introuvable');
  if (w.person === p.id) fail(400, 'C\'est votre propre liste !');
  if (w.reserved_by && w.reserved_by !== p.id) fail(409, 'Quelqu\'un s\'en occupe déjà.');
  await env.DB.prepare('UPDATE wishes SET reserved_by=? WHERE id=?').bind(w.reserved_by ? null : p.id, id).run();
  return json({ ok: true });
});

on('POST', '/me/messages', async (env, req, b) => {
  const { p, g } = await meByToken(env, req);
  if (!g.drawn) fail(400, 'La pige n\'est pas encore faite.');
  const body = clip(b.body, 1000) || fail(400, 'Message vide');
  const map = await drawMap(env, g);
  let giver, receiver, fromGiver;
  if (b.to === 'recipient') { giver = p.id; receiver = map[p.id]; fromGiver = 1; }
  else { giver = Object.keys(map).find(k => map[k] === p.id); receiver = p.id; fromGiver = 0; }
  if (!giver || !receiver) fail(400, 'Personne à qui écrire');
  await env.DB.prepare('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?)').bind(rid(9), g.id, g.edition, giver, receiver, fromGiver, body, now()).run();
  return json({ ok: true });
});

export async function onRequest({ request, env, params }) {
  const url = new URL(request.url);
  const path = '/' + (params.path || []).join('/');
  try {
    for (const r of routes) {
      if (r.method !== request.method) continue;
      const m = path.match(r.re);
      if (!m) continue;
      let body = {};
      if (request.method !== 'GET' && request.method !== 'DELETE') {
        const t = await request.text();
        if (t.length > 20000) fail(413, 'Requête trop grosse');
        try { body = t ? JSON.parse(t) : {}; } catch { fail(400, 'JSON invalide'); }
      }
      return await r.fn(env, request, body, m.groups || {}, url);
    }
    return json({ error: 'Introuvable' }, 404);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, e.status);
    console.error(e);
    return json({ error: 'Erreur du serveur' }, 500);
  }
}
