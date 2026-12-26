import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,operationA,operationB,source,h1} from './helpers/reader-native-fixture.ts';
import {READER_ATTRS as A} from '../src/reader/types.ts';
import {ReaderKernel} from '../src/reader/kernel.ts';
import {ReaderLibrary} from '../src/reader/library.ts';
import {CheckedPluginStorage} from '../src/work/plugin-storage.ts';

// Drive the actual transport and checked storage so the count includes SQL
// flushes and native journal readbacks hidden behind the fixture's ports.
function openingTransport(){
  const f=fixture(),calls:string[]=[],files=new Map<string,string>();
  const faults={badJournal:false,changedOwner:false,tree:'',badProof:false,changedProof:false,badPath:false,oldKernel:false,batch:''};
  for(let i=0;i<178;i++){
    const id='20261115000000-h'+String(i).padStart(6,'0');
    f.blocks.set(id,{...f.blocks.get(h1)!,id,attrs:{id}});
  }
  const request:typeof fetch=async(input,init)=>{
    const path=String(input);
    calls.push(path);
    if(path==='/api/file/putFile'){
      const form=init!.body as FormData;
      files.set(String(form.get('path')),await (form.get('file') as Blob).text());
      return new Response('{"code":0}');
    }
    const body=JSON.parse(String(init!.body));
    if(path==='/api/file/getFile'){
      if(!files.has(body.path))return new Response('{"code":404}',{status:404});
      return new Response(faults.badJournal?'{}':files.get(body.path));
    }
    let data:unknown;
    if(path==='/api/system/version')data=faults.oldKernel&&f.state.createCalls?'3.8.9':f.state.version;
    else if(path==='/api/block/getBlockInfo'&&faults.badPath&&f.blocks.has(body.id)){
      data={rootID:f.blocks.get(body.id)!.root,box:f.docs.get(source)!.notebookId,path:'/'+source+'.sy'};
    }
    else if(path==='/api/query/sql'&&body.stmt.includes('box')){
      const docs=body.stmt.includes('join attributes')?await f.options.kernel.read.findRoleDocuments(source):
        [...f.docs.values()].filter(d=>body.stmt.includes("'"+d.id+"'"));
      data=docs.sort((a,b)=>a.id.localeCompare(b.id)).map(d=>({id:d.id,root_id:d.id,type:'d',box:d.notebookId,path:d.path}));
    }else if(path==='/api/block/getBlockTreeInfos'){
      const ids=body.ids as string[];
      const tree=Object.fromEntries(ids.map(id=>[id,{id,type:'NodeCodeBlock',parentID:f.blocks.get(id)!.root,parentType:'NodeDocument',previousID:'',nextID:''}]));
      const row=tree[ids.at(-1)!];
      if(faults.tree==='foreign')row.parentID=source;
      if(faults.tree==='swapped')row.id=h1;
      if(faults.tree==='wrongType')row.type='NodeParagraph';
      if(faults.tree==='siblings')for(const item of Object.values(tree))item.nextID=h1;
      if(ids.length>1){
        if(faults.batch==='foreign')row.parentID=source;
        if(faults.batch==='missing')delete tree[ids[0]];
        if(faults.batch==='swapped')row.id=ids[0];
        if(faults.batch==='wrongType')row.type='NodeParagraph';
      }
      data=faults.tree==='missing'?{}:tree;
    }else if(path==='/api/attr/batchGetBlockAttrs'){
      const ids=body.ids as string[];
      const rows=Object.fromEntries(ids.map(id=>[id,structuredClone(f.docs.get(id)?.attrs??f.blocks.get(id)!.attrs)]));
      if(ids.length===3&&ids.every(id=>f.blocks.has(id))){
        if(faults.batch==='attrs')rows[ids[1]].id=ids[0];
        if(faults.batch==='marker')rows[ids[1]]['custom-hermes-reader-payload']='other';
      }
      if(faults.batch==='post'&&ids.includes(source)){
        const proof=ids.find(id=>f.blocks.has(id));
        if(proof)rows[proof]['custom-hermes-reader-payload']='other';
      }
      if(faults.changedOwner&&ids.includes(source))rows[source][A.role]='reader-container';
      if(faults.badProof&&ids.length===2&&f.blocks.has(ids[1]))rows[ids[1]].id=ids[0];
      if(faults.changedProof&&ids.length===2&&f.blocks.has(ids[1])&&rows[ids[0]][A.role])rows[ids[1]][A.operation]=operationB;
      data=rows;
    }else data=await f.options.kernel.call(path,body);
    return new Response(JSON.stringify({code:0,limit:0,truncated:false,data}));
  };
  const storage=new CheckedPluginStorage({pluginName:'reader',request});
  const library=new ReaderLibrary({...f.options,kernel:new ReaderKernel(request),storage});
  return {f,faults,files,calls,open:()=>library.createWorkspace(source,'阅读',operationA,{remember:false})};
}

