import {ReaderAiTasks} from '../src/reader/ai-tasks.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {BridgeError,type ReaderMapRunInput,type ReaderMapRunKey} from '../src/bridge.ts';
import {pairedBridgeNamespace} from '../src/work/reply-sync.ts';
import {ReaderAiContext,type ReaderAiContextPort} from '../src/reader/ai-context.ts';
import type {ReaderKernelPort} from '../src/reader/kernel.ts';
import {WorkMapService} from '../src/reader/work-map-service.ts';
import type {WorkMapChoice,WorkMapPreview,SavedWorkMap} from '../src/reader/work-map-types.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';

const W='20261120000000-work001',V='20261120000000-work002',S='20261120000000-source1',R='20261120000000-reader1';
const ws={sourceDocumentId:S,workspaceId:R,sourceTitle:'原文'} as ReaderWorkspace;
const choice:WorkMapChoice={agentId:'marine',name:'海洋',profile:'reading',installId:null,connectionId:'hermes-a2a-local',identity:'b'.repeat(64)};
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const sourceText='月亮影响潮汐。'+'原始记录的前言。'.repeat(24)+'观测只覆盖满月当晚。';
const legacyOutput=JSON.stringify({title:'潮汐',root:{text:'结论',quote:'潮汐',children:[]}});
const qualityOutput=JSON.stringify({version:2,title:'潮汐',root:{text:'观测只覆盖满月当晚。',role:'claim',passage:'P1',quote:'观测只覆盖满月当晚。',children:[]}});
function fixture(nativeContext?:ReaderAiContextPort,aiTasks?:ReaderAiTasks){
 const data=new Map(),calls:string[]=[],saved:SavedWorkMap[]=[];
 const submitted:ReaderMapRunInput[]=[],inspected:ReaderMapRunKey[]=[];
 const f={text:sourceText,token:'synthetic-pair',mode:'ready',nativeAckLost:false,nativeBusy:false,corrupt:false,abortSource:false,
  qualityVersions:[2] as number[]|undefined,mapSourceKinds:['chapter','selection'] as string[]|undefined,catalog:[choice],output:null as string|null,
  afterCapture:()=>{},afterSend:()=>{},afterSave:()=>{},editReply:(_value:Record<string,unknown>)=>{},make};
 const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));f.afterSave();}};
 function reply(b:ReaderMapRunKey,workId:string){
  const agent=f.catalog.find(a=>a.agentId===b.agentId&&a.identity===b.agentIdentity)??choice;
  const body:Record<string,unknown>={state:f.mode==='pending'?'pending':'complete',operationId:b.operationId,workId:f.corrupt?V:workId,
   sourceId:b.sourceId,sourceDigest:b.sourceDigest,agent:{agentId:agent.agentId,profile:agent.profile,connectionId:agent.connectionId,installId:agent.installId},
   agentIdentity:agent.identity,contextId:'map-specific-context',taskId:'actual-task',
   ...(b.qualityVersion===2?{qualityVersion:2,focusDigest:b.focusDigest}:{}),...(b.sourceKind?{sourceKind:b.sourceKind,scopeDigest:b.scopeDigest}:{})};
  if(body.state==='complete')Object.assign(body,{generatedAt:'2026-11-20T00:00:00Z',output:f.output??(b.qualityVersion===2?qualityOutput:legacyOutput)});
  f.editReply(body);return {data:body};
 }
 function make(){
  return new WorkMapService({aiTasks,storage,config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:f.token}),
   checkWork:async(id:string)=>{if(id!==W&&id!==V)throw Error('Work');},
   workspace:async(_workId:string,sourceDocumentId:string,workspaceId:string)=>({...ws,sourceDocumentId,workspaceId}),
   context:nativeContext??{capture:async(_workId,documentId)=>{f.afterCapture();return {kind:'document',documentId,title:'原文',digest:digest(f.text),text:f.text};},revalidate:async()=>{if(f.abortSource)throw Error('资料被移除');}},
   archive:{listWorkMaps:async(id:string)=>saved.filter(m=>m.workId===id),loadWorkMap:async(id:string,mid:string)=>saved.find(m=>m.workId===id&&m.mapDocumentId===mid)!,
    workMapSaveStarted:async(id:string,op:string)=>saved.some(m=>m.workId===id&&m.operationId===op),
    saveWorkMap:async(id:string,_w:ReaderWorkspace,p:WorkMapPreview)=>{if(f.nativeBusy)throw Error('native busy before reservation');const prior=saved.find(m=>m.operationId===p.operationId);if(prior)return prior;const m={...p,kind:'ai',mapDocumentId:'20261120000000-saved01',scope:p.scope??{kind:'full-document'},schemaVersion:1} as SavedWorkMap;saved.push(m);if(f.nativeAckLost)throw Error('native response lost');return m;}},
   withWriter:async(_id,run)=>run(),
   client:(_config,workId)=>({mapAgents:async()=>({data:{agents:f.catalog,defaultAgentId:null,mapSourceKinds:f.mapSourceKinds,...(f.qualityVersions?{qualityVersions:f.qualityVersions}:{})}}),
    startMapRun:async b=>{calls.push('send');submitted.push(structuredClone(b));f.afterSend();if(f.mode==='lost')throw Error('lost ack');return reply(b,workId);},
    inspectMapRun:async b=>{calls.push('inspect');inspected.push(structuredClone(b));return reply(b,workId);}})});
 }
 return {f,data,calls,saved,submitted,inspected,service:make()};
}
test('generation keeps bounded evidence in the Work preview, saves explicitly, and opens offline',async()=>{
 const {f,data,calls,saved,service}=fixture();const [a]=await service.agents(W);
 const draft=await service.generate(W,ws,a);assert.equal(draft.state,'preview');assert.equal(saved.length,0);assert.deepEqual(calls,['send']);
 assert.ok(!JSON.stringify([...data]).includes('月亮影响'));assert.equal((await f.make().current(W))?.preview?.generatedBy.runId,'actual-task');
 assert.equal(await f.make().current(V),null);const result=await f.make().save(W,draft.operationId);assert.equal(result.sourceDocumentId,S);
 assert.equal(await service.current(W),null);f.token='';assert.equal((await service.load(W,result.mapDocumentId)).title,'潮汐');
});
test('lost acknowledgement survives restart and is read back without a second send',async()=>{
 const {f,calls,service}=fixture();const [a]=await service.agents(W);f.mode='lost';
 await assert.rejects(service.generate(W,ws,a));assert.equal((await service.current(W))?.state,'pending');
 await assert.rejects(service.generate(W,ws,a));const p=await f.make().inspect(W);assert.equal(p.state,'preview');
 assert.deepEqual(calls,['send','inspect']);await f.make().discard(W,p.operationId);assert.equal(await service.current(W),null);
});
test('map generation reports real local stages around the single model request and output verification',async()=>{
 const {service,calls}=fixture();const events:string[]=[];const [agent]=await service.agents(W);
 const result=await service.generate(W,ws,agent,{onProgress:p=>events.push(p.stage)});
 assert.equal(result.state,'preview');assert.deepEqual(calls,['send']);
 assert.deepEqual(events,['checking','source','waiting','validating']);
});

