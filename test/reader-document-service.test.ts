import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderDocumentAnalysisService} from '../src/reader/document-analysis-service.ts';
import {assembleDocument} from '../src/reader/pdf-document.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const agent={agentId:'reader',profile:'synthetic',connectionId:'hermes-a2a-local',installId:null,name:'Synthetic',identity:'a'.repeat(64)};

test('learning upgrade is explicit, keeps the previous completed job and reuses the new guide on subsequent reads',async()=>{
 const h=await fixture(),original=h.options.client();let plans=['balanced-v2','guided-v3'];
 h.options.client=()=>({...original,documentAgents:async()=>({data:{documentVersions:[1,2],analysisPlans:plans,agents:[agent]}}),
  startDocumentRun:async(b:any)=>{const reply=await original.startDocumentRun(b),input=JSON.parse(b.text);
   if(input.kind==='section'){
    const result=JSON.parse(reply.data.output),p=input.passages[0];result.guides=[{unit:p.page,questions:[{question:'本段的核心条件是什么？',answer:'核对条件：'+p.text.slice(0,25),support:[{id:p.id,quote:p.text.slice(0,25)}]}]}];reply.data.output=JSON.stringify(result);
   }return reply;
  }});
 try{
  const old=await h.service.analyze(h.doc,{prepareGuides:true}),oldBytes=JSON.stringify(h.data.get('reader-pdf-analysis-job-v1-'+old.jobId)),count=h.calls.length;
  assert.equal(old.plan,'guided-v3');plans=[...plans,'learning-v4'];
  assert.equal((await h.service.analyze(h.doc)).jobId,old.jobId);assert.equal(h.calls.length,count,'opening does not buy a new analysis');
  const next=await h.service.analyze(h.doc,{prepareGuides:true});assert.equal(next.plan,'learning-v4');assert.notEqual(next.jobId,old.jobId);
  assert.equal(JSON.stringify(h.data.get('reader-pdf-analysis-job-v1-'+old.jobId)),oldBytes);
  assert.equal((await h.service.study(h.doc)).learningVersion,'learning-v4');
  const after=h.calls.length;await h.service.analyze(h.doc,{prepareGuides:true});assert.equal(h.calls.length,after,'prepared guide is reused');
 }finally{h.service.dispose();}
});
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
 h.options.client=()=>({...original,documentAgents:async()=>({data:{documentVersions:[1],analysisPlans:['balanced-v2','guided-v3','learning-v4'],agents:[agent]}})});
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

