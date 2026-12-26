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

test('PDF and EPUB comparisons tolerate different chunk boundaries and reject corruption or a short read',async()=>{
  const bytes=new Uint8Array(1024*1024+33);
  for(let i=0;i<bytes.length;i++)bytes[i]=i%251;
  const file=new File([bytes],'input.pdf');
  const originalSlice=file.slice.bind(file);
  file.slice=(start,end,type)=>{
    assert.ok((end??file.size)-(start??0)<=64*1024,'bounded local windows');
    return originalSlice(start,end,type);
  };
  for(const mode of ['same','changed','short','extra']){
    const response=bytes.slice();
    if(mode==='changed')response[65536]++;
    const api=new ReaderKernel(async()=>new Response(new ReadableStream({
      start(c){
        c.enqueue(response.subarray(0,31));
        c.enqueue(response.subarray(31,mode==='short'?-1:undefined));
        if(mode==='extra')c.enqueue(new Uint8Array([2]));
        c.close();
      }
    })));
    for(const run of [()=>api.verifyAsset('assets/test.epub',file),()=>api.verifyPdf('assets/test.pdf',file)]){
      if(mode==='same')await run();else await assert.rejects(run(),/不符|完整/);
    }
  }
});

test('a cancelled verification stops both the pending Blob read and response stream',async()=>{
  const {verifyAssetStream}=await import('../src/reader/asset-stream.ts');
  const controller=new AbortController();
  const file=new Blob(['unread']);
  let stopped=0;
  file.stream=()=>new ReadableStream<Uint8Array<ArrayBuffer>>({
    type:'bytes',
    pull(){controller.abort(Error('cancelled'));},
    cancel(){stopped++;}
  });
  const response=new ReadableStream<Uint8Array>({
    start(c){c.enqueue(new Uint8Array([1]));},
    cancel(){stopped++;}
  });
  await assert.rejects(verifyAssetStream(response,file,controller.signal,{size:'size',content:'data',short:'short'}),/cancelled/);
  assert.equal(stopped,2);
});

test('only unsent index flushes are shared, never a flush already in transit or a mutation',async()=>{
 const calls:string[]=[],replies:Array<(value:Response)=>void>=[];
 const api=new ReaderKernel(async path=>{calls.push(String(path));return new Promise<Response>(resolve=>replies.push(resolve));});
 const flush='/api/sqlite/flushTransaction';
 const a=api.call(flush),b=api.call(flush);
 await Promise.resolve();
 assert.deepEqual(calls,[flush]);
 const c=api.call(flush);
 await Promise.resolve();
 assert.deepEqual(calls,[flush,flush]);
 const fresh=()=>Response.json({code:0,data:null});
 replies[1](fresh());await c;
 replies[0](Response.json({code:-1,data:null,msg:'stale'}));
 await Promise.all([assert.rejects(a,/stale/),assert.rejects(b,/stale/)]);
 const updates=[api.call('/api/attr/setBlockAttrs',{id:'abc'}),api.call('/api/attr/setBlockAttrs',{id:'abc'})];
 assert.equal(calls.length,4);
 replies[2](fresh());replies[3](fresh());await Promise.all(updates);
 const d=api.call(flush);await Promise.resolve();replies[4](fresh());await d;
});
