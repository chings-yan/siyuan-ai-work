import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture, source, notebook, h1, h2, operationA, operationB, clone, type Block} from './helpers/reader-native-fixture.ts';

test('Work creation and operation replay preserve the real legacy recent index at its limit',async()=>{
 const f=fixture(),legacy={schemaVersion:1,workspaceIds:Array.from({length:100},(_,i)=>`20261115000000-${String(i).padStart(7,'0')}`)};
 f.disk.set('reader-v1-recent',structuredClone(legacy));
 const w=await f.library().createWorkspace(source,'Work 阅读',operationA,{remember:false});
 assert.deepEqual(f.disk.get('reader-v1-recent'),legacy);
 await f.library().createWorkspace(source,'Work 重试',operationA,{remember:false});assert.deepEqual(f.disk.get('reader-v1-recent'),legacy);
 await assert.rejects(f.library().loadWorkspace(w.workspaceId,operationB),/操作|归属/);
 assert.equal((await f.library().loadWorkspace(w.workspaceId,operationA)).workspaceId,w.workspaceId);
});

for(const content of ['', '这是没有标题的合成正文'])test(`null native outline initializes one 全文 section and retries the same operation (${content?'body':'blank'})`,async()=>{
  const f=fixture();f.blocks.clear();if(content)f.blocks.set(h1,{id:h1,root:source,type:'p',content,markdown:content,attrs:{id:h1}});
  const call=f.options.kernel.call;f.options.kernel.call=async(path,body)=>path==='/api/outline/getDocOutline'?null:call(path,body);
  assert.deepEqual(await f.library().sourceOutline(source),[]);
  f.state.loseCreate=true;await assert.rejects(f.library().createWorkspace(source,'全文阅读',operationA));
  const w=await f.library().createWorkspace(source,'重试',operationA);assert.deepEqual((await f.library().notesOutline(w)).map(h=>[h.text,h.sourceHeadingId]),[['全文',null]]);
  assert.equal((await f.library().createWorkspace(source,'再次重试',operationA)).workspaceId,w.workspaceId);assert.equal(f.state.createCalls,4);
});
test('empty outline handling still rejects malformed data, failed request, missing source and foreign headings',async()=>{
  for(const response of [{},false,'',0]){const f=fixture(),call=f.options.kernel.call;f.options.kernel.call=async(path,body)=>path==='/api/outline/getDocOutline'?response:call(path,body);await assert.rejects(f.library().sourceOutline(source),/格式/);}
  const f=fixture(),call=f.options.kernel.call;f.options.kernel.call=async(path,body)=>{if(path==='/api/outline/getDocOutline')throw Error('request failed');return call(path,body);};
  await assert.rejects(f.library().sourceOutline(source),/request failed/);f.docs.delete(source);await assert.rejects(f.library().sourceOutline(source),/文档/);
  const foreign=fixture();foreign.blocks.get(h1)!.root='20261115000000-other01';const request=foreign.options.kernel.call;foreign.options.kernel.call=async(path,body)=>path==='/api/outline/getDocOutline'?[{id:h1,subType:'h2',blocks:[]}]:request(path,body);await assert.rejects(foreign.library().sourceOutline(source),/核实/);
});

