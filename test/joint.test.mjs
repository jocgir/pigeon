// Taking part together: a couple of the Potluck group is one participant of an exchange (people_members), joined and
// split by the couple themselves or by the organizer. A throwaway local database, Potluck's from its real schema.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const PORT = 9391 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-joint-'));
let server;
const wrangler = args => execFileSync('npx', ['wrangler', 'd1', ...args, '--local', '--persist-to', DIR], { stdio: 'pipe' });
const sql = (db, command) => wrangler(['execute', db, '--command', command]);
const rows = q =>
  JSON.parse(
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'DB', '--local', '--persist-to', DIR, '--json', '--command', q], {
      stdio: 'pipe',
    }).toString(),
  )[0].results;
const hash = t => createHash('sha256').update(t).digest('hex');

before(async () => {
  wrangler(['migrations', 'apply', 'DB']);
  wrangler(['execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql']);
  const C = `'${new Date().toISOString()}'`;
  const member = (id, name, acc) =>
    `('m-${id}','PG','${name}',${acc ? `'${id}@exemple.test','acc-${id}'` : 'NULL,NULL'},${id === 'jules' ? 1 : 0},1,0,${C})`;
  sql(
    'PL',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille',${C},'acc-jules');
    INSERT INTO accounts (id,email,created) VALUES ('acc-jules','jules@exemple.test',${C}), ('acc-fan','fan@exemple.test',${C}), ('acc-guy','guy@exemple.test',${C}), ('acc-ana','ana@exemple.test',${C});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jules@exemple.test','acc-jules',${C}), ('fan@exemple.test','acc-fan',${C}), ('guy@exemple.test','acc-guy',${C}), ('ana@exemple.test','acc-ana',${C});
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ('${hash('jeton-jules')}','acc-jules',${C},${C},NULL), ('${hash('jeton-fan')}','acc-fan',${C},${C},NULL),
      ('${hash('jeton-guy')}','acc-guy',${C},${C},NULL), ('${hash('jeton-ana')}','acc-ana',${C},${C},NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ${[
        member('jules', 'Jules', true),
        member('fan', 'Fanny', true),
        member('guy', 'Guy', true),
        member('ana', 'Ana', true),
        member('ben', 'Ben'),
        member('cam', 'Cam'),
        member('dom', 'Dom'),
        member('kim', 'Kim'),
      ].join(',')};
    INSERT INTO partners (member_id,partner_id) VALUES ('m-fan','m-guy'), ('m-guy','m-fan'), ('m-jules','m-kim'), ('m-kim','m-jules');`,
  );
  server = spawn(
    'npx',
    [
      'wrangler',
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--persist-to',
      DIR,
      '--binding',
      'ACCOUNTS_SECRET=test-secret',
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'ignore', detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try {
    process.kill(-server.pid);
  } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const JULES = 'pl_session=jeton-jules',
  FAN = 'pl_session=jeton-fan',
  GUY = 'pl_session=jeton-guy',
  ANA = 'pl_session=jeton-ana';
/** A call: auth is { admin }, { me } and/or { cookie }. */
async function api(method, path, body, auth = {}) {
  const headers = { 'content-type': 'application/json' };
  if (auth.admin) headers['x-admin'] = auth.admin;
  if (auth.me) headers['x-me'] = auth.me;
  if (auth.cookie) headers.cookie = auth.cookie;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
/** A new exchange of the group, organized by Jules (who does not take part). */
async function exchange(name, members, opts) {
  const c = await ok('POST', '/groups/PG/exchanges', { name, members: members.map(m => 'm-' + m) }, { cookie: JULES });
  if (opts) await ok('PATCH', '/admin', { opts }, { admin: c.admin });
  return { ...c, admin: { admin: c.admin } };
}
/** My personal link in an exchange, as the session gives it to my account. */
const tokenIn = async (cookie, id) => ({ me: (await ok('GET', '/session', null, { cookie })).exchanges.find(e => e.id === id)?.me });
const byName = async (admin, name) => (await ok('GET', '/admin', null, admin)).people.find(p => p.name === name);

const X = {};
test('a couple takes part together from their space: one participant, one shared space, the union of their exclusions', async () => {
  X.e = await exchange('Noël', ['fan', 'guy', 'ana', 'ben', 'cam', 'dom']);
  const fan = await tokenIn(FAN, X.e.id),
    guy = await tokenIn(GUY, X.e.id);
  let me = await ok('GET', '/me', null, fan);
  assert.equal(me.me.partner, 'Guy');
  assert.deepEqual(
    me.me.members.map(m => m.name),
    ['Fanny'],
  );
  const id = n => me.people.find(p => p.name === n).id;
  await ok('POST', '/me/wishes', { title: 'Un livre' }, fan);
  await ok('POST', '/me/wishes', { title: 'Des gants' }, guy);
  await ok('PUT', '/me/avoid', { ids: [id('Ana')] }, fan);
  await ok('PUT', '/me/avoid', { ids: [id('Ben')] }, guy);
  // Ana reserves Guy's idea: her reservation follows the idea.
  const ana = await tokenIn(ANA, X.e.id);
  const gloves = (await ok('GET', '/me', null, ana)).lists.find(l => l.name === 'Guy').wishes[0];
  await ok('POST', `/wishes/${gloves.id}/reserve`, null, ana);

  const { token } = await ok('POST', '/me/together', null, fan);
  X.couple = { me: token };
  me = await ok('GET', '/me', null, X.couple);
  assert.equal(me.me.name, 'Fanny and Guy');
  assert.deepEqual(
    me.me.members.map(m => m.id),
    ['m-fan', 'm-guy'],
  );
  assert.equal(me.me.partner, null);
  assert.equal(me.me.canSplit, true);
  assert.deepEqual(
    me.mine.map(w => [w.title, w.for]),
    [
      ['Un livre', 'm-fan'],
      ['Des gants', 'm-guy'],
    ],
  );
  assert.deepEqual(me.me.avoid.sort(), [id('Ana'), id('Ben')].sort());
  assert.equal(me.group.count, 5);
  // The names in the request's language.
  assert.equal((await ok('GET', '/me', null, { ...X.couple, cookie: 'lang=fr' })).me.name, 'Fanny et Guy');
  assert.equal((await ok('GET', '/me', null, { ...X.couple, cookie: 'lang=es' })).me.name, 'Fanny y Guy');
  // Guy sees the same space on his next visit; the link he had leads nowhere now.
  assert.equal((await api('GET', '/me', null, guy)).body.code, 'access.meUnknown');
  assert.deepEqual(await tokenIn(GUY, X.e.id), X.couple);
  // The others see one participant, both names and both members, with the shared list.
  const list = (await ok('GET', '/me', null, ana)).lists.find(l => l.name === 'Fanny and Guy');
  assert.deepEqual(
    list.members.map(m => m.name),
    ['Fanny', 'Guy'],
  );
  assert.deepEqual(
    list.wishes.map(w => [w.title, w.for, w.reserved]),
    [
      ['Un livre', 'm-fan', null],
      ['Des gants', 'm-guy', 'me'],
    ],
  );
  const v = await ok('GET', '/admin', null, X.e.admin);
  assert.deepEqual(
    v.people.filter(p => p.active).map(p => p.name),
    ['Ana', 'Ben', 'Cam', 'Dom', 'Fanny and Guy'],
  );
  const couple = v.people.find(p => p.name === 'Fanny and Guy');
  assert.equal(couple.members.length, 2);
  assert.equal(couple.partner, null);
  assert.equal(couple.together, undefined);
});

test('taking part separately: whoever asks gets their own participant again, with the ideas for them', async () => {
  const { token } = await ok('POST', '/me/split', null, { ...X.couple, cookie: GUY });
  const guy = { me: token };
  const g = await ok('GET', '/me', null, guy);
  assert.equal(g.me.name, 'Guy');
  assert.deepEqual(
    g.mine.map(w => [w.title, w.for]),
    [['Des gants', undefined]],
  );
  assert.equal(g.me.partner, 'Fanny');
  // Fanny keeps the participant, with a new link: the one they shared opened both spaces.
  assert.equal((await api('GET', '/me', null, X.couple)).status, 404);
  const fan = await tokenIn(FAN, X.e.id);
  const f = await ok('GET', '/me', null, fan);
  assert.equal(f.me.name, 'Fanny');
  assert.deepEqual(
    f.mine.map(w => [w.title, w.for]),
    [['Un livre', undefined]],
  );
  assert.equal(f.me.avoid.length, 2, 'both keep the exclusions they had together');
  assert.equal((await api('POST', '/me/split', null, fan)).body.code, 'joint.single');
});

test('the organizer joins and splits a couple from the list; only partners can take part together', async () => {
  const fan = await byName(X.e.admin, 'Fanny');
  assert.deepEqual(fan.together, { member: 'm-guy', name: 'Guy' });
  assert.equal(fan.partner, 'Guy');
  const no = await api('POST', `/admin/people/${fan.id}/members`, { member: 'm-ana' }, X.e.admin);
  assert.deepEqual([no.status, no.body.code], [400, 'joint.notPartners']);
  assert.equal(no.body.error, 'Fanny and Ana are not a couple in the group: only two partners can take part together.');
  assert.equal((await api('POST', `/admin/people/${fan.id}/members`, { member: 'm-jules' }, X.e.admin)).status, 400);
  let v = await ok('POST', `/admin/people/${fan.id}/members`, { member: 'm-guy' }, X.e.admin);
  assert.equal(v.people.filter(p => p.active).length, 5);
  const couple = v.people.find(p => p.name === 'Fanny and Guy');
  assert.deepEqual(
    couple.members.map(m => m.name),
    ['Fanny', 'Guy'],
  );
  v = await ok('POST', `/admin/people/${couple.id}/split`, null, X.e.admin);
  assert.deepEqual(
    v.people
      .filter(p => p.active)
      .map(p => p.name)
      .sort(),
    ['Ana', 'Ben', 'Cam', 'Dom', 'Fanny', 'Guy'],
  );
  // Together again: a shared list can say whom an idea is for.
  await ok('POST', `/admin/people/${fan.id}/members`, { member: 'm-guy' }, X.e.admin);
  const us = await tokenIn(GUY, X.e.id);
  await ok('POST', '/me/wishes', { title: 'Un foulard', for: 'm-guy' }, us);
  await ok('POST', '/me/wishes', { title: 'Un jeu', for: 'm-ana' }, us); // not one of us: for both
  const idea = async title => (await ok('GET', '/me', null, us)).mine.find(w => w.title === title);
  assert.equal((await idea('Un foulard')).for, 'm-guy');
  assert.equal((await idea('Un jeu')).for, undefined);
  await ok('PATCH', `/me/wishes/${(await idea('Un jeu')).id}`, { for: 'm-fan' }, us);
  assert.equal((await idea('Un jeu')).for, 'm-fan');
});

test('once drawn, a couple can neither join nor split; the giver is told it is one gift for the couple', async () => {
  const us = await tokenIn(FAN, X.e.id);
  await ok('POST', '/admin/draw', null, X.e.admin);
  const split = await api('POST', '/me/split', null, us);
  assert.deepEqual([split.status, split.body.code], [409, 'joint.tooLate']);
  const couple = await byName(X.e.admin, 'Fanny and Guy');
  assert.equal((await api('POST', `/admin/people/${couple.id}/split`, null, X.e.admin)).status, 409);
  // Whoever drew the couple sees both names and both members.
  const [{ giver }] = rows(`SELECT giver FROM draws WHERE group_id='${X.e.id}' AND receiver='${couple.id}'`);
  sql('DB', `UPDATE people SET token=COALESCE(token, 'giver-link') WHERE id='${giver}'`);
  const link = rows(`SELECT token FROM people WHERE id='${giver}'`)[0].token;
  const r = (await ok('GET', '/me', null, { me: link })).recipient;
  assert.equal(r.name, 'Fanny and Guy');
  assert.deepEqual(
    r.members.map(m => m.name),
    ['Fanny', 'Guy'],
  );
});

test('not the same person as last year: the couple gives to neither person its members gave to, and nobody gives again to them', async () => {
  const e = await exchange('Next year', ['fan', 'guy', 'ana', 'ben', 'cam', 'dom']);
  const ppl = (await ok('GET', '/admin', null, e.admin)).people;
  const id = n => ppl.find(p => p.name === n).id;
  // Last year, as separate participants: Fanny→Ana, Guy→Ben, Ana→Cam, Ben→Dom, Cam→Fanny, Dom→Guy.
  const last = [
    ['Fanny', 'Ana'],
    ['Guy', 'Ben'],
    ['Ana', 'Cam'],
    ['Ben', 'Dom'],
    ['Cam', 'Fanny'],
    ['Dom', 'Guy'],
  ];
  sql(
    'DB',
    `${last.map(([a, b]) => `INSERT INTO draws VALUES ('${e.id}',1,'${id(a)}','${id(b)}');`).join(' ')} UPDATE groups SET drawn=1 WHERE id='${e.id}';`,
  );
  await ok('POST', '/admin/edition', null, e.admin);
  await ok('PATCH', '/admin', { opts: { noRepeat: true, selfExcl: false } }, e.admin);
  await ok('POST', `/admin/people/${id('Guy')}/members`, { member: 'm-fan' }, e.admin); // Guy's participant stays
  for (let i = 0; i < 6; i++) {
    await ok('POST', '/admin/draw', null, e.admin);
    const d = Object.fromEntries(
      rows(`SELECT giver, receiver FROM draws WHERE group_id='${e.id}' AND edition=2`).map(r => [r.giver, r.receiver]),
    );
    assert.equal(Object.keys(d).length, 5);
    assert.ok(![id('Ana'), id('Ben')].includes(d[id('Guy')]), 'the couple gives to neither Ana nor Ben');
    assert.ok(d[id('Cam')] !== id('Guy') && d[id('Dom')] !== id('Guy'), 'Cam and Dom do not give to the couple again');
  }
});

test('a draw made elsewhere: the couple declares once, and whoever drew them picks both names; too late once declared', async () => {
  const e = await exchange('Pikkado', ['fan', 'guy', 'ana', 'ben', 'cam'], { manualDraw: true });
  const ana = await tokenIn(ANA, e.id),
    fan = await tokenIn(FAN, e.id);
  const id = async n => (await byName(e.admin, n)).id;
  // Ana already said she drew Fanny: the couple can still join, and Ana now has both of them.
  await ok('PUT', '/me/draw', { receiver: await id('Fanny') }, ana);
  const { token } = await ok('POST', '/me/together', null, fan);
  assert.equal((await ok('GET', '/me', null, ana)).recipient.name, 'Fanny and Guy');
  // The couple declares once, as one.
  await ok('PUT', '/me/draw', { receiver: await id('Ben') }, { me: token });
  assert.equal((await ok('GET', '/me', null, await tokenIn(GUY, e.id))).recipient.name, 'Ben');
  const v = await ok('GET', '/admin', null, e.admin);
  assert.equal(v.group.declared, 2);
  assert.equal(v.people.filter(p => p.active).length, 4);
  assert.equal((await api('POST', '/me/split', null, { me: token })).body.code, 'joint.tooLate');
  // Elsewhere, Ben declared before the couple joined: too late to join.
  const f = await exchange('Pikkado 2', ['fan', 'guy', 'ana', 'ben'], { manualDraw: true });
  await ok('PUT', '/me/draw', { receiver: (await byName(f.admin, 'Ana')).id }, await tokenIn(FAN, f.id));
  const late = await api('POST', '/me/together', null, await tokenIn(GUY, f.id));
  assert.deepEqual([late.status, late.body.code], [409, 'joint.tooLate']);
});

test('a couple imported as one entry is linked to both members afterwards, even once it declared', async () => {
  // As scripts/import-json.mjs makes it: an exchange with links, one entry for the couple, then linked to the group.
  const c = await ok('POST', '/exchanges', { name: 'Importé', organizer: 'Jules', plays: false, people: ['Fanny & Guy', 'Ana', 'Ben'] });
  const admin = { admin: c.admin };
  sql('DB', `UPDATE groups SET pl_group='PG', opts='{"manualDraw":true,"openJoin":false}' WHERE id='${c.id}';`);
  let v = await ok('GET', '/admin', null, admin);
  const entry = v.people.find(p => p.name === 'Fanny & Guy');
  assert.deepEqual(entry.members, []);
  assert.ok(v.candidates.some(m => m.id === 'm-fan'));
  // They declared with their invitation link, before being linked.
  const link = (await ok('POST', '/claim', { invite: entry.invite })).token;
  await ok('PUT', '/me/draw', { receiver: v.people.find(p => p.name === 'Ana').id }, { me: link });
  v = await ok('POST', `/admin/people/${entry.id}/members`, { member: 'm-fan' }, admin);
  let p = v.people.find(x => x.id === entry.id);
  assert.equal(p.name, 'Fanny');
  assert.deepEqual(p.together, { member: 'm-guy', name: 'Guy' });
  v = await ok('POST', `/admin/people/${entry.id}/members`, { member: 'm-guy' }, admin);
  p = v.people.find(x => x.id === entry.id);
  assert.equal(p.name, 'Fanny and Guy');
  assert.deepEqual(
    p.members.map(m => m.id),
    ['m-fan', 'm-guy'],
  );
  // Both find it with their account: the same space, whom they drew included.
  const guy = await tokenIn(GUY, c.id);
  assert.deepEqual(guy, await tokenIn(FAN, c.id));
  assert.equal((await ok('GET', '/me', null, guy)).recipient.name, 'Ana');
  // Nobody else can be added to them.
  assert.equal((await api('POST', `/admin/people/${entry.id}/members`, { member: 'm-ana' }, admin)).body.code, 'joint.notPartners');
});

test('signing up: an invitation or the sign-up link offers to take part as a couple when the partner takes part on their own', async () => {
  // An exchange with links whose people are linked to the group's members (as an import linked to the group).
  const linked = async (name, opts) => {
    const c = await ok('POST', '/exchanges', { name, organizer: 'Jules', plays: false, people: ['Fanny', 'Guy', 'Ana', 'Ben'] });
    const admin = { admin: c.admin };
    const ppl = (await ok('GET', '/admin', null, admin)).people,
      by = n => ppl.find(p => p.name === n);
    sql(
      'DB',
      `UPDATE groups SET pl_group='PG', opts='${JSON.stringify({ openJoin: true, ...opts })}' WHERE id='${c.id}';
      INSERT INTO people_members (person_id,member_id,name) VALUES ${['Fanny', 'Guy', 'Ana', 'Ben'].map(n => `('${by(n).id}','m-${n.toLowerCase().slice(0, 3)}','${n}')`).join(',')};`,
    );
    return { ...c, admin, by };
  };
  // The personal invitation: Fanny chooses before getting in; Guy's own invitation then opens the couple's space.
  const e = await linked('Invitations');
  assert.deepEqual(await ok('GET', `/claim/${e.by('Fanny').invite}`), { exchange: 'Invitations', name: 'Fanny', partner: 'Guy' });
  assert.equal((await ok('GET', `/claim/${e.by('Ana').invite}`)).partner, null);
  const alone = await api('POST', '/claim', { invite: e.by('Ana').invite, together: true });
  assert.deepEqual([alone.status, alone.body.code], [409, 'joint.noPartner']);
  assert.equal((await ok('GET', `/claim/${e.by('Ana').invite}`)).name, 'Ana', 'a refusal leaves the invitation unused');
  const { token } = await ok('POST', '/claim', { invite: e.by('Fanny').invite, together: true });
  const me = await ok('GET', '/me', null, { me: token });
  assert.equal(me.me.name, 'Fanny and Guy');
  assert.equal(me.group.count, 3);
  assert.equal((await ok('POST', '/claim', { invite: e.by('Guy').invite })).token, token);
  // The sign-up link: « I am Guy », as a couple.
  const f = await linked('Inscriptions');
  const code = (await ok('GET', '/admin', null, f.admin)).group.join_code;
  const info = await ok('GET', `/join/${code}`);
  assert.deepEqual(
    info.unclaimed.map(p => [p.name, p.partner]),
    [
      ['Fanny', 'Guy'],
      ['Guy', 'Fanny'],
      ['Ana', null],
      ['Ben', null],
    ],
  );
  const j = await ok('POST', `/join/${code}`, { claim: f.by('Guy').id, together: true });
  assert.deepEqual((await ok('GET', '/me', null, { me: j.token })).me.members.map(m => m.id).sort(), ['m-fan', 'm-guy']);
  // Fanny has not got in yet: « I am … » now offers the couple, which opens the same space for her.
  assert.deepEqual(
    (await ok('GET', `/join/${code}`)).unclaimed.map(p => [p.name, p.partner]),
    [
      ['Guy and Fanny', null],
      ['Ana', null],
      ['Ben', null],
    ],
  );
  // A draw made elsewhere: once Guy declared, it is too late for Fanny to join him as she signs up.
  const g = await linked('Trop tard', { manualDraw: true });
  const guy = (await ok('POST', '/claim', { invite: g.by('Guy').invite })).token;
  await ok('PUT', '/me/draw', { receiver: g.by('Ana').id }, { me: guy });
  assert.equal((await ok('GET', `/claim/${g.by('Fanny').invite}`)).partner, null);
  const late = await api('POST', '/claim', { invite: g.by('Fanny').invite, together: true });
  assert.deepEqual([late.status, late.body.code], [409, 'joint.tooLate']);
  assert.ok((await ok('POST', '/claim', { invite: g.by('Fanny').invite })).token, 'she gets in alone');
});