const api:WorkMapChoice={agentId:'reader-api',name:'模型 API',profile:'example/model',connectionId:'reader-model-api',installId:null,identity:'e'.repeat(64)};
test('API maps use a source-bound run key, reopen pending without resending, and save the same API proof',async()=>{
 const {f,service,submitted,inspected,calls,data}=fixture();
 const hermes={...choice,agentId:api.agentId};f.catalog=[hermes,api];
 assert.deepEqual(await service.agents(W),[hermes,api]);
 await service.setPreferredAgent(W,api);
 assert.deepEqual(await f.make().preferredAgent(W),api);
 f.mode='lost';await assert.rejects(service.generate(W,ws,api));
 const next=f.make(),pending=await next.current(W);
 assert.equal(pending?.state,'pending');assert.deepEqual(pending?.agent,api);
 assert.equal(submitted[0].connectionId,'reader-model-api');
 await next.agents(W);await assert.rejects(next.generate(W,ws,api));f.mode='ready';
 const preview=await next.inspect(W);
 assert.equal(inspected[0].connectionId,'reader-model-api');
 assert.equal(preview.preview?.generatedBy.agent.connectionId,'reader-model-api');
 assert.deepEqual(calls,['send','inspect']);
 const key='reader-work-map-draft-v1-'+W,stored=structuredClone(data.get(key));
 const mixed=structuredClone(stored);mixed.draft.preview.generatedBy.agent.connectionId='hermes-a2a-local';data.set(key,mixed);
 await assert.rejects(next.current(W));data.set(key,stored);
 const saved=await next.save(W,preview.operationId);assert.equal(saved.generatedBy.agent.profile,api.profile);
 f.token='';assert.deepEqual((await f.make().load(W,saved.mapDocumentId)).generatedBy,saved.generatedBy);
});

test('pending and complete map replies cannot switch between API and a Hermes Agent with the same ID',async()=>{
 for(const state of ['pending','ready'])for(const target of [api,{...choice,agentId:api.agentId}]){
  const {f,service}=fixture();f.catalog=[target];f.mode=state;
  f.editReply=result=>{(result.agent as Record<string,unknown>).connectionId=target.connectionId===api.connectionId?'hermes-a2a-local':api.connectionId;};
  const [selected]=await service.agents(W);await assert.rejects(service.generate(W,ws,selected));
  assert.equal((await service.current(W))?.state,'pending');
 }
});

