import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderWorkspaceView,type ReaderEditor} from '../src/reader/workspace.ts';
import {ReaderUiStore} from '../src/reader/ui-state.ts';
import {fixture,source,operationA} from './helpers/reader-native-fixture.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
async function open(width=1440){
  const dom=new JSDOM('<body><div></div></body>',{pretendToBeVisual:true});
  const doc=dom.window.document,element=doc.body.firstElementChild as HTMLElement;
  Object.defineProperty(element,'clientWidth',{value:width});
  const lab=fixture(),library=lab.library(),store=new ReaderUiStore(lab.options.storage);
  const workspace=await library.createWorkspace(source,'合成阅读空间',operationA);
  const editors:ReaderEditor[]=[];
  const view=new ReaderWorkspaceView({custom:{element,editors},workspaceId:workspace.workspaceId,store,library,
    openPicker(){},createWorkspace:async()=>workspace,pendingCreation:async()=>null,
    resumeCreation:async()=>workspace,openWorkspace:async()=>{},onError:error=>{throw error;},
    createProtyle:(host,options)=>{
      const body=doc.createElement('div');
      body.tabIndex=0;body.textContent='保留这段文字';host.append(body);
      const editor={protyle:{element:host,contentElement:body},resize(){},reload(){},destroy(){body.remove();}} as unknown as ReaderEditor;
      queueMicrotask(()=>options.after?.(editor as never));return editor;
    }});
  await view.ready;await tick();
  const q=(selector:string)=>element.querySelector<HTMLElement>(selector)!;
  const menu=q('.reader-toolbar-more') as HTMLDetailsElement;
  const click=async(selector:string)=>{q(selector).click();await tick();};
  const swap=(slot:number)=>click('[data-reader-swap="'+slot+'"]');
  const widths=()=>q('[data-reader-columns]').style.gridTemplateColumns.split(' ').map(parseFloat);
  const tracks=()=>['.reader-source','.reader-notes','.reader-right','[data-reader-divider=reading]','[data-reader-divider=right]']
    .map(name=>q(name).hidden?0:Number(q(name).style.gridColumn));
  const step=async(which:string)=>{
    q('[data-reader-divider='+which+']').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowRight'}));await tick();
  };
  return {dom,doc,q,store,editors,menu,widths,tracks,swap,step,click,view,close(){view.dispose();dom.window.close();}};
}

test('all six orders move native panes with their widths and keep the note selection and scroll',async()=>{
  const h=await open();
  try{
    const [sourceWidth,,notesWidth,,toolWidth]=h.widths();
    const body=h.editors[1].protyle.contentElement!,text=body.firstChild!;
    body.focus();body.scrollTop=184;
    const range=h.doc.createRange();range.setStart(text,2);range.setEnd(text,4);
    const selection=h.doc.getSelection()!;selection.removeAllRanges();selection.addRange(range);
    h.menu.open=true;
    const press=new h.dom.window.MouseEvent('mousedown',{bubbles:true,cancelable:true});
    h.q('[data-reader-swap="0"]').dispatchEvent(press);
    assert.ok(press.defaultPrevented,'the mouse must not transfer focus from the native editor');
    assert.equal(h.q('[data-reader-swap="0"]').getAttribute('aria-label'),'交换原文和笔记');
    for(const [i,tracks] of [
      [0,[3,1,5,2,4]],[1,[5,1,3,2,4]],[0,[5,3,1,4,2]],
      [1,[3,5,1,4,2]],[0,[1,5,3,2,4]],[1,[1,3,5,2,4]],
    ] as const){
      await h.swap(i);
      assert.deepEqual(h.tracks(),tracks);
      assert.deepEqual(tracks.slice(0,3).map(col=>h.widths()[col-1]),[sourceWidth,notesWidth,toolWidth]);
      assert.equal(h.doc.activeElement,body);assert.equal(selection.anchorNode,text);
      assert.equal(selection.toString(),'这段');assert.equal(body.scrollTop,184);
      assert.equal(h.editors.length,2);assert.ok(h.menu.open);
    }
    body.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(h.menu.open,false);assert.equal(h.doc.activeElement,body);
  }finally{h.close();}
});

test('reversed pairs resize in the direction of the arrow and reset only the current preset',async()=>{
  const h=await open();
  try{
    await h.click('[data-reader-view=source-notes]');await h.swap(0);
    assert.deepEqual(h.tracks(),[3,1,0,2,0]);
    assert.ok(h.q('[data-reader-swap="1"]').hidden);
    const start=h.store.notesView.ratio;await h.step('reading');
    assert.equal(h.store.notesView.ratio,start-1);
    await h.click('[data-reader-view=source-map]');await h.swap(0);
    assert.deepEqual(h.tracks(),[3,0,1,0,2]);
    const mapStart=h.store.view.sourceMapRatio;await h.step('right');
    assert.equal(h.store.view.sourceMapRatio,mapStart-1);
    await h.click('[data-reader-layout-reset]');
    assert.deepEqual(h.tracks(),[1,0,3,0,2]);
    assert.equal(h.store.view.sourceMapRatio,mapStart);
    await h.click('[data-reader-view=source-notes]');
    assert.deepEqual(h.tracks(),[3,1,0,2,0]);
    assert.equal(h.store.notesView.ratio,start-1);
  }finally{h.close();}
});

