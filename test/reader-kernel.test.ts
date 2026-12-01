import test from 'node:test';
import assert from 'node:assert/strict';
import { ReaderKernel } from '../src/reader/kernel.ts';
test('Reader native call rejects nonzero envelopes even on HTTP success',async()=>{
  const api=new ReaderKernel(async()=>new Response(JSON.stringify({code:-1,msg:'indexUnavailable',data:null})));await assert.rejects(api.call('/api/filetree/createDocByParent',{}),/indexUnavailable/);
});
test('Reader SQL read refuses truncated candidate inventory',async()=>{
  const api=new ReaderKernel(async()=>new Response(JSON.stringify({code:0,data:[],limit:64,truncated:true})));await assert.rejects(api.call('/api/query/sql',{stmt:'select id from blocks'}),/完整/);
});
test('Reader native call keeps JSON envelope checking for mutations and readback',async()=>{
  const seen:RequestInit[]=[];const api=new ReaderKernel(async(_url,init)=>{seen.push(init!);return new Response(JSON.stringify({code:0,data:{id:'native'}}));});
  assert.deepEqual(await api.call('/api/attr/setBlockAttrs',{id:'native',attrs:{a:'b'}}),{id:'native'});assert.equal(seen[0].method,'POST');assert.equal(seen[0].credentials,'same-origin');
});
test('Reader native call bounds hung request time without retrying writes',async()=>{
  let calls=0;const api=new ReaderKernel(async()=>{calls++;return new Promise<Response>(()=>{});},{timeoutMs:15});
  await assert.rejects(api.call('/api/filetree/createDocByParent',{}),/超时/);assert.equal(calls,1);
});
