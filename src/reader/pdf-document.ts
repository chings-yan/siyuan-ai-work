import type {StoragePort} from '../work/store.ts';
import {adoptionDigest as hash} from '../work/answer-adoption.ts';
import type {ReaderPdfTextInfo} from './pdf-text.ts';

export interface ReaderPdfDocumentPage {page:number;text:string;textDigest:string;method:'text'|'ocr'|'no-text'}
export interface ReaderPdfDocument extends ReaderPdfTextInfo {
  documentVersion:1;pages:readonly ReaderPdfDocumentPage[];digest:string;characters:number;noTextPages:readonly number[];
}
const hex=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const invalid=()=>Error('全文页面缓存损坏或版本不兼容，已保留原记录。');
const key=(sha:string,page:number)=>{
  if(!hex(sha)||!Number.isSafeInteger(page)||page<1)throw invalid();
  return 'reader-pdf-page-v1-'+sha+'-'+page;
};
export async function readDocumentPage(storage:StoragePort,sha:string,page:number):Promise<ReaderPdfDocumentPage|null>{
  const v=await storage.loadData(key(sha,page));if(v===undefined)return null;
  if(!v||typeof v!=='object'||Array.isArray(v))throw invalid();
  const r=v as Record<string,unknown>;
  if(Object.keys(r).sort().join()!==['schema','sha256','page','text','textDigest','method'].sort().join()||r.schema!==1||r.sha256!==sha||r.page!==page||
    typeof r.text!=='string'||r.text.length>60000||/\p{Cs}/u.test(r.text)||r.text.includes('\0')||!hex(r.textDigest)||await hash(r.text)!==r.textDigest||
    !['text','ocr','no-text'].includes(String(r.method))||(r.method==='no-text')!==!r.text.trim())throw invalid();
  return {page,text:r.text,textDigest:r.textDigest,method:r.method as ReaderPdfDocumentPage['method']};
}
export async function saveDocumentPage(storage:StoragePort,sha:string,page:ReaderPdfDocumentPage):Promise<void>{
  const previous=await readDocumentPage(storage,sha,page.page);
  if(previous){if(JSON.stringify(previous)!==JSON.stringify(page))throw invalid();return;}
  await storage.saveData(key(sha,page.page),{schema:1,sha256:sha,...page});
  if(JSON.stringify(await readDocumentPage(storage,sha,page.page))!==JSON.stringify(page))throw Error('全文页面缓存写后核对失败。');
}
export async function assembleDocument(info:ReaderPdfTextInfo,pages:ReaderPdfDocumentPage[]):Promise<ReaderPdfDocument>{
  if(pages.length!==info.pageCount||pages.some((p,i)=>p.page!==i+1))throw invalid();
  const characters=pages.reduce((n,p)=>n+p.text.length,0);
  if(!characters)throw Error('整份 PDF 已处理，但未取得可读正文；请核对本地 OCR 语言及扫描质量。');
  if(characters>10000000)throw Error('这份资料的文字规模超过当前本地处理预算；已完成页已保存，未截断正文。');
  const digest=await hash(JSON.stringify(pages.map(p=>[p.page,p.textDigest,p.method])));
  return Object.freeze({...info,documentVersion:1 as const,pages:Object.freeze(pages.map(p=>Object.freeze(p))),digest,characters,
    noTextPages:Object.freeze(pages.filter(p=>!p.text.trim()).map(p=>p.page))});
}
