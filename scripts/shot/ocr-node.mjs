import {readFile,stat} from 'node:fs/promises';
import {join,isAbsolute,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {validateImage} from './capture.mjs';
import {TaskError} from './core.mjs';
import createWorker from 'tesseract.js/src/createWorker.js';
const DEFAULT=join(__dirname,'ocr');
const DIGESTS={
 'chi_sim':'a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730',
 'eng':'7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'
};
async function verifyAssets(dir,languages){
 if(!isAbsolute(dir))throw new TaskError('OCR_ASSET_PATH_INVALID');
 for(const lang of languages){
  if(!DIGESTS[lang])throw new TaskError('OCR_LANGUAGE_UNSUPPORTED');
  const path=join(dir,lang+'.traineddata');try{const info=await stat(path);if(!info.isFile()||info.size>20*1024*1024)throw Error('size');const content=await readFile(path);if(createHash('sha256').update(content).digest('hex')!==DIGESTS[lang])throw Error('hash')}catch{throw new TaskError('OCR_ASSET_MISSING_OR_CHANGED')}
 }
}
// No CDN fallback, no network API, no temp screenshot file. Node/Electron Bridge only.
export function createLocalOcr({assetDir=DEFAULT,languages=['chi_sim','eng'],timeoutMs=45000}={}){
 const langs=[...new Set(languages)];if(!langs.length||typeof timeoutMs!=='number'||timeoutMs<1000||timeoutMs>120000)throw new TaskError('OCR_CONFIG_INVALID');
 const dir=resolve(assetDir);
 let active=false;
 return async (capture,signal)=>{
  if(active)throw new TaskError('OCR_BUSY');if(signal?.aborted)throw new TaskError('CANCELLED');
  const image=validateImage(capture);active=true;let worker, cancelled=false,timer,handler;
  try{
   await verifyAssets(dir,langs);if(signal?.aborted)throw new TaskError('CANCELLED');
   const work=async()=>{worker=await createWorker(langs,1,{langPath:dir,workerPath:join(__dirname,'worker.cjs'),gzip:false,cacheMethod:'none',logger:()=>{},errorHandler:()=>{}});if(cancelled||signal?.aborted){await worker.terminate();throw new TaskError('CANCELLED')}return worker.recognize(Buffer.from(image.bytes));};
   const limit=new Promise((_,reject)=>{timer=setTimeout(()=>{cancelled=true;reject(new TaskError('OCR_TIMEOUT'))},timeoutMs);handler=()=>{cancelled=true;reject(new TaskError('CANCELLED'))};signal?.addEventListener('abort',handler,{once:true});if(signal?.aborted)handler()});
   const result=await Promise.race([work(),limit]);const text=String(result?.data?.text??'').trim();
   if(!text)throw new TaskError('OCR_EMPTY');
   return {text,engine:'local-tesseract-wasm',confidence:Number.isFinite(result.data.confidence)?result.data.confidence:null};
  }catch(e){if(e instanceof TaskError)throw e;throw new TaskError('OCR_FAILED')}
  finally{clearTimeout(timer);if(handler)signal?.removeEventListener('abort',handler);if(worker)try{await worker.terminate()}catch{};active=false}
 };
}
