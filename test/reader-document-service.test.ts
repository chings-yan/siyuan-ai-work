import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderDocumentAnalysisService} from '../src/reader/document-analysis-service.ts';
import {assembleDocument} from '../src/reader/pdf-document.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const agent={agentId:'reader',profile:'synthetic',connectionId:'hermes-a2a-local',installId:null,name:'Synthetic',identity:'a'.repeat(64)};
async function fixture(){
 const data=new Map<string,any>(),calls:any[]=[],receipts=new Map<string,any>();
 const pages=Array.from({length:451},(_,i)=>{const text=`第 ${i+1} 页独立论述。`+'条件和证据。'.repeat(40);return {page:i+1,text,textDigest:hash(text),method:'text' as const};});
 const doc=await assembleDocument({workId:'20261204000000-work001',sourceDocumentId:'20261204000000-source1',attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'synthetic.pdf',primary:true,sha256:'b'.repeat(64),bytes:500,pageCount:451},pages);
 const state={lose:false,inspect:0,allowed:true,breakPointer:false};
 const options={storage:{loadData:(k:string)=>structuredClone(data.get(k)),saveData:(k:string,v:any)=>{if(state.breakPointer&&k.includes('-current-'))throw Error('pointer interrupted');data.set(k,structuredClone(v));}},config:()=>({bridgeUrl:'http://127.0.0.1:13296',capabilityToken:'synthetic-capability'}),
  pdf:{readPreparedDocument:async()=>doc,checkDocumentBinding:async()=>{if(!state.allowed)throw Error('revoked');}},preferredAgent:async()=>agent,withWriter:async<T>(_:string,run:()=>Promise<T>)=>run(),
  client:()=>({documentAgents:async()=>({data:{documentVersions:[1],agents:[agent]}}),
   startDocumentRun:async(b:any)=>{calls.push(b);const input=JSON.parse(b.text),p=input.kind==='section'?input.passages.at(-1):null;
    const result={version:1,summary:'合成连续阅读结果',claims:p?[{text:'本段的条件',kind:'claim',support:[{id:p.id,quote:p.text.slice(0,25)}]}]:input.children.flatMap((c:any)=>c.claims).slice(-8),unresolved:[]};
    const {text,sourceTitle,...key}=b;const r={...key,workId:doc.workId,agent,contextId:'document-'+b.operationId,taskId:'task-'+b.operationId,state:'complete',output:JSON.stringify(result)};receipts.set(b.operationId,r);
    if(state.lose){state.lose=false;throw Error('response lost');}return {data:r};},
   inspectDocumentRun:async(b:any)=>{state.inspect++;return {data:receipts.get(b.operationId)};}})};
 return {service:new ReaderDocumentAnalysisService(options as any),options,state,doc,data,calls};
}
test('451-page analysis submits every passage, recursively merges and reopens without new paid work',async()=>{
 const h=await fixture();try{const job=await h.service.analyze(h.doc);assert.equal(job.state,'complete');assert.equal(h.calls.length,h.service.estimate(h.doc));
  const pages=new Set(h.calls.filter(c=>c.documentStage==='section').flatMap(c=>JSON.parse(c.text).passages.map((p:any)=>p.page)));
  assert.equal(pages.size,451);assert.ok(pages.has(226)&&pages.has(451));assert.ok(h.calls.some(c=>c.documentStage==='merge'));
  const count=h.calls.length;assert.equal((await h.service.current(h.doc))?.jobId,job.jobId);await h.service.analyze(h.doc);assert.equal(h.calls.length,count);
 }finally{h.service.dispose();}
});
test('lost reply survives service restart and inspects the same operation instead of submitting again',async()=>{
 const h=await fixture();h.state.lose=true;await assert.rejects(h.service.analyze(h.doc),/response lost/);h.service.dispose();
 const next=new ReaderDocumentAnalysisService(h.options as any);try{await next.analyze(h.doc);assert.equal(h.state.inspect,1);assert.equal(new Set(h.calls.map(c=>c.operationId)).size,h.calls.length);assert.equal(h.calls.length,next.estimate(h.doc));}finally{next.dispose();}
});
test('completed job repairs only its missing publication pointer without regenerating; revoked ownership stops reuse',async()=>{
 const h=await fixture();try{h.state.breakPointer=true;await assert.rejects(h.service.analyze(h.doc),/pointer interrupted/);const count=h.calls.length;
  h.state.breakPointer=false;await h.service.analyze(h.doc);assert.equal(h.calls.length,count);assert.equal((await h.service.current(h.doc))?.state,'complete');
  h.state.allowed=false;await assert.rejects(h.service.analyze(h.doc),/revoked/);
 }finally{h.service.dispose();}
});