test('first creation of a 180-heading source uses bounded native reads and one checked readback per journal write',async()=>{
  const {calls,files,open}=openingTransport();
  const workspace=await open();
  const count=(path:string)=>calls.filter(c=>c===path).length;
  assert.equal(count('/api/filetree/createDocByParent'),4);
  assert.equal(count('/api/attr/setBlockAttrs'),4);
  assert.equal(count('/api/file/putFile'),2);
  assert.equal(count('/api/file/getFile'),3);
  assert.ok(count('/api/query/sql')<=19);
  assert.ok(count('/api/sqlite/flushTransaction')<=19);
  assert.ok(count('/api/attr/getBlockAttrs')<=8);
  assert.equal(count('/api/block/getBlockInfo'),29);
  assert.equal(count('/api/block/getChildBlocks'),3);
  assert.equal(count('/api/block/getBlockTreeInfos'),2);
  assert.equal(count('/api/block/getBlockKramdown'),6);
  assert.equal(count('/api/system/version'),3);
  assert.ok(calls.length<=116);
  const journal=JSON.parse([...files.values()][0]);
  assert.equal(journal.state,'ready');
  assert.equal(journal.workspace.workspaceId,workspace.workspaceId);
});

test('a mismatched proof path blocks root writes and a post-write change prevents journal publication',async()=>{
  for(const change of ['badPath','changedProof','oldKernel'] as const){
    const {faults,open,calls,files}=openingTransport();
    faults[change]=true;
    await assert.rejects(open());
    assert.equal(JSON.parse([...files.values()][0]).state,'pending');
    const writes=calls.filter(path=>path==='/api/attr/setBlockAttrs').length;
    assert.equal(writes,change==='badPath'?0:change==='changedProof'?1:4);
  }
});

test('a different native code block, parent or block type cannot be accepted as a creation proof',async()=>{
  for(const tree of ['swapped','foreign','missing','wrongType']){
    const {faults,open,files}=openingTransport();
    faults.tree=tree;
    await assert.rejects(open());
    assert.equal(JSON.parse([...files.values()][0]).state,'pending');
  }
});

test('non-singleton documents keep the complete native child check, including after a lost receipt',async()=>{
  const {faults,open,calls,f}=openingTransport();
  faults.badProof=true;
  await assert.rejects(open());
  assert.ok(!calls.includes('/api/attr/setBlockAttrs'));
  faults.badProof=false;faults.tree='siblings';
  await open();
  assert.equal(f.state.createCalls,4);
  assert.equal(calls.filter(p=>p==='/api/block/getChildBlocks').length,7);
});

test('a corrupt built-in readback or an unverified custom storage write cannot start creation',async()=>{
  const {f,faults,open}=openingTransport();
  faults.badJournal=true;
  await assert.rejects(open(),/存储/);
  assert.equal(f.state.createCalls,0);
  const other=fixture();
  other.options.storage.saveData=async()=>{};
  await assert.rejects(other.library().createWorkspace(source,'阅读',operationA),/写后核验/);
  assert.equal(other.state.createCalls,0);
});

test('a changed owner in the last attribute batch leaves the original journal pending for recovery',async()=>{
  const {f,files,faults,open}=openingTransport();
  faults.changedOwner=true;
  await assert.rejects(open(),/归属/);
  assert.equal(JSON.parse([...files.values()][0]).state,'pending');
  faults.changedOwner=false;
  await open();
  assert.equal(f.state.createCalls,4);
  assert.equal(JSON.parse([...files.values()][0]).state,'ready');
});

test('an initially empty role list never skips the independent check before creating shared roots',async()=>{
  const f=fixture(),read=f.options.kernel.read;
  let checks=0;
  read.findRoleDocuments=async()=>++checks===1?[]:[f.docs.get(source)!];
  await assert.rejects(f.library().createWorkspace(source,'阅读',operationA),/身份/);
  assert.equal(f.state.createCalls,0);
  assert.equal(f.disk.size,0);
});

test('a source converted into a Reader role while saving the journal cannot become a new parent',async()=>{
  const f=fixture(),save=f.options.storage.saveData;
  f.options.storage.saveData=async(key,value)=>{
    await save(key,value);
    f.docs.get(source)!.attrs[A.role]='reader-container';
  };
  await assert.rejects(f.library().createWorkspace(source,'阅读',operationA),/原文归属/);
  assert.equal(f.state.createCalls,0);
});

