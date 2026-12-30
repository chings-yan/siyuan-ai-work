import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const repository = new URL('../', import.meta.url);
const source = readFileSync(new URL('.github/workflows/publish-0.4.84.yml', repository), 'utf8').replaceAll('\r\n', '\n');
const sha256 = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const payload = ['package.zip', 'bridge-companion.zip', 'siyuan-ai-collab-0.4.84-source.zip', 'package-manifest.json', 'source-manifest.json'];

function temporaryRoot(t: TestContext, purpose: string) {
  const root = mkdtempSync(join(tmpdir(), 'release-0484-' + purpose + '-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

// Run the actual embedded Node gates, with the trusted job outputs supplied separately from downloaded files.
function runCheck(marker: string, cwd: string, env: Record<string, string>, ...args: string[]) {
  const block = new RegExp(`<<'${marker}'\\n([\\s\\S]*?)^ +${marker}$`, 'm').exec(source);
  assert.ok(block, `missing v0.4.84 workflow check ${marker}`);
  return spawnSync(process.execPath, ['--input-type=module', '-', ...args], {
    cwd, env: { ...process.env, ...env }, encoding: 'utf8', input: block[1],
  });
}

function requireRejected(result: ReturnType<typeof runCheck>, reason: string) {
  assert.equal(result.error, undefined, reason);
  assert.notEqual(result.status, 0, reason);
}

function transferFixture(t: TestContext) {
  const root = temporaryRoot(t, 'transfer');
  const release = join(root, 'release');
  const dist = join(release, 'dist');
  const notes = Buffer.from('读 · 行 阅读与任务 0.4.84\n阅读与模型设置。\n');
  const commit = 'a'.repeat(40);
  const tree = 'b'.repeat(40);
  const originals: Record<string, string> = {
    'package.zip': 'frontend',
    'bridge-companion.zip': 'companion',
    'siyuan-ai-collab-0.4.84-source.zip': 'source',
    'package-manifest.json': JSON.stringify({
      name: 'siyuan-ai-collab', version: '0.4.84', track: 'shared-service',
      plugin: { file: 'package.zip', sha256: sha256('frontend') },
      companion: { file: 'bridge-companion.zip', sha256: sha256('companion') },
    }),
    'source-manifest.json': JSON.stringify({
      repository: 'https://github.com/chings-yan/siyuan-ai-work', commit, tree, version: '0.4.84', license: 'AGPL-3.0-only',
    }),
  };
  const sumsFor = (files: Record<string, string>) => payload.map(name => sha256(files[name]) + '  ' + name + '\n').join('');
  const sums = sumsFor(originals);
  const trusted = {
    EXPECTED_SHA: commit, EXPECTED_TREE: tree, REVIEWED_COPY_SHA256: sha256(notes), VERIFIED_SUMS_SHA256: sha256(sums),
  };
  function reset() {
    rmSync(release, { recursive: true, force: true });
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(release, 'RELEASE.md'), notes);
    for (const [name, bytes] of Object.entries(originals)) writeFileSync(join(dist, name), bytes);
    writeFileSync(join(dist, 'SHA256SUMS'), sums);
  }
  function check(overrides: Record<string, string> = {}) {
    return runCheck('VERIFY_TRANSFER', root, { ...trusted, ...overrides });
  }
  function replaceChecksummed(name: string, bytes: string) {
    writeFileSync(join(dist, name), bytes);
    const changedSums = sumsFor({ ...originals, [name]: bytes });
    writeFileSync(join(dist, 'SHA256SUMS'), changedSums);
    return { VERIFIED_SUMS_SHA256: sha256(changedSums) };
  }
  reset();
  return { root, release, dist, notes, commit, tree, originals, sums, trusted, reset, check, replaceChecksummed };
}

test('0.4.84 publishing uses pinned actions, least privilege and the verified immutable artifact', () => {
  const [verify, publish] = source.split('\n  publish:\n');
  assert.ok(publish);
  assert.match(verify, /push:\n    branches: \[main\]\n    paths: \[\.github\/workflows\/publish-0\.4\.84\.yml\]\n  workflow_dispatch:/);
  assert.match(verify, /\npermissions:\n  contents: read\n/);
  assert.match(verify, /concurrency:\n  group: publish-0\.4\.84\n  cancel-in-progress: false/);
  assert.match(verify, /EXPECTED_SHA: \$\{\{ github\.sha \}\}/);
  assert.match(verify, /if: github\.repository == 'chings-yan\/siyuan-ai-work' && github\.ref == 'refs\/heads\/main'/);
  assert.match(verify, /ref: \$\{\{ github\.sha \}\}\n          clean: true\n          fetch-depth: 2\n          persist-credentials: false/);
  assert.equal((source.match(/contents: write/g) || []).length, 1);
  assert.match(publish, /needs: verify/);
  assert.match(publish, /permissions:\n      contents: write\n      actions: read/);
  assert.deepEqual([...source.matchAll(/uses: (\S+)/g)].map(match => match[1]), [
    'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
    'actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9',
    'actions/download-artifact@9000827ccba6bdab643e8b6fd33ac0654aef8333',
    'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1',
  ]);
  assert.equal((source.match(/node-version: '24'\n          package-manager-cache: false/g) || []).length, 2);
  assert.match(verify, /npm ci --no-audit --no-fund/);
  assert(verify.includes('SIYUAN_TEST_PWSH="$(command -v pwsh)"') && verify.includes("export SIYUAN_TEST_PWSH"));
  assert.match(verify, /for phase in before after; do/);
  assert.match(verify, /if \[\[ "\$phase" == after \]\]; then npm run package; fi/);
  assert.match(verify, /NODE_OPTIONS='--max-old-space-size=6144 --test-reporter=tap' npm test \| tee "\$log"/);
  assert.match(verify, /artifact-id: \$\{\{ steps\.upload\.outputs\.artifact-id \}\}/);
  assert.match(verify, /source-tree: \$\{\{ steps\.commit\.outputs\.tree \}\}/);
  assert.match(verify, /sums-sha256: \$\{\{ steps\.assets\.outputs\.sums-sha256 \}\}/);
  assert.match(verify, /sums_sha256=\$\(sha256sum dist\/SHA256SUMS \| cut -d' ' -f1\)/);
  const uploadPaths = verify.split('          path: |\n')[1].trim().split('\n').map(line => line.trim());
  assert.deepEqual(uploadPaths, [...payload.map(name => 'dist/' + name), 'dist/SHA256SUMS', 'RELEASE.md']);
  assert.match(publish, /run: '\[\[ "\$ARTIFACT_ID" =~ \^\[1-9\]\[0-9\]\*\$ \]\]'/);
  assert.match(publish, /artifact-ids: \$\{\{ needs\.verify\.outputs\.artifact-id \}\}\n          merge-multiple: true\n          path: release\n          digest-mismatch: error/);
  assert.match(publish, /EXPECTED_TREE: \$\{\{ needs\.verify\.outputs\.source-tree \}\}/);
  assert.match(publish, /VERIFIED_SUMS_SHA256: \$\{\{ needs\.verify\.outputs\.sums-sha256 \}\}/);

  // Public mutations are ordered after absence checks and verification; the tag acquisition is atomic.
  let previous = -1;
  for (const stage of [
    '          require_main\n          existing=',
    '[[ -z "$existing" ]]',
    '[[ "$tag_status" == 404 ]]',
    'release_id=$(gh api --method POST "$api/releases"',
    '          verify_release true\n',
    '          require_main\n          # Creating a new ref fails atomically',
    'gh api --method POST "$api/git/refs" -f ref=refs/tags/v0.4.84 -f sha="$EXPECTED_SHA"',
    'gh api --method PATCH "$api/releases/$release_id" -F draft=false -f make_latest=true',
    '          verify_release false\n',
    'gh api "$api/git/ref/tags/v0.4.84"',
  ]) {
    const position = publish.indexOf(stage);
    assert.ok(position > previous, `missing or reordered release safety stage: ${stage}`);
    previous = position;
  }
  assert.match(publish, /\[\[ "\$main_sha" == "\$EXPECTED_SHA" \]\]/);
  assert.match(publish, /--rawfile notes release\/updates\.md --slurpfile assets "\$RUNNER_TEMP\/verified-release-assets\.json"/);
  assert.match(publish, /\.draft == \$draft and \.prerelease == false and \.body == \$notes/);
  assert.match(publish, /sort_by\(\.name\)\) == \$assets\[0\]/);
  assert.match(publish, /-f target_commitish="\$EXPECTED_SHA"/);
  assert.match(publish, /\.object\.type == "commit" and \.object\.sha == \$sha/);
});

test('0.4.84 starts at the single reviewed parent and preserves historical release files byte for byte', () => {
  assert.match(source, /\[\[ "\$GITHUB_WORKFLOW_REF" == "chings-yan\/siyuan-ai-work\/\$workflow@refs\/heads\/main" \]\]/);
  assert.match(source, /\[\[ "\$GITHUB_WORKFLOW_SHA" == "\$EXPECTED_SHA" && "\$\(git rev-parse HEAD\)" == "\$EXPECTED_SHA" \]\]/);
  assert.match(source, /parents=\$\(git show --no-patch --format=%P HEAD\)/);
  assert.match(source, /\[\[ "\$parents" == '635f142863046d536d5cdbd090b1762ffb7cd006' \]\]/);
  assert.match(source, /git -c core\.filemode=true status --porcelain=v1 --untracked-files=all --ignored/);
  assert.match(source, /\[\[ -z "\$checkout_status" \]\]/);
  assert.match(source, /changed=\$\(git diff --name-only HEAD\^1 HEAD -- "\$workflow"\)/);
  assert.match(source, /\[\[ "\$changed" == "\$workflow" \]\]/);
  assert.match(source, /git diff --quiet HEAD\^1 HEAD -- \.github\/workflows ':\(exclude\)\.github\/workflows\/publish-0\.4\.84\.yml'/);
  const historical: Record<string, string> = {
    ".github/workflows/publish-0.4.80.yml": "42e0dc225d41dda181203947164dd2aee3e2dec9c6d89a8997cf0543749e2c5a",
    "test/release-workflow-0480.test.ts": "3883fe57b145d84a5614e36319d9d3dc2f02ac481b41ee0a2588493a6db2b266",
    "test/fixtures/release-copy-0480.md": "38530f11a58175002c598ef100e5ebb47f5bfd3f399e07b661247cde7cdbbd7a",
    "test/fixtures/release-manifest-0480.json": "257814b8127ef086dc634951dc855039b25039fa64beaf993ed7a0037aea720a",
    ".github/workflows/publish-0.4.71.yml": "2e6a07f84fdb9145e0bd19635629e328edaf41edf123d1c5e5e2d51038bf2994",
    "test/release-workflow-0471.test.ts": "acdae340ab5d64af756216893e66505c3a7406c217e3f27b896fdfdc220e52cd",
    "test/fixtures/release-copy-0471.md": "21b5b14c6a4aa2889616e7de41ad93c1e1d5301c2015244a47f36f15ab2b240b",
    "test/fixtures/release-manifest-0471.json": "e514a71897265352f43ce2dd5a44f5d16d66f66a0cacabc19d67b948e1d080eb",
    ".github/workflows/publish-0.4.61.yml": "954b7acca401c26d90720cca3b1e881dc2ec15c9301ac537563ccba88a5117b5",
    "test/release-workflow-0461.test.ts": "12e48fa8a60cb0296ea7a444d227b538b7c51a8c01012b8c5009dd49503035f2",
    "test/fixtures/release-copy-0461.md": "0a32fa188c92838b0452acd93e76c08154f9f26619f89558fa242db61757ffe3",
    "test/fixtures/release-manifest-0461.json": "c85f5150d8bff560f05c89513a55d8fd941977f026d36e873c2986bdc647b324",
    ".github/workflows/publish-0.4.60.yml": "09877381f4ee9a6c03aac4614ed4e12b7edb0af22c571ff77f48cabebb11f377",
    "test/release-workflow-0460.test.ts": "3af88a5a274b29845f9eb0e72c9e7803f63155b307fecd095f50547685cbf786",
    "test/fixtures/release-copy-0460.md": "f47901ebf1e5b6127c25e0900a058dacc9126ae6edb9e3192a1b2738a5e1827a",
    "test/fixtures/release-manifest-0460.json": "bd88a2c8297c396437ad11b2827edef407855246d06be958fcc20623c73ed95c",
    ".github/workflows/publish-0.4.58.yml": "326ed14a6fa0985700ff0d56fff7dc54fde493d99984715bb74fa732e4fa1fe4",
    "test/release-workflow-0458.test.ts": "ae94ee86e46992e1227e4d09ad49f543479bfa84a8df038b62ea9f4fa1b262b6",
    "test/fixtures/release-copy-0458.md": "cc33dce26f164d7436aa78a546b35883228bbac5b5855c4cddb0caafc01531f7",
    "test/fixtures/release-manifest-0458.json": "f71a5bdbfb82cc2906eb3fc4f8685326a195e7d1cdc7fc24f41d2d51195b996e",
    ".github/workflows/publish-0.4.54.yml": "bd08e451d4e8b4efcd67ceb56f1ded3b230531eaf60a44398a7ea7a646e34fd7",
    "test/release-workflow-0454.test.ts": "2ab41fcd68ad44e51f1131ceb9c127098dfab274394f24af7cb41cc6a2fac047",
    "test/fixtures/release-copy-0454.md": "5dfd1e6aa5cd559693c73757b7d05312d75ef39d70a325a6e3c535486de2cb59",
    "test/fixtures/release-manifest-0454.json": "ed69f5f0f2b669f26fdadb38c3e48dd246795a25d894640b4d5a8cfee590c6da",
    ".github/workflows/publish-0.4.52.yml": "e84e2fe80153f9aefb49e920671d7cc6bb124fc179f35aaf3b5ca2f5f896b892",
    "test/release-workflow-0452.test.ts": "c93e2e476505aa430fe4a790ee647da6d66030474f75b4807419b0baef3f4371",
    "test/fixtures/release-copy-0452.md": "c7c89f3d601abba0bd3aa3e0065b8b4292663fd4cf8fcffccec92643e04c9010",
    "test/fixtures/release-manifest-0452.json": "e575488b2a4df7fe181ce0d84ef95f3708cb6460bb89dde9eda671f6b186fa85",
    ".github/workflows/publish-0.4.51.yml": "0c52bb33c1ca0339538450824c0196238e7379c08b9e858272b984f43bb26c0b",
    "test/release-workflow-0451.test.ts": "209ba5573d123da62c419f454a82e3434ac89cbe68f9db17e5d419dd5078fb42",
    "test/fixtures/release-copy-0451.md": "fd7aa4a77ea00ebdc286df4dd37608b8e42441c3a63004398a0e52f656b722be",
    "test/fixtures/release-manifest-0451.json": "5f73173d4d25b2fce9c019f5a8035b3dcdfbd8b061e1836a31d7ceda0c75266e",
    ".github/workflows/publish-0.4.43.yml": "a14e22deee0870c3c4aaccece79a35dd5f91be4f39e7cf3d4451a3910dc675a2",
    "test/release-workflow-0443.test.ts": "43acbc82f1dd2fc4b3f1c5babe3ed4c0b44a542aee11e4b7869a0dbb8e622b39",
    "test/fixtures/release-copy-0443.md": "8be3f758e8acb8570aa9953f2d29d74a4018b8c0cfcb8273130c3620bb3cdded",
    "test/fixtures/release-manifest-0443.json": "d1e0e873b6bbc56e33a61cce6548e57b6277d410054ae04b5dd00e658a5c2517",
    ".github/workflows/publish-0.4.37.yml": "75dd8cc445f06d884e3951bb36d09359b679a6221565a120de950be760208c28",
    "test/release-workflow-0437.test.ts": "41c4d8019136e6a12c91539aa702ee06fdca4117e547c79fbb9b9683d0c6cd28",
    "test/fixtures/release-copy-0437.md": "71cb40c15a22f0761f062d1fb0c5c480fcd27893896ee650b6e5a535f883fdcf",
    "test/fixtures/release-manifest-0437.json": "7ac7f1d8e4430f9a585490cea3eac7ae335b79487689080104c0a1c7f9218546",
    ".github/workflows/publish-0.4.33.yml": "04c0cfbb0549f1c437a3f4c2386a97f7dfa5e026c0ff090eea7a60ecf86b1c55",
    "test/release-workflow-0433.test.ts": "1596dc843d5253a2142749e851348f417904baef6207e363bd6e6e9d83d8daa9",
    "test/fixtures/release-copy-0433.md": "a5355963044c735630cdfbea70259966d674bea062464c364f98b2a46e4f659a",
    "test/fixtures/release-manifest-0433.json": "ec823e59ec916bb15796d5596ef77d9255dffe97742cff9517922cddb77ae073",
    ".github/workflows/publish-0.4.32.yml": "8e4cc7a6050da7d0d2e44232e7f1717d0519669353de861754d3039be295ef73",
    "test/release-workflow-0432.test.ts": "fa0848cf919cc1e3113b7ad32bd27adb3176015adfd23a9db83951ba32a3cbb9",
    "test/fixtures/release-copy-0432.md": "c69706ea4fcbfe2e00ad5c7f218e51e359ef6c00a90632397a49e4970152265e",
    "test/fixtures/release-manifest-0432.json": "d338fff247071584fc37856fba5329abb61538892f0b4a077f16f38d52ed4901",
    ".github/workflows/publish-0.4.31.yml": "ce04fd6d14c348785bcb2e4c86534e7708b06c9b2b29c236868687440a36bbae",
    "test/release-workflow-0431.test.ts": "10b5d8edd7104a0db085a77b8d25984aeee6be2d821d0d3a3a546f40a16deceb",
    "test/fixtures/release-copy-0431.md": "8aff59017a38ea06f5032946ec8fb87c1c264e73f175996fbb7850098691c3d3",
    "test/fixtures/release-manifest-0431.json": "cafc7ae30d2c3fe47117e3e94518cbbdc774b1274ae28c106c2f91640ef52afc",
    ".github/workflows/publish-0.4.30.yml": "f9f47f4b3793bcf386f2bf9143c43f63b113eb758db93435af28f122b78a9232",
    "test/release-workflow-0430.test.ts": "b3b3125ed49d0bd51b0da929a5864fd43ce70c4d352a532f14ceecdce964fda7",
    "test/fixtures/release-copy-0430.md": "e352490ffbd854e4c7bef29385df40709c9c10de8552026abbaf71840551372f",
    "test/fixtures/release-manifest-0430.json": "af423c9fe284a5d955128cf4f5b5ff3b49d6eed7c89ad598b04d1dc4406a5d97",
    ".github/workflows/publish-0.4.25.yml": "a6e65639eac65eeeaf97391d4775930ffed19f668f037189de77ac33de6fb592",
    "test/release-workflow-0425.test.ts": "123ab520f406efa1470375a16ce1a7e6a63904514f5d677b7cbbb5fd8c736703",
    "test/fixtures/release-copy-0425.md": "93349ce30a9851aa72576af3caee6b54bad90db3dcf7eed47edb009e14248ffa",
    "test/fixtures/release-manifest-0425.json": "27fcc01be7aada5db0abc36fa54c7de00711559c52d622905cab3b591dc97d7c",
    ".github/workflows/publish-0.4.21.yml": "0c7009cf2d4076e87cdd91738a709b96c2f03cc2c9744405ad1413214d98e49b",
    "test/release-workflow-0421.test.ts": "4bc685475dd421ae3523396d3144933bf27e70d2f783233d3089fcffd154c72f",
    "test/fixtures/release-copy-0421.md": "852f8b2a4b002cb8c0983c356f244bec6e6c87047066a8ef9b595eb4a61ff6bb",
    "test/fixtures/release-manifest-0421.json": "78b657965c6881794b9110d2277eead8e74c5afcf7495430869f6e9bb6579c1a",
    ".github/workflows/publish-0.4.13.yml": "75d526abf0e28e96e87ad59612dc7afebc31b2781d3cd6d6a70a52121612025e",
    "test/release-workflow-0413.test.ts": "e59b705eda73aa66c5ecacc62f036a21b1a09325dc06520aecea3455c4a92c4e",
    "test/fixtures/release-copy-0413.md": "ba534514c81c2a33adfc96db27bb5176749f18315c0e4ffde1fc0c6140045986",
    "test/fixtures/release-manifest-0413.json": "41128d96d46d1aeef647fc3c1a844d2a0b340958a28162993b1a35c8aa704d62",
    '.github/workflows/publish-0.4.12.yml': 'bb9371e987f06e0f355aa6a30d031c4a1e18f0f42deef91331b45560f57165c3',
    'test/release-workflow-0412.test.ts': 'ea39754d67a77e556a6f1b6c52ea15ae0497cba556364472ab39b2015eb30ae4',
    'test/fixtures/release-manifest-0412.json': 'daccd54ba1587d61f679a9c80cde7d62a4afaf0233d4a3e2e3009501c408c5de',
    'test/fixtures/release-copy-0412.md': 'c789d669212cf5d00f58d04d9d0fc75f94b6b3d147078230b89a9f7b77905750',
    '.github/workflows/publish-0.4.11.yml': 'dc47c2be40b0bdf2f94e5cdcfb1f4abb429c49e3c82598bc08d8a0bd44f8b5fd',
    'test/release-workflow-0411.test.ts': 'aaba56ef8240ddb9b5c5e007660ebede6a78c2a8364ed8c095e10d6f28074251',
    '.github/workflows/publish-0.4.10.yml': 'b963974b142933f3d3d73f4fe710ea3a9edd9f82c5e79d24c673e2e3340ffc85',
    'test/release-workflow-0410.test.ts': '8a711109557d27f4fa9c48047756a9901f1948dd53c8b931f1ab391ba5c0fccc',
    '.github/workflows/publish-0.4.9.yml': 'b7db79906ce6d5b495779f818840962f0e7570b4a989be2d7e5473ddf2783915',
    'test/release-workflow-049.test.ts': '66af6846987aa45737b5f21eace8b1b2f2fbaa36b1cdf0267c4015fdf0a02c3a',
    '.github/workflows/publish-0.4.8.yml': '3a0c59cc8ef9c902e2a2c83dd61d27247b309e60f77ab9999ae104e1905848bc',
    'test/release-workflow-048.test.ts': 'c0b4990656898370ea6dab05bc7a75a68883049de826d17206d5c957b4b05a67',
    '.github/workflows/publish-0.3.25.yml': '40e337d1ae25733c15ff5c21a12271a7c3cfcfecc4b1bdce3a46773a947eefea',
    '.github/workflows/publish-0.3.26.yml': 'd4dd82e42305b47c76d3755b2d25f079ad7e3d2ebc288f81b006b0eca26d76e8',
    '.github/workflows/publish-0.3.27.yml': '2f05a387139e41b2307756a1ae817116934179006fb9171b479cecb7f9b965ee',
    '.github/workflows/publish-0.3.28.yml': '80cf7581e3aaf6cb83d5fe68a6722359e75fa092ef891e8b967eb163d8dd7275',
    '.github/workflows/publish-0.3.29.yml': '916183a80402ecac9303e5f20bed55299bb2a2d3850384b5467c64095376e513',
    '.github/workflows/publish-0.4.0.yml': '3a5e03db7e285065cad90454199832c3788026b2bea1a0fe2dfdd609266b8bcd',
    '.github/workflows/refresh-release-copy-0.3.27.yml': '1d7365a8203f188f9e0ba2f14a141524d78ed995fbc42536eb2b0cd7072005fb',
    'test/release-workflow.test.ts': '283a4c576c7c067758d7f587e17edb6e5f1c1e792a3a786c282e83054f680e65',
  };
  for (const [path, digest] of Object.entries(historical)) assert.equal(sha256(readFileSync(new URL(path, repository))), digest, path);
});

test('0.4.84 requires the exact complete default TAP result with no skipped or incomplete tests', t => {
  const root = temporaryRoot(t, 'tap');
  const log = join(root, 'test.log');
  const good = 'TAP version 13\n1..4\n# tests 4\n# suites 0\n# pass 4\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 10.2\n';
  function check(summary: string, expected = '4') {
    writeFileSync(log, summary);
    return runCheck('VERIFY_TESTS', root, { REVIEWED_TEST_COUNT: expected }, log);
  }
  const pass = check(good);
  assert.equal(pass.status, 0, pass.stderr);
  for (const key of ['tests', 'pass']) requireRejected(check(good.replace(`# ${key} 4`, `# ${key} 3`)), `incomplete ${key}`);
  for (const key of ['fail', 'cancelled', 'skipped', 'todo']) requireRejected(check(good.replace(`# ${key} 0`, `# ${key} 1`)), `nonzero ${key}`);
  for (const bad of [good.replace('# skipped 0\n', ''), good + good, good.replace('# pass 4', '# pass 4 extra')]) {
    requireRejected(check(bad), 'malformed or repeated TAP totals');
  }
  for (const expected of ['', '0', '04', '-4', '4.0', 'PENDING_REVIEWED_TEST_COUNT']) {
    requireRejected(check(good, expected), `unreviewed test count ${expected}`);
  }
});

test('0.4.84 checks formal manifest identity and the exact reviewed UTF-8 release copy', t => {
  const root = temporaryRoot(t, 'identity');
  const notes = Buffer.from('读 · 行 阅读与任务 0.4.84\n阅读与模型设置。\n');
  const json = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  function reset() {
    const identity = { name: 'siyuan-ai-collab', version: '0.4.84', license: 'AGPL-3.0-only' };
    json('package.json', { ...identity, scripts: {
      test: 'node --import tsx --test test/*.test.ts', pretest: 'node scripts/prepare-pdf-test-runtime.mjs',
    } });
    json('package-lock.json', { ...identity, packages: { '': identity } });
    json('plugin.json', {
      ...identity, displayName: { default: '读 · 行', 'zh-CN': '读 · 行 阅读与任务' },
      author: 'chings-yan', url: 'https://github.com/chings-yan/siyuan-ai-work', minAppVersion: '3.8.4',
      backends: ['windows'], frontends: ['desktop'], readme: { default: 'README.md', 'zh-CN': 'README.md' }, icon: 'icon.png', preview: 'preview.png',
      description: { 'zh-CN': "边读边记，与 AI 深度对话，用思维导图梳理知识，把想法变成任务，把任务排进日程。" },
    });
    writeFileSync(join(root, 'README.md'), notes);
    writeFileSync(join(root, 'RELEASE.md'), notes);
  }
  function check(overrides: Record<string, string> = {}) {
    return runCheck('VERIFY_IDENTITY', root, {
      REVIEWED_COPY_SHA256: sha256(notes), REVIEWED_COPY_BYTES: String(notes.length), ...overrides,
    });
  }
  reset();
  const pass = check();
  assert.equal(pass.status, 0, pass.stderr);
  for (const [path, field, value] of [
    ['package.json', 'version', '0.4.84-private'], ['package-lock.json', 'version', '0.4.0'],
    ['plugin.json', 'name', 'hermes-private'], ['plugin.json', 'author', 'other'],
    ['plugin.json', 'url', 'https://example.invalid'], ['plugin.json', 'backends', ['linux']],
    ['plugin.json', 'description', { 'zh-CN': '旧版简介' }],
    ['package.json', 'license', 'MIT'], ['package.json', 'scripts', { test: 'node --test test/selected.test.ts' }],
    ['package.json', 'scripts', { test: 'node --import tsx --test test/*.test.ts' }],
  ] as [string, string, unknown][]) {
    reset();
    const manifest = JSON.parse(readFileSync(join(root, path), 'utf8'));
    manifest[field] = value;
    json(path, manifest);
    requireRejected(check(), `${path} ${field}`);
  }
  reset();
  requireRejected(check({ REVIEWED_COPY_SHA256: 'c'.repeat(64) }), 'copy digest mismatch');
  requireRejected(check({ REVIEWED_COPY_BYTES: String(notes.length + 1) }), 'copy byte count mismatch');
  writeFileSync(join(root, 'RELEASE.md'), 'different body');
  requireRejected(check(), 'README and release copy diverge');
  const invalid = Buffer.from([0xc3, 0x28]);
  writeFileSync(join(root, 'README.md'), invalid);
  writeFileSync(join(root, 'RELEASE.md'), invalid);
  requireRejected(check({ REVIEWED_COPY_BYTES: String(invalid.length), REVIEWED_COPY_SHA256: sha256(invalid) }), 'non-UTF-8 copy even with a matching digest');
});

test('0.4.84 transfer accepts exactly six verified assets and rejects checksum or artifact substitution', t => {
  const fixture = transferFixture(t);
  const { dist, originals, sums, check, reset, replaceChecksummed } = fixture;
  const pass = check();
  assert.equal(pass.status, 0, pass.stderr);
  assert.deepEqual(JSON.parse(pass.stdout), Object.entries({ ...originals, SHA256SUMS: sums })
    .sort(([a], [b]) => a < b ? -1 : 1)
    .map(([name, bytes]) => ({ name, size: Buffer.byteLength(bytes), digest: 'sha256:' + sha256(bytes), state: 'uploaded' })));
  for (const corrupted of [
    sums.replace('  package.zip', '  ../RELEASE.md'), sums + sums.split('\n')[0] + '\n',
    sums.slice(0, -1), sums.replaceAll('\n', '\r\n'), sums.replace('  package.zip', ' package.zip'),
  ]) {
    reset();
    writeFileSync(join(dist, 'SHA256SUMS'), corrupted);
    requireRejected(check({ VERIFIED_SUMS_SHA256: sha256(corrupted) }), 'malformed checksums despite a trusted sums digest');
  }
  for (const name of payload) {
    reset();
    writeFileSync(join(dist, name), 'substituted artifact');
    requireRejected(check(), `changed ${name} bytes`);
  }
  reset();
  replaceChecksummed('siyuan-ai-collab-0.4.84-source.zip', 'replacement source with matching downloaded checksums');
  requireRejected(check(), 'attacker recomputed downloaded checksums without the trusted job output');
  reset();
  requireRejected(check({ VERIFIED_SUMS_SHA256: 'c'.repeat(64) }), 'wrong trusted checksum digest');
  writeFileSync(join(dist, 'unexpected.txt'), 'extra');
  requireRejected(check(), 'extra attachment');
  reset();
  rmSync(join(dist, 'source-manifest.json'));
  requireRejected(check(), 'missing attachment');
});

test('0.4.84 transfer independently verifies package identity and the verified commit and tree provenance', t => {
  const { dist, originals, reset, check, replaceChecksummed } = transferFixture(t);
  for (const [field, value] of [
    ['repository', 'https://example.invalid'], ['commit', 'c'.repeat(40)], ['tree', 'd'.repeat(40)],
    ['version', '0.4.0'], ['license', 'MIT'],
  ]) {
    reset();
    const manifest = { ...JSON.parse(originals['source-manifest.json']), [field]: value };
    const reviewed = replaceChecksummed('source-manifest.json', JSON.stringify(manifest));
    requireRejected(check(reviewed), `source ${field} mismatch with valid checksums`);
  }
  for (const [field, value] of [['name', 'private-plugin'], ['version', '0.4.84-private'], ['track', 'private']]) {
    reset();
    const manifest = { ...JSON.parse(originals['package-manifest.json']), [field]: value };
    requireRejected(check(replaceChecksummed('package-manifest.json', JSON.stringify(manifest))), `package ${field}`);
  }
  for (const part of ['plugin', 'companion']) {
    for (const [field, value] of [['file', '../package.zip'], ['sha256', 'c'.repeat(64)]]) {
      reset();
      const manifest = JSON.parse(originals['package-manifest.json']);
      manifest[part][field] = value;
      requireRejected(check(replaceChecksummed('package-manifest.json', JSON.stringify(manifest))), `${part} ${field}`);
    }
  }
  reset();
  for (const field of ['EXPECTED_SHA', 'EXPECTED_TREE']) {
    requireRejected(check({ [field]: '' }), `missing trusted ${field}`);
    requireRejected(check({ [field]: 'not-a-git-object' }), `invalid trusted ${field}`);
  }
  assert.equal(readFileSync(join(dist, 'source-manifest.json'), 'utf8'), originals['source-manifest.json']);
});

test('0.4.84 transfer rejects non-files, empty assets, extra paths and non-UTF-8 release notes', t => {
  const { release, dist, notes, reset, check, replaceChecksummed } = transferFixture(t);
  for (const path of [join(release, 'RELEASE.md'), ...[...payload, 'SHA256SUMS'].map(name => join(dist, name))]) {
    reset();
    rmSync(path);
    mkdirSync(path);
    requireRejected(check(), `directory in place of regular file: ${path}`);
  }
  reset();
  requireRejected(check(replaceChecksummed('package.zip', '')), 'empty archive with valid checksums');
  reset();
  writeFileSync(join(release, 'unreviewed-notes.md'), notes);
  requireRejected(check(), 'extra artifact root entry');
  reset();
  writeFileSync(join(release, 'RELEASE.md'), 'changed notes');
  requireRejected(check(), 'release copy substitution');
  const invalid = Buffer.from([0xc3, 0x28]);
  writeFileSync(join(release, 'RELEASE.md'), invalid);
  requireRejected(check({ REVIEWED_COPY_SHA256: sha256(invalid) }), 'invalid UTF-8 body even with matching digest');
});

test('0.4.84 pins the approved public copy and retains the complete regression count', t => {
  const notes = readFileSync(new URL('test/fixtures/release-copy-0484.md', repository));
  assert.equal(notes.length, 2561);
  const root = temporaryRoot(t, 'updates');
  const release = join(root, 'release');
  mkdirSync(release);
  const copy = notes;
  const gate = (bytes: Buffer) => {
    writeFileSync(join(release, 'RELEASE.md'), bytes);
    return runCheck('VERIFY_SUMMARY', root, { REVIEWED_COPY_SHA256: sha256(bytes) });
  };
  requireRejected(gate(Buffer.from(copy.toString().replace('**配色与日历**', '其他内容'))), 'unreviewed release summary');
  const checked = gate(copy);
  assert.equal(checked.status, 0, checked.stderr);
  const body = readFileSync(join(release, 'updates.md'), 'utf8');
  assert.equal(sha256(body), 'c1d666aa3b3d8941cd6a9f713d013a56d25921e0eb10d547b42ac6f00bab0eed');
  const lines = body.split('\n');
  const bullets = lines.filter(line => line.startsWith('- '));
  assert.equal(bullets.length, 12);
  assert.ok(bullets.every(line => /^- [^。]+。$/.test(line)));
  assert.deepEqual(lines.filter(line => line.startsWith('**')), ['**任务与项目**', '**配色与日历**', '**侧栏与今日笔记**']);
  assert.ok(!body.includes('[完整使用指南]'));
  assert.ok(notes.toString('utf8').includes('/blob/v0.4.84/docs/WORKBENCH-GUIDE.md'));
  assert.ok(source.includes('-F body=@release/updates.md'));
  const plugin = JSON.parse(readFileSync(new URL('test/fixtures/release-manifest-0484.json', repository), 'utf8'));
  assert.deepEqual(plugin.description, {
    "default": "Read and take notes side by side in SiYuan. Capture your next steps as tasks and drag them onto the calendar.",
    "zh-CN": "边读边记，与 AI 深度对话，用思维导图梳理知识，把想法变成任务，把任务排进日程。"
  });
  assert.ok(!notes.toString('utf8').includes(plugin.description['zh-CN']));
  assert.ok(notes.toString('utf8').startsWith("# 读 · 行\n\n**让阅读有下文，让想法有着落。**\n\n从阅读一篇文章、读懂一本书，到推进一个项目，在思源里完成从思考到行动的全过程。\n\n- **阅读**　原文与笔记并排，支持思源文档、PDF、EPUB，随时继续上次的阅读。\n- **思考**　AI 导读、多视角讨论、思维导图、抽卡复习，把读过的内容变成自己的知识。\n- **行动**　收集灵感、提取待办、日历排期、番茄专注，让每一个想法都有下一步。\n\n**阅读、笔记、任务与日程，一个工作台就够了。**\n\n## 试着安排一次阅读\n"));
  assert.equal(sha256(notes), '81e154314c40549d484602a76b4b5fca3802154091f69a80f832dfeeff13754c');
  assert.deepEqual(notes, readFileSync(new URL('test/fixtures/release-copy-0484.md', repository)));
  assert.match(source, /REVIEWED_COPY_SHA256: 81e154314c40549d484602a76b4b5fca3802154091f69a80f832dfeeff13754c/);
  assert.match(source, /REVIEWED_COPY_BYTES: '2561'/);
  // The final public default suite reports 5482 cases; all must pass.
  assert.match(source, /REVIEWED_TEST_COUNT: '5482'/);
  assert.match(source, /assert\.deepEqual\(await zip\.file\('bridge\/README\.md'\)\.async\('nodebuffer'\), readFileSync\('README\.md'\)\)/);
});

test('0.4.84 package readback rejects a missing bootstrap or divergent embedded companion copy', async t => {
  const root = temporaryRoot(t, 'package-copy');
  mkdirSync(join(root, 'dist'));
  symlinkSync(fileURLToPath(new URL('node_modules', repository)), join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const originals: Record<string, string> = {'README.md': '# Approved synthetic copy\n', 'plugin.json': '{"name":"siyuan-ai-collab","version":"0.4.84"}', 'LICENSE': 'synthetic license', 'preview.png': 'synthetic preview'};
  for (const [name, bytes] of Object.entries(originals)) writeFileSync(join(root, name), bytes);
  async function archives(change?: string) {
    const plugin = new JSZip();
    for (const [name, bytes] of Object.entries(originals)) plugin.file(name, change === name ? 'substitution' : bytes);
    if (change !== 'missing-copy') plugin.file('bridge/README.md', change === 'embedded-copy' ? 'other copy' : originals['README.md']);
    if (change !== 'missing-bootstrap') plugin.file('bridge/scripts/desktop-bridge.mjs', '/* synthetic entry */');
    plugin.file('bridge/scripts/bridge.env.example', '# synthetic example');
    if (change === 'hidden-plugin') plugin.file('bridge/scripts/.env.example', '# hidden example');
    const bridge = new JSZip();
    bridge.file('scripts/bridge.env.example', '# synthetic example');
    if (change === 'hidden-bridge') bridge.file('scripts/.env.example', '# hidden example');
    bridge.file('README.md', change === 'companion-copy' ? 'other copy' : originals['README.md']);
    if (change !== 'missing-guide') bridge.file('BRIDGE-SETUP.md', '# Separate installation guide');
    writeFileSync(join(root, 'dist/package.zip'), await plugin.generateAsync({type: 'nodebuffer'}));
    writeFileSync(join(root, 'dist/bridge-companion.zip'), await bridge.generateAsync({type: 'nodebuffer'}));
  }
  await archives();
  const pass = runCheck('VERIFY_PACKAGE', root, {});
  assert.equal(pass.status, 0, pass.stderr);
  for (const change of ['README.md', 'plugin.json', 'LICENSE', 'preview.png', 'missing-copy', 'embedded-copy', 'missing-bootstrap', 'companion-copy', 'missing-guide', 'hidden-plugin', 'hidden-bridge']) {
    await archives(change);
    requireRejected(runCheck('VERIFY_PACKAGE', root, {}), change);
  }
});
