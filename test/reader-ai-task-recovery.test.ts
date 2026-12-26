import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import {WorkbenchActionCenter} from '../src/work/action-center.ts';
import {drainLocal} from '../src/work/local-journal.ts';
import type {ReaderArticleDocument} from '../src/reader/document-analysis-service.ts';
import type {ReaderAiRun} from '../src/reader/ai-store.ts';
import type {WorkMapDraft} from '../src/reader/work-map-types.ts';
import type {ReviewRun} from '../src/reader/review-types.ts';

const w='20261205000000-work001',s='20261205000000-book001',ws='20261205000000-rdr0001',job='a'.repeat(64);
const book=(source=s):ReaderArticleDocument=>({
 analysisVersion:2,workId:w,sourceDocumentId:source,fileName:'sensitive title',text:'sensitive material',digest:'b'.repeat(64),sha256:'c'.repeat(64)
});
function fixture(){
 let data:unknown,reads=0,writes=0;
 const store={loadData(){reads++;return structuredClone(data);},saveData(_:string,value:unknown){writes++;data=structuredClone(value);}};
 const labels=async(ids:string[])=>new Map(ids.map(id=>[id,{title:id===w?'合成工作区':'合成资料'}]));
 const session=()=>new ReaderAiTasks(undefined,store);
 return {store,session,labels,get writes(){return writes;},get reads(){return reads;},get data(){return data;},seed(v:unknown){data=v;}};
}
const running={state:'running',startedAt:1} as const;
test('reboot loads one bounded ID index on demand, keeps live progress private and never claims a worker survived',async()=>{
 const f=fixture(),first=f.session();
 first.work(w,'sensitive work');first.list();assert.equal(f.reads,0);
 first.analysis(book(),true,1,running,job);
 await drainLocal(f.store);assert.equal(f.writes,1);
 for(let i=0;i<120;i++)first.analysis(book(),true,1,{...running,progress:{phase:'section',completed:i,total:120,cached:false,model:'sensitive model',active:2}},job);
 await drainLocal(f.store);assert.equal(f.writes,1);
 first.dispose();
 const next=f.session();assert.deepEqual(next.list(),[]);assert.equal(f.reads,1);
 let batches=0;
 await next.restore(async ids=>{batches++;assert.deepEqual(ids.sort(),[w,s].sort());return f.labels(ids);});
 assert.equal(batches,1);assert.equal(f.reads,2);assert.equal(f.writes,1);
 assert.doesNotMatch(JSON.stringify(f.data),/sensitive|running|title/i);
 const [item]=next.list();assert.equal(item.state,'pending');assert.equal(item.workTitle,'合成工作区');assert.equal(item.sourceTitle,'合成资料');
 assert.equal(next.target(item.id).jobId,job);assert.equal(next.target(item.id).attempt,undefined);
 assert.throws(()=>next.target(item.id,'pause'));assert.throws(()=>next.target(item.id,'resume'));
 next.analysis(book(),true,1,running,job);
 assert.equal(next.list().length,1);assert.equal(next.list()[0].state,'running');assert.throws(()=>next.target(item.id));
 next.analysis(book(),true,1,{state:'complete',startedAt:1},job);
 await drainLocal(f.store);
 const last=f.session();await last.restore(f.labels);assert.deepEqual(last.list(),[]);
});

test('a late or replaced read cannot shadow current work, publish to a disposed tab or pollute another window',async()=>{
 const f=fixture(),first=f.session();
 first.analysis(book(),false,1,running,job);await drainLocal(f.store);
 const next=f.session();
 let resolve!:()=>void,started!:()=>void;
 const begin=new Promise<void>(r=>started=r),gate=new Promise<void>(r=>resolve=r);
 const loading=next.restore(async ids=>{started();await gate;return f.labels(ids);});
 await begin;
 next.analysis(book(),false,1,running,'d'.repeat(64));
 first.analysis(book(),false,1,{state:'complete',startedAt:1},job);
 resolve();await loading;await drainLocal(f.store);
 assert.equal(next.list().length,1);assert.equal(next.list()[0].state,'running');
 const later=f.session();await later.restore(f.labels);
 assert.equal(later.target(later.list()[0].id).jobId,'d'.repeat(64));
 const closed=f.session(),late=closed.restore(f.labels);closed.dispose();await late;
 assert.deepEqual(closed.list(),[]);
});