test('large native guides restore bounded batches in order, and a warm read still rejects stale content, changed steps and revoked access',async()=>{
 const {articlePassages,analysisBatches}=await import('../scripts/reader-document-analysis.mjs');
 const text=Array.from({length:9},(_,i)=>'## 第'+i+'节\n'+'同一时段的两份记录需要比较。'.repeat(1200)).join('\n');
 const doc={analysisVersion:2 as const,workId:'20261204000000-work001',sourceDocumentId:'20261204000000-source1',sha256:hash(text),digest:hash(text),fileName:'合成资料',text};
 const pairing='bridge:'+'b'.repeat(64),plan='learning-v4',jobId=hash(JSON.stringify([2,doc.workId,doc.sourceDocumentId,doc.sha256,doc.digest,agent,pairing,plan]));
 const prefix='reader-article-analysis-',data=new Map<string,any>(),parts=articlePassages(text),groups=analysisBatches(parts,plan);
 let blocked=false,active=0,peak=0;
 const service=new ReaderDocumentAnalysisService({
  storage:{loadData:async(k:string)=>{
   if(k.startsWith(prefix+'v1-')){
    peak=Math.max(peak,++active);
    await new Promise(r=>setTimeout(r,k.endsWith('0')?5:1));active--;
   }
   return structuredClone(data.get(k));
  },saveData:async()=>{throw Error('read only');}},
  config:()=>{throw Error('no model');},preferredAgent:async()=>null,
  article:{readPreparedDocument:async()=>doc,checkDocumentBinding:async()=>{if(blocked)throw Error('access changed');}}
 });
 const pointer={schema:1,jobId,fileDigest:doc.sha256,documentDigest:doc.digest};
 data.set(prefix+'active-v1-'+doc.workId+'-'+doc.sourceDocumentId,pointer);
 data.set(prefix+'job-v1-'+jobId,{...pointer,plan,workId:doc.workId,sourceId:doc.sourceDocumentId,agent,pairing,state:'working'});
 for(const [i,g] of groups.entries()){
  const input={kind:'section',plan,documentDigest:doc.digest,version:2,totalSections:9,...g};
  const support=[{id:g.passages[0].id,quote:'同一时段的两份记录需要比较。'}];
  const result={version:1,summary:'需要比较数据。',claims:[{text:'对照同一时段的记录。',kind:'claim',support}],unresolved:[],
    guides:[{unit:i+1,questions:[{question:'为什么采用相同时段？',answer:'使两份记录可比。',support}]}]};
  data.set(prefix+'v1-'+jobId+'-s'+i,{schema:1,jobId,inputDigest:hash(JSON.stringify(input)),stage:'section',operationId:crypto.randomUUID(),state:'complete',result});
 }
 try{
  const first=await service.study(doc);
  assert.deepEqual(first.chapters.map(c=>c.unit),[1,2,3,4,5,6,7,8,9]);
  assert.ok(peak>1&&peak<=6);assert.deepEqual(await service.study(doc),first);
  const step=data.get(prefix+'v1-'+jobId+'-s8');
  const previous=step.inputDigest;step.inputDigest='0'.repeat(64);
  await assert.rejects(service.study(doc),/归属不符/);step.inputDigest=previous;
  doc.text=text.replace('同一时段','不同期间');await assert.rejects(service.study(doc),/归属不符/);
  doc.text=text;assert.deepEqual(await service.study(doc),first);
  blocked=true;await assert.rejects(service.study(doc),/access changed/);
 }finally{service.dispose();}
});

test('active page goes first, resumed receipts precede other paid work, synthesis order and coverage match sequential baseline',async()=>{
 const h=await fixture(),control=await fixture();
 try{
  const expected=await control.service.analyze(control.doc);
  h.state.lose=true;
  await assert.rejects(h.service.start(h.doc,false,{page:423}),/response lost/);
  assert.ok(JSON.parse(h.calls[0].text).passages.some((p:any)=>p.page===423));
  const client=h.options.client();h.options.client=()=>({...client,startDocumentRun:async(b:any)=>{assert.equal(h.state.inspect,1);return client.startDocumentRun(b);}});
  const job=await h.service.start(h.doc,false,{page:300});
  assert.equal(job.jobId,expected.jobId);assert.equal(h.state.inspect,1);
  assert.ok(JSON.parse(h.calls[1].text).passages.some((p:any)=>p.page===300));
  assert.deepEqual(job.result,expected.result);assert.deepEqual(h.calls.map(c=>c.text).sort(),control.calls.map(c=>c.text).sort());
 }finally{h.service.dispose();control.service.dispose();}
});
test('an entire split chapter is available before global synthesis, including live priority changes and duplicate title fallback',async()=>{
 const h=await fixture(),client=h.options.client();
 const text=['前言','示例','中间','示例','重点','附录'].map(t=>'## '+t+'\n'+'需要比较两组对照。'.repeat(t==='重点'?5500:2050)).join('\n');
 const doc={analysisVersion:2 as const,workId:h.doc.workId,sourceDocumentId:h.doc.sourceDocumentId,sha256:hash(text),digest:hash(text),fileName:'合成资料',text};
 let changed=false,early=false;
 Object.assign(h.options,{article:{readPreparedDocument:async()=>doc,checkDocumentBinding:async()=>{}}});
 h.options.client=()=>({...client,documentAgents:async()=>({data:{documentVersions:[2],analysisPlans:['learning-v4'],agents:[agent]}}),startDocumentRun:async(b:any)=>{
  const input=JSON.parse(b.text);
  if(input.kind==='section'&&h.calls.length&&!input.passages.some((p:any)=>p.section==='重点')&&!changed){
    const partial=await h.service.study(doc);assert.equal(partial.complete,false);
    assert.equal(partial.chapters.find(c=>c.title==='重点')?.ready,true);early=true;changed=true;
    h.service.prioritize(doc,{chapterTitle:'示例'});
  }
  const reply=await client.startDocumentRun(b);
  if(input.kind==='section'){
   const output=JSON.parse(reply.data.output);
   output.guides=[...new Set(input.passages.map((p:any)=>p.sectionIndex))].map(unit=>{
    const p=input.passages.find((p:any)=>p.sectionIndex===unit);
    return {unit,questions:[{question:'怎样判断？',answer:'比较对照。',support:[{id:p.id,quote:p.text.slice(0,45)}]}]};
   });
   reply.data.output=JSON.stringify(output);
  }
  return reply;
 }});
 try{
  await h.service.start(doc,true,{chapterTitle:'重点'});
  assert.equal(early,true);assert.ok(JSON.parse(h.calls[0].text).passages.some((p:any)=>p.section==='重点'));
  const study=await h.service.study(doc);assert.ok(study.complete&&study.chapters.every(c=>c.ready));assert.deepEqual(study.chapters.map(c=>c.unit),[1,2,3,4,5,6]);
  assert.equal(h.calls.length,h.service.estimate(doc,'learning-v4'));
 }finally{h.service.dispose();}
});

