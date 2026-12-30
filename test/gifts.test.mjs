// « Pick from my list »: ideas of Pochette shown in an exchange, with their one reservation shared by every exchange and
// by Pochette. On a real local database with the tables of both apps; Pochette itself runs beside Pigeon, on the same
// database, when its repository is here too (../pochette, or POCHETTE_DIR). Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const PORT = 9591 + Math.floor(Math.random() * 100);
const [PIGEON, POCHETTE] = [PORT, PORT + 100].map(p => `http://127.0.0.1:${p}/api`);
const ROOT = join(import.meta.dirname, '..'),
  BIN = join(ROOT, 'node_modules/.bin/wrangler');
const OTHER = process.env.POCHETTE_DIR || join(ROOT, '../pochette');
const both = existsSync(join(OTHER, 'node_modules'));
const DIR = mkdtempSync(join(tmpdir(), 'pigeon-gifts-'));
const servers = [];
let pigeon;
const wrangler = (...args) => execFileSync(BIN, ['d1', ...args, '--local', '--persist-to', join(DIR, 'db')], { stdio: 'pipe', cwd: ROOT });
const sql = (q, db = 'DB') => JSON.parse(wrangler('execute', db, '--json', '--command', q).toString()).at(-1).results;
const hash = t => createHash('sha256').update(t).digest('hex');
const C = `'${new Date().toISOString()}'`;

// Paul and Ana are Théo's responsible parents; Lise and Marc are relatives; Rose is in another group, with Paul.
const PEOPLE = ['paul', 'ana', 'theo', 'lise', 'marc', 'rose'];

