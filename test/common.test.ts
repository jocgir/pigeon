// The group rules come from descaps-common (copied into common/). When that repository sits next to this one,
// the copy must be identical: change descaps-common, then copy again (node ../descaps-common/scripts/copy.mjs .).
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const script = '../descaps-common/scripts/copy.mjs';
test('the copy of the shared group code is up to date', { skip: !existsSync(script) && 'descaps-common is not next to this repository' }, () => {
  execFileSync('node', [script, '.', '--check'], { stdio: 'pipe' });
});
