import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readQualityTree} from '../src/reader/map-quality.ts';
import {DatabaseSync} from 'node:sqlite';
import {ReaderWorkReading} from '../src/reader/work-reading.ts';
import type {ReaderWorkContextPort} from '../src/reader/work-context.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import type {WorkMapPreview} from '../src/reader/work-map-types.ts';
import {fixture, notebook, source} from './helpers/reader-native-fixture.ts';

const workA='20261119000000-work001', workB='20261119000000-work002', sourceB='20261119000000-source2';
const mapOp='a0000000-0000-4000-8000-000000000001';
const secondOp='a0000000-0000-4000-8000-000000000002';
const otherOp='a0000000-0000-4000-8000-000000000003';
const role='custom-hermes-reader-role', owner='custom-hermes-reader-work-id', op='custom-hermes-reader-create-op', payload='custom-hermes-reader-payload-block-id';

function setup(){
  const f=fixture();
  for(const id of [workA,workB,sourceB]){
    f.docs.set(id,{id,notebookId:notebook,path:'/'+id+'.sy',attrs:{id,type:'doc',title:id===sourceB?'资料乙':'工作区',...(id===sourceB?{}:{'custom-ai-work-v0':'1'})}});
  }
  const call=f.options.kernel.call;
  f.options.kernel.call=async(path,body)=>{
    if(path!=='/api/query/sql')return call(path,body);
    const db=new DatabaseSync(':memory:');
    try{
      db.exec('create table blocks(id text primary key,root_id text,box text,type text,path text,subtype text,content text); create table attributes(block_id text,name text,value text)');
      const addBlock=db.prepare('insert into blocks values(?,?,?,?,?,?,?)');
      const addAttr=db.prepare('insert into attributes values(?,?,?)');
      for(const doc of f.docs.values()){
        addBlock.run(doc.id,doc.id,doc.notebookId,'d',doc.path,null,doc.attrs.title);
        for(const [name,value] of Object.entries(doc.attrs))addAttr.run(doc.id,name,value);
      }
      for(const b of f.blocks.values()){
        addBlock.run(b.id,b.root,notebook,b.type,'',b.subType??null,b.content);
        for(const [name,value] of Object.entries(b.attrs))addAttr.run(b.id,name,value);
      }
      return db.prepare(String(body?.stmt)).all();
    }finally{db.close();}
  };
  const lib=f.library();
  const context={assertSource:async(_work:string,id:string)=>({documentId:id,title:f.docs.get(id)!.attrs.title,kind:'reference',taskIds:[]})} as unknown as ReaderWorkContextPort;
  const reading=new ReaderWorkReading({context,storage:f.options.storage,library:lib,withWriter:async(_id,run)=>run()});
  return {...f,lib,reading,open:(work:string,id:string)=>reading.open(work,id,()=>true)};
}

function preview(workId:string,w:ReaderWorkspace,operationId=mapOp):WorkMapPreview{
  const digest='1'.repeat(64);
  return {operationId,workId,sourceDocumentId:w.sourceDocumentId,sourceTitle:w.sourceTitle,workspaceId:w.workspaceId,title:'我的导图',sourceSnapshotDigest:digest,
    tree:{id:'n1',text:'章节',sourceRefs:[{kind:'document',documentId:w.sourceDocumentId,digest,quote:'第一章'}],children:[]},agentIdentity:'2'.repeat(64),
    generatedBy:{agent:{agentId:'agent-1',profile:'default',connectionId:'hermes-a2a-local',installId:null},originChatId:'a2a-task-1',runId:'a2a-run-1',generatedAt:'2026-11-20T00:00:00Z'}};
}

