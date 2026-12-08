import {checkedArticleScope} from './article-whole.ts';
import {checkedPdfMapScope,type PdfPageSpan} from '../../scripts/reader-map-passages.mjs';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import type {ReaderMapScope} from './contracts.ts';

export type WorkMapSourceInput = Exclude<ReaderMapScope,{kind:'selection'}> | {kind:'selection';excerpt:ReaderExcerpt};
export type MapSourceSnapshot = {scope:ReaderMapScope;documentId:string;title:string;digest:string;text:string;pdfPages?:PdfPageSpan[];documentContext?:string};
export const fullMapScope = Object.freeze({kind:'full-document'} as const);

export function checkedMapScope(value:unknown, sourceId:string):ReaderMapScope {
  const invalid=()=>Error('导图的原文范围或位置无效，请重新选择原文。');
  if(!value||typeof value!=='object'||Array.isArray(value)||!isValidDocumentRootId(sourceId))throw invalid();
  const v=value as Record<string,unknown>,keys=Object.keys(v).length;
  if(v.kind==='article-document')return checkedArticleScope(v);
  if(v.kind==='full-document'&&keys===1)return fullMapScope;
  if((v.kind==='pdf-pages'||v.kind==='pdf-document'))return checkedPdfMapScope(v,sourceId);
  if(v.kind==='chapter'&&keys===3&&isValidDocumentRootId(v.headingId)&&v.headingId!==sourceId&&
      typeof v.headingTitle==='string'&&!!v.headingTitle.trim()&&v.headingTitle.length<=4096&&!/[\x00-\x1f\x7f]/.test(v.headingTitle)){
    return {kind:'chapter',headingId:v.headingId,headingTitle:v.headingTitle};
  }
  if(v.kind==='selection'&&keys===4&&isValidDocumentRootId(v.blockId)&&v.blockId!==sourceId&&
      typeof v.offset==='number'&&Number.isSafeInteger(v.offset)&&v.offset>=0&&typeof v.length==='number'&&
      Number.isSafeInteger(v.length)&&v.length>0&&v.length<=60000&&Number.isSafeInteger(v.offset+v.length)){
    return {kind:'selection',blockId:v.blockId,offset:v.offset,length:v.length};
  }
  throw invalid();
}

export function sameMapScope(a:ReaderMapScope=fullMapScope,b:ReaderMapScope=fullMapScope):boolean {
  if(a.kind==='article-document')return b.kind===a.kind&&a.sourceDigest===b.sourceDigest&&a.analysisDigest===b.analysisDigest;
  if(a.kind==='chapter')return b.kind==='chapter'&&a.headingId===b.headingId&&a.headingTitle===b.headingTitle;
  if(a.kind==='selection')return b.kind==='selection'&&a.blockId===b.blockId&&a.offset===b.offset&&a.length===b.length;
  if(a.kind==='pdf-pages'||a.kind==='pdf-document')return b.kind===a.kind&&(a.kind!=='pdf-document'||b.kind==='pdf-document'&&a.analysisDigest===b.analysisDigest)&&a.attachmentDocumentId===b.attachmentDocumentId&&a.assetPath===b.assetPath&&a.fileDigest===b.fileDigest&&a.totalPages===b.totalPages&&a.fromPage===b.fromPage&&a.toPage===b.toPage;
  return a.kind===b.kind;
}

export function mapScopeLabel(scope:ReaderMapScope=fullMapScope):string {
  if(scope.kind==='article-document')return '全文 · 跨章节分析';
  if(scope.kind==='chapter')return '章节《'+scope.headingTitle+'》';
  if(scope.kind==='selection')return '原文选段（'+scope.length+' 字符）';
  if(scope.kind==='pdf-document')return '整份 PDF · '+scope.totalPages+' 页';
  if(scope.kind==='pdf-pages')return 'PDF 物理页 '+scope.fromPage+'–'+scope.toPage+' / '+scope.totalPages+' 页';
  return '全文';
}
