import {isValidDocumentRootId} from '../core.ts';
import type {ReaderLibraryPort} from './contracts.ts';
import {isPdfFileName,pdfAssetUrl,type StoredPdf} from './pdf-attachment.ts';

export const MAX_PDF_AI_TEXT=60000;
export const MAX_PDF_AI_PAGES=1000;
export const MAX_PDF_AI_BYTES=128*1024*1024;
const pdfRoot='/stage/protyle/js/pdf/';
const hashPattern=/^[a-f0-9]{64}$/;
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const cancelled=()=>Error('PDF 文字读取已取消或页面已关闭。');
const changed=()=>Error('PDF 原件、文字或资料归属已变化，请重新读取所选页。');
const budget=()=>Error('所选 PDF 页的文字超过 60000 字符，未截断；请缩小页码范围。');
const encrypted=()=>Error('这份 PDF 已加密或需要密码，暂不支持用于 AI 阅读；原件仍可在原生阅读器中打开。');
async function digest(value:Uint8Array|string):Promise<string>{
  const bytes=typeof value==='string'?new TextEncoder().encode(value):new Uint8Array(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export interface ReaderPdfTextInfo {
  workId:string;sourceDocumentId:string;attachmentDocumentId:string;assetPath:string;fileName:string;primary?:boolean;
  sha256:string;bytes:number;pageCount:number;
}
/** start/end are UTF-16 indexes into snapshot.text, excluding the physical-page marker. */
export interface ReaderPdfTextPage {page:number;start:number;end:number;text:string}
export interface ReaderPdfTextSnapshot extends ReaderPdfTextInfo {
  fromPage:number;toPage:number;text:string;textDigest:string;pages:readonly ReaderPdfTextPage[];emptyPages:readonly number[];
}
export interface ReaderPdfJsPage {
  getTextContent(options?:Record<string,unknown>):Promise<{items:unknown[]}>;
  cleanup?():unknown;
}
export interface ReaderPdfJsDocument {
  numPages:number;getPage(page:number):Promise<ReaderPdfJsPage>;getPermissions():Promise<number[]|null>;
}
export interface ReaderPdfJsLoadingTask {promise:Promise<ReaderPdfJsDocument>;destroy():Promise<void>}
export interface ReaderPdfJsModule {getDocument(options:Record<string,unknown>):ReaderPdfJsLoadingTask;GlobalWorkerOptions:{workerSrc:string}}
export interface ReaderPdfTextOptions {
  library:Pick<ReaderLibraryPort,'readPdfForAi'>;
  /** Reader Work accepts both descendants and explicit references; its existing authority decides membership. */
  verifySource:(workId:string,sourceId:string)=>Promise<unknown>;
  request?:typeof fetch;
  loadPdfJs?:()=>Promise<ReaderPdfJsModule>;
}
type Cancellation={signal?:AbortSignal};
type PageRange={fromPage:number;toPage:number};

async function hostPdfJs():Promise<ReaderPdfJsModule>{
  // A variable import keeps the host's official PDF.js out of the plugin bundle.
  const modulePath=pdfRoot+'pdf.min.mjs';
  let module:ReaderPdfJsModule;
  try{module=await import(modulePath);}catch(cause){throw Error('当前宿主的 PDF 文字解析器不可用，请确认思源已完整安装。',{cause});}
  if(typeof module.getDocument!=='function'||!module.GlobalWorkerOptions)throw Error('宿主 PDF 文字解析器版本不兼容。');
  module.GlobalWorkerOptions.workerSrc=pdfRoot+'pdf.worker.min.mjs';
  return module;
}
function checkRange(range:PageRange,pageCount?:number):void{
  if(!Number.isSafeInteger(range.fromPage)||!Number.isSafeInteger(range.toPage)||range.fromPage<1||range.toPage<range.fromPage||
    pageCount!==undefined&&range.toPage>pageCount)throw Error('请输入 PDF 的有效物理页码范围。');
  if(range.toPage-range.fromPage+1>MAX_PDF_AI_PAGES)throw Error('每次最多读取 1000 个 PDF 页面，请缩小页码范围。');
}
function metadata(value:StoredPdf,sourceId:string):StoredPdf{
  if(!record(value)||!record(value.attachment))throw changed();
  const a=value.attachment;
  if(a.sourceDocumentId!==sourceId||!isValidDocumentRootId(a.attachmentDocumentId)||!isPdfFileName(a.fileName)||
    typeof a.assetPath!=='string'||typeof value.sha256!=='string'||!hashPattern.test(value.sha256)||
    !Number.isSafeInteger(value.bytes)||value.bytes<1||a.primary!==undefined&&typeof a.primary!=='boolean')throw changed();
  pdfAssetUrl(a.assetPath);
  if(value.bytes>MAX_PDF_AI_BYTES)throw Error('这份 PDF 超过 128 MB 的本地文字读取上限，请使用较小的 PDF。');
  return {attachment:{...a},sha256:value.sha256,bytes:value.bytes};
}
function sameMetadata(a:StoredPdf,b:StoredPdf):boolean{
  const x=a.attachment,y=b.attachment;
  return a.sha256===b.sha256&&a.bytes===b.bytes&&x.sourceDocumentId===y.sourceDocumentId&&x.attachmentDocumentId===y.attachmentDocumentId&&
    x.assetPath===y.assetPath&&x.fileName===y.fileName&&x.primary===y.primary;
}
function pageText(value:{items:unknown[]}):string{
  if(!value||!Array.isArray(value.items))throw Error('PDF 页面的文字结构无法完整解析。');
  let text='';
  for(const item of value.items){
    if(!record(item)||typeof item.str!=='string')throw Error('PDF 页面的文字结构无法完整解析。');
    // PDF.js already emits layout spaces. Joining with extra spaces breaks CJK glyph runs.
    text+=item.str.replace(/\r\n?/g,'\n').replace(/\u0000/g,'');
    if(item.hasEOL&&!text.endsWith('\n'))text+='\n';
    if(text.length>MAX_PDF_AI_TEXT)throw budget();
  }
  return text.trim()?text:'';
}

/** Read-only PDF text layer. Each operation checks the registered raw bytes; no OCR or persistent text cache. */
export class ReaderPdfTextService {
  private readonly request:typeof fetch;
  private readonly loadPdfJs:()=>Promise<ReaderPdfJsModule>;
  private readonly active=new Set<AbortController>();
  private disposed=false;
  constructor(private readonly options:ReaderPdfTextOptions){
    if(typeof options.verifySource!=='function')throw Error('PDF AI 阅读缺少 Work 资料归属核验。');
    this.request=options.request??((input,init)=>globalThis.fetch(input,init));this.loadPdfJs=options.loadPdfJs??hostPdfJs;
  }
  dispose():void{this.disposed=true;for(const controller of this.active)controller.abort();this.active.clear();}
  private check(signal:AbortSignal):void{if(this.disposed||signal.aborted)throw cancelled();}
  private async operation<T>(external:AbortSignal|undefined,run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    if(this.disposed||external?.aborted)throw cancelled();
    const controller=new AbortController(),signal=controller.signal;this.active.add(controller);
    const abort=()=>controller.abort();external?.addEventListener('abort',abort,{once:true});
    let rejectAbort!:()=>void;
    const interrupted=new Promise<never>((_resolve,reject)=>{rejectAbort=()=>reject(cancelled());signal.addEventListener('abort',rejectAbort,{once:true});});
    const timer=setTimeout(abort,120000);
    try{return await Promise.race([run(signal),interrupted]);}
    finally{clearTimeout(timer);external?.removeEventListener('abort',abort);signal.removeEventListener('abort',rejectAbort);this.active.delete(controller);controller.abort();}
  }
  private async stored(workId:string,sourceId:string,signal:AbortSignal):Promise<StoredPdf>{
    this.check(signal);
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId))throw Error('PDF 的 Work 或资料身份无效。');
    await this.options.verifySource(workId,sourceId);this.check(signal);
    if(!this.options.library.readPdfForAi)throw Error('当前 Reader 无法核验 PDF 的原件摘要。');
    const stored=metadata(await this.options.library.readPdfForAi(sourceId),sourceId);this.check(signal);return stored;
  }
  private async bytes(stored:StoredPdf,signal:AbortSignal):Promise<Uint8Array>{
    const response=await this.request(pdfAssetUrl(stored.attachment.assetPath),{method:'GET',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal});
    this.check(signal);
    if(response.status!==200||response.redirected||response.type==='opaqueredirect'||!response.body)throw Error('思源 PDF 原件暂不可读取，请检查本地附件。');
    const declared=response.headers.get('content-length');
    if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==stored.bytes))throw Error('PDF 原件字节大小已变化，请核对本地附件。');
    const bytes=new Uint8Array(stored.bytes),reader=response.body.getReader();let offset=0;
    try{
      for(;;){
        const chunk=await reader.read();this.check(signal);if(chunk.done)break;
        if(offset+chunk.value.byteLength>bytes.byteLength)throw Error('PDF 原件字节大小已变化，未读取不完整资料。');
        bytes.set(chunk.value,offset);offset+=chunk.value.byteLength;
      }
      if(offset!==stored.bytes)throw Error('PDF 原件读取不完整或字节大小已变化。');
    }finally{try{void reader.cancel().catch(()=>{});reader.releaseLock();}catch{/* an aborted request may retain its pending read */}}
    if(await digest(bytes)!==stored.sha256)throw Error('PDF 原件内容摘要与已登记的 SHA-256 不符，未使用变化后的资料。');
    this.check(signal);
    if(!/^%PDF-[12]\.\d$/.test(String.fromCharCode(...bytes.slice(0,8))))throw Error('PDF 原件格式损坏，无法解析文字。');
    return bytes;
  }
  private async document<T>(bytes:Uint8Array,signal:AbortSignal,run:(doc:ReaderPdfJsDocument)=>Promise<T>):Promise<T>{
    const pdfjs=await this.loadPdfJs();this.check(signal);
    let task:ReaderPdfJsLoadingTask;
    try{task=pdfjs.getDocument({data:bytes,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
      cMapUrl:pdfRoot+'cmaps/',cMapPacked:true,standardFontDataUrl:pdfRoot+'standard_fonts/',wasmUrl:pdfRoot+'wasm/',
      useWorkerFetch:true,stopAtErrors:true,enableXfa:false,verbosity:0});}
    catch(cause){throw Error('PDF 格式损坏或解析器无法读取这份原件。',{cause});}
    let destroyed=false;
    const destroy=()=>{if(destroyed)return Promise.resolve();destroyed=true;try{return task.destroy().catch(()=>{});}catch{return Promise.resolve();}};
    const abort=()=>{void destroy();};signal.addEventListener('abort',abort,{once:true});
    try{
      let doc:ReaderPdfJsDocument;
      try{doc=await task.promise;}catch(cause){
        this.check(signal);if(record(cause)&&cause.name==='PasswordException')throw encrypted();
        throw Error('PDF 格式损坏或无法完整解析文字，未使用不完整资料。',{cause});
      }
      this.check(signal);
      if(!Number.isSafeInteger(doc.numPages)||doc.numPages<1)throw Error('PDF 的物理页数无法完整核验。');
      if(await doc.getPermissions()!==null)throw encrypted();
      this.check(signal);return await run(doc);
    }finally{signal.removeEventListener('abort',abort);await destroy();}
  }
  private async read<T>(workId:string,sourceId:string,signal:AbortSignal,run:(info:ReaderPdfTextInfo,doc:ReaderPdfJsDocument)=>Promise<T>):Promise<T>{
    const before=await this.stored(workId,sourceId,signal),bytes=await this.bytes(before,signal);
    const result=await this.document(bytes,signal,doc=>run({...before.attachment,workId,sha256:before.sha256,bytes:before.bytes,pageCount:doc.numPages},doc));
    const after=await this.stored(workId,sourceId,signal);
    if(!sameMetadata(before,after))throw changed();this.check(signal);return result;
  }
  inspect(workId:string,sourceId:string,options:Cancellation={}):Promise<ReaderPdfTextInfo>{
    return this.operation(options.signal,signal=>this.read(workId,sourceId,signal,async info=>Object.freeze(info)));
  }
  capture(workId:string,sourceId:string,options:PageRange&Cancellation):Promise<ReaderPdfTextSnapshot>{
    const {fromPage,toPage,signal}=options;
    return this.operation(signal,async current=>{
      checkRange({fromPage,toPage});
      return this.read(workId,sourceId,current,async(info,doc)=>{
        checkRange({fromPage,toPage},info.pageCount);
        const pages:ReaderPdfTextPage[]=[],emptyPages:number[]=[];let text='';
        for(let number=fromPage;number<=toPage;number++){
          this.check(current);let page:ReaderPdfJsPage|undefined,plain:string;
          try{page=await doc.getPage(number);plain=pageText(await page.getTextContent({includeMarkedContent:false,disableNormalization:false}));}
          catch(cause){this.check(current);if(cause instanceof Error&&cause.message.includes('60000'))throw cause;
            throw Error('PDF 第 '+number+' 页文字无法完整解析，请检查原件或更换页码范围。',{cause});}
          finally{page?.cleanup?.();}
          this.check(current);
          text+=(pages.length?'\n\n':'')+'[PDF 第 '+number+' 页]\n';const start=text.length;
          text+=plain;if(text.length>MAX_PDF_AI_TEXT)throw budget();
          pages.push(Object.freeze({page:number,start,end:text.length,text:plain}));if(!plain.trim())emptyPages.push(number);
        }
        if(emptyPages.length===pages.length)throw Error('所选 PDF 页面没有可提取文字，可能是扫描件或图片；当前不支持 OCR。');
        const textDigest=await digest(text);this.check(current);
        return Object.freeze({...info,fromPage,toPage,text,textDigest,pages:Object.freeze(pages),emptyPages:Object.freeze(emptyPages)});
      });
    });
  }
  async revalidate(snapshot:ReaderPdfTextSnapshot,options:Cancellation={}):Promise<void>{
    // Re-extraction also protects callers which reconstructed or copied the snapshot before saving.
    if(!snapshot||typeof snapshot.text!=='string'||snapshot.text.length>MAX_PDF_AI_TEXT||!Array.isArray(snapshot.pages)||
      !Array.isArray(snapshot.emptyPages)||typeof snapshot.textDigest!=='string'||!hashPattern.test(snapshot.textDigest))throw changed();
    const live=await this.capture(snapshot.workId,snapshot.sourceDocumentId,{fromPage:snapshot.fromPage,toPage:snapshot.toPage,signal:options.signal});
    const fields:(keyof ReaderPdfTextSnapshot)[]=['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','primary','sha256','bytes','pageCount',
      'fromPage','toPage','text','textDigest'];
    if(fields.some(key=>snapshot[key]!==live[key])||JSON.stringify(snapshot.pages)!==JSON.stringify(live.pages)||
      JSON.stringify(snapshot.emptyPages)!==JSON.stringify(live.emptyPages))throw changed();
  }
}
export type ReaderPdfTextPort=Pick<ReaderPdfTextService,'inspect'|'capture'|'revalidate'>;
