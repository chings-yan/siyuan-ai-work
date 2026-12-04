import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import {focusDetail, WorkFocusPanel} from '../src/work/focus-panel.ts';
import type {CatalogSnapshot, CatalogWork} from '../src/work/catalog.ts';
import {WorkFocusTimer, type FocusAction, type FocusPort} from '../src/work/focus-timer.ts';

const A = '20261203090000-alpha01';
const B = '20261203090000-bravo02';
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function workspace(id: string, title: string, status: 'active' | 'completed'): CatalogWork {
  return {
    id, record: {value: {id, title, status, goal: ''}}, resume: {value: null},
    documents: {value: []}, tasks: {value: []}, chats: {value: []}, rooms: {value: []},
  };
}

function mount(t: TestContext, focusTimer: FocusPort) {
  const dom = new JSDOM('<section><div id="tab"></div></section>', {pretendToBeVisual: true});
  const root = dom.window.document.querySelector<HTMLElement>('#tab')!;
  const works = [workspace(A, '课题研究', 'active'), workspace(B, '准备讲稿', 'completed')];
  const snapshot: CatalogSnapshot = {works, continueWorks: [], recentTasks: {kind: 'found', value: []}};
  const noop = async () => {};
  const page = new WorkPage(root, {
    context: null, focusTimer, taskIntegration: false,
    catalog: {load: async id => id ? {...snapshot, works: works.filter(row => row.id === id)} : snapshot},
    actions: {enter: noop, resume: noop, create: noop, linkDocument: noop, openDocument: noop, openReader: noop},
  });
  t.after(() => { page.dispose(); dom.window.close(); });
  const el = <T extends HTMLElement = HTMLElement>(selector: string) => {
    const found = root.querySelector<T>(selector);
    assert.ok(found, selector);
    return found;
  };
  const click = (selector: string) => {
    const button = el<HTMLButtonElement>(selector);
    assert.ok(!button.hidden && !button.disabled, selector);
    button.click();
  };
  const act = async (action: FocusAction) => {
    click('[data-focus-action="' + action + '"]');
    await settle();
  };
  const enter = async (id: string) => {
    click('[data-work-card="' + id + '"] [data-page-action="detail"]');
    await settle();
  };
  const home = async () => { click('[data-page-action="home"]'); await settle(); };
  const clock = () => el('[data-focus-clock]').textContent;
  const total = (id?: string) => el(id ? '[data-focus-work-total="' + id + '"]' : '[data-focus-total]').textContent;
  const actions = () => [...root.querySelectorAll<HTMLButtonElement>('[data-focus-action]')].map(btn => btn.dataset.focusAction).sort();
  return {root, dom, page, el, click, act, enter, home, clock, total, actions};
}

function timerFixture(t: TestContext) {
  t.mock.timers.enable({apis: ['Date', 'setInterval'], now: Date.UTC(2026, 11, 3, 9)});
  const files = new Map<string, unknown>();
  let reads = 0, writes = 0;
  const timer = new WorkFocusTimer({
    pluginName: 'focus-page-test',
    hasWork: async id => id === A || id === B,
    withWriter: async (_name, run) => run(),
    storage: {
      loadData: key => { reads++; return structuredClone(files.get(key)); },
      saveData: (key, value) => { writes++; files.set(key, structuredClone(value)); },
    },
  });
  t.after(() => timer.dispose());
  return {timer, get reads() { return reads; }, get writes() { return writes; }};
}

function field<T extends HTMLElement>(root: HTMLElement, selector: string): T {
  const element = root.querySelector<T>(selector);
  assert.ok(element, `Missing ${selector}`);
  return element;
}

function choose(root: HTMLElement, period: 'focus' | 'rest', value: string): HTMLSelectElement {
  const picker = field<HTMLSelectElement>(root, `[data-focus-duration="${period}"]`);
  picker.value = value;
  picker.dispatchEvent(new root.ownerDocument.defaultView!.Event('change', {bubbles: true}));
  return picker;
}

function editMinutes(root: HTMLElement, period: 'focus' | 'rest', value: string): HTMLInputElement {
  const input = field<HTMLInputElement>(root, `[data-focus-custom="${period}"]`);
  assert.ok(!input.closest('[hidden]') && !input.disabled);
  input.value = value;
  input.dispatchEvent(new root.ownerDocument.defaultView!.Event('input', {bubbles: true}));
  return input;
}

