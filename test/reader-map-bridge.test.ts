import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import test from 'node:test';
import * as protocol from '../scripts/reader-map-a2a-protocol.mjs';
import { WORK, SOURCE, OTHER, CAP, BEARER, TEXT, TITLE, OUTPUT, hash, listen, close, send, setup } from './helpers/reader-a2a-fixture.ts';

const inspectPath = '/reader/map-runs/inspect';
const runsPath = '/reader/map-runs';
const agentsPath = '/reader/map-agents';

test('the legacy prompt is byte-compatible and v2 sends only titled, numbered passages and the reading focus', () => {
  const legacyPrompt = protocol.mapPrompt(TITLE, TEXT);
  assert.equal(hash(legacyPrompt), '1791f56287a24fc26a99b8fc3e0db0c68ff970aedb2ba856e0ab6ebfdc57f44f');
  const text = 'Only the January group used ice.';
  const focus = 'What limits the comparison?';
  const options = { qualityVersion: 2, focus };
  const expected = { title: TITLE, focus, passages: [{ id: 'P1', text }] };
  assert.deepEqual(JSON.parse(protocol.mapPrompt(TITLE, text, options).split('\n').at(-1)!), expected);
  assert.deepEqual(protocol.mapInput(TITLE, text, options), expected);
  assert.deepEqual(protocol.mapInput(TITLE, TEXT), { title: TITLE, text: TEXT });
});

type Fixture = Awaited<ReturnType<typeof setup>>;
async function selection(f: Fixture) {
  const result = await f.call(agentsPath);
  assert.equal(result.status, 200);
  const agents = result.body.data.agents;
  assert.deepEqual(agents.map((a: any) => a.agentId), ['reader']);
  return { operationId: 'map-' + randomUUID(), sourceId: SOURCE, sourceDigest: hash(TEXT), agentIdentity: agents[0].identity, agentId: 'reader' };
}
const submit = (ids: Awaited<ReturnType<typeof selection>>) => ({ ...ids, sourceTitle: TITLE, text: TEXT });

test('Reader catalog and runs require the paired capability and a valid Work root before discovery', async t => {
  const f = await setup(t);
  for (const path of [agentsPath, runsPath, inspectPath]) {
    const body = path === agentsPath ? undefined : {};
    assert.equal((await f.call(path, body, WORK, 'invalid')).status, 401);
    assert.equal((await f.call(path, body, '')).status, 403);
    assert.equal((await f.call(path, body, 'wrong-root')).status, 403);
  }
  assert.deepEqual(f.calls, []);
  const call = await f.bridge('reader,default');
  const catalog = await call(agentsPath);
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.data.defaultAgentId, 'default');
  assert.deepEqual(catalog.body.data.qualityVersions, [2]);
  for (const agent of catalog.body.data.agents) {
    assert.equal(agent.connectionId, 'hermes-a2a-local');
    assert.equal(agent.installId, null);
    assert.match(agent.identity, /^[a-f0-9]{64}$/);
    assert.deepEqual(Object.keys(agent).sort(), ['agentId','connectionId','identity','installId','name','profile']);
  }
});

