import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderStudyGuidePanel} from '../src/reader/study-guide-panel.ts';
const tick=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
const chapter={id:'job-1',unit:1,title:'第一章 条件',ready:true,questions:[{id:'q1',question:'条件为何必要？',answer:'条件限定结论能够成立的范围。',support:[{id:'D1',quote:'只有条件成立才能应用结论。'}]}]};
function fixture(){const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;let calls=0;const service={subscribe:()=>()=>{},activity:()=>undefined,study:async()=>({jobId:'job',complete:false,readyBatches:1,totalBatches:2,chapters:[chapter,{id:'job-2',unit:2,title:'第二章',ready:false,questions:[]}]}),describe:async()=>({sections:2,total:3,concurrency:1}),start:async()=>{calls++;},pause:()=>{}};return {dom,host,service,calls:()=>calls};}
test('prepared chapter review reveals one answer on demand without invoking a model',async()=>{
 const f=fixture();let combined=0;const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,close:()=>{},combined:()=>combined++});
 try{await tick();assert.match(f.host.querySelector('[data-study-question]')!.textContent!,/条件为何必要/);assert.equal(f.host.querySelector<HTMLElement>('[data-study-answer]')!.hidden,true);
  f.host.querySelector<HTMLButtonElement>('[data-study-reveal]')!.click();assert.match(f.host.querySelector('[data-study-answer]')!.textContent!,/限定结论/);assert.equal(f.calls(),0);
  f.host.querySelector<HTMLButtonElement>('[data-study-combined]')!.click();assert.equal(combined,1);assert.equal(f.calls(),0);
 }finally{p.dispose();f.dom.window.close();}
});
test('an unfinished chapter cannot show another chapters answer and switching UI does not stop its job',async()=>{
 const f=fixture();let stopped=0;f.service.pause=()=>{stopped++;};const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,close:()=>{}});
 try{await tick();const select=f.host.querySelector<HTMLSelectElement>('[data-study-chapter]')!;select.value='job-2';select.dispatchEvent(new f.dom.window.Event('change'));
  assert.match(f.host.querySelector('[data-study-card]')!.textContent!,/尚未准备|准备中/);assert.doesNotMatch(f.host.querySelector('[data-study-card]')!.textContent!,/条件限定结论/);
  p.dispose();assert.equal(stopped,0);assert.equal(f.calls(),0);
 }finally{p.dispose();f.dom.window.close();}
});
test('chapter self-test stops after three questions instead of extending the learning round',async()=>{
 const f=fixture();const questions=Array.from({length:5},(_,i)=>({...chapter.questions[0],id:'q'+i,question:'核心问题 '+i}));
 f.service.study=async()=>({jobId:'job',complete:true,readyBatches:1,totalBatches:1,chapters:[{...chapter,questions}]});
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,close:()=>{}});
 try{await tick();for(let i=0;i<3;i++){assert.equal(f.host.querySelector('[data-study-question]')?.textContent,'核心问题 '+i);f.host.querySelector<HTMLButtonElement>('[data-study-reveal]')!.click();f.host.querySelector<HTMLButtonElement>('[data-study-next]')!.click();}
  assert.match(f.host.querySelector('[data-study-card]')!.textContent!,/本轮完成/);assert.equal(f.host.querySelector('[data-study-question]'),null);assert.equal(f.calls(),0);
  f.host.querySelector<HTMLButtonElement>('[data-study-continue]')!.click();assert.equal(f.host.querySelector('[data-study-question]')?.textContent,'核心问题 3');
 }finally{p.dispose();f.dom.window.close();}
});

test('a guide opened from notes uses the exact chapter id even when titles repeat',async()=>{
 const f=fixture();f.service.study=async()=>({jobId:'job',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter,{...chapter,id:'other',questions:[{...chapter.questions[0],question:'另一章的核心问题？'}]}]});
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,chapterId:'other',chapterTitle:chapter.title,close:()=>{}});
 try{await tick();assert.equal(f.host.querySelector('[data-study-question]')?.textContent,'另一章的核心问题？');assert.equal(f.calls(),0);}
 finally{p.dispose();f.dom.window.close();}
});
