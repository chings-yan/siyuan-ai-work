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
