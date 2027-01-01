import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeArchive, prepareDistribution, safeArchivePath, sha256, verifyProgramZipPaths, verifyZip, writeArtifact, zipFiles } from './package.mjs';

const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const reviewedBinary = new Map([
  ['assets/ocr/chi_sim.traineddata', 'a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730'],
  ['assets/ocr/eng.traineddata', '7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'],
  ['test/fixtures/shot-ocr.png', '39c8481507f67c2c948b8bdb0857a6de0b908c1bf60a60d4b23f26b245c72eca'],
]);
const shotSource = [
  'scripts/shot/build.mjs', 'scripts/shot/capabilities.mjs', 'scripts/shot/capture.mjs',
  'scripts/shot/core.mjs', 'scripts/shot/desktop.cjs', 'scripts/shot/duxing-mapping.mjs',
  'scripts/shot/ocr-entry.mjs', 'scripts/shot/ocr-node.mjs', 'scripts/shot/surface.cjs',
  'scripts/shot/wire.mjs', 'assets/ocr/LICENSE-tessdata-fast', 'assets/ocr/README.md',
  'assets/ocr/SHA256SUMS', 'src/screenshot/commit.ts', 'src/screenshot/controller.ts',
  'test/task-create-contract.ts', ...reviewedBinary.keys(),
];
const publicFiles = new Set([
  ...shotSource,
  '.gitignore', 'README.md', 'LICENSE', 'LICENSE-LEGACY.md', 'PRIVACY.md', 'THIRD-PARTY-NOTICES.md', 'CHANGELOG.md', 'RELEASE.md', 'package.json', 'package-lock.json',
  'plugin.json', 'tsconfig.json', 'icon.png', 'preview.png', 'assets/icon.svg', 'docs/BRIDGE-SETUP.md', 'docs/WORKBENCH-GUIDE.md', 'src/work/local-journal.ts',
  'licenses/simple-mind-map-MIT.txt', 'licenses/epub-ZIP-notices.txt', 'test/fixtures/reader-map-quality-samples.json', 'test/fixtures/reader-map-quality-holdout.json',
  'test/fixtures/release-copy-0410.md', 'test/fixtures/release-copy-0411.md', 'test/fixtures/release-copy-0412.md', 'test/fixtures/release-manifest-0412.json', 'test/fixtures/release-copy-0413.md', 'test/fixtures/release-manifest-0413.json', 'test/fixtures/release-copy-0421.md', 'test/fixtures/release-manifest-0421.json', 'test/fixtures/release-copy-0425.md', 'test/fixtures/release-manifest-0425.json', 'test/fixtures/release-copy-0430.md', 'test/fixtures/release-manifest-0430.json', 'test/fixtures/release-copy-0431.md', 'test/fixtures/release-manifest-0431.json', 'test/fixtures/release-copy-0432.md', 'test/fixtures/release-manifest-0432.json', 'test/fixtures/release-copy-0433.md', 'test/fixtures/release-manifest-0433.json', 'test/hermes-local-auto.test.ts', 'test/shared-ui-fixture.ts', 'test/studio-projection-fixture.ts', 'test/helpers/public-upgrade-host.ts',
  'test/fixtures/release-copy-0443.md', 'test/fixtures/release-manifest-0443.json',
  'test/fixtures/release-copy-0451.md', 'test/fixtures/release-manifest-0451.json',
  'test/fixtures/release-copy-0452.md', 'test/fixtures/release-manifest-0452.json',
  'test/fixtures/release-copy-0454.md', 'test/fixtures/release-manifest-0454.json',
  'test/fixtures/release-copy-0458.md', 'test/fixtures/release-manifest-0458.json',
  'test/fixtures/release-copy-0460.md', 'test/fixtures/release-manifest-0460.json',
  'test/fixtures/release-copy-0461.md', 'test/fixtures/release-manifest-0461.json',
  'test/fixtures/release-copy-0471.md', 'test/fixtures/release-manifest-0471.json',
  'test/fixtures/release-copy-0480.md', 'test/fixtures/release-manifest-0480.json', 'test/fixtures/release-copy-0484.md', 'test/fixtures/release-manifest-0484.json',
  'test/fixtures/desktop-monitor.mjs', 'test/fixtures/release-copy-0437.md', 'test/fixtures/release-manifest-0437.json',
  'test/helpers/todo-billing.ts', 'test/helpers/decision.ts', 'test/helpers/desktop-entry.ts', 'test/helpers/reader-a2a-fixture.ts', 'test/helpers/reader-ai-fixture.ts', 'test/helpers/reader-native-fixture.ts', 'test/helpers/reader-pdf-fixture.ts', 'test/helpers/reader-epub-fixture.ts',
  ...['publish-0.3.25', 'publish-0.3.26', 'publish-0.3.27', 'refresh-release-copy-0.3.27',
    'publish-0.3.28', 'publish-0.3.29', 'publish-0.4.0', 'publish-0.4.8', 'publish-0.4.9', 'publish-0.4.10', 'publish-0.4.11', 'publish-0.4.12', 'publish-0.4.13', 'publish-0.4.21', 'publish-0.4.25', 'publish-0.4.30', 'publish-0.4.31', 'publish-0.4.32', 'publish-0.4.33', 'publish-0.4.37', 'publish-0.4.43', 'publish-0.4.51', 'publish-0.4.52', 'publish-0.4.54', 'publish-0.4.58', 'publish-0.4.60', 'publish-0.4.61', 'publish-0.4.71', 'publish-0.4.80', 'publish-0.4.84', 'publish-0.4.86', 'publish-0.4.87', 'publish-0.4.95', 'publish-0.4.96', 'publish-0.4.97'].map(name => '.github/workflows/' + name + '.yml'),
  ...['bridge.env.example', 'hermes-serve.env.example', 'prepare-bridge.cmd', 'start-bridge.cmd', 'reader-map-eval.ts',
    'bridge-supervisor.mjs.d.mts', 'bridge-supervisor.mjs.d.ts', 'bridge.mjs.d.mts', 'bridge.mjs.d.ts',
    'diagnose-task-read.d.mts', 'reader-document-analysis.d.mts', 'reader-map-a2a-protocol.d.mts', 'reader-map-passages.d.mts',
  ].map(name => 'scripts/' + name),
  ...['bridge-chat-store', 'bridge-config', 'bridge-metadata', 'bridge-supervisor', 'bridge', 'desktop-bridge', 'chat-codex', 'codex-subscription', 'chat-model-routes', 'diagnose-hermes-read',
    'diagnose-task-read', 'diagnose-reader-connection', 'bridge-private-file',
    'hermes-bot-rooms', 'hermes-bot-rooms-pending', 'hermes-connections', 'hermes-gateway-client',
    'hermes-history-snapshot', 'hermes-local-gateway', 'hermes-native-channel', 'hermes-model-settings', 'hermes-serve-launcher', 'hermes-session-run-record', 'hermes-session-runs',
    'desktop-runtime', 'model-api-wire', 'package', 'pair', 'prepare-pdf-test-runtime', 'provider-model-discovery', 'reader-api-identity', 'reader-api-settings', 'reader-hermes-studio', 'reader-hermes-serve', 'reader-map-a2a', 'reader-map-a2a-protocol', 'reader-map-a2a-store',
    'reader-map-passages', 'reader-codex', 'reader-model-completions', 'reader-document-analysis', 'reader-learning-contract', 'reader-reasoning', 'release-artifacts', 'studio-client'].map(name => 'scripts/' + name + '.mjs'),
]);
function publicSource(path) {
  if (!safeArchivePath(path)) return false;
  if (publicFiles.has(path)) return true;
  if (/(?:^|[./-])(?:private|internal|cache|backups?|handoff|credentials?|secrets?|tokens?|local|dist|node_modules)(?:[./-]|$)/i.test(path)) return false;
  return /^src\/(?:(?:knowledge|model-chat|reader|task|todos|types|work)\/)?[a-z][a-z0-9-]*(?:\.d)?\.ts$/.test(path) ||
    path === 'src/styles.css' || /^test\/[a-z][a-z0-9-]*\.test\.ts$/.test(path);
}
function git(root, args) {
  const result = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], {cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024});
  if (result.error || result.status !== 0) throw new Error('Release source Git read failed: ' + (result.error?.message || result.stderr));
  return result.stdout;
}
async function regularFile(path) {
  if (!(await lstat(path)).isFile()) throw new Error('Release inputs and outputs must be regular files without links');
  return readFile(path);
}
function checkText(path, bytes) {
  if (reviewedBinary.has(path)) {
    if (sha256(bytes) !== reviewedBinary.get(path)) throw Error('Unreviewed binary resource: ' + path);
    return;
  }
  if (path === 'preview.png') {
    if (bytes.length > 512 * 1024 || sha256(bytes) !== 'd9e37f9ea0895c3a0390d1cc1b1bd8c0d68489bdacc98f0f4706bbb474194489') throw new Error('Unreviewed marketplace preview');
    return;
  }
  if (path === 'icon.png') {
    if (!bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) || bytes.length > 65536) throw new Error('Invalid public marketplace icon');
    return;
  }
  try {
    const decoded = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(decoded)) throw new Error();
  } catch {
    throw new Error('Binary content is not permitted in public text source: ' + path);
  }
}

