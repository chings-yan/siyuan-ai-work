import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import JSZip from 'jszip';

const scriptRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const companionEntries = ['bridge.mjs', 'bridge-supervisor.mjs', 'pair.mjs'];
const windowsEntries = ['prepare-bridge.cmd', 'start-bridge.cmd'];
const serveLauncher = 'hermes-serve-launcher.mjs';
const fixedDate = new Date('1980-01-01T00:00:00Z');
const projectLicenseDigest = 'd8a6cc31abc16b6748c7a21f21611f5a1ec33f67d22ca23d7da1c19b95496bee';
const mapLicenseDigest = '8a19b651678a6a644640524d984ed89d0b9a78c662545715218a05130c7329c7';

// License files of the packages reached by the pinned browser and Node bundles.
const readerLicenses = {
  '@svgdotjs/svg.js': 'LICENSE.txt', deepmerge: 'license.txt', eventemitter3: 'LICENSE',
  'simple-mind-map': 'MIT.txt', uuid: 'LICENSE.md',
  jszip: 'LICENSE.markdown', '@noble/hashes': 'LICENSE',
};
const bridgeLicenses = {
  '@socket.io/component-emitter': 'LICENSE', debug: 'LICENSE', 'engine.io-client': 'LICENSE',
  'engine.io-parser': 'LICENSE', ms: 'license.md', 'socket.io-client': 'LICENSE',
  'socket.io-parser': 'LICENSE', ws: 'LICENSE', 'xmlhttprequest-ssl': 'LICENSE',
};

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const slash = path => path.split(sep).join('/');
const json = value => Buffer.from(JSON.stringify(value, null, 2) + '\n');
const comparePaths = (a, b) => Buffer.from(a).compare(Buffer.from(b));

