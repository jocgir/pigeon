// The group rules come from descaps-common. When that repository sits next to this one, the copy must be
// identical: change descaps-common, then copy again (node ../descaps-common/scripts/copy.mjs .).
// TODO: commun/ is still the older copy (descaps-commun). Once it is replaced by common/groups/, this test runs.
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const script = '../descaps-common/scripts/copy.mjs';
const skip = !existsSync(script) ? 'descaps-common is not next to this repository'
  : !existsSync('common/groups') ? 'commun/ is not yet replaced by common/groups/'
  : false;
test('the copy of the shared group code is up to date', { skip }, () => {
  execFileSync('node', [script, '.', '--check'], { stdio: 'pipe' });
});
