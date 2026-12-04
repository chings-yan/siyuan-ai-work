import {isValidDocumentRootId} from '../core.ts';

export interface ReaderPdfQuestionScope {
  kind:'pdf-pages';attachmentDocumentId:string;sha256:string;fromPage:number;toPage:number;
}
/** Public provenance only. Local paths and PDF bytes never enter a chat request. */
export interface ReaderPdfQuestionEvidence extends ReaderPdfQuestionScope {
  documentId:string;title:string;digest:string;pageCount:number;
}
export interface ReaderPdfQuestionMaterial extends ReaderPdfQuestionEvidence {
  text:string;pages:{page:number;start:number;end:number}[];
}
const object=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
const exact=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const hash=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const page=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>0;
const scopeKeys=['kind','attachmentDocumentId','sha256','fromPage','toPage'];
const evidenceKeys=[...scopeKeys,'documentId','title','digest','pageCount'];
function scopeFields(value:Record<string,unknown>){
  return value.kind==='pdf-pages'&&typeof value.attachmentDocumentId==='string'&&isValidDocumentRootId(value.attachmentDocumentId)&&
    hash(value.sha256)&&page(value.fromPage)&&page(value.toPage)&&value.toPage>=value.fromPage;
}
export function isReaderPdfQuestionScope(value:unknown):value is ReaderPdfQuestionScope {
  return object(value)&&exact(value,scopeKeys)&&scopeFields(value);
}
export function isReaderPdfQuestionEvidence(value:unknown):value is ReaderPdfQuestionEvidence {
  return object(value)&&exact(value,evidenceKeys)&&scopeFields(value)&&typeof value.documentId==='string'&&isValidDocumentRootId(value.documentId)&&
    value.documentId!==value.attachmentDocumentId&&typeof value.title==='string'&&!!value.title.trim()&&value.title.length<=512&&
    !/[\u0000\r\n]/.test(value.title)&&hash(value.digest)&&page(value.pageCount)&&(value.toPage as number)<=value.pageCount;
}
export function pdfQuestionEvidence(value:ReaderPdfQuestionEvidence):ReaderPdfQuestionEvidence {
  const result={kind:value.kind,documentId:value.documentId,title:value.title,digest:value.digest,attachmentDocumentId:value.attachmentDocumentId,
    sha256:value.sha256,pageCount:value.pageCount,fromPage:value.fromPage,toPage:value.toPage};
  if(!isReaderPdfQuestionEvidence(result))throw Error('PDF 问答的资料身份或物理页范围不可核验。');
  return Object.freeze(result);
}
export function isReaderPdfQuestionMaterial(value:unknown):value is ReaderPdfQuestionMaterial {
  if(!object(value)||!exact(value,[...evidenceKeys,'text','pages']))return false;
  let evidence:ReaderPdfQuestionEvidence;try{evidence=pdfQuestionEvidence(value as unknown as ReaderPdfQuestionEvidence);}catch{return false;}
  if(typeof value.text!=='string'||!value.text.trim()||value.text.length>60000||!Array.isArray(value.pages)||
     value.pages.length!==evidence.toPage-evidence.fromPage+1)return false;
  let cursor=0;
  for(let index=0;index<value.pages.length;index++){
    const item=value.pages[index],physical=evidence.fromPage+index;
    if(!object(item)||!exact(item,['page','start','end'])||item.page!==physical||typeof item.start!=='number'||typeof item.end!=='number'||
       !Number.isSafeInteger(item.start)||!Number.isSafeInteger(item.end)||item.end<item.start||item.end>value.text.length)return false;
    const marker=(index?'\n\n':'')+'[PDF 第 '+physical+' 页]\n';
    if(value.text.slice(cursor,item.start)!==marker)return false;
    cursor=item.end;
  }
  return cursor===value.text.length;
}

/** Only explicit, in-range physical-page citations become buttons; all other text stays inert. */
export function renderPdfQuestionAnswer(element:HTMLElement,content:string,evidence:ReaderPdfQuestionEvidence|readonly ReaderPdfQuestionEvidence[],
  open:(evidence:ReaderPdfQuestionEvidence,page:number)=>Promise<void>,onError:(error:unknown)=>void,activeDocumentId?:string):void {
  const sources=(Array.isArray(evidence)?evidence:[evidence]).map(pdfQuestionEvidence).reverse(),pattern=/\[PDF 第 ([1-9]\d*) 页\]/g;let offset=0;
  element.replaceChildren();
  for(const match of content.matchAll(pattern)){
    const physical=Number(match[1]);
    const source=pdfQuestionCitationSource(sources,physical,activeDocumentId);
    if(!source)continue;
    element.append(element.ownerDocument.createTextNode(content.slice(offset,match.index)));
    const button=element.ownerDocument.createElement('button');button.type='button';button.className='reader-button reader-pdf-answer-citation';
    button.dataset.readerPdfAnswerPage=String(physical);button.textContent=match[0];
    button.setAttribute('aria-label','打开 PDF 物理页 '+physical);
    button.onclick=()=>{void open(source,physical).catch(onError);};element.append(button);offset=match.index!+match[0].length;
  }
  element.append(element.ownerDocument.createTextNode(content.slice(offset)));
}

/** An unqualified page number cannot choose between different files in a conversation. */
export function pdfQuestionCitationSource(sources:readonly ReaderPdfQuestionEvidence[],physical:number,activeDocumentId?:string):ReaderPdfQuestionEvidence|null {
  if(!page(physical))return null;
  const matches=sources.filter(item=>physical>=item.fromPage&&physical<=item.toPage);
  const identities=new Set(matches.map(item=>JSON.stringify([item.documentId,item.attachmentDocumentId,item.sha256])));
  if(identities.size!==1)return null;
  const source=matches.at(-1)!;
  return activeDocumentId&&source.documentId!==activeDocumentId?null:source;
}
