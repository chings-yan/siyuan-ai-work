import {PdfRangeIndex,type PdfTransportFactory} from './pdf-ranges.ts';
import {digestPdfStream} from './byte-digest.ts';
import {renderPdfOcrPage} from './pdf-raster.ts';
import {TESSERACT_IMAGE_BUDGET,type ReaderPdfOcrPort} from './pdf-ocr.ts';
import type {StoragePort} from '../work/store.ts';
import {assembleDocument,readDocumentPage,saveDocumentPage,type ReaderPdfDocument,type ReaderPdfDocumentPage} from './pdf-document.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderLibraryPort} from './contracts.ts';
import {isPdfFileName,pdfAssetUrl,type StoredPdf} from './pdf-attachment.ts';

export const MAX_PDF_OCR_PAGES=20;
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
async function digest(value:string):Promise<string>{
  const bytes=new TextEncoder().encode(value);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
export interface ReaderPdfTextInfo {
  workId:string;sourceDocumentId:string;attachmentDocumentId:string;assetPath:string;fileName:string;primary?:boolean;
  sha256:string;bytes:number;pageCount:number;
}
/** start/end are UTF-16 indexes into snapshot.text, excluding the physical-page marker. */
export interface ReaderPdfTextPage {page:number;start:number;end:number;text:string}
export interface ReaderPdfTextSnapshot extends ReaderPdfTextInfo {
  fromPage:number;toPage:number;text:string;textDigest:string;pages:readonly ReaderPdfTextPage[];emptyPages:readonly number[];ocrPages?:readonly number[];
}
/** Coverage detects missing text layers; it is not an OCR or semantic accuracy score. */
export function checkedPdfTextCoverage(pages:readonly ReaderPdfTextPage[]){
  const emptyPages=pages.filter(page=>!page.text.trim()).map(page=>page.page);
  const textPages=pages.length-emptyPages.length;
  if(!textPages)throw Error('所选 PDF 页面没有可提取文字，可能是扫描件或图片；可点击「OCR 识别所选页」。');
  if(emptyPages.length>textPages)throw Error('所选 '+pages.length+' 页中，'+emptyPages.length+' 页没有可提取文字，仅 '+textPages+
    ' 页有文字，无法代表所选内容。请缩小到有文字的正文页；扫描件请点击「OCR 识别所选页」。');
  return {emptyPages,textPages,characters:pages.reduce((sum,page)=>sum+page.text.length,0)};
}
export interface ReaderPdfJsPage {
  getTextContent(options?:Record<string,unknown>):Promise<{items:unknown[]}>;
  getOperatorList?():Promise<{fnArray:ArrayLike<number>;argsArray?:ArrayLike<unknown>}>;
  getViewport?(options:{scale:number}):{width:number;height:number};
  render?(options:Record<string,unknown>):{promise:Promise<unknown>;cancel():void};
  cleanup?():unknown;
}
export interface ReaderPdfJsDocument {
  numPages:number;getPage(page:number):Promise<ReaderPdfJsPage>;getPermissions():Promise<number[]|null>;
}
export interface ReaderPdfJsLoadingTask {promise:Promise<ReaderPdfJsDocument>;destroy():Promise<void>}
export interface ReaderPdfJsModule {PDFDataRangeTransport?:PdfTransportFactory;getDocument(options:Record<string,unknown>):ReaderPdfJsLoadingTask;GlobalWorkerOptions:{workerSrc:string};OPS?:Record<string,number>}
export interface ReaderPdfTextOptions {
  library:Pick<ReaderLibraryPort,'readPdfForAi'>;
  storage?:StoragePort;
  /** Reader Work accepts both descendants and explicit references; its existing authority decides membership. */
  verifySource:(workId:string,sourceId:string)=>Promise<unknown>;
  request?:typeof fetch;
  ocr?:ReaderPdfOcrPort;
  document?:Document;
  renderPage?:typeof renderPdfOcrPage;
  loadPdfJs?:()=>Promise<ReaderPdfJsModule>;
}
type Cancellation={signal?:AbortSignal};
type PageRange={fromPage:number;toPage:number};
export interface ReaderPdfOcrProgress {page:number;completed:number;total:number;cached:boolean;stage?:'cache'|'text'|'render'|'ocr'|'save'|'ready'}
export type ReaderPdfRecognizeOptions=PageRange&Cancellation&{onProgress?:(progress:ReaderPdfOcrProgress)=>void};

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

/** Verified PDF material. Reads never start OCR; explicit recognition writes only derived page assets/cache. */
export class ReaderPdfTextService {
  private readonly request:typeof fetch;
  private readonly loadPdfJs:()=>Promise<ReaderPdfJsModule>;
  private readonly active=new Set<AbortController>();
  // No file bytes, text, native handles or authorization decisions survive a read.
  private pageIndex?:{workId:string;stored:StoredPdf;count:number};
  private disposed=false;
  constructor(private readonly options:ReaderPdfTextOptions){
    if(typeof options.verifySource!=='function')throw Error('PDF AI 阅读缺少 Work 资料归属核验。');
    this.request=options.request??((input,init)=>globalThis.fetch(input,init));this.loadPdfJs=options.loadPdfJs??hostPdfJs;
  }
  get localOcr():ReaderPdfOcrPort|undefined{return this.options.ocr;}
  dispose():void{this.disposed=true;this.pageIndex=undefined;for(const controller of this.active)controller.abort();this.active.clear();}
  private check(signal:AbortSignal):void{if(this.disposed||signal.aborted)throw cancelled();}
  private async operation<T>(external:AbortSignal|undefined,run:(signal:AbortSignal)=>Promise<T>,timeout=120000):Promise<T>{
    if(this.disposed||external?.aborted)throw cancelled();
    const controller=new AbortController(),signal=controller.signal;this.active.add(controller);
    const abort=()=>controller.abort();external?.addEventListener('abort',abort,{once:true});
    let rejectAbort!:()=>void;
    const interrupted=new Promise<never>((_resolve,reject)=>{rejectAbort=()=>reject(cancelled());signal.addEventListener('abort',rejectAbort,{once:true});});
    const timer=setTimeout(abort,timeout);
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
  private async verifyBytes(stored:StoredPdf,signal:AbortSignal,retain:boolean,sparse:boolean):Promise<Uint8Array|PdfRangeIndex|undefined>{
    const response=await this.request(pdfAssetUrl(stored.attachment.assetPath),{method:'GET',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal});
    this.check(signal);
    if(response.status!==200||response.redirected||response.type==='opaqueredirect'||!response.body)throw Error('思源 PDF 原件暂不可读取，请检查本地附件。');
    const declared=response.headers.get('content-length');
    if(declared!==null&&(!/^\d+$/.test(declared)||Number(declared)!==stored.bytes))throw Error('PDF 原件字节大小已变化，请核对本地附件。');
    const ranges=sparse&&response.headers.get('accept-ranges')==='bytes'&&!response.headers.has('content-encoding')?new PdfRangeIndex(stored.bytes):undefined;
    const bytes=retain&&!ranges?new Uint8Array(stored.bytes):undefined;
    const sha=await digestPdfStream(response.body,stored.bytes,bytes,signal,ranges?.append);
    this.check(signal);
    if(sha!==stored.sha256)throw Error('PDF 原件内容摘要与已登记的 SHA-256 不符，未使用变化后的资料。');
    return ranges??bytes;
  }
  private async document<T>(pdfjs:ReaderPdfJsModule,source:Record<string,unknown>,signal:AbortSignal,run:(doc:ReaderPdfJsDocument,ops?:Record<string,number>)=>Promise<T>):Promise<T>{
    this.check(signal);
    let task:ReaderPdfJsLoadingTask;
    try{task=pdfjs.getDocument({...source,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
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
      this.check(signal);return await run(doc,pdfjs.OPS);
    }finally{signal.removeEventListener('abort',abort);await destroy();}
  }
  private async verified<T>(workId:string,sourceId:string,signal:AbortSignal,
      request:{info:(info:ReaderPdfTextInfo)=>Promise<T>}|{sparse:boolean;pages:(info:ReaderPdfTextInfo,doc:ReaderPdfJsDocument,ops?:Record<string,number>)=>Promise<T>}):Promise<T>{
    const before=await this.stored(workId,sourceId,signal);
    const index=this.pageIndex;
    // Page count and PDF permissions are properties of the exact, immutable bytes
    // parsed by PDF.js. Check all bytes again even when only page metadata is used.
    const cached='info' in request&&index?.workId===workId&&sameMetadata(before,index.stored)?index.count:undefined;
    const sparse=cached===undefined&&before.bytes>=8*1024*1024&&('info' in request||request.sparse);
    const module=sparse?await this.loadPdfJs():undefined;
    this.check(signal);
    const bytes=await this.verifyBytes(before,signal,cached===undefined,typeof module?.PDFDataRangeTransport==='function');
    const info=(pageCount:number)=>({...before.attachment,workId,sha256:before.sha256,bytes:before.bytes,pageCount});
    let count=cached;
    let result:T;
    if(cached!==undefined&&'info' in request){
      result=await request.info(info(cached));
    }else{
      const pdfjs=module??await this.loadPdfJs();
      this.check(signal);
      const ranges=bytes instanceof PdfRangeIndex?bytes.open(pdfjs.PDFDataRangeTransport!,pdfAssetUrl(before.attachment.assetPath),before.sha256,this.request,signal):undefined;
      try{
        const parsed=this.document(pdfjs,ranges?.source??{data:bytes},signal,(doc,ops)=>{
          count=doc.numPages;
          return 'info' in request?request.info(info(count)):request.pages(info(count),doc,ops);
        });
        result=await (ranges?Promise.race([parsed,ranges.failure]):parsed);
      }finally{ranges?.close();}
    }
    const after=await this.stored(workId,sourceId,signal);
    if(!sameMetadata(before,after))throw changed();
    this.check(signal);
    if(count!==undefined)this.pageIndex={workId,stored:before,count};
    return result;
  }
  private read<T>(workId:string,sourceId:string,signal:AbortSignal,run:(info:ReaderPdfTextInfo,doc:ReaderPdfJsDocument,ops?:Record<string,number>)=>Promise<T>,sparse=false):Promise<T>{
    return this.verified(workId,sourceId,signal,{pages:run,sparse});
  }
  inspect(workId:string,sourceId:string,options:Cancellation={}):Promise<ReaderPdfTextInfo>{
    return this.operation(options.signal,signal=>this.verified(workId,sourceId,signal,{info:async info=>Object.freeze(info)}));
  }
  /** Whole-file preparation. Per-call resource bounds do not become a user-selected page boundary. */
  prepareDocument(workId:string,sourceId:string,options:Cancellation&{expected?:ReaderPdfTextInfo;onProgress?:(p:ReaderPdfOcrProgress)=>void}={}):Promise<ReaderPdfDocument>{
    // A full traversal can decode every embedded image. Use a single verified
    // transferable buffer here rather than re-fetch all pages through ranges.
    return this.operation(options.signal,signal=>this.read(workId,sourceId,signal,async(info,doc,ops)=>{
      if(options.expected&&(['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','primary','sha256','bytes','pageCount'] as const).some(k=>info[k]!==options.expected![k]))throw changed();
      const storage=this.options.storage;if(!storage)throw Error('当前宿主尚未提供全文准备存储。');
      const pages:ReaderPdfDocumentPage[]=[];let characters=0,consuming=1;
      type Prepared={cached?:ReaderPdfDocumentPage;plain?:string;method?:ReaderPdfDocumentPage['method'];image?:Blob;reused:boolean};
      // Small, read-only checkpoints have their own window. They must never
      // increase the number of decoded pages or issue speculative OCR writes.
      const windowSize=8;
      type Checkpoint={value:ReaderPdfDocumentPage|null}|{error:unknown};
      const checkpoints=new Map<number,Promise<Checkpoint>>();
      const preload=(number:number)=>{
        if(number<=info.pageCount)checkpoints.set(number,readDocumentPage(storage,info.sha256,number)
          .then(value=>({value}),error=>({error})));
      };
      for(let i=1;i<=windowSize;i++)preload(i);
      // Only the current page and its successor may be decoded/rasterized. OCR
      // itself stays serial: native providers can already use every CPU core.
      // Prefetch never writes an asset or cache, so cancellation cannot publish a late page.
      const prepare=async(number:number):Promise<Prepared>=>{
        this.check(signal);
        const progress=(stage:NonNullable<ReaderPdfOcrProgress['stage']>,cached=false)=>{
          if(number===consuming)options.onProgress?.({page:number,completed:number-1,total:info.pageCount,cached,stage});this.check(signal);
        };
        progress('cache');
        const entry=await checkpoints.get(number)!;this.check(signal);
        if('error' in entry)throw entry.error;
        if(entry.value)return {cached:entry.value,reused:true};
          let page:ReaderPdfJsPage|undefined;
          try{
            // The selected-page path already has verified OCR. Do not decode an image
            // or walk the entire Work again before consulting the same immutable cache.
            const known=await this.options.ocr?.read({sha256:info.sha256,page:number},{signal});this.check(signal);
            let plain='';
            let method:ReaderPdfDocumentPage['method']='text';
            if(known?.text.trim()){plain=known.text;method='ocr';progress('cache',true);return {plain,method,reused:true};}
            else{
              // Decode only bytes from the verified original. Prefetch is
              // read-only; its fresh authority check belongs at the commit boundary,
              // not both before rasterization and again before writing the same page.
              progress('text');
              page=await doc.getPage(number);this.check(signal);
              plain=pageText(await page.getTextContent({includeMarkedContent:false,disableNormalization:false}));this.check(signal);
              let raster=false;let scan;
              if(plain.trim().length<120&&page.getOperatorList&&ops){
                const operations=await page.getOperatorList();this.check(signal);
                if(!plain.trim())scan={ops,list:operations};
                const images=new Set(['paintImageXObject','paintInlineImageXObject','paintImageMaskXObject','paintImageXObjectRepeat'].map(n=>ops[n]).filter(n=>n!==undefined));
                raster=Array.from(operations.fnArray).some(n=>images.has(n));
              }
              if(!plain.trim()||raster||plain.includes('\ufffd')){
                const ocr=this.options.ocr;if(!ocr)throw Error('扫描页需要本地 OCR，请先在思源设置中启用。');
                const status=await ocr.status({signal});this.check(signal);if(!status.available)throw Error(status.message);
                progress('render');
                const image=await (this.options.renderPage??renderPdfOcrPage)(page,signal,this.options.document,status.provider==='tesseract'?{maxBytes:TESSERACT_IMAGE_BUDGET,scan}:{});
                this.check(signal);return {image,reused:false};
              }
            }
            return {plain,method,reused:false};
          }catch(error){this.check(signal);throw Error('PDF 第 '+number+' 页未完成：'+(error instanceof Error?error.message:'本地读取失败。'),{cause:error});}
          finally{page?.cleanup?.();}
      };
      // Attach rejection handlers immediately: a future page may fail before
      // the current OCR returns. Consume errors in physical-page order.
      const pending=new Map<number,Promise<{value:Prepared}|{error:unknown}>>();
      const schedule=(page:number)=>{if(page<=info.pageCount)pending.set(page,prepare(page).then(value=>({value}),error=>({error})));};
      schedule(1);schedule(2);
      for(let number=1;number<=info.pageCount;number++){
        consuming=number;this.check(signal);
        const prepared=await pending.get(number)!;this.check(signal);
        if('error' in prepared)throw prepared.error;
        const {value}=prepared;let cached=value.cached;
        if(!cached){
          try{
            // Validate every newly extracted page immediately before the first write:
            // the OCR image for scans, or the page checkpoint for native text. A
            // prefetched page must not retain authority from before the previous OCR.
            if(!value.reused){await this.checkDocumentBinding(info,{signal});this.check(signal);}
            let plain=value.plain??'',method=value.method??'text';
            if(value.image){
              options.onProgress?.({page:number,completed:number-1,total:info.pageCount,cached:false,stage:'ocr'});this.check(signal);
              const result=await this.options.ocr!.recognize({sha256:info.sha256,page:number},value.image,{signal});this.check(signal);
              plain=result.text;method=plain.trim()?'ocr':'no-text';
            }
            cached={page:number,text:plain,textDigest:await digest(plain),method};this.check(signal);
            options.onProgress?.({page:number,completed:number-1,total:info.pageCount,cached:value.reused,stage:'save'});this.check(signal);
            await saveDocumentPage(storage,info.sha256,cached);this.check(signal);
          }catch(error){this.check(signal);throw Error('PDF 第 '+number+' 页未完成：'+(error instanceof Error?error.message:'本地读取失败。'),{cause:error});}
        }
        pages.push(cached);characters+=cached.text.length;
        if(characters>10000000)throw Error('资料文字规模超过本地处理预算，已完成页已保留；没有截断后继续分析。');
        options.onProgress?.({page:number,completed:number,total:info.pageCount,cached:value.reused,stage:'ready'});this.check(signal);
        this.check(signal);
        checkpoints.delete(number);preload(number+windowSize);
        pending.delete(number);schedule(number+2);
      }
      const assembled=await assembleDocument(info,pages);this.check(signal);return assembled;
    }),24*60*60*1000);
  }
  readPreparedDocument(workId:string,sourceId:string,options:Cancellation={}):Promise<ReaderPdfDocument|null>{
    return this.operation(options.signal,signal=>this.verified(workId,sourceId,signal,{info:async info=>{
      const storage=this.options.storage;if(!storage)return null;
      const pages:ReaderPdfDocumentPage[]=[];
      for(let number=1;number<=info.pageCount;number+=8){
        this.check(signal);
        const batch=await Promise.all(Array.from({length:Math.min(8,info.pageCount-number+1)},(_,i)=>readDocumentPage(storage,info.sha256,number+i)));
        this.check(signal);if(batch.some(p=>!p))return null;pages.push(...batch as ReaderPdfDocumentPage[]);
      }
      return assembleDocument(info,pages);
    }}));
  }
  async checkDocumentBinding(info:ReaderPdfTextInfo,options:Cancellation={}):Promise<void>{
    return this.operation(options.signal,async signal=>{
      const current=await this.stored(info.workId,info.sourceDocumentId,signal);
      if(current.sha256!==info.sha256||current.bytes!==info.bytes||current.attachment.attachmentDocumentId!==info.attachmentDocumentId||
        current.attachment.assetPath!==info.assetPath||current.attachment.fileName!==info.fileName)throw changed();
    });
  }
  capture(workId:string,sourceId:string,options:PageRange&Cancellation):Promise<ReaderPdfTextSnapshot>{
    const {fromPage,toPage,signal}=options;
    return this.operation(signal,async current=>{
      checkRange({fromPage,toPage});
      return this.read(workId,sourceId,current,async(info,doc)=>{
        checkRange({fromPage,toPage},info.pageCount);
        const pages:ReaderPdfTextPage[]=[],emptyPages:number[]=[],ocrPages:number[]=[];let text='';
        for(let number=fromPage;number<=toPage;number++){
          this.check(current);let page:ReaderPdfJsPage|undefined,plain:string;
          try{
            const cached=await this.options.ocr?.read({sha256:info.sha256,page:number},{signal:current});this.check(current);
            if(cached?.text.trim()){plain=cached.text;ocrPages.push(number);}
            else{page=await doc.getPage(number);plain=pageText(await page.getTextContent({includeMarkedContent:false,disableNormalization:false}));}
          }
          catch(cause){this.check(current);if(cause instanceof Error&&(cause.message.includes('60000')||cause.message.includes('缓存')))throw cause;
            throw Error('PDF 第 '+number+' 页文字无法完整解析，请检查原件或更换页码范围。',{cause});}
          finally{page?.cleanup?.();}
          this.check(current);
          text+=(pages.length?'\n\n':'')+'[PDF 第 '+number+' 页]\n';const start=text.length;
          text+=plain;if(text.length>MAX_PDF_AI_TEXT)throw budget();
          pages.push(Object.freeze({page:number,start,end:text.length,text:plain}));if(!plain.trim())emptyPages.push(number);
        }
        checkedPdfTextCoverage(pages);
        const textDigest=await digest(text);this.check(current);
        return Object.freeze({...info,fromPage,toPage,text,textDigest,pages:Object.freeze(pages),emptyPages:Object.freeze(emptyPages),...(ocrPages.length?{ocrPages:Object.freeze(ocrPages)}:{})});
      },toPage-fromPage+1<=MAX_PDF_OCR_PAGES);
    });
  }
  ocrStatus(options:Cancellation={}){
    return this.operation(options.signal,signal=>this.options.ocr?.status({signal})??Promise.resolve({available:false,message:'当前宿主未提供本地 OCR。'}));
  }
  recognize(workId:string,sourceId:string,options:ReaderPdfRecognizeOptions):Promise<ReaderPdfTextSnapshot>{
    const {fromPage,toPage}=options;
    return this.operation(options.signal,async signal=>{
      checkRange(options);
      const total=toPage-fromPage+1;
      if(total>MAX_PDF_OCR_PAGES)throw Error('每批 OCR 最多 20 页，请选择当前章节的一小段；已完成页会保留，不会截断所选范围。');
      const ocr=this.options.ocr;if(!ocr)throw Error('当前宿主未提供本地 OCR。');
      const recognized=await this.read(workId,sourceId,signal,async(info,doc,ops)=>{
        checkRange(options,info.pageCount);
        for(let number=fromPage;number<=toPage;number++){
          this.check(signal);const key={sha256:info.sha256,page:number};
          const cached=await ocr.read(key,{signal});this.check(signal);
          options.onProgress?.({page:number,completed:number-fromPage,total,cached:!!cached});this.check(signal);
          if(!cached){
            // A long OCR batch must not outlive its Work authority or attachment binding.
            const live=await this.stored(workId,sourceId,signal);
            if(live.sha256!==info.sha256||live.attachment.attachmentDocumentId!==info.attachmentDocumentId||live.attachment.assetPath!==info.assetPath)throw changed();
            let page:ReaderPdfJsPage|undefined;
            try{
              page=await doc.getPage(number);this.check(signal);
              const engine=await ocr.status({signal});this.check(signal);if(!engine.available)throw Error(engine.message);
              let scan;
              if(engine.provider==='tesseract'&&ops&&page.getOperatorList){
                try{scan={ops,list:await page.getOperatorList()};}catch{this.check(signal);}
              }
              this.check(signal);
              const image=await (this.options.renderPage??renderPdfOcrPage)(page,signal,this.options.document,
                engine.provider==='tesseract'?{maxBytes:TESSERACT_IMAGE_BUDGET,scan}:{});this.check(signal);
              await this.options.verifySource(workId,sourceId);this.check(signal);
              await ocr.recognize(key,image,{signal});this.check(signal);
            }catch(error){this.check(signal);throw Error('PDF 第 '+number+' 页识别未完成：'+(error instanceof Error?error.message:'本地 OCR 执行失败。'),{cause:error});}
            finally{page?.cleanup?.();}
          }
          options.onProgress?.({page:number,completed:number-fromPage+1,total,cached:!!cached});this.check(signal);
        }
        return info;
      },true);
      this.check(signal);
      // The ordinary read path validates bytes/ownership and coverage again before granting send authority.
      const captured=await this.capture(workId,sourceId,{fromPage,toPage,signal});
      const fields:(keyof ReaderPdfTextInfo)[]=['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','sha256','bytes','pageCount','primary'];
      if(fields.some(key=>captured[key]!==recognized[key]))throw changed();
      return captured;
    },(MAX_PDF_OCR_PAGES+2)*120000);
  }
  async revalidate(snapshot:ReaderPdfTextSnapshot,options:Cancellation={}):Promise<void>{
    // Re-extraction also protects callers which reconstructed or copied the snapshot before saving.
    if(!snapshot||typeof snapshot.text!=='string'||snapshot.text.length>MAX_PDF_AI_TEXT||!Array.isArray(snapshot.pages)||
      !Array.isArray(snapshot.emptyPages)||typeof snapshot.textDigest!=='string'||!hashPattern.test(snapshot.textDigest))throw changed();
    const live=await this.capture(snapshot.workId,snapshot.sourceDocumentId,{fromPage:snapshot.fromPage,toPage:snapshot.toPage,signal:options.signal});
    const fields:(keyof ReaderPdfTextSnapshot)[]=['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','primary','sha256','bytes','pageCount',
      'fromPage','toPage','text','textDigest'];
    if(fields.some(key=>snapshot[key]!==live[key])||JSON.stringify(snapshot.pages)!==JSON.stringify(live.pages)||
      JSON.stringify(snapshot.emptyPages)!==JSON.stringify(live.emptyPages)||JSON.stringify(snapshot.ocrPages??[])!==JSON.stringify(live.ocrPages??[]))throw changed();
  }
}
export type ReaderPdfTextPort=Pick<ReaderPdfTextService,'inspect'|'capture'|'revalidate'>&Partial<Pick<ReaderPdfTextService,'recognize'|'ocrStatus'>>;