test('restores exact map, source-bound question and review routes, drops terminal jobs and skips unbound questions',async()=>{
 const f=fixture(),first=f.session(),chat=crypto.randomUUID();
 const q={scope:{documentId:s,kind:'document',title:'private quote'},question:'private user text',attemptId:crypto.randomUUID()} as ReaderAiRun;
 const map={state:'pending',workId:w,sourceDocumentId:s,workspaceId:ws,sourceTitle:'private title',operationId:crypto.randomUUID()} as WorkMapDraft;
 const review={state:'pending',workId:w,sourceId:s,workspaceId:ws,sourceTitle:'private title',operationId:crypto.randomUUID()} as ReviewRun;
 first.question(w,chat,q,'running');
 first.question(w,crypto.randomUUID(),{...q,scope:{kind:'none',documentId:null,title:'private',digest:null}},'pending');
 first.map(map,'waiting');first.review(review,false,'request');await drainLocal(f.store);
 assert.doesNotMatch(JSON.stringify(f.data),/private/);
 const next=f.session();await next.restore(f.labels);
 const rows=next.list();assert.equal(rows.length,3);
 assert.deepEqual(rows.map(row=>next.target(row.id).operationId).sort(),[q.attemptId,map.operationId,review.operationId].sort());
 next.forgetQuestion(w,chat);next.discardMap(w,map.operationId);
 next.review({...review,state:'ready',cards:[]},false);
 await drainLocal(f.store);
 const later=f.session();await later.restore(f.labels);assert.equal(later.list().length,0);
});

test('bounded recovery rejects malformed data before source lookup and never overwrites it',async()=>{
 const f=fixture(),first=f.session();
 for(let i=0;i<70;i++)first.analysis(book('20261205000000-'+String(i).padStart(7,'0')),true,i,running,job);
 await drainLocal(f.store);
 const next=f.session();await next.restore(f.labels);
 assert.equal(next.list().length,24);
 assert.ok(JSON.stringify(f.data).length<9500);
 const hidden=f.session();await hidden.restore(async()=>new Map());assert.deepEqual(hidden.list(),[]);
 const bad={version:1,items:[{sourceId:'../../'}]};f.seed(bad);
 await assert.rejects(f.session().restore(async()=>{assert.fail('unexpected document lookup');}));
 const partial=f.session();partial.analysis(book(),true,1,running,job);await drainLocal(f.store);
 assert.equal(partial.list().length,1);assert.deepEqual(f.data,bad);
});

test('opening shortcuts does not touch the task index, and recovery failure keeps usable live actions',async()=>{
 const dom=new JSDOM('<body></body>'),doc=dom.window.document;
 let loads=0;
 const center=new WorkbenchActionCenter({doc,name:'test',shortcuts:[],tasks:()=>[{id:'live',kind:'x',state:'running',title:'正在运行',detail:''}],
  works:async()=>[],observe:()=>()=>{},report:()=>{},closed:()=>{},restoreTasks:async()=>{loads++;throw Error('private');}},'actions');
 assert.equal(loads,0);center.show('tasks');await new Promise(r=>setImmediate(r));
 assert.equal(loads,1);assert.match(doc.body.textContent!,/正在运行/);assert.match(doc.querySelector('footer')!.textContent!,/上次/);
 assert.doesNotMatch(doc.body.textContent!,/private/);center.dispose();dom.window.close();
});

test('removing an old shortcut leaves the worker and unrelated routes alone',async()=>{
 const f=fixture(),first=f.session();
 first.analysis(book(),true,1,running,job);first.analysis(book(ws),true,2,running,job);
 await drainLocal(f.store);
 const next=f.session();await next.restore(f.labels);
 const row=next.list().find(t=>t.sourceId===s)!;
 next.dismiss(row.id);assert.throws(()=>next.target(row.id));await drainLocal(f.store);
 assert.equal(first.list().length,2);
 const reopened=f.session();await reopened.restore(f.labels);assert.deepEqual(reopened.list().map(t=>t.sourceId),[ws]);
});