async function optionalStat(path) {
  try { return await lstat(path); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
async function regularFile(path, label = 'Package input') {
  if (!(await optionalStat(path))?.isFile()) throw new Error(`${label} must be a regular file without links: ${path}`);
  return readFile(path);
}
// The standalone and embedded Bridge must describe the same installation.
export async function setCompanionIdentity(root, companion, identity, official = true) {
  const {pluginName, pluginVersion, track} = identity;
  const label = new Map([['shared-service', '统一兼容版'], ['studio-compatible', 'Studio 兼容版'],
    ['private-test', '私有验收版']]).get(track);
  if (!label) throw Error('Unknown Bridge track');
  const header = `# Bridge Companion\n\n插件：${pluginName}  \n版本：${pluginVersion}  \n发布轨道：${track}（${label}）\n\n---\n\n`;
  const body = await regularFile(join(root, 'docs/BRIDGE-SETUP.md'));
  companion.set('companion-manifest.json', json(identity));
  companion.set(official ? 'BRIDGE-SETUP.md' : 'README.md', Buffer.concat([Buffer.from(header), body]));
}

export function frontendPackageFiles(manifest) {
  const files = ['plugin.json', 'README.md', 'index.js'];
  for (const key of ['icon', 'preview']) {
    if (manifest[key] === undefined) continue;
    if (manifest[key] !== key + '.png') throw new Error('The marketplace ' + key + ' must be declared as ' + key + '.png');
    files.push(manifest[key]);
  }
  return files;
}
export async function readProjectLicense(root, pkg) {
  // Unlicensed historical packages predate the public AGPL declaration.
  if (pkg.license === undefined) return null;
  if (pkg.license !== 'AGPL-3.0-only') throw new Error('Project license must be AGPL-3.0-only');
  const bytes = await regularFile(join(root, 'LICENSE'), 'Project license');
  if (sha256(bytes.toString('utf8').replace(/\r\n/g, '\n')) !== projectLicenseDigest) {
    throw new Error('Project license text does not match the complete standard AGPL-3.0-only text');
  }
  return bytes;
}

export function safeArchivePath(path) {
  return typeof path === 'string' && !isAbsolute(path) && !/[\\\u0000-\u001f\u007f<>:"|?*]/.test(path) &&
    path.split('/').every(part => part && part !== '.' && part !== '..' && !/[. ]$/.test(part) &&
      !/^(?:aux|con|nul|prn|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
}
/** Program packages must survive SiYuan sync; source archives keep their reviewed dotfiles. */
export async function verifyProgramZipPaths(bytes) {
  const archive = await JSZip.loadAsync(bytes, {checkCRC32: true});
  for (const entry of Object.values(archive.files)) {
    const original = entry.unsafeOriginalName ?? entry.name;
    const path = entry.dir && original.endsWith('/') ? original.slice(0, -1) : original;
    if (!safeArchivePath(path) || path.split('/').some(part => part.startsWith('.'))) {
      throw new Error('Invalid distributed program path: ' + original);
    }
  }
}
export async function zipFiles(entries, modes = new Map()) {
  const zip = new JSZip();
  for (const name of [...entries.keys()].sort(comparePaths)) {
    if (!safeArchivePath(name)) throw new Error('Invalid archive member: ' + name);
    zip.file(name, entries.get(name), {createFolders: false, date: fixedDate, unixPermissions: parseInt(modes.get(name) ?? '100644', 8)});
  }
  return zip.generateAsync({type: 'nodebuffer', platform: 'UNIX', compression: 'DEFLATE', compressionOptions: {level: 6}});
}
export async function verifyZip(bytes, expected, modes = new Map()) {
  const archive = await JSZip.loadAsync(bytes, {checkCRC32: true});
  if (Object.keys(archive.files).length !== expected.size) throw new Error('Archive member inventory differs from allowlist');
  for (const [name, original] of expected) {
    const entry = archive.file(name);
    if (!entry || entry.unsafeOriginalName !== name || !safeArchivePath(name) || entry.dir) throw new Error('Unexpected or missing archive member: ' + name);
    if (entry.unixPermissions !== parseInt(modes.get(name) ?? '100644', 8) || entry.date.getTime() !== fixedDate.getTime()) {
      throw new Error('Archive member mode or timestamp differs: ' + name);
    }
    if (!(await entry.async('nodebuffer')).equals(original)) throw new Error('Archive member bytes differ from source: ' + name);
  }
}
export async function writeArtifact(path, bytes) {
  const existing = await optionalStat(path);
  if (existing && !existing.isFile()) throw new Error('Package output must be a regular file without links');
  const temporary = join(dirname(path), '.package-' + randomUUID());
  try {
    await writeFile(temporary, bytes, {flag: 'wx'});
    await rename(temporary, path);
  } finally {
    await rm(temporary, {force: true});
  }
}

function inspectInputs(inputs, tracked) {
  const packages = new Map();
  for (const input of Object.keys(inputs)) {
    const name = slash(input);
    // Tests of historical layouts may resolve dependencies from a parent directory.
    const dependency = /^((?:.*\/)?node_modules\/)((?:@[^/]+\/)?[^/]+)\//.exec(name);
    if (dependency) {
      const folder = dependency[1] + dependency[2];
      if (tracked && !folder.startsWith('node_modules/')) throw new Error('Release dependency must resolve inside project node_modules: ' + name);
      const previous = packages.get(dependency[2]);
      if (previous && previous !== folder) throw new Error('Multiple bundled versions require distinct dependency notices');
      packages.set(dependency[2], folder);
    } else if (tracked && !tracked.has(name)) {
      throw new Error('Untracked source build input: ' + name);
    }
  }
  return packages;
}

async function addNotices(root, files, packages, policy, license, lock, requireCompleteGraph) {
  const notes = ['# Bundled runtime dependency notices', '', license
    ? 'Project license: AGPL-3.0-only. See LICENSE. Third-party dependencies retain their own licenses.'
    : 'The plugin project license is not assigned by this packaging tool.', ''];
  if (requireCompleteGraph && Object.keys(policy).some(name => !packages.has(name))) {
    throw new Error('The bundle is missing a reviewed runtime dependency');
  }
  for (const [name, relativeFolder] of [...packages].sort(([a], [b]) => comparePaths(a, b))) {
    if (!Object.hasOwn(policy, name)) throw new Error('Bundled dependency needs a reviewed license file: ' + name);
    const folder = resolve(root, relativeFolder);
    const info = JSON.parse(await regularFile(join(folder, 'package.json')));
    const locked = lock?.packages?.[relativeFolder.replace(/^.*?(?=node_modules\/)/, '')];
    if (info.name !== name || typeof info.version !== 'string' || (lock && info.version !== locked?.version)) {
      throw new Error('Bundled runtime dependency differs from package-lock.json: ' + name);
    }
    const licenseName = policy[name];
    let licenseBytes;
    if (name === 'simple-mind-map') {
      // The exact published npm tarball omits its upstream license file.
      licenseBytes = await regularFile(join(root, 'licenses/simple-mind-map-MIT.txt'), 'Reader mind-map MIT license');
      if (info.version !== '0.14.0-fix.3' || info.license !== 'MIT' ||
          sha256(licenseBytes.toString('utf8').replace(/\r\n/g, '\n')) !== mapLicenseDigest) throw new Error('Unexpected Reader mind-map MIT license or version');
    } else {
      licenseBytes = await regularFile(join(folder, licenseName), 'Bundled dependency license');
      if (!licenseBytes.length) throw new Error('Empty bundled dependency license');
    }
    files.set(`LICENSES/${name.replace(/[^a-z0-9_.-]/gi, '_')}-${licenseName}`, licenseBytes);
    const declared = typeof info.license === 'string' ? info.license : info.licenses?.map(item => item.type).join(', ');
    notes.push(`- ${name} ${info.version} (${declared || 'See package notice'})`);
  }
  files.set('THIRD-PARTY-NOTICES.md', Buffer.from(notes.join('\n') + '\n'));
}

// The release verifier calls the same build against clean, tracked inputs. It never
// derives allowed members or expected bundle bytes from an existing ZIP/manifest.
export async function prepareDistribution(root, tracked) {
  const pkg = JSON.parse(await regularFile(join(root, 'package.json')));
  const pluginJson = await regularFile(join(root, 'plugin.json'));
  const manifest = JSON.parse(pluginJson);
  if (manifest.name !== 'siyuan-ai-collab' || manifest.name !== pkg.name || manifest.version !== pkg.version) throw new Error('Plugin identity and version must match package.json');
  const privateTree = await optionalStat(join(root, 'internal/release-policy.json'));
  if (pkg.scripts?.rehearse && !privateTree) throw Error('Missing private packaging policy');
  const policy = privateTree ? JSON.parse(await regularFile(join(root, 'internal/release-policy.json'))) : null;
  if (policy && (policy.id !== pkg.name || policy.version !== pkg.version || pkg.license !== policy.active ||
      policy.active !== 'AGPL-3.0-only')) throw new Error('Private package policy differs from project metadata');
  // Exact public 0.4.95–0.4.97 license and resource pins from the reviewed AGPL candidate.
  const publicReviewed = !policy && ['0.4.95', '0.4.96', '0.4.97'].includes(pkg.version);
  const reviewed = policy ?? (publicReviewed ? {pins: {
    "LICENSE": "d8a6cc31abc16b6748c7a21f21611f5a1ec33f67d22ca23d7da1c19b95496bee",
    "THIRD-PARTY-NOTICES.md": "7eca376292f4779bad4db0cf9a5df7b73b0b3aea11031406d3d9a5a0c4399061",
    "LICENSE-LEGACY.md": "9d9c4f25a308f6d0c99decf41b3ee2fc662493df22ea8ef9e3425970ca543f21",
    "PRIVACY.md": "04aa4062253cc41506e2d3af70dc00add21425567761cf479ea6e2236b307c1a",
    "icon.png": "df4dbf245bd0963be894cda73026c41d425a95494fbc0f157307fadd5a94bef8",
    "preview.png": "d9e37f9ea0895c3a0390d1cc1b1bd8c0d68489bdacc98f0f4706bbb474194489",
    "scripts/bridge.env.example": "c94b70a696fcfa466e40ab91c49edc1519a8c10115a91f5e617a34cdc97e0dad",
    "scripts/hermes-serve.env.example": "24bcc1272352684637d8c8cff3c42126102799a2e52e367a1573183fb1e57fdc",
    "scripts/start-bridge.cmd": "f349afa24e554317a62b786a87fb81bb220e385ae641eae38f5daf5d9695c35c",
    "scripts/prepare-bridge.cmd": "5f616ea03693f2607f3a4feda6dcabf1e49bcf40fd674b3a8de9c346873b9b73",
    "LICENSES/EPUB-ZIP-transitive.txt": "01e8305fe337eeca7c8b1fba52230f32b804ab2f8e26a83e93fb5805621c0573",
    "LICENSES/_noble_hashes-LICENSE": "4f221aee6e072336700c408c68ab3b96a3fc09f6aebe6f48f1bd99e5ef13faec",
    "LICENSES/_socket.io_component-emitter-LICENSE": "0f0b408b8b871d983e767528c6dc51e0ad7efaa022890c449fe2b2e1ee24dbb7",
    "LICENSES/_svgdotjs_svg.js-LICENSE.txt": "455113977c98c54dad8598e092b99aad6be0ed8c5c4a0722154acf4b21df4730",
    "LICENSES/debug-LICENSE": "3a61c6c96caf5c1d9b623fb9b04c822b783dfcb78aa7e49c76a3f643e6ed7f95",
    "LICENSES/deepmerge-license.txt": "df9f7d1de68a86422c9c59579b5febcdefc6705ea3926e911fc29b7eddb75c18",
    "LICENSES/engine.io-client-LICENSE": "70aebb46c7195354683546b0ffebd5989cb18e726e715d9ba71d964f929f0075",
    "LICENSES/engine.io-parser-LICENSE": "d96e657000a00ad35280309c8a3d66db9c575efaa652720b82e619185581c835",
    "LICENSES/eventemitter3-LICENSE": "3aecc12b1cb28832b5f65ab64291de96568c3f236a74d646281b4491f7bcadbf",
    "LICENSES/jszip-LICENSE.markdown": "566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4",
    "LICENSES/ms-license.md": "1662fae9b5314d11cf51284e2dcd1f006a354f7343f08712a730fcff9a359801",
    "LICENSES/simple-mind-map-MIT.txt": "8a19b651678a6a644640524d984ed89d0b9a78c662545715218a05130c7329c7",
    "LICENSES/socket.io-client-LICENSE": "73cb68c437d59e066f9386ef97be57298df4db119fdbd7d7150817c6dbd9f189",
    "LICENSES/socket.io-parser-LICENSE": "7fcf6b69636551493328a8cd9a5241843d7b246b3c42ed7b06c777fc5f044b86",
    "LICENSES/uuid-LICENSE.md": "beaa6b04fb82e41dd2ad679e19e27953afb5999b1abbb455b6564e78ebfeb332",
    "LICENSES/ws-LICENSE": "2b29dcfe0d6471f7e8c92c5fb38c9f93edee10330937055440192f1832b1ecef",
    "LICENSES/xmlhttprequest-ssl-LICENSE": "a5f35901ee8b2039a7431144c23dd10bd47c1d07bcee0cd3a536421d86412214",
    "LICENSES/bmp-js-LICENSE": "9f165f5bd2b462122cacb8c6dc32028be1abb4d8ad0322e9a332f30b2ebdb833",
    "LICENSES/is-url-LICENSE-MIT": "80957b522b0ea4ce24290953d74d818220c804d1f42cad02b8d7da1c12ce1fc1",
    "LICENSES/regenerator-runtime-LICENSE": "51887a3d47051ac2fce1210562e5b9fe0830a8a8fabeb272c2d586eeb18a05fd",
    "LICENSES/tesseract.js-LICENSE.md": "b40930bbcf80744c86c46a12bc9da056641d722716c378f5659b9e555ef833e1",
    "LICENSES/tesseract.js-core-LICENSE": "c6596eb7be8581c18be736c846fb9173b69eccf6ef94c5135893ec56bd92ba08",
    "LICENSES/wasm-feature-detect-LICENSE": "bcf29b4fd3ec2cb5f9d40a0866da446f6da62170d2ccedf4aeca9cf9406dd20c",
    "LICENSES/tessdata-fast-LICENSE": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    "screenshot/worker.cjs": "04ceabc2277eefa0fd60d20bfccec4fdc7ae73dc8efc5859fe3b3dd0352becc6",
    "screenshot/tesseract-core-lstm.wasm": "66b17df6e20c5329a17ffa9c202a47eaa3e32500b253d4c7f38e7f2bc01457c3",
    "screenshot/ocr/eng.traineddata": "7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2",
    "screenshot/ocr/chi_sim.traineddata": "a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730"
}} : null);
  const official = Boolean(reviewed) || ['0.4.8', '0.4.9', '0.4.10', '0.4.11', '0.4.12', '0.4.13', '0.4.21', '0.4.25', '0.4.30', '0.4.31', '0.4.32', '0.4.33', '0.4.37', '0.4.43', '0.4.51', '0.4.52', '0.4.54', '0.4.58', '0.4.60', '0.4.61', '0.4.71', '0.4.80', '0.4.84', '0.4.86', '0.4.87'].includes(manifest.version);
  if ((reviewed || ['0.4.80', '0.4.84', '0.4.86', '0.4.87'].includes(manifest.version)) && manifest.preview !== 'preview.png') throw new Error('The release preview is required');
  const license = await readProjectLicense(root, pkg);
  const lock = official ? JSON.parse(await regularFile(join(root, 'package-lock.json'))) : null;
  if (official && (!license || manifest.icon !== 'icon.png' || manifest.author !== 'chings-yan' ||
      manifest.url !== 'https://github.com/chings-yan/siyuan-ai-work' ||
      manifest.minAppVersion !== '3.8.4' || JSON.stringify(manifest.backends) !== '["windows"]' ||
      JSON.stringify(manifest.frontends) !== '["desktop"]' ||
      pkg.dependencies?.['simple-mind-map'] !== '0.14.0-fix.3' || !pkg.dependencies?.['socket.io-client'] ||
      [lock, lock.packages?.['']].some(item => item?.name !== pkg.name || item.version !== pkg.version))) {
    throw new Error('Official plugin, dependency lock or project license identity differs');
  }
  const plugin = new Map(), companion = new Map();
  for (const name of frontendPackageFiles(manifest)) {
    if (name === 'index.js') continue;
    const bytes = name === 'plugin.json' ? pluginJson : await regularFile(join(root, name));
    if (name === manifest.icon && (!bytes.length || bytes.length > 64 * 1024)) throw new Error('The marketplace icon must be up to 64 KiB');
    if (name === manifest.preview && (bytes.length < 24 || bytes.length > 512 * 1024 ||
        !bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))) throw new Error('The marketplace preview must be a PNG up to 512 KiB');
    plugin.set(name, bytes);
  }
  if (license) {
    plugin.set('LICENSE', license);
    companion.set('LICENSE', license);
  }
  for (const name of windowsEntries) {
    const file = await optionalStat(join(root, 'scripts', name));
    if (!file?.isFile()) throw new Error('Windows entry must be a regular public source file: ' + name);
    companion.set(name, await readFile(join(root, 'scripts', name)));
  }

  const desktopRuntime = Boolean(reviewed) || ['0.4.30', '0.4.31', '0.4.32', '0.4.33', '0.4.37', '0.4.43', '0.4.51', '0.4.52', '0.4.54', '0.4.58', '0.4.60', '0.4.61', '0.4.71', '0.4.80', '0.4.84', '0.4.86', '0.4.87'].includes(manifest.version);
  let frontendProof,shotInputs=[];
  if (pkg.dependencies?.['simple-mind-map'] || tracked) {
    const desktop = desktopRuntime ? await import(pathToFileURL(join(root, 'scripts/desktop-runtime.mjs')).href) : null;
    const frontend = await build({absWorkingDir: root, entryPoints: ['src/index.ts'], outfile: 'dist/index.js', write: false,
      bundle: true, format: 'cjs', platform: 'browser', minify: true, preserveSymlinks: true, metafile: true, logLevel: 'silent',
      ...(desktop ? {external: desktop.desktopExternals, charset: 'ascii', supported: {'template-literal': false}}
        : {external: ['siyuan'], charset: 'utf8'})});
    if (desktop) {
      desktop.installDesktopRuntime({plugin}, manifest, frontend, (await import('typescript')).default, root);
    } else {
      if (frontend.outputFiles.length !== 1 || Object.values(frontend.metafile.outputs)[0].imports.some(item => item.path !== 'siyuan')) throw new Error('Unexpected external frontend entry');
      plugin.set('index.js', Buffer.from(frontend.outputFiles[0].contents));
    }
    const inputs = Object.keys(frontend.metafile.inputs).map(slash);
    if (inputs.some(path => /(?:^|\/)node_modules\/(?:pdf-lib|pdfjs[^/]*|tesseract[^/]*)\//.test(path))) throw new Error('Reader frontend must not bundle a PDF/OCR engine');
    const dependencies = inspectInputs(frontend.metafile.inputs, tracked);
    // Historical Reader manifests predate EPUB. Require the complete declared
    // runtime graph, while still rejecting undeclared/unreviewed bundle inputs.
    const frontendLicenses = {...readerLicenses};
    if (!pkg.dependencies?.['@noble/hashes']) delete frontendLicenses['@noble/hashes'];
    else if (pkg.dependencies['@noble/hashes'] !== '1.8.0') throw new Error('Streaming SHA-256 must match the reviewed version');
    if (!pkg.dependencies?.jszip) delete frontendLicenses.jszip;
    else if (pkg.dependencies.jszip !== '3.10.1') throw new Error('EPUB ZIP runtime must match the reviewed version');
    if (pkg.dependencies?.['simple-mind-map']) await addNotices(root, plugin, dependencies, frontendLicenses, license, lock, official);
    if(dependencies.has('jszip')){
      plugin.set('LICENSES/EPUB-ZIP-transitive.txt',await regularFile(join(root,'licenses/epub-ZIP-notices.txt'),'EPUB ZIP dependency notices'));
    }
    frontendProof = json({schemaVersion: 1, inputs, sha256: sha256(plugin.get('index.js'))});
  } else {
    // Historical pre-Reader package callers run the separate frontend build first.
    plugin.set('index.js', await regularFile(join(root, 'dist/index.js')));
  }

  const entries = [...companionEntries];
  const desktopBootstrap = await optionalStat(join(root, 'scripts/desktop-bridge.mjs'));
  if (desktopBootstrap) {
    if (!desktopBootstrap.isFile()) throw new Error('Desktop bootstrap must be a regular source file');
    entries.push('desktop-bridge.mjs');
  }
  const launcher = await optionalStat(join(root, 'scripts', serveLauncher));
  if (launcher) {
    if (!launcher.isFile()) throw new Error('Serve launcher must be a regular public source file');
    entries.push(serveLauncher);
    companion.set('scripts/hermes-serve.env.example', await regularFile(join(root, 'scripts/hermes-serve.env.example')));
  } else if (official) throw new Error('The official shared Bridge requires the Serve launcher');
  // Preserve historic packages. Compact all five entry points for new private builds.
  const groups = desktopBootstrap ? [entries.filter(name => name !== 'bridge.mjs'), ['bridge.mjs']] : [entries];
  const inputs = Object.create(null);
  for (const group of groups) {
    const bundled = await build({
      absWorkingDir: root, entryPoints: group.map(file => 'scripts/' + file), outdir: 'dist/bridge-companion/scripts',
      outExtension: {'.js': '.mjs'}, write: false, bundle: true, preserveSymlinks: true, platform: 'node', format: 'esm', target: 'node24',
      ...(reviewed || (group.length === 1 && group[0] === 'bridge.mjs') ? {minify: true, keepNames: true} : {}),
      legalComments: 'eof', metafile: true, logLevel: 'silent', define: {__SAC_BRIDGE_VERSION__: JSON.stringify(pkg.version)},
      banner: {js: "import { createRequire as __packageCreateRequire } from 'node:module'; const require = __packageCreateRequire(import.meta.url);"},
    });
    for (const file of bundled.outputFiles) {
      const name = slash(relative(join(root, 'dist/bridge-companion/scripts'), file.path));
      if (!group.includes(name)) throw new Error('Unexpected companion output: ' + name);
      companion.set('scripts/' + name, Buffer.from(file.contents));
    }
    Object.assign(inputs, bundled.metafile.inputs);
  }
  const dependencies = inspectInputs(inputs, tracked);
  await addNotices(root, companion, dependencies, bridgeLicenses, license, lock, official);
  companion.set('scripts/bridge.env.example', await regularFile(join(root, 'scripts/bridge.env.example')));
  const track = launcher ? 'shared-service' : 'studio-compatible';
  const identity = {schemaVersion: 1, pluginName: manifest.name, pluginVersion: manifest.version, track};
  if (official) companion.set('README.md', plugin.get('README.md'));
  await setCompanionIdentity(root, companion, identity, official);
  if (reviewed) {
    const {buildShot}=await import(pathToFileURL(join(root,'scripts/shot/build.mjs')).href);
    shotInputs=await buildShot(root,plugin);
    const shotPackages=inspectInputs(Object.fromEntries(shotInputs.map(k=>[k,{}])),tracked);
    await addNotices(root,plugin,shotPackages,{
      'tesseract.js':'LICENSE.md','tesseract.js-core':'LICENSE','bmp-js':'LICENSE',
      'regenerator-runtime':'LICENSE','is-url':'LICENSE-MIT','wasm-feature-detect':'LICENSE'
    },license,lock,true);
    plugin.set('LICENSES/tessdata-fast-LICENSE',await regularFile(join(root,'assets/ocr/LICENSE-tessdata-fast')));
    for (const path of ['screenshot/worker.cjs', 'screenshot/tesseract-core-lstm.wasm', 'screenshot/ocr/eng.traineddata', 'screenshot/ocr/chi_sim.traineddata']) {
      if (sha256(plugin.get(path)) !== reviewed.pins[path]) throw Error('Review screenshot runtime: ' + path);
    }
    if (lock.packages[''].license !== pkg.license) throw Error('Lockfile license mismatch');
    for (const path of ['THIRD-PARTY-NOTICES.md', 'LICENSE-LEGACY.md', 'PRIVACY.md']) {
      const bytes = await regularFile(join(root, path));
      if (sha256(bytes) !== reviewed.pins[path]) throw Error('Review legal document: ' + path);
      plugin.set(path, bytes);
      companion.set(path, bytes);
    }
    for (const files of [plugin, companion]) for (const [path, bytes] of files) {
      if (path.startsWith('LICENSES/') && sha256(bytes) !== reviewed.pins[path]) throw Error('Review license: ' + path);
    }
  }
  if (!reviewed && ['0.4.86', '0.4.87'].includes(manifest.version)) {
    const reviewedPins = {
      "THIRD-PARTY-NOTICES.md": "f4cc999e889e8d55b853d4290c52ebda3edb450f6c34ab72816e16fca99ec50d",
      "LICENSE-LEGACY.md": "9d9c4f25a308f6d0c99decf41b3ee2fc662493df22ea8ef9e3425970ca543f21",
      "PRIVACY.md": "858f067a55386eb7ea3629d330b7580a16d926cd73811246510da276091b77ba",
      "LICENSES/EPUB-ZIP-transitive.txt": "01e8305fe337eeca7c8b1fba52230f32b804ab2f8e26a83e93fb5805621c0573",
      "LICENSES/_noble_hashes-LICENSE": "4f221aee6e072336700c408c68ab3b96a3fc09f6aebe6f48f1bd99e5ef13faec",
      "LICENSES/_socket.io_component-emitter-LICENSE": "0f0b408b8b871d983e767528c6dc51e0ad7efaa022890c449fe2b2e1ee24dbb7",
      "LICENSES/_svgdotjs_svg.js-LICENSE.txt": "455113977c98c54dad8598e092b99aad6be0ed8c5c4a0722154acf4b21df4730",
      "LICENSES/debug-LICENSE": "3a61c6c96caf5c1d9b623fb9b04c822b783dfcb78aa7e49c76a3f643e6ed7f95",
      "LICENSES/deepmerge-license.txt": "df9f7d1de68a86422c9c59579b5febcdefc6705ea3926e911fc29b7eddb75c18",
      "LICENSES/engine.io-client-LICENSE": "70aebb46c7195354683546b0ffebd5989cb18e726e715d9ba71d964f929f0075",
      "LICENSES/engine.io-parser-LICENSE": "d96e657000a00ad35280309c8a3d66db9c575efaa652720b82e619185581c835",
      "LICENSES/eventemitter3-LICENSE": "3aecc12b1cb28832b5f65ab64291de96568c3f236a74d646281b4491f7bcadbf",
      "LICENSES/jszip-LICENSE.markdown": "566c953c6090b1218ca6217dd7359d45dde46581968586dc607d59a78af6a9c4",
      "LICENSES/ms-license.md": "1662fae9b5314d11cf51284e2dcd1f006a354f7343f08712a730fcff9a359801",
      "LICENSES/simple-mind-map-MIT.txt": "8a19b651678a6a644640524d984ed89d0b9a78c662545715218a05130c7329c7",
      "LICENSES/socket.io-client-LICENSE": "73cb68c437d59e066f9386ef97be57298df4db119fdbd7d7150817c6dbd9f189",
      "LICENSES/socket.io-parser-LICENSE": "7fcf6b69636551493328a8cd9a5241843d7b246b3c42ed7b06c777fc5f044b86",
      "LICENSES/uuid-LICENSE.md": "beaa6b04fb82e41dd2ad679e19e27953afb5999b1abbb455b6564e78ebfeb332",
      "LICENSES/ws-LICENSE": "2b29dcfe0d6471f7e8c92c5fb38c9f93edee10330937055440192f1832b1ecef",
      "LICENSES/xmlhttprequest-ssl-LICENSE": "a5f35901ee8b2039a7431144c23dd10bd47c1d07bcee0cd3a536421d86412214"
};
    if (lock.packages[''].license !== pkg.license) throw Error('Lockfile license mismatch');
    for (const path of ['THIRD-PARTY-NOTICES.md', 'LICENSE-LEGACY.md', 'PRIVACY.md']) {
      const bytes = await regularFile(join(root, path));
      if (sha256(bytes) !== reviewedPins[path]) throw Error('Review legal document: ' + path);
      plugin.set(path, bytes);
      companion.set(path, bytes);
    }
    for (const files of [plugin, companion]) for (const [path, bytes] of files) {
      if (path.startsWith('LICENSES/') && sha256(bytes) !== reviewedPins[path]) throw Error('Review license: ' + path);
    }
  }
  // Ship the same reviewed runtime, notices and license in the plugin itself.
  // Fresh desktop installs do not need a second download or a terminal window.
  if (desktopBootstrap) for (const [name, bytes] of companion) plugin.set('bridge/' + name, bytes);
  return {name: manifest.name, version: manifest.version, track, plugin, companion, frontendProof, shotInputs,
    bridgeInputs: Object.keys(inputs).map(slash)};
}

export function describeArchive(file, entries, bytes) {
  const files = Object.fromEntries([...entries.keys()].sort(comparePaths).map(name => [name, sha256(entries.get(name))]));
  return {file, sha256: sha256(bytes), files};
}

export async function buildPackages(root = scriptRoot) {
  root = resolve(root);
  const result = await prepareDistribution(root);
  const {name, version, track} = result;
  const dist = join(root, 'dist');
  if ((await optionalStat(dist))?.isSymbolicLink()) throw new Error('Refusing a symbolic-link dist directory');
  await mkdir(dist, {recursive: true});
  if (dirname(await realpath(dist)) !== await realpath(root)) throw new Error('Output must stay in project dist');
  const programs = [[name, 'package.zip', result.plugin], ['bridge-companion', 'bridge-companion.zip', result.companion]];
  for (const path of [name, 'bridge-companion', 'index.js', 'reader-frontend-build.json', 'package.zip', 'bridge-companion.zip', 'package-manifest.json']) {
    if ((await optionalStat(join(dist, path)))?.isSymbolicLink()) throw new Error('Refusing a symbolic-link package output');
  }
  const archives = [];
  for (const [folder, file, entries] of programs) {
    const directory = join(dist, folder);
    await rm(directory, {recursive: true, force: true});
    await mkdir(directory);
    for (const [path, bytes] of entries) {
      await mkdir(dirname(join(directory, path)), {recursive: true});
      await writeFile(join(directory, path), bytes);
    }
    const bytes = await zipFiles(entries);
    await verifyProgramZipPaths(bytes);
    await writeArtifact(join(dist, file), bytes);
    const published = await regularFile(join(dist, file));
    if (!published.equals(bytes)) throw new Error('Archive write verification failed');
    await verifyZip(published, entries);
    archives.push(describeArchive(file, entries, published));
  }
  if (result.frontendProof) {
    await writeArtifact(join(dist, 'index.js'), result.plugin.get('index.js'));
    await writeArtifact(join(dist, 'reader-frontend-build.json'), result.frontendProof);
  }
  const manifest = {name, version, track, plugin: archives[0], companion: archives[1]};
  await writeArtifact(join(dist, 'package-manifest.json'), json(manifest));
  return manifest;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await buildPackages();
  console.log(JSON.stringify({version: result.version, plugin: result.plugin.file, companion: result.companion.file}));
}
