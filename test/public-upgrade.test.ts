import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReaderLibrary } from '../src/reader/library.ts';
import { ReaderAnswerSources } from '../src/reader/answer-sources.ts';
import { adoptionDigest } from '../src/work/answer-adoption.ts';
import { fixture as nativeFixture, source, notebook, operationA, operationB } from './helpers/reader-native-fixture.ts';
import { defaultWorkspaceUi } from '../src/reader/ui-state.ts';
import { json, otherId, privatePath, publicId, upgradeHost } from './helpers/public-upgrade-host.ts';
// @ts-expect-error Bridge runtime ESM
import { resolveBridgeConfig } from '../scripts/bridge-config.mjs';
// @ts-expect-error Bridge runtime ESM
import { createSessionRunCoordinator } from '../scripts/hermes-session-runs.mjs';

const work = '20990101000000-work001';
const book = '20990101000000-book001';
const article = '20990101000000-text001';
const note = '20990101000000-note001';
const goal = '20990101000000-goal001';
const focus = '20990101000000-line001';
const workspace = '20990101000000-read001';
const task = 'synthetic-task';
const chat = '00000000-0000-4000-a000-000000000041';
const attempt = '00000000-0000-4000-a000-000000000042';
test('older SiYuan leaves pending PDF background records untouched and never starts OCR on layout',async t=>{
  const h=upgradeHost(t,url=>url==='/api/system/version'?Response.json({code:0,data:'3.8.4'}):undefined);
  const record={schema:7,future:'must remain untouched'};
  h.put(publicId,'reader-pdf-jobs-v1',record);
  const path=privatePath(publicId,'reader-pdf-jobs-v1'),before=h.files.get(path);
  const plugin=await h.start();
  const exit=document.createElement('div');exit.id='exitProgress';document.body.append(exit);
  await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(plugin.readerFeature.pdfJobs.suspended,false,'unsupported hosts must not install the OCR exit/resume hook');
  exit.remove();await new Promise<void>(resolve=>setImmediate(resolve));
  assert.equal(h.files.get(path),before);
  assert.equal(h.reads.includes(path),false);assert.equal(h.writes.includes(path),false);
});
const date = '2099-01-01T00:00:00Z';
const base = 'http://127.0.0.1:9876';
const settings = { bridgeUrl: base, bridgeToken: 'fixture-capability', hermesConnectionId: 'studio-default', defaultWorkNotebookId: book, extension: { keep: '用户设置' } };
const connection = { id: 'studio-default', kind: 'studio', displayName: 'Studio', state: 'ready', installId: null, profile: 'default' };
const link = { chatId: chat, workId: work, documentRootId: article, connectionId: connection.id, adapter: 'studio', storedSessionId: 'history-2', profile: 'default', installId: null, title: '继续讨论', state: 'ready' };
const taskLink = { workId: work, taskId: task, connectionId: 'siyuan-native-local' };
const pin = { kind: 'block', documentId: article, blockId: focus };
const formal = { schema: 2, works: [work], chats: [{ ...link, chatId: 'first-chat', storedSessionId: 'history-1' }, link], tasks: [taskLink], pins: { [chat]: [pin] } };
const resume = { workId: work, documentId: article, focusBlockId: focus, chatId: chat, taskId: task, updatedAt: date };
const pending = { id: 'chat-run:' + chat, kind: 'chat', workId: work, state: 'unknown', details: '人工核对上次请求', updatedAt: date };
const room = { workId: work, connectionId: 'test-room-account', deviceId: 'fixture-device', accountUserId: 12, roomId: 'room-1', roomNameAtLink: '原有房间' };
const { roomNameAtLink, ...roomOwner } = room;
const pendingSend = { ...roomOwner, clientMessageId: 'original-message', state: 'unknown' };
const supplemental = { documentId: note, taskId: task, connectionId: 'siyuan-native-local' };
const legacyFormal = { schema: 1, works: [work], chats: [{ chatId: chat, workId: work, documentRootId: article, connectionId: base }], tasks: [taskLink], pins: { [chat]: [pin] } };

