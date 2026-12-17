// One login with Potluck: Pigeon reads Potluck's session in its database (binding PL).
// A throwaway local database for each; Potluck's tables are reduced to what Pigeon reads.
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
const sql = (db, command) => execFileSync('npx', ['wrangler', 'd1', 'execute', db, '--local', '--persist-to', DIR, '--command', command], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const recent = new Date().toISOString(), old = new Date(Date.now() - 200 * 86400000).toISOString();

before(async () => {
  execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local', '--persist-to', DIR], { stdio: 'pipe' });
  sql('PL', `CREATE TABLE accounts (id TEXT PRIMARY KEY, email TEXT UNIQUE, created TEXT NOT NULL);
    CREATE TABLE sessions (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, created TEXT NOT NULL, seen TEXT NOT NULL, agent TEXT);
    CREATE TABLE members (id TEXT PRIMARY KEY, group_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT, account_id TEXT, is_admin INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
    INSERT INTO accounts VALUES ('acc-jules','jules@exemple.test','${recent}'), ('acc-fan','fan@exemple.test','${recent}'), ('acc-kid',NULL,'${recent}');
    INSERT INTO sessions VALUES ('${hash('jeton-jules')}','acc-jules','${recent}','${recent}',NULL), ('${hash('jeton-fan')}','acc-fan','${recent}','${recent}',NULL),
      ('${hash('jeton-kid')}','acc-kid','${recent}','${recent}',NULL), ('${hash('jeton-vieux')}','acc-fan','${old}','${old}',NULL);
    INSERT INTO members VALUES ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1),
      ('m-kid','PG','Luc',NULL,'acc-kid',0,1), ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1);`);
  server = spawn('npx', ['wrangler', 'pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', String(PORT), '--persist-to', DIR,
    '--show-interactive-dev-session=false'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 120; i++) {
    try { if ((await fetch(BASE + '/')).ok) return; } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try { process.kill(-server.pid); } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const get = async (path, headers = {}) => { const r = await fetch(BASE + '/api' + path, { headers }); return { status: r.status, body: await r.json() }; };
const session = async cookie => (await get('/session', cookie ? { cookie } : {})).body;
const G = {};

test('setting up: an exchange of the Potluck group, its people linked to members', async () => {
  const r = await fetch(BASE + '/api/groups', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'Noël', organizer: 'Organisateur', plays: false, people: ['Fanny', 'Luc', 'Sam'] }) });
  const c = await r.json();
  G.id = c.id; G.admin = c.admin;
  const ppl = (await get('/admin', { 'x-admin': G.admin })).body.people;
  const id = n => ppl.find(p => p.name === n).id;
  sql('DB', `UPDATE groups SET pl_group='PG' WHERE id='${G.id}'; UPDATE people SET member_id='m-fan' WHERE id='${id('Fanny')}'; UPDATE people SET member_id='m-kid' WHERE id='${id('Luc')}';`);
});

test('nobody logged in: Pigeon says where to log in', async () => {
  assert.deepEqual(await session(), { enabled: true, login: 'https://potluck.descaps.ca', email: null, exchanges: [] });
  assert.equal((await session('pl_session=inconnu')).email, null);
  assert.equal((await session('pl_session=jeton-vieux')).email, null); // session de plus de 180 jours
});

test('a participant finds their exchange without an invitation, and the link they never opened stops working', async () => {
  const s = await session('autre=1; pl_session=jeton-fan');
  assert.equal(s.email, 'fan@exemple.test');
  assert.equal(s.exchanges.length, 1);
  const e = s.exchanges[0];
  assert.equal(e.id, G.id); assert.equal(e.name, 'Noël'); assert.ok(e.me); assert.ok(!e.admin);
  const me = await get('/me', { 'x-me': e.me });
  assert.equal(me.body.me.name, 'Fanny');
  assert.equal((await session('pl_session=jeton-fan')).exchanges[0].me, e.me); // the same, every time
  const flora = (await get('/admin', { 'x-admin': G.admin })).body.people.find(p => p.name === 'Fanny');
  assert.equal(flora.invite, null);
});

test('a member logged in by a personal link (no email) is found too; a stale cookie first does not matter', async () => {
  const s = await session('pl_session=jeton-vieux; pl_session=jeton-kid');
  assert.equal(s.exchanges[0].id, G.id);
  assert.equal((await get('/me', { 'x-me': s.exchanges[0].me })).body.me.name, 'Luc');
});

test("a manager of the Potluck group manages its exchanges, without taking part; another group's exchanges stay hidden", async () => {
  const s = await session('pl_session=jeton-jules');
  assert.deepEqual(s.exchanges.map(e => [e.id, e.admin, e.me]), [[G.id, G.admin, undefined]]);
  const other = await fetch(BASE + '/api/groups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Bureau', organizer: 'X', people: ['Y'] }) });
  const o = await other.json();
  sql('DB', `UPDATE groups SET pl_group='ENCORE-UN-AUTRE' WHERE id='${o.id}'`);
  assert.equal((await session('pl_session=jeton-jules')).exchanges.length, 1);
  assert.equal((await session('pl_session=jeton-fan')).exchanges.length, 1);
});
