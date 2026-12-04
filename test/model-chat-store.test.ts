import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { ModelChatScope, ModelChatTarget } from '../src/model-chat/contracts.ts';
import { ModelChatStore } from '../src/model-chat/store.ts';

const work: ModelChatScope = { kind: 'work', id: '20261203000000-work001' };
const anotherWork: ModelChatScope = { kind: 'work', id: '20261203000000-work002' };
const reader: ModelChatScope = { kind: 'reader', id: work.id };
const document: ModelChatScope = { kind: 'document', id: work.id };
const sourceId = '20261203000000-source1';
const api: ModelChatTarget = { kind: 'api', id: 'fixture', model: 'fixture-model', label: '合成模型', identity: 'a'.repeat(64) };
const codex: ModelChatTarget = { kind: 'codex', id: 'fixture-codex', model: 'fixture-second', label: '合成 Codex', identity: 'b'.repeat(64) };

function fixture(t: TestContext, legacy: Record<string, unknown> = {}) {
  const values = new Map(Object.entries(legacy)), writes: string[] = [];
  const storage = {
    loadData: async (key: string): Promise<unknown> => structuredClone(values.get(key)),
    saveData: async (key: string, value: unknown): Promise<void> => {
      writes.push(key);
      values.set(key, structuredClone(value));
    },
  };
  const stores: ModelChatStore[] = [];
  function open() {
    const store = new ModelChatStore(storage, 'synthetic-workbench');
    stores.push(store);
    return store;
  }
  t.after(async () => { await Promise.all(stores.map(store => store.dispose())); });
  return { values, writes, storage, open, store: open() };
}

test('display reads only its ordinary-chat scope and leaves the previous release files byte-for-byte intact', async t => {
  const legacy = {
    'work-formal-v2': { schema: 2, works: [work.id], chats: ['synthetic remote binding'] },
    ['reader-ai-v1-' + work.id]: { privateReader: 'synthetic private history' },
    'work-focus-v1': { schema: 2, revision: 9, works: [] },
  };
  const { store, values, writes } = fixture(t, legacy);
  for (const scope of [work, anotherWork, reader, document]) {
    assert.deepEqual(await store.read(scope), { scope, revision: 0, activeChatId: null, chats: [] });
  }
  assert.deepEqual(writes, []);
  const saved = await store.create(work, api, '仅此 Work');
  await store.setDraft(work, saved.id, '本地草稿');
  for (const other of [reader, document, anotherWork]) {
    assert.deepEqual((await store.read(other)).chats, []);
    await assert.rejects(store.select(other, saved.id));
  }
  assert.equal(new Set(writes).size, 1);
  for (const [key, value] of Object.entries(legacy)) assert.deepEqual(values.get(key), value);
});

test('independent provider bindings, drafts, active selection, archive, restore and one-chat deletion survive restart', async t => {
  const f = fixture(t);
  const target = { ...api };
  const first = await f.store.create(work, target, '第一项');
  target.model = 'caller-changed-after-creation';
  first.target.id = 'caller-mutated-return';
  const second = await f.store.create(work, codex, '第二项');
  await f.store.setDraft(work, first.id, '草稿甲');
  await f.store.setDraft(work, second.id, '草稿乙');
  await f.store.select(work, first.id);
  const reopened = f.open();
  assert.equal((await reopened.read(work)).activeChatId, first.id);
  await reopened.lifecycle(work, first.id, 'archive');
  const archived = await reopened.read(work);
  assert.equal(archived.activeChatId, second.id);
  assert.equal(archived.chats[0].lifecycle, 'archived');
  await assert.rejects(reopened.select(work, first.id));
  await assert.rejects(reopened.setDraft(work, first.id, '覆盖'));
  await reopened.lifecycle(work, first.id, 'restore');
  const restored = await reopened.read(work);
  assert.equal(restored.activeChatId, first.id);
  assert.deepEqual(restored.chats[0].target, api);
  assert.equal(restored.chats[0].draft, '草稿甲');
  const preserved = structuredClone(restored.chats[1]);
  await reopened.lifecycle(work, first.id, 'delete');
  const remaining = await f.open().read(work);
  assert.equal(remaining.activeChatId, second.id);
  assert.deepEqual(remaining.chats, [preserved]);
});