test('ambiguous chapter titles, stale ids and absent physical pages never guess which section to process',async()=>{
 const {preferredBatches}=await import('../src/reader/document-analysis-service.ts');
 const batches=[1,2,3].map(sectionIndex=>({passages:[{id:'D'+sectionIndex,section:'例子',sectionIndex,text:'资料'}]}));
 assert.equal(preferredBatches(batches,'x',{chapterTitle:'例子'}).indices.size,0);
 assert.equal(preferredBatches(batches,'x',{chapterId:'y-1'}).indices.size,0);
 assert.deepEqual([...preferredBatches(batches,'x',{chapterId:'x-2'}).indices],[1]);
 assert.deepEqual([...preferredBatches(batches,'x',{chapterId:'x-2'}).neighbors],[0,2]);
 assert.equal(preferredBatches([{passages:[{id:'D1',page:2,text:'两页'}]}],'x',{page:1}).indices.size,0);
});

test('same receipt does not keep rewriting private storage while a task is being polled',async()=>{
 const h=await fixture(),client=h.options.client(),save=h.options.storage.saveData;
 let writes=0,paid=0,key='';
 h.options.storage.saveData=(k,v)=>{if(k.endsWith('-s0')&&v.receipt&&v.state==='pending')writes++;save(k,v);};
 h.options.client=()=>({...client,startDocumentRun:async(b:any)=>{
  const finished=await client.startDocumentRun(b);
  if(!paid++){key=b.operationId;finished.data={...finished.data,state:'pending'};}
  return finished;
 },inspectDocumentRun:async(b:any)=>{assert.equal(b.operationId,key);const reply=await client.inspectDocumentRun(b);return {data:{...reply.data,taskId:null}};}});
 try{
  const job=await h.service.start(h.doc);assert.equal(job.state,'complete');assert.equal(writes,1);
  assert.equal(h.data.get('reader-pdf-analysis-v1-'+job.jobId+'-s0').receipt.taskId,'task-'+key);
 }finally{h.service.dispose();}
});