test('empty native blocks preserve reopening, note headings and idempotent template insertion',async()=>{
  const f=fixture('outline'),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);
  const emptyBlocks=[
    {id:'20261115000000-empty01',type:'p',markdown:''},
    {id:'20261115000000-empty02',type:'tb',markdown:'---'},
    {id:'20261115000000-empty03',type:'c',markdown:'```text\n```'},
    {id:'20261115000000-empty04',type:'h',subType:'h2',markdown:'## '},
  ];
  for(const b of emptyBlocks)f.blocks.set(b.id,{...b,root:w.notesDocumentId,content:'',attrs:{id:b.id}});
  const reopened=f.library();assert.equal((await reopened.loadWorkspace(w.workspaceId)).notesDocumentId,w.notesDocumentId);
  const headings=await reopened.notesOutline(w);assert.deepEqual(headings.map(h=>h.text),['第一章','子节 <测试>','']);
  await reopened.insertTemplate(w,headings[1].id);await reopened.insertTemplate(w,headings[1].id);
  const text=(await reopened.verifySaved(w)).notes;
  for(const name of ['核心观点','我的理解','摘录'])assert.equal(text.split(name).length-1,1);
  for(const b of emptyBlocks)assert.ok(text.includes(b.id),'empty native block must survive');
  assert.equal((await reopened.createWorkspace(source,'恢复',operationA)).workspaceId,w.workspaceId);assert.equal(f.state.createCalls,4);
});
test('empty non-payload blocks do not invalidate a verified Workspace payload or create duplicates',async()=>{
  const f=fixture(),w=await f.library().createWorkspace(source,'精读',operationA);
  for(const [i,root] of [w.containerId,w.workspaceId,w.outlineMapDocumentId].entries()){
    const id=`20261115000000-empty0${i}`;f.blocks.set(id,{id,root,type:'p',content:'',markdown:'',attrs:{id}});
  }
  const lib=f.library();assert.equal((await lib.loadWorkspace(w.workspaceId)).workspaceId,w.workspaceId);
  assert.equal((await lib.loadOutlineMap(w)).mapDocumentId,w.outlineMapDocumentId);
  assert.equal((await lib.createWorkspace(source,'恢复',operationA)).workspaceId,w.workspaceId);assert.equal(f.state.createCalls,4);
});
test('optional native content does not allow malformed lists, invalid identities or non-string content',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA),call=f.options.kernel.call;
  const b={id:'20261115000000-empty01',type:'p'};
  for(const list of [null,{},[null],[{type:'p'}],[{...b,id:'invalid'}],[{...b,type:null}],[b,b],[{...b,content:null}],[{...b,content:undefined}],[{...b,content:42}],[{...b,content:false}],[{...b,content:{}}],Array.from({length:5001},(_,i)=>({id:`20261115000000-${String(i).padStart(7,'0')}`,type:'p'}))]){
    f.options.kernel.call=async(path,body)=>path==='/api/block/getChildBlocks'&&body?.id===w.notesDocumentId?list:call(path,body);
    await assert.rejects(lib.notesOutline(w),/子块列表/);
  }
  f.options.kernel.call=async(path,body)=>{if(path==='/api/block/getChildBlocks'&&body?.id===w.notesDocumentId)throw Error('native read failed');return call(path,body);};
  await assert.rejects(lib.notesOutline(w),/native read failed/);assert.equal(f.state.createCalls,4);
});

test('source search returns ordinary native roots with selection metadata and excludes Reader roles',async()=>{
  const f=fixture(),call=f.options.kernel.call;let query='';
  f.options.kernel.call=async(path,body)=>{if(path==='/api/query/sql'&&String(body?.stmt).includes('reader_source_candidates')){query=String(body?.stmt);return [{id:source,root_id:source,type:'d',content:'合成原文',hpath:'/合成原文',reader_role:null},{id:h1,root_id:h1,type:'d',content:'阅读笔记',hpath:'/阅读笔记',reader_role:'reader-notes'}];}return call(path,body);};
  const result=await f.library().searchSources("quote'_%");assert.deepEqual(result.items,[{documentId:source,title:'合成原文',path:'/合成原文'}]);assert.equal(result.hasMore,false);
  assert.ok(query.includes("quote''\\_\\%"),'SQL literal and LIKE metacharacters must be escaped');
  await assert.rejects(f.library().searchSources('x'.repeat(161)));assert.equal(f.state.createCalls,0);
});
test('source search refuses invalid or incomplete native root metadata',async()=>{
  const f=fixture(),call=f.options.kernel.call;f.options.kernel.call=async(path,body)=>path==='/api/query/sql'&&String(body?.stmt).includes('reader_source_candidates')?[{id:source,root_id:h1,type:'d',content:'bad',hpath:'/bad',reader_role:null}]:call(path,body);
  await assert.rejects(f.library().searchSources(''),/完整|身份/);
});