test('API map failures allow a new request only after explicit replacement of a verified rejection',async()=>{
 const {f,service,submitted}=fixture();f.catalog=[api];
 const [selected]=await service.agents(W);
 f.afterSend=()=>{throw new BridgeError('synthetic',422,'reader_api_rejected');};
 const rejected=await service.generate(W,ws,selected);assert.equal(rejected.state,'rejected');assert.match(rejected.issue!,/API/);
 await assert.rejects(service.generate(W,ws,selected));assert.equal(submitted.length,1);
 f.afterSend=()=>{};f.mode='pending';
 const retry=await service.generate(W,ws,selected,{replaceRejectedOperationId:rejected.operationId});
 assert.notEqual(retry.operationId,rejected.operationId);assert.equal(retry.state,'pending');
 await f.make().inspect(W);assert.equal(submitted.length,2);
});

test('an API map inspect may only finish the same local receipt returned before restarting',async()=>{
 const {f,service,submitted}=fixture();f.catalog=[api];f.mode='pending';
 f.editReply=result=>{result.taskId=null;};
 const [choice]=await service.agents(W),pending=await service.generate(W,ws,choice);
 f.mode='ready';f.editReply=result=>{result.contextId='other-attempt';};
 await assert.rejects(f.make().inspect(W));
 assert.equal((await service.current(W))?.state,'pending');
 f.editReply=()=>{};const done=await f.make().inspect(W);
 assert.equal(done.preview?.generatedBy.originChatId,'map-specific-context');
 assert.equal(done.operationId,pending.operationId);assert.equal(submitted.length,1);
});
test('mismatched Work, agent card, current source digest or pairing cannot publish a result',async()=>{
 const {f,calls,service}=fixture();const [a]=await service.agents(W);
 await assert.rejects(service.generate(W,ws,{...a,identity:'e'.repeat(64)}));assert.deepEqual(calls,[]);
 f.corrupt=true;await assert.rejects(service.generate(W,ws,a));assert.equal((await service.current(W))?.state,'pending');
 f.corrupt=false;f.token='different';await assert.rejects(f.make().inspect(W));assert.deepEqual(calls,['send']);
 f.token='synthetic-pair';f.text='资料已经改变';await assert.rejects(f.make().inspect(W));assert.equal((await service.current(W))?.state,'pending');
});
test('stale source selection and removed source never dispatch; a draft cannot be saved across Works',async()=>{
 const {f,calls,service}=fixture();const [a]=await service.agents(W);let current=true;
 f.afterCapture=()=>{current=false;};await assert.rejects(service.generate(W,ws,a,{isCurrent:()=>current}));assert.equal(await service.current(W),null);
 f.afterCapture=()=>{};f.abortSource=true;await assert.rejects(service.generate(W,ws,a));assert.deepEqual(calls,[]);assert.equal(await service.current(W),null);
 f.abortSource=false;const draft=await service.generate(W,ws,a);await assert.rejects(service.save(V,draft.operationId));
 await service.discard(W,draft.operationId);assert.equal(await service.current(W),null);
});
test('Work map default survives restart, never changes on one-off generation, and requires its original pairing',async()=>{
 const {f,calls,service}=fixture();const [a]=await service.agents(W);
 assert.equal(await service.preferredAgent(W),null);const d=await service.generate(W,ws,a);
 assert.equal(await service.preferredAgent(W),null);await service.discard(W,d.operationId);
 await service.setPreferredAgent(W,a);assert.deepEqual(await f.make().preferredAgent(W),a);assert.equal(await f.make().preferredAgent(V),null);
 f.token='changed';await assert.rejects(f.make().preferredAgent(W));assert.deepEqual(calls,['send']);
});
test('a lost native save acknowledgement fences discard, survives restart and reconciles the same document',async()=>{
  const {f,service,saved}=fixture();const [a]=await service.agents(W);const draft=await service.generate(W,ws,a);f.nativeAckLost=true;
  await assert.rejects(service.save(W,draft.operationId),/native response lost/);
  assert.equal((await f.make().current(W))?.savePending,true);
  await assert.rejects(f.make().discard(W,draft.operationId),/保存/);
  f.abortSource=true;const result=await f.make().save(W,draft.operationId);
  assert.equal(result.operationId,draft.operationId);assert.equal(saved.length,1);assert.equal(await service.current(W),null);
});
test('a save that never reserved a native document must re-check removed material on retry',async()=>{
 const {f,service,saved}=fixture();const [a]=await service.agents(W),draft=await service.generate(W,ws,a);
 f.nativeBusy=true;await assert.rejects(service.save(W,draft.operationId),/native busy/);
 f.nativeBusy=false;f.abortSource=true;await assert.rejects(f.make().save(W,draft.operationId),/移除/);
 assert.equal(saved.length,0);await service.discard(W,draft.operationId);assert.equal(await service.current(W),null);
});

test('a new run binds canonical focus to the frozen source and inspects it without sending focus or text again',async()=>{
 const {f,service,submitted,inspected}=fixture();const [a]=await service.agents(W);
 f.mode='lost';
 const focus='观测的时间范围';
 await assert.rejects(service.generate(W,ws,a,{focus:'  '+focus+'  '}),/lost ack/);
 const pending=await f.make().current(W);assert.equal(pending?.qualityVersion,2);assert.equal(pending?.focus,focus);
 const identity={operationId:pending!.operationId,sourceId:S,sourceDigest:digest(sourceText),agentId:a.agentId,agentIdentity:a.identity,
  qualityVersion:2,focusDigest:digest(focus)};
 assert.deepEqual(submitted,[{...identity,sourceTitle:'原文',text:sourceText,focus}]);
 const preview=await f.make().inspect(W);
 assert.deepEqual(inspected,[identity]);assert.equal(preview.preview?.quality?.focus,focus);
});