test('工作区选择的专注时长在开始时生效；草稿在重新渲染和其他工作区的计时中保留', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  const picker = f.el<HTMLSelectElement>('[data-focus-duration="focus"]');
  assert.deepEqual([...picker.options].map(option => option.value), ['15', '25', '45', '60', 'custom']);
  assert.equal(picker.value, '25');
  assert.equal(f.root.querySelector('[data-focus-duration="rest"]'), null);
  choose(f.root, 'focus', '45');
  assert.equal(native.writes, 0);
  await f.act('start');
  assert.equal(f.clock(), '45:00');
  assert.equal(f.root.querySelector('[data-focus-duration]'), null);
  await f.home();
  await f.enter(B);
  const fresh = f.el<HTMLSelectElement>('[data-focus-duration="focus"]');
  assert.equal(fresh.value, '25');
  const changes = new f.dom.window.MutationObserver(() => {});
  changes.observe(fresh.closest('[data-focus-choices]')!, {subtree: true, attributes: true, childList: true});
  t.mock.timers.tick(1000);
  assert.deepEqual(changes.takeRecords(), [], '后台倒计时不应重写当前的时长控件');
  changes.disconnect();
  choose(f.root, 'focus', 'custom');
  const input = editMinutes(f.root, 'focus', '37');
  input.focus();
  t.mock.timers.tick(3000);
  assert.equal(f.dom.window.document.activeElement, input);
  assert.equal(input.value, '37');
  assert.equal(f.root.querySelector('[data-page-action="link"]'), null);
  f.page.setContext({documentId: A, title: '课题资料', focusBlockId: null});
  assert.ok(f.root.querySelector('[data-page-action="link"]'), '同一次刷新也应更新计时器旁的资料操作');
  const restored = f.el<HTMLInputElement>('[data-focus-custom="focus"]');
  assert.equal(restored, input, '同一个工作区重新渲染应保留原有输入控件和当前输入选区');
  assert.equal(f.dom.window.document.activeElement, restored);
  assert.equal(restored.value, '37');
  assert.equal(native.writes, 1);
  for (const invalid of ['', '0', '1.5', '181']) {
    editMinutes(f.root, 'focus', invalid);
    await f.act('start');
    assert.equal(native.writes, 1);
    assert.match(f.el('[data-focus-feedback]').textContent!, /1.*180/);
    assert.equal(f.dom.window.document.activeElement, restored);
  }
  editMinutes(f.root, 'focus', '37');
  await f.act('start');
  assert.equal(f.clock(), '37:00');
  t.mock.timers.tick(7000);
  await f.act('pause');
  assert.equal(f.root.querySelector('[data-focus-duration]'), null);
  await f.act('finish');
  assert.equal(f.total(B), '7 秒');
  assert.equal(f.el<HTMLSelectElement>('[data-focus-duration="focus"]').value, 'custom');
  assert.equal(f.el<HTMLInputElement>('[data-focus-custom="focus"]').value, '37');
  await f.home();
  await f.enter(A);
  assert.equal(f.clock(), '44:56');
  await f.act('finish');
  assert.equal(f.el<HTMLSelectElement>('[data-focus-duration="focus"]').value, '45');
});

test('自然结束后可选择本次休息或下一轮专注的时长，各自记住实际开始的分钟数', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  choose(f.root, 'focus', 'custom');
  editMinutes(f.root, 'focus', '1');
  await f.act('start');
  t.mock.timers.tick(60_000);
  assert.deepEqual(f.actions(), ['rest', 'start']);
  assert.equal(f.el<HTMLInputElement>('[data-focus-custom="focus"]').value, '1');
  const rest = f.el<HTMLSelectElement>('[data-focus-duration="rest"]');
  assert.deepEqual([...rest.options].map(option => option.value), ['5', '10', '15', 'custom']);
  assert.equal(rest.value, '5');
  choose(f.root, 'focus', '60');
  choose(f.root, 'rest', 'custom');
  editMinutes(f.root, 'rest', '61');
  await f.act('rest');
  assert.equal(native.writes, 1);
  assert.match(f.el('[data-focus-feedback]').textContent!, /1.*60/);
  editMinutes(f.root, 'rest', '7');
  await f.act('rest');
  assert.equal(f.clock(), '07:00');
  assert.equal(f.root.querySelector('[data-focus-duration]'), null);
  t.mock.timers.tick(70_000);
  await f.act('finish');
  assert.equal(f.total(A), '1 分 0 秒');
  await f.home();
  await f.enter(A);
  assert.equal(f.el<HTMLInputElement>('[data-focus-custom="focus"]').value, '1');
  await f.act('start');
  t.mock.timers.tick(60_000);
  assert.equal(f.el<HTMLInputElement>('[data-focus-custom="rest"]').value, '7');
});

