import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkController } from '../src/work/controller.ts';
import { WorkStore, type TaskLink } from '../src/work/store.ts';
import { selectActiveEditor, type EditorLike } from '../src/editor-context.ts';
import type { TaskLookup, TaskView } from '../src/task/reader.ts';

const A = '20261126110000-aaaaaaa', B = '20261126110001-bbbbbbb', DOC = '20261126110002-ccccccc';
const task: TaskView = { id: 'task-1', title: '核对原文', documentId: DOC, completed: false, projectId: null, createdAt: '' };
const link: TaskLink = { taskId: task.id, workId: A, connectionId: 'siyuan-native-local' };
function gate() {
  let release!: () => void;
  const promise = new Promise<void>(resolve => { release = resolve; });
  return { promise, release };
}

async function fixture() {
  const data = new Map<string, unknown>();
  const store = new WorkStore({ loadData: key => data.get(key), saveData: (key, value) => data.set(key, structuredClone(value)) });
  await store.registerWork(A); await store.registerWork(B); await store.linkTask(link);
  const state = { editor: B, chat: 'chat-B', connection: 'local', busy: false, pending: false, current: true };
  const opened: string[] = [], changed: (string | null)[] = [];
  const host = { getDocumentPath: async (id: string): Promise<string | null> => `/${id}.sy`, getDocumentTitle: async (id: string) => id,
    getAttrs: async () => ({}), listDescendantDocuments: async () => [] };
  const service = { readWork: async (id: string) => id === DOC ? null : { id, title: id, goal: '', status: 'active' }, listExternalDocuments: async () => [] };
  const reader = { getTask: async (_id: string): Promise<TaskLookup> => ({ kind: 'found', value: { ...task } }) };
  const options = { host: host as any, service: service as any, taskReader: reader as any, store,
    readTaskLinks: () => store.listAllTasksReadOnly(), currentDocumentId: () => state.editor, currentFocusBlockId: () => null,
    currentChatId: () => state.chat, currentConnection: () => state.connection,
    isBusy: () => state.busy, hasPendingWrite: () => state.pending,
    openDocument: async (id: string): Promise<unknown> => { state.editor = id; opened.push(id); await controller.refreshFromEditor(); return undefined; },
    onWorkChanged: async (id: string | null) => { changed.push(id); state.chat = id === A ? 'chat-A' : 'chat-B'; },
    onLinkCurrentChat: async () => assert.fail('opening an existing task must never link a chat'), status: () => {} };
  const controller = new WorkController(options);
  await controller.enterWork(B); await controller.flushResume();
  opened.length = 0; changed.length = 0;
  const enter = () => controller.enterTaskDocument(A, task.id, DOC, () => state.current);
  const read = () => controller.assertTaskDocument(A, task.id, DOC, () => state.current);
  return { controller, store, data, state, options, host, service, reader, opened, changed, enter, read };
}

async function loadingNativeEditor() {
  const f = await fixture(), checking = gate();
  const dom = new JSDOM('<main data-type="wnd" class="layout__wnd--active"><ul class="layout-tab-bar"><li class="item--focus" data-id="new-tab"></li><li data-id="other-tab"></li></ul><div class="layout-tab-container"><div class="protyle" data-id="new-tab"></div></div></main>');
  const doc = dom.window.document;
  const tab = { id: 'new-tab', headElement: doc.querySelector<HTMLElement>('li')!, panelElement: doc.querySelector<HTMLElement>('.protyle')!,
    model: { editor: { protyle: { block: { rootID: '' } } } } };
  let dispatched = false;
  f.options.openDocument = async id => { f.opened.push(id); dispatched = true; f.state.editor = ''; return tab; };
  f.options.currentDocumentId = () => { if (dispatched) checking.release(); return f.state.editor; };
  const ready = () => { tab.model.editor.protyle.block.rootID = DOC; f.state.editor = DOC; };
  return { f, tab, doc, checking, ready, close: () => { f.controller.detach(); dom.window.close(); } };
}

