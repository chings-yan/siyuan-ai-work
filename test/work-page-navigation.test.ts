import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkPage, type WorkPageActions } from '../src/work/page.ts';
import { SettingsDialog } from '../src/work/settings-dialog.ts';
import { WorkNativeTab } from '../src/work/native-tab.ts';
import type { CatalogSnapshot, CatalogWork } from '../src/work/catalog.ts';

const A = '20261125120000-aaaaaaa';
const B = '20261125120000-bbbbbbb';
const DOC = '20261125120000-ddddddd';
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));
const task = (id: string, title: string) => ({ id, title, completed: false, documentId: null, projectId: null, createdAt: '' });

const reference = '20261125120000-fffffff';
const outside = '20261125120000-ooooooo';
const nativeLink = (workId: string, taskId: string, documentId: string | null) => ({
  workId, taskId, connectionId: 'siyuan-native-local',
  lookup: { kind: 'found' as const, value: { ...task(taskId, '待办 ' + taskId), documentId } },
});

function work(id: string, title: string): CatalogWork {
  return {
    id, record: { value: { id, title, goal: title + '目标', status: 'active' } }, resume: { value: null },
    documents: { value: [{ id, title: { value: title }, kind: 'root' }] },
    tasks: { value: [] }, chats: { value: [] }, rooms: { value: [] },
  };
}
function fixture(works: CatalogWork[], actions: Partial<WorkPageActions> = {}, hasReadingProgress?: (id: string) => Promise<boolean>, taskDocumentTitle?: (id: string) => Promise<string>, taskReader?: ConstructorParameters<typeof WorkPage>[1]['taskReader'], readSupplementalTaskLinks?: ConstructorParameters<typeof WorkPage>[1]['readSupplementalTaskLinks'], taskIntegration?: boolean) {
  const dom = new JSDOM('<body><section><main></main></section></body>', { pretendToBeVisual: true });
  const root = dom.window.document.querySelector('main')!;
  const snapshot: CatalogSnapshot = { works, continueWorks: [], recentTasks: { kind: 'found', value: [task('recent', '全局最近待办')] } };
  const context = { documentId: DOC, title: '普通文档', focusBlockId: null };
  const page = new WorkPage(root, { context, taskIntegration, catalog: { load: async () => snapshot }, hasReadingProgress, taskDocumentTitle, taskReader, readSupplementalTaskLinks, actions: {
    enter: async () => {}, resume: async () => {}, openDocument: async () => {}, create: async () => {},
    task: async () => {}, linkDocument: async () => {}, openReader: async () => {}, ...actions,
  } });
  const button = (selector: string) => {
    const element = root.querySelector<HTMLButtonElement>(selector);
    assert.ok(element, selector);
    return element;
  };
  const enter = (id: string) => button(`[data-work-card="${id}"] [data-page-action="detail"]`);
  const openMaterials = (id: string) => { enter(id).click(); button('[data-section="documents"]').click(); };
  const reader = () => button('[data-page-action="open-reader"]');
  return { dom, root, page, snapshot, context, button, enter, openMaterials, reader, close() { page.dispose(); dom.window.close(); } };
}

for (const route of [{kind:'home'}, {kind:'list'}, {kind:'list',mode:'enter'}] as const) test(`workspace entry · ${JSON.stringify(route)} opens the same home with one named task entry per workspace`, async () => {
  const a = work(A, '田野访谈'), b = work(B, '学期研究');
  a.tasks.value!.push(nativeLink(A, '采访', A));
  b.tasks.value!.push(nativeLink(B, '整理', B));
  const f = fixture([a, b], { startDocument: async () => {} });
  try {
    await f.page.refresh();
    f.page.show(route);
    assert.equal(f.root.querySelector('[data-work-page="home"] h2')?.textContent, '项目');
    const brand = f.root.querySelector('.sac-home-rail [aria-current="page"] .sac-home-brand');
    assert.equal(brand?.firstChild?.textContent?.trim(), '读 · 行');
    assert.equal(brand?.querySelector('small')?.textContent, '阅读与任务');
    assert.equal(f.root.querySelectorAll('[data-work-search]').length, 1);
    assert.equal(f.root.querySelector('[data-work-status], [data-page-action="list"], [data-page-action="filtered-list"]'), null);
    const cards = [...f.root.querySelectorAll<HTMLElement>('[data-work-card]')];
    assert.equal(cards.length, 2);
    const documentEntry = f.button('[data-page-action="start-document"]');
    assert.ok(cards[1].compareDocumentPosition(documentEntry) & f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
      'the workspace list precedes the ordinary-document shortcut');
    for (const [index, title] of ['田野访谈', '学期研究'].entries()) {
      assert.deepEqual([...cards[index].querySelectorAll<HTMLButtonElement>('button')].map(b => b.dataset.pageAction), ['detail']);
      const entry = cards[index].querySelector('button')!;
      assert.ok(entry.textContent?.includes(title));
      assert.equal(entry.getAttribute('aria-label'),'进入项目 '+title);
      assert.doesNotMatch(entry.textContent!,/进入项目/);
      assert.equal(entry.querySelector('.sac-card-enter')?.getAttribute('aria-hidden'),'true');
    }
    cards[1].querySelector('button')!.click();
    assert.ok(f.root.querySelector('[data-workspace-screen]'));
    assert.equal(f.root.querySelector('h2')?.textContent, '学期研究');
    assert.match(f.root.querySelector('[data-linked-tasks]')?.textContent ?? '', /待办 整理/);
    assert.doesNotMatch(f.root.textContent!, /待办 采访/);
    assert.equal(f.root.querySelector('[data-work-lifecycle], [data-page-action="add-goal"]'), null);
    assert.deepEqual([...f.root.querySelectorAll<HTMLElement>('[data-section]')].map(button => button.dataset.section), ['tasks', 'documents', 'sessions']);
    assert.ok(f.root.querySelector('[data-page-action="work-settings"]'));
  } finally { f.close(); }
});

test('workspace entry · legacy overview links open the task-first workspace and retain access to materials and settings', async () => {
  const row = work(B, '资料核对');
  row.tasks.value!.push(nativeLink(B, '核对', B));
  row.documents.value!.push({ id: DOC, title: { value: '手稿' }, kind: 'child' });
  const f = fixture([row], { addGoal: async () => {} });
  try {
    f.page.show({ kind: 'detail', workId: B, section: 'overview' });
    await f.page.refresh();
    assert.ok(f.root.querySelector('[data-workspace-screen]'));
    const tasks = f.root.querySelector('[data-linked-tasks]');
    assert.ok(tasks);
    assert.equal(f.root.querySelector('[data-section="tasks"]')?.getAttribute('aria-current'), 'page');
    assert.equal(f.root.querySelector('[data-page-action="document"],[data-page-action="enter"]'), null);
    f.button('[data-section="documents"]').click();
    assert.match(f.root.textContent!, /手稿/);
    const settings = f.button('[data-page-action="work-settings"]');
    settings.focus(); settings.click();
    assert.ok(f.root.querySelector('[data-work-lifecycle]'));
    assert.ok(f.root.querySelector('[data-page-action="add-goal"]'));
    f.button('[data-page-action="back"]').click();
    assert.equal(f.root.querySelector('[data-section="documents"]')?.getAttribute('aria-current'), 'page');
    assert.equal(f.dom.window.document.activeElement, f.root.querySelector('[data-page-action="work-settings"]'));
  } finally { f.close(); }
});

test('returning from workspace settings keeps the previous section, card focus and filtered list history', async () => {
  const f = fixture([work(A, '甲'), work(B, '乙')]);
  try {
    await f.page.refresh();
    const search = f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
    search.value = '乙'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
    const entry = f.enter(B); entry.focus(); entry.click();
    f.button('[data-section="sessions"]').click();
    const settings = f.button('[data-page-action="work-settings"]'); settings.focus(); settings.click();
    assert.doesNotMatch(f.root.textContent!,/返回工作区|工作区设置|返回项目|项目设置/);
    f.button('[data-page-action="back"]').click();
    assert.equal(f.root.querySelector('[data-section="sessions"]')?.getAttribute('aria-current'), 'page');
    assert.equal(f.dom.window.document.activeElement, f.root.querySelector('[data-page-action="work-settings"]'));
    f.button('[data-page-action="back"]').click();
    assert.equal(f.root.querySelector<HTMLInputElement>('[data-work-search]')?.value, '乙');
    assert.equal(f.root.querySelectorAll('[data-work-card]').length, 1);
    assert.equal(f.dom.window.document.activeElement, f.enter(B));
  } finally { f.close(); }
});

test('workspace entry · a verified completed task can open its own document both ways with its completion state preserved', async () => {
  const row = work(B, '归档核对'), linked = nativeLink(B, '已归档', DOC);
  linked.lookup.value.completed = true;
  row.tasks.value!.push(linked);
  row.documents.value!.push({ id: DOC, title: { value: '访谈实录' }, kind: 'child' });
  const calls: unknown[][] = [];
  let live: (() => boolean) | undefined;
  const f = fixture([row], {
    openTaskDocument: async (mode, workId, taskId, documentId, current, expectedCompleted?: boolean) => {
      assert.equal(current(), true);
      calls.push([mode, workId, taskId, documentId, expectedCompleted]);
      live = current;
    },
  });
  try {
    f.page.show({ kind: 'detail', workId: B }); await f.page.refresh();
    const taskRow = f.root.querySelector('[data-linked-task-id="已归档"]');
    assert.ok(taskRow);
    assert.match(taskRow.textContent!, /已完成/);
    for (const action of ['task-collab', 'task-read']) {
      const target = taskRow.querySelector<HTMLButtonElement>(`[data-page-action="${action}"]`);
      assert.ok(target, action);
      target.click(); await tick();
    }
    assert.deepEqual(calls, [['collab', B, '已归档', DOC, true], ['read', B, '已归档', DOC, true]]);
    assert.equal(linked.lookup.value.completed, true);
    linked.lookup.value.completed = false;
    assert.equal(live?.(), false, 'a stale completed row cannot open after the task was reopened');
  } finally { f.close(); }
});

