// Accounts served by Pigeon itself (descaps-common's shared accounts, in Potluck's database, binding PL): signing up by
// code, passwords, resets, addresses, membership by confirmed address, signing out; and the personal and organizer
// links, which keep working without any account. Locally (DEV=1, no mail key) the codes come back in the answers.
// A throwaway local database for each; Potluck's is created from its real schema (descaps-common's schema.sql).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { request } from 'node:http';

const PORT = 9291 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-accounts-'));
let server;
const sql = command =>
  execFileSync('npx', ['wrangler', 'd1', 'execute', 'PL', '--local', '--persist-to', DIR, '--command', command], { stdio: 'pipe' });
const rows = q =>
  JSON.parse(
    execFileSync('npx', ['wrangler', 'd1', 'execute', 'PL', '--local', '--persist-to', DIR, '--json', '--command', q], {
      stdio: 'pipe',
    }).toString(),
  )[0].results;
const hash = t => createHash('sha256').update(t).digest('hex');

before(async () => {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', DIR], { stdio: 'pipe' });
  execFileSync(
    'npx',
    ['wrangler', 'd1', 'execute', 'PL', '--local', '--persist-to', DIR, '--file', 'node_modules/descaps-common/schema.sql'],
    { stdio: 'pipe' },
  );
  const C = `'${new Date().toISOString()}'`;
  // A group whose members are known by their email (the managers wrote it), and an old account made by a personal link.
  sql(`INSERT INTO groups (id,name,created,created_by) VALUES ('FAM','Famille',${C},NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-ana','FAM','Ana','ana.travail@exemple.test',NULL,0,1,0,${C}), ('m-old','FAM','Vieux',NULL,'acc-old',0,1,0,${C});
    INSERT INTO accounts (id,email,created) VALUES ('acc-old',NULL,${C});
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ('${hash('jeton-old')}','acc-old',${C},${C},NULL);`);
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
      '--binding',
      'DEV=1',
      '--binding',
      'COOKIE_DOMAIN=descaps.ca',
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

/** A call the way the page makes it (JSON); cookie: the browser's. Returns the status, the body and the session cookie set. */
async function call(method, path, body, cookie, headers = {}) {
  const r = await fetch(BASE + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...headers },
    body: body && JSON.stringify(body),
  });
  const all = r.headers.getSetCookie().filter(c => c.startsWith('pl_session=')),
    set = all[0];
  return { status: r.status, body: await r.json(), set, all, cookie: set?.split(';')[0] };
}
/** The same call as if made to pigeon.descaps.ca (fetch cannot set Host): the shared domain's cookie rules apply. */
function onDomain(method, path, body, cookie) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : '';
    const req = request(
      BASE + '/api' + path,
      {
        method,
        headers: {
          host: 'pigeon.descaps.ca',
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(data),
          ...(cookie ? { cookie } : {}),
        },
      },
      res => {
        let text = '';
        res.on('data', c => {
          text += c;
        });
        res.on('end', () => {
          const all = (res.headers['set-cookie'] || []).filter(c => c.startsWith('pl_session='));
          resolve({ status: res.statusCode, body: JSON.parse(text), all, cookie: all[0]?.split(';')[0] });
        });
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}
const ok = async (...a) => {
  const r = await call(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r;
};
const session = async cookie => (await ok('GET', '/session', undefined, cookie)).body;
const A = {};

test('signing up by code: the code creates the account, its address confirmed, and signs in', async () => {
  const s = (await ok('POST', '/auth/start', { email: ' Ana@Exemple.test ' })).body;
  assert.equal(s.method, 'code');
  assert.equal(s.known, false);
  assert.match(s.devCode, /^\d{6}$/); // locally, no email: the page shows the code
  const wrong = await call('POST', '/auth/code', { email: 'ana@exemple.test', code: s.devCode === '000000' ? '111111' : '000000' });
  assert.deepEqual([wrong.status, wrong.body.code, wrong.cookie], [400, 'account.wrongCode', undefined]);
  const r = await ok('POST', '/auth/code', { email: ' Ana@Exemple.test ', code: s.devCode });
  assert.equal(r.body.created, true);
  assert.match(r.set, /HttpOnly; Secure; SameSite=Lax; Max-Age=\d+$/); // not on the shared domain here: no Domain
  A.ana = r.cookie;
  const me = await session(A.ana);
  assert.deepEqual([me.signedIn, me.email, me.needsEmail], [true, 'ana@exemple.test', false]);
  assert.deepEqual(rows('SELECT email FROM account_emails'), [{ email: 'ana@exemple.test' }]);
});

test('without a password, the account keeps signing in by code (a password is refused)', async () => {
  const s = (await ok('POST', '/auth/start', { email: 'ana@exemple.test' })).body;
  assert.deepEqual([s.method, s.known], ['code', true]);
  const r = await ok('POST', '/auth/code', { email: 'ana@exemple.test', code: s.devCode });
  assert.equal(r.body.created, false);
  assert.equal((await session(r.cookie)).email, 'ana@exemple.test');
  assert.equal(
    (await call('POST', '/auth/password', { email: 'ana@exemple.test', password: 'nimportequoi' })).body.code,
    'account.useCode',
  );
});

test('a new account may choose its password at the code step; then no code is offered any more', async () => {
  const s = (await ok('POST', '/auth/start', { email: 'bob@exemple.test' })).body;
  assert.equal(
    (await call('POST', '/auth/code', { email: 'bob@exemple.test', code: s.devCode, password: 'court' })).body.code,
    'account.passwordTooShort',
  );
  const r = await ok('POST', '/auth/code', { email: 'bob@exemple.test', code: s.devCode, password: 'pomme-girafe-bleue' });
  assert.equal(r.body.created, true);
  A.bob = r.cookie;
  // From now on: the password field, and no code is made nor sent.
  assert.deepEqual((await ok('POST', '/auth/start', { email: 'bob@exemple.test' })).body, { method: 'password' });
  assert.deepEqual(rows("SELECT COUNT(*) n FROM account_codes WHERE email='bob@exemple.test'"), [{ n: 0 }]);
  const wrong = await call('POST', '/auth/password', { email: 'bob@exemple.test', password: 'pas-le-bon' });
  assert.deepEqual([wrong.status, wrong.body.code, wrong.cookie], [400, 'account.wrongPassword', undefined]);
  const good = await ok('POST', '/auth/password', { email: 'bob@exemple.test', password: 'pomme-girafe-bleue' });
  assert.equal((await session(good.cookie)).email, 'bob@exemple.test');
  A.bob2 = good.cookie;
});

test('a forgotten password: the reset code only sets a new one, never signs in, and ends the sessions', async () => {
  // The same answer for an address without an account (nothing is sent).
  assert.deepEqual((await ok('POST', '/auth/reset', { email: 'personne@exemple.test' })).body, { ok: true });
  const r = (await ok('POST', '/auth/reset', { email: 'bob@exemple.test' })).body;
  assert.match(r.devCode, /^\d{6}$/);
  // A reset code is not a sign-in code.
  assert.equal((await call('POST', '/auth/code', { email: 'bob@exemple.test', code: r.devCode })).body.code, 'account.usePassword');
  const done = await ok('POST', '/auth/reset/finish', { email: 'bob@exemple.test', code: r.devCode, password: 'radis-hibou-orange' });
  assert.deepEqual([done.body, done.cookie], [{ ok: true }, undefined]); // nobody signed in
  assert.equal((await session(A.bob)).signedIn, false); // every session of the account ended
  assert.equal((await session(A.bob2)).signedIn, false);
  assert.equal(
    (await call('POST', '/auth/password', { email: 'bob@exemple.test', password: 'pomme-girafe-bleue' })).body.code,
    'account.wrongPassword',
  );
  A.bob = (await ok('POST', '/auth/password', { email: 'bob@exemple.test', password: 'radis-hibou-orange' })).cookie;
});

test('an added address counts only once confirmed: membership goes by confirmed addresses', async () => {
  assert.deepEqual((await session(A.ana)).groups, []); // signing in never makes anyone a member
  const add = (await ok('POST', '/account/emails', { email: 'ana.travail@exemple.test' }, A.ana)).body;
  assert.match(add.devCode, /^\d{6}$/);
  // Waiting for its code: not confirmed, no group yet.
  const v = (await ok('GET', '/account', undefined, A.ana)).body;
  assert.deepEqual(
    [v.emails, v.pending, v.password, v.needsEmail, v.app, v.images],
    [[{ email: 'ana@exemple.test', primary: true }], ['ana.travail@exemple.test'], false, false, 'pigeon', []],
  );
  assert.deepEqual((await session(A.ana)).groups, []);
  await ok('POST', '/account/emails/confirm', { email: 'ana.travail@exemple.test', code: add.devCode }, A.ana);
  assert.deepEqual(
    (await session(A.ana)).groups.map(g => [g.id, g.name, g.admin]),
    [['FAM', 'Famille', false]],
  );
  // An address belongs to one account.
  assert.equal((await call('POST', '/account/emails', { email: 'ana.travail@exemple.test' }, A.bob)).body.code, 'account.emailTaken');
  // Either address signs in; the primary one stays until another is made primary.
  assert.equal((await call('POST', '/account/emails/remove', { email: 'ana@exemple.test' }, A.ana)).body.code, 'account.primaryStays');
  await ok('POST', '/account/emails/primary', { email: 'ana.travail@exemple.test' }, A.ana);
  await ok('POST', '/account/emails/remove', { email: 'ana@exemple.test' }, A.ana);
  assert.deepEqual((await ok('GET', '/account', undefined, A.ana)).body.emails, [{ email: 'ana.travail@exemple.test', primary: true }]);
  assert.equal((await session(A.ana)).email, 'ana.travail@exemple.test');
  // The removed address is free again: it no longer signs in to Ana's account.
  assert.equal((await ok('POST', '/auth/start', { email: 'ana@exemple.test' })).body.known, false);
});

test('setting a password from the account page: the next sign-in asks for it, no code', async () => {
  assert.equal((await call('PUT', '/account/password', { password: 'tulipe-castor-ana' })).status, 401);
  await ok('PUT', '/account/password', { password: 'tulipe-castor-ana' }, A.ana);
  assert.equal((await ok('GET', '/account', undefined, A.ana)).body.password, true); // this session stays
  assert.deepEqual((await ok('POST', '/auth/start', { email: 'ana.travail@exemple.test' })).body, { method: 'password' });
  // Changing it asks for the current one.
  assert.equal(
    (await call('PUT', '/account/password', { current: 'faux-faux-faux', password: 'lanterne-koala-ana' }, A.ana)).body.code,
    'account.wrongPassword',
  );
  await ok('PUT', '/account/password', { current: 'tulipe-castor-ana', password: 'lanterne-koala-ana' }, A.ana);
});

test("« My account » is descaps-common's handler; an account image shows in Pigeon (session, group, its exchanges)", async () => {
  // A session is needed, except for an image; a path it does not own is a 404.
  const none = await call('GET', '/account');
  assert.deepEqual([none.status, none.body.code], [401, 'account.signInRequired']);
  assert.equal((await call('POST', '/account/nothing-here', {}, A.ana)).status, 404);
  const v = (await ok('GET', '/account', undefined, A.ana)).body;
  assert.deepEqual([v.app, v.password, v.passwordMin, v.images, v.used], ['pigeon', true, 12, [], null]);
  // A WebP of about 40 KB (the page makes them about 20 KB): larger than the API's usual body limit, accepted here.
  const bytes = Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.alloc(40000, 7)]);
  const data = 'data:image/webp;base64,' + bytes.toString('base64');
  assert.equal((await call('POST', '/account/images', { data: 'data:image/webp;base64,AAAA' }, A.ana)).body.code, 'account.imageType');
  const added = (await ok('POST', '/account/images', { data }, A.ana)).body;
  assert.equal(added.images.length, 1);
  const url = added.images[0].url;
  assert.equal(url, '/api/account/images/' + added.used);
  // The image needs no session, and is cached for good (its id is its version).
  const img = await fetch(BASE + url);
  assert.deepEqual(
    [img.status, img.headers.get('content-type'), img.headers.get('cache-control')],
    [200, 'image/webp', 'private, max-age=31536000, immutable'],
  );
  assert.equal(Buffer.from(await img.arrayBuffer()).length, bytes.length);
  // The account menu shows it, and so does the group Ana belongs to (by her confirmed address), for her member.
  assert.equal((await session(A.ana)).image, url);
  const g = (await ok('GET', '/groups/FAM', undefined, A.ana)).body;
  assert.deepEqual(
    g.members.filter(m => m.image).map(m => [m.id, m.image]),
    [['m-ana', url]],
  );
  // « Sign out of all my devices » ends every session of the account.
  const other = (await ok('POST', '/auth/password', { email: 'ana.travail@exemple.test', password: 'lanterne-koala-ana' })).cookie;
  const out = await ok('POST', '/account/signout-everywhere', undefined, other);
  assert.match(out.set, /^pl_session=; .*Max-Age=0/);
  assert.equal((await session(A.ana)).signedIn, false);
  A.ana = (await ok('POST', '/auth/password', { email: 'ana.travail@exemple.test', password: 'lanterne-koala-ana' })).cookie;
});