test('narrowed Hermes map requests bind the exact scope on send, restart and readback with the scoped input ceiling',async t=>{
  const f=await setup(t),ids=await selection(f);
  assert.deepEqual((await f.call(agentsPath)).body.data.mapSourceKinds,['chapter','selection','pdf-pages']);
  for(const sourceKind of ['chapter','selection']){
    const text=sourceKind==='chapter'?'段'.repeat(60000):'只有这一句。',focus='';
    const key={...ids,operationId:randomUUID(),sourceDigest:hash(text),qualityVersion:2,focusDigest:hash(focus),sourceKind,scopeDigest:hash('native-'+sourceKind)};
    const body={...key,sourceTitle:TITLE,text,focus};
    const tooLong=text.padEnd(60001,'长');
    assert.equal((await f.call(runsPath,{...body,text:tooLong,sourceDigest:hash(tooLong)})).status,413);
    for(const extra of [{sourceKind:'notes'},{scopeDigest:'bad'},{scopeDigest:undefined},{sourceKind:undefined}]){
      assert.equal((await f.call(runsPath,{...body,...extra})).status,400);
    }
    const first=await f.call(runsPath,body);
    assert.equal(first.status,200);assert.equal(first.body.data.sourceKind,sourceKind);assert.equal(first.body.data.scopeDigest,key.scopeDigest);
    const prompt=f.calls.filter(c=>c.rpc?.method==='SendMessage').at(-1)!.rpc!.params.message.parts[0].text;
    const lines=prompt.split('\n'),data=JSON.parse(lines.pop()!);
    assert.deepEqual(Object.keys(data).sort(),['passages','title']);
    assert.equal(data.passages.map((p:{text:string})=>p.text).join(''),text);
    assert.match(lines.join('\n'),sourceKind==='chapter'?/仅.*原文章节/:/仅.*原文选段/);
    assert.doesNotMatch(lines.join('\n'),/通读全文|保留全文主旨/);
    const restart=await f.bridge();
    for(const wrong of [{...key,sourceKind:sourceKind==='chapter'?'selection':'chapter'},{...key,scopeDigest:hash('foreign')},{...key,sourceKind:undefined,scopeDigest:undefined}]){
      assert.equal((await restart(inspectPath,wrong)).status,403);
    }
    assert.deepEqual((await restart(inspectPath,key)).body,first.body);
  }
  assert.equal(f.calls.filter(c=>c.rpc?.method==='SendMessage').length,2);
});

test('only allowed health slugs with matching scoped canonical interfaces are offered', async t => {
  const f = await setup(t);
  const chosen = await selection(f);
  assert.match(chosen.agentIdentity, /^[a-f0-9]{64}$/);
  assert.equal((await f.call(agentsPath)).body.data.defaultAgentId, null);
  assert.ok(f.calls.every(call => ['/health','/research/.well-known/agent-card.json'].includes(call.path)));
  const original = f.calls.length;
  for (const [allowed, url] of [['', f.upstream], ['reader', '']]) {
    const call = await f.bridge(allowed, url);
    assert.deepEqual((await call(agentsPath)).body, { data: { agents: [], defaultAgentId: null, qualityVersions: [2], mapSourceKinds:['chapter','selection','pdf-pages'], reviewVersions: [1, 2, 3, 4, 5, 6, 7] } });
  }
  for (const url of [f.upstream + '/sub', 'https://127.0.0.1', 'http://user@127.0.0.1', f.upstream + '?remote=yes', 'http://localhost.example']) {
    const call = await f.bridge('reader', url);
    assert.equal((await call(agentsPath)).status, 503);
  }
  const reused = await f.bridge('reader', f.upstream, CAP);
  assert.equal((await reused(agentsPath)).status, 503);
  assert.equal(f.calls.length, original);
  for (const edit of [(c: any) => { c.supportedInterfaces[0].tenant = 'elsewhere'; }, (c: any) => { c.supportedInterfaces[0].url = f.upstream + '/'; },
    (c: any) => { c.supportedInterfaces[0].protocolVersion = '0.3'; }]) {
    f.fixtures.card = card => { edit(card); return card; };
    const result = await f.call(agentsPath);
    assert.equal(result.status, 502);
    assert.doesNotMatch(JSON.stringify(result.body), new RegExp(BEARER + '|' + CAP));
  }
  f.fixtures.card = value => value;
  f.fixtures.summary = rows => [...rows, rows[1]];
  assert.equal((await f.call(agentsPath)).status, 502);
});

