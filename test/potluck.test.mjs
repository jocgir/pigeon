// The groups of descaps.ca: Pigeon reads the shared session and membership in Potluck's database (binding PL).
// Signing up and in on Pigeon itself is in accounts.test.mjs.
// A throwaway local database for each; Potluck's is created from its real schema (descaps-common's schema.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const PORT = 9091 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-potluck-'));
let server;
const sql = (db, command) =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', db, '--local', '--persist-to', DIR, '--command', command], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const recent = new Date().toISOString(),
  old = new Date(Date.now() - 200 * 86400000).toISOString();

before(async () => {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', DIR], { stdio: 'pipe' });
  // The real database of the groups (Potluck's schema, shipped with the shared code), with a small group.
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'PL', '--local', '--persist-to', DIR, '--file', 'node_modules/descaps-common/schema.sql'],
    { stdio: 'pipe' },
  );
  const C = `'${recent}'`;
  sql(
    'PL',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille',${C},'acc-jules'), ('AUTRE','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ('acc-jules','jules@exemple.test',${C}), ('acc-fan','fan@exemple.test',${C}), ('acc-kid',NULL,${C});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jules@exemple.test','acc-jules',${C}), ('fan@exemple.test','acc-fan',${C});
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ('${hash('jeton-jules')}','acc-jules',${C},${C},NULL), ('${hash('jeton-fan')}','acc-fan',${C},${C},NULL),
      ('${hash('jeton-kid')}','acc-kid',${C},${C},NULL), ('${hash('jeton-vieux')}','acc-fan','${old}','${old}',NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test','acc-jules',1,1,0,${C}), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,${C}),
      ('m-kid','PG','Luc',NULL,'acc-kid',0,1,0,${C}), ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1,0,${C}),
      ('m-kim','PG','Kim',NULL,NULL,0,1,0,${C}), ('m-guy','PG','Guy',NULL,NULL,0,1,0,${C}), ('m-mamie','PG','Mamie',NULL,NULL,0,0,1,${C}), ('m-parti','PG','Parti',NULL,NULL,0,0,0,${C});
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-kim'), ('m-kim','m-jules');
    INSERT INTO guardians (child_id,parent_id) VALUES ('m-kid','m-fan');
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-tre','PG','Tremblay',0), ('f-gag','PG','Gagnon',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-jules','f-tre'), ('m-kim','f-tre'), ('m-fan','f-gag'), ('m-guy','f-gag'), ('m-kid','f-gag');`,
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

const get = async (path, headers = {}) => {
  const r = await fetch(BASE + '/api' + path, { headers });
  return { status: r.status, body: await r.json() };
};
const session = async cookie => (await get('/session', cookie ? { cookie } : {})).body;
const G = {};

test('setting up: an exchange of the Potluck group, its people linked to members', async () => {
  const r = await fetch(BASE + '/api/exchanges', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Noël', organizer: 'Organisateur', plays: false, people: ['Fanny', 'Luc', 'Sam'] }),
  });
  const c = await r.json();
  G.id = c.id;
  G.admin = c.admin;
  const ppl = (await get('/admin', { 'x-admin': G.admin })).body.people;
  const id = n => ppl.find(p => p.name === n).id;
  sql(
    'DB',
    `UPDATE groups SET pl_group='PG' WHERE id='${G.id}'; INSERT INTO people_members (person_id,member_id,name) VALUES ('${id('Fanny')}','m-fan','Fanny'), ('${id('Luc')}','m-kid','Luc');`,
  );
});

test('nobody signed in: Pigeon offers to sign in, here', async () => {
  assert.deepEqual(await session(), {
    enabled: true,
    signedIn: false,
    email: null,
    image: null,
    needsEmail: false,
    lang: null,
    exchanges: [],
    groups: [],
  });
  assert.equal((await session('pl_session=inconnu')).email, null);
  assert.equal((await session('pl_session=jeton-vieux')).email, null); // a session older than 180 days
});

test('a participant finds their exchange without an invitation, and the link they never opened stops working', async () => {
  const s = await session('autre=1; pl_session=jeton-fan');
  assert.equal(s.email, 'fan@exemple.test');
  assert.equal(s.exchanges.length, 1);
  const e = s.exchanges[0];
  assert.equal(e.id, G.id);
  assert.equal(e.name, 'Noël');
  assert.ok(e.me);
  assert.ok(!e.admin);
  const me = await get('/me', { 'x-me': e.me });
  assert.equal(me.body.me.name, 'Fanny');
  assert.equal((await session('pl_session=jeton-fan')).exchanges[0].me, e.me); // the same, every time
  const flora = (await get('/admin', { 'x-admin': G.admin })).body.people.find(p => p.name === 'Fanny');
  assert.equal(flora.invite, null);
});

test('a member signed in by an old personal link (no email) is found too, and asked for an address; a stale cookie first does not matter', async () => {
  const s = await session('pl_session=jeton-vieux; pl_session=jeton-kid');
  assert.equal(s.signedIn, true);
  assert.equal(s.email, null);
  assert.equal(s.needsEmail, true);
  assert.equal(s.exchanges[0].id, G.id);
  assert.equal((await get('/me', { 'x-me': s.exchanges[0].me })).body.me.name, 'Luc');
});

test("a manager of the Potluck group manages its exchanges, without taking part; another group's exchanges stay hidden", async () => {
  const s = await session('pl_session=jeton-jules');
  assert.deepEqual(
    s.exchanges.map(e => [e.id, e.admin, e.me]),
    [[G.id, G.admin, undefined]],
  );
  const other = await fetch(BASE + '/api/exchanges', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Bureau', organizer: 'X', people: ['Y'] }),
  });
  const o = await other.json();
  sql('DB', `UPDATE groups SET pl_group='ENCORE-UN-AUTRE' WHERE id='${o.id}'`);
  assert.equal((await session('pl_session=jeton-jules')).exchanges.length, 1);
  assert.equal((await session('pl_session=jeton-fan')).exchanges.length, 1);
});

const post = async (path, body, cookie) => {
  const r = await fetch(BASE + '/api' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};

test('my groups: each Potluck group I am in, with its exchanges', async () => {
  const jules = await session('pl_session=jeton-jules');
  assert.deepEqual(
    jules.groups.map(g => [g.id, g.name, g.admin]),
    [
      ['AUTRE', 'Bureau', true],
      ['PG', 'Famille', true],
    ],
  );
  assert.deepEqual(
    jules.groups.find(g => g.id === 'PG').exchanges.map(p => [p.name, !!p.admin, !!p.me]),
    [['Noël', true, false]],
  );
  const fan = await session('pl_session=jeton-fan');
  assert.deepEqual(
    fan.groups.map(g => [g.id, g.admin]),
    [['PG', false]],
  );
  assert.ok(fan.groups[0].exchanges[0].me && !fan.groups[0].exchanges[0].admin);
});

test("a group's page: its members (not the departed nor those who left), couples, families, children", async () => {
  assert.equal((await get('/groups/PG')).status, 401);
  assert.equal((await get('/groups/AUTRE', { cookie: 'pl_session=jeton-fan' })).status, 403);
  const v = (await get('/groups/PG', { cookie: 'pl_session=jeton-jules' })).body;
  assert.equal(v.admin, true);
  assert.equal(v.me, 'm-jules');
  assert.deepEqual(
    v.members.map(m => m.name),
    ['Fanny', 'Guy', 'Jules', 'Kim', 'Luc'],
  );
  const jules = v.members.find(m => m.id === 'm-jules');
  assert.equal(jules.partner, 'm-kim');
  assert.deepEqual(jules.families, ['f-tre']);
  assert.equal(v.members.find(m => m.id === 'm-kid').child, true);
  assert.deepEqual(
    v.families.map(f => f.name),
    ['Tremblay', 'Gagnon'],
  );
});

test('a manager creates an exchange by ticking members: couples and families shown as they are in Potluck, never copied', async () => {
  assert.equal(
    (await post('/groups/PG/exchanges', { name: 'Pige à 20 $', members: ['m-fan', 'm-guy'] }, 'pl_session=jeton-fan')).status,
    403,
  );
  assert.equal((await post('/groups/PG/exchanges', { name: 'Trop petite', members: ['m-jules'] }, 'pl_session=jeton-jules')).status, 400);
  const c = (
    await post(
      '/groups/PG/exchanges',
      {
        name: 'Pige à 20 $',
        budget: '20 $',
        taxes: 'included',
        families: ['f-gag', 'f-autre'],
        members: ['m-jules', 'm-kim', 'm-fan', 'm-guy', 'm-ailleurs', 'm-mamie'],
      },
      'pl_session=jeton-jules',
    )
  ).body;
  const v = (await get('/admin', { 'x-admin': c.admin })).body;
  assert.equal(v.group.opts.taxes, 'included');
  assert.equal(v.group.opts.noSpouse, true);
  const by = n => v.people.find(p => p.name === n);
  assert.deepEqual(v.people.map(p => p.name).sort(), ['Fanny', 'Guy', 'Jules', 'Kim']); // not another group's member, not the departed
  assert.deepEqual(v.group.opts.families, ['f-gag']); // only the group's own families
  assert.equal(by('Jules').partner, 'Kim');
  assert.equal(by('Kim').partner, 'Jules');
  assert.equal(by('Fanny').partner, null);
  assert.deepEqual(by('Fanny').families, ['f-gag']);
  assert.deepEqual(
    v.families.map(f => f.name),
    ['Tremblay', 'Gagnon'],
  );
  assert.ok(v.people.every(p => p.spouse === null && p.excl === null)); // no copy
  assert.equal(by('Jules').is_admin, true);
  // Couples and families are the group's: the exchange doesn't change them.
  const r = await fetch(BASE + '/api/admin/people/' + by('Fanny').id, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', 'x-admin': c.admin },
    body: JSON.stringify({ excl: 'Autre' }),
  });
  assert.equal(r.status, 409);
  // Fanny sees it right away, without an invitation; both exchanges are in the group.
  const fan = await session('pl_session=jeton-fan');
  const exchanges = fan.groups[0].exchanges;
  assert.equal(exchanges.length, 2);
  assert.equal((await get('/me', { 'x-me': exchanges.find(p => p.name === 'Pige à 20 $').me })).body.me.name, 'Fanny');
  // A manager who does not take part is its organizer anyway.
  const d = (await post('/groups/PG/exchanges', { name: 'Les jeunes', members: ['m-fan', 'm-guy'] }, 'pl_session=jeton-jules')).body;
  const w = (await get('/admin', { 'x-admin': d.admin })).body;
  assert.deepEqual(
    w.people
      .filter(p => p.active)
      .map(p => p.name)
      .sort(),
    ['Fanny', 'Guy'],
  );
  assert.equal(w.people.find(p => !p.active).name, 'Jules');
});

test('an exchange of a group has no links: adding someone means choosing a member of the group, shown with their couple', async () => {
  const c = (await post('/groups/PG/exchanges', { name: 'Sans liens', members: ['m-fan', 'm-guy', 'm-jules'] }, 'pl_session=jeton-jules'))
    .body;
  let v = (await get('/admin', { 'x-admin': c.admin })).body;
  assert.equal(v.group.potluck, true);
  assert.ok(v.people.every(p => !p.invite)); // nobody has an invitation link
  assert.deepEqual(
    v.candidates.map(m => m.name),
    ['Kim', 'Luc'],
  );
  const add = async member => {
    const r = await fetch(BASE + '/api/admin/people', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-admin': c.admin },
      body: JSON.stringify({ member }),
    });
    return { status: r.status, body: await r.json() };
  };
  assert.equal((await add('m-ailleurs')).status, 400); // not a member of this group
  assert.equal((await add('m-fan')).status, 409); // already in
  v = (await add('m-kim')).body;
  const by = n => v.people.find(p => p.name === n);
  assert.equal(by('Kim').partner, 'Jules');
  assert.equal(by('Jules').partner, 'Kim');
  assert.deepEqual(
    v.candidates.map(m => m.name),
    ['Luc'],
  );
  // Kim has no account in this test; Fanny sees the exchange by logging in, nothing else.
  assert.ok((await session('pl_session=jeton-fan')).groups[0].exchanges.some(p => p.name === 'Sans liens' && p.me));
});

test('last login: shared with Potluck, to the minute, shown to managers only', async () => {
  await session('pl_session=jeton-fan');
  const t = Date.now();
  const jules = (await get('/groups/PG', { cookie: 'pl_session=jeton-jules' })).body;
  const fan = jules.members.find(m => m.name === 'Fanny');
  assert.ok(fan.lastSeen && Math.abs(Date.parse(fan.lastSeen) - t) < 60000);
  // Fanny is not a manager: she doesn't see when the others came.
  const seenByFlo = (await get('/groups/PG', { cookie: 'pl_session=jeton-fan' })).body;
  assert.ok(seenByFlo.members.every(m => !('lastSeen' in m)));
  // The organizer of an exchange sees it too, next to each participant.
  const c = (await post('/groups/PG/exchanges', { name: 'Vu quand', members: ['m-fan', 'm-guy', 'm-jules'] }, 'pl_session=jeton-jules'))
    .body;
  const v = (await get('/admin', { 'x-admin': c.admin })).body;
  assert.equal(v.people.find(p => p.name === 'Fanny').seen, fan.lastSeen);
});

test('the draw of a group exchange follows the couples and families of Potluck, read at draw time', async () => {
  const draw = async admin =>
    (await fetch(BASE + '/api/admin/draw', { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': admin } })).status;
  const patch = (admin, opts) =>
    fetch(BASE + '/api/admin', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'x-admin': admin },
      body: JSON.stringify({ opts }),
    });
  // Jules and Kim are a couple in Potluck: with Fanny, there is no draw where they don't give to each other.
  const a = (await post('/groups/PG/exchanges', { name: 'Couple', members: ['m-jules', 'm-kim', 'm-fan'] }, 'pl_session=jeton-jules')).body;
  assert.equal(await draw(a.admin), 409);
  // Fanny, Guy and Luc are all in the Gagnon family: fine, until that family counts.
  const b = (await post('/groups/PG/exchanges', { name: 'Gagnon', members: ['m-fan', 'm-guy', 'm-kid'] }, 'pl_session=jeton-jules')).body;
  assert.equal(await draw(b.admin), 200);
  await fetch(BASE + '/api/admin/draw', { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-admin': b.admin } });
  await patch(b.admin, { families: ['f-gag'] });
  assert.equal(await draw(b.admin), 409);
  await patch(b.admin, { families: [] });
  assert.equal(await draw(b.admin), 200);
  // Once drawn, the families that count can't change under it.
  assert.equal((await patch(b.admin, { families: ['f-gag'] })).status, 409);
});

// ---------- managing the group from Pigeon: the same group, the same rules as in Potluck (descaps-common) ----------
const call = async (method, path, body, cookie) => {
  const r = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', cookie },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
};
const JULES = 'pl_session=jeton-jules',
  FAN = 'pl_session=jeton-fan';
const plRows = q =>
  JSON.parse(
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'PL', '--local', '--persist-to', DIR, '--json', '--command', q], {
      stdio: 'pipe',
    }).toString(),
  )[0].results;

test("managing the group (descaps-common's manageApi): the owner, the managers, couples, parents and families, written in Potluck", async () => {
  const v = (await call('GET', '/groups/PG/manage', undefined, JULES)).body;
  assert.equal(v.owner, 'm-jules');
  assert.ok(v.admin);
  assert.equal(v.members.find(m => m.id === 'm-kid').parents[0], 'm-fan');
  assert.equal(v.members.find(m => m.id === 'm-fan').email, 'fan@exemple.test');
  // Fanny isn't a manager: she sees the group, without emails, and can't change it.
  const f = (await call('GET', '/groups/PG/manage', undefined, FAN)).body;
  assert.ok(!f.admin && !('email' in f.members[0]));
  // Only managers change anything: Fanny is refused everywhere, with the shared refusal.
  for (const [path, body] of [
    ['/members', { name: 'Intrus' }],
    ['/name', { name: 'À moi' }],
    ['/members/m-kim', { name: 'K' }],
    ['/members/m-kim/remove', {}],
    ['/families', { families: [] }],
  ]) {
    const r = await call('POST', '/groups/PG/manage' + path, body, FAN);
    assert.deepEqual([r.status, r.body.code], [403, 'group.adminOnly'], path);
  }
  // Someone outside the group sees nothing of it; nobody signed in either.
  assert.equal((await call('GET', '/groups/AUTRE/manage', undefined, FAN)).status, 403);
  assert.equal((await call('GET', '/groups/PG/manage', undefined, undefined)).status, 401);
  // Jules adds a baby, gives it parents, makes Fanny a manager and Guy Fanny's partner. Every answer is the view.
  const added = (await call('POST', '/groups/PG/manage/members', { name: 'Bébé' }, JULES)).body,
    baby = added.added;
  assert.ok(added.members.some(m => m.id === baby && m.name === 'Bébé'));
  assert.equal((await call('POST', `/groups/PG/manage/members/${baby}`, { parents: ['m-jules', 'm-fan'] }, JULES)).status, 200);
  assert.equal((await call('POST', '/groups/PG/manage/members/m-fan', { admin: true, partner: 'm-guy' }, JULES)).status, 200);
  assert.deepEqual(plRows("SELECT partner_id FROM partners WHERE member_id='m-guy'"), [{ partner_id: 'm-fan' }]);
  assert.equal(plRows(`SELECT COUNT(*) n FROM guardians WHERE child_id='${baby}'`)[0].n, 2);
  // Fanny, now a manager, can't take away the owner's role.
  assert.equal((await call('POST', '/groups/PG/manage/members/m-jules', { admin: false }, FAN)).status, 403);
  assert.equal((await call('POST', '/groups/PG/manage/members/m-jules/remove', {}, FAN)).status, 403);
  // Families: rename one, add one with the baby.
  const fams = v.families.map(fm => (fm.id === 'f-tre' ? { ...fm, name: 'Tremblay-Gagnon' } : fm));
  assert.equal(
    (await call('POST', '/groups/PG/manage/families', { families: [...fams, { name: 'Bébés', members: [baby] }] }, JULES)).status,
    200,
  );
  const after = (await call('GET', '/groups/PG', undefined, JULES)).body;
  assert.deepEqual(
    after.families.map(fm => fm.name),
    ['Tremblay-Gagnon', 'Gagnon', 'Bébés'],
  );
  assert.ok(
    after.members.some(m => m.name === 'Bébé'),
    'the new member can take part in an exchange',
  );
  // Back as they were, for the other tests.
  await call('POST', '/groups/PG/manage/members/m-fan', { admin: false, partner: null }, JULES);
  await call('POST', '/groups/PG/manage/families', { families: v.families }, JULES);
});

test('renaming a member follows into the exchanges; removing someone who took part in an exchange keeps them, inactive', async () => {
  const p = (await post('/groups/PG/exchanges', { name: 'Avec Guy', members: ['m-guy', 'm-fan'] }, JULES)).body;
  // Renamed after the exchange was made: the name follows into it (people.name, in Pigeon's database).
  assert.equal((await call('POST', '/groups/PG/manage/members/m-guy', { name: 'Guy C.' }, JULES)).status, 200);
  assert.ok((await get('/admin', { 'x-admin': p.admin })).body.people.some(x => x.name === 'Guy C.'));
  const kept = (await call('POST', '/groups/PG/manage/members/m-guy/remove', {}, JULES)).body;
  assert.equal(kept.kept, true);
  assert.ok(kept.members.some(m => m.id === 'm-guy' && !m.active));
  assert.deepEqual(plRows("SELECT active FROM members WHERE id='m-guy'"), [{ active: 0 }]);
  const tmp = (await call('POST', '/groups/PG/manage/members', { name: 'De passage' }, JULES)).body.added;
  assert.equal((await call('POST', `/groups/PG/manage/members/${tmp}/remove`, {}, JULES)).body.kept, false);
  assert.deepEqual(plRows(`SELECT id FROM members WHERE id='${tmp}'`), []);
});

test('creating a group from Pigeon: its owner manages it, it is ready for Potluck, and it is renamed here', async () => {
  assert.equal((await call('POST', '/groups', { name: 'Cousins', memberName: 'Fanny' })).status, 401);
  // An account without a confirmed address (an old personal link) is refused, with the shared text.
  const kid = await call('POST', '/groups', { name: 'Cousins', memberName: 'Luc' }, 'pl_session=jeton-kid; lang=en');
  assert.deepEqual(
    [kid.status, kid.body.code, kid.body.error],
    [403, 'account.confirmedEmailRequired', 'First confirm an email address on your account'],
  );
  const c = (await call('POST', '/groups', { name: 'Cousins', memberName: 'Fanny' }, FAN)).body;
  const mine = (await session(FAN)).groups.find(g => g.id === c.id);
  assert.ok(mine && mine.admin);
  assert.equal(plRows(`SELECT COUNT(*) n FROM categories WHERE group_id='${c.id}'`)[0].n, 7);
  assert.equal((await call('POST', `/groups/${c.id}/manage/name`, { name: 'Les cousins' }, FAN)).body.name, 'Les cousins');
  assert.equal((await call('POST', `/groups/${c.id}/manage/name`, { name: 'Pas à toi' }, JULES)).status, 403);
  assert.equal((await call('GET', `/groups/${c.id}/manage`, undefined, FAN)).body.owner, c.member);
});

test('the group routes from before the code was in English still work; refusals are in the request language', async () => {
  const v = (await call('GET', '/groupes/PG', undefined, JULES)).body;
  assert.equal(v.id, 'PG');
  assert.ok(Array.isArray(v.exchanges));
  assert.equal((await call('GET', '/groupes/PG/gestion', undefined, JULES)).body.owner, 'm-jules');
  const p = (await call('POST', '/groupes/PG/piges', { name: 'Vieille route', members: ['m-fan', 'm-jules'] }, JULES)).body;
  assert.ok(p.admin);
  const en = await call('GET', '/groups/AUTRE', undefined, FAN + '; lang=en');
  assert.deepEqual(
    [en.status, en.body.code, en.body.error],
    [403, 'group.notMember', 'You are not part of this group. Ask its organizer for an invitation.'],
  );
  // A refusal of the shared group code: its key, in the request language.
  const shared = await call('POST', '/groups/PG/manage/name', { name: 'Pas à toi' }, FAN + '; lang=en');
  assert.deepEqual(
    [shared.status, shared.body.code, shared.body.error],
    [403, 'group.adminOnly', "Only the group's organizers can do this"],
  );
});

// ---------- the account's language (accounts.lang, shared with Potluck) ----------
test('the language picked in the menu is kept on the account and answers on every device', async () => {
  const KID = 'pl_session=jeton-kid';
  // No choice yet: the session says so, the browser decides (then English).
  assert.equal((await session(KID)).lang, null);
  assert.equal(
    (await call('GET', '/groups/AUTRE', undefined, KID)).body.error,
    'You are not part of this group. Ask its organizer for an invitation.',
  );
  // Picked in the menu (the cookie is set by the page): kept on the account, in Potluck's database.
  assert.deepEqual((await call('PUT', '/lang', { lang: 'es' }, KID + '; lang=es')).body, { ok: true, saved: true });
  assert.equal(plRows("SELECT lang FROM accounts WHERE id='acc-kid'")[0].lang, 'es');
  // Another device (no lang cookie): the account's choice, before the browser's.
  assert.equal((await session(KID)).lang, 'es');
  const es = await (await fetch(BASE + '/api/groups/AUTRE', { headers: { cookie: KID, 'accept-language': 'de' } })).json();
  assert.match(es.error, /grupo/);
  // The cookie of this browser still wins.
  assert.match((await call('GET', '/groups/AUTRE', undefined, KID + '; lang=en')).body.error, /group/);
  // Anything but a language forgets the choice.
  await call('PUT', '/lang', { lang: 'xx' }, KID);
  assert.equal(plRows("SELECT lang FROM accounts WHERE id='acc-kid'")[0].lang, null);
});

test('without an account (personal links only), the language choice stays in the cookie', async () => {
  assert.deepEqual((await call('PUT', '/lang', { lang: 'ko' }, 'lang=ko')).body, { ok: true, saved: false });
  assert.equal(plRows("SELECT COUNT(*) n FROM accounts WHERE lang='ko'")[0].n, 0);
});
