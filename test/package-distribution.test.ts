import assert from 'node:assert/strict';
import test from 'node:test';
import { cp, mkdtemp, mkdir, readFile, writeFile, copyFile, rm, symlink, unlink, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const execute = promisify(execFile);
const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cache = join(project, '.cache');
const windowsEntries = ['prepare-bridge.cmd', 'start-bridge.cmd'];
const runtimeSources = [
  'desktop-runtime.mjs', 'desktop-bridge.mjs', 'bridge.mjs', 'bridge-supervisor.mjs', 'pair.mjs', 'bridge-config.mjs', 'bridge-metadata.mjs', 'studio-client.mjs',
  'chat-codex.mjs', 'codex-subscription.mjs', 'chat-model-routes.mjs', 'model-api-wire.mjs', 'provider-model-discovery.mjs',
  'reader-map-a2a.mjs', 'reader-map-a2a-protocol.mjs', 'reader-map-a2a-store.mjs', 'reader-map-passages.mjs', 'reader-document-analysis.mjs', 'reader-learning-contract.mjs',
  'reader-hermes-studio.mjs', 'reader-hermes-serve.mjs', 'reader-api-identity.mjs', 'reader-api-settings.mjs', 'reader-codex.mjs', 'reader-model-completions.mjs', 'reader-reasoning.mjs',
  'bridge-private-file.mjs',
  'hermes-bot-rooms.mjs', 'hermes-bot-rooms-pending.mjs',
  'hermes-session-runs.mjs', 'hermes-session-run-record.mjs', 'hermes-history-snapshot.mjs', 'hermes-model-settings.mjs',
];
async function fixture() {
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(join(cache, 'package-fixture-'));
  for (const dir of ['scripts', 'docs', 'dist', 'backups', 'private']) await mkdir(join(root, dir));
  await copyFile(join(project, 'scripts/package.mjs'), join(root, 'scripts/package.mjs'));
  await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'siyuan-ai-collab', version: '0.2.17', type: 'module' }));
  await writeFile(join(root, 'plugin.json'), JSON.stringify({ name: 'siyuan-ai-collab', version: '0.2.17' }));
  await writeFile(join(root, 'README.md'), '# Public installation guide');
  await writeFile(join(root, 'dist/index.js'), 'module.exports = class Plugin {};');
  for (const entry of ['bridge.mjs', 'bridge-supervisor.mjs', 'pair.mjs']) {
    await writeFile(join(root, 'scripts', entry), 'export const publicEntry = true;');
  }
  for (const entry of windowsEntries) {
    await writeFile(join(root, 'scripts', entry), `@echo off\r\nrem Public ${entry} fixture\r\nexit /b 0\r\n`);
  }
  await writeFile(join(root, 'scripts/bridge.env.example'), 'SIYUAN_BRIDGE_PORT=8782\n');
  await writeFile(join(root, 'docs/BRIDGE-SETUP.md'), '# Optional AI connection');
  for (const path of ['.env', 'bridge.local.json', 'private/bridge-token', 'backups/settings']) {
    await writeFile(join(root, path), 'PRIVATE_FIXTURE_MUST_NEVER_SHIP');
  }
  return root;
}
async function cleanup(root: string) {
  const rel = relative(cache, resolve(root));
  assert.match(rel, /^package-fixture-[^\\/]+$/);
  await rm(root, { recursive: true, force: true });
}

test('marketplace manifests identify the complete Windows desktop upgrade', async () => {
  const load = async (path: string) => JSON.parse(await readFile(join(project, path), 'utf8'));
  const [plugin, pkg, lock] = await Promise.all(['plugin.json', 'package.json', 'package-lock.json'].map(load));
  for (const item of [plugin, pkg, lock, lock.packages['']]) {
    assert.equal(item.name, 'siyuan-ai-collab');
    assert.equal(item.version, '0.4.97');
  }
  assert.equal(plugin.author, 'chings-yan');
  assert.deepEqual(plugin.displayName, {default: '读 · 行', 'zh-CN': '读 · 行 阅读与任务'});
  assert.ok(plugin.keywords.includes('读行'));
  assert.equal(plugin.preview, 'preview.png');
  const readme = await readFile(join(project, 'README.md'), 'utf8');
  assert.equal(readme, await readFile(join(project, 'RELEASE.md'), 'utf8'));
  const guides=await Promise.all(['WORKBENCH-GUIDE.md','BRIDGE-SETUP.md'].map(name=>readFile(join(project,'docs',name),'utf8')));
  const assets=plugin.url+'/releases/download/v'+plugin.version+'/';
  assert.ok(guides[0].includes(assets+'package.zip'));
  for(const guide of guides){
    assert.ok(guide.includes(assets+'bridge-companion.zip'));
    for(const link of guide.matchAll(/https:\/\/github\.com\/[^)\s]+\/releases\/download\/[^)\s]+/g))
      assert.ok(link[0].startsWith(assets));
  }
  const log=await readFile(join(project,'CHANGELOG.md'),'utf8');
  assert.ok(log.split('## ')[1].startsWith(plugin.version+' '));
  // Keep the approved listing and detail opening fixed. Add release notes below them.
  const card = "边读边记，与 AI 深度对话，用思维导图梳理知识，把想法变成任务，把任务排进日程。";
  const opening = "# 读 · 行\n\n**让阅读有下文，让想法有着落。**\n\n从阅读一篇文章、读懂一本书，到推进一个项目，在思源里完成从思考到行动的全过程。\n\n- **阅读**　原文与笔记并排，支持思源文档、PDF、EPUB，随时继续上次的阅读。\n- **思考**　AI 导读、多视角讨论、思维导图、抽卡复习，把读过的内容变成自己的知识。\n- **行动**　收集灵感、提取待办、日历排期、番茄专注，让每一个想法都有下一步。\n\n**阅读、笔记、任务与日程，一个工作台就够了。**";
  assert.equal(plugin.description['zh-CN'], card);
  assert.ok(readme.startsWith('# ' + plugin.displayName.default + '\n\n'));
  assert.ok(readme.startsWith(opening + '\n\n## 试着安排一次阅读\n'));
  assert.ok(readme.indexOf('\n## 版本更新\n\n### 0.4.97 ') > readme.indexOf('## 试着安排一次阅读'));
  assert.ok(readme.endsWith("[完整使用指南](https://github.com/chings-yan/siyuan-ai-work/blob/v0.4.97/docs/WORKBENCH-GUIDE.md) · [链滴反馈帖](https://ld246.com/article/1794189009556)\n"));
  assert.ok(!readme.includes(card));
  assert.equal(plugin.url, 'https://github.com/chings-yan/siyuan-ai-work');
  assert.doesNotMatch(Object.values(plugin.displayName).join(' '), /local test|本地测试/i);
  assert.equal(plugin.minAppVersion, '3.8.4');
  assert.deepEqual(plugin.backends, ['windows']);
  assert.deepEqual(plugin.frontends, ['desktop']);
});