test('a native tab can open before its Protyle registers the task document', async () => {
  const h = await loadingNativeEditor(); try {
    const entry = h.f.enter(); void entry.catch(() => {}); await h.checking.promise;
    assert.equal(h.f.controller.currentWorkId, B); assert.deepEqual(h.f.changed, []);
    h.ready(); await entry;
    assert.equal(h.f.controller.currentTask, task.id); assert.deepEqual(h.f.opened, [DOC]); assert.deepEqual(h.f.changed, [A]);
  } finally { h.close(); }
});

test('starting a native document with a hidden previous Protyle in getAllEditor opens the correct task', async () => {
  const h = await loadingNativeEditor(), checked = gate(); try {
    const container = h.tab.panelElement.parentElement!;
    container.insertAdjacentHTML('afterbegin', '<div class="fn__none" data-id="old"><div class="protyle protyle--active">旧文档</div></div>');
    const old = container.querySelector<HTMLElement>('.fn__none .protyle')!;
    const editors: EditorLike[] = [{ protyle: { element: old, block: { rootID: B } } }];
    let dispatched = false;
    const open = h.f.options.openDocument;
    h.f.options.openDocument = id => { dispatched = true; return open(id); };
    h.f.options.currentDocumentId = () => {
      if (!dispatched) return B;
      checked.release(); return selectActiveEditor({ document: h.doc, editors })?.protyle?.block?.rootID || '';
    };
    const entry = h.f.enter(); void entry.catch(() => {}); await checked.promise;
    editors.push({ protyle: { element: h.tab.panelElement, block: { rootID: DOC } } }); h.ready();
    await entry;
    assert.deepEqual(h.f.opened, [DOC]); assert.deepEqual(h.f.changed, [A]); assert.equal(h.f.controller.currentTask, task.id);
  } finally { h.close(); }
});

test('a previously ready editor cannot select its Work after the user focuses a different native tab', async () => {
  const h = await loadingNativeEditor(), rechecking = gate(), release = gate(); try {
    const dispatch = h.f.options.openDocument;
    h.f.options.openDocument = async id => {
      const tab = await dispatch(id); h.ready();
      h.f.reader.getTask = async () => { rechecking.release(); await release.promise; return { kind: 'found', value: task }; };
      return tab;
    };
    const result = assert.rejects(h.f.enter(), /变化|导航/); void result.catch(() => {}); await rechecking.promise;
    h.tab.headElement.classList.remove('item--focus'); h.doc.querySelector('li:last-child')!.classList.add('item--focus');
    release.release(); await result; assert.deepEqual(h.f.changed, []); assert.equal(h.f.controller.currentWorkId, B);
  } finally { release.release(); h.close(); }
});

test('two focused split headers without an identifiable active window cannot claim the task route', async () => {
  const h = await loadingNativeEditor(); try {
    const rejected = assert.rejects(h.f.enter(), /变化|导航/); void rejected.catch(() => {}); await h.checking.promise;
    h.doc.querySelector('main')!.classList.remove('layout__wnd--active');
    h.doc.body.insertAdjacentHTML('beforeend', '<aside data-type="wnd"><ul class="layout-tab-bar"><li class="item--focus" data-id="split"></li></ul><div class="layout-tab-container"><div class="protyle" data-id="split"></div></div></aside>');
    h.ready(); await rejected;
    assert.deepEqual(h.f.changed, []); assert.equal(h.f.controller.currentWorkId, B);
  } finally { h.close(); }
});

