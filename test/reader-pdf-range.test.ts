import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {ReaderPdfRangePanel} from '../src/reader/pdf-range.ts';
const workId='20261203000000-work001',sourceId='20261203000000-doc0001';
const info={workId,sourceDocumentId:sourceId,attachmentDocumentId:'20261203000000-pdf0001',assetPath:'assets/synthetic.pdf',fileName:'合成资料.pdf',sha256:'a'.repeat(64),bytes:240,pageCount:451};
const settle=()=>new Promise<void>(r=>setTimeout(r,0));
function captured(range:{fromPage:number;toPage:number},plain:(page:number)=>string=()=> '合成内容'){
  let text='';const pages=[];const emptyPages=[];
  for(let page=range.fromPage;page<=range.toPage;page++){
    text+=(pages.length?'\n\n':'')+'[PDF 第 '+page+' 页]\n';const start=text.length,body=plain(page);text+=body;
    pages.push({page,start,end:text.length,text:body});if(!body.trim())emptyPages.push(page);
  }
  return {...info,...range,text,textDigest:'b'.repeat(64),pages,emptyPages};
}
function fixture(overrides:Record<string,unknown>={}){
  const dom=new JSDOM('<body><section></section></body>'),element=dom.window.document.querySelector('section')!;
  const calls:Array<[number,number]>=[];let current=true;
  const service={inspect:async()=>info,capture:async(_w:string,_s:string,range:{fromPage:number;toPage:number})=>{
    calls.push([range.fromPage,range.toPage]);return captured(range);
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
  const h=fixture({capture:async(_w:string,_s:string,range:any)=>captured(range,p=>p===17?'':'合成内容')});
  try{await h.panel.start();h.set('from','16');h.set('to','18');h.q<HTMLButtonElement>('read').click();await settle();
    assert.equal(h.panel.scope()?.toPage,18);assert.match(h.q('status').textContent!,/17/);assert.match(h.q('status').textContent!,/无文字层|没有可提取文字/);
  }finally{h.close();}
});

test('prepared character count excludes generated physical-page markers',async()=>{
  const h=fixture();try{await h.panel.start();
    assert.match(h.q('status').textContent!,/4 字符/);
    assert.doesNotMatch(h.q('status').textContent!,/19 字符/);
  }finally{h.close();}
});

test('hundreds of missing page numbers produce a bounded partial-material summary',async()=>{
  const h=fixture({capture:async(_w:string,_s:string,range:any)=>captured(range,p=>p%2===0?'':'正文内容')});
  try{await h.panel.start();h.set('from','1');h.set('to','451');h.q<HTMLButtonElement>('read').click();await settle();
    const status=h.q('status').textContent!;
    assert.ok(status.length<220,'a missing-page list must not grow with book length');
    assert.match(status,/部分/);assert.match(status,/225 页/);
    assert.equal(h.panel.scope()?.toPage,451);
  }finally{h.close();}
});

test('mostly textless material never exposes a ready scope or ready-looking success',async()=>{
  const h=fixture({capture:async(_w:string,_s:string,range:any)=>captured(range,p=>p===451?'publisher imprint':'')});
  try{await h.panel.start();h.set('from','1');h.set('to','451');h.q<HTMLButtonElement>('read').click();await settle();
    assert.equal(h.panel.scope(),null);
    assert.doesNotMatch(h.q('status').textContent!,/已准备/);
    assert.match(h.q('status').textContent!,/450.*没有可提取文字.*仅 1 页/);
    assert.ok(h.q('status').textContent!.length<220);
  }finally{h.close();}
});

test('text preview is bounded inert text and disappears when its range is invalidated',async()=>{
  const h=fixture({capture:async(_w:string,_s:string,range:any)=>captured(range,()=>'<img src=x onerror=alert(1)>'.repeat(200))});
  try{await h.panel.start();
    const preview=h.q<HTMLDetailsElement>('preview'),body=h.q('preview-text');
    assert.ok(preview,'readers can inspect the extracted text before generation');assert.equal(preview.hidden,false);
    preview.open=true;assert.ok(body.textContent!.startsWith('[PDF 第 16 页]'));
    assert.ok(body.textContent!.length<=2200);assert.equal(body.querySelector('img'),null);
    h.set('from','17');assert.equal(preview.hidden,true);assert.equal(preview.open,false);assert.equal(body.textContent,'');
    assert.equal(h.panel.scope(),null);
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

test('OCR controls run explicit selected pages and expose recognized provenance to both tools',async()=>{
 let attempts=0;
 const h=fixture({ocrStatus:async()=>({available:true,message:'本地 OCR · PaddleOCR'}),recognize:async(_w:string,_s:string,r:any)=>{
  attempts++;r.onProgress({page:16,completed:0,total:1,cached:false});return {...captured(r),ocrPages:[16]};
 }});
 try{await h.panel.start();assert.equal(h.q<HTMLButtonElement>('ocr').disabled,false);h.q<HTMLButtonElement>('ocr').click();await settle();
  assert.equal(attempts,1);assert.equal(h.panel.scope()?.fromPage,16);assert.match(h.q('status').textContent!,/OCR/);assert.match(h.q('preview-note').textContent!,/核对/);
 }finally{h.close();}
});
test('stop and range edit abort OCR without publishing partial or late results',async()=>{
 let signal:AbortSignal|undefined,release!:(v:unknown)=>void;
 const h=fixture({ocrStatus:async()=>({available:true,message:'本地 OCR'}),recognize:async(_w:string,_s:string,r:any)=>{
  signal=r.signal;r.onProgress({page:16,completed:0,total:1,cached:false});return new Promise(resolve=>release=resolve);
 }});
 try{await h.panel.start();h.q<HTMLButtonElement>('ocr').click();await settle();assert.equal(h.panel.scope(),null);
  assert.equal(h.q('stop').hidden,false);h.q<HTMLButtonElement>('stop').click();assert.equal(signal?.aborted,true);
  release({...captured({fromPage:16,toPage:16}),ocrPages:[16]});await settle();assert.equal(h.panel.scope(),null);assert.match(h.q('status').textContent!,/停止/);
 }finally{h.close();}
});
test('unavailable local OCR explains availability and blocks only recognition',async()=>{
 const h=fixture({ocrStatus:async()=>({available:false,message:'请在思源设置中选择本地 OCR'}),recognize:async()=>{throw Error('must not call');}});
 try{await h.panel.start();assert.equal(h.q<HTMLButtonElement>('ocr').disabled,true);assert.match(h.q('ocr-hint').textContent!,/思源设置/);assert.ok(h.panel.scope());}
 finally{h.close();}
});
test('optional OCR capability discovery cannot hold up a readable text PDF',async()=>{
 let release!:(v:any)=>void;const pending=new Promise(r=>release=r);
 const h=fixture({ocrStatus:()=>pending,recognize:async()=>{throw Error('not requested');}});
 try{const starting=h.panel.start();await settle();assert.equal(h.calls.length,1);assert.ok(h.panel.scope());release({available:true,message:'本地 OCR'});await starting;await settle();assert.equal(h.q<HTMLButtonElement>('ocr').disabled,false);}
 finally{release?.({available:false,message:''});h.close();}
});
