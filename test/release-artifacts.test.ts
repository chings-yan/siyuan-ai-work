import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, writeFile, mkdir, mkdtemp, rm, chmod, symlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import JSZip from 'jszip';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(project, '.cache');
const command = join(project, 'scripts/release-artifacts.mjs');
const hash = (bytes: Uint8Array | string) => createHash('sha256').update(bytes).digest('hex');
function git(root: string, args: string[], input?: string) {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', '-c', 'user.name=Public release fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: root, encoding: 'utf8', input, windowsHide: true });
  assert.equal(result.status, 0, result.stderr || String(result.error));
  return result.stdout.trim();
}
async function fixture() {
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(join(cache, 'release-fixture-'));
  const pkg = {name: 'siyuan-ai-collab', version: '0.4.84', license: 'AGPL-3.0-only', dependencies: {'simple-mind-map': '0.14.0-fix.3', 'socket.io-client': '^4.8.3'}};
  const plugin = {name: pkg.name, version: pkg.version, icon: 'icon.png', preview: 'preview.png', author: 'chings-yan', url: 'https://github.com/chings-yan/siyuan-ai-work',
    minAppVersion: '3.8.4', backends: ['windows'], frontends: ['desktop']};
  const lock = JSON.parse(await readFile(join(project, 'package-lock.json'), 'utf8'));
  for (const part of [lock, lock.packages['']]) { part.name = pkg.name; part.version = pkg.version; }
  const sources: Record<string, Uint8Array | string> = {
    '.gitignore': 'dist/\nnode_modules/\n.cache/\n.env\nprivate/\n',
    'README.md': '# Public fixture\n', 'RELEASE.md': '# Public fixture\n', 'LICENSE': await readFile(join(project, 'LICENSE')),
    'package.json': JSON.stringify(pkg), 'package-lock.json': JSON.stringify(lock), 'plugin.json': JSON.stringify(plugin),
    'icon.png': await readFile(join(project, 'icon.png')),
    'preview.png': await readFile(join(project, 'preview.png')),
    'licenses/simple-mind-map-MIT.txt': await readFile(join(project, 'licenses/simple-mind-map-MIT.txt')),
    'tsconfig.json': '{}',
    'src/example.ts': 'export const publicSource = true;\n',
    'src/index.ts': "export const loadMindMap = () => import('simple-mind-map/index.js'); export * from './example'; export * from './model-chat/contracts'; export * from './reader/pdf-question'; export const loadPdf = (specifier) => import(specifier);",
    'src/model-chat/contracts.ts': "export type ModelChatScope = 'work' | 'reader';",
    'src/reader/pdf-question.ts': "export {pdfRange} from './pdf-range'; export {pdfText} from './pdf-text';",
    'src/reader/pdf-range.ts': "export const pdfRange = [1, 2];",
    'src/reader/pdf-text.ts': "export const pdfText = 'synthetic PDF text';",
    'test/reader-pdf-questions.test.ts': "import {pdfRange, pdfText} from '../src/reader/pdf-question';\n",
    'scripts/prepare-pdf-test-runtime.mjs': "export const testRuntime = 'synthetic pinned PDF parser';",
    'test/pdf-test-runtime.test.ts': "import {testRuntime} from '../scripts/prepare-pdf-test-runtime.mjs';\n",
    'scripts/bridge.mjs': "export {io} from 'socket.io-client'; export * from './chat-model-routes.mjs'; export {discover} from './provider-model-discovery.mjs'; export const version = __SAC_BRIDGE_VERSION__;",
    'scripts/chat-model-routes.mjs': "export {modelChat} from './chat-codex.mjs'; export {complete} from './model-api-wire.mjs';",
    'scripts/chat-codex.mjs': "export const modelChat = 'synthetic-packaging-fixture';",
    'scripts/model-api-wire.mjs': "export const complete = 'synthetic-wire-fixture';",
    'scripts/provider-model-discovery.mjs': "export const discover = 'synthetic-discovery-fixture';",
    'scripts/pair.mjs': 'export const pair = true;', 'scripts/bridge-supervisor.mjs': 'export const supervisor = true;',
    'scripts/hermes-serve-launcher.mjs': 'export const launcher = true;', 'scripts/bridge.env.example': '# Public defaults\n',
    'scripts/hermes-serve.env.example': '# Optional server defaults\n',
    'scripts/prepare-bridge.cmd': '@echo off\r\n', 'scripts/start-bridge.cmd': '@echo off\r\n',
    'docs/BRIDGE-SETUP.md': '# Public companion\n', 'docs/WORKBENCH-GUIDE.md': '# Public Workbench PDF guide\n',
    ...Object.fromEntries(['publish-0.3.25', 'publish-0.3.26', 'publish-0.3.27', 'refresh-release-copy-0.3.27',
      'publish-0.3.28', 'publish-0.3.29', 'publish-0.4.0', 'publish-0.4.8', 'publish-0.4.9', 'publish-0.4.10', 'publish-0.4.11', 'publish-0.4.12', 'publish-0.4.13', 'publish-0.4.21', 'publish-0.4.25', 'publish-0.4.30', 'publish-0.4.31', 'publish-0.4.32', 'publish-0.4.33', 'publish-0.4.37', 'publish-0.4.43', 'publish-0.4.51', 'publish-0.4.52', 'publish-0.4.54', 'publish-0.4.58', 'publish-0.4.60', 'publish-0.4.61', 'publish-0.4.71', 'publish-0.4.80', 'publish-0.4.84'].map(name => ['.github/workflows/' + name + '.yml', 'name: fixture\n'])),
    'scripts/package.mjs': await readFile(join(project, 'scripts/package.mjs')),
    'scripts/desktop-runtime.mjs': await readFile(join(project, 'scripts/desktop-runtime.mjs')),
    'scripts/release-artifacts.mjs': await readFile(command),
  };
  for (const [path, bytes] of Object.entries(sources)) {
    await mkdir(dirname(join(root, path)), {recursive: true});
    await writeFile(join(root, path), bytes);
  }
  await chmod(join(root, 'scripts/pair.mjs'), 0o755);
  await symlink(join(project, 'node_modules'), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const built = spawnSync(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root, encoding: 'utf8', timeout: 20000});
  assert.equal(built.status, 0, built.stderr);
  git(root, ['init', '--initial-branch=main']);
  git(root, ['add', '--', ...Object.keys(sources)]);
  git(root, ['update-index', '--chmod=+x', 'scripts/pair.mjs']);
  git(root, ['commit', '-m', 'Public source fixture']);
  await writeFile(join(root, '.env'), 'PRIVATE_UNTRACKED_FIXTURE=not-a-real-secret\n');
  await mkdir(join(root, 'private'));
  await writeFile(join(root, 'private/state.json'), '{"synthetic":true}');
  return { root, sources, commit: git(root, ['rev-parse', 'HEAD']) };
}
function run(root: string, timezone = 'UTC') {
  return spawnSync(process.execPath, [command, root], {cwd: project, encoding: 'utf8', timeout: 20000, windowsHide: true, env: {...process.env, TZ: timezone}});
}
async function cleanup(root: string) {
  assert.match(relative(cache, root), /^release-fixture-[^\\/]+$/);
  await rm(root, { recursive: true, force: true });
}
async function rejects(root: string, expected: RegExp) {
  const result = run(root);
  assert.notEqual(result.status, 0, 'Unsafe inputs must stop source release generation');
  assert.match(result.stderr, expected);
  await assert.rejects(readFile(join(root, 'dist/siyuan-ai-collab-0.4.84-source.zip')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(root, 'dist/source-manifest.json')), { code: 'ENOENT' });
  await assert.rejects(readFile(join(root, 'dist/SHA256SUMS')), { code: 'ENOENT' });
}