for (const interruption of ['other tab', 'other document', 'pending write', 'connection']) {
  test('native editor readiness observes ' + interruption + ' before touching Work or chat', async () => {
    const h = await loadingNativeEditor(); try {
      const rejected = assert.rejects(h.f.enter(), /变化|待确认的修改|导航/); await h.checking.promise;
      h.ready();
      if (interruption === 'other tab') { h.tab.headElement.classList.remove('item--focus'); h.doc.querySelector('li:last-child')!.classList.add('item--focus'); }
      if (interruption === 'other document') h.f.state.editor = B;
      if (interruption === 'pending write') h.f.state.pending = true;
      if (interruption === 'connection') h.f.state.connection = 'another';
      await rejected;
      assert.equal(h.f.controller.currentWorkId, B); assert.equal(h.f.controller.currentTask, null); assert.deepEqual(h.f.changed, []);
      assert.equal(await h.f.store.getResume(A), null);
    } finally { h.close(); }
  });
}

test('native editor startup has a bounded wait and retains the original chat when it never becomes ready', async t => {
  const h = await loadingNativeEditor(); try {
    t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
    const result = assert.rejects(h.f.enter(), /就绪|超时/); void result.catch(() => {}); await h.checking.promise;
    await new Promise<void>(resolve => setImmediate(resolve));
    t.mock.timers.tick(10_000); await result;
    assert.equal(h.f.controller.currentWorkId, B); assert.deepEqual(h.f.changed, []); assert.equal(h.f.controller.isTransitioning, false);
  } finally { t.mock.timers.reset(); h.close(); }
});

test('Reader route reads the exact native task and preserves the current Work, editor, navigation and resume', async () => {
  const f = await fixture(); try {
    const version = f.controller.navigationVersion, before = structuredClone(f.data);
    f.state.busy = true;
    assert.deepEqual(await f.read(), task);
    assert.equal(f.controller.navigationVersion, version); assert.equal(f.controller.currentWorkId, B);
    assert.equal(f.controller.currentTask, null); assert.deepEqual(f.opened, []); assert.deepEqual(f.changed, []);
    assert.deepEqual(f.data, before);
  } finally { f.controller.detach(); }
});

test('a completed task can be read on explicit selection without changing its Work, chat or Resume', async () => {
  const f = await fixture(); try {
    const completed = { ...task, completed: true };
    f.reader.getTask = async () => ({ kind: 'found', value: completed });
    const before = structuredClone(f.data), version = f.controller.navigationVersion;
    assert.deepEqual(await f.controller.assertTaskDocument(A, task.id, DOC, () => true, true), completed);
    assert.equal(f.controller.navigationVersion, version); assert.equal(f.controller.currentWorkId, B);
    assert.equal(f.controller.currentTask, null); assert.equal(f.state.chat, 'chat-B');
    assert.deepEqual(f.opened, []); assert.deepEqual(f.changed, []); assert.deepEqual(f.data, before);
    f.options.readTaskLinks = async () => [{ ...link, workId: B }];
    await assert.rejects(f.controller.assertTaskDocument(A, task.id, DOC, () => true, true), /关联/);
  } finally { f.controller.detach(); }
});

test('reviewing a completed task opens its exact document and remembers the Work chat without activating the task', async () => {
  const f = await fixture(); try {
    const completed = Object.freeze({ ...task, completed: true });
    f.reader.getTask = async () => ({ kind: 'found', value: completed });
    await f.controller.enterTaskDocument(A, task.id, DOC, () => true, () => true, true);
    assert.equal(f.controller.currentTask, null);
    assert.deepEqual(f.controller.currentTaskDocument, { workId: A, taskId: task.id, documentId: DOC, completed: true });
    assert.deepEqual(f.opened, [DOC]); assert.deepEqual(f.changed, [A]);
    await f.controller.flushResume();
    const resume = await f.store.getResume(A);
    assert.equal(resume?.documentId, DOC); assert.equal(resume.chatId, 'chat-A'); assert.equal(resume.taskId, null);
    assert.deepEqual(await f.store.listAllTasksReadOnly(), [link]);
    f.state.editor = B; assert.equal(f.controller.currentTaskDocument, null);
  } finally { f.controller.detach(); }
});