test('an acknowledged intent captures canonical previous messages; a checked completion commits one source-attributed pair', async t => {
  const { store, open } = fixture(t);
  const chat = await store.create(reader, api);
  const question = '这段合成资料说明什么？';
  await store.setDraft(reader, chat.id, question, '');
  const attempt = await store.begin(reader, chat.id, question, sourceId, question);
  assert.deepEqual(attempt.target, api);
  assert.deepEqual(attempt.messages, []);
  const recorded = (await store.read(reader)).chats[0];
  assert.equal(recorded.draft, question);
  assert.deepEqual(recorded.pending, { id: attempt.id, question, sourceDocumentId: sourceId, state: 'sending' });
  assert.deepEqual(recorded.messages, []);
  const sources = [{ id: anotherWork.id, title: '合成材料' }];
  await store.complete(reader, chat.id, attempt.id, '第一条已确认回答', sources);
  sources[0].title = '修改展示副本';
  const persisted = (await open().read(reader)).chats[0];
  assert.deepEqual(persisted.messages, [
    { id: attempt.id + '-user', role: 'user', content: question, sourceDocumentId: sourceId },
    { id: attempt.id + '-assistant', role: 'assistant', content: '第一条已确认回答', sourceDocumentId: sourceId, sources: [{ id: anotherWork.id, title: '合成材料' }] },
  ]);
  assert.equal(persisted.draft, '');
  assert.equal(persisted.pending, null);
  await assert.rejects(store.complete(reader, chat.id, attempt.id, '重复'));
  const next = await store.begin(reader, chat.id, '下一条');
  assert.deepEqual(next.messages, persisted.messages);
  next.messages[0].content = '修改返回的历史';
  await store.complete(reader, chat.id, next.id, '无材料的普通回答', []);
  const messages = (await store.read(reader)).chats[0].messages;
  assert.equal(messages[0].content, question);
  assert.deepEqual(messages.at(-1), { id: next.id + '-assistant', role: 'assistant', content: '无材料的普通回答', sourceDocumentId: null });
});

test('a different tab cannot settle, recover, delete, or replace a live turn; other chats can finish independently', async t => {
  const f = fixture(t), sibling = f.open();
  const a = await f.store.create(work, api), b = await sibling.create(work, codex);
  const send = await f.store.begin(work, a.id, '仍在发送中');
  await assert.rejects(sibling.complete(work, a.id, send.id, 'foreign result'));
  await assert.rejects(sibling.fail(work, a.id, send.id, 'failed'));
  await assert.rejects(sibling.recover(work, a.id, send.id));
  await assert.rejects(sibling.begin(work, a.id, '潜在的重复请求'));
  await assert.rejects(sibling.lifecycle(work, a.id, 'delete'));
  await assert.rejects(sibling.lifecycle(work, a.id, 'archive'));
  await assert.rejects(sibling.setDraft(work, a.id, '覆盖正在发送的问题'));
  const other = await sibling.begin(work, b.id, '另一条');
  await sibling.complete(work, b.id, other.id, '第二会话的回答');
  assert.equal((await f.store.read(work)).chats[0].pending?.state, 'sending');
  await f.store.complete(work, a.id, send.id, '第一会话的回答');
  const final = await sibling.read(work);
  assert.deepEqual(final.chats.map(c => c.messages.at(-1)?.content), ['第一会话的回答', '第二会话的回答']);
});

