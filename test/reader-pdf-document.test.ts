import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderPdfTextService} from '../src/reader/pdf-text.ts';
const work='20261204000000-work001',source='20261204000000-source1';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
function fixture(){
 const body='%PDF-1.7\nsynthetic whole document',sha=hash(body),data=new Map<string,unknown>(),ocrData=new Map<number,any>();
 let signalOcrStarted!:()=>void;const ocrStarted=new Promise<void>(resolve=>signalOcrStarted=resolve);
 let signalCacheReadStarted!:()=>void;const cacheReadStarted=new Promise<void>(resolve=>signalCacheReadStarted=resolve);
 const state={allowed:true,downloads:0,opened:0,ocr:[] as number[],fail:0,watermark:false,textPages:false,onPage:undefined as ((page:number)=>void)|undefined,pageCount:451,pageReads:0,bindingChecks:0,parseFails:false,parseFailPage:0,ocrWait:undefined as Promise<void>|undefined,cacheWait:undefined as Promise<void>|undefined,cacheActive:0,cacheMax:0};
 const storage={loadData:async(k:string)=>{state.cacheActive++;state.cacheMax=Math.max(state.cacheMax,state.cacheActive);if(state.cacheWait)signalCacheReadStarted();try{await state.cacheWait;return structuredClone(data.get(k));}finally{state.cacheActive--;}},saveData:(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const service=new ReaderPdfTextService({storage,verifySource:async()=>{state.bindingChecks++;if(!state.allowed)throw Error('revoked');},
  library:{readPdfForAi:async()=>({sha256:sha,bytes:body.length,attachment:{sourceDocumentId:source,attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'synthetic.pdf'}})},
  request:async()=>{state.downloads++;return new Response(body);},renderPage:async(p:any)=>new Blob([String(p.number)]),
  ocr:{status:async()=>({available:true,message:'native',provider:'paddleocr'}),read:async(k:any)=>ocrData.get(k.page)??null,recognize:async(k:any)=>{
   state.ocr.push(k.page);if(k.page===1){signalOcrStarted();await state.ocrWait;}if(k.page===state.fail)throw Error('synthetic engine failure');
   const text='第 '+k.page+' 页正文。'+'研究证据与条件。'.repeat(80),r={schema:1,renderer:1,...k,provider:'paddleocr',model:'tiny',text,textDigest:hash(text),imageSHA256:'c'.repeat(64)};ocrData.set(k.page,r);return r;
  }},
  loadPdfJs:async()=>({OPS:{paintImageXObject:85},GlobalWorkerOptions:{workerSrc:''},getDocument:()=>{state.opened++;return {promise:Promise.resolve({numPages:state.pageCount,getPermissions:async()=>null,getPage:async(number:number)=>{state.pageReads++;state.onPage?.(number);if(state.parseFails||state.parseFailPage===number)throw Error('synthetic raster parsing unavailable');return {number,getOperatorList:async()=>({fnArray:[85]}),getTextContent:async()=>({items:state.textPages?[{str:'研究证据与条件。'.repeat(80)}]:state.watermark?[{str:'仅有页脚水印'}]:[]})};}}),destroy:async()=>{}};}})});
 return {service,state,data,sha,ocrData,ocrStarted,cacheReadStarted};
}
test('cold scanned preparation uses at most one fresh binding traversal per written page',async()=>{
 const h=fixture();h.state.pageCount=12;
 try{
  const result=await h.service.prepareDocument(work,source);
  assert.equal(result.pages.length,12);assert.equal(h.state.ocr.length,12);
  assert.ok(h.state.bindingChecks<=14,'one initial and final check plus one check per page; no duplicate traversal before rasterization');
 }finally{h.service.dispose();}
});
test('background resume pins original identity before any page extraction or cache write',async()=>{
 const h=fixture();try{
  const expected=await h.service.inspect(work,source);h.state.pageCount=450;
  await assert.rejects(h.service.prepareDocument(work,source,{expected}),/变化/);
  assert.equal(h.state.pageReads,0);assert.equal(h.state.ocr.length,0);assert.equal(h.data.size,0);
 }finally{h.service.dispose();}
});
test('revocation during text extraction prevents publication of that page',async()=>{
 const h=fixture();h.state.pageCount=1;h.state.textPages=true;h.state.onPage=()=>{h.state.allowed=false;};
 try{
  await assert.rejects(h.service.prepareDocument(work,source),/revoked/);
  assert.equal(h.data.size,0);assert.equal(h.state.ocr.length,0);
 }finally{h.service.dispose();}
});
test('revocation after an earlier page blocks OCR of a prefetched scan',async()=>{
 const h=fixture();h.state.pageCount=8;
 try{
  await assert.rejects(h.service.prepareDocument(work,source,{onProgress:p=>{if(p.stage==='ready'&&p.completed===1)h.state.allowed=false;}}),/revoked/);
  assert.deepEqual(h.state.ocr,[1]);assert.deepEqual([...h.data.values()].map((v:any)=>v.page),[1]);
 }finally{h.service.dispose();}
});
test('whole mode uses the same existing OCR as selected pages without reparsing page images',async()=>{
 const h=fixture();h.state.pageCount=10;
 for(let page=1;page<=10;page++){const text='已识别的第 '+page+' 页原句。';h.ocrData.set(page,{schema:1,renderer:1,sha256:h.sha,page,provider:'tesseract',model:'test',text,textDigest:hash(text),imageSHA256:'c'.repeat(64)});}
 h.state.parseFails=true;
 try{
  const selected=await h.service.capture(work,source,{fromPage:1,toPage:10});
  const whole=await h.service.prepareDocument(work,source);
  assert.deepEqual(whole.pages.map(p=>p.text),selected.pages.map(p=>p.text));
  assert.equal(h.state.pageReads,0);assert.equal(h.state.ocr.length,0);
 }finally{h.service.dispose();}
});
test('cached whole preparation does not walk Work and attachment metadata once per page',async()=>{
 const h=fixture();try{
  await h.service.prepareDocument(work,source);h.state.bindingChecks=0;h.state.pageReads=0;
  const whole=await h.service.prepareDocument(work,source);
  assert.equal(whole.pages.length,451);assert.equal(h.state.bindingChecks,2);assert.equal(h.state.pageReads,0);
 }finally{h.service.dispose();}
});
test('cached pages cannot grant a completed document after Work authority is revoked during reuse',async()=>{
 const h=fixture();h.state.pageCount=10;try{
  await h.service.prepareDocument(work,source);
  await assert.rejects(h.service.prepareDocument(work,source,{onProgress:p=>{if(p.completed===5)h.state.allowed=false;}}),/revoked/);
  assert.equal(h.state.ocr.length,10);
 }finally{h.service.dispose();}
});
test('whole preparation passes the 20-page and 60000-character boundaries using one verified source load',async()=>{
 const h=fixture();try{const r=await h.service.prepareDocument(work,source,{});
  assert.equal(r.pages.length,451);assert.ok(r.characters>60000);assert.equal(r.pages.at(-1)!.page,451);assert.match(r.pages.at(-1)!.text,/451/);
  assert.equal(h.state.downloads,1);assert.equal(h.state.opened,1);assert.equal(h.state.ocr.length,451);
  await h.service.prepareDocument(work,source,{});assert.equal(h.state.ocr.length,451);
 }finally{h.service.dispose();}
});
test('whole preparation survives cancellation and resumes from completed page records',async()=>{
 const h=fixture(),controller=new AbortController();try{
  await assert.rejects(h.service.prepareDocument(work,source,{signal:controller.signal,onProgress:p=>{if(p.completed===23)controller.abort();}}));
  assert.equal(h.state.ocr.length,23);
  const r=await h.service.prepareDocument(work,source,{});assert.equal(r.pages.length,451);assert.equal(h.state.ocr.length,451);
 }finally{h.service.dispose();}
});
test('a failed page is not marked complete, retry retains earlier OCR and revoked Work cannot continue',async()=>{
 const h=fixture();try{
  h.state.fail=22;await assert.rejects(h.service.prepareDocument(work,source,{}),/22.*synthetic/);
  h.state.allowed=false;await assert.rejects(h.service.prepareDocument(work,source,{}),/revoked/);assert.equal(h.state.ocr.length,22);
  h.state.allowed=true;h.state.fail=0;await h.service.prepareDocument(work,source,{});assert.equal(h.state.ocr.length,452);
 }finally{h.service.dispose();}
});
test('a page image with only a watermark triggers local OCR instead of counting its footer as complete text',async()=>{
 const h=fixture();try{h.state.watermark=true;const r=await h.service.prepareDocument(work,source,{});
  assert.equal(h.state.ocr.length,451);assert.match(r.pages[225].text,/226 页正文/);assert.doesNotMatch(r.pages[225].text,/水印/);
 }finally{h.service.dispose();}
});

test('whole preparation overlaps the next page with native OCR without unbounded raster work',async()=>{
 const h=fixture();h.state.pageCount=8;let release!:()=>void;
 h.state.ocrWait=new Promise<void>(r=>release=r);
 const operation=h.service.prepareDocument(work,source);
 try{
  await Promise.race([h.ocrStarted,operation]);
  for(let i=0;i<30;i++)await new Promise<void>(r=>setImmediate(r));
  assert.ok(h.state.pageReads>=2,'next page must be prepared while page 1 OCR is waiting');
  assert.ok(h.state.pageReads<=2,'bounded pipeline retains at most the current and next page');
  assert.deepEqual(h.state.ocr,[1],'native OCR itself remains serial to avoid engine contention');
  release();const result=await operation;
  assert.deepEqual(result.pages.map(p=>p.page),[1,2,3,4,5,6,7,8]);
 }finally{release();await operation.catch(()=>{});h.service.dispose();}
});

test('a prefetched failure is consumed in page order and cannot publish later pages',async()=>{
 const h=fixture();h.state.pageCount=8;h.state.parseFailPage=2;let release!:()=>void;
 h.state.ocrWait=new Promise<void>(r=>release=r);
 const operation=h.service.prepareDocument(work,source);
 const rejected=assert.rejects(operation,/第 2 页.*synthetic raster/);
 try{
  await Promise.race([h.ocrStarted,operation]);
  for(let i=0;i<30;i++)await new Promise<void>(r=>setImmediate(r));
  assert.deepEqual(h.state.ocr,[1]);assert.equal(h.data.size,0);
  release();await rejected;
  assert.deepEqual([...h.data.values()].map((v:any)=>v.page),[1]);
  h.state.parseFailPage=0;const result=await h.service.prepareDocument(work,source);
  assert.equal(result.pages.length,8);assert.deepEqual(h.state.ocr,[1,2,3,4,5,6,7,8]);
 }finally{release();await operation.catch(()=>{});h.service.dispose();}
});

test('stopping a native OCR wait cannot save either the current or the prefetched document page',async()=>{
 const h=fixture(),controller=new AbortController();h.state.pageCount=8;let release!:()=>void;
 h.state.ocrWait=new Promise<void>(r=>release=r);
 const operation=h.service.prepareDocument(work,source,{signal:controller.signal});
 const rejected=assert.rejects(operation,/取消|关闭/);
 try{
  await Promise.race([h.ocrStarted,operation]);
  for(let i=0;i<30;i++)await new Promise<void>(r=>setImmediate(r));
  assert.equal(h.state.pageReads,2);controller.abort();await rejected;release();
  for(let i=0;i<30;i++)await new Promise<void>(r=>setImmediate(r));
  assert.equal(h.data.size,0);assert.deepEqual(h.state.ocr,[1]);
 }finally{release();await operation.catch(()=>{});h.service.dispose();}
});

test('restoring a whole document reads a bounded batch of checkpoints and retains physical page order',async()=>{
 const h=fixture();h.state.pageCount=25;let release!:()=>void;
 try{
  const prepared=await h.service.prepareDocument(work,source);h.state.cacheMax=0;
  h.state.cacheWait=new Promise<void>(r=>release=r);
  const restoring=h.service.readPreparedDocument(work,source);
  try{
   // Source verification can still be awaiting I/O after any fixed number of event-loop turns.
   await Promise.race([h.cacheReadStarted,restoring]);
   assert.equal(h.state.cacheActive,8);release();
   assert.deepEqual(await restoring,prepared);assert.equal(h.state.cacheMax,8);
  }finally{release();await restoring.catch(()=>{});}
 }finally{h.service.dispose();}
});

test('restarting preparation pipelines eight small checkpoint reads, no extra raster or OCR',async()=>{
 const h=fixture();h.state.pageCount=21;
 let release!:()=>void;
 try{
  const first=await h.service.prepareDocument(work,source);h.state.cacheMax=0;h.state.pageReads=0;
  h.state.cacheWait=new Promise<void>(r=>release=r);
  const second=h.service.prepareDocument(work,source);
  try{
   await Promise.race([h.cacheReadStarted,second]);
   assert.equal(h.state.cacheActive,8);release();
   assert.deepEqual(await second,first);
   assert.equal(h.state.cacheMax,8);assert.equal(h.state.pageReads,0);assert.equal(h.state.ocr.length,21);
  }finally{release();await second.catch(()=>{});}
 }finally{h.service.dispose();}
});
