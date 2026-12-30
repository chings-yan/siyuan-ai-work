import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { JSDOM } from 'jsdom';
import type { ReaderSourceCandidate } from '../src/reader/contracts.ts';
import { readerNotePicker } from '../src/reader/note-picker.ts';

const sourceId = '20261201000000-source1';
const defaultId = '20261201000000-defnote';
const first = { documentId: '20261201000000-first01', title: '摘录', path: '/课程/摘录' };
const second = { documentId: '20261201000000-other02', title: '摘录', path: '/论文/摘录' };
const defaultSelection = { documentId: defaultId, title: '原文 · 阅读笔记', defaultTitle: '原文 · 阅读笔记', linked: false };
type Options = Parameters<typeof readerNotePicker>[0];
type Results = { items: ReaderSourceCandidate[]; hasMore: boolean };
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function mount(t: TestContext, overrides: Partial<Pick<Options, 'selection' | 'search' | 'change' | 'listNotebooks'>> = {}) {
  const dom = new JSDOM('<button id="trigger" data-reader-note-picker>切换笔记</button>', { pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const doc = dom.window.document;
  const changes: (string | null)[] = [];
  const searches: string[] = [];
  let closes = 0;
  const overlay = readerNotePicker({
    document: doc, sourceId, defaultId, selection: defaultSelection,
    search: async query => {
      searches.push(query);
      return { items: [
        { documentId: sourceId, title: '原文', path: '/原文' },
        { documentId: defaultId, title: defaultSelection.title, path: '/原文/默认' },
        first, second,
      ], hasMore: false };
    },
    change: async id => { changes.push(id); },
    close: () => {
      closes++;
      overlay.remove();
      doc.querySelector<HTMLButtonElement>('#trigger')!.focus();
    },
    ...overrides,
  });
  doc.body.append(overlay);
  const search = overlay.querySelector<HTMLInputElement>('[data-reader-note-search]')!;
  const button = (selector: string) => overlay.querySelector<HTMLButtonElement>(selector)!;
  const result = (id: string) => button('[data-reader-note-result="' + id + '"]');
  const confirm = button('[data-reader-note-confirm]');
  const restore = button('[data-reader-note-default]');
  const cancel = button('[data-reader-note-cancel]');
  const key = (key: string, shiftKey = false) => {
    const event = new dom.window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
    doc.activeElement!.dispatchEvent(event);
    return event;
  };
  search.focus();
  return { dom, doc, overlay, search, confirm, restore, cancel, result, key, changes, searches, closes: () => closes };
}

test('the picker shows native paths for identical titles and changes only the confirmed document', async t => {
  const h = mount(t);
  await settle();
  assert.deepEqual(h.searches, ['']);
  assert.equal(h.confirm.disabled, true);
  assert.equal(h.result(sourceId), null);
  assert.equal(h.result(defaultId), null);
  assert.match(h.result(first.documentId).textContent!, /课程\/摘录/);
  assert.match(h.result(second.documentId).textContent!, /论文\/摘录/);
  assert.equal(h.restore.hidden, true);

  h.result(first.documentId).click();
  h.result(second.documentId).click();
  assert.deepEqual(h.changes, []);
  assert.equal(h.result(first.documentId).getAttribute('aria-pressed'), 'false');
  assert.equal(h.result(second.documentId).getAttribute('aria-pressed'), 'true');
  assert.match(h.overlay.querySelector('[data-reader-note-target]')!.textContent!, /论文\/摘录/);
  assert.equal(h.confirm.disabled, false);
  h.confirm.click();
  await settle();
  assert.deepEqual(h.changes, [second.documentId]);
});

test('the toolbar trigger stays unique and the dialog explains the scope before a change', async t => {
  const h = mount(t);
  await settle();
  assert.equal(h.doc.querySelectorAll('[data-reader-note-picker]').length, 1);
  assert.equal(h.doc.querySelector('[data-reader-note-dialog]'), h.overlay);
  h.result(second.documentId).click();
  const scope = h.overlay.querySelector<HTMLElement>('[data-reader-note-scope]')!;
  assert.equal(scope.hidden, false);
  assert.match(scope.textContent!, /各项目.*共用/);
  assert.match(scope.textContent!, /打开或切换.*不发送/);
  assert.match(scope.textContent!, /主动.*原文＋笔记.*正文/);
  assert.deepEqual(h.changes, []);
});

test('the linked note is recognized by ID after a rename and its current title is plain text', async t => {
  const renamed = { ...first, title: '<img src=x> 新标题', path: '/文献/<em>摘录</em>' };
  const h = mount(t, {
    selection: { ...defaultSelection, linked: true, documentId: first.documentId, title: '旧标题' },
    search: async () => ({ items: [renamed], hasMore: false }),
  });
  await settle();
  assert.match(h.overlay.querySelector('[data-reader-note-current]')!.textContent!, /<img src=x> 新标题/);
  assert.equal(h.result(first.documentId).disabled, true);
  assert.equal(h.overlay.querySelector('img, em'), null);
  h.result(first.documentId).click();
  assert.equal(h.confirm.disabled, true);
  assert.deepEqual(h.changes, []);
});

test('a missing link can be restored to its named default with an explicit second action', async t => {
  const h = mount(t, { selection: {
    ...defaultSelection, documentId: first.documentId, title: '我的旧笔记', linked: true, unavailable: '原笔记本已关闭',
  }, search: async () => ({ items: [], hasMore: false }) });
  await settle();
  assert.match(h.overlay.querySelector('[data-reader-note-current]')!.textContent!, /我的旧笔记/);
  assert.match(h.overlay.textContent!, /无法打开|暂不可用/);
  assert.match(h.overlay.querySelector('[data-reader-note-unavailable]')!.textContent!, /原笔记本已关闭/);
  assert.ok(h.overlay.querySelector('[data-reader-note-current]')!.textContent!.includes(first.documentId));
  assert.equal(h.restore.hidden, false);
  h.restore.click();
  assert.deepEqual(h.changes, []);
  assert.match(h.overlay.querySelector('[data-reader-note-target]')!.textContent!, /原文 · 阅读笔记/);
  assert.match(h.confirm.textContent!, /恢复/);
  h.confirm.click();
  await settle();
  assert.deepEqual(h.changes, [null]);
});

test('keyboard navigation stays in the picker and Escape or Cancel discards the staged choice', async t => {
  for (const action of ['Escape', 'Cancel']) {
    const h = mount(t);
    await settle();
    h.result(second.documentId).click();
    h.confirm.focus();
    assert.equal(h.key('Tab').defaultPrevented, true);
    assert.equal(h.doc.activeElement, h.search);
    h.key('Tab', true);
    assert.equal(h.doc.activeElement, h.confirm);
    if (action === 'Escape') assert.equal(h.key('Escape').defaultPrevented, true);
    else h.cancel.click();
    assert.deepEqual(h.changes, []);
    assert.equal(h.closes(), 1);
    assert.equal(h.doc.activeElement?.id, 'trigger');
  }
});

test('typing invalidates old results immediately and late searches cannot restore a stale target', async t => {
  let resolveOld!: (result: Results) => void;
  const h = mount(t, {
    search: async query => query === '旧'
      ? new Promise(resolve => { resolveOld = resolve; })
      : { items: query ? [second] : [first], hasMore: false },
  });
  await settle();
  h.result(first.documentId).click();
  h.search.value = '旧';
  h.search.dispatchEvent(new h.dom.window.Event('input', { bubbles: true }));
  assert.equal(h.confirm.disabled, true);
  assert.equal(h.result(first.documentId), null);
  h.search.form!.dispatchEvent(new h.dom.window.Event('submit', { cancelable: true }));
  h.search.value = '新';
  h.search.dispatchEvent(new h.dom.window.Event('input', { bubbles: true }));
  h.search.form!.dispatchEvent(new h.dom.window.Event('submit', { cancelable: true }));
  await settle();
  resolveOld({ items: [first], hasMore: true });
  await settle();
  assert.equal(h.result(first.documentId), null);
  assert.ok(h.result(second.documentId));
  assert.deepEqual(h.changes, []);
});

test('a pending change accepts one confirmation, keeps focus, and unlocks recovery after an error', async t => {
  const writes: (string | null)[] = [];
  let fail!: (error: Error) => void;
  const h = mount(t, {
    selection: { ...defaultSelection, linked: true, documentId: first.documentId, title: first.title },
    change: async id => {
      writes.push(id);
      if (id) await new Promise<void>((_resolve, reject) => { fail = reject; });
    },
  });
  await settle();
  h.result(second.documentId).click();
  h.confirm.focus();
  h.confirm.click();
  h.confirm.click();
  h.restore.click();
  h.cancel.click();
  assert.equal(h.doc.activeElement, h.overlay.querySelector('[role="dialog"]'));
  assert.equal(h.key('Tab').defaultPrevented, true);
  h.key('Escape');
  assert.equal(h.closes(), 0);
  assert.deepEqual(writes, [second.documentId]);

  fail(new Error('笔记已移出笔记本'));
  await settle();
  assert.match(h.overlay.querySelector('[role="alert"]')!.textContent!, /笔记已移出笔记本/);
  h.restore.click();
  h.confirm.click();
  assert.deepEqual(writes, [second.documentId, null]);
});

test('同路径同名笔记在列表、使用中和确认处能区分，切换前说明其他项目也会切换',async t=>{
 const h=mount(t,{
   selection:{...defaultSelection,linked:true,documentId:first.documentId,title:first.title},
   search:async()=>({items:[first,{...second,path:first.path}],hasMore:false})
 });
 await settle();
 const location=(id:string)=>h.result(id).querySelector('small')!.textContent;
 assert.notEqual(location(first.documentId),location(second.documentId));
 assert.equal(h.overlay.querySelector('[data-reader-note-current-path]')!.textContent,location(first.documentId));
 h.result(second.documentId).click();
 assert.equal(h.overlay.querySelector('[data-reader-note-target-path]')!.textContent,location(second.documentId));
 assert.match(h.overlay.querySelector('[data-reader-note-scope]')!.textContent!,/其他项目.*切换/);
 h.confirm.click();await settle();assert.deepEqual(h.changes,[second.documentId]);
});

test('同一资料里的同名同类笔记可区分，未展开关联文档时不发起搜索',async t=>{
 const h=mount(t,{listNotebooks:async()=>[first,second].map(({title,documentId})=>({title,documentId,kind:'blank'}))});
 await settle();
 assert.notEqual(h.result(first.documentId).textContent,h.result(second.documentId).textContent);
 assert.deepEqual(h.searches,[]);
});
