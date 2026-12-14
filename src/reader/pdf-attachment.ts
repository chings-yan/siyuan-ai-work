import {digestPdfStream} from './byte-digest.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderKernelPort} from './kernel.ts';
import type {ReaderSourceIdentity} from './types.ts';

export type ReaderPdfAttachment = {
  sourceDocumentId:string; attachmentDocumentId:string; assetPath:string; fileName:string; primary?:boolean;
};
export type ReaderPdfPageReference = {attachment:ReaderPdfAttachment;page:number};
export type ReaderPdfLocation = Pick<ReaderPdfAttachment,'attachmentDocumentId'|'assetPath'> & {page?:number};
export const PDF_CITATION_ATTR='custom-hermes-reader-pdf-citation';
export const isPdfPageNumber=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
export type PdfFingerprint = {sha256:string; bytes:number; fileName:string};
export interface PdfBinding extends PdfFingerprint {
  sourceDocumentId:string; attachmentDocumentId:string; payloadBlockId:string; linkBlockId:string;
  operationId:string; assetPath:string|null;
}
export type StoredPdf = {attachment:ReaderPdfAttachment; sha256:string; bytes:number; linkBlockId?:string};
export const PDF_PAYLOAD='reader-attachment-v1';
export const PDF_LINK_ATTR='custom-hermes-reader-pdf-link';
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const invalid=()=>Error('共享 PDF 绑定的原生身份或内容不符，请核对资料。');
const PENDING_PRIMARY='reader_primary_pdf_pending';
const UNAVAILABLE_PRIMARY='reader_primary_pdf_unavailable';
export function pendingPrimaryPdf():Error {
  return Object.assign(Error('这份 PDF 资料尚未导入完成。请返回工作区的「资料」，点击「添加 PDF」并重新选择同一个文件。'),{code:PENDING_PRIMARY});
}
export function isPendingPrimaryPdf(error:unknown):boolean {return record(error)&&error.code===PENDING_PRIMARY;}
export function unavailablePrimaryPdf(cause?:unknown):Error {
  return Object.assign(Error('这份 PDF 原件的思源资源或链接无法核验。请在思源中检查并恢复原附件文件和链接。',{cause}),{code:UNAVAILABLE_PRIMARY});
}
export function isUnavailablePrimaryPdf(error:unknown):boolean {return record(error)&&error.code===UNAVAILABLE_PRIMARY;}
export class MissingPdfAsset extends Error {
  constructor(readonly assetPath:string){super('思源中找不到已上传的 PDF 资源。');}
}
const validBytes=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const validHash=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const unsafeControl=/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/;

export function isPdfFileName(value:unknown):value is string {
  return typeof value==='string'&&value.length<=255&&/\.pdf$/i.test(value)&&!!value.slice(0,-4).trim()&&
    !unsafeControl.test(value)&&!/[\\/]/.test(value)&&!/^[a-z]:/i.test(value);
}