test('pending task navigation keeps its own guard live and disables both workspace document buttons through a quick return and redraw', async () => {
  const row = work(B, '访谈工作区');
  row.tasks.value!.push(nativeLink(B, '校对', DOC));
  row.documents.value!.push({ id: DOC, title: { value: '访谈原文' }, kind: 'child' });
  const opened: string[][] = [];
  let release!: () => void, firstCurrent!: () => boolean;
  const navigation = new Promise<void>(resolve => { release = resolve; });
  const f = fixture([row], {
    openTaskDocument: async (mode, workId, taskId, documentId, current) => {
      assert.equal(current(), true);
      opened.push([mode, workId, taskId, documentId]);
      if (mode === 'collab') { firstCurrent = current; await navigation; }
    },
  });
  const control = (action: 'task-collab' | 'task-read') => f.button(`[data-linked-task-id="校对"] [data-page-action="${action}"]`);
  try {
    await f.page.refresh(); f.enter(B).click();
    const first = control('task-collab'); first.focus(); first.click();
    assert.equal(firstCurrent(), true);
    await f.page.refresh();
    assert.equal(firstCurrent(), true, 'the in-flight action retains authority after a redraw of its own workspace');
    f.button('[data-page-action="home"]').click();
    assert.equal(firstCurrent(), false);
    await tick();
    f.enter(B).click();
    for (const redraw of [false, true]) {
      if (redraw) await f.page.refresh();
      for (const action of ['task-collab', 'task-read'] as const) {
        const busy = control(action);
        assert.equal(busy.matches(':disabled'), true, action + ' advertises native disabled state while the first action settles');
        busy.focus(); assert.notEqual(f.dom.window.document.activeElement, busy);
        busy.click();
      }
    }
    assert.deepEqual(opened, [['collab', B, '校对', DOC]]);
    release(); await tick();
    assert.equal(control('task-collab').matches(':disabled'), false);
    const read = control('task-read'); assert.equal(read.matches(':disabled'), false);
    read.focus(); assert.equal(f.dom.window.document.activeElement, read);
    read.click(); await tick();
    assert.deepEqual(opened, [['collab', B, '校对', DOC], ['read', B, '校对', DOC]]);
  } finally { release(); f.close(); }
});

test('从统一工作区进入资料后，可选读或续读各自的资料，保留普通文档与新建入口', async () => {
  const opened: string[] = [];
  const f = fixture([work(A, '甲'), work(B, '乙')], {
    openReader: async (id, current) => { assert.equal(current(), true); opened.push('read:' + id); },
    enter: async id => { opened.push('enter:' + id); },
    create: async (context, mode) => { opened.push(mode + ':' + context?.documentId); },
    startDocument: async context => { opened.push('document:' + context.documentId); },
  }, async id => id === B);
  try {
    await f.page.refresh();
    f.openMaterials(B); await tick();
    assert.match(f.reader().textContent!, /继续上次阅读/);
    f.reader().click(); await tick();
    f.button('[data-page-action="home"]').click();
    assert.equal(f.root.querySelector('h2')?.textContent, '项目');
    f.openMaterials(A); await tick();
    assert.match(f.reader().textContent!, /选择一篇资料/);
    f.reader().click(); await tick();
    f.button('[data-page-action="home"]').click();
    f.button('[data-page-action="create"]').click(); await tick();
    f.button('[data-page-action="start-document"]').click(); await tick();
    assert.deepEqual(opened, ['read:' + B, 'read:' + A, 'blank:' + DOC, 'document:' + DOC]);
  } finally { f.close(); }
});

test('阅读记录读取失败时仍能选读资料；返回列表后的迟到错误保留筛选和焦点', async () => {
  let finish!: () => void;
  let live!: () => boolean;
  const f = fixture([work(A, '甲'), work(B, '乙')], {
    openReader: async (_id, current) => { live = current; await new Promise<void>(resolve => finish = resolve); throw Error('旧工作区的错误'); },
  }, async () => { throw Error('阅读索引暂不可用'); });
  try {
    await f.page.refresh(); f.page.show({ kind: 'list' });
    f.openMaterials(B); await tick();
    assert.match(f.reader().textContent!, /选择一篇资料/);
    f.reader().click(); assert.equal(live(), true);
    f.button('[data-page-action="back"]').click();
    const search = f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
    search.value = '甲'; search.focus(); search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
    assert.equal(live(), false); finish(); await tick();
    assert.equal(f.dom.window.document.activeElement, search);
    assert.deepEqual([...f.root.querySelectorAll('[data-work-card]')].map(element => element.getAttribute('data-work-card')), [A]);
    assert.doesNotMatch(f.root.textContent!, /旧工作区的错误|阅读索引暂不可用/);
  } finally { finish?.(); f.close(); }
});

test('工作区列表不读进度；切换资料时只读选中工作区，迟到的上个工作区结果不改写当前入口', async () => {
  let release!: () => void;
  const reads: string[] = [];
  const f = fixture([work(A, '甲'), work(B, '乙')], {}, async id => {
    reads.push(id);
    if (id === A) { await new Promise<void>(resolve => { release = resolve; }); return true; }
    return false;
  });
  try {
    await f.page.refresh(); await tick(); assert.deepEqual(reads, []);
    f.page.show({kind:'list'}); await tick(); assert.deepEqual(reads, []);
    f.openMaterials(A);
    assert.equal(f.reader().disabled, false);
    assert.deepEqual(reads, [A]);
    f.button('[data-page-action="back"]').click();
    f.openMaterials(B); await tick();
    assert.deepEqual(reads, [A, B]);
    const target = f.reader(); target.focus();
    release(); await tick();
    assert.equal(f.reader(), target);
    assert.equal(f.dom.window.document.activeElement, target);
    assert.equal(target.dataset.workId, B);
    assert.match(target.textContent!, /选择一篇资料/); assert.doesNotMatch(target.textContent!, /继续上次阅读/);
  } finally { release?.(); f.close(); }
});

test('当前工作区设置集中承载所选工作区的目标与状态，文档与会话仍可单独打开', async () => {
  const calls: string[] = [];
  const f = fixture([work(A, '甲'), work(B, '乙')], {
    addGoal: async (id, goal) => { calls.push(id + ':' + goal); },
    setStatus: async (id, next, previous, current) => { assert.ok(current()); calls.push([id, previous, next].join(':')); return false; },
    settings: () => { calls.push('连接设置'); },
  });
  try {
    await f.page.refresh(); f.button(`[data-work-card="${B}"] [data-page-action="detail"]`).click();
    assert.ok(f.root.querySelector('[data-linked-tasks]'));
    assert.equal(f.root.querySelector('[data-work-lifecycle]'), null);
    assert.equal(f.root.querySelector('[data-page-action="add-goal"]'), null);
    f.button('[data-section="documents"]').click();
    assert.ok(f.root.querySelector('[data-page-action="document"]'));
    const settings = f.button('[data-page-action="work-settings"]');
    assert.equal(settings.textContent,'目标与计划');assert.ok(settings.closest('.sac-page-tabs')); settings.focus(); settings.click();
    assert.ok(f.root.querySelector('[data-work-lifecycle]'));
    f.button('[data-page-action="add-goal"]').click(); await tick();
    f.button('[data-next-status="completed"]').click(); await tick();
    assert.deepEqual(calls, [B + ':乙目标', B + ':active:completed']);
    f.button('[data-page-action="back"]').click();
    assert.equal(f.dom.window.document.activeElement, f.root.querySelector('[data-page-action="work-settings"]'));
    f.button('[data-section="sessions"]').click();
    assert.ok(f.root.querySelector('[data-session-kind="hermes"]')); assert.equal(f.root.querySelector('[data-session-kind="ekko"]'),null);
  } finally { f.close(); }
});

test('工作区待办只列出正式关联，选择关联已有待办后再更新列表', async () => {
  const a = work(A, '甲'), b = work(B, '乙');
  const link = (id: string, key: string, name: string) => ({ workId: id, taskId: key, connectionId: 'siyuan-native-local', lookup: { kind: 'found' as const, value: task(key, name) } });
  a.tasks.value!.push(link(A, 'one', '甲的待办'));
  const linked: string[] = [];
  const f = fixture([a, b], { linkTask: async (id, current) => {
    assert.equal(current?.(), true); linked.push(id); b.tasks.value!.push(link(id, 'recent', '全局最近待办')); return true;
  } });
  try {
    await f.page.refresh(); f.page.show({ kind: 'detail', workId: B, section: 'tasks' });
    assert.equal(f.root.querySelector('[data-section="tasks"]')?.getAttribute('aria-current'), 'page');
    assert.doesNotMatch(f.root.textContent!, /甲的待办|全局最近待办/); assert.deepEqual(linked, []);
    const attach = f.button('[data-page-action="link-task"]');
    assert.match(attach.textContent!, /关联已有(?:待办|任务)/); attach.click(); await tick();
    assert.deepEqual(linked, [B]);
    assert.match(f.root.querySelector('[data-linked-tasks]')!.textContent!, /全局最近待办/);
    f.page.show({ kind: 'detail', workId: A, section: 'tasks' }); await tick();
    assert.match(f.root.textContent!, /甲的待办/); assert.doesNotMatch(f.root.textContent!, /全局最近待办/);
  } finally { f.close(); }
});