async function aiFixture(){
  const f=fixture(),lib=f.library(),a=await lib.createWorkspace(source,'精读',operationA),b=await lib.createWorkspace(source,'写作',operationB);
  const outline=await lib.loadOutlineMap(a);
  const add=(rootId:string,workspaceId:string,label:string)=>{
    const proofId=rootId.replace('aimap','aicod');
    const map={...clone(outline),mapDocumentId:rootId,kind:'ai',workspaceId,title:label,generatedBy:{agent:{connectionId:'synthetic-only',profile:'test',installId:null,agentId:'not-a-real-agent'},originChatId:'synthetic-chat',runId:'synthetic-run',generatedAt:'2026-11-18T00:00:00.000Z'}};
    f.docs.set(rootId,{id:rootId,notebookId:notebook,path:`/${source}/${a.containerId}/${workspaceId}/${rootId}.sy`,attrs:{id:rootId,type:'doc',title:label,'custom-hermes-reader-schema':'1','custom-hermes-reader-role':'reader-ai-map','custom-hermes-reader-source-id':source,'custom-hermes-reader-workspace-id':workspaceId,'custom-hermes-reader-create-op':operationA,'custom-hermes-reader-payload-block-id':proofId}});
    const block:Block={id:proofId,root:rootId,type:'c',content:'',markdown:'```json\n'+JSON.stringify(map)+'\n```',attrs:{id:proofId,'custom-hermes-reader-payload':'map-json-v1'}};f.blocks.set(proofId,block);return {map,block};
  };
  const one=add('20261115000000-aimap01',a.workspaceId,'合成资料图一'),two=add('20261115000000-aimap02',a.workspaceId,'合成资料图二'),other=add('20261115000000-aimap03',b.workspaceId,'另一工作区');return {f,lib,a,b,one,two,other};
}
test('saved AI maps enumerate and load only their native Workspace, without generation or writes',async()=>{
  const {f,lib,a,b,one,two,other}=await aiFixture(),before=f.state.createCalls;
  assert.deepEqual((await lib.listAiMaps(a)).map(m=>m.mapDocumentId),[one.map.mapDocumentId,two.map.mapDocumentId]);
  assert.equal((await lib.listAiMaps(b))[0].mapDocumentId,other.map.mapDocumentId);
  assert.equal((await lib.loadAiMap(a,two.map.mapDocumentId)).title,two.map.title);
  await assert.rejects(lib.loadAiMap(a,other.map.mapDocumentId),/工作区|归属/);assert.equal(f.state.createCalls,before);
});
test('AI map read rejects disguised notes references, false Workspace payloads and absent provenance',async()=>{
  const {lib,a,one}=await aiFixture(),original=clone(one.map);
  for(const mutate of [(m:any)=>{m.tree.sourceRefs=[{kind:'block',documentId:source,blockId:a.notesDocumentId,digest:m.sourceSnapshotDigest}];},(m:any)=>{m.workspaceId='20261115000000-wrong01';},(m:any)=>{m.generatedBy=null;}]){
    const map=clone(original);mutate(map);one.block.markdown='```json\n'+JSON.stringify(map)+'\n```';await assert.rejects(lib.loadAiMap(a,one.map.mapDocumentId));
  }
});

test('committed ready journal with lost receipt recovers the same operation after service reload',async()=>{
  const f=fixture(),save=f.options.storage.saveData;let lose=true;
  f.options.storage.saveData=async(k,v)=>{await save(k,v);if(k.startsWith('reader-v1-create-')&&(v as {state:string}).state==='ready'&&lose){lose=false;throw Error('final ready receipt lost');}};
  await assert.rejects(f.library().createWorkspace(source,'精读',operationA),/receipt lost/);
  const original=(f.disk.get('reader-v1-create-'+source) as {workspace:{workspaceId:string}}).workspace.workspaceId;
  const recovered=await f.library().createWorkspace(source,'再次点击',operationA);
  assert.equal(recovered.workspaceId,original);assert.equal(f.state.createCalls,4);
  const next=await f.library().createWorkspace(source,'精读',operationB);
  assert.notEqual(next.workspaceId,original);assert.equal(f.state.createCalls,5);
  assert.equal((await f.library().createWorkspace(source,'旧请求重放',operationA)).workspaceId,original);
  assert.equal(f.state.createCalls,5);
});
test('a different operation cannot consume an unfinished creation intent',async()=>{
  const f=fixture();f.state.loseCreate=true;
  await assert.rejects(f.library().createWorkspace(source,'精读',operationA));
  await assert.rejects(f.library().createWorkspace(source,'另一请求',operationB),/未决|原操作/);
  assert.equal(f.state.createCalls,1);
  await f.library().createWorkspace(source,'恢复',operationA);assert.equal(f.state.createCalls,4);
});

