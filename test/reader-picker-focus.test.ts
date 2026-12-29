import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderChapterMenus} from '../src/reader/chapter-menus.ts';
import {ReaderStudyGuidePanel} from '../src/reader/study-guide-panel.ts';

// Chromium's appearance:base-select moves focus to the open option itself.
// In JSDOM, give options a tabIndex to exercise that same focus transition.
test('a large source menu stays expanded while navigating options and releases them on exit',t=>{
  const dom=new JSDOM('<select data-reader-source-outline></select><div data-reader-notes-heading-list></div><button id="outside"></button>');
  t.after(()=>dom.window.close());
  const doc=dom.window.document,select=doc.querySelector('select')!;
  const rows=Array.from({length:91},(_,i)=>({id:'h'+i,text:'第'+i+'节',level:1,parentId:null}));
  const chosen:string[]=[];
  const menu=new ReaderChapterMenus(doc.body,(_,id)=>chosen.push(id));
  menu.sourceMenu(rows,'ready','h3');
  assert.equal(select.options.length,2);
  select.focus();
  const current=select.options[4],next=select.options[5];
  current.tabIndex=next.tabIndex=-1;
  current.focus();
  assert.equal(select.options.length,92);
  next.focus();
  menu.sourceMenu(rows,'ready','h3');
  assert.equal(doc.activeElement,next);
  select.value=next.value;
  select.dispatchEvent(new dom.window.Event('change'));
  menu.sourceMenu(rows,'ready','h4');
  assert.deepEqual(chosen,['h4']);
  select.focus();
  assert.equal(select.options.length,92);
  doc.getElementById('outside')!.focus();
  assert.deepEqual([...select.options].map(o=>o.value),['','h4']);

  // Clicking can move focus directly from the preceding control to an option.
  select.onpointerdown!.call(select,new dom.window.Event('pointerdown') as PointerEvent);
  const option=select.options[9];
  option.tabIndex=-1;option.focus();
  doc.getElementById('outside')!.focus();
  assert.equal(select.options.length,2);
});

test('rechecking prepared chapters updates labels without displacing the open option',async t=>{
  const dom=new JSDOM('<main></main>'),doc=dom.window.document;
  const chapter={id:'j-1',unit:1,title:'第一章',questions:[],ready:true};
  const initial={jobId:'j',complete:false,readyBatches:1,totalBatches:2,chapters:[chapter,{...chapter,id:'j-2',unit:2,title:'第二章',ready:false}]};
  const service={
    subscribe:()=>()=>{},activity:()=>undefined,
    study:async()=>({...initial,chapters:initial.chapters.map(c=>({...c,ready:true}))})
  };
  const panel=new ReaderStudyGuidePanel({host:doc.querySelector('main')!,initial,analysis:service as any,document:{} as any,close:()=>{}});
  t.after(()=>{panel.dispose();dom.window.close();});
  const select=doc.querySelector<HTMLSelectElement>('[data-study-chapter]')!;
  const choice=select.options[1];
  choice.tabIndex=-1;choice.focus();
  assert.match(choice.text,/待准备/);
  await new Promise(r=>setImmediate(r));
  assert.equal(select.options[1],choice);
  assert.equal(doc.activeElement,choice);
  assert.match(choice.text,/无自测题/);
  assert.equal(select.value,chapter.id);
});