test('an old account made by a personal link is asked for an address; once confirmed, its member gets it', async () => {
  const OLD = 'pl_session=jeton-old';
  const s = await session(OLD);
  assert.deepEqual([s.signedIn, s.email, s.needsEmail, s.groups.map(g => g.id)], [true, null, true, ['FAM']]);
  // Creating a group needs a confirmed address: the shared refusal, in the request's language.
  const g = await call('POST', '/groups', { name: 'Amis', memberName: 'Vieux' }, OLD + '; lang=fr');
  assert.deepEqual(
    [g.status, g.body.code, g.body.error],
    [403, 'account.confirmedEmailRequired', "Il faut d'abord confirmer une adresse courriel sur votre compte"],
  );
  const add = (await ok('POST', '/account/emails', { email: 'vieux@exemple.test' }, OLD)).body;
  await ok('POST', '/account/emails/confirm', { email: 'vieux@exemple.test', code: add.devCode }, OLD);
  const after = await session(OLD);
  assert.deepEqual([after.email, after.needsEmail, after.groups.map(g => g.id)], ['vieux@exemple.test', false, ['FAM']]);
  assert.deepEqual(rows("SELECT email FROM members WHERE id='m-old'"), [{ email: 'vieux@exemple.test' }]);
  assert.equal((await call('POST', '/groups', { name: 'Amis', memberName: 'Vieux' }, OLD)).status, 200);
});

