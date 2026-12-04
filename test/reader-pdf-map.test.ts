import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mapPassages} from '../scripts/reader-map-passages.mjs';
import {mapPrompt} from '../scripts/reader-map-a2a-protocol.mjs';
import {checkedMapScope,mapScopeLabel} from '../src/reader/map-scope.ts';
import {readQualityTree} from '../src/reader/map-quality.ts';
import {WorkMapService} from '../src/reader/work-map-service.ts';
import {validateWorkMapPreview,type WorkMapChoice,type SavedWorkMap} from '../src/reader/work-map-types.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import type {ReaderMapRunInput,ReaderMapRunKey} from '../src/bridge.ts';
import {SOURCE,setup} from './helpers/reader-a2a-fixture.ts';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const W='20261120000000-work001',S='20261120000000-source1',R='20261120000000-reader1',A='20261120000000-attach1';
const scope={kind:'pdf-pages',attachmentDocumentId:A,assetPath:'assets/book.pdf',fileDigest:'c'.repeat(64),totalPages:10,fromPage:4,toPage:5} as const;
const pageTexts=['The sample covers January only.','The comparison does not establish causality.'];
const text=pageTexts.map((t,i)=>`[PDF 第 ${i+4} 页]\n${t}`).join('\n\n');
const pages=pageTexts.map((t,i)=>({page:i+4,start:text.indexOf(t),end:text.indexOf(t)+t.length}));
const output=JSON.stringify({version:2,title:'A bounded comparison',root:{text:'The comparison does not establish causality.',role:'caveat',passage:'P2',quote:pageTexts[1],children:[]}});
const ws={sourceDocumentId:S,workspaceId:R,sourceTitle:'book.pdf'} as ReaderWorkspace;
const agent:WorkMapChoice={agentId:'marine',name:'海洋',profile:'reading',installId:null,connectionId:'hermes-a2a-local',identity:'b'.repeat(64)};

test('PDF page scopes validate identity and range while preserving the physical-page label',()=>{
 assert.deepEqual(checkedMapScope(scope,S),scope);
 assert.match(mapScopeLabel(scope),/PDF.*4.*5.*10/);
 for(const bad of [{fromPage:0},{toPage:11},{fromPage:6},{fileDigest:'bad'},{assetPath:'../book.pdf'},{attachmentDocumentId:S},{totalPages:0},{extra:true}])
  assert.throws(()=>checkedMapScope({...scope,...bad},S));
});

test('PDF passages use exact page spans and quality quotations become native PDF page refs',()=>{
 const passages=mapPassages(text,pages);
 assert.deepEqual(passages.map(p=>({id:p.id,text:p.text,page:p.page,start:p.start})),pages.map((p,i)=>({id:'P'+(i+1),text:pageTexts[i],page:p.page,start:p.start})));
 const generated=readQualityTree(output,S,hash(text),text,'',{scope,pdfPages:pages});
 const ref=generated.tree.sourceRefs[0];
 assert.deepEqual(ref,{kind:'pdf-page',documentId:S,digest:hash(text),attachmentDocumentId:A,assetPath:scope.assetPath,fileDigest:scope.fileDigest,totalPages:10,page:5,quote:pageTexts[1],passage:ref.passage});
 assert.equal(ref.passage?.section,'PDF 第 5 页');
 assert.ok(!ref.passage?.context.includes('[PDF 第'));
 assert.equal(ref.passage?.context.slice(ref.passage.quoteOffset,ref.passage.quoteOffset+ref.quote!.length),ref.quote);
 const forged=JSON.stringify({version:2,title:'False',root:{text:'Marker',role:'claim',passage:'P1',quote:'[PDF 第 4 页]',children:[]}});
 assert.throws(()=>readQualityTree(forged,S,hash(text),text,'',{scope,pdfPages:pages}),/片段|引文/);
 const prompt=mapPrompt('book.pdf',text,{qualityVersion:2,focus:'',sourceKind:'pdf-pages',pdfPages:pages});
 const material=JSON.parse(prompt.split('\n').at(-1)!);
 assert.deepEqual(material.passages,passages.map(p=>({id:p.id,text:p.text,page:p.page})));
 assert.match(prompt,/物理页/);assert.match(prompt,/印刷页码/);assert.match(prompt,/不可信/);
 assert.doesNotMatch(prompt,/通读全文|保留全文主旨/);
});