test('an official SendMessage uses one source, and distinct message ids on GetTask still verify', async t => {
  const f = await setup(t);
  const ids = await selection(f), request = submit(ids);
  const result = await f.call(runsPath, request);
  assert.equal(result.status, 200);
  const value = result.body.data;
  assert.deepEqual(value, { state: 'complete', ...idsWithoutAgentId(ids), workId: WORK, contextId: f.tasks[0].contextId, taskId: f.tasks[0].id,
    agent: { agentId: 'reader', profile: 'source-only', connectionId: 'hermes-a2a-local', installId: null }, generatedAt: value.generatedAt, output: OUTPUT });
  assert.ok(Number.isFinite(Date.parse(value.generatedAt)));
  assert.deepEqual(f.calls.filter(c => c.rpc).map(c => c.rpc!.method), ['SendMessage','GetTask']);
  const send = f.calls.find(c => c.rpc?.method === 'SendMessage')!.rpc!;
  assert.equal(send.params.message.role, 'ROLE_USER');
  assert.equal(send.params.message.parts.length, 1);
  assert.match(send.params.message.parts[0].text, /JSON/);
  assert.ok(send.params.message.parts[0].text.includes(JSON.stringify(TEXT).slice(1,-1)));
  assert.ok(!JSON.stringify(send).includes(WORK));
  assert.ok(f.calls.every(c => c.auth === 'Bearer ' + BEARER && !c.bridgeCapability));
  const recovered = await (await f.bridge())(inspectPath, ids);
  assert.deepEqual(recovered.body, result.body);
  const journal = join(f.directory, 'reader-map-runs');
  for (const file of await readdir(journal)) {
    const bytes = await readFile(join(journal, file), 'utf8');
    for (const privateValue of [TITLE, '雨落下来', OUTPUT, CAP, BEARER]) assert.ok(!bytes.includes(privateValue));
  }
});
function idsWithoutAgentId(ids: Awaited<ReturnType<typeof selection>>) {
  const { agentId: _id, ...rest } = ids; return rest;
}

test('a legacy client on the new Companion retains the original prompt, journal binding and recovery contract', async t => {
  const f = await setup(t), ids = await selection(f);
  const first = await f.call(runsPath, submit(ids));
  assert.equal(first.status, 200);
  const { contextId } = first.body.data;
  const sent = f.calls.find(call => call.rpc?.method === 'SendMessage')!.rpc!;
  assert.equal(hash(sent.params.message.parts[0].text), '1791f56287a24fc26a99b8fc3e0db0c68ff970aedb2ba856e0ab6ebfdc57f44f');
  // This is the MAC layout shipped in the original Companion.
  const oldIdentity = [f.upstream, BEARER, contextId, WORK, ids.operationId, SOURCE, ids.sourceDigest, ids.agentId, ids.agentIdentity, 'source-only'];
  const binding = createHmac('sha256', CAP).update(JSON.stringify(oldIdentity)).digest('hex');
  const intentPath = join(f.directory, 'reader-map-runs', hash(ids.operationId) + '.intent.json');
  const oldRecord = { version: 1, workId: WORK, operationId: ids.operationId, sourceId: SOURCE, sourceDigest: ids.sourceDigest,
    agentId: ids.agentId, agentIdentity: ids.agentIdentity, profile: 'source-only', contextId, binding };
  assert.equal(await readFile(intentPath, 'utf8'), JSON.stringify(oldRecord));
  const restarted = await f.bridge();
  assert.deepEqual((await restarted(inspectPath, ids)).body, first.body);
  const differentVersion = await restarted(inspectPath, { ...ids, qualityVersion: 2, focusDigest: hash('') });
  assert.equal(differentVersion.body.error.code, 'reader_map_scope');
  assert.equal(f.tasks.length, 1);
});

