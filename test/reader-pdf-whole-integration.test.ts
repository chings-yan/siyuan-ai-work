import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {JSDOM} from 'jsdom';
import {ReaderPdfRangePanel} from '../src/reader/pdf-range.ts';
import {ReaderPdfWhole} from '../src/reader/pdf-whole.ts';
import {ReaderPdfWholePanel} from '../src/reader/pdf-whole-panel.ts';
import {assembleDocument} from '../src/reader/pdf-document.ts';
import {documentPassages} from '../scripts/reader-document-analysis.mjs';
import {ReaderAiContext,readerQuestionMaterial,readerPdfModelContext} from '../src/reader/ai-context.ts';
import {prepareReaderQuestion,readerPdfEvidenceFromQuestion} from '../src/reader/question-turn.ts';
import {readQualityTree} from '../src/reader/map-quality.ts';
import {mapPassages} from '../scripts/reader-map-passages.mjs';
import {WORK,SOURCE,CAP,setup} from './helpers/reader-a2a-fixture.ts';
import {HermesBridgeClient} from '../src/bridge.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
test('whole PDF exposes local OCR selection without changing it until Apply is pressed',async()=>{
 const dom=new JSDOM('<main></main>'),element=dom.window.document.querySelector('main')!;
 const writes:string[]=[];let provider='tesseract';
 const status=()=>Promise.resolve({available:true,provider,localProviders:['tesseract','paddleocr'],fingerprint:'a'.repeat(64),message:'local'});
 const service={pdf:{localOcr:{status,selectProvider:async(value:string)=>{writes.push(value);provider=value;return status();}}},restore:async()=>null};
 const panel=new ReaderPdfWholePanel({element,service:service as any,workId:WORK,sourceId:SOURCE,current:()=>true,changed:()=>{}});
 try{
  await panel.activate();await new Promise<void>(r=>setImmediate(r));
  const select=element.querySelector<HTMLSelectElement>('[data-ocr-engine]');assert.ok(select);
  assert.equal(select.value,'tesseract');assert.deepEqual(writes,[]);
  select.value='paddleocr';select.dispatchEvent(new dom.window.Event('change'));
  assert.deepEqual(writes,[]);
  (element.querySelector('[data-ocr-apply]') as HTMLButtonElement).click();await new Promise<void>(r=>setImmediate(r));
  assert.deepEqual(writes,['paddleocr']);assert.match(element.querySelector('[data-ocr-summary]')!.textContent!,/PaddleOCR/);
  assert.match(element.querySelector('[data-ocr-description]')!.textContent!,/思源.*OCR/);
 }finally{panel.dispose();dom.window.close();}
});
test('preparation cannot start while an explicit host OCR preference write is pending',async()=>{
 const dom=new JSDOM('<main></main>'),element=dom.window.document.querySelector('main')!;
 let release!:()=>void;const saving=new Promise<void>(r=>release=r);
 const status={available:true,provider:'tesseract',localProviders:['tesseract','paddleocr'],fingerprint:'a'.repeat(64),message:'local'};
 const service={pdf:{localOcr:{status:async()=>status,selectProvider:async()=>{await saving;return {...status,provider:'paddleocr'};}}},restore:async()=>null};
 const panel=new ReaderPdfWholePanel({element,service:service as any,workId:WORK,sourceId:SOURCE,current:()=>true,changed:()=>{}});
 try{
  await panel.activate();await new Promise<void>(r=>setImmediate(r));
  const select=element.querySelector<HTMLSelectElement>('[data-ocr-engine]')!;select.value='paddleocr';select.dispatchEvent(new dom.window.Event('change'));
  (element.querySelector('[data-ocr-apply]') as HTMLButtonElement).click();await new Promise<void>(r=>setImmediate(r));
  assert.equal((element.querySelector('[data-whole-prepare]') as HTMLButtonElement).disabled,true);
  release();await new Promise<void>(r=>setImmediate(r));
  assert.equal((element.querySelector('[data-whole-prepare]') as HTMLButtonElement).disabled,false);
 }finally{release();panel.dispose();dom.window.close();}
});
async function fixture(){
 const pages=Array.from({length:451},(_,i)=>{const text=i===225?'独角兽条件是低温。限定结论需要考虑最后一章。':'第 '+(i+1)+' 页：样本证据要求保留前提。';return {page:i+1,text,textDigest:hash(text),method:'text' as const};});
 const doc=await assembleDocument({workId:WORK,sourceDocumentId:SOURCE,attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'合成全文.pdf',primary:true,sha256:'a'.repeat(64),bytes:100,pageCount:451},pages);
 const passages=documentPassages(pages),last=passages.at(-1)!;
 const job={result:{version:1,summary:'全书围绕证据与前提展开，最后一章限定结论。',claims:[{text:'结论有前提。',kind:'caveat',support:[{id:last.id,quote:last.text}]}],unresolved:[]}};
 const state={changed:false};
 const pdf={readPreparedDocument:async()=>state.changed?{...doc,sha256:'b'.repeat(64)}:doc};
 const whole=new ReaderPdfWhole(pdf as any,{subscribe:()=>()=>{},activity:()=>undefined,current:async()=>job,estimate:()=>5,describe:async()=>({total:5,sections:5,concurrency:1,legacy:false})} as any);
 return {doc,whole,state};
}
test('whole QA adds a question-relevant middle page to global context and revalidates original identity',async()=>{
 const f=await fixture(),ready=(await f.whole.ready(f.doc))!;
 const context=new ReaderAiContext({assertSource:async()=>({documentId:SOURCE,title:'合成资料'})} as any,{} as any,undefined,undefined,()=>f.whole);
 const snapshot=await context.capture(WORK,SOURCE,ready.questionScope,'独角兽条件是什么？');
 assert.equal(snapshot.kind,'pdf-document');assert.match(snapshot.text,/独角兽条件/);assert.match(snapshot.documentContext!,/全书/);
 assert.equal(snapshot.pages?.length,451);await context.revalidate(WORK,SOURCE,snapshot);
 const material=readerQuestionMaterial(snapshot)!;assert.doesNotMatch(JSON.stringify(material),/assets\//);
 const wire=prepareReaderQuestion('独角兽条件是什么？',snapshot,randomUUID());assert.equal((await readerPdfEvidenceFromQuestion(wire.input))?.kind,'pdf-document');
 const model=readerPdfModelContext(snapshot,()=>context.revalidate(WORK,SOURCE,snapshot));assert.equal(model.pdf?.kind,'pdf-document');
 f.state.changed=true;await assert.rejects(model.revalidate!(),/变化/);
});
test('whole map packet preserves physical-page references and rejects quotes taken only from synthesis',async()=>{
 const f=await fixture(),ready=(await f.whole.ready(f.doc))!,source=await f.whole.captureMap(WORK,SOURCE,ready.scope);
 const p=mapPassages(source.text,source.pdfPages).at(-1)!;
 const output={version:2,title:'全文条件',root:{text:'结论需要前提。',role:'caveat',passage:p.id,quote:p.text,children:[]}};
 const tree=readQualityTree(JSON.stringify(output),SOURCE,source.digest,source.text,'',{scope:ready.scope,pdfPages:source.pdfPages!});
 assert.equal(tree.tree.sourceRefs[0].kind,'pdf-page');assert.equal((tree.tree.sourceRefs[0] as any).page,451);
 output.root.quote='全书围绕证据与前提展开，最后一章限定结论。';
 assert.throws(()=>readQualityTree(JSON.stringify(output),SOURCE,source.digest,source.text,'',{scope:ready.scope,pdfPages:source.pdfPages!}));
});
test('new Bridge authenticates whole-map synthesis, exact PDF scope and restart recovery',async t=>{
 const f=await fixture(),ready=(await f.whole.ready(f.doc))!,source=await f.whole.captureMap(WORK,SOURCE,ready.scope);
 const bridge=await setup(t,'synthetic-output'),client=new HermesBridgeClient({bridgeUrl:bridge.call.base,capabilityToken:CAP,documentRootId:WORK});
 const catalog=await client.documentAgents() as any;assert.ok(catalog.data.mapSourceKinds.includes('pdf-document'));
 const a=catalog.data.agents[0],ids={operationId:randomUUID(),sourceId:SOURCE,sourceDigest:source.digest,agentId:a.agentId,agentIdentity:a.identity,qualityVersion:2,focusDigest:hash(''),sourceKind:'pdf-document',scopeDigest:hash(JSON.stringify([SOURCE,source.digest,ready.scope])),pdfPagesDigest:hash(JSON.stringify(source.pdfPages))};
 const body={...ids,sourceTitle:source.title,text:source.text,focus:'',pdfScope:ready.scope,pdfPages:source.pdfPages,documentContext:source.documentContext};
 assert.equal((await bridge.call('/reader/map-runs',{...body,documentContext:'forged'})).status,400);
 const result=await bridge.call('/reader/map-runs',body);assert.equal(result.status,200);
 const restarted=await bridge.bridge();assert.deepEqual((await restarted('/reader/map-runs/inspect',ids)).body,result.body);
 assert.equal(bridge.calls.filter(c=>c.rpc?.method==='SendMessage').length,1);
});
test('Reader defaults to whole PDF and restores both QA and map scopes; page selection is optional and isolated',async()=>{
 const f=await fixture(),dom=new JSDOM('<body><main></main>'),element=dom.window.document.querySelector('main')!;
 const panel=new ReaderPdfRangePanel({element,whole:f.whole,service:{inspect:async()=>f.doc,capture:async()=>{throw Error('selected only');}},workId:WORK,sourceId:SOURCE,savedPage:()=>1,isCurrent:()=>true,changed:()=>{}});
 try{
  await panel.start();for(let i=0;i<20&&!panel.scope();i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(panel.scope()?.kind,'pdf-document');assert.equal(panel.questionScope()?.kind,'pdf-document');
  assert.equal(element.querySelector('[data-pdf-mode="whole"]')?.getAttribute('aria-pressed'),'true');
  assert.ok(element.querySelector('[data-whole-status]')!.textContent!.length<200);
  (element.querySelector('[data-pdf-mode="pages"]') as HTMLElement).click();assert.equal(panel.questionScope(),null);
  (element.querySelector('[data-pdf-mode="whole"]') as HTMLElement).click();assert.equal(panel.scope()?.kind,'pdf-document');
 }finally{panel.dispose();dom.window.close();}
});
test('whole preparation exposes local OCR wait and elapsed time and stops updating when paused',async t=>{
 t.mock.timers.enable({apis:['setInterval','Date']});
 const f=await fixture(),dom=new JSDOM('<main></main>'),element=dom.window.document.querySelector('main')!;
 let finish!:(doc:typeof f.doc)=>void;const pending=new Promise<typeof f.doc>(resolve=>{finish=resolve;});
 const descriptor=Object.getOwnPropertyDescriptor(navigator,'locks');
 Object.defineProperty(navigator,'locks',{configurable:true,value:{request:async(_key:unknown,_o:unknown,run:any)=>run({})}});
 const service={...f.whole,pdf:{prepareDocument:async(_w:any,_s:any,o:any)=>{o.onProgress({stage:'ocr',page:11,completed:10,total:451,cached:false});return pending;}},ready:async()=>null,analysis:{subscribe:()=>()=>{},activity:()=>undefined,estimate:()=>4,describe:async()=>({total:4,sections:4,concurrency:1,legacy:false})}};
 const panel=new ReaderPdfWholePanel({element,service:service as any,workId:WORK,sourceId:SOURCE,current:()=>true,changed:()=>{}});
 try{
  (element.querySelector('[data-whole-prepare]') as HTMLElement).click();await new Promise(r=>setTimeout(r,0));
  t.mock.timers.tick(65000);const status=element.querySelector('[data-whole-status]')!;
  assert.match(status.textContent!,/本地 OCR/);assert.match(status.textContent!,/11/);assert.match(status.textContent!,/1:05/);
  (element.querySelector('[data-whole-stop]') as HTMLElement).click();const paused=status.textContent;
  t.mock.timers.tick(5000);finish(f.doc);await new Promise(r=>setTimeout(r,0));assert.equal(status.textContent,paused);
 }finally{panel.dispose();dom.window.close();if(descriptor)Object.defineProperty(navigator,'locks',descriptor);else delete (navigator as any).locks;}
});
