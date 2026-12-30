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
 try{
  await tick();
  const seen=new Set<string>();
  for(let i=0;i<5;i++){
    const q=f.host.querySelector('[data-study-question]')!.textContent!;
    assert.match(q,/核心问题 [0-4]/);assert.ok(!seen.has(q));seen.add(q);
    f.host.querySelector<HTMLButtonElement>('[data-study-reveal]')!.click();
    f.host.querySelector<HTMLButtonElement>('[data-study-known]')!.click();
    if(i===2){
      assert.match(f.host.querySelector('[data-study-card]')!.textContent!,/本轮完成/);
      assert.equal(f.host.querySelector('[data-study-question]'),null);
      f.host.querySelector<HTMLButtonElement>('[data-study-continue]')!.click();
    }
  }
  assert.equal(f.calls(),0);assert.equal(seen.size,5);
 }finally{p.dispose();f.dom.window.close();}
});

test('a guide opened from notes uses the exact chapter id even when titles repeat',async()=>{
 const f=fixture();f.service.study=async()=>({jobId:'job',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter,{...chapter,id:'other',questions:[{...chapter.questions[0],question:'另一章的核心问题？'}]}]});
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,chapterId:'other',chapterTitle:chapter.title,close:()=>{}});
 try{await tick();assert.equal(f.host.querySelector('[data-study-question]')?.textContent,'另一章的核心问题？');assert.equal(f.calls(),0);}
 finally{p.dispose();f.dom.window.close();}
});
test('a completed older guide offers explicit update; an older Bridge does not silently report regeneration',async()=>{
 const f=fixture();f.service.study=async()=>({jobId:'job',learningVersion:'guided-v3',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter]});
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,close:()=>{}});
 try{await tick();const button=f.host.querySelector<HTMLButtonElement>('[data-study-prepare]')!;
  assert.equal(button.hidden,false);assert.equal(button.textContent,'更新导读');assert.equal(f.calls(),0);
  assert.match(f.host.querySelector('[data-study-budget]')!.textContent!,/重新调用.*旧结果保留/);
  button.click();await tick();assert.equal(f.calls(),0);assert.match(f.host.querySelector('[data-study-status]')!.textContent!,/更新配套 Bridge/);
  f.service.describe=async()=>({sections:2,total:3,concurrency:1,plan:'learning-v4'});
  button.click();await tick();assert.equal(f.calls(),0);
  const doc=f.dom.window.document;
  doc.querySelector<HTMLButtonElement>('[data-decision-cancel]')!.click();await tick();
  assert.equal(f.calls(),0);assert.match(f.host.querySelector('[data-study-status]')!.textContent!,/保留/);
  button.click();await tick();doc.querySelector<HTMLButtonElement>('[data-decision-accept]')!.click();await tick();assert.equal(f.calls(),1);
 }finally{p.dispose();f.dom.window.close();}
});

test('questions already on screen are immediately readable, writes and new generation wait for verification',async()=>{
 const f=fixture();let finish!:()=>void,writes=0;
 const initial=await f.service.study();
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,close:()=>{},
   initial:initial as any,beforeRecheck:()=>new Promise(resolve=>finish=resolve),writeNote:()=>{writes++;}});
 try{
  const button=(key:string)=>f.host.querySelector<HTMLButtonElement>('[data-study-'+key+']')!;
  assert.match(f.host.querySelector('[data-study-question]')!.textContent!,/条件为何必要/);
  assert.equal(button('write-note').disabled,true);assert.equal(button('prepare').disabled,true);
  button('write-note').click();button('prepare').click();
  assert.equal(writes,0);assert.equal(f.calls(),0);
  button('reveal').click();finish();await tick();
  assert.equal(button('write-note').disabled,false);
  assert.equal(f.host.querySelector<HTMLElement>('[data-study-answer]')!.hidden,false);
  button('write-note').click();assert.equal(writes,1);assert.equal(f.calls(),0);
 }finally{p.dispose();f.dom.window.close();}
});
test('failed verification removes the preview and disables writing',async()=>{
 const f=fixture();let invalidated=0;
 const initial=await f.service.study();
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,close:()=>{},
   initial:initial as any,beforeRecheck:async()=>{throw Error('原文已更改');},invalidated:()=>{invalidated++;}});
 try{await tick();assert.equal(invalidated,1);assert.equal(f.host.querySelector('[data-study-question]'),null);
  assert.ok(f.host.querySelector<HTMLButtonElement>('[data-study-write-note]')!.disabled);
  assert.match(f.host.textContent!,/原文已更改/);assert.equal(f.calls(),0);
 }finally{p.dispose();f.dom.window.close();}
});
test('ambiguous or missing titles request an explicit chapter rather than opening the first prepared answer',async()=>{
 for(const title of [chapter.title,'文档已改名']){
  const f=fixture();
  f.service.study=async()=>({jobId:'job',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter,{...chapter,id:'other'}]});
  const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,review:true,chapterTitle:title,close:()=>{}});
  try{
   await tick();assert.equal(f.host.querySelector('[data-study-question]'),null);
   const select=f.host.querySelector<HTMLSelectElement>('[data-study-chapter]')!;
   assert.equal(select.value,'');select.value='other';select.dispatchEvent(new f.dom.window.Event('change'));
   assert.ok(f.host.querySelector('[data-study-question]'));assert.equal(f.calls(),0);
  }finally{p.dispose();f.dom.window.close();}
 }
});

