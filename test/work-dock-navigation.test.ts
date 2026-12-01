import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createChatShell } from '../src/ui.ts';
import { WorkPage } from '../src/work/page.ts';

const A = '20261125123000-aaaaaaa', B = '20261125123000-bbbbbbb';
const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

async function fixture() {
  const api = await import('../src/work/dock-navigation.ts').catch(() => null);
  assert.ok(api?.WorkDockNavigation, 'Dock has an owner for the three destination buttons');
  const dom = new JSDOM('<body><aside data-hermes-plugin="ours"></aside><main data-type="wnd" class="layout__wnd--active"><ul class="layout-tab-bar"></ul><div class="layout-tab-container"></div></main></body>', { pretendToBeVisual: true });
  const doc = dom.window.document, dock = doc.querySelector('aside')!;
  dock.innerHTML = createChatShell();
  const shell = dock.querySelector<HTMLElement>('.hwb-chat')!;
  const panels = new Map<string, HTMLElement>(), heads = new Map<string, HTMLElement>();
  for (const id of ['readerA', 'readerB', 'work', 'ordinary', 'foreign']) {
    const head = doc.createElement('li'), panel = doc.createElement('div');
    head.dataset.id = panel.dataset.id = id; head.dataset.type = 'tab-header';
    if (id !== 'ordinary') panel.dataset.hermesPlugin = id === 'foreign' ? 'another-hermes' : 'ours';
    if (id.startsWith('reader') || id === 'foreign') {
      panel.dataset.readerWorkId = id === 'readerB' ? B : A; panel.classList.add('hermes-reader');
    }
    doc.querySelector('.layout-tab-bar')!.append(head); doc.querySelector('.layout-tab-container')!.append(panel);
    panels.set(id, panel); heads.set(id, head);
  }
  function select(id: string) {
    for (const [key, head] of heads) head.classList.toggle('item--focus', key === id);
    for (const [key, panel] of panels) panel.classList.toggle('fn__none', key !== id);
  }
  let workId: string | null = A;
  select('readerA');
  const nav = new api.WorkDockNavigation(shell, () => workId);
  const current = () => [...shell.querySelectorAll<HTMLElement>('.sac-dock-tabs [aria-current="page"]')].map(el => el.dataset.action);
  return { dom, doc, shell, panels, heads, nav, select, current, setWork(id: string | null) { workId = id; nav.sync(); }, close() { nav.dispose(); dom.window.close(); } };
}

test('工作区导航随实际原生页签和当前工作区更新，同名插件及其他工作区不会借用当前态', async () => {
  const f = await fixture();
  try {
    assert.deepEqual(f.current(), ['work-read']);
    f.select('readerB'); await tick(); assert.deepEqual(f.current(), []);
    f.setWork(B); assert.deepEqual(f.current(), ['work-read']);
    f.setWork(null); assert.deepEqual(f.current(), []);
    f.setWork(A); f.select('foreign'); await tick(); assert.deepEqual(f.current(), []);
    f.select('ordinary'); await tick(); assert.deepEqual(f.current(), []);
    f.select('readerA'); await tick(); assert.deepEqual(f.current(), ['work-read']);
    f.nav.dispose(); f.select('ordinary'); await tick(); assert.deepEqual(f.current(), ['work-read']);
  } finally { f.close(); }
});

test('只有前台工作区的待办详情成为当前待办，原生列表、设置与其他已展开的分页不会抢占', async () => {
  const f = await fixture(), panel = f.panels.get('work')!;
  const page = new WorkPage(panel, { context: null, actions: {
    enter: async () => {}, resume: async () => {}, openDocument: async () => {}, task: async () => {}, create: async () => {}, linkDocument: async () => {},
  }, catalog: { load: async () => ({ works: [{ id: A, record: { value: { id: A, title: '甲', goal: '', status: 'active' } }, documents: { value: [] }, tasks: { value: [] }, rooms: { value: [] }, chats: { value: [] }, resume: { value: null } }], continueWorks: [], recentTasks: { kind: 'found', value: [] } }) } });
  try {
    page.show({ kind: 'detail', workId: A, section: 'tasks' }); await page.refresh(); await tick();
    assert.deepEqual(f.current(), ['work-read']);
    f.select('work'); await tick(); assert.deepEqual(f.current(), ['work-tasks']);
    page.show({ kind: 'detail', workId: A, section: 'settings' }); await tick(); assert.deepEqual(f.current(), []);
    page.show({ kind: 'detail', workId: A, section: 'tasks' }); await tick(); f.setWork(B); assert.deepEqual(f.current(), []);
  } finally { page.dispose(); f.close(); }
});