test('packaging rejects a local-test identity before touching existing output', async () => {
  const root = await fixture();
  try {
    const identity = {name: 'siyuan-hermes-workbench', version: '0.4.8'};
    await writeFile(join(root, 'plugin.json'), JSON.stringify(identity));
    await writeFile(join(root, 'package.json'), JSON.stringify({...identity, type: 'module'}));
    await writeFile(join(root, 'scripts/inherit-workbench.mjs'), "console.log('synthetic offline helper');");
    await mkdir(join(root, 'dist/siyuan-ai-collab'));
    await writeFile(join(root, 'dist/siyuan-ai-collab/keep'), 'existing plugin bytes');
    await writeFile(join(root, 'dist/bridge-companion.zip'), 'existing companion bytes');
    await assert.rejects(execute(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root}), /identity/i);
    assert.equal(await readFile(join(root, 'dist/siyuan-ai-collab/keep'), 'utf8'), 'existing plugin bytes');
    assert.equal(await readFile(join(root, 'dist/bridge-companion.zip'), 'utf8'), 'existing companion bytes');
  } finally { await cleanup(root); }
});

async function assertCompanionIdentity(root: string, plugin: JSZip, companion: JSZip, track: 'studio-compatible' | 'shared-service') {
  const pluginInfo = JSON.parse(await plugin.file('plugin.json')!.async('string'));
  const publicFile = companion.file('companion-manifest.json');
  assert.ok(publicFile, 'Companion must identify its plugin version and release track inside the ZIP');
  const identity = JSON.parse(await publicFile.async('string'));
  assert.deepEqual(identity, { schemaVersion: 1, pluginName: pluginInfo.name, pluginVersion: pluginInfo.version, track });
  const guideName = ['0.4.8', '0.4.9', '0.4.10', '0.4.11', '0.4.12', '0.4.13', '0.4.21', '0.4.25', '0.4.30', '0.4.31', '0.4.32', '0.4.33', '0.4.37', '0.4.43', '0.4.51', '0.4.52', '0.4.54', '0.4.58', '0.4.60', '0.4.61', '0.4.71', '0.4.80', '0.4.84', '0.4.86', '0.4.87', '0.4.88', '0.4.89', '0.4.90', '0.4.91', '0.4.92', '0.4.93', '0.4.94', '0.4.95', '0.4.96', '0.4.97'].includes(pluginInfo.version) ? 'BRIDGE-SETUP.md' : 'README.md';
  const guideFile = companion.file(guideName);
  assert.ok(guideFile, 'Companion must preserve its complete setup guide');
  if (['0.4.8', '0.4.9', '0.4.10', '0.4.11', '0.4.12', '0.4.13', '0.4.21', '0.4.25', '0.4.30', '0.4.31', '0.4.32', '0.4.33', '0.4.37', '0.4.43', '0.4.51', '0.4.52', '0.4.54', '0.4.58', '0.4.60', '0.4.61', '0.4.71', '0.4.80', '0.4.84', '0.4.86', '0.4.87', '0.4.88', '0.4.89', '0.4.90', '0.4.91', '0.4.92', '0.4.93', '0.4.94', '0.4.95', '0.4.96', '0.4.97'].includes(pluginInfo.version)) {
    const readme = await readFile(join(root, 'README.md'));
    assert.deepEqual(await companion.file('README.md')!.async('nodebuffer'), readme);
    assert.deepEqual(await plugin.file('README.md')!.async('nodebuffer'), readme);
  }
  const guide = await guideFile.async('string');
  const separator = guide.indexOf('\n---\n');
  assert.ok(separator > 0 && separator < 300, 'Identity must be visible at the beginning of the companion guide');
  const opening = guide.slice(0, separator);
  assert.ok(opening.includes(pluginInfo.name));
  assert.ok(opening.includes(pluginInfo.version));
  assert.ok(opening.includes(track));
  assert.ok(guide.endsWith(await readFile(join(root, 'docs/BRIDGE-SETUP.md'), 'utf8')));
  const outside = JSON.parse(await readFile(join(root, 'dist/package-manifest.json'), 'utf8'));
  assert.equal(identity.pluginName, outside.name);
  assert.equal(identity.pluginVersion, outside.version);
  assert.equal(identity.track, outside.track);
  for (const name of new Set(['companion-manifest.json', 'README.md', guideName])) {
    assert.equal(outside.companion.files[name], createHash('sha256').update(await companion.file(name)!.async('nodebuffer')).digest('hex'));
  }
  assert.equal(outside.companion.sha256, createHash('sha256').update(await readFile(join(root, 'dist/bridge-companion.zip'))).digest('hex'));
  const entries = Object.keys(companion.files).filter(name => /^scripts\/[^/]+\.mjs$/.test(name)).sort();
  const expected = ['scripts/bridge-supervisor.mjs', 'scripts/bridge.mjs', 'scripts/pair.mjs'];
  if (track === 'shared-service') expected.push('scripts/hermes-serve-launcher.mjs');
  if (['0.4.86', '0.4.87', '0.4.88', '0.4.89', '0.4.90', '0.4.91', '0.4.92', '0.4.93', '0.4.94', '0.4.95', '0.4.96', '0.4.97'].includes(pluginInfo.version)) expected.push('scripts/desktop-bridge.mjs');
  assert.deepEqual(entries, expected.sort());
  assert.equal(Boolean(companion.file('scripts/hermes-serve.env.example')), track === 'shared-service');
  return identity;
}