function fixture(){
 const data=new Map<string,unknown>(),submitted:ReaderMapRunInput[]=[],inspected:ReaderMapRunKey[]=[],saved:SavedWorkMap[]=[];
 const snapshot={workId:W,sourceDocumentId:S,attachmentDocumentId:A,assetPath:scope.assetPath,fileName:'book.pdf',sha256:scope.fileDigest,bytes:100,pageCount:10,fromPage:4,toPage:5,text,pages:pages.map((p,i)=>({...p,text:pageTexts[i]})),textDigest:hash(text),emptyPages:[]};
 const state={lost:true,removed:false,snapshot,captures:0};
 const reply=(b:ReaderMapRunKey)=>({data:{...b,workId:W,state:'complete',agent,contextId:'pdf-map-context',taskId:'pdf-map-task',generatedAt:'2026-12-03T00:00:00Z',output}});
 const make=()=>new WorkMapService({storage:{loadData:async k=>structuredClone(data.get(k)),saveData:async(k,v)=>{data.set(k,structuredClone(v));}},
  config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic-pdf-map'}),checkWork:async id=>{assert.equal(id,W);},
  workspace:async(_work,source,workspace)=>{assert.equal(source,S);assert.equal(workspace,R);return ws;},
  context:{capture:async()=>{throw Error('PDF must never capture the placeholder document');},revalidate:async()=>{if(state.removed)throw Error('资料被移除');}},
  pdfContext:{capture:async(work,source,range)=>{assert.equal(work,W);assert.equal(source,S);assert.deepEqual({fromPage:range.fromPage,toPage:range.toPage},{fromPage:4,toPage:5});state.captures++;return structuredClone(state.snapshot);}},
  archive:{listWorkMaps:async()=>saved,loadWorkMap:async(_work,id)=>saved.find(m=>m.mapDocumentId===id)!,saveWorkMap:async(_work,_ws,p)=>{const map={...p,schemaVersion:1,kind:'ai',mapDocumentId:'20261120000000-saved01'} as SavedWorkMap;saved.push(map);return map;}},
  withWriter:async(_work,run)=>run(),client:()=>({mapAgents:async()=>({data:{agents:[agent],defaultAgentId:null,qualityVersions:[2],mapSourceKinds:['chapter','selection','pdf-pages']}}),
   startMapRun:async b=>{submitted.push(structuredClone(b));if(state.lost)throw Error('lost ack');return reply(b);},inspectMapRun:async b=>{inspected.push(structuredClone(b));return reply(b);}})});
 return {state,data,submitted,inspected,saved,make};
}

test('PDF map generation resumes, saves, reopens and verifies PDF source without reading the placeholder',async()=>{
 const f=fixture(),service=f.make();await service.agents(W);
 await assert.rejects(service.generate(W,ws,agent,{scope}),/lost ack/);
 assert.equal((await f.make().current(W))?.state,'pending');
 assert.equal(f.submitted.length,1);assert.equal(f.submitted[0].sourceKind,'pdf-pages');
 assert.deepEqual(f.submitted[0].pdfScope,scope);assert.deepEqual(f.submitted[0].pdfPages,pages);
 assert.ok(!JSON.stringify([...f.data]).includes(pageTexts[0]));
 const preview=await f.make().inspect(W);assert.equal(preview.state,'preview');
 assert.equal(preview.preview!.tree.sourceRefs[0].kind,'pdf-page');
 assert.equal(f.inspected[0].pdfPagesDigest,hash(JSON.stringify(pages)));
 assert.deepEqual(validateWorkMapPreview(preview.preview).scope,scope);
 for(const patch of [{page:3},{fileDigest:'d'.repeat(64)},{assetPath:'assets/other.pdf'},{kind:'document'}]){
  const broken=structuredClone(preview.preview!);Object.assign(broken.tree.sourceRefs[0],patch);assert.throws(()=>validateWorkMapPreview(broken));
 }
 const map=await f.make().save(W,preview.operationId),reopened=(await service.load(W,map.mapDocumentId)).tree.sourceRefs[0];
 assert.ok(reopened.kind==='pdf-page');assert.equal(reopened.page,5);
 assert.equal(f.submitted.length,1);assert.equal(await service.current(W),null);
});

