import {analysisIndex} from './analysis-index.ts';
import {articleEvidencePacket,checkedWholeContext} from '../../scripts/reader-document-analysis.mjs';
import {adoptionDigest as hash} from '../work/answer-adoption.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderDocumentAnalysisService,ReaderArticleDocument} from './document-analysis-service.ts';
export type ArticleMapScope={kind:'article-document';sourceDigest:string;analysisDigest:string};
export type ArticleQuestionEvidence=ArticleMapScope&{documentId:string;title:string;digest:string};
export type ArticleQuestionMaterial=ArticleQuestionEvidence&{text:string;documentContext:string};
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const sha=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function checkedArticleScope(v:unknown):ArticleMapScope {
 if(!object(v)||Object.keys(v).length!==3||v.kind!=='article-document'||!sha(v.sourceDigest)||!sha(v.analysisDigest))throw Error('全文分析的原文身份无效。');
 return {kind:v.kind,sourceDigest:v.sourceDigest,analysisDigest:v.analysisDigest};
}
export function articleQuestionEvidence(v:ArticleQuestionEvidence):ArticleQuestionEvidence {
 const scope=checkedArticleScope({kind:v.kind,sourceDigest:v.sourceDigest,analysisDigest:v.analysisDigest});
 if(!isValidDocumentRootId(v.documentId)||!sha(v.digest)||typeof v.title!=='string'||!v.title.trim()||v.title.length>512||/[\x00\r\n]/.test(v.title))throw Error('全文问答的原文身份无效。');
 return {...scope,documentId:v.documentId,title:v.title,digest:v.digest};
}
export function isArticleQuestionEvidence(v:unknown):v is ArticleQuestionEvidence {
 if(!object(v)||Object.keys(v).length!==6)return false;try{articleQuestionEvidence(v as ArticleQuestionEvidence);return true;}catch{return false;}
}
export function isArticleQuestionMaterial(v:unknown):v is ArticleQuestionMaterial {
 if(!object(v)||Object.keys(v).length!==8||typeof v.text!=='string'||!v.text.trim()||v.text.length>60000||/[\p{Cs}]/u.test(v.text)||typeof v.documentContext!=='string')return false;
 try{articleQuestionEvidence(v as ArticleQuestionMaterial);return checkedWholeContext(v.documentContext).version===2;}catch{return false;}
}
export interface ArticleSourcePort {readPreparedDocument(workId:string,sourceId:string,options?:{signal?:AbortSignal}):Promise<ReaderArticleDocument>;checkDocumentBinding(doc:ReaderArticleDocument,options?:{signal?:AbortSignal}):Promise<void>}
export class ReaderArticleWhole {
 constructor(readonly source:ArticleSourcePort,readonly analysis:ReaderDocumentAnalysisService){}
 async restore(workId:string,sourceId:string,signal?:AbortSignal){const document=await this.source.readPreparedDocument(workId,sourceId,{signal});return {document,job:await this.analysis.current(document)};}
 async capture(workId:string,sourceId:string,query='') {
  const {document:doc,job}=await this.restore(workId,sourceId);
  if(!job?.result){if(doc.text.length>60000)throw Error('这份资料需要整本分析。请点击右侧「AI 全文分析」，完成后再生成导图、问答或题卡。');return {kind:'document' as const,documentId:sourceId,title:doc.fileName,text:doc.text,digest:doc.digest};}
  const packet=articleEvidencePacket(doc.text,analysisIndex(doc).passages,job.result,query);
  return {kind:'article-document' as const,sourceDigest:doc.digest,analysisDigest:await hash(packet.documentContext),documentId:sourceId,title:doc.fileName,digest:await hash(packet.text),...packet};
 }
 async revalidate(workId:string,sourceId:string,value:ArticleQuestionMaterial){
  if(!isArticleQuestionMaterial(value)||value.documentId!==sourceId||await hash(value.text)!==value.digest||await hash(value.documentContext)!==value.analysisDigest)throw Error('全文问答证据无法核验。');
  const {document:doc,job}=await this.restore(workId,sourceId);
  if(doc.digest!==value.sourceDigest||doc.fileName!==value.title||!job?.result)throw Error('原文或分析已变化，请重新分析当前资料。');
  const passages=analysisIndex(doc).passages,packet=articleEvidencePacket(doc.text,passages,job.result);
  if(packet.documentContext!==value.documentContext)throw Error('全文分析已变化。');
  let remaining=value.text;let last=0;
  for(const p of passages){const block='### '+('section'in p?p.section:'')+' · 原文段 '+p.id+'\n'+p.text;
   if(remaining.startsWith(block)&&(remaining.length===block.length||remaining.slice(block.length).startsWith('\n\n'))){remaining=remaining.slice(block.length+(remaining.length>block.length?2:0));last++;}}
  if(remaining||!last)throw Error('全文引文与当前原文不符。');
 }
}
