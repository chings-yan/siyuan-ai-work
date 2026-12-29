import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import type {ReaderArticleDocument} from '../src/reader/document-analysis-service.ts';
import {ReaderAiService} from '../src/reader/ai-service.ts';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {fixture,W,S} from './helpers/reader-ai-fixture.ts';
import {JSDOM} from 'jsdom';

const book=(i:number):ReaderArticleDocument=>({
  analysisVersion:2,workId:'20261205000000-work001',sourceDocumentId:'20261205000000-'+String(i).padStart(7,'0'),
  fileName:'资料 '+i,text:'Private material',digest:'a'.repeat(64),sha256:'b'.repeat(64)
});

test('the overview coalesces updates, keeps running guides and bounds history without retaining private content',async()=>{
 const jobs=new ReaderAiTasks(),doc=book(1);
 let paints=0;
 const off=jobs.observe(()=>{paints++;});
 jobs.analysis(doc,true,1,{state:'running',startedAt:1,progress:{
   phase:'section',completed:8,total:15,cached:false,model:'private model',priority:'private heading',active:2}});
 const [running]=jobs.list();
 for(let i=2;i<=160;i++)jobs.analysis(book(i),false,i,{state:'complete',startedAt:i});
 jobs.work(doc.workId,'工作区');
 await Promise.resolve();
 assert.equal(paints,1);assert.equal(jobs.list().length,48);
 const [stillRunning]=jobs.list();
 assert.equal(stillRunning.kind,'guide');assert.equal(stillRunning.workTitle,'工作区');
 assert.equal(stillRunning.done,8);assert.equal(stillRunning.total,15);
 assert.equal(stillRunning.id,running.id);
 assert.doesNotMatch(JSON.stringify(jobs.list()),/private/i);
 off();
 jobs.analysis(doc,true,161,{state:'running',startedAt:161});
 jobs.analysis(doc,true,1,{state:'error',startedAt:1,error:'sensitive error'});
 assert.equal(jobs.list()[0].state,'running');assert.throws(()=>jobs.target(running.id,'pause'),/「AI 任务」/);
 await Promise.resolve();assert.equal(paints,1);jobs.dispose();assert.deepEqual(jobs.list(),[]);
});


test('reader questions follow the original Hermes receipt, retain native stop and reveal only the intended chat',async()=>{
 const f=await fixture(),jobs=new ReaderAiTasks(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
 const service=new ReaderAiService({...f.serviceOptions,store:f.store,aiTasks:jobs});
 const root=dom.window.document.querySelector('main')!;
 let panel:ReaderAiPanel|undefined;
 try{
  const chat=await service.create(W,'serve-local');
  await service.draft(W,chat.id,'a private question');
  let entered!:()=>void,release!:()=>void;
  const ready=new Promise<void>(resolve=>entered=resolve);
  f.gate=()=>new Promise<void>(resolve=>{release=resolve;entered();});
  const first=service.send(W,chat.id,S,'document');await ready;
  const [row]=jobs.list();
  assert.equal(row.kind,'question');assert.equal(row.state,'running');assert.equal(row.canPause,false);
  assert.equal(service.view(chat.id).canStop,true);assert.equal(f.calls.length,1);
  try{
   assert.throws(()=>jobs.target(row.id,'resume'),/「AI 任务」/);
   await assert.rejects(service.verifyQuestionTask(W,chat.id,'obsolete'),/本次提问已变化.*「AI 任务」/);
  }finally{release();await first;}
  assert.equal(jobs.list()[0].state,'done');assert.equal(jobs.list()[0].id,row.id);
  assert.doesNotMatch(JSON.stringify(jobs.list()),/private question|合成回答|attemptId|chatId/);
  const other=await service.create(W,'serve-local');
  panel=new ReaderAiPanel({element:root,workId:W,service,source:()=>({id:S,title:'合成资料'})});
  await new Promise(resolve=>setTimeout(resolve,40));
  const selected=()=>root.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')!.value;
  assert.equal(selected(),other.id);
  const target=jobs.target(row.id);
  await panel.revealQuestion(target.chatId!,target.operationId!);
  assert.equal(selected(),chat.id);assert.match(root.textContent!,/合成回答/);
  assert.equal(f.calls.length,1);assert.equal(f.stops.length,0);
  await service.lifecycle(W,chat.id,'deleted-local');
  assert.throws(()=>jobs.target(row.id));
 }finally{panel?.dispose();jobs.dispose();service.dispose();f.ai.dispose();dom.window.close();}
});

test('unconfirmed reader send is never retried and questions without an identified material have no jump',async()=>{
 const f=await fixture(),jobs=new ReaderAiTasks();
 const service=new ReaderAiService({...f.serviceOptions,store:f.store,aiTasks:jobs});
 try{
  const chat=await service.create(W,'serve-local');
  f.mode='unknown';
  await service.draft(W,chat.id,'private question');await service.send(W,chat.id,S,'none');
  const [row]=jobs.list();assert.equal(row.state,'pending');assert.equal(row.canOpen,false);
  assert.throws(()=>jobs.target(row.id));
  const restored=new ReaderAiTasks(),next=new ReaderAiService({...f.serviceOptions,store:f.store,aiTasks:restored});
  try{
   await next.history(W,chat.id);assert.equal(restored.list()[0].state,'pending');
   assert.equal(restored.list()[0].canOpen,false);assert.equal(f.calls.length,1);
  }finally{next.dispose();restored.dispose();}
  await service.recover(W,chat.id);
  assert.equal(jobs.list()[0].state,'pending');assert.equal(f.calls.length,1);
  f.mode='complete';f.messages.get(chat.id)!.push({id:'2',role:'assistant',content:'later'});
  await service.recover(W,chat.id);
  assert.equal(jobs.list()[0].state,'done');assert.equal(f.calls.length,1);
 }finally{jobs.dispose();service.dispose();f.ai.dispose();}
});
