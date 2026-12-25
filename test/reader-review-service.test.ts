import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {BridgeError, type ReaderReviewRunInput, type ReaderReviewRunKey} from '../src/bridge.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import {ReviewService} from '../src/reader/review-service.ts';
import type {ReviewRun} from '../src/reader/review-types.ts';
import type {WorkMapChoice} from '../src/reader/work-map-types.ts';
import {pairedBridgeNamespace} from '../src/work/reply-sync.ts';
import {CAP,close,listen,send,setup as setupBridge} from './helpers/reader-a2a-fixture.ts';

const work='20261130000000-work001', otherWork='20261130000000-work002';
const article='20261130000000-source1', otherArticle='20261130000000-source2';
const workspaceId='20261130000000-reader1';
const legacySource='资料草稿标识仅用于测试。\n\n甲组把水放在阴凉处。乙组在阳光下放置同样多的水。三小时后乙组剩余的水较少。';
const sourceText=legacySource+'\n\n两组的杯子形状相同，起始水量都为一杯。';
const choice:WorkMapChoice={agentId:'reader',profile:'reading',connectionId:'hermes-a2a-local',installId:null,name:'阅读',identity:'b'.repeat(64)};
const legacyArticleCards=[
  {kind:'recall',takeaway:'甲组提供阴凉环境下的对照观测。',question:'怎样利用甲组作对照？',answer:'甲组把水放在阴凉处。',passage:'P2',quote:'甲组把水放在阴凉处。'},
  {kind:'explain',takeaway:'比较放置环境的差别，需要保持容器和初始水量一致。',support:{passage:'P3',quote:'两组的杯子形状相同，起始水量都为一杯。'},question:'为何要让两组使用相同的水量和杯子？',answer:'两组起始水量相同。',passage:'P2',quote:'乙组在阳光下放置同样多的水。'},
  {kind:'apply',takeaway:'可以用等时剩余水量比较两种放置条件。',question:'三小时后应该对照哪项观测？',answer:'对照两组剩余水量，记录提到乙组较少。',passage:'P2',quote:'三小时后乙组剩余的水较少。'}
];
const cards=[
  {...legacyArticleCards[0],format:'choice',choices:['放在阴凉处作对照','也放在阳光下','换成半杯水作对照'],correctIndex:0},
  {...legacyArticleCards[1],format:'brief'},
  {...legacyArticleCards[2],format:'choice',choices:['比较两组杯子的形状','比较三小时后两组剩余水量','比较两组的室温'],correctIndex:1},
];
const output=JSON.stringify({version:4,cards});
const modelApi:WorkMapChoice={agentId:'reader-api',name:'模型 API',profile:'example/model',connectionId:'reader-model-api',installId:null,identity:'e'.repeat(64)};
const notesText='笔记草稿标识仅用于测试。\n\n我的疑问是两组的室温是否相同。';
const legacyNoteCards=[{...legacyArticleCards[1],takeaway:'检验读者提出的温度疑问时，需要区分原文已控制的因素。',
  question:'你的疑问与原文中已经控制的条件有何不同？',answer:'原文说明容器和初始水量相同。笔记追问两组室温是否相同。',
  passage:'P3',quote:'两组的杯子形状相同，起始水量都为一杯。',support:{passage:'N2',quote:'我的疑问是两组的室温是否相同。'}}];
const mixedCards=[{...legacyNoteCards[0],format:'choice',choices:['资料已说明两组室温相同','只有杯子相同，起始水量不同','资料说明了杯子和起始水量相同'],correctIndex:2}];
const mixedOutput=JSON.stringify({version:5,cards:mixedCards});
const mixedKey=(w=work,s=article)=>'reader-work-note-review-v1-'+w+'-'+s;
const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const key=(w=work,s=article)=>'reader-work-review-v1-'+w+'-'+s;
const url='http://127.0.0.1:8782', token='synthetic-pair';
function workspace(w=work,s=article):ReaderWorkspace {
  return {schemaVersion:1,sourceDocumentId:s,workspaceId:w===otherWork?'20261130000000-reader3':s===article?workspaceId:'20261130000000-reader2',
    title:'阅读',sourceTitle:'蒸发实验',containerId:'20261130000000-folder1',notesDocumentId:s===article?'20261130000000-notes01':'20261130000000-notes02',outlineMapDocumentId:'20261130000000-map0001',defaultAgent:null,state:'ready'};
}
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(r=>{resolve=r;});return {resolve,promise};}

test('review progress describes actual capture, dispatch and validation, never fabricates model completion',async()=>{
 const h=fixture(),phases:string[]=[];
 try{
  await h.service.agents(work);
  const result=await h.service.generate(work,workspace(),choice,{onProgress:phase=>{
   phases.push(phase);if(phase==='material')assert.equal(h.submits.length,0);
   if(phase==='validate')assert.equal(h.submits.length,1);
  }});
  assert.equal(result.state,'ready');assert.deepEqual(phases,['model','material','request','validate']);
 }finally{h.service.dispose();}
});

test('progress listeners cannot prevent a durable review request, and pending responses never report validation completion',async()=>{
 const h=fixture();h.f.mode='pending';const phases:string[]=[];
 try{await h.service.agents(work);const result=await h.service.generate(work,workspace(),choice,{onProgress:phase=>{phases.push(phase);throw Error('closed progress view');}});
  assert.equal(result.state,'pending');assert.equal(h.submits.length,1);assert.deepEqual(phases,['model','material','request']);
 }finally{h.service.dispose();}
});

function fixture(bridgeUrl?:string,aiTasks?:ReaderAiTasks){
  const files=new Map<string,unknown>(), submits:ReaderReviewRunInput[]=[], inspections:ReaderReviewRunKey[]=[], writes:string[]=[], captures:string[]=[], noteReads:string[]=[], workspaceReads:string[]=[];
  const f={token,online:true,text:sourceText,notesText,nativeNotesId:'',linkedNotesId:'',noteBodies:new Map<string,string>(),notesError:null as Error|null,notesHook:()=>{},sourceTitle:'蒸发实验',validSource:true,formalWork:true,validWorkspace:true,
    catalog:[choice],qualityVersions:undefined as number[]|undefined,versions:[1,2,3,4,5] as number[]|undefined,output,mode:'complete' as 'complete'|'pending',
    catalogError:null as null|Error,sendError:null as null|Error,inspectError:null as null|Error,
    afterCapture:()=>{},afterSave:()=>{},afterCatalog:()=>{},afterSend:async()=>{},editReply:(_value:Record<string,unknown>)=>{},dropWrites:false};
  const locks=new Map<string,Promise<unknown>>();
  function writer<T>(name:string,run:()=>Promise<T>):Promise<T>{const next=(locks.get(name)??Promise.resolve()).then(run);locks.set(name,next.catch(()=>{}));return next;}
  function reply(k:ReaderReviewRunKey,root:string){
    const selected=f.catalog.find(agent=>agent.identity===k.agentIdentity)??choice;
    const body:Record<string,unknown>={state:f.mode,operationId:k.operationId,workId:root,sourceId:k.sourceId,sourceDigest:k.sourceDigest,reviewVersion:k.reviewVersion,...(k.reviewVersion===3||k.reviewVersion===5?{notesDigest:k.notesDigest}:{}),
      agentIdentity:k.agentIdentity,agent:{agentId:selected.agentId,profile:selected.profile,connectionId:selected.connectionId,installId:selected.installId},contextId:'review-context-'+k.operationId,taskId:'review-task-'+k.operationId};
    if(f.mode==='complete')Object.assign(body,{output:f.output,generatedAt:'2026-11-30T01:02:03.000Z'});
    f.editReply(body);return {data:body};
  }
  function make(notesAvailable=true){
    return new ReviewService({aiTasks,
      config:()=>{if(!f.online)throw Error('Bridge offline');return {bridgeUrl:bridgeUrl??url,capabilityToken:f.token};},
      storage:{loadData:k=>structuredClone(files.get(k)),saveData:(k,v)=>{writes.push(k);if(!f.dropWrites)files.set(k,structuredClone(v));f.afterSave();}},
      checkWork:async w=>{if(!f.formalWork||![work,otherWork].includes(w))throw Error('Work 未关联');},
      workspace:async(w,s,id)=>{workspaceReads.push(id);const ws=workspace(w,s);if(f.nativeNotesId)ws.notesDocumentId=f.nativeNotesId;if(f.linkedNotesId)ws.linkedNotesDocumentId=f.linkedNotesId;if(id!==ws.workspaceId)throw Error('阅读记录已变化');return f.validWorkspace?ws:{...ws,sourceDocumentId:'20261130000000-foreign'};},
      context:{capture:async(w,s,scope)=>{assert.equal(scope,'document');assert.ok(f.validSource);captures.push(w+'/'+s);f.afterCapture();return {kind:'document',documentId:s,title:f.sourceTitle,text:f.text,digest:digest(f.text)};},
        revalidate:async()=>{if(!f.validSource)throw Error('资料不属于当前 Work');}},
      captureNotes:notesAvailable?async ws=>{const root=ws.linkedNotesDocumentId??ws.notesDocumentId;noteReads.push(root);if(f.notesError)throw f.notesError;f.notesHook();return f.noteBodies.get(root)??f.notesText;}:undefined,
      withWriter:writer,
      client:bridgeUrl?undefined:(_c,root)=>({mapAgents:async()=>{if(f.catalogError)throw f.catalogError;f.afterCatalog();return {data:{agents:structuredClone(f.catalog),reviewVersions:f.versions,qualityVersions:f.qualityVersions,defaultAgentId:null}};},
        startReviewRun:async input=>{submits.push(structuredClone(input));await f.afterSend();if(f.sendError)throw f.sendError;return reply(input,root);},
        inspectReviewRun:async input=>{inspections.push(structuredClone(input));if(f.inspectError)throw f.inspectError;return reply(input,root);}})
    });
  }
  const service=make();
  async function generate(w=work,s=article){const [agent]=await service.agents(w);return service.generate(w,workspace(w,s),agent);}
  return {f,files,writes,submits,inspections,captures,noteReads,workspaceReads,make,service,generate};
}

test('a review sends one verified article and persists only its grounded cards, ratings and provenance',async()=>{
  const {service,files,submits,writes,captures,generate}=fixture();
  files.set('reader-work-v1-'+work,{activeSourceId:article});files.set('hermes-work-chats',{original:true});
  assert.equal(await service.read(work,article),null);
  const deck=await generate();assert.equal(deck.state,'ready');assert.deepEqual(deck.cards,cards);assert.deepEqual(deck.ratings,[null,null,null]);
  assert.deepEqual(deck.generatedBy,{agent:{agentId:'reader',profile:'reading',connectionId:'hermes-a2a-local',installId:null},
    originChatId:'review-context-'+deck.operationId,runId:'review-task-'+deck.operationId,generatedAt:'2026-11-30T01:02:03.000Z'});
  assert.deepEqual(submits,[{operationId:deck.operationId,reviewVersion:4,sourceId:article,sourceDigest:digest(sourceText),agentId:'reader',agentIdentity:choice.identity,sourceTitle:'蒸发实验',text:sourceText}]);
  assert.deepEqual(new Set(writes),new Set([key()]));assert.deepEqual(new Set(captures),new Set([work+'/'+article]));
  assert.doesNotMatch(JSON.stringify([...files]),/资料草稿标识仅用于测试|synthetic-pair/);
  assert.deepEqual(files.get('hermes-work-chats'),{original:true});assert.deepEqual(await service.read(work,article),deck);
});

