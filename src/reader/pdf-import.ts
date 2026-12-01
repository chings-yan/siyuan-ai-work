import { isValidDocumentRootId } from '../core.ts';
import type { StoragePort } from '../work/store.ts';
import type { ReaderLibraryPort, ReaderWorkspace } from './contracts.ts';
import { supportsReaderVersion } from './host.ts';
import { ReaderKernel, type ReaderKernelPort } from './kernel.ts';
import { makeReaderNodeId } from './library.ts';
import { fingerprintPdf, isPdfFileName, pdfAssetUrl } from './pdf-attachment.ts';
import { PDF_ORIGIN, assertPdfDocument, assertPdfChild, primaryPdfAttributes, primaryPdfMarkdown,
  readPdfWork, verifyPrimaryPdfProof, type PrimaryPdfOrigin } from './pdf-primary-source.ts';
import type { ReaderNativeDocument } from './types.ts';
import type { ReaderWorkContextPort } from './work-context.ts';
import { ReaderWorkDocuments, WORK_SOURCE_LIMIT } from './work-documents.ts';
import { hash, operation, record } from './work-map-types.ts';
import { parseWorkReadingState } from './work-reading.ts';

interface PdfImport extends PrimaryPdfOrigin {
  schemaVersion: 1;
  bytes: number;
  fileName: string;
  notebookId: string;
  state: 'creating' | 'created' | 'prepared' | 'ready';
  workspaceId: string | null;
  notesDocumentId: string | null;
}
const fields: (keyof PdfImport)[] = ['schemaVersion','workId','sha256','bytes','fileName','notebookId',
  'sourceId','proofId','operationId','state','workspaceId','notesDocumentId'];
const invalid = () => Error('PDF 导入记录的身份或格式无法核验，请核对原记录');

export function parsePdfImport(value: unknown, workId: string, sha256: string): PdfImport {
  if (!record(value) || Object.keys(value).length !== fields.length || !fields.every(key => Object.hasOwn(value,key)) ||
      value.schemaVersion !== 1 || !isValidDocumentRootId(workId) || value.workId !== workId || !hash(sha256) ||
      value.sha256 !== sha256 || typeof value.bytes !== 'number' || !Number.isSafeInteger(value.bytes) || value.bytes < 1 ||
      !isPdfFileName(value.fileName) || !operation(value.operationId)) throw invalid();
  const ids = [workId,value.notebookId,value.sourceId,value.proofId];
  if (value.state === 'prepared' || value.state === 'ready') ids.push(value.workspaceId,value.notesDocumentId);
  else if ((value.state !== 'creating' && value.state !== 'created') || value.workspaceId !== null || value.notesDocumentId !== null) throw invalid();
  if (!ids.every(isValidDocumentRootId) || new Set(ids).size !== ids.length) throw invalid();
  return value as unknown as PdfImport;
}

type FileIdentity = Awaited<ReturnType<typeof fingerprintPdf>>;
interface Options {
  storage: StoragePort;
  context: Pick<ReaderWorkContextPort,'assertSource'|'assertReviewSource'>;
  prepare: (workId:string, sourceId:string, isCurrent:()=>boolean) => Promise<ReaderWorkspace>;
  library: Pick<ReaderLibraryPort,'bindPdfAttachment'>;
  kernel?: ReaderKernelPort;
  makeId?: () => string;
  withWriter?: <T>(workId:string, run:()=>Promise<T>)=>Promise<T>;
}

function pendingAttributes(doc: ReaderNativeDocument, entry: PdfImport): Record<string,string> {
  const missing: Record<string,string> = {};
  for (const [key,value] of Object.entries(primaryPdfAttributes(entry))) {
    if (!Object.hasOwn(doc.attrs,key)) missing[key] = value;
    else if (doc.attrs[key] !== value) throw Error('PDF 资料与原生归属标记冲突');
  }
  return missing;
}
function journalKey(workId:string, sha256:string):string { return 'reader-pdf-import-v1-'+workId+'-'+sha256; }