for (const focusEvent of [false, true]) test(`从阅读页签返回（${focusEvent ? '同步收到窗口焦点' : '仅面板可见性变化'}）只重读当前工作区的进度并保留资料入口焦点`, async () => {
  const reads: string[] = [];
  let resumed = false;
  const f = fixture([work(A, '甲'), work(B, '乙')], {}, async id => { reads.push(id); return resumed && id === B; });
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: f.dom.window, document: f.dom.window.document });
  let registration!: { init(this: { element: HTMLElement }): void; };
  const tab = new WorkNativeTab({ name: 'fixture', app: {}, addTab: (value: typeof registration) => { registration = value; } } as any, async () => ({} as any), () => f.page);
  try {
    registration.init.call({ element: f.root }); await tick();
    f.page.show({ kind: 'list' });
    const search = f.root.querySelector<HTMLInputElement>('[data-work-search]')!;
    search.focus(); search.value = '乙'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
    f.openMaterials(B); await tick();
    const original = f.reader(); original.focus(); assert.match(original.textContent!, /选择一篇资料/);
    f.root.parentElement!.hidden = true; await tick(); reads.length = 0; resumed = true;
    f.root.parentElement!.hidden = false;
    if (focusEvent) f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
    await tick();
    assert.deepEqual(reads, [B]);
    assert.equal(f.reader(), original); assert.match(original.textContent!, /继续上次阅读/);
    assert.equal(f.dom.window.document.activeElement, original);
    f.button('[data-page-action="back"]').click();
    assert.equal(f.root.querySelector<HTMLInputElement>('[data-work-search]')!.value, '乙');
    assert.deepEqual([...f.root.querySelectorAll<HTMLElement>('[data-work-card]')].map(card => card.dataset.workCard), [B]);
  } finally { tab.dispose(); f.close(); Object.assign(globalThis, previous); }
});

test('单独打开工作区待办只请求该工作区，列表总览重新载入全部工作区，迟到的详情读取不会覆盖总览', async () => {
  const dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
  const root = dom.window.document.querySelector('main')!;
  const works = [work(A, '甲'), work(B, '乙')];
  const reads: (string | undefined)[] = [];
  const pending: (() => void)[] = [];
  const page = new WorkPage(root, { context: null, actions: {
    enter: async () => {}, resume: async () => {}, openDocument: async () => {}, task: async () => {}, create: async () => {}, linkDocument: async () => {},
  }, catalog: { load: async (id?: string) => {
    reads.push(id);
    if (id === A) await new Promise<void>(resolve => pending.push(resolve));
    return { works: id ? works.filter(row => row.id === id) : works, continueWorks: [], recentTasks: { kind: 'found', value: [] } };
  } } });
  try {
    page.show({ kind: 'detail', workId: B, section: 'tasks' }); await page.refresh();
    assert.deepEqual(reads, [B]);
    assert.equal(root.querySelector('h2')?.textContent, '乙');
    page.show({ kind: 'detail', workId: A, section: 'tasks' });
    assert.deepEqual(reads, [B, A]);
    page.show({ kind: 'list' }); await tick();
    assert.deepEqual(reads, [B, A, undefined]);
    pending.splice(0).forEach(resolve => resolve()); await tick();
    assert.equal(root.querySelectorAll('[data-work-card]').length, 2);
    assert.equal(root.querySelector('[data-work-page=home] h2')?.textContent, '项目');
  } finally { pending.splice(0).forEach(resolve => resolve()); page.dispose(); dom.window.close(); }
});

test('从全部工作区进入某个待办列表后，任务更新只读回该工作区的关联', async () => {
  const dom = new JSDOM('<main></main>', { pretendToBeVisual: true });
  const root = dom.window.document.querySelector('main')!;
  const works = [work(A, '甲'), work(B, '乙')];
  for (const row of works) row.tasks.value!.push({
    workId: row.id, taskId: row.id + '-task', connectionId: 'siyuan-native-local',
    lookup: { kind: 'found', value: task(row.id + '-task', row.id) },
  });
  const reads: string[] = [];
  const page = new WorkPage(root, { context: null, actions: {
    enter: async () => {}, resume: async () => {}, openDocument: async () => {}, task: async () => {}, create: async () => {}, linkDocument: async () => {},
  }, catalog: { load: async () => ({ works, continueWorks: [], recentTasks: { kind: 'found', value: [] } }) }, taskReader: {
    getTask: async id => { reads.push(id); return { kind: 'found', value: task(id, '保存后的标题') }; },
    search: async () => { assert.fail('项目列表不能触发全局搜索'); },
    listRecent: async () => { assert.fail('项目列表不能触发全局最近任务查询'); },
  } });
  try {
    await page.refresh(); page.show({ kind: 'detail', workId: B, section: 'tasks' }); await page.refreshTasks();
    assert.deepEqual(reads, [B + '-task']);
    assert.match(root.querySelector('[data-linked-tasks]')!.textContent!, /保存后的标题/);
  } finally { page.dispose(); dom.window.close(); }
});

test('状态已写入且正在回读时，启用的全局连接设置按钮仍可打开', async () => {
  const dom = new JSDOM('<main></main>'), root = dom.window.document.querySelector('main')!;
  const row = work(A, '甲');
  const dialog = new SettingsDialog(dom.window.document, { bridgeUrl: () => '', bridgeStatus: () => '', save: async () => {} });
  let written = false, release: (() => void) | undefined;
  const page = new WorkPage(root, { context: null, actions: {
    enter: async () => {}, resume: async () => {}, openDocument: async () => {}, task: async () => {}, create: async () => {}, linkDocument: async () => {},
    settings: () => dialog.open(root, 'hermes'), setStatus: async () => { written = true; return true; },
  }, catalog: { load: async () => {
    if (written) await new Promise<void>(resolve => { release = resolve; });
    return { works: [row], continueWorks: [], recentTasks: { kind: 'found', value: [] } };
  } } });
  try {
    page.show({ kind: 'detail', workId: A, section: 'settings' }); await page.refresh();
    root.querySelector<HTMLButtonElement>('[data-next-status="completed"]')!.click(); await tick(); assert.ok(release);
    const settings = root.querySelector<HTMLButtonElement>('[data-page-action="settings"]')!;
    assert.equal(settings.disabled, false); settings.click();
    const overlay = dom.window.document.querySelector('.sac-settings-dialog[role="dialog"]'); assert.ok(overlay);
    assert.equal(overlay.querySelector('[data-settings-action="hermes"]')?.getAttribute('aria-current'), 'page');
    release(); await tick(); assert.ok(overlay.isConnected);
  } finally { release?.(); dialog.dispose(); page.dispose(); dom.window.close(); }
});

for (const hasRoot of [true, false]) test(`进入项目留在任务页，资料页直接打开主文档和恢复协作（${hasRoot?'主文档行':'备用入口'}）`, async () => {
  const row = work(A, '示例项目'), opened: string[] = [];
  if (!hasRoot) row.documents.value = [];
  row.documents.value!.push({id:DOC,title:{value:'手稿'},kind:'child'});
  row.tasks.value!.push(nativeLink(A, 't1', DOC));
  row.resume.value = { workId: A, documentId: DOC, focusBlockId: null, chatId: null, taskId: null, updatedAt: '2026-11-25' };
  const f = fixture([row], {
    enter: async id => { opened.push('root:' + id); },
    openDocument: async (id,doc) => { opened.push('document:' + id + '/' + doc); },
    resume: async id => { opened.push('resume:' + id); },
  });
  try {
    await f.page.refresh();
    f.enter(A).click();
    assert.equal(f.root.querySelector('[data-section="tasks"]')?.getAttribute('aria-current'), 'page');
    assert.match(f.root.querySelector('[data-linked-tasks]')?.textContent ?? '', /待办 t1/);
    assert.deepEqual(opened, []);
    const rootDoc = `[data-page-action="document"][data-document-id="${A}"]`;
    const fallback = '[data-page-action="enter"]', resume = '[data-page-action="resume"]';
    const actions = [rootDoc, fallback, resume, '.sac-work-more'].join(',');
    assert.equal(f.root.querySelector(actions), null);
    f.button('[data-section="documents"]').click();
    assert.equal(f.root.querySelectorAll(rootDoc + ',' + fallback).length, 1);
    assert.equal(f.root.querySelectorAll(resume).length, 1);
    const native = f.button(hasRoot ? '[data-work-materials] ' + rootDoc : fallback);
    assert.match((native.closest('[data-material-id]') ?? native).textContent ?? '', /主文档/);
    assert.match(f.button(resume).textContent ?? '', /继续上次协作/);
    assert.equal(native.closest('details'), null);
    assert.equal(f.button(resume).closest('details'), null);
    assert.deepEqual(opened, []);
    native.click(); await tick(); f.button(resume).click(); await tick();
    assert.deepEqual(opened, [hasRoot ? 'document:' + A + '/' + A : 'root:' + A, 'resume:' + A]);
    f.button('[data-section="sessions"]').click();
    assert.equal(f.root.querySelector(actions), null);
  } finally { f.close(); }
});