test('a completed creation is reconciled once, including the map, without a second inventory',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
  const host=f.options.kernel.read,roles=host.findRoleDocuments;
  let passes=0;
  host.findRoleDocuments=async id=>{passes++;return roles(id);};
  const reopened=await lib.createWorkspace(source,'继续',operationA);
  assert.deepEqual(reopened,w);
  assert.equal(passes,1);
  const map=[...f.blocks.values()].find(b=>b.root===w.outlineMapDocumentId)!;
  map.markdown='bad map';
  await assert.rejects(lib.createWorkspace(source,'继续',operationA),/载荷/);
  await assert.rejects(lib.loadOutlineMap(w),/载荷/);
  assert.equal(passes,3);
  assert.equal(f.state.createCalls,4);
});

test('a journal does not authorize adopting a different native creation operation',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
  f.docs.get(w.workspaceId)!.attrs[A.operation]=operationB;
  await assert.rejects(lib.createWorkspace(source,'继续',operationA),/操作|归属/);
  assert.equal(f.state.createCalls,4);
});

test('large initial note templates verify headings in bounded batches',async()=>{
  const f=fixture('outline'),kernel=f.options.kernel,call=kernel.call;
  for(let i=0;i<201;i++){
    const id='20261115000000-h'+String(i).padStart(6,'0');
    f.blocks.set(id,{...f.blocks.get(h1)!,id,attrs:{id}});
  }
  const batches:number[]=[];
  kernel.call=async(path,body)=>{
    if(path==='/api/attr/batchGetBlockAttrs')batches.push((body!.ids as string[]).length);
    return call(path,body);
  };
  const lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
  assert.deepEqual(batches,[100,100,3]);
  assert.equal((await lib.notesOutline(w)).length,203);
});

test('a swapped or partially invalid heading batch cannot publish a notebook',async()=>{
  const f=fixture('outline'),kernel=f.options.kernel,call=kernel.call;
  kernel.call=async(path,body)=>{
    const reply=await call(path,body);
    if(path==='/api/attr/batchGetBlockAttrs'){
      const [first,last]=body!.ids as string[];
      (reply as Record<string,{id:string}>)[last].id=first;
    }
    return reply;
  };
  await assert.rejects(f.library().createWorkspace(source,'阅读',operationA),/属性|映射/);
  assert.equal((f.disk.get('reader-v1-create-'+source) as {state:string}).state,'pending');
  kernel.call=call;
  await f.library().createWorkspace(source,'继续',operationA);
  assert.equal(f.state.createCalls,4);
});

for(const changed of ['map','container','notes','workspace','source'] as const){
  test('reconciliation refuses changed '+changed+' ownership during native payload reads',async()=>{
    const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA);
    const kernel=f.options.kernel,call=kernel.call;
    let seen=false;
    kernel.call=async(path,body)=>{
      const reply=await call(path,body);
      if(path==='/api/block/getBlockKramdown'&&f.blocks.get(String(body?.id))?.root===w.workspaceId){
        seen=true;
        const key={map:w.outlineMapDocumentId,container:w.containerId,notes:w.notesDocumentId,workspace:w.workspaceId,source}[changed];
        const attrs=f.docs.get(key)!.attrs;
        if(changed==='map'||changed==='container')attrs[A.payloadBlock]=h1;
        else if(changed==='source')attrs[A.role]='reader-container';
        else attrs[A.operation]=operationB;
      }
      return reply;
    };
    await assert.rejects(lib.createWorkspace(source,'继续',operationA),/归属|变化/);
    assert.equal(seen,true);
    assert.equal(f.state.createCalls,4);
  });
}

test('completion keeps replay identity without another copy of every note and map, pending recovery keeps the plan',async()=>{
  const {files,open,f,faults}=openingTransport();
  faults.badPath=true;
  await assert.rejects(open());
  const pending=[...files.values()][0];
  assert.ok(JSON.parse(pending).roles.every((role:{markdown:string})=>role.markdown.length>0));
  faults.badPath=false;
  const workspace=await open();
  const complete=[...files.values()][0];
  assert.ok(complete.length<pending.length/10);
  const receipt=JSON.parse(complete);
  assert.equal(receipt.state,'ready');
  assert.deepEqual(receipt.roles,JSON.parse(pending).roles.map((role:object)=>({...role,markdown:''})));
  assert.equal((await open()).workspaceId,workspace.workspaceId);
  assert.equal(f.state.createCalls,4);
});

test('a partial or foreign final payload batch blocks publication and permits a verified retry',async()=>{
  for(const fault of ['foreign','missing','swapped','wrongType','attrs','marker','post']){
    const {faults,open,files,f}=openingTransport();
    faults.batch=fault;
    await assert.rejects(open(),fault);
    assert.equal(JSON.parse([...files.values()][0]).state,'pending');
    faults.batch='';
    await open();
    assert.equal(f.state.createCalls,4);
    assert.equal(JSON.parse([...files.values()][0]).state,'ready');
  }
});