test('0.3.29 Work resumes its document, focus and selected conversation while its dormant task relations stay untouched', async t => {
  const nativeNote = '用户修改后保留的笔记正文。';
  const taskRequests: string[] = [];
  const requests: string[] = [];
  const data = (body: unknown) => Response.json({ code: 0, data: body });
  const host = upgradeHost(t, (url, init) => {
    if (url.startsWith(base + '/')) {
      assert.equal(init?.method ?? 'GET', 'GET');
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('X-Siyuan-Collab-Token'), settings.bridgeToken);
      const path = url.slice(base.length);
      requests.push(path);
      if (path === '/connections') return Response.json({ data: [connection] });
      if (path === '/chats/' + chat + '/messages') {
        assert.equal(headers.get('X-Siyuan-Document-Root'), article);
        return Response.json({ data: [{ id: 19, role: 'assistant', content: '原有的对话回复' }] });
      }
      return;
    }
    const body = JSON.parse(String(init?.body));
    if (url === '/api/attr/getBlockAttrs') {
      if (body.id === work) return data({ 'custom-ai-work-v0': '1', 'custom-ai-work-status': 'paused' });
      if (body.id === goal) return data({ 'custom-ai-work-role': 'goal' });
    }
    if (url === '/api/block/getChildBlocks' && body.id === work) return data([{ id: goal }]);
    if (url === '/api/block/getBlockKramdown' && body.id === goal) return data({ kramdown: '**目标**：保留修改过的工作目标' });
    if (url === '/api/query/sql') {
      if (body.stmt.startsWith('select id from blocks') && body.stmt.includes('/' + work + '/%')) return data([{ id: article }]);
      if (body.stmt.startsWith('select content') && body.stmt.includes(article)) return data([{ content: '原有资料' }]);
      if (body.stmt.startsWith('select content') && body.stmt.includes(work)) return data([{ content: '研究笔记' }]);
      if (body.stmt.startsWith('select root_id') && body.stmt.includes(focus)) return data([{ root_id: article }]);
      if (body.stmt.startsWith('select path') && body.stmt.includes(work)) return data([{ path: '/' + work + '.sy' }]);
      if (body.stmt.startsWith('select path') && body.stmt.includes(article)) return data([{ path: '/' + work + '/' + article + '.sy' }]);
    }
    if (url === '/api/export/exportMdContent' && body.id === note) return data({ content: nativeNote });
    if (url === '/mcp') {
      taskRequests.push(body.method);
      return Response.json({ error: { message: 'external tasks are offline' } });
    }
  });
  const records: Record<string, unknown> = {
    settings, 'work-formal-v2': formal, 'work-resume-v1': { schema: 1, items: { [work]: resume } },
    'work-pending-v1': { schema: 1, items: [pending] }, 'work-rooms-v1': { schema: 1, links: [room] },
    'ekko-send-pending-v1': { schema: 1, items: [pendingSend] }, 'ai-work-document-task-links-v1': { schema: 1, links: [supplemental] },
  };
  for (const [key, value] of Object.entries(records)) {
    host.put(publicId, key, value);
    host.put(otherId, key, { label: '其他安装的数据' });
  }
  host.files.set(privatePath(publicId, 'work-formal-v1'), 'obsolete unreadable bytes');
  host.files.set(privatePath(publicId, 'future-format'), 'opaque bytes');
  const before = new Map(host.files);
  const p = await host.start();
  assert.equal(p.name, publicId);
  assert.equal(await p.readWorkNotebookSetting(), book);
  assert.equal(p.confirmedConnectionId, connection.id);
  assert.deepEqual(await p.workStore.listWorksReadOnly(p.workflowStorage), [work]);
  assert.deepEqual(await p.workStore.listAllChatsReadOnly(p.workflowStorage), formal.chats);
  assert.deepEqual(await p.workStore.getResume(work), resume);
  assert.deepEqual(await p.workStore.getPins(chat), [pin]);
  assert.deepEqual(await p.workStore.listTasks(work), [taskLink]);
  assert.deepEqual(host.files.get(privatePath(publicId,'ai-work-document-task-links-v1')), before.get(privatePath(publicId,'ai-work-document-task-links-v1')));
  for(const key of ['work-rooms-v1','ekko-send-pending-v1']){
    const path=privatePath(publicId,key);
    assert.equal(host.files.get(path),before.get(path));
    assert.equal(host.reads.includes(path),false);
  }
  assert.deepEqual(await p.workStore.pendingPort(p.workflowStorage).listPending(), [pending]);
  assert.deepEqual(await p.workService.readWork(work), { id: work, title: '研究笔记', goal: '保留修改过的工作目标', status: 'paused' });
  assert.equal(await p.workHost.getDocumentMarkdown(note), nativeNote);
  assert.deepEqual(host.files, before);

  await p.workController.resumeWork(work);
  assert.deepEqual(host.opened.map((options: any) => options.doc), [{ id: focus, action: ['cb-get-focus'] }]);
  assert.equal(p.workController.currentWorkId, work);
  assert.equal(p.workController.currentTask, null);
  assert.deepEqual(taskRequests, []);
  assert.equal(p.activeThreadId, chat);
  const thread = p.threads.find((value: { id: string }) => value.id === chat);
  assert.equal(thread.storedSessionId, link.storedSessionId);
  assert.equal(thread.messages[0].content, '原有的对话回复');
  assert.deepEqual(requests, ['/connections', '/chats/' + chat + '/messages']);
  assert.equal(host.reads.some(path=>/work-rooms-v1|ekko-send-pending-v1/.test(path)),false);
  await assert.rejects(p.workStore.pendingPort(p.workflowStorage).setPending({ ...pending, details: 'replacement' }, { ifAbsent: true }));

  await host.unload();
  assert.deepEqual([...new Set(host.writes)], [privatePath(publicId, 'work-resume-v1')]);
  const latest = JSON.parse(host.files.get(privatePath(publicId, 'work-resume-v1'))!).items[work];
  assert.deepEqual({ ...latest, updatedAt: resume.updatedAt }, resume);
  before.set(privatePath(publicId, 'work-resume-v1'), host.files.get(privatePath(publicId, 'work-resume-v1'))!);
  assert.deepEqual(host.files, before);
  assert.ok(host.reads.every(path => path.startsWith(privatePath(publicId, '')) && !path.endsWith('work-formal-v1')));
});

