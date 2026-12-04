import {isValidDocumentRootId} from '../core.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderWorkspace} from './contracts.ts';
import type {ReaderKernelPort} from './kernel.ts';
import {READER_ATTRS as A, type ReaderNativeDocument} from './types.ts';
import {parseWorkReadingState} from './work-reading.ts';
import {WORK_MAP_MAX_NATIVE_BYTES} from './map-quality.ts';
import {fullMapScope} from './map-scope.ts';
import {hash, label, operation, record, validateWorkMapPreview, type SavedWorkMap, type WorkMapPreview, type WorkMapSummary} from './work-map-types.ts';

const WORKSPACE_OPERATION='custom-hermes-reader-workspace-create-op';
const PAYLOAD_DIGEST='custom-hermes-reader-map-digest';
const SOURCE_TITLE='custom-hermes-reader-map-source-title';
const PAGE_SIZE=50;
const invalid=()=>Error('AI 导图的原生身份、保存凭证或内容不一致');
const id=(v:unknown):string=>{if(!isValidDocumentRootId(v))throw invalid();return v;};

interface MapIntent {
  schemaVersion:1;
  state:'pending'|'ready';
  operationId:string;
  workId:string;
  sourceDocumentId:string;
  workspaceId:string;
  workspaceOperationId:string;
  notebookId:string;
  mapDocumentId:string;
  payloadBlockId:string;
  payloadDigest:string;
}
interface Options {
  kernel:ReaderKernelPort;
  storage:StoragePort;
  nextId:()=>string;
  inventory:()=>Promise<void>;
  loadWorkspace:(workspaceId:string,operationId:string)=>Promise<ReaderWorkspace>;
  readPayload:(document:ReaderNativeDocument,blockId:string,operationId:string)=>Promise<unknown>;
  markdown:(map:SavedWorkMap,blockId:string,operationId:string)=>string;
  saveIntent:(key:string,value:MapIntent)=>Promise<void>;
}

