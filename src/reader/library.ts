import {notebookEntry,writeNotebook,INITIAL_TITLE,titleDigest} from './native-notebook.ts';
import {duplicateNoteLocations,notebookKind,NOTEBOOK_ATTR} from './note-selection.ts';
import {outlineLines,validatePlan,type NotebookPlan,type NotebookSummary} from './notebook.ts';
import {NOTE_LEVEL,SOURCE_HEADING,ON_DEMAND,noteLevels,prepareTitleUpdates,type NoteStructurePlan,type NativeHeadingBlock} from './note-structure.ts';
import { isValidDocumentRootId } from '../core.ts';
import { CheckedPluginStorage, hasVerifiedReadback } from '../work/plugin-storage.ts';
import type { StoragePort } from '../work/store.ts';
import {openingIndex,checkAnchor} from './opening-index.ts';
import { inspectReaderSource } from './documents.ts';
import { supportsReaderVersion } from './host.ts';
import { NOTE_TEMPLATE, NOTE_TEMPLATE_ATTR } from './note-template.ts';
import {assertCanonicalNote, assertNoteWorkspace, isReaderNoteHeading, LINKED_NOTES_ATTR, noteBindingChanged, noteSearchFilter, NOTES_INIT_ATTR, readLinkedNote, type NoteBinding} from './note-selection.ts';
import { ReaderKernel, type ReaderKernelPort } from './kernel.ts';
import {captureReviewNotes} from './review-notes.ts';
import {verifyNativeExcerpt} from './source-excerpt.ts';
import {fingerprintPdf, MissingPdfAsset, parsePdfBinding, pdfAssetUrl, pdfMetadata, pdfPageHref, pendingPrimaryPdf, readPdfMetadata, stagePdf, unavailablePrimaryPdf, PDF_CITATION_ATTR, PDF_LINK_ATTR, PDF_PAYLOAD,
  type PdfBinding, type ReaderPdfAttachment, type ReaderPdfPageReference, type StoredPdf} from './pdf-attachment.ts';
import {PDF_ORIGIN,verifyPrimaryPdfSource} from './pdf-primary-source.ts';
import {answerBlockDom, answerChapter, parseReaderAnswerSave, parseReviewAnswerSave, prepareAnswerSave, prepareReviewAnswerSave, READER_ANSWER_AFTER, READER_ANSWER_ATTR, READER_MODEL_ANSWER_ATTR, READER_REVIEW_ANSWER_ATTR, type ReaderAnswerSave, type ReaderReviewAnswerSave} from './answer-note.ts';
import type {ReaderReviewResponse} from './contracts.ts';
import {READER_GUIDE_NOTE_ATTR} from './answer-note.ts';
import { READER_ATTRS as A, type ReaderNativeDocument, type ReaderPayloadProof, type ReaderSourceIdentity } from './types.ts';
import { hasWorkMapPayload, NativeWorkMapArchive, workMapOwner } from './work-map-archive.ts';
import {NativeMapAnnotations,type MapNoteChange} from './map-annotations.ts';
import { validateWorkMapPreview, type SavedWorkMap, type WorkMapArchive, type WorkMapPreview, type WorkMapSummary } from './work-map-types.ts';
import {readerNoteId, type ReaderChapterAnswer, type ReaderAiMap, type ReaderAiMapSummary, type ReaderSourceCandidate, type ReaderHeading, type ReaderOpening, type ReaderLibraryPort, type ReaderNoteSelection, type ReaderNotesHeading, type ReaderOutlineMap, type ReaderOutlineRefreshRequest, type ReaderOutlineStatus, type ReaderTreeNode, type ReaderWorkspace} from './contracts.ts';

