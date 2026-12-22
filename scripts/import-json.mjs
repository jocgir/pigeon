// Imports a group made elsewhere (for example extracted from Pikkado) as SQL to run on the D1 database.
//
//   node scripts/import-json.mjs group.json "Organizer's name" [https://site] [en|fr] > import.sql
//   npx wrangler d1 execute DB --local --file import.sql
//
// The JSON: { group: {name, exchange: "YYYY-MM-DD HH:MM", budget},
//   participants: [{name, in_draw}], wishes: {"Nom": [{title, description, image, image_source, links: [{url, source}], unavailable?}]} }
// The draw is « made elsewhere »: everyone declares whom they drew. People out of the draw are inactive.
// Images hosted by the old site, or kept in files next to the JSON, are shrunk and stored in the database,
// so they survive the old site; other images stay as addresses. Whatever was not put there by the list's
// owner (links and images found by someone else) is marked « suggested » until the owner confirms it.
// The language (descaps-common's DEFAULT_LANG, English, by default) is the one of the organizer's message written from the exchange's date and time.
// The organizer's link and the invitation links are written to stderr: keep them out of git.
// A couple registered as one entry (« Fanny & Guy ») becomes one participant with no member. Once the exchange is
// linked to a Potluck group, the organizer links that participant to both members (its ⋯ in the list: « Link to a
// member of the group », then « Take part together with … »; POST /api/admin/people/:id/members), even after it declared.
import { readFileSync, mkdtempSync, writeFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { DEFAULT_LANG } from 'descaps-common/i18n';

const [file, organizer, site = 'https://pigeon.descaps.ca', lang = DEFAULT_LANG] = process.argv.slice(2);
if (!file || !organizer || !['fr', 'en'].includes(lang)) {
  console.error('Usage: node scripts/import-json.mjs group.json "Organizer" [https://site] [en|fr]');
  process.exit(1);
}
const d = JSON.parse(readFileSync(file, 'utf8'));
const OWNED = new Set(['pikkado']); // what the person put on their list themselves
const OLD_HOSTS = ['www.pikkado.com'];
const MAX_IMG = 70_000; // a D1 query is limited to 100 kB

const rid = (n = 18) => Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString('base64url');
const q = v => (v == null ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const clip = (s, n) => {
  s = String(s ?? '').trim();
  return s ? s.slice(0, n) : null;
};
const now = new Date().toISOString();
const work = mkdtempSync(join(tmpdir(), 'pigeon-import-'));

/** A picture to keep in the database: fetched (old site) or read (file), shrunk to 480 px, as data:image/jpeg. */
function embed(src) {
  const raw = join(work, 'raw' + Math.random().toString(36).slice(2)),
    out = raw + '.jpg';
  if (/^https?:/.test(src)) execFileSync('curl', ['-sfL', '--max-time', '30', '-o', raw, src]);
  else {
    const p = resolve(dirname(file), src);
    if (!existsSync(p)) throw new Error('Picture not found: ' + p);
    writeFileSync(raw, readFileSync(p));
  }
  for (const quality of [75, 60, 45]) {
    execFileSync('sips', ['-Z', '480', '-s', 'format', 'jpeg', '-s', 'formatOptions', String(quality), raw, '--out', out], {
      stdio: 'pipe',
    });
    const b64 = readFileSync(out).toString('base64');
    if (b64.length < MAX_IMG) return 'data:image/jpeg;base64,' + b64;
  }
  throw new Error('Picture too large: ' + src);
}
function image(w) {
  if (!w.image) return null;
  const old = !/^https?:/.test(w.image) || OLD_HOSTS.includes(new URL(w.image).hostname);
  if (!old) return w.image;
  try {
    return embed(w.image);
  } catch (e) {
    console.error(`! ${w.title}: ${e.message}`);
    return null;
  }
}

const [date, time] = String(d.group.exchange || '').split(' ');
const g = { id: rid(9), admin: rid(), join: rid(9) };
const sql = [];
const day = date && new Date(date + 'T12:00').toLocaleDateString(lang === 'en' ? 'en-CA' : 'fr-CA', { day: 'numeric', month: 'long' });
const message = !time ? null : lang === 'en' ? `Exchange on ${day} at ${time}.` : `Échange le ${day} à ${time.replace(':', ' h ')}.`;
sql.push(
  `INSERT INTO groups (id,admin,join_code,name,date,budget,message,opts,created) VALUES (${[g.id, g.admin, g.join, d.group.name, date || null, d.group.budget ? `${d.group.budget} $` : null, message, JSON.stringify({ manualDraw: true, openJoin: false }), now].map(q).join(',')});`,
);

const people = d.participants.map((p, i) => ({
  ...p,
  id: rid(9),
  admin: p.name === organizer,
  token: p.name === organizer ? rid() : null,
  invite: p.name === organizer ? null : rid(12),
  pos: i,
}));
if (!people.some(p => p.admin)) {
  console.error(`The organizer « ${organizer} » is not among the participants.`);
  process.exit(1);
}
for (const p of people) {
  sql.push(
    `INSERT INTO people (id,group_id,name,invite,token,active,is_admin,joined,pos) VALUES (${[p.id, g.id, p.name, p.invite, p.token, p.in_draw ? 1 : 0, p.admin ? 1 : 0, p.admin ? now : null, p.pos].map(q).join(',')});`,
  );
  (d.wishes[p.name] || []).forEach((w, i) => {
    const links = (w.links || []).map(l => (OWNED.has(l.source) ? { url: l.url } : { url: l.url, suggested: true }));
    const img = image(w);
    const note = clip(
      [w.unavailable ? (lang === 'en' ? '(Maybe no longer sold in stores.)' : '(Peut-être plus offert en magasin.)') : '', w.description]
        .filter(Boolean)
        .join(' '),
      400,
    );
    sql.push(
      `INSERT INTO wishes (id,person,title,links,image,image_suggested,note,pos,created) VALUES (${[rid(9), p.id, clip(w.title, 140), JSON.stringify(links), img, img && !OWNED.has(w.image_source) ? 1 : 0, note, i, now].map(q).join(',')});`,
    );
  });
}
process.stdout.write(sql.join('\n') + '\n');

const base = site.replace(/\/$/, '');
console.error(`Organizer: ${base}/#admin=${g.admin}`);
console.error(`My space:  ${base}/#me=${people.find(p => p.admin).token}`);
for (const p of people.filter(p => p.invite && p.in_draw)) console.error(`${p.name.padEnd(28)} ${base}/#invite=${p.invite}`);
