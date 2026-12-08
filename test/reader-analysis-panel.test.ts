import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderArticleAnalysisPanel} from '../src/reader/article-analysis-panel.ts';
const tick=async()=>{for(let i=0;i<6;i++)await new Promise(resolve=>setImmediate(resolve));};
const idle={subscribe:()=>()=>{},activity:()=>undefined};
const document={analysisVersion:2,workId:'20261205000000-work001',sourceDocumentId:'20261205000000-source1',text:'Synthetic chapter',fileName:'Synthetic',sha256:'a'.repeat(64),digest:'b'.repeat(64)};
test('a saved analysis remains readable when the model catalogue is offline',async()=>{
 const dom=new JSDOM('<div id="host"></div>'),host=dom.window.document.getElementById('host')!;
 const panel=new ReaderArticleAnalysisPanel({host,workId:document.workId,sourceId:document.sourceDocumentId,current:()=>true,before:async()=>{},close:()=>{},service:{restore:async()=>({document,job:{result:{summary:'Saved complete synthesis'}}}),analysis:{...idle,describe:async()=>{throw Error('catalogue offline');}}} as any});
 try{await tick();assert.equal(host.querySelector<HTMLElement>('[data-book-result]')!.hidden,false);assert.match(host.querySelector('[data-book-summary]')!.textContent!,/Saved complete synthesis/);
  assert.equal(host.querySelector('[role=dialog]'),null,'analysis remains in its right-panel host');
 }finally{panel.dispose();dom.window.close();}
});
test('changing the reading model refreshes the budget without discarding the displayed analysis',async()=>{
 const dom=new JSDOM('<div id="host"></div>'),host=dom.window.document.getElementById('host')!;let total=61;
 const panel=new ReaderArticleAnalysisPanel({host,workId:document.workId,sourceId:document.sourceDocumentId,current:()=>true,before:async()=>{},close:()=>{},service:{restore:async()=>({document,job:null}),analysis:{...idle,describe:async()=>({total,sections:total===61?45:16,concurrency:total===61?1:2,legacy:false})}} as any});
 try{await tick();assert.match(host.querySelector('[data-book-budget]')!.textContent!,/45 批/);total=21;
  (panel as any).generationPreferenceChanged?.();await tick();assert.match(host.querySelector('[data-book-budget]')!.textContent!,/16 批阅读 \+ 5 次整合/);
 }finally{panel.dispose();dom.window.close();}
});

test('collapsing analysis does not abort the submitted model run',async()=>{
 const dom=new JSDOM('<div id="host"></div>'),host=dom.window.document.getElementById('host')!;
 let signal:AbortSignal|undefined,release!:()=>void;const response=new Promise<void>(r=>release=r);
 const analysis={...idle,describe:async()=>({total:1,sections:1,concurrency:1}),start:async()=>{signal=new AbortController().signal;await response;return {result:{summary:'prepared'}};}};
 const panel=new ReaderArticleAnalysisPanel({host,workId:document.workId,sourceId:document.sourceDocumentId,current:()=>true,before:async()=>{},close:()=>{},service:{restore:async()=>({document,job:null}),analysis} as any});
 try{await tick();host.querySelector<HTMLButtonElement>('[data-book-start]')!.click();await tick();panel.dispose();assert.notEqual(signal?.aborted,true,'closing a view must not pause paid work');}
 finally{release();await tick();panel.dispose();dom.window.close();}
});