test('new negotiated analyses use two bounded workers, retain order and restore without extra requests',async()=>{
 const h=await fixture();const original=h.options.client();let active=0,peak=0;
 const fastAgent={...agent,agentId:'reader-api',connectionId:'reader-model-api'};
 h.options.preferredAgent=async()=>fastAgent;
 h.options.client=()=>({...original,documentAgents:async()=>({data:{documentVersions:[1,2],analysisPlans:['balanced-v2'],agents:[fastAgent]}}),
  startDocumentRun:async(b:any)=>{active++;peak=Math.max(peak,active);await new Promise(resolve=>setTimeout(resolve,b.documentStage==='section'?10:1));try{const r=await original.startDocumentRun(b);r.data.agent=fastAgent;return r;}finally{active--;}}});
 const service=new ReaderDocumentAnalysisService(h.options as any);
 try{await service.analyze(h.doc);assert.equal(peak,2);assert.equal(active,0);assert.ok(h.calls.length<15);
  const sections=h.calls.filter(c=>c.documentStage==='section');assert.ok(sections.every(c=>JSON.parse(c.text).plan==='balanced-v2'));
  assert.equal(new Set(sections.flatMap(c=>JSON.parse(c.text).passages.map((p:any)=>p.page))).size,451);
  const before=h.calls.length;await service.analyze(h.doc);assert.equal(h.calls.length,before);
 }finally{service.dispose();h.service.dispose();}
});

test('enabling faster plans cannot replace an old uncertain operation or repartition its paid work',async()=>{
 const h=await fixture();h.state.lose=true;await assert.rejects(h.service.analyze(h.doc),/response lost/);
 const first=h.calls[0].operationId;h.service.dispose();const original=h.options.client();
 h.options.client=()=>({...original,documentAgents:async()=>({data:{documentVersions:[1],analysisPlans:['balanced-v2'],agents:[agent]}})});
 const service=new ReaderDocumentAnalysisService(h.options as any);
 try {const plan=await service.describe(h.doc);assert.equal(plan.legacy,true);await service.analyze(h.doc);
  assert.equal(h.state.inspect,1);assert.equal(h.calls.filter(c=>c.operationId===first).length,1);
  assert.ok(h.calls.every(c=>JSON.parse(c.text).plan===undefined));
 }finally{service.dispose();}
});

test('parallel failure drains launched work and resumes original receipts without resubmitting paid sections',async()=>{
 const h=await fixture(),original=h.options.client(),fastAgent={...agent,agentId:'reader-api',connectionId:'reader-model-api'};
 let active=0,lose=true;h.options.preferredAgent=async()=>fastAgent;
 const client={...original,documentAgents:async()=>({data:{documentVersions:[1,2],analysisPlans:['balanced-v2'],agents:[fastAgent]}}),
  startDocumentRun:async(b:any)=>{active++;try{await new Promise(resolve=>setTimeout(resolve,10));const r=await original.startDocumentRun(b);r.data.agent=fastAgent;
    if(lose){lose=false;throw Error('lost parallel reply');}return r;}finally{active--;}}
 };
 h.options.client=()=>client;const service=new ReaderDocumentAnalysisService(h.options as any);
 try{await assert.rejects(service.analyze(h.doc),/lost parallel reply/);assert.equal(active,0);assert.equal(h.calls.length,2,'no queued work should start after the error');
  const ids=h.calls.map(c=>c.operationId);await service.analyze(h.doc);assert.equal(h.state.inspect,1);
  for(const id of ids)assert.equal(h.calls.filter(c=>c.operationId===id).length,1);
  const count=h.calls.length;
  h.options.client=()=>({...client,documentAgents:async()=>({data:{documentVersions:[1,2],agents:[fastAgent]}})});
  await assert.rejects(service.analyze(h.doc),/配套 Bridge/);assert.equal(h.calls.length,count,'a downgraded Bridge must not launch a replacement job');
 }finally{service.dispose();h.service.dispose();}
});

test('plugin-owned analysis survives observer removal and coalesces duplicate starts',{timeout:10000},async()=>{
 const h=await fixture(),client=h.options.client();let release!:()=>void,arrived!:()=>void;
 const gate=new Promise<void>(r=>release=r),entered=new Promise<void>(r=>arrived=r);
 h.options.client=()=>({...client,startDocumentRun:async(b:any)=>{arrived();await gate;return client.startDocumentRun(b);}});
 const service=new ReaderDocumentAnalysisService(h.options as any);let events=0;
 try{
  assert.equal(typeof (service as any).start,'function','analysis needs a plugin-owned start');
  const unsubscribe=(service as any).subscribe(h.doc,()=>events++);
  const first=(service as any).start(h.doc),second=(service as any).start(h.doc);assert.equal(first,second);
  // Actual request entry is the event under test. A fixed number of event-loop
  // turns can finish before WebCrypto when the full suite occupies its workers.
  await entered;
  unsubscribe();const count=events;release();await first;assert.equal(events,count);
  assert.equal((await service.current(h.doc))?.state,'complete');assert.equal((service as any).activity(h.doc)?.state,'complete');
 }finally{release?.();service.dispose();h.service.dispose();}
});
