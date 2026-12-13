import type {StoragePort} from '../work/store.ts';

export interface ReaderPdfOcrKey {sha256:string;page:number}
export interface ReaderPdfOcrRecord extends ReaderPdfOcrKey {
  schema:1;renderer:1;provider:'paddleocr'|'tesseract';model:string;text:string;textDigest:string;imageSHA256:string;
}
export type ReaderPdfLocalOcrProvider='paddleocr'|'tesseract';
export interface ReaderPdfOcrStatus {available:boolean;message:string;fingerprint?:string;provider?:ReaderPdfLocalOcrProvider;model?:string;localProviders?:ReaderPdfLocalOcrProvider[]}
// SiYuan's Tesseract provider defaults to 2,000,000 bytes, independently of availability.
export const TESSERACT_IMAGE_BUDGET=1900000;
function nativeFailure(path:string,result:Record<string,unknown>):Error {
  const message=typeof result.msg==='string'?result.msg.slice(0,4096):'';
  // Classify known native failures; raw diagnostics can contain private filesystem paths.
  if(path==='/api/asset/ocr'){
    if(/image exceeds Tesseract size limit/i.test(message))return Error('Tesseract 拒绝了超出图片大小上限的页面。请在思源 OCR 设置中改用本地 PaddleOCR 后重试；原 PDF 和已完成页已保留。');
    if(/deadline exceeded|timed? out|timeout/i.test(message))return Error('本地 OCR 识别超时。请重试此页；Tesseract 连续超时时可在思源 OCR 设置中改用本地 PaddleOCR。');
    if(/exit status|traineddata|language|failed loading|cannot initialize|executable file not found/i.test(message))return Error('本地 OCR 引擎执行失败，请在思源 OCR 设置中检查语言包和运行环境；中文扫描件可选择本地 PaddleOCR。');
    if(/unavailable|not available/i.test(message))return Error('本地 OCR 引擎尚未就绪，请在思源 OCR 设置中检查安装后重试。');
    return Error('本地 OCR 处理失败，宿主未返回可识别的失败原因。请在思源中测试图片 OCR，或改用本地 PaddleOCR；已完成页已保留。');
  }
  if(path==='/api/file/putFile')return Error('OCR 页面图片无法写入思源资源，请检查工作空间是否可写。');
  if(path==='/api/asset/getOCRConfig')return Error('无法读取思源 OCR 配置，请检查本地 OCR 设置。');
  return Error('思源 OCR 结果读取失败，未使用不完整结果。');
}
export interface ReaderPdfOcrPort {
  status(options?:{signal?:AbortSignal}):Promise<ReaderPdfOcrStatus>;
  selectProvider?(provider:ReaderPdfLocalOcrProvider,expectedFingerprint:string,options?:{signal?:AbortSignal}):Promise<ReaderPdfOcrStatus>;
  read(key:ReaderPdfOcrKey,options?:{signal?:AbortSignal}):Promise<ReaderPdfOcrRecord|null>;
  recognize(key:ReaderPdfOcrKey,image:Blob,options?:{signal?:AbortSignal}):Promise<ReaderPdfOcrRecord>;
}
const isRecord=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const hashPattern=/^[a-f0-9]{64}$/;
const cancelled=()=>Error('OCR 已停止；已完成的页面会保留，下次可继续。');
const check=(signal?:AbortSignal)=>{if(signal?.aborted)throw cancelled();};
async function hash(bytes:Uint8Array|string){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof bytes==='string'?new TextEncoder().encode(bytes):new Uint8Array(bytes))),n=>n.toString(16).padStart(2,'0')).join('');}
function cacheKey(key:ReaderPdfOcrKey){
  if(!key||!hashPattern.test(key.sha256)||!Number.isSafeInteger(key.page)||key.page<1)throw Error('OCR 原件身份或物理页码无效。');
  return 'reader-pdf-ocr-v1-'+key.sha256+'-'+key.page;
}
const pendingPages=new Set<string>();
const cacheError=()=>Error('此页 OCR 缓存损坏或版本不兼容，已保留原记录；请核对后恢复。');

