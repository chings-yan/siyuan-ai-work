import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderWorkReading} from '../src/reader/work-reading.ts';
import type {ReaderWorkContextPort} from '../src/reader/work-context.ts';
import type {ReaderLibraryPort,ReaderWorkspace} from '../src/reader/contracts.ts';
const W='20261119000000-work001',V='20261119000000-work002',D='20261119000000-source1',N='20261119000000-notes01';
function fixture(){
 const data=new Map<string,unknown>(),native=new Map<string,ReaderWorkspace>(),byOp=new Map<string,ReaderWorkspace>();let creates=0;
 const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const context={assertSource:async(_w:string,id:string)=>{if(id!==D)throw Error('不属于当前 Work');return {documentId:D,title:'合成资料',kind:'reference',taskIds:[]};}} as unknown as ReaderWorkContextPort;
 const library={createWorkspace:async(source:string,title:string,operation:string)=>{
  let w=byOp.get(operation);if(w)return structuredClone(w);
  w={schemaVersion:1,workspaceId:'20261119000000-read00'+(++creates),sourceDocumentId:source,containerId:'20261119000000-fold001',notesDocumentId:N,outlineMapDocumentId:'20261119000000-map0001',title,sourceTitle:'合成资料',defaultAgent:null,state:'ready'};
  byOp.set(operation,w);native.set(w.workspaceId,w);return structuredClone(w);
 },loadWorkspace:async(id:string)=>{const w=native.get(id);if(!w)throw Error('missing native record');return structuredClone(w);}} as unknown as ReaderLibraryPort;
 const make=()=>new ReaderWorkReading({storage,context,library,withWriter:async(_workId,run)=>run()});
 return {data,storage,context,library,make,reading:make(),native,byOp,get creates(){return creates;}};
}
test('Work/source binding survives fresh instances and never adopts arbitrary old Reader records',async()=>{
 const h=fixture();h.data.set('reader-v1-recent',{schemaVersion:1,workspaceIds:['20261119000000-legacy1']});
 const a=await h.reading.open(W,D,()=>true),again=await h.make().open(W,D,()=>true);
 assert.equal(a.workspaceId,again.workspaceId);assert.equal(h.creates,1);assert.equal((await h.reading.read(W)).activeSourceId,null);
 await h.reading.activate(W,D,a.workspaceId,()=>true);assert.equal((await h.reading.read(W)).activeSourceId,D);
 assert.deepEqual(h.data.get('reader-v1-recent'),{schemaVersion:1,workspaceIds:['20261119000000-legacy1']});
});
test('two Work contexts keep distinct reading records for one shared notes root',async()=>{
 const h=fixture();const a=await h.reading.open(W,D,()=>true),b=await h.reading.open(V,D,()=>true);
 assert.notEqual(a.workspaceId,b.workspaceId);assert.equal(a.notesDocumentId,b.notesDocumentId);
 await h.reading.update(W,{rightTab:'maps',mapMode:'ai',activeTaskId:'task-1'});
 assert.equal((await h.reading.read(V)).rightTab,'ai');assert.equal((await h.reading.read(V)).activeTaskId,null);
});
test('unknown native result retries the durable same operationId, without a duplicate record',async()=>{
 const h=fixture();const create=h.library.createWorkspace;let first=true;
 h.library.createWorkspace=async(...args)=>{const w=await create(...args);if(first){first=false;throw Error('native response interrupted');}return w;};
 await assert.rejects(h.reading.open(W,D,()=>true),/interrupted/);
 const pending=(await h.reading.read(W)).bindings[D];assert.equal(pending.workspaceId,null);assert.equal(h.creates,1);
 const w=await h.make().open(W,D,()=>true);assert.equal(h.creates,1);assert.equal(w.workspaceId,h.byOp.get(pending.operationId)!.workspaceId);
});
test('failed binding acknowledgement cannot start a second native creation on retry',async()=>{
 const h=fixture(),save=h.storage.saveData;let reject=true;
 h.storage.saveData=async(k,v:any)=>{if(reject&&v.bindings?.[D]?.workspaceId){reject=false;throw Error('binding storage failed');}return save(k,v);};
 await assert.rejects(h.reading.open(W,D,()=>true),/storage failed/);assert.equal(h.creates,1);
 await h.make().open(W,D,()=>true);assert.equal(h.creates,1);
});
test('wrong-root native return and corrupted existing state are refused without overwriting data',async()=>{
 const h=fixture();const create=h.library.createWorkspace;h.library.createWorkspace=async(...args)=>({...await create(...args),sourceDocumentId:W});
 await assert.rejects(h.reading.open(W,D,()=>true),/归属/);assert.equal((await h.reading.read(W)).bindings[D].workspaceId,null);
 h.data.set('reader-work-v1-'+V,{schemaVersion:99,workId:V});const before=structuredClone(h.data.get('reader-work-v1-'+V));
 await assert.rejects(h.reading.update(V,{rightTab:'maps'}),/无效|损坏/);assert.deepEqual(h.data.get('reader-work-v1-'+V),before);
});
test('scope revocation after creation keeps a recoverable binding intent but cannot activate the source',async()=>{
 const h=fixture();let reads=0;h.context.assertSource=async()=>{if(++reads>1)throw Error('不属于当前 Work');return {documentId:D,title:'合成资料',kind:'reference',taskIds:[]};};
 await assert.rejects(h.reading.open(W,D,()=>true),/不属于/);assert.equal((await h.reading.read(W)).activeSourceId,null);assert.equal(h.creates,1);
});
test('closing during creation never activates a late source, and retry reuses its operation',async()=>{
 const h=fixture();let current=true;const create=h.library.createWorkspace;
 h.library.createWorkspace=async(...args)=>{const w=await create(...args);current=false;return w;};
 await assert.rejects(h.reading.open(W,D,()=>current),/变化|关闭/);
 assert.equal((await h.reading.read(W)).activeSourceId,null);assert.equal(h.creates,1);
 h.library.createWorkspace=create;await h.make().open(W,D,()=>true);assert.equal(h.creates,1);
});

test('new bindings check just the selected path twice, and refuse a change after creation',async()=>{
 const h=fixture();
 let reads=0;
 const selected=h.context.assertSource;
 h.context.assertSource=async()=>{throw Error('unexpected full material scan');};
 h.context.assertReviewSource=async(w,d)=>{
  const source=await selected(w,d);
  return ++reads===2?{...source,documentId:V}:source;
 };
 await assert.rejects(h.reading.open(W,D,()=>true),/归属/);
 assert.equal(reads,2);
 assert.equal((await h.reading.read(W)).bindings[D].workspaceId,null);
 assert.equal(h.creates,1);
 await h.reading.open(W,D,()=>true);
 assert.equal(reads,4);
 assert.equal(h.creates,1);
});