test('saved maps reopen across two sources in one Work and stay separate from a second Work on the same source',async()=>{
  const h=setup(),a=await h.open(workA,source),b=await h.open(workA,sourceB),other=await h.open(workB,source);
  const first=await h.lib.saveWorkMap(workA,a,preview(workA,a));
  const second=await h.lib.saveWorkMap(workA,b,preview(workA,b,secondOp));
  const third=await h.lib.saveWorkMap(workB,other,preview(workB,other,otherOp));
  const native=h.docs.get(first.mapDocumentId)!;
  assert.equal(native.path,h.docs.get(a.workspaceId)!.path.slice(0,-3)+'/'+first.mapDocumentId+'.sy');
  assert.equal(native.attrs[role],'reader-ai-map');assert.equal(native.attrs[owner],workA);
  await h.reading.activate(workA,sourceB,b.workspaceId,()=>true);
  const reopen=h.library();
  assert.deepEqual((await reopen.listWorkMaps(workA)).map(m=>m.mapDocumentId).sort(),[first.mapDocumentId,second.mapDocumentId].sort());
  assert.deepEqual((await reopen.listWorkMaps(workB)).map(m=>m.mapDocumentId),[third.mapDocumentId]);
  assert.deepEqual(await reopen.loadWorkMap(workA,first.mapDocumentId),first);
  await assert.rejects(reopen.loadWorkMap(workB,first.mapDocumentId));
  assert.deepEqual(await reopen.loadAiMap(a,first.mapDocumentId),first);
  assert.equal((await reopen.listAiMaps(b))[0].mapDocumentId,second.mapDocumentId);
});

test('a lost native create, root attribute or final storage receipt reuses the same immutable map',async()=>{
  for(const step of ['create','attrs','ack']){
    const h=setup(),w=await h.open(workA,source),p=preview(workA,w),before=h.state.createCalls;
    if(step==='create')h.state.loseCreate=true;
    if(step==='attrs')h.state.loseAttrs=true;
    if(step==='ack'){
      const save=h.options.storage.saveData;let once=true;
      h.options.storage.saveData=async(k,v)=>{await save(k,v);if(once&&v&&typeof v==='object'&&'state' in v&&v.state==='ready'){once=false;throw Error('lost receipt');}};
    }
    await assert.rejects(h.lib.saveWorkMap(workA,w,p));
    const reopened=h.library();
    await assert.rejects(reopened.saveWorkMap(workA,w,{...p,title:'替换预览'}));
    const [one,repeat]=await Promise.all([reopened.saveWorkMap(workA,w,p),reopened.saveWorkMap(workA,w,p)]);
    assert.deepEqual(repeat,one);assert.equal(h.state.createCalls,before+1);
    assert.equal((await h.library().listWorkMaps(workA)).length,1);
  }
});

test('an API map retains its original model and operation and cannot be reclaimed as a Hermes run',async()=>{
 const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
 p.generatedBy.agent={agentId:'reader-api',connectionId:'reader-model-api',installId:null,profile:'example/model'};
 const saved=await h.lib.saveWorkMap(workA,w,p);
 assert.deepEqual((await h.library().loadAiMap(w,saved.mapDocumentId)).generatedBy,p.generatedBy);
 const forged=structuredClone(p);forged.generatedBy.agent.connectionId='hermes-a2a-local';
 await assert.rejects(h.library().saveWorkMap(workA,w,forged));
 assert.deepEqual((await h.library().loadWorkMap(workA,saved.mapDocumentId)).generatedBy,p.generatedBy);
});

test('native map payloads bind an immutable chapter or source selection through save, load and recovery',async()=>{
 const scopes=[{kind:'chapter',headingId:'20261119000000-head001',headingTitle:'观测'},
   {kind:'selection',blockId:'20261119000000-block01',offset:3,length:8}] as const;
 for(const scope of scopes){
  const h=setup(),w=await h.open(workA,source),p={...preview(workA,w),scope};
  const saved=await h.lib.saveWorkMap(workA,w,p);
  assert.deepEqual(saved.scope,scope);assert.deepEqual((await h.library().loadAiMap(w,saved.mapDocumentId)).scope,scope);
  await assert.rejects(h.library().saveWorkMap(workA,w,{...p,scope:{kind:'full-document'}}));
  await assert.rejects(h.library().saveWorkMap(workA,w,{...p,scope:{kind:'selection',blockId:source,offset:-1,length:8}}));
 }
});