for(const includesNotes of [false,true])test('API review retains its source through '+(includesNotes?'article and notes':'article')+' capture, lost acknowledgement and offline reading',async()=>{
 const t=fixture(),ws=workspace();t.f.catalog=[{...choice,agentId:modelApi.agentId},modelApi];
 const scoped=async(service:ReviewService)=>includesNotes?(await service.forReading(work,ws)).service:service;
 const service=await scoped(t.service),[,selected]=await service.agents(work);
 await service.setPreferredAgent!(work,selected);
 assert.deepEqual(await service.agentPreference!(work),{agent:modelApi,inherited:false});
 t.f.sendError=Error('响应遗失');if(includesNotes)t.f.output=mixedOutput;
 await assert.rejects(service.generate(work,ws,selected));
 const next=await scoped(t.make()),pending=await next.read(work,article);assert.equal(pending?.state,'pending');
 assert.equal(t.submits[0].connectionId,'reader-model-api');
 assert.equal(Object.hasOwn(t.submits[0],'notesText'),includesNotes);
 await next.agents(work);await assert.rejects(next.generate(work,ws,selected));t.f.sendError=null;
 t.f.afterCatalog=()=>{throw Error('API 核对原回执不必重新打开 Agent 目录');};
 t.f.editReply=r=>{(r.agent as Record<string,unknown>).connectionId='hermes-a2a-local';};
 await assert.rejects(next.inspect(work,article,pending!.operationId));assert.equal((await next.read(work,article))?.state,'pending');
 t.f.editReply=()=>{};const ready=await next.inspect(work,article,pending!.operationId);
 assert.equal(ready.generatedBy?.agent.connectionId,'reader-model-api');
 assert.equal(ready.generatedBy?.agent.profile,modelApi.profile);
 assert.equal(t.submits.length,1);assert.equal(t.inspections.length,2);
 assert.ok(t.inspections.every(k=>k.connectionId==='reader-model-api'&&k.operationId===pending!.operationId));
 t.f.online=false;assert.deepEqual((await next.read(work,article))?.generatedBy,ready.generatedBy);
});

test('a definitive API refusal leaves a rejected review for explicit replacement; an ambiguous response remains pending',async()=>{
 const t=fixture();t.f.catalog=[modelApi];
 const [a]=await t.service.agents(work);
 t.f.sendError=new BridgeError('synthetic',403,'reader_api_auth');
 const rejected=await t.service.generate(work,workspace(),a);assert.equal(rejected.state,'rejected');assert.match(rejected.issue!,/API/);
 t.f.sendError=null;t.f.mode='pending';
 const pending=await t.service.generate(work,workspace(),a,{replaceOperationId:rejected.operationId});
 assert.equal(pending.state,'pending');
 t.f.inspectError=new BridgeError('synthetic',404,'reader_map_not_found');
 await assert.rejects(t.service.inspect(work,article,pending.operationId));
 assert.equal((await t.service.read(work,article))?.state,'pending');assert.equal(t.submits.length,2);
});

test('a downgraded Bridge cannot consume a new pending API receipt, and a matching Bridge can still recover it',async()=>{
  const t=fixture();t.f.catalog=[modelApi];t.f.mode='pending';
  const pending=await t.generate();assert.equal(pending.reviewVersion,4);
  t.f.versions=[1,2,3];t.f.inspectError=new BridgeError('未知的复习版本',400,'reader_map_invalid');
  await assert.rejects(t.make().inspect(work,article,pending.operationId),/更新.*Bridge.*(?:短复习|单选|版本 4)/);
  assert.deepEqual(await t.make().read(work,article),pending);
  t.f.inspectError=null;t.f.mode='complete';t.f.versions=[4];
  assert.equal((await t.make().inspect(work,article,pending.operationId)).state,'ready');
  assert.equal(t.submits.length,1);
});

test('reopening across Works and articles restores only the requested deck and can continue offline',async()=>{
  const {f,make,submits,generate,captures}=fixture();const one=await generate(),two=await generate(otherWork),three=await generate(work,otherArticle);
  const count=captures.length;f.online=false;const restored=make();
  assert.deepEqual((await restored.read(work,article))?.ratings,[null,null,null]);
  assert.deepEqual((await restored.rate(work,article,one.operationId,0,'known')).ratings,['known',null,null]);
  assert.equal((await restored.read(otherWork,article))?.operationId,two.operationId);assert.equal((await restored.read(work,otherArticle))?.operationId,three.operationId);
  assert.deepEqual((await make().inspect(work,article,one.operationId)).ratings,['known',null,null]);
  assert.equal(submits.length,3);assert.equal(captures.length,count);
  await assert.rejects(restored.rate(otherWork,article,one.operationId,1,'again'));await assert.rejects(restored.rate(work,otherArticle,one.operationId,0,'again'));
  assert.deepEqual((await restored.read(otherWork,article))?.ratings,[null,null,null]);
});

test('a lost acknowledgement survives restart; inspection uses only the original key and never resubmits text',async()=>{
  const {f,make,service,submits,inspections,generate}=fixture();f.sendError=Error('lost acknowledgement');
  await assert.rejects(generate(),/lost/);const pending=await make().read(work,article);assert.equal(pending?.state,'pending');
  await assert.rejects(service.generate(work,workspace(),choice));f.sendError=null;f.mode='pending';const reopened=make();
  assert.equal((await reopened.inspect(work,article,pending!.operationId)).state,'pending');f.mode='complete';
  assert.equal((await reopened.inspect(work,article,pending!.operationId)).state,'ready');
  const expected={reviewVersion:4,operationId:pending!.operationId,sourceId:article,sourceDigest:digest(sourceText),agentId:'reader',agentIdentity:choice.identity};
  assert.deepEqual(inspections,[expected,expected]);assert.equal(submits.length,1);
});

test('a changed source or ungrounded output is rejected; only explicit replacement of that operation generates again',async()=>{
  const {f,generate,service,submits}=fixture();f.afterSend=async()=>{f.text+='\n修订内容。';};
  const changed=await generate();assert.equal(changed.state,'rejected');assert.match(changed.issue!,/原文/);assert.deepEqual(changed.cards,[]);
  f.afterSend=async()=>{};f.output=JSON.stringify({version:4,cards:[{...cards[0],quote:'不存在的引文。'}]});
  await assert.rejects(service.generate(work,workspace(),choice));
  const invalid=await service.generate(work,workspace(),choice,{replaceOperationId:changed.operationId});assert.equal(invalid.state,'rejected');assert.deepEqual(invalid.ratings,[]);
  await assert.rejects(service.generate(work,workspace(),choice,{replaceOperationId:changed.operationId}));
  f.output=output;const ready=await service.generate(work,workspace(),choice,{replaceOperationId:invalid.operationId});
  assert.equal(ready.state,'ready');assert.equal(new Set(submits.map(s=>s.operationId)).size,3);
});

test('confirmed missing or failed Hermes tasks can be replaced explicitly after inspection',async()=>{
  for(const [status,code] of [[404,'reader_map_not_found'],[422,'reader_map_task_failed']] as const){
    const {f,generate,service,make,submits}=fixture();f.mode='pending';const pending=await generate();
    f.inspectError=new BridgeError('synthetic',status,code);const rejected=await make().inspect(work,article,pending.operationId);
    assert.equal(rejected.state,'rejected');assert.ok(rejected.issue);assert.deepEqual(rejected.cards,[]);
    f.mode='complete';const regenerated=await service.generate(work,workspace(),choice,{replaceOperationId:pending.operationId});
    assert.equal(regenerated.state,'ready');assert.equal(submits.length,2);
  }
});

test('a switched view, removed material or wrong native binding cannot send, even during a reservation',async()=>{
  const {f,service,submits,generate,files}=fixture();const [a]=await service.agents(work);
  let active=true;f.afterCapture=()=>{active=false;};await assert.rejects(service.generate(work,workspace(),a,{isCurrent:()=>active}));
  assert.equal(await service.read(work,article),null);assert.equal(submits.length,0);
  active=true;f.afterCapture=()=>{};f.validWorkspace=false;await assert.rejects(generate());f.validWorkspace=true;
  await assert.rejects(service.generate(work,{...workspace(),workspaceId:'bad/id'},a));await assert.rejects(service.read('bad/id',article));
  f.afterSave=()=>{f.validSource=false;};await assert.rejects(generate());f.validSource=true;
  assert.equal(await service.read(work,article),null);assert.equal(submits.length,0);assert.ok([...files.keys()].every(k=>k===key()));
});

test('a beforeCapture flush is conditional on a current view and gates the frozen article contents',async()=>{
  const {f,service,submits}=fixture();const [a]=await service.agents(work);let flushed=0;
  await assert.rejects(service.generate(work,workspace(),a,{beforeCapture:async()=>{flushed++;},isCurrent:()=>false}));
  assert.equal(flushed,0);const updated=sourceText+'\n新保存的正文。';
  const ready=await service.generate(work,workspace(),a,{beforeCapture:async()=>{flushed++;f.text=updated;}});
  assert.equal(ready.sourceDigest,digest(updated));assert.equal(submits[0].text,updated);assert.equal(flushed,1);
});

test('catalog capability and selected identity are rechecked at send and on returned results',async()=>{
  const {f,service,submits,generate}=fixture();f.versions=undefined;
  await assert.rejects(service.agents(work),/更新.*Bridge|Bridge.*更新/);assert.equal(submits.length,0);
  f.versions=[4];f.catalog=[choice,choice];await assert.rejects(service.agents(work));f.catalog=[choice];
  await service.agents(work);await assert.rejects(service.generate(work,workspace(),{...choice,identity:'c'.repeat(64)}));
  f.afterSave=()=>{f.catalog=[];};await assert.rejects(service.generate(work,workspace(),choice));assert.equal(submits.length,0);
  f.afterSave=()=>{};f.catalog=[choice];f.afterSend=async()=>{f.catalog=[{...choice,identity:'d'.repeat(64)}];};
  await assert.rejects(generate());assert.equal((await service.read(work,article))?.state,'pending');assert.equal(submits.length,1);
});

test('re-pairing while a send is in flight cannot publish or inspect with the new pairing',async()=>{
  const {f,generate,service,make,inspections}=fixture();f.afterSend=async()=>{f.token='second-synthetic';};await assert.rejects(generate());
  const pending=(await service.read(work,article))!;assert.equal(pending.state,'pending');await assert.rejects(make().inspect(work,article,pending.operationId));assert.equal(inspections.length,0);
  f.token=token;assert.equal((await make().inspect(work,article,pending.operationId)).state,'ready');
});

test('pending and complete envelopes must name the same operation, reviewed source, agent and Hermes task',async()=>{
  const {f,service,generate}=fixture();f.mode='pending';const pending=await generate();
  const mutate:Array<(v:Record<string,unknown>)=>void>=[v=>{v.workId=otherWork;},v=>{v.sourceId=otherArticle;},v=>{v.reviewVersion=1;},v=>{v.operationId=crypto.randomUUID();},v=>{v.agentIdentity='a'.repeat(64);},v=>{v.sourceDigest='a'.repeat(64);},v=>{v.agent={...(v.agent as object),profile:'foreign'};},v=>{v.contextId='other-context';},v=>{v.taskId='other-task';}];
  for(const edit of mutate){f.editReply=edit;await assert.rejects(service.inspect(work,article,pending.operationId));}
  f.mode='complete';f.editReply=v=>{v.taskId='other-task';};await assert.rejects(service.inspect(work,article,pending.operationId));
  f.editReply=v=>{v.generatedAt='invalid';};await assert.rejects(service.inspect(work,article,pending.operationId));
  assert.equal((await service.read(work,article))?.state,'pending');
  f.editReply=()=>{};assert.equal((await service.inspect(work,article,pending.operationId)).state,'ready');
});

