import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderPdfJobs,PDF_JOBS_KEY} from '../src/reader/pdf-jobs.ts';
import type {ReaderPdfTextInfo} from '../src/reader/pdf-text.ts';
import {JSDOM} from 'jsdom';
import {ReaderPdfWhole} from '../src/reader/pdf-whole.ts';
import {ReaderPdfWholePanel} from '../src/reader/pdf-whole-panel.ts';
import {ReaderPdfJobsPanel} from '../src/reader/pdf-jobs-panel.ts';
import {ReaderPdfHostLifecycle} from '../src/reader/pdf-host-lifecycle.ts';
import {assembleDocument} from '../src/reader/pdf-document.ts';
import {createHash} from 'node:crypto';
const WORK='20261205000000-work001',SOURCE='20261205000000-source1';
const info:ReaderPdfTextInfo={workId:WORK,sourceDocumentId:SOURCE,attachmentDocumentId:'20261205000000-attach1',assetPath:'assets/synthetic.pdf',fileName:'合成长书.pdf',sha256:'a'.repeat(64),bytes:123,pageCount:405,primary:true};
const tick=()=>new Promise<void>(r=>setImmediate(r));
async function until(check:()=>boolean){for(let i=0;i<100&&!check();i++)await tick();assert.ok(check());}
function fixture(){
 const data=new Map<string,unknown>();
 const storage={loadData:(k:string)=>structuredClone(data.get(k)),saveData:(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const active=new Set<string>();const tails=new Map<string,Promise<unknown>>();
 const locks={request:async(name:string,options:any,fn?:any)=>{
  if(typeof options==='function'){fn=options;options={};}
  if(options.ifAvailable&&active.has(name))return fn(null);
  const previous=tails.get(name)??Promise.resolve();let release!:()=>void;const gate=new Promise<void>(r=>release=r);tails.set(name,previous.then(()=>gate));
  await previous;try{if(options.signal?.aborted)throw Error('aborted');active.add(name);return await fn({name});}finally{active.delete(name);release();}
 }};
 let calls=0;const runs:{signal:AbortSignal;progress:(p:any)=>void;finish:()=>void}[]=[];
 const pdf={inspect:async()=>info,prepareDocument:async(_w:string,_s:string,o:any)=>{
  calls++;assert.deepEqual(o.expected,info);
  return new Promise<any>((resolve,reject)=>{const finish=()=>resolve({...info,characters:1000,pages:[],digest:'b'.repeat(64),documentVersion:1,noTextPages:[]});runs.push({signal:o.signal,progress:o.onProgress,finish});o.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true});});
 }};
 const make=()=>new ReaderPdfJobs({pdf:pdf as any,storage,namespace:'synthetic',locks:locks as any});
 return {make,data,storage,runs,pdf,get calls(){return calls;}};
}
test('whole-book job outlives subscribers; repeated enqueue joins one preparation',async()=>{
 const f=fixture(),jobs=f.make();try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  const changes:any[]=[];const detach=jobs.subscribe(s=>changes.push(s));detach();
  await jobs.enqueue(WORK,SOURCE);assert.equal(f.calls,1);assert.equal(f.runs[0].signal.aborted,false);
  f.runs[0].progress({stage:'ready',page:200,completed:200,total:405,cached:false});
  assert.equal(jobs.get(WORK,SOURCE)?.completed,200);
  f.runs[0].finish();await until(()=>jobs.get(WORK,SOURCE)?.state==='completed');
  assert.equal(jobs.get(WORK,SOURCE)?.completed,405);assert.equal(changes.length,1);
 }finally{await jobs.dispose();}
});
test('plugin shutdown retains authorized running intent; restart resumes but explicit pause does not',async()=>{
 const f=fixture(),jobs=f.make();await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
 f.runs[0].progress({stage:'ready',page:7,completed:7,total:405,cached:false});
 await jobs.dispose();assert.equal(f.runs[0].signal.aborted,true);
 const next=f.make();try{
  await next.start();await until(()=>f.calls===2);await next.pause(WORK,SOURCE);
  assert.equal(f.runs[1].signal.aborted,true);assert.equal(next.get(WORK,SOURCE)?.state,'paused');
 }finally{await next.dispose();}
 const paused=f.make();try{await paused.start();await tick();assert.equal(f.calls,2);await paused.enqueue(WORK,SOURCE);await until(()=>f.calls===3);}finally{await paused.dispose();}
});
test('two plugin instances serialize ownership, stop through another window and preserve all job records',async()=>{
 const f=fixture(),a=f.make(),b=f.make();try{
  await Promise.all([a.start(),b.start()]);await Promise.all([a.enqueue(WORK,SOURCE),b.enqueue(WORK,SOURCE)]);await until(()=>f.calls===1);
  await b.pause(WORK,SOURCE);await a.refresh();await until(()=>f.runs[0].signal.aborted);
  assert.equal(a.get(WORK,SOURCE)?.state,'paused');assert.equal(f.calls,1);
 }finally{await Promise.all([a.dispose(),b.dispose()]);}
});
test('unknown job versions are preserved and block auto resume and new writes',async()=>{
 const f=fixture(),unknown={schema:2,future:{retain:true}};f.data.set(PDF_JOBS_KEY,unknown);const jobs=f.make();
 try{await assert.rejects(jobs.start(),/保留/);await assert.rejects(jobs.enqueue(WORK,SOURCE));assert.deepEqual(f.data.get(PDF_JOBS_KEY),unknown);assert.equal(f.calls,0);}finally{await jobs.dispose();}
});
test('a queued original cannot silently change to another file on resume',async()=>{
 const f=fixture(),a=f.make();await a.start();await a.enqueue(WORK,SOURCE);await until(()=>f.calls===1);await a.pause(WORK,SOURCE);await a.dispose();
 f.pdf.inspect=async()=>({...info,sha256:'c'.repeat(64)});
 const b=f.make();try{await b.start();await assert.rejects(b.enqueue(WORK,SOURCE),/原件.*变化/);assert.equal(b.get(WORK,SOURCE)?.state,'paused');assert.equal(f.calls,1);}finally{await b.dispose();}
});
test('preparation error is retained, never retried automatically',async()=>{
 const f=fixture();f.pdf.prepareDocument=async()=>{throw Error('synthetic OCR failed');};const a=f.make();
 await a.start();await a.enqueue(WORK,SOURCE);await until(()=>a.get(WORK,SOURCE)?.state==='error');await a.dispose();
 const b=f.make();try{await b.start();assert.equal(b.get(WORK,SOURCE)?.state,'error');assert.match(b.get(WORK,SOURCE)?.error??'',/synthetic/);}finally{await b.dispose();}
});
test('host exit suspends execution before native identity APIs disappear; cancelling exit resumes the same intent',async()=>{
 const f=fixture(),jobs=f.make();try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  jobs.setHostExiting(true);await until(()=>f.runs[0].signal.aborted);
  await jobs.refresh();await tick();assert.equal(f.calls,1);assert.equal(jobs.get(WORK,SOURCE)?.state,'running');
  jobs.setHostExiting(false);await until(()=>f.calls===2);
  await jobs.pause(WORK,SOURCE);jobs.setHostExiting(true);jobs.setHostExiting(false);await tick();
  assert.equal(f.calls,2);assert.equal(jobs.get(WORK,SOURCE)?.state,'paused');
 }finally{await jobs.dispose();}
});
test('native exit progress and window lifecycle hold OCR without modifying host UI or reviving explicit pauses',async()=>{
 const f=fixture(),jobs=f.make(),dom=new JSDOM('<main></main>'),guard=new ReaderPdfHostLifecycle(jobs,dom.window.document);
 try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  const exit=dom.window.document.createElement('div');exit.id='exitProgress';exit.textContent='native host UI';dom.window.document.body.append(exit);
  await until(()=>f.runs[0].signal.aborted);assert.equal(exit.textContent,'native host UI');assert.equal(jobs.suspended,true);
  exit.remove();await until(()=>f.calls===2);
  dom.window.dispatchEvent(new dom.window.Event('beforeunload'));dom.window.document.body.append(dom.window.document.createElement('aside'));await tick();
  assert.equal(jobs.suspended,true);assert.equal(f.runs[1].signal.aborted,true);
  dom.window.dispatchEvent(new dom.window.Event('pageshow'));await until(()=>f.calls===3);
  await jobs.pause(WORK,SOURCE);dom.window.document.body.append(exit);await tick();exit.remove();await tick();assert.equal(f.calls,3);
 }finally{guard.dispose();dom.window.close();await jobs.dispose();}
});
test('closing Reader detaches its UI without cancelling OCR, reopened panel can pause the same job',async()=>{
 const f=fixture(),jobs=f.make(),dom=new JSDOM('<main></main>');
 const whole=new ReaderPdfWhole({...f.pdf,readPreparedDocument:async()=>null} as any,{subscribe:()=>()=>{},activity:()=>undefined,current:async()=>null,estimate:()=>10,describe:async()=>({total:10,sections:10,concurrency:1,legacy:false})} as any,jobs);
 let panel:ReaderPdfWholePanel|undefined;
 const mount=()=>new ReaderPdfWholePanel({element:dom.window.document.querySelector('main')!,service:whole,workId:WORK,sourceId:SOURCE,current:()=>true,changed:()=>{}});
 try{
  panel=mount();await panel.activate();(dom.window.document.querySelector('[data-whole-prepare]') as HTMLButtonElement).click();await until(()=>f.calls===1);
  panel.dispose();assert.equal(f.runs[0].signal.aborted,false);
  f.runs[0].progress({stage:'ocr',page:251,completed:250,total:405,cached:false});
  panel=mount();await panel.activate();assert.match(dom.window.document.querySelector('[data-whole-status]')!.textContent!,/250\/405/);
  assert.equal((dom.window.document.querySelector('[data-whole-analyze]') as HTMLButtonElement).disabled,true);
  (dom.window.document.querySelector('[data-whole-stop]') as HTMLButtonElement).click();await until(()=>f.runs[0].signal.aborted);
  assert.match(dom.window.document.querySelector('[data-whole-status]')!.textContent!,/已暂停/);assert.equal(f.calls,1);
 }finally{panel?.dispose();dom.window.close();await jobs.dispose();}
});
test('completed progress alone cannot grant a ready document or trigger model analysis',async()=>{
 const f=fixture(),jobs=f.make(),dom=new JSDOM('<main></main>');let modelCalls=0;
 const whole=new ReaderPdfWhole({...f.pdf,readPreparedDocument:async()=>null} as any,{subscribe:()=>()=>{},activity:()=>undefined,current:async()=>null,start:async()=>{modelCalls++;},estimate:()=>1,describe:async()=>({total:1,sections:1,concurrency:1,legacy:false})} as any,jobs);
 const panel=new ReaderPdfWholePanel({element:dom.window.document.querySelector('main')!,service:whole,workId:WORK,sourceId:SOURCE,current:()=>true,changed:()=>{}});
 try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);f.runs[0].finish();await until(()=>jobs.get(WORK,SOURCE)?.state==='completed');
  await panel.activate();await tick();assert.equal(panel.ready,undefined);assert.equal(modelCalls,0);
  assert.equal((dom.window.document.querySelector('[data-whole-analyze]') as HTMLButtonElement).disabled,true);
 }finally{panel.dispose();dom.window.close();await jobs.dispose();}
});
test('processing dialog opens the bound material and its close leaves preparation running',async()=>{
 const f=fixture(),jobs=f.make(),dom=new JSDOM('<main></main>');const opens:string[][]=[];
 try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  const dialog=new ReaderPdfJobsPanel(jobs,dom.window.document,'synthetic',async(w,s)=>{opens.push([w,s]);});
  const open=Array.from(dom.window.document.querySelectorAll('button')).find(b=>b.textContent==='打开阅读')!;open.click();await tick();
  assert.deepEqual(opens,[[WORK,SOURCE]]);assert.equal(dialog.closed,true);assert.equal(f.runs[0].signal.aborted,false);
 }finally{dom.window.close();await jobs.dispose();}
});
for(const scenario of ['temporary source transition','explicit pause'] as const)test('prepared whole PDF resumes validation after '+scenario,async()=>{
 const f=fixture(),jobs=f.make(),dom=new JSDOM('<main></main>');let current=true,reads=0,models=0,release!:(value:any)=>void;
 const pending=new Promise<any>(r=>release=r);
 const doc=await assembleDocument(info,Array.from({length:405},(_,i)=>{const text='Authored page '+(i+1)+'.';return {page:i+1,text,textDigest:createHash('sha256').update(text).digest('hex'),method:'text'};}));
 const whole=new ReaderPdfWhole({...f.pdf,readPreparedDocument:async()=>{reads++;return reads===1?pending:doc;}} as any,{subscribe:()=>()=>{},activity:()=>undefined,current:async()=>null,estimate:()=>3,describe:async()=>({total:3,sections:3,concurrency:1,legacy:false}),start:async()=>{models++;}} as any,jobs);
 const panel=new ReaderPdfWholePanel({element:dom.window.document.querySelector('main')!,service:whole,workId:WORK,sourceId:SOURCE,current:()=>current,changed:()=>{}});
 try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);f.runs[0].finish();await until(()=>jobs.get(WORK,SOURCE)?.state==='completed');
  await panel.activate();await until(()=>reads===1);
  if(scenario==='temporary source transition')current=false;else panel.pause();
  release(doc);await tick();await jobs.refresh();await tick();assert.equal(reads,1);assert.equal(panel.ready,undefined);assert.equal(models,0);
  assert.equal((dom.window.document.querySelector('[data-whole-analyze]') as HTMLButtonElement).disabled,true);
  if(scenario==='temporary source transition'){current=true;await jobs.refresh();}else await panel.activate();
  await until(()=>reads===2);await tick();
  assert.match(dom.window.document.querySelector('[data-whole-status]')!.textContent!,/全部页面已准备/);
  assert.equal((dom.window.document.querySelector('[data-whole-analyze]') as HTMLButtonElement).disabled,false);assert.equal(models,0);
 }finally{release(doc);panel.dispose();dom.window.close();await jobs.dispose();}
});
test('an empty queue stays quiet and eventually detects a missed remote update',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']});
 const f=fixture(),jobs=f.make();let reads=0;
 const original=f.storage.loadData;
 f.storage.loadData=k=>{reads++;return original(k);};
 try{
  await jobs.start();const initial=reads;assert.ok(initial>=1);
  for(let i=0;i<10;i++){t.mock.timers.tick(2000);await tick();}
  assert.equal(reads,initial,'idle polling should sleep');
  t.mock.timers.tick(12000);await tick();assert.ok(reads>initial,'a missed signal must not hide the queue forever');
 }finally{await jobs.dispose();}
});
test('progress bursts do not repaint every cached page or lose the terminal state',async()=>{
 const f=fixture(),jobs=f.make();const draws:string[]=[];
 try{
  await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  jobs.subscribe(rows=>draws.push(rows[0].state));
  for(let page=1;page<=405;page++)f.runs[0].progress({stage:'ready',completed:page,page,total:405,cached:true});
  assert.equal(jobs.get(WORK,SOURCE)?.completed,405);
  assert.ok(draws.length<12,'paint rate is independent of cached page count');
  f.runs[0].finish();await until(()=>draws.at(-1)==='completed');
  assert.equal(jobs.get(WORK,SOURCE)?.cached,405);
 }finally{await jobs.dispose();}
});

