import {strict as assert} from 'node:assert';
import {test, type TestContext} from 'node:test';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {readerNoteId, type ReaderWorkspace} from '../src/reader/contracts.ts';
import {ReaderReviewPanel} from '../src/reader/review-panel.ts';
import {ReviewService, type ReviewServiceOptions} from '../src/reader/review-service.ts';
import type {ReviewBinding, ShelfReview, StoredReview} from '../src/reader/review-types.ts';
import {advanceStudy, startStudy, StudyJournal} from '../src/reader/study-session.ts';
import type {StoragePort} from '../src/work/store.ts';

const workId='20260101000000-work001',sourceId='20260101000000-source1',workspaceId='20260101000000-reader1';
const operationId='10000000-0000-4000-8000-000000000001';
const articleOp='20000000-0000-4000-8000-000000000001',notesOp='20000000-0000-4000-8000-000000000002';
const binding:ReviewBinding={workId,sourceId,workspaceId,operationId,kind:'document'};
const workspace:ReaderWorkspace={schemaVersion:1,sourceDocumentId:sourceId,workspaceId,title:'阅读',sourceTitle:'练习计划',
  containerId:'20260101000000-folder1',notesDocumentId:'20260101000000-notes01',outlineMapDocumentId:'20260101000000-map0001',state:'ready',defaultAgent:null};
const article='练习分散在一周内。',notes='周一和周三分别练习。',generatedAt='2026-01-01T00:00:00.000Z';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const agent={agentId:'reader',profile:'reading',connectionId:'hermes-a2a-local',installId:null};
function ready(combined=false, ws=workspace):StoredReview {
  return {state:'ready',workId,sourceId,workspaceId:ws.workspaceId,sourceTitle:ws.sourceTitle,sourceDigest:hash(article),
    operationId:combined?notesOp:articleOp,reviewVersion:combined?5:4,pairing:'bridge:'+'a'.repeat(64),
    ...(combined?{notesDocumentId:readerNoteId(ws),notesDigest:hash(notes)}:{}),
    generatedBy:{agent,originChatId:'chat',runId:'run',generatedAt},agent:{...agent,name:'阅读',identity:'b'.repeat(64)},
    cards:[
      {kind:'recall',format:'choice',question:'练习集中还是分散？',choices:['分散','集中','未说明'],correctIndex:0,
        takeaway:'分散练习',answer:'分散',passage:'P1',quote:article},
      {kind:'apply',format:'brief',question:combined?'笔记里如何安排练习？':'如何安排练习？',
        takeaway:'一周练习',answer:'周一和周三',passage:'P1',quote:article,...(combined?{support:{passage:'N1',quote:notes}}:{})}
    ],ratings:[null,null]};
}

function fixture(t:TestContext,ws=workspace,captureMaterial?:ReviewServiceOptions['captureMaterial']){
  const files=new Map<string,unknown>(),writes:string[]=[],reads:string[]=[],unavailable=new Set<string>();
  const state={native:{...ws},workId,operationId,article,notes,sourceValid:true,modelCalls:0,captures:0,notesRead:0};
  const storage:StoragePort={loadData:key=>{reads.push(key);if(unavailable.has(key))throw Error('读取失败');return structuredClone(files.get(key));},
    saveData:(key,value)=>{writes.push(key);files.set(key,structuredClone(value));}};
  function put(run:StoredReview,pdf=false){
    const {workId,sourceId}=run;
    const linked=run.notesDocumentId&&run.notesDocumentId!==ws.notesDocumentId;
    const key='reader-work-'+(pdf?'pdf-':'')+(linked?'linked-note-':run.notesDocumentId?'note-':'')+
      'review-v1-'+workId+'-'+sourceId+(linked?'-'+run.notesDocumentId:'');
    files.set(key,{schemaVersion:1,workId,sourceId,run});
    return key;
  }
  const service=new ReviewService({storage,captureMaterial,
    config:()=>{state.modelCalls++;throw Error('offline');},client:()=>{state.modelCalls++;throw Error('offline');},
    checkWork:async id=>assert.equal(id,state.workId),workspace:async(w,s,id,op)=>{
      if(w!==state.workId||s!==sourceId||id!==state.native.workspaceId||op!==state.operationId)throw Error('阅读记录已变化');
      return {...state.native};
    },
    context:{revalidate:async (w,s)=>{if(!state.sourceValid||w!==state.workId||s!==sourceId)throw Error('原文已移除');},
      capture:async()=>{state.captures++;return {kind:'document',title:ws.sourceTitle,documentId:sourceId,text:state.article,digest:hash(state.article)};}},
    captureNotes:async()=>{state.notesRead++;return state.notes;},
    withWriter:(_,job)=>job()});
  t.after(()=>{service.dispose();assert.equal(state.modelCalls,0);});
  const journal=(run:StoredReview)=>new StudyJournal(storage,workId,ws,run);
  return {state,files,writes,reads,unavailable,storage,put,service,journal};
}