test('only a running section can supply its own immutable input to the progress view',async()=>{
 const h=await fixture(),seen:any[]=[],wrong:any[]=[];
 const off=h.service.subscribeSource(h.doc.workId,h.doc.sourceDocumentId,(activity,source)=>seen.push([activity,source]));
 const other=h.service.subscribeSource('unrelated',h.doc.sourceDocumentId,(_,source)=>wrong.push(source));
 try{
   await h.service.start(h.doc);
   const preview=seen.filter(([a])=>a.state==='running'&&a.progress?.phase==='section'&&a.progress.completed>0);
   assert.ok(preview.length>0);assert.ok(preview.every(([,s])=>s===h.doc));
   assert.ok(seen.every(([a,s])=>!s||a.state==='running'&&a.progress.phase==='section'&&a.progress.completed>0));
   assert.equal(seen.at(-1)[1],undefined);assert.deepEqual(wrong,[]);
   assert.equal((await h.service.study(h.doc)).readyBatches,0);
   h.state.allowed=false;await assert.rejects(h.service.study(h.doc),/revoked/);
 }finally{off();other();h.service.dispose();}
});
test('chapter plans share pure derived inputs only for the same snapshot and plan',async()=>{
 const h=await fixture();try{
   const {analysisIndex}=await import('../src/reader/analysis-index.ts');
   const a=analysisIndex(h.doc);
   const first=a.batches('learning-v4');
   assert.equal(analysisIndex(h.doc).batches('learning-v4'),first);
   assert.ok(first.length<a.batches().length);
   assert.ok(Object.isFrozen(first)&&Object.isFrozen(first[0].passages)&&Object.isFrozen(first[0].passages[0]));
   const changed=structuredClone(h.doc);
   assert.notEqual(analysisIndex(changed),a);
   const old=analysisIndex(changed).passages[0].text;
   changed.pages[0].text='正文已经修改。';
   assert.notEqual(analysisIndex(changed).passages[0].text,old);
   const native={analysisVersion:2 as const,workId:h.doc.workId,sourceDocumentId:h.doc.sourceDocumentId,fileName:'文档',sha256:h.doc.sha256,digest:h.doc.digest,text:'第一版正文。'};
   const original=analysisIndex(native);assert.equal(analysisIndex(native),original);
   native.text='修订后正文。';assert.notEqual(analysisIndex(native),original);
 }finally{h.service.dispose();}
});

test('a PDF guide revision resends precisely the selected prepared page range, with no OCR or synthesis',async()=>{
 const h=await fixture(),client=h.options.client();
 h.options.client=()=>({...client,documentAgents:async()=>({data:{documentVersions:[1],analysisPlans:['learning-v4'],agents:[agent]}}),
  startDocumentRun:async(b:any)=>{
   const reply=await client.startDocumentRun(b),input=JSON.parse(b.text);
   if(input.passages){
    const result=JSON.parse(reply.data.output),p=input.passages[0];
    result.guides=[{unit:p.page,questions:[{question:'哪一页？',answer:String(p.page),support:[{id:p.id,quote:p.text.slice(0,25)}]}]}];
    reply.data.output=JSON.stringify(result);
   }
   return reply;
  }});
 try{
  const job=await h.service.start(h.doc,true),before=await h.service.study(h.doc),section=before.chapters[2];
  const expected=h.calls.map(b=>JSON.parse(b.text)).find(b=>b.passages?.[0].page===section.unit);
  const n=h.calls.length;
  await h.service.changeGuide(h.doc,{kind:'regenerate',unit:section.unit,current:job.jobId});
  assert.equal(h.calls.length,n+1);
  const actual=JSON.parse(h.calls.at(-1).text);
  assert.deepEqual(actual.passages,expected.passages);
  assert.ok(!actual.before&&!actual.after);
  const after=await h.service.study(h.doc);
  assert.notEqual(after.chapters[2].id,section.id);
  assert.deepEqual(before.chapters[1],after.chapters[1]);
  assert.deepEqual(await h.service.current(h.doc),job);
 }finally{h.service.dispose();}
});

test('finished analyses release task promises, keep observable status and retry through the journal',async()=>{
  const h=await fixture();
  const tasks=(h.service as unknown as {tasks:Map<string,unknown>}).tasks;
  const states:string[]=[];
  const unsubscribe=h.service.subscribe(h.doc,activity=>states.push(activity.state));
  try{
    h.state.lose=true;
    const first=h.service.start(h.doc);
    assert.equal(first,h.service.start(h.doc));
    await assert.rejects(first,/response lost/);
    assert.equal(tasks.size,0);
    assert.equal(h.service.activity(h.doc)?.state,'error');
    const done=await h.service.start(h.doc);
    assert.equal(h.state.inspect,1);
    assert.equal(tasks.size,0);
    assert.equal(h.service.activity(h.doc)?.state,'complete');
    assert.equal(states.at(-1),'complete');
    const count=h.calls.length;
    assert.equal((await h.service.start(h.doc)).jobId,done.jobId);
    assert.equal(h.calls.length,count);
  }finally{unsubscribe();h.service.dispose();}
});