test('companion identity cannot be overridden independently of the public plugin', async () => {
  const root = await fixture();
  try {
    const result = await execute(process.execPath, ['--input-type=module', '-e', `
      const {prepareDistribution} = await import('./scripts/package.mjs');
      const result = await prepareDistribution(process.cwd(), undefined, {name: 'siyuan-hermes-workbench', version: 'private0.4.8'});
      console.log(result.companion.get('companion-manifest.json').toString());
    `], {cwd: root, timeout: 20000});
    assert.deepEqual(JSON.parse(result.stdout), {
      schemaVersion: 1, pluginName: 'siyuan-ai-collab', pluginVersion: '0.2.17', track: 'studio-compatible',
    });
  } finally { await cleanup(root); }
});

test('both official archives exclude an adjacent inheritance helper and are reproducible', async () => {
  const root = await fixture();
  try {
    await writeFile(join(root, 'scripts/inherit-workbench.mjs'), "console.log('historical test helper');");
    const build = async (timezone: string) => {
      await execute(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root, env: {...process.env, TZ: timezone}});
      return Promise.all(['package.zip', 'bridge-companion.zip'].map(name => readFile(join(root, 'dist', name))));
    };
    const first = await build('Pacific/Honolulu');
    const second = await build('Asia/Tokyo');
    for (const [index, bytes] of first.entries()) {
      assert.deepEqual(second[index], bytes);
      const zip = await JSZip.loadAsync(bytes, {checkCRC32: true});
      for (const entry of Object.values(zip.files)) {
        assert.doesNotMatch(entry.name, /inherit-workbench|^tools\//);
        assert.equal(entry.date.toISOString(), '1980-01-01T00:00:00.000Z');
      }
    }
  } finally { await cleanup(root); }
});

test('distribution contains standard front-end ZIP and runnable companion, without local state', async () => {
  const root = await fixture();
  try {
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    const plugin = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')));
    assert.deepEqual(Object.keys(plugin.files).filter(name => !plugin.files[name].dir).sort(), ['README.md', 'index.js', 'plugin.json']);
    assert.equal(JSON.parse(await plugin.file('plugin.json')!.async('string')).version, '0.2.17');
    const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
    assert.deepEqual(Object.keys(companion.files).sort(), [
      'README.md', 'THIRD-PARTY-NOTICES.md', 'companion-manifest.json',
      'prepare-bridge.cmd', 'start-bridge.cmd', 'scripts/bridge.env.example',
      'scripts/bridge.mjs', 'scripts/bridge-supervisor.mjs', 'scripts/pair.mjs',
    ].sort());
    await assertCompanionIdentity(root, plugin, companion, 'studio-compatible');
    for (const name of ['README.md', 'scripts/bridge.env.example', 'scripts/bridge.mjs', 'scripts/bridge-supervisor.mjs', 'scripts/pair.mjs']) {
      assert.ok(companion.file(name), `Missing companion entry ${name}`);
    }
    for (const zip of [plugin, companion]) for (const entry of Object.values(zip.files)) {
      if (entry.dir) continue;
      assert.doesNotMatch(entry.name, /(^|\/)(backups|private|bridge\.local\.json|settings|bridge-token)(\/|$)/);
      assert.doesNotMatch(await entry.async('string'), /PRIVATE_FIXTURE_MUST_NEVER_SHIP/);
    }
    const manifest = JSON.parse(await readFile(join(root, 'dist/package-manifest.json'), 'utf8'));
    assert.equal(manifest.version, '0.2.17');
    for (const [info, zip] of [[manifest.plugin, plugin], [manifest.companion, companion]] as const) {
      const bytes = await readFile(join(root, 'dist', info.file));
      assert.equal(info.sha256, createHash('sha256').update(bytes).digest('hex'));
      assert.deepEqual(Object.keys(info.files).sort(), Object.keys(zip.files).sort());
      for (const [name, checksum] of Object.entries(info.files)) {
        assert.equal(checksum, createHash('sha256').update(await zip.file(name)!.async('nodebuffer')).digest('hex'));
      }
    }
    await execute(process.execPath, [join(root, 'dist/bridge-companion/scripts/pair.mjs')], { cwd: root, timeout: 5000 });
  } finally { await cleanup(root); }
});

test('marketplace preview preserves the approved screenshot and rejects unapproved paths, format and size', async () => {
  const root = await fixture();
  try {
    const manifest = {name: 'siyuan-ai-collab', version: '0.2.17', preview: 'preview.png'};
    const png = await readFile(join(project, manifest.preview));
    const pack = () => execute(process.execPath, [join(root, 'scripts/package.mjs')], {cwd: root, timeout: 20000});
    assert.equal(createHash('sha256').update(png).digest('hex'), 'd9e37f9ea0895c3a0390d1cc1b1bd8c0d68489bdacc98f0f4706bbb474194489');
    await writeFile(join(root, 'plugin.json'), JSON.stringify(manifest));
    await writeFile(join(root, manifest.preview), png);
    await pack();
    const zip = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')), {checkCRC32: true});
    assert.deepEqual(await zip.file(manifest.preview)!.async('nodebuffer'), png);
    for (const data of [Buffer.alloc(80), Buffer.concat([png, Buffer.alloc(512 * 1024)])]) {
      await writeFile(join(root, manifest.preview), data);
      await assert.rejects(pack(), /marketplace preview must be a PNG/);
    }
    await writeFile(join(root, 'plugin.json'), JSON.stringify({...manifest, preview: '../preview.png'}));
    await assert.rejects(pack(), /marketplace preview must be declared/);
  } finally { await cleanup(root); }
});

