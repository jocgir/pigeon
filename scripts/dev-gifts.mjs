// Pigeon and Pochette (../pochette, or POCHETTE_DIR) side by side on this computer, on one shared local database with
// made-up people, gift lists and two exchanges, to try « Pick from my list ». Starts over each time, in a folder of its
// own (.wrangler/dev-gifts, or the first argument): the databases of « npm run dev » are not touched.
// Usage: npm run dev:gifts, then open the addresses it prints. Ctrl+C stops both. PIGEON_PORT and POCHETTE_PORT change the
// ports, to run a second one (in a folder of its own).
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const ROOT = join(import.meta.dirname, '..'),
  OTHER = resolve(process.env.POCHETTE_DIR || join(ROOT, '../pochette')),
  AT = resolve(process.argv[2] || join(ROOT, '.wrangler/dev-gifts')),
  BIN = join(ROOT, 'node_modules/.bin/wrangler');
const PORTS = { pigeon: Number(process.env.PIGEON_PORT) || 8790, pochette: Number(process.env.POCHETTE_PORT) || 8799 };
if (!existsSync(join(OTHER, 'node_modules'))) throw new Error(`Pochette is not in ${OTHER}, or « npm install » was not run there.`);
if (existsSync(AT) && !existsSync(join(AT, 'made-by-dev-gifts'))) throw new Error(`${AT} is not a folder of this script.`);
rmSync(AT, { recursive: true, force: true });

/** One folder per app: its own files, and a configuration where both name the same two databases. */
for (const [app, from] of [
  ['pigeon', ROOT],
  ['pochette', OTHER],
]) {
  mkdirSync(join(AT, app), { recursive: true });
  for (const f of ['functions', 'server', 'shared', 'locales', 'migrations', 'public', 'node_modules', 'package.json', 'tsconfig.json'])
    symlinkSync(join(from, f), join(AT, app, f));
  const d1 = (binding, more = '') =>
    `[[d1_databases]]\nbinding = "${binding}"\ndatabase_name = "${binding}"\ndatabase_id = "dev-${binding}"\n${more}`;
  writeFileSync(
    join(AT, app, 'wrangler.toml'),
    `name = "${app}"\ncompatibility_date = "2026-11-01"\npages_build_output_dir = "public"\n${d1('DB', `migrations_dir = "migrations"\nmigrations_table = "${app}_migrations"\n`)}${d1('PL')}[vars]\nDEV = "1"\nACCOUNTS_SECRET = "local-secret"\nPOCHETTE_URL = "http://127.0.0.1:${PORTS.pochette}"\n`,
  );
  execFileSync('npm', ['run', 'build:ui'], { cwd: from, stdio: ['ignore', 'ignore', 'inherit'] });
}
writeFileSync(join(AT, 'made-by-dev-gifts'), '');
const d1 = (app, ...args) =>
  execFileSync(BIN, ['d1', ...args, '--local', '--persist-to', join(AT, 'db')], {
    cwd: join(AT, app),
    stdio: ['ignore', 'ignore', 'inherit'],
  });
const run = (db, sql) => {
  writeFileSync(join(AT, 'seed.sql'), sql);
  d1('pigeon', 'execute', db, '--file', join(AT, 'seed.sql'));
};
d1('pigeon', 'migrations', 'apply', 'DB');
d1('pochette', 'migrations', 'apply', 'DB');
d1('pigeon', 'execute', 'PL', '--file', join(ROOT, 'node_modules/descaps-common/schema.sql'));

const T = new Date().toISOString();
const q = v => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? v : `'${String(v).replaceAll("'", "''")}'`);
const insert = (table, cols, rows) => `INSERT INTO ${table} (${cols}) VALUES ${rows.map(r => `(${r.map(q).join(',')})`).join(', ')};\n`;
const people = { alex: 'Alex', lise: 'Mamie Lise', marc: 'Oncle Marc', mia: 'Mia', rose: 'Rose' };
/** Zoé has no account: only her link. */
const nameOf = p => people[p] ?? 'Zoé';
const family = ['alex', 'lise', 'marc', 'mia'],
  office = ['alex', 'rose'],
  all = Object.keys(people);
const member = (group, p) => [`${group}-${p}`, group, people[p], `${p}@example.test`, Number(p === 'alex'), 1, 0, T];
run(
  'PL',
  insert('groups', 'id,name,created,created_by', [
    ['family', 'Famille Test', T, 'alex'],
    ['office', 'Bureau Test', T, 'alex'],
  ]) +
    insert(
      'accounts',
      'id,email,created',
      all.map(p => [p, `${p}@example.test`, T]),
    ) +
    insert(
      'account_emails',
      'email,account_id,confirmed',
      all.map(p => [`${p}@example.test`, p, T]),
    ) +
    insert(
      'sessions',
      'hash,account_id,created,seen',
      all.map(p => [createHash('sha256').update(`dev-${p}`).digest('hex'), p, T, T]),
    ) +
    insert('members', 'id,group_id,name,email,is_admin,active,in_memory,created', [
      ...family.map(p => member('family', p)),
      ...office.map(p => member('office', p)),
    ]) +
    insert('guardians', 'child_id,parent_id', [['family-mia', 'family-alex']]),
);
const exchange = (id, group, name, who) =>
  insert('groups', 'id,admin,join_code,name,date,budget,opts,created,pl_group', [
    [id, `${id}-admin`, `${id}-join`, name, '2027-12-24', '40', '{"noSpouse":true,"noRepeat":true,"selfExcl":true}', T, group],
  ]) +
  insert(
    'people',
    'id,group_id,name,token,is_admin,active,joined,pos',
    who.map((p, i) => [`${id}-${p}`, id, nameOf(p), `${id}-${p}-token`, Number(p === 'alex'), 1, T, i]),
  ) +
  insert(
    'people_members',
    'person_id,member_id,name',
    who.filter(p => people[p]).map(p => [`${id}-${p}`, `${group}-${p}`, people[p]]),
  );