test('interruption appears unknown after restart; explicit recovery retains the prompt and a late answer cannot settle the replacement', async t => {
  const { store, open, writes } = fixture(t);
  const chat = await store.create(document, codex);
  const first = await store.begin(document, chat.id, '可恢复的消息', sourceId);
  await store.dispose();
  const reopened = open(), beforeDisplay = writes.length;
  const current = (await reopened.read(document)).chats[0];
  assert.deepEqual(current.messages, []);
  assert.equal(current.pending?.state, 'unknown');
  assert.equal(current.draft, '可恢复的消息');
  assert.equal(writes.length, beforeDisplay);
  await assert.rejects(reopened.begin(document, chat.id, current.draft));
  await assert.rejects(reopened.recover(document, chat.id, crypto.randomUUID()));
  await reopened.recover(document, chat.id, first.id);
  assert.equal((await reopened.read(document)).chats[0].draft, current.draft);
  const retry = await reopened.begin(document, chat.id, current.draft);
  await assert.rejects(store.complete(document, chat.id, first.id, '过期结果'));
  await assert.rejects(reopened.complete(document, chat.id, first.id, '过期结果'));
  await reopened.complete(document, chat.id, retry.id, '用户重试后收到的回答');
  assert.equal((await reopened.read(document)).chats[0].messages.length, 2);
});

for (const outcome of ['cancelled', 'unknown', 'failed'] as const) {
  test(outcome + ' does not create messages or auto-replay, and recovers only the matching draft', async t => {
    const { store, open } = fixture(t);
    const chat = await store.create(work, api);
    const turn = await store.begin(work, chat.id, '一次性问题');
    await store.fail(work, chat.id, turn.id, outcome);
    const reopened = open();
    const current = (await reopened.read(work)).chats[0];
    assert.equal(current.pending?.state, outcome);
    assert.equal(current.draft, '一次性问题');
    assert.deepEqual(current.messages, []);
    await assert.rejects(reopened.begin(work, chat.id, '重复发送'));
    await reopened.recover(work, chat.id, turn.id);
    assert.equal((await reopened.read(work)).chats[0].pending, null);
    await reopened.setDraft(work, chat.id, '用户修改后的问题', '一次性问题');
  });
}

test('stale draft compare-and-set and concurrent creations cannot overwrite another tab', async t => {
  const f = fixture(t), other = f.open();
  const [a, b] = await Promise.all([f.store.create(work, api), other.create(work, codex)]);
  await f.store.setDraft(work, a.id, '新草稿', '');
  await assert.rejects(other.setDraft(work, a.id, '旧标签页草稿', ''));
  await assert.rejects(other.begin(work, a.id, '旧标签页问题', null, ''));
  const result = await other.read(work);
  assert.deepEqual(new Set(result.chats.map(c => c.id)), new Set([a.id, b.id]));
  assert.equal(result.chats.find(c => c.id === a.id)?.draft, '新草稿');
});

test('invalid, foreign or damaged stored data blocks display and all writes without discarding it', async t => {
  const f = fixture(t);
  const chat = await f.store.create(work, api);
  const run = await f.store.begin(work, chat.id, '合成问题', sourceId);
  await f.store.complete(work, chat.id, run.id, '合成回答');
  const key = f.writes.at(-1)!;
  const valid = structuredClone(f.values.get(key)) as { schemaVersion: number; scope: ModelChatScope; activeChatId: string; chats: typeof chat[] };
  const corruptPair = structuredClone(valid);
  corruptPair.chats[0].messages[1].sourceDocumentId = work.id;
  const badIdentity = structuredClone(valid);
  badIdentity.chats[0].target.identity = 'undisclosed model';
  const orphan = structuredClone(valid);
  orphan.chats[0].messages.shift();
  const injected = structuredClone(valid);
  Object.assign(injected.chats[0].target, { apiKey: 'synthetic-unused' });
  const missing = structuredClone(valid);
  missing.activeChatId = crypto.randomUUID();
  const before = f.writes.length;
  for (const broken of ['', null, { ...valid, schemaVersion: 99 }, { ...valid, scope: anotherWork },
    { ...valid, chats: [chat, chat] }, corruptPair, badIdentity, orphan, injected, missing]) {
    f.values.set(key, broken);
    await assert.rejects(f.store.read(work));
    await assert.rejects(f.store.create(work, api));
    assert.deepEqual(f.values.get(key), broken);
  }
  assert.equal(f.writes.length, before);
  await assert.rejects(f.store.read({ kind: 'reader', id: '../unrelated' }));
});

