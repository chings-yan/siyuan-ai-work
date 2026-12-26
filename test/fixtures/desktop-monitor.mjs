// A disposable app process. The parent test also checks that this process can
// exit naturally while its packaged service is still accepting requests.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {createServer} from 'node:net';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const root = process.argv[2];
const state = join(root, 'state');
const cwd = process.cwd(), original = process.env.SIYUAN_BRIDGE_PORT;
const signals = () => ['SIGINT','SIGTERM'].map(name => process.listenerCount(name));
const listeners = signals();
const {desktopBootstrap} = createRequire(import.meta.url)(join(root, 'scripts', 'bridge-supervisor.mjs'));
const reserve = createServer().listen(0, '127.0.0.1');
await once(reserve, 'listening');
const port = String(reserve.address().port);
await new Promise(resolve => reserve.close(resolve));
const url = 'http://127.0.0.1:' + port;
const env = {HOME:root, USERPROFILE:root, PATH:process.env.PATH, LOCALAPPDATA:root, SYSTEMROOT:process.env.SystemRoot,
  SIYUAN_BRIDGE_DATA_DIR:state, SIYUAN_BRIDGE_PORT:port};
const setup = (mode, token = '') => ({mode, token, expectedUrl:url, parentPid:process.pid, ownerOrigin:'http://localhost:10001'});
const file = name => readFile(join(state, name), 'utf8');
async function until(check) {
  for (let i = 0; i < 200; i++) {
    if (await check()) return;
    await wait(40);
  }
  assert.fail('Timed out waiting for desktop service transition');
}

// Kill pairing while its first service is starting. No receipt or lock may survive.
const abandoned = desktopBootstrap(env);
abandoned.postMessage(setup('connect'));
await until(() => file('entered').then(() => true, () => false));
await abandoned.terminate();
await until(() => file('bridge.lock').then(() => false, e => e.code==='ENOENT'));
await assert.rejects(file('desktop-owner-v1.json'), {code:'ENOENT'});

async function start(input, extra = {}) {
  const w = desktopBootstrap({...env, ...extra});
  let result;
  w.on('message', m => { if (m.type !== 'progress') result = m; });
  const exited = once(w, 'exit');
  w.postMessage(input);
  assert.deepEqual(await exited, [0], 'pairing worker should retire after setup');
  return result;
}
assert.deepEqual(await start(setup('connect'), {SIYUAN_BRIDGE_PROJECT_ROOT:state}), {type:'standalone'});
assert.deepEqual(await start(setup('resume','c'.repeat(64))), {type:'skipped'});
const active = await start(setup('connect'));
assert.equal(active.type, 'ready');
assert.equal(active.started, true);
const token = (await file('bridge-token')).trim(), receipt = await file('desktop-owner-v1.json');
assert.ok(active.token === token);
async function status(token, origin='http://localhost:10001') {
  const r = await fetch(url+'/connections', {headers:{'X-Siyuan-Collab-Token':token, Origin:origin}, signal:AbortSignal.timeout(1000)});
  await r.arrayBuffer();
  return r.status;
}
assert.equal(await status('bad'), 401);
assert.equal(await status(token, 'http://localhost:10002'), 403);
assert.equal(await status(token), 200);
await writeFile(join(state,'restart'), 'once');
await until(() => file('restart').then(() => false, e => e.code==='ENOENT'));
await until(() => status(token).then(code => code===200, () => false));
const results = await Promise.all([start(setup('resume',token)), start(setup('connect'))]);
for (const r of results) {
  assert.equal(r.started, false);
  assert.ok(r.token === token);
}
assert.equal(await file('desktop-owner-v1.json'), receipt);
assert.equal((await file('bridge.lock')).trim(), String(process.pid));
const limits = (await file('limits')).trim().split('\n').map(line => JSON.parse(line));
assert.equal(limits.length, 2, 'one initial listener and one crash recovery, no duplicate starts');
assert.ok(limits.every(limit => limit.maxYoungGenerationSizeMb <= 12));
assert.deepEqual(limits[0], limits[1]);
assert.deepEqual(signals(), listeners);
assert.equal(process.cwd(), cwd);
assert.equal(process.env.SIYUAN_BRIDGE_PORT, original);