test('task overview pauses a real worker, checks the same receipt on resume and drops stale controls',async()=>{
  const h=await fixture(),tasks=new ReaderAiTasks();
  Object.assign(h.options,{aiTasks:tasks});
  const {workId,sourceDocumentId:sourceId}=h.doc;
  const client=h.options.client();
  let first=true;
  const states:string[]=[];
  const off=tasks.observe(()=>{states.push(tasks.list()[0].state);});
  h.options.client=()=>({...client,startDocumentRun:async(input:any)=>{
    const response=await client.startDocumentRun(input);
    if(first){
      first=false;
      const row=tasks.list()[0];
      assert.equal(row.state,'running');assert.equal(row.canPause,true);
      const reserved=tasks.target(row.id).jobId;
      assert.ok(reserved);
      assert.equal(await h.service.matchesTask(workId,sourceId,reserved),true);
      assert.equal(await h.service.matchesTask(workId,sourceId,'1'.repeat(64)),false);
      h.service.pauseTracked(workId,sourceId,tasks.target(row.id,'pause').attempt!);
    }
    return response;
  }});
  try{
    const running=h.service.start(h.doc),id=tasks.list()[0].id;
    await assert.rejects(running,/暂停/);
    assert.equal(h.calls.length,1);
    const [paused]=tasks.list();
    assert.equal(paused.id,id);assert.equal(paused.canPause,false);assert.equal(paused.canResume,true);
    const target=tasks.target(id,'resume');
    assert.equal(target.material,'pdf');assert.ok(target.jobId);
    assert.throws(()=>tasks.target(id,'pause'));
    assert.throws(()=>h.service.pauseTracked(workId,sourceId,target.attempt!),/分析任务已变化.*「AI 任务」/);
    await assert.rejects(h.service.resumeTracked(workId,sourceId,'1'.repeat(64),false,()=>true));assert.equal(h.calls.length,1);
    h.state.allowed=false;
    await assert.rejects(h.service.resumeTracked(workId,sourceId,target.jobId,false,()=>true));
    h.state.allowed=true;
    await h.service.resumeTracked(workId,sourceId,target.jobId,false,()=>true);
    assert.throws(()=>tasks.target(id,'resume'));
    // Joining the service's own in-flight promise must not start another job.
    await h.service.start(h.doc);
    assert.equal(h.state.inspect,1);assert.equal(h.calls.length,h.service.estimate(h.doc));
    const [done]=tasks.list();
    assert.equal(done.state,'done');assert.equal(done.total,done.done);
    assert.equal(done.kind,'analysis');assert.equal(done.workId,workId);
    assert.deepEqual([...new Set(states)],['running','paused','done']);
    assert.doesNotMatch(JSON.stringify(done),/合成连续阅读结果|synthetic-capability|documentDigest|operationId/);
  }finally{off();tasks.dispose();h.service.dispose();}
});

test('recovered unfinished analysis is visible only after source verification and never dispatches on listing',async()=>{
  const h=await fixture(),tasks=new ReaderAiTasks();
  h.state.lose=true;await assert.rejects(h.service.start(h.doc),/response lost/);
  h.service.dispose();
  const service=new ReaderDocumentAnalysisService({...h.options,aiTasks:tasks} as any);
  try{
    h.state.allowed=false;await assert.rejects(service.study(h.doc));assert.deepEqual(tasks.list(),[]);
    h.state.allowed=true;await service.study(h.doc);
    assert.equal(tasks.list()[0].state,'pending');assert.equal(tasks.list()[0].canResume,false);
    assert.equal(h.calls.length,1);assert.equal(h.state.inspect,0);
  }finally{tasks.dispose();service.dispose();}
});
