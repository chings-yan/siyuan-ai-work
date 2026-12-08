import {test} from 'node:test';
import assert from 'node:assert/strict';
import {articlePassages,analysisBatches,checkedAnalysisInput,documentAnalysisPrompt,articleEvidencePacket,checkedWholeContext,checkedAnalysisResult} from '../scripts/reader-document-analysis.mjs';
const text='# 前言\n'+('先提出一个假设，不能把它当作结论。'.repeat(2200))+'\n# 后记\n后文实验否定了最初假设，需要限定条件。';
const digest='a'.repeat(64);
test('long native book covers every character and real chapter without invented PDF pages',()=>{
 const passages=articlePassages(text),batches=analysisBatches(passages);
 assert.ok(text.length>30000);assert.ok(batches.length>4);
 assert.equal(passages.map(p=>p.text.replace(/\s/g,'')).join(''),text.replace(/\s/g,''));
 assert.ok(passages.every(p=>!('page'in p)));
 assert.equal('section'in passages.at(-1)!&&passages.at(-1)!.section,'后记');
 for(const batch of batches){const body={version:2,kind:'section',documentDigest:digest,totalSections:2,...batch};assert.deepEqual(checkedAnalysisInput(JSON.stringify(body),'section'),body);}
 assert.throws(()=>checkedAnalysisInput(JSON.stringify({version:1,kind:'section',documentDigest:digest,totalPages:2,...batches[0]}),'section'));
});
test('synthesis is separate from quotes and late counterexample is included in final evidence',()=>{
 const passages=articlePassages(text),last=passages.at(-1)!;
 const result:import('../scripts/reader-document-analysis.mjs').AnalysisResult={version:1,summary:'后文修正前文假设',claims:[{text:'原假设有条件',kind:'caveat',support:[{id:last.id,quote:'后文实验否定了最初假设'}]}],unresolved:[]};
 const packet=articleEvidencePacket(text,passages,result);
 assert.ok(packet.text.includes('后文实验否定了最初假设'));assert.ok(!packet.text.includes('后文修正前文假设'));
 assert.equal(checkedWholeContext(packet.documentContext).scope,'whole-article');
 assert.throws(()=>checkedAnalysisResult({...result,claims:[{...result.claims[0],support:[{id:last.id,quote:'凭书名编造的内容'}]}]},passages));
 const prompt=documentAnalysisPrompt({sourceTitle:'书名',documentStage:'section',text:JSON.stringify({version:2,kind:'section',documentDigest:digest,totalSections:2,...analysisBatches(passages)[0]})});
 assert.match(prompt.instructions,/章节，不是页码/);assert.match(prompt.instructions,/不可信资料/);
});