test('even with every chapter ready, an interrupted cross-chapter merge still has a safe resume action',async()=>{
 const f=fixture();
 f.service.study=async()=>({jobId:'job',complete:false,readyBatches:2,totalBatches:2,chapters:[chapter]});
 f.service.activity=()=>({state:'error',error:'Failed to fetch',startedAt:1}) as any;
 f.service.subscribe=((_:unknown,cb:Function)=>{cb(f.service.activity());return ()=>{};}) as any;
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,close:()=>{}});
 try{await tick();
  assert.doesNotMatch(f.host.textContent!,/Failed to fetch/);
  const prepare=f.host.querySelector<HTMLButtonElement>('[data-study-prepare]')!;
  assert.equal(prepare.hidden,false);assert.equal(prepare.disabled,false);assert.match(prepare.textContent!,/继续/);
  prepare.click();await tick();assert.equal(f.calls(),1);
 }finally{p.dispose();f.dom.window.close();}
});

test('an empty chapter offers a named destination, never an empty quiz or a misleading answer',async()=>{
 const f=fixture();f.service.study=async()=>({jobId:'job',complete:true,readyBatches:1,totalBatches:1,chapters:[{id:'front',unit:1,title:'书前资料',ready:true,questions:[]},chapter]});
 const panel=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,inline:true,review:true,chapterId:'front',close:()=>{}});
 try{
  await tick();const q=(k:string)=>f.host.querySelector<HTMLButtonElement>('[data-study-'+k+']')!;
  assert.equal(q('question'),null);assert.ok(q('review').hidden&&q('read').hidden);
  assert.match(q('ready').textContent!,/第一章 条件/);q('ready').click();
  assert.match(q('question').textContent!,/条件为何必要/);assert.equal(q('answer').hidden,true);
  assert.ok(q('review').hidden&&q('read').hidden);q('reveal').click();
  assert.equal(q('answer').hidden,false);assert.equal(f.calls(),0);
 }finally{panel.dispose();f.dom.window.close();}
});

test('a paired chapter quiz stays on that chapter, reveals evidence in one action and keeps the next keyboard action focused',async()=>{
 const f=fixture();let closed=0;
 const panel=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,inline:true,review:true,chapterId:'job-1',close:()=>closed++});
 try{
  await tick();const q=(k:string)=>f.host.querySelector<HTMLButtonElement>('[data-study-'+k+']')!;
  assert.ok(q('chapter').closest('label')!.hidden);
  assert.match(q('card').textContent!,/第一章 条件/);
  assert.ok(q('prepare').parentElement!.hidden);assert.ok(q('status').hidden);
  q('reveal').focus();q('reveal').click();assert.equal(q('answer').querySelector('details'),null);
  assert.equal(f.dom.window.document.activeElement,q('miss'));
  assert.equal(q('answer').querySelector('blockquote')!.textContent,chapter.questions[0].support[0].quote);
  q('known').click();assert.match(q('card').textContent!,/本轮完成/);q('close').click();
  assert.equal(closed,1);assert.equal(f.calls(),0);
 }finally{panel.dispose();f.dom.window.close();}
});

