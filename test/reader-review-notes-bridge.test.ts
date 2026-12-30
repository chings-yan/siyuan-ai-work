import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createBridgeClient, type ReaderReviewRunKey } from '../src/bridge.ts';
// @ts-expect-error The permission helper ships as native ESM.
import { restrictPrivatePath } from '../scripts/bridge-private-file.mjs';
import { BEARER, CAP, SOURCE, TITLE, WORK, hash, setup } from './helpers/reader-a2a-fixture.ts';

const reviews = '/reader/review-runs';
const maps = '/reader/map-runs';
const article = 'January rain reduced the harvest by 2 kg.';
const firstNote = 'My question is whether this applies outside January.';
const lastNote = 'I would look for harvest data from other months.';
const notes = ' ' + firstNote + '\r\n\r\n' + lastNote + ' ';
const resultText = JSON.stringify({ version: 3, cards: [{ kind: 'explain', question: 'What does the January harvest figure establish?',
  answer: 'The measured loss was 2 kg in January.', takeaway: 'The reported January loss leaves other months untested.',
  passage: 'P1', quote: article, support: { passage: 'N1', quote: firstNote } }] });
type Fixture = Awaited<ReturnType<typeof setup>>;

async function identity(f: Fixture) {
  const catalog = await f.call('/reader/map-agents');
  assert.equal(catalog.status, 200);
  const agent = catalog.body.data.agents[0];
  return { operationId: randomUUID(), sourceId: SOURCE, sourceDigest: hash(article), agentId: agent.agentId, agentIdentity: agent.identity };
}

test('review v3 sends the single article with its authored notes and binds the two exact digests on readback', async t => {
  const f = await setup(t, resultText);
  const key: ReaderReviewRunKey = { ...await identity(f), reviewVersion: 3, notesDigest: hash(notes) };
  const client = createBridgeClient({ bridgeUrl: f.call.base, capabilityToken: CAP }, WORK);
  const body = { ...key, sourceTitle: TITLE, text: article, notesText: notes };
  const started = await client.startReviewRun(body) as { data: Record<string, any> };
  const calls = f.calls.filter(call => call.rpc).map(call => call.rpc!);
  assert.deepEqual(calls.map(rpc => rpc.method), ['SendMessage', 'GetTask']);
  const message = calls[0].params.message;
  assert.equal(message.role, 'ROLE_USER');
  assert.match(message.contextId, /^reader-review-/);
  assert.equal(message.parts.length, 1);
  assert.equal(message.parts[0].mediaType, 'text/plain');
  const lines = message.parts[0].text.split('\n');
  assert.deepEqual(JSON.parse(lines.pop()), { title: TITLE, passages: [{ id: 'P1', text: article }],
    notes: [{ id: 'N1', text: firstNote }, { id: 'N2', text: lastNote }] });
  assert.match(lines.join('\n'), /"version"\s*:\s*3/);
  for (const value of [WORK, SOURCE, key.operationId, key.notesDigest, key.sourceDigest, CAP, BEARER]) {
    assert.ok(!message.parts[0].text.includes(value));
  }
  assert.equal(started.data.state, 'complete');
  assert.equal(started.data.reviewVersion, 3);
  assert.equal(started.data.sourceDigest, key.sourceDigest);
  assert.equal(started.data.notesDigest, key.notesDigest);
  assert.equal(started.data.output, resultText);
  assert.ok(!Object.hasOwn(started.data, 'notesText') && !Object.hasOwn(started.data, 'notesDocumentId'));
  assert.deepEqual(await client.inspectReviewRun(key), started);
  assert.deepEqual(await client.startReviewRun(body), started);
  assert.equal(f.calls.filter(call => call.rpc?.method === 'SendMessage').length, 1);
  const directory = join(f.directory, 'reader-map-runs');
  const records = await readdir(directory);
  assert.equal(records.length, 4);
  for (const name of records) {
    const stored = await readFile(join(directory, name), 'utf8');
    assert.equal(JSON.parse(stored).notesDigest, key.notesDigest);
    for (const secret of [TITLE, article, firstNote, lastNote, resultText, 'notesText', 'notesDocumentId', CAP, BEARER]) {
      assert.ok(!stored.includes(secret));
    }
  }
});