test('上下文计时只接受当前绑定工作区的原生控件，更新多个面板并保留编辑器选区', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  const doc = f.dom.window.document;
  const host = doc.createElement('div');
  const editor = doc.createElement('article');
  editor.contentEditable = 'true';
  editor.textContent = '原文中的这段话';
  doc.body.append(host, editor);
  let bound: string | undefined = A;
  host.innerHTML = focusDetail(A, {compact: true});
  const panel = new WorkFocusPanel(host, native.timer, () => true, () => undefined, () => bound);
  t.after(() => panel.dispose());
  await panel.refresh();
  assert.equal(host.querySelector('[data-focus-work-total]'), null);
  const start = field<HTMLButtonElement>(host, '[data-focus-action="start"]');
  choose(host, 'focus', '15');
  start.click();
  await settle();
  assert.equal(f.clock(), '15:00');
  assert.match(field(host, '[data-focus-phase]').textContent!, /专注中/);
  const selection = doc.getSelection()!;
  selection.setBaseAndExtent(editor.firstChild!, 1, editor.firstChild!, 4);
  t.mock.timers.tick(1000);
  assert.equal(selection.toString(), '文中的');
  const pause = field<HTMLButtonElement>(host, '[data-focus-action="pause"]');
  bound = B;
  pause.click();
  await settle();
  assert.equal(native.writes, 1);
  panel.paint();
  assert.equal(host.querySelector('[data-focus-action]'), null);
  host.innerHTML = focusDetail(B, {compact: true});
  panel.paint();
  assert.equal(field<HTMLSelectElement>(host, '[data-focus-duration="focus"]').value, '25');
  bound = undefined;
  field<HTMLButtonElement>(host, '[data-focus-action="start"]').click();
  await settle();
  assert.equal(native.writes, 1);
  bound = A;
  host.innerHTML = focusDetail(A, {compact: true});
  panel.paint();
  const embedded = doc.createElement('div');
  embedded.dataset.workspaceScreen = A;
  embedded.innerHTML = host.innerHTML;
  host.prepend(embedded);
  field<HTMLButtonElement>(embedded, '[data-focus-action="finish"]').click();
  await settle();
  assert.equal(native.writes, 1);
  f.el('[data-focus-action="finish"]').focus();
  field<HTMLButtonElement>(host.lastElementChild as HTMLElement, '[data-focus-action="pause"]').click();
  await settle();
  assert.equal(doc.activeElement, f.el('[data-focus-action="finish"]'), '另一个面板暂停时保留当前结束按钮的焦点');
  assert.ok(host.lastElementChild!.querySelector('[data-focus-action="resume"]'));
  field<HTMLButtonElement>(host.lastElementChild as HTMLElement, '[data-focus-action="finish"]').click();
  await settle();
  assert.deepEqual(f.actions(), ['start']);
  assert.equal(f.total(A), '1 秒');
});

test('首页读取失败时显示未知累计，可单独重试且保留状态筛选', async t => {
  let error = '原始计时文件不可读取';
  const f = mount(t, {
    read: async () => { throw new Error(error); },
    act: async () => { throw new Error('未读取时不能修改计时记录'); },
    subscribe: () => () => {},
  });
  await f.page.refresh();
  const total = f.el('[data-focus-total]');
  assert.match(total.parentElement!.textContent!, /所有工作区累计专注时长/);
  assert.doesNotMatch(total.textContent!, /0\s*秒/);
  assert.match(f.root.textContent!, /原始计时文件不可读取/);
  f.click('[data-home-status="completed"]');
  const filter = f.el('[data-home-status="completed"]');
  filter.focus();
  error = '第二次读取失败';
  f.click('[data-focus-retry]');
  await settle();
  assert.match(f.root.textContent!, /第二次读取失败/);
  assert.equal(f.el('[data-focus-total]'), total);
  assert.equal(f.dom.window.document.activeElement, filter);
  assert.equal(filter.getAttribute('aria-pressed'), 'true');
  assert.equal(f.root.querySelector('[data-task-progress], [data-page-task-results]'), null);
});