test('a fresh public installation ignores a second installation with colliding settings, chat and Reader keys', async t => {
  const host = upgradeHost(t);
  host.put(otherId, 'settings', settings);
  host.put(otherId, 'work-formal-v2', formal);
  host.put(otherId, 'work-pending-v1', { schema: 1, items: [pending] });
  host.put(otherId, 'reader-v1-ui-' + workspace, { ...defaultWorkspaceUi(workspace), rightTab: 'materials' });
  const previous = new Map(host.files);
  const p = await host.start();
  assert.equal(await p.readWorkNotebookSetting(), '');
  assert.deepEqual(await p.workStore.listAllChatsReadOnly(p.workflowStorage), []);
  assert.deepEqual(await p.workStore.listPending(), []);
  assert.equal((await p.readerFeature.store.loadWorkspace(workspace)).rightTab, 'ai');
  assert.deepEqual(host.files, previous);
  await p.readerFeature.store.updateWorkspace(workspace, { rightTab: 'maps' });
  await host.unload();
  assert.deepEqual(host.writes, [privatePath(publicId, 'reader-v1-ui-' + workspace)]);
  previous.set(host.writes[0], host.files.get(host.writes[0])!);
  assert.deepEqual(host.files, previous);
  assert.ok(host.reads.every(path => path.startsWith(privatePath(publicId, ''))));
});