for (const version of [3, 5] as const) test('v' + version + ' requires notes to match their exact digest and rejects unexpected note fields on inspection and older routes', async t => {
  const f = await setup(t, resultText);
  const ids = await identity(f), key = { ...ids, reviewVersion: version, notesDigest: hash(notes) };
  const content = { sourceTitle: TITLE, text: article };
  const start = { ...key, ...content, notesText: notes };
  const before = f.calls.length;
  for (const invalid of [undefined, '', ' \n\t', '\ud800', 123, {}, CAP, BEARER]) {
    const digest = typeof invalid === 'string' ? hash(invalid) : key.notesDigest;
    assert.equal((await f.call(reviews, { ...start, notesText: invalid, notesDigest: digest })).status, 400);
  }
  for (const invalid of [undefined, '', 'ABC', 9]) {
    assert.equal((await f.call(reviews, { ...start, notesDigest: invalid })).status, 400);
    assert.equal((await f.call(reviews + '/inspect', { ...key, notesDigest: invalid })).status, 400);
  }
  assert.equal((await f.call(reviews, { ...start, notesText: notes.trim() })).status, 409);
  assert.equal((await f.call(reviews, { ...start, notesDocumentId: SOURCE })).status, 400);
  assert.equal((await f.call(reviews + '/inspect', { ...key, notesText: notes })).status, 400);
  for (const [path, scope, extra] of [[reviews, { reviewVersion: 1 }, {}], [reviews, { reviewVersion: 2 }, {}], [reviews, { reviewVersion: 4 }, {}],
    [maps, {}, {}], [maps, { qualityVersion: 2, focusDigest: hash('') }, { focus: '' }]] as const) {
    const legacy = { ...ids, ...scope };
    for (const injected of [{ notesText: notes }, { notesDigest: key.notesDigest }, { notesDigest: key.notesDigest, notesText: notes }]) {
      assert.equal((await f.call(path, { ...legacy, ...content, ...extra, ...injected })).status, 400);
      assert.equal((await f.call(path + '/inspect', { ...legacy, ...injected })).status, 400);
    }
  }
  assert.equal(f.calls.length, before);
});

for (const version of [3, 5] as const) test('v' + version + ' notes and article UTF-16 limits include fully escaped JSON at their exact boundaries', async t => {
  const f = await setup(t, resultText);
  const ids = await identity(f);
  const longArticle = '文'.repeat(59998) + '🌧';
  const longNotes = '笔'.repeat(29998) + '🌧';
  const body = { ...ids, reviewVersion: version, sourceTitle: TITLE, text: longArticle, sourceDigest: hash(longArticle),
    notesText: longNotes, notesDigest: hash(longNotes) };
  const escaped = JSON.stringify(body).replaceAll('文', '\\u6587').replaceAll('笔', '\\u7b14');
  const tooLong = longNotes + '1';
  assert.equal((await f.call(reviews, { ...body, notesText: tooLong, notesDigest: hash(tooLong) })).status, 413);
  assert.equal((await f.call(reviews, { ...body, text: longArticle + '1', sourceDigest: hash(longArticle + '1') })).status, 413);
  const response = await fetch(f.call.base + reviews, { method: 'POST', headers: { 'Content-Type': 'application/json',
    'X-Siyuan-Collab-Token': CAP, 'X-Siyuan-Document-Root': WORK }, body: escaped });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).data.notesDigest, hash(longNotes));
  const oldBody = JSON.stringify({ ...ids, reviewVersion: 2, sourceTitle: TITLE, text: article });
  const oldRequest = await fetch(f.call.base + reviews, { method: 'POST', headers: { 'Content-Type': 'application/json',
    'X-Siyuan-Collab-Token': CAP, 'X-Siyuan-Document-Root': WORK }, body: oldBody.padEnd(410000, ' ') });
  assert.equal(oldRequest.status, 413);
  await oldRequest.arrayBuffer();
  assert.equal(f.tasks.length, 1);
});