test('工作区计时可开始、暂停、继续和提前结束；倒计时保留 Reader 入口和键盘焦点', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  assert.equal(f.el('[data-focus-work]').dataset.focusWork, A);
  assert.equal(f.clock(), '25:00');
  assert.deepEqual(f.actions(), ['start']);
  const start = f.el('[data-focus-action="start"]');
  start.focus();
  await f.act('start');
  assert.equal(f.dom.window.document.activeElement, f.el('[data-focus-action="pause"]'));
  const reader = f.el('[data-page-action="open-reader"]');
  reader.focus();
  const writes = native.writes;
  t.mock.timers.tick(7000);
  assert.equal(f.clock(), '24:53');
  assert.equal(f.total(A), '7 秒');
  assert.equal(f.dom.window.document.activeElement, reader);
  assert.equal(native.writes, writes);
  await f.act('pause');
  t.mock.timers.tick(20_000);
  assert.equal(f.clock(), '24:53');
  assert.equal(f.total(A), '7 秒');
  assert.deepEqual(f.actions(), ['finish', 'resume']);
  await f.act('resume');
  t.mock.timers.tick(3000);
  await f.act('finish');
  assert.equal(f.clock(), '25:00');
  assert.deepEqual(f.actions(), ['start']);
  assert.equal(f.total(A), '10 秒');
});

test('自然到期后等待选择休息或下一轮；休息可暂停且不增加首页或工作区累计', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  await f.act('start');
  const writes = native.writes;
  t.mock.timers.tick(26 * 60_000);
  assert.equal(f.clock(), '05:00');
  assert.deepEqual(f.actions(), ['rest', 'start']);
  assert.equal(f.total(A), '25 分 0 秒');
  assert.equal(native.writes, writes);
  await f.act('rest');
  t.mock.timers.tick(36_000);
  await f.act('pause');
  assert.equal(f.clock(), '04:24');
  t.mock.timers.tick(3 * 60_000);
  assert.equal(f.clock(), '04:24');
  await f.act('resume');
  t.mock.timers.tick(5 * 60_000);
  assert.deepEqual(f.actions(), ['start']);
  assert.equal(f.clock(), '25:00');
  await f.home();
  assert.equal(f.total(), '25 分 0 秒');
  assert.equal(f.total(A), '25 分 0 秒');
});

test('显式切换计时说明上一工作区已暂停，首页累计跨状态筛选实时更新', async t => {
  const native = timerFixture(t);
  const f = mount(t, native.timer);
  await f.page.refresh();
  await f.enter(A);
  await f.act('start');
  t.mock.timers.tick(12_000);
  await f.home();
  await f.enter(B);
  const start = f.el('[data-focus-action="start"]');
  assert.match(start.textContent!, /暂停/);
  await f.act('start');
  assert.match(f.el('[data-focus-feedback]').textContent!, /已暂停/);
  t.mock.timers.tick(8000);
  await f.home();
  f.click('[data-home-status="completed"]');
  const filter = f.el('[data-home-status="completed"]');
  filter.focus();
  assert.equal(f.root.querySelector('[data-focus-work-total="' + A + '"]'), null);
  assert.equal(f.total(), '20 秒');
  assert.equal(f.total(B), '8 秒');
  const summary = f.el('[data-focus-total]');
  t.mock.timers.tick(2000);
  assert.equal(f.total(), '22 秒');
  assert.equal(f.total(B), '10 秒');
  assert.equal(f.el('[data-focus-total]'), summary);
  assert.equal(f.dom.window.document.activeElement, filter);
  const entry = f.el('[data-work-card="' + B + '"] [data-page-action="detail"]');
  const description = f.dom.window.document.getElementById(entry.getAttribute('aria-describedby') ?? '');
  assert.ok(description?.textContent?.includes('10 秒'), '工作区入口的辅助说明应读出累计时长');
  assert.equal(description?.closest('[aria-live="polite"], [aria-live="assertive"], [role="status"]'), null);
  f.click('[data-home-status="all"]');
  assert.equal(f.total(A), '12 秒');
  await f.enter(A);
  assert.equal(f.clock(), '24:48');
  assert.match(f.el('[data-focus-action="resume"]').textContent!, /暂停/);
  await f.act('resume');
  assert.match(f.el('[data-focus-feedback]').textContent!, /已暂停/);
});