test('正式关联待办可在主页和工作区选择同一原文的文档协作与 Reader，未关联的全局任务沿用原生打开', async () => {
  const a = work(A, '甲'), b = work(B, '乙'), calls: string[][] = [];
  b.documents.value!.push({ id: DOC, title: { value: '访谈手册' }, kind: 'external' });
  // 另一工作区即使有同名资料，也不拥有这个待办。
  a.documents.value!.push({ id: DOC, title: { value: '访谈手册' }, kind: 'child' });
  const link = nativeLink(B, '访谈', DOC);
  b.tasks.value!.push(link);
  const f = fixture([a, b], {
    task: async id => { calls.push(['native', id]); },
    openTaskDocument: async (mode, id, taskId, docId, current) => {
      assert.equal(current(), true); calls.push([mode, id, taskId, docId]);
    },
  });
  try {
    f.snapshot.recentTasks = { kind: 'found', value: [link.lookup.value, { ...task('独立', '独立任务'), documentId: DOC }] };
    await f.page.refresh();
    const home = f.root.querySelector('[data-page-task-results]')!;
    assert.match(home.querySelector('article')!.textContent!, /项目 · 乙/);
    assert.match(home.textContent!, /关联文档.*访谈手册/s);
    const collab = f.button('[data-page-task-results] [data-page-action="task-collab"]');
    assert.equal(collab.querySelector('strong')?.textContent,'文档协作');
    assert.match(collab.title,/编辑原文.*工作对话/);
    collab.click(); await tick();
    f.button('[data-page-task-results] [data-task-id="独立"][data-page-action="task"]').click(); await tick();
    assert.equal(home.querySelector('[data-task-id="独立"][data-page-action="task-read"]'), null);
    f.page.show({ kind: 'detail', workId: B, section: 'tasks' });
    const read = f.button('[data-linked-task-id="访谈"] [data-page-action="task-read"]');
    assert.match(read.textContent!, /阅读与笔记.*共享笔记.*阅读问答/s);
    const primary=read.closest('.sac-task-document');
    assert.ok(primary);assert.ok(primary.querySelector('[data-relation="primary"][data-document-id="'+DOC+'"]'));
    assert.ok(primary.querySelector('[data-page-action="task-collab"]'));
    read.click(); await tick();
    assert.deepEqual(calls, [['collab', B, '访谈', DOC], ['native', '独立'], ['read', B, '访谈', DOC]]);
  } finally { f.close(); }
});

test('任务文档、归属或 Reader 范围无法核对时不推断来源，范围外的可读原文仅提供协作', async () => {
  const a = work(A, '甲'), b = work(B, '乙');
  a.documents.value!.push({ id: DOC, title: { value: '资料甲' }, kind: 'child', readerEligible: false });
  const completed = nativeLink(A, 'done', DOC); completed.lookup.value.completed = true;
  const wrong = nativeLink(A, 'wrong', DOC); wrong.connectionId = 'other';
  a.tasks.value!.push(
    nativeLink(A, 'missing-doc', null), nativeLink(A, 'outside', outside),
    nativeLink(A, 'no-title', reference), nativeLink(A, 'ineligible', DOC), nativeLink(A, 'ambiguous', DOC),
    completed, wrong, { workId: A, taskId: 'gone', connectionId: 'siyuan-native-local', lookup: { kind: 'missing' } },
  );
  b.tasks.value!.push(nativeLink(B, 'ambiguous', DOC));
  const native: string[] = [];
  const f = fixture([a, b], { task: async id => { native.push(id); }, openTaskDocument: async () => {} }, undefined, async id =>
    id === outside ? '独立原文' : id === DOC ? '资料甲' : '');
  try {
    f.snapshot.recentTasks = { kind: 'found', value: [nativeLink(A, 'ambiguous', DOC).lookup.value] };
    await f.page.refresh();
    const recent = f.root.querySelector('[data-page-task-results]')!;
    assert.equal(recent.querySelector('[data-page-action="task-collab"],[data-page-action="task-read"]'), null);
    f.button('[data-page-task-results] [data-page-action="task"]').click(); await tick();
    assert.deepEqual(native, ['ambiguous']);
    f.page.show({ kind: 'detail', workId: A, section: 'tasks' });
    const rows = f.root.querySelector('[data-linked-tasks]')!;
    assert.deepEqual([...rows.querySelectorAll<HTMLElement>('[data-page-action="task-collab"]')].map(el => el.dataset.taskId), ['outside', 'ineligible', 'done']);
    assert.equal(rows.querySelector('[data-page-action="task-read"],[data-page-action="task"]'), null);
    const external = rows.querySelector('[data-linked-task-id="outside"]')!;
    assert.match(external.textContent!, /独立原文/);
    assert.match(external.textContent!, /Reader.*本项目.*资料/);
    assert.equal(external.querySelector<HTMLElement>('[data-page-action="task-collab"]')?.dataset.documentId, outside);
    const missing = rows.querySelector('[data-linked-task-id="missing-doc"]')!;
    assert.match(missing.textContent!, /没有关联文档/);
    assert.equal(missing.querySelector('[data-page-action="task-collab"],[data-page-action="task-read"]'), null);
  } finally { f.close(); }
});

test('即使支持精确打开，未安装 Reader 时只提供文档协作', async () => {
  const row = work(A, '甲'); row.tasks.value!.push(nativeLink(A, 'one', A));
  const f = fixture([row], { openReader: undefined, openMaterial: async () => {}, openTaskDocument: async () => {} });
  try {
    await f.page.refresh(); f.page.show({ kind: 'detail', workId: A });
    assert.ok(f.root.querySelector('[data-page-action="task-collab"]'));
    assert.equal(f.root.querySelector('[data-page-action="task-read"]'), null);
    f.button('[data-section="documents"]').click();
    assert.equal(f.root.querySelector('[data-page-action="read-material"],[data-page-action="open-reader"]'), null);
    assert.ok(f.root.querySelector('[data-page-action="document"]'));
  } finally { f.close(); }
});

test('工作区资料先列本地原文再列引用，指定资料只传所点文档，旧页面操作失效', async () => {
  const row = work(A, '甲');
  row.documents.value!.unshift({ id: reference, title: { value: '引用文章' }, kind: 'external' });
  row.documents.value!.push({ id: DOC, title: { value: '子文档' }, kind: 'child' });
  const calls: string[][] = []; let live!: () => boolean;
  const f = fixture([row], { openMaterial: async (workId, docId, current) => { live = current; calls.push([workId, docId]); } });
  try {
    await f.page.refresh(); f.page.show({ kind: 'detail', workId: A, section: 'documents' });
    const controls = [...f.root.querySelectorAll<HTMLButtonElement>('[data-page-action="read-material"]')];
    assert.deepEqual(controls.map(button => button.dataset.documentId), [A, DOC, reference]);
    assert.deepEqual([...f.root.querySelectorAll('section[aria-label]')].map(s => s.getAttribute('aria-label')), ['本项目的资料', '已引用的资料']);
    controls[2].click(); await tick(); assert.deepEqual(calls, [[A, reference]]);
    assert.equal(live(), true);
    f.page.show({ kind: 'detail', workId: A, section: 'sessions' }); assert.equal(live(), false);
  } finally { f.close(); }
});

test('返回工作区任务时定位原任务，可从其他分类恢复，另一个任务不会代替已解除的关联', async () => {
  const row = work(B, '乙'); row.tasks.value!.push(nativeLink(B, 'first', B), nativeLink(B, 'other', B));
  const f = fixture([row], { openTaskDocument: async () => {} });
  try {
    await f.page.refresh(); f.page.show({ kind: 'detail', workId: B, section: 'settings' });
    f.page.show({ kind: 'detail', workId: B, section: 'tasks', taskId: 'other' });
    const marked = () => f.root.querySelector('[data-linked-task-id="other"][aria-current="true"]');
    assert.ok(marked()); assert.equal(f.dom.window.document.activeElement, marked());
    await f.page.refresh(); assert.equal(f.dom.window.document.activeElement, marked());
    f.button('[data-section="sessions"]').click();
    f.button('[data-section="tasks"]').click();
    assert.equal(f.root.querySelector('[data-linked-task-id][aria-current]'), null);
    row.tasks.value!.pop(); await f.page.refresh();
    f.page.show({ kind: 'detail', workId: B, section: 'tasks', taskId: 'other' });
    assert.equal(f.dom.window.document.activeElement, f.root.querySelector('[data-linked-tasks]'));
    assert.match(f.root.querySelector('[data-linked-tasks]')!.textContent!, /这项任务已与当前项目解除关联。/);
  } finally { f.close(); }
});