test('a changed scope while waiting for the native writer cannot reserve or create a map',async()=>{
 const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
 const before=h.state.createCalls;
 await assert.rejects(h.lib.saveWorkMap(workA,w,p,async()=>{throw Error('原文章节已变化');}),/章节/);
 assert.equal(h.state.createCalls,before);assert.equal(await h.lib.workMapSaveStarted(workA,p.operationId),false);
});

test('saving requires the persisted Work/source binding and its exact native workspace creation operation',async()=>{
  const h=setup(),a=await h.open(workA,source),other=await h.open(workB,source),before=h.state.createCalls;
  await assert.rejects(h.lib.saveWorkMap(workA,other,preview(workA,other)));
  await assert.rejects(h.lib.saveWorkMap(workA,a,preview(workB,a)));
  const root=h.docs.get(a.workspaceId)!;root.attrs[op]=h.docs.get(other.workspaceId)!.attrs[op];
  await assert.rejects(h.lib.saveWorkMap(workA,a,preview(workA,a)));
  assert.equal(h.state.createCalls,before);
});

test('a missing Work marker or reading binding cannot authorize map creation',async()=>{
  const h=setup(),w=await h.open(workA,source),before=h.state.createCalls;
  delete h.docs.get(workA)!.attrs['custom-ai-work-v0'];
  await assert.rejects(h.lib.saveWorkMap(workA,w,preview(workA,w)));
  h.docs.get(workA)!.attrs['custom-ai-work-v0']='1';h.disk.delete('reader-work-v1-'+workA);
  await assert.rejects(h.lib.saveWorkMap(workA,w,preview(workA,w)));
  assert.equal(h.state.createCalls,before);
});

test('an unattributed legacy map is still readable through its original workspace but absent from the Work archive',async()=>{
  const h=setup(),w=await h.open(workA,source);
  const made=await h.lib.saveWorkMap(workA,w,preview(workA,w));
  const doc=h.docs.get(made.mapDocumentId)!;
  for(const attr of [owner,'custom-hermes-reader-map-digest','custom-hermes-reader-workspace-create-op','custom-hermes-reader-map-source-title'])delete doc.attrs[attr];
  const block=h.blocks.get(doc.attrs[payload])!;
  const {workId,operationId,agentIdentity,sourceTitle,...legacy}=made;
  block.markdown='```json\n'+JSON.stringify(legacy)+'\n```';
  assert.deepEqual(await h.library().listWorkMaps(workA),[]);
  assert.deepEqual(await h.library().loadAiMap(w,made.mapDocumentId),legacy);
  await assert.rejects(h.library().loadWorkMap(workA,made.mapDocumentId));
  await assert.rejects(h.library().saveWorkMap(workA,w,preview(workA,w)));
  assert.equal(Object.hasOwn(doc.attrs,owner),false);
});

test('a pending save never claims a changed role, foreign payload, moved document or modified tree',async()=>{
  for(const conflict of ['role','payload','parent','tree','provenance']){
    const h=setup(),w=await h.open(workA,source),p=preview(workA,w);h.state.loseCreate=true;
    await assert.rejects(h.lib.saveWorkMap(workA,w,p));
    const block=[...h.blocks.values()].find(b=>b.attrs[op]===mapOp)!;
    const doc=h.docs.get(block.root)!;
    if(conflict==='role')doc.attrs[role]='reader-notes';
    if(conflict==='payload')doc.attrs[payload]=w.notesDocumentId;
    if(conflict==='parent')doc.path='/'+source+'/'+doc.id+'.sy';
    if(conflict==='tree')block.markdown=block.markdown.replace('章节','另一个观点');
    if(conflict==='provenance')block.attrs[op]=otherOp;
    const before=structuredClone({doc,block,creates:h.state.createCalls});
    await assert.rejects(h.library().saveWorkMap(workA,w,p));
    assert.deepEqual({doc,block,creates:h.state.createCalls},before);
  }
});