function canonical(value:unknown):string {
  return JSON.stringify(value,(_key,v:unknown)=>record(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
async function contentDigest(map:SavedWorkMap,blockId:string,workspaceOperationId:string):Promise<string>{
  const bytes=new TextEncoder().encode(canonical({map,blockId,workspaceOperationId}));
  // Each native code block must also fit in the kernel's 2 MiB JSON readback.
  if(bytes.length>WORK_MAP_MAX_NATIVE_BYTES)throw Error('AI 导图超过原生载荷预算');
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
}
function savedMap(p:WorkMapPreview,mapDocumentId:string):SavedWorkMap{
  const {agent,originChatId,runId,generatedAt}=p.generatedBy;
  return {schemaVersion:1,kind:'ai',mapDocumentId,scope:p.scope??fullMapScope,workId:p.workId,
    workspaceId:p.workspaceId,sourceDocumentId:p.sourceDocumentId,sourceTitle:p.sourceTitle,title:p.title,
    ...(p.quality?{quality:p.quality}:{}),sourceSnapshotDigest:p.sourceSnapshotDigest,operationId:p.operationId,agentIdentity:p.agentIdentity,tree:p.tree,
    generatedBy:{agent:{agentId:agent.agentId,connectionId:agent.connectionId,profile:agent.profile,installId:agent.installId},originChatId,runId,generatedAt}};
}
function attributes(entry:MapIntent):Record<string,string>{
  return {[A.schema]:'1',[A.role]:'reader-ai-map',[A.work]:entry.workId,[A.source]:entry.sourceDocumentId,[A.workspace]:entry.workspaceId,
    [A.operation]:entry.operationId,[A.payloadBlock]:entry.payloadBlockId,[WORKSPACE_OPERATION]:entry.workspaceOperationId,[PAYLOAD_DIGEST]:entry.payloadDigest};
}
function parseIntent(v:unknown,operationId:string):MapIntent|null{
  if(v===undefined||v==='')return null;
  if(!record(v)||v.schemaVersion!==1||(v.state!=='pending'&&v.state!=='ready')||v.operationId!==operationId||
     !operation(v.workspaceOperationId)||!hash(v.payloadDigest)||
     ![v.workId,v.sourceDocumentId,v.workspaceId,v.notebookId,v.mapDocumentId,v.payloadBlockId].every(isValidDocumentRootId))throw invalid();
  const reserved=[v.mapDocumentId,v.payloadBlockId],paths=[v.workId,v.sourceDocumentId,v.workspaceId,v.notebookId];
  if(reserved[0]===reserved[1]||reserved.some(value=>paths.includes(value)))throw invalid();
  return v as unknown as MapIntent;
}
function documentIdentity(doc:ReaderNativeDocument,expectedId:string):void {
  if(doc.id!==expectedId||doc.attrs.id!==expectedId||doc.attrs.type!=='doc')throw invalid();
}
function childOf(doc:ReaderNativeDocument,parent:ReaderNativeDocument):void {
  if(doc.notebookId!==parent.notebookId||doc.path!==parent.path.slice(0,-3)+'/'+doc.id+'.sy')throw Error('AI 导图已离开来源阅读记录');
}

export function workMapOwner(attrs:Record<string,string>):string|null{
  if(![A.work,WORKSPACE_OPERATION,PAYLOAD_DIGEST,SOURCE_TITLE].some(key=>Object.hasOwn(attrs,key)))return null;
  return id(attrs[A.work]);
}
export function hasWorkMapPayload(value:unknown):boolean{
  return record(value)&&['workId','sourceTitle','operationId','agentIdentity'].some(key=>Object.hasOwn(value,key));
}
function missingAttributes(doc:ReaderNativeDocument,expected:Record<string,string>):Record<string,string>{
  if(Object.hasOwn(doc.attrs,'custom-ai-work-v0'))throw invalid();
  const missing:Record<string,string>={};
  for(const [key,value] of Object.entries(expected)){
    if(!Object.hasOwn(doc.attrs,key))missing[key]=value;
    else if(doc.attrs[key]!==value)throw invalid();
  }
  return missing;
}

/** A saved map is a native document. The operation journal reserves its IDs before creation. */
export class NativeWorkMapArchive {
  constructor(private readonly options:Options){}

  private async document(documentId:string):Promise<ReaderNativeDocument>{
    const doc=await this.options.kernel.read.readDocument(id(documentId));
    if(!doc)throw Error('AI 导图或其归属文档暂不可读取');
    documentIdentity(doc,documentId);return doc;
  }
  private async work(workId:string):Promise<void>{
    const work=await this.document(workId);
    if(work.attrs['custom-ai-work-v0']!=='1'||Object.hasOwn(work.attrs,A.role))throw Error('AI 导图所属 Work 的原生标记无效');
  }
  private async workspace(workspaceId:string,sourceId:string,workspaceOperationId:string):Promise<ReaderNativeDocument>{
    const doc=await this.document(workspaceId),a=doc.attrs;
    if(!operation(workspaceOperationId)||a[A.role]!=='reader-workspace'||a[A.schema]!=='1'||a[A.workspace]!==doc.id||
       a[A.source]!==sourceId||a[A.operation]!==workspaceOperationId)throw Error('AI 导图的原生阅读记录与来源归属不符');
    return doc;
  }
  private async boundOrigin(p:Pick<WorkMapPreview,'workId'|'sourceDocumentId'|'workspaceId'>):Promise<ReaderNativeDocument>{
    await this.work(p.workId);
    const state=parseWorkReadingState(await this.options.storage.loadData('reader-work-v1-'+p.workId),p.workId);
    const binding=state.bindings[p.sourceDocumentId];
    if(!binding||binding.workspaceId!==p.workspaceId)throw Error('AI 导图与已保存的 Work 阅读绑定不符');
    return this.workspace(p.workspaceId,p.sourceDocumentId,binding.operationId);
  }
  private async query(stmt:string):Promise<unknown[]>{
    await this.options.kernel.call('/api/sqlite/flushTransaction');
    const rows=await this.options.kernel.call('/api/query/sql',{stmt});
    if(!Array.isArray(rows))throw invalid();
    return rows;
  }
  private async operationRoots(operationId:string):Promise<string[]>{
    if(!operation(operationId))throw invalid();
    // The block's operation marker finds the document even before its root is attributed.
    const rows=await this.query(`select distinct b.root_id as id from blocks b join attributes a on a.block_id=b.id
      where a.name='${A.operation}' and a.value='${operationId}' order by b.root_id limit 2`);
    if(rows.length>1)throw Error('保存操作对应多份原生文档');
    return rows.map(row=>id(record(row)&&row.id));
  }
  async list(workId:string):Promise<WorkMapSummary[]>{
    await this.work(workId);
    const summaries:WorkMapSummary[]=[];
    let last='';
    // These index rows label the picker. Opening any row verifies its own native proof.
    // A broken payload or stale source label cannot prevent access to the other maps.
    const attr=(key:string,max:number)=>`(select substr(a.value,1,${max}) from attributes a where a.block_id=d.id and a.name='${key}' limit 1)`;
    for(;;){
      const rows=await this.query(`select d.id,substr(d.content,1,513) as title,
        ${attr(A.source,23)} as source_id,${attr(A.workspace,23)} as workspace_id,${attr(SOURCE_TITLE,513)} as source_title
        from blocks d where d.type='d' and d.id=d.root_id and d.id>'${last}'
        and exists(select 1 from attributes a where a.block_id=d.id and a.name='${A.work}' and a.value='${workId}')
        and exists(select 1 from attributes a where a.block_id=d.id and a.name='${A.role}' and a.value='reader-ai-map')
        order by d.id limit ${PAGE_SIZE}`);
      if(rows.length>PAGE_SIZE)throw invalid();
      for(const row of rows){
        if(!record(row)||!isValidDocumentRootId(row.id)||row.id<=last)throw invalid();
        last=row.id;
        summaries.push({mapDocumentId:row.id,title:label(row.title)?row.title:'AI 导图（名称待核对）',
          sourceDocumentId:isValidDocumentRootId(row.source_id)?row.source_id:'',workspaceId:isValidDocumentRootId(row.workspace_id)?row.workspace_id:'',
          sourceTitle:label(row.source_title)?row.source_title:'来源资料待核对'});
      }
      if(rows.length<PAGE_SIZE)return summaries.reverse();
    }
  }
  async load(workId:string,mapDocumentId:string):Promise<SavedWorkMap>{
    await this.work(workId);
    return this.readSaved(workId,mapDocumentId);
  }

  private async readBoundPayload(doc:ReaderNativeDocument,entry:MapIntent):Promise<SavedWorkMap>{
    const raw=await this.options.readPayload(doc,entry.payloadBlockId,entry.operationId);
    // The preview validator checks the source refs, origin agent, run, tree and snapshot.
    // Rebuilding the saved envelope additionally checks its schema, kind, root ID and scope.
    const p=validateWorkMapPreview(raw),map=savedMap(p,doc.id);
    if(p.workId!==entry.workId||p.sourceDocumentId!==entry.sourceDocumentId||p.workspaceId!==entry.workspaceId||p.operationId!==entry.operationId||
       canonical(map)!==canonical(raw)||await contentDigest(map,entry.payloadBlockId,entry.workspaceOperationId)!==entry.payloadDigest)throw invalid();
    return map;
  }
  private async readSaved(workId:string,mapId:string,reserved?:MapIntent):Promise<SavedWorkMap>{
    const doc=await this.document(mapId),a=doc.attrs;
    if(a[A.role]!=='reader-ai-map'||a[A.schema]!=='1'||a[A.work]!==workId||!operation(a[A.operation])||
       !operation(a[WORKSPACE_OPERATION])||!hash(a[PAYLOAD_DIGEST]))throw invalid();
    const entry:MapIntent={schemaVersion:1,state:'ready',workId,sourceDocumentId:id(a[A.source]),workspaceId:id(a[A.workspace]),notebookId:doc.notebookId,
      mapDocumentId:doc.id,payloadBlockId:id(a[A.payloadBlock]),operationId:a[A.operation],workspaceOperationId:a[WORKSPACE_OPERATION],payloadDigest:a[PAYLOAD_DIGEST]};
    if(reserved&&Object.entries(attributes(reserved)).some(([k,v])=>a[k]!==v))throw invalid();
    const parent=await this.workspace(entry.workspaceId,entry.sourceDocumentId,entry.workspaceOperationId);
    childOf(doc,parent);
    const map=await this.readBoundPayload(doc,entry);
    if(Object.hasOwn(a,SOURCE_TITLE)&&a[SOURCE_TITLE]!==map.sourceTitle)throw invalid();
    const latest=await this.document(doc.id);
    if(Object.entries(attributes(entry)).some(([k,v])=>latest.attrs[k]!==v)||latest.attrs[SOURCE_TITLE]!==a[SOURCE_TITLE])throw invalid();
    childOf(latest,parent);return map;
  }
  private async vacant(mapId:string,blockId:string):Promise<void>{
    const rows=await this.query(`select id from blocks where id in ('${id(mapId)}','${id(blockId)}') limit 2`);
    if(rows.length)throw Error('固定 AI 导图或载荷 ID 已被占用');
  }

  /** False authorizes discarding an uncertain draft; require complete negative evidence. */
  async started(workId:string,operationId:string):Promise<boolean>{
    if(!operation(operationId))throw invalid();
    await this.work(workId);
    const entry=parseIntent(await this.options.storage.loadData('reader-work-map-op-'+operationId),operationId);
    if(entry&&entry.workId!==workId)throw invalid();
    if(!entry)await this.options.inventory();
    const [found]=await this.operationRoots(operationId);
    if(!entry){
      if(!found)return false;
      const saved=await this.readSaved(workId,found);
      if(saved.operationId!==operationId)throw invalid();
      return true;
    }
    if(found&&found!==entry.mapDocumentId)throw invalid();
    if(entry.state==='ready'){
      await this.readSaved(workId,entry.mapDocumentId,entry);
      return true;
    }
    const parent=await this.boundOrigin(entry);
    if(parent.attrs[A.operation]!==entry.workspaceOperationId||parent.notebookId!==entry.notebookId)throw invalid();
    const doc=await this.options.kernel.read.readDocument(entry.mapDocumentId);
    if(doc){
      documentIdentity(doc,entry.mapDocumentId);childOf(doc,parent);
      missingAttributes(doc,attributes(entry));
      const map=await this.readBoundPayload(doc,entry);
      if(Object.hasOwn(doc.attrs,SOURCE_TITLE)&&doc.attrs[SOURCE_TITLE]!==map.sourceTitle)throw invalid();
    }else if(found)throw invalid();
    return true;
  }

  async save(workId:string,w:ReaderWorkspace,p:WorkMapPreview,verifyScope?:()=>Promise<void>):Promise<SavedWorkMap>{
    if(p.workId!==workId||p.sourceDocumentId!==w.sourceDocumentId||p.workspaceId!==w.workspaceId)throw Error('AI 导图预览与此 Work 阅读绑定不符');
    const parent=await this.boundOrigin(p),workspaceOperationId=parent.attrs[A.operation];
    const confirmed=await this.options.loadWorkspace(w.workspaceId,workspaceOperationId);
    if(confirmed.workspaceId!==w.workspaceId||confirmed.sourceDocumentId!==p.sourceDocumentId||confirmed.containerId!==w.containerId||
       confirmed.notesDocumentId!==w.notesDocumentId||confirmed.outlineMapDocumentId!==w.outlineMapDocumentId)throw invalid();
    const key='reader-work-map-op-'+p.operationId;
    const old=parseIntent(await this.options.storage.loadData(key),p.operationId);
    const existing=await this.operationRoots(p.operationId);
    if(old&&existing.length&&existing[0]!==old.mapDocumentId)throw Error('保存操作的原生文档身份冲突');
    if(!old&&existing.length){
      const map=await this.readSaved(workId,existing[0]);
      if(canonical(savedMap(p,map.mapDocumentId))!==canonical(map))throw Error('同一 AI 导图保存操作不能更换预览');
      return map;
    }
    const mapId=id(old?.mapDocumentId??this.options.nextId()),blockId=id(old?.payloadBlockId??this.options.nextId());
    const map=savedMap(p,mapId),payloadDigest=await contentDigest(map,blockId,workspaceOperationId);
    const entry:MapIntent={schemaVersion:1,state:'pending',operationId:p.operationId,workId,sourceDocumentId:p.sourceDocumentId,
      workspaceId:w.workspaceId,workspaceOperationId,notebookId:parent.notebookId,mapDocumentId:mapId,payloadBlockId:blockId,payloadDigest};
    parseIntent(entry,p.operationId);
    if(old){
      const previous=attributes(old);
      if(Object.entries(attributes(entry)).some(([k,v])=>previous[k]!==v))throw Error('同一 AI 导图保存操作的预览或归属已变化');
      if(old.state==='ready')return this.readSaved(workId,mapId,old);
    }else{
      await this.vacant(mapId,blockId);
      await verifyScope?.();
      await this.options.saveIntent(key,entry);
    }
    const origin=await this.boundOrigin(p);
    if(origin.attrs[A.operation]!==workspaceOperationId||origin.notebookId!==(old??entry).notebookId)throw Error('保存期间阅读记录已变化');
    let doc=await this.options.kernel.read.readDocument(mapId);
    if(!doc){
      await this.vacant(mapId,blockId);
      await this.options.kernel.call('/api/filetree/createDocByParent',{notebook:origin.notebookId,parentID:origin.id,id:mapId,
        title:{format:'plain',text:p.title},markdown:this.options.markdown(map,blockId,p.operationId)});
      doc=await this.document(mapId);
    }
    const expected={...attributes(entry),[SOURCE_TITLE]:p.sourceTitle};
    documentIdentity(doc,mapId);childOf(doc,origin);
    if(Object.keys(missingAttributes(doc,expected)).length){
      // An unmarked document can be ours only when the reserved code block, operation,
      // parent and entire original payload agree. A role collision is never repaired.
      const raw=await this.options.readPayload(doc,blockId,p.operationId);
      if(canonical(raw)!==canonical(map))throw invalid();
      const currentParent=await this.boundOrigin(p);
      if(currentParent.attrs[A.operation]!==workspaceOperationId||currentParent.notebookId!==entry.notebookId)throw invalid();
      const latest=await this.document(mapId);
      childOf(latest,currentParent);
      const missing=missingAttributes(latest,expected);
      if(Object.keys(missing).length)await this.options.kernel.call('/api/attr/setBlockAttrs',{id:mapId,attrs:missing});
    }
    const result=await this.readSaved(workId,mapId,entry);
    await this.options.saveIntent(key,{...entry,state:'ready'});
    return result;
  }
}

export { parseIntent as parseMapIntent };
