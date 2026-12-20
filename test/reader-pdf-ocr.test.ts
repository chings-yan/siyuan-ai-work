import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {NativeReaderPdfOcr} from '../src/reader/pdf-ocr.ts';
const hash=(v:Uint8Array|string)=>createHash('sha256').update(v).digest('hex');
const key={sha256:'a'.repeat(64),page:451};
const png=()=>new Blob([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jC1sAAAAASUVORK5CYII=','base64')],{type:'image/png'});
function fixture(){
 const files=new Map<string,unknown>(),calls:string[]=[],assets=new Map<string,Blob>();
 const state={provider:'paddleocr',available:true,text:'合成中文正文，物理页 451。',failed:false,code:0,message:'',swap:false,ocrCalls:0};
 const storage={loadData:(k:string)=>structuredClone(files.get(k)),saveData:(k:string,v:unknown)=>{files.set(k,structuredClone(v));}};
 const request:typeof fetch=async(input,init)=>{
  const path=String(input);calls.push(path);assert.equal(init?.credentials,'same-origin');assert.equal(init?.redirect,'error');
  const b=init?.body instanceof FormData?init.body:JSON.parse(String(init?.body??'{}'));
  const ok=(data:unknown)=>new Response(JSON.stringify({code:0,data}),{headers:{'Content-Type':'application/json'}});
  if(path==='/api/asset/getOCRConfig')return ok({config:{provider:state.provider,model:'tiny',thresholds:{}},providers:[{id:state.provider,available:state.available}]});
  if(path==='/api/file/putFile'){
   assert.ok(b instanceof FormData);const p=b.get('path') as string;assert.match(p,/^data\/assets\/hermes-reader-ocr\/v1\/[a-f0-9]{64}\/451-[a-f0-9]{64}\.png$/);
   assets.set(p,b.get('file') as Blob);return ok(null);
  }
  if(path==='/api/file/getFile')return new Response(assets.get(b.path)!);
  if(path==='/api/asset/ocr'){state.ocrCalls++;assert.match(b.path,/^assets\/hermes-reader-ocr\//);if(state.swap)state.provider='ai';return new Response(JSON.stringify({code:state.code,msg:state.message,data:{text:state.text,ocrJSON:[]}}));}
  if(path==='/api/asset/getImageOCRText')return ok({text:state.text,failed:state.failed});
  throw Error('Unexpected API '+path);
 };
 return {ocr:new NativeReaderPdfOcr({storage,request}),state,files,calls,storage,request};
}
test('native local OCR writes owned image and immutable physical-page cache, then reuses without a second native call',async()=>{
 const h=fixture();assert.equal((await h.ocr.status()).available,true);assert.equal(await h.ocr.read(key),null);
 const result=await h.ocr.recognize(key,png());assert.equal(result.text,h.state.text);assert.equal(result.page,451);assert.equal(result.textDigest,hash(h.state.text));
 assert.equal(result.provider,'paddleocr');assert.equal(h.files.size,1);assert.deepEqual(await h.ocr.read(key),result);
 assert.deepEqual(await h.ocr.recognize(key,png()),result);assert.equal(h.state.ocrCalls,1);
 const reloaded=new NativeReaderPdfOcr({storage:h.storage,request:h.request});assert.deepEqual(await reloaded.read(key),result);
});
test('native AI OCR, unavailable engines and failed OCR cannot create ready cache or upload images',async()=>{
 for(const provider of ['ai','unknown']){const h=fixture();h.state.provider=provider;assert.equal((await h.ocr.status()).available,false);
  await assert.rejects(h.ocr.recognize(key,png()),/本地|OCR/);assert.equal(h.files.size,0);assert.equal(h.calls.includes('/api/file/putFile'),false);}
 const h=fixture();h.state.available=false;await assert.rejects(h.ocr.recognize(key,png()),/OCR/);assert.equal(h.files.size,0);
 for(const mode of ['code','failed','swap']){const x=fixture();if(mode==='code')x.state.code=-1;else if(mode==='failed')x.state.failed=true;else x.state.swap=true;
  await assert.rejects(x.ocr.recognize(key,png()),/OCR|变化|失败/);assert.equal(x.files.size,0);}
});
test('unknown or corrupt cached state is preserved, not overwritten by retry',async()=>{
 const h=fixture();await h.ocr.recognize(key,png());const name=[...h.files.keys()][0];
 for(const value of [{schema:99}, {...await h.ocr.read(key),text:'tampered'}]){
  h.files.set(name,value);await assert.rejects(h.ocr.read(key),/缓存/);await assert.rejects(h.ocr.recognize(key,png()),/缓存/);assert.deepEqual(h.files.get(name),value);
 }
});
test('invalid identity, non-PNG and over-sized images fail before any native side effect',async()=>{
 const h=fixture();await assert.rejects(h.ocr.recognize({...key,page:-1},png()),/页|身份/);
 await assert.rejects(h.ocr.recognize({...key,sha256:'../escape'},png()),/身份|摘要/);
 await assert.rejects(h.ocr.recognize(key,new Blob(['not png'],{type:'image/png'})),/PNG|图片/);
 await assert.rejects(h.ocr.recognize(key,new Blob([new Uint8Array(8*1024*1024+1)],{type:'image/png'})),/大小|图片|PNG/);
 assert.equal(h.files.size,0);assert.equal(h.calls.includes('/api/file/putFile'),false);
});
test('pre-cancelled recognition makes no requests and empty OCR remains empty rather than invented text',async()=>{
 const h=fixture(),controller=new AbortController();controller.abort();await assert.rejects(h.ocr.recognize(key,png(),{signal:controller.signal}),/停止|取消/);assert.equal(h.calls.length,0);
 h.state.text='';const result=await h.ocr.recognize(key,png());assert.equal(result.text,'');
});
test('an existing JSON empty string is unknown state and cannot be overwritten',async()=>{
 const h=fixture();const name='reader-pdf-ocr-v1-'+key.sha256+'-'+key.page;h.files.set(name,'');
 await assert.rejects(h.ocr.read(key),/缓存/);await assert.rejects(h.ocr.recognize(key,png()),/缓存/);assert.equal(h.files.get(name),'');assert.equal(h.state.ocrCalls,0);
});
test('two adapters cannot overwrite the same physical page while native OCR is in flight',async()=>{
 const h=fixture();let release!:()=>void,entered!:()=>void;const started=new Promise<void>(r=>entered=r),gate=new Promise<void>(r=>release=r);
 const request:typeof fetch=async(u,i)=>{if(String(u)==='/api/asset/ocr'){entered();await gate;}return h.request(u,i);};
 const a=new NativeReaderPdfOcr({storage:h.storage,request}),b=new NativeReaderPdfOcr({storage:h.storage,request});
 const first=a.recognize(key,png());await started;
 const second=b.recognize(key,png());const secondResult=second.then(()=>false,()=>true);await new Promise(r=>setTimeout(r,15));release();
 await first;assert.equal(await secondResult,true);assert.equal(h.state.ocrCalls,1);assert.equal(h.files.size,1);
});
test('empty native result is not frozen as a permanent failed page cache',async()=>{
 const h=fixture();h.state.text='';assert.equal((await h.ocr.recognize(key,png())).text,'');assert.equal(h.files.size,0);
 h.state.text='retry recognized';assert.equal((await h.ocr.recognize(key,png())).text,'retry recognized');assert.equal(h.files.size,1);
});
test('native Tesseract size failure explains the engine limit and recovery without exposing host paths',async()=>{
 const h=fixture();h.state.provider='tesseract';h.state.code=-1;
 h.state.message='OCR image cannot be recognized without changes: image exceeds Tesseract size limit: 2000000 bytes';
 await assert.rejects(h.ocr.recognize(key,png()),error=>{
  assert.match((error as Error).message,/Tesseract/);assert.match((error as Error).message,/大小|尺寸|上限/);assert.match((error as Error).message,/PaddleOCR/);return true;
 });assert.equal(h.files.size,0);
});
test('Tesseract requests larger than its default budget stop before uploading a derived asset',async()=>{
 const h=fixture();h.state.provider='tesseract';const image=new Blob([await png().arrayBuffer(),new Uint8Array(2100000)],{type:'image/png'});
 await assert.rejects(h.ocr.recognize(key,image),/Tesseract/);
 assert.equal(h.calls.includes('/api/file/putFile'),false);assert.equal(h.state.ocrCalls,0);assert.equal(h.files.size,0);
});
test('native timeout and runtime failure have actionable messages while arbitrary error text stays private',async()=>{
 for(const [message,expected] of [['context deadline exceeded',/超时/],['exit status 1',/语言包|运行环境/],['D:\\private\\conf secret-token <script>',/未返回可识别的失败原因/]] as const){
  const h=fixture();h.state.provider='tesseract';h.state.code=-1;h.state.message=message;
  await assert.rejects(h.ocr.recognize(key,png()),error=>{assert.match((error as Error).message,expected);assert.doesNotMatch((error as Error).message,/private|secret-token|script/);return true;});
 }
});

test('OCR checks all streamed PNG bytes and stops at the first discrepancy, even before EOF',async()=>{
 for(const mode of ['valid','changed','extra','truncated']){
  const h=fixture(),bytes=new Uint8Array(await png().arrayBuffer());let drained=false;
  const request:typeof fetch=async(url,opts)=>{
   if(String(url)!=='/api/file/getFile')return h.request(url,opts);
   let index=0;
   return new Response(new ReadableStream({
     pull(c){
       switch(index++){
        case 0:c.enqueue(bytes.slice(0,5));break;
        case 1:c.enqueue(mode==='changed'?new Uint8Array([44]):bytes.slice(5,6));break;
        case 2:c.enqueue(bytes.slice(6,mode==='truncated'?-1:undefined));break;
        default:if(mode==='extra')c.enqueue(new Uint8Array([0]));c.close();drained=true;
       }
     }
   },{highWaterMark:0}));
  };
  const adapter=new NativeReaderPdfOcr({storage:h.storage,request});
  if(mode==='valid'){assert.equal((await adapter.recognize(key,png())).imageSHA256,hash(bytes));continue;}
  await assert.rejects(adapter.recognize(key,png()),/核对失败/);
  if(mode==='changed')assert.equal(drained,false);
  assert.equal(h.state.ocrCalls,0);assert.equal(h.files.size,0);
 }
});

test('large OCR uploads hash the original Blob in windows without a whole-file ArrayBuffer',async()=>{
  const h=fixture();
  const bytes=new Uint8Array(1024*1024+73);
  bytes.set(new Uint8Array(await png().arrayBuffer()));
  bytes[65535]=123;bytes[65536]=99;bytes[bytes.length-1]=12;
  const image=new Blob([bytes],{type:'image/png'});
  image.arrayBuffer=async()=>assert.fail('whole-image allocation');
  const result=await h.ocr.recognize(key,image);
  assert.equal(result.imageSHA256,hash(bytes));
  assert.equal(h.state.ocrCalls,1);
});