test('shelf reads both saved scopes independently, with only identifiers, counts and progress',async t=>{
  const h=fixture(t),plain=ready(),combined=ready(true);
  combined.ratings=['known',null];
  h.put(plain);h.put(combined);
  await h.journal(combined).save({...advanceStudy(startStudy(ready(true),'new')),draft:'个人回答'});
  h.writes.length=0;
  const result=await h.service.savedReviews(binding);
  assert.deepEqual(result,{reviews:[
    {...binding,reviewOperationId:articleOp,studyNotesDocumentId:workspace.notesDocumentId,reviewVersion:4,generatedAt,total:2,answered:0,pending:2,known:0,again:0,status:'unstarted',hasDraft:false},
    {...binding,reviewOperationId:notesOp,notesDocumentId:workspace.notesDocumentId,reviewVersion:5,generatedAt,total:2,answered:1,pending:1,known:1,again:0,status:'in-progress',hasDraft:true}
  ],unavailable:false});
  assert.equal(h.state.captures+h.state.notesRead,0);
  assert.equal(h.writes.length,0);
});

test('a revealed choice is an unfinished answer, and an interrupted grade acknowledgement is only reconciled in memory',async t=>{
  const h=fixture(t),run=ready();h.put(run);
  const journal=h.journal(run),choice={...startStudy(run,'new'),choice:1,revealed:true};
  await journal.save(choice);
  h.writes.length=0;
  const [pending]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(pending.status,'in-progress');assert.equal(pending.hasDraft,true);assert.equal(pending.answered,0);
  await journal.save({...choice,grading:{before:null,rating:'again'}});
  run.ratings=['again','known'];h.writes.length=0;
  const [done]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(done.status,'completed');assert.equal(done.hasDraft,false);
  assert.deepEqual([done.answered,done.known,done.again],[2,1,1]);
  assert.equal(h.writes.length,0);
});

test('a deliberately started repeat has its own pending count, without resetting past grades',async t=>{
  const h=fixture(t),run=ready();
  run.ratings=['known','again'];h.put(run);
  const [complete]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(complete.status,'completed');assert.equal(complete.pending,0);
  await h.journal(run).save(startStudy(run,'again'));
  const [repeat]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(repeat.status,'in-progress');assert.equal(repeat.pending,1);
  assert.equal(repeat.answered,2);assert.equal(repeat.again,1);assert.equal(repeat.hasDraft,false);
});

test('the shelf distinguishes missing files from damaged cards, unreadable journals or stale bindings and retains a healthy sibling',async t=>{
  const h=fixture(t);
  assert.deepEqual(await h.service.savedReviews(binding),{reviews:[],unavailable:false});
  const bad=ready(),key=h.put(bad);h.put(ready(true));
  const isolated=async()=>{
    const result=await h.service.savedReviews(binding);
    assert.equal(result.unavailable,true);assert.deepEqual(result.reviews.map(r=>r.reviewOperationId),[notesOp]);
  };
  h.unavailable.add(key);await isolated();h.unavailable.delete(key);
  bad.ratings=[];await isolated();bad.ratings=[null,null];
  bad.workspaceId='20260101000000-reader2';await isolated();bad.workspaceId=workspaceId;
  await h.journal(bad).save({...startStudy(bad,'new'),choice:0,revealed:true});
  const [draftKey]=h.writes;h.writes.length=0;
  h.unavailable.add(draftKey);await isolated();h.unavailable.delete(draftKey);
  h.files.set(draftKey,{damaged:true});await isolated();
  h.state.operationId=articleOp;
  assert.deepEqual(await h.service.savedReviews(binding),{reviews:[],unavailable:true});
  assert.equal(h.writes.length,0);
});

