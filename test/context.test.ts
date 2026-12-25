import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { extractEditorContext, enrichEditorContext, recentEditorBlocks, selectActiveEditor, foregroundNativeTabPanel, foregroundNativeEditorPanel } from '../src/editor-context.ts';

beforeEach(() => {
  const dom = new JSDOM('<!doctype html><html><body></body></html>');
  Object.assign(globalThis, { document: dom.window.document, window: dom.window });
});

function fixture() {
  const protyle = document.createElement('div');
  protyle.className = 'protyle';
  protyle.dataset.id = 'root-1';
  protyle.innerHTML = '<input class="protyle-title__input" value="真实标题">\n<div class="protyle-wysiwyg">' +
    ['b1','b2','b3','b4','b5'].map((id, i) => `<div data-node-id="${id}"><span contenteditable="true">块 ${i + 1}</span></div>`).join('') +
    '</div>';
  document.body.append(protyle);
  const focus = protyle.querySelector('[data-node-id="b3"]')!;
  const range = document.createRange();
  range.selectNodeContents(focus);
  const selection = window.getSelection()!;
  selection.removeAllRanges(); selection.addRange(range);
  return { protyle, focus };
}

test('extracts title, rootID, focused block, selection, and ordered nearby blocks', () => {
  const { protyle, focus } = fixture();
  const result = extractEditorContext({
    document: document,
    activeProtyle: protyle,
    rootID: 'root-from-editor',
    recentBlockIds: ['b4', 'b2'],
  });
  assert.equal(result.documentId, 'root-from-editor');
  assert.equal(result.title, '真实标题');
  assert.equal(result.focusBlockId, 'b3');
  assert.equal(result.selection, '块 3');
  assert.deepEqual(result.nearby.map(x => x.blockId), ['b1', 'b2', 'b3', 'b4', 'b5']);
  assert.deepEqual(result.nearby.map(x => x.text), ['块 1', '块 2', '块 3', '块 4', '块 5']);
  assert.deepEqual(result.recent.map(x => x.blockId), ['b4', 'b2']);
  focus.remove(); protyle.remove();
});

test('reads a native contenteditable document title rather than the application window title', () => {
  document.title='思源测试窗口';
  const protyle=document.createElement('div');protyle.className='protyle';
  protyle.innerHTML='<div class="protyle-title__input" contenteditable="true"> 虚构访谈记录 </div>';
  document.body.append(protyle);
  assert.equal(extractEditorContext({document,activeProtyle:protyle,rootID:'test-root'}).title,'虚构访谈记录');
});

test('an unreadable document title remains unknown instead of using the application name',()=>{
  document.title='思源测试窗口';
  const protyle=document.createElement('div');protyle.className='protyle';document.body.append(protyle);
  assert.equal(extractEditorContext({document,activeProtyle:protyle,rootID:'test-root'}).title,'');
});

test('degrades safely when selection is outside an editor', () => {
  document.body.innerHTML = '<p id="outside">outside</p><div class="protyle"><div class="protyle-wysiwyg"><div data-node-id="b1">leak</div></div></div>';
  const protyle = document.querySelector('.protyle')!;
  const range = document.createRange(); range.selectNodeContents(document.querySelector('#outside')!);
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  const result = extractEditorContext({ document, activeProtyle: protyle });
  assert.equal(result.focusBlockId, '');
  assert.equal(result.selection, '');
  assert.deepEqual(result.nearby, []);
  assert.equal(result.degraded, true);
});

test('limits nearby blocks to a two-block DOM window around focus', () => {
  const protyle = document.createElement('div'); protyle.className = 'protyle';
  protyle.innerHTML = '<div class="protyle-wysiwyg">' + Array.from({length: 10}, (_, i) => `<div data-node-id="b${i + 1}"><span contenteditable="true">块 ${i + 1}</span></div>`).join('') + '</div>';
  document.body.append(protyle);
  const focus = protyle.querySelector('[data-node-id="b6"]')!;
  const range = document.createRange(); range.selectNodeContents(focus);
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  const result = extractEditorContext({ document, activeProtyle: protyle });
  assert.deepEqual(result.nearby.map(x => x.blockId), ['b4','b5','b6','b7','b8']);
});

test('enriches bounded nearby blocks with real Kramdown asynchronously', async () => {
  const input = {documentId:'d',title:'t',focusBlockId:'b3',selection:'',nearby:Array.from({length:7},(_,i)=>({blockId:`b${i}`,text:`text${i}`})),recent:[]};
  const calls: string[] = [];
  const result = await enrichEditorContext(input, async id => { calls.push(id); return {kramdown:{markdown:`md-${id}`}}; });
  assert.equal(result.nearby.length, 5); assert.deepEqual(result.nearby.map(x => x.sourceMarkdown), ['md-b0','md-b1','md-b2','md-b3','md-b4']); assert.deepEqual(calls, ['b0','b1','b2','b3','b4']);
});

