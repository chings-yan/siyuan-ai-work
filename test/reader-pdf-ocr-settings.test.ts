import test from 'node:test';
import assert from 'node:assert/strict';
import {NativeReaderPdfOcr} from '../src/reader/pdf-ocr.ts';
function fixture(){
 const original={provider:'tesseract',model:'tiny',auto:true,showText:true,showEmpty:false,showError:true,aiModelID:'unused-native-choice',reasoningEffort:'',thresholds:{textScore:.6}};
 let config={...original},available=true;const writes:unknown[]=[];
 const ocr=new NativeReaderPdfOcr({storage:{loadData:()=>undefined,saveData:()=>{throw Error('settings cannot write page caches');}},request:async(input,init)=>{
  const path=String(input),body=JSON.parse(String(init?.body));
  assert.equal(init?.credentials,'same-origin');assert.equal(init?.redirect,'error');
  if(path==='/api/asset/setOCRConfig'){writes.push(body);config=body;}
  else assert.equal(path,'/api/asset/getOCRConfig');
  return new Response(JSON.stringify({code:0,data:path.endsWith('/setOCRConfig')?config:{config,providers:[{id:'tesseract',available:true},{id:'paddleocr',available}]}}));
 }});
 return {ocr,original,writes,config:()=>config,change:()=>{config={...config,auto:false};},unavailable:()=>{available=false;}};
}
test('opening OCR choices is read-only; an explicit local switch preserves all other host preferences',async()=>{
 const f=fixture(),status=await f.ocr.status();
 assert.deepEqual(status.localProviders,['tesseract','paddleocr']);assert.equal(f.writes.length,0);
 const switched=await f.ocr.selectProvider('paddleocr',status.fingerprint!);
 assert.equal(switched.provider,'paddleocr');assert.deepEqual(f.config(),{...f.original,provider:'paddleocr'});assert.equal(f.writes.length,1);
 await f.ocr.selectProvider('tesseract',switched.fingerprint!);assert.deepEqual(f.config(),f.original);
});
test('stale settings, unsupported engines and unavailable local providers cannot overwrite host preferences',async()=>{
 for(const mode of ['stale','unavailable','cloud']){
  const f=fixture(),status=await f.ocr.status();
  if(mode==='stale')f.change();if(mode==='unavailable')f.unavailable();
  await assert.rejects(f.ocr.selectProvider(mode==='cloud'?'ai' as any:'paddleocr',status.fingerprint!));
  assert.equal(f.writes.length,0);
 }
});