async function sourceSnapshot(root) {
  // Validate the index separately so staged links, submodules and conflicts are rejected before any reads.
  for (const row of git(root, ['ls-files', '--stage', '-z']).split('\0').filter(Boolean)) {
    if (!/^100(?:644|755) [a-f0-9]{40} 0\t/s.test(row)) throw new Error('Tracked source must have a regular file mode without links');
  }
  if (git(root, ['status', '--porcelain', '--untracked-files=no']).trim()) throw new Error('Uncommitted tracked source changes cannot be released');
  const commit = git(root, ['rev-parse', '--verify', 'HEAD^{commit}']).trim();
  const tree = git(root, ['rev-parse', '--verify', commit + '^{tree}']).trim();
  if (![commit, tree].every(value => /^[a-f0-9]{40}$/.test(value))) throw new Error('Invalid public Git identity');

  const entries = new Map(), modes = new Map(), files = [];
  const directories = new Set(), windowsNames = new Set();
  for (const row of git(root, ['ls-tree', '-rz', '--full-tree', commit]).split('\0').filter(Boolean)) {
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/s.exec(row);
    if (!match) throw new Error('Tracked source must have a regular file mode without links');
    const [, mode, blob, path] = match;
    if (!publicSource(path)) throw new Error('Tracked private or non-public source path is not allowed: ' + path);
    if (windowsNames.has(path.toLowerCase())) throw new Error('Public source paths collide on Windows: ' + path);
    windowsNames.add(path.toLowerCase());
    let parent = root;
    for (const part of path.split('/').slice(0, -1)) {
      parent = join(parent, part);
      if (!directories.has(parent) && !(await lstat(parent)).isDirectory()) throw new Error('Source directory must not be a link');
      directories.add(parent);
    }
    const bytes = await regularFile(join(root, path));
    const gitBlob = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    if (gitBlob !== blob) throw new Error('Tracked source bytes changed: ' + path);
    checkText(path, bytes);
    entries.set(path, bytes);
    modes.set(path, mode);
    files.push({path, mode, bytes: bytes.length, sha256: sha256(bytes)});
  }
  return {commit, tree, entries, modes, files};
}