test('a late same-operation publication cannot reset ratings saved by a second window',async()=>{
  const {f,service,make,generate}=fixture();const sent=deferred(),finish=deferred();f.afterSend=async()=>{sent.resolve();await finish.promise;};
  const first=generate();await sent.promise;const reopened=make(),id=(await reopened.read(work,article))!.operationId;
  await reopened.inspect(work,article,id);await reopened.rate(work,article,id,0,'again');finish.resolve();
  assert.deepEqual((await first).ratings,['again',null,null]);assert.deepEqual((await service.read(work,article))?.ratings,['again',null,null]);
});

test('a late result and stale ratings cannot overwrite an explicitly replaced session',async()=>{
  const {f,service,make,generate}=fixture();const sent=deferred(),finish=deferred();f.afterSend=async()=>{sent.resolve();await finish.promise;};
  const first=generate();await sent.promise;const reopened=make(),id=(await reopened.read(work,article))!.operationId;
  const [agent]=await reopened.agents(work);f.afterSend=async()=>{};const replacement=await reopened.generate(work,workspace(),agent,{replaceOperationId:id});
  finish.resolve();await assert.rejects(first);await assert.rejects(service.rate(work,article,id,0,'again'));
  assert.deepEqual(await service.read(work,article),replacement);
});

test('concurrent ratings merge across windows; stale again cannot downgrade a known answer',async()=>{
  const {generate,make}=fixture(),deck=await generate(),a=make(),b=make(),id=deck.operationId;
  await Promise.all([a.rate(work,article,id,0,'again'),b.rate(work,article,id,1,'known')]);
  await a.rate(work,article,id,0,'known');assert.deepEqual((await b.rate(work,article,id,0,'again')).ratings,['known','known',null]);
  for(const index of [-1,.5,3,NaN])await assert.rejects(b.rate(work,article,id,index,'known'));
  await assert.rejects(b.rate(work,article,id,2,'other' as 'known'));await assert.rejects(b.rate(work,article,id,2,'again',()=>false));
  assert.deepEqual((await b.read(work,article))?.ratings,['known','known',null]);
});

test('view switching during rating or publication acknowledgements leaves existing local state recoverable',async()=>{
  const {f,generate,make,service}=fixture();f.mode='pending';const pending=await generate();let active=true;f.mode='complete';f.afterSave=()=>{active=false;};
  await assert.rejects(service.inspect(work,article,pending.operationId,()=>active));assert.equal((await make().read(work,article))?.state,'pending');
  f.afterSave=()=>{};const ready=await make().inspect(work,article,pending.operationId);active=true;f.afterSave=()=>{active=false;};
  await assert.rejects(service.rate(work,article,ready.operationId,0,'known',()=>active));assert.deepEqual((await make().read(work,article))?.ratings,[null,null,null]);
});

test('corrupt or over-limit saved runs are preserved; an unacknowledged reservation never sends',async()=>{
  const {files,f,writes,make,generate,submits}=fixture();f.dropWrites=true;
  await assert.rejects(generate());assert.equal(submits.length,0);f.dropWrites=false;
  const ready=await generate();const original=structuredClone(files.get(key())) as {schemaVersion:number,run:Record<string,unknown>};
  const mutate:Array<(v:typeof original)=>void>=[v=>{v.schemaVersion=4;},v=>{v.run.sourceId=otherArticle;},v=>{v.run.workspaceId='../spoof';},v=>{v.run.sourceDigest='bad';},v=>{v.run.ratings=['known'];},v=>{v.run.ratings=['maybe',null,null];},v=>{v.run.cards=Array(1000).fill(cards[0]);},v=>{v.run.cards=[cards[0],cards[0],cards[2]];},v=>{v.run.cards=[{...cards[0],quote:''},cards[1],cards[2]];},v=>{v.run.raw=sourceText;},v=>{delete v.run.generatedBy;},v=>{(v.run.generatedBy as Record<string,unknown>).runId=null;}];
  for(const edit of mutate){const invalid=structuredClone(original);edit(invalid);files.set(key(),invalid);const count=writes.length;
    await assert.rejects(make().read(work,article));await assert.rejects(make().rate(work,article,ready.operationId,0,'again'));assert.equal(writes.length,count);assert.deepEqual(files.get(key()),invalid);}
});

test('the selected Work map preference is reusable only under its paired namespace; review does not change it',async()=>{
  const {f,service,make,files,writes,generate}=fixture();assert.equal(await service.preferredAgent(work),null);
  const pref='reader-map-agent-v1-'+work;files.set(pref,{schemaVersion:1,workId:work,pairing:await pairedBridgeNamespace(url,token),agent:choice});
  assert.deepEqual(await service.preferredAgent(work),choice);assert.equal(await service.preferredAgent(otherWork),null);
  const ready=await generate();assert.ok(!writes.includes(pref));f.token='second-synthetic';await assert.rejects(make().preferredAgent(work));
  f.versions=[];await assert.rejects(make().agents(work),/Bridge/);assert.deepEqual((await make().read(work,article))?.cards,cards);
  assert.deepEqual((await make().rate(work,article,ready.operationId,2,'again')).ratings,[null,null,'again']);
});


test('explicit offline reassessment can change a known card; a stale displayed rating cannot overwrite it',async()=>{
  const {f,generate,make}=fixture(),deck=await generate(),reopened=make(),id=deck.operationId;f.online=false;
  await reopened.rate(work,article,id,0,'known',()=>true,null);
  assert.equal((await reopened.rate(work,article,id,0,'again',()=>true,null)).ratings[0],'known');
  assert.equal((await reopened.rate(work,article,id,0,'again',()=>true,'known')).ratings[0],'again');
  assert.equal((await make().rate(work,article,id,0,'known',()=>true,null)).ratings[0],'again');
  assert.equal((await make().rate(work,article,id,0,'known',()=>true,'again')).ratings[0],'known');
});

test('an explicit offline restore keeps the prior deck and exact ratings after a rejected replacement',async()=>{
  const {f,generate,make,service,submits}=fixture();const original=await generate();
  const rated=await service.rate(work,article,original.operationId,1,'known');
  f.output='{"cards":[]}';const rejected=await service.generate(work,workspace(),choice,{replaceOperationId:original.operationId});
  assert.equal(rejected.state,'rejected');assert.equal(rejected.canRestore,true);assert.deepEqual(rejected.cards,[]);
  const secondBad=await service.generate(work,workspace(),choice,{replaceOperationId:rejected.operationId});assert.equal(secondBad.canRestore,true);
  f.online=false;const offline=make();assert.equal((await offline.read(work,article))?.canRestore,true);
  await assert.rejects(offline.restore(work,article,rejected.operationId));await assert.rejects(offline.restore(otherWork,article,secondBad.operationId));
  assert.deepEqual(await offline.restore(work,article,secondBad.operationId,()=>true),rated);assert.equal(submits.length,3);
  assert.deepEqual(await make().read(work,article),rated);assert.equal(rated.canRestore,undefined);
});

test('uncertain replacement stays inspectable until an explicit restore and a late result cannot displace restored cards',async()=>{
  const {f,generate,service,make,files}=fixture(),original=await generate(),sent=deferred(),finish=deferred();
  const rated=await service.rate(work,article,original.operationId,2,'again');f.afterSend=async()=>{sent.resolve();await finish.promise;};
  const replacement=service.generate(work,workspace(),choice,{replaceOperationId:original.operationId});await sent.promise;
  const pending=(await make().read(work,article))!;assert.equal(pending.canRestore,true);assert.equal(pending.state,'pending');
  f.online=false;assert.deepEqual(await make().restore(work,article,pending.operationId),rated);f.online=true;finish.resolve();await assert.rejects(replacement);
  assert.deepEqual(await make().read(work,article),rated);f.afterSend=async()=>{};
  const fresh=await service.generate(work,workspace(),choice,{replaceOperationId:original.operationId});assert.equal(fresh.canRestore,undefined);
  assert.doesNotMatch(JSON.stringify(files.get(key())),new RegExp(original.operationId));
});

test('a stored backup from another article or a recursive backup cannot be restored or overwritten',async()=>{
  const {f,generate,service,make,files,writes}=fixture();const original=await generate();f.mode='pending';
  const replacement=await service.generate(work,workspace(),choice,{replaceOperationId:original.operationId});
  const raw=files.get(key()) as {run:{previousReady:Record<string,unknown>}};assert.ok(raw.run.previousReady);
  for(const change of [{sourceId:otherArticle},{previousReady:raw.run.previousReady},{operationId:replacement.operationId}]){
    const corrupted={...raw,run:{...raw.run,previousReady:{...raw.run.previousReady,...change}}};files.set(key(),corrupted);const count=writes.length;
    await assert.rejects(make().read(work,article));await assert.rejects(make().restore(work,article,replacement.operationId));assert.equal(writes.length,count);
  }
});

test('material removed while verifying the final Agent catalog cannot be sent',async()=>{
  const {f,service,submits}=fixture();const [agent]=await service.agents(work);f.afterCatalog=()=>{f.validSource=false;};
  await assert.rejects(service.generate(work,workspace(),agent));assert.equal(submits.length,0);
  f.validSource=true;assert.equal(await service.read(work,article),null);
});

// Exact JSON written by the archived v1 service, including its original field order and missing reviewVersion.
// These synthetic records are fixed independently of the current serializer.
const v1Records={
  "ready": "{\"schemaVersion\":1,\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"run\":{\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"workspaceId\":\"20261130000000-reader1\",\"operationId\":\"2d3ba79e-a444-4d8c-9638-697347968af4\",\"sourceDigest\":\"b6f20669659ddfbc6454bf88558896998f6e686959a16432fce315eae2fc2f10\",\"sourceTitle\":\"蒸发实验\",\"pairing\":\"bridge:1d17c6122849b65564cfdf02ca39adf927425a947348eeef91ef0f35a780071c\",\"agent\":{\"agentId\":\"reader\",\"profile\":\"reading\",\"connectionId\":\"hermes-a2a-local\",\"installId\":null,\"name\":\"阅读\",\"identity\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\"},\"state\":\"ready\",\"cards\":[{\"kind\":\"recall\",\"question\":\"甲组把水放在哪里？\",\"answer\":\"甲组把水放在阴凉处。\",\"passage\":\"P2\",\"quote\":\"甲组把水放在阴凉处。\"},{\"kind\":\"explain\",\"question\":\"两组起始水量有什么共同点？\",\"answer\":\"两组起始水量相同。\",\"passage\":\"P2\",\"quote\":\"乙组在阳光下放置同样多的水。\"},{\"kind\":\"apply\",\"question\":\"三小时后应该对照哪项观测？\",\"answer\":\"对照两组剩余水量，记录提到乙组较少。\",\"passage\":\"P2\",\"quote\":\"三小时后乙组剩余的水较少。\"}],\"ratings\":[null,\"again\",null],\"generatedBy\":{\"agent\":{\"agentId\":\"reader\",\"profile\":\"reading\",\"connectionId\":\"hermes-a2a-local\",\"installId\":null},\"originChatId\":\"review-context-2d3ba79e-a444-4d8c-9638-697347968af4\",\"runId\":\"review-task-2d3ba79e-a444-4d8c-9638-697347968af4\",\"generatedAt\":\"2026-11-30T01:02:03.000Z\"}}}",
  "pending": "{\"schemaVersion\":1,\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"run\":{\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"workspaceId\":\"20261130000000-reader1\",\"operationId\":\"315aa51f-7a48-4782-98a6-2d63725eee31\",\"sourceDigest\":\"b6f20669659ddfbc6454bf88558896998f6e686959a16432fce315eae2fc2f10\",\"sourceTitle\":\"蒸发实验\",\"pairing\":\"bridge:1d17c6122849b65564cfdf02ca39adf927425a947348eeef91ef0f35a780071c\",\"agent\":{\"agentId\":\"reader\",\"profile\":\"reading\",\"connectionId\":\"hermes-a2a-local\",\"installId\":null,\"name\":\"阅读\",\"identity\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\"},\"cards\":[],\"ratings\":[],\"state\":\"pending\",\"receipt\":{\"contextId\":\"review-context-315aa51f-7a48-4782-98a6-2d63725eee31\",\"taskId\":\"review-task-315aa51f-7a48-4782-98a6-2d63725eee31\"}}}",
  "rejected": "{\"schemaVersion\":1,\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"run\":{\"workId\":\"20261130000000-work001\",\"sourceId\":\"20261130000000-source1\",\"workspaceId\":\"20261130000000-reader1\",\"operationId\":\"cb492ea0-244e-49e3-b32f-6ddbdce7c440\",\"sourceDigest\":\"b6f20669659ddfbc6454bf88558896998f6e686959a16432fce315eae2fc2f10\",\"sourceTitle\":\"蒸发实验\",\"pairing\":\"bridge:1d17c6122849b65564cfdf02ca39adf927425a947348eeef91ef0f35a780071c\",\"agent\":{\"agentId\":\"reader\",\"profile\":\"reading\",\"connectionId\":\"hermes-a2a-local\",\"installId\":null,\"name\":\"阅读\",\"identity\":\"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\"},\"cards\":[],\"ratings\":[],\"state\":\"rejected\",\"issue\":\"复习卡需要 1 至 5 个不同的问题，每张须包含有效的题型、题目、答案和引文。\"}}"
} as const;