/** The stored value is SiYuan's raw managed path. Encode each component exactly once. */
export function pdfAssetUrl(assetPath:string):string {
  if(typeof assetPath!=='string'||assetPath.length>4096||!assetPath.startsWith('assets/')||!/\.pdf$/i.test(assetPath)||
     unsafeControl.test(assetPath)||/[\\?#:]/.test(assetPath)||/%[\da-f]{2}/i.test(assetPath))throw Error('PDF 资源路径不是有效的思源 assets 链接。');
  const segments=assetPath.split('/');
  if(segments.some(s=>!s.trim()||s.trimEnd()==='.'||s.trimEnd()==='..'))throw Error('PDF 资源路径包含无效目录。');
  return '/'+segments.map(part=>encodeURIComponent(part).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())).join('/');
}

export function pdfPageHref(attachment:ReaderPdfAttachment,page:number):string {
  if(!isPdfPageNumber(page))throw Error('请输入有效的 PDF 正整数页码。');
  return pdfAssetUrl(attachment.assetPath).slice(1)+'#page='+page;
}

const fingerprints=new WeakMap<File,Promise<PdfFingerprint>>();
export function fingerprintPdf(file:File):Promise<PdfFingerprint> {
  if(!file||!isPdfFileName(file.name)||!validBytes(file.size)||typeof file.arrayBuffer!=='function'||
     !['','application/pdf','application/x-pdf','application/octet-stream'].includes(file.type?.toLowerCase()))return Promise.reject(Error('请选择一个本地 PDF 文件。'));
  const known=fingerprints.get(file);
  if(known)return known;
  const fingerprint=(async()=>{
    const header=new Uint8Array(await file.slice(0,8).arrayBuffer());
    if(!/^%PDF-[12]\.\d$/.test(String.fromCharCode(...header)))throw Error('文件开头没有有效的 PDF 标识。');
    if(file.size>1024*1024&&typeof file.stream==='function'){
      const sha256=await digestPdfStream(file.stream(),file.size);
      return Object.freeze({sha256,bytes:file.size,fileName:file.name});
    }
    const content=await file.arrayBuffer();
    if(content.byteLength!==file.size)throw Error('PDF 文件读取不完整，请重新选择。');
    const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',content)),byte=>byte.toString(16).padStart(2,'0')).join('');
    return Object.freeze({sha256,bytes:file.size,fileName:file.name});
  })();
  fingerprints.set(file,fingerprint);
  void fingerprint.catch(()=>fingerprints.delete(file));
  return fingerprint;
}

export function parsePdfBinding(raw:unknown,owner:ReaderSourceIdentity):PdfBinding {
  if(!record(raw)||raw.sourceDocumentId!==owner.sourceDocumentId||!validHash(raw.sha256)||!validBytes(raw.bytes)||!isPdfFileName(raw.fileName)||
     typeof raw.operationId!=='string'||!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(raw.operationId))throw invalid();
  const ids=[raw.attachmentDocumentId,raw.payloadBlockId,raw.linkBlockId];
  const taken=[owner.sourceDocumentId,owner.containerId,owner.notesDocumentId,owner.outlineMapDocumentId,...owner.workspaces.flatMap(w=>[w.workspaceId,...w.aiMapDocumentIds])];
  if(!ids.every(isValidDocumentRootId)||new Set(ids).size!==ids.length||ids.some(id=>taken.includes(id)))throw invalid();
  if(raw.assetPath!==null){if(typeof raw.assetPath!=='string')throw invalid();pdfAssetUrl(raw.assetPath);}
  return raw as unknown as PdfBinding;
}

export function pdfMetadata(binding:PdfBinding):Record<string,unknown> {
  return {schemaVersion:1,sourceDocumentId:binding.sourceDocumentId,documentId:binding.attachmentDocumentId,
    resourceId:binding.attachmentDocumentId,assetPath:binding.assetPath,name:binding.fileName,mime:'application/pdf',
    bytes:binding.bytes,sha256:binding.sha256,linkBlockId:binding.linkBlockId,state:'bound'};
}
export function readPdfMetadata(raw:unknown,sourceDocumentId:string,attachmentDocumentId:string):StoredPdf {
  if(!record(raw)||raw.schemaVersion!==1||raw.state!=='bound'||raw.sourceDocumentId!==sourceDocumentId||raw.documentId!==attachmentDocumentId||
     typeof raw.resourceId!=='string'||!raw.resourceId.trim()||raw.mime!=='application/pdf'||!validBytes(raw.bytes)||!validHash(raw.sha256)||
     !isPdfFileName(raw.name)||typeof raw.assetPath!=='string'||(Object.hasOwn(raw,'linkBlockId')&&!isValidDocumentRootId(raw.linkBlockId)))throw invalid();
  pdfAssetUrl(raw.assetPath);
  return {attachment:{sourceDocumentId,attachmentDocumentId,assetPath:raw.assetPath,fileName:raw.name},bytes:raw.bytes,sha256:raw.sha256,
    ...(isValidDocumentRootId(raw.linkBlockId)?{linkBlockId:raw.linkBlockId}:{})};
}

function receiptPath(value:unknown,name:string):string {
  if(!record(value)||!record(value.succMap)||Object.keys(value.succMap).length!==1||!Object.hasOwn(value.succMap,name)||
     [value.errFiles,value.failedFiles].some(errors=>errors!=null&&(!Array.isArray(errors)||errors.length)))throw Error('思源未确认这份 PDF 的上传结果。');
  const path=value.succMap[name];
  if(typeof path!=='string')throw invalid();
  if(value.succFiles!==undefined){
    const row=Array.isArray(value.succFiles)&&value.succFiles.length===1?value.succFiles[0]:null;
    if(!record(row)||row.name!==name||row.index!==0||row.path!==path)throw Error('思源的 PDF 上传回执不一致。');
  }
  pdfAssetUrl(path);return path;
}

/** A persisted operation name identifies the binary even when the upload acknowledgement was lost. */
export async function stagePdf(kernel:ReaderKernelPort,binding:PdfBinding,file:File,resuming:boolean,authorize:()=>Promise<void>,checkCurrent:()=>void,missingPath?:string):Promise<string>{
  if(!kernel.uploadPdf||!kernel.verifyPdf)throw Error('当前宿主不支持思源 PDF 上传。');
  const stem='reader-pdf-'+binding.operationId,name=stem+'.pdf';
  let path=binding.assetPath===missingPath?null:binding.assetPath;
  if(!path&&resuming){
    const limit=missingPath?3:2;
    const rows=await kernel.call('/api/search/searchAsset',{k:stem,exts:['pdf'],page:1,pageSize:limit,includeMetadata:false,
      match:{field:'name',mode:'prefix',value:stem}});
    if(!Array.isArray(rows)||rows.length>=limit)throw Error('未能唯一核验上次上传的 PDF 资源。');
    for(const row of rows){
      if(!record(row)||typeof row.path!=='string')throw Error('上次上传的 PDF 资源名不符。');
      pdfAssetUrl(row.path);
      // SiYuan highlights and can truncate hName. Only the raw basename identifies the upload.
      const leaf=row.path.split('/').at(-1)!,prefix=stem+'-';
      if(leaf!==name&&!(leaf.startsWith(prefix)&&leaf.endsWith('.pdf')&&isValidDocumentRootId(leaf.slice(prefix.length,-4))))throw Error('上次上传的 PDF 资源名不符。');
      if(row.path===missingPath)continue;
      if(path)throw Error('未能唯一核验上次上传的 PDF 资源。');
      path=row.path;
    }
  }
  if(!path){await authorize();path=receiptPath(await kernel.uploadPdf(binding.sourceDocumentId,file,name),name);}
  checkCurrent();await kernel.verifyPdf(path,file);
  return path;
}
