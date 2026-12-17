// The group rules come from descaps-commun (copied into commun/). When that repository sits next to this one,
// the copy must be identical: change descaps-commun, then copy again (node ../descaps-commun/scripts/copier.mjs .).
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const script = '../descaps-commun/scripts/copier.mjs';
test('the copy of the shared group code is up to date', { skip: !existsSync(script) && 'descaps-commun is not next to this repository' }, () => {
  execFileSync('node', [script, '.', '--verifier'], { stdio: 'pipe' });
});
