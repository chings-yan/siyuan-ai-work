import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {fingerprintPdf} from '../src/reader/pdf-attachment.ts';
import {digestPdfStream,digestArchive} from '../src/reader/byte-digest.ts';
import {PdfRangeIndex,RANGE_SIZE} from '../src/reader/pdf-ranges.ts';
import {ReaderPdfTextService} from '../src/reader/pdf-text.ts';

const bytes=new Uint8Array(5*RANGE_SIZE+47);
for(let i=0;i<bytes.length;i++)bytes[i]=(17*i+31)%251;
bytes.set(new TextEncoder().encode('%PDF-1.7'));
const sha=createHash('sha256').update(bytes).digest('hex');
const work='20261204000000-work001',source='20261204000000-source1';

test('large PDF fingerprint never calls the full File.arrayBuffer, matches SHA-256 and remains idempotent',async()=>{
  const file=new File([bytes],'synthetic.pdf',{type:'application/pdf'});
  file.arrayBuffer=async()=>assert.fail('whole-file allocation');
  const result=fingerprintPdf(file);
  assert.equal(fingerprintPdf(file),result);assert.equal((await result).sha256,sha);
  assert.equal(await digestArchive(bytes),sha);
});
test('split header, uneven plain stream chunks, overflow, early EOF, cancellation and lock release',async()=>{
  const stream=new ReadableStream<Uint8Array>({start(c){
    for(const [a,b] of [[0,3],[3,5],[5,90999],[90999,bytes.length]])c.enqueue(bytes.subarray(a,b));
    c.close();
  }});
  const out=new Uint8Array(bytes.length);
  assert.equal(await digestPdfStream(stream,bytes.length,out),sha);
  assert.deepEqual(out,bytes);assert.equal(stream.locked,false);
  for(const size of [bytes.length-1,bytes.length+1]){
    await assert.rejects(digestPdfStream(new Blob([bytes]).stream(),size),/大小|不完整/);
  }
  const ac=new AbortController();let cancelled=false;
  const waiting=new ReadableStream<Uint8Array>({cancel(){cancelled=true;}});
  const pending=digestPdfStream(waiting,bytes.length,undefined,ac.signal);
  ac.abort();await assert.rejects(pending,/abort/i);
  assert.ok(cancelled);assert.equal(waiting.locked,false);
});
class Transport{
  requestDataRange(_a:number,_b:number){}
  onDataRange(_at:number,_chunk:Uint8Array){}
  abort(){}
}
function ranges(mode:'ok'|'tamper'|'bounds'|'truncated'|'full'|'changed-full'){
  const index=new PdfRangeIndex(bytes.length);
  for(let a=0;a<bytes.length;a+=27011)index.append(bytes.subarray(a,a+27011));
  let calls=0;
  const ac=new AbortController();
  const opened=index.open(Transport,'/assets/sample.pdf',sha,async(_url,init)=>{
    calls++;
    const [a,b]=new Headers(init!.headers).get('Range')!.match(/\d+/g)!.map(Number);
    if(mode==='full'||mode==='changed-full'){
      const data=bytes.slice();if(mode==='changed-full')data[55]^=1;
      return new Response(data);
    }
    const data=bytes.slice(a,b+(mode==='truncated'?0:1));
    if(mode==='tamper')data[0]^=1;
    return new Response(data,{status:206,headers:{'content-range':'bytes '+(mode==='bounds'?a+1:a)+'-'+b+'/'+bytes.length}});
  },ac.signal);
  const read=(a:number,b:number)=>Promise.race([opened.failure,new Promise<Uint8Array>(resolve=>{
    opened.source.range.onDataRange=(offset,data)=>{assert.equal(offset,a);resolve(data);};
    opened.source.range.requestDataRange(a,b);
  })]);
  return {read,calls:()=>calls,close:opened.close};
}
for(const mode of ['ok','full'] as const)test('range adapter verifies unaligned and final bytes, including ignored Range: '+mode,async()=>{
  const r=ranges(mode);
  try{
    for(const [a,b] of [[511,RANGE_SIZE+711],[bytes.length-20,bytes.length]]){
      assert.deepEqual(await r.read(a,b),bytes.slice(a,b));
    }
    assert.equal(r.calls(),mode==='full'?1:2);
  }finally{r.close();}
});
for(const mode of ['tamper','bounds','truncated','changed-full'] as const)test('no unchecked bytes reach the range consumer: '+mode,async()=>{
  const r=ranges(mode);
  try{await assert.rejects(r.read(100,2048),/分段/);}finally{r.close();}
});
test('metadata reuse rechecks Work and every byte and never authorizes another Work or skips real page parsing',async()=>{
  let opens=0,requests=0,allowed=true,checks=0,tamper=false,password=false;
  const service=new ReaderPdfTextService({
    verifySource:async()=>{checks++;if(!allowed)throw Error('revoked');},
    library:{readPdfForAi:async()=>({sha256:sha,bytes:bytes.length,attachment:{
      sourceDocumentId:source,attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'synthetic.pdf'}})},
    request:async()=>{requests++;const data=bytes.slice();if(tamper)data[data.length-1]^=1;return new Response(data);},
    loadPdfJs:async()=>({GlobalWorkerOptions:{workerSrc:''},getDocument:options=>{
      opens++;assert.deepEqual(options.data,bytes);
      return {destroy:async()=>{},promise:Promise.resolve({numPages:451,getPermissions:async()=>password?[]:null,
        getPage:async()=>({getTextContent:async()=>({items:[{str:'real page operation'}]})})})};
    }})
  });
  try{
    assert.equal((await service.inspect(work,source)).pageCount,451);
    assert.equal(await service.readPreparedDocument(work,source),null);
    assert.equal(opens,1);assert.equal(requests,2);assert.equal(checks,4);
    tamper=true;await assert.rejects(service.inspect(work,source),/SHA-256/);tamper=false;
    allowed=false;await assert.rejects(service.inspect(work,source),/revoked/);allowed=true;
    assert.equal(requests,3);
    password=true;await assert.rejects(service.inspect('20261204000000-work002',source),/加密/);
    await assert.rejects(service.capture(work,source,{fromPage:1,toPage:1}),/加密/);
    assert.equal(opens,3);
  }finally{service.dispose();}
});
test('sparse reads reuse exact verified bytes across dispersed object boundaries without a second download',async()=>{
  const original=bytes.slice();
  const offsets=[8192,RANGE_SIZE+8192,2*RANGE_SIZE+16384,4*RANGE_SIZE+32768];
  for(const at of offsets)original.set(new TextEncoder().encode('101 0 obj\n<< /Type /Page >>\nendobj'),at+60);
  const target=new PdfRangeIndex(original.length);
  const fingerprint=await digestPdfStream(new Blob([original]).stream(),original.length,undefined,undefined,target.append);
  const opened=target.open(Transport,'/assets/a.pdf',fingerprint,async()=>assert.fail('should not re-download a retained header'),new AbortController().signal);
  try{
    for(const at of [...offsets,offsets[0]]){
      const data=await Promise.race([opened.failure,new Promise<Uint8Array>(resolve=>{
        opened.source.range.onDataRange=(_,data)=>resolve(data);
        opened.source.range.requestDataRange(at,at+8192);
      })]);
      assert.deepEqual(data,original.subarray(at,at+8192));
      structuredClone(data,{transfer:[data.buffer as ArrayBuffer]});
    }
  }finally{opened.close();}
});