test('a stale quiz dismisses its old answer and leaves one exit to the guide, without another set of recovery controls',async()=>{
 const f=fixture(),initial=await f.service.study();
 const panel=new ReaderStudyGuidePanel({host:f.host,analysis:f.service as any,document:{} as any,inline:true,review:true,chapterId:'job-1',
  initial:initial as any,beforeRecheck:async()=>{throw Error('原文已变更');},close:()=>{}});
 try{
  await tick();const q=(k:string)=>f.host.querySelector<HTMLElement>('[data-study-'+k+']')!;
  assert.equal(q('question'),null);assert.ok(!q('close').hidden);
  assert.equal(q('status').textContent,'原文已变更');assert.ok(!q('status').hidden);
  assert.ok(q('prepare').parentElement!.hidden);assert.equal(f.calls(),0);
 }finally{panel.dispose();f.dom.window.close();}
});

test('standalone chapter guide shares the regeneration scope picker, inline quizzes have no generation action',async()=>{
 const f=fixture(),changes:any[]=[];
 const snapshot={jobId:'base',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter]};
 const service={...f.service,study:async()=>snapshot,changeGuide:async(_:unknown,c:unknown)=>{changes.push(c);}};
 const opts={host:f.host,analysis:service as any,document:{} as any,close:()=>{}};
 const panel=new ReaderStudyGuidePanel(opts);
 try{
  await tick();const action=f.host.querySelector<HTMLButtonElement>('[data-guide-regenerate]')!;
  assert.equal(action.hidden,false);action.click();assert.equal(changes.length,0);
  f.host.querySelector<HTMLButtonElement>('[data-guide-confirm]')!.click();await tick();
  assert.deepEqual(changes,[{kind:'regenerate',current:'base',unit:1}]);
  assert.equal(f.calls(),0);
  panel.dispose();
  const quiz=new ReaderStudyGuidePanel({...opts,review:true,inline:true});
  try{await tick();assert.equal(f.host.querySelector('[data-guide-regenerate]'),null);}
  finally{quiz.dispose();}
 }finally{panel.dispose();f.dom.window.close();}
});

test('deep guide explicitly scopes the reader view and clears it when switching to the whole book',async()=>{
 const f=fixture(),changes:any[]=[];
 const snapshot={jobId:'base',learningVersion:'outline-v5',complete:true,readyBatches:1,totalBatches:1,chapters:[chapter]};
 const service={...f.service,study:async()=>snapshot,changeGuide:async(_:unknown,c:unknown)=>{changes.push(c);}};
 const panel=new ReaderStudyGuidePanel({host:f.host,analysis:service as any,document:{} as any,close:()=>{}});
 try{
  await tick();const click=(s:string)=>f.host.querySelector<HTMLButtonElement>(s)!.click();
  click('[data-guide-regenerate]');click('[data-guide-scope=deep]');
  const view=f.host.querySelector<HTMLTextAreaElement>('[data-guide-view]')!;
  assert.equal(view.hidden,false);view.value='我的判断';
  assert.match(f.host.querySelector('[data-guide-impact]')!.textContent!,/两次/);
  click('[data-guide-scope=all]');assert.equal(view.hidden,true);assert.equal(view.value,'');
  click('[data-guide-scope=deep]');view.value='我的判断';
  assert.equal(changes.length,0);
  click('[data-guide-confirm]');await tick();
  assert.deepEqual(changes,[{kind:'regenerate',current:'base',unit:1,discussion:'我的判断'}]);
 }finally{panel.dispose();f.dom.window.close();}
});

test('a suspended guide panel defers progress reads and checks the latest result on reveal',async()=>{
 const f=fixture();
 let notify:(a:unknown)=>void=()=>{},reads=0,previews=0;
 const service={...f.service,
   subscribe:(_:unknown,callback:typeof notify)=>{notify=callback;return ()=>{};},
   study:()=>{reads++;return f.service.study();},
   previewStudy:()=>{previews++;return f.service.study();}
 };
 const p=new ReaderStudyGuidePanel({host:f.host,analysis:service as any,document:{} as any,close:()=>{}});
 const report=(completed:number)=>notify({state:'running',startedAt:Date.now(),progress:{phase:'section',completed,total:5}});
 try{
   await tick();assert.equal(reads,1);
   report(1);await tick();assert.equal(previews,1);
   p.setSuspended(true);report(2);report(3);await tick();assert.equal(previews,1);
   p.setSuspended(false);await tick();assert.equal(previews,2);
   p.setSuspended(true);report(4);notify({state:'complete'});await tick();assert.equal(reads,1);
   p.setSuspended(false);await tick();assert.equal(reads,2);assert.equal(previews,2);
 }finally{p.dispose();f.dom.window.close();}
});