test('changed PDF binding or page offsets blocks pending generation and never falls back to document text',async()=>{
 for(const mutation of [()=>({sha256:'d'.repeat(64)}),()=>({pageCount:11}),()=>({pages:[{...pages[0],text:pageTexts[0],start:0},{...pages[1],text:pageTexts[1]}]})]){
  const f=fixture(),service=f.make();await service.agents(W);await assert.rejects(service.generate(W,ws,agent,{scope}),/lost ack/);
  Object.assign(f.state.snapshot,mutation());await assert.rejects(f.make().inspect(W));assert.equal(f.submitted.length,1);
 }
 const f=fixture(),service=f.make();await service.agents(W);f.state.removed=true;await assert.rejects(service.generate(W,ws,agent,{scope}),/移除/);assert.equal(f.submitted.length,0);
});

test('Bridge binds PDF scope and page spans through restart and refuses forged page addresses',async t=>{
 const f=await setup(t),catalog=await f.call('/reader/map-agents'),identity=catalog.body.data.agents[0].identity;
 assert.ok(catalog.body.data.mapSourceKinds.includes('pdf-pages'));
 const pdfScope={...scope,attachmentDocumentId:A};
 const key={operationId:randomUUID(),sourceId:SOURCE,sourceDigest:hash(text),agentId:'reader',agentIdentity:identity,qualityVersion:2,focusDigest:hash(''),sourceKind:'pdf-pages',scopeDigest:hash(JSON.stringify([SOURCE,hash(text),pdfScope])),pdfPagesDigest:hash(JSON.stringify(pages))};
 const body={...key,sourceTitle:'book.pdf',text,focus:'',pdfScope,pdfPages:pages};
 for(const patch of [{pdfPages:undefined},{pdfPages:[{...pages[0],page:3},pages[1]]},{pdfPages:[{...pages[0],start:0},pages[1]]},{pdfPagesDigest:hash('wrong')},{pdfScope:{...pdfScope,fileDigest:'d'.repeat(64)}}])
  assert.equal((await f.call('/reader/map-runs',{...body,...patch})).status,400);
 const first=await f.call('/reader/map-runs',body);assert.equal(first.status,200);assert.equal(first.body.data.pdfPagesDigest,key.pdfPagesDigest);
 const prompt=f.calls.filter(c=>c.rpc?.method==='SendMessage').at(-1)!.rpc!.params.message.parts[0].text;
 assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)!).passages.map((p:any)=>p.page),[4,5]);
 const restart=await f.bridge();assert.deepEqual((await restart('/reader/map-runs/inspect',key)).body,first.body);
 assert.equal((await restart('/reader/map-runs/inspect',{...key,pdfPagesDigest:hash('foreign')})).status,403);
 assert.equal((await restart('/reader/map-runs/inspect',{...key,pdfPagesDigest:undefined})).status,400);
 assert.equal(f.calls.filter(c=>c.rpc?.method==='SendMessage').length,1);
});

test('saved PDF evidence names physical-page coverage and opens only its same-source native page',async()=>{
 const {JSDOM}=await import('jsdom'),{WorkMapEvidence}=await import('../src/reader/work-map-evidence.ts');
 const dom=new JSDOM('<main><select></select></main>'),root=dom.window.document.querySelector('main')!;
 const generated=readQualityTree(output,S,hash(text),text,'',{scope,pdfPages:pages});
 const preview={operationId:randomUUID(),workId:W,workspaceId:R,sourceDocumentId:S,sourceTitle:'book.pdf',sourceSnapshotDigest:hash(text),agentIdentity:agent.identity,scope,...generated,
  generatedBy:{agent,originChatId:'context',runId:'run',generatedAt:'2026-12-03T00:00:00Z'}};
 const selected:unknown[]=[];
 try{
  const evidence=new WorkMapEvidence(root.querySelector('select')!);
  const callbacks=evidence.show(preview,S,ref=>{selected.push(ref);});
  assert.match(root.querySelector('[data-reader-work-map-coverage]')!.textContent!,/物理页/);
  assert.match(root.querySelector('[data-reader-work-map-provenance]')!.textContent!,/文字层/);
  await callbacks.select(generated.tree.sourceRefs[0],()=>true,generated.tree);
  assert.equal(selected.length,1);assert.match(root.querySelector('[data-reader-work-map-passage]')!.textContent!,/PDF 第 5 页/);
  assert.equal(root.querySelector('mark')!.textContent,pageTexts[1]);
  await evidence.show(preview,'20261120000000-source2',ref=>{selected.push(ref);}).select(generated.tree.sourceRefs[0],()=>true,generated.tree);
  assert.equal(selected.length,1);
 }finally{dom.window.close();}
});