test('focus accepts 400 UTF-16 code units after trimming and rejects multiline, control or overlong input before sending',async()=>{
 const {service,calls,submitted}=fixture();const [a]=await service.agents(W);
 for(const focus of ['x'.repeat(401),'🌕'.repeat(201),'\n尾','a\t','\u0000','a\u007f','a\u0085b','\u009f','a\u2028','\u2029','\ud800']){
  await assert.rejects(service.generate(W,ws,a,{focus}),/400|关注|重点/);
 }
 assert.deepEqual(calls,[]);assert.equal(await service.current(W),null);
 await service.generate(W,ws,a,{focus:'  '+'🌕'.repeat(200)+'  '});assert.equal(submitted[0].focus,'🌕'.repeat(200));
});

test('new generation detects an older companion, including when it changes after Agent selection',async()=>{
 const {f,service,calls}=fixture();f.qualityVersions=undefined;
 await assert.rejects(service.agents(W),/更新.*Bridge|Bridge.*更新/i);
 f.qualityVersions=[2];const [a]=await service.agents(W);f.qualityVersions=[1];
 await assert.rejects(service.generate(W,ws,a),/更新.*Bridge|Bridge.*更新/i);
 assert.equal(await service.current(W),null);assert.deepEqual(calls,[]);
});

test('pending and complete replies must echo the bound quality protocol and focus before their output is used',async()=>{
 const {f,service,calls}=fixture();const [a]=await service.agents(W);f.mode='pending';
 f.editReply=r=>{delete r.qualityVersion;};
 await assert.rejects(service.generate(W,ws,a,{focus:'观察'}));const id=(await service.current(W))!.operationId;
 for(const mode of ['pending','ready']){
  f.mode=mode;
  for(const edit of [(r:Record<string,unknown>)=>{delete r.focusDigest;},(r:Record<string,unknown>)=>{r.focusDigest=digest('另一项重点');},
   (r:Record<string,unknown>)=>{r.qualityVersion=1;},(r:Record<string,unknown>)=>{r.sourceId=R;},(r:Record<string,unknown>)=>{r.agentIdentity='e'.repeat(64);}]){
   f.editReply=edit;await assert.rejects(f.make().inspect(W));const draft=await service.current(W);
   assert.equal(draft?.state,'pending');assert.equal(draft?.operationId,id);assert.equal(draft?.focus,'观察');
  }
 }
 f.editReply=()=>{};assert.equal((await service.inspect(W)).state,'preview');
 assert.equal(calls.filter(c=>c==='send').length,1);
});

test('changed source while waiting for the initial result leaves an unknown operation pending',async()=>{
 const {f,service,calls}=fixture();const [a]=await service.agents(W);
 f.afterSend=()=>{f.text='资料已经改变';};f.output='malformed';
 await assert.rejects(service.generate(W,ws,a),/原文已变化/);assert.equal((await service.current(W))?.state,'pending');
 assert.deepEqual(calls,['send']);
});

test('a mixed-version or altered local focus record cannot inspect or publish another operation',async()=>{
 const {f,data,calls,service}=fixture();const [a]=await service.agents(W);f.mode='lost';
 await assert.rejects(service.generate(W,ws,a,{focus:'观察'}),/lost ack/);
 const key='reader-work-map-draft-v1-'+W,original=data.get(key);
 for(const changed of [{focus:'改写'},{focusDigest:digest('改写')},{qualityVersion:3},{qualityVersion:undefined},{issue:'raw model response'}]){
  data.set(key,{...original,draft:{...original.draft,...changed}});
  await assert.rejects(f.make().inspect(W),/草稿损坏/);
 }
 assert.deepEqual(calls,['send']);data.set(key,original);assert.equal((await service.inspect(W)).state,'preview');
});

test('a verified but unsupported result remains a local rejection across restart and allows no native save',async()=>{
 const {f,data,calls,service,saved}=fixture();const [a]=await service.agents(W);
 f.output='PRIVATE MODEL OUTPUT';const rejected=await service.generate(W,ws,a,{focus:'证据'});
 assert.equal(rejected.state,'rejected');assert.ok(rejected.issue);assert.equal(rejected.preview,undefined);
 assert.ok(!JSON.stringify([...data]).includes('PRIVATE MODEL OUTPUT'));
 f.token='';assert.deepEqual(await f.make().inspect(W),rejected);
 await assert.rejects(f.make().save(W,rejected.operationId));assert.equal(saved.length,0);
 assert.deepEqual(calls,['send']);await f.make().discard(W,rejected.operationId);assert.equal(await service.current(W),null);
});