test('tools on the left or in the middle respond to the physical divider direction',async()=>{
  const h=await open();
  try{
    const start=h.store.layout.rightWidth;
    await h.swap(1);
    const border=()=>h.widths().slice(0,3).reduce((sum,n)=>sum+n,0);
    const x=border(),divider=h.q('[data-reader-divider=right]');
    divider.onpointerdown!(new h.dom.window.MouseEvent('pointerdown',{clientX:x}) as unknown as PointerEvent);
    h.dom.window.dispatchEvent(new h.dom.window.MouseEvent('pointerup',{clientX:x+30}));await tick();
    assert.ok(Math.abs(border()-x-30)<.01);
    const after=h.store.layout.rightWidth;assert.ok(after>start);
    await h.swap(0);await h.step('right');
    assert.equal(h.widths()[0],after+20);
    await h.click('[data-reader-collapse]');assert.equal(h.widths()[0],40);
    await h.click('[data-reader-layout-reset]');
    assert.equal(h.widths().at(-1),start);assert.deepEqual(h.tracks(),[1,3,5,2,4]);
  }finally{h.close();}
});

test('the compact tool rail can move, expand and fold without changing wide preferences',async()=>{
  const h=await open(596);
  try{
    const before=structuredClone(h.store.layout);
    await h.swap(1);await h.swap(0);
    assert.equal(h.widths()[0],60);
    await h.click('[data-reader-tab=guide]');assert.ok(h.widths()[0]>180);
    await h.click('[data-reader-collapse]');assert.equal(h.widths()[0],60);
    assert.deepEqual(h.store.layout,before);
  }finally{h.close();}
});

test('a stale pointer release cannot resize a reordered layout, and swaps wait for text composition',async()=>{
  const h=await open();
  try{
    const before=structuredClone(h.store.layout),divider=h.q('[data-reader-divider=reading]');
    divider.onpointerdown!(new h.dom.window.MouseEvent('pointerdown',{clientX:550}) as unknown as PointerEvent);
    await h.swap(0);
    h.dom.window.dispatchEvent(new h.dom.window.MouseEvent('pointerup',{clientX:610}));await tick();
    assert.deepEqual(h.store.layout,before);
    const note=h.editors[1].protyle.contentElement!;
    note.dispatchEvent(new h.dom.window.CompositionEvent('compositionstart',{bubbles:true}));
    await h.swap(0);assert.deepEqual(h.tracks(),[3,1,5,2,4]);
    note.dispatchEvent(new h.dom.window.CompositionEvent('compositionend',{bubbles:true}));
    await h.swap(0);assert.deepEqual(h.tracks(),[1,3,5,2,4]);
  }finally{h.close();}
});

test('the native More disclosure has one icon, an accessible label and Escape returns focus',async()=>{
  const h=await open(950);
  try{
    const summary=h.menu.querySelector('summary')!;
    assert.equal(summary.getAttribute('aria-label'),'更多操作');
    assert.equal(summary.querySelectorAll('svg[aria-hidden=true]').length,1);
    assert.equal(summary.textContent?.trim(),'');
    summary.click();
    const swap=h.q('[data-reader-swap="0"]');
    swap.focus();
    swap.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(h.menu.open,false);
    assert.equal(h.doc.activeElement,summary);
  }finally{h.close();}
});

test('a padded reading tab uses the available grid width for compact mode and restores its saved layout',async()=>{
  const h=await open(1100);
  try{
    const columns=h.q('[data-reader-columns]'),right=h.q('[data-reader-right]');
    const initial=h.widths(),editors=[...h.editors];
    let available=950;
    Object.defineProperty(columns,'clientWidth',{get:()=>available});
    await h.swap(0);
    assert.equal(h.widths().reduce((a,b)=>a+b),950);
    assert.equal(right.dataset.readerToolState,'rail');
    available=1100;
    await h.swap(0);
    assert.deepEqual(h.widths(),initial);
    assert.equal(right.dataset.readerToolState,'open');
    assert.deepEqual(h.editors,editors);
  }finally{h.close();}
});