function oldRecord(kind:keyof typeof v1Records){
  return JSON.parse(v1Records[kind]) as {schemaVersion:1,workId:string,sourceId:string,run:ReviewRun};
}
const v1Output=JSON.stringify({version:1,cards:oldRecord('ready').run.cards});

for (const version of [2,3] as const) test('an unfinished v'+version+' operation resumes its original contract and restores its original ratings after a failed short deck',async()=>{
  const t=fixture(), original=oldRecord('pending'), withNotes=version===3;
  const saved={...original,run:{...original.run,reviewVersion:version,sourceDigest:digest(sourceText),
    ...(withNotes?{notesDocumentId:workspace().notesDocumentId,notesDigest:digest(notesText)}:{})}};
  const storedKey=withNotes?mixedKey():key(), oldCards=withNotes?legacyNoteCards:legacyArticleCards;
  t.files.set(storedKey,saved);t.f.versions=[version];t.f.output=JSON.stringify({version,cards:oldCards});
  const port=withNotes?(await t.service.forReading(work,workspace())).service:t.service;
  const pending=await port.read(work,article);
  assert.equal(pending?.state,'pending');assert.equal(t.writes.length,0);
  await assert.rejects(port.agents(work),/Bridge/);
  t.f.versions=[4,5];
  await assert.rejects(port.inspect(work,article,saved.run.operationId),new RegExp('版本 '+version+'.*核对'));
  assert.deepEqual(t.inspections,[]);assert.deepEqual(t.files.get(storedKey),saved);
  t.f.versions=[version];
  const ready=await port.inspect(work,article,saved.run.operationId);
  assert.equal(ready.state,'ready');assert.equal(ready.reviewVersion,version);assert.deepEqual(ready.cards,oldCards);
  assert.ok(ready.cards.every(card=>!Object.hasOwn(card,'format')&&!Object.hasOwn(card,'choices')));
  assert.deepEqual(t.inspections,[{reviewVersion:version,operationId:saved.run.operationId,sourceId:article,
    sourceDigest:digest(sourceText),agentId:choice.agentId,agentIdentity:choice.identity,...(withNotes?{notesDigest:digest(notesText)}:{})}]);
  assert.deepEqual(t.submits,[]);t.f.online=false;
  const rated=await port.rate(work,article,ready.operationId,0,'again');assert.equal(rated.ratings[0],'again');
  t.f.online=true;t.f.versions=[1,2,3,4,5];const [agent]=await port.agents(work);
  const rejected=await port.generate(work,workspace(),agent,{replaceOperationId:ready.operationId});
  assert.equal(rejected.state,'rejected');assert.equal(rejected.reviewVersion,withNotes?5:4);
  assert.deepEqual(rejected.cards,[]);t.f.online=false;
  assert.deepEqual(await port.restore!(work,article,rejected.operationId),rated);
});

test('a new operation requests v4, persists its choices, takeaway and optional second passage under the original private key, and resumes offline',async()=>{
  const {f,generate,make,files,submits}=fixture();f.versions=[4];
  const ready=await generate();assert.equal(ready.state,'ready');assert.equal(ready.reviewVersion,4);
  assert.deepEqual(ready.cards,cards);assert.equal(submits.length,1);assert.equal(submits[0].reviewVersion,4);
  const raw=files.get(key()) as {schemaVersion:number,run:{reviewVersion:number}};assert.equal(raw.schemaVersion,1);assert.equal(raw.run.reviewVersion,4);
  assert.deepEqual([...files.keys()],[key()]);f.online=false;
  assert.deepEqual((await make().read(work,article))?.cards,cards);
  const rated=await make().rate(work,article,ready.operationId,1,'again');assert.deepEqual(rated.ratings,[null,'again',null]);assert.deepEqual(rated.cards,cards);
});

test('a v1–3 catalog cannot create or silently downgrade new review questions and preserves historical bytes',async()=>{
  const {f,service,files,submits,writes,captures}=fixture();files.set(key(),oldRecord('rejected'));f.versions=[1,2,3];
  await assert.rejects(service.agents(work),/更新.*Bridge.*(?:单选|短题|短复习|版本 4)/);
  assert.equal(submits.length,0);assert.equal(captures.length,0);assert.equal(writes.length,0);assert.equal(JSON.stringify(files.get(key())),v1Records.rejected);
  f.versions=[1,2,3,4];await service.agents(work);f.versions=[1,2,3];
  await assert.rejects(service.generate(work,workspace(),choice,{replaceOperationId:oldRecord('rejected').run.operationId}),/更新.*Bridge.*(?:单选|短题|短复习|版本 4)/);
  assert.equal(submits.length,0);assert.equal((await service.read(work,article))?.state,'rejected');
});

test('fixed legacy pending, ready and rejected records open offline without any storage write',async()=>{
  const {f,service,files,writes,inspections,submits}=fixture();f.online=false;
  for(const kind of ['pending','ready','rejected'] as const){
    const stored=oldRecord(kind);files.set(key(),stored);const run=await service.read(work,article);
    assert.equal(run?.state,kind);assert.equal(run?.reviewVersion,1);assert.deepEqual(run?.cards,stored.run.cards);assert.deepEqual(run?.ratings,stored.run.ratings);
    if(kind!=='pending')assert.deepEqual(await service.inspect(work,article,stored.run.operationId),run);
    assert.equal(JSON.stringify(files.get(key())),v1Records[kind]);
  }
  assert.equal(writes.length,0);assert.equal(inspections.length,0);assert.equal(submits.length,0);
  const stored=oldRecord('ready');files.set(key(),stored);const rated=await service.rate(work,article,stored.run.operationId,1,'known',()=>true,'again');
  assert.deepEqual(rated.ratings,[null,'known',null]);assert.deepEqual(rated.cards,stored.run.cards);assert.equal(rated.reviewVersion,1);
  assert.equal(Object.hasOwn((files.get(key()) as typeof stored).run,'reviewVersion'),false);
});

test('a historical pending operation retries its original v1 inspect key on either capable Bridge without submitting text',async()=>{
  for(const versions of [[1],[1,2]]){
    const {f,make,files,inspections,submits}=fixture(),stored=oldRecord('pending');files.set(key(),stored);f.versions=versions;f.text=legacySource;f.output=v1Output;
    const keyFields={reviewVersion:1,operationId:stored.run.operationId,sourceId:article,sourceDigest:stored.run.sourceDigest,agentId:'reader',agentIdentity:choice.identity};
    f.mode='pending';assert.equal((await make().inspect(work,article,stored.run.operationId)).reviewVersion,1);assert.equal(JSON.stringify(files.get(key())),v1Records.pending);
    f.mode='complete';const ready=await make().inspect(work,article,stored.run.operationId);assert.equal(ready.operationId,stored.run.operationId);
    assert.equal(ready.reviewVersion,1);assert.deepEqual(ready.cards,oldRecord('ready').run.cards);
    assert.deepEqual(inspections,[keyFields,keyFields]);assert.equal(submits.length,0);
  }
});

test('an old pending operation refuses a v2-only catalog and mismatched envelope, and rejects a mislabeled output without upgrading',async()=>{
  const {f,service,files,inspections,submits}=fixture(),stored=oldRecord('pending');files.set(key(),stored);f.text=legacySource;f.versions=[2];
  await assert.rejects(service.inspect(work,article,stored.run.operationId));assert.equal(inspections.length,0);
  f.versions=[1,2];f.editReply=r=>{r.reviewVersion=2;};await assert.rejects(service.inspect(work,article,stored.run.operationId));
  assert.equal(JSON.stringify(files.get(key())),v1Records.pending);f.editReply=()=>{};
  f.output=output;const rejected=await service.inspect(work,article,stored.run.operationId);assert.equal(rejected.state,'rejected');assert.equal(rejected.reviewVersion,1);
  assert.equal(submits.length,0);assert.deepEqual(inspections.map(k=>k.reviewVersion),[1,1]);
});

test('an incorrect envelope leaves v4 pending for inspection; a v1 card packet in a v4 envelope never becomes a deck',async()=>{
  const {f,generate,make,inspections,submits}=fixture();f.editReply=r=>{r.reviewVersion=1;};await assert.rejects(generate());
  const pending=(await make().read(work,article))!;assert.equal(pending.state,'pending');assert.equal(pending.reviewVersion,4);
  f.editReply=()=>{};f.output=v1Output;const rejected=await make().inspect(work,article,pending.operationId);
  assert.equal(rejected.state,'rejected');assert.deepEqual(rejected.cards,[]);assert.equal(inspections[0].reviewVersion,4);assert.equal(submits.length,1);
  f.online=false;assert.deepEqual(await make().read(work,article),rejected);
});

test('a v4 replacement keeps a v1 deck and ratings for explicit offline restoration even after failed distillation',async()=>{
  const {f,files,service,make,submits}=fixture(),stored=oldRecord('ready');files.set(key(),stored);const [agent]=await service.agents(work);f.output=v1Output;
  const rejected=await service.generate(work,workspace(),agent,{replaceOperationId:stored.run.operationId});assert.equal(rejected.state,'rejected');assert.equal(rejected.reviewVersion,4);assert.equal(rejected.canRestore,true);
  const persisted=files.get(key()) as {run:{reviewVersion:number,previousReady:ReviewRun}};
  assert.equal(persisted.run.reviewVersion,4);assert.deepEqual(persisted.run.previousReady,stored.run);assert.equal(Object.hasOwn(persisted.run.previousReady,'reviewVersion'),false);
  f.online=false;const restored=await make().restore(work,article,rejected.operationId);assert.equal(restored.reviewVersion,1);assert.deepEqual(restored.cards,stored.run.cards);
  assert.deepEqual(restored.ratings,[null,'again',null]);assert.deepEqual((files.get(key()) as typeof stored).run,stored.run);assert.equal(submits[0].reviewVersion,4);
});