test('selects the editor containing the DOM selection before active or visible editors', () => {
  const first = document.createElement('div'); first.className = 'protyle protyle--active';
  const second = document.createElement('div'); second.className = 'protyle';
  const selected = document.createElement('div'); selected.dataset.nodeId = 'selected'; second.append(selected);
  document.body.append(first, second);
  const range = document.createRange(); range.selectNodeContents(selected);
  const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  const firstEditor = { protyle: { element: first, block: { rootID: 'first' } } };
  const secondEditor = { protyle: { element: second, block: { rootID: 'second' } } };
  assert.equal(selectActiveEditor({ document, editors: [firstEditor, secondEditor] }), secondEditor);
});

test('uses focused or active visible editor and never falls back to a hidden editor when another is visible', () => {
  const hidden = document.createElement('div'); hidden.className = 'protyle'; hidden.hidden = true;
  const visible = document.createElement('div'); visible.className = 'protyle';
  document.body.append(hidden, visible);
  const hiddenEditor = { protyle: { element: hidden, block: { rootID: 'hidden' } } };
  const visibleEditor = { protyle: { element: visible, block: { rootID: 'visible' } } };
  assert.equal(selectActiveEditor({ document, editors: [hiddenEditor, visibleEditor] }), visibleEditor);
});

test('the foreground native tab owns editor selection while its Protyle registers, including after a split switch', () => {
  document.body.innerHTML = `<main class="layout__wnd--active" data-type="wnd"><ul class="layout-tab-bar"><li data-id="old"></li><li class="item--focus" data-id="new"></li></ul>
    <div class="layout-tab-container"><div data-id="old" class="fn__none"><div class="protyle protyle--active">旧选区</div></div><div data-id="new" class="protyle"></div></div></main>
    <aside data-type="wnd"><ul class="layout-tab-bar"><li class="item--focus" data-id="split"></li></ul><div class="layout-tab-container"><div data-id="split" class="protyle"></div></div></aside>`;
  const [old, next, split] = [...document.querySelectorAll('.protyle')].map((element, i) => ({ protyle: { element, block: { rootID: ['old', 'next', 'split'][i] } } }));
  const range = document.createRange(); range.selectNodeContents(old.protyle.element);
  window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
  assert.equal(selectActiveEditor({ document, editors: [old, split] }), undefined, 'a different split cannot stand in for the loading foreground editor');
  assert.equal(selectActiveEditor({ document, editors: [old, split, next] }), next);
  document.querySelector('main')!.classList.remove('layout__wnd--active'); document.querySelector('aside')!.classList.add('layout__wnd--active');
  assert.equal(selectActiveEditor({ document, editors: [old, next, split] }), split);
});

test('a Custom page retains the sole ordinary editor behind it as context', () => {
  document.body.innerHTML = '<main data-type="wnd" class="layout__wnd--active"><ul class="layout-tab-bar"><li class="item--focus" data-id="work"></li></ul><div class="layout-tab-container"><div data-id="doc" class="protyle fn__none"></div><div data-id="work" class="sac-work-page"></div></div></main>';
  const editor = { protyle: { element: document.querySelector<HTMLElement>('.protyle')!, block: { rootID: 'previous' } } };
  assert.equal(selectActiveEditor({ document, editors: [editor] }), editor);
});

test('when the dock has focus, a selection in a hidden ancestor cannot replace a visible split’s editor', () => {
  document.body.innerHTML = '<div class="fn__none"><div class="protyle protyle--active">旧选区</div></div><div class="protyle"></div>';
  const [old, visible] = [...document.querySelectorAll('.protyle')].map(element => ({ protyle: { element } }));
  const range = document.createRange(); range.selectNodeContents(old.protyle.element);
  window.getSelection()!.removeAllRanges(); window.getSelection()!.addRange(range);
  assert.equal(selectActiveEditor({ document, editors: [old, visible] }), visible);
});

test('reading or selecting Reader notes never gives the original Work chat their document scope', () => {
  const native=document.createElement('div');native.className='protyle';
  const reader=document.createElement('section');reader.className='hermes-reader';
  reader.innerHTML='<div data-reader-source-editor><div class="protyle">阅读资料</div></div><div data-reader-notes-editor><div class="protyle protyle--active">共享笔记</div></div>';
  document.body.append(native,reader);
  const original={protyle:{element:native,block:{rootID:'work-document'}}};
  const nested=Array.from(reader.querySelectorAll('.protyle'),(element,i)=>({protyle:{element,block:{rootID:i?'notes':'source'}}}));
  const selection=window.getSelection()!;
  for(const editor of nested){
    const range=document.createRange();range.selectNodeContents(editor.protyle.element);
    selection.removeAllRanges();selection.addRange(range);
    assert.equal(selectActiveEditor({document,editors:[...nested,original]}),original);
    assert.equal(selectActiveEditor({document,editors:nested}),undefined);
  }
});

test('falls back to the only recognizable editor', () => {
  const protyle = document.createElement('div'); protyle.className = 'protyle'; document.body.append(protyle);
  const editor = { protyle: { element: protyle, block: { rootID: 'only' } } };
  assert.equal(selectActiveEditor({ document, editors: [{}, editor] }), editor);
});

