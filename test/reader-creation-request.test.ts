import test from 'node:test';
import assert from 'node:assert/strict';
import { ReaderCreationRequests } from '../src/reader/creation-request.ts';

const source='20261115000000-source1',workspaceId='20261115000000-work001';
function fixture(){const disk=new Map<string,unknown>();return {disk,storage:{loadData:async(k:string)=>structuredClone(disk.get(k)),saveData:async(k:string,v:unknown)=>{disk.set(k,structuredClone(v));}}};}
test('creation retry and caller reload retain operation identity and original title',async()=>{
  const f=fixture(),first=await new ReaderCreationRequests(f.storage).begin(source,'精读');
  const next=await new ReaderCreationRequests(f.storage).begin(source,'新输入');
  assert.deepEqual(next,first);
  await new ReaderCreationRequests(f.storage).complete(first,workspaceId);
  const distinct=await new ReaderCreationRequests(f.storage).begin(source,'精读');
  assert.notEqual(distinct.operationId,first.operationId);
});
test('failed request persistence cannot authorize native creation; committed request resumes after reload',async()=>{
  const f=fixture(),save=f.storage.saveData;let lose=true;
  f.storage.saveData=async(k,v)=>{await save(k,v);if(lose){lose=false;throw Error('request receipt lost');}};
  await assert.rejects(new ReaderCreationRequests(f.storage).begin(source,'精读'),/receipt lost/);
  const original=[...f.disk.values()][0];
  assert.deepEqual(await new ReaderCreationRequests(f.storage).begin(source,'重试'),original);
});
test('corrupt or mismatched creation state never silently starts a new operation',async()=>{
  const f=fixture();f.disk.set('reader-v1-request-'+source,{schemaVersion:1,state:'pending',operationId:'broken'});
  await assert.rejects(new ReaderCreationRequests(f.storage).begin(source,'精读'),/损坏/);
  assert.equal(f.disk.size,1);
});

test('recovery reads but never creates or revives a completed request',async()=>{
 const f=fixture(),requests=new ReaderCreationRequests(f.storage);
 assert.equal(await requests.pending(source),null);assert.equal(f.disk.size,0);
 const request=await requests.begin(source,'原请求');assert.deepEqual(await requests.resume(source,request.operationId),request);
 await assert.rejects(requests.resume(source,crypto.randomUUID()),/请求/);
 await requests.complete(request,workspaceId);assert.equal(await requests.pending(source),null);await assert.rejects(requests.resume(source,request.operationId),/请求/);assert.equal(f.disk.size,1);
});