test('stored deck and nested backup fields are validated against their own version before read, rating or restore',async()=>{
  const {f,files,service,generate,make,writes}=fixture();const ready=await generate(),v4=structuredClone(files.get(key())) as {run:ReviewRun};
  f.mode='pending';const pending=await service.generate(work,workspace(),choice,{replaceOperationId:ready.operationId});const withBackup=files.get(key()) as {run:ReviewRun&{previousReady:ReviewRun}};
  for(const version of [undefined,null,0,1,2,3,'4',5]){
    const invalid=structuredClone(v4),badRun=invalid.run as unknown as Record<string,unknown>;
    if(version===undefined)delete badRun.reviewVersion;else badRun.reviewVersion=version;
    files.set(key(),invalid);const before=writes.length;await assert.rejects(make().read(work,article));await assert.rejects(make().rate(work,article,ready.operationId,0,'again'));assert.equal(writes.length,before);
  }
  for(const invalidBackup of [{...oldRecord('ready').run,reviewVersion:2},{...v4.run,reviewVersion:1},{...v4.run,reviewVersion:77}]){
    files.set(key(),{...withBackup,run:{...withBackup.run,previousReady:invalidBackup}});const before=writes.length;
    await assert.rejects(make().read(work,article));await assert.rejects(make().restore(work,article,pending.operationId));assert.equal(writes.length,before);
  }
});

test('a late result cannot publish across a same-operation version change while pending',async()=>{
  const {f,files,generate,make}=fixture(),sent=deferred(),finish=deferred();f.afterSend=async()=>{sent.resolve();await finish.promise;};
  const running=generate();await sent.promise;const raw=files.get(key()) as {run:ReviewRun};
  const changed={...raw,run:{...raw.run,reviewVersion:1}};files.set(key(),changed);finish.resolve();await assert.rejects(running);
  assert.equal((await make().read(work,article))?.state,'pending');assert.deepEqual(files.get(key()),changed);
});


test('explicit retry of a released v1 rejection uses the real paired v4 HTTP route and rejects a legacy-shaped Hermes reply',async t=>{
  const bridge=await setupBridge(t,output),{f,files,service,make}=fixture(bridge.call.base);f.token=CAP;
  const old=oldRecord('rejected');files.set(key(),old);const [agent]=await service.agents(work);
  await assert.rejects(service.generate(work,workspace(),agent));assert.equal(bridge.tasks.length,0);
  const ready=await service.generate(work,workspace(),agent,{replaceOperationId:old.run.operationId});assert.equal(ready.state,'ready');assert.equal(ready.reviewVersion,4);
  assert.deepEqual(ready.cards,cards);assert.notEqual(ready.operationId,old.run.operationId);assert.equal(bridge.tasks.length,1);
  assert.equal(bridge.tasks[0].id,ready.generatedBy!.runId);assert.equal(bridge.tasks[0].contextId,ready.generatedBy!.originChatId);
  const wrongVersion=await bridge.call('/reader/review-runs/inspect',{reviewVersion:1,operationId:ready.operationId,sourceId:article,sourceDigest:ready.sourceDigest,
    agentId:agent.agentId,agentIdentity:agent.identity},work);
  assert.equal(wrongVersion.status,403);assert.equal(wrongVersion.body.error.code,'reader_map_scope');
  assert.deepEqual(bridge.calls.filter(c=>c.rpc).map(c=>c.rpc!.method),['SendMessage','GetTask']);
  bridge.fixtures.send=bridge.fixtures.get=task=>{
    task.status.message.parts[0].text=v1Output;
    task.artifacts[0].parts[0].text=v1Output;
    return task;
  };
  const rejected=await service.generate(work,workspace(),agent,{replaceOperationId:ready.operationId});assert.equal(rejected.state,'rejected');assert.equal(rejected.reviewVersion,4);
  assert.equal(rejected.canRestore,true);assert.equal(bridge.tasks.length,2);f.online=false;
  assert.deepEqual(await make().restore(work,article,rejected.operationId),ready);assert.deepEqual([...files.keys()],[key()]);
});


async function combined(t:ReturnType<typeof fixture>){
  t.f.output=mixedOutput;const selection=await t.service.forReading(work,workspace());assert.equal(selection.includesNotes,true);
  const [agent]=await selection.service.agents(work);return {app:selection.service,agent};
}

test('article-only operations never read notes; empty native notes reuse the original key and its existing progress',async()=>{
  const t=fixture(),ready=await t.generate();await t.service.rate(work,article,ready.operationId,0,'known');
  assert.equal(t.noteReads.length,0);t.f.notesText='  \n ';const selected=await t.service.forReading(work,workspace());
  assert.equal(selected.includesNotes,false);assert.equal(selected.service,t.service);assert.deepEqual((await selected.service.read(work,article))?.ratings,['known',null,null]);
  assert.deepEqual([...t.files.keys()],[key()]);assert.equal(t.submits.length,1);assert.deepEqual(t.noteReads,[workspace().notesDocumentId]);
  assert.equal(Object.hasOwn(t.submits[0],'notesText'),false);assert.equal(Object.hasOwn(t.submits[0],'notesDigest'),false);
});

test('mixed review freezes only both verified documents, keeps independently rated decks, and reopens offline without reading notes',async()=>{
  const t=fixture(),articleDeck=await t.generate(),ratedArticle=await t.service.rate(work,article,articleDeck.operationId,0,'known');
  const articleBytes=JSON.stringify(t.files.get(key()));const {app,agent}=await combined(t);const mixed=await app.generate(work,workspace(),agent);
  assert.equal(mixed.state,'ready');assert.equal(mixed.reviewVersion,5);assert.equal(mixed.notesDocumentId,workspace().notesDocumentId);assert.equal(mixed.notesDigest,digest(notesText));
  assert.deepEqual(mixed.cards,mixedCards);assert.deepEqual(mixed.ratings,[null]);
  assert.deepEqual(t.submits[1],{reviewVersion:5,operationId:mixed.operationId,sourceId:article,sourceDigest:digest(sourceText),agentId:agent.agentId,agentIdentity:agent.identity,
    notesDigest:digest(notesText),sourceTitle:'蒸发实验',text:sourceText,notesText});
  assert.deepEqual(new Set(t.files.keys()),new Set([key(),mixedKey()]));assert.doesNotMatch(JSON.stringify([...t.files]),/资料草稿标识仅用于测试|笔记草稿标识仅用于测试|synthetic-pair/);
  t.f.online=false;t.f.notesError=Error('应使用本地复习卡，不应读取笔记正文');const prior=t.noteReads.length;
  const reopen=await t.make(false).forReading(work,workspace());assert.equal(reopen.includesNotes,true);assert.deepEqual(await reopen.service.read(work,article),mixed);
  assert.deepEqual((await reopen.service.rate(work,article,mixed.operationId,0,'again')).ratings,['again']);assert.equal(t.noteReads.length,prior);
  assert.deepEqual(await t.service.read(work,article),ratedArticle);assert.equal(JSON.stringify(t.files.get(key())),articleBytes);
  await assert.rejects(t.service.rate(work,article,mixed.operationId,0,'known'));await assert.rejects(reopen.service.rate(work,article,ratedArticle.operationId,0,'known'));
});

test('unknown notes, changed workspace binding, too much text and older Bridges do not silently switch to article-only generation',async()=>{
  const t=fixture(),ws=workspace();await assert.rejects(t.make(false).forReading(work,ws),/笔记/);
  t.f.notesError=Error('原生笔记身份无法核验');await assert.rejects(t.service.forReading(work,ws),/核验/);t.f.notesError=null;
  t.f.notesText='甲'.repeat(30001);await assert.rejects(t.service.forReading(work,ws),/30000|过长/);t.f.notesText=notesText;
  const before=t.noteReads.length;await assert.rejects(t.service.forReading(work,{...ws,notesDocumentId:'20261130000000-spoof01'}));
  t.f.validWorkspace=false;await assert.rejects(t.service.forReading(work,ws));t.f.validWorkspace=true;
  await assert.rejects(t.service.forReading(work,ws,()=>false));assert.equal(t.noteReads.length,before);
  const {service:app}=await t.service.forReading(work,ws);t.f.versions=[1,2,3,4];await assert.rejects(app.agents(work),/更新.*Bridge.*笔记|更新.*笔记.*Bridge/);
  assert.equal(t.submits.length,0);assert.equal(t.writes.length,0);assert.equal(await t.service.read(work,article),null);
});

test('a mixed port is bound to the selected Work, article, reading workspace and native notes identity',async()=>{
  const t=fixture(),{app,agent}=await combined(t),ws=workspace();const n=t.noteReads.length;
  await assert.rejects(app.agents(otherWork));await assert.rejects(app.read(work,otherArticle));await assert.rejects(app.read(otherWork,article));
  for(const bad of [{...ws,notesDocumentId:article},{...ws,notesDocumentId:'20261130000000-other01'},{...ws,workspaceId:'20261130000000-other02'},workspace(work,otherArticle)]){
    await assert.rejects(app.generate(work,bad,agent));
  }
  t.f.nativeNotesId='20261130000000-other01';await assert.rejects(app.generate(work,ws,agent));
  assert.equal(t.noteReads.length,n);assert.equal(t.submits.length,0);assert.equal(t.writes.length,0);
});

test('notes emptied after selection or edited during a reservation never dispatch a stale body',async()=>{
  const t=fixture(),{app,agent}=await combined(t);t.f.notesText='';await assert.rejects(app.generate(work,workspace(),agent),/笔记/);assert.equal(t.submits.length,0);
  t.f.notesText=notesText;t.f.afterSave=()=>{t.f.notesText='预约之后的未授权新版本';};await assert.rejects(app.generate(work,workspace(),agent),/笔记/);
  assert.equal(await app.read(work,article),null);assert.equal(t.submits.length,0);assert.equal(await t.service.read(work,article),null);
});

test('a recovered mixed operation inspects only both digests and rejects different, missing or extra notes identity fields on replies',async()=>{
  const t=fixture(),{app,agent}=await combined(t);t.f.sendError=Error('lost');await assert.rejects(app.generate(work,workspace(),agent),/lost/);
  const pending=(await app.read(work,article))!;const {service:reopened}=await t.make().forReading(work,workspace());t.f.sendError=null;t.f.mode='pending';
  for(const mutate of [(v:Record<string,unknown>)=>{delete v.notesDigest;},(v:Record<string,unknown>)=>{v.notesDigest=digest('别的笔记');},
    (v:Record<string,unknown>)=>{v.notesDocumentId=workspace().notesDocumentId;},(v:Record<string,unknown>)=>{v.notesText=notesText;},(v:Record<string,unknown>)=>{v.reviewVersion=2;}]){
    t.f.editReply=mutate;await assert.rejects(reopened.inspect(work,article,pending.operationId));
  }
  t.f.editReply=()=>{};t.f.mode='complete';const ready=await reopened.inspect(work,article,pending.operationId);assert.equal(ready.state,'ready');
  const expected={reviewVersion:5,operationId:pending.operationId,sourceId:article,sourceDigest:digest(sourceText),notesDigest:digest(notesText),agentId:agent.agentId,agentIdentity:agent.identity};
  for(const request of t.inspections)assert.deepEqual(request,expected);assert.equal(t.submits.length,1);
});