test('release artifacts contain only exact tracked source and six verifiable release files', async () => {
  const { root, sources, commit } = await fixture();
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr || String(result.error));
    const zip = await JSZip.loadAsync(await readFile(join(root, 'dist/siyuan-ai-collab-0.4.84-source.zip')), { checkCRC32: true });
    assert.deepEqual(Object.keys(zip.files).sort(), Object.keys(sources).sort());
    for (const [path, bytes] of Object.entries(sources)) assert.deepEqual(await zip.file(path)!.async('nodebuffer'), Buffer.from(bytes));
    const manifest = JSON.parse(await readFile(join(root, 'dist/source-manifest.json'), 'utf8'));
    assert.equal(manifest.commit, commit);
    assert.equal(manifest.tree, git(root, ['rev-parse', 'HEAD^{tree}']));
    for (const entry of manifest.files) {
      const mode = entry.path === 'scripts/pair.mjs' ? '100755' : '100644';
      assert.equal(entry.mode, mode);
      assert.equal(zip.file(entry.path)!.unixPermissions, Number.parseInt(mode, 8));
      assert.equal(zip.file(entry.path)!.date.toISOString(), '1980-01-01T00:00:00.000Z');
    }
    assert.equal(manifest.version, '0.4.84');
    assert.equal(manifest.license, 'AGPL-3.0-only');
    assert.deepEqual(manifest.files.map((entry: any) => entry.path).sort(), Object.keys(sources).sort());
    for (const entry of manifest.files) { assert.equal(entry.sha256, hash(sources[entry.path])); assert.equal(entry.bytes, Buffer.byteLength(sources[entry.path])); }
    const sums = (await readFile(join(root, 'dist/SHA256SUMS'), 'utf8')).trim().split('\n');
    assert.equal(sums.length, 5);
    const names = [];
    for (const line of sums) { const match = /^([a-f0-9]{64})  ([a-zA-Z0-9.-]+)$/.exec(line); assert.ok(match); names.push(match[2]); assert.equal(match[1], hash(await readFile(join(root, 'dist', match[2])))); }
    assert.deepEqual(names.sort(), ['bridge-companion.zip', 'package-manifest.json', 'package.zip', 'siyuan-ai-collab-0.4.84-source.zip', 'source-manifest.json'].sort());
    const pluginArchive = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')));
    const companionArchive = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
    assert.deepEqual(await pluginArchive.file('preview.png')!.async('nodebuffer'), await zip.file('preview.png')!.async('nodebuffer'));
    assert.deepEqual(await pluginArchive.file('README.md')!.async('nodebuffer'), await zip.file('README.md')!.async('nodebuffer'));
    assert.deepEqual(await companionArchive.file('README.md')!.async('nodebuffer'), await zip.file('README.md')!.async('nodebuffer'));
    assert.deepEqual(await zip.file('README.md')!.async('nodebuffer'), await zip.file('RELEASE.md')!.async('nodebuffer'));
    const setupFile = companionArchive.file('BRIDGE-SETUP.md');
    assert.ok(setupFile, 'The companion must retain a separate complete installation guide');
    const setup = await setupFile.async('nodebuffer');
    const sourceSetup = await zip.file('docs/BRIDGE-SETUP.md')!.async('nodebuffer');
    assert.deepEqual(setup.subarray(setup.length - sourceSetup.length), sourceSetup);
    assert.match(setup.toString('utf8'), /^# Bridge Companion\n\n插件：siyuan-ai-collab  \n版本：0\.4\.84  \n发布轨道：shared-service/);
  } finally { await cleanup(root); }
});
test('two clean Git checkouts in different time zones produce six byte-identical release assets', async () => {
  const {root} = await fixture();
  const checkouts: string[] = [];
  try {
    for (const timezone of ['Pacific/Honolulu', 'Asia/Tokyo']) {
      const checkout = await mkdtemp(join(cache, 'release-fixture-'));
      checkouts.push(checkout);
      git(root, ['clone', '--no-local', '--', root, checkout]);
      await symlink(join(project, 'node_modules'), join(checkout, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
      const build = spawnSync(process.execPath, [join(checkout, 'scripts/package.mjs')], {cwd: checkout, encoding: 'utf8', timeout: 20000, env: {...process.env, TZ: timezone}});
      assert.equal(build.status, 0, build.stderr);
      const result = run(checkout, timezone);
      assert.equal(result.status, 0, result.stderr);
      const inventory = JSON.parse(result.stdout).assets;
      assert.deepEqual(inventory, ['package.zip', 'bridge-companion.zip', 'siyuan-ai-collab-0.4.84-source.zip', 'package-manifest.json', 'source-manifest.json', 'SHA256SUMS']);
      if (checkouts.length === 2) {
        for (const name of inventory) assert.deepEqual(await readFile(join(checkout, 'dist', name)), await readFile(join(checkouts[0], 'dist', name)), name);
      }
    }
  } finally {
    for (const checkout of checkouts) await cleanup(checkout);
    await cleanup(root);
  }
});
test('release artifacts reject a mistakenly tracked private environment file', async () => {
  const { root } = await fixture();
  try { git(root, ['add', '--force', '.env']); git(root, ['commit', '-m', 'Synthetic unsafe tracked fixture']); await rejects(root, /private|public source/i); }
  finally { await cleanup(root); }
});
test('release artifacts reject source bytes changed after the public commit', async () => {
  const { root } = await fixture();
  try { await writeFile(join(root, 'src/example.ts'), 'export const uncommitted = true;\n'); await rejects(root, /uncommitted|tracked.*changed/i); }
  finally { await cleanup(root); }
});
test('release artifacts reject mismatched plugin and package versions', async () => {
  const { root } = await fixture();
  try { const plugin = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8')); plugin.version = '0.3.24'; await writeFile(join(root, 'plugin.json'), JSON.stringify(plugin)); git(root, ['add', 'plugin.json']); git(root, ['commit', '-m', 'Synthetic mismatched version']); await rejects(root, /identity|version/i); }
  finally { await cleanup(root); }
});
test('release artifacts reject an incomplete project license', async () => {
  const { root } = await fixture();
  try { await writeFile(join(root, 'LICENSE'), 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\n'); git(root, ['add', 'LICENSE']); git(root, ['commit', '-m', 'Synthetic incomplete license']); await rejects(root, /license/i); }
  finally { await cleanup(root); }
});
test('release artifacts reject a ZIP altered after package manifest creation', async () => {
  const { root } = await fixture();
  try { await writeFile(join(root, 'dist/package.zip'), 'not-the-verified-package'); await rejects(root, /checksum|digest|SHA/i); }
  finally { await cleanup(root); }
});
test('release artifacts reject a tracked link mode before reading its target', async () => {
  const { root } = await fixture();
  try { const sha = git(root, ['hash-object', '-w', '--stdin'], 'outside-target'); git(root, ['update-index', '--add', '--cacheinfo', `120000,${sha},src/link.ts`]); await rejects(root, /regular|mode|link/i); }
  finally { await cleanup(root); }
});

test('release artifacts require the current publish workflow in tracked source', async () => {
  const {root} = await fixture();
  try {
    git(root, ['rm', '--', '.github/workflows/publish-0.4.84.yml']);
    git(root, ['commit', '-m', 'Omit current synthetic publish workflow']);
    await rejects(root, /required public source is not tracked: \.github\/workflows\/publish-0\.4\.84\.yml/i);
  } finally { await cleanup(root); }
});

test('release artifacts reject release copy that differs from the packaged README', async () => {
  const {root} = await fixture();
  try {
    await writeFile(join(root, 'RELEASE.md'), '# A different public release guide\n');
    git(root, ['add', '--', 'RELEASE.md']);
    git(root, ['commit', '-m', 'Mismatched synthetic release copy']);
    await rejects(root, /README\.md and RELEASE\.md must be byte-identical/i);
  } finally { await cleanup(root); }
});

test('release artifacts reject a plugin outside the supported Windows desktop platform', async () => {
  const {root} = await fixture();
  try {
    const plugin = JSON.parse(await readFile(join(root, 'plugin.json'), 'utf8'));
    for (const change of [{backends: ['windows', 'linux']}, {frontends: ['desktop', 'mobile']}, {minAppVersion: '3.0.0'}]) {
      await writeFile(join(root, 'plugin.json'), JSON.stringify({...plugin, ...change}));
      git(root, ['add', '--', 'plugin.json']);
      git(root, ['commit', '-m', 'Unsupported synthetic platform metadata']);
      const built = spawnSync(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root, encoding: 'utf8', timeout: 20000});
      if (built.status === 0) await rejects(root, /official plugin|official release/i);
      else assert.match(built.stderr, /official plugin|official release/i);
    }
  } finally { await cleanup(root); }
});

for (const [path, contents] of [
  ['src/reader/debug.exe', 'binary'],
  ['src/reader/internal/private.ts', 'export default true;'],
  ['scripts/.cache/build.mjs', 'export default true;'],
  ['src/reader/extra.ts', 'MZ\0binary'],
  ['src/model-chat/private-state.ts', 'export const state = true;'],
  ['src/reader/local-pdf-cache.ts', 'export const cache = true;'],
  ['scripts/inherit-workbench.mjs', 'export const inheritance = true;'],
  ['scripts/package-private.mjs', 'export const privatePackage = true;'],
  ['scripts/unknown-helper.mjs', 'export const unknown = true;'],
  ['docs/unknown-guide.md', '# Unreviewed public source path\n'],
  ['.github/workflows/publish-0.4.14.yml', 'name: unreviewed\n'],
] as const) {
  test(`release rejects tracked non-public source at ${path}`, async () => {
    const {root} = await fixture();
    try {
      await mkdir(dirname(join(root, path)), {recursive: true});
      await writeFile(join(root, path), contents);
      git(root, ['add', '--force', '--', path]);
      git(root, ['commit', '-m', 'Synthetic non-public source']);
      await rejects(root, /private|non-public|text|binary/i);
    } finally { await cleanup(root); }
  });
}

for (const [archive, part, entry, content, reason] of [
  ['bridge-companion.zip', 'companion', 'LICENSES/private-snapshot.dat', 'unapproved', /inventory differs/],
  ['bridge-companion.zip', 'companion', 'scripts/bridge.mjs', 'export const substituted = true;', /bytes differ from source: scripts\/bridge\.mjs/],
  ['package.zip', 'plugin', 'LICENSES/deepmerge-license.txt', null, /inventory differs/],
  ['package.zip', 'plugin', 'tools/inherit-workbench.mjs', 'export const unwanted = true;', /inventory differs/],
  ['package.zip', 'plugin', 'index.js', 'module.exports = 0;', /bytes differ from source: index\.js/],
] as const) {
  test(`release rejects a matching replacement manifest for ${archive} member ${entry}`, async () => {
    const {root} = await fixture();
    try {
      const dist = join(root, 'dist');
      const zip = await JSZip.loadAsync(await readFile(join(dist, archive)));
      const manifest = JSON.parse(await readFile(join(dist, 'package-manifest.json'), 'utf8'));
      if (content === null) {
        zip.remove(entry);
        delete manifest[part].files[entry];
      } else {
        zip.file(entry, content, {createFolders: false, date: new Date('1980-01-01T00:00:00Z'), unixPermissions: 0o100644});
        manifest[part].files[entry] = hash(content);
      }
      const forged = await zip.generateAsync({type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE', compressionOptions: {level: 6}});
      manifest[part].sha256 = hash(forged);
      await writeFile(join(dist, archive), forged);
      await writeFile(join(dist, 'package-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      await rejects(root, reason);
    } finally { await cleanup(root); }
  });
}

test('release rejects a recompressed ZIP with an accurate manifest and unchanged member bytes', async () => {
  const {root} = await fixture();
  try {
    const dist = join(root, 'dist');
    const archivePath = join(dist, 'package.zip');
    const original = await readFile(archivePath);
    const zip = await JSZip.loadAsync(original);
    const stored = await zip.generateAsync({type: 'nodebuffer', platform: 'UNIX', compression: 'STORE'});
    assert.notEqual(hash(stored), hash(original));
    const manifest = JSON.parse(await readFile(join(dist, 'package-manifest.json'), 'utf8'));
    manifest.plugin.sha256 = hash(stored);
    await writeFile(archivePath, stored);
    await writeFile(join(dist, 'package-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await rejects(root, /compressed package bytes differ/i);
  } finally { await cleanup(root); }
});

test('release requires its own tracked packaging tools and all frontend import sources', async () => {
  const {root} = await fixture();
  try {
    git(root, ['rm', '--cached', '--', 'scripts/package.mjs']);
    git(root, ['commit', '-m', 'Omit synthetic build entry from Git']);
    await rejects(root, /required public source is not tracked: scripts\/package\.mjs/i);
    const buildScript = join(root, 'scripts/package.mjs');
    const reviewed = await readFile(buildScript, 'utf8');
    await writeFile(buildScript, reviewed + '\n// Different packaging implementation\n');
    git(root, ['add', '--', 'scripts/package.mjs']);
    git(root, ['commit', '-m', 'Different synthetic packager']);
    await rejects(root, /packaging tool differs from the tracked release source/i);
    await writeFile(buildScript, reviewed);
    git(root, ['add', '--', 'scripts/package.mjs']);
    git(root, ['commit', '-m', 'Restore reviewed build entry']);
    await writeFile(join(root, 'src/local-only.ts'), "export const extra = 'not tracked';");
    const entry = join(root, 'src/index.ts');
    await writeFile(entry, await readFile(entry, 'utf8') + "\nexport * from './local-only';");
    git(root, ['add', '--', 'src/index.ts']);
    git(root, ['commit', '-m', 'Synthetic unresolved public import']);
    const built = spawnSync(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root, encoding: 'utf8', timeout: 20000});
    if (built.status === 0) await rejects(root, /untracked|build input|tracked source/i);
    else assert.match(built.stderr, /untracked|build input|tracked source/i);
  } finally { await cleanup(root); }
});