test('reviewing history preserves a different current task and clears a formerly current completed task', async () => {
  const f = await fixture(); try {
    await f.enter();
    const other = { ...task, id: 'completed-history', documentId: A, completed: true };
    await f.store.linkTask({ ...link, taskId: other.id });
    let originalCompleted = false;
    f.reader.getTask = async id => ({ kind: 'found', value: id === other.id ? other : { ...task, completed: originalCompleted } });
    await f.controller.enterTaskDocument(A, other.id, A, () => true, () => true, true);
    assert.equal(f.controller.currentTask, task.id); assert.equal(f.controller.currentTaskDocument?.taskId, other.id);
    originalCompleted = true;
    await f.controller.enterTaskDocument(A, task.id, DOC, () => true, () => true, true);
    assert.equal(f.controller.currentTask, null); assert.equal(f.controller.currentTaskDocument?.taskId, task.id);
    await f.controller.flushResume(); assert.equal((await f.store.getResume(A))?.taskId, null);
  } finally { f.controller.detach(); }
});

for (const expectedCompleted of [false, true]) {
  test('native document opening stops when the selected task changes from completed=' + expectedCompleted, async () => {
    const f = await fixture(); try {
      let completed = expectedCompleted;
      f.reader.getTask = async () => ({ kind: 'found', value: { ...task, completed } });
      const open = f.options.openDocument;
      f.options.openDocument = async id => { await open(id); completed = !expectedCompleted; };
      await assert.rejects(f.controller.enterTaskDocument(A, task.id, DOC, () => true, () => true, expectedCompleted), /任务/);
      assert.deepEqual(f.opened, [DOC]); assert.deepEqual(f.changed, []); assert.equal(f.controller.currentWorkId, B);
      assert.equal(f.controller.currentTaskDocument, null); assert.equal(await f.store.getResume(A), null);
    } finally { f.controller.detach(); }
  });
}

test('formal task lookup reads an isolated validated legacy snapshot through the requested storage without migration', async () => {
  const store = new WorkStore({ loadData: () => assert.fail('unexpected SDK cache read'), saveData: () => assert.fail('unexpected SDK save') });
  const legacy = { schema: 1, works: [A], chats: [], tasks: [link], pins: {} };
  const disk = new Map<string, unknown>([['work-formal-v1', legacy]]);
  const strict = { loadData: (key: string) => disk.get(key), saveData: () => assert.fail('inspection must not create or migrate formal records') };
  const snapshot = await store.listAllTasksReadOnly(strict);
  assert.deepEqual(snapshot, [link]); snapshot[0].workId = B; assert.equal(legacy.tasks[0].workId, A);
  disk.set('work-formal-v2', { schema: 2, works: [A, B], chats: [], tasks: [link, { ...link, workId: B }], pins: {} });
  await assert.rejects(store.listAllTasksReadOnly(strict), /正式关系/);
});

for (const invalid of ['unlinked', 'different work', 'foreign connection', 'duplicate owner', 'wrong task', 'completed', 'missing', 'offline', 'changed document', 'deleted document', 'missing Work']) {
  test('strict task entry refuses ' + invalid + ' without changing the current scene', async () => {
    const f = await fixture(); try {
      switch (invalid) {
        case 'unlinked': f.options.readTaskLinks = async () => []; break;
        case 'different work': f.options.readTaskLinks = async () => [{ ...link, workId: B }]; break;
        case 'foreign connection': f.options.readTaskLinks = async () => [{ ...link, connectionId: 'other' }]; break;
        case 'duplicate owner': f.options.readTaskLinks = async () => [link, { ...link, workId: B }]; break;
        case 'wrong task': f.reader.getTask = async () => ({ kind: 'found', value: { ...task, id: 'other' } }); break;
        case 'completed': f.reader.getTask = async () => ({ kind: 'found', value: { ...task, completed: true } }); break;
        case 'missing': f.reader.getTask = async () => ({ kind: 'missing' }); break;
        case 'offline': f.reader.getTask = async () => ({ kind: 'unavailable', reason: 'offline' }); break;
        case 'changed document': f.reader.getTask = async () => ({ kind: 'found', value: { ...task, documentId: B } }); break;
        case 'deleted document': f.host.getDocumentPath = async () => null; break;
        case 'missing Work': f.service.readWork = async () => null; break;
      }
      await assert.rejects(f.enter(), /任务|文档|Work|工作区/);
      assert.deepEqual(f.opened, []); assert.deepEqual(f.changed, []); assert.equal(f.controller.currentWorkId, B);
      assert.equal(f.controller.currentTask, null); assert.equal(await f.store.getResume(A), null);
    } finally { f.controller.detach(); }
  });
}