test('native payload and provenance edits after saving fail archive validation without updating the saved map',async()=>{
  const h=setup(),w=await h.open(workA,source),p=preview(workA,w),map=await h.lib.saveWorkMap(workA,w,p);
  const doc=h.docs.get(map.mapDocumentId)!,block=h.blocks.get(doc.attrs[payload])!,original=block.markdown;
  for(const changed of [original.replace('章节','变更'),original.replace('a2a-run-1','a2a-run-2'),original.replace(workA,workB)]){
    block.markdown=changed;
    await assert.rejects(h.library().loadWorkMap(workA,map.mapDocumentId));
    await assert.rejects(h.library().saveWorkMap(workA,w,p));
    assert.equal(block.markdown,changed);
  }
});

test('a role or Work binding changed while proving the native payload cannot be overwritten',async()=>{
  for(const race of ['role','binding']){
    const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
    h.state.loseCreate=true;await assert.rejects(h.lib.saveWorkMap(workA,w,p));
    const block=[...h.blocks.values()].find(b=>b.attrs[op]===mapOp)!;
    const map=h.docs.get(block.root)!,call=h.options.kernel.call;
    h.options.kernel.call=async(path,body)=>{
      const result=await call(path,body);
      if(path==='/api/block/getBlockKramdown'&&body?.id===block.id){
        if(race==='role')map.attrs[role]='reader-notes';
        else h.disk.delete('reader-work-v1-'+workA);
      }
      return result;
    };
    await assert.rejects(h.library().saveWorkMap(workA,w,p));
    assert.equal(map.attrs[role],race==='role'?'reader-notes':undefined);assert.equal(map.attrs[owner],undefined);
  }
});

test('restarting after a lost journal can recover a fully marked native map but cannot claim an unmarked partial map',async()=>{
  for(const complete of [true,false]){
    const h=setup(),w=await h.open(workA,source),p=preview(workA,w),before=h.state.createCalls;
    if(complete)await h.lib.saveWorkMap(workA,w,p);
    else{h.state.loseCreate=true;await assert.rejects(h.lib.saveWorkMap(workA,w,p));}
    for(const key of h.disk.keys())if(key.endsWith(mapOp))h.disk.delete(key);
    if(complete){
      await assert.rejects(h.library().saveWorkMap(workA,w,{...p,title:'另一个预览'}));
      assert.equal((await h.library().saveWorkMap(workA,w,p)).operationId,mapOp);
    }else await assert.rejects(h.library().saveWorkMap(workA,w,p));
    assert.equal(h.state.createCalls,before+1);
  }
});

test('failed journal persistence cannot create a map and deleting a completed map cannot recreate it on replay',async()=>{
  const h=setup(),w=await h.open(workA,source),p=preview(workA,w),before=h.state.createCalls;
  h.state.failStorage=true;await assert.rejects(h.lib.saveWorkMap(workA,w,p));assert.equal(h.state.createCalls,before);
  h.state.failStorage=false;const saved=await h.lib.saveWorkMap(workA,w,p);
  h.docs.delete(saved.mapDocumentId);
  await assert.rejects(h.library().saveWorkMap(workA,w,p));assert.equal(h.state.createCalls,before+1);
});

test('legacy reading runs Work verification on an explicitly owned map and refuses partial Work markers',async()=>{
  const h=setup(),w=await h.open(workA,source),map=await h.lib.saveWorkMap(workA,w,preview(workA,w));
  const doc=h.docs.get(map.mapDocumentId)!,block=h.blocks.get(doc.attrs[payload])!,original=block.markdown;
  block.markdown=original.replace('a2a-run-1','a2a-run-2');
  await assert.rejects(h.library().loadAiMap(w,map.mapDocumentId));
  block.markdown=original;
  delete doc.attrs[owner];
  await assert.rejects(h.library().loadAiMap(w,map.mapDocumentId));
  delete doc.attrs['custom-hermes-reader-map-digest'];delete doc.attrs['custom-hermes-reader-workspace-create-op'];delete doc.attrs['custom-hermes-reader-map-source-title'];
  await assert.rejects(h.library().loadAiMap(w,map.mapDocumentId));
});