const idea = (list, n, title, price) => [`${list}-${n}`, list, title, '[]', price, n, T];
/** An idea taken, and asked for `days` days ago. */
const ago = days => new Date(Date.now() - days * 864e5).toISOString();
const asked = (list, n, title, price, kind, holder, exchange, days) => [
  ...idea(list, n, title, price),
  kind,
  holder,
  exchange,
  ago(days + 1),
  ago(days),
];
run(
  'DB',
  exchange('noel', 'family', 'Noël en famille', family) +
    exchange('bureau', 'office', 'Échange du bureau', [...office, 'zoe']) +
    insert('gift_lists', 'id,owner,name,child,created', [
      ['mia', 'alex', 'Mia', 1, T],
      ['alex', 'alex', 'Mes idées', 0, T],
      ['lise', 'lise', 'Idées de Lise', 0, T],
    ]) +
    insert('gift_list_people', 'list_id,member_id', [['mia', 'family-mia']]) +
    insert('gift_shares', 'list_id,kind,target,group_id', [
      ['mia', 'group', 'family', 'family'],
      ['alex', 'group', 'family', 'family'],
      ['lise', 'group', 'family', 'family'],
    ]) +
    insert('gift_ideas', 'id,list_id,title,links,price,pos,created', [
      idea('mia', 0, 'Un renard en peluche', '25 $'),
      idea('mia', 1, 'Un casse-tête de 100 pièces', '18 $'),
      idea('mia', 2, 'Des crayons de couleur', '15 $'),
      idea('alex', 0, 'Un livre de recettes végé', '35 $'),
      idea('alex', 1, 'Une lampe de lecture', '40 $'),
      idea('alex', 2, 'Des bas de laine', '20 $'),
      idea('lise', 0, 'Du thé', '12 $'),
    ]) +
    insert('gift_ideas', 'id,list_id,title,links,price,pos,created,holder_kind,holder_id,exchange,reserved_at,asked_at', [
      asked('mia', 3, 'Un parapluie rouge', '22 $', 'account', 'lise', null, 2),
      asked('mia', 4, 'Une lampe de poche', '16 $', 'account', 'marc', null, 8),
      asked('alex', 3, 'Une grande tasse', '18 $', 'person', 'bureau-zoe', 'bureau', 2),
      asked('alex', 4, 'Un jeu de cartes', '14 $', 'account', 'marc', null, 8),
    ]),
);
/** Shows the emails a server would have sent (there is no mail key here), and nothing else it prints. */
const showEmails = out => {
  let on = false;
  createInterface({ input: out }).on('line', l => {
    on = l.includes('[simulated email]') || (on && !l.includes('[wrangler'));
    if (on) console.log(l);
  });
};
for (const [app, port] of Object.entries(PORTS)) {
  const s = spawn(
    BIN,
    [
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--persist-to',
      join(AT, 'db'),
      '--show-interactive-dev-session=false',
    ],
    {
      cwd: join(AT, app),
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  showEmails(s.stdout);
  process.on('exit', () => s.kill());
  // One after the other: both look for a free debugging port.
  for (let i = 0; i < 120 && !(await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.ok; i++)
    await new Promise(r => setTimeout(r, 250));
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit());
console.log(`
Pigeon    http://127.0.0.1:${PORTS.pigeon}
Pochette  http://127.0.0.1:${PORTS.pochette}

To be someone, in the browser's console on either page (the cookie serves both): document.cookie = 'pl_session=dev-alex'
  dev-alex  Mia's parent, organizes both exchanges, has a list and Mia's
  dev-lise, dev-marc  relatives        dev-mia  the child        dev-rose  at the office
Zoé has no account, only her link: http://127.0.0.1:${PORTS.pigeon}/#me=bureau-zoe-token

Asking to free a taken idea:
  Asked 2 days ago, waiting: « Un parapluie rouge » (Mia's list; Lise answers in Pochette, Alex waits) and « Une grande
  tasse » (Alex's own list; Zoé answers by her link, Lise and Marc wait in Pochette, Alex sees nothing).
  Asked 8 days ago, no answer from Marc: « Une lampe de poche » (Alex may free it) and « Un jeu de cartes » (Lise may).
  Asking emails a holder who has an account: nothing is sent, the email shows here.

Use a private window for a second person.
Ctrl+C stops both.`);