const PAYLOAD=A.payloadBlock, MARKER='custom-hermes-reader-payload';
const INIT=NOTES_INIT_ATTR;
const object=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const id=(value:unknown):string=>{if(!isValidDocumentRootId(value))throw Error('Reader 原生身份无效');return value as string;};
const title=(value:unknown):string=>{if(typeof value!=='string'||!value.trim()||value.length>512||/[\r\n\u0000]/.test(value))throw Error('Reader 名称格式无效');return value.trim();};
const escapeHeading=(s:string)=>s.replace(/[\\`*_{}\[\]<>#!|]/g,'\\$&');
const idsEqual=(a:string[],b:string[])=>same([...a].sort(),[...b].sort());
async function digest(x:unknown):Promise<string>{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(x))))].map(b=>b.toString(16).padStart(2,'0')).join('');}
function makeId():string {const time=new Date().toISOString().slice(0,19).replace(/\D/g,'');return time+'-'+[...crypto.getRandomValues(new Uint8Array(7))].map(n=>(n%36).toString(36)).join('');}
export {makeId as makeReaderNodeId};
type WorkspaceRoots={
  sourceId:string;
  docs:ReadonlyMap<string,ReaderNativeDocument>;
  inventory:Parameters<typeof inspectReaderSource>[0];
  payloads?:ReadonlyMap<string,string>;
  proofs?:ReadonlyMap<string,ReaderPayloadProof>;
  anchorRoots?:Map<string,string>;
};
type CheckedOriginal={source:ReaderNativeDocument;version:string};
type SourceRecord={schemaVersion:1;sourceDocumentId:string;containerId:string;notesDocumentId:string;attachmentDocumentId:string|null;outlineMapDocumentId:string|null;state:'ready';pdfBinding?:PdfBinding};
type RolePlan={id:string;parentId:string;role:'reader-container'|'reader-notes'|'reader-workspace'|'reader-outline-map';proofId:string;markdown:string;payloadKind?:string};
type Intent={schemaVersion:1;sourceId:string;notebookId:string;operation:string;state:'pending'|'ready';workspace:ReaderWorkspace;roles:RolePlan[]};
type NativeBlock=NativeHeadingBlock & {markdown?:string;initialTitle?:string};
type OutlineUpdate={schemaVersion:1;sourceId:string;mapId:string;blockId:string;request:ReaderOutlineRefreshRequest;target:ReaderOutlineMap;targetDigest:string;state:'pending'|'ready'|'cancelled'};
type Options={initialNotes?:'outline'|'minimal';kernel?:ReaderKernelPort;storage?:StoragePort;makeId?:()=>string;withWriter?:<T>(run:()=>Promise<T>)=>Promise<T>};

export function parseReaderCreateIntent(value:unknown,sourceId:string):Intent{
  if(!object(value)||value.schemaVersion!==1||value.sourceId!==sourceId||!['pending','ready'].includes(String(value.state))||typeof value.operation!=='string'||!/^[\da-f-]{36}$/.test(value.operation)||!object(value.workspace)||!Array.isArray(value.roles)||value.roles.length<1||value.roles.length>4)throw Error('Reader 创建意图损坏，已停止写入');
  id(value.notebookId);const w=value.workspace;for(const k of ['workspaceId','containerId','notesDocumentId','outlineMapDocumentId'])id(w[k]);if(w.sourceDocumentId!==sourceId||w.defaultAgent!==null||w.state!=='ready')throw Error('Reader 创建意图身份不符');title(w.title);
  const roleIds:Record<string,unknown>={'reader-container':w.containerId,'reader-notes':w.notesDocumentId,'reader-outline-map':w.outlineMapDocumentId,'reader-workspace':w.workspaceId};
  const seen=new Set<string>();for(const r of value.roles){if(!object(r)||r.id!==roleIds[String(r.role)]||r.parentId!==(r.role==='reader-container'?sourceId:w.containerId)||typeof r.markdown!=='string'||r.markdown.length>2*1024*1024||r.id===sourceId||seen.has(String(r.id)))throw Error('Reader 创建意图角色冲突');id(r.id);id(r.proofId);seen.add(r.id as string);}
  return value as unknown as Intent;
}

function parseOutlineMap(map:unknown,w:Pick<ReaderWorkspace,'outlineMapDocumentId'|'sourceDocumentId'>):ReaderOutlineMap {
  if(!object(map)||map.schemaVersion!==1||map.mapDocumentId!==w.outlineMapDocumentId||map.sourceDocumentId!==w.sourceDocumentId||map.kind!=='outline'||map.workspaceId!==null||map.generatedBy!==null||!object(map.scope)||map.scope.kind!=='full-document'||typeof map.sourceSnapshotDigest!=='string'||!/^[a-f0-9]{64}$/.test(map.sourceSnapshotDigest)||new TextEncoder().encode(JSON.stringify(map)).length>2*1024*1024)throw Error('导图载荷身份或格式不符');
  title(map.title);
  const seen=new Set<string>();let count=0;const visit=(n:unknown,depth:number)=>{if(!object(n)||typeof n.id!=='string'||seen.has(n.id)||typeof n.text!=='string'||n.text.length>4096||!Array.isArray(n.children)||!Array.isArray(n.sourceRefs)||!n.sourceRefs.length||depth>12||++count>500)throw Error('导图树结构或预算不符');seen.add(n.id);for(const r of n.sourceRefs)if(!object(r)||(r.kind!=='document'&&r.kind!=='block')||r.documentId!==w.sourceDocumentId||r.digest!==map.sourceSnapshotDigest||(r.kind==='block'&&!isValidDocumentRootId(r.blockId)))throw Error('导图来源格式不符');for(const child of n.children)visit(child,depth+1);};visit(map.tree,0);
  return map as unknown as ReaderOutlineMap;
}

function parseOutlineRequest(value:unknown):ReaderOutlineRefreshRequest {
  if(!object(value)||typeof value.operationId!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(value.operationId)||!['expectedPayloadDigest','expectedSourceDigest'].every(k=>typeof value[k]==='string'&&/^[a-f0-9]{64}$/.test(value[k] as string)))throw Error('大纲更新请求格式错误');
  return {operationId:value.operationId,expectedPayloadDigest:value.expectedPayloadDigest as string,expectedSourceDigest:value.expectedSourceDigest as string};
}

export async function parseOutlineUpdate(value:unknown,w:Pick<ReaderWorkspace,'outlineMapDocumentId'|'sourceDocumentId'>):Promise<OutlineUpdate|null> {
  if(value===undefined||value==='')return null;
  if(!object(value)||value.schemaVersion!==1||value.sourceId!==w.sourceDocumentId||value.mapId!==w.outlineMapDocumentId||!['pending','ready','cancelled'].includes(String(value.state)))throw Error('大纲更新日志损坏，未覆盖原图');
  id(value.blockId);const request=parseOutlineRequest(value.request),target=parseOutlineMap(value.target,w);
  if(request.expectedSourceDigest!==target.sourceSnapshotDigest||value.targetDigest!==await digest({map:target,blockId:value.blockId}))throw Error('大纲更新日志摘要不符，未覆盖原图');
  return value as unknown as OutlineUpdate;
}

export class ReaderLibrary implements ReaderLibraryPort, WorkMapArchive {
  private readonly kernel:ReaderKernelPort;
  private readonly storage:StoragePort;
  private readonly initialNotes:'outline'|'minimal';
  private readonly nextId:()=>string;
  private readonly writer:<T>(run:()=>Promise<T>)=>Promise<T>;
  private readonly workMaps:NativeWorkMapArchive;
  private readonly creates=new Map<string,{operation:string;promise:Promise<ReaderWorkspace>}>();
  private queue:Promise<void>=Promise.resolve();
  constructor(options:Options={}) {
    this.initialNotes=options.initialNotes??'minimal';
    this.kernel=options.kernel??new ReaderKernel();this.storage=options.storage??new CheckedPluginStorage();this.nextId=options.makeId??makeId;
    this.workMaps=new NativeWorkMapArchive({
      kernel:this.kernel,storage:this.storage,nextId:this.nextId,inventory:()=>this.inventory(),
      loadWorkspace:(workspaceId,operationId)=>this.loadWorkspace(workspaceId,operationId),
      readPayload:(doc,blockId,operationId)=>this.payload(doc,'map-json-v1',{blockId,operationId}),
      markdown:(map,blockId,operationId)=>this.code(map,blockId,operationId,'map-json-v1'),
      saveIntent:(key,entry)=>this.save(key,entry),
    });
    this.writer=options.withWriter??(async run=>{
      if(!globalThis.navigator?.locks)throw Error('当前环境缺少 Reader 管理写入锁；仍可打开已有项目');
      return navigator.locks.request('hermes-reader-v1-writer',{ifAvailable:true},async lock=>{
        if(!lock)throw Error('另一个窗口正在修改 Reader 管理数据，请稍后恢复原操作');return run();
      });
    });
  }
  private manage<T>(run:()=>Promise<T>):Promise<T>{const p=this.queue.then(()=>this.writer(run));this.queue=p.then(()=>{},()=>{});return p;}
  private async save(key:string,value:unknown):Promise<void>{
    await this.storage.saveData(key,value);
    // The built-in writer has already compared a native readback to its frozen
    // input. Other storage ports still need an explicit readback.
    if(hasVerifiedReadback(this.storage))return;
    if(!same(await this.storage.loadData(key),value))throw Error('Reader 存储写后核验失败；已保留原操作，不得重复创建');
  }
  async version():Promise<string>{return this.kernel.read.version();}
  private async supported(){
    const version=await this.version();
    if(!supportsReaderVersion(version))throw Error('Reader 需要思源 3.8.10 或以上；原有插件功能不受影响');
    return version;
  }
  private async document(documentId:string):Promise<ReaderNativeDocument>{const d=await this.kernel.read.readDocument(id(documentId));if(!d)throw Error('文档不存在、未打开或索引不可用；未自动重建');return d;}
  private async checkedOriginal(sourceId:string):Promise<CheckedOriginal>{
    const version=await this.supported(),source=await this.document(sourceId);
    if(source.attrs[A.role]||source.attrs[NOTEBOOK_ATTR])throw Error('Reader 角色文档不能作为新的原文');
    return {version,source};
  }
  private async original(sourceId:string){return (await this.checkedOriginal(sourceId)).source;}
  private async inventory():Promise<void>{
    const value=await this.kernel.call('/api/notebook/lsNotebooks');
    if(!object(value)||!Array.isArray(value.notebooks)||!value.notebooks.length||value.notebooks.some(n=>!object(n)||!isValidDocumentRootId(n.id)||n.closed!==false))throw Error('请先打开全部笔记本，才能完整核查并创建 Reader 共享文档');
  }
  private async inspection(sourceId:string,inventory:Parameters<typeof inspectReaderSource>[0]=this.kernel.read):Promise<ReaderSourceIdentity|null>{
    const result=await inspectReaderSource(inventory,sourceId);
    if(result.state==='resolved')return result.source;
    if(result.state==='missing'&&!result.missingRoles.includes('source')){
      if((await this.kernel.read.findRoleDocuments(sourceId)).length)throw Error('Reader 身份不完整，请先恢复原创建操作；不会补建第二套文档');return null;
    }
    if(result.state==='unsupported')throw Error('Reader 需要思源 3.8.10 或以上');
    throw Error(result.state==='conflict'?'Reader 角色身份冲突，请核对重复或错误归属文档':'Reader 身份暂不能完整核验，请稍后重试');
  }
  private async blockText(blockId:string):Promise<string>{const data=await this.kernel.call('/api/block/getBlockKramdown',{id:blockId});if(!object(data)||data.id!==blockId||typeof data.kramdown!=='string')throw Error('原生正文读回格式错误');return data.kramdown;}
  private async attrs(blockId:string):Promise<Record<string,string>>{const a=await this.kernel.call('/api/attr/getBlockAttrs',{id:blockId});if(!object(a)||Object.values(a).some(v=>typeof v!=='string'))throw Error('原生属性格式错误');return a as Record<string,string>;}
  private async belongs(blockId:string,root:string):Promise<void>{const v=await this.kernel.call('/api/block/getBlockInfo',{id:id(blockId)});if(!object(v)||v.rootID!==root)throw Error('Reader 块归属身份不符');}
  private async children(root:string):Promise<NativeBlock[]>{
    const list=await this.kernel.call('/api/block/getChildBlocks',{id:root});
    if(!Array.isArray(list)||list.length>5000||list.some(b=>!object(b)||!isValidDocumentRootId(b.id)||typeof b.type!=='string'||(Object.hasOwn(b,'content')&&typeof b.content!=='string'))||new Set(list.map(b=>b.id)).size!==list.length)throw Error('原生正文子块列表不完整');
    // SiYuan ChildBlock uses content,omitempty: empty paragraphs/separators may omit it.
    // Only absence means empty text; explicit null or other malformed values still fail.
    return list.map(b=>({...b,content:Object.hasOwn(b,'content')?b.content:''})) as NativeBlock[];
  }
  private async payload(root:ReaderNativeDocument,kind:string,proof?:{blockId:string;operationId:string}|ReaderPayloadProof):Promise<unknown>{
    if(proof&&'onlyCode' in proof){
      if(proof.rootId!==root.id||proof.blockId!==root.attrs[PAYLOAD]||proof.attrs.id!==proof.blockId)throw Error('Reader 载荷归属已变化');
      return this.readPayloadBlock(root,proof.blockId,kind,proof.attrs,proof.onlyCode);
    }
    const blockId=id(proof?.blockId??root.attrs[PAYLOAD]);await this.belongs(blockId,root.id);const attrs=await this.attrs(blockId);
    if(proof&&(attrs.id!==blockId||attrs[A.operation]!==proof.operationId))throw Error('AI 导图载荷块的原生创建凭证不符');
    return this.readPayloadBlock(root,blockId,kind,attrs);
  }
  private async readPayloadBlock(root:ReaderNativeDocument,blockId:string,kind:string,attrs:Record<string,string>,singleton?:boolean){
    if(attrs[MARKER]!==kind)throw Error('Reader 载荷标记不兼容');
    // An outline's native child list otherwise contains the complete map
    // twice. Keep the full check for edited documents with other children.
    const onlyCode=singleton??(kind==='map-json-v1'&&root.attrs[A.role]==='reader-outline-map'&&
      await this.kernel.read.isOnlyCodeChild?.(root.id,blockId));
    if(!onlyCode){
      const blocks=await this.children(root.id);
      if(!blocks.some(b=>b.id===blockId&&b.type==='c'))throw Error('Reader 载荷必须是当前文档的受控代码块');
    }
    return this.decodePayload(await this.blockText(blockId));
  }
  private decodePayload(raw:string):unknown{
    const match=/^```json\s*\n([\s\S]*?)\n```(?:\s*\{:[\s\S]*\})?\s*$/.exec(raw.trim());
    if(!match)throw Error('Reader 载荷格式错误，未覆盖已有内容');
    try{return JSON.parse(match[1]);}catch{throw Error('Reader JSON 载荷损坏，未覆盖已有内容');}
  }
  private async readSourceRecord(identity:ReaderSourceIdentity,readingPrimary=false,roots?:WorkspaceRoots):Promise<SourceRecord>{
    const indexed=roots?.payloads?.get(identity.containerId);
    const value=indexed!==undefined?this.decodePayload(indexed):await this.payload(
      roots?.docs.get(identity.containerId)??await this.document(identity.containerId),'reader-source-v1',roots?.proofs?.get(identity.containerId));
    if(!object(value)||value.schemaVersion!==1||value.state!=='ready'||value.sourceDocumentId!==identity.sourceDocumentId||value.containerId!==identity.containerId||value.notesDocumentId!==identity.notesDocumentId||value.outlineMapDocumentId!==identity.outlineMapDocumentId)throw Error('Reader 共享载荷与原生身份不符');
    // During recovery the root may already carry its role while the final shared pointer is still pending.
    if(value.attachmentDocumentId!==identity.attachmentDocumentId){
      if(readingPrimary&&isValidDocumentRootId(value.attachmentDocumentId))throw unavailablePrimaryPdf();
      if(value.attachmentDocumentId!==null||!value.pdfBinding)throw Error('Reader 共享附件载荷与原生身份不符');
      const pending=parsePdfBinding(value.pdfBinding,identity);
      if(!pending.assetPath||pending.attachmentDocumentId!==identity.attachmentDocumentId)throw Error('Reader 待确认附件与原生身份不符');
    }
    return value as unknown as SourceRecord;
  }
  private async canonicalNote(identity:NoteBinding):Promise<ReaderNativeDocument>{
    const notes=await this.document(identity.notesDocumentId);
    if(notes.id!==identity.notesDocumentId)throw noteBindingChanged();
    assertCanonicalNote(identity,notes.attrs);
    return notes;
  }
  private async sourceRecord(identity:ReaderSourceIdentity,readingPrimary=false):Promise<SourceRecord>{
    const record=await this.readSourceRecord(identity,readingPrimary);
    await this.canonicalNote(identity);
    return record;
  }
  private async pdfSource(sourceId:string,reading=false):Promise<{identity:ReaderSourceIdentity;record:SourceRecord;primaryDigest:string|null}|null>{
    const doc=await this.original(sourceId);
    if(doc.id!==sourceId||doc.attrs.id!==sourceId||doc.attrs.type!=='doc')throw Error('PDF 原文标记与来源不符。');
    const primaryDigest=await verifyPrimaryPdfSource(this.kernel,doc);
    const identity=await this.inspection(sourceId);
    if(!identity){if(primaryDigest)throw pendingPrimaryPdf();return null;}
    const record=await this.sourceRecord(identity,reading&&!!primaryDigest);
    try{
      if(Object.hasOwn(record,'pdfBinding')){
        const binding=parsePdfBinding(record.pdfBinding,identity);
        if(primaryDigest&&binding.sha256!==primaryDigest)throw Error('PDF 附件与这份原件的登记摘要不符。');
        if(record.attachmentDocumentId!==null&&(!binding.assetPath||record.attachmentDocumentId!==binding.attachmentDocumentId))throw Error('PDF 绑定凭证与原生附件不符。');
      }
    }catch(error){
      if(reading&&primaryDigest&&record.attachmentDocumentId)throw unavailablePrimaryPdf(error);
      throw error;
    }
    return {identity,record,primaryDigest};
  }
  private async updatePdfRecord(before:SourceRecord,after:SourceRecord,authorize:()=>Promise<void>):Promise<void>{
    const current=await this.pdfSource(before.sourceDocumentId);
    if(!current||!same(current.record,before))throw Error('共享 PDF 记录已变化，请恢复原操作。');
    if(current.primaryDigest&&after.pdfBinding?.sha256!==current.primaryDigest)throw Error('PDF 原件的登记摘要已变化。');
    const root=await this.document(before.containerId),a=root.attrs;
    if(a[A.role]!=='reader-container'||a[A.source]!==before.sourceDocumentId||a[A.schema]!=='1'||!a[A.operation]||
       Object.hasOwn(a,A.workspace)||Object.hasOwn(a,A.work))throw Error('PDF 共享资料容器的原生归属不符。');
    const blockId=id(a[PAYLOAD]);
    const verified=await this.payload(root,'reader-source-v1',{blockId,operationId:a[A.operation]});
    const raw=await this.blockText(blockId);
    const match=/^(```json\s*\n)([\s\S]*?)(\n```)/.exec(raw);
    if(!match||!same(verified,before)||!same(JSON.parse(match[2]),before))throw Error('共享 PDF 载荷已变化，请核对原操作。');
    const data=match[1]+JSON.stringify(after)+raw.slice(match[1].length+match[2].length);
    await authorize();
    await this.kernel.call('/api/block/updateBlock',{id:blockId,dataType:'markdown',data});
    const readback=await this.pdfSource(before.sourceDocumentId);
    if(!readback||!same(readback.record,after))throw Error('共享 PDF 记录写后尚未核实，请恢复原操作。');
  }
  private async inspectPdfDocument(doc:ReaderNativeDocument,sourceId:string,binding?:PdfBinding,requireRole=true):Promise<StoredPdf>{
    const a=doc.attrs,documentId=doc.id,operation=binding?.operationId??a[A.operation];
    const proofId=id(binding?.payloadBlockId??a[PAYLOAD]);
    if(!operation||a.id!==documentId||a.type!=='doc'||Object.hasOwn(a,A.workspace)||Object.hasOwn(a,A.work)||Object.hasOwn(a,'custom-ai-work-v0')||
       binding&&binding.attachmentDocumentId!==documentId)throw Error('PDF 附件根文档归属不符。');
    const expected={[A.schema]:'1',[A.role]:'reader-attachment',[A.source]:sourceId,[A.operation]:operation,[PAYLOAD]:proofId};
    for(const [key,value] of Object.entries(expected)){
      if((requireRole||Object.hasOwn(a,key))&&a[key]!==value)throw Error('PDF 附件的原生角色或归属不符。');
    }
    const raw=await this.payload(doc,PDF_PAYLOAD,{blockId:proofId,operationId:operation});
    const stored=readPdfMetadata(raw,sourceId,documentId);
    if(binding&&(!object(raw)||Object.entries(pdfMetadata(binding)).some(([key,value])=>raw[key]!==value)))throw Error('PDF 附件内容与原文的绑定凭证不符。');
    const path=stored.attachment.assetPath,href=pdfAssetUrl(path).slice(1);
    if(stored.linkBlockId){
      const linkId=stored.linkBlockId;
      await this.belongs(linkId,documentId);
      const attrs=await this.attrs(linkId);
      const text=await this.blockText(linkId);
      if(attrs.id!==linkId||attrs[A.operation]!==operation||attrs[PDF_LINK_ATTR]!==sourceId||!(await this.children(documentId)).some(b=>b.id===linkId&&b.type==='p')||
         !text.includes(']('+href+')')&&!text.includes('](<'+href+'>)'))throw Error('PDF 的原生资源链接已变化或被移除。');
    }
    const links=await this.kernel.call('/api/asset/getDocAssets',{id:documentId,retainQueryStr:true});
    if(!Array.isArray(links)||!links.includes(href)&&!links.includes(path))throw Error('思源未确认附件文档中的 PDF 资源链接。');
    const stat=await this.kernel.call('/api/asset/statAsset',{path});
    if(!object(stat)||stat.size!==stored.bytes)throw Error('思源中的 PDF 文件缺失或大小变化。');
    return stored;
  }
  private async storedPdf(sourceId:string):Promise<StoredPdf|null>{
    const source=await this.pdfSource(sourceId,true);
    if(!source?.record.attachmentDocumentId){if(source?.primaryDigest)throw pendingPrimaryPdf();return null;}
    try{
      const stored=await this.inspectPdfDocument(await this.document(source.record.attachmentDocumentId),sourceId,source.record.pdfBinding);
      if(source.primaryDigest&&stored.sha256!==source.primaryDigest)throw Error('PDF 原件与已登记的附件内容不符。');
      return source.primaryDigest?{...stored,attachment:{...stored.attachment,primary:true}}:stored;
    }catch(error){
      if(source.primaryDigest)throw unavailablePrimaryPdf(error);
      throw error;
    }
  }
  async readPdfAttachment(sourceId:string):Promise<ReaderPdfAttachment|null>{
    return (await this.storedPdf(sourceId))?.attachment??null;
  }
  /** Native metadata only; the PDF text service also verifies Work membership and the served bytes. */
  async readPdfForAi(sourceId:string):Promise<StoredPdf>{
    const stored=await this.storedPdf(sourceId);
    if(!stored)throw Error('本篇资料尚未绑定可核验的 PDF 原件。');
    return stored;
  }
  private async pdfPageBlock(notesId:string,blockId:string,attachment:ReaderPdfAttachment,clickedHref:string):Promise<ReaderPdfPageReference>{
    await this.belongs(blockId,notesId);
    const attrs=await this.attrs(blockId);
    const fields=attrs[PDF_CITATION_ATTR]?.split('/')??[];
    const [sourceId,attachmentId,pageText,destination]=fields,page=Number(pageText);
    if(attrs.id!==blockId||fields.length!==4||sourceId!==attachment.sourceDocumentId||attachmentId!==attachment.attachmentDocumentId||
       !isValidDocumentRootId(destination)||String(page)!==pageText)throw Error('这条 PDF 引用的笔记或资料归属已变化。');
    const href=pdfPageHref(attachment,page),rawHref=attachment.assetPath+'#page='+page;
    const urls=[href,rawHref];
    if(typeof clickedHref!=='string'||!urls.includes(clickedHref.replace(/^\//,'')))throw Error('这条链接与已保存的 PDF 原页不符。');
    const text=await this.blockText(blockId);
    if(!urls.some(url=>text.includes(']('+url+')')||text.includes('](<'+url+'>)')))throw Error('笔记中已找不到这条 PDF 原页链接。');
    return {attachment,page};
  }
  async readPdfPageReference(workspace:ReaderWorkspace,blockId:string,href:string):Promise<ReaderPdfPageReference>{
    const selected={...workspace},notes=await this.verifiedNoteRoot(selected);
    const attachment=await this.readPdfAttachment(selected.sourceDocumentId);
    if(!attachment||attachment.sourceDocumentId!==selected.sourceDocumentId)throw Error('未能核对本篇资料的 PDF。');
    const ref=await this.pdfPageBlock(notes.id,id(blockId),attachment,href);
    await this.currentLinkedNote(selected);
    return ref;
  }
  savePdfPageReference(workspace:ReaderWorkspace,headingId:string|null,reference:ReaderPdfPageReference,isCurrent:()=>boolean,verifyScope?:()=>Promise<void>):Promise<void>{
    const selected={...workspace},expected={...reference.attachment},page=reference.page;
    return this.manage(async()=>{
      const checkCurrent=()=>{if(!isCurrent())throw Error('当前 PDF、页码或笔记已切换，请重新选择。');};
      const verifyAttachment=async()=>{
        const live=await this.readPdfAttachment(selected.sourceDocumentId);
        if(!live||live.sourceDocumentId!==selected.sourceDocumentId||live.sourceDocumentId!==expected.sourceDocumentId||
           live.attachmentDocumentId!==expected.attachmentDocumentId||live.assetPath!==expected.assetPath)throw Error('本篇的 PDF 原件或资源路径已变化。');
        return live;
      };
      checkCurrent();
      const noteRoot=await this.verifiedNoteRoot(selected),notesId=noteRoot.id,attachment=await verifyAttachment();
      const href=pdfPageHref(attachment,page),destination=id(headingId??notesId);
      const marker=[attachment.sourceDocumentId,attachment.attachmentDocumentId,page,destination].join('/');
      const section=(blocks:NativeBlock[])=>headingId===null?{section:blocks,nextId:null,tailId:blocks.at(-1)?.id}:
        answerChapter(blocks,headingId,!!selected.linkedNotesDocumentId);
      const children=await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId),before=section(children);
      // The native marker survives lost acknowledgements and plugin restarts. A manual edit stays intact.
      const paragraphs=before.section.filter(b=>b.type==='p');
      let existing:string|undefined;
      for(let i=0;i<paragraphs.length;i+=100){
        const ids=paragraphs.slice(i,i+100).map(b=>b.id);
        const attrs=await this.kernel.call('/api/attr/batchGetBlockAttrs',{ids});
        if(!object(attrs))throw Error('未能核对笔记中的 PDF 引用。');
        for(const b of ids){
          const a=attrs[b]??await this.attrs(b);
          if(!object(a))throw Error('未能核对笔记中的 PDF 引用。');
          if(a[PDF_CITATION_ATTR]===marker){
            if(existing)throw Error('本节有多条相同的 PDF 引用，请在笔记中核对。');
            existing=b;
          }
        }
      }
      if(existing){
        await verifyScope?.();
        await verifyAttachment();
        await this.pdfPageBlock(notesId,existing,attachment,href);
        await this.verifiedNoteRoot(selected);checkCurrent();return;
      }
      if(children.length>=5000)throw Error('笔记已达到 5000 个直接子块的完整读回上限。');
      const blockId=id(this.nextId());
      if(await this.kernel.call('/api/block/checkBlockExist',{id:blockId})!==false)throw Error('新的 PDF 引用块身份无法核验。');
      const label=attachment.fileName.replace(/[\u0021-\u002f\u003a-\u0040\u005b-\u0060\u007b-\u007e]/g,c=>'\\'+c);
      const markdown='['+label+' · 第 '+page+' 页]('+href+')\n{: id="'+blockId+'" '+PDF_CITATION_ATTR+'="'+marker+'"}\n';
      if(before.nextId)await this.belongs(before.nextId,notesId);
      await verifyScope?.();
      await verifyAttachment();
      const latest=section(await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId));
      if(latest.tailId!==before.tailId||latest.nextId!==before.nextId)throw Error('笔记章节在准备追加引用时已变化，请重试。');
      await this.verifiedNoteRoot(selected);checkCurrent();
      await this.kernel.call(before.nextId?'/api/block/insertBlock':'/api/block/appendBlock',{
        dataType:'markdown',data:markdown,...(before.nextId?{nextID:before.nextId}:{parentID:notesId}),
      });
      const saved=section(await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId));
      if(!saved.section.some(b=>b.id===blockId&&b.type==='p'))throw Error('尚未在所选笔记位置核实 PDF 引用。');
      await this.pdfPageBlock(notesId,blockId,attachment,href);
      await this.currentLinkedNote(selected);checkCurrent();
    });
  }
  private async vacantPdfIds(binding:PdfBinding):Promise<void>{
    for(const id of [binding.attachmentDocumentId,binding.payloadBlockId,binding.linkBlockId]){
      if(await this.kernel.call('/api/block/checkBlockExist',{id})!==false)throw Error('PDF 原生文档或块 ID 已被占用。');
    }
  }
  private async createPdfDocument(containerId:string,binding:PdfBinding,authorize:()=>Promise<void>):Promise<void>{
    const parent=await this.document(containerId),docId=binding.attachmentDocumentId,sourceId=binding.sourceDocumentId;
    if(parent.attrs[A.schema]!=='1'||parent.attrs[A.role]!=='reader-container'||parent.attrs[A.source]!==sourceId||Object.hasOwn(parent.attrs,A.workspace)||Object.hasOwn(parent.attrs,A.work))throw Error('PDF 共享资料容器归属不符。');
    let doc=await this.kernel.read.readDocument(docId);
    if(!doc){
      await this.vacantPdfIds(binding);
      const href=pdfAssetUrl(binding.assetPath!).slice(1);
      const link='[打开 PDF 原件]('+href+')\n{: id="'+binding.linkBlockId+'" '+A.operation+'="'+binding.operationId+'" '+PDF_LINK_ATTR+'="'+sourceId+'"}\n\n';
      const markdown=link+this.code(pdfMetadata(binding),binding.payloadBlockId,binding.operationId,PDF_PAYLOAD);
      await authorize();
      await this.kernel.call('/api/filetree/createDocByParent',{notebook:parent.notebookId,parentID:containerId,id:docId,title:{format:'plain',text:binding.fileName},markdown});
      doc=await this.document(docId);
    }
    const attrs={[A.schema]:'1',[A.role]:'reader-attachment',[A.source]:sourceId,[A.operation]:binding.operationId,[PAYLOAD]:binding.payloadBlockId};
    await this.inspectPdfDocument(doc,sourceId,binding,false);
    if(Object.entries(attrs).some(([key,value])=>doc!.attrs[key]!==value)){
      if(doc.notebookId!==parent.notebookId||doc.path!==parent.path.slice(0,-3)+'/'+docId+'.sy')throw Error('待确认的 PDF 文档已离开共享资料容器。');
      await authorize();
      await this.kernel.call('/api/attr/setBlockAttrs',{id:docId,attrs});
    }
    await this.inspectPdfDocument(await this.document(docId),sourceId,binding);
  }
  bindPdfAttachment(workspace:ReaderWorkspace,file:File,isCurrent:()=>boolean=()=>true,verifyScope?:()=>Promise<void>):Promise<ReaderPdfAttachment>{
    const selected={...workspace};
    return this.manage(async()=>{
      const checkCurrent=()=>{if(!isCurrent())throw Error('阅读资料已切换，请重新选择 PDF。');};
      const authorize=async()=>{checkCurrent();if(verifyScope){await verifyScope();checkCurrent();}};
      checkCurrent();
      const fingerprint=await fingerprintPdf(file);
      const w=await this.loadWorkspace(selected.workspaceId);
      if(w.sourceDocumentId!==selected.sourceDocumentId||w.containerId!==selected.containerId||w.notesDocumentId!==selected.notesDocumentId||
         w.outlineMapDocumentId!==selected.outlineMapDocumentId)throw Error('PDF 阅读记录与所选原文的归属不符。');
      const source=await this.pdfSource(w.sourceDocumentId);
      if(!source)throw Error('PDF 原文资料的身份尚未核实。');
      if(source.primaryDigest&&source.primaryDigest!==fingerprint.sha256)throw Error('这份 PDF 资料已登记不同的原件，请重新选择最初的文件。');
      let record=source.record,binding=record.pdfBinding;
      const requireSameFile=(other:{bytes:number;sha256:string})=>{
        if(other.bytes!==fingerprint.bytes||other.sha256!==fingerprint.sha256)throw Error('这篇原文已选择不同的 PDF，附件不可替换。');
      };
      if(record.attachmentDocumentId){
        const saved=await this.inspectPdfDocument(await this.document(record.attachmentDocumentId),w.sourceDocumentId,binding);
        requireSameFile(saved);await authorize();
        if(!this.kernel.verifyPdf)throw Error('当前宿主未能核验 PDF。');
        await this.kernel.verifyPdf(saved.attachment.assetPath,file);checkCurrent();
        return source.primaryDigest?{...saved.attachment,primary:true}:saved.attachment;
      }
      await this.inventory();
      const resuming=!!binding;
      if(binding)requireSameFile(binding);
      else{
        binding=parsePdfBinding({...fingerprint,sourceDocumentId:w.sourceDocumentId,attachmentDocumentId:this.nextId(),payloadBlockId:this.nextId(),
          linkBlockId:this.nextId(),operationId:crypto.randomUUID(),assetPath:null},source.identity);
        const reserved={...record,pdfBinding:binding};
        await this.updatePdfRecord(record,reserved,authorize);record=reserved;
      }
      let assetPath:string;
      try{assetPath=await stagePdf(this.kernel,binding,file,resuming,authorize,checkCurrent);}
      catch(error){
        if(!(error instanceof MissingPdfAsset)||error.assetPath!==binding.assetPath)throw error;
        // Clean unused assets can collect a staged upload before its document links it. A saved or
        // half-created attachment never authorizes another upload, even when its file is absent.
        await this.inventory();
        const latest=await this.pdfSource(w.sourceDocumentId);
        if(!latest||latest.identity.attachmentDocumentId||!same(latest.record,record)||latest.record.attachmentDocumentId||
           await this.kernel.read.readDocument(binding.attachmentDocumentId))throw error;
        await this.vacantPdfIds(binding);
        assetPath=await stagePdf(this.kernel,binding,file,true,authorize,checkCurrent,error.assetPath);
      }
      if(binding.assetPath!==assetPath){
        binding={...binding,assetPath};const uploaded={...record,pdfBinding:binding};
        await this.updatePdfRecord(record,uploaded,authorize);record=uploaded;
      }
      await this.createPdfDocument(w.containerId,binding,authorize);
      await this.updatePdfRecord(record,{...record,attachmentDocumentId:binding.attachmentDocumentId},authorize);
      const attached=await this.readPdfAttachment(w.sourceDocumentId);
      if(!attached||attached.attachmentDocumentId!==binding.attachmentDocumentId||attached.assetPath!==assetPath)throw Error('PDF 的最终绑定尚未核验，请恢复原操作。');
      checkCurrent();return attached;
    });
  }
  /** Read article-level outputs without creating or selecting a reading workspace. */
  async sharedMaterials(sourceId:string):Promise<{note:{id:string;title:string;linked?:true;unavailable?:string};outline:ReaderOutlineMap|null;outlineTitle?:string;issue?:string}|null>{
    const identity=await this.inspection(sourceId);
    if(!identity)return null;
    const record=await this.readSourceRecord(identity),canonical=await this.canonicalNote(identity);
    const selection=await this.describeNote({...identity,linkedNotesDocumentId:canonical.attrs[LINKED_NOTES_ATTR]||undefined},canonical);
    const note={id:selection.documentId,title:selection.title,...(selection.linked?{linked:true as const}:{}),
      ...(selection.unavailable?{unavailable:selection.unavailable}:{})};
    if(!record.outlineMapDocumentId)return {note,outline:null};
    try{
      const documentId=record.outlineMapDocumentId,doc=await this.document(documentId),attrs=doc.attrs;
      if(doc.id!==documentId||attrs.id!==documentId||attrs.type!=='doc'||attrs[A.schema]!=='1'||attrs[A.source]!==sourceId||
         attrs[A.role]!=='reader-outline-map'||!attrs[A.operation]?.trim()||Object.hasOwn(attrs,A.workspace)||Object.hasOwn(attrs,A.work))throw Error('共享资料的原生归属已变化');
      const outline=parseOutlineMap(await this.payload(doc,'map-json-v1'),{sourceDocumentId:sourceId,outlineMapDocumentId:doc.id});
      return {note,outline,outlineTitle:title(doc.attrs.title||outline.title)};
    }catch(error){return {note,outline:null,issue:error instanceof Error?error.message:String(error)};}
  }
  private async workspaceSnapshot(workspaceId:string,expectedOperationId?:string,sourceHint?:string,anchors?:string[]){
    // Never share this inventory between openings, writes, or the final activation check.
    const index=sourceHint?await openingIndex(this.kernel,sourceHint,workspaceId,anchors):undefined;
    return this.resolveWorkspace(workspaceId,expectedOperationId,index?{...index,sourceId:id(sourceHint)}:undefined);
  }
  private async resolveWorkspace(workspaceId:string,expectedOperationId?:string,index?:WorkspaceRoots,creation=false){
    const observed=index?.docs;
    if(!index)await this.supported();
    const known=index?await this.inspection(index.sourceId,index.inventory):undefined;
    const doc=observed?observed.get(workspaceId):await this.document(workspaceId);
    if(!doc)throw Error('阅读记录归属不可核实');
    const a=doc.attrs;
    if(doc.id!==workspaceId||a.id!==workspaceId||a.type!=='doc'||a[A.role]!=='reader-workspace'||a[A.workspace]!==workspaceId||a[A.schema]!=='1')throw Error('阅读记录身份不符');
    if(expectedOperationId!==undefined&&a[A.operation]!==expectedOperationId)throw Error('Reader 阅读记录创建操作与项目归属不符');
    const identity=observed?known:await this.inspection(id(a[A.source]));
    if(!identity||identity.sourceDocumentId!==a[A.source]||!identity.workspaces.some(w=>w.workspaceId===workspaceId))throw Error('阅读记录归属不可核实');
    if(creation&&index&&this.kernel.read.readCreationPayloadProofs&&this.kernel.read.readDocumentAttrs){
      const parent=index.docs.get(identity.containerId),map=index.docs.get(id(identity.outlineMapDocumentId));
      if(!parent||!map)throw Error('Reader 载荷归属已变化');
      const proofs=await this.kernel.read.readCreationPayloadProofs([parent,doc,map]);
      if(!proofs.has(parent.id)||!proofs.has(doc.id)||!proofs.has(map.id))throw Error('Reader 载荷归属证明不完整');
      index={...index,proofs};
    }
    const [record,value]=await Promise.all([
      this.readSourceRecord(identity,false,index),
      index?.payloads?this.decodePayload(index.payloads.get(workspaceId)??''):this.payload(doc,'reader-workspace-v1',index?.proofs?.get(workspaceId))
    ]);
    if(!object(value)||value.schemaVersion!==1||value.state!=='ready'||value.workspaceId!==workspaceId||value.sourceDocumentId!==identity.sourceDocumentId||value.defaultAgent!==null)throw Error('阅读记录载荷身份或格式不符');
    const source=observed?.get(identity.sourceDocumentId)??await this.original(identity.sourceDocumentId);
    if(source.attrs[A.role]||source.attrs[NOTEBOOK_ATTR])throw Error('Reader 角色文档不能作为新的原文');
    const canonical=observed?.get(identity.notesDocumentId)??await this.canonicalNote(identity);
    assertCanonicalNote(identity,canonical.attrs);
    const linkedNotesDocumentId=canonical.attrs[LINKED_NOTES_ATTR];
    const workspace:ReaderWorkspace={schemaVersion:1,workspaceId,sourceDocumentId:source.id,containerId:identity.containerId,notesDocumentId:identity.notesDocumentId,
      ...(linkedNotesDocumentId?{linkedNotesDocumentId}:{}),outlineMapDocumentId:id(record.outlineMapDocumentId),title:title(doc.attrs.title||value.title),
      sourceTitle:title(source.attrs.title||'原文'),defaultAgent:null,state:'ready'};
    const noPdf=!identity.attachmentDocumentId&&!Object.hasOwn(record,'pdfBinding')&&!Object.values(PDF_ORIGIN).some(k=>Object.hasOwn(source.attrs,k));
    if(creation)await this.readOutlinePayload(workspace,observed?.get(workspace.outlineMapDocumentId),index?.proofs?.get(workspace.outlineMapDocumentId));
    return {workspace,canonical,noPdf,anchorRoots:index?.anchorRoots,proofs:index?.proofs};
  }
  async openSnapshot(workspaceId:string,operationId:string,sourceId:string,anchors?:string[]):Promise<ReaderOpening>{
    const {workspace,canonical,noPdf,anchorRoots}=await this.workspaceSnapshot(workspaceId,operationId,sourceId,anchors);
    const note=await this.describeNote(workspace,canonical);
    const initialOutline=note.linked?undefined:()=>this.noteHeadings(workspace,canonical);
    return {workspace,note,noPdf,anchorRoots,initialOutline,initialSourceOutline:()=>this.readOutline(sourceId)};
  }
  async loadWorkspace(workspaceId:string,expectedOperationId?:string,sourceId?:string):Promise<ReaderWorkspace>{
    return (await this.workspaceSnapshot(workspaceId,expectedOperationId,sourceId)).workspace;
  }
  private async checkNoteBinding(owner:NoteBinding):Promise<void>{
    const attrs=await this.attrs(owner.notesDocumentId);
    assertCanonicalNote(owner,attrs);
    if((attrs[LINKED_NOTES_ATTR]||undefined)!==owner.linkedNotesDocumentId)throw noteBindingChanged();
  }
  private async noteSnapshot(expected:ReaderWorkspace){
    const snapshot=await this.workspaceSnapshot(expected.workspaceId);
    assertNoteWorkspace(expected,snapshot.workspace);
    return snapshot;
  }
  private async verifiedNoteRoot(expected:ReaderWorkspace):Promise<ReaderNativeDocument>{
    const {workspace,canonical}=await this.noteSnapshot(expected);
    return (await this.currentLinkedNote(workspace))??canonical;
  }
  private async currentLinkedNote(workspace:ReaderWorkspace):Promise<ReaderNativeDocument|undefined>{
    const root=workspace.linkedNotesDocumentId===undefined?undefined:await readLinkedNote(this.kernel,workspace,readerNoteId(workspace));
    await this.checkNoteBinding(workspace);
    return root;
  }
  private async describeNote(binding:NoteBinding,canonical:ReaderNativeDocument):Promise<ReaderNoteSelection>{
    const defaultTitle=title(canonical.attrs.title||'阅读笔记'),target=binding.linkedNotesDocumentId;
    if(target===undefined){
      await this.checkNoteBinding(binding);
      return {documentId:canonical.id,title:defaultTitle,defaultTitle,linked:false};
    }
    let selection:ReaderNoteSelection;
    try{
      const root=await readLinkedNote(this.kernel,binding,target);
      const kind=notebookKind(binding,root);
      selection={documentId:target,title:title(root.attrs.title),defaultTitle,linked:true,...(kind?{notebookKind:kind}:{})};
    }catch(error){
      selection={documentId:target,title:'已关联笔记',defaultTitle,linked:true,unavailable:error instanceof Error?error.message:String(error)};
    }
    await this.checkNoteBinding(binding);
    return selection;
  }
  async noteSelection(workspace:ReaderWorkspace):Promise<ReaderNoteSelection>{
    const snapshot=await this.noteSnapshot({...workspace});
    return this.describeNote(snapshot.workspace,snapshot.canonical);
  }
  async listNotebooks(workspace:ReaderWorkspace):Promise<NotebookSummary[]>{
    const {workspace:owner,canonical}=await this.noteSnapshot({...workspace});
    const docs=await this.kernel.read.listDirectDocuments(canonical.id);
    await this.checkNoteBinding(owner);
    return docs.map(d=>notebookEntry(owner,canonical,d)).filter((v):v is NotebookSummary=>!!v);
  }
  createNotebook(workspace:ReaderWorkspace,input:NotebookPlan,isCurrent:()=>boolean):Promise<NotebookSummary>{
    const expected={...workspace},plan=structuredClone(input);
    return this.manage(async()=>{
      const check=()=>{if(!isCurrent())throw noteBindingChanged();};
      check();validatePlan(plan);
      const {canonical}=await this.noteSnapshot(expected);
      return writeNotebook({kernel:this.kernel,canonical,workspace:expected,plan,nextId:this.nextId,escapeHeading,
        authorize:async()=>{
          check();
          if(plan.kind==='outline'){
            const live=outlineLines(await this.sourceOutline(expected.sourceDocumentId));
            if(live.length!==plan.lines.length||live.some((h,i)=>h.sourceId!==plan.lines[i].sourceId||h.text!==plan.lines[i].text))
              throw Error('原文目录已变化，请重新预览。');
          }
          await this.checkNoteBinding(expected);check();
        }});
    });
  }
  setNoteSelection(workspace:ReaderWorkspace,targetId:string|null,isCurrent:()=>boolean=()=>true):Promise<ReaderWorkspace>{
    const expected={...workspace};
    const checkCurrent=()=>{if(!isCurrent())throw noteBindingChanged();};
    return this.manage(async()=>{
      checkCurrent();
      const {workspace:current}=await this.noteSnapshot(expected);
      if(targetId!==null){
        await readLinkedNote(this.kernel,current,targetId);
        await this.noteSnapshot(current);
      }
      checkCurrent();
      if((current.linkedNotesDocumentId??null)===targetId)return current;
      const {linkedNotesDocumentId:previous,...base}=current;
      const updated=targetId===null?base:{...base,linkedNotesDocumentId:targetId};
      try{
        await this.kernel.call('/api/attr/setBlockAttrs',{id:current.notesDocumentId,attrs:{[LINKED_NOTES_ATTR]:targetId??''}});
      }catch(error){
        // A lost acknowledgement can still be confirmed from the one native binding.
        try{await this.checkNoteBinding(updated);}catch{throw error;}
      }
      await this.verifiedNoteRoot(updated);
      return updated;
    });
  }
  async source(documentId:string):Promise<{sourceDocumentId:string;title:string;workspaces:ReaderWorkspace[]}>{
    await this.supported();let doc=await this.document(documentId);if(doc.attrs[A.role])doc=await this.original(id(doc.attrs[A.source]));else await this.original(doc.id);
    const identity=await this.inspection(doc.id),workspaces:ReaderWorkspace[]=[];
    if(identity)for(const w of identity.workspaces)workspaces.push(await this.loadWorkspace(w.workspaceId));
    return {sourceDocumentId:doc.id,title:title(doc.attrs.title||'原文'),workspaces};
  }
  async recent():Promise<ReaderWorkspace[]>{
    await this.supported();const value=await this.storage.loadData('reader-v1-recent');if(value===undefined||value==='')return [];
    if(!object(value)||value.schemaVersion!==1||!Array.isArray(value.workspaceIds)||value.workspaceIds.length>100||value.workspaceIds.some(v=>!isValidDocumentRootId(v)))throw Error('Reader 最近项目索引损坏；可从原文重新打开，未覆盖索引');
    const result:ReaderWorkspace[]=[];for(const w of value.workspaceIds)result.push(await this.loadWorkspace(w));return result;
  }
  async searchSources(query:string):Promise<{items:ReaderSourceCandidate[];hasMore:boolean}>{
    return this.searchDocuments(query);
  }
  async searchNotes(workspace:ReaderWorkspace,query:string):Promise<{items:ReaderSourceCandidate[];hasMore:boolean}>{
    return this.searchDocuments(query,noteSearchFilter(workspace));
  }
  private async searchDocuments(query:string,noteFilter=''):Promise<{items:ReaderSourceCandidate[];hasMore:boolean}>{
    await this.supported();if(typeof query!=='string'||query.length>160||/[\u0000-\u001f]/.test(query))throw Error('资料搜索内容无效');
    const text=query.trim().replace(/'/g,"''"),like=text.replace(/[\\%_]/g,'\\$&');
    await this.kernel.call('/api/sqlite/flushTransaction');
    const rows=await this.kernel.call('/api/query/sql',{stmt:`/* reader_source_candidates */ select b.id,b.root_id,b.type,b.content,b.hpath,${noteFilter?'b.box,':''}(select value from attributes where block_id=b.id and name='${A.role}' limit 1) as reader_role from blocks b where b.type='d' and not exists (select 1 from attributes where block_id=b.id and (name='${A.role}' or name='${NOTEBOOK_ATTR}') and value!='') ${noteFilter} and (b.id='${text}' or b.content like '%${like}%' escape '\\') order by b.updated desc,b.id limit 26`});
    if(!Array.isArray(rows)||rows.length>26||new Set(rows.map(r=>object(r)?r.id:null)).size!==rows.length||rows.some(r=>!object(r)||!isValidDocumentRootId(r.id)||r.root_id!==r.id||r.type!=='d'||typeof r.content!=='string'||r.content.length>512||typeof r.hpath!=='string'||r.hpath.length>4096||(r.reader_role!==null&&typeof r.reader_role!=='string')))throw Error('资料搜索结果身份或完整性不符');
    // Native identity is checked again on explicit selection; never use a search row as creation authority.
    const visible=rows.filter(r=>!r.reader_role).slice(0,25);
    const items=visible.map(r=>({documentId:r.id,title:r.content.trim()||'未命名文档',path:r.hpath}));
    if(noteFilter){
      const duplicate=duplicateNoteLocations(items);
      if(duplicate.size){
        // One optional name lookup for the whole result, never one per row.
        try{
          const data=await this.kernel.call('/api/notebook/lsNotebooks');
          if(object(data)&&Array.isArray(data.notebooks)){
            const names=new Map<string,string>();
            for(const book of data.notebooks){
              if(object(book)&&book.closed!==true&&typeof book.id==='string'&&typeof book.name==='string'&&book.name.trim())
                names.set(book.id,book.name.trim());
            }
            items.forEach((item,i)=>{
              const name=names.get(visible[i].box);
              if(name&&duplicate.has(item.documentId))item.path=name+' '+item.path;
            });
          }
        }catch{/* The picker can still distinguish identical paths by document ID. */}
      }
    }
    return {items,hasMore:rows.length>25};
  }
  private async remember(workspaceId:string):Promise<void>{const old=await this.storage.loadData('reader-v1-recent');if(old!==undefined&&old!==''&&(!object(old)||old.schemaVersion!==1||!Array.isArray(old.workspaceIds)||old.workspaceIds.some(v=>!isValidDocumentRootId(v))))throw Error('Reader 最近项目索引损坏');const ids=object(old)?old.workspaceIds as string[]:[];await this.save('reader-v1-recent',{schemaVersion:1,workspaceIds:[workspaceId,...ids.filter(x=>x!==workspaceId)].slice(0,100)});}
  async sourceOutline(sourceId:string):Promise<ReaderHeading[]>{
    await this.original(sourceId);return this.readOutline(sourceId);
  }
  private async readOutline(sourceId:string):Promise<ReaderHeading[]>{
    const outline=await this.kernel.call('/api/outline/getDocOutline',{id:sourceId});
    // SiYuan 3.8.10 returns successful data:null for a valid document with no headings.
    if(outline===null)return [];if(!Array.isArray(outline))throw Error('原生大纲格式错误');
    const heads:{id:string;parentId:string|null;level:number}[]=[];
    const walk=(nodes:unknown[],parentId:string|null,depth:number)=>{if(depth>12)throw Error('原文大纲超过当前12层预算');for(const n of nodes){if(!object(n)||!/^h[1-6]$/.test(String(n.subType)))throw Error('原生大纲节点格式错误');const item={id:id(n.id),parentId,level:Number(String(n.subType).slice(1))};heads.push(item);if(heads.length>499)throw Error('原文大纲超过当前500节点预算，未截断');const children=n.blocks??n.children??[];if(!Array.isArray(children))throw Error('原生大纲不完整');walk(children,item.id,depth+1);}};
    walk(outline,null,0);if(!heads.length)return [];if(new Set(heads.map(h=>h.id)).size!==heads.length)throw Error('原生大纲重复 ID');
    await this.kernel.call('/api/sqlite/flushTransaction');const rows=await this.kernel.call('/api/query/sql',{stmt:`select id, root_id, type, subtype, content from blocks where id in (${heads.map(h=>`'${h.id}'`).join(',')}) limit 501`});
    if(!Array.isArray(rows)||rows.length!==heads.length||rows.some(r=>!object(r)||r.root_id!==sourceId||r.type!=='h'||typeof r.content!=='string'||r.content.length>4096)||!idsEqual(rows.map(r=>r.id),heads.map(h=>h.id)))throw Error('原生大纲来源未能完整核实');
    const titles=new Map(rows.map(row=>[row.id,row.content]));
    return heads.map(h=>({...h,text:titles.get(h.id)!}));
  }
  private async tree(sourceId:string,mapId:string,heads:ReaderHeading[]):Promise<ReaderOutlineMap>{
    const hash=await digest(heads),root:ReaderTreeNode={id:sourceId,text:'原文大纲',sourceRefs:[{kind:'document',documentId:sourceId,digest:hash}],children:[]},nodes=new Map<string,ReaderTreeNode>();
    for(const h of heads){const n:ReaderTreeNode={id:h.id,text:h.text,sourceRefs:[{kind:'block',documentId:sourceId,blockId:h.id,digest:hash}],children:[]};nodes.set(h.id,n);const parent=h.parentId?nodes.get(h.parentId):root;if(!parent)throw Error('大纲父级顺序不完整');parent.children.push(n);}
    return {schemaVersion:1,mapDocumentId:mapId,kind:'outline',sourceDocumentId:sourceId,workspaceId:null,title:'原文大纲',scope:{kind:'full-document'},sourceSnapshotDigest:hash,tree:root,generatedBy:null};
  }
  private code(value:unknown,proofId:string,operation:string,kind:string):string{return '```json\n'+JSON.stringify(value)+'\n```\n'+`{: id="${proofId}" ${A.operation}="${operation}" ${MARKER}="${kind}"}\n`;}
  private async prepare(checked:CheckedOriginal,workspaceTitle:string,operation:string,observed:ReaderNativeDocument[]):Promise<Intent>{
    const {source}=checked;
    await this.inventory();
    // With no roles, inspection independently confirms absence and sourceOutline
    // rechecks the original. Existing roles always require a fresh inventory.
    const host=observed.length?this.kernel.read:this.creationRoots(checked,observed).inventory;
    const identity=await this.inspection(source.id,host),workspaceId=this.nextId(),roles:RolePlan[]=[];
    const containerId=identity?.containerId??this.nextId(),notesId=identity?.notesDocumentId??this.nextId(),mapId=identity?.outlineMapDocumentId??this.nextId();
    if(identity)await this.sourceRecord(identity);
    const workspace:ReaderWorkspace={schemaVersion:1,workspaceId,sourceDocumentId:source.id,containerId,notesDocumentId:notesId,outlineMapDocumentId:mapId,title:workspaceTitle,sourceTitle:title(source.attrs.title||'原文'),defaultAgent:null,state:'ready'};
    const add=(role:RolePlan['role'],documentId:string,parentId:string,kind:string,payload:unknown)=>{const proofId=this.nextId();roles.push({id:documentId,parentId,role,proofId,payloadKind:kind,markdown:this.code(payload,proofId,operation,kind)});};
    if(!identity){
      const heads=await this.sourceOutline(source.id);
      add('reader-container',containerId,source.id,'reader-source-v1',{schemaVersion:1,sourceDocumentId:source.id,containerId,notesDocumentId:notesId,attachmentDocumentId:null,outlineMapDocumentId:mapId,state:'ready'});
      const outline=this.initialNotes==='outline';
      const levels=outline?noteLevels(heads):[];
      const notes=(outline&&heads.length?heads:[{id:'',text:heads.length?'随手记':'全文',parentId:null,level:2}]).map((h,i)=>({id:this.nextId(),source:h.id,text:h.text,level:levels[i]??2}));
      const markdown=notes.map(h=>`${'#'.repeat(h.level)} ${escapeHeading(h.text)}\n{: id="${h.id}" ${A.operation}="${operation}" ${SOURCE_HEADING}="${h.source}" ${NOTE_LEVEL}="${h.level}"}\n`).join('\n');
      roles.push({id:notesId,parentId:containerId,role:'reader-notes',proofId:notes[0].id,
        markdown:outline?markdown:markdown+this.writingLine(this.nextId())});
      add('reader-outline-map',mapId,containerId,'map-json-v1',await this.tree(source.id,mapId,heads));
    } else if(!identity.outlineMapDocumentId)throw Error('已有 Reader 缺少本增量所需大纲载荷，请单独迁移；未自动改写');
    add('reader-workspace',workspaceId,containerId,'reader-workspace-v1',{schemaVersion:1,workspaceId,sourceDocumentId:source.id,title:workspaceTitle,defaultAgent:null,state:'ready'});
    return {schemaVersion:1,sourceId:source.id,notebookId:source.notebookId,operation,state:'pending',workspace,roles};
  }

  private async ensureRole(intent:Intent,plan:RolePlan):Promise<void>{
    const read=this.kernel.read;
    let createdProof:Record<string,string>|undefined;
    let existing=read.readCreationTarget?await read.readCreationTarget(plan.id,plan.parentId):
      await read.readDocument(plan.id)??await this.document(plan.parentId);
    if(existing.id!==plan.id){
      // Completed receipts deliberately carry no creation payload. A damaged
      // or rolled-back state marker must never turn one into a blank write.
      if(!plan.markdown)throw Error('创建记录缺少原文内容，请核对已有文档');
      if(existing.id!==plan.parentId||existing.notebookId!==intent.notebookId)throw Error('创建期间父文档位置已变化，请核验原操作');
      if(existing.id===intent.sourceId&&(Object.hasOwn(existing.attrs,A.role)||existing.attrs[NOTEBOOK_ATTR]))throw Error('创建期间原文归属已变化，请核验原操作');
      await this.kernel.call('/api/filetree/createDocByParent',{notebook:intent.notebookId,parentID:plan.parentId,id:plan.id,title:{format:'plain',text:plan.role==='reader-container'?'Hermes Reader':plan.role==='reader-notes'?'阅读笔记':plan.role==='reader-outline-map'?'原文大纲':intent.workspace.title},markdown:plan.markdown});
      if(read.readCreationProof){
        const created=await read.readCreationProof(plan.id,plan.proofId);
        existing=created.document;createdProof=created.proof;
      }else existing=await this.document(plan.id);
    }
    if(existing.attrs[A.operation]&&existing.attrs[A.operation]!==intent.operation)throw Error('固定文档 ID 与其他创建操作冲突');
    for(const [key,value] of [[A.schema,'1'],[A.role,plan.role],[A.source,intent.sourceId]])if(Object.hasOwn(existing.attrs,key)&&existing.attrs[key]!==value)throw Error('已存在的 Reader 根角色与创建意图冲突，未改写');
    if(plan.role==='reader-notes'&&existing.attrs[A.operation]===intent.operation&&existing.attrs[A.role]===plan.role&&existing.attrs[A.source]===intent.sourceId&&existing.attrs[INIT]==='ready'&&existing.attrs['custom-hermes-reader-notes-init-op']===intent.operation&&!Object.hasOwn(existing.attrs,A.workspace))return;
    if(!createdProof)await this.belongs(plan.proofId,plan.id);
    const proof=createdProof??await this.attrs(plan.proofId);
    if(proof[A.operation]!==intent.operation)throw Error('缺少原生创建归属证明，不接管已有文档');
    const expected:Record<string,string>={[A.schema]:'1',[A.role]:plan.role,[A.source]:intent.sourceId,[A.operation]:intent.operation};
    if(plan.role==='reader-workspace')expected[A.workspace]=plan.id;
    else if(existing.attrs[A.workspace])throw Error('共享角色意外带有阅读记录归属');
    if(plan.payloadKind){expected[PAYLOAD]=plan.proofId;if(proof[MARKER]!==plan.payloadKind)throw Error('创建载荷证明不符');}
    if(plan.role==='reader-notes'){
      // Pending journals from earlier releases contain only H2 and no
      // level attribute. Validate the exact saved plan, never replan on replay.
      const children=await this.children(plan.id);
      const planned=Array.from(plan.markdown.matchAll(/^(#{1,3}) [^\n]*\n\{: id="([\w-]+)" [^\n]*?custom-hermes-reader-source-heading-id="([\w-]*)"(?: custom-hermes-reader-note-level="([123])")?\}$/gm));
      const writing=/\n\u200b\n\{: id="([\w-]+)"\}\n$/u.exec(plan.markdown);
      if(writing){
        const last=children.pop();
        if(!last||last.type!=='p'||last.id!==writing[1])throw Error('笔记输入位置尚未核实，请重试打开。');
      }
      if(!planned.length||planned.length!==children.length||children.some((b,i)=>b.id!==planned[i][2]||b.type!=='h'||b.subType!=='h'+planned[i][1].length))
        throw Error('笔记初始化读回与固定标题计划不符，未覆盖内容');
      await this.visitHeadingAttrs(children,(child,a,i)=>{
        const level=planned[i][4];
        if(a[A.operation]!==intent.operation||a[SOURCE_HEADING]!==planned[i][3]||a[NOTE_LEVEL]!==level||
           (level?level!==String(planned[i][1].length):child.subType!=='h2'))throw Error('笔记章节映射未核验');
      });
      expected[INIT]='ready';expected['custom-hermes-reader-notes-init-op']=intent.operation;
      if(!Object.hasOwn(existing.attrs,'custom-sy-heading-number'))expected['custom-sy-heading-number']='false';
    }
    if(Object.entries(expected).some(([k,v])=>existing!.attrs[k]!==v))await this.kernel.call('/api/attr/setBlockAttrs',{id:plan.id,attrs:expected});
    const verified=plan.payloadKind?await read.readCreationProof?.(plan.id,plan.proofId):undefined;
    const actual=verified?.document??await this.document(plan.id);
    if(Object.entries(expected).some(([k,v])=>actual.attrs[k]!==v))throw Error('原生根属性待恢复核验');
    if(plan.payloadKind){
      if(verified){
        if(verified.proof[A.operation]!==intent.operation)throw Error('原生创建归属已变化');
        await this.readPayloadBlock(actual,plan.proofId,plan.payloadKind,verified.proof);
      }else await this.payload(actual,plan.payloadKind);
    }
  }
  private creationRoots({source,version}:CheckedOriginal,roles:ReaderNativeDocument[]){
    const sourceId=source.id;
    const docs=new Map(roles.map(doc=>[doc.id,doc]));
    if(docs.has(sourceId)||docs.size!==roles.length)throw Error('Reader 角色身份冲突');
    docs.set(sourceId,source);
    const inventory={
      version:async()=>version,
      readDocument:async(key:string)=>docs.get(key)??null,
      findRoleDocuments:async()=>roles,
    };
    return {sourceId,docs,inventory};
  }
  // Fresh, complete native inventory after all writes. The read-only opening
  // projection must never authorize a creation receipt. Read all three payloads
  // from native blocks before independently confirming the five owners.
  private async createdWorkspace(sourceId:string,workspaceId:string,operation:string){
    const read=this.kernel.read;
    const index=this.creationRoots(await this.checkedOriginal(sourceId),await read.findRoleDocuments(sourceId));
    const {docs}=index;
    const {workspace,proofs}=await this.resolveWorkspace(workspaceId,operation,index,true);
    // Another window may change ownership or replace a payload while the
    // three blocks are being read. Check just these five roots again before
    // acknowledging the journal. Ordinary edits and scroll attributes can vary.
    const fields=['id','type',...Object.values(A),...Object.values(PDF_ORIGIN),INIT,LINKED_NOTES_ATTR,NOTEBOOK_ATTR];
    const roots=[sourceId,workspace.containerId,workspace.notesDocumentId,workspaceId,workspace.outlineMapDocumentId];
    // The outline is decoded after the two smaller records. Re-check all
    // three proof markers with the final roots in case one changed meanwhile.
    const verified=proofs?[...proofs.values()]:[];
    const batch=await read.readDocumentAttrs?.(roots,verified.map(p=>p.blockId));
    for(const {blockId,attrs} of verified){
      const current=batch?.[blockId];
      if(!current||current.id!==blockId||current[MARKER]!==attrs[MARKER]||current[A.operation]!==attrs[A.operation])
        throw Error('阅读资料凭证已变化，请重新打开核验。');
    }
    await Promise.all(roots.map(async root=>{
      const before=docs.get(root)?.attrs,after=batch?batch[root]:await this.attrs(root);
      if(!before||!after||fields.some(key=>before[key]!==after[key]))throw Error('阅读资料归属已变化，请重新打开核验。');
    }));
    return workspace;
  }
  createWorkspace(sourceId:string,workspaceTitle:string,operation:string,options:{remember?:boolean}={}):Promise<ReaderWorkspace>{
    if(typeof operation!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(operation))return Promise.reject(Error('Reader 创建请求缺少稳定操作 ID'));
    const pending=this.creates.get(sourceId);if(pending)return pending.operation===operation?pending.promise:Promise.reject(Error('该原文有未决创建请求，请恢复原操作'));
    const run=this.manage(async()=>{
      const checked=await this.checkedOriginal(sourceId),{source}=checked;
      const key='reader-v1-create-'+source.id,old=await this.storage.loadData(key);
      let intent=old===undefined||old===''?null:parseReaderCreateIntent(old,source.id);
      if(intent&&intent.operation!==operation&&intent.state==='pending')throw Error('该原文有未决创建请求，请恢复原操作');
      if(!intent||intent.operation!==operation){
        // A delayed replay can arrive after a newer completed intent replaced the journal.
        // Native operation markers, never titles, remain the identity proof.
        await this.inventory();
        const observed=await this.kernel.read.findRoleDocuments(sourceId);
        const matches=observed.filter(d=>d.attrs[A.role]==='reader-workspace'&&d.attrs[A.operation]===operation);
        if(matches.length>1)throw Error('Reader 创建操作对应多个阅读记录，已停止写入');
        if(matches.length===1){const workspace=await this.createdWorkspace(source.id,matches[0].id,operation);if(options.remember!==false)await this.remember(workspace.workspaceId);return workspace;}
        intent=await this.prepare(checked,title(workspaceTitle),operation,observed);await this.save(key,intent);
      } else if(intent.state==='pending')await this.inventory();
      if(intent.state==='pending')for(const plan of intent.roles)await this.ensureRole(intent,plan);
      const workspace=await this.createdWorkspace(source.id,intent.workspace.workspaceId,operation);if(options.remember!==false)await this.remember(workspace.workspaceId);
      // Recovery needs the full plan until native contents and ownership
      // have both been verified. A ready replay uses only the original IDs
      // and operation, and independently verifies the native documents.
      if(intent.state==='pending'){
        const roles=intent.roles.map(role=>({...role,markdown:''}));
        await this.save(key,{...intent,state:'ready',roles});
      }
      return workspace;
    });
    this.creates.set(sourceId,{operation,promise:run});void run.finally(()=>{if(this.creates.get(sourceId)?.promise===run)this.creates.delete(sourceId);}).catch(()=>{});return run;
  }
  async reviewNotes(workspace:ReaderWorkspace,document:Document):Promise<string>{
    const snapshot=await this.noteSnapshot({...workspace});
    // Recheck only the selected native root while SiYuan saves and settles its BlockDOM.
    return captureReviewNotes(this.kernel,snapshot.workspace,document,async()=>
      (await this.currentLinkedNote(snapshot.workspace))??snapshot.canonical);
  }
  private async visitHeadingAttrs(heads:NativeBlock[],visit:(h:NativeBlock,a:Record<string,string>,i:number)=>void){
    for(let i=0;i<heads.length;i+=100){
      const batch=heads.slice(i,i+100);
      const data=await this.kernel.call('/api/attr/batchGetBlockAttrs',{ids:batch.map(h=>h.id)});
      if(!object(data))throw Error('笔记章节属性不完整。');
      for(const [j,h] of batch.entries()){
        const a=Object.hasOwn(data,h.id)?data[h.id]:await this.attrs(h.id);
        if(!object(a)||Object.values(a).some(v=>typeof v!=='string')||(a.id!==undefined&&a.id!==h.id))throw Error('笔记章节属性不完整。');
        visit(h,a as Record<string,string>,i+j);
      }
    }
  }
  private async noteChildren(root:ReaderNativeDocument,linked:boolean){
    const blocks=await this.children(root.id);
    if(linked&&!root.attrs[NOTEBOOK_ATTR])return blocks;
    await this.visitHeadingAttrs(blocks.filter(b=>b.type==='h'),(h,a)=>{
      if(linked&&a[A.operation]!==root.attrs[A.operation])return;
      if(a[SOURCE_HEADING])h.sourceHeadingId=id(a[SOURCE_HEADING]);
      if(linked&&typeof a[INITIAL_TITLE]==='string')h.initialTitle=a[INITIAL_TITLE];
      // An ordinary H3 may be a former template label. Only grant new
      // chapter levels to the verified native headings created by Reader.
      if(a[NOTE_LEVEL]!==undefined&&a[A.operation]===root.attrs[A.operation]&&(Object.hasOwn(a,SOURCE_HEADING)||!!root.attrs[NOTEBOOK_ATTR])){
        if(!/^[1-3]$/.test(a[NOTE_LEVEL]))throw Error('笔记章节层级标记无效。');
        h.readerLevel=Number(a[NOTE_LEVEL]);
        if(a[ON_DEMAND]==='1')h.onDemand=true;
      }
    });
    return blocks;
  }
  async notesOutline(workspace:ReaderWorkspace):Promise<ReaderNotesHeading[]>{
    const selected={...workspace};
    return this.noteHeadings(selected,await this.verifiedNoteRoot(selected));
  }
  private async noteHeadings(selected:ReaderWorkspace,root:ReaderNativeDocument):Promise<ReaderNotesHeading[]>{
    const linked=selected.linkedNotesDocumentId!==undefined;
    const result:ReaderNotesHeading[]=[];
    const blocks=await this.noteChildren(root,linked);
    const initial=new Set<string>();
    await Promise.all(blocks.filter(b=>b.initialTitle).map(async b=>{
      if(b.initialTitle===await titleDigest(b.content))initial.add(b.id);
    }));
    for(const [i,block] of blocks.entries()){
      if(!isReaderNoteHeading(block,linked))continue;
      const item:ReaderNotesHeading={id:block.id,text:block.content,sourceHeadingId:block.sourceHeadingId??null,level:Number(block.subType![1])};
      if(block.onDemand)item.onDemand=true;
      // Only the index is filtered. A user paragraph, attachment, or an
      // unrecognised block keeps the heading in view, even without plain text.
      let hasContent=false;
      for(let j=i+1;j<blocks.length;j++){
        const next=blocks[j];
        if(isReaderNoteHeading(next,linked))break;
        // SiYuan drops both content and markdown for untouched writing lines.
        // Image-only paragraphs still have Markdown, so keep those visible.
        if(next.type==='p'&&!/[^\s\u200b\ufeff]/u.test(next.content)&&
          (next.markdown===undefined||typeof next.markdown==='string'&&!/[^\s\u200b\ufeff]/u.test(next.markdown)))continue;
        hasContent=true;
        const text=next.content.replace(/[\s\u200b]+/gu,' ').trim();
        if(text){item.excerpt=text.slice(0,110);break;}
      }
      if(!hasContent&&!block.onDemand&&(item.sourceHeadingId||initial.has(block.id)))item.emptySection=true;
      result.push(item);
    }
    await this.currentLinkedNote(selected);
    return result;
  }
  // SiYuan removes empty Markdown lines. A zero-width placeholder creates a
  // real editable paragraph without seeding the user's notes with prompts.
  private writingLine(blockId:string){return '\n\u200b\n{: id="'+id(blockId)+'"}\n';}

  ensureSectionNote(workspace:ReaderWorkspace,source:ReaderHeading,isCurrent:()=>boolean):Promise<string>{
    const selected={...workspace},heading={...source};
    return this.manage(async()=>{
      const check=()=>{if(!isCurrent())throw Error('阅读位置或笔记已变化，请在当前节重试。');};
      check();
      if(selected.linkedNotesDocumentId===selected.sourceDocumentId)throw Error('只可在本篇默认笔记或新建笔记中创建章节。');
      const root=await this.verifiedNoteRoot(selected);
      if(selected.linkedNotesDocumentId!==undefined&&!notebookKind(selected,root))throw Error('只可在本篇默认笔记或新建笔记中创建章节。');
      const operation=root.attrs[A.operation];
      if(root.id!==readerNoteId(selected)||!/^[\da-f-]{36}$/i.test(operation))throw noteBindingChanged();
      const target=(await this.sourceOutline(selected.sourceDocumentId)).find(h=>h.id===id(heading.id));
      if(!target||target.text!==heading.text||!target.text.trim()||/[\r\n\0]/.test(target.text))
        throw Error('原文章节已改变或标题为空，请刷新目录。');
      const find=(blocks:NativeBlock[])=>{
        const matches=blocks.filter(b=>b.sourceHeadingId===heading.id);
        if(matches.length>1||matches.some(b=>!isReaderNoteHeading(b,false)))
          throw Error('本节的笔记关联不唯一或标题层级已改变，请从目录选择。');
        return matches[0];
      };
      const blocks=await this.noteChildren(root,!!selected.linkedNotesDocumentId),existing=find(blocks);
      await this.checkNoteBinding(selected);check();
      if(existing)return existing.id;
      if(blocks.length>4998)throw Error('笔记空间不足，请先整理已有内容。');
      const blockId=id(this.nextId()),line=id(this.nextId());
      if(blockId===line)throw Error('笔记块身份重复。');
      for(const key of [blockId,line]){
        if(await this.kernel.call('/api/block/checkBlockExist',{id:key})!==false)throw Error('无法核实新笔记块身份。');
      }
      const data='## '+escapeHeading(target.text)+'\n{: id="'+blockId+'" '+A.operation+'="'+operation+'" '+
        SOURCE_HEADING+'="'+target.id+'" '+NOTE_LEVEL+'="2" '+ON_DEMAND+'="1"}\n'+this.writingLine(line);
      // Serialize with other Reader writes. Recheck user navigation and
      // the note binding after native reads and just before the one append.
      const latest=find(await this.noteChildren(root,!!selected.linkedNotesDocumentId));
      await this.checkNoteBinding(selected);check();
      if(latest)return latest.id;
      try{await this.kernel.call('/api/block/appendBlock',{parentID:root.id,dataType:'markdown',data});}
      catch{/* A lost receipt can still be reconciled by both preallocated IDs. */}
      const after=await this.noteChildren(await this.verifiedNoteRoot(selected),!!selected.linkedNotesDocumentId);
      const saved=find(after),body=saved&&after[after.indexOf(saved)+1];
      if(!saved?.onDemand||saved.id!==blockId||body?.type!=='p'||body.id!==line)
        throw Error('尚未核实本节笔记，请刷新笔记目录后重试。');
      check();return saved.id;
    });
  }
  private async structureSnapshot(w:ReaderWorkspace,doc:Document){
    if(w.linkedNotesDocumentId!==undefined)throw Error('只可整理本篇默认笔记。');
    const root=await this.verifiedNoteRoot(w);
    if(root.id!==w.notesDocumentId)throw noteBindingChanged();
    const source=await this.sourceOutline(w.sourceDocumentId);
    const blocks=await this.noteChildren(root,false);
    const value=await this.kernel.call('/api/block/getBlockDOM',{id:root.id,notebook:root.notebookId});
    if(!object(value)||value.id!==root.id||typeof value.dom!=='string')throw Error('笔记内容未能核实。');
    const {changes,updates,skipped}=prepareTitleUpdates(doc,value.dom,blocks,root.attrs[A.operation],source);
    const plan:NoteStructurePlan={noteId:root.id,changes,skipped,digest:await digest([w.workspaceId,root.attrs[A.operation],source,
      blocks.map(b=>[b.id,b.type,b.subType,b.content,b.markdown,b.readerLevel,b.sourceHeadingId])])};
    return {plan,updates,blocks};
  }
  async previewNoteStructure(workspace:ReaderWorkspace,doc:Document):Promise<NoteStructurePlan>{
    return (await this.structureSnapshot({...workspace},doc)).plan;
  }
  applyNoteStructure(workspace:ReaderWorkspace,doc:Document,preview:NoteStructurePlan,isCurrent:()=>boolean):Promise<void>{
    const w={...workspace},expected=JSON.stringify(preview);
    return this.manage(async()=>{
      if(!isCurrent())throw noteBindingChanged();
      const {plan,updates,blocks}=await this.structureSnapshot(w,doc);
      if(expected!==JSON.stringify(plan))throw Error('原文或笔记在预览后已变化，请重新预览。');
      if(!updates.length)return;
      await this.verifiedNoteRoot(w);
      if(!isCurrent())throw noteBindingChanged();
      // A single native transaction, only the blocks in the checked preview.
      // If a response is lost, check the result; never resend automatically.
      try{await this.kernel.call('/api/block/batchUpdateBlock',{blocks:updates});}catch{}
      const after=await this.noteChildren(await this.verifiedNoteRoot(w),false);
      const targets=new Map(plan.changes.map(c=>[c.id,c]));
      if(after.length!==blocks.length||after.some((b,i)=>{
        const c=targets.get(b.id),prev=blocks[i];
        if(b.id!==prev.id||b.type!==prev.type)return true;
        return c?b.content!==c.text||b.subType!=='h'+c.level||b.readerLevel!==c.level||b.sourceHeadingId!==c.sourceId:
          b.content!==prev.content||b.markdown!==prev.markdown||b.subType!==prev.subType;
      }))throw Error('整理结果未能完整核对，请返回笔记查看，未重复提交。');
    });
  }
  private async readOutlinePayload(w:ReaderWorkspace,doc:ReaderNativeDocument|undefined,proof?:ReaderPayloadProof){
    if(!doc||doc.id!==w.outlineMapDocumentId||doc.attrs[A.role]!=='reader-outline-map'||doc.attrs[A.source]!==w.sourceDocumentId)throw Error('导图角色身份不符');
    const blockId=id(doc.attrs[PAYLOAD]);
    const map=parseOutlineMap(await this.payload(doc,'map-json-v1',proof),w);
    return {map,blockId};
  }
  private async checkedOutline(workspace:ReaderWorkspace){
    const w=await this.loadWorkspace(workspace.workspaceId);
    if(w.outlineMapDocumentId!==workspace.outlineMapDocumentId||w.sourceDocumentId!==workspace.sourceDocumentId)throw Error('导图归属发生变化');
    return this.readOutlinePayload(w,await this.document(w.outlineMapDocumentId));
  }
  async loadOutlineMap(workspace:ReaderWorkspace):Promise<ReaderOutlineMap>{
    return (await this.checkedOutline(workspace)).map;
  }
  private async outlineUpdate(w:ReaderWorkspace):Promise<OutlineUpdate|null> {
    return parseOutlineUpdate(await this.storage.loadData('reader-v1-outline-refresh-'+w.outlineMapDocumentId),w);
  }
  async inspectOutlineMap(workspace:ReaderWorkspace):Promise<ReaderOutlineStatus> {
    const {map,blockId}=await this.checkedOutline(workspace),headings=await this.sourceOutline(map.sourceDocumentId),currentSnapshotDigest=await digest(headings),entry=await this.outlineUpdate(workspace);
    return {map,payloadDigest:await digest({map,blockId}),headings,currentSnapshotDigest,stale:map.sourceSnapshotDigest!==currentSnapshotDigest,pendingRequest:entry?.state==='pending'?{...entry.request}:null};
  }
  refreshOutlineMap(workspace:ReaderWorkspace,request:ReaderOutlineRefreshRequest):Promise<ReaderOutlineMap> {
    // Freeze caller-owned values before queuing, including retries and navigation away.
    const frozenWorkspace={...workspace},frozenRequest={...request};
    return this.manage(async()=>{
      const request=parseOutlineRequest(frozenRequest),w=await this.loadWorkspace(frozenWorkspace.workspaceId);
      if(w.sourceDocumentId!==frozenWorkspace.sourceDocumentId||w.outlineMapDocumentId!==frozenWorkspace.outlineMapDocumentId)throw Error('导图归属发生变化');
      const {map:current,blockId:inspectedBlockId}=await this.readOutlinePayload(w,await this.document(w.outlineMapDocumentId)),currentDigest=await digest({map:current,blockId:inspectedBlockId}),prior=await this.outlineUpdate(w),key='reader-v1-outline-refresh-'+w.outlineMapDocumentId;
      if(prior?.request.operationId===request.operationId){
        if(!same(prior.request,request))throw Error('同一大纲更新操作不能更改参数');
        const doc=await this.document(w.outlineMapDocumentId);
        if(doc.attrs[PAYLOAD]!==prior.blockId)throw Error('大纲载荷块身份发生变化');
        if(prior.state==='cancelled')throw Error('原更新已在提交前取消，请检查更新后重新发起');
        // A lost acknowledgement is not permission to send another native write.
        if(currentDigest!==prior.targetDigest)throw Error(prior.state==='pending'?'上次大纲更新结果仍未知，请核验原操作；未重复写入':'导图在上次更新后发生变化，请检查更新');
        if(prior.state==='pending')await this.save(key,{...prior,state:'ready'});return current;
      }
      if(prior?.state==='pending')throw Error('大纲有未决更新，请先核验原操作');
      if(currentDigest!==request.expectedPayloadDigest)throw Error('已保存导图发生变化，请检查更新后重试');
      const headings=await this.sourceOutline(w.sourceDocumentId),target=parseOutlineMap(await this.tree(w.sourceDocumentId,w.outlineMapDocumentId,headings),w);
      if(target.sourceSnapshotDigest!==request.expectedSourceDigest)throw Error('原文章节再次变化，请检查更新后重试');
      if(current.sourceSnapshotDigest===target.sourceSnapshotDigest)return current;
      const doc=await this.document(w.outlineMapDocumentId),blockId=id(doc.attrs[PAYLOAD]);await this.belongs(blockId,doc.id);
      if(blockId!==inspectedBlockId)throw Error('大纲载荷块身份发生变化');
      const raw=await this.blockText(blockId);
      // Retain the native block's complete IAL, including custom attributes and creation proof.
      const data=raw.replace(/^(```json\s*\n)[\s\S]*?(\n```)/,(_all,start,end)=>start+JSON.stringify(target)+end);
      if(data===raw||!raw.trimStart().startsWith('```json'))throw Error('大纲载荷原文格式变化，未覆盖');
      const entry:OutlineUpdate={schemaVersion:1,sourceId:w.sourceDocumentId,mapId:doc.id,blockId,request,target,targetDigest:await digest({map:target,blockId}),state:'pending'};
      await this.save(key,entry);
      try {
        const verified=await this.loadOutlineMap(w),latestDoc=await this.document(doc.id);
        if(latestDoc.attrs[PAYLOAD]!==blockId||await digest({map:verified,blockId})!==currentDigest||await this.blockText(blockId)!==raw)throw Error('导图在准备期间变化，请检查更新后重试');
        if(await digest(await this.sourceOutline(w.sourceDocumentId))!==request.expectedSourceDigest)throw Error('原文章节再次变化，请检查更新后重试');
      } catch(error) {await this.save(key,{...entry,state:'cancelled'});throw error;}
      await this.kernel.call('/api/block/updateBlock',{id:blockId,dataType:'markdown',data});
      const readback=await this.loadOutlineMap(w),after=await this.document(doc.id);
      if(after.attrs[PAYLOAD]!==blockId||await digest({map:readback,blockId})!==entry.targetDigest)throw Error('大纲更新结果待核验；未重复写入');
      await this.save(key,{...entry,state:'ready'});return readback;
    });
  }
  workMapSaveStarted(workId:string,operationId:string):Promise<boolean>{
    return this.manage(async()=>{await this.supported();return this.workMaps.started(workId,operationId);});
  }
  async listWorkMaps(workId:string):Promise<WorkMapSummary[]>{
    await this.supported();return this.workMaps.list(workId);
  }
  async loadWorkMap(workId:string,mapDocumentId:string):Promise<SavedWorkMap>{
    await this.supported();return this.workMaps.load(workId,mapDocumentId);
  }
  async loadWorkMapNotes(workId:string,mapId:string){
    return new NativeMapAnnotations(this.kernel,(work,id)=>this.loadWorkMap(work,id)).load(workId,mapId);
  }
  async saveWorkMapNote(workId:string,mapId:string,change:MapNoteChange){
    const frozen=structuredClone(change);
    return this.manage(()=>new NativeMapAnnotations(this.kernel,(work,id)=>this.loadWorkMap(work,id)).save(workId,mapId,frozen));
  }
  async saveWorkMap(workId:string,workspace:ReaderWorkspace,preview:WorkMapPreview,verifyScope?:()=>Promise<void>):Promise<SavedWorkMap>{
    const target={...workspace},frozen=validateWorkMapPreview(preview);
    return this.manage(()=>this.workMaps.save(workId,target,frozen,verifyScope));
  }
  async listAiMaps(workspace:ReaderWorkspace):Promise<ReaderAiMapSummary[]>{
    const w=await this.loadWorkspace(workspace.workspaceId),identity=await this.inspection(w.sourceDocumentId);
    const owned=identity?.workspaces.find(item=>item.workspaceId===w.workspaceId);if(!owned)throw Error('AI 导图的项目归属无法核验');
    const result:ReaderAiMapSummary[]=[];
    for(const mapId of [...owned.aiMapDocumentIds].sort()){const doc=await this.document(mapId);if(doc.attrs[A.role]!=='reader-ai-map'||doc.attrs[A.workspace]!==w.workspaceId||doc.attrs[A.source]!==w.sourceDocumentId)throw Error('AI 导图归属发生变化');result.push({mapDocumentId:mapId,title:title(doc.attrs.title||'AI 导图')});}
    return result;
  }
  async loadAiMap(workspace:ReaderWorkspace,mapDocumentId:string):Promise<ReaderAiMap>{
    const w=await this.loadWorkspace(workspace.workspaceId);id(mapDocumentId);
    if(!(await this.listAiMaps(w)).some(m=>m.mapDocumentId===mapDocumentId))throw Error('AI 导图不属于当前项目');
    const doc=await this.document(mapDocumentId);if(doc.attrs[A.schema]!=='1'||doc.attrs[A.role]!=='reader-ai-map'||doc.attrs[A.source]!==w.sourceDocumentId||doc.attrs[A.workspace]!==w.workspaceId)throw Error('AI 导图原生归属发生变化');
    const workId=workMapOwner(doc.attrs);
    if(workId){
      const saved=await this.loadWorkMap(workId,doc.id);
      if(saved.workspaceId!==w.workspaceId||saved.sourceDocumentId!==w.sourceDocumentId)throw Error('AI 导图的来源阅读记录已变化');
      return saved;
    }
    const map=await this.payload(doc,'map-json-v1');
    if(hasWorkMapPayload(map))throw Error('AI 导图缺少原生项目归属凭证');
    if(!object(map)||map.schemaVersion!==1||map.mapDocumentId!==doc.id||map.kind!=='ai'||map.sourceDocumentId!==w.sourceDocumentId||map.workspaceId!==w.workspaceId||!object(map.scope)||map.scope.kind!=='full-document'||typeof map.sourceSnapshotDigest!=='string'||!/^[a-f0-9]{64}$/.test(map.sourceSnapshotDigest))throw Error('AI 导图身份或范围不支持；当前只读取原文全文范围的已保存树图');
    title(map.title);const provenance=map.generatedBy,agent=object(map.generatedBy)?map.generatedBy.agent:null;
    const label=(x:unknown)=>typeof x==='string'&&x.trim().length>0&&x.length<=512;
    if(!object(provenance)||!object(agent)||!['connectionId','profile','agentId'].every(key=>label(agent[key]))||!(agent.installId===null||label(agent.installId))||!label(provenance.originChatId)||!label(provenance.runId)||typeof provenance.generatedAt!=='string'||!Number.isFinite(Date.parse(provenance.generatedAt)))throw Error('AI 导图缺少完整生成来源记录');
    const seen=new Set<string>(),blocks=new Set<string>();let count=0;
    const visit=(n:unknown,depth:number)=>{if(!object(n)||typeof n.id!=='string'||!n.id||n.id.length>128||seen.has(n.id)||typeof n.text!=='string'||n.text.length>4096||!Array.isArray(n.children)||!Array.isArray(n.sourceRefs)||n.sourceRefs.length>500||depth>12||++count>500)throw Error('AI 导图树结构或预算不符');seen.add(n.id);
      for(const ref of n.sourceRefs){if(!object(ref)||(ref.kind!=='document'&&ref.kind!=='block')||ref.documentId!==w.sourceDocumentId||ref.digest!==map.sourceSnapshotDigest||(ref.kind==='block'&&!isValidDocumentRootId(ref.blockId)))throw Error('AI 导图来源不是当前原文；笔记及未验证附件不能作为来源');if(ref.kind==='block')blocks.add(ref.blockId as string);}
      for(const child of n.children)visit(child,depth+1);
    };visit(map.tree,0);
    for(const blockId of blocks)await this.belongs(blockId,w.sourceDocumentId);
    // Provenance is a saved claim, not a runtime assertion that an Agent was verified here.
    return map as unknown as ReaderAiMap;
  }
  verifyEditorAnchor(root:string,anchor:string){return checkAnchor(this.kernel,root,anchor);}
  async verifySourceBlock(sourceId:string,blockId:string):Promise<void>{await this.original(sourceId);await this.belongs(blockId,sourceId);}
  async locateReviewQuote(workspace:ReaderWorkspace,side:'source'|'notes',quote:string,document:Document):Promise<string> {
    if ((side!=='source' && side!=='notes') || typeof quote!=='string' || !quote.trim() || quote.length>1024) {
      throw Error('这段题卡引文缺少可核验的出处。');
    }
    const selected={...workspace};
    const root=side==='notes' ? await this.verifiedNoteRoot(selected) : await this.original(selected.sourceDocumentId);
    // An exact SQLite text literal keeps punctuation, quotes and Unicode out of the query syntax.
    const bytes=Array.from(new TextEncoder().encode(quote),b=>b.toString(16).padStart(2,'0')).join('');
    const stmt="select id,root_id from blocks where root_id='"+id(root.id)+"' and type in ('p','h') and instr(content,cast(x'"+bytes+"' as text))>0 limit 2";
    const find=async()=>{
      const rows=await this.kernel.call('/api/query/sql',{stmt});
      if (!Array.isArray(rows)||rows.length!==1||!object(rows[0])||rows[0].root_id!==root.id||!isValidDocumentRootId(rows[0].id)) {
        throw Error('当前正文中未能唯一定位这段引文，可在卡片中查看生成时的依据。');
      }
      return rows[0].id;
    };
    await this.kernel.call('/api/sqlite/flushTransaction');
    const blockId=await find();
    await this.belongs(blockId,root.id);
    const result=await this.kernel.call('/api/block/getBlockDOM',{id:blockId,notebook:root.notebookId});
    if (!object(result)||result.id!==blockId||typeof result.dom!=='string') throw Error('引文对应的原生块已变化。');
    verifyNativeExcerpt(document,result.dom,{documentId:root.id,blockId,text:quote});
    if (side==='notes') await this.currentLinkedNote(selected);
    if (await find()!==blockId) throw Error('引文位置已变化，请重新定位。');
    return blockId;
  }
  async verifySaved(workspace:ReaderWorkspace):Promise<{source:string;notes:string}>{
    const selected={...workspace},root=await this.verifiedNoteRoot(selected);
    await this.kernel.call('/api/sqlite/flushTransaction');
    const [source,notes]=await Promise.all([this.blockText(selected.sourceDocumentId),this.blockText(root.id)]);
    await this.currentLinkedNote(selected);
    return {source,notes};
  }
  saveAnswerToChapter(workspace:ReaderWorkspace, headingId:string, answer:ReaderChapterAnswer, isCurrent:()=>boolean, verifyOrigin?:()=>Promise<void>):Promise<void> {
    return this.saveChapterAnswer(workspace,headingId,answer,isCurrent,verifyOrigin);
  }
  saveReviewResponse(workspace:ReaderWorkspace, headingId:string, response:ReaderReviewResponse, isCurrent:()=>boolean, verifyOrigin?:()=>Promise<void>):Promise<void> {
    return this.saveChapterAnswer(workspace,headingId,response,isCurrent,verifyOrigin);
  }
  saveGuideNote(workspace:ReaderWorkspace, headingId:string, response:ReaderReviewResponse, isCurrent:()=>boolean, verifyOrigin:()=>Promise<void>):Promise<void> {
    return this.saveChapterAnswer(workspace,headingId,response,isCurrent,verifyOrigin,true);
  }
  private saveChapterAnswer(workspace:ReaderWorkspace, headingId:string, answer:ReaderChapterAnswer|ReaderReviewResponse, isCurrent:()=>boolean, verifyOrigin?:()=>Promise<void>,guide=false):Promise<void> {
    // The queue may outlive a mounted chat or a mutable caller-owned view model.
    const selected = {...workspace}, sourceAnswer = {...answer};
    return this.manage(async () => {
      const checkCurrent = () => { if (!isCurrent()) throw Error('阅读资料、章节或聊天已切换，请重新选择。'); };
      const checkNotesRoot = () => this.verifiedNoteRoot(selected);
      checkCurrent();
      const noteRoot=await checkNotesRoot(),notesId=noteRoot.id, linked=notesId!==selected.notesDocumentId;
      const study = 'operationId' in sourceAnswer;
      const {identity,keyDigest,contentDigest,text} = study
        ? await prepareReviewAnswerSave(selected,headingId,sourceAnswer)
        : await prepareAnswerSave(selected,headingId,sourceAnswer);
      const origin = study ? undefined : sourceAnswer.origin;
      const marker = guide ? READER_GUIDE_NOTE_ATTR : study ? READER_REVIEW_ANSWER_ATTR : origin==='model' ? READER_MODEL_ANSWER_ATTR : READER_ANSWER_ATTR;
      const key = (guide ? 'reader-guide-note-v1-' : study ? 'reader-review-response-v1-' : origin==='model' ? 'reader-v1-model-answer-' : 'reader-v1-answer-') + keyDigest;
      const wholeNote = linked && headingId===notesId && (study || !!notebookKind(selected,noteRoot));
      const chapter = (blocks:NativeBlock[]) => {
        if (!wholeNote) return answerChapter(blocks,headingId,linked);
        if (blocks.some(b=>b.type==='h')) throw Error('笔记已包含标题，请重新选择要写入的章节。');
        return {section:blocks,nextId:null,tailId:blocks.at(-1)?.id??notesId};
      };
      const readChapter = async () => chapter(await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId));
      const checkJournal = async (expected:unknown) => {
        if (!same(await this.storage.loadData(key),expected)) throw Error('回答的保存记录已变化，请核对原操作。');
      };
      const before = await readChapter();
      if (!wholeNote) await this.belongs(headingId,notesId);
      const priorValue = await this.storage.loadData(key);
      const prior = study ? await parseReviewAnswerSave(priorValue,keyDigest) : await parseReaderAnswerSave(priorValue,keyDigest,origin);
      if (prior && (prior.workspaceId!==selected.workspaceId || prior.sourceDocumentId!==selected.sourceDocumentId ||
          prior.headingId!==headingId || prior.contentDigest!==contentDigest) && !(study && prior.state==='cancelled')) {
        throw Error('这条回答或阅读记录已变化，请核对已保存的笔记。');
      }
      const verifyBlock = async (entry:ReaderAnswerSave|ReaderReviewAnswerSave, expectedJournal:unknown, submittedAfter?:string) => {
        await checkNotesRoot();
        const attrs = await this.attrs(entry.blockId);
        if (attrs.id!==entry.blockId || attrs[marker]!==keyDigest) throw Error('已登记的回答块已删除、保存凭证不符或写入结果未知，请核对笔记。');
        await this.belongs(entry.blockId,notesId);
        const {section} = await readChapter();
        const index = section.findIndex(b=>b.id===entry.blockId), block = section[index];
        if (!block) throw Error('已登记的回答块已移出本节或写入结果未知，请核对笔记。');
        if (entry.state!=='ready') {
          if (block.type!=='p' || block.content!==text) throw Error('回答正文写后未能完整核验，请核对原笔记。');
          const anchor = section.findIndex(b=>b.id===attrs[READER_ANSWER_AFTER]);
          const originallyEmpty = wholeNote && attrs[READER_ANSWER_AFTER]===notesId;
          if (originallyEmpty ? index!==0 || (submittedAfter!==undefined && submittedAfter!==notesId) :
              anchor<0 || anchor>=index || (submittedAfter!==undefined && (section[anchor].id!==submittedAfter || anchor!==index-1))) {
            throw Error('回答在本节内的追加位置未能核验，请核对原笔记。');
          }
        }
        await checkJournal(expectedJournal);
        await this.currentLinkedNote(selected);
        if (entry.state!=='ready') await this.save(key,{...entry,state:'ready'});
      };
      if (prior && prior.state !== 'cancelled') { await verifyBlock(prior,priorValue); checkCurrent(); return; }

      // The native marker also survives restoring the native notebook without its private journal.
      await this.kernel.call('/api/sqlite/flushTransaction');
      const rows = await this.kernel.call('/api/query/sql',{stmt:`select b.id,b.root_id from attributes a join blocks b on b.id=a.block_id where a.name='${marker}' and a.value='${keyDigest}' limit 2`});
      if (!Array.isArray(rows) || rows.length>1 || rows.some(r=>!object(r) || !isValidDocumentRootId(r.id) || r.root_id!==notesId)) throw Error('原生回答凭证重复或归属不符，请核对笔记。');
      const blockId = id(prior?.blockId ?? rows[0]?.id ?? this.nextId());
      const entry:ReaderAnswerSave|ReaderReviewAnswerSave = {...identity,schemaVersion:1,blockId,contentDigest,state:'pending'};
      if (rows.length) { await verifyBlock(entry,priorValue); checkCurrent(); return; }
      if (await this.kernel.call('/api/block/checkBlockExist',{id:blockId}) !== false) throw Error('新回答块 ID 已被占用或无法核验。');
      await checkJournal(priorValue);
      checkCurrent();
      await this.save(key,entry);
      let data:string;
      try {
        checkCurrent();
        if (before.tailId!==notesId) await this.belongs(before.tailId,notesId);
        await checkNotesRoot();
        await checkJournal(entry);
        const latest = await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId);
        if (!same(before,chapter(latest))) throw Error('目标笔记章节在准备写入期间已变化，请重新选择。');
        data = answerBlockDom(blockId,keyDigest,before.tailId,text,latest,marker);
        await verifyOrigin?.();
        await this.currentLinkedNote(selected);
        checkCurrent();
      } catch (e) {
        // No native request was dispatched. A later explicit save may use this same block id.
        if (same(await this.storage.loadData(key),entry)) await this.save(key,{...entry,state:'cancelled'});
        throw e;
      }
      const sibling = before.tailId===notesId ? {} : {previousID:before.tailId};
      const result = await this.kernel.call('/api/block/insertBlock',{dataType:'dom',data,parentID:notesId,...sibling});
      const operations = Array.isArray(result) && result.length===1 && object(result[0]) ? result[0].doOperations : null;
      const op = Array.isArray(operations) && operations.length===1 ? operations[0] : null;
      if (!object(op) || op.action!=='insert' || op.id!==blockId || op.parentID!==notesId) throw Error('思源返回的新增回答回执不完整，请核对原操作。');
      await verifyBlock(entry,entry,before.tailId);
      checkCurrent();
    });
  }
  insertTemplate(workspace:ReaderWorkspace,headingId:string,isCurrent:()=>boolean = () => true):Promise<void> {
    const selected = {...workspace};
    return this.manage(async () => {
      const checkCurrent = () => {
        if (!isCurrent()) throw Error('当前笔记或章节已切换，请重新选择写作提示的位置。');
      };
      checkCurrent();
      const noteRoot=await this.verifiedNoteRoot(selected),notesId=noteRoot.id;
      const linked = !!selected.linkedNotesDocumentId;
      id(headingId);
      const chapter = (blocks:NativeBlock[]) => {
        if (linked && headingId === notesId) {
          if (blocks.some(b => b.type === 'h')) throw Error('笔记已包含标题，请重新选择目标章节。');
          return {section:blocks,nextId:null};
        }
        const {section,nextId} = answerChapter(blocks,headingId,linked);
        return {section:section.slice(1),nextId};
      };
      const key = 'reader-v1-template-'+notesId+'-'+headingId;
      const prior = await this.storage.loadData(key);
      if (prior !== undefined && prior !== '' && (!object(prior) || prior.schemaVersion !== 1 ||
        prior.notesId !== notesId || prior.headingId !== headingId ||
        !['pending','ready','cancelled'].includes(String(prior.state)) ||
        typeof prior.operation !== 'string' || !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(prior.operation) ||
        !Array.isArray(prior.ids) || !prior.ids.length || prior.ids.length > NOTE_TEMPLATE.length ||
        prior.ids.some(x => !isValidDocumentRootId(x)) || new Set(prior.ids).size !== prior.ids.length)) {
        throw Error('模板操作日志损坏');
      }
      const checkJournal = async (expected:unknown) => {
        if (!same(await this.storage.loadData(key),expected)) throw Error('写作提示的保存记录已变化，请核对原操作。');
      };
      const readItems = async (section:NativeBlock[]) => {
        const items = new Map<string,{id:string;operation:string|null}>();
        for (let i = 0; i < section.length; i += 100) {
          const batch = section.slice(i,i+100);
          const attrs = await this.kernel.call('/api/attr/batchGetBlockAttrs',{ids:batch.map(b => b.id)});
          if (!object(attrs)) throw Error('笔记段落属性未能核验');
          for (const block of batch) {
            const a = attrs[block.id] ?? await this.attrs(block.id);
            if (!object(a) || Object.values(a).some(value => typeof value !== 'string')) throw Error('笔记段落属性未能核验');
            // A native edit may replace the wording or change the type of a marked paragraph.
            const marker = a[NOTE_TEMPLATE_ATTR];
            const item = NOTE_TEMPLATE.find(t => marker ? t.key === marker :
              block.type === 'h' && block.subType === 'h3' && block.content === t.label);
            if (!item) continue;
            if (items.has(item.key)) throw Error('本节有多个相同的模板项目，请先核对');
            items.set(item.key,{id:block.id,operation:marker && typeof a[A.operation] === 'string' ? a[A.operation] as string : null});
          }
        }
        return items;
      };
      const children = await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId);
      const {section,nextId} = chapter(children);
      const present = await readItems(section);
      if (object(prior) && prior.state === 'pending') {
        const matches = [...present.values()].filter(item => item.operation === prior.operation);
        if (!idsEqual(prior.ids as string[],matches.map(item => item.id))) throw Error('模板写入结果仍未知，请核验原操作');
        await checkJournal(prior);
        await this.verifiedNoteRoot(selected);
        checkCurrent();
        await this.save(key,{...prior,state:'ready'});
        return;
      }
      const missing = NOTE_TEMPLATE.filter(item => !present.has(item.key));
      if (!missing.length) {
        await this.verifiedNoteRoot(selected);
        checkCurrent();
        return;
      }
      if (children.length + missing.length > 5000) throw Error('补入提示后将超过笔记 5000 个直接子块的完整读回上限。');
      const operation = crypto.randomUUID();
      const plans = missing.map(item => ({...item,id:id(this.nextId())}));
      const entry = {schemaVersion:1,notesId,headingId,operation,ids:plans.map(p => p.id),state:'pending'};
      const data = plans.map(p => `**${p.label}** ${p.guide}\n{: id="${p.id}" ${A.operation}="${operation}" ${NOTE_TEMPLATE_ATTR}="${p.key}"}\n`).join('\n');
      await checkJournal(prior);
      checkCurrent();
      await this.save(key,entry);
      try {
        const latest = await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId);
        const latestItems = await readItems(chapter(latest).section);
        if (!same(children,latest) || !same([...present],[...latestItems])) {
          throw Error('笔记章节已变化，请重新选择章节');
        }
        if (nextId) await this.belongs(nextId,notesId);
        await checkJournal(entry);
        await this.verifiedNoteRoot(selected);
        checkCurrent();
      } catch (error) {
        // The native request has not been sent. A fresh explicit attempt may use the new selection.
        if (same(await this.storage.loadData(key),entry)) await this.save(key,{...entry,state:'cancelled'});
        throw error;
      }
      await this.kernel.call(nextId ? '/api/block/insertBlock' : '/api/block/appendBlock',{
        dataType:'markdown',data,...(nextId ? {nextID:nextId} : {parentID:notesId}),
      });
      const confirmed = chapter(await this.noteChildren(noteRoot,!!selected.linkedNotesDocumentId)).section;
      for (const p of plans) {
        const a = await this.attrs(p.id);
        if (!confirmed.some(b => b.id === p.id && b.type === 'p') || a[A.operation] !== operation || a[NOTE_TEMPLATE_ATTR] !== p.key) {
          throw Error('模板段落写后未能核验，请核验原操作');
        }
      }
      await checkJournal(entry);
      await this.verifiedNoteRoot(selected);
      checkCurrent();
      await this.save(key,{...entry,state:'ready'});
    });
  }
}
