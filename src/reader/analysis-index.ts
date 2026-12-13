import {analysisBatches,articlePassages,documentPassages,type AnalysisBatch,type AnalysisPlan,type DocumentPassage} from '../../scripts/reader-document-analysis.mjs';
import type {AnalysisDocument} from './document-analysis-service.ts';
import type {ReaderPdfDocument} from './pdf-document.ts';

/** Derived data only. No permission, answer, receipt, configuration or journal
 * is cached here. The weak key is the live document, never a user-supplied digest. */
class AnalysisIndex {
  private readonly plans=new Map<AnalysisPlan|undefined,AnalysisBatch[]>();
  constructor(readonly passages:DocumentPassage[],readonly text?:string){
    for(const passage of passages)Object.freeze(passage);
    Object.freeze(passages);
  }
  batches(plan?:AnalysisPlan){
    const hit=this.plans.get(plan);
    if(hit)return hit;
    const batches=analysisBatches(this.passages,plan);
    for(const batch of batches){Object.freeze(batch.passages);Object.freeze(batch);}
    Object.freeze(batches);this.plans.set(plan,batches);
    return batches;
  }
}

const indices=new WeakMap<AnalysisDocument,AnalysisIndex>();

export function immutablePdf(doc:ReaderPdfDocument){
  return Object.isFrozen(doc)&&Object.isFrozen(doc.pages)&&doc.pages.every(page=>Object.isFrozen(page));
}

export function analysisIndex(doc:AnalysisDocument){
  const hit=indices.get(doc);
  if('analysisVersion' in doc){
    if(hit&&hit.text===doc.text)return hit;
    const index=new AnalysisIndex(articlePassages(doc.text),doc.text);
    indices.set(doc,index);
    return index;
  }
  if(hit)return hit;
  const index=new AnalysisIndex(documentPassages(doc.pages));
  if(immutablePdf(doc))indices.set(doc,index);
  return index;
}