test('global task entry refuses multiple native owners instead of selecting a Work by storage order', async () => {
  const f = await fixture(); try {
    f.options.readTaskLinks = async () => [link, { ...link, workId: B }];
    await assert.rejects(f.controller.enterTask(task.id), /归属|多个|关系/);
    assert.deepEqual(f.opened, []); assert.deepEqual(f.changed, []); assert.equal(f.controller.currentWorkId, B);
  } finally { f.controller.detach(); }
});

test('native task entry opens the task primary document, anchors its own Work and saves only that Work’s chat', async () => {
  const f = await fixture(); try {
    await f.enter();
    assert.deepEqual(f.opened, [DOC]); assert.deepEqual(f.changed, [A]);
    assert.equal(f.controller.currentWorkId, A); assert.equal(f.controller.currentTask, task.id);
    assert.deepEqual(f.controller.currentTaskDocument, { workId: A, taskId: task.id, documentId: DOC });
    await f.controller.flushResume();
    const saved = await f.store.getResume(A); assert.equal(saved?.documentId, DOC); assert.equal(saved?.taskId, task.id); assert.equal(saved?.chatId, 'chat-A');
    assert.equal((await f.store.getResume(B))?.documentId, B); assert.equal((await f.store.getResume(B))?.chatId, 'chat-B');
    f.state.chat = 'second-chat-A'; await f.enter(); assert.deepEqual(f.changed, [A]); assert.equal(f.state.chat, 'second-chat-A');
    f.state.editor = B; assert.equal(f.controller.currentTaskDocument, null); await f.controller.refreshFromEditor();
    assert.equal(f.controller.currentTaskDocument, null);
  } finally { f.controller.detach(); }
});

for (const invalidation of ['page', 'chat', 'connection', 'pending change', 'generating', 'new navigation']) {
  test('task entry waiting for the native task respects ' + invalidation, async () => {
    const f = await fixture(), began = gate(), finished = gate(); try {
      f.reader.getTask = async () => { began.release(); await finished.promise; return { kind: 'found', value: task }; };
      const result = assert.rejects(f.enter(), /变化|待处理|生成|导航/);
      await began.promise;
      if (invalidation === 'page') f.state.current = false;
      if (invalidation === 'chat') f.state.chat = 'new-chat';
      if (invalidation === 'connection') f.state.connection = 'new-connection';
      if (invalidation === 'pending change') f.state.pending = true;
      if (invalidation === 'generating') f.state.busy = true;
      if (invalidation === 'new navigation') await f.controller.enterWork(B);
      finished.release(); await result;
      assert.ok(!f.opened.includes(DOC)); assert.deepEqual(f.changed, []); assert.equal(f.controller.currentTask, null);
    } finally { finished.release(); f.controller.detach(); }
  });
}

test('task route checks authority again after native opening before choosing a Work or recording the target document', async () => {
  const f = await fixture(); try {
    const open = f.options.openDocument;
    f.options.openDocument = async id => { await open(id); f.options.readTaskLinks = async () => []; };
    await assert.rejects(f.enter(), /关联|归属|Work/); await f.controller.flushResume();
    assert.deepEqual(f.opened, [DOC]); assert.deepEqual(f.changed, []); assert.equal(f.controller.currentWorkId, B);
    assert.equal(f.controller.currentTask, null); assert.equal(f.controller.currentTaskDocument, null);
    assert.equal(await f.store.getResume(A), null); assert.equal((await f.store.getResume(B))?.documentId, B);
  } finally { f.controller.detach(); }
});

