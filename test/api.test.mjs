// API tests: start the app with wrangler on a throwaway local database (migrations/),
// then use it the way the browser does. Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8891 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-test-'));
let server;

before(async () => {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', DIR], { stdio: 'pipe' });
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

// auth: { admin } or { me }, like the X-Admin and X-Me headers the browser sends; extra: more headers (cookie…).
async function api(method, path, body, auth = {}, extra = {}) {
  const headers = { 'content-type': 'application/json', ...extra };
  if (auth.admin) headers['x-admin'] = auth.admin;
  if (auth.me) headers['x-me'] = auth.me;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};

// One group shared by the tests below, which run in order.
const G = {};
const claim = async name => {
  const p = (await ok('GET', '/admin', null, G.admin)).people.find(x => x.name === name);
  return { me: (await ok('POST', '/claim', { invite: p.invite })).token };
};

test('creating a group makes the organizer and the invited people', async () => {
  const d = await ok('POST', '/exchanges', {
    name: 'Famille Test',
    organizer: 'Alice',
    people: ['Bob', 'Carl', 'Dina', 'Bob'],
    date: '2026-12-24',
    budget: '40 $',
  });
  G.admin = { admin: d.admin };
  G.alice = { me: d.me };
  G.id = d.id;
  const v = await ok('GET', '/admin', null, G.admin);
  assert.deepEqual(
    v.people.map(p => p.name),
    ['Alice', 'Bob', 'Carl', 'Dina'],
    'duplicate names are dropped',
  );
  assert.ok(v.people[0].is_admin && v.people[0].token, 'the organizer has a personal token');
  assert.ok(
    v.people.slice(1).every(p => p.invite && !p.token),
    'the others have an invite, not a token',
  );
  assert.equal(v.group.budget, '40 $');
});

test('a group needs a name, and the admin link must exist', async () => {
  assert.equal((await api('POST', '/exchanges', { organizer: 'X' })).status, 400);
  assert.equal((await api('GET', '/admin', null, { admin: 'nope' })).status, 404);
  assert.equal((await api('GET', '/admin')).status, 401);
});

test('an invite works once', async () => {
  const p = (await ok('GET', '/admin', null, G.admin)).people.find(x => x.name === 'Bob');
  G.bob = { me: (await ok('POST', '/claim', { invite: p.invite })).token };
  assert.equal((await api('POST', '/claim', { invite: p.invite })).status, 404);
  G.carl = await claim('Carl');
  G.dina = await claim('Dina');
  const me = await ok('GET', '/me', null, G.bob);
  assert.equal(me.me.name, 'Bob');
  assert.equal(me.group.count, 4);
});

test('the join link lists who has not joined yet and lets newcomers in', async () => {
  const v = await ok('GET', '/admin', null, G.admin);
  const j = await ok('GET', '/join/' + v.group.join_code);
  assert.deepEqual(j.unclaimed, []);
  G.emma = { me: (await ok('POST', '/join/' + v.group.join_code, { name: 'Emma' })).token };
  assert.equal((await ok('GET', '/me', null, G.emma)).me.name, 'Emma');
});

test('wishes: the owner never sees who reserved', async () => {
  await ok('POST', '/me/wishes', { title: 'Un livre', url: 'exemple.com/livre', price: '20 $', note: 'Poche' }, G.bob);
  await ok('POST', '/me/wishes', { title: 'Des bas' }, G.bob);
  const mine = (await ok('GET', '/me', null, G.bob)).mine;
  assert.deepEqual(
    mine.map(w => w.title),
    ['Un livre', 'Des bas'],
  );
  assert.deepEqual(mine[0].links, [{ url: 'https://exemple.com/livre' }]); // `url` from older pages: a single link
  assert.ok(!('reserved' in mine[0]));
  await ok('POST', `/wishes/${mine[0].id}/reserve`, null, G.carl);
  const carlSees = (await ok('GET', '/me', null, G.carl)).lists.find(l => l.name === 'Bob').wishes[0];
  assert.equal(carlSees.reserved, 'me');
  const dinaSees = (await ok('GET', '/me', null, G.dina)).lists.find(l => l.name === 'Bob').wishes[0];
  assert.equal(dinaSees.reserved, 'other');
  assert.equal((await api('POST', `/wishes/${mine[0].id}/reserve`, null, G.dina)).status, 409);
  assert.equal((await api('POST', `/wishes/${mine[0].id}/reserve`, null, G.bob)).status, 400);
  assert.ok(!('reserved' in (await ok('GET', '/me', null, G.bob)).mine[0]));
  const v = await ok('GET', '/admin', null, G.admin);
  assert.equal(v.people.find(p => p.name === 'Bob').wishes, 2);
});

test('wishes: several links (local shops first), a whole picture, and what was suggested', async () => {
  await ok(
    'POST',
    '/me/wishes',
    {
      title: 'Tintin',
      links: 'leslibraires.ca/tintin\n javascript:alert(1)\nhttps://www.amazon.ca/tintin\nleslibraires.ca/tintin',
      image: 'https://exemple.com/tintin.jpg',
    },
    G.bob,
  );
  let w = (await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Tintin');
  assert.deepEqual(
    w.links.map(l => l.url),
    ['https://leslibraires.ca/tintin', 'https://www.amazon.ca/tintin'],
  ); // in order, without duplicates or javascript:
  assert.equal(w.image, 'https://exemple.com/tintin.jpg');
  await ok('POST', '/me/wishes', { title: 'Pas une image', image: 'data:text/html;base64,PGgxPg==' }, G.bob);
  assert.equal((await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Pas une image').image, null);

  // An imported idea: the picture kept in the database, a link and the picture « suggested » until the owner confirms.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const links = JSON.stringify([{ url: 'https://www.renaud-bray.com/x' }, { url: 'https://www.amazon.ca/x', suggested: true }]);
  execFileSync(
    'npx',
    [
      'wrangler',
      'd1',
      'execute',
      'DB',
      '--local',
      '--persist-to',
      DIR,
      '--command',
      `UPDATE wishes SET links='${links}', image='data:image/png;base64,${png}', image_suggested=1 WHERE id='${w.id}'`,
    ],
    { stdio: 'pipe' },
  );
  w = (await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Tintin');
  assert.equal(w.imageSuggested, true);
  assert.equal(w.links[1].suggested, true);
  assert.match(w.image, /^\/api\/wishes\/.+\/image\?v=\d+$/);
  const img = await fetch(BASE + w.image);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await img.arrayBuffer()).toString('base64'), png);
  assert.equal((await fetch(BASE + '/api/wishes/inconnu/image')).status, 404);
  // The others see the picture and the suggested link too; the owner confirms: nothing is « suggested » anymore, the picture stays.
  const carlSees = (await ok('GET', '/me', null, G.carl)).lists.find(l => l.name === 'Bob').wishes.find(x => x.title === 'Tintin');
  assert.equal(carlSees.image, w.image);
  await ok('PATCH', `/me/wishes/${w.id}`, { confirm: true }, G.bob);
  w = (await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Tintin');
  assert.ok(!w.imageSuggested && w.links.every(l => !l.suggested));
  assert.match(w.image, /^\/api\/wishes\//);
  // Changing the links without touching the picture keeps it; image: null removes it.
  await ok('PATCH', `/me/wishes/${w.id}`, { links: ['https://www.archambault.ca/x'] }, G.bob);
  w = (await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Tintin');
  assert.deepEqual(w.links, [{ url: 'https://www.archambault.ca/x' }]);
  assert.ok(w.image);
  await ok('PATCH', `/me/wishes/${w.id}`, { image: null }, G.bob);
  assert.equal((await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === 'Tintin').image, null);
  for (const t of ['Tintin', 'Pas une image'])
    await ok('DELETE', `/me/wishes/${(await ok('GET', '/me', null, G.bob)).mine.find(x => x.title === t).id}`, null, G.bob);
});

test('wishes: edit, reorder and delete', async () => {
  const [a, b] = (await ok('GET', '/me', null, G.bob)).mine;
  await ok('PATCH', `/me/wishes/${b.id}`, { title: 'Des bas de laine', price: '15 $' }, G.bob);
  await ok('POST', '/me/wishes-order', { ids: [b.id, a.id] }, G.bob);
  let mine = (await ok('GET', '/me', null, G.bob)).mine;
  assert.deepEqual(
    mine.map(w => [w.title, w.price]),
    [
      ['Des bas de laine', '15 $'],
      ['Un livre', '20 $'],
    ],
  );
  assert.equal((await api('PATCH', `/me/wishes/${a.id}`, { title: 'x' }, G.carl)).status, 404, 'not your wish');
  await ok('DELETE', `/me/wishes/${b.id}`, null, G.bob);
  mine = (await ok('GET', '/me', null, G.bob)).mine;
  assert.deepEqual(
    mine.map(w => w.title),
    ['Un livre'],
  );
});

test('personal exclusions: at most half of the others, and the organizer only sees a count', async () => {
  const me = await ok('GET', '/me', null, G.alice);
  assert.equal(me.me.maxAvoid, 2);
  const others = me.people.filter(p => p.id !== me.me.id).map(p => p.id);
  assert.equal((await api('PUT', '/me/avoid', { ids: others.slice(0, 3) }, G.alice)).status, 400);
  assert.equal((await api('PUT', '/me/avoid', { ids: [me.me.id] }, G.alice)).status, 400);
  await ok('PUT', '/me/avoid', { ids: others.slice(0, 1) }, G.alice);
  assert.deepEqual((await ok('GET', '/me', null, G.alice)).me.avoid, others.slice(0, 1));
  const v = await ok('GET', '/admin', null, G.admin);
  assert.equal(v.group.avoidCount, 1);
  assert.ok(!JSON.stringify(v).includes('"avoid"'));
});

test('spouses: linked both ways', async () => {
  const v = await ok('GET', '/admin', null, G.admin);
  const id = n => v.people.find(p => p.name === n).id;
  const after = await ok('PATCH', `/admin/people/${id('Bob')}`, { spouse: id('Carl') }, G.admin);
  assert.equal(after.people.find(p => p.name === 'Carl').spouse, id('Bob'));
});

test('the draw respects the rules and each person sees only their own name', async () => {
  const v = await ok('POST', '/admin/draw', null, G.admin);
  assert.equal(v.group.drawn, true);
  const id = n => v.people.find(p => p.name === n).id;
  const rec = {};
  for (const n of ['alice', 'bob', 'carl', 'dina', 'emma']) {
    const me = await ok('GET', '/me', null, G[n]);
    assert.ok(me.recipient, `${n} has someone`);
    assert.notEqual(me.recipient.id, me.me.id);
    rec[me.me.name] = me.recipient.name;
  }
  assert.equal(new Set(Object.values(rec)).size, 5, 'everyone is drawn once');
  assert.notEqual(rec.Bob, 'Carl');
  assert.notEqual(rec.Carl, 'Bob');
  const aliceAvoid = (await ok('GET', '/me', null, G.alice)).me.avoid[0];
  assert.notEqual((await ok('GET', '/me', null, G.alice)).recipient.id, aliceAvoid);
  assert.ok(!JSON.stringify(await ok('GET', '/admin', null, G.admin)).includes('recipient'));
  assert.equal((await api('PATCH', `/admin/people/${id('Bob')}`, { spouse: null }, G.admin)).status, 409, 'spouses are locked');
  assert.equal((await api('PUT', '/me/avoid', { ids: [] }, G.alice)).status, 409, 'exclusions are locked');
  G.rec = rec;
});

test('anonymous messages go both ways', async () => {
  await ok('POST', '/me/messages', { to: 'recipient', body: 'Ta taille ?' }, G.bob);
  const name = G.rec.Bob.toLowerCase();
  const them = await ok('GET', '/me', null, G[name]);
  assert.deepEqual(
    them.fromSanta.map(m => m.body),
    ['Ta taille ?'],
  );
  await ok('POST', '/me/messages', { to: 'santa', body: 'M' }, G[name]);
  const bob = await ok('GET', '/me', null, G.bob);
  assert.deepEqual(
    bob.toRecipient.map(m => [m.body, m.from_giver]),
    [
      ['Ta taille ?', 1],
      ['M', 0],
    ],
  );
});

test('adding someone after the draw changes only one person', async () => {
  const before = { ...G.rec };
  const v = await ok('POST', '/admin/people', { name: 'Fred' }, G.admin);
  assert.match(v.note, /Fred/);
  G.fred = await claim('Fred');
  const after = {};
  for (const n of ['alice', 'bob', 'carl', 'dina', 'emma', 'fred']) {
    const me = await ok('GET', '/me', null, G[n]);
    after[me.me.name] = me.recipient?.name;
  }
  const changed = Object.keys(before).filter(n => before[n] !== after[n]);
  assert.equal(changed.length, 1, JSON.stringify({ before, after }));
  assert.equal(after[changed[0]], 'Fred');
  assert.equal((await ok('GET', '/me', null, G[changed[0].toLowerCase()])).me.changed, true);
  G.rec = after;
});

test('removing someone after the draw keeps the others', async () => {
  const v = await ok('GET', '/admin', null, G.admin);
  const fred = v.people.find(p => p.name === 'Fred');
  const r = await ok('DELETE', `/admin/people/${fred.id}`, null, G.admin);
  assert.ok(r.note);
  assert.equal((await api('GET', '/me', null, G.fred)).status, 404);
});

test('the organizer cannot be removed, and a new edition clears the draw', async () => {
  const v = await ok('GET', '/admin', null, G.admin);
  assert.equal((await api('DELETE', `/admin/people/${v.people[0].id}`, null, G.admin)).status, 400);
  const e = await ok('POST', '/admin/edition', null, G.admin);
  assert.equal(e.group.edition, 2);
  assert.equal(e.group.drawn, false);
  assert.equal((await ok('GET', '/me', null, G.bob)).recipient, null);
  assert.equal((await api('POST', '/admin/edition', null, G.admin)).status, 400);
});

test('group settings and closed sign-ups', async () => {
  const v = await ok('PATCH', '/admin', { name: 'Famille Test 2', message: 'Chez grand-maman', opts: { openJoin: false } }, G.admin);
  assert.equal(v.group.name, 'Famille Test 2');
  assert.equal(v.group.opts.openJoin, false);
  assert.equal((await api('GET', '/join/' + v.group.join_code)).status, 403);
});

test('bad requests', async () => {
  assert.equal((await api('GET', '/nowhere')).status, 404);
  const r = await fetch(BASE + '/api/exchanges', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{oops' });
  assert.equal(r.status, 400);
});

test('errors come in the language of the lang cookie, else Accept-Language, else English, with their key', async () => {
  const none = await api('GET', '/admin', null, { admin: 'nope' });
  assert.deepEqual(none.body, { error: 'This organizer link does not exist', code: 'access.adminUnknown' });
  const fr = await api('GET', '/admin', null, { admin: 'nope' }, { cookie: 'lang=fr' });
  assert.deepEqual(fr.body, { error: "Ce lien d'organisateur n'existe pas", code: 'access.adminUnknown' });
  const en = await api('GET', '/admin', null, { admin: 'nope' }, { cookie: 'lang=en' });
  assert.deepEqual(en.body, { error: 'This organizer link does not exist', code: 'access.adminUnknown' });
  assert.equal(
    (await api('GET', '/admin', null, { admin: 'nope' }, { 'accept-language': 'en-CA,en;q=0.9' })).body.error,
    'This organizer link does not exist',
  );
  assert.equal(
    (await api('GET', '/admin', null, { admin: 'nope' }, { 'accept-language': 'en', cookie: 'lang=fr' })).body.code,
    'access.adminUnknown',
  );
  assert.equal((await api('GET', '/nowhere', null, {}, { cookie: 'lang=en' })).body.error, 'Not found');
  assert.equal(
    (await api('GET', '/admin', null, { admin: 'nope' }, { 'accept-language': 'es-MX,es;q=0.9' })).body.error,
    'Este enlace de organizador no existe',
  );
});

test('the routes from before the code was in English still work', async () => {
  const c = await ok('POST', '/groups', { name: 'Ancienne route', organizer: 'Ana', people: ['Ben'] }); // POST /groups with an organizer: an exchange
  const A = { admin: c.admin };
  assert.equal((await ok('GET', '/admin', null, A)).group.name, 'Ancienne route');
  await ok('POST', '/admin/supprimer', { confirm: 'Ancienne route' }, A);
  assert.equal((await api('GET', '/admin', null, A)).status, 404);
});

test('budget: taxes included or not, and the rate of the region; « not specified » clears it', async () => {
  const c = await ok('POST', '/exchanges', {
    name: 'Taxes',
    organizer: 'Ana',
    people: ['Ben'],
    budget: '70 $',
    taxes: 'avant',
    taxRegion: 'QC',
  }); // the old French value still works
  const A = { admin: c.admin };
  let v = await ok('GET', '/admin', null, A);
  assert.deepEqual([v.group.opts.taxes, v.group.opts.taxRegion, v.group.opts.taxRate], ['before', 'QC', 14.975]);
  const join = await ok('GET', '/join/' + v.group.join_code);
  assert.deepEqual(join.rule, { taxes: 'before', taxRate: 14.975, taxRegion: 'QC' });
  v = await ok('PATCH', '/admin', { opts: { taxes: 'included', taxRegion: null, taxRate: 8.875 } }, A);
  assert.deepEqual([v.group.opts.taxes, v.group.opts.taxRegion, v.group.opts.taxRate], ['included', undefined, 8.875]);
  v = await ok('PATCH', '/admin', { opts: { taxes: 'maybe', taxRegion: 'ZZ', taxRate: 500 } }, A);
  assert.deepEqual([v.group.opts.taxes, v.group.opts.taxRegion, v.group.opts.taxRate], [undefined, undefined, undefined]);
  v = await ok('PATCH', '/admin', { opts: { hideLists: true } }, A); // other settings leave the budget alone
  assert.equal(v.group.opts.hideLists, true);
  const me = await ok('GET', '/me', null, { me: c.me });
  assert.equal(me.group.budget, '70 $');
});

test('deleting an exchange: its name typed again, then everything is gone', async () => {
  const c = await ok('POST', '/exchanges', { name: 'À jeter', organizer: 'Ana', people: ['Ben', 'Cléo'] });
  const A = { admin: c.admin };
  await ok('POST', '/me/wishes', { title: 'Un livre' }, { me: c.me });
  assert.equal((await api('POST', '/admin/delete', { confirm: 'autre chose' }, A)).status, 400);
  assert.equal((await api('POST', '/admin/delete', {}, A)).status, 400);
  assert.equal((await api('POST', '/admin/delete', { confirm: 'À jeter' }, { me: c.me })).status, 401); // a participant cannot
  await ok('POST', '/admin/delete', { confirm: '  à JETER ' }, A); // case and spaces aside
  assert.equal((await api('GET', '/admin', null, A)).status, 404);
  assert.equal((await api('GET', '/me', null, { me: c.me })).status, 404);
  assert.equal((await ok('GET', '/admin', null, G.admin)).group.name.length > 0, true); // other exchanges untouched
});

test("before the organizer's date, one reserves only in the list of the person one drew", async () => {
  const d = await ok('POST', '/exchanges', { name: 'Réserver plus tard', organizer: 'Ana', people: ['Ben', 'Cléo', 'Dan'] });
  const A = { admin: d.admin },
    v = await ok('GET', '/admin', null, A);
  const me = { Ana: { me: d.me } };
  for (const p of v.people.filter(p => p.invite)) me[p.name] = { me: (await ok('POST', '/claim', { invite: p.invite })).token };
  for (const n of Object.keys(me)) await ok('POST', '/me/wishes', { title: 'Idée de ' + n }, me[n]);
  await ok('POST', '/admin/draw', null, A);
  await ok('PATCH', '/admin', { opts: { reserveFrom: '2999-12-01' } }, A);
  const ben = await ok('GET', '/me', null, me.Ben);
  assert.equal(ben.group.opts.reserveFrom, '2999-12-01');
  const mine = ben.lists.find(l => l.id === ben.recipient.id).wishes[0];
  const other = ben.lists.find(l => l.id !== ben.recipient.id).wishes[0];
  assert.equal((await api('POST', `/wishes/${other.id}/reserve`, null, me.Ben)).status, 403);
  await ok('POST', `/wishes/${mine.id}/reserve`, null, me.Ben);
  // Once the date has come, every list is open.
  await ok('PATCH', '/admin', { opts: { reserveFrom: '2000-01-01' } }, A);
  await ok('POST', `/wishes/${other.id}/reserve`, null, me.Ben);
  // Giving an idea back is always possible, and clearing the date opens everything.
  await ok('PATCH', '/admin', { opts: { reserveFrom: '2999-12-01' } }, A);
  await ok('POST', `/wishes/${other.id}/reserve`, null, me.Ben);
  await ok('PATCH', '/admin', { opts: { reserveFrom: null } }, A);
  assert.equal((await ok('GET', '/admin', null, A)).group.opts.reserveFrom, null);
});

test('writes must be JSON: a form or plain text from another site is refused', async () => {
  const send = (method, path, type, body) => fetch(BASE + '/api' + path, { method, headers: type ? { 'content-type': type } : {}, body });
  for (const type of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'text/plain', null]) {
    const r = await send('POST', '/exchanges', type, '{"name":"Piège","organizer":"Eve"}');
    assert.equal(r.status, 415, String(type));
    assert.equal((await r.json()).code, 'request.jsonExpected');
  }
  // DELETE too, even without a body; reads need no type.
  const p = (await ok('GET', '/admin', null, G.admin)).people.find(x => x.name === 'Alice');
  const del = await fetch(BASE + '/api/admin/people/' + p.id, { method: 'DELETE', headers: { 'x-admin': G.admin.admin } });
  assert.equal(del.status, 415);
  assert.equal((await fetch(BASE + '/api/admin', { headers: { 'x-admin': G.admin.admin } })).status, 200);
  // The message is in the request's language.
  const fr = await fetch(BASE + '/api/exchanges', {
    method: 'POST',
    headers: { 'content-type': 'text/plain', 'accept-language': 'fr' },
    body: '{}',
  });
  assert.equal((await fr.json()).error, 'JSON attendu');
});

test('one address creates at most 10 exchanges an hour', async () => {
  const from = ip => ({ 'cf-connecting-ip': ip });
  const make = (ip, n) => api('POST', '/exchanges', { name: 'Pige ' + n, organizer: 'Org', people: ['A', 'B'] }, {}, from(ip));
  for (let i = 1; i <= 10; i++) assert.equal((await make('203.0.113.7', i)).status, 200, 'creation ' + i);
  const r = await make('203.0.113.7', 11);
  assert.equal(r.status, 429);
  assert.equal(r.body.code, 'exchange.tooMany');
  // The older path (POST /groups with an organizer) counts too; another address is not held back.
  assert.equal((await api('POST', '/groups', { name: 'Ancienne route', organizer: 'Org' }, {}, from('203.0.113.7'))).status, 429);
  assert.equal((await make('198.51.100.9', 1)).status, 200);
});

test('choosing a language without Potluck (no account, or no Potluck tables): the cookie only, nothing fails', async () => {
  const r = await api('PUT', '/lang', { lang: 'ht' }, {}, { cookie: 'lang=ht; pl_session=whatever' });
  assert.deepEqual([r.status, r.body], [200, { ok: true, saved: false }]);
  assert.equal((await api('GET', '/nowhere', null, {}, { cookie: 'lang=ht' })).body.code, 'request.notFound');
});