test('distribution includes the declared marketplace icon with the original bytes', async () => {
  const root = await fixture();
  try {
    const icon = await readFile(join(project, 'icon.png'));
    assert.ok(icon.length <= 64 * 1024);
    assert.equal(icon.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.deepEqual([icon.readUInt32BE(16), icon.readUInt32BE(20)], [160, 160]);
    await writeFile(join(root, 'plugin.json'), JSON.stringify({
      name: 'siyuan-ai-collab', version: '0.2.17', icon: 'icon.png',
    }));
    await writeFile(join(root, 'icon.png'), icon);
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    const zip = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')), { checkCRC32: true });
    const entry = zip.file('icon.png');
    assert.ok(entry, 'A declared marketplace icon must be in the plugin archive');
    assert.deepEqual(await entry.async('nodebuffer'), icon);
  } finally { await cleanup(root); }
});

test('Reader frontend distribution carries actual core dependency licenses without optional PDF engines',async()=>{
  const root=await fixture();
  try {
    const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));pkg.dependencies={'simple-mind-map':'0.14.0-fix.3'};
    await writeFile(join(root,'package.json'),JSON.stringify(pkg));await mkdir(join(root,'src'));await mkdir(join(root,'licenses'));
    await copyFile(join(project,'licenses/simple-mind-map-MIT.txt'),join(root,'licenses/simple-mind-map-MIT.txt'));
    await writeFile(join(root,'src/index.ts'),"import MindMap from 'simple-mind-map/index.js';export const render=(options)=>new MindMap(options);");
    await execute(process.execPath,[join(root,'scripts/package.mjs')],{cwd:root,timeout:20000});
    const zip=await JSZip.loadAsync(await readFile(join(root,'dist/package.zip')));
    assert.ok(zip.file('LICENSES/simple-mind-map-MIT.txt'),'MIT must accompany distributed Reader core');
    assert.match(await zip.file('LICENSES/simple-mind-map-MIT.txt')!.async('string'),/Permission is hereby granted/);
    const notices=await zip.file('THIRD-PARTY-NOTICES.md')!.async('string');assert.match(notices,/simple-mind-map 0\.14\.0-fix\.3/);assert.match(notices,/@svgdotjs\/svg\.js/);
    assert.deepEqual(Object.keys(zip.files).filter(name => name.startsWith('LICENSES/')).sort(), [
      'LICENSES/_svgdotjs_svg.js-LICENSE.txt', 'LICENSES/deepmerge-license.txt', 'LICENSES/eventemitter3-LICENSE',
      'LICENSES/simple-mind-map-MIT.txt', 'LICENSES/uuid-LICENSE.md',
    ]);
    const proof=JSON.parse(await readFile(join(root,'dist/reader-frontend-build.json'),'utf8'));
    assert.ok(proof.inputs.some((x:string)=>x.includes('simple-mind-map/index.js')));assert.ok(!proof.inputs.some((x:string)=>/node_modules\/(?:pdf-lib|pdfjs|tesseract)/.test(x)));
    assert.equal(proof.sha256,createHash('sha256').update(await zip.file('index.js')!.async('nodebuffer')).digest('hex'));
  } finally {await cleanup(root);}
});
test('EPUB distribution carries the JSZip runtime and the licenses of its embedded browser dependencies',async()=>{
  const root=await fixture();
  try{
    const pkg=JSON.parse(await readFile(join(root,'package.json'),'utf8'));pkg.dependencies={'simple-mind-map':'0.14.0-fix.3',jszip:'3.10.1'};
    await writeFile(join(root,'package.json'),JSON.stringify(pkg));await mkdir(join(root,'src'));await mkdir(join(root,'licenses'));
    for(const file of ['simple-mind-map-MIT.txt','epub-ZIP-notices.txt'])await copyFile(join(project,'licenses',file),join(root,'licenses',file));
    await writeFile(join(root,'src/index.ts'),"import MindMap from 'simple-mind-map/index.js';import JSZip from 'jszip';export const read=(bytes)=>JSZip.loadAsync(bytes);export const render=(options)=>new MindMap(options);");
    await execute(process.execPath,[join(root,'scripts/package.mjs')],{cwd:root,timeout:20000});
    const zip=await JSZip.loadAsync(await readFile(join(root,'dist/package.zip')));
    assert.ok(zip.file('LICENSES/jszip-LICENSE.markdown'));
    const notices=await zip.file('LICENSES/EPUB-ZIP-transitive.txt')!.async('string');
    for(const name of ['pako','lie','immediate','setimmediate','zlib'])assert.ok(notices.includes(name));
    assert.match(await zip.file('THIRD-PARTY-NOTICES.md')!.async('string'),/jszip 3\.10\.1/);
    delete pkg.dependencies.jszip;
    await writeFile(join(root,'package.json'),JSON.stringify(pkg));
    await assert.rejects(execute(process.execPath,[join(root,'scripts/package.mjs')],{cwd:root,timeout:20000}),/Bundled dependency needs a reviewed license file: jszip/);
  }finally{await cleanup(root);}
});