test('待办文档的在途打开会随解除关联或更换文档失效', async () => {
  const row = work(B, '乙'), link = nativeLink(B, 'one', B); row.tasks.value!.push(link);
  let live!: () => boolean;
  const f = fixture([row], { openTaskDocument: async (_mode, _workId, _taskId, _documentId, current) => { live = current; } });
  try {
    await f.page.refresh(); f.page.show({ kind: 'detail', workId: B, section: 'tasks' });
    f.button('[data-page-action="task-collab"]').click(); await tick(); assert.equal(live(), true);
    link.lookup.value.documentId = DOC; assert.equal(live(), false);
    link.lookup.value.documentId = B;
    row.tasks.value!.length = 0; assert.equal(live(), false);
  } finally { f.close(); }
});

test('从 Reader 返回隐藏的工作区页签，结束载入并重新可见后定位目标任务', async () => {
  const row = work(B, '乙');
  row.tasks.value!.push(nativeLink(B, 'first', B), nativeLink(B, 'return-here', B));
  const f = fixture([row]);
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: f.dom.window, document: f.dom.window.document });
  let registration!: { init(this: { element: HTMLElement }): void };
  const tab = new WorkNativeTab({ name: 'fixture', app: {}, addTab: (value: typeof registration) => { registration = value; } } as any,
    async () => ({} as any), () => f.page);
  try {
    registration.init.call({ element: f.root }); await tick();
    f.page.show({ kind: 'detail', workId: B, section: 'sessions' });
    const host = f.root.parentElement!; host.hidden = true; await tick();
    await tab.open({ kind: 'detail', workId: B, section: 'tasks', taskId: 'return-here' }, null); await tick();
    assert.notEqual(f.dom.window.document.activeElement?.getAttribute('data-linked-task-id'), 'return-here');
    host.hidden = false; await tick();
    assert.equal(f.dom.window.document.activeElement?.getAttribute('data-linked-task-id'), 'return-here');
    assert.equal(f.dom.window.document.activeElement?.getAttribute('aria-current'), 'true');
  } finally { tab.dispose(); f.close(); Object.assign(globalThis, previous); }
});

test('文档标题先前可读，后续读取为空或失败时移除任务文档按钮', async () => {
  const row = work(A, '甲');
  row.tasks.value!.push(nativeLink(A, 'one', A));
  let name = '原文';
  const f = fixture([row], { openTaskDocument: async () => {} }, undefined, async () => name);
  try {
    f.page.show({ kind: 'detail', workId: A, section: 'tasks' }); await f.page.refresh();
    assert.ok(f.root.querySelector('[data-page-action="task-read"]'));
    name = ''; await f.page.refresh();
    assert.equal(f.root.querySelector('[data-page-action="task-collab"],[data-page-action="task-read"]'), null);
    assert.match(f.root.querySelector('[data-linked-tasks]')!.textContent!, /文档名称暂不可读取/);
  } finally { f.close(); }
});

for (const surface of ['tasks', 'search', 'materials', 'resume-reading'] as const) test(`前台资料读取完成重绘后，${surface} 中已点击的同一入口仍完成导航`, async () => {
  const row = work(A, '甲'), link = nativeLink(A, '复核', DOC);
  row.tasks.value!.push(link);
  row.documents.value!.push({ id: DOC, kind: 'child', title: { value: '原始手稿' } });
  let delayedTitle = false, titleStarted!: () => void, finishTitle!: () => void;
  const readingTitle = new Promise<void>(resolve => { titleStarted = resolve; });
  const titleRelease = new Promise<void>(resolve => { finishTitle = resolve; });
  let finishNavigation!: () => void;
  const navigationRelease = new Promise<void>(resolve => { finishNavigation = resolve; });
  const opened: string[][] = [];
  const navigate = async (identity: string[], current: () => boolean) => {
    assert.equal(current(), true); await navigationRelease;
    if (current()) opened.push(identity);
  };
  let searchStarted!: () => void;
  const searching = new Promise<void>(resolve => { searchStarted = resolve; });
  const f = fixture([row], {
    openTaskDocument: (mode, w, t, d, current) => navigate([mode, w, t, d], current),
    openMaterial: (w, d, current) => navigate([w, d], current),
    openReader: (w, current) => navigate([w], current),
  }, undefined, async () => {
    if (delayedTitle) { titleStarted(); await titleRelease; }
    return '原始手稿';
  }, { search: async () => { searchStarted(); return {kind: 'found', value: [link.lookup.value]}; } });
  try {
    if (surface !== 'search') f.page.show({ kind: 'detail', workId: A, section: surface === 'tasks' ? 'tasks' : 'documents' });
    await f.page.refresh();
    if (surface === 'search') {
      const search = f.root.querySelector<HTMLInputElement>('[data-page-task-search]')!;
      search.value = '复核'; search.dispatchEvent(new f.dom.window.Event('input', {bubbles:true})); await searching; await tick();
    }
    delayedTitle = true;
    const refresh = f.page.refresh(); await readingTitle;
    const selector = surface === 'tasks' ? '[data-page-action="task-collab"]'
      : surface === 'search' ? '[data-page-task-results] [data-page-action="task-read"]'
      : surface === 'materials' ? `[data-page-action="read-material"][data-document-id="${DOC}"]` : '[data-page-action="open-reader"]';
    const original = f.button(selector); original.click();
    finishTitle(); await refresh;
    assert.equal(original.isConnected, false);
    assert.ok(f.root.querySelector(selector));
    finishNavigation(); await tick();
    assert.deepEqual(opened, [surface === 'tasks' ? ['collab', A, '复核', DOC]
      : surface === 'search' ? ['read', A, '复核', DOC] : surface === 'materials' ? [A, DOC] : [A]]);
  } finally { finishTitle(); finishNavigation(); f.close(); }
});

test('搜索入口重绘仅沿用同一任务，隐藏页面、改动查询或释放页面会停止原导航', async () => {
  const row = work(A, '甲'), link = nativeLink(A, '复核', A);
  row.tasks.value!.push(link);
  let live!: () => boolean;
  let searched!: () => void;
  const searchReady = new Promise<void>(resolve => { searched = resolve; });
  const f = fixture([row], { openTaskDocument: async (_m,_w,_t,_d,current) => { live = current; } }, undefined, undefined, {
    search: async () => { searched(); return { kind: 'found', value: [link.lookup.value] }; },
  });
  try {
    await f.page.refresh();
    const search = f.root.querySelector<HTMLInputElement>('[data-page-task-search]')!;
    search.value = '复核'; search.dispatchEvent(new f.dom.window.Event('input', {bubbles:true})); await searchReady; await tick();
    f.button('[data-page-action="task-read"]').click(); await tick(); assert.equal(live(), true);
    f.root.hidden = true; assert.equal(live(), false); f.root.hidden = false;
    search.value = '另一查询'; search.dispatchEvent(new f.dom.window.Event('input', {bubbles:true}));
    assert.equal(live(), false);
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.ok(f.root.querySelector('[data-page-action="task-read"]'));
    assert.equal(live(), false, '新搜索即使找回同一行，也不能复活之前的导航');
    f.button('[data-page-action="task-read"]').click(); await tick(); assert.equal(live(), true);
    link.lookup.value.completed = true; assert.equal(live(), false); link.lookup.value.completed = false;
    f.page.dispose(); assert.equal(live(), false);
  } finally { f.close(); }
});

test('workspace relations · named links navigate to the exact material and task, and Back restores each source', async () => {
  const a = work(A, '田野整理'), b = work(B, '别组访谈');
  const draft = nativeLink(A, 'draft', DOC), filed = nativeLink(A, 'filed', DOC);
  draft.lookup.value.title = '校对采访提纲';
  filed.lookup.value.title = '归档录音'; filed.lookup.value.completed = true;
  a.tasks.value!.push(draft, filed, nativeLink(A, 'other-material', reference));
  a.documents.value!.push(
    { id: reference, title: {value: '访谈记录'}, kind: 'child' },
    { id: DOC, title: {value: '访谈记录'}, kind: 'external' },
  );
  b.documents.value!.push({ id: DOC, title: {value: '访谈记录'}, kind: 'external' });
  b.tasks.value!.push(nativeLink(B, 'other-work', DOC));
  const original = structuredClone([a, b]), effects: string[] = [];
  const record = (name: string) => async () => { effects.push(name); };
  const f = fixture([a, b], {
    openDocument: record('editor'), openMaterial: record('material reader'), openReader: record('reader'),
    openTaskDocument: record('task document'), task: record('native task'), newChat: record('new chat'),
    openChat: record('open chat'), linkDocument: record('link document'), linkTask: record('link task'),
  });
  const forward = '[data-linked-task-id="draft"] [data-page-action="task-material"]';
  const reverse = `[data-material-id="${DOC}"] [data-page-action="material-task"][data-task-id="filed"]`;
  try {
    await f.page.refresh(); f.enter(A).focus(); f.enter(A).click();
    const source = f.button(forward); assert.match(source.textContent!, /访谈记录/);
    source.focus(); source.click();
    assert.equal(f.button('[data-section="documents"]').getAttribute('aria-current'), 'page');
    const selected = f.root.querySelector<HTMLElement>(`[data-material-id="${DOC}"][aria-current="true"]`);
    assert.ok(selected, 'the explicitly referenced document with the matching ID is selected');
    assert.equal(f.dom.window.document.activeElement, selected);
    const links = [...selected.querySelectorAll<HTMLButtonElement>('[data-page-action="material-task"]')];
    assert.deepEqual(links.map(link => [link.dataset.workId, link.dataset.taskId, link.dataset.documentId]).sort(),
      [[A, 'draft', DOC], [A, 'filed', DOC]]);
    assert.match(links.find(link => link.dataset.taskId === 'draft')!.textContent!, /校对采访提纲/);
    const backToTask = f.button(reverse); assert.match(backToTask.textContent!, /归档录音/);
    backToTask.focus(); backToTask.click();
    assert.equal(f.button('[data-section="tasks"]').getAttribute('aria-current'), 'page');
    const focusedTask = f.root.querySelector<HTMLElement>('[data-linked-task-id="filed"][aria-current="true"]');
    assert.ok(focusedTask); assert.equal(f.dom.window.document.activeElement, focusedTask);
    assert.match(focusedTask.textContent!, /已完成/);
    f.button('[data-page-action="back"]').click();
    assert.equal(f.dom.window.document.activeElement, f.button(reverse));
    f.button('[data-page-action="back"]').click();
    assert.equal(f.dom.window.document.activeElement, f.button(forward));
    f.button('[data-page-action="back"]').click();
    assert.equal(f.dom.window.document.activeElement, f.enter(A));
    await tick(); assert.deepEqual(effects, []); assert.deepEqual([a, b], original);
  } finally { f.close(); }
});