test('a note digest or citation that changes before publication cannot displace a previous mixed deck or article progress',async()=>{
  const t=fixture(),articleDeck=await t.generate(),{app,agent}=await combined(t);const previous=await app.generate(work,workspace(),agent);
  const initial=await app.rate(work,article,previous.operationId,0,'known');
  t.f.afterSend=async()=>{t.f.notesText=notesText+'\n新增观察。';};
  const changed=await app.generate(work,workspace(),agent,{replaceOperationId:previous.operationId});assert.equal(changed.state,'rejected');assert.match(changed.issue!,/笔记/);assert.equal(changed.canRestore,true);
  t.f.afterSend=async()=>{};t.f.output=JSON.stringify({version:5,cards:[{...mixedCards[0],support:{passage:'N2',quote:'原文中出现但不在笔记中'}}]});
  const rejected=await app.generate(work,workspace(),agent,{replaceOperationId:changed.operationId});assert.equal(rejected.state,'rejected');assert.equal(rejected.canRestore,true);
  t.f.online=false;t.f.notesError=Error('离线');assert.deepEqual(await app.restore!(work,article,rejected.operationId),initial);assert.deepEqual(await t.service.read(work,article),articleDeck);
});

test('neither storage scope accepts an interchanged version, directly stored notes, wrong notes identity or mismatched previous deck',async()=>{
  const t=fixture(),articleDeck=await t.generate(),{app,agent}=await combined(t);const ready=await app.generate(work,workspace(),agent);
  const regular=t.files.get(key()) as {run:ReviewRun},mixed=t.files.get(mixedKey()) as {run:ReviewRun};
  t.files.set(key(),mixed);await assert.rejects(t.service.read(work,article));t.files.set(key(),regular);
  t.files.set(mixedKey(),regular);await assert.rejects(t.service.forReading(work,workspace()));t.files.set(mixedKey(),mixed);
  for(const extra of [{notesText},{notesDigest:'x'},{notesDocumentId:article},{notesDocumentId:'20261130000000-foreign'},{notesDigest:null},{reviewVersion:2},
    {cards:[{...mixedCards[0],support:{passage:'P2',quote:'甲组把水放在阴凉处。'}}]}]){
    t.files.set(mixedKey(),{...mixed,run:{...mixed.run,...extra}});const n=t.writes.length;await assert.rejects(app.read(work,article));await assert.rejects(app.rate(work,article,ready.operationId,0,'known'));assert.equal(t.writes.length,n);
  }
  t.files.set(mixedKey(),mixed);t.f.mode='pending';const replacement=await app.generate(work,workspace(),agent,{replaceOperationId:ready.operationId});
  const raw=t.files.get(mixedKey()) as {run:ReviewRun};t.files.set(mixedKey(),{...raw,run:{...raw.run,previousReady:regular.run}});
  await assert.rejects(app.restore!(work,article,replacement.operationId));assert.equal((await t.service.read(work,article))?.operationId,articleDeck.operationId);
});

test('closing the owning Reader invalidates an outstanding mixed reservation, which can be inspected after reopening',async()=>{
  const t=fixture(),{app,agent}=await combined(t),sent=deferred(),finish=deferred();t.f.afterSend=async()=>{sent.resolve();await finish.promise;};
  const running=app.generate(work,workspace(),agent);await sent.promise;t.service.dispose();finish.resolve();await assert.rejects(running);
  await assert.rejects(app.read(work,article));const {service:reopened}=await t.make().forReading(work,workspace()),pending=(await reopened.read(work,article))!;
  assert.equal(pending.state,'pending');assert.equal((await reopened.inspect(work,article,pending.operationId)).state,'ready');assert.equal(t.submits.length,1);
});

test('a native rebind during notes readback prevents scope selection, disclosure at send, and publication',async()=>{
  const foreignNotes='20261130000000-foreign';
  {const t=fixture();t.f.notesHook=()=>{t.f.nativeNotesId=foreignNotes;};await assert.rejects(t.service.forReading(work,workspace()));assert.equal(t.writes.length,0);}
  {const t=fixture(),{app,agent}=await combined(t);t.f.afterSave=()=>{t.f.notesHook=()=>{t.f.nativeNotesId=foreignNotes;};};
    await assert.rejects(app.generate(work,workspace(),agent));assert.equal(t.submits.length,0);t.f.nativeNotesId='';assert.equal(await app.read(work,article),null);}
  {const t=fixture(),{app,agent}=await combined(t);t.f.afterSend=async()=>{t.f.notesHook=()=>{t.f.nativeNotesId=foreignNotes;};};
    await assert.rejects(app.generate(work,workspace(),agent));t.f.nativeNotesId='';assert.equal((await app.read(work,article))?.state,'pending');}
});

test('switching the linked note isolates mixed decks and pending receipts while article-only review ignores every note',async()=>{
  const t=fixture(),ws=workspace(),first='20261130000000-person1',second='20261130000000-person2';
  t.f.output=mixedOutput;
  const canonical=await combined(t),original=await canonical.app.generate(work,ws,canonical.agent);
  const storedDefault=structuredClone(t.files.get(mixedKey()));
  const select=(id:string)=>{
    t.f.linkedNotesId=id;
    return {...ws,linkedNotesDocumentId:id};
  };
  const a=select(first);
  t.f.noteBodies.set(first,'第一份合成笔记中的私密草稿。');
  t.f.noteBodies.set(second,'第二份合成笔记中的私密草稿。');
  t.f.mode='pending';
  const before=t.noteReads.length;
  await t.service.generate(work,a,(await t.service.agents(work))[0]);
  assert.equal(t.noteReads.length,before);
  assert.ok(!Object.hasOwn(t.submits.at(-1)!,'notesText'));
  await assert.rejects(canonical.app.read(work,article));
  const selected=await t.service.forReading(work,a);
  assert.equal(selected.saved,null);
  const [agent]=await selected.service.agents(work);
  const pending=await selected.service.generate(work,a,agent);
  assert.equal(pending.notesDocumentId,first);
  const request=t.submits.at(-1)!;
  assert.ok(request.reviewVersion===5);
  assert.equal(request.notesText,'第一份合成笔记中的私密草稿。');
  assert.doesNotMatch(JSON.stringify(request),/person1|person2|第二份|笔记草稿标识/);
  assert.ok(t.noteReads.slice(before).every(id=>id===first));
  assert.doesNotMatch(JSON.stringify([...t.files.values()]),/第一份合成笔记/);

  const b=select(second),other=await t.make().forReading(work,b);
  assert.equal(other.saved,null);
  await assert.rejects(other.service.inspect(work,article,pending.operationId));
  await assert.rejects(selected.service.inspect(work,article,pending.operationId));
  assert.equal(t.inspections.length,0);
  const otherPending=await other.service.generate(work,b,(await other.service.agents(work))[0]);
  assert.equal(otherPending.notesDocumentId,second);
  assert.notEqual(otherPending.operationId,pending.operationId);
  const count=t.noteReads.length;
  const reopened=await t.make(false).forReading(work,select(first));
  assert.deepEqual(reopened.saved,pending);
  assert.equal(t.noteReads.length,count);
  t.f.linkedNotesId='';
  assert.deepEqual(await canonical.app.read(work,article),original);
  assert.deepEqual(t.files.get(mixedKey()),storedDefault);
});

test('switching the external note while reserving a mixed review prevents transport and preserves both scopes',async()=>{
  const t=fixture(),first='20261130000000-person1',second='20261130000000-person2';
  t.f.linkedNotesId=first;
  const ws={...workspace(),linkedNotesDocumentId:first};
  const {service}=await t.service.forReading(work,ws);
  const [agent]=await service.agents(work);
  let staleCapture=false;
  t.f.afterSave=()=>{t.f.linkedNotesId=second;t.f.notesHook=()=>{staleCapture=true;};};
  await assert.rejects(service.generate(work,ws,agent));
  assert.equal(t.submits.length,0);
  assert.equal(staleCapture,false);
  assert.ok(t.noteReads.every(id=>id===first));
  assert.equal((await t.service.forReading(work,{...ws,linkedNotesDocumentId:second})).saved,null);
  t.f.linkedNotesId=first;
  assert.equal(await service.read(work,article),null);
});

test('the paired v5 review route recovers one real local task using both frozen digests',async ctx=>{
  const bridge=await setupBridge(ctx,mixedOutput),t=fixture(bridge.call.base);t.f.token=CAP;const {app,agent}=await combined(t);
  bridge.fixtures.dropSend=true;const pending=await app.generate(work,workspace(),agent);assert.equal(pending.state,'pending');assert.equal(pending.notesDigest,digest(notesText));
  const dispatched=bridge.calls.find(c=>c.rpc?.method==='SendMessage')!.rpc!.params.message;const instructions=dispatched.parts[0].text as string;
  const input=JSON.parse(instructions.split('\n').at(-1)!);assert.deepEqual(input.notes,[{id:'N1',text:'笔记草稿标识仅用于测试。'},{id:'N2',text:'我的疑问是两组的室温是否相同。'}]);
  assert.equal(input.passages[2].text,'两组的杯子形状相同，起始水量都为一杯。');assert.ok(!instructions.includes(workspace().notesDocumentId));
  const runKey={reviewVersion:5,operationId:pending.operationId,sourceId:article,sourceDigest:digest(sourceText),agentId:agent.agentId,agentIdentity:agent.identity};
  assert.equal((await bridge.call('/reader/review-runs/inspect',runKey,work)).status,400);
  assert.equal((await bridge.call('/reader/review-runs/inspect',{...runKey,notesDigest:digest('另一次笔记')},work)).status,403);
  bridge.fixtures.dropSend=false;const {service:recovered}=await t.make().forReading(work,workspace());const ready=await recovered.inspect(work,article,pending.operationId);
  assert.equal(ready.state,'ready');assert.equal(ready.reviewVersion,5);assert.deepEqual(ready.cards,mixedCards);assert.equal(bridge.tasks.length,1);
  assert.deepEqual(bridge.calls.filter(c=>c.rpc).map(c=>c.rpc!.method),['SendMessage','ListTasks','GetTask']);assert.deepEqual([...t.files.keys()],[mixedKey()]);
  t.f.online=false;const offline=await t.make(false).forReading(work,workspace());assert.equal((await offline.service.rate(work,article,ready.operationId,0,'known')).ratings[0],'known');
});

