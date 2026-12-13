import {analysisIndex} from './analysis-index.ts';
import {documentEvidencePacket} from '../../scripts/reader-document-analysis.mjs';
import {adoptionDigest as hash} from '../work/answer-adoption.ts';
import type {ReaderPdfTextService} from './pdf-text.ts';
import type {ReaderPdfDocument} from './pdf-document.ts';
import type {ReaderDocumentAnalysisService} from './document-analysis-service.ts';
import type {ReaderPdfMapScope} from './contracts.ts';
import {isReaderPdfQuestionMaterial,type ReaderPdfQuestionMaterial,type ReaderPdfQuestionScope} from './pdf-question.ts';
import type {MapSourceSnapshot} from './map-scope.ts';
import type {ReaderPdfJobs} from './pdf-jobs.ts';

export interface WholePdfReady {document:ReaderPdfDocument;scope:Extract<ReaderPdfMapScope,{kind:'pdf-document'}>;questionScope:Extract<ReaderPdfQuestionScope,{kind:'pdf-document'}>;context:string}
export class ReaderPdfWhole {
  constructor(readonly pdf:ReaderPdfTextService,readonly analysis:ReaderDocumentAnalysisService,readonly jobs?:ReaderPdfJobs){}
  async ready(doc:ReaderPdfDocument):Promise<WholePdfReady|null>{
    const job=await this.analysis.current(doc);if(!job?.result)return null;
    const packet=documentEvidencePacket(doc.pages,analysisIndex(doc).passages,job.result);
    const analysisDigest=await hash(packet.documentContext);
    return {document:doc,context:packet.documentContext,scope:{kind:'pdf-document',attachmentDocumentId:doc.attachmentDocumentId,
      assetPath:doc.assetPath,fileDigest:doc.sha256,totalPages:doc.pageCount,fromPage:1,toPage:doc.pageCount,analysisDigest},
      questionScope:{kind:'pdf-document',attachmentDocumentId:doc.attachmentDocumentId,sha256:doc.sha256,fromPage:1,toPage:doc.pageCount,analysisDigest}};
  }
  async restore(workId:string,sourceId:string,signal?:AbortSignal){
    const doc=await this.pdf.readPreparedDocument(workId,sourceId,{signal});return doc?{document:doc,ready:await this.ready(doc)}:null;
  }
  private async packet(workId:string,sourceId:string,analysisDigest:string,query=''){
    const doc=await this.pdf.readPreparedDocument(workId,sourceId);if(!doc)throw Error('请先准备整份 PDF。');
    const job=await this.analysis.current(doc);if(!job?.result)throw Error('请先完成全文分析。');
    const packet=documentEvidencePacket(doc.pages,analysisIndex(doc).passages,job.result,query);
    if(await hash(packet.documentContext)!==analysisDigest)throw Error('全文分析结果已变化，请刷新后重新发送。');
    return {doc,packet};
  }
  async captureMap(workId:string,sourceId:string,scope:Extract<ReaderPdfMapScope,{kind:'pdf-document'}>):Promise<MapSourceSnapshot>{
    const {doc,packet}=await this.packet(workId,sourceId,scope.analysisDigest);
    if(doc.sha256!==scope.fileDigest||doc.attachmentDocumentId!==scope.attachmentDocumentId||doc.assetPath!==scope.assetPath||doc.pageCount!==scope.totalPages||scope.fromPage!==1||scope.toPage!==doc.pageCount)throw Error('PDF 原件已变化，请重新分析。');
    return {scope,documentId:sourceId,title:doc.fileName,text:packet.text,digest:await hash(packet.text),documentContext:packet.documentContext,
      pdfPages:packet.pages.map(({page,start,end})=>({page,start,end}))};
  }
  async captureQuestion(workId:string,sourceId:string,scope:Extract<ReaderPdfQuestionScope,{kind:'pdf-document'}>,query=''):Promise<ReaderPdfQuestionMaterial>{
    const {doc,packet}=await this.packet(workId,sourceId,scope.analysisDigest,query);
    if(doc.sha256!==scope.sha256||doc.attachmentDocumentId!==scope.attachmentDocumentId||scope.fromPage!==1||scope.toPage!==doc.pageCount)throw Error('PDF 原件已变化，请重新分析。');
    const result={...scope,documentId:sourceId,title:doc.fileName,digest:await hash(packet.text),pageCount:doc.pageCount,text:packet.text,
      pages:packet.pages.map(({page,start,end})=>({page,start,end})),documentContext:packet.documentContext};
    if(!isReaderPdfQuestionMaterial(result))throw Error('全文问答材料无法核验。');return result;
  }
  async captureReview(workId:string,sourceId:string,scope:Extract<ReaderPdfQuestionScope,{kind:'pdf-document'}>,query=''){
    const material=await this.captureQuestion(workId,sourceId,scope,query);
    // Page labels are headings, not quotable paragraphs in the review evidence bank.
    const text=material.pages.filter(p=>p.end>p.start).map(p=>'### PDF 第 '+p.page+' 页\n'+material.text.slice(p.start,p.end)).join('\n\n');
    return {title:material.title,text,documentContext:material.documentContext!};
  }
  async revalidate(workId:string,sourceId:string,material:ReaderPdfQuestionMaterial){
    if(material.kind!=='pdf-document'||!isReaderPdfQuestionMaterial(material)||material.documentId!==sourceId||await hash(material.text)!==material.digest)throw Error('全文问答材料无法核验。');
    const {doc,packet}=await this.packet(workId,sourceId,material.analysisDigest);
    if(doc.sha256!==material.sha256||doc.attachmentDocumentId!==material.attachmentDocumentId||doc.pageCount!==material.pageCount||material.documentContext!==packet.documentContext||
      material.pages.some(p=>!doc.pages[p.page-1]?.text.includes(material.text.slice(p.start,p.end))))throw Error('全文材料已变化或引用无法核验。');
  }
}