test('v1 relationships convert once in place and keep the original conversation unresolved until its source is verified', async t => {
  const host = upgradeHost(t);
  host.put(publicId, 'work-formal-v1', legacyFormal);
  host.put(otherId, 'work-formal-v2', formal);
  const p = await host.start();
  const readOnly = await p.workStore.listAllChatsReadOnly(p.workflowStorage);
  assert.deepEqual(host.writes, []);
  const [links, works] = await Promise.all([p.workStore.listChats(work), p.workStore.listWorks()]);
  assert.deepEqual(links, readOnly);
  assert.deepEqual(works, [work]);
  assert.equal(links[0].state, 'source-unknown');
  assert.equal(links[0].legacyCandidateId, chat);
  assert.equal(links[0].legacyBridgeUrl, base);
  assert.equal(links[0].storedSessionId, null);
  assert.deepEqual(await p.workStore.getPins(chat), [pin]);
  assert.deepEqual(await p.workStore.listTasks(work), [taskLink]);
  const reopened = await host.start();
  await assert.rejects(reopened.workStore.assertChatSendable(chat));
  assert.deepEqual(await reopened.workStore.listAllChatsReadOnly(reopened.workflowStorage), links);
  assert.deepEqual(host.writes, [privatePath(publicId, 'work-formal-v2')]);
  assert.equal(host.files.get(privatePath(publicId, 'work-formal-v1')), json(legacyFormal));
  assert.equal(host.files.get(privatePath(otherId, 'work-formal-v2')), json(formal));
});

test('damaged public relationships stop a mutation without falling back to a healthy neighboring or dormant copy', async t => {
  for (const key of ['work-formal-v1', 'work-formal-v2']) await t.test(key, async t => {
    const host = upgradeHost(t);
    host.put(otherId, 'work-formal-v2', formal);
    if (key === 'work-formal-v2') host.put(publicId, 'work-formal-v1', legacyFormal);
    host.put(publicId, key, { ...(key.endsWith('v2') ? formal : legacyFormal), pins: { missingChat: [pin] } });
    const before = new Map(host.files);
    const p = await host.start();
    await assert.rejects(p.workStore.listAllChatsReadOnly(p.workflowStorage));
    await assert.rejects(p.workStore.registerWork(work));
    assert.deepEqual(host.files, before);
    assert.deepEqual(host.writes, []);
  });
});

test('opening a previous answer-adoption journal only offers reconciliation for the original target', async t => {
  const host = upgradeHost(t);
  const key = '1'.repeat(64);
  const target = { kind: 'append', documentId: note, title: '我的读书笔记' };
  const marker = {
    id: 'answer-adoption-v1:' + key, kind: 'write', state: 'unknown', workId: null, updatedAt: date,
    details: JSON.stringify({ schema: 1, operationId: attempt, key }),
  };
  const ledger = {
    schema: 1, operationId: attempt, key, state: 'unknown', target, pending: marker,
    proof: {
      canonicalDigest: '2'.repeat(64), topIds: [focus], blocks: [{ id: focus, ids: [focus], digest: '3'.repeat(64) }],
      root: { rootID: note, box: book, path: '/' + note + '.sy' },
    },
  };
  host.put(publicId, 'work-pending-v1', { schema: 1, items: [pending, marker] });
  host.put(publicId, 'answer-adoption-v1-source-' + key, attempt);
  host.put(publicId, 'answer-adoption-v1-operation-' + attempt, ledger);
  host.put(otherId, 'answer-adoption-v1-operation-' + attempt, { ...ledger, target: { ...target, documentId: article } });
  const before = new Map(host.files);
  const p = await host.start();
  assert.deepEqual(await p.getAnswerAdoption().pending(), [{ operationId: attempt, target }]);
  assert.deepEqual(await p.workStore.listPending(), [pending, marker]);
  assert.deepEqual(await p.workflowStorage.loadData('answer-adoption-v1-source-' + key), attempt);
  await host.unload();
  assert.deepEqual(host.writes, []);
  assert.deepEqual(host.files, before);
});