test('Work archive lists native summaries without opening payloads and a damaged result does not hide a healthy map',async()=>{
  const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
  const bad=await h.lib.saveWorkMap(workA,w,p);
  const good=await h.lib.saveWorkMap(workA,w,{...p,operationId:secondOp,title:'第二张图'});
  const doc=h.docs.get(bad.mapDocumentId)!;
  h.blocks.get(doc.attrs[payload])!.markdown='```json\n{}\n```';
  const call=h.options.kernel.call;let payloadReads=0;
  h.options.kernel.call=async(path,body)=>{if(path==='/api/block/getBlockKramdown')payloadReads++;return call(path,body);};
  const rows=await h.library().listWorkMaps(workA);
  assert.deepEqual(rows.map(r=>r.mapDocumentId).sort(),[bad.mapDocumentId,good.mapDocumentId].sort());
  assert.equal(rows.find(m=>m.mapDocumentId===good.mapDocumentId)?.title,'第二张图');
  assert.equal(rows.find(m=>m.mapDocumentId===good.mapDocumentId)?.sourceTitle,'合成原文');
  assert.equal(payloadReads,0);
  await assert.rejects(h.library().loadWorkMap(workA,bad.mapDocumentId));
  assert.deepEqual(await h.library().loadWorkMap(workA,good.mapDocumentId),good);
});

test('save status returns false only for a complete native inventory with no operation or reservation',async()=>{
  const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
  assert.equal(await h.lib.workMapSaveStarted(workA,p.operationId),false);
  h.state.closed=true;await assert.rejects(h.lib.workMapSaveStarted(workA,p.operationId));h.state.closed=false;
  const call=h.options.kernel.call;
  h.options.kernel.call=async(path,body)=>{if(path==='/api/filetree/createDocByParent')throw Error('unknown create result');return call(path,body);};
  await assert.rejects(h.lib.saveWorkMap(workA,w,p));
  assert.equal(await h.library().workMapSaveStarted(workA,p.operationId),true);
  await assert.rejects(h.library().workMapSaveStarted(workB,p.operationId));
  h.options.kernel.call=call;h.state.loseCreate=true;
  await assert.rejects(h.lib.saveWorkMap(workA,w,p));
  assert.equal(await h.library().workMapSaveStarted(workA,p.operationId),true);
  const block=[...h.blocks.values()].find(b=>b.attrs[op]===mapOp)!;
  block.markdown=block.markdown.replace('章节','不同的数据');
  await assert.rejects(h.library().workMapSaveStarted(workA,p.operationId));
});

test('a native operation still blocks draft removal after a lost journal and rejects foreign Work ownership',async()=>{
  const h=setup(),w=await h.open(workA,source),p=preview(workA,w);
  await h.lib.saveWorkMap(workA,w,p);
  for(const key of h.disk.keys())if(key.endsWith(mapOp))h.disk.delete(key);
  assert.equal(await h.library().workMapSaveStarted(workA,p.operationId),true);
  await assert.rejects(h.library().workMapSaveStarted(workB,p.operationId));
});

