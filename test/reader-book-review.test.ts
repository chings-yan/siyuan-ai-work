import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {ReviewService} from '../src/reader/review-service.ts';
import {articlePassages,articleEvidencePacket} from '../scripts/reader-document-analysis.mjs';
import {mapPassages} from '../scripts/reader-map-passages.mjs';
import {JSDOM} from 'jsdom';
import {ReaderReviewPanel} from '../src/reader/review-panel.ts';
import {parseReviewCards} from '../src/reader/review-cards.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const work='20261205000000-work001',sourceId='20261205000000-source1';
const workspace:ReaderWorkspace={schemaVersion:1,sourceDocumentId:sourceId,workspaceId:'20261205000000-reader1',containerId:'20261205000000-folder1',notesDocumentId:'20261205000000-notes01',outlineMapDocumentId:'20261205000000-map0001',defaultAgent:null,state:'ready',title:'Reading',sourceTitle:'Synthetic book'};
const agent={agentId:'reader',profile:'synthetic',connectionId:'hermes-a2a-local',installId:null,name:'Synthetic',identity:'a'.repeat(64)};
const text='# Chapter one\nA fair test keeps the containers identical.\n\n# Final chapter\nThe result applies only to the measured sample.';
const passages=articlePassages(text),analysis={version:1 as const,summary:'A separate synthetic overview.',claims:[{text:'The sample limits the conclusion.',kind:'caveat' as const,support:[{id:passages.at(-1)!.id,quote:'The result applies only to the measured sample.'}]}],unresolved:[]};
const packet=articleEvidencePacket(text,passages,analysis),notes='I wonder how to apply this finding to another sample.';
const original=mapPassages(packet.text).find(p=>p.text.includes('The result applies only'))!;
const baseCard={format:'choice',kind:'explain',question:'Which sample does this result cover?',choices:['Only the measured sample','All future samples','Every possible sample'],correctIndex:0,answer:'It only covers the measured sample.',takeaway:'Check the sample before applying the result.',passage:original.id,quote:'The result applies only to the measured sample.'};
test('whole-review evidence cannot cite generated section or page labels as original content',()=>{
 const text='### PDF 第 12 页\nThe result applies only to the measured sample.';
 assert.throws(()=>parseReviewCards(JSON.stringify({version:6,cards:[{...baseCard,passage:'P1',quote:'PDF 第 12 页'}]}),text,6),/标记不能充当引文/);
 assert.equal(parseReviewCards(JSON.stringify({version:6,cards:[{...baseCard,passage:'P1'}]}),text,6).length,1);
});
function fixture(){
 const files=new Map<string,any>(),submits:any[]=[],captures:any[]=[];let pending=false;
 const reply=(input:any)=>{const {sourceTitle:_,text:__,notesText:___,documentContext:____,...b}=input;return ({data:{...b,workId:work,state:pending?'pending':'complete',agent,contextId:'review-'+b.operationId,taskId:'task-'+b.operationId,generatedAt:'2026-12-05T00:00:00Z',output:JSON.stringify({version:b.reviewVersion,cards:[{...baseCard,...(b.reviewVersion===7?{support:{passage:'N1',quote:notes}}:{})}]})}});};
 const service=new ReviewService({storage:{loadData:k=>structuredClone(files.get(k)),saveData:(k,v)=>{files.set(k,structuredClone(v));}},config:()=>({bridgeUrl:'http://127.0.0.1:13296',capabilityToken:'synthetic'}),checkWork:async w=>{assert.equal(w,work);},workspace:async()=>workspace,context:{revalidate:async()=>{},capture:async()=>({kind:'document',documentId:sourceId,title:workspace.sourceTitle,text,digest:hash(text)})},captureMaterial:async(w,s,pdf,query)=>{assert.equal(w,work);assert.equal(s,sourceId);captures.push({pdf,query});return {title:workspace.sourceTitle,...packet};},captureNotes:async()=>notes,withWriter:async(_,run)=>run(),client:()=>({mapAgents:async()=>({data:{agents:[agent],reviewVersions:[1,2,3,4,5,6,7]}}),startReviewRun:async b=>{submits.push(b);return reply(b);},inspectReviewRun:async b=>reply(b)})});
 return {service,files,submits,captures,pending:(v:boolean)=>pending=v};
}
test('whole reviews bind overview separately, validate literal quotes and keep PDF and article decks independent',async()=>{
 const f=fixture();try{const [choice]=await f.service.agents(work);const article=await f.service.generate(work,workspace,choice);assert.equal(article.state,'ready');assert.equal(article.reviewVersion,6);
  assert.equal(f.submits[0].sourceDigest,hash(JSON.stringify([packet.text,packet.documentContext])));
  const pdf=f.service.forMaterial(true),reading=await pdf.forReading!(work,workspace),mixed=await reading.service.generate(work,workspace,(await reading.service.agents(work))[0]);
  assert.equal(mixed.state,'ready');assert.equal(mixed.reviewVersion,7);assert.equal(mixed.notesDocumentId,workspace.notesDocumentId);assert.equal(f.submits[1].notesText,notes);
  assert.ok(f.captures.some(c=>c.pdf&&c.query===notes));assert.equal((await f.service.read(work,sourceId))?.operationId,article.operationId);
  assert.ok(f.files.has('reader-work-pdf-note-review-v1-'+work+'-'+sourceId));assert.ok(f.files.has('reader-work-review-v1-'+work+'-'+sourceId));
  assert.ok(!JSON.stringify([...f.files]).includes(packet.documentContext));
 }finally{f.service.dispose();}
});
test('view existing cards never auto-generates even if a reading model is ready',async()=>{
 const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;let generations=0;
 const panel=new ReaderReviewPanel({host,workId:work,workspace,service:{read:async()=>null,agents:async()=>[agent],preferredAgent:async()=>agent,generate:async()=>{generations++;throw Error('unexpected generation');},inspect:async()=>{throw Error();},rate:async()=>{throw Error();}},autoGenerate:false,consentedModel:agent,beforeCapture:async()=>{},isCurrent:()=>true,onClose:()=>{}});
 try{for(let i=0;i<4;i++)await new Promise(r=>setImmediate(r));assert.equal(generations,0);assert.match(host.textContent!,/生成|开始/);assert.ok(host.querySelector('[role="dialog"]'));}finally{panel.dispose();dom.window.close();}
});