test('reopening stored Reader bindings and earlier reading positions preserves the selected native note and user edits', async t => {
  const native = nativeFixture(), setup = native.library();
  const reading = await setup.createWorkspace(source, '读书', operationA);
  const ordinary = { id: note, notebookId: notebook, path: '/' + note + '.sy', attrs: { id: note, type: 'doc', title: '手写笔记' } };
  native.docs.set(note, ordinary);
  await setup.setNoteSelection(reading, note);
  for (const [root, id, content] of [[reading.notesDocumentId, goal, '已修改的默认笔记'], [note, focus, '手写后又补充的段落']]) {
    native.blocks.set(id, { id, root, type: 'p', content, markdown: content, attrs: { id } });
  }
  const nativeBefore = structuredClone({ docs: native.docs, blocks: native.blocks });
  const host = upgradeHost(t);
  for (const [key, value] of native.disk) host.put(publicId, key, value);
  const binding = { schemaVersion: 1, workId: work, activeSourceId: source, activeTaskId: task, rightTab: 'materials',
    mapMode: 'outline', updatedAt: date, bindings: { [source]: { operationId: operationA, workspaceId: reading.workspaceId } } };
  host.put(publicId, 'reader-work-v1-' + work, binding);
  const position = { blockId: focus, offset: 8, scrollTop: 740 };
  const { mapMode, activeAiMapDocumentId, pdfPosition, ...olderUi } = defaultWorkspaceUi(reading.workspaceId);
  host.put(publicId, 'reader-v1-ui-' + reading.workspaceId, { ...olderUi, notesPosition: position });
  host.put(otherId, 'reader-work-v1-' + work, { ...binding, activeSourceId: null, bindings: {} });
  const before = new Map(host.files);
  const p = await host.start();
  const state = await p.readerFeature.workReading.read(work);
  assert.deepEqual(state, binding);
  const ui = await p.readerFeature.store.loadWorkspace(reading.workspaceId);
  assert.deepEqual(ui.notesPosition, position);
  assert.equal(ui.mapMode, 'outline');
  assert.equal(ui.pdfPosition, null);
  const library = new ReaderLibrary({ ...native.options, storage: p.workflowStorage });
  const restored = await library.loadWorkspace(state.bindings[source].workspaceId, state.bindings[source].operationId);
  assert.equal(restored.workspaceId, reading.workspaceId);
  assert.equal(restored.notesDocumentId, reading.notesDocumentId);
  assert.equal((await library.noteSelection(restored)).documentId, note);
  await assert.rejects(library.loadWorkspace(reading.workspaceId, operationB));
  await host.unload();
  assert.deepEqual(host.writes, []);
  assert.deepEqual(host.files, before);
  assert.deepEqual({ docs: native.docs, blocks: native.blocks }, nativeBefore);
});