test('signing out ends this session only, and removes the cookie', async () => {
  const other = (await ok('POST', '/auth/password', { email: 'bob@exemple.test', password: 'radis-hibou-orange' })).cookie;
  const r = await ok('POST', '/auth/signout', undefined, A.bob);
  assert.match(r.set, /^pl_session=; .*Max-Age=0/);
  assert.equal((await session(A.bob)).signedIn, false);
  assert.equal((await session(other)).email, 'bob@exemple.test');
});

test('signing out on descaps.ca clears the cookie for the whole domain and for the host, and the session row; another account then signs in (by the sign-in paths of before)', async () => {
  const s = await onDomain('POST', '/account/signin', { email: 'bob@exemple.test', password: 'radis-hibou-orange' });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  assert.match(s.all[0], /; Domain=descaps\.ca$/); // signed in for every app of the domain
  const before = rows('SELECT COUNT(*) n FROM sessions').at(0).n;
  const r = await onDomain('POST', '/account/signout', undefined, s.cookie);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { ok: true });
  assert.equal(r.all.length, 2);
  const domain = r.all.find(c => /; Domain=descaps\.ca/.test(c)),
    local = r.all.find(c => !/Domain=/.test(c));
  assert.match(domain, /^pl_session=; .*Max-Age=0; Domain=descaps\.ca$/);
  assert.match(local, /^pl_session=; .*Max-Age=0$/);
  assert.equal(rows('SELECT COUNT(*) n FROM sessions').at(0).n, before - 1);
  assert.deepEqual(rows(`SELECT COUNT(*) n FROM sessions WHERE hash='${hash(s.cookie.slice('pl_session='.length))}'`), [{ n: 0 }]);
  assert.equal((await session(s.cookie)).signedIn, false);
  // Another account signs in on the same browser right after.
  const ana = await onDomain('POST', '/account/signin', { email: 'ana.travail@exemple.test', password: 'lanterne-koala-ana' });
  assert.equal(ana.status, 200, JSON.stringify(ana.body));
  assert.equal((await session(ana.cookie)).email, 'ana.travail@exemple.test');
});