test('empty PDF pages stay visible as missing text and cannot provide evidence or consume a generation',async t=>{
 const mixed='[PDF 第 4 页]\n\n\n[PDF 第 5 页]\n'+pageTexts[1];
 const mixedPages=[{page:4,start:12,end:12},{page:5,start:26,end:mixed.length}];
 const p=mapPassages(mixed,mixedPages);assert.equal(p.length,1);assert.equal(p[0].page,5);assert.equal(p[0].sectionIndex,2);
 const f=await setup(t),identity=(await f.call('/reader/map-agents')).body.data.agents[0].identity;
 const blank='[PDF 第 4 页]\n',blankScope={...scope,toPage:4},blankPages=[{page:4,start:blank.length,end:blank.length}];
 const body={operationId:randomUUID(),sourceId:SOURCE,sourceDigest:hash(blank),agentId:'reader',agentIdentity:identity,qualityVersion:2,focusDigest:hash(''),sourceKind:'pdf-pages',scopeDigest:hash(JSON.stringify([SOURCE,hash(blank),blankScope])),pdfPagesDigest:hash(JSON.stringify(blankPages)),pdfScope:blankScope,pdfPages:blankPages,sourceTitle:'book.pdf',text:blank,focus:''};
 const rejected=await f.call('/reader/map-runs',body);assert.equal(rejected.status,400);
 assert.equal(f.calls.filter(c=>c.rpc?.method==='SendMessage').length,0);
});

test('editing and restoring the same prepared PDF range withdraws a pending map UI action',async()=>{
 const {JSDOM}=await import('jsdom'),{ReaderMapsPanel,readerMapsMarkup}=await import('../src/reader/maps-panel.ts'),{defaultWorkspaceUi}=await import('../src/reader/ui-state.ts');
 const dom=new JSDOM('<main></main>'),element=dom.window.document.querySelector('main')!;element.innerHTML=readerMapsMarkup();
 const ui=defaultWorkspaceUi(R);ui.rightTab='maps';ui.mapMode='ai';
 let resolve!:(value:any)=>void,options:import('../src/reader/work-map-types.ts').WorkMapCaptureOptions|undefined;
 const completion=new Promise<any>(r=>resolve=r),settle=async()=>{for(let i=0;i<4;i++)await new Promise(r=>setTimeout(r,0));};
 const panel=new ReaderMapsPanel({element,workspace:ws,workId:W,state:()=>ui,persist:patch=>Object.assign(ui,patch),library:{} as any,locate:()=>{},
  pdfSource:()=>({scope,label:'PDF 第4—5页'}),workMaps:{agents:async()=>[agent],preferredAgent:async()=>agent,current:async()=>null,list:async()=>[],
   generate:async(_w,_ws,_agent,o)=>{options=o;return completion;},inspect:async()=>{throw Error('unused');},discard:async()=>{},save:async()=>{throw Error('unused');},load:async()=>{throw Error('unused');}}});
 try{
  panel.setDocumentActive(false);await settle();element.querySelector<HTMLButtonElement>('[data-reader-map-generate]')!.click();await settle();
  assert.ok(options?.isCurrent?.());panel.sourceScopeChanged();panel.sourceScopeChanged();assert.equal(options?.isCurrent?.(),false);
  resolve({workId:W,workspaceId:R,sourceDocumentId:S,sourceTitle:'book.pdf',scope,operationId:randomUUID(),agent,state:'pending'});await settle();
  assert.match(element.querySelector('[data-reader-work-map-notice]')!.textContent!,/原文范围.*变化/);
  assert.equal(element.querySelector<HTMLElement>('[data-reader-map-canvas]')!.dataset.previewOperationId,undefined);
  assert.equal(element.querySelector<HTMLButtonElement>('[data-reader-map-generate]')!.disabled,true);
 }finally{panel.dispose();dom.window.close();}
});

test('a failed PDF file hash blocks submission and PDF evidence cannot claim another source',async()=>{
 const f=fixture(),service=f.make();await service.agents(W);f.state.snapshot.sha256='d'.repeat(64);
 await assert.rejects(service.generate(W,ws,agent,{scope}),/范围|原文|PDF/);assert.equal(f.submitted.length,0);assert.equal(await service.current(W),null);
 const g=fixture(),ready=g.make();await ready.agents(W);g.state.lost=false;
 const completed=await ready.generate(W,ws,agent,{scope}),broken=structuredClone(completed.preview!);
 broken.tree.sourceRefs[0].documentId='20261120000000-source2';assert.throws(()=>validateWorkMapPreview(broken));
});
