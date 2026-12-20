import {isArticleQuestionMaterial,articleQuestionEvidence,type ArticleQuestionMaterial} from './article-whole.ts';
import { adoptionDigest } from '../work/answer-adoption.ts';
import { readerQuestionInstructions, readerQuestionMaterial, type ReaderAiContextSnapshot } from './ai-context.ts';
import type { ReaderAiRun } from './ai-store.ts';
import {isReaderPdfQuestionMaterial,pdfQuestionEvidence,type ReaderPdfQuestionMaterial} from './pdf-question.ts';

const wireVersion = 'hermes-reader-question/1';
const serveBoundary = '\n\n【用户问题】\n';
interface Material {
  kind: 'document'|'selection';
  documentId: string;
  title: string;
  text: string;
  blockId?: string;
}
interface QuestionTurn { question: string; format: typeof wireVersion; turnId: string; material: Material|ReaderPdfQuestionMaterial|ArticleQuestionMaterial }
export function prepareReaderQuestion(question:string, snapshot:ReaderAiContextSnapshot, turnId:string) {
  const instructions=readerQuestionInstructions(snapshot.kind);
  const material=readerQuestionMaterial(snapshot);
  const input=material ? JSON.stringify({question, format:wireVersion, turnId, material}).replace(/[\u0085\u2028\u2029]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0')) : question;
  return {input, instructions};
}

/** Serve stores its single prompt.submit field. Studio can preserve the user input separately. */
function unpackReaderQuestion(content:string):QuestionTurn|null {
  const start='{"question":';
  const boundary=content.indexOf(serveBoundary+start);
  const raw=content.startsWith(start)?content:boundary<0?'':content.slice(boundary+serveBoundary.length);
  if(!raw || raw.length>500000)return null;
  let turn;
  try { turn=JSON.parse(raw); } catch { return null; }
  if(!turn || turn.format!==wireVersion || typeof turn.question!=='string' || typeof turn.turnId!=='string' ||
    !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/.test(turn.turnId) || !turn.material ||
    !['document','selection','pdf-pages','pdf-document','article-document'].includes(turn.material.kind) || typeof turn.material.text!=='string'||
    turn.material.kind==='article-document'&&!isArticleQuestionMaterial(turn.material)||
    (turn.material.kind==='pdf-pages'||turn.material.kind==='pdf-document')&&!isReaderPdfQuestionMaterial(turn.material))return null;
  return turn;
}
async function verifiedPdfEvidence(turn:QuestionTurn|null){
  const material=turn?.material;
  return (material?.kind==='pdf-pages'||material?.kind==='pdf-document')&&await adoptionDigest(material.text)===material.digest?pdfQuestionEvidence(material):null;
}
export function readerPdfEvidenceFromQuestion(content:string){
  return verifiedPdfEvidence(unpackReaderQuestion(content));
}
function displayQuestion(content:string, turn:QuestionTurn|null, singleField:boolean):string {
  if(turn)return turn.question;
  const prefix=readerQuestionInstructions('none')+serveBoundary;
  return singleField && content.startsWith(prefix)?content.slice(prefix.length):content;
}
export function readerDisplayQuestion(content:string, hasMaterialReceipt:boolean, singleField:boolean):string {
  return displayQuestion(content,hasMaterialReceipt ? unpackReaderQuestion(content) : null,singleField);
}
/** Parse a verified envelope once, retaining only its display text and public evidence. */
export async function readerMaterialPreview(content:string, singleField:boolean) {
  const turn=unpackReaderQuestion(content);
  return {question:displayQuestion(content,turn,singleField),evidence:await verifiedPdfEvidence(turn)};
}
export async function identifyReaderQuestion(run:ReaderAiRun, content:string):Promise<'material'|'question'|null>{
  // A reader can paste any text into a question, including a complete older input record.
  // Raw questions also occur in histories from releases that predate the material envelope.
  if(content===run.question || (run.scope.kind==='none' && content===readerQuestionInstructions('none')+serveBoundary+run.question))return 'question';
  if(run.scope.kind==='none')return null;
  const turn=unpackReaderQuestion(content);
  if(turn){
    const s=run.scope,m=turn.material;
    if(turn.turnId!==run.attemptId || turn.question!==run.question || m.documentId!==s.documentId ||
      m.title!==s.title || m.kind!==s.kind || (s.kind==='selection' && (!('blockId' in m)||m.blockId!==s.blockId)) ||
      await adoptionDigest(m.text)!==s.digest)return null;
    if(s.kind==='article-document'&&(m.kind!=='article-document'||await adoptionDigest(m.documentContext)!==s.analysisDigest||JSON.stringify(articleQuestionEvidence(m))!==JSON.stringify(articleQuestionEvidence(s))))return null;
    if((s.kind==='pdf-pages'||s.kind==='pdf-document')&&((m.kind!=='pdf-pages'&&m.kind!=='pdf-document')||JSON.stringify(pdfQuestionEvidence(m))!==JSON.stringify(pdfQuestionEvidence(s))))return null;
    const {input,instructions}=prepareReaderQuestion(run.question,{...s,text:m.text,...(m.kind==='article-document'?{documentContext:m.documentContext}:{}),...((m.kind==='pdf-pages'||m.kind==='pdf-document')?{pages:m.pages,...(m.kind==='pdf-document'?{documentContext:m.documentContext}:{})}:{})},run.attemptId);
    if(content===input || content===instructions+serveBoundary+input)return 'material';
  }
  return null;
}