test('the organizer, participant and invite links work without any account (and with a stale session cookie)', async () => {
  for (const cookie of [undefined, 'pl_session=inconnu']) {
    const c = (await ok('POST', '/exchanges', { name: 'Sans compte', organizer: 'Orga', people: ['Zoé', 'Yann', 'Xavier'] }, cookie)).body;
    const admin = { 'x-admin': c.admin };
    const v = (await ok('GET', '/admin', undefined, cookie, admin)).body;
    assert.deepEqual(
      v.people.map(p => p.name),
      ['Orga', 'Zoé', 'Yann', 'Xavier'],
    );
    // An invitation opens once and gives a personal link.
    const zoe = (await ok('POST', '/claim', { invite: v.people.find(p => p.name === 'Zoé').invite }, cookie)).body.token;
    assert.equal((await ok('GET', '/me', undefined, cookie, { 'x-me': zoe })).body.me.name, 'Zoé');
    await ok('POST', '/me/wishes', { title: 'Un livre' }, cookie, { 'x-me': zoe });
    // The join link lets a newcomer in.
    const w = (await ok('POST', '/join/' + v.group.join_code, { name: 'Walter' }, cookie)).body.token;
    assert.equal((await ok('GET', '/me', undefined, cookie, { 'x-me': w })).body.me.name, 'Walter');
    // The organizer link draws.
    await ok('POST', '/admin/draw', undefined, cookie, admin);
    assert.ok((await ok('GET', '/me', undefined, cookie, { 'x-me': c.me })).body.recipient);
    // And the session says nobody is signed in: links need no account.
    assert.equal((await session(cookie)).signedIn, false);
  }
});

test('passkeys: the app’s router lets their routes through, signing in without a session and adding only with one', async () => {
  // Passkeys work on localhost, not on an IP address.
  const post = (path, body = {}) =>
    fetch(BASE.replace('127.0.0.1', 'localhost') + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const start = await post('auth/passkey-start');
  assert.equal(start.status, 200);
  const asked = await start.json();
  assert.deepEqual([asked.rpId, asked.allowCredentials, asked.userVerification], ['localhost', [], 'required']);
  assert.equal((await post('auth/passkey', { response: {} })).status, 400);
  assert.equal((await post('account/passkeys/options')).status, 401);
});