const supplementalLink = (documentId: string, taskId: string) => ({ documentId, taskId, connectionId: 'siyuan-native-local' as const });

test('workspace relations · entering from the refreshed home includes a recovered task’s saved supplement',async()=>{
  const a=work(A,'访谈'), verified=nativeLink(A,'记录',A);
  a.documents.value!.push({id:DOC,title:{value:'附件说明'},kind:'external'});
  a.tasks.value!.push({...verified,lookup:{kind:'unavailable',reason:'未核实'}});
  a.supplementalTaskLinks={value:[]};
  const f=fixture([a],{},undefined,undefined,{getTask:async()=>verified.lookup,search:async()=>assert.fail('无需全局搜索')},
    async()=>[supplementalLink(DOC,'记录')]);
  try{
    await f.page.refresh();await f.page.refreshTasks();f.enter(A).click();
    const supplement=f.root.querySelector<HTMLElement>(`[data-page-action="task-material"][data-document-id="${DOC}"]`);
    assert.ok(supplement?.textContent?.includes('附件说明'));
  }finally{f.close();}
});

test('workspace relations · supplemental browsing preserves primary task opening and deduplicates shared links', async () => {
  const row = work(A, '访谈归档');
  row.documents.value!.push(
    {id: DOC, kind: 'external', title: {value: '补录表'}, readerEligible: false},
    {id: reference, kind: 'child', title: {value: '采访原文'}},
  );
  row.tasks.value!.push(nativeLink(A, '登记', DOC), nativeLink(A, '复核', reference), nativeLink(A, '补录', null));
  row.supplementalTaskLinks = {value: ['登记', '复核', '补录'].map(id => supplementalLink(DOC, id))};
  const opened: string[][] = [];
  const f = fixture([row], {openMaterial: async () => {}, openTaskDocument: async (mode, work, task, doc) => { opened.push([mode, work, task, doc]); }});
  const scoped = (id: string) => `[data-linked-task-id="${id}"]`;
  const material = `[data-material-id="${DOC}"]`;
  const toSupplement = `${scoped('复核')} [data-page-action="task-material"][data-document-id="${DOC}"]`;
  try {
    await f.page.refresh(); f.enter(A).click();
    const forwardLinks = (id: string) => [...f.root.querySelectorAll<HTMLElement>(`${scoped(id)} [data-page-action="task-material"]`)];
    assert.deepEqual(forwardLinks('登记').map(el => el.dataset.documentId), [DOC], 'a primary also saved as supplemental is shown once');
    assert.deepEqual(forwardLinks('补录').map(el => el.dataset.documentId), [DOC], 'supplemental-only task can browse its source');
    assert.equal(f.root.querySelector(`${scoped('补录')} [data-page-action="task-collab"], ${scoped('补录')} [data-page-action="task-read"]`), null);
    assert.deepEqual(forwardLinks('复核').map(el => el.dataset.documentId).sort(), [DOC, reference].sort());
    const primaryRow=f.button(scoped('复核')+' [data-page-action="task-read"]').closest('.sac-task-document');
    assert.ok(primaryRow);assert.ok(primaryRow.contains(f.button(scoped('复核')+' [data-relation="primary"]')));
    assert.equal(primaryRow.contains(f.button(toSupplement)),false,'the two actions belong only to the primary document');
    assert.match(f.button(toSupplement).textContent!, /补录表/);
    assert.match(f.button(`${scoped('复核')} [data-page-action="task-material"][data-document-id="${reference}"]`).textContent!, /采访原文/);
    const labels = f.root.querySelector(scoped('复核'))!.textContent!;
    assert.match(labels, /主文档/); assert.match(labels, /补充资料/);
    for (const action of ['task-collab', 'task-read']) {
      f.button(`${scoped('复核')} [data-page-action="${action}"]`).click(); await tick();
    }
    assert.deepEqual(opened, [['collab', A, '复核', reference], ['read', A, '复核', reference]]);
    f.button(toSupplement).focus(); f.button(toSupplement).click();
    const reverse = [...f.root.querySelectorAll<HTMLButtonElement>(`${material} [data-page-action="material-task"]`)];
    assert.deepEqual(reverse.map(el => el.dataset.taskId).sort(), ['登记', '复核', '补录'].sort());
    assert.match(f.root.querySelector(material)!.textContent!, /主文档/);
    assert.match(f.root.querySelector(material)!.textContent!, /补充资料/);
    assert.equal(f.root.querySelector(`${material} [data-page-action="read-material"]`), null, 'browsing membership leaves Reader eligibility intact');
    f.button('[data-page-action="back"]').click();
    assert.equal(f.dom.window.document.activeElement, f.button(toSupplement));
  } finally { f.close(); }
});

test('workspace relations · only a uniquely verified native task and a titled material in this workspace can link either way', async () => {
  const a = work(A, '甲'), b = work(B, '乙');
  a.documents.value!.push({id: DOC, kind: 'child', title: {value: '原始笔记'}}, {id: reference, kind: 'child', title: {error: '资料标题不可读'}});
  b.documents.value!.push({id: outside, kind: 'child', title: {value: '外部原文'}});
  const valid = nativeLink(A, 'valid', DOC), mismatch = nativeLink(A, 'mismatch', DOC), untitled = nativeLink(A, 'untitled', DOC);
  mismatch.lookup.value.id = 'not-this-task'; untitled.lookup.value.title = ' ';
  a.tasks.value!.push(valid, mismatch, untitled, nativeLink(B, 'wrong-work', DOC), {...nativeLink(A, 'foreign', DOC), connectionId: 'other'},
    nativeLink(A, 'outside', outside), nativeLink(A, 'no-title', reference), nativeLink(A, 'ambiguous', DOC),
    {...nativeLink(A, 'unreadable', DOC), lookup: {kind: 'unavailable', reason: '任务未能核实'}},
    {...nativeLink(A, 'removed', DOC), lookup: {kind: 'missing'}});
  b.tasks.value!.push(nativeLink(B, 'ambiguous', outside), nativeLink(B, 'only-in-b', DOC));
  a.supplementalTaskLinks = {value: ['only-in-b', 'recent', 'foreign', 'wrong-work', 'mismatch', 'unreadable', 'untitled', 'removed', 'ambiguous'].map(id => supplementalLink(DOC, id))};
  const f = fixture([a, b], {openTaskDocument: async () => {}}, undefined, async id => id === outside ? '外部原文' : id === reference ? '另一次读取的标题' : '原始笔记');
  try {
    await f.page.refresh(); f.enter(A).click();
    const forward = [...f.root.querySelectorAll<HTMLElement>('[data-page-action="task-material"]')];
    assert.deepEqual(forward.map(link => [link.dataset.taskId, link.dataset.documentId]), [['valid', DOC]]);
    assert.ok(f.root.querySelector('[data-linked-task-id="outside"] [data-page-action="task-collab"]'), 'a readable document outside these materials keeps its existing collaboration entry');
    f.button('[data-section="documents"]').click();
    const reverse = [...f.root.querySelectorAll<HTMLButtonElement>('[data-page-action="material-task"]')];
    assert.deepEqual(reverse.map(link => [link.dataset.taskId, link.dataset.documentId]), [['valid', DOC]]);
    valid.lookup.value.documentId = outside;
    reverse[0].click();
    assert.equal(f.button('[data-section="documents"]').getAttribute('aria-current'), 'page', 'a live control cannot follow a relation removed since render');
  } finally { f.close(); }
});