test('stored Reader drafts, creation requests, unknown sends and source receipts retain their separate identities', async t => {
  const host = upgradeHost(t);
  host.put(publicId, 'work-formal-v2', { ...formal, chats: [{ ...link, documentRootId: work }], pins: {} });
  const request = { schemaVersion: 1, sourceId: article, title: '原来的阅读', operationId: operationA, state: 'pending', workspaceId: null };
  host.put(publicId, 'reader-v1-request-' + article, request);
  const scope = { kind: 'none', documentId: null, title: '无', digest: null };
  const run = { attemptId: attempt, question: '未确认的问题', scope, beforeId: '18', acceptedUserId: null, state: 'unknown', intentAt: date };
  host.put(publicId, 'reader-ai-v1-' + work, { schemaVersion: 1, workId: work, activeChatId: chat, chats: [{
    id: chat, title: link.title, origin: base, pairingNamespace: 'bridge:' + '1'.repeat(64), connection,
    storedSessionId: link.storedSessionId, bindingState: 'ready', lifecycle: 'active', draft: '继续完善的草稿', lastScope: scope, run,
  }] });
  const marker = { ...pending, details: 'Reader 发送结果待核对；attemptId=' + attempt };
  host.put(publicId, 'work-pending-v1', { schema: 1, items: [marker] });
  const rows = [{ id: '11', role: 'user' as const, content: '已发送问题' }, { id: '12', role: 'assistant' as const, content: '已有回答' }];
  const receipt = { turnId: operationB, documentId: article, userId: '11', userDigest: await adoptionDigest(rows[0].content),
    messageId: '12', answerDigest: await adoptionDigest(rows[1].content) };
  host.put(publicId, 'reader-answer-sources-v1-' + chat, { version: 1, workId: work, chatId: chat, sessionId: link.storedSessionId, sources: [receipt] });
  host.put(otherId, 'reader-v1-request-' + article, { ...request, operationId: operationB });
  const before = new Map(host.files);
  const p = await host.start();
  assert.deepEqual(await p.readerFeature.requests.begin(article, '新名称'), request);
  await assert.rejects(p.readerFeature.requests.resume(article, operationB));
  const state = await p.readerFeature.ai.state(work);
  assert.equal(state.activeChatId, chat);
  assert.equal(state.chats[0].storedSessionId, link.storedSessionId);
  assert.equal(state.chats[0].draft, '继续完善的草稿');
  assert.deepEqual(state.chats[0].run, run);
  assert.deepEqual(await p.workStore.pendingPort(p.workflowStorage).listPending(), [marker]);
  const index = new ReaderAnswerSources(p.workflowStorage);
  assert.deepEqual((await index.confirmed(work, chat, link.storedSessionId, rows)).answerSources, { 12: article });
  await assert.rejects(index.confirmed(work, chat, 'unrelated-session', rows));
  assert.deepEqual((await index.confirmed(work, chat, link.storedSessionId, [rows[0], { ...rows[1], id: '13' }])).answerSources, {});
  await host.unload();
  assert.deepEqual(host.writes, []);
  assert.deepEqual(host.files, before);
});

test('the companion opens previous Windows binding paths and a prior unknown request still prevents a second run', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'hermes-upgrade-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const paths = resolveBridgeConfig({ LOCALAPPDATA: dir }, { home: dir, projectRoot: dir, platform: 'win32', cwd: dir });
  assert.equal(paths.dataRoot, join(dir, publicId));
  assert.equal(paths.bindingsFile, join(paths.dataRoot, publicId + '-bindings.json'));
  assert.equal(paths.bindingsV2File, join(paths.dataRoot, publicId + '-bindings-v2.json'));
  assert.equal(paths.tokenFile, join(paths.dataRoot, 'bridge-token'));
  await mkdir(paths.dataRoot);
  const identity = { connectionId: connection.id, kind: 'studio', profile: link.profile, storedSessionId: link.storedSessionId, installId: null };
  const owner = { kind: 'v2', chatId: chat, documentRootId: article };
  const run = { schemaVersion: 1, phase: 'unknown', attemptId: attempt, owner, identity };
  const v2 = json({ [chat]: { ...identity, chatId: chat, documentRootId: article, title: link.title,
    state: 'ready', anchor: { messageId: '19', sha256: '1'.repeat(64) }, run } });
  const projection = json({ [article + ':' + link.storedSessionId]: { id: link.storedSessionId, documentRootId: article, source: 'studio', profile: link.profile } });
  const entries = [[paths.bindingsFile, projection], [paths.bindingsV2File, v2], [paths.tokenFile, 'fixture-capability']];
  for (const [path, value] of entries) await writeFile(path, value);
  const coordinator = createSessionRunCoordinator(paths);
  assert.deepEqual(await coordinator.inspect(identity, owner), { state: 'unknown', isOwner: true });
  await assert.rejects(coordinator.begin(owner, identity), { code: 'session_result_unknown' });
  for (const [path, value] of entries) assert.equal(await readFile(path, 'utf8'), value);
  assert.deepEqual(await readdir(dir), [publicId]);
});
