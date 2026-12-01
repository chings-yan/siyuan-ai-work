import { isValidDocumentRootId, normalizeForReadback } from '../core.ts';
import type { ReaderKernelPort } from './kernel.ts';
import { pendingPrimaryPdf } from './pdf-attachment.ts';
import { PRIMARY_PDF_SOURCE_ATTR, READER_ATTRS, type ReaderNativeDocument } from './types.ts';
import { ReaderWorkDocuments } from './work-documents.ts';
import { hash, operation, record } from './work-map-types.ts';

export const PDF_ORIGIN = {
  source:PRIMARY_PDF_SOURCE_ATTR, work:'custom-hermes-reader-pdf-work', digest:'custom-hermes-reader-pdf-sha256',
  operation:'custom-hermes-reader-pdf-operation', proof:'custom-hermes-reader-pdf-proof',
} as const;
const paragraph = 'PDF 原件';
const invalid = () => Error('PDF 原件的原生创建凭证或文档归属不一致');
export interface PrimaryPdfOrigin { sourceId:string; workId:string; sha256:string; operationId:string; proofId:string }

export function primaryPdfAttributes(origin:PrimaryPdfOrigin):Record<string,string> {
  // Both the paragraph and the root name the original source, even if the paragraph is moved later.
  return {[PDF_ORIGIN.source]:origin.sourceId, [PDF_ORIGIN.work]:origin.workId, [PDF_ORIGIN.digest]:origin.sha256,
    [PDF_ORIGIN.operation]:origin.operationId, [PDF_ORIGIN.proof]:origin.proofId};
}
export function primaryPdfMarkdown(origin:PrimaryPdfOrigin):string {
  const attrs = Object.entries(primaryPdfAttributes(origin)).map(([k,v])=>k+'="'+v+'"').join(' ');
  return paragraph+'\n{: id="'+origin.proofId+'" '+attrs+'}\n';
}
export function assertPdfDocument(doc:ReaderNativeDocument|null, id:string):asserts doc is ReaderNativeDocument {
  if (!isValidDocumentRootId(id) || !doc || doc.id!==id || doc.attrs.id!==id || doc.attrs.type!=='doc' ||
      !isValidDocumentRootId(doc.notebookId) || !doc.path.startsWith('/') || !doc.path.endsWith('/'+id+'.sy') ||
      !doc.path.slice(1,-3).split('/').every(isValidDocumentRootId)) throw invalid();
}
export async function readPdfWork(kernel:ReaderKernelPort, workId:string) {
  const work = await kernel.read.readDocument(workId);
  assertPdfDocument(work,workId);
  if (work.attrs['custom-ai-work-v0']!=='1' || work.attrs[READER_ATTRS.role]) throw invalid();
  if (work.path!=='/'+workId+'.sy' && !(await new ReaderWorkDocuments(kernel).readableDocuments([workId])).has(workId)) throw invalid();
  return work;
}
export async function assertPdfChild(kernel:ReaderKernelPort, doc:ReaderNativeDocument, work:ReaderNativeDocument, allowDescendant:boolean) {
  const prefix=work.path.slice(0,-3)+'/';
  if (doc.notebookId!==work.notebookId || !doc.path.startsWith(prefix) ||
      Object.values(READER_ATTRS).some(key=>Object.hasOwn(doc.attrs,key)) || Object.hasOwn(doc.attrs,'custom-ai-work-v0')) throw invalid();
  if (doc.path===prefix+doc.id+'.sy') return;
  // Reorganizing a confirmed source is safe when every ancestor is a live ordinary document at this path.
  if (!allowDescendant || !(await new ReaderWorkDocuments(kernel).readableDocuments([doc.id])).has(doc.id)) throw invalid();
}
function originFrom(attrs:Record<string,unknown>, sourceId:string):PrimaryPdfOrigin {
  const workId=attrs[PDF_ORIGIN.work], sha256=attrs[PDF_ORIGIN.digest], proofId=attrs[PDF_ORIGIN.proof], operationId=attrs[PDF_ORIGIN.operation];
  if (attrs[PDF_ORIGIN.source]!==sourceId || !isValidDocumentRootId(workId) || !isValidDocumentRootId(proofId) ||
      !hash(sha256) || !operation(operationId) || new Set([workId,sourceId,proofId]).size!==3) throw invalid();
  return {sourceId,workId,sha256,operationId,proofId};
}
async function readProof(kernel:ReaderKernelPort, doc:ReaderNativeDocument, proofId:string, creating:boolean) {
  const body={id:proofId};
  const [info,attrs,text]=await Promise.all([kernel.call('/api/block/getBlockInfo',body),kernel.call('/api/attr/getBlockAttrs',body),
    creating ? kernel.call('/api/block/getBlockKramdown',body) : null]);
  if (!record(info) || info.rootID!==doc.id || info.box!==doc.notebookId || info.path!==doc.path ||
      !record(attrs) || attrs.id!==proofId || attrs[PDF_ORIGIN.proof]!==proofId) throw invalid();
  // After attribution the user may edit the paragraph while the native block retains its identity.
  if (creating && (!record(text) || text.id!==proofId || typeof text.kramdown!=='string' || normalizeForReadback(text.kramdown)!==paragraph)) throw invalid();
  return originFrom(attrs,doc.id);
}
export async function verifyPrimaryPdfProof(kernel:ReaderKernelPort, doc:ReaderNativeDocument, expected:PrimaryPdfOrigin, creating:boolean) {
  const proof=await readProof(kernel,doc,expected.proofId,creating);
  if (proof.sourceId!==expected.sourceId || proof.workId!==expected.workId || proof.sha256!==expected.sha256 ||
      proof.operationId!==expected.operationId) throw invalid();
}

/** Other attachment entry points must honor the file chosen by the original Work import. */
export async function verifyPrimaryPdfSource(kernel:ReaderKernelPort, doc:ReaderNativeDocument):Promise<string|null> {
  assertPdfDocument(doc,doc.id);
  if (Object.values(PDF_ORIGIN).some(name=>Object.hasOwn(doc.attrs,name))) {
    const origin=originFrom(doc.attrs,doc.id);
    await assertPdfChild(kernel,doc,await readPdfWork(kernel,origin.workId),true);
    await verifyPrimaryPdfProof(kernel,doc,origin,false);
    return origin.sha256;
  }
  // createDocByParent commits the marked paragraph before setBlockAttrs marks the document.
  await kernel.call('/api/sqlite/flushTransaction');
  const rows=await kernel.call('/api/query/sql',{stmt:`select b.id as proof_id from blocks b join attributes a on a.block_id=b.id
    where b.root_id='${doc.id}' and b.id!=b.root_id and a.name='${PDF_ORIGIN.source}' and a.value='${doc.id}' limit 2`});
  if (!Array.isArray(rows) || rows.length>1) throw invalid();
  if (!rows.length) return null;
  if (!record(rows[0]) || !isValidDocumentRootId(rows[0].proof_id)) throw invalid();
  const origin=await readProof(kernel,doc,rows[0].proof_id,true);
  await assertPdfChild(kernel,doc,await readPdfWork(kernel,origin.workId),false);
  throw pendingPrimaryPdf();
}