test('workspace relations · materials distinguish an empty task list from incomplete primary or supplemental reads', async () => {
  const row = work(A, '整理');
  row.supplementalTaskLinks = {value: []};
  let title = '整理';
  const f = fixture([row], {}, undefined, async () => title);
  const uncertain = /无法|暂不可|失败|不完整|未能|待核对|未核实|未核对|待确认|未知|部分/u;
  const empty = /(?:暂无|尚无|没有|无关联|未关联|0\s*(?:条|项|个)?).{0,10}(?:任务|待办)|(?:任务|待办).{0,10}(?:暂无|尚无|没有|未关联|0)/u;
  const visibleText = () => {
    const visible = f.root.cloneNode(true) as HTMLElement;
    for (const hidden of visible.querySelectorAll('[hidden], [aria-hidden="true"]')) hidden.remove();
    return visible.textContent!;
  };
  try {
    f.page.show({kind: 'detail', workId: A, section: 'documents'}); await f.page.refresh();
    const material = () => f.root.querySelector<HTMLElement>(`[data-material-id="${A}"]`);
    assert.ok(material()); assert.equal(material()!.querySelector('[data-page-action="material-task"]'), null);
    assert.match(material()!.textContent!, empty, 'the material explicitly reports a confirmed empty relationship list');
    assert.doesNotMatch(visibleText(), uncertain, 'a confirmed empty list carries no uncertainty');
    row.tasks = {error: '工作区任务读取失败'}; await f.page.refresh();
    assert.match(visibleText(), uncertain, 'failure to read task links is visible while browsing materials');
    assert.doesNotMatch(material()!.textContent!, empty, 'unreadable links cannot confirm that a material has no related tasks');
    row.tasks = {value: [nativeLink(A, 'verified', A)]};
    row.supplementalTaskLinks = {error: '补充资料关联读取失败'}; await f.page.refresh();
    assert.ok(material()?.querySelector('[data-page-action="material-task"][data-task-id="verified"]'));
    assert.match(visibleText(), uncertain, 'the partial supplemental read is visible alongside verified primary relations');
    row.supplementalTaskLinks = {value: []}; title = ''; await f.page.refresh();
    assert.equal(material()?.querySelector('[data-page-action="material-task"]'), null);
    assert.match(visibleText(), uncertain, 'a failed live title check leaves the known primary relationship unverified');
  } finally { f.close(); }
});

test('workspace relations · task invalidation refreshes primary and supplemental material rows in place with focus intact', async () => {
  const a = work(A, '甲'), b = work(B, '乙');
  a.documents.value!.push({id: DOC, title: {value: '旧资料'}, kind: 'child'}, {id: reference, title: {value: '新资料'}, kind: 'child'});
  const moving = nativeLink(A, 'moving', DOC), steady = nativeLink(A, 'steady', DOC), extra = nativeLink(A, 'extra', null);
  a.tasks.value!.push(moving, steady, extra);
  a.supplementalTaskLinks = {value: [supplementalLink(DOC, 'extra')]};
  b.tasks.value!.push(nativeLink(B, 'out-of-scope', B));
  const reads: string[] = [], supplementalReads: string[][] = [];
  const currentTasks = [steady.lookup.value, extra.lookup.value, {...moving.lookup.value, documentId: reference, title: '校对新资料', completed: true}];
  const f = fixture([a, b], {}, undefined, undefined, {
    getTask: async id => {
      reads.push(id);
      const value = currentTasks.find(task => task.id === id);
      return value ? {kind: 'found', value} : {kind: 'missing'};
    },
    search: async () => assert.fail('材料关系更新不需要全局搜索'),
  }, async ids => { supplementalReads.push([...ids]); return [supplementalLink(reference, 'extra')]; });
  const related = (doc: string) => [...f.root.querySelectorAll<HTMLButtonElement>(`[data-material-id="${doc}"] [data-page-action="material-task"]`)];
  const steadyLink = `[data-material-id="${DOC}"] [data-page-action="material-task"][data-task-id="steady"]`;
  try {
    await f.page.refresh(); f.openMaterials(A);
    assert.deepEqual(related(DOC).map(el => el.dataset.taskId).sort(), ['extra', 'moving', 'steady']);
    f.button(steadyLink).focus();
    const header = f.root.querySelector('header'), scroller = f.root.firstElementChild!; scroller.scrollTop = 83;
    reads.length = 0; supplementalReads.length = 0; await f.page.refreshTasks();
    assert.deepEqual(reads.sort(), ['extra', 'moving', 'steady']);
    assert.equal(supplementalReads.length, 1);
    assert.deepEqual(supplementalReads[0].sort(), [A, DOC, reference].sort());
    assert.equal(f.root.querySelector('header'), header, 'the surrounding page survives the lightweight update');
    assert.equal(scroller.scrollTop, 83);
    assert.equal(f.dom.window.document.activeElement, f.button(steadyLink));
    assert.deepEqual(related(DOC).map(el => el.dataset.taskId), ['steady']);
    assert.deepEqual(related(reference).map(el => el.dataset.taskId).sort(), ['extra', 'moving']);
    const moved = related(reference).find(el => el.dataset.taskId === 'moving')!;
    assert.match(moved.textContent!, /校对新资料/); moved.click();
    const target = f.root.querySelector<HTMLElement>('[data-linked-task-id="moving"][aria-current="true"]');
    assert.ok(target); assert.equal(f.dom.window.document.activeElement, target); assert.match(target.textContent!, /已完成/);
  } finally { f.close(); }
});

for (const from of ['tasks', 'documents'] as const) test(`workspace relations · an in-flight reassignment blocks stale navigation from ${from}`, async () => {
  const row = work(B, '文档核对'), moving = nativeLink(B, 'moving', DOC);
  row.tasks.value!.push(moving); row.documents.value!.push({id: DOC, title: {value: '原资料'}, kind: 'child'});
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  const f = fixture([row], {}, undefined, undefined, {
    getTask: async () => { await hold; return {kind: 'found', value: {...moving.lookup.value, documentId: B}}; },
    search: async () => assert.fail('资料关系更新不需要全局搜索'),
  });
  const action = from === 'tasks' ? 'task-material' : 'material-task';
  const staleEntry = `[data-page-action="${action}"][data-task-id="moving"][data-document-id="${DOC}"]`;
  try {
    f.page.show({kind: 'detail', workId: B, section: from}); await f.page.refresh();
    const stale = f.button(staleEntry), update = f.page.refreshTasks();
    stale.focus(); stale.click(); release(); await update; await tick();
    assert.equal(f.button(`[data-section="${from}"]`).getAttribute('aria-current'), 'page');
    assert.equal(f.root.querySelector(staleEntry), null);
    f.button(`[data-page-action="${action}"][data-task-id="moving"][data-document-id="${B}"]`).click();
    assert.equal(f.root.querySelector('[aria-current="true"]')?.getAttribute(from === 'tasks' ? 'data-material-id' : 'data-linked-task-id'), from === 'tasks' ? B : 'moving');
  } finally { release(); f.close(); }
});

test('with task integration paused, existing task routes open the same Work materials and preserved actions still work', async () => {
  const a = work(A, '部门田野记录'), b = work(B, '另一本手稿');
  a.documents.value!.push({id:DOC,title:{value:'旧手稿'},kind:'child'});
  a.tasks.value!.push(nativeLink(A,'已有待办',DOC));
  a.supplementalTaskLinks = {value:[{taskId:'已有待办', documentId:A, connectionId:'siyuan-native-local'}]};
  const reads:string[] = [], opened:string[] = [];
  const reader = {
    search:async()=>{reads.push('search'); return {kind:'found' as const,value:[]};},
    getTask:async()=>{reads.push('lookup'); return {kind:'missing' as const};},
    listRecent:async()=>{reads.push('recent'); return {kind:'found' as const,value:[]};},
  };
  const f=fixture([a,b],{
    openMaterial:async(w,id,current)=>{if(current())opened.push(w,id);},
    createTask:async()=>assert.fail('created task'),linkTask:async()=>assert.fail('linked task'),
    newChat:async(w)=>{opened.push(w);},
  }, undefined, async id=>{reads.push('title');return id;},reader,async()=>{reads.push('supplemental');return [];},false);
  try {
    await f.page.refresh();
    await f.page.refreshTasks();
    const taskElements = '.sac-home-aside,[data-page-task-results],[data-task-progress],[data-section=tasks],[data-page-task-search],'+
      '[data-material-relations],[data-relations-warning],[data-linked-tasks],[data-page-action*=task]';
    assert.deepEqual(reads,[]);
    assert.equal(f.root.querySelector(taskElements),null);
    f.enter(B).click();
    assert.equal(f.root.querySelector('[data-section][aria-current=page]')?.getAttribute('data-section'),'documents');
    for (const route of [{kind:'detail',workId:A,section:'overview'}, {kind:'detail',workId:A,section:'tasks',taskId:'已有待办'}] as const) {
      f.page.show(route);
      await f.page.refresh();
      assert.equal(f.root.querySelector('[data-workspace-screen]')?.getAttribute('data-workspace-screen'), A);
      assert.equal(f.root.querySelector('[data-section][aria-current=page]')?.getAttribute('data-section'),'documents');
      assert.equal(f.root.querySelector(taskElements),null);
      assert.equal(f.root.querySelector('[data-material-category=note],[data-material-category=map]'),null);
      assert.ok(f.root.querySelector('[data-material-category=document]'));
    }
    f.button('[data-material-id="'+DOC+'"] [data-page-action=read-material]').click();
    await tick();
    f.button('[data-section=sessions]').click();
    f.button('[data-page-action=new-chat]').click();
    await tick();
    assert.deepEqual(opened,[A,DOC,A]);
    assert.deepEqual(reads,[]);
    assert.equal(a.tasks.value![0].taskId,'已有待办');
  } finally { f.close(); }
});