test('窄屏工具临时占用笔记栏，原文宽度、编辑器、草稿和自定义栏序在收起与放大后保持',async()=>{
  const h=await open(720);
  try{
    const pane=h.q('.reader-notes'),source=h.q('.reader-source');
    const tools=h.q('[data-reader-right]'),back=h.q('[data-reader-collapse]');
    const editors=[...h.editors],body=h.editors[1].protyle.contentElement!;
    body.scrollTop=128;
    const initial=h.widths(),layout={...h.store.layout},order=h.store.order;
    const draft=h.doc.createElement('textarea');
    draft.value='暂不发送';tools.append(draft);
    for(const tool of ['guide','ai','maps','materials']){
      await h.click('[data-reader-tab='+tool+']');
      assert.equal(h.widths().length,3);
      assert.equal(h.widths()[0],initial[0]);
      assert.ok(h.widths()[0]>=300&&h.widths()[2]>=300);
      assert.equal(h.widths().reduce((a,b)=>a+b),720);
      assert.equal(pane.inert,true);assert.ok(pane.contains(body));
      assert.equal(h.q('[data-reader-divider=reading]').hidden,true);
      assert.equal(h.q('[data-reader-divider=right]').getAttribute('aria-disabled'),'true');
      assert.equal(back.textContent,'笔记');
      await h.click('[data-reader-collapse]');
      assert.deepEqual(h.widths(),initial);
      assert.equal(pane.inert,false);assert.equal(body.scrollTop,128);
    }
    await h.swap(1);await h.swap(0);
    await h.click('[data-reader-tab=ai]');
    assert.equal(source.style.gridColumn,'3');
    assert.equal(tools.style.gridColumn,'1');
    assert.equal(pane.style.gridColumn,tools.style.gridColumn);
    assert.equal(draft.value,'暂不发送');
    draft.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(pane.inert,false);
    assert.equal(h.q('[data-reader-divider=reading]').hidden,false);
    await h.swap(0);await h.swap(1);
    assert.deepEqual(h.store.order,order);
    assert.deepEqual(h.store.layout,layout);
    assert.deepEqual(h.editors,editors);
  }finally{h.close();}
});

test('窄屏临时工具不改变宽屏布局，不抢占中文输入，不吞掉展开后的笔记焦点',async()=>{
  const h=await open(1200);
  try{
    const columns=h.q('[data-reader-columns]');
    const initial=h.widths(),pane=h.q('.reader-notes'),tools=h.q('[data-reader-right]');
    const editors=[...h.editors],body=h.editors[1].protyle.contentElement!;
    let available=760;
    Object.defineProperty(columns,'clientWidth',{get:()=>available});
    await h.swap(0);
    body.focus();
    body.dispatchEvent(new h.dom.window.CompositionEvent('compositionstart',{bubbles:true}));
    await h.click('[data-reader-tab=ai]');
    await h.view.showQuestionPanel();
    assert.equal(tools.dataset.readerToolState,'rail');
    assert.equal(h.doc.activeElement,body);
    body.dispatchEvent(new h.dom.window.CompositionEvent('compositionend',{bubbles:true}));
    await h.click('[data-reader-tab=ai]');
    assert.equal(pane.inert,true);
    available=1200;
    await h.swap(0);
    assert.equal(pane.inert,false);assert.deepEqual(h.widths(),initial);
    assert.deepEqual(h.editors,editors);
  }finally{h.close();}
});

test('极窄窗口仅保留一栏正文与工具入口，切换不丢光标所在栏或保存临时尺寸',async()=>{
  const h=await open(960);
  try{
    const columns=h.q('[data-reader-columns]'),source=h.q('.reader-source'),notes=h.q('.reader-notes');
    const editors=[...h.editors],note=editors[1].protyle.contentElement!;
    note.focus();note.scrollTop=94;
    const saved={...h.store.layout};
    let width=390;
    Object.defineProperty(columns,'clientWidth',{get:()=>width});
    await h.swap(0);
    assert.deepEqual(h.widths(),[326,4,60]);
    assert.equal(notes.inert,false);assert.equal(source.inert,true);
    assert.equal(h.doc.activeElement,note);
    assert.equal(h.q('[data-reader-side=notes]').getAttribute('aria-pressed'),'true');
    await h.click('[data-reader-side=source]');
    assert.equal(notes.inert,true);assert.equal(source.inert,false);
    await h.click('[data-reader-tab=ai]');
    assert.deepEqual(h.widths(),[390]);
    assert.equal(source.inert,true);assert.equal(notes.inert,true);
    assert.equal(h.q('[data-reader-collapse]').textContent,'原文');
    await h.click('[data-reader-collapse]');
    assert.equal(notes.inert,true);assert.equal(source.inert,false);
    await h.click('[data-reader-side=notes]');
    assert.equal(notes.inert,false);assert.equal(source.inert,true);
    assert.equal(note.scrollTop,94);
    await h.click('[data-reader-tab=guide]');
    assert.equal(h.q('[data-reader-collapse]').textContent,'笔记');
    await h.click('[data-reader-collapse]');
    assert.equal(notes.inert,false);
    width=1180;await h.swap(0);
    assert.equal(h.widths().length,5);assert.equal(notes.inert,false);assert.equal(source.inert,false);
    assert.equal(h.q('[data-reader-sides]').hidden,true);
    assert.deepEqual(h.store.layout,saved);assert.deepEqual(h.editors,editors);
  }finally{h.close();}
});
