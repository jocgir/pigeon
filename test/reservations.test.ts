// Pigeon and Pochette share the gift_ tables: Pigeon's copies of its files must not drift. Compared when both
// repositories are side by side (or POCHETTE_DIR says where it is); skipped elsewhere, as in the CI. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.POCHETTE_DIR || join(import.meta.dirname, '../../pochette');
const skip = existsSync(join(dir, 'server/reservations.ts')) ? false : 'Pochette is not here';
const here = (f: string): string => readFileSync(join(import.meta.dirname, '..', f), 'utf8');
const there = (f: string): string => readFileSync(join(dir, f), 'utf8');
/** A copy starts with two lines of comment that say so. */
const copied = (s: string): string => {
  assert.match(s, /^(\/\/|--) COPY of Pochette's /);
  return s.split('\n').slice(2).join('\n');
};

test('the reservation module is the same in both apps', { skip }, () => {
  assert.equal(copied(here('server/reservations.ts')), there('server/reservations.ts'));
});
test('the tables the tests use are those of Pochette', { skip }, () => {
  assert.equal(copied(here('test/fixtures/pochette.sql')), there('migrations/0001_initial.sql'));
  assert.equal(copied(here('test/fixtures/pochette-0002.sql')), there('migrations/0002_ask_release.sql'));
  assert.deepEqual(
    readdirSync(join(dir, 'migrations')).sort(),
    ['0001_initial.sql', '0002_ask_release.sql'],
    'a new migration of Pochette: add its copy',
  );
});
test('the shared rules are the same in both apps', { skip }, () => {
  for (const name of ['CANCEL_FREES', 'ANSWER_DAYS', 'ASK_AGAIN_DAYS']) {
    const rule = (s: string) => new RegExp(`export const ${name} = (\\w+);`).exec(s)?.[1];
    assert.ok(rule(here('server/rules.ts')), name);
    assert.equal(rule(here('server/rules.ts')), rule(there('server/rules.ts')), name);
  }
});