test('workspace opens its own reading model settings directly without leaving the current material list',async()=>{
  const calls:string[]=[];
  const f=fixture([work(A,'田野访谈')],{readingModel:(id,source)=>{assert.ok(source.isConnected);calls.push(id);}});
  try{
    await f.page.refresh();f.openMaterials(A);
    const choice=f.button('[data-page-action="reading-model"]');
    choice.click();assert.deepEqual(calls,[A]);assert.ok(choice.isConnected);
    assert.ok(f.root.querySelector('[data-section="documents"][aria-current="page"]'));
    choice.dataset.workId=B;choice.click();assert.deepEqual(calls,[A]);
  }finally{f.close();}
});

test('计划属于当前工作区，切换分栏不重复入栈，任务新建直达本工作区',async()=>{
  const row=work(A,'项目');row.record.value!.period={end:'2028-03-25'};
  const tasks:string[]=[];
  const f=fixture([row],{addTodo:id=>tasks.push(id),readingModel:()=>{},setStatus:async()=>true});
  try{
    await f.page.refresh();assert.match(f.enter(A).textContent!,/截止.*2028/);
    f.enter(A).click();f.button('[data-page-action=add-todo]').click();assert.deepEqual(tasks,[A]);
    f.button('.sac-page-tabs [data-page-action=work-settings]').click();
    assert.ok(f.root.querySelector('[data-workspace-screen] [data-workspace-settings]'));
    assert.equal(f.root.querySelectorAll('[data-quick-work-status]').length,1);
    assert.equal(f.root.querySelectorAll('[data-page-action=reading-model]').length,1);
    assert.equal(f.root.querySelector('.sac-page-tabs [aria-current=page]')?.textContent,'目标与计划');
    f.button('[data-section=documents]').click();f.button('[data-page-action=back]').click();
    assert.ok(f.enter(A));assert.equal(f.root.querySelector('[data-workspace-screen]'),null);
  }finally{f.close();}
});

test('编辑周期可拒绝倒序，双击只保存一次，移除日期不改状态和目标',async()=>{
  const row=work(A,'项目');row.record.value!.period={start:'2028-03-23'};
  const writes:unknown[]=[];
  const f=fixture([row],{setPeriod:async(id,p,old,current)=>{assert.equal(id,A);assert.ok(current());writes.push([p,old]);}});
  try{
    await f.page.refresh();f.enter(A).click();f.button('[data-page-action=work-settings]').click();
    const open=()=>f.button('[data-page-action=edit-period]').click();
    const save=()=>f.button('[data-page-action=save-period]').click();
    const field=(name:string)=>f.root.querySelector<HTMLInputElement>('dialog [name='+name+']')!;
    open();assert.equal(field('periodStart').value,'2028-03-23');
    field('periodEnd').value='2028-03-22';save();await tick();assert.equal(writes.length,0);assert.ok(f.root.querySelector('dialog [role=alert]')!.textContent);
    field('periodEnd').value='2028-03-29';save();save();await tick();
    assert.deepEqual(writes,[[{start:'2028-03-23',end:'2028-03-29'},{start:'2028-03-23'}]]);
    assert.ok(f.root.querySelector('[data-workspace-settings]')?.textContent?.includes('2028/3/29'));
    assert.equal(f.dom.window.document.activeElement,f.button('[data-page-action=edit-period]'));
    open();field('periodStart').value='';field('periodEnd').value='';save();await tick();
    assert.deepEqual(writes[1],[undefined,{start:'2028-03-23',end:'2028-03-29'}]);
    assert.equal(row.record.value!.period,undefined);assert.equal(row.record.value!.status,'active');assert.equal(row.record.value!.goal,'项目目标');
  }finally{f.close();}
});

test('刷新期间计划按钮与工作状态同步禁用，完成后只为当前工作区打开目标',async()=>{
  const calls:string[][]=[];
  const f=fixture([work(A,'行业研究')],{addGoal:async(...args)=>{calls.push(args);},addTodo:()=>{},setGroup:async()=>{},setPeriod:async()=>{},setStatus:async()=>true});
  try{
    await f.page.refresh();f.enter(A).click();f.button('[data-page-action=work-settings]').click();
    const actions=['edit-period','add-goal','work-group','add-todo','set-status'];
    const disabled=()=>actions.map(action=>f.button('[data-page-action='+action+']').disabled);
    const loading=f.page.refresh();
    assert.ok(disabled().every(Boolean));
    await loading;
    assert.ok(!disabled().some(Boolean));
    f.button('[data-page-action=add-goal]').click();
    assert.deepEqual(calls,[[A,'行业研究目标','行业研究']]);
  }finally{f.close();}
});

test('保存后暂时切走标签页，已确认的日期会更新且不会抢走其他标签页焦点',async()=>{
  let finish!:()=>void;
  const f=fixture([work(A,'阅读')],{setPeriod:()=>new Promise<void>(resolve=>finish=resolve)});
  try{
    await f.page.refresh();f.enter(A).click();f.button('[data-page-action=work-settings]').click();
    f.button('[data-page-action=edit-period]').click();
    f.root.querySelector<HTMLInputElement>('[name=periodEnd]')!.value='2028-04-30';
    f.button('[data-page-action=save-period]').click();
    const other=f.dom.window.document.createElement('button');
    f.dom.window.document.body.append(other);
    f.root.hidden=true;other.focus();finish();await tick();f.root.hidden=false;
    assert.equal(f.dom.window.document.activeElement,other);
    assert.match(f.root.querySelector('[data-workspace-settings]')!.textContent!,/2028\/4\/30/);
    f.button('[data-page-action=edit-period]').click();
    assert.equal(f.root.querySelector<HTMLInputElement>('[name=periodEnd]')!.value,'2028-04-30');
  }finally{f.close();}
});

test('单一资料不重复展示目录和空分类，修复 EPUB 目录与导入并列且仅在资料页可用',async()=>{
  const f=fixture([work(A,'阅读')],{addEpubMaterial:async()=>{}});
  try{
    await f.page.refresh();f.enter(A).click();
    assert.equal(f.root.querySelector('[data-page-action=reimport-epub]'),null);
    f.button('[data-section=documents]').click();
    assert.equal(f.root.querySelector('[data-material-index]'),null);
    assert.equal(f.root.querySelectorAll('[data-material-category]').length,1);
    assert.equal(f.root.querySelectorAll('[data-page-action=reimport-epub]').length,1);
    const repair=f.button('.sac-material-tools [data-page-action=reimport-epub]');
    assert.equal(repair.closest('details'),null);
    assert.match(repair.textContent||'',/修复 EPUB 目录/);
    const picker=f.root.querySelector<HTMLInputElement>('[data-work-epub-file]')!;
    repair.click();assert.equal(picker.dataset.navigationCopy,'true');
    f.button('.sac-material-tools [data-page-action=add-epub]').click();
    assert.equal(picker.dataset.navigationCopy,'false');
  }finally{f.close();}
});

test('从项目标题直接更改计划周期、多个标签和分组，保留当前面板，标签能检索和移除',async()=>{
  const calls:string[]=[];
  const f=fixture([work(A,'招聘配置'),work(B,'读书会')],{
    setPeriod:async(id,next,previous,current)=>{assert.ok(current());calls.push(id+next?.end);},
    setTags:async(id,next,previous,current)=>{assert.ok(current());calls.push(id+next.join('、'));},
    setGroup:async(id,next,previous,current)=>{assert.ok(current());calls.push(id+next);},
  });
  const edit=(action:string)=>f.button('[data-work-meta] [data-page-action='+action+']');
  const input=(selector:string)=>f.root.querySelector<HTMLInputElement>(selector)!;
  try{
    await f.page.refresh();f.enter(A).click();
    const pane=f.root.querySelector('[data-workspace-screen]')!;
    edit('edit-period').click();
    input('[name=periodEnd]').value='2027-01-02';
    f.button('[data-page-action=save-period]').click();await tick();
    assert.equal(f.dom.window.document.activeElement,edit('edit-period'));
    assert.match(edit('edit-period').textContent!,/2027\/1\/2/);
    edit('work-tags').click();
    f.button('[data-project-tag="工作"]').click();
    const field=input('[data-tag-search]');
    field.value='春招';field.dispatchEvent(new f.dom.window.Event('input'));
    field.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Enter'}));
    f.button('dialog [type=submit]').click();await tick();
    assert.match(edit('work-tags').textContent!,/工作.*春招/);
    edit('work-tags').click();f.button('[data-chosen] [data-project-tag="工作"]').click();
    f.button('dialog [type=submit]').click();await tick();
    edit('work-group').click();
    input('[data-work-group-input]').value='人事';
    f.button('dialog [type=submit]').click();await tick();
    assert.equal(edit('work-group').textContent,'人事');
    assert.equal(pane,f.root.querySelector('[data-workspace-screen]'));
    assert.deepEqual(calls,[A+'2027-01-02',A+'工作、春招',A+'春招',A+'人事']);
    f.button('[data-section=documents]').click();edit('work-tags').click();
    f.button('[data-project-tag="生活"]').click();f.button('dialog [data-cancel]').click();
    assert.equal(edit('work-tags').textContent,'春招');
    f.button('[data-page-action=work-settings]').click();
    assert.equal(f.root.querySelectorAll('[data-page-action=work-tags]').length,1);
    assert.match(f.root.querySelector('[data-workspace-settings]')!.textContent!,/春招/);
    f.page.show({kind:'home'});
    const search=input('[data-work-search]');search.value='春招';
    search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
    assert.equal(f.root.querySelectorAll('[data-work-card]').length,1);assert.ok(f.enter(A));
  }finally{f.close();}
});