test('pending and rejected model receipts do not become quizzes or trigger inspection',async t=>{
  const h=fixture(t);
  for(const state of ['pending','rejected'] as const){
    const {generatedBy:_,...run}=ready(state==='rejected');
    h.put({...run,state,cards:[],ratings:[],...(state==='rejected'?{issue:'缺少引文'}:{})});
  }
  assert.deepEqual((await h.service.savedReviews(binding)).reviews,[]);
  assert.equal(h.state.captures+h.state.notesRead,0);assert.equal(h.writes.length,0);
});

test('two same-titled workspaces for one source keep independent grades and private drafts',async t=>{
  const h=fixture(t),first=ready(),other={...workspace,workspaceId:'20260101000000-reader2'};
  const second=ready(false,other);second.workId='20260101000000-work002';second.ratings=['known','known'];
  h.put(first);h.put(second);
  await h.journal(first).save({...startStudy(first,'new'),choice:2,revealed:true});
  h.writes.length=0;
  const [a]=(await h.service.savedReviews(binding)).reviews;
  assert.deepEqual([a.pending,a.hasDraft],[2,true]);
  h.state.native=other;h.state.workId=second.workId;h.state.operationId=notesOp;
  const [b]=(await h.service.savedReviews({...binding,workId:second.workId,workspaceId:other.workspaceId,operationId:notesOp})).reviews;
  assert.deepEqual([b.pending,b.hasDraft],[0,false]);
  assert.deepEqual((await h.service.resumeSaved(b,other)).saved?.ratings,['known','known']);
  await assert.rejects(h.service.resumeSaved(a,other));
  assert.equal(h.writes.length,0);
});

test('a cursor that silently skips ungraded cards cannot report a completed review',async t=>{
  const h=fixture(t),run=ready();h.put(run);
  await h.journal(run).save({...startStudy(run,'new'),position:2});
  h.writes.length=0;
  assert.deepEqual(await h.service.savedReviews(binding),{reviews:[],unavailable:true});
  assert.equal(h.writes.length,0);
});

test('PDF, EPUB and linked notes resolve only the active material and its own workspace',async t=>{
  const linked={...workspace,linkedNotesDocumentId:'20260101000000-custom1'},h=fixture(t,linked);
  h.put(ready(true));h.put(ready(false),true);
  const run=ready(true,linked);h.put(run);
  const [saved]=(await h.service.savedReviews({...binding,kind:'epub'})).reviews;
  assert.equal(saved.kind,'epub');assert.equal(saved.notesDocumentId,linked.linkedNotesDocumentId);
  const pdf=await h.service.savedReviews({...binding,kind:'pdf'});
  assert.deepEqual(pdf.reviews.map(r=>r.reviewOperationId),[articleOp]);
  assert.equal(pdf.unavailable,false);
  assert.equal(h.reads.some(key=>key.startsWith('reader-work-note-review-v1-')),false);
  await h.service.validateSaved(saved);
  assert.equal(h.state.captures+h.state.notesRead,0);
  const resolved=await h.service.resumeSaved(saved,linked);
  assert.equal(resolved.includesNotes,true);assert.equal(resolved.saved?.operationId,notesOp);
  await assert.rejects(h.service.resumeSaved(saved,workspace));
  h.state.native=workspace;
  await assert.rejects(h.service.validateSaved(saved));
  await assert.rejects(h.service.resumeSaved(saved,linked));
  assert.equal(h.writes.length,0);
});

test('whole-PDF review rechecks the original analysis and selected notes only on explicit open',async t=>{
  const documentContext=JSON.stringify({version:1,scope:'whole-document',totalPages:1,readablePages:1,sourceCharacters:article.length,
    summary:'分散练习',claims:[{kind:'claim',text:article,support:[{id:'D1',quote:article,page:1}]}],unresolved:[],evidenceNote:'原文依据'});
  let text='### PDF 第 1 页\n'+article,captured=0;
  const h=fixture(t,workspace,async(w,s,pdf,query)=>{
    captured++;assert.deepEqual([w,s,pdf,query],[workId,sourceId,true,notes]);
    return {title:'练习计划.pdf',text,documentContext};
  });
  const run=ready(true);run.reviewVersion=7;run.sourceDigest=hash(JSON.stringify([text,documentContext]));h.put(run,true);
  const [target]=(await h.service.savedReviews({...binding,kind:'pdf'})).reviews;
  await h.service.validateSaved(target);assert.equal(captured,0);assert.equal(h.state.notesRead,0);
  const service=h.service.forMaterial(true);
  assert.equal((await service.resumeSaved!(target,workspace)).saved?.operationId,notesOp);
  text+='修订';await assert.rejects(service.resumeSaved!(target,workspace),/原文/);
  assert.equal(captured,2);assert.equal(h.state.captures,0);assert.equal(h.writes.length,0);
});