for (const afterOpen of [true, false]) {
  test('an expected focus transfer uses the durable native guard, which is ' + afterOpen, async () => {
    const f = await fixture(); try {
      const original = f.options.openDocument;
      f.options.openDocument = async id => { f.state.current = false; await original(id); };
      const entry = f.controller.enterTaskDocument(A, task.id, DOC, () => f.state.current, () => afterOpen);
      if (afterOpen) { await entry; assert.equal(f.controller.currentTask, task.id); assert.deepEqual(f.changed, [A]); }
      else { await assert.rejects(entry, /变化/); assert.equal(f.controller.currentTask, null); assert.deepEqual(f.changed, []); }
    } finally { f.controller.detach(); }
  });
}

test('an unreadable target Work session leaves the original conversation in its own Work', async () => {
  const f = await fixture(); try {
    f.controller.restoreContext({ mode: 'selection', documentIds: [B] });
    f.options.onWorkChanged = async id => { if (id === A) throw new Error('读取 Work 对话失败'); };
    await assert.rejects(f.enter(), /读取 Work 对话失败/);
    assert.equal(f.state.editor, DOC); assert.equal(f.state.chat, 'chat-B'); assert.equal(f.controller.currentWorkId, B);
    assert.equal(f.controller.currentTask, null); assert.equal(f.controller.currentTaskDocument, null);
    assert.deepEqual(f.controller.contextChoice, { mode: 'selection', documentIds: [B] });
    await f.controller.flushResume(); assert.equal(await f.store.getResume(A), null); assert.equal((await f.store.getResume(B))?.documentId, B);
  } finally { f.controller.detach(); }
});

test('a target Work restore that leaves the source Work’s chat selected cannot anchor or save that chat', async () => {
  const f = await fixture(); try {
    f.options.onWorkChanged = async () => {};
    await assert.rejects(f.enter(), /对话|工作区/);
    assert.equal(f.controller.currentWorkId, B); assert.equal(f.state.chat, 'chat-B'); assert.equal(f.controller.currentTask, null);
    await f.controller.flushResume(); assert.equal(await f.store.getResume(A), null);
  } finally { f.controller.detach(); }
});

test('a newer native navigation within the target Work cannot flush the old chat during restoration', async () => {
  const f = await fixture(), began = gate(), finished = gate(); try {
    f.options.onWorkChanged = async () => { began.release(); await finished.promise; f.state.chat = 'chat-A'; };
    const result = assert.rejects(f.enter(), /导航已变化/); await began.promise;
    f.state.editor = A; await f.controller.refreshFromEditor(); f.controller.noteChat(); await f.controller.flushResume();
    assert.equal(await f.store.getResume(A), null);
    finished.release(); await result;
    await f.controller.flushResume(); assert.equal((await f.store.getResume(A))?.documentId, A);
    assert.equal((await f.store.getResume(A))?.chatId, 'chat-A'); assert.equal((await f.store.getResume(A))?.taskId, null);
  } finally { finished.release(); f.controller.detach(); }
});

test('a Work restore in progress cannot record the previous chat against the new document or publish a removed task', async () => {
  const f = await fixture(), began = gate(), finished = gate(); try {
    f.options.onWorkChanged = async () => { began.release(); await finished.promise; f.state.chat = 'chat-A'; };
    const result = assert.rejects(f.enter(), /关联|归属|Work/); await began.promise;
    f.controller.noteChat(); await f.controller.flushResume(); assert.equal(await f.store.getResume(A), null);
    f.options.readTaskLinks = async () => []; finished.release(); await result;
    f.controller.noteChat(); await f.controller.flushResume(); assert.equal(await f.store.getResume(A), null);
    assert.equal(f.controller.currentTask, null); assert.equal(f.controller.currentTaskDocument, null);
  } finally { finished.release(); f.controller.detach(); }
});