test('two workspaces share the same native notes and persisted outline, reopening does not create documents',async()=>{
  const f=fixture(),lib=f.library(),a=await lib.createWorkspace(source,'精读',operationA),b=await lib.createWorkspace(source,'写作',operationB);
  assert.notEqual(a.workspaceId,b.workspaceId);assert.equal(a.notesDocumentId,b.notesDocumentId);assert.equal(a.outlineMapDocumentId,b.outlineMapDocumentId);
  assert.equal(f.state.createCalls,5);const reopened=await f.library().loadWorkspace(a.workspaceId);assert.equal(reopened.notesDocumentId,a.notesDocumentId);assert.equal(f.state.createCalls,5);
  assert.deepEqual((await lib.source(source)).workspaces.map(w=>w.workspaceId).sort(),[a.workspaceId,b.workspaceId].sort());
  assert.equal((await lib.loadOutlineMap(a)).generatedBy,null);
});
test('initial notes contain only mapped headings and explicit template insertion is idempotent',async()=>{
  const f=fixture('outline'),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);const headings=await lib.notesOutline(w);
  assert.deepEqual(headings.map(h=>h.text),['第一章','子节 <测试>']);assert.deepEqual(headings.map(h=>h.sourceHeadingId),[h1,h2]);
  let text=(await lib.verifySaved(w)).notes;assert.ok(!text.includes('核心观点'));await lib.insertTemplate(w,headings[0].id);await lib.insertTemplate(w,headings[0].id);
  text=(await lib.verifySaved(w)).notes;for(const title of ['核心观点','我的理解','摘录'])assert.equal(text.split(title).length-1,1);
});
test('lost creation receipt resumes exactly the same persisted IDs without duplicate roles',async()=>{
  const f=fixture();f.state.loseCreate=true;await assert.rejects(f.library().createWorkspace(source,'精读',operationA),/receipt|核验|恢复/);
  const created=[...f.docs.keys()].filter(id=>id!==source);assert.equal(created.length,1);
  const w=await f.library().createWorkspace(source,'再次点击',operationA);assert.equal(w.containerId,created[0]);assert.equal(f.docs.size,5);assert.equal(f.state.createCalls,4);assert.equal(w.title,'精读');
});
test('interrupted root attributes are recovered from persisted intent and native block ownership proof',async()=>{
  const f=fixture();f.state.loseAttrs=true;await assert.rejects(f.library().createWorkspace(source,'精读',operationA));
  const w=await f.library().createWorkspace(source,'恢复',operationA);assert.equal(f.docs.size,5);assert.equal((await f.library().loadWorkspace(w.workspaceId)).state,'ready');
});
test('closed notebook inventory never authorizes creation',async()=>{
  const f=fixture();f.state.closed=true;await assert.rejects(f.library().createWorkspace(source,'精读',operationA),/笔记本|完整/);assert.equal(f.state.createCalls,0);
});
test('failed intent persistence prevents any native document creation',async()=>{
  const f=fixture();f.state.failStorage=true;await assert.rejects(f.library().createWorkspace(source,'精读',operationA));assert.equal(f.state.createCalls,0);
});
test('old host disables Reader without writes',async()=>{
  const f=fixture();f.state.version='3.8.9';await assert.rejects(f.library().createWorkspace(source,'精读',operationA),/3\.8\.10/);assert.equal(f.state.createCalls,0);
});
test('corrupt workspace payload is not trusted or overwritten',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);const payload=[...f.blocks.values()].find(b=>b.root===w.workspaceId)!;
  payload.markdown='```json\n{"broken":true}\n```';await assert.rejects(lib.loadWorkspace(w.workspaceId),/载荷|身份|格式/);assert.ok(payload.markdown.includes('broken'));assert.equal(f.state.createCalls,4);
});
test('payload block belonging to another document is refused',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);f.docs.get(w.workspaceId)!.attrs['custom-hermes-reader-payload-block-id']=h1;
  await assert.rejects(lib.loadWorkspace(w.workspaceId),/载荷|归属|身份/);
});
test('reader notes cannot be initialized as a new original document',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);await assert.rejects(lib.createWorkspace(w.notesDocumentId,'错误来源',operationA),/原文|Reader/);assert.equal(f.state.createCalls,4);
});
test('unknown or duplicate shared roles stop creation instead of choosing a candidate',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);const original=f.docs.get(w.notesDocumentId)!;
  f.docs.set('20261115000000-dup0001',{...clone(original),id:'20261115000000-dup0001',attrs:{...original.attrs,id:'20261115000000-dup0001'}});
  await assert.rejects(lib.createWorkspace(source,'第二个',operationB),/冲突|身份/);assert.equal(f.state.createCalls,4);
});
test('simultaneous duplicate create clicks coalesce to one Workspace',async()=>{
  const f=fixture(),lib=f.library();const [a,b]=await Promise.all([lib.createWorkspace(source,'精读',operationA),lib.createWorkspace(source,'精读',operationA)]);assert.equal(a.workspaceId,b.workspaceId);assert.equal(f.state.createCalls,4);
});
test('recovering a completed native notes root preserves edits after a lost final journal receipt',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'精读',operationA);
  const journal=f.disk.get('reader-v1-create-'+source) as {state:string};journal.state='pending';
  const extra='20261115000000-user001';f.blocks.set(extra,{id:extra,root:w.notesDocumentId,type:'p',content:'用户后续笔记',markdown:'用户后续笔记',attrs:{id:extra}});
  const recovered=await f.library().createWorkspace(source,'恢复',operationA);assert.equal(recovered.workspaceId,w.workspaceId);assert.ok((await lib.verifySaved(w)).notes.includes('用户后续笔记'));assert.equal(f.state.createCalls,4);
});