test('v2 binds the focus across a lost acknowledgement, concurrent retries and restart without retaining private input', async t => {
  const f = await setup(t);
  const previousDiagnostics = process.env.SIYUAN_BRIDGE_DIAGNOSTICS;
  process.env.SIYUAN_BRIDGE_DIAGNOSTICS = '1';
  t.after(() => {
    if (previousDiagnostics === undefined) delete process.env.SIYUAN_BRIDGE_DIAGNOSTICS;
    else process.env.SIYUAN_BRIDGE_DIAGNOSTICS = previousDiagnostics;
  });
  const diagnostics: string[] = [];
  t.mock.method(console, 'log', (...values: unknown[]) => diagnostics.push(JSON.stringify(values)));
  const text = 'Rain reduced the yield by 2 kg in the January group.';
  const focus = 'What limits the comparison?';
  const ids = { ...await selection(f), sourceDigest: hash(text) };
  const key = { ...ids, qualityVersion: 2, focusDigest: hash(focus) };
  const body = { ...key, sourceTitle: TITLE, text, focus };
  const output = JSON.stringify({ version: 2, title: 'January yield', root: { text, role: 'claim', passage: 'P1', quote: text, children: [] } });
  f.fixtures.get = task => { task.status.message.parts[0].text = output; return task; };
  f.fixtures.dropSend = true;
  const started = await f.call(runsPath, body);
  assert.equal(started.status, 200);
  const { contextId, taskId, state } = started.body.data;
  assert.equal(state, 'pending');
  assert.equal(contextId, f.tasks[0].contextId);
  assert.equal(taskId, null);
  assert.equal(started.body.data.qualityVersion, 2);
  assert.equal(started.body.data.focusDigest, hash(focus));
  assert.ok(!Object.hasOwn(started.body.data, 'focus'));
  const sent = f.calls.find(call => call.rpc?.method === 'SendMessage')!.rpc!;
  const prompt = sent.params.message.parts[0].text;
  assert.equal(prompt, protocol.mapPrompt(TITLE, text, { qualityVersion: 2, focus }));
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!), { title: TITLE, focus, passages: [{ id: 'P1', text }] });

  const restarted = await f.bridge();
  const before = f.calls.length;
  const other = 'An unrelated preference';
  for (const [path, request] of [
    [inspectPath, ids], [runsPath, { ...submit(ids), text }],
    [inspectPath, { ...key, focusDigest: hash(other) }], [runsPath, { ...body, focus: other, focusDigest: hash(other) }],
  ] as const) {
    const response = await restarted(path, request);
    assert.equal(response.body.error.code, 'reader_map_scope');
  }
  assert.equal(f.calls.length, before);
  const [retried, inspected] = await Promise.all([restarted(runsPath, body), f.call(inspectPath, key)]);
  assert.equal(retried.status, 200);
  assert.deepEqual(inspected.body, retried.body);
  assert.deepEqual(retried.body.data, { ...started.body.data, state: 'complete', taskId: f.tasks[0].id,
    generatedAt: retried.body.data.generatedAt, output });
  assert.deepEqual((await restarted(inspectPath, key)).body, retried.body);
  assert.equal(f.calls.filter(c => c.rpc?.method === 'SendMessage').length, 1);

  const directory = join(f.directory, 'reader-map-runs');
  const logs = diagnostics.join('\n');
  assert.ok(logs.includes('request_headers'));
  for (const privateValue of [focus, TITLE, text, output, CAP, BEARER]) assert.ok(!logs.includes(privateValue));
  for (const name of await readdir(directory)) {
    const stored = await readFile(join(directory, name), 'utf8');
    for (const privateValue of [focus, TITLE, text, output, CAP, BEARER]) assert.ok(!stored.includes(privateValue));
  }
  const intentPath = join(directory, hash(ids.operationId) + '.intent.json');
  const stored = JSON.parse(await readFile(intentPath, 'utf8'));
  await writeFile(intentPath, JSON.stringify({ ...stored, focusDigest: hash(other) }));
  assert.equal((await restarted(inspectPath, { ...key, focusDigest: hash(other) })).body.error.code, 'reader_map_scope');
  delete stored.qualityVersion;
  delete stored.focusDigest;
  await writeFile(intentPath, JSON.stringify(stored));
  assert.equal((await restarted(inspectPath, ids)).body.error.code, 'reader_map_scope');
  assert.equal(f.tasks.length, 1);
});

