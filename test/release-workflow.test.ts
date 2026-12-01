import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const workflow = new URL('../.github/workflows/publish-0.4.0.yml', import.meta.url);
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');

// Exercise the inline release checks directly with local fixture files.
function runCheck(marker: string, cwd: string, env: Record<string, string>, ...args: string[]) {
  assert.ok(existsSync(workflow), 'v0.4.0 release workflow must exist');
  const source = readFileSync(workflow, 'utf8').replaceAll('\r\n', '\n');
  const block = new RegExp(`<<'${marker}'\\n([\\s\\S]*?)^ +${marker}$`, 'm').exec(source);
  assert.ok(block, `missing workflow check ${marker}`);
  return spawnSync(process.execPath, ['--input-type=module', '-', ...args], {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', input: block[1],
  });
}

test('release gate requires the exact complete default TAP count in one summary', t => {
  const root = mkdtempSync(join(tmpdir(), 'release-tap-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const log = join(root, 'test.log');
  const good = '1..4\n# tests 4\n# suites 0\n# pass 4\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 10.2\n';
  function check(summary: string) {
    writeFileSync(log, 'TAP version 13\n' + summary);
    return runCheck('VERIFY_TESTS', root, { REVIEWED_TEST_COUNT: '4' }, log);
  }
  const pass = check(good);
  assert.equal(pass.status, 0, pass.stderr);
  const badCounts = ['tests', 'pass'].map(key => good.replace(`# ${key} 4`, `# ${key} 3`));
  const nonzero = ['fail', 'cancelled', 'skipped', 'todo'].map(key => good.replace(`# ${key} 0`, `# ${key} 1`));
  for (const bad of [...badCounts, ...nonzero, good.replace('# skipped 0\n', ''), good + good]) {
    assert.notEqual(check(bad).status, 0, bad);
  }
});

test('release transfer binds the exact six asset names, bytes, notes and source commit', t => {
  const root = mkdtempSync(join(tmpdir(), 'release-transfer-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'release', 'dist');
  mkdirSync(dist, { recursive: true });
  const notes = 'Reviewed notes\n';
  writeFileSync(join(root, 'release', 'RELEASE.md'), notes);
  const commit = 'a'.repeat(40);
  const tree = 'b'.repeat(40);
  const files: Record<string, string> = {
    'package.zip': 'frontend',
    'bridge-companion.zip': 'companion',
    'siyuan-ai-collab-0.4.0-source.zip': 'source',
    'package-manifest.json': JSON.stringify({
      name: 'siyuan-ai-collab', version: '0.4.0', track: 'shared-service',
      plugin: { file: 'package.zip', sha256: sha256('frontend') },
      companion: { file: 'bridge-companion.zip', sha256: sha256('companion') },
    }),
    'source-manifest.json': JSON.stringify({
      repository: 'https://github.com/chings-yan/siyuan-ai-work', commit, tree, version: '0.4.0', license: 'AGPL-3.0-only',
    }),
  };
  for (const [name, value] of Object.entries(files)) writeFileSync(join(dist, name), value);
  const sums = Object.entries(files).map(([name, bytes]) => sha256(bytes) + '  ' + name + '\n').join('');
  function check(checksums = sums, expectedCommit = commit, reviewedSums = sha256(checksums)) {
    writeFileSync(join(dist, 'SHA256SUMS'), checksums);
    return runCheck('VERIFY_TRANSFER', root, {
      EXPECTED_SHA: expectedCommit, EXPECTED_TREE: tree, REVIEWED_COPY_SHA256: sha256(notes),
      VERIFIED_SUMS_SHA256: reviewedSums,
    });
  }
  const pass = check();
  assert.equal(pass.status, 0, pass.stderr);
  const result = JSON.parse(pass.stdout) as {name: string; size: number; digest: string; state: string}[];
  assert.deepEqual(result, Object.entries({ ...files, SHA256SUMS: sums }).sort(([a], [b]) => a < b ? -1 : 1)
    .map(([name, value]) => ({ name, size: Buffer.byteLength(value), digest: 'sha256:' + sha256(value), state: 'uploaded' })));
  assert.notEqual(check(sums.replace('  package.zip', '  ../RELEASE.md')).status, 0);
  assert.notEqual(check(sums + sums.split('\n')[0] + '\n').status, 0);
  assert.notEqual(check(sums, commit, 'a'.repeat(64)).status, 0);
  assert.notEqual(check(sums, 'c'.repeat(40)).status, 0);
  writeFileSync(join(dist, 'unexpected.txt'), 'extra');
  assert.notEqual(check().status, 0);
  rmSync(join(dist, 'unexpected.txt'));
  writeFileSync(join(root, 'release', 'RELEASE.md'), 'changed notes');
  assert.notEqual(check().status, 0);
  writeFileSync(join(root, 'release', 'RELEASE.md'), notes);
  writeFileSync(join(dist, 'package.zip'), 'changed archive');
  assert.notEqual(check().status, 0);
});