test('错过其他窗口的变更后重读原生状态，过期操作有反馈且不会再次写入', async t => {
  const native = timerFixture(t);
  const timer = native.timer;
  const f = mount(t, {read: () => timer.read(), act: (...args) => timer.act(...args), subscribe: () => () => {}});
  await f.page.refresh();
  await f.enter(A);
  assert.deepEqual(f.actions(), ['start']);
  await timer.act(A, 'start', (await timer.read()).revision);
  await f.act('start');
  assert.deepEqual(f.actions(), ['finish', 'pause']);
  assert.match(f.el('[data-focus-feedback]').textContent!, /变化|重试|核对/);
  assert.equal(native.writes, 1);
  f.root.parentElement!.hidden = true;
  await timer.act(A, 'pause', (await timer.read()).revision);
  f.root.parentElement!.hidden = false;
  f.page.refreshReadingProgress();
  await settle();
  assert.deepEqual(f.actions(), ['finish', 'resume']);
  await timer.act(A, 'resume', (await timer.read()).revision);
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await settle();
  assert.deepEqual(f.actions(), ['finish', 'pause']);
  const reads = native.reads;
  f.page.dispose();
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  t.mock.timers.tick(150_000);
  await settle();
  assert.equal(native.reads, reads);
  assert.equal(f.clock(), '25:00');
  const reopened = mount(t, timer);
  await reopened.page.refresh();
  assert.equal(reopened.total(), '2 分 30 秒');
  await reopened.enter(A);
  assert.equal(reopened.clock(), '22:30');
});

test('切回工作台时丢弃进入后台前尚未完成的旧读取', async t => {
  const {timer} = timerFixture(t);
  let hold = false, captured!: () => void, release!: () => void;
  const capturedRead = new Promise<void>(resolve => { captured = resolve; });
  const heldRead = new Promise<void>(resolve => { release = resolve; });
  const f = mount(t, {
    read: async () => {
      const saved = await timer.read();
      if (hold) { hold = false; captured(); await heldRead; }
      return saved;
    },
    act: (...args) => timer.act(...args),
    subscribe: () => () => {},
  });
  await f.page.refresh();
  await f.enter(A);
  hold = true;
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await capturedRead;
  f.root.parentElement!.hidden = true;
  await timer.act(A, 'start', (await timer.read()).revision);
  f.root.parentElement!.hidden = false;
  f.page.refreshReadingProgress();
  release();
  await settle();
  assert.deepEqual(f.actions(), ['finish', 'pause']);
});

test('其他窗口的通知会更新当前工作区，无法读取时键盘可重试并恢复当前按钮', async t => {
  const {timer} = timerFixture(t);
  let unavailable = false;
  const f = mount(t, {
    read: () => unavailable ? Promise.reject(new Error('文件暂不可读')) : timer.read(),
    act: (...args) => timer.act(...args),
    subscribe: fn => timer.subscribe(fn),
  });
  await f.page.refresh();
  await f.enter(A);
  await timer.act(A, 'start', (await timer.read()).revision);
  await settle();
  const pause = f.el('[data-focus-action="pause"]');
  pause.focus();
  unavailable = true;
  await timer.act(A, 'pause', (await timer.read()).revision);
  await settle();
  assert.deepEqual(f.actions(), []);
  assert.match(f.total(A) ?? '', /暂不可用/);
  const retry = f.el('[data-focus-retry]');
  assert.equal(retry.hidden, false);
  assert.equal(f.dom.window.document.activeElement, retry);
  unavailable = false;
  f.click('[data-focus-retry]');
  await settle();
  assert.equal(retry.hidden, true);
  assert.equal(f.dom.window.document.activeElement, f.el('[data-focus-action="resume"]'));
});