test('the Reader accepts grounded short cards through a paired Bridge and a local Chat Completions fixture',async ctx=>{
  const bridge=await setupBridge(ctx),t=fixture(bridge.call.base);t.f.token=CAP;
  const requests:{model:string;messages:{role:string;content:string}[]}[]=[];
  const model='study-fixture';
  const upstream=createServer(async(req,res)=>{
    const chunks:Buffer[]=[];for await(const chunk of req)chunks.push(Buffer.from(chunk));
    const request=JSON.parse(Buffer.concat(chunks).toString());requests.push(request);
    const material=JSON.parse(request.messages[1].content), withNotes=Object.hasOwn(material,'notes');
    send(res,{id:'short-review-'+requests.length,object:'chat.completion',model,
      choices:[{index:0,finish_reason:'stop',message:{role:'assistant',content:withNotes?mixedOutput:output}}]});
  });
  const origin=await listen(upstream);ctx.after(()=>close(upstream));
  assert.equal((await bridge.call('/reader/api-settings',{expectedRevision:0,baseUrl:origin+'/v1',model,apiKey:'synthetic-study-test-only'})).status,200);
  const withNotes=(await t.service.forReading(work,workspace())).service;
  for(const [port,version,expectedCards] of [[t.service,4,cards],[withNotes,5,mixedCards]] as const){
    const agent=(await port.agents(work)).find(a=>a.connectionId==='reader-model-api');assert.ok(agent);
    const ready=await port.generate(work,workspace(),agent);
    assert.equal(ready.reviewVersion,version);assert.equal(ready.state,'ready');assert.deepEqual(ready.cards,expectedCards);
    assert.equal(ready.generatedBy?.agent.connectionId,'reader-model-api');assert.equal(ready.generatedBy?.runId,'short-review-'+requests.length);
    assert.deepEqual((await port.read(work,article))?.cards,expectedCards);
  }
  assert.equal(requests.length,2);assert.ok(requests.every(r=>r.model===model));
  assert.deepEqual(requests.map(r=>r.messages.map(m=>m.role)),[['system','user'],['system','user']]);
  assert.deepEqual(requests.map(r=>JSON.parse(r.messages[1].content).notes?.[1]?.text),[undefined,'我的疑问是两组的室温是否相同。']);
  assert.equal(bridge.tasks.length,0);
});

test('an article edit during the mixed notes read is checked before sending and before publishing a deck',async()=>{
  const changed=sourceText+'\n修改了这篇原文。';
  {const t=fixture(),{app,agent}=await combined(t);t.f.afterSave=()=>{t.f.notesHook=()=>{t.f.text=changed;};};
    await assert.rejects(app.generate(work,workspace(),agent),/原文/);assert.equal(t.submits.length,0);assert.equal(await app.read(work,article),null);}
  {const t=fixture(),{app,agent}=await combined(t);t.f.afterSend=async()=>{t.f.notesHook=()=>{t.f.text=changed;};};
    const result=await app.generate(work,workspace(),agent);assert.equal(result.state,'rejected');assert.match(result.issue!,/原文/);assert.deepEqual(result.cards,[]);}
});


test('entering mixed review reuses its verified initial record and bounds full native workspace inspections at the storage and send boundaries',async()=>{
  const t=fixture(),ws=workspace();t.f.output=mixedOutput;
  const selection=await t.service.forReading(work,ws),initial=selection.saved===undefined?await selection.service.read(work,article):selection.saved;
  assert.equal(initial,null);let countOnSend=0;t.f.afterSend=async()=>{countOnSend=t.workspaceReads.length;};
  const [[agent]]=await Promise.all([selection.service.agents(work),selection.service.preferredAgent!(work)]);
  const deck=await selection.service.generate(work,ws,agent);assert.equal(deck.state,'ready');
  assert.ok(countOnSend<=5,'full native workspace inspections before dispatch: '+countOnSend);
  assert.ok(t.workspaceReads.length-countOnSend<=2,'full native workspace inspections after reply: '+(t.workspaceReads.length-countOnSend));
  assert.equal(selection.saved,null);
  t.f.online=false;t.f.notesError=Error('离线');const prior=t.workspaceReads.length;
  const reopened=await t.make().forReading(work,ws);assert.deepEqual(reopened.saved,deck);assert.equal(t.workspaceReads.length-prior,1);
});

test('empty notes return the matching existing article record and an in-flight note selection observes a newer mixed record',async()=>{
  const t=fixture(),deck=await t.generate();t.f.notesText='';const empty=await t.service.forReading(work,workspace());assert.equal(empty.includesNotes,false);assert.deepEqual(empty.saved,deck);
  t.f.notesText=notesText;const readyPort=await combined(t),mixed=await readyPort.app.generate(work,workspace(),readyPort.agent);
  const stored=t.files.get(mixedKey());t.files.delete(mixedKey());t.f.notesText='';t.f.notesHook=()=>{t.files.set(mixedKey(),stored);};
  const selected=await t.service.forReading(work,workspace());assert.equal(selected.includesNotes,true);assert.deepEqual(selected.saved,mixed);
});

test('a changed digest and a rebound notes identity during result verification cannot publish even a rejection into the old slot',async()=>{
  const t=fixture(),{app,agent}=await combined(t);
  t.f.afterSend=async()=>{t.f.notesText=notesText+'。';t.f.notesHook=()=>{t.f.nativeNotesId='20261130000000-foreign';};};
  await assert.rejects(app.generate(work,workspace(),agent));t.f.nativeNotesId='';assert.equal((await app.read(work,article))?.state,'pending');
});

const reviewPref=(owner=work)=>'reader-review-agent-v1-'+owner;
const mapPref=(owner=work)=>'reader-map-agent-v1-'+owner;
const sharedPref=(owner=work)=>'reader-generation-model-v1-'+owner;
const tutor:WorkMapChoice={...choice,agentId:'tutor',name:'出题',profile:'tutoring',identity:'c'.repeat(64)};
const prefRecord=async (agent:WorkMapChoice,workId=work)=>({schemaVersion:1,workId,pairing:await pairedBridgeNamespace(url,token),agent});

test('the shared Work reading model survives reopening and preserves the legacy map, chats, decks and other Works',async()=>{
  const t=fixture();t.f.catalog=[choice,tutor];const map=await prefRecord(choice);
  t.files.set(mapPref(),map);t.files.set(mapPref(otherWork),await prefRecord(choice,otherWork));
  t.files.set('hermes-work-chats',{existing:'chat'});t.files.set(key(),{original:'deck bytes'});
  assert.deepEqual(await t.service.preferredAgent(work),choice);assert.deepEqual(t.writes,[]);
  const [,selected]=await t.service.agents(work);
  assert.equal(typeof t.service.setPreferredAgent,'function','the shared Work choice requires an explicit save');
  await t.service.setPreferredAgent(work,selected);
  assert.deepEqual(await t.make().preferredAgent(work),tutor);
  assert.deepEqual(await t.make().preferredAgent(otherWork),choice);
  assert.deepEqual(t.files.get(sharedPref()),{...await prefRecord(tutor),revision:1});
  assert.equal(t.files.has(reviewPref()),false);
  assert.deepEqual(t.files.get(mapPref()),map);assert.deepEqual(t.files.get('hermes-work-chats'),{existing:'chat'});
  assert.deepEqual(t.files.get(key()),{original:'deck bytes'});assert.deepEqual(t.writes,[sharedPref()]);
  assert.deepEqual([...t.submits,...t.inspections,...t.captures,...t.noteReads,...t.workspaceReads],[]);
});

test('a stale, corrupt or differently paired review preference never falls through to a healthy map default',async()=>{
  const t=fixture();t.files.set(mapPref(),await prefRecord(choice));
  const saved=await prefRecord(tutor);
  for(const broken of [null,'',{...saved,workId:otherWork},{...saved,pairing:'bridge:'+'0'.repeat(64)},
    {...saved,agent:{...tutor,profile:'different'}},{...saved,agent:{...tutor,unexpected:'unverified'}},saved]){
    t.files.set(reviewPref(),structuredClone(broken));
    await assert.rejects(t.make().preferredAgent(work));
    assert.deepEqual(t.files.get(reviewPref()),broken);
  }
  t.files.delete(reviewPref());t.f.catalog=[];
  await assert.rejects(t.make().preferredAgent(work));
  assert.equal(t.writes.length,0);
});

test('review preference writes require the chosen catalog, current Work, matching pairing and live review capability',async()=>{
  const t=fixture(),s=t.service;
  assert.equal(typeof s.setPreferredAgent,'function');
  await assert.rejects(s.setPreferredAgent(work,choice));
  const [verified]=await s.agents(work);
  await assert.rejects(s.setPreferredAgent(otherWork,verified));
  await assert.rejects(s.setPreferredAgent(work,{...verified,profile:'changed'}));
  t.f.versions=[1,2,3,5];await assert.rejects(s.setPreferredAgent(work,verified),/Bridge/);
  t.f.versions=[4];t.f.catalog=[{...verified,name:'重命名'}];await assert.rejects(s.setPreferredAgent(work,verified));
  t.f.catalog=[choice];t.f.token='another-pair';await assert.rejects(s.setPreferredAgent(work,verified));
  t.f.token=token;t.f.afterCatalog=()=>{t.f.formalWork=false;};await assert.rejects(s.setPreferredAgent(work,verified));
  t.f.formalWork=true;t.f.afterCatalog=()=>{};await assert.rejects(s.setPreferredAgent(work,verified,()=>false));
  assert.deepEqual(t.writes,[]);assert.deepEqual(t.submits,[]);
});

test('a mixed review chooser checks version 5 and shares the Work reading model with the article-only chooser',async()=>{
  const t=fixture();t.f.catalog=[choice,tutor];
  const mixed=await t.service.forReading(work,workspace()),[,verified]=await mixed.service.agents(work);
  assert.equal(typeof mixed.service.setPreferredAgent,'function');
  t.f.versions=[4];await assert.rejects(mixed.service.setPreferredAgent!(work,verified),/Bridge/);
  t.f.versions=[5];await mixed.service.setPreferredAgent!(work,verified);
  assert.deepEqual(await mixed.service.preferredAgent!(work),tutor);
  await assert.rejects(t.make().preferredAgent(work),/Bridge/);
  t.f.versions=[4,5];assert.deepEqual(await t.make().preferredAgent(work),tutor);
  assert.deepEqual(t.writes,[sharedPref()]);assert.deepEqual(t.submits,[]);
});

test('review preference verification reads the new key even if the legacy default equals an unacknowledged write',async()=>{
  const t=fixture();t.files.set(mapPref(),await prefRecord(choice));const [verified]=await t.service.agents(work);
  assert.equal(typeof t.service.setPreferredAgent,'function');
  t.f.dropWrites=true;
  await assert.rejects(t.service.setPreferredAgent(work,verified));assert.equal(t.files.has(reviewPref()),false);
  t.f.dropWrites=false;const corrupt={schemaVersion:2,wrong:'preserve'};t.files.set(sharedPref(),corrupt);
  await assert.rejects(t.service.setPreferredAgent(work,verified));assert.deepEqual(t.files.get(sharedPref()),corrupt);
});

test('review preference provenance distinguishes inherited and explicitly selected identical choices across reopening',async()=>{
  const t=fixture();assert.equal(typeof t.service.agentPreference,'function');
  assert.deepEqual(await t.service.agentPreference(work),{agent:null,inherited:false});
  t.files.set(mapPref(),await prefRecord(choice));
  assert.deepEqual(await t.service.agentPreference(work),{agent:choice,inherited:true});
  const [verified]=await t.service.agents(work);await t.service.setPreferredAgent(work,verified);
  assert.deepEqual(await t.make().agentPreference(work),{agent:choice,inherited:false});
});

for(const version of [4,5])test('Work generation settings can save a review preference with only version '+version,async()=>{
  const t=fixture();t.f.versions=[version];t.f.catalog=[choice,tutor];
  t.files.set(mapPref(),await prefRecord(choice));
  const settings=t.service.generationSettings();
  assert.deepEqual(await settings.agentPreference(work),{agent:choice,inherited:true});
  const [,selected]=await settings.agents(work);
  await settings.setPreferredAgent(work,selected);
  assert.deepEqual(await t.make().generationSettings().preferredAgent(work),tutor);
  assert.deepEqual(t.writes,[sharedPref()]);
  assert.deepEqual([...t.submits,...t.inspections,...t.captures,...t.noteReads,...t.workspaceReads],[]);

  // A Work settings catalog cannot authorize a generation from either reading scope.
  const mixed=(await t.service.forReading(work,workspace())).service;
  for(const port of [t.service,mixed])await assert.rejects(port.generate(work,workspace(),selected),/已核验.*目录/);
  const supported=version===4?t.service:mixed,unsupported=version===4?mixed:t.service;
  assert.deepEqual(await supported.preferredAgent!(work),tutor);
  await assert.rejects(unsupported.agents(work),/Bridge/);
  await assert.rejects(unsupported.preferredAgent!(work),/Bridge/);
  assert.deepEqual(t.submits,[]);assert.deepEqual(t.writes,[sharedPref()]);
});