test('extracted actual companion imports without side effects and serves controlled health/auth checks without installed dependencies', async () => {
  const root = await fixture();
  try {
    for (const name of ['package.json', 'plugin.json', 'icon.png', 'preview.png']) await copyFile(join(project, name), join(root, name));
    for (const name of ['LICENSE-LEGACY.md', 'PRIVACY.md', 'THIRD-PARTY-NOTICES.md']) {
      await copyFile(join(project, name), join(root, name));
    }
    await copyFile(join(project, 'package-lock.json'), join(root, 'package-lock.json'));
    // Include every browser runtime declared by the actual package manifest.
    await mkdir(join(root,'src'));await mkdir(join(root,'licenses'));
    await writeFile(join(root,'src/index.ts'),"export {sha256} from '@noble/hashes/sha2';export const read=async(bytes)=>(await import('jszip')).default.loadAsync(bytes);export const render=async(options)=>new (await import('simple-mind-map/index.js')).default(options);export const loadPdf=(specifier)=>import(specifier);");
    await copyFile(join(project,'licenses/simple-mind-map-MIT.txt'),join(root,'licenses/simple-mind-map-MIT.txt'));
    await copyFile(join(project,'licenses/epub-ZIP-notices.txt'),join(root,'licenses/epub-ZIP-notices.txt'));
    await copyFile(join(project, 'LICENSE'), join(root, 'LICENSE'));
    for(const path of ['scripts/shot','assets/ocr'])await cp(join(project,path),join(root,path),{recursive:true});
    for (const name of runtimeSources) await copyFile(join(project, 'scripts', name), join(root, 'scripts', name));
    for (const entry of windowsEntries) await copyFile(join(project, 'scripts', entry), join(root, 'scripts', entry));
    for (const name of ['bridge-chat-store.mjs', 'hermes-connections.mjs', 'hermes-gateway-client.mjs', 'hermes-local-gateway.mjs', 'hermes-native-channel.mjs']) {
      try { await copyFile(join(project, 'scripts', name), join(root, 'scripts', name)); }
      catch (error: any) { if (error.code !== 'ENOENT') throw error; }
    }
    let withLauncher = false;
    try { withLauncher = (await stat(join(project, 'scripts/hermes-serve-launcher.mjs'))).isFile(); }
    catch (error: any) { if (error.code !== 'ENOENT') throw error; }
    if (withLauncher) {
      for (const name of ['hermes-serve-launcher.mjs', 'hermes-serve.env.example']) {
        await copyFile(join(project, 'scripts', name), join(root, 'scripts', name));
      }
    }
    // Resolve deferred browser libraries from the fixture root only while building.
    const modules = join(root, 'node_modules');
    await symlink(join(project, 'node_modules'), modules, process.platform === 'win32' ? 'junction' : 'dir');
    try {
      await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    } finally {
      await unlink(modules);
    }
    const frontend = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')), { checkCRC32: true });
    for(const name of ['desktop.cjs','ocr.cjs','worker.cjs','tesseract-core-lstm.wasm','ocr/chi_sim.traineddata','ocr/eng.traineddata']){
      assert.ok(frontend.file('screenshot/'+name),'missing '+name);
    }
    assert.equal(frontend.file(/^reader-map-[a-f0-9]{64}\.cjs$/).length, 1);
    assert.equal(frontend.file(/^reader-epub-[a-f0-9]{64}\.cjs$/).length, 1);
    assert.deepEqual(await frontend.file('LICENSES/_noble_hashes-LICENSE')!.async('nodebuffer'),
      await readFile(join(project, 'node_modules/@noble/hashes/LICENSE')));
    assert.match(await frontend.file('THIRD-PARTY-NOTICES.md')!.async('string'), /@noble\/hashes.*1\.8\.0/);
    const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')), { checkCRC32: true });
    assert.deepEqual(Object.keys(companion.files).filter(name => name.endsWith('.cmd')).sort(), windowsEntries);
    for (const entry of windowsEntries) {
      assert.deepEqual(await companion.file(entry)!.async('nodebuffer'), await readFile(join(project, 'scripts', entry)));
    }
    const plugin = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')));
    const identity = await assertCompanionIdentity(root, plugin, companion, withLauncher ? 'shared-service' : 'studio-compatible');
    const notices = await companion.file('THIRD-PARTY-NOTICES.md')!.async('string');
    assert.equal(notices, await readFile(join(project,'THIRD-PARTY-NOTICES.md'),'utf8'));
    assert.match(notices, /\|socket\.io-client\|4\.8\.3\|/);
    assert.match(notices, /\|engine\.io-client\|6\.6\.6\|/);
    for (const name of ['LICENSE','LICENSE-LEGACY.md','PRIVACY.md','THIRD-PARTY-NOTICES.md']) {
      const reviewed=await readFile(join(project,name));
      for(const part of [companion.file(name),frontend.file(name),frontend.file('bridge/'+name)])
        assert.deepEqual(await part!.async('nodebuffer'),reviewed);
    }
    for (const prefix of ['LICENSES/socket.io-client-', 'LICENSES/engine.io-client-', 'LICENSES/ws-']) {
      const names = Object.keys(companion.files).filter(name => name.startsWith(prefix));
      assert.ok(names.length, `Missing bundled dependency license ${prefix}; archive entries: ${Object.keys(companion.files).join(', ')}`);
      for (const name of names) assert.match(await companion.file(name)!.async('string'), /Copyright|Permission|Redistribution/i);
    }
    const extracted = join(root, 'extracted');
    for (const entry of Object.values(companion.files)) {
      assert.ok(!entry.name.startsWith('/') && !entry.name.includes('\\') && !entry.name.split('/').includes('..'));
      if (entry.dir) continue;
      const target = join(extracted, entry.name);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, await entry.async('nodebuffer'));
    }
    assert.deepEqual(JSON.parse(await readFile(join(extracted, 'companion-manifest.json'), 'utf8')), identity);
    await writeFile(join(extracted, 'companion-manifest.json'), JSON.stringify({...identity,pluginVersion:'99.88.77'}));
    assert.equal(await readFile(join(extracted, 'README.md'), 'utf8'), await companion.file('README.md')!.async('string'));
    const state = join(extracted, 'private');
    await mkdir(state);
    await writeFile(join(state, 'settings-sentinel'), 'unchanged isolated settings');
    const smoke = join(extracted, 'runtime-smoke.mjs');
    await writeFile(smoke, String.raw`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import dns from 'node:dns';
import dnsPromises from 'node:dns/promises';
import cp from 'node:child_process';
import http from 'node:http';
import Module, { builtinModules, syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative, resolve, isAbsolute } from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const state = join(root, 'private');
const sourceFiles = new Set(['bridge.mjs', 'bridge-supervisor.mjs', 'pair.mjs', 'hermes-serve-launcher.mjs'].map(name => join(root, 'scripts', name)));
let importing = true, allowedPort;
const blocked = () => { throw new Error('Unexpected upstream network or child-process operation'); };
globalThis.fetch = blocked;
globalThis.WebSocket = class { constructor() { blocked(); } };
const load = Module._load;
Module._load = function(specifier, ...args) {
  if (!builtinModules.includes(specifier) && !builtinModules.includes(specifier.replace(/^node:/, ''))) throw new Error('External installed dependency is unavailable in companion smoke');
  return load.call(this, specifier, ...args);
};
for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) cp[name] = blocked;
for (const api of [dns, dnsPromises]) for (const name of ['lookup', 'resolve', 'resolve4', 'resolve6']) api[name] = blocked;
dns.lookup = (host, options, callback) => {
  assert.equal(host, '127.0.0.1');
  queueMicrotask(() => (typeof options === 'function' ? options : callback)(null, '127.0.0.1', 4));
};
dnsPromises.lookup = async host => { assert.equal(host, '127.0.0.1'); return { address: '127.0.0.1', family: 4 }; };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function(...args) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  assert.equal(importing, false, 'Import attempted a network connection');
  assert.equal(options?.host, '127.0.0.1', 'Only the isolated test server may be contacted');
  assert.equal(Number(options?.port), allowedPort, 'Unexpected upstream port');
  return connect.apply(this, args);
};
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function(...args) {
  assert.equal(importing, false, 'Import started a listener');
  assert.equal(args[0]?.host, '127.0.0.1');
  assert.equal(args[0]?.port, 0);
  return listen.apply(this, args);
};
// Imports may neither read configuration nor create or change local state.
for (const api of [fs, fsp]) {
  for (const name of ['readFile', 'readFileSync', 'existsSync', 'stat', 'statSync', 'lstat', 'lstatSync',
    'readdir', 'readdirSync', 'writeFile', 'writeFileSync', 'appendFile', 'appendFileSync',
    'mkdir', 'mkdirSync', 'open', 'openSync', 'unlink', 'unlinkSync', 'rename', 'renameSync',
    'rm', 'rmSync', 'createWriteStream', 'createReadStream']) {
    if (typeof api[name] !== 'function') continue;
    const original = api[name];
    api[name] = function(path, ...args) {
      const target = resolve(path instanceof URL ? fileURLToPath(path) : String(path));
      // Node's module loader reads these exact extracted code files through fs.openSync.
      const sourceRead = sourceFiles.has(target) && ['readFile', 'readFileSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'open', 'openSync'].includes(name);
      if (importing) {
        assert.ok(sourceRead, 'Import read configuration or changed state via ' + name);
        if (name === 'open' || name === 'openSync') assert.equal(args[0], 'r');
      }
      const rel = relative(root, target);
      assert.ok(!rel.startsWith('..') && !isAbsolute(rel), 'Read/write escaped the extracted fixture');
      return original.call(this, path, ...args);
    };
  }
}
syncBuiltinESMExports();
const bridge = await import('./scripts/bridge.mjs');
const supervisor = await import('./scripts/bridge-supervisor.mjs');
const pair = await import('./scripts/pair.mjs');
if (process.env.TEST_SERVE_LAUNCHER === '1') {
  const launcher = await import('./scripts/hermes-serve-launcher.mjs');
  assert.equal(typeof launcher.launchHermesServe, 'function');
}
assert.equal(typeof bridge.createBridgeServer, 'function');
assert.equal(typeof supervisor.runSupervisor, 'function');
assert.equal(typeof pair.setupBridgeToken, 'function');
importing = false;
const { server } = bridge.createBridgeServer({
  capability: 'f'.repeat(64), fetchImpl: blocked, studioRun: blocked, tokenProvider: () => '',
  studioToken: '', hermesBase: 'http://127.0.0.1:1', studioBase: 'http://127.0.0.1:1',
  bindingsFile: join(state, 'bindings.json'), bindingsV2File: join(state, 'bindings-v2.json'),
  connections: { defaultConnectionId: 'none', connections: [] }, gatewayFactory: blocked,
});

await new Promise((resolve, reject) => { server.once('error', reject); server.listen({ host: '127.0.0.1', port: 0 }, resolve); });
allowedPort = server.address().port;
const request = (path, headers = {}) => new Promise((resolve, reject) => {
  const req = http.request({ host: '127.0.0.1', port: allowedPort, path, headers, agent: false }, res => {
    let body = ''; res.on('data', chunk => body += chunk); res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
  });
  req.on('error', reject); req.end();
});
try {
  assert.deepEqual(await request('/health'), { status: 200, body: { ok: true, service: 'siyuan-ai-collab-bridge' } });
  const catalog = await request('/reader/map-agents', { 'X-Siyuan-Collab-Token': 'f'.repeat(64), 'X-Siyuan-Document-Root': '20261120083000-abcdefg' });
  assert.deepEqual(catalog, { status: 200, body: { data: { agents: [], defaultAgentId: null, qualityVersions: [2], mapSourceKinds:['chapter','selection','pdf-pages'], reviewVersions: [1, 2, 3, 4, 5, 6, 7] } } });
  const modelCatalog = await request('/model-chat/catalog', { 'X-Siyuan-Collab-Token': 'f'.repeat(64) });
  assert.equal(modelCatalog.status, 200);
  assert.deepEqual(modelCatalog.body.data.choices, []);
  for(const path of ['/sessions','/connections','/model-chat/catalog']) {
    const unauthorized = await request(path);
    assert.equal(unauthorized.status, 401); assert.equal(unauthorized.body.error.code, 'unauthorized');
    assert.equal(unauthorized.body.meta, undefined);
    const rejectedOrigin = await request(path, { origin: 'https://untrusted.example', 'X-Siyuan-Collab-Token': 'f'.repeat(64) });
    assert.equal(rejectedOrigin.status, 403); assert.equal(rejectedOrigin.body.error.code, 'origin_denied');
    assert.equal(rejectedOrigin.body.meta, undefined);
  }
  assert.deepEqual(await request('/connections', { 'X-Siyuan-Collab-Token': 'f'.repeat(64) }), {status:200,body:{data:[],meta:{
    schemaVersion:1,bridgeVersion:process.env.TEST_BUILD_VERSION,capabilities:['hermes-connection-inspection-v1','hermes-shared-session-v1','hermes-history-snapshot-v1','hermes-session-model-settings-v1','hermes-bot-rooms-v1'],
  }}});
  assert.equal((await request('/ekko/connection', { 'X-Siyuan-Collab-Token': 'f'.repeat(64),'X-Siyuan-Document-Root':'20261120083000-abcdefg' })).status,404);
  assert.equal(await fsp.readFile(join(state, 'settings-sentinel'), 'utf8'), 'unchanged isolated settings');
  assert.deepEqual(await fsp.readdir(state), ['settings-sentinel']);
  console.log('companion runtime: safe imports, health, authorization and isolated state verified');
} finally { await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
`);
    const env = {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot,
      HOME: state, USERPROFILE: state, APPDATA: state, LOCALAPPDATA: state, HERMES_HOME: state,
      SIYUAN_BRIDGE_PROJECT_ROOT: extracted, SIYUAN_BRIDGE_DATA_DIR: state,
      HERMES_STUDIO_TOKEN_FILE: join(state, 'studio-token'), TEST_SERVE_LAUNCHER: withLauncher ? '1' : '0',
      TEST_BUILD_VERSION: identity.pluginVersion, __SAC_BRIDGE_VERSION__: '77.66.55',
    };
    const result = await execute(process.execPath, [smoke], { cwd: extracted, env, windowsHide: true, timeout: 10000 });
    assert.match(result.stdout, /companion runtime: safe imports, health, authorization and isolated state verified/);
    assert.equal(result.stderr, '');
  } finally { await cleanup(root); }
});