test('Work material rows share verified article outputs across references and open only the selected Work’s signed map',async()=>{
  const f=setup(),a=await f.open(workA,source),b=await f.open(workB,source);
  const mine=await f.lib.saveWorkMap(workA,a,preview(workA,a,mapOp)),theirs=await f.lib.saveWorkMap(workB,b,preview(workB,b,otherOp));
  const {WorkMaterials}=await import('../src/work/catalog.ts'),{ReaderWorkDocuments}=await import('../src/reader/work-documents.ts');
  assert.equal(typeof WorkMaterials,'function','catalog exposes verified material rows');
  const visibleSources=new Set([source]);
  const context={assertReviewSource:async (work:string,id:string)=>{
    if(![workA,workB].includes(work)||!visibleSources.has(id))throw Error('已解除引用');
    return {documentId:id,title:'共享资料',kind:'reference' as const,taskIds:[]};
  }};
  const materials=new WorkMaterials({library:f.lib,inventory:new ReaderWorkDocuments(f.options.kernel),storage:f.options.storage,context});
  const originals:import('../src/work/catalog.ts').CatalogDocument[]=[
    {id:source,title:{value:'共享资料'},kind:'external',sourceState:'verified',readerEligible:true},
    ...[a.notesDocumentId,a.outlineMapDocumentId,a.containerId,a.workspaceId,mine.mapDocumentId,theirs.mapDocumentId].map(id=>({
      id,title:{value:'不透明子文档'},kind:'child' as const,sourceState:'excluded' as const,readerEligible:false
    }))
  ];
  const before=structuredClone([...f.disk]);
  for(const [work,own,foreign] of [[workA,mine,theirs],[workB,theirs,mine]] as const){
    const listing=await materials.list(work,originals);
    assert.deepEqual(listing.items.map(row=>row.id).sort(),[source,a.notesDocumentId,a.outlineMapDocumentId,own.mapDocumentId].sort());
    assert.equal(listing.items.find(row=>row.id===a.notesDocumentId)?.kind,'external');
    const row=listing.items.find(row=>row.id===own.mapDocumentId)!;
    assert.equal(row.category,'map');assert.equal(row.derived?.sourceDocumentId,source);
    assert.equal(row.readerEligible,false);assert.equal(row.classifiable,false);
    const opened=await materials.resolve(work,row,()=>true);
    assert.equal(opened?.mapDocumentId,own.mapDocumentId);assert.deepEqual(opened?.tree,own.tree);
    await assert.rejects(materials.resolve(work,{...row,id:foreign.mapDocumentId},()=>true));
    await assert.rejects(materials.resolve(work===workA?workB:workA,row,()=>true));
  }
  const listing=await materials.list(workA,originals),map=listing.items.find(row=>row.id===mine.mapDocumentId)!;
  visibleSources.clear();
  await assert.rejects(materials.resolve(workA,map,()=>true));
  assert.deepEqual([...f.disk],before);
});


test('a native PDF map preserves immutable page evidence through save, lost receipts and both reopen routes',async()=>{
 const h=setup(),w=await h.open(workA,source);
 const scope={kind:'pdf-pages' as const,attachmentDocumentId:'20261119000000-attach1',assetPath:'assets/book.pdf',fileDigest:'a'.repeat(64),totalPages:100,fromPage:57,toPage:57};
 const quote='Only the January group was observed.',text='[PDF 第 57 页]\n'+quote;
 const sourceSnapshotDigest=createHash('sha256').update(text).digest('hex'),start=text.indexOf(quote);
 const generated=readQualityTree(JSON.stringify({version:2,title:'A limited observation',root:{text:quote,role:'claim',passage:'P1',quote,children:[]}}),source,sourceSnapshotDigest,text,'',{scope,pdfPages:[{page:57,start,end:text.length}]});
 const p={...preview(workA,w),scope,sourceSnapshotDigest,...generated};
 h.state.loseCreate=true;await assert.rejects(h.lib.saveWorkMap(workA,w,p));
 const saved=await h.library().saveWorkMap(workA,w,p),creates=h.state.createCalls;
 assert.deepEqual((await h.library().loadWorkMap(workA,saved.mapDocumentId)).scope,scope);
 assert.deepEqual((await h.library().loadAiMap(w,saved.mapDocumentId)).tree,saved.tree);
 await assert.rejects(h.library().loadWorkMap(workB,saved.mapDocumentId));
 await assert.rejects(h.library().saveWorkMap(workA,w,{...p,scope:{...scope,fromPage:56}}));
 const doc=h.docs.get(saved.mapDocumentId)!,block=h.blocks.get(doc.attrs[payload])!,original=block.markdown;
 for(const forged of [original.replaceAll(source,sourceB),original.replaceAll(workA,workB),original.replaceAll('assets/book.pdf','assets/other.pdf')]){
  block.markdown=forged;await assert.rejects(h.library().loadWorkMap(workA,saved.mapDocumentId));
  await assert.rejects(h.library().loadAiMap(w,saved.mapDocumentId));assert.equal(block.markdown,forged);
 }
 block.markdown=original;assert.deepEqual(await h.library().loadWorkMap(workA,saved.mapDocumentId),saved);
 assert.equal(h.state.createCalls,creates);assert.equal(h.state.updateCalls,0);
});