test('Work generation settings reject a legacy-only Bridge and recheck capability before changing a saved choice',async()=>{
  const t=fixture();t.f.versions=[5];t.f.catalog=[choice,tutor];
  const previous=await prefRecord(choice);t.files.set(reviewPref(),previous);
  const settings=t.service.generationSettings(),[,selected]=await settings.agents(work);
  t.f.versions=[1,2,3];
  await assert.rejects(settings.agents(work),/Bridge/);
  await assert.rejects(settings.agentPreference(work),/Bridge/);
  await assert.rejects(settings.setPreferredAgent(work,selected),/Bridge/);
  assert.deepEqual(t.files.get(reviewPref()),previous);
  assert.deepEqual([...t.writes,...t.submits,...t.inspections,...t.captures,...t.noteReads,...t.workspaceReads],[]);
});

test('legacy choices on the same target need no write and retain both original records',async()=>{
  const t=fixture();t.f.catalog=[modelApi,choice];
  const legacy=await prefRecord(modelApi);
  for(const subset of [[mapPref()],[reviewPref()],[mapPref(),reviewPref()]]){
    t.files.clear();for(const key of subset)t.files.set(key,structuredClone(legacy));
    const settings=t.make().generationSettings();
    assert.deepEqual(await settings.agentPreference(work),{agent:modelApi,inherited:true});
    assert.deepEqual([...t.files.keys()],subset);
    for(const key of subset)assert.deepEqual(t.files.get(key),legacy);
  }
  assert.deepEqual(t.writes,[]);
});

test('conflicting legacy choices are both shown and block new runs until the shared choice is explicitly saved',async()=>{
  const t=fixture(),legacyMap=await prefRecord(choice),legacyReview=await prefRecord(modelApi);
  t.files.set(mapPref(),legacyMap);t.files.set(reviewPref(),legacyReview);t.f.catalog=[choice,modelApi];
  const settings=t.service.generationSettings();
  const conflict={map:choice,review:modelApi};
  assert.deepEqual(await settings.agentPreference(work),{agent:null,inherited:true,conflict});
  const mixed=(await t.service.forReading(work,workspace())).service;
  for(const port of [t.service,mixed]){
    await port.agents(work);await assert.rejects(port.generate(work,workspace(),modelApi),/选择|设置/);
  }
  assert.equal(t.submits.length,0);assert.deepEqual(t.writes,[]);assert.deepEqual(t.captures,[]);
  const [,selected]=await settings.agents(work);await settings.setPreferredAgent(work,selected);
  for(const port of [t.service,mixed])assert.deepEqual(await port.agentPreference!(work),{agent:modelApi,inherited:false});
  await assert.rejects(mixed.generate(work,workspace(),choice),/选择|模型/);
  t.f.mode='pending';await mixed.generate(work,workspace(),modelApi);
  assert.equal(t.submits.length,1);assert.equal(t.submits[0].agentIdentity,modelApi.identity);
  assert.equal(t.files.has(key()),false);
  assert.deepEqual(t.files.get(mapPref()),legacyMap);assert.deepEqual(t.files.get(reviewPref()),legacyReview);
});

test('a renamed API provider keeps its selected destination and a changed endpoint requires a new choice',async()=>{
  const t=fixture();t.f.catalog=[modelApi,choice];const settings=t.service.generationSettings();
  const [selected]=await settings.agents(work);await settings.setPreferredAgent(work,selected);
  const renamed={...modelApi,name:'服务归档'};t.f.catalog=[renamed,choice];
  assert.deepEqual(await t.make().preferredAgent(work),renamed);
  const opened=t.make();await opened.agents(work);
  const other={...renamed,identity:'a'.repeat(64)};t.f.catalog=[other,choice];
  assert.deepEqual(await opened.agentPreference(work),{agent:null,inherited:false,unavailable:modelApi});
  await assert.rejects(opened.generate(work,workspace(),choice));
  await assert.rejects(opened.generate(work,workspace(),modelApi));
  assert.deepEqual(t.submits,[]);assert.equal(t.files.has(key()),false);
  const [again]=await settings.agents(work);await settings.setPreferredAgent(work,again);
  assert.deepEqual(await opened.preferredAgent(work),other);
});

test('different windows cannot overwrite a newer reading model from stale catalogs and duplicate applies are idempotent',async()=>{
  const t=fixture();t.f.catalog=[choice,tutor,modelApi];
  const first=t.make().generationSettings(),other=t.make().generationSettings();
  const [a]=await first.agents(work),[duplicate,b]=await other.agents(work);
  await first.setPreferredAgent(work,a);
  await assert.rejects(other.setPreferredAgent(work,b),/变化|刷新/);
  await other.setPreferredAgent(work,duplicate);assert.deepEqual(t.writes,[sharedPref()]);
  const [,fresh]=await other.agents(work);await other.setPreferredAgent(work,fresh);
  await assert.rejects(first.setPreferredAgent(work,a),/变化|刷新/);
  assert.deepEqual(await t.make().preferredAgent(work),tutor);
  assert.deepEqual(t.writes,[sharedPref(),sharedPref()]);
});

test('a corrupt or differently paired effective record is preserved on attempted apply and direct generation',async()=>{
  const t=fixture();t.f.catalog=[choice,modelApi];
  for(const key of [mapPref(),reviewPref(),sharedPref()]){
    for(const bad of [null,'', {...await prefRecord(choice),pairing:'bridge:'+'0'.repeat(64),...(key===sharedPref()?{revision:1}:{})}]){
      t.files.clear();
      const service=t.make();const [,target]=await service.agents(work);
      t.files.set(key,bad);
      await assert.rejects(service.setPreferredAgent(work,target));
      await assert.rejects(service.generate(work,workspace(),target));
      assert.deepEqual(t.files.get(key),bad);
    }
  }
  assert.deepEqual(t.submits,[]);assert.deepEqual(t.writes,[]);assert.deepEqual(t.captures,[]);
});

test('Work settings support a map-capable Bridge while the review service reports the missing card capability',async()=>{
  const t=fixture();t.f.versions=[];t.f.qualityVersions=[2];t.f.catalog=[modelApi];
  const settings=t.service.generationSettings();
  const [target]=await settings.agents(work);await settings.setPreferredAgent(work,target);
  assert.deepEqual(await settings.preferredAgent(work),modelApi);
  await assert.rejects(t.service.agents(work),/版本 4/);assert.deepEqual(t.submits,[]);
});

test('a choice from one Work cannot apply in another even when both windows show the same target',async()=>{
  const t=fixture(),settings=t.service.generationSettings();
  const [firstWork]=await settings.agents(work);
  const [secondWork]=await settings.agents(otherWork);
  await assert.rejects(settings.setPreferredAgent(otherWork,firstWork),/刷新|目录/);
  assert.equal(t.writes.length,0);
  await settings.setPreferredAgent(otherWork,secondWork);
  assert.deepEqual(await settings.preferredAgent(otherWork),choice);
  assert.equal(await settings.preferredAgent(work),null);
});

test('a previously opened generation uses the current API label for the same verified destination',async()=>{
  const t=fixture();t.f.mode='pending';t.f.catalog=[modelApi];
  const [staged]=await t.service.agents(work);await t.service.setPreferredAgent(work,staged);
  const live={...modelApi,name:'研究服务'};t.f.catalog=[live];
  const run=await t.service.generate(work,workspace(),staged);
  assert.deepEqual(run.agent,live);assert.equal(t.submits[0].agentIdentity,modelApi.identity);
});

test('native review recovers a pending receipt with its model offline and never resends the article',async()=>{
 const {f,service,submits,inspections,make,generate}=fixture();
 const identity='7'.repeat(64);
 const target={...choice,connectionId:'reader-hermes',name:'Studio · synth',identity,agentId:'hermes-studio-'+identity.slice(0,32)};
 f.catalog=[target];f.mode='pending';
 const pending=await generate();
 assert.equal(pending.state,'pending');assert.equal(submits[0].connectionId,'reader-hermes');
 f.mode='complete';f.catalogError=Error('no live model service');
 f.editReply=r=>{r.contextId='another-receipt';};
 await assert.rejects(service.inspect(work,article,pending.operationId));
 f.editReply=()=>{};
 const deck=await make().inspect(work,article,pending.operationId);
 assert.equal(deck.state,'ready');assert.equal(deck.generatedBy?.agent.agentId,target.agentId);
 assert.equal(submits.length,1);assert.ok(inspections.every(key=>key.connectionId==='reader-hermes'));
});
test('native reviews preserve uncertain requests and only allow regeneration for a definite rejection',async()=>{
 for(const [code,expected] of [['reader_hermes_rejected','rejected'],['reader_hermes_unavailable','pending'],['reader_api_auth','pending']]){
  const {f,service,generate,submits}=fixture();const identity='8'.repeat(64);
  f.catalog=[{...choice,identity,connectionId:'reader-hermes',agentId:'hermes-studio-'+identity.slice(0,32)}];
  f.sendError=new BridgeError('untrusted diagnostic',503,code);
  if(expected==='pending')await assert.rejects(generate());
  else assert.equal((await generate()).state,'rejected');
  const record=await service.read(work,article);
  assert.equal(record?.state,expected);assert.ok(!record?.issue?.includes('untrusted'));assert.equal(submits.length,1);
 }
});

test('the shared task list isolates work and notes decks, carries no answers and inspects only the original operation',async()=>{
 const tasks=new ReaderAiTasks(),h=fixture(undefined,tasks);
 const off=tasks.observe(()=>{throw Error('detached dialog');});
 try{
  h.f.mode='pending';const pending=await h.generate(),[row]=tasks.list();
  assert.equal(row.kind,'review');assert.equal(row.state,'pending');
  assert.equal(row.canResume,false);assert.equal(row.canPause,false);
  assert.equal(row.done,undefined);assert.equal(row.total,undefined);
  assert.equal(tasks.target(row.id).operationId,pending.operationId);
  h.f.mode='complete';
  await h.service.inspect(work,article,pending.operationId);
  assert.equal(tasks.list()[0].state,'done');assert.equal(tasks.list()[0].id,row.id);
  assert.equal(h.submits.length,1);assert.equal(h.inspections.length,1);
  await h.generate(otherWork);
  const mixed=await h.service.forReading(work,workspace());
  h.f.output=mixedOutput;await mixed.service.agents(work);
  const deck=await mixed.service.generate(work,workspace(),choice);
  const all=tasks.list();assert.equal(all.length,3);
  assert.equal(new Set(all.map(t=>t.id)).size,3);
  assert.equal(all.filter(t=>t.workId===work).length,2);
  assert.equal(all.find(t=>tasks.target(t.id).notesDocumentId===deck.notesDocumentId)?.state,'done');
  assert.ok(Object.isFrozen(all)&&all.every(Object.isFrozen));
  assert.doesNotMatch(JSON.stringify(all),/室温|甲组|草稿标识|synthetic-pair|sourceDigest|operationId|notesDocumentId/);
 }finally{off();h.service.dispose();tasks.dispose();}
});
