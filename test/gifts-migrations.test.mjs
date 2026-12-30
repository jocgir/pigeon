// Pigeon and Pochette migrate the same database, each with its own tracking table: in either order, and on a database
// that already has exchanges and wishes. On real local D1 databases. Run: npm test
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);
const ROOT = join(import.meta.dirname, '..');
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-migrations-'));
after(() => rmSync(DIR, { recursive: true, force: true }));

/** A place to migrate from: some migrations, their tracking table, and the database's id (the same for both apps). */
function app(name, files) {
  const at = join(DIR, name);
  mkdirSync(join(at, 'migrations'), { recursive: true });
  for (const [from, to] of files) cpSync(from, join(at, 'migrations', to));
  const table = name.startsWith('pochette') ? 'pochette_migrations' : 'pigeon_migrations';
  writeFileSync(
    join(at, 'wrangler.toml'),
    `name = "t"\ncompatibility_date = "2026-11-01"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "t"\ndatabase_id = "t"\nmigrations_dir = "migrations"\nmigrations_table = "${table}"\n`,
  );
  return at;
}
const mine = readdirSync(join(ROOT, 'migrations')).map(f => [join(ROOT, 'migrations', f), f]);
const pigeon = app('pigeon', mine),
  before = app(
    'pigeon-before',
    mine.filter(([, f]) => f < '0006'),
  ),
  pochette = app('pochette', [
    [join(ROOT, 'test/fixtures/pochette.sql'), '0001_initial.sql'],
    [join(ROOT, 'test/fixtures/pochette-0002.sql'), '0002_ask_release.sql'],
  ]);
const d1 = async (cwd, db, ...args) =>
  (await run(join(ROOT, 'node_modules/.bin/wrangler'), ['d1', ...args, '--local', '--persist-to', join(DIR, db)], { cwd })).stdout;
const migrate = (cwd, db) => d1(cwd, db, 'migrations', 'apply', 'DB');
const sql = async (db, command) => JSON.parse(await d1(pigeon, db, 'execute', 'DB', '--json', '--command', command)).at(-1).results;
const schema = async db =>
  (
    await sql(
      db,
      "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE '%_migrations' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
  ).map(x => ({ ...x }));

test('the migrations of the two apps work in both orders, and give the same tables', { timeout: 120000 }, async () => {
  await Promise.all([migrate(pigeon, 'a').then(() => migrate(pochette, 'a')), migrate(pochette, 'b').then(() => migrate(pigeon, 'b'))]);
  const [a, b] = await Promise.all([schema('a'), schema('b')]);
  assert.deepEqual(a, b);
  for (const t of ['wishes', 'gift_ideas', 'wishes_gift'])
    assert.ok(
      a.some(x => x.name === t),
      t,
    );
});

test('existing exchanges and wishes are left as they were', { timeout: 120000 }, async () => {
  await migrate(before, 'c');
  await sql(
    'c',
    `INSERT INTO groups (id,admin,join_code,name,opts,created) VALUES ('g','a','j','Noël','{}','2025-01-01');
    INSERT INTO people (id,group_id,name,token,pos) VALUES ('p1','g','Ana','t1',0), ('p2','g','Bob','t2',1);
    INSERT INTO draws (group_id,edition,giver,receiver) VALUES ('g',1,'p1','p2'), ('g',1,'p2','p1');
    INSERT INTO wishes (id,person,title,links,image,price,note,pos,reserved_by,created) VALUES
      ('w1','p1','Un livre','[{"url":"https://exemple.test/"}]',NULL,'20 $','Poche',0,'p2','2025-01-01'),
      ('w2','p1','Un livre','[]',NULL,NULL,NULL,1,NULL,'2025-01-02'), ('w3','p2','Des bas','[]',NULL,NULL,NULL,0,'p1','2025-01-01');`,
  );
  const all = async () => {
    const out = {};
    for (const t of ['groups', 'people', 'draws', 'wishes']) out[t] = await sql('c', `SELECT * FROM ${t} ORDER BY rowid`);
    return out;
  };
  const was = await all();
  await migrate(pochette, 'c');
  await migrate(pigeon, 'c');
  const is = await all();
  assert.ok(is.wishes.every(w => w.gift_idea_id === null));
  assert.deepEqual({ ...is, wishes: is.wishes.map(({ gift_idea_id, ...w }) => w) }, was);
  // An idea once per participant, for as many participants as one likes.
  await sql('c', "INSERT INTO wishes (id,person,title,pos,created,gift_idea_id) VALUES ('w4','p1','x',2,'','i'), ('w5','p2','x',2,'','i')");
  await assert.rejects(sql('c', "INSERT INTO wishes (id,person,title,pos,created,gift_idea_id) VALUES ('w6','p1','x',3,'','i')"));
});
