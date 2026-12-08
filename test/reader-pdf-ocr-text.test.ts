import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReaderPdfTextService} from '../src/reader/pdf-text.ts';
import type {ReaderPdfOcrRecord} from '../src/reader/pdf-ocr.ts';
const sha=(s:string)=>createHash('sha256').update(s).digest('hex'),work='20261204000000-work001',source='20261204000000-source1';
function fixture(){
 const body='%PDF-1.7\nsynthetic data',stored={attachment:{sourceDocumentId:source,attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/a.pdf',fileName:'a.pdf'},sha256:sha(body),bytes:body.length};
 const records=new Map<number,ReaderPdfOcrRecord>();const state={allowed:true,rendered:[] as number[],recognized:[] as number[],plain:'',reads:0,replaceOnRead:0,body,gate:undefined as undefined|Promise<void>,entered:()=>{},destroyed:0};
 const ocr={status:async()=>({available:true,message:'本地 OCR'}),read:async(k:any)=>records.get(k.page)??null,recognize:async(k:any)=>{
  state.recognized.push(k.page);state.entered();if(state.gate)await state.gate;
  const text='第 '+k.page+' 页的识别正文';const r:ReaderPdfOcrRecord={schema:1,renderer:1,...k,provider:'paddleocr',model:'tiny',text,textDigest:sha(text),imageSHA256:'c'.repeat(64)};records.set(k.page,r);return r;
 }};
 const service=new ReaderPdfTextService({library:{readPdfForAi:async()=>{if(++state.reads===state.replaceOnRead){state.body=body+" replacement";stored.sha256=sha(state.body);stored.bytes=state.body.length;}return stored;}},verifySource:async()=>{if(!state.allowed)throw Error('Work revoked');},
  request:async()=>new Response(state.body),ocr,renderPage:async(page:any)=>{state.rendered.push(page.number);return new Blob(['png']);},
  loadPdfJs:async()=>({GlobalWorkerOptions:{workerSrc:''},getDocument:()=>({promise:Promise.resolve({numPages:451,getPermissions:async()=>null,getPage:async(number:number)=>({number,getTextContent:async()=>({items:state.plain?[{str:state.plain}]:[]})})}),destroy:async()=>{state.destroyed++;}})})});
 return {service,state,records,stored};
}
test('explicit OCR makes distant scanned physical pages reusable by normal capture and revalidation without rerunning OCR',async()=>{
 const h=fixture();try{
  await assert.rejects(h.service.capture(work,source,{fromPage:450,toPage:451}),/OCR|可提取/);assert.deepEqual(h.state.recognized,[]);
  const progress:unknown[]=[];const s=await h.service.recognize(work,source,{fromPage:450,toPage:451,onProgress:p=>progress.push(p)});
  assert.deepEqual(s.ocrPages,[450,451]);assert.equal(s.pages[0].page,450);assert.equal(s.text.slice(s.pages[1].start,s.pages[1].end),'第 451 页的识别正文');
  assert.deepEqual(h.state.rendered,[450,451]);await h.service.revalidate(s);assert.deepEqual(h.state.recognized,[450,451]);
  await h.service.recognize(work,source,{fromPage:450,toPage:451});assert.deepEqual(h.state.rendered,[450,451]);assert.ok(progress.length>=2);
 }finally{h.service.dispose();}
});
test('OCR refuses whole-book batch without clipping and cannot read revoked Work or changed raw file identity',async()=>{
 const h=fixture();try{
  await assert.rejects(h.service.recognize(work,source,{fromPage:1,toPage:451}),/20/);assert.equal(h.state.rendered.length,0);
  h.state.allowed=false;await assert.rejects(h.service.recognize(work,source,{fromPage:1,toPage:1}),/revoked/);assert.equal(h.state.recognized.length,0);
  h.state.allowed=true;h.stored.sha256='b'.repeat(64);await assert.rejects(h.service.recognize(work,source,{fromPage:1,toPage:1}),/摘要|SHA/);
 }finally{h.service.dispose();}
});
test('cancelling OCR never returns partial material and a completed page can be reused on retry',async()=>{
 const h=fixture();try{
  const c=new AbortController();await assert.rejects(h.service.recognize(work,source,{fromPage:1,toPage:2,signal:c.signal,onProgress:p=>{if(p.completed===1)c.abort();}}),/取消|停止/);
  assert.equal(h.records.has(1),true);assert.equal(h.records.has(2),false);
  const s=await h.service.recognize(work,source,{fromPage:1,toPage:2});assert.equal(s.pages.length,2);assert.deepEqual(h.state.recognized,[1,2]);
 }finally{h.service.dispose();}
});
test('OCR can replace a nonempty but unusable watermark layer only through explicit recognition',async()=>{
 const h=fixture();try{h.state.plain='watermark';const before=await h.service.capture(work,source,{fromPage:1,toPage:1});assert.equal(before.pages[0].text,'watermark');
  const after=await h.service.recognize(work,source,{fromPage:1,toPage:1});assert.equal(after.pages[0].text,'第 1 页的识别正文');
  await assert.rejects(h.service.revalidate(before),/变化/);
 }finally{h.service.dispose();}
});
test('an empty OCR record does not hide valid embedded PDF text',async()=>{
 const h=fixture();try{h.state.plain='Valid embedded source';h.records.set(1,{schema:1,renderer:1,sha256:h.stored.sha256,page:1,provider:'paddleocr',model:'tiny',text:'',textDigest:sha(''),imageSHA256:'b'.repeat(64)});
  const s=await h.service.capture(work,source,{fromPage:1,toPage:1});assert.equal(s.pages[0].text,'Valid embedded source');assert.deepEqual(s.ocrPages??[],[]);await h.service.revalidate(s);
 }finally{h.service.dispose();}
});

test('attachment replacement between OCR and final capture cannot resolve as the recognized source',async()=>{
 const h=fixture();try{h.state.plain='Replacement text';h.state.replaceOnRead=4;
  await assert.rejects(h.service.recognize(work,source,{fromPage:1,toPage:1}),/变化/);
 }finally{h.service.dispose();}
});
