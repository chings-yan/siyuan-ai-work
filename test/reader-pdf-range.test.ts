import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderPdfRangePanel} from '../src/reader/pdf-range.ts';
const workId='20261203000000-work001',sourceId='20261203000000-doc0001';
const info={workId,sourceDocumentId:sourceId,attachmentDocumentId:'20261203000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'合成资料.pdf',sha256:'a'.repeat(64),bytes:240,pageCount:451};
const settle=()=>new Promise<void>(r=>setTimeout(r,0));
function fixture(overrides:Record<string,unknown>={}){
  const dom=new JSDOM('<body><section></section></body>'),element=dom.window.document.querySelector('section')!;
  const calls:Array<[number,number]>=[];let current=true;
  const service={inspect:async()=>info,capture:async(_w:string,_s:string,range:{fromPage:number;toPage:number})=>{
    calls.push([range.fromPage,range.toPage]);return {...info,...range,text:'[PDF 第 '+range.fromPage+' 页]\n合成内容',textDigest:'b'.repeat(64),pages:[],emptyPages:[]};
  },...overrides};
  const panel=new ReaderPdfRangePanel({element,workId,sourceId,service:service as any,savedPage:()=>16,isCurrent:()=>current,changed:()=>{}});
  const q=<T extends HTMLElement>(name:string)=>element.querySelector<T>('[data-reader-pdf-ai-'+name+']')!;
  const set=(name:string,n:string)=>{const input=q<HTMLInputElement>(name);input.value=n;input.dispatchEvent(new dom.window.Event('input'));};
  return{panel,dom,element,calls,q,set,stop:()=>current=false,resume:()=>current=true,close(){panel.dispose();dom.window.close();}};
}
test('PDF range starts from explicitly remembered physical page and exposes only verified scope',async()=>{
  const h=fixture();try{assert.equal(h.panel.scope(),null);await h.panel.start();
    assert.deepEqual(h.calls,[[16,16]]);assert.equal(h.panel.scope()?.kind,'pdf-pages');assert.equal(h.panel.scope()?.fromPage,16);
    assert.equal(h.panel.scope()?.totalPages,451);assert.match(h.element.textContent!,/实际页码/);
  }finally{h.close();}
});
test('editing PDF range immediately invalidates ready material; late pages never clamp to first pages',async()=>{
  const h=fixture();try{await h.panel.start();h.set('from','449');h.set('to','451');assert.equal(h.panel.scope(),null);
    h.q<HTMLButtonElement>('read').click();await settle();assert.deepEqual(h.calls.at(-1),[449,451]);assert.equal(h.panel.scope()?.fromPage,449);
    h.set('to','452');h.q<HTMLButtonElement>('read').click();await settle();assert.equal(h.calls.length,2);assert.equal(h.panel.scope(),null);
  }finally{h.close();}
});
test('over-limit PDF range remains unavailable and retains the requested range without truncation',async()=>{
  const h=fixture({capture:async()=>{throw Error('所选页超过 60000 字符，请缩小页码范围');}});try{await h.panel.start();
    assert.equal(h.panel.scope(),null);assert.match(h.q('status').textContent!,/60000/);assert.equal(h.q<HTMLInputElement>('from').value,'16');
  }finally{h.close();}
});
test('mixed pages disclose textless pages and keep original physical range',async()=>{
  const h=fixture({capture:async(_w:string,_s:string,range:any)=>({...info,...range,text:'合成',textDigest:'b'.repeat(64),pages:[],emptyPages:[17]})});
  try{await h.panel.start();h.set('from','16');h.set('to','18');h.q<HTMLButtonElement>('read').click();await settle();
    assert.equal(h.panel.scope()?.toPage,18);assert.match(h.q('status').textContent!,/17/);assert.match(h.q('status').textContent!,/无文字层|没有可提取文字/);
  }finally{h.close();}
});
test('stale extraction cannot publish after range edit or material change',async()=>{
  let release!:(v:unknown)=>void;const pending=new Promise(r=>release=r);
  const h=fixture({capture:()=>pending});try{const reading=h.panel.start();await settle();h.set('from','20');h.set('to','20');
    release({...info,fromPage:16,toPage:16,text:'old',textDigest:'b'.repeat(64),pages:[],emptyPages:[]});await reading;
    assert.equal(h.panel.scope(),null);h.stop();h.q<HTMLButtonElement>('read').click();await settle();assert.equal(h.panel.scope(),null);
  }finally{h.close();}
});
test('wrong-source response is not exposed to map or question tools',async()=>{
  const h=fixture({capture:async()=>({...info,sourceDocumentId:'20261203000000-other01',fromPage:16,toPage:16,text:'wrong',textDigest:'b'.repeat(64),pages:[],emptyPages:[]})});
  try{await h.panel.start();assert.equal(h.panel.scope(),null);assert.match(h.q('status').textContent!,/归属|资料/);}finally{h.close();}
});

test('a staged PDF range waits for published material and starts exactly once on activation',async()=>{
 const h=fixture();try{h.stop();await h.panel.start();assert.equal(h.calls.length,0);
  h.resume();h.panel.activate();h.panel.activate();await settle();await settle();assert.equal(h.calls.length,1);assert.equal(h.panel.scope()?.fromPage,16);
  h.panel.activate();await settle();assert.equal(h.calls.length,1);
 }finally{h.close();}
});
test('a temporarily unavailable view releases its read button after in-flight capture completes',async()=>{
 let release!:(v:unknown)=>void;const pending=new Promise(r=>release=r);
 const h=fixture({capture:()=>pending});try{const reading=h.panel.start();await settle();h.stop();
  release({...info,fromPage:16,toPage:16,text:'old',textDigest:'b'.repeat(64),pages:[],emptyPages:[]});await reading;
  h.resume();assert.equal(h.panel.scope(),null);assert.equal(h.q<HTMLButtonElement>('read').disabled,false);
 }finally{h.close();}
});