test('回到原对话、打开工具和原生打开失败都不留下过期当前态，手动重选原页签仍可恢复', async () => {
  const f = await fixture();
  try {
    f.nav.showDock('chat'); assert.deepEqual(f.current(), ['work-chat']);
    f.nav.sync(); assert.deepEqual(f.current(), ['work-chat'], '未完成或失败的打开保留实际对话');
    f.nav.nativeOpened(); assert.deepEqual(f.current(), ['work-read'], '成功复用已打开的原生页签');
    f.nav.showDock('knowledge'); assert.deepEqual(f.current(), []);
    f.heads.get('readerA')!.click(); await tick(); assert.deepEqual(f.current(), ['work-read']);
    f.nav.showDock('chat'); f.shell.dataset.surface = 'ekko'; await tick(); assert.deepEqual(f.current(), []);
    f.shell.dataset.surface = 'chat'; f.nav.showDock('chat'); assert.deepEqual(f.current(), ['work-chat']);
    f.select('ordinary'); await tick(); assert.deepEqual(f.current(), []);
    f.shell.querySelector('textarea')!.focus(); await tick(); assert.deepEqual(f.current(), ['work-chat']);
  } finally { f.close(); }
});

test('旧宿主无活动窗口标记时仅采用唯一的所选分页，双栏各自可见时按实际焦点定位', async () => {
  const f = await fixture();
  try {
    f.doc.querySelector('[data-type="wnd"]')!.classList.remove('layout__wnd--active');
    f.nav.nativeOpened(); assert.deepEqual(f.current(), ['work-read']);
    const split = f.doc.createElement('main'); split.dataset.type = 'wnd';
    split.innerHTML = '<ul class="layout-tab-bar"><li class="item--focus" data-id="other"></li></ul><div class="layout-tab-container"><div data-id="other"><button>普通文档</button></div></div>';
    f.doc.body.append(split); f.nav.nativeOpened(); assert.deepEqual(f.current(), []);
    f.nav.nativeOpened(f.panels.get('readerA')); assert.deepEqual(f.current(), ['work-read']);
    f.nav.nativeOpened(split.querySelector<HTMLElement>('.layout-tab-container > [data-id]')!); assert.deepEqual(f.current(), []);
    f.panels.get('readerA')!.click(); assert.deepEqual(f.current(), ['work-read']);
    split.querySelector('button')!.focus(); assert.deepEqual(f.current(), []);
    split.classList.add('layout__wnd--active'); await tick(); assert.deepEqual(f.current(), []);
  } finally { f.close(); }
});

test('真实桌面布局保留 Dock 活动类且焦点在 body 时，成功打开与手动重选中央页签仍定位到可见 Reader', async () => {
  const f = await fixture();
  try {
    f.doc.querySelector('[data-type="wnd"]')!.classList.remove('layout__wnd--active');
    f.shell.parentElement!.classList.add('dockPanel', 'layout__tab--active');
    f.nav.showDock('chat'); assert.deepEqual(f.current(), ['work-chat']);
    assert.equal(f.doc.activeElement, f.doc.body);
    f.nav.nativeOpened(); assert.deepEqual(f.current(), ['work-read']);
    f.shell.querySelector('textarea')!.focus(); assert.deepEqual(f.current(), ['work-chat']);
    f.heads.get('readerA')!.click(); assert.deepEqual(f.current(), ['work-read']);
    f.select('ordinary'); await tick(); assert.deepEqual(f.current(), []);
    f.panels.get('ordinary')!.click(); assert.deepEqual(f.current(), []);
  } finally { f.close(); }
});