test('same-titled records in other projects or workspaces, replaced decks and changed sources cannot resume',async t=>{
  const h=fixture(t),plain=ready(),mixed=ready(true);h.put(plain);h.put(mixed);
  const [original,combined]=(await h.service.savedReviews(binding)).reviews;
  await h.service.validateSaved(original);assert.equal(h.state.captures+h.state.notesRead,0);
  h.state.notes+='编辑';
  await assert.rejects(h.service.resumeSaved(combined,workspace),/笔记/);
  const noteReads=h.state.notesRead;
  assert.equal((await h.service.resumeSaved(original,workspace)).saved?.operationId,articleOp);
  assert.equal(h.state.notesRead,noteReads);
  h.state.article+='编辑';await assert.rejects(h.service.resumeSaved(original,workspace),/原文/);
  h.state.article=article;h.state.sourceValid=false;await assert.rejects(h.service.resumeSaved(original,workspace));
  h.state.sourceValid=true;
  for(const patch of [{workId:'20260101000000-work002'},{workspaceId:'20260101000000-reader2'},{operationId:articleOp},
      {sourceId:'20260101000000-source2'},{reviewOperationId:notesOp},{reviewVersion:1 as const},{kind:'pdf' as const}]){
    await assert.rejects(h.service.validateSaved({...original,...patch}));
    await assert.rejects(h.service.resumeSaved({...original,...patch},workspace));
  }
  h.state.native={...workspace,linkedNotesDocumentId:'20260101000000-custom1'};
  await assert.rejects(h.service.validateSaved(original));
  h.state.native=workspace;
  plain.operationId=operationId;await assert.rejects(h.service.validateSaved(original));
  await assert.rejects(h.service.resumeSaved(original,workspace));
  assert.equal(h.writes.length,0);
});

type Harness=ReturnType<typeof fixture>;
function show(t:TestContext,h:Harness,review:ShelfReview,resolveScope?:(current:()=>boolean)=>ReturnType<ReviewService['resumeSaved']>){
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;
  const panel=new ReaderReviewPanel({host,workId,workspace,service:h.service,savedReview:review,studyStorage:h.storage,
    resolveScope:resolveScope??(current=>h.service.resumeSaved(review,workspace,current)),
    beforeCapture:async()=>assert.fail('no new generation'),isCurrent:()=>true,onClose:()=>{}});
  t.after(()=>{panel.dispose();dom.window.close();});
  const get=(field:string)=>host.querySelector<HTMLElement>('[data-reader-review-'+field+']');
  const wait=async(field:string)=>{
    for(let i=0;i<100&&!get(field);i++)await new Promise(resolve=>setTimeout(resolve,2));
    const node=get(field);assert.ok(node,field+' missing: '+host.textContent);return node;
  };
  return {get,wait,panel};
}

test('offline shelf open and cancel restore the exact unresolved answer, question and scope without changing progress',async t=>{
  const h=fixture(t),plain=ready(),mixed=ready(true);
  mixed.ratings=['known',null];h.put(plain);h.put(mixed);
  await h.journal(mixed).save({...advanceStudy(startStudy(ready(true),'new')),draft:'留待补充'});
  await h.journal(plain).save({...startStudy(plain,'new'),choice:1,revealed:true});
  h.writes.length=0;
  const [original,combined]=(await h.service.savedReviews(binding)).reviews;
  const a=show(t,h,original);
  assert.match((await a.wait('choice-feedback')).textContent!,/再看一眼/);
  assert.match(a.get('label')!.textContent!,/仅原文/);
  assert.doesNotMatch(a.get('label')!.textContent!,/暂无/);
  a.get('close')!.click();
  const b=show(t,h,combined);
  assert.equal((await b.wait('question')).textContent,mixed.cards[1].question);
  assert.match(b.get('label')!.textContent!,/原文.*笔记/);
  assert.match(b.get('position')!.textContent!,/2 \/ 2/);
  assert.equal((b.get('response') as HTMLTextAreaElement).value,'留待补充');
  assert.equal(b.get('answer'),null);assert.equal(b.get('regenerate'),null);
  b.get('close')!.click();
  assert.equal(h.writes.length,0);
});