test('AI map reference kind is a strict literal and native ownership is rechecked on final document read',async()=>{
 const {f,lib,a,b,one}=await aiFixture(),original=clone(one.map);
 one.map.tree.sourceRefs=[{kind:['block'] as any,documentId:source,blockId:a.notesDocumentId,digest:one.map.sourceSnapshotDigest}];one.block.markdown='```json\n'+JSON.stringify(one.map)+'\n```';
 await assert.rejects(lib.loadAiMap(a,one.map.mapDocumentId),/来源/);
 one.block.markdown='```json\n'+JSON.stringify(original)+'\n```';const list=lib.listAiMaps.bind(lib);
 lib.listAiMaps=async workspace=>{const found=await list(workspace);f.docs.get(one.map.mapDocumentId)!.attrs['custom-hermes-reader-workspace-id']=b.workspaceId;return found;};
 await assert.rejects(lib.loadAiMap(a,one.map.mapDocumentId),/归属/);
});
test('reference navigation validates ordinary block ownership again before targeting it',async()=>{
 const f=fixture();f.blocks.get(h1)!.type='p';await f.library().verifySourceBlock(source,h1);
 f.blocks.get(h1)!.root='20261115000000-other01';await assert.rejects(f.library().verifySourceBlock(source,h1));
});

const refreshOperation='40000000-0000-4000-8000-000000000001';
const refreshRequest=(s:{payloadDigest:string;currentSnapshotDigest:string},operationId=refreshOperation)=>({operationId,expectedPayloadDigest:s.payloadDigest,expectedSourceDigest:s.currentSnapshotDigest});
async function refreshFixture(){const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);return {...f,lib,w};}
function renameSource(f:ReturnType<typeof fixture>,text='修改后的章节'){Object.assign(f.blocks.get(h1)!,{content:text,markdown:'## '+text});}

test('outline inspection checks heading changes without treating paragraph edits as changes or writing',async()=>{
 const f=await refreshFixture(),first=await f.lib.inspectOutlineMap(f.w);assert.equal(first.stale,false);
 f.blocks.set('20261115000000-para001',{id:'20261115000000-para001',root:source,type:'p',content:'新的正文',markdown:'新的正文',attrs:{}});
 assert.equal((await f.lib.inspectOutlineMap(f.w)).stale,false);renameSource(f);
 const changed=await f.lib.inspectOutlineMap(f.w);assert.equal(changed.stale,true);assert.equal(changed.map.tree.children[0].text,'第一章');assert.equal(changed.headings[0].text,'修改后的章节');assert.equal(f.state.updateCalls,0);
});