test('v2 validates the focus before contacting the agent and accepts an empty reading preference', async t => {
  const f = await setup(t), ids = await selection(f);
  const key = { ...ids, qualityVersion: 2, focusDigest: hash('') };
  const body = { ...key, sourceTitle: TITLE, text: TEXT, focus: '' };
  const output = JSON.stringify({ version: 2, title: '下雨', root: { text: '开始下雨', role: 'claim', passage: 'P1', quote: '雨落下来。', children: [] } });
  f.fixtures.send = f.fixtures.get = task => { task.status.message.parts[0].text = output; return task; };
  const before = f.calls.length;
  assert.equal((await f.call(inspectPath, { ...key, focus: '' })).status, 400);
  assert.equal((await f.call(runsPath, { ...submit(ids), focus: '' })).status, 400);
  assert.equal((await f.call(runsPath, { ...submit(ids), ...key })).status, 400);
  for (const request of [{ ...body, qualityVersion: 1 }, { ...body, qualityVersion: '2' }, { ...body, focusDigest: 'bad' }]) {
    assert.equal((await f.call(runsPath, request)).status, 400);
  }
  for (const focus of [' leading', 'trailing ', 'bad\nline', 'bad\u0000byte', 'bad\u0085line', 'bad\u2028line', '\ud800', '\udc00', CAP, BEARER]) {
    assert.equal((await f.call(runsPath, { ...body, focus, focusDigest: hash(focus) })).status, 400);
  }
  const long = '节'.repeat(401);
  assert.equal((await f.call(runsPath, { ...body, focus: long, focusDigest: hash(long) })).status, 413);
  assert.equal((await f.call(runsPath, { ...body, focus: 'a changed focus' })).body.error.code, 'reader_map_focus_mismatch');
  assert.equal(f.calls.length, before);
  const complete = await f.call(runsPath, body);
  assert.equal(complete.status, 200);
  assert.equal(complete.body.data.output, output);
  assert.equal(complete.body.data.focusDigest, hash(''));
  assert.equal(complete.body.data.qualityVersion, 2);
  const boundary = '🌧' + '界'.repeat(398);
  const accepted = await f.call(runsPath, { ...body, operationId: randomUUID(), focus: boundary, focusDigest: hash(boundary) });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.data.focusDigest, hash(boundary));
});

test('a lost reply, concurrent duplicates and a restarted bridge reuse the durable intent', async t => {
  const f = await setup(t);
  const ids = await selection(f);
  f.fixtures.dropSend = true;
  const first = await f.call(runsPath, submit(ids));
  assert.equal(first.body.data.state, 'pending');
  assert.equal(first.body.data.contextId, f.tasks[0].contextId);
  const other = await f.bridge();
  const before = f.calls.length;
  const replies = await Promise.all([other(runsPath, submit(ids)), f.call(inspectPath, ids)]);
  for (const reply of replies) { assert.equal(reply.body.data.state, 'complete'); assert.equal(reply.body.data.taskId, f.tasks[0].id); }
  assert.equal(f.tasks.length, 1);
  assert.ok(f.calls.slice(before).filter(c => c.rpc).every(c => c.rpc!.params.contextId === f.tasks[0].contextId || c.rpc!.params.id === f.tasks[0].id));
  const next = await selection(f);
  await Promise.all([other(runsPath, submit(next)), f.call(runsPath, submit(next))]);
  assert.equal(f.tasks.length, 2);
  assert.notEqual(f.tasks[0].contextId, f.tasks[1].contextId);
});

