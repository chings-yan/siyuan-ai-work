import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderDocumentAnalysisService,type ReaderArticleDocument} from '../src/reader/document-analysis-service.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function fixture(){
 const text=Array.from({length:17},(_,i)=>'# 第'+(i+1)+'章\n本章论点是条件'+(i+1)+'决定结果。'+'这是合成材料。'.repeat(20)).join('\n');
 const doc:ReaderArticleDocument={analysisVersion:2,workId:'20261207000000-work001',sourceDocumentId:'20261207000000-source1',fileName:'合成章节',text,sha256:hash(text),digest:hash(text)};
 const agent={agentId:'reader',connectionId:'hermes-a2a-local',installId:null,identity:'a'.repeat(64),profile:'synthetic',name:'Synthetic'};
 const data=new Map<string,any>(),calls:any[]=[],receipts=new Map<string,any>();let allowed=true;
 let ready!:()=>void;const firstReady=new Promise<void>(r=>ready=r);
 const state={hold:undefined as Promise<void>|undefined,lose:false,plans:['balanced-v2','guided-v3'],inspect:0};
 const options={storage:{loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:any)=>{data.set(k,structuredClone(v));if(v.stage==='section'&&v.state==='complete')ready();}},config:()=>({bridgeUrl:'http://127.0.0.1:13296',capabilityToken:'synthetic'}),article:{readPreparedDocument:async()=>doc,checkDocumentBinding:async()=>{if(!allowed)throw Error('changed source');}},preferredAgent:async()=>agent,withWriter:async<T>(_:string,run:()=>Promise<T>)=>run(),client:()=>({
  documentAgents:async()=>({data:{documentVersions:[1,2],agents:[agent],analysisPlans:state.plans}}),
  startDocumentRun:async(body:any)=>{calls.push(body);const input=JSON.parse(body.text);if(calls.length===2&&state.hold)await state.hold;
   const p=input.passages?.[0],quote=p?.text.split('\n').find((s:string)=>s.startsWith('本章'));
   const result:any={version:1,summary:'合成章节概要',claims:p?[{text:'条件决定结果',kind:'claim',support:[{id:p.id,quote}]}]:input.children.flatMap((c:any)=>c.claims).slice(0,8),unresolved:[]};
   if(input.kind==='section'&&input.plan==='guided-v3')result.guides=[...new Set(input.passages.map((p:any)=>p.sectionIndex))].map(unit=>{const p=input.passages.find((p:any)=>p.sectionIndex===unit),quote=p.text.split('\n').find((s:string)=>s.startsWith('本章'));return {unit,questions:[{question:'第'+unit+'章的条件怎样影响结果？',answer:'需要先确认条件'+unit+'，才能解释这一结果。',support:[{id:p.id,quote}]}]};});
   const {text,sourceTitle,...key}=body,r={...key,workId:doc.workId,agent,contextId:'doc-'+body.operationId,taskId:'task-'+body.operationId,state:'complete',output:JSON.stringify(result)};receipts.set(body.operationId,r);if(state.lose){state.lose=false;throw Error('lost');}return {data:r};},
  inspectDocumentRun:async(b:any)=>{state.inspect++;return {data:receipts.get(b.operationId)};}})};
 return {doc,data,calls,state,options,firstReady,service:new ReaderDocumentAnalysisService(options as any),revoke:()=>allowed=false};
}
test('completed chapters become readable and testable before the whole book finishes; reopen uses no new AI calls',{timeout:10000},async()=>{
 const h=fixture();let release!:()=>void;h.state.hold=new Promise<void>(r=>release=r);
 try{const running=h.service.start(h.doc);await h.firstReady;const partial=await h.service.study(h.doc);
  assert.equal(partial?.readyBatches,1);assert.equal(partial?.chapters.filter(c=>c.ready).length,8);assert.equal(partial?.chapters[0].questions[0].question,'第1章的条件怎样影响结果？');assert.equal(partial?.complete,false);
  release();await running;const done=await h.service.study(h.doc);assert.equal(done.chapters.length,17);assert.ok(done.chapters.every(c=>c.ready&&c.questions.length===1));
  const count=h.calls.length;const reopen=new ReaderDocumentAnalysisService(h.options as any);assert.deepEqual(await reopen.study(h.doc),done);assert.equal(h.calls.length,count);reopen.dispose();
  h.revoke();await assert.rejects(h.service.study(h.doc),/changed source/);
 }finally{release?.();h.service.dispose();}
});
test('guide preparation preserves uncertain legacy operation and only adds guides explicitly after it completes',async()=>{
 const h=fixture();h.state.plans=['balanced-v2'];h.state.lose=true;
 try{await assert.rejects(h.service.start(h.doc),/lost/);const original=h.calls[0].operationId;h.state.plans.push('guided-v3');
  await h.service.start(h.doc,true);assert.equal(h.state.inspect,1);assert.equal(h.calls.filter(c=>c.operationId===original).length,1);assert.equal((await h.service.study(h.doc)).chapters.length,0);
  const previous=[...h.data.entries()].filter(([k])=>/-s\d+$/.test(k));await h.service.start(h.doc,true);
  assert.equal((await h.service.study(h.doc)).chapters.length,17);for(const [k,v] of previous)assert.deepEqual(h.data.get(k),v);
 }finally{h.service.dispose();}
});
test('an absent guide can be detected before reading a book, scoped to Work, source and material type',async()=>{
 const h=fixture(),{workId,sourceDocumentId:id}=h.doc;
 try{
  const has=(pdf=false)=>h.service.mayHaveGuide(workId,id,pdf);
  assert.equal(await has(),false);assert.equal(await has(true),false);
  const key='reader-article-analysis-current-v1-'+workId+'-'+id;
  h.data.set(key,{invalid:true});assert.equal(await has(),true);assert.equal(await has(true),false);
  assert.equal(await h.service.mayHaveGuide('20261207000000-work002',id,false),false);
  assert.equal(await h.service.mayHaveGuide(workId,'20261207000000-source2',false),false);
  await assert.rejects(h.service.study(h.doc),/记录损坏/);
  h.data.delete(key);h.data.set('reader-pdf-analysis-active-v1-'+workId+'-'+id,{});
  assert.equal(await has(),false);assert.equal(await has(true),true);
  assert.equal(h.calls.length,0);
 }finally{h.service.dispose();}
});