test('completed reviews stay on results after a lost acknowledgement, until the reader explicitly chooses practice',async t=>{
  const h=fixture(t),run=ready();h.put(run);
  await h.journal(run).save({...advanceStudy(startStudy(run,'new')),draft:'回答',revealed:true,grading:{before:null,rating:'again'}});
  run.ratings=['known','again'];h.writes.length=0;
  const [done]=(await h.service.savedReviews(binding)).reviews;
  const first=show(t,h,done);
  assert.match((await first.wait('counts')).textContent!,/已复习 2 张.*待巩固 1 张/);
  assert.equal(first.get('question'),null);first.get('close')!.click();
  assert.equal(h.writes.length,0);
  const second=show(t,h,done);(await second.wait('revisit')).click();
  assert.equal(second.get('question')!.textContent,run.cards[1].question);
  second.get('close')!.click();
  const [repeat]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(repeat.pending,1);assert.equal(repeat.status,'in-progress');
  assert.deepEqual(run.ratings,['known','again']);
  assert.ok(h.writes.length>0&&h.writes.every(key=>key.startsWith('reader-study-v1-')));
});

test('offline shelf answer updates only the selected scope, with no request for model settings or generation',async t=>{
  const h=fixture(t),plain=ready(),mixed=ready(true);h.put(plain);h.put(mixed);
  const [,combined]=(await h.service.savedReviews(binding)).reviews;
  const panel=show(t,h,combined);
  (await panel.wait('choice')).click();panel.get('next')!.click();await panel.wait('response');
  const [a,b]=(await h.service.savedReviews(binding)).reviews;
  assert.deepEqual([a.answered,b.answered],[0,1]);assert.equal(b.pending,1);
  assert.equal(h.writes.includes('reader-work-review-v1-'+workId+'-'+sourceId),false);
});

test('legacy five-card deck completed in another notebook opens at results with no phantom round',async t=>{
  const h=fixture(t),run=ready();delete run.reviewVersion;
  run.cards=Array.from({length:5},(_,i)=>({kind:'recall',question:'第'+(i+1)+'题',answer:'回答',passage:'P1',quote:article}));
  run.ratings=[null,null,null,null,null];h.put(run);
  await h.journal(run).save({...startStudy(run,'new'),position:3});
  run.ratings=['known','known','again','known','again'];h.writes.length=0;
  const [target]=(await h.service.savedReviews(binding)).reviews;
  assert.equal(target.reviewVersion,1);assert.equal(target.pending,0);
  const panel=show(t,h,target);
  assert.match((await panel.wait('counts')).textContent!,/已复习 5 张.*待巩固 2 张/);
  assert.equal(panel.get('continue'),null);assert.ok(panel.get('revisit'));
  panel.get('close')!.click();assert.equal(h.writes.length,0);
});

test('a stale shelf target cannot fall through to model selection, pending inspection, another scope or another quiz after retry',async t=>{
  const h=fixture(t),run=ready();h.put(run);
  const [target]=(await h.service.savedReviews(binding)).reviews;
  for(const saved of [null,{...run,state:'pending' as const,cards:[],ratings:[]},{...run,operationId:notesOp},ready(true)]){
    const panel=show(t,h,target,async()=>({service:h.service,includesNotes:!!saved?.notesDocumentId,saved}));
    (await panel.wait('retry')).click();await panel.wait('retry');
    assert.equal(panel.get('question'),null);assert.equal(panel.get('generate'),null);assert.equal(panel.get('inspect'),null);
    panel.panel.dispose();
  }
  assert.equal(h.writes.length,0);
});

test('closing while the shelf panel is resolving its scope cancels capture and leaves the journal untouched',async t=>{
  const h=fixture(t);h.put(ready(true));
  const [target]=(await h.service.savedReviews(binding)).reviews;
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const panel=show(t,h,target,async current=>{
    await gate;
    return h.service.resumeSaved(target,workspace,current);
  });
  panel.get('close')!.click();release();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(panel.get('panel'),null);assert.equal(h.state.captures+h.state.notesRead,0);assert.equal(h.writes.length,0);
});