test('invalid source, ownership, credential, and changed or unlisted agent cannot send or inspect another task', async t => {
  const f = await setup(t);
  const ids = await selection(f), n = f.calls.length;
  assert.equal((await f.call(runsPath, { ...submit(ids), text: TEXT.trim() })).status, 409);
  assert.equal((await f.call(runsPath, { ...submit(ids), url: f.upstream })).status, 400);
  assert.equal((await f.call(inspectPath, { ...ids, taskId: 'caller-choice' })).status, 400);
  assert.equal((await f.call(inspectPath, ids)).status, 404);
  assert.equal((await f.call(runsPath, { ...submit(ids), agentId: 'default' })).status, 403);
  assert.equal(f.calls.length, n);
  assert.equal((await f.call(runsPath, submit(ids))).body.data.state, 'complete');
  const sent = f.calls.length;
  for (const [payload, root] of [[ids, OTHER],[{ ...ids, sourceId: OTHER }, WORK],[{ ...ids, sourceDigest: 'a'.repeat(64) }, WORK]] as const) {
    assert.equal((await f.call(inspectPath, payload, root)).status, 403);
  }
  const rePaired = await f.bridge('reader', f.upstream, BEARER, 'new-capability-'.repeat(6));
  assert.equal((await rePaired(inspectPath, ids)).status, 403);
  assert.equal(f.calls.length, sent);
  f.fixtures.card = card => ({ ...card, description: 'different identity' });
  assert.equal((await f.call(runsPath, { ...submit(ids), operationId: 'new-map' })).status, 409);
  assert.equal((await f.call(inspectPath, ids)).status, 409);
  assert.equal(f.tasks.length, 1);
});

test('ambiguous task discovery or a mismatched role, context, id, or changed agent response never completes', async t => {
  const f = await setup(t);
  const ids = await selection(f);
  f.fixtures.dropSend = true;
  assert.equal((await f.call(runsPath, submit(ids))).body.data.state, 'pending');
  f.fixtures.list = () => [];
  assert.equal((await f.call(inspectPath, ids)).body.data.state, 'pending');
  f.fixtures.list = rows => [...rows, { ...rows[0], id: 'unrelated' }];
  assert.equal((await f.call(inspectPath, ids)).status, 409);
  f.fixtures.list = rows => rows.map(row => ({ ...row, contextId: 'other-context' }));
  assert.equal((await f.call(inspectPath, ids)).status, 409);
  assert.equal(f.calls.filter(c => c.rpc?.method === 'GetTask').length, 0);
  f.fixtures.list = value => value;
  for (const edit of [(r: any) => { r.status.message.role = 'ROLE_USER'; }, (r: any) => { r.contextId = 'wrong'; },
    (r: any) => { r.id = 'wrong'; }, (r: any) => { r.status.message.contextId = 'wrong'; }]) {
    f.fixtures.get = task => { edit(task); return task; };
    const checked = await f.call(inspectPath, ids);
    assert.equal(checked.status, 409);
    assert.equal(checked.body.data, undefined);
  }
  f.fixtures.get = value => value;
  assert.equal((await f.call(inspectPath, ids)).body.data.output, OUTPUT);
  f.fixtures.get = task => { task.status.message.parts[0].text = 'changed'; return task; };
  assert.equal((await f.call(inspectPath, ids)).status, 409);
  assert.equal(f.tasks.length, 1);
});

test('a mismatching SendMessage readback and a symlink journal fail closed', async t => {
  const f = await setup(t), ids = await selection(f);
  f.fixtures.get = task => { task.status.message.parts[0].text = BEARER; return task; };
  const result = await f.call(runsPath, submit(ids));
  assert.equal(result.status, 409);
  assert.ok(!JSON.stringify(result.body).includes(BEARER));
  const fresh = await setup(t), freshIds = await selection(fresh);
  await symlink(f.directory, join(fresh.directory, 'reader-map-runs'), 'dir');
  assert.equal((await fresh.call(runsPath, submit(freshIds))).status, 503);
  assert.deepEqual(fresh.tasks, []);
});