test('source metadata imports without file or listener side effects and reports an unknown build', async () => {
  const source=join(project,'scripts/bridge-metadata.mjs');
  assert.ok(await stat(source).catch(()=>null),'Source metadata module must exist');
  const result=await execute(process.execPath,['--input-type=module','-e',String.raw`
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import net from 'node:net';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const source=process.argv[1];
const blocked=()=>assert.fail('Metadata import attempted filesystem or network side effects');
for(const api of [fs,fsp])for(const name of ['readFile','readFileSync','writeFile','writeFileSync','appendFile','appendFileSync',
  'open','openSync','stat','statSync','lstat','lstatSync','existsSync','mkdir','mkdirSync','readdir','readdirSync',
  'rm','rmSync','unlink','unlinkSync','rename','renameSync','createReadStream','createWriteStream']) {
  if(typeof api[name]!=='function')continue;
  const original=api[name];
  api[name]=function(path,...args) {
    const target=path instanceof URL?fileURLToPath(path):String(path);
    if(target===source && ['readFile','readFileSync','open','openSync','stat','statSync'].includes(name)) {
      if(name==='open'||name==='openSync')assert.equal(args[0],'r');
      return original.call(this,path,...args);
    }
    return blocked();
  };
}
net.Server.prototype.listen=blocked;net.Socket.prototype.connect=blocked;globalThis.fetch=blocked;
syncBuiltinESMExports();
const {bridgeMetadata}=await import(pathToFileURL(source).href);
const expected={schemaVersion:1,bridgeVersion:null,capabilities:['hermes-connection-inspection-v1','hermes-shared-session-v1','hermes-history-snapshot-v1','hermes-session-model-settings-v1','hermes-bot-rooms-v1']};
assert.deepEqual(bridgeMetadata(),expected);
const changed=bridgeMetadata();changed.capabilities.push('untrusted');changed.bridgeVersion='77.66.55';
assert.deepEqual(bridgeMetadata(),expected);
` ,source],{cwd:project,timeout:5000,env:{PATH:process.env.PATH,__SAC_BRIDGE_VERSION__:'77.66.55',npm_package_version:'88.77.66'}});
  assert.equal(result.stdout,'');assert.equal(result.stderr,'');
});