function serve(cwd, port, ...more) {
  const args = ['pages', 'dev', 'public', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', join(DIR, 'db')];
  for (const b of ['DEV=1', 'OFFLINE=1', 'ACCOUNTS_SECRET=test-secret', ...more]) args.push('--binding', b);
  servers.push(spawn(BIN, [...args, '--show-interactive-dev-session=false'], { cwd, stdio: 'ignore', detached: true }));
  return servers.at(-1);
}
async function up(base) {
  for (let i = 0; i < 160; i++) {
    try {
      if ((await fetch(base.replace('/api', '/'))).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start: ' + base);
}
before(async () => {
  wrangler('migrations', 'apply', 'DB');
  for (const f of ['pochette', 'pochette-0002']) wrangler('execute', 'DB', '--file', `test/fixtures/${f}.sql`);
  wrangler('execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  const member = (id, group, who) => `('${id}','${group}','${id.slice(2)}','${who}@exemple.test',NULL,0,1,0,${C})`;
  sql(
    `INSERT INTO groups (id,name,created,created_by) VALUES ('G','Tremblay',${C},'acc-paul'), ('B','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ${PEOPLE.map(p => `('acc-${p}','${p}@exemple.test',${C})`).join()};
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${PEOPLE.map(p => `('${p}@exemple.test','acc-${p}',${C})`).join()};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${PEOPLE.map(p => `('${hash('s-' + p)}','acc-${p}',${C},${C},NULL)`).join()};
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ${PEOPLE.slice(0, 5)
        .map(p => member('m-' + p, 'G', p))
        .join()}, ${member('b-paul', 'B', 'paul')}, ${member('b-rose', 'B', 'rose')};
    INSERT INTO partners (member_id,partner_id) VALUES ('m-paul','m-ana'), ('m-ana','m-paul');
    INSERT INTO guardians (child_id,parent_id) VALUES ('m-theo','m-paul'), ('m-theo','m-ana');`,
    'PL',
  );
  pigeon = serve(ROOT, PORT, 'POCHETTE_URL=https://pochette.exemple.test');
  await up(PIGEON); // one after the other: both look for a free debugging port
  if (both) {
    // Pochette as it is, with the ids of Pigeon's configuration: the same local databases.
    const at = join(DIR, 'pochette');
    mkdirSync(at);
    for (const f of ['functions', 'server', 'shared', 'locales', 'public', 'node_modules', 'package.json', 'tsconfig.json'])
      symlinkSync(join(OTHER, f), join(at, f));
    const ids = [...readFileSync(join(ROOT, 'wrangler.toml'), 'utf8').matchAll(/^database_id = "([^"]+)"/gm)].map(m => m[1]);
    writeFileSync(
      join(at, 'wrangler.toml'),
      `name = "pochette"\ncompatibility_date = "2026-11-01"\npages_build_output_dir = "public"\n${['DB', 'PL'].map((b, i) => `[[d1_databases]]\nbinding = "${b}"\ndatabase_name = "${b}"\ndatabase_id = "${ids[i]}"\n`).join('')}`,
    );
    serve(at, PORT + 100);
    await up(POCHETTE);
  }
});
after(() => {
  for (const s of servers)
    try {
      process.kill(-s.pid);
    } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

/** who: { me, admin (tokens), as (a session) }. The raw answer: status, headers, body. */
async function call(base, method, path, body, who = {}) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr' };
  if (who.me) headers['x-me'] = who.me;
  if (who.admin) headers['x-admin'] = who.admin;
  if (who.as) headers.cookie = `pl_session=s-${who.as}`;
  if (who.ip) headers['cf-connecting-ip'] = who.ip;
  const r = await fetch(base + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await r.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, headers: Object.fromEntries(r.headers), text, body: json };
}
const api = (...a) => call(PIGEON, ...a);
const ok = async (...a) => {
  const r = await api(...a);
  assert.equal(r.status, 200, `${a[0]} ${a[1]}: ${r.text}`);
  return r.body;
};
const no = async (status, code, ...a) => {
  const r = await api(...a);
  assert.deepEqual([r.status, r.body?.code], [status, code], `${a[0]} ${a[1]}: ${r.text}`);
};
const view = who => ok('GET', '/me', null, who);
let serial = 0;
/** A list of Pochette with ideas, written as Pochette does. Shared with the group G. */
function makeList(owner, titles, { child = 0, people = [], hide = 0 } = {}) {
  const id = `list-${String(++serial).padStart(4, '0')}`,
    ideas = titles.map((t, i) => `${id}-idea-${i}`);
  sql(
    `INSERT INTO gift_lists (id,owner,name,child,hide,created) VALUES ('${id}','acc-${owner}','Liste',${child},${hide},${C});
    INSERT INTO gift_shares (list_id,kind,target,group_id) VALUES ('${id}','group','G','G');
    ${people.map(p => `INSERT INTO gift_list_people (list_id,member_id) VALUES ('${id}','${p}');`).join('')}
    INSERT INTO gift_ideas (id,list_id,title,links,price,note,pos,photo,created) VALUES ${titles.map((t, i) => `('${ideas[i]}','${id}','${t}','["https://boutique.test/${i}"]','20 $','Bleu',${i},${i ? 0 : 1},${C})`).join()};
    INSERT INTO gift_photos (idea_id,kind,type,data) VALUES ('${ideas[0]}','idea','image/png',x'89504e47');`,
  );
  return { id, ideas };
}
/** An exchange; members: name → member of the group, for an exchange of a group (its accounts open it). */
async function exchange(name, people, group, members = {}) {
  // Ten an hour from one address: each exchange of these tests comes from its own.
  const c = await ok('POST', '/exchanges', { name, organizer: people[0], people: people.slice(1) }, { ip: `10.0.0.${++serial}` });
  const rows = (await ok('GET', '/admin', null, { admin: c.admin })).people;
  const x = { id: c.id, admin: c.admin, p: {} };
  for (const r of rows) {
    const me = r.token ?? (await ok('POST', '/claim', { invite: r.invite })).token;
    x.p[r.name] = { id: r.id, me };
  }
  if (group)
    sql(
      `UPDATE groups SET pl_group='${group}' WHERE id='${c.id}'; INSERT INTO people_members (person_id,member_id,name) VALUES ${Object.entries(
        members,
      )
        .map(([n, m]) => `('${x.p[n].id}','${m}','${n}')`)
        .join()}`,
    );
  return x;
}
const who = (x, name, as) => ({ me: x.p[name].me, as });
const pick = (x, name, as, ids, target = name) => ok('PUT', '/me/gifts/' + x.p[target].id, { ids }, who(x, name, as));
/** The wishes someone sees in another's list. */
const seen = async (x, viewer, as, owner) => (await view(who(x, viewer, as))).lists.find(l => l.id === x.p[owner].id).wishes;
const wishOf = async (x, viewer, as, owner, title) => (await seen(x, viewer, as, owner)).find(w => w.title === title);
const reserve = (w, x, name, as) => api('POST', `/wishes/${w.id}/reserve`, null, who(x, name, as));
/** Who has an idea. Free, it must have nothing left of a request. */
const holder = idea => {
  const { asked_at, refused_at, ...h } = sql(
    `SELECT holder_kind kind, holder_id id, exchange, asked_at, refused_at FROM gift_ideas WHERE id='${idea}'`,
  )[0];
  if (!h.id) assert.deepEqual([asked_at, refused_at], [null, null], 'the request goes with the reservation');
  return h;
};
const ago = days => new Date(Date.now() - days * 864e5).toISOString();
/** Every idea taken is asked for, `days` ago. */
const askAll = (days = 1) => sql(`UPDATE gift_ideas SET asked_at='${ago(days)}', refused_at=NULL WHERE holder_id IS NOT NULL`);
const asked = async (x, name, as) => (await view(who(x, name, as))).gifts.asked.map(i => i.title);
const answer = (x, name, as, idea, free) => api('POST', `/me/held/${idea}/answer`, { free }, who(x, name, as));
const FREE = { kind: null, id: null, exchange: null };
const notices = (kind, id) =>
  sql(`SELECT what, title FROM gift_notices WHERE holder_kind='${kind}' AND holder_id='${id}' ORDER BY created`);

test('picking from my list: the others see the picked ideas only, live from Pochette', async () => {
  const { ideas } = makeList('paul', ['Un livre', 'Une lampe', 'Des bas']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Marc'], 'G', { Paul: 'm-paul', Lise: 'm-lise', Marc: 'm-marc' });
  const me = who(x, 'Paul', 'paul');
  const p = await ok('GET', '/me/gifts/' + x.p.Paul.id, null, me);
  const mine = p.lists.find(l => l.ideas.some(i => i.id === ideas[0]));
  assert.equal(mine.own, true);
  assert.ok(mine.ideas.every(i => !('taken' in i)));
  await ok('POST', '/me/wishes', { title: 'Écrit à la main' }, me);
  await pick(x, 'Paul', 'paul', [ideas[0], ideas[2]]);
  await pick(x, 'Paul', 'paul', [ideas[0], ideas[2]]); // the same again changes nothing
  const ws = await seen(x, 'Lise', 'lise', 'Paul');
  assert.deepEqual(
    ws.map(w => w.title),
    ['Écrit à la main', 'Un livre', 'Des bas'],
  );
  const { id, ...w } = ws[1];
  assert.deepEqual(w, {
    title: 'Un livre',
    links: [{ url: 'https://boutique.test/0' }],
    image: `/api/wishes/${id}/image?v=1`,
    price: '20 $',
    note: 'Bleu',
    gift: true,
    reserved: null,
  });
  const img = await fetch(PIGEON.replace('/api', '') + w.image);
  assert.deepEqual([img.status, img.headers.get('content-type')], [200, 'image/png']);
  // Changed in Pochette, changed here; received or deleted there, gone here.
  sql(
    `UPDATE gift_ideas SET title='Un roman' WHERE id='${ideas[0]}'; UPDATE gift_ideas SET received_on='2026-01-01' WHERE id='${ideas[2]}'`,
  );
  assert.deepEqual(
    (await seen(x, 'Lise', 'lise', 'Paul')).map(w => w.title),
    ['Écrit à la main', 'Un roman'],
  );
  assert.equal((await ok('GET', '/admin', null, { admin: x.admin })).people.find(p => p.name === 'Paul').wishes, 2);
  sql(`DELETE FROM gift_ideas WHERE id='${ideas[0]}'`);
  assert.equal((await view(me)).mine.length, 1);
  await no(404, 'wish.notFound', 'POST', `/wishes/${id}/reserve`, null, who(x, 'Lise', 'lise'));
  // The order is one, for both kinds.
  await no(404, 'wish.notFound', 'PUT', '/me/gifts/' + x.p.Paul.id, { ids: [ideas[0]] }, me);
});

test('only lists Pochette lets me change can be shown, for me or my child', async () => {
  const kid = makeList('paul', ['Un vélo'], { child: 1, people: ['m-theo'] }),
    hers = makeList('lise', ['Du thé']);
  const x = await exchange('Fête', ['Paul', 'Lise', 'Théo', 'Ana'], 'G', { Paul: 'm-paul', Lise: 'm-lise', Théo: 'm-theo', Ana: 'm-ana' });
  const ana = who(x, 'Ana', 'ana'),
    lise = who(x, 'Lise', 'lise'),
    forTheo = '/me/gifts/' + x.p.Théo.id;
  // The other parent fills the child's list; a relative cannot, even one the list is shared with.
  assert.deepEqual(
    (await view(ana)).gifts.children.map(c => c.name),
    ['Théo'],
  );
  assert.ok((await ok('GET', forTheo, null, ana)).lists.some(l => l.id === kid.id));
  await ok('PUT', forTheo, { ids: kid.ideas }, ana);
  assert.equal((await seen(x, 'Lise', 'lise', 'Théo'))[0].title, 'Un vélo');
  assert.deepEqual((await view(lise)).gifts.children, []);
  await no(404, 'person.notFound', 'GET', forTheo, null, lise);
  await no(404, 'person.notFound', 'PUT', forTheo, { ids: [] }, lise);
  await no(404, 'wish.notFound', 'PUT', '/me/gifts/' + x.p.Lise.id, { ids: kid.ideas }, lise);
  await no(404, 'wish.notFound', 'PUT', forTheo, { ids: hers.ideas }, ana);
  // The personal link alone, or with someone else's account, is not enough.
  await no(401, 'account.loginRequired', 'GET', '/me/gifts/' + x.p.Paul.id, null, who(x, 'Paul'));
  await no(401, 'account.loginRequired', 'PUT', '/me/gifts/' + x.p.Paul.id, { ids: [] }, who(x, 'Paul', 'lise'));
  // The picker's photos: whoever may change the list.
  for (const [as, status] of [
    ['ana', 200],
    ['lise', 404],
    [undefined, 404],
  ])
    assert.equal((await api('GET', '/gift-photos/' + kid.ideas[0], null, { as })).status, status);
});

test('one idea in two exchanges of different groups and in Pochette: taken at once from all, one gets it', async () => {
  const list = makeList('paul', ['Casque', 'Gants', 'Tuque', 'Foulard']);
  const a = await exchange('A', ['Paul', 'Lise', 'Théo'], 'G', { Paul: 'm-paul', Lise: 'm-lise', Théo: 'm-theo' }),
    b = await exchange('B', ['Paul', 'Rose', 'Zoé'], 'B', { Paul: 'b-paul', Rose: 'b-rose' });
  await pick(a, 'Paul', 'paul', list.ideas);
  await pick(b, 'Paul', 'paul', list.ideas);
  const [inA, inB] = [await seen(a, 'Lise', 'lise', 'Paul'), await seen(b, 'Zoé', undefined, 'Paul')];
  const winners = new Set();
  for (const [i, idea] of list.ideas.entries()) {
    const tries = [
      ['lise', () => reserve(inA[i], a, 'Lise', 'lise')],
      ['zoé', () => reserve(inB[i], b, 'Zoé')],
      ...(both ? [['marc', () => call(POCHETTE, 'PUT', `/ideas/${idea}/reserve`, {}, { as: 'marc' })]] : []),
    ];
    // Not always the same first.
    for (let k = 0; k < i; k++) tries.push(tries.shift());
    const got = await Promise.all(tries.map(([, f]) => f()));
    assert.equal(got.filter(r => r.status === 200).length, 1, got.map(r => r.text).join(' '));
    // Here two servers write to one SQLite file, and one may find it locked (SQLITE_BUSY, a 500) before it even looks at
    // the idea. D1 has no such second server. Whoever that happens to asks again, and must find the idea taken.
    if (both) for (const [k, [, f]] of tries.entries()) for (let n = 0; n < 5 && got[k].status === 500; n++) got[k] = await f();
    assert.deepEqual(got.map(r => r.status).sort(), both ? [200, 409, 409] : [200, 409], got.map(r => r.text).join(' '));
    const winner = tries[got.findIndex(r => r.status === 200)][0];
    winners.add(winner);
    assert.deepEqual(
      holder(idea),
      {
        lise: { kind: 'account', id: 'acc-lise', exchange: a.id },
        zoé: { kind: 'person', id: b.p.Zoé.id, exchange: b.id },
        marc: { kind: 'account', id: 'acc-marc', exchange: null },
      }[winner],
    );
    // Taken for everyone else, by nobody's name nor group.
    assert.equal((await seen(a, 'Lise', 'lise', 'Paul'))[i].reserved, winner === 'lise' ? 'me' : 'other');
    assert.equal((await seen(b, 'Zoé', undefined, 'Paul'))[i].reserved, winner === 'zoé' ? 'me' : 'other');
    // Given back by whoever has it: free everywhere.
    const back = tries.find(([n]) => n === winner)[1];
    assert.equal(
      (winner === 'marc' ? await call(POCHETTE, 'DELETE', `/ideas/${idea}/reserve`, null, { as: 'marc' }) : await back()).status,
      200,
    );
    assert.deepEqual(holder(idea), FREE);
    assert.equal((await seen(a, 'Lise', 'lise', 'Paul'))[i].reserved, null);
    assert.equal((await seen(b, 'Zoé', undefined, 'Paul'))[i].reserved, null);
  }
  console.log('winners:', [...winners].join(', '));
});

test('the others learn neither who nor which group; a parent, only that it is a Pigeon exchange', async () => {
  const kid = makeList('paul', ['Un vélo', 'Un casque'], { child: 1, people: ['m-theo'] });
  const a = await exchange('A', ['Paul', 'Lise', 'Théo', 'Marc'], 'G', { Paul: 'm-paul', Lise: 'm-lise', Théo: 'm-theo', Marc: 'm-marc' }),
    b = await exchange('Secret B', ['Paul', 'Zoé', 'Autre']);
  await pick(a, 'Paul', 'paul', [kid.ideas[0]], 'Théo');
  await pick(b, 'Paul', 'paul', kid.ideas); // with links, only I know whose list this is
  for (const w of await seen(b, 'Zoé', undefined, 'Paul')) assert.equal((await reserve(w, b, 'Zoé')).status, 200);
  const marc = await api('GET', '/me', null, who(a, 'Marc', 'marc'));
  assert.equal(marc.body.lists.find(l => l.id === a.p.Théo.id).wishes[0].reserved, 'other');
  const picker = await api('GET', '/me/gifts/' + a.p.Théo.id, null, who(a, 'Paul', 'paul'));
  const got = picker.body.lists.find(l => l.id === kid.id).ideas;
  assert.deepEqual(
    got.map(i => i.taken),
    ['exchange', 'exchange'],
  );
  const parent = await api('GET', '/me', null, who(a, 'Paul', 'paul'));
  for (const r of [marc, picker, parent])
    for (const s of ['Zoé', 'Secret B', b.id, b.p.Zoé.id, 'holder']) assert.ok(!r.text.includes(s), s);
  if (both) {
    const r = await call(POCHETTE, 'GET', '/lists/' + kid.id, null, { as: 'paul' });
    assert.deepEqual(
      r.body.ideas.map(i => i.by),
      [{ kind: 'exchange' }, { kind: 'exchange' }],
    );
    for (const s of ['Zoé', 'Secret B', b.id]) assert.ok(!r.text.includes(s), s);
  }
  // The child, signed in: their own list says nothing.
  const theo = await api('GET', '/me', null, who(a, 'Théo', 'theo'));
  assert.ok(theo.body.mine.length && theo.body.mine.every(w => !('reserved' in w)));
  // Parents who keep the surprise learn nothing, and cannot find out by trying.
  sql(`UPDATE gift_lists SET hide=1 WHERE id='${kid.id}'`);
  const w = await wishOf(a, 'Ana' in a.p ? 'Ana' : 'Paul', 'paul', 'Théo', 'Un vélo');
  assert.ok(!('reserved' in w));
  assert.ok(
    (await ok('GET', '/me/gifts/' + a.p.Théo.id, null, who(a, 'Paul', 'paul'))).lists.every(l =>
      l.ideas.every(i => l.id !== kid.id || !('taken' in i)),
    ),
  );
  const taken = await reserve(w, a, 'Paul', 'paul');
  sql(`UPDATE gift_ideas SET holder_kind=NULL, holder_id=NULL, exchange=NULL WHERE list_id='${kid.id}'`);
  const free = await reserve(w, a, 'Paul', 'paul');
  assert.deepEqual([taken.status, taken.body], [403, free.body]);
  assert.equal(free.status, 403);
});

/** What does not depend on a reservation but changes at each run: ids and tokens, by order of appearance, and dates. */
function plain(rs) {
  const ids = new Map();
  const nameId = t => {
    if (!ids.has(t)) ids.set(t, `ID${ids.size}`);
    return ids.get(t);
  };
  return rs.map(({ what, status, headers, text }) => {
    const { date, ...h } = headers;
    const clean = s =>
      s
        .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, 'DATE')
        .replace(/list-\d{4}/g, 'list')
        .replace(/(?<![\w-])[\w-]{12}(?![\w-])|(?<![\w-])[\w-]{16}(?![\w-])|(?<![\w-])[\w-]{24}(?![\w-])/g, t =>
          /^[a-z]+$/.test(t) ? t : nameId(t),
        );
    return { what, status, headers: clean(JSON.stringify(h)), text: clean(text) };
  });
}
test('whoever receives, even as the organizer, gets the same answers whether ideas are taken, asked for or not', {
  timeout: 240000,
}, async () => {
  /** taken: 'here' (in this exchange), 'there' (in Pochette) or null; or here, and asked for in every way. */
  async function world(taken) {
    const { id: list, ideas } = makeList('rose', ['Un', 'Deux', 'Trois', 'Quatre']);
    const x = await exchange('Même', ['Rose', 'Lise', 'Zoé', 'Marc'], null);
    const me = who(x, 'Rose', 'rose'),
      admin = { admin: x.admin, as: 'rose' },
      out = [];
    const ask = async (what, ...a) => {
      out.push({ what: `${what}: ${a[0]}`, ...(await api(...a)) });
      return out.at(-1).body;
    };
    const look = async () => {
      await ask('my space', 'GET', '/me', null, me);
      await ask('picker', 'GET', '/me/gifts/' + x.p.Rose.id, null, me);
      await ask('organizer', 'GET', '/admin', null, admin);
    };
    const take = async () => {
      // The others look in both worlds: a visit is a fact, a reservation is not.
      const ws = await seen(x, 'Zoé', undefined, 'Rose');
      if (taken === 'here' || taken === 'asked')
        for (const w of ws) if (!w.reserved) assert.equal((await reserve(w, x, 'Zoé')).status, 200);
      if (taken === 'there') sql(`UPDATE gift_ideas SET holder_kind='account', holder_id='acc-marc' WHERE list_id='${list}'`);
      if (taken === 'asked')
        for (const [i, days, refused] of [
          [0, 1, null],
          [1, 9, null],
          [2, 3, 1],
          [3, 9, null],
        ])
          sql(
            `UPDATE gift_ideas SET asked_at='${ago(days)}', refused_at=${refused ? `'${ago(refused)}'` : 'NULL'} WHERE id='${ideas[i]}' AND holder_id IS NOT NULL`,
          );
    };
    await look();
    await ask('pick', 'PUT', '/me/gifts/' + x.p.Rose.id, { ids: ideas.slice(0, 3) }, me);
    await take();
    await look();
    const mine = (await view(me)).mine;
    await ask('edit', 'PATCH', '/me/wishes/' + mine[0].id, { title: 'Autre' }, me);
    await ask('reorder', 'POST', '/me/wishes-order', { ids: mine.map(w => w.id).reverse() }, me);
    await ask('reserve my own', 'POST', `/wishes/${mine[0].id}/reserve`, null, me);
    await ask('give back my own', 'DELETE', '/me/held/' + ideas[0], null, me);
    for (const [i, idea] of ideas.entries())
      await ask(`answer for my own, ${i}`, 'POST', `/me/held/${idea}/answer`, { free: i % 2 === 0 }, me);
    await ask('photo', 'GET', `/wishes/${mine[0].id}/image`, null, me);
    await ask('unpick', 'PUT', '/me/gifts/' + x.p.Rose.id, { ids: ideas.slice(1, 4) }, me);
    await ask('delete', 'DELETE', '/me/wishes/' + mine[1].id, null, me);
    await take();
    await look();
    await ask('pick again', 'PUT', '/me/gifts/' + x.p.Rose.id, { ids: ideas }, me);
    await look();
    await ask('settings', 'PATCH', '/admin', { budget: '20' }, admin);
    await ask('pause', 'PATCH', '/admin/people/' + x.p.Marc.id, { active: false }, admin);
    await ask('draw', 'POST', '/admin/draw', null, admin);
    await take();
    await ask('draw again', 'POST', '/admin/draw', null, admin);
    await take();
    await ask('cancel the draw', 'DELETE', '/admin/draw', null, admin);
    await look();
    await ask('draw', 'POST', '/admin/draw', null, admin);
    await take();
    await ask('new edition', 'POST', '/admin/edition', null, admin);
    await look();
    await take();
    await ask('remove', 'DELETE', '/admin/people/' + x.p.Zoé.id, null, admin);
    await look();
    await ask('delete the exchange', 'POST', '/admin/delete', { confirm: 'Même' }, admin);
    await ask('my space', 'GET', '/me', null, me);
    sql(
      `DELETE FROM gift_photos WHERE idea_id LIKE '${list}%'; DELETE FROM gift_ideas WHERE list_id='${list}'; DELETE FROM gift_lists WHERE id='${list}'`,
    );
    return plain(out);
  }
  const free = await world(null);
  assert.ok(free.length > 30);
  assert.equal(free.filter(r => r.what.startsWith('my space')).at(-2).status, 200);
  for (const taken of ['here', 'there', 'asked']) {
    const got = await world(taken);
    for (const [i, r] of got.entries()) assert.deepEqual(r, free[i], `${taken}, ${i}`);
  }
});

test('an idea no longer shown stays reserved, and whoever holds it can still give it back', async () => {
  const { ideas } = makeList('paul', ['Un jeu', 'Un disque']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Zoé']);
  await pick(x, 'Paul', 'paul', ideas);
  const [one, two] = await seen(x, 'Zoé', undefined, 'Paul');
  await reserve(one, x, 'Zoé');
  await reserve(two, x, 'Lise', 'lise');
  assert.deepEqual((await view(who(x, 'Zoé'))).gifts.held, []);
  await pick(x, 'Paul', 'paul', []);
  assert.deepEqual((await view(who(x, 'Zoé'))).gifts.held, [{ id: ideas[0], title: 'Un jeu' }]);
  assert.deepEqual((await view(who(x, 'Lise', 'lise'))).gifts.held, [{ id: ideas[1], title: 'Un disque' }]);
  await no(404, 'wish.notFound', 'DELETE', '/me/held/' + ideas[1], null, who(x, 'Zoé'));
  await ok('DELETE', '/me/held/' + ideas[0], null, who(x, 'Zoé'));
  assert.deepEqual(holder(ideas[0]), FREE);
  assert.equal(holder(ideas[1]).id, 'acc-lise');
});

test('deleting an exchange frees its ideas everywhere, and those only; each person with an account is told', async () => {
  const { ideas } = makeList('paul', ['Un', 'Deux', 'Trois']);
  const a = await exchange('A', ['Paul', 'Lise', 'Zoé']),
    b = await exchange('B', ['Paul', 'Rose', 'Yves']);
  await pick(a, 'Paul', 'paul', ideas);
  await pick(b, 'Paul', 'paul', ideas);
  const inA = await seen(a, 'Lise', 'lise', 'Paul'),
    inB = await seen(b, 'Yves', undefined, 'Paul');
  await reserve(inA[0], a, 'Lise', 'lise');
  await reserve(inA[1], a, 'Zoé');
  await reserve(inB[2], b, 'Yves');
  askAll();
  sql("DELETE FROM gift_notices WHERE holder_id='acc-lise'");
  await ok('POST', '/admin/delete', { confirm: 'A' }, { admin: a.admin });
  assert.deepEqual([holder(ideas[0]), holder(ideas[1])], [FREE, FREE]);
  assert.equal(holder(ideas[2]).id, b.p.Yves.id);
  assert.deepEqual(
    (await seen(b, 'Yves', undefined, 'Paul')).map(w => w.reserved),
    [null, null, 'me'],
  );
  assert.deepEqual(notices('account', 'acc-lise'), [{ what: 'exchange', title: 'Un' }]);
  assert.deepEqual(notices('person', a.p.Zoé.id), []); // no space left to read it in
});

test('the draw: made again, it frees what the edition reserved; cancelled, it keeps; a new edition keeps last year’s', async () => {
  const { ideas } = makeList('paul', ['Un', 'Deux']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Zoé', 'Yves']),
    admin = { admin: x.admin };
  await pick(x, 'Paul', 'paul', ideas);
  const [one, two] = await seen(x, 'Zoé', undefined, 'Paul');
  await ok('POST', '/admin/draw', null, admin);
  await reserve(one, x, 'Zoé');
  await ok('DELETE', '/admin/draw', null, admin);
  assert.equal(holder(ideas[0]).id, x.p.Zoé.id);
  askAll();
  await ok('POST', '/admin/draw', null, admin);
  assert.deepEqual(holder(ideas[0]), FREE);
  // Told in their space; the gift may be bought already.
  const [n] = (await view(who(x, 'Zoé'))).gifts.notices;
  assert.deepEqual([n.title, n.removed, n.again], ['Un', false, true]);
  await no(409, 'wish.taken', 'POST', `/me/notices/${n.id}/keep`, null, who(x, 'Yves'));
  await ok('POST', `/me/notices/${n.id}/keep`, null, who(x, 'Zoé'));
  assert.deepEqual(holder(ideas[0]), { kind: 'person', id: x.p.Zoé.id, exchange: x.id });
  assert.deepEqual((await view(who(x, 'Zoé'))).gifts.notices, []);
  // The next year: last year's gift stays taken, whatever is drawn.
  await ok('POST', '/admin/edition', null, admin);
  await reserve(two, x, 'Yves');
  await ok('POST', '/admin/draw', null, admin);
  assert.deepEqual([holder(ideas[0]).id, holder(ideas[1]).id], [x.p.Zoé.id, null]);
  assert.equal((await wishOf(x, 'Zoé', undefined, 'Paul', 'Un')).reserved, 'me');
  await ok('POST', '/admin/delete', { confirm: 'Noël' }, admin);
  assert.deepEqual(holder(ideas[0]), FREE);
});

test('someone joins after the draw: whoever gives to someone else now gives their idea back, and only them', async () => {
  const names = { Paul: 'paul', Lise: 'lise', Marc: 'marc' },
    lists = {};
  const x = await exchange('Noël', Object.keys(names), 'G', { Paul: 'm-paul', Lise: 'm-lise', Marc: 'm-marc' });
  for (const [n, as] of Object.entries(names)) {
    lists[n] = makeList(as, [`Pour ${n}`]).ideas[0];
    await pick(x, n, as, [lists[n]]);
  }
  await ok('POST', '/admin/draw', null, { admin: x.admin });
  const nameOf = id => Object.keys(x.p).find(n => x.p[n].id === id);
  const draws = () =>
    Object.fromEntries(
      sql(`SELECT giver, receiver FROM draws WHERE group_id='${x.id}'`).map(d => [nameOf(d.giver) ?? 'new', nameOf(d.receiver) ?? 'new']),
    );
  const was = draws();
  for (const [a, b] of Object.entries(was)) assert.equal((await reserve((await seen(x, a, names[a], b))[0], x, a, names[a])).status, 200);
  askAll();
  await ok('POST', '/admin/people', { member: 'm-ana' }, { admin: x.admin });
  const is = draws();
  assert.equal(Object.keys(was).filter(a => is[a] !== was[a]).length, 1);
  for (const [a, b] of Object.entries(was)) assert.equal(holder(lists[b]).id, is[a] === b ? 'acc-' + names[a] : null);
});

test('someone is removed: what they took is free, and what was taken for them; paused, nothing changes', async () => {
  const his = makeList('paul', ['Un']),
    hers = makeList('lise', ['Du thé']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Marc', 'Zoé', 'Yves'], 'G', { Paul: 'm-paul', Lise: 'm-lise', Marc: 'm-marc' }),
    admin = { admin: x.admin };
  await pick(x, 'Paul', 'paul', his.ideas);
  await pick(x, 'Lise', 'lise', hers.ideas);
  await reserve((await seen(x, 'Lise', 'lise', 'Paul'))[0], x, 'Lise', 'lise');
  await reserve((await seen(x, 'Zoé', undefined, 'Lise'))[0], x, 'Zoé');
  await ok('PATCH', '/admin/people/' + x.p.Lise.id, { active: false }, admin);
  assert.deepEqual([holder(his.ideas[0]).id, holder(hers.ideas[0]).id], ['acc-lise', x.p.Zoé.id]);
  askAll();
  // Her list is not shown while she is paused: whoever took an idea still sees it.
  assert.equal((await view(who(x, 'Zoé'))).gifts.held[0].title, 'Du thé');
  sql("DELETE FROM gift_notices WHERE holder_id='acc-lise'");
  await ok('DELETE', '/admin/people/' + x.p.Lise.id, null, admin);
  assert.deepEqual([holder(his.ideas[0]), holder(hers.ideas[0])], [FREE, FREE]);
  assert.deepEqual(notices('account', 'acc-lise'), [{ what: 'released', title: 'Un' }]);
  assert.equal((await view(who(x, 'Zoé'))).gifts.notices[0].title, 'Du thé');
});

test('a couple: their reservations are shared, but not those in each other’s list; apart again, each keeps theirs', async () => {
  const his = makeList('paul', ['Pour Paul']),
    lise = makeList('lise', ['Pour Lise']);
  const x = await exchange('Noël', ['Paul', 'Ana', 'Lise'], 'G', { Paul: 'm-paul', Ana: 'm-ana', Lise: 'm-lise' });
  await pick(x, 'Paul', 'paul', his.ideas);
  await pick(x, 'Lise', 'lise', lise.ideas);
  await reserve((await seen(x, 'Ana', 'ana', 'Paul'))[0], x, 'Ana', 'ana');
  await reserve((await seen(x, 'Ana', 'ana', 'Lise'))[0], x, 'Ana', 'ana');
  askAll();
  assert.deepEqual((await asked(x, 'Ana', 'ana')).sort(), ['Pour Lise', 'Pour Paul']);
  x.p.Paul.me = (await ok('POST', '/me/together', null, who(x, 'Paul', 'paul'))).token;
  assert.deepEqual(holder(his.ideas[0]), FREE);
  assert.equal(holder(lise.ideas[0]).id, 'acc-ana');
  const paul = await view(who(x, 'Paul', 'paul'));
  assert.equal(paul.lists.find(l => l.id === x.p.Lise.id).wishes[0].reserved, 'me');
  assert.ok(!('reserved' in paul.mine[0]));
  // Paul learns nothing of what Ana had taken for him, nor does whoever opens the space they share.
  assert.deepEqual([paul.gifts.notices, paul.gifts.held], [[], []]);
  // The couple answers for what either took, but never for an idea of either's own list, held or not: the same refusal.
  assert.deepEqual(
    paul.gifts.asked.map(i => i.title),
    ['Pour Lise'],
  );
  const mine = async () => {
    const all = [
      await answer(x, 'Paul', 'paul', his.ideas[0], true),
      await api('DELETE', '/me/held/' + his.ideas[0], null, who(x, 'Paul', 'paul')),
    ];
    return all.map(r => [r.status, r.text]);
  };
  const free = await mine();
  sql(`UPDATE gift_ideas SET holder_kind='account', holder_id='acc-ana', asked_at='${ago(9)}' WHERE id='${his.ideas[0]}'`);
  assert.deepEqual(await mine(), free);
  assert.equal(free[0][0], 404);
  assert.deepEqual(await asked(x, 'Paul', 'paul'), ['Pour Lise']);
  assert.equal(holder(his.ideas[0]).id, 'acc-ana');
  sql(`UPDATE gift_ideas SET holder_kind=NULL, holder_id=NULL, asked_at=NULL WHERE id='${his.ideas[0]}'`);
  assert.deepEqual((await view(who(x, 'Paul'))).gifts.notices, []);
  x.p.Paul.me = (await ok('POST', '/me/split', null, who(x, 'Paul', 'paul'))).token;
  const alone = await view(who(x, 'Paul', 'paul'));
  assert.equal(alone.lists.find(l => l.id === x.p.Lise.id).wishes[0].reserved, 'other');
  assert.deepEqual(
    alone.mine.map(w => w.title),
    ['Pour Paul'],
  );
});

test('the organizer’s date holds for linked ideas too, and giving back is always possible', async () => {
  const { ideas } = makeList('paul', ['Un']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Zoé']),
    [w] = await pick(x, 'Paul', 'paul', ideas).then(() => seen(x, 'Zoé', undefined, 'Paul'));
  await reserve(w, x, 'Zoé');
  await ok('PATCH', '/admin', { opts: { reserveFrom: '2999-01-01' } }, { admin: x.admin });
  assert.equal((await reserve(w, x, 'Zoé')).status, 200);
  assert.deepEqual(holder(ideas[0]), FREE);
  await no(403, 'wish.reserveLater', 'POST', `/wishes/${w.id}/reserve`, null, who(x, 'Zoé'));
  // A handwritten wish keeps its own reservation, as before.
  await ok('PATCH', '/admin', { opts: { reserveFrom: null } }, { admin: x.admin });
  await ok('POST', '/me/wishes', { title: 'À la main' }, who(x, 'Paul'));
  const hand = await wishOf(x, 'Zoé', undefined, 'Paul', 'À la main');
  assert.equal((await reserve(hand, x, 'Zoé')).status, 200);
  await no(409, 'wish.taken', 'POST', `/wishes/${hand.id}/reserve`, null, who(x, 'Lise'));
  assert.equal(sql(`SELECT reserved_by r FROM wishes WHERE id='${hand.id}'`)[0].r, x.p.Zoé.id);
});

test('someone asks for an idea taken here: whoever holds it sees it in this exchange, and answers', async () => {
  const { ideas } = makeList('paul', ['Un', 'Deux', 'Trois', 'Quatre']);
  const x = await exchange('Noël', ['Paul', 'Lise', 'Zoé']),
    y = await exchange('Autre', ['Lise', 'Zoé', 'Yves']);
  await pick(x, 'Paul', 'paul', ideas);
  const ws = await seen(x, 'Zoé', undefined, 'Paul');
  for (const i of [0, 1]) await reserve(ws[i], x, 'Zoé');
  for (const i of [2, 3]) await reserve(ws[i], x, 'Lise', 'lise');
  assert.deepEqual(await asked(x, 'Zoé'), []);
  assert.equal((await answer(x, 'Zoé', undefined, ideas[0], true)).status, 409, 'nobody asked');
  askAll();
  // Without an account, by one's link; or signed in. Not in another exchange, nor to anyone else, nor to whoever receives.
  assert.deepEqual(
    [await asked(x, 'Zoé'), await asked(x, 'Lise', 'lise')],
    [
      ['Un', 'Deux'],
      ['Trois', 'Quatre'],
    ],
  );
  assert.deepEqual([await asked(y, 'Zoé'), await asked(y, 'Lise', 'lise'), await asked(x, 'Paul', 'paul')], [[], [], []]);
  const [a] = (await view(who(x, 'Zoé'))).gifts.asked;
  assert.deepEqual(Object.keys(a).sort(), ['id', 'next', 'title']);
  assert.ok(Math.abs(Date.parse(a.next) - Date.now() - 6 * 864e5) < 6e5);
  await no(404, 'wish.notFound', 'POST', `/me/held/${ideas[0]}/answer`, { free: true }, who(x, 'Lise', 'lise'));
  await no(404, 'wish.notFound', 'POST', `/me/held/${ideas[0]}/answer`, { free: true }, who(x, 'Paul', 'paul'));
  await no(404, 'wish.notFound', 'POST', '/me/held/none/answer', { free: true }, who(x, 'Paul', 'paul'));
  await no(400, 'wish.noRequest', 'POST', `/me/held/${ideas[0]}/answer`, {}, who(x, 'Zoé'));
  for (const [name, as, yes, not] of [
    ['Zoé', undefined, 0, 1],
    ['Lise', 'lise', 2, 3],
  ]) {
    assert.equal((await answer(x, name, as, ideas[yes], true)).status, 200);
    assert.equal((await answer(x, name, as, ideas[not], false)).status, 200);
    assert.deepEqual([holder(ideas[yes]), await asked(x, name, as)], [FREE, []]);
    assert.ok(holder(ideas[not]).id);
    await no(409, 'wish.noRequest', 'POST', `/me/held/${ideas[not]}/answer`, { free: true }, who(x, name, as));
  }
  assert.deepEqual((await view(who(x, 'Zoé'))).gifts.notices, []);
  // Of last year's edition too: it is still theirs.
  askAll();
  await ok('POST', '/admin/draw', null, { admin: x.admin });
  await reserve((await seen(x, 'Zoé', undefined, 'Paul'))[0], x, 'Zoé');
  await ok('POST', '/admin/edition', null, { admin: x.admin });
  askAll();
  assert.deepEqual(await asked(x, 'Zoé'), ['Un']);
});

test('a couple is formed: what someone without an account took is the couple’s, and so is the request, with its date', async () => {
  const { ideas } = makeList('lise', ['Pour Lise']);
  const x = await exchange('Noël', ['Paul', 'Ana', 'Lise'], 'G', { Paul: 'm-paul', Ana: 'm-ana', Lise: 'm-lise' });
  await pick(x, 'Lise', 'lise', ideas);
  const at = ago(3);
  sql(`UPDATE gift_ideas SET holder_kind='person', holder_id='${x.p.Ana.id}', exchange='${x.id}', asked_at='${at}' WHERE id='${ideas[0]}'`);
  x.p.Paul.me = (await ok('POST', '/me/together', null, who(x, 'Paul', 'paul'))).token;
  assert.equal(holder(ideas[0]).id, x.p.Paul.id);
  assert.equal(sql(`SELECT asked_at a FROM gift_ideas WHERE id='${ideas[0]}'`)[0].a, at);
  assert.deepEqual(await asked(x, 'Paul', 'paul'), ['Pour Lise']);
  assert.equal((await answer(x, 'Paul', 'paul', ideas[0], true)).status, 200);
  assert.deepEqual(holder(ideas[0]), FREE);
});

const skipAlone = both ? false : 'Pochette is not here';
test('asked for in Pochette, answered here; or freed there after seven days, and told here', { skip: skipAlone }, async () => {
  const { ideas } = makeList('paul', ['Un', 'Deux', 'Trois', 'Quatre', 'Cinq']);
  const x = await exchange('Secret', ['Paul', 'Rose', 'Zoé']);
  await pick(x, 'Paul', 'paul', ideas);
  const ws = await seen(x, 'Zoé', undefined, 'Paul');
  const there = (what, i, as) => call(POCHETTE, 'POST', `/ideas/${ideas[i]}/${what}`, {}, { as });
  await reserve(ws[0], x, 'Zoé');
  assert.equal((await there('ask', 0, 'paul')).status, 403, 'the owner');
  assert.equal((await there('ask', 0, 'rose')).status, 404, 'not shared with her');
  assert.equal((await there('ask', 0, 'marc')).status, 200);
  const l = await call(POCHETTE, 'GET', '/lists/' + sql(`SELECT list_id l FROM gift_ideas WHERE id='${ideas[0]}'`)[0].l, null, {
    as: 'marc',
  });
  assert.equal(l.body.ideas[0].asking.state, 'waiting');
  for (const s of ['Zoé', 'Secret', x.id, x.p.Zoé.id, 'exchange']) assert.ok(!l.text.includes(s), s);
  assert.deepEqual(await asked(x, 'Zoé'), ['Un']);
  assert.equal((await there('force', 0, 'marc')).status, 409);
  sql(`UPDATE gift_ideas SET asked_at='${ago(7)}' WHERE id='${ideas[0]}'`);
  assert.equal((await there('force', 0, 'lise')).status, 200);
  assert.deepEqual(holder(ideas[0]), FREE);
  const [n] = (await view(who(x, 'Zoé'))).gifts.notices;
  assert.deepEqual([n.title, n.removed, n.again], ['Un', false, true]);
  await ok('POST', `/me/notices/${n.id}/keep`, null, who(x, 'Zoé'));
  assert.deepEqual(holder(ideas[0]), { kind: 'person', id: x.p.Zoé.id, exchange: x.id });
  // A no here and a freeing there, at the same instant.
  for (const i of [1, 2, 3, 4]) {
    await reserve(ws[i], x, 'Zoé');
    sql(`UPDATE gift_ideas SET asked_at='${ago(8)}' WHERE id='${ideas[i]}'`);
    const calls = [() => answer(x, 'Zoé', undefined, ideas[i], false), () => there('force', i, 'marc')];
    if (i % 2) calls.reverse();
    const got = await Promise.all(calls.map(f => f()));
    // A locked file (see above) says nothing of who won: whoever it happens to asks again.
    for (const [k, f] of calls.entries()) for (let n = 0; n < 5 && got[k].status === 500; n++) got[k] = await f();
    const [no, forced] = i % 2 ? got.reverse() : got;
    // The no loses to a freeing: the idea is no longer theirs (404), or its request is gone (409).
    assert.equal([no, forced].filter(r => r.status === 200).length, 1, no.text + forced.text);
    const told = sql(`SELECT 1 FROM gift_notices WHERE idea_id='${ideas[i]}'`).length;
    assert.deepEqual([told, holder(ideas[i]).id], forced.status === 200 ? [1, null] : [0, x.p.Zoé.id]);
  }
});

/** Starts Pigeon again: it remembers that it found the tables. */
async function restart() {
  process.kill(-pigeon.pid);
  await new Promise(r => setTimeout(r, 1000));
  pigeon = serve(ROOT, PORT);
  await up(PIGEON);
}
const columns = ['asked_at', 'refused_at'];
for (const [what, before, back] of [
  ['without Pochette’s tables', ['ALTER TABLE gift_ideas RENAME TO gift_ideas_gone'], ['ALTER TABLE gift_ideas_gone RENAME TO gift_ideas']],
  [
    'with the tables of before Pochette’s 0002',
    columns.map(c => `ALTER TABLE gift_ideas DROP COLUMN ${c}`),
    columns.map(c => `ALTER TABLE gift_ideas ADD COLUMN ${c} TEXT`),
  ],
])
  test(`${what}, Pigeon is as it was`, async () => {
    const { ideas } = makeList('paul', ['Un']);
    const x = await exchange('Noël', ['Paul', 'Lise', 'Zoé']);
    await pick(x, 'Paul', 'paul', ideas);
    await ok('POST', '/me/wishes', { title: 'À la main' }, who(x, 'Paul'));
    const taken = (await seen(x, 'Zoé', undefined, 'Paul')).find(w => w.title === 'Un');
    await reserve(taken, x, 'Zoé');
    for (const s of before) sql(s);
    await restart();
    const y = { me: x.p.Lise.me };
    const v = await view(y);
    assert.ok(!('gifts' in v));
    assert.deepEqual(
      v.lists.find(l => l.id === x.p.Paul.id).wishes.map(w => [w.title, w.reserved]),
      [['À la main', null]],
    );
    await no(404, 'request.notFound', 'GET', '/me/gifts/' + x.p.Paul.id, null, who(x, 'Paul', 'paul'));
    await no(404, 'request.notFound', 'POST', `/me/held/${ideas[0]}/answer`, { free: true }, who(x, 'Zoé'));
    await no(404, 'wish.notFound', 'POST', `/wishes/${taken.id}/reserve`, null, who(x, 'Zoé'));
    // Once the migration is there, the ideas are back, without a restart, and still taken.
    for (const s of back) sql(s);
    assert.equal((await wishOf(x, 'Zoé', undefined, 'Paul', 'Un')).reserved, 'me');
    for (const s of before) sql(s);
    await restart();
    await ok('POST', '/admin/draw', null, { admin: x.admin });
    await ok('POST', '/admin/edition', null, { admin: x.admin });
    await ok('DELETE', '/admin/people/' + x.p.Zoé.id, null, { admin: x.admin });
    await ok('POST', '/admin/delete', { confirm: 'Noël' }, { admin: x.admin });
    for (const s of back) sql(s);
  });
