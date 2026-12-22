// Declared draw (a draw made elsewhere, « pige manuelle »): the draw was made elsewhere (Pikkado…) and each person says whom they drew.
// Same setup as api.test.mjs: a throwaway local database and the app run by wrangler. Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PORT = 8991 + Math.floor(Math.random() * 100);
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

async function api(method, path, body, auth = {}) {
  const headers = { 'content-type': 'application/json' };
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

// Ana organizes and plays. The draw made elsewhere: Ana→Ben→Cam→Dom→Eve→Ana, and Fay→Gus→Fay.
const G = {},
  ID = {};
const NAMES = ['Ben', 'Cam', 'Dom', 'Eve', 'Fay', 'Gus'];
const admin = () => ok('GET', '/admin', null, G.admin);
const me = n => ok('GET', '/me', null, G[n]);
const declare = (from, to) => api('PUT', '/me/draw', { receiver: ID[to] }, G[from]);

test('setting up: the organizer says the draw was made elsewhere', async () => {
  const d = await ok('POST', '/exchanges', { name: 'Pige Pikkado', organizer: 'Ana', people: NAMES });
  G.admin = { admin: d.admin };
  G.Ana = { me: d.me };
  const v = await admin();
  for (const p of v.people) {
    ID[p.name] = p.id;
    if (p.invite) G[p.name] = { me: (await ok('POST', '/claim', { invite: p.invite })).token };
  }
  const m = await ok('PATCH', '/admin', { opts: { manualDraw: true } }, G.admin);
  assert.equal(m.group.opts.manualDraw, true);
  assert.equal(m.group.declared, 0);
  assert.ok(m.people.every(p => p.declared === false));
  assert.equal((await api('POST', '/admin/draw', null, G.admin)).status, 409, 'Pigeon does not draw');
});

test('each person declares once, and sees their person right away', async () => {
  assert.equal((await declare('Ana', 'Ben')).status, 200);
  const a = await me('Ana');
  assert.equal(a.recipient.name, 'Ben');
  assert.equal(a.group.drawn, false, 'not complete yet');
  assert.equal(a.group.declared, 1);
  assert.equal((await declare('Ana', 'Cam')).status, 409, 'no changing afterwards');
  assert.equal((await me('Ana')).recipient.name, 'Ben');
});

test('nobody can declare themselves, an unknown person, or someone already declared', async () => {
  assert.equal((await declare('Ben', 'Ben')).status, 400);
  assert.equal((await api('PUT', '/me/draw', { receiver: 'nope' }, G.Ben)).status, 404);
  const r = await declare('Cam', 'Ben');
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'draw.receiverTaken');
  assert.match(r.body.error, /Ben/);
  assert.equal((await me('Cam')).recipient, null, 'the refused declaration is not kept');
});

test('the organizer sees who declared, never whom', async () => {
  const v = await admin();
  assert.equal(v.group.declared, 1);
  assert.equal(v.people.find(p => p.name === 'Ana').declared, true);
  assert.equal(v.people.find(p => p.name === 'Ben').declared, false);
  assert.ok(!JSON.stringify(v).includes('receiver') && !JSON.stringify(v).includes('recipient'));
});

test('messages work as soon as both sides are known', async () => {
  await ok('POST', '/me/messages', { to: 'recipient', body: 'Ta pointure ?' }, G.Ana);
  assert.deepEqual(
    (await me('Ben')).fromSanta.map(m => m.body),
    ['Ta pointure ?'],
  );
});

test('the organizer can clear a mistaken declaration', async () => {
  assert.equal((await declare('Cam', 'Eve')).status, 200, 'Cam picks the wrong person');
  const v = await ok('POST', `/admin/people/${ID.Cam}/undeclare`, null, G.admin);
  assert.equal(v.people.find(p => p.name === 'Cam').declared, false);
  assert.equal((await me('Cam')).recipient, null);
  assert.equal((await declare('Cam', 'Dom')).status, 200);
});

test("Maude's case: someone leaves, and whoever drew them takes the person they had drawn", async () => {
  for (const [a, b] of [
    ['Ben', 'Cam'],
    ['Dom', 'Eve'],
    ['Eve', 'Ana'],
    ['Fay', 'Gus'],
  ])
    assert.equal((await declare(a, b)).status, 200);
  // Dom (drawn by Cam, who drew Eve) leaves the exchange before Gus answers.
  const v = await ok('PATCH', `/admin/people/${ID.Dom}`, { active: false }, G.admin);
  assert.match(v.note, /now gives to/); // the notes are in the request's language: English by default
  const cam = await me('Cam');
  assert.equal(cam.recipient.name, 'Eve');
  assert.equal(cam.me.changed, true, 'Cam is told');
  assert.equal(v.group.drawn, false, 'Gus has not answered yet');
  assert.equal(v.group.declared, 5);
});

test('the draw is complete when everyone has declared: each gives once and receives once', async () => {
  assert.equal((await declare('Gus', 'Fay')).status, 200);
  const v = await admin();
  assert.equal(v.group.drawn, true);
  const given = {};
  for (const n of ['Ana', 'Ben', 'Cam', 'Eve', 'Fay', 'Gus']) given[n] = (await me(n)).recipient.name;
  assert.deepEqual(Object.values(given).sort(), Object.keys(given).sort(), 'everyone is received exactly once');
  assert.equal((await declare('Gus', 'Ana')).status, 409);
});

test('someone who leaves after the draw is complete: if they drew each other, the other must answer again', async () => {
  const v = await ok('DELETE', `/admin/people/${ID.Fay}`, null, G.admin);
  assert.match(v.note, /nobody left to give to/);
  // Fay and Gus drew each other: Gus has nobody left to give to, and must answer again.
  assert.equal(v.group.drawn, false);
  assert.equal((await me('Gus')).recipient, null);
});

test('switching back to a draw by Pigeon clears the answers; a new edition is drawn by Pigeon', async () => {
  assert.equal((await api('PATCH', '/admin', { opts: { manualDraw: false } }, G.admin)).status, 200);
  assert.equal((await admin()).group.declared, 0);
  assert.equal((await me('Ana')).recipient, null);
  const d = await ok('POST', '/admin/draw', null, G.admin);
  assert.equal(d.group.drawn, true);
  assert.equal((await api('PATCH', '/admin', { opts: { manualDraw: true } }, G.admin)).status, 409, 'not while a draw is made');
  const e = await ok('POST', '/admin/edition', null, G.admin);
  assert.equal(e.group.opts.manualDraw, false);
});