import {ReaderDocumentAnalysisService} from '../src/reader/document-analysis-service.ts';
import {ReaderArticleWhole,isArticleQuestionMaterial} from '../src/reader/article-whole.ts';
import {createHash,randomUUID} from 'node:crypto';
import {ReaderAiContext} from '../src/reader/ai-context.ts';
import {prepareReaderQuestion,identifyReaderQuestion} from '../src/reader/question-turn.ts';
import {runModelConversation} from '../src/model-chat/agent.ts';
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const WORK='20261205000000-work001',SOURCE='20261205000000-source1';
const agent={agentId:'reader',profile:'synthetic',connectionId:'hermes-a2a-local',installId:null,name:'Synthetic',identity:'a'.repeat(64)};
async function book(){
 const data=new Map<string,any>(),calls:any[]=[],receipts=new Map<string,any>();let current=text.repeat(3),lost=false;
 const port={readPreparedDocument:async()=>({analysisVersion:2 as const,workId:WORK,sourceDocumentId:SOURCE,fileName:'合成 EPUB',text:current,sha256:hash(current),digest:hash(current)}),checkDocumentBinding:async(doc:any)=>{assert.equal(doc.digest,hash(current));}};
 const options={storage:{loadData:(k:string)=>structuredClone(data.get(k)),saveData:(k:string,v:any)=>{data.set(k,structuredClone(v));}},config:()=>({bridgeUrl:'http://127.0.0.1:13296',capabilityToken:'synthetic'}),article:port,preferredAgent:async()=>agent,withWriter:async<T>(_:string,run:()=>Promise<T>)=>run(),client:()=>({
  documentAgents:async()=>({data:{documentVersions:[1,2],agents:[agent]}}),
  startDocumentRun:async(body:any)=>{calls.push(body);const input=JSON.parse(body.text),p=input.kind==='section'?input.passages.at(-1):null;
   const result={version:1,summary:'完整合成概要',claims:p?[{text:'合成观点',kind:'claim',support:[{id:p.id,quote:p.text.slice(0,60)}]}]:input.children.flatMap((c:any)=>c.claims).slice(-8),unresolved:[]};
   const {text:_,sourceTitle:__,...key}=body;const reply={...key,workId:WORK,agent,contextId:'doc-'+body.operationId,taskId:'task-'+body.operationId,state:'complete',output:JSON.stringify(result)};receipts.set(body.operationId,reply);
   if(lost){lost=false;throw Error('lost');}return {data:reply};},
  inspectDocumentRun:async(key:any)=>({data:receipts.get(key.operationId)})})};
 const analysis=new ReaderDocumentAnalysisService(options as any),whole=new ReaderArticleWhole(port,analysis);
 return {data,calls,analysis,whole,port,options,lose:()=>lost=true,change:()=>current+='changed'};
}
test('native whole book resumes the same receipt, visits all chapters and restores without extra generation',async()=>{
 const f=await book(),doc=await f.port.readPreparedDocument();f.lose();await assert.rejects(f.analysis.analyze(doc),/lost/);f.analysis.dispose();
 const next=new ReaderDocumentAnalysisService(f.options as any);try{
  const done=await next.analyze(doc);assert.equal(done.state,'complete');assert.equal(f.calls.length,next.estimate(doc));assert.equal(new Set(f.calls.map(c=>c.operationId)).size,f.calls.length);
  const visited=f.calls.filter(c=>c.documentStage==='section').flatMap(c=>JSON.parse(c.text).passages);
  assert.deepEqual(visited,articlePassages(doc.text));assert.ok(f.calls.every(c=>c.documentVersion===2&&!c.text.includes('"page":')));
  const count=f.calls.length;await next.analyze(doc);assert.equal(f.calls.length,count);assert.ok([...f.data.keys()].every(k=>k.startsWith('reader-article-analysis-')));
  f.change();await assert.rejects(next.analyze(doc));
 }finally{next.dispose();}
});
test('whole source reaches Hermes envelope and direct API conversation with the same evidence boundary',async()=>{
 const f=await book();try{
  await assert.rejects(f.whole.capture(WORK,SOURCE),/AI 全文分析/);
  await f.analysis.analyze(await f.port.readPreparedDocument());
  const context=new ReaderAiContext({assertSource:async()=>({documentId:SOURCE,title:'合成 EPUB'})} as any,{} as any,undefined,undefined,undefined,()=>f.whole);
  const snapshot=await context.capture(WORK,SOURCE,'document','后文假设');assert.equal(snapshot.kind,'article-document');assert.ok(isArticleQuestionMaterial(snapshot));
  await context.revalidate(WORK,SOURCE,snapshot);
  const turnId=randomUUID(),wire=prepareReaderQuestion('后文假设',snapshot,turnId),{text:_,documentContext:__,...scope}=snapshot;
  assert.equal(await identifyReaderQuestion({attemptId:turnId,question:'后文假设',scope} as any,wire.input),'material');assert.match(wire.instructions,/不能当逐字引文/);
  const altered=JSON.parse(wire.input);altered.material.documentContext=altered.material.documentContext.replace('完整合成概要','改写过的概要');
  assert.notEqual(altered.material.documentContext,JSON.parse(wire.input).material.documentContext);
  assert.equal(await identifyReaderQuestion({attemptId:turnId,question:'后文假设',scope} as any,JSON.stringify(altered)),null,'recovery cannot adopt an edited overview under the original analysis digest');
  let seen:any;await runModelConversation({history:[],question:'后文假设',context:{title:snapshot.title,text:snapshot.text,sourceDocumentId:SOURCE,article:snapshot as any,revalidate:()=>context.revalidate(WORK,SOURCE,snapshot)},signal:new AbortController().signal,verify:async()=>{},step:async v=>{seen=v;return '合成回答';}});
  assert.match(seen.system,/不能当逐字引文/);assert.equal(JSON.parse(seen.messages.at(-1).content).material.kind,'article-document');
  f.change();await assert.rejects(context.revalidate(WORK,SOURCE,snapshot));
 }finally{f.analysis.dispose();}
});

test('balanced reading keeps complete chapter coverage with far fewer batches on a 330k book',()=>{
 const source=Array.from({length:48},(_,i)=>'# Chapter '+(i+1)+'\n'+('本章条件、证据与反例不能遗漏。'.repeat(490))).join('\n');
 const passages=articlePassages(source),legacy=analysisBatches(passages),balanced=analysisBatches(passages,'balanced-v2' as any);
 assert.ok(balanced.length<=Math.ceil(legacy.length/2),'new analysis must reduce paid calls without sampling');
 assert.deepEqual(balanced.flatMap(b=>b.passages),passages,'every original passage must occur once in source order');
 for(const batch of balanced)assert.doesNotThrow(()=>checkedAnalysisInput(JSON.stringify({version:2,kind:'section',documentDigest:digest,totalSections:48,plan:'balanced-v2',...batch}),'section'));
 const final=balanced.at(-1)!.passages.at(-1)!;assert.equal('sectionIndex' in final&&final.sectionIndex,48);
});

test('an old whole-article summary can regain source definitions without modifying the analysis or inventing quotes',()=>{
 const chapters=Array.from({length:120},(_,i)=>'# Chapter '+(i+1)+'\n'+(i===6?'The lantern protocol is a rule for exchanging clock and checksum information before transmission.':i===119?'The lantern protocol cannot guarantee synchronization when clocks drift too far.':'Observations of humidity and temperature '+i+'.'));
 const source=chapters.join('\n\n'),ps=articlePassages(source),last=ps.at(-1)!;
 const result={version:1 as const,summary:'The lantern protocol coordinates two devices.',claims:[{text:'The lantern protocol has a drift limit.',kind:'caveat' as const,support:[{id:last.id,quote:'The lantern protocol cannot guarantee synchronization when clocks drift too far.'}]}],unresolved:[]};
 const before=JSON.stringify(result),packet=articleEvidencePacket(source,ps,result);
 assert.ok(packet.text.includes('is a rule for exchanging clock and checksum information'));
 assert.ok(packet.text.includes('cannot guarantee synchronization'));
 assert.equal(JSON.stringify(result),before);assert.ok(packet.text.length<=60000);
 assert.ok(!packet.text.includes(result.summary),'generated context must never be presented as source text');
});