test('refresh updates the same shared map and code block without touching notes or allocating documents',async()=>{
 const f=await refreshFixture(),second=await f.lib.createWorkspace(source,'另一 Work 阅读',operationB),notesBefore=(await f.lib.verifySaved(f.w)).notes;
 const blockId=f.docs.get(f.w.outlineMapDocumentId)!.attrs['custom-hermes-reader-payload-block-id'],before=f.state.createCalls;
 f.blocks.get(blockId)!.attrs['custom-keep']='preserved';renameSource(f);const status=await f.lib.inspectOutlineMap(f.w),request=refreshRequest(status);
 const updated=await f.lib.refreshOutlineMap(f.w,request);assert.equal(updated.tree.children[0].text,'修改后的章节');assert.equal(updated.mapDocumentId,f.w.outlineMapDocumentId);
 assert.equal(f.docs.get(f.w.outlineMapDocumentId)!.attrs['custom-hermes-reader-payload-block-id'],blockId);assert.equal(f.blocks.get(blockId)!.attrs['custom-keep'],'preserved');
 assert.deepEqual(await f.library().loadOutlineMap(second),updated);assert.equal((await f.lib.verifySaved(f.w)).notes,notesBefore);assert.equal(f.state.createCalls,before);assert.equal(f.state.updateCalls,1);
 assert.deepEqual(await f.lib.refreshOutlineMap(f.w,request),updated);assert.equal(f.state.updateCalls,1);assert.equal((await f.lib.inspectOutlineMap(f.w)).pendingRequest,null);
});

test('refresh refuses stale source or map expectations and preserves readable native data',async()=>{
 const f=await refreshFixture(),s=await f.lib.inspectOutlineMap(f.w);renameSource(f);
 await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s)),/章节.*变化|检查更新/);assert.equal(f.state.updateCalls,0);
 const s2=await f.lib.inspectOutlineMap(f.w),block=[...f.blocks.values()].find(b=>b.root===f.w.outlineMapDocumentId)!;
 block.markdown=block.markdown.replace('原文大纲','手动调整的大纲');const original=block.markdown;
 await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s2)),/导图.*变化|检查更新/);assert.equal(block.markdown,original);assert.equal(f.state.updateCalls,0);
});

test('a lost update receipt is reconciled after reopening with no second write',async()=>{
 const f=await refreshFixture();renameSource(f);const s=await f.lib.inspectOutlineMap(f.w),request=refreshRequest(s),call=f.options.kernel.call;
 f.options.kernel.call=async(path,body)=>{const result=await call(path,body);if(path==='/api/block/updateBlock')throw Error('update receipt lost');return result;};
 await assert.rejects(f.lib.refreshOutlineMap(f.w,request),/receipt lost/);assert.equal(f.state.updateCalls,1);
 f.options.kernel.call=call;const reopened=f.library(),pending=await reopened.inspectOutlineMap(f.w);assert.deepEqual(pending.pendingRequest,request);
 assert.equal((await reopened.refreshOutlineMap(f.w,request)).sourceSnapshotDigest,s.currentSnapshotDigest);assert.equal(f.state.updateCalls,1);assert.equal((await reopened.inspectOutlineMap(f.w)).pendingRequest,null);
});

test('unknown update before native application is never automatically reissued or replaced by another operation',async()=>{
 const f=await refreshFixture();renameSource(f);const s=await f.lib.inspectOutlineMap(f.w),request=refreshRequest(s),call=f.options.kernel.call;
 f.options.kernel.call=async(path,body)=>{if(path==='/api/block/updateBlock')throw Error('connection lost');return call(path,body);};await assert.rejects(f.lib.refreshOutlineMap(f.w,request),/connection lost/);
 f.options.kernel.call=call;await assert.rejects(f.library().refreshOutlineMap(f.w,request),/未知|待核验/);
 await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s,operationB)),/原操作|未决/);assert.equal(f.state.updateCalls,0);
});

test('outline refresh refuses broken payload, wrong source, foreign payload and corrupt journal',async()=>{
 for(const kind of ['broken','source','payload','journal']){
  const f=await refreshFixture();renameSource(f);const s=await f.lib.inspectOutlineMap(f.w),doc=f.docs.get(f.w.outlineMapDocumentId)!,block=f.blocks.get(doc.attrs['custom-hermes-reader-payload-block-id'])!;
  if(kind==='broken')block.markdown='```json\n{"broken":true}\n```';
  if(kind==='source')doc.attrs['custom-hermes-reader-source-id']='20261115000000-other01';
  if(kind==='payload')doc.attrs['custom-hermes-reader-payload-block-id']=h1;
  if(kind==='journal')f.disk.set('reader-v1-outline-refresh-'+doc.id,{schemaVersion:1,state:'pending'});
  const before=block.markdown;await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s)));assert.equal(block.markdown,before);assert.equal(f.state.updateCalls,0);
 }
});