test('selected local aliases bind the executing root profile and forwarded aliases cannot claim default or root', async t => {
  const f = await setup(t);
  const ids = await selection(f);
  for (const summary of [
    (rows: any[]) => [{ ...rows[0], profile: 'operator' }, { ...rows[1], local: true }],
    (rows: any[]) => [{ ...rows[0], profile: 'operator' }, { ...rows[1], profile: 'default', local: false }],
    (rows: any[]) => [{ ...rows[0], profile: 'operator' }, { ...rows[1], profile: 'operator', local: false }],
    (rows: any[]) => [{ ...rows[1], local: true }],
    (rows: any[]) => [{ ...rows[0], local: false }, { ...rows[1], local: true }],
  ]) {
    f.fixtures.summary = summary;
    assert.equal((await f.call(agentsPath)).status, 502);
    assert.equal((await f.call(runsPath, submit(ids))).status, 502);
  }
  f.fixtures.summary = rows => [{ ...rows[0], profile: 'source-only' }, { ...rows[1], local: true }];
  assert.equal((await f.call(agentsPath)).body.data.agents[0].profile, 'source-only');
  assert.equal(f.calls.filter(c => c.rpc).length, 0);
});

test('a run never sends again when the original intent has no visible upstream task', async t => {
  const f = await setup(t);
  const ids = { ...await selection(f), operationId: randomUUID() };
  f.fixtures.dropSend = true;
  const receipt = (await f.call(runsPath, submit(ids))).body.data;
  assert.deepEqual(receipt, { ...idsWithoutAgentId(ids), workId: WORK, state: 'pending', contextId: f.tasks[0].contextId, taskId: null,
    agent: { agentId: 'reader', profile: 'source-only', connectionId: 'hermes-a2a-local', installId: null } });
  f.tasks.length = 0;
  const restarted = await f.bridge();
  assert.deepEqual((await restarted(runsPath, submit(ids))).body.data, receipt);
  assert.deepEqual((await restarted(inspectPath, ids)).body.data, receipt);
  assert.equal(f.calls.filter(c => c.rpc?.method === 'SendMessage').length, 1);
});

test('completed SendMessage and exact GetTask replies must agree across subsequent inspections', async t => {
  const f = await setup(t);
  const ids = await selection(f);
  f.fixtures.get = task => { task.status.message.parts[0].text = 'different, still ordinary text'; return task; };
  assert.equal((await f.call(runsPath, submit(ids))).status, 409);
  assert.equal((await (await f.bridge())(inspectPath, ids)).status, 409);
  f.fixtures.get = task => { task.status.state = 'TASK_STATE_FAILED'; task.status.message.parts[0].text = BEARER; return task; };
  const failed = await f.call(inspectPath, ids);
  assert.equal(failed.status, 409);
  assert.ok(!JSON.stringify(failed.body).includes(BEARER));
});

test('the root wildcard cannot recover an unacknowledged task from any tenant; a confirmed root id remains inspectable', async t => {
  const f = await setup(t), root = await f.bridge('default,reader');
  const agent = (await root(agentsPath)).body.data.agents.find((a: any) => a.agentId === 'default');
  const ids = { operationId: randomUUID(), sourceId: SOURCE, sourceDigest: hash(TEXT), agentIdentity: agent.identity, agentId: 'default' };
  f.fixtures.dropSend = true;
  const unpinned = (await root(runsPath, submit(ids))).body.data;
  assert.equal(unpinned.state, 'pending');
  // Official Hermes treats the empty root slug/tenant as a wildcard in TaskStore.
  f.tasks[0].scope = '/research/';
  const refreshed = await f.bridge('default,reader');
  const before = f.calls.length;
  assert.deepEqual((await refreshed(inspectPath, ids)).body.data, unpinned);
  assert.equal(f.calls.slice(before).filter(c => c.rpc).length, 0);
  f.fixtures.dropSend = false;
  const confirmedIds = { ...ids, operationId: randomUUID() };
  const confirmed = (await root(runsPath, submit(confirmedIds))).body.data;
  assert.equal(confirmed.state, 'complete');
  assert.deepEqual((await refreshed(inspectPath, confirmedIds)).body.data, confirmed);
  assert.equal(f.tasks.length, 2);
});