test('personal branches persist on the exact native AI map without changing its payload or shared notes',async()=>{
 const h=setup(),w=await h.open(workA,source),p=preview(workA,w),map=await h.lib.saveWorkMap(workA,w,p);
 const before=JSON.stringify(await h.lib.loadWorkMap(workA,map.mapDocumentId));
 const note={id:'note-10000000-0000-4000-8000-000000000001',parentId:map.tree.id,text:'我的理解\n合成生活例子',revision:1};
 let saved=await h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note,previous:null});
 assert.deepEqual(saved.notes,[note]);assert.equal(JSON.stringify(await h.lib.loadWorkMap(workA,map.mapDocumentId)),before);
 assert.deepEqual(await h.library().loadWorkMapNotes(workA,map.mapDocumentId),saved);
 const child={...note,id:'note-10000000-0000-4000-8000-000000000002',parentId:note.id,text:'继续追问'};
 await h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note:child,previous:null});
 const edited={...note,text:'修改后的理解',revision:2};
 await h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note:edited,previous:note});
 await assert.rejects(h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note:{...edited,text:'过期覆盖'},previous:note}),/其他窗口/);
 await assert.rejects(h.lib.loadWorkMapNotes(workB,map.mapDocumentId));
 await assert.rejects(h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note:{...child,id:'note-10000000-0000-4000-8000-000000000003',parentId:'foreign-node'},previous:null}));
 assert.equal(JSON.stringify(await h.lib.loadWorkMap(workA,map.mapDocumentId)),before);
 assert.equal(Object.keys(h.docs.get(w.notesDocumentId)!.attrs).some(k=>k.startsWith('custom-hermes-reader-map-note-')),false);
});

test('lost native annotation receipt retries the same node and unknown annotation records remain untouched',async()=>{
 const h=setup(),w=await h.open(workA,source),map=await h.lib.saveWorkMap(workA,w,preview(workA,w));
 const note={id:'note-20000000-0000-4000-8000-000000000001',parentId:map.tree.id,text:'回执丢失的想法',revision:1};
 h.state.loseAttrs=true;
 await assert.rejects(h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note,previous:null}),/receipt/);
 const call=h.options.kernel.call;let lost=false;
 h.options.kernel.call=async(path,body)=>{const result=await call(path,body);if(path==='/api/attr/setBlockAttrs'&&!lost){lost=true;throw Error('receipt lost after commit');}return result;};
 await h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note,previous:null});
 const again=await h.library().saveWorkMapNote(workA,map.mapDocumentId,{note,previous:null});
 assert.equal(again.notes.length,1);
 const attrs=h.docs.get(map.mapDocumentId)!.attrs;
 attrs['custom-hermes-reader-map-note-unknown']='{"schemaVersion":99}';
 const before=JSON.stringify(attrs);
 await assert.rejects(h.lib.saveWorkMapNote(workA,map.mapDocumentId,{note:{...note,text:'不会覆盖',revision:2},previous:note}));
 assert.equal(JSON.stringify(attrs),before);
});
