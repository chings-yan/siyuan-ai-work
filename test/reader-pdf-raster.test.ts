import test from 'node:test';
import assert from 'node:assert/strict';
import {renderPdfOcrPage} from '../src/reader/pdf-raster.ts';
function harness(width:number,height:number,hold=false){
 let rendered:any,release!:()=>void,cancelled=false;
 const canvas={width:0,height:0,getContext:()=>({}),toBlob:(fn:(b:Blob)=>void)=>fn(new Blob(['synthetic png'],{type:'image/png'}))};
 const page={getTextContent:async()=>({items:[]}),getViewport:({scale}:{scale:number})=>({width:width*scale,height:height*scale}),render:(options:any)=>{
  rendered={...options,width:canvas.width,height:canvas.height};return {promise:hold?new Promise<void>(r=>release=r):Promise.resolve(),cancel:()=>{cancelled=true;release();}};
 }};
 return{page,canvas,document:{createElement:()=>canvas} as unknown as Document,get rendered(){return rendered;},get cancelled(){return cancelled;}};
}
test('host PDF raster caps dimensions/pixels, uses white background and frees canvas',async()=>{
 const h=harness(20000,14000);const result=await renderPdfOcrPage(h.page,new AbortController().signal,h.document);
 assert.equal(result.type,'image/png');assert.ok(h.rendered.width<=3072&&h.rendered.height<=3072&&h.rendered.width*h.rendered.height<=6000000);
 assert.equal(h.rendered.background,'#ffffff');assert.equal(h.canvas.width,0);assert.equal(h.canvas.height,0);
});
test('cancelling host render cancels the PDF.js task and frees owned canvas',async()=>{
 const h=harness(500,700,true),controller=new AbortController();const p=renderPdfOcrPage(h.page,controller.signal,h.document);controller.abort();
 await assert.rejects(p,/取消/);assert.equal(h.cancelled,true);assert.equal(h.canvas.width,0);
});
test('invalid page geometry cannot create an OCR image',async()=>{
 const h=harness(NaN,100);await assert.rejects(renderPdfOcrPage(h.page,new AbortController().signal,h.document),/尺寸/);assert.equal(h.rendered,undefined);
});
test('provider image budget re-renders the entire page at a smaller scale without cropping',async()=>{
 const h=harness(595,842);const sizes:number[][]=[];
 h.canvas.toBlob=fn=>{sizes.push([h.canvas.width,h.canvas.height]);fn(new Blob([new Uint8Array(h.canvas.width*h.canvas.height)],{type:'image/png'}));};
 const result=await renderPdfOcrPage(h.page,new AbortController().signal,h.document,{maxBytes:1900000});
 assert.ok(result.size<=1900000);assert.ok(sizes.length>1);
 assert.ok(sizes.every(([w,height])=>Math.abs(w/height-595/842)<.002));assert.equal(h.canvas.width,0);
});
test('a page that cannot fit the provider budget at readable resolution gives a local engine recovery hint',async()=>{
 const h=harness(595,842);h.canvas.toBlob=fn=>fn(new Blob([new Uint8Array(2400000)],{type:'image/png'}));
 await assert.rejects(renderPdfOcrPage(h.page,new AbortController().signal,h.document,{maxBytes:1900000}),/PaddleOCR/);assert.equal(h.canvas.width,0);
});

test('one full-page Tesseract scan uses actual embedded pixels and keeps every margin',async()=>{
 const h=harness(600,840);
 const scan={ops:{save:1,restore:2,dependency:3,transform:4,paintImageXObject:5},list:{fnArray:[1,4,3,5,2],argsArray:[null,[600,0,0,840,0,0],['img'],['img',1200,1680],null]}};
 await renderPdfOcrPage(h.page,new AbortController().signal,h.document,{maxBytes:1900000,scan});
 assert.deepEqual([h.rendered.width,h.rendered.height],[1200,1680]);
});
test('mixed, shifted, rotated, small and malformed scans retain the standard full-resolution renderer',async()=>{
 for(const op of ['extra','offset','rotate','small','invalid','half','unknown','noargs','highres']){
  const h=harness(600,840);
  const list:any={fnArray:[1,4,3,5,2],argsArray:[null,[600,0,0,840,0,0],['img'],['img',1200,1680],null]};
  if(op==='extra'){list.fnArray.push(5);list.argsArray.push(['img',1200,1680]);}
  if(op==='offset')list.argsArray[1][4]=72;
  if(op==='rotate')list.argsArray[1]=[0,600,840,0,0,0];
  if(op==='small')list.argsArray[3]=['img',600,840];
  if(op==='invalid')list.argsArray[3][1]=NaN;
  if(op==='half')list.argsArray[1][0]=300;
  if(op==='unknown')list.fnArray[0]=99;
  if(op==='noargs')delete list.argsArray;
  if(op==='highres')list.argsArray[3]=['img',2400,3360];
  const scan={ops:{save:1,restore:2,dependency:3,transform:4,paintImageXObject:5},list};
  await renderPdfOcrPage(h.page,new AbortController().signal,h.document,{maxBytes:1900000,scan});
  assert.deepEqual([h.rendered.width,h.rendered.height],[1800,2520],op);
 }
});