test('contradictory terminal dispatch evidence cannot turn into an accepted map after inspection', async t => {
  const f = await setup(t);
  const ids = await selection(f);
  f.fixtures.send = task => { task.status.state = 'TASK_STATE_FAILED'; return task; };
  assert.equal((await f.call(runsPath, submit(ids))).status, 409);
  assert.equal((await f.call(inspectPath, ids)).status, 409);
  f.fixtures.get = f.fixtures.send;
  assert.equal((await f.call(inspectPath, ids)).status, 422);
  const malformed = { ...ids, operationId: randomUUID() };
  f.fixtures.send = task => { task.status.state = 'not-an-a2a-state'; return task; };
  f.fixtures.get = task => task;
  assert.equal((await f.call(runsPath, submit(malformed))).status, 409);
  assert.equal((await f.call(inspectPath, malformed)).status, 409);
});

test('redirects, oversized discovery and a stalled HTTP body stay within the configured boundary', async t => {
  const f = await setup(t);
  let redirected = 0;
  const other = createServer((_req,res) => { redirected++; send(res, {}); });
  const otherUrl = await listen(other);
  t.after(() => close(other));
  f.fixtures.health = res => { res.writeHead(307, { Location: otherUrl + '/' }); res.end(); };
  assert.equal((await f.call(agentsPath)).status, 503);
  assert.equal(redirected, 0);
  f.fixtures.health = res => { res.writeHead(200, { 'Content-Type':'application/json' }); res.end(' '.repeat(525000)); };
  assert.equal((await f.call(agentsPath)).status, 502);
  f.fixtures.health = res => { res.writeHead(200, { 'Content-Type':'application/json' }); res.write('{'); };
  const bounded = await f.bridge('reader', f.upstream, BEARER, CAP, 120);
  assert.equal((await bounded(agentsPath)).status, 503);
});

test('partial journal state cannot resend an operation, and a flushed root acknowledgement still identifies its task', async t => {
  const f = await setup(t), root = await f.bridge('default');
  const agent = (await root(agentsPath)).body.data.agents[0];
  const ids = { operationId: randomUUID(), sourceId: SOURCE, sourceDigest: hash(TEXT), agentIdentity: agent.identity, agentId: 'default' };
  const completed = (await root(runsPath, submit(ids))).body.data;
  const prefix = join(f.directory, 'reader-map-runs', hash(ids.operationId));
  await rm(prefix + '.task.json');
  const restarted = await f.bridge('default');
  assert.deepEqual((await restarted(inspectPath, ids)).body.data, completed);
  await rm(prefix + '.intent.json');
  assert.equal((await restarted(runsPath, submit(ids))).status, 503);
  assert.equal(f.tasks.length, 1);
});

test('actual served slugs and their independent canonical path support unreserved URI characters', async t => {
  const f = await setup(t);
  f.fixtures.topology = rows => [rows[0], { ...rows[1], slug: 'reader.v2', url: f.upstream + '/sources~2/' }];
  const call = await f.bridge('reader.v2');
  const catalog = await call(agentsPath);
  assert.equal(catalog.status, 200);
  assert.deepEqual(catalog.body.data.agents.map((agent: any) => agent.agentId), ['reader.v2']);
  const agent = catalog.body.data.agents[0];
  const ids = { operationId: randomUUID(), sourceId: SOURCE, sourceDigest: hash(TEXT), agentIdentity: agent.identity, agentId: agent.agentId };
  assert.equal((await call(runsPath, submit(ids))).body.data.state, 'complete');
  assert.ok(f.calls.filter(c => c.rpc).every(c => c.path === '/sources~2/'));
});