test('packaging rejects a symlinked output and preserves the existing target', async () => {
  const root = await fixture();
  try {
    const target = join(root, 'outside');
    await mkdir(target);
    await writeFile(join(target, 'keep.txt'), 'preserve');
    await symlink(target, join(root, 'dist/siyuan-ai-collab'), process.platform === 'win32' ? 'junction' : 'dir');
    await assert.rejects(execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 }));
    assert.equal(await readFile(join(target, 'keep.txt'), 'utf8'), 'preserve');
  } finally { await cleanup(root); }
});

test('companion includes the optional Serve launcher and example only when supplied', async () => {
  const root = await fixture();
  try {
    await writeFile(join(root, 'scripts/hermes-serve-launcher.mjs'), 'export const publicLauncher = true;');
    await writeFile(join(root, 'scripts/hermes-serve.env.example'), 'HERMES_SERVE_COMMAND=\n');
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
    assert.ok(companion.file('scripts/hermes-serve-launcher.mjs'), 'Missing optional Serve launcher');
    assert.equal(await companion.file('scripts/hermes-serve.env.example')?.async('string'), 'HERMES_SERVE_COMMAND=\n');
    await assertCompanionIdentity(root, await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip'))), companion, 'shared-service');
    const { unlink } = await import('node:fs/promises');
    await unlink(join(root, 'scripts/hermes-serve-launcher.mjs'));
    await unlink(join(root, 'scripts/hermes-serve.env.example'));
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    const without = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
    assert.equal(without.file('scripts/hermes-serve-launcher.mjs'), null);
    assert.equal(without.file('scripts/hermes-serve.env.example'), null);
    await assertCompanionIdentity(root, await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip'))), without, 'studio-compatible');
  } finally { await cleanup(root); }
});

test('standalone companion identifies both release tracks and the matching plugin version', async () => {
  const root = await fixture();
  try {
    for (const scenario of [
      { version: '0.2.17', track: 'studio-compatible' as const, serve: false },
      { version: '0.3.2', track: 'shared-service' as const, serve: true },
    ]) {
      await writeFile(join(root, 'package.json'), JSON.stringify({ name: 'siyuan-ai-collab', version: scenario.version, type: 'module' }));
      await writeFile(join(root, 'plugin.json'), JSON.stringify({ name: 'siyuan-ai-collab', version: scenario.version }));
      if (scenario.serve) {
        await writeFile(join(root, 'scripts/hermes-serve-launcher.mjs'), 'export const publicLauncher = true;');
        await writeFile(join(root, 'scripts/hermes-serve.env.example'), 'HERMES_SERVE_COMMAND=\n');
      }
      await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
      const plugin = await JSZip.loadAsync(await readFile(join(root, 'dist/package.zip')));
      const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
      await assertCompanionIdentity(root, plugin, companion, scenario.track);
    }
  } finally { await cleanup(root); }
});

for (const entry of windowsEntries) {
  test(`distribution preserves Windows source bytes at ZIP root for ${entry}`, async () => {
    const root = await fixture();
    try {
      await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
      const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')), { checkCRC32: true });
      const wrapper = companion.file(entry);
      assert.ok(wrapper, `Missing root Windows entry ${entry}`);
      assert.deepEqual(await wrapper.async('nodebuffer'), await readFile(join(root, 'scripts', entry)));
      assert.equal(companion.file(`scripts/${entry}`), null);
    } finally { await cleanup(root); }
  });
}

for (const entry of windowsEntries) for (const kind of ['missing', 'symlink', 'directory']) {
  test(`packaging rejects ${kind} Windows entry source ${entry}`, async () => {
    const root = await fixture();
    try {
      const source = join(root, 'scripts', entry);
      await rm(source);
      if (kind === 'symlink') {
        const target = join(root, 'public-wrapper-target.cmd');
        await writeFile(target, '@echo off\r\nexit /b 0\r\n');
        await symlink(target, source, 'file');
      } else if (kind === 'directory') await mkdir(source);
      await assert.rejects(
        execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 }),
        (error: any) => {
          assert.equal(error.code, 1);
          assert.match(error.stderr, /Windows entry must be a regular public source file/);
          return true;
        },
      );
      if (kind === 'missing') await assert.rejects(readFile(source), { code: 'ENOENT' });
    } finally { await cleanup(root); }
  });
}