test('focus ownership follows one visible native panel and never an inactive or nested lookalike',()=>{
  document.body.innerHTML='<div data-type="wnd" class="layout__wnd--active"><div class="layout-tab-bar"><span class="item--focus" data-id="r"></span></div><div class="layout-tab-container"><div data-id="d" class="protyle"></div><div id="actual" data-id="r"><div class="protyle" data-id="r"></div></div></div></div>';
  const original=document.getElementById('actual')!;
  assert.equal(foregroundNativeTabPanel(document),original);
  assert.equal(foregroundNativeEditorPanel(document),undefined);
  const duplicate=original.cloneNode(false) as HTMLElement;original.after(duplicate);
  assert.equal(foregroundNativeTabPanel(document),undefined);
  duplicate.hidden=true;assert.equal(foregroundNativeTabPanel(document),original);
  original.hidden=true;assert.equal(foregroundNativeTabPanel(document),undefined);
});

test('editor context follows nested document order without enumerating unrelated blocks', () => {
  const root = document.createElement('div');
  root.innerHTML = '<div class="protyle-wysiwyg" data-node-id="root"><div data-node-id="a"><span data-node-id="b"><i>first</i></span></div><article><div data-node-id="c"></div><div data-node-id="d"></div></article><div data-node-id="e"></div></div>';
  document.body.append(root);
  const body = root.firstElementChild!;
  const blocks = [...body.querySelectorAll('[data-node-id]')];
  body.querySelectorAll = () => {throw Error('full scan');};
  for (const [i,block] of blocks.entries()) {
    const range = document.createRange();
    range.selectNodeContents(block);
    const selection = window.getSelection()!;
    selection.removeAllRanges();selection.addRange(range);
    const ctx = extractEditorContext({document,activeProtyle:root});
    assert.deepEqual(ctx.nearby.map(b=>b.blockId),blocks.slice(Math.max(i-2,0),i+3).map(b=>b.getAttribute('data-node-id')));
  }
});

test('recent blocks preserve last-write order, ignore Reader, and inspect a bounded tail of a large batch', () => {
  const items = Array.from({length:1000},(_,i)=>{
    const target = document.createElement('div');target.dataset.nodeId = String(i);
    return {target};
  });
  const reader = document.createElement('div');reader.className='hermes-reader';reader.append(items[999].target);
  const previous = ['5','4'];
  assert.equal(recentEditorBlocks([items[999]],previous),previous);
  assert.deepEqual(recentEditorBlocks([items[6],items[5],items[6],items[999]],previous),['6','5','4']);
  items[0].target.closest=()=>{throw Error('visited superseded records');};
  assert.deepEqual(recentEditorBlocks(items,previous),Array.from({length:20},(_,i)=>String(998-i)));
});

test('recent and nearby blocks share reads within one operation only',async()=>{
  const blocks=[{blockId:'a',text:'first'},{blockId:'b',text:'second'}];
  const input={documentId:'d',title:'t',focusBlockId:'b',selection:'',nearby:blocks,recent:blocks.slice().reverse()};
  let calls=0;
  const fetch=async(id:string)=>({markdown:id+ ++calls});
  const result=await enrichEditorContext(input,fetch);
  assert.deepEqual(result.recent.map(b=>b.sourceMarkdown),['b2','a1']);
  assert.equal(calls,2);
  assert.equal((await enrichEditorContext(input,fetch)).nearby[0].sourceMarkdown,'a3');
});

test('native split observer drops unrelated UI churn, keeps queued edits across destruction and disconnects on unload',async()=>{
  const {RecentEditorObserver}=await import('../src/editor-context.ts');
  document.body.innerHTML='<main class="protyle"><div data-node-id="doc"></div></main><aside class="hermes-reader"><div class="protyle"><div data-node-id="reader"></div></div></aside>';
  const main=document.querySelector('main')!,reader=document.querySelector('aside .protyle')!;
  let ids:string[]=[],count=0;
  const observer=new RecentEditorObserver(records=>{count+=records.length;ids=recentEditorBlocks(records,ids);},document);
  observer.watch(reader);observer.watch(main);
  for(let i=0;i<2000;i++)reader.firstElementChild!.append('x');
  await Promise.resolve();
  assert.equal(count,0);
  const other=main.cloneNode(true) as HTMLElement;
  other.firstElementChild!.setAttribute('data-node-id','other');
  document.body.append(other);observer.watch(other);observer.watch(other);
  main.firstElementChild!.append('saved');
  other.firstElementChild!.append('last');
  observer.release(reader);observer.release(other);
  other.firstElementChild!.append('gone');
  await Promise.resolve();
  assert.equal(count,1);assert.deepEqual(ids,['doc']);
  observer.watch(other);
  other.firstElementChild!.append('back');
  await Promise.resolve();
  assert.equal(count,2);assert.deepEqual(ids,['other','doc']);
  observer.disconnect();observer.watch(other);other.firstElementChild!.append('gone');
  await Promise.resolve();assert.equal(count,2);
});