/** Native OCR only. Page images are derived assets; originals and document bodies are never written here. */
export class NativeReaderPdfOcr implements ReaderPdfOcrPort {
  private readonly request:typeof fetch;
  constructor(private readonly options:{storage:StoragePort;request?:typeof fetch}){this.request=options.request??((url,init)=>globalThis.fetch(url,init));}
  private async response(path:string,body:Record<string,unknown>|FormData,signal?:AbortSignal):Promise<Response>{
    check(signal);
    const response=await this.request(path,{method:'POST',body:body instanceof FormData?body:JSON.stringify(body),
      ...(body instanceof FormData?{}:{headers:{'Content-Type':'application/json'}}),credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal});
    check(signal);if(response.status!==200||response.redirected||response.type==='opaqueredirect')throw Error('思源本地 OCR 接口暂不可用，请确认宿主支持 OCR。');
    return response;
  }
  private async bytes(response:Response,limit:number,signal?:AbortSignal):Promise<Uint8Array>{
    if(!response.body)throw Error('OCR 接口未返回数据。');
    const reader=response.body.getReader(),chunks:Uint8Array[]=[];let length=0;
    try{for(;;){const item=await reader.read();check(signal);if(item.done)break;length+=item.value.length;
      if(length>limit)throw Error('OCR 返回内容过大，未使用不完整结果。');chunks.push(item.value);}}
    finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
    const all=new Uint8Array(length);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}return all;
  }
  // Do not retain the response chunks plus a second full PNG just to hash it.
  // Compare against the already hashed upload and require an exact end-of-file.
  private async verifyImage(response:Response,expected:Uint8Array,signal:AbortSignal){
    if(!response.body)throw Error('OCR 接口未返回数据。');
    const reader=response.body.getReader();
    const mismatch=()=>Error('OCR 图片写入后核对失败。');
    let offset=0;
    try{
      for(;;){
        const chunk=await reader.read();check(signal);
        if(chunk.done)break;
        const bytes=chunk.value;
        if(bytes.length>expected.length-offset)throw mismatch();
        for(let i=0;i<bytes.length;i++)if(bytes[i]!==expected[offset+i])throw mismatch();
        offset+=bytes.length;
      }
      if(offset!==expected.length)throw mismatch();
    }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  private async call(path:string,body:Record<string,unknown>|FormData,signal?:AbortSignal):Promise<unknown>{
    const raw=await this.bytes(await this.response(path,body,signal),2*1024*1024,signal);let result:unknown;
    try{result=JSON.parse(new TextDecoder().decode(raw));}catch{throw Error('OCR 接口响应格式无效。');}
    if(!isRecord(result)||!Number.isInteger(result.code))throw Error('OCR 接口响应格式无效。');
    if(result.code!==0)throw nativeFailure(path,result);return result.data;
  }
  async status(options:{signal?:AbortSignal}={}):Promise<ReaderPdfOcrStatus>{
    try{
      const data=await this.call('/api/asset/getOCRConfig',{},options.signal);
      if(!isRecord(data)||!isRecord(data.config)||!Array.isArray(data.providers))throw Error('OCR 配置格式不兼容。');
      const config=data.config,provider=config.provider;
      if(provider!=='paddleocr'&&provider!=='tesseract')return {available:false,message:'请在思源设置中选择本地 OCR（PaddleOCR 或 Tesseract）；Reader 不会自动使用云端识别。'};
      if(!data.providers.some(p=>isRecord(p)&&p.id===provider&&p.available===true))return {available:false,message:'思源的本地 OCR 尚未就绪，请在思源 OCR 设置中检查安装。'};
      const model=typeof config.model==='string'?config.model:'';
      const localProviders=data.providers.filter(p=>isRecord(p)&&p.available===true&&(p.id==='paddleocr'||p.id==='tesseract')).map(p=>(p as Record<string,unknown>).id as ReaderPdfLocalOcrProvider);
      return {available:true,provider,model,localProviders,fingerprint:await hash(JSON.stringify(config)),message:'本地 OCR · '+(provider==='paddleocr'?'PaddleOCR':'Tesseract')};
    }catch(error){check(options.signal);return {available:false,message:error instanceof Error?error.message:'无法检查思源 OCR。'};}
  }
  /** Explicit user action only: the native host owns this global preference. */
  async selectProvider(provider:ReaderPdfLocalOcrProvider,expectedFingerprint:string,options:{signal?:AbortSignal}={}):Promise<ReaderPdfOcrStatus>{
    check(options.signal);
    if(!['paddleocr','tesseract'].includes(provider)||!hashPattern.test(expectedFingerprint))throw Error('请选择可用的本地 OCR。');
    if(pendingPages.size)throw Error('请先暂停当前窗口中的 OCR 识别，再更换引擎。');
    const current=await this.call('/api/asset/getOCRConfig',{},options.signal);
    if(!isRecord(current)||!isRecord(current.config)||!Array.isArray(current.providers)||
      !['paddleocr','tesseract'].includes(String(current.config.provider))||
      await hash(JSON.stringify(current.config))!==expectedFingerprint)throw Error('思源 OCR 设置已变化，请刷新后再选择。');
    if(!current.providers.some(p=>isRecord(p)&&p.id===provider&&p.available===true))throw Error('这个本地 OCR 引擎尚未就绪，请在思源设置中检查。');
    check(options.signal);
    if(current.config.provider!==provider){
      // Preserve model, automatic recognition, display and all other host fields.
      const next={...current.config,provider};
      await this.call('/api/asset/setOCRConfig',next,options.signal);
      const verified=await this.status(options);
      if(!verified.available||verified.provider!==provider||verified.fingerprint!==await hash(JSON.stringify(next)))throw Error('思源 OCR 设置未能读回一致结果，请刷新核对；没有自动回写旧设置。');
      return verified;
    }
    return this.status(options);
  }
  async read(key:ReaderPdfOcrKey,options:{signal?:AbortSignal}={}):Promise<ReaderPdfOcrRecord|null>{
    check(options.signal);const value=await this.options.storage.loadData(cacheKey(key));check(options.signal);
    if(value===undefined)return null;
    const fields=['schema','renderer','sha256','page','provider','model','text','textDigest','imageSHA256'];
    if(!isRecord(value)||Object.keys(value).some(k=>!fields.includes(k))||value.schema!==1||value.renderer!==1||value.sha256!==key.sha256||value.page!==key.page||
      !['paddleocr','tesseract'].includes(String(value.provider))||typeof value.model!=='string'||typeof value.text!=='string'||value.text.length>60000||
      typeof value.textDigest!=='string'||!hashPattern.test(value.textDigest)||typeof value.imageSHA256!=='string'||!hashPattern.test(value.imageSHA256)||
      await hash(value.text)!==value.textDigest)throw cacheError();
    check(options.signal);return Object.freeze({...value}) as unknown as ReaderPdfOcrRecord;
  }
  async recognize(key:ReaderPdfOcrKey,image:Blob,options:{signal?:AbortSignal}={}):Promise<ReaderPdfOcrRecord>{
    const name=cacheKey(key);check(options.signal);
    const locks=globalThis.navigator?.locks;
    const run=()=>this.recognizeLocked(key,image,options);
    return locks?locks.request('hermes-'+name,{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)throw Error('此页正在另一个阅读窗口识别，请稍后重试。');return run();
    }):run();
  }
  private async recognizeLocked(key:ReaderPdfOcrKey,image:Blob,options:{signal?:AbortSignal}):Promise<ReaderPdfOcrRecord>{
    const name=cacheKey(key);check(options.signal);
    if(pendingPages.has(name))throw Error('此页正在另一个阅读界面识别，请稍后读取已完成结果。');
    pendingPages.add(name);
    const controller=new AbortController(),abort=()=>controller.abort(),signal=controller.signal;
    options.signal?.addEventListener('abort',abort,{once:true});const timer=setTimeout(abort,120000);
    try{
      const existing=await this.read(key,{signal});if(existing)return existing;
      if(image.type!=='image/png'||image.size<24||image.size>8*1024*1024)throw Error('OCR 图片大小或 PNG 格式无效。');
      const imageBytes=new Uint8Array(await image.arrayBuffer()),view=new DataView(imageBytes.buffer);
      if([137,80,78,71,13,10,26,10].some((v,i)=>imageBytes[i]!==v)||String.fromCharCode(...imageBytes.slice(12,16))!=='IHDR')throw Error('OCR 图片不是有效 PNG。');
      const width=view.getUint32(16),height=view.getUint32(20);
      if(!width||!height||width>3072||height>3072||width*height>6000000)throw Error('OCR 图片尺寸超过处理范围。');
      const before=await this.status({signal});if(!before.available)throw Error(before.message);
      if(before.provider==='tesseract'&&image.size>TESSERACT_IMAGE_BUDGET)throw Error('页面图片超过 Tesseract 的兼容大小上限，请在思源 OCR 设置中改用本地 PaddleOCR 后重试。');
      const imageSHA256=await hash(imageBytes),asset='assets/hermes-reader-ocr/v1/'+key.sha256+'/'+key.page+'-'+imageSHA256+'.png';
      const form=new FormData();form.set('path','data/'+asset);form.set('isDir','false');form.set('file',image,'page.png');
      await this.call('/api/file/putFile',form,signal);
      await this.verifyImage(await this.response('/api/file/getFile',{path:'data/'+asset},signal),imageBytes,signal);
      // The host owns a global provider; this API has no atomic provider override.
      // Check changes before/after, but this is not an offline sandbox if another client changes host settings.
      const ready=await this.status({signal});if(!ready.available||ready.fingerprint!==before.fingerprint)throw Error('思源 OCR 设置已变化，请重试。');
      const result=await this.call('/api/asset/ocr',{path:asset},signal);
      if(!isRecord(result)||typeof result.text!=='string'||result.text.length>60000)throw Error('OCR 结果格式无效或超过单页文字上限。');
      const readback=await this.call('/api/asset/getImageOCRText',{path:asset},signal),after=await this.status({signal});
      if(!after.available||after.fingerprint!==before.fingerprint)throw Error('思源 OCR 设置已变化，未使用本次结果。');
      if(!isRecord(readback)||readback.failed===true||readback.text!==result.text)throw Error('OCR 原生文字读回失败，未保存不完整结果。');
      const text=result.text.replace(/\u0000/g,'').trim();
      const record:ReaderPdfOcrRecord={schema:1,renderer:1,...key,provider:before.provider!,model:before.model!,text,textDigest:await hash(text),imageSHA256};
      check(signal);if(!text)return Object.freeze(record);
      const concurrent=await this.read(key,{signal});if(concurrent)return concurrent;
      await this.options.storage.saveData(name,record);check(signal);
      const verified=await this.read(key,{signal});if(!verified||JSON.stringify(verified)!==JSON.stringify(record))throw Error('OCR 缓存写入后核对失败。');
      return verified;
    }finally{clearTimeout(timer);options.signal?.removeEventListener('abort',abort);controller.abort();pendingPages.delete(name);}
  }
}