test('successful null outline can replace a stale tree with an empty tree without replacing notes',async()=>{
 const f=await refreshFixture(),before=(await f.lib.verifySaved(f.w)).notes,call=f.options.kernel.call;
 f.blocks.delete(h1);f.blocks.delete(h2);f.options.kernel.call=async(path,body)=>path==='/api/outline/getDocOutline'?null:call(path,body);
 const s=await f.lib.inspectOutlineMap(f.w);assert.equal(s.stale,true);assert.deepEqual(s.headings,[]);
 const updated=await f.lib.refreshOutlineMap(f.w,refreshRequest(s));assert.deepEqual(updated.tree.children,[]);assert.equal((await f.lib.verifySaved(f.w)).notes,before);
});

test('failed outline check and failed journal persistence never replace the stored tree',async()=>{
 const f=await refreshFixture();renameSource(f);const s=await f.lib.inspectOutlineMap(f.w),before=await f.lib.loadOutlineMap(f.w),call=f.options.kernel.call;
 f.options.kernel.call=async(path,body)=>{if(path==='/api/outline/getDocOutline')throw Error('native outline unavailable');return call(path,body);};
 await assert.rejects(f.lib.inspectOutlineMap(f.w),/unavailable/);await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s)),/unavailable/);assert.equal(f.state.updateCalls,0);
 f.options.kernel.call=call;f.state.failStorage=true;await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s)),/storage failed/);assert.deepEqual(await f.lib.loadOutlineMap(f.w),before);assert.equal(f.state.updateCalls,0);
});

test('an inspected request cannot update a swapped payload block even with identical JSON and native marker',async()=>{
 const f=await refreshFixture();renameSource(f);const s=await f.lib.inspectOutlineMap(f.w),doc=f.docs.get(f.w.outlineMapDocumentId)!,oldId=doc.attrs['custom-hermes-reader-payload-block-id'],newId='20261115000000-clone01',old=clone(f.blocks.get(oldId)!);
 f.blocks.set(newId,{...old,id:newId,attrs:{...old.attrs,id:newId}});doc.attrs['custom-hermes-reader-payload-block-id']=newId;
 await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(s)),/导图.*变化|载荷|身份/);assert.equal(f.state.updateCalls,0);assert.deepEqual(f.blocks.get(oldId),old);
});

test('malformed map title present before inspection is rejected rather than repaired by refresh',async()=>{
 for(const value of [null,42,'','\n标题',{},'x'.repeat(513)]){
  const f=await refreshFixture(),before=await f.lib.inspectOutlineMap(f.w),block=[...f.blocks.values()].find(b=>b.root===f.w.outlineMapDocumentId)!;
  const parsed=JSON.parse(block.markdown.slice(8,-4));parsed.title=value;block.markdown='```json\n'+JSON.stringify(parsed)+'\n```';const original=block.markdown;renameSource(f);
  await assert.rejects(f.lib.inspectOutlineMap(f.w),/名称|格式/);await assert.rejects(f.lib.refreshOutlineMap(f.w,refreshRequest(before)),/名称|格式/);assert.equal(f.state.updateCalls,0);assert.equal(block.markdown,original);
 }
});


test('new shared notes keep source chapter order without an extra host numbering layer',async()=>{
 const f=fixture('outline'),lib=f.library(),w=await lib.createWorkspace(source,'合成阅读',operationA);
 assert.equal(f.docs.get(w.notesDocumentId)!.attrs['custom-sy-heading-number'],'false');
 const hs=await lib.notesOutline(w);assert.deepEqual(hs.map(h=>h.text),['第一章','子节 <测试>']);
 assert.deepEqual(hs.map(h=>h.sourceHeadingId),[h1,h2]);
 assert.equal(f.docs.get(source)!.attrs['custom-sy-heading-number'],undefined,'source numbering remains a user preference');
 f.docs.get(w.notesDocumentId)!.attrs['custom-sy-heading-number']='true';
 await lib.loadWorkspace(w.workspaceId);
 assert.equal(f.docs.get(w.notesDocumentId)!.attrs['custom-sy-heading-number'],'true','never rewrite settings on an existing note');
});