async function rebuildFromSnapshot(root, entries) {
  const clean = await mkdtemp(join(tmpdir(), 'siyuan-release-source-'));
  try {
    for (const [path, bytes] of entries) {
      const target = join(clean, path);
      await mkdir(dirname(target), {recursive: true});
      await writeFile(target, bytes);
    }
    // esbuild preserves the in-project dependency names, including on Windows junctions.
    await symlink(await realpath(join(root, 'node_modules')), join(clean, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
    return await prepareDistribution(clean, new Set(entries.keys()));
  } catch (error) {
    throw new Error('Clean tracked source build failed: ' + error.message, {cause: error});
  } finally {
    await rm(clean, {recursive: true, force: true});
  }
}

export async function createReleaseArtifacts(root = scriptRoot) {
  root = resolve(root);
  // A private checkout must never enter the historic source-export path.
  const policy = await lstat(join(root, 'internal/release-policy.json')).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (policy) throw new Error('Private development tree. Use npm run rehearse. Source export is disabled.');
  const {commit, tree, entries, modes, files} = await sourceSnapshot(root);
  const buildScripts = ['scripts/package.mjs', 'scripts/release-artifacts.mjs', 'scripts/desktop-runtime.mjs'];
  for (const name of [...buildScripts, 'tsconfig.json', 'package.json', 'package-lock.json', 'plugin.json', 'README.md', 'RELEASE.md', 'LICENSE', 'icon.png', 'preview.png', 'src/index.ts',
    'docs/BRIDGE-SETUP.md', 'docs/WORKBENCH-GUIDE.md', 'licenses/simple-mind-map-MIT.txt', '.github/workflows/publish-0.4.84.yml']) {
    if (!entries.has(name)) throw new Error('Required public source is not tracked: ' + name);
  }
  for (const name of buildScripts) {
    if (!(await regularFile(join(scriptRoot, name))).equals(entries.get(name))) throw new Error('Packaging tool differs from the tracked release source: ' + name);
  }
  if (!entries.get('README.md').equals(entries.get('RELEASE.md'))) throw new Error('README.md and RELEASE.md must be byte-identical');
  const pkg = JSON.parse(entries.get('package.json'));
  const plugin = JSON.parse(entries.get('plugin.json'));
  if (pkg.name !== 'siyuan-ai-collab' || !['0.4.84','0.4.86','0.4.87','0.4.95','0.4.96', '0.4.97'].includes(pkg.version) || plugin.name !== pkg.name || plugin.version !== pkg.version || plugin.preview !== 'preview.png' ||
      plugin.author !== 'chings-yan' || plugin.url !== 'https://github.com/chings-yan/siyuan-ai-work' || pkg.license !== 'AGPL-3.0-only') {
    throw new Error('Official release identity, version or license differs from public source');
  }
  if (['0.4.86', '0.4.87', '0.4.95', '0.4.96', '0.4.97'].includes(pkg.version)) for (const name of ['LICENSE-LEGACY.md', 'PRIVACY.md', 'THIRD-PARTY-NOTICES.md', '.github/workflows/publish-' + pkg.version + '.yml']) {
    if (!entries.has(name)) throw new Error('Required public license and privacy file not tracked: ' + name);
  }
  if (['0.4.95', '0.4.96', '0.4.97'].includes(pkg.version)) for (const name of shotSource) {
    if (!entries.has(name)) throw Error('Required public screenshot source not tracked: ' + name);
  }
  const dist = join(root, 'dist');
  if (!(await lstat(dist)).isDirectory()) throw new Error('Release dist must be a regular project directory');
  const manifestBytes = await regularFile(join(dist, 'package-manifest.json'));
  const manifest = JSON.parse(manifestBytes);
  if (manifest.name !== pkg.name || manifest.version !== pkg.version || manifest.track !== 'shared-service') throw new Error('Package manifest identity differs from source');
  const programs = [['plugin', 'package.zip'], ['companion', 'bridge-companion.zip']];
  const artifacts = new Map();
  for (const [part, name] of programs) {
    const bytes = await regularFile(join(dist, name));
    if (manifest[part]?.file !== name || sha256(bytes) !== manifest[part]?.sha256) throw new Error('Package SHA-256 checksum differs from manifest: ' + name);
    await verifyProgramZipPaths(bytes);
    artifacts.set(name, bytes);
  }
  const rebuilt = await rebuildFromSnapshot(root, entries);
  const expected = {name: rebuilt.name, version: rebuilt.version, track: rebuilt.track};
  for (const [part, name] of programs) {
    const bytes = artifacts.get(name);
    await verifyZip(bytes, rebuilt[part]);
    if (!bytes.equals(await zipFiles(rebuilt[part]))) throw new Error('Compressed package bytes differ from the clean source build: ' + name);
    expected[part] = describeArchive(name, rebuilt[part], bytes);
  }
  if (!manifestBytes.equals(json(expected))) throw new Error('Package manifest differs from actual, source-verified archive contents');
  artifacts.set('package-manifest.json', manifestBytes);

  const sourceName = `siyuan-ai-collab-${pkg.version}-source.zip`;
  const sourceBytes = await zipFiles(entries, modes);
  await verifyZip(sourceBytes, entries, modes);
  const sourceManifest = json({version: pkg.version, license: pkg.license, repository: plugin.url, commit, tree, files});
  const outputs = [[sourceName, sourceBytes], ['source-manifest.json', sourceManifest]];
  for (const name of [...outputs.map(([name]) => name), 'SHA256SUMS']) {
    try {
      if (!(await lstat(join(dist, name))).isFile()) throw new Error('Release outputs must be regular files without links');
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  for (const [name, bytes] of outputs) {
    await writeArtifact(join(dist, name), bytes);
    artifacts.set(name, bytes);
  }
  const assets = ['package.zip', 'bridge-companion.zip', sourceName, 'package-manifest.json', 'source-manifest.json'];
  const checksums = [];
  for (const name of assets) {
    const readback = await regularFile(join(dist, name));
    if (!readback.equals(artifacts.get(name))) throw new Error('Release artifact changed before checksumming: ' + name);
    checksums.push(sha256(readback) + '  ' + name);
  }
  const sums = Buffer.from(checksums.join('\n') + '\n');
  await writeArtifact(join(dist, 'SHA256SUMS'), sums);
  if (!(await regularFile(join(dist, 'SHA256SUMS'))).equals(sums)) throw new Error('SHA256SUMS write verification failed');
  return {version: pkg.version, commit, tree, sourceFiles: files.length, assets: [...assets, 'SHA256SUMS']};
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await createReleaseArtifacts(process.argv[2] || scriptRoot)));
}