test('declared AGPL project license is preserved in both distribution archives', async () => {
  const root = await fixture();
  try {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    pkg.license = 'AGPL-3.0-only';
    await writeFile(join(root, 'package.json'), JSON.stringify(pkg));
    const license = await readFile(join(project, 'LICENSE'));
    await writeFile(join(root, 'LICENSE'), license);
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    const manifest = JSON.parse(await readFile(join(root, 'dist/package-manifest.json'), 'utf8'));
    for (const [archive, entry] of [['package.zip', manifest.plugin], ['bridge-companion.zip', manifest.companion]] as const) {
      const zip = await JSZip.loadAsync(await readFile(join(root, 'dist', archive)), { checkCRC32: true });
      const member = zip.file('LICENSE');
      assert.ok(member, `Missing project LICENSE in ${archive}`);
      assert.deepEqual(await member.async('nodebuffer'), license);
      assert.equal(entry.files.LICENSE, createHash('sha256').update(license).digest('hex'));
      assert.doesNotMatch(Object.keys(zip.files).join('|'), /private|backups|settings|bridge-token/);
    }
    const companion = await JSZip.loadAsync(await readFile(join(root, 'dist/bridge-companion.zip')));
    assert.match(await companion.file('THIRD-PARTY-NOTICES.md')!.async('string'), /Project license: AGPL-3\.0-only/);
  } finally { await cleanup(root); }
});

for (const kind of ['missing', 'empty', 'directory', 'symlink', 'wrong-content', 'wrong-declaration', 'truncated', 'altered-body']) {
  test(`declared project license rejects ${kind} source before creating archives`, async () => {
    const root = await fixture();
    try {
      const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
      pkg.license = kind === 'wrong-declaration' ? 'MIT' : 'AGPL-3.0-only';
      await writeFile(join(root, 'package.json'), JSON.stringify(pkg));
      const path = join(root, 'LICENSE');
      if (kind === 'empty') await writeFile(path, '  \n');
      else if (kind === 'directory') await mkdir(path);
      else if (kind === 'symlink') {
        const target = join(root, 'license-link-target');
        await mkdir(target);
        await symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir');
      } else if (kind === 'wrong-content') await writeFile(path, 'MIT License\nWrong license fixture.\n');
      else if (kind === 'wrong-declaration') await copyFile(join(project, 'LICENSE'), path);
      else if (kind === 'truncated') await writeFile(path, 'GNU AFFERO GENERAL PUBLIC LICENSE\nVersion 3, 19 November 2007\nEND OF TERMS AND CONDITIONS\n');
      else if (kind === 'altered-body') {
        const original = await readFile(join(project, 'LICENSE'), 'utf8');
        const changed = original.replace('freedom', 'restriction');
        assert.notEqual(changed, original, 'fixture must really alter license body');
        await writeFile(path, changed);
      }
      await assert.rejects(execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 }),
        (error: any) => { assert.equal(error.code, 1); assert.match(error.stderr, /Project license/); return true; });
      await assert.rejects(readFile(join(root, 'dist/package.zip')), { code: 'ENOENT' });
      await assert.rejects(readFile(join(root, 'dist/bridge-companion.zip')), { code: 'ENOENT' });
    } finally { await cleanup(root); }
  });
}

test('declared AGPL project license preserves complete CRLF source bytes in both archives', async () => {
  const root = await fixture();
  try {
    const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'));
    pkg.license = 'AGPL-3.0-only';
    await writeFile(join(root, 'package.json'), JSON.stringify(pkg));
    const license = Buffer.from((await readFile(join(project, 'LICENSE'), 'utf8')).replace(/\r?\n/g, '\r\n'));
    await writeFile(join(root, 'LICENSE'), license);
    await execute(process.execPath, [join(root, 'scripts/package.mjs')], { cwd: root, timeout: 20000 });
    for (const name of ['package.zip', 'bridge-companion.zip']) {
      const zip = await JSZip.loadAsync(await readFile(join(root, 'dist', name)), { checkCRC32: true });
      assert.deepEqual(await zip.file('LICENSE')!.async('nodebuffer'), license);
    }
  } finally { await cleanup(root); }
});