test('only an explicit replacement for this rejected Work, source and workspace can submit a new operation',async()=>{
 const {f,service,calls,submitted}=fixture();const [a]=await service.agents(W);
 f.output=legacyOutput;const rejected=await service.generate(W,ws,a,{focus:'旧重点'});assert.equal(rejected.state,'rejected');
 const replace={replaceRejectedOperationId:rejected.operationId,focus:'新重点'};
 f.output=null;await assert.rejects(service.generate(W,ws,a));
 await assert.rejects(service.generate(W,ws,a,{...replace,replaceRejectedOperationId:crypto.randomUUID()}));
 await assert.rejects(service.generate(W,{...ws,sourceDocumentId:'20261120000000-source2'},a,replace));
 await assert.rejects(service.generate(W,{...ws,workspaceId:'20261120000000-reader2'},a,replace));
 await service.agents(V);await assert.rejects(service.generate(V,ws,a,replace));assert.equal(await service.current(V),null);
 f.abortSource=true;await assert.rejects(service.generate(W,ws,a,replace));f.abortSource=false;
 f.catalog=[];await assert.rejects(service.generate(W,ws,a,replace));f.catalog=[a];
 f.afterSave=()=>{f.afterSave=()=>{};throw Error('local write acknowledgement lost');};
 await assert.rejects(service.generate(W,ws,a,replace),/local write/);
 assert.deepEqual(await f.make().current(W),rejected);assert.deepEqual(calls,['send']);
 const results=await Promise.allSettled([service.generate(W,ws,a,replace),service.generate(W,ws,a,replace)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 const preview=await f.make().current(W);assert.equal(preview?.state,'preview');assert.equal(preview?.preview?.quality?.focus,'新重点');
 assert.notEqual(preview?.operationId,rejected.operationId);await assert.rejects(service.generate(W,ws,a,replace));
 await assert.rejects(service.generate(W,ws,a,{...replace,replaceRejectedOperationId:preview!.operationId}));
 assert.deepEqual(submitted.map(b=>b.focusDigest),[digest('旧重点'),digest('新重点')]);
});

test('an explicit retry with a lost acknowledgement can be inspected after restart, never replaced as a rejection',async()=>{
 const {f,service,calls}=fixture();const [a]=await service.agents(W);f.output=legacyOutput;
 const rejected=await service.generate(W,ws,a);const replace={replaceRejectedOperationId:rejected.operationId};
 f.output=null;f.mode='lost';await assert.rejects(service.generate(W,ws,a,replace),/lost ack/);
 const newService=f.make(),pending=await newService.current(W);await newService.agents(W);
 assert.equal(pending?.state,'pending');assert.notEqual(pending?.operationId,rejected.operationId);
 await assert.rejects(newService.generate(W,ws,a,replace));
 await assert.rejects(newService.generate(W,ws,a,{replaceRejectedOperationId:pending!.operationId}));
 assert.equal((await newService.inspect(W)).state,'preview');assert.deepEqual(calls,['send','send','inspect']);
});

test('a pre-upgrade pending record inspects the legacy request and saves on an older companion',async()=>{
 const {f,data,service,calls,inspected}=fixture();f.qualityVersions=undefined;
 const operationId='fe92323f-b21b-4411-9466-000000000001';
 const draft={state:'pending',operationId,workId:W,workspaceId:R,sourceDocumentId:S,sourceTitle:'原文',sourceDigest:digest(sourceText),agent:choice,
  pairing:'bridge:'+digest(JSON.stringify(['hermes-paired-bridge-v1','http://127.0.0.1:8782',f.token]))};
 data.set('reader-work-map-draft-v1-'+W,{schemaVersion:1,workId:W,draft});
 f.editReply=r=>{r.qualityVersion=2;r.focusDigest=digest('');};
 await assert.rejects(service.inspect(W));assert.equal((await service.current(W))?.state,'pending');
 f.editReply=()=>{};const preview=await service.inspect(W);assert.equal(preview.state,'preview');assert.equal(preview.preview?.quality,undefined);
 const legacyKey={operationId,sourceId:S,sourceDigest:digest(sourceText),agentId:choice.agentId,agentIdentity:choice.identity};
 assert.deepEqual(inspected,[legacyKey,legacyKey]);assert.deepEqual(calls,['inspect','inspect']);
 const saved=await f.make().save(W,operationId);assert.equal(saved.title,'潮汐');assert.equal(saved.quality,undefined);
});

test('closing generation settings during a map preference save drops the queued write', async () => {
 const {service,data,calls}=fixture(), [agent]=await service.agents(W);
 let current=true;
 const saving=service.setPreferredAgent(W,agent,()=>current);
 current=false;
 await assert.rejects(saving,/设置已关闭|页面已切换/);
 assert.equal(data.size,0);
 assert.deepEqual(calls,[]);
});

const heading='20261120000000-head001', paragraph='20261120000000-para001';
const statement='观测只覆盖满月当晚。', prefix='本段开头。';
function nativeSource(){
 const dom=new JSDOM(),path='/'+S+'.sy';
 const state={paragraph:prefix+statement+'未选择的句子。', owner:S, primary:false, title:'潮汐观测', member:true};
 const documentReads:string[]=[];
 const kernel={
  read:{readDocument:async()=>({id:S,notebookId:W,path,attrs:state.primary?{'custom-hermes-reader-pdf-primary':S}:{}})},
  call:async(api:string,args:Record<string,unknown>)=>{
   if(api==='/api/block/getBlockInfo')return {rootID:args.id===paragraph?state.owner:S,box:W,path};
   if(api==='/api/block/getBlockDOM')return {id:paragraph,dom:'<div data-type="NodeParagraph" data-node-id="'+paragraph+'"><div contenteditable="true">'+state.paragraph+'</div></div>'};
   if(api==='/api/block/getBlockKramdown'){assert.equal(args.id,S);documentReads.push(S);return {id:S,kramdown:'无关篇幅。'.repeat(16000)+state.paragraph};}
   if(api==='/api/block/getHeadingChildrenIDs'){assert.equal(args.id,heading);return [paragraph];}
   if(api==='/api/sqlite/flushTransaction')return null;
   if(api==='/api/query/sql')return [
    {id:heading,root_id:S,box:W,path,type:'h',content:state.title},
    {id:paragraph,root_id:state.owner,box:W,path,type:'p',content:state.paragraph}
   ].filter(row=>String(args.stmt).includes(row.id));
   if(api==='/api/block/getBlockKramdowns'){assert.deepEqual(args.ids,[heading,paragraph]);return {[heading]:'# '+state.title,[paragraph]:state.paragraph};}
   throw Error('unexpected native call '+api);
  }
 } as unknown as ReaderKernelPort;
 const context=new ReaderAiContext({assertSource:async(_work,id)=>{
  if(id!==S||!state.member)throw Error('资料已移除');
  return {documentId:S,title:'原文',kind:'child',taskIds:[]};
 }},kernel,dom.window.document);
 return {state,context,documentReads,close:()=>dom.window.close()};
}

test('selection in a long source sends exact native excerpt, resumes at its recorded position, and saves that scope',async()=>{
 const native=nativeSource(),{service,f,data,submitted,inspected}=fixture(native.context);
 try{
  const [agent]=await service.agents(W);
  await assert.rejects(service.generate(W,ws,agent),/60000/);
  const documentReads=native.documentReads.length;
  const excerpt={documentId:S,blockId:paragraph,text:statement};
  f.mode='lost';
  await assert.rejects(service.generate(W,ws,agent,{scope:{kind:'selection',excerpt}}),/lost ack/);
  assert.equal(submitted[0].text,statement);assert.equal(submitted[0].sourceDigest,digest(statement));
  const scope={kind:'selection',blockId:paragraph,offset:prefix.length,length:statement.length};
  assert.equal(submitted[0].sourceKind,'selection');assert.match(submitted[0].scopeDigest!,/^[a-f0-9]{64}$/);
  const pending=await f.make().current(W);
  assert.deepEqual(pending?.scope,scope);assert.ok(!JSON.stringify([...data]).includes(statement));
  native.state.paragraph='变化。'+native.state.paragraph;
  await assert.rejects(f.make().inspect(W));assert.equal((await service.current(W))?.state,'pending');
  native.state.paragraph=prefix+statement+'改写了未选中的句子。';
  const preview=await f.make().inspect(W);
  assert.deepEqual(preview.preview?.scope,scope);assert.equal(preview.preview?.sourceSnapshotDigest,digest(statement));
  assert.ok(inspected.every(key=>!('text' in key)));assert.equal(native.documentReads.length,documentReads);
  native.state.owner=V;
  const stale=await f.make().current(W);
  assert.equal(stale?.operationId,preview.operationId);assert.equal(stale?.preview,undefined);
  assert.match(stale?.previewUnavailable??'',/归属|移动/);
  await assert.rejects(f.make().save(W,preview.operationId));native.state.owner=S;
  const saved=await f.make().save(W,preview.operationId);
  native.state.paragraph='保存后另写的正文。';
  assert.deepEqual((await f.make().load(W,saved.mapDocumentId)).scope,scope);assert.equal(submitted.length,1);
 }finally{native.close();}
});

test('chapter uses native heading membership and exact scoped bytes; other chapters and notes cannot supply citations',async()=>{
 const native=nativeSource(),{service,f,submitted}=fixture(native.context);
 try{
  const [agent]=await service.agents(W);
  const scope={kind:'chapter' as const,headingId:heading,headingTitle:native.state.title};
  native.state.owner=V;
  await assert.rejects(service.generate(W,ws,agent,{scope}));assert.equal(submitted.length,0);
  native.state.owner=S;
  f.afterSend=()=>{native.state.paragraph='等待时修改';};
  const original=native.state.paragraph;
  await assert.rejects(service.generate(W,ws,agent,{scope}));
  assert.equal(submitted[0].text,'# 潮汐观测\n\n'+original);
  native.state.paragraph=original;
  const completed=await f.make().inspect(W);
  assert.deepEqual(completed.preview?.scope,scope);
  native.state.title='重命名章节';
  await assert.rejects(f.make().save(W,completed.operationId));
  assert.equal(native.documentReads.length,0);
 }finally{native.close();}
});

test('a change after capture blocks the initial map post; PDF and foreign selections have no full-source fallback',async()=>{
 const native=nativeSource(),{service,f,submitted}=fixture(native.context);
 try{
  const [agent]=await service.agents(W);
  const excerpt={documentId:S,blockId:paragraph,text:statement};
  const scope={kind:'selection' as const,excerpt};
  await assert.rejects(service.generate(W,ws,agent,{scope:null as never}));
  assert.equal(native.documentReads.length,0);
  native.state.primary=true;
  await assert.rejects(service.generate(W,ws,agent,{scope}),/PDF/);
  native.state.primary=false;
  await assert.rejects(service.generate(W,ws,agent,{scope:{kind:'selection',excerpt:{...excerpt,documentId:V}}}));
  f.afterSave=()=>{native.state.paragraph='另一段。';};
  await assert.rejects(service.generate(W,ws,agent,{scope}));
  assert.equal(submitted.length,0);assert.equal(native.documentReads.length,0);assert.equal(await service.current(W),null);
 }finally{native.close();}
});

test('scoped map generation requires a current companion capability and matching scoped receipts',async()=>{
 const native=nativeSource(),{service,f,submitted}=fixture(native.context);
 try{
  const scope={kind:'selection' as const,excerpt:{documentId:S,blockId:paragraph,text:statement}};
  const [agent]=await service.agents(W);
  f.mapSourceKinds=undefined;
  await assert.rejects(service.generate(W,ws,agent,{scope}),/更新.*Bridge|Bridge.*更新/);
  assert.equal(submitted.length,0);assert.equal(await service.current(W),null);
  f.mapSourceKinds=['chapter','selection'];
  f.editReply=r=>{delete r.sourceKind;delete r.scopeDigest;};
  await assert.rejects(service.generate(W,ws,agent,{scope}));assert.equal((await service.current(W))?.state,'pending');
  f.editReply=r=>{r.sourceKind='chapter';};
  await assert.rejects(f.make().inspect(W));f.editReply=r=>{r.scopeDigest='f'.repeat(64);};
  await assert.rejects(f.make().inspect(W));f.editReply=()=>{};
  assert.equal((await f.make().inspect(W)).state,'preview');assert.equal(submitted.length,1);
 }finally{native.close();}
});

test('maps honor the shared reading choice and block stale choices without changing existing drafts',async()=>{
 const {f,service,data,submitted}=fixture();f.catalog=[choice,api];
 const [hermes,selectedApi]=await service.agents(W);f.mode='pending';
 const pending=await service.generate(W,ws,hermes);
 const draftKey='reader-work-map-draft-v1-'+W,original=structuredClone(data.get(draftKey));
 await service.setPreferredAgent(W,selectedApi);
 assert.deepEqual(data.get(draftKey),original);
 assert.equal(data.has('reader-map-agent-v1-'+W),false);
 assert.equal(data.has('reader-generation-model-v1-'+W),true);
 f.mode='ready';const completed=await f.make().inspect(W);assert.deepEqual(completed.agent,hermes);
 await service.discard(W,pending.operationId);
 await assert.rejects(service.generate(W,ws,hermes));assert.equal(submitted.length,1);
 const result=await service.generate(W,ws,selectedApi);
 assert.equal(result.agent.identity,api.identity);assert.equal(submitted[1].connectionId,'reader-model-api');
});

test('a legacy question default is effective for maps and an unavailable target cannot fall through to another service',async()=>{
 const {f,service,data,submitted}=fixture();f.catalog=[choice,api];
 const pairing=await pairedBridgeNamespace('http://127.0.0.1:8782','synthetic-pair');
 const legacy={schemaVersion:1,workId:W,pairing,agent:api};data.set('reader-review-agent-v1-'+W,legacy);
 const [other]=await service.agents(W);
 assert.deepEqual(await service.preferredAgent(W),api);
 f.catalog=[other];
 await assert.rejects(service.preferredAgent(W));
 await assert.rejects(service.generate(W,ws,other));
 assert.equal(submitted.length,0);assert.deepEqual([...data.values()],[legacy]);
});

test('a native Serve map keeps its paired receipt, verified installation and origin through reopening and saving',async()=>{
 const {f,service,submitted,inspected}=fixture();
 const identity='5'.repeat(64);
 const target:WorkMapChoice={connectionId:'reader-hermes',agentId:'hermes-serve-'+identity.slice(0,32),
  identity,profile:'reading',name:'Hermes Serve',installId:'verified-installation'};
 f.catalog=[target];f.mode='pending';
 const [offered]=await service.agents(W);
 const pending=await service.generate(W,ws,offered);
 assert.equal(pending.state,'pending');
 assert.equal(submitted[0].connectionId,'reader-hermes');
 const next=f.make();f.mode='ready';
 f.editReply=r=>{r.contextId='foreign-context';};
 await assert.rejects(next.inspect(W),/回执/);
 f.editReply=r=>{(r.agent as Record<string,unknown>).installId='other-installation';};
 await assert.rejects(next.inspect(W));
 f.editReply=()=>{};
 const preview=await next.inspect(W);
 assert.equal(preview.preview?.generatedBy.agent.installId,target.installId);
 await next.save(W,pending.operationId);
 assert.equal(submitted.length,1);
 assert.ok(inspected.every(key=>key.connectionId==='reader-hermes'&&key.operationId===pending.operationId));
});
test('only a confirmed native generation failure allows a new map operation',async()=>{
 for(const [code,expected] of [['reader_hermes_auth','rejected'],['reader_api_auth','pending'],['reader_hermes_unavailable','pending']]){
  const {f,service,submitted}=fixture();const identity='1'.repeat(64);
  f.catalog=[{...choice,connectionId:'reader-hermes',identity,agentId:'hermes-studio-'+identity.slice(0,32)}];
  const [offered]=await service.agents(W);
  f.afterSend=()=>{throw new BridgeError('private upstream diagnostics',503,code);};
  if(expected==='pending')await assert.rejects(service.generate(W,ws,offered));
  else assert.equal((await service.generate(W,ws,offered)).state,'rejected');
  const draft=await f.make().current(W);
  assert.equal(draft?.state,expected);
  assert.ok(!draft?.issue?.includes('private'));
  assert.equal(submitted.length,1);
 }
});

test('pending map finishes in the service with no mounted view and without a second generation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=fixture();h.f.mode='pending';
 try{const [offered]=await h.service.agents(W);const run=await h.service.generate(W,ws,offered);assert.equal(run.state,'pending');h.f.mode='ready';
  t.mock.timers.tick(15000);for(let i=0;i<100&&(await h.service.current(W))?.state!=='preview';i++)await new Promise(r=>setImmediate(r));
  assert.equal(h.inspected.length,1,'background receipt must be inspected');
  assert.equal((await h.service.current(W))?.state,'preview');assert.equal(h.submitted.length,1);assert.equal(h.inspected[0].operationId,run.operationId);
 }finally{h.service.dispose();}
});
test('automatic receipt checks are bounded and display reads cannot restart an exhausted monitor',{timeout:15000},async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const h=fixture();h.f.mode='pending';let settled=()=>{};
 const inspect=h.service.inspect.bind(h.service);h.service.inspect=async id=>{try{return await inspect(id);}finally{settled();}};
 try{const [offered]=await h.service.agents(W);const draft=await h.service.generate(W,ws,offered);
  for(let i=0;i<40;i++){const done=new Promise<void>(r=>settled=r);t.mock.timers.tick(15000);await done;await new Promise(r=>setImmediate(r));await h.service.current(W);}
  t.mock.timers.tick(15000);for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));
  assert.equal(h.inspected.length,40);assert.equal(h.submitted.length,1);assert.equal((await h.service.current(W))?.operationId,draft.operationId);
  h.f.mode='ready';assert.equal((await h.service.inspect(W)).state,'preview','explicit recovery still checks the original request');assert.equal(h.submitted.length,1);
 }finally{h.service.dispose();}
});