test('lost fetch after accepting a chapter inspects the same receipt without sending the text twice',async()=>{
 const h=fixture(),client=h.options.client(),original=client.startDocumentRun;let lost='';
 client.startDocumentRun=async body=>{const value=await original(body);if(!lost){lost=body.operationId;throw TypeError('Failed to fetch');}return value;};
 h.options.client=()=>client;
 try{
  await h.service.start(h.doc,true);
  assert.equal(h.calls.filter(c=>c.operationId===lost).length,1);assert.equal(h.state.inspect,1);
  assert.ok((await h.service.study(h.doc)).complete);
 }finally{h.service.dispose();}
});

test('persistent fetch interruption retains the partial guide and resumes through inspection, not a fresh paid request',async()=>{
 const h=fixture(),client=h.options.client(),original=client.startDocumentRun,inspect=client.inspectDocumentRun;
 let lost='',offline=true,checks=0;
 client.startDocumentRun=async body=>{const value=await original(body);if(h.calls.length===2){lost=body.operationId;throw TypeError('Failed to fetch');}return value;};
 client.inspectDocumentRun=async key=>{checks++;assert.equal(key.operationId,lost);if(offline)throw TypeError('Failed to fetch');return inspect(key);};
 h.options.client=()=>client;
 try{
  await assert.rejects(h.service.start(h.doc,true),/核对|连接/);
  assert.ok(checks>0&&checks<=2);assert.equal(h.calls.length,2);
  assert.doesNotMatch(h.service.activity(h.doc)?.error??'',/Failed to fetch/);
  assert.equal((await h.service.study(h.doc)).chapters.filter(c=>c.ready).length,8);
  offline=false;await h.service.start(h.doc,true);
  assert.ok((await h.service.study(h.doc)).complete);assert.equal(h.calls.filter(c=>c.operationId===lost).length,1);
 }finally{h.service.dispose();}
});

test('an unavailable receipt right after a transport loss cannot trigger a second submit',async()=>{
 const h=fixture(),client=h.options.client(),original=client.startDocumentRun;
 const {BridgeError}=await import('../src/bridge.ts');
 client.startDocumentRun=async body=>{await original(body);throw TypeError('Failed to fetch');};
 client.inspectDocumentRun=async()=>{throw new BridgeError('暂无回执',404,'reader_map_not_found');};
 h.options.client=()=>client;
 try{
  await assert.rejects(h.service.start(h.doc,true),/核对原请求/);
  const pending=[...h.data.values()].find(x=>x.stage==='section');
  assert.equal(pending.state,'pending');assert.equal(pending.operationId,h.calls[0].operationId);assert.equal(h.calls.length,1);
 }finally{h.service.dispose();}
});
test('continuing refuses a mismatched job identity before any step or journal write',async()=>{
 const h=fixture();
 try{
  await assert.rejects(h.service.start(h.doc,true,undefined,'b'.repeat(64)),/切回原模型/);
  assert.equal(h.calls.length,0);assert.equal(h.data.size,0);
 }finally{h.service.dispose();}
});
test('catalog transport retry is bounded, cancellation does not submit, HTTP refusals are never retried',async()=>{
 const {retryAnalysisRead,catalogInterrupted}=await import('../src/reader/analysis-connection.ts');
 const {BridgeError}=await import('../src/bridge.ts');
 const abort=new AbortController();let calls=0;
 await assert.rejects(retryAnalysisRead(async()=>{calls++;throw TypeError('Failed to fetch');},abort.signal,catalogInterrupted,()=>abort.abort()),{name:'AbortError'});
 assert.equal(calls,1);
 const http=new BridgeError('Failed to fetch',403,'auth_failed');
 await assert.rejects(retryAnalysisRead(async()=>{calls++;throw http;},new AbortController().signal,catalogInterrupted),e=>e===http);
 assert.equal(calls,2);
 let attempts=0;
 await assert.rejects(retryAnalysisRead(async()=>{attempts++;throw TypeError('Failed to fetch');},new AbortController().signal,catalogInterrupted),/阅读服务/);
 assert.equal(attempts,2);
});