for (const version of [3, 5] as const) test('lost v' + version + ' note-review acknowledgements resume only for the original article, notes, agent and pairing', async t => {
  const f = await setup(t, resultText);
  const key = { ...await identity(f), reviewVersion: version, notesDigest: hash(notes) };
  const body = { ...key, sourceTitle: TITLE, text: article, notesText: notes };
  f.fixtures.dropSend = true;
  const pending = await f.call(reviews, body);
  assert.equal(pending.status, 200);
  assert.equal(pending.body.data.state, 'pending');
  assert.equal(pending.body.data.notesDigest, key.notesDigest);
  const restarted = await f.bridge();
  const other = 'I changed my mind about this month.';
  const edited = { ...key, notesDigest: hash(other) };
  const before = f.calls.length;
  assert.equal((await restarted(reviews + '/inspect', edited)).body.error.code, 'reader_map_scope');
  assert.equal((await restarted(reviews, { ...body, notesDigest: hash(other), notesText: other })).body.error.code, 'reader_map_scope');
  const prefix = join(f.directory, 'reader-map-runs', hash(key.operationId));
  const original = await readFile(prefix + '.intent.json', 'utf8');
  await writeFile(prefix + '.intent.json', JSON.stringify({ ...JSON.parse(original), notesDigest: hash(other) }));
  assert.equal((await restarted(reviews + '/inspect', edited)).body.error.code, 'reader_map_scope');
  await writeFile(prefix + '.intent.json', original);
  assert.equal(f.calls.length, before);
  const [repeat, inspected] = await Promise.all([restarted(reviews, body), f.call(reviews + '/inspect', key)]);
  assert.equal(repeat.status, 200);
  assert.deepEqual(inspected.body, repeat.body);
  assert.equal(inspected.body.data.contextId, pending.body.data.contextId);
  assert.equal(inspected.body.data.notesDigest, key.notesDigest);
  assert.equal(inspected.body.data.output, resultText);
  assert.equal(f.calls.filter(call => call.rpc?.method === 'SendMessage').length, 1);
  const receipt = JSON.parse(await readFile(prefix + '.receipt.json', 'utf8'));
  await writeFile(prefix + '.receipt.json', JSON.stringify({ ...receipt, notesDigest: hash(other) }));
  assert.equal((await restarted(reviews + '/inspect', key)).body.error.code, 'reader_map_unverified');
});

test('a v2 intent written with the shipped MAC continues its article-only task on the v3 Companion', async t => {
  const output = JSON.stringify({ version: 2, cards: [{ kind: 'recall', question: 'What was the January harvest loss?',
    answer: '2 kg.', takeaway: 'The January harvest lost 2 kg.', passage: 'P1', quote: article }] });
  const f = await setup(t, output);
  const ids = await identity(f);
  const key = { ...ids, reviewVersion: 2 };
  const contextId = 'reader-review-' + randomUUID(), taskId = 'task-' + randomUUID();
  const oldIdentity = [f.upstream, BEARER, contextId, WORK, ids.operationId, ids.sourceId, ids.sourceDigest, ids.agentId, ids.agentIdentity, 'source-only', 'review', 2];
  const binding = createHmac('sha256', CAP).update(JSON.stringify(oldIdentity)).digest('hex');
  const oldIntent = JSON.stringify({ version: 1, workId: WORK, ...ids, reviewVersion: 2, profile: 'source-only', contextId, binding });
  const directory = join(f.directory, 'reader-map-runs');
  await mkdir(directory, { mode: 0o700 });
  const path = join(directory, hash(ids.operationId) + '.intent.json');
  await writeFile(path, oldIntent, { mode: 0o600 });
  if (process.platform === 'win32') {
    await restrictPrivatePath(directory, true);
    await restrictPrivatePath(path, false);
  }
  f.tasks.push({ id: taskId, contextId, scope: '/research/' });
  const restarted = await f.bridge();
  const response = await restarted(reviews + '/inspect', key);
  assert.equal(response.status, 200);
  assert.equal(response.body.data.reviewVersion, 2);
  assert.equal(response.body.data.output, output);
  assert.ok(!Object.hasOwn(response.body.data, 'notesDigest'));
  assert.equal(await readFile(path, 'utf8'), oldIntent);
  assert.deepEqual(f.calls.filter(call => call.rpc).map(call => call.rpc!.method), ['ListTasks', 'GetTask']);
});