test('global task projection follows the map receipt through disconnect, inspection and discard',async()=>{
 const tasks=new ReaderAiTasks(),{f,calls,service}=fixture(undefined,tasks);
 const states:string[]=[],off=tasks.observe(()=>states.push(tasks.list()[0]?.state));
 try{
  const [agent]=await service.agents(W);f.mode='lost';
  await assert.rejects(service.generate(W,ws,agent,{focus:'仅此一次的私有问题'}));
  const [pending]=tasks.list();
  assert.deepEqual(states,['running','pending']);
  assert.equal(pending.kind,'map');assert.equal(pending.canResume,false);
  assert.equal(tasks.target(pending.id).workspaceId,R);assert.throws(()=>tasks.target(pending.id,'resume'));
  const operation=tasks.target(pending.id).operationId!;
  assert.equal(await service.matchesTask(W,S,R,operation,false),true);
  assert.equal(await service.matchesTask(W,S,R,operation,true),false);
  assert.equal(await service.matchesTask(W,S,R,crypto.randomUUID(),false),false);
  assert.deepEqual(calls,['send']);
  assert.doesNotMatch(JSON.stringify(pending),/私有问题|月亮|synthetic-pair|actual-task|operationId/);
  f.mode='ready';const preview=await service.inspect(W);
  assert.deepEqual(calls,['send','inspect']);assert.equal(tasks.list()[0].state,'done');
  assert.equal(tasks.list()[0].id,pending.id);
  await service.discard(W,preview.operationId);
  assert.deepEqual(tasks.list(),[]);assert.throws(()=>tasks.target(pending.id));
 }finally{off();tasks.dispose();service.dispose();}
});