test('the default note starts with one writing space; only requested source IDs are added, including after a lost receipt',async()=>{
 const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'读书',operationA);
 const heads=await lib.sourceOutline(source);
 assert.equal(heads.length,2);
 assert.deepEqual((await lib.notesOutline(w)).map(h=>[h.text,h.sourceHeadingId]),[['随手记',null]]);
 const first=[...f.blocks.values()].filter(b=>b.root===w.notesDocumentId);
 assert.equal(first.length,2);assert.equal(first[1].type,'p');
 first[1].content='我的观察';
 const call=f.options.kernel.call;
 let count=0;
 f.options.kernel.call=async(path,body)=>{
   const result=await call(path,body);
   if(path==='/api/block/appendBlock'&&++count===1)throw Error('lost');
   return result;
 };
 const add=()=>lib.ensureSectionNote(w,heads[1],()=>true);
 const [id,retry]=await Promise.all([add(),add()]);assert.equal(id,retry);
 assert.equal(count,1);
 const reopened=f.library();
 assert.equal(await reopened.ensureSectionNote(w,heads[1],()=>true),id);
 assert.deepEqual((await reopened.notesOutline(w)).map(h=>[h.text,h.sourceHeadingId]),[['随手记',null],['子节 <测试>',h2]]);
 assert.equal(first[1].content,'我的观察');
 const same=await reopened.createWorkspace(source,'另一次阅读',operationB);
 assert.equal(same.notesDocumentId,w.notesDocumentId);
 assert.equal((await reopened.notesOutline(same)).length,2);
 assert.equal(count,1);
});

test('section notes check the live source, association, view and native heading before any write',async()=>{
 const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'读书',operationA);
 const [head]=await lib.sourceOutline(source);
 await assert.rejects(lib.ensureSectionNote({...w,linkedNotesDocumentId:source},head,()=>true),/默认笔记/);
 await assert.rejects(lib.ensureSectionNote(w,head,()=>false),/位置/);
 await assert.rejects(lib.ensureSectionNote(w,{...head,text:'别处'},()=>true),/原文/);
 const call=f.options.kernel.call;let active=true;
 f.options.kernel.call=async(path,arg)=>{
   if(path==='/api/block/checkBlockExist')active=false;
   return call(path,arg);
 };
 await assert.rejects(lib.ensureSectionNote(w,head,()=>active),/位置/);
 assert.equal((await lib.notesOutline(w)).length,1);
 const id=await lib.ensureSectionNote(w,head,()=>true);
 const block=f.blocks.get(id)!;
 block.subType='h3';
 await assert.rejects(lib.ensureSectionNote(w,head,()=>true),/层级/);
 block.subType='h2';
 const duplicate='20261115000000-another';
 f.blocks.set(duplicate,{...block,id:duplicate,attrs:{...block.attrs,id:duplicate}});
 await assert.rejects(lib.ensureSectionNote(w,head,()=>true),/不唯一/);
});

test('upgrading a book built with the full outline never rewrites a title, a draft or the original binding',async()=>{
 const f=fixture('outline'),old=f.library(),w=await old.createWorkspace(source,'旧版资料',operationA);
 const original=await old.notesOutline(w);
 assert.ok(original.every(h=>h.emptySection));
 await old.insertTemplate(w,original[0].id);
 const blocks=clone([...f.blocks.values()]);
 f.options.initialNotes='minimal';
 const next=f.library(),another=await next.createWorkspace(source,'继续阅读',operationB);
 assert.equal(another.notesDocumentId,w.notesDocumentId);
 const headings=await next.notesOutline(another);
 assert.ok(!headings[0].emptySection&&headings[1].emptySection);
 const sourceRows=await next.sourceOutline(source);
 assert.equal(await next.ensureSectionNote(another,sourceRows[0],()=>true),original[0].id);
 assert.equal(await next.ensureSectionNote(another,sourceRows[1],()=>true),original[1].id);
 assert.deepEqual([...f.blocks.values()].filter(b=>b.root===w.notesDocumentId),blocks.filter(b=>b.root===w.notesDocumentId));
});