/** The ordinary Work child identifies the material. Its existing Reader workspace owns the shared notes and PDF binding. */
export class ReaderPdfImports {
  private readonly kernel: ReaderKernelPort;
  private readonly nextId: () => string;
  private readonly documents: ReaderWorkDocuments;
  constructor(private readonly options: Options) {
    this.kernel = options.kernel ?? new ReaderKernel();
    this.nextId = options.makeId ?? makeReaderNodeId;
    this.documents = new ReaderWorkDocuments(this.kernel);
  }
  private async save(entry: PdfImport) {
    parsePdfImport(entry,entry.workId,entry.sha256);
    const key = journalKey(entry.workId,entry.sha256);
    await this.options.storage.saveData(key,entry);
    const saved = parsePdfImport(await this.options.storage.loadData(key),entry.workId,entry.sha256);
    if (!fields.every(k => saved[k] === entry[k])) throw Error('PDF 导入记录写后核验失败，请恢复原操作');
  }
  private async scope(workId:string, sourceId:string, check:()=>void, verify=this.options.context.assertSource) {
    check();
    const material = await verify.call(this.options.context,workId,sourceId);
    check();
    if (material.documentId !== sourceId || material.kind !== (workId === sourceId ? 'root' : 'child')) {
      throw Error('PDF 资料的工作区归属已变化');
    }
  }
  private async requireSpace(workId:string) {
    if ((await this.documents.list(workId)).length >= WORK_SOURCE_LIMIT) throw Error(`此工作区已有 ${WORK_SOURCE_LIMIT} 篇资料，无法再添加 PDF 原件`);
  }
  private async source(entry: PdfImport) {
    const [work,doc] = await Promise.all([readPdfWork(this.kernel,entry.workId),this.kernel.read.readDocument(entry.sourceId)]);
    const creating = entry.state === 'creating' && (!doc || Object.keys(pendingAttributes(doc,entry)).length>0);
    if (creating && work.notebookId !== entry.notebookId) throw Error('工作区笔记本已变化，请核对原 PDF 资料');
    if (!doc) return null;
    assertPdfDocument(doc,entry.sourceId);
    await assertPdfChild(this.kernel,doc,work,!creating);
    return doc;
  }
  private async confirmSource(entry: PdfImport) {
    const doc = await this.source(entry);
    if (!doc || Object.keys(pendingAttributes(doc,entry)).length) throw Error('PDF 原件的归属标记未能读回');
  }
  private async confirmWorkspace(entry:PdfImport) {
    const reading=parseWorkReadingState(await this.options.storage.loadData('reader-work-v1-'+entry.workId),entry.workId);
    if (!entry.workspaceId || reading.bindings[entry.sourceId]?.workspaceId!==entry.workspaceId) throw Error('原有 PDF 的 Work 阅读绑定已变化');
  }
  private async reserve(work: ReaderNativeDocument, file: FileIdentity, check:()=>void): Promise<PdfImport> {
    // A synced native source can arrive before the plugin-private journal. Both its original paragraph
    // and its attributed root carry these same values, so an unfinished creation is discoverable too.
    await this.kernel.call('/api/sqlite/flushTransaction');
    const rows = await this.kernel.call('/api/query/sql',{stmt:`select distinct b.root_id as source_id, p.value as proof_id, o.value as operation_id
      from attributes h join blocks b on b.id=h.block_id
      join attributes w on w.block_id=b.id and w.name='${PDF_ORIGIN.work}'
      join attributes p on p.block_id=b.id and p.name='${PDF_ORIGIN.proof}'
      join attributes o on o.block_id=b.id and o.name='${PDF_ORIGIN.operation}'
      where h.name='${PDF_ORIGIN.digest}' and h.value='${file.sha256}' and w.value='${work.id}' limit 2`});
    check();
    if (!Array.isArray(rows) || rows.length > 1 || (rows.length && !record(rows[0]))) throw Error('当前 Work 的 PDF 原件身份有冲突');
    const prior = rows[0];
    const entry = parsePdfImport({
      schemaVersion:1, workId:work.id, sha256:file.sha256, bytes:file.bytes, fileName:file.fileName, notebookId:work.notebookId,
      sourceId:prior ? prior.source_id : this.nextId(), proofId:prior ? prior.proof_id : this.nextId(),
      operationId:prior ? prior.operation_id : crypto.randomUUID(), state:'creating', workspaceId:null, notesDocumentId:null,
    },work.id,file.sha256);
    if (prior) {
      const doc = await this.source(entry);
      if (!doc) throw Error('已索引的 PDF 原件无法核验');
      const missing=pendingAttributes(doc,entry);
      await verifyPrimaryPdfProof(this.kernel,doc,entry,Object.keys(missing).length>0);
    } else await this.requireSpace(work.id);
    await this.scope(work.id,work.id,check);
    await this.save(entry);
    return entry;
  }
  private async createSource(entry: PdfImport, check:()=>void) {
    let doc = await this.source(entry);
    if (!doc) {
      await this.scope(entry.workId,entry.workId,check);
      await this.requireSpace(entry.workId);
      check();
      let writeError: unknown;
      try {
        await this.kernel.call('/api/filetree/createDocByParent',{notebook:entry.notebookId,parentID:entry.workId,id:entry.sourceId,
          title:{format:'plain',text:entry.fileName},markdown:primaryPdfMarkdown(entry)});
      } catch (error) { writeError = error; }
      check();
      doc = await this.source(entry);
      if (!doc) throw writeError ?? Error('PDF 原件创建后尚未读回，请重试同一文件');
    }
    await this.scope(entry.workId,entry.sourceId,check);
    doc = await this.source(entry);
    if (!doc) throw Error('PDF 原件在写入标记前已变化');
    const missing = pendingAttributes(doc,entry);
    await verifyPrimaryPdfProof(this.kernel,doc,entry,Object.keys(missing).length>0);
    check();
    if (Object.keys(missing).length) {
      await this.kernel.call('/api/attr/setBlockAttrs',{id:entry.sourceId,attrs:missing});
      await this.confirmSource(entry);
    }
    check();
    const created: PdfImport = {...entry,state:'created'};
    await this.save(created);
    return created;
  }
  async add(workId:string, file:File, isCurrent:()=>boolean): Promise<string> {
    if (!isValidDocumentRootId(workId)) throw invalid();
    const check = () => { if (!isCurrent()) throw Error('工作区或阅读页面已变化，PDF 导入已暂停'); };
    check();
    const identity = await fingerprintPdf(file);
    check();
    const key = journalKey(workId,identity.sha256);
    const run = async () => {
      const bind = this.options.library.bindPdfAttachment?.bind(this.options.library);
      if (!bind) throw Error('当前阅读工作区不能保存 PDF 附件');
      await this.scope(workId,workId,check);
      if (!supportsReaderVersion(await this.kernel.read.version())) throw Error('导入 PDF 需要思源 3.8.10 或以上');
      const work = await readPdfWork(this.kernel,workId);
      const saved = await this.options.storage.loadData(key);
      check();
      let entry = saved === undefined || saved === '' ? await this.reserve(work,identity,check) : parsePdfImport(saved,workId,identity.sha256);
      if (entry.bytes !== identity.bytes) throw invalid();
      check();
      if (entry.state === 'creating') entry = await this.createSource(entry,check);
      await this.confirmSource(entry);
      await this.scope(workId,entry.sourceId,check);
      if (entry.workspaceId) await this.confirmWorkspace(entry);
      check();
      const workspace = await this.options.prepare(workId,entry.sourceId,isCurrent);
      check();
      if (workspace.sourceDocumentId !== entry.sourceId || !isValidDocumentRootId(workspace.workspaceId) ||
          !isValidDocumentRootId(workspace.notesDocumentId) || (entry.workspaceId && (workspace.workspaceId !== entry.workspaceId ||
          workspace.notesDocumentId !== entry.notesDocumentId))) throw Error('PDF 原件与原有阅读工作区或笔记不一致');
      if (entry.state === 'created') {
        await this.scope(workId,entry.sourceId,check);
        entry = {...entry,state:'prepared',workspaceId:workspace.workspaceId,notesDocumentId:workspace.notesDocumentId};
        await this.save(entry);
      }
      const verifyScope = async (verify=this.options.context.assertReviewSource) => {
        check();
        await this.confirmSource(entry);
        await this.confirmWorkspace(entry);
        await this.scope(workId,entry.sourceId,check,verify);
      };
      await verifyScope(this.options.context.assertSource);
      const attachment = await bind(workspace,file,isCurrent,verifyScope);
      check();
      if (!attachment || attachment.sourceDocumentId !== entry.sourceId || attachment.primary !== true ||
          !isValidDocumentRootId(attachment.attachmentDocumentId) || [workId,entry.sourceId,entry.workspaceId,entry.notesDocumentId].includes(attachment.attachmentDocumentId) ||
          !isPdfFileName(attachment.fileName)) throw Error('PDF 原件与附件绑定未能确认');
      pdfAssetUrl(attachment.assetPath);
      await verifyScope();
      if (entry.state !== 'ready') await this.save({...entry,state:'ready'});
      check();
      return entry.sourceId;
    };
    if (this.options.withWriter) return this.options.withWriter(workId,run);
    if (!globalThis.navigator?.locks) throw Error('当前宿主缺少 PDF 导入写入锁');
    return navigator.locks.request('hermes-reader-pdf-import-v1:'+workId,run);
  }
}