test('a successful storage call with missing intent or modified content readback never authorizes dispatch', async t => {
  const f = fixture(t);
  const c = await f.store.create(work, api);
  const save = f.storage.saveData;
  f.storage.saveData = async () => {};
  await assert.rejects(f.store.begin(work, c.id, '没有写入的意图'), /读回|核实/);
  assert.equal((await f.store.read(work)).chats[0].pending, null);
  f.storage.saveData = save;
  const run = await f.store.begin(work, c.id, '确实写入');
  f.storage.saveData = async (key, value) => {
    const modified = structuredClone(value) as { chats: typeof c[] };
    modified.chats[0].messages[1].content = '合成改写';
    await save(key, modified);
  };
  await assert.rejects(f.store.complete(work, c.id, run.id, '没有通过读回的回答'), /读回|核实/);
  await assert.rejects(f.open().read(work), /损坏|核实/);
  await assert.rejects(f.open().create(work, api), /损坏|核实/);
});

test('reopening verifies the exact confirmed answer and original provider after valid-looking local damage', async t => {
  const f = fixture(t);
  const c = await f.store.create(reader, api);
  const turn = await f.store.begin(reader, c.id, '已发送的问题', sourceId);
  await f.store.complete(reader, c.id, turn.id, '已确认的回答');
  const key = f.writes.at(-1)!;
  const original = f.values.get(key);
  for (const alter of [
    (chat: typeof c) => { chat.messages[1].content = '同样合法但未确认的回答'; },
    (chat: typeof c) => { chat.target = { ...codex }; },
    (chat: typeof c) => { chat.messages.forEach(m => { m.sourceDocumentId = anotherWork.id; }); },
  ]) {
    const damaged = structuredClone(original) as { chats: typeof c[] };
    alter(damaged.chats[0]);
    f.values.set(key, damaged);
    await assert.rejects(f.open().read(reader), /损坏|核实/);
    await assert.rejects(f.open().create(reader, api), /损坏|核实/);
    assert.deepEqual(f.values.get(key), damaged);
  }
});

test('typed prompts, assistant responses, material identities and local history have bounds before a new dispatch', async t => {
  const f = fixture(t);
  const c = await f.store.create(work, api);
  await assert.rejects(f.store.begin(work, c.id, 'x'.repeat(12_001)));
  await assert.rejects(f.store.setDraft(work, c.id, 'x'.repeat(12_001)));
  await assert.rejects(f.store.begin(work, c.id, ' ', sourceId));
  await assert.rejects(f.store.begin(work, c.id, '问题', 'not-a-native-id'));
  const run = await f.store.begin(work, c.id, 'x'.repeat(12_000));
  await assert.rejects(f.store.complete(work, c.id, run.id, 'y'.repeat(65_537)));
  for (const materials of [
    [{ id: work.id, title: '重复' }, { id: work.id, title: '重复' }],
    [{ id: 'foreign', title: '坏 ID' }], [{ id: work.id, title: '坏\n标题' }],
    [{ id: work.id, title: 'z'.repeat(257) }],
    [{ id: work.id, title: '额外内容', text: '不可保存' }],
  ]) await assert.rejects(f.store.complete(work, c.id, run.id, '合成回答', materials));
  await f.store.complete(work, c.id, run.id, 'y'.repeat(65_536));
  for (let i = 1; i < 40; i++) {
    const turn = await f.store.begin(work, c.id, '问题 ' + i);
    await f.store.complete(work, c.id, turn.id, '回答 ' + i);
  }
  const previous = (await f.store.read(work)).chats[0];
  await assert.rejects(f.store.begin(work, c.id, '超过上限'));
  assert.equal(previous.messages.length, 80);
  assert.deepEqual((await f.store.read(work)).chats[0], previous);
});