test('overview follows existing PDF progress and cannot pause or restart a replacement run',async()=>{
 const f=fixture(),jobs=f.make(),tasks=new ReaderAiTasks(jobs);
 const states:string[]=[],off=tasks.observe(()=>{states.push(tasks.list()[0]?.state);});
 try{
  await jobs.start();await jobs.enqueue(WORK,SOURCE);await until(()=>f.calls===1);
  f.runs[0].progress({stage:'ready',page:19,completed:19,total:405,cached:false});
  const [row]=tasks.list(),run=tasks.target(row.id,'pause').operationId!;
  assert.equal(row.kind,'pdf');assert.equal(row.done,19);assert.equal(row.total,405);
  assert.doesNotMatch(JSON.stringify(row),/assets|sha256|assetPath/);
  await jobs.pause(WORK,SOURCE,run);
  assert.equal(tasks.target(row.id,'resume').operationId,run);
  await jobs.enqueue(WORK,SOURCE,run);await until(()=>f.calls===2);
  assert.throws(()=>tasks.target(row.id));
  await assert.rejects(jobs.pause(WORK,SOURCE,run),/任务已变化.*「AI 任务」/);
  await assert.rejects(jobs.enqueue(WORK,SOURCE,run),/任务已变化.*「AI 任务」/);
  assert.equal(f.runs[1].signal.aborted,false);assert.equal(f.calls,2);
  assert.ok(states.includes('paused'));off();const count=states.length;
  f.runs[1].finish();await until(()=>jobs.get(WORK,SOURCE)?.state==='completed');
  assert.equal(states.length,count);assert.equal(tasks.list()[0].state,'done');
 }finally{off();tasks.dispose();await jobs.dispose();}
});

test('overview bounds completed PDF rows without hiding unfinished tasks or shrinking the original ledger',async()=>{
 const f=fixture(),jobs=f.make(),tasks=new ReaderAiTasks(jobs);
 const records=Array.from({length:70},(_,index)=>({
  info:{...info,sourceDocumentId:'20261205000000-'+String(index).padStart(7,'0')},
  runId:crypto.randomUUID(),state:index===0?'paused':'completed',stage:'ready',completed:index===0?2:405,
  page:2,cached:0,ocr:0,elapsedMs:1200,updatedAt:index,error:''
 }));
 f.data.set(PDF_JOBS_KEY,{schema:1,jobs:records});
 try{
  await jobs.start();
  const list=tasks.list();assert.equal(list.length,13);assert.equal(list[0].state,'paused');
  assert.equal(list[1].updatedAt,69);assert.equal(list.at(-1)?.updatedAt,58);
  assert.equal(jobs.list().length,70);assert.equal(f.calls,0);
  assert.throws(()=>tasks.target(list[0].id+'-stale','resume'));
 }finally{tasks.dispose();await jobs.dispose();}
});
