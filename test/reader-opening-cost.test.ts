import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,operationA,operationB,source,h1} from './helpers/reader-native-fixture.ts';
import {READER_ATTRS as A} from '../src/reader/types.ts';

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
