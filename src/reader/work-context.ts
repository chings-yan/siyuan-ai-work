import { isValidDocumentRootId } from '../core.ts';
import type { WorkStore } from '../work/store.ts';
import type { WorkService, WorkRecord, WorkHost } from '../work/service.ts';
import type { NativeTaskReader } from '../task/reader.ts';
import type { DocumentTaskLinks } from '../task/document-links.ts';
import { READER_ATTRS } from './types.ts';

export interface ReaderWorkMaterial {documentId:string;title:string;kind:'root'|'child'|'reference';taskIds:string[]}
export interface ReaderWorkTask {id:string;title:string;completed:boolean;available:boolean}
export interface ReaderWorkScope {work:WorkRecord;materials:ReaderWorkMaterial[];tasks:ReaderWorkTask[];issues:string[]}
export interface ReaderWorkSummary {id:string;title:string;goal:string;internalCount:number|null;referenceCount:number|null;taskCount:number|null;error?:string}
export interface ReaderReturnAction {
 projectId?:string;
 /** Book entry points expose the project beside the return control. */
 showProject?:boolean;
 label:string;
 open:(isCurrent:()=>boolean)=>Promise<void>;
}
export interface ReaderWorkActions {
 addReadingTask?(workId:string,draft:string,blockId:string,current:()=>boolean):Promise<void>;
 openWorkChat?(workId:string,isCurrent:()=>boolean):Promise<void>;
 openWorkDetail?(workId:string,isCurrent:()=>boolean):Promise<void>;
 openWorkTasks?(workId:string,isCurrent:()=>boolean):Promise<void>;
 openWorkTodos?(workId:string,isCurrent:()=>boolean):Promise<void>;
}
export interface ReaderWorkContextPort {
 readonly taskIntegration?:boolean;
 list():Promise<ReaderWorkSummary[]>;
 loadSelection?(workId:string,sourceId:string):Promise<ReaderWorkScope>;
 load(workId:string,options?:{tasks?:boolean}):Promise<ReaderWorkScope>;
 assertSource(workId:string,sourceId:string):Promise<ReaderWorkMaterial>;
 assertReviewSource?(workId:string,sourceId:string):Promise<ReaderWorkMaterial>;
 reference(workId:string,sourceId:string,isCurrent:()=>boolean):Promise<void>;
}
interface Options {
 taskIntegration?:boolean;
 store:Pick<WorkStore,'listWorks'|'listTasks'>;
 service:Pick<WorkService,'readWork'|'listExternalDocuments'|'linkExternalDocument'>;
 host:Pick<WorkHost,'getAttrs'|'getDocumentPath'|'getDocumentTitle'>&{listDescendantDocuments(id:string):Promise<string[]>};
 taskReader:Pick<NativeTaskReader,'getTask'>;
 taskLinks:Pick<DocumentTaskLinks,'list'>;
 descendants?:(workId:string)=>Promise<string[]>;
 readablePaths?:(ids:string[])=>Promise<Map<string,{path:string;box:string;title?:string}>>;
}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
const checkId=(id:string)=>{if(!isValidDocumentRootId(id))throw Error('项目或资料标识无效');};

/** Work owns the scope. Merely browsing a document never changes membership. */
export class ReaderWorkContext implements ReaderWorkContextPort {
 readonly taskIntegration:boolean;
 constructor(private readonly options:Options){this.taskIntegration=options.taskIntegration!==false;}
 async list():Promise<ReaderWorkSummary[]>{
  const ids=await this.options.store.listWorks();
  if(ids.some(id=>!isValidDocumentRootId(id))||new Set(ids).size!==ids.length)throw Error('项目列表身份不完整');
  return Promise.all(ids.map(async id=>{
   try{const s=await this.load(id);return {id,title:s.work.title,goal:s.work.goal,internalCount:s.materials.filter(d=>d.kind!=='reference').length,referenceCount:s.materials.filter(d=>d.kind==='reference').length,taskCount:this.taskIntegration?s.tasks.length:null};}
   catch(error){return {id,title:'暂不可读取的项目',goal:'',internalCount:null,referenceCount:null,taskCount:null,error:reason(error)};}
  }));
 }
 private async work(workId:string,indexedTitle?:()=>Promise<string|undefined>):Promise<WorkRecord>{
  checkId(workId);const [record,list]=await Promise.all([this.options.service.readWork(workId,indexedTitle),this.options.store.listWorks()]);
  if(!record||record.id!==workId||!list.includes(workId))throw Error('项目不存在或正式关联已变化，请从首页重新选择');
  return record;
 }
 private async readerAncestor(path:string,getAttrs=this.options.host.getAttrs.bind(this.options.host)):Promise<boolean>{
  if(!path.startsWith('/')||!path.endsWith('.sy'))throw Error('资料路径无法核验');
  const parts=path.slice(1,-3).split('/');parts.forEach(checkId);
  return (await Promise.all(parts.map(id=>getAttrs(id)))).some(a=>a[READER_ATTRS.role]);
 }
 private async materials(workId:string,selectedId?:string):Promise<ReaderWorkScope>{
  const work=await this.work(workId),{host,service}=this.options,issues:string[]=[];
  const [path,children,catalogReferences]=await Promise.all([
   host.getDocumentPath(workId),this.options.descendants?this.options.descendants(workId):host.listDescendantDocuments(workId),
   selectedId===undefined?service.listExternalDocuments(workId):[],
  ]);
  if(!path?.endsWith('.sy'))throw Error('项目主文档路径不可核验');
  const external=selectedId!==undefined&&selectedId!==workId&&!children.includes(selectedId)
   ?await service.listExternalDocuments(workId):catalogReferences;
  const prefix=path.slice(0,-3)+'/',ids=[...new Set([workId,...children,...external])];ids.forEach(checkId);
  const cache=new Map<string,Promise<Record<string,string>>>();
  const attrs=(id:string)=>{let result=cache.get(id);if(!result){result=host.getAttrs(id);cache.set(id,result);}return result;};
  const targets=selectedId===undefined?ids:ids.filter(id=>id===workId||id===selectedId);
  const rows=await Promise.all(targets.map(async id=>{
   const docPath=selectedId!==undefined&&id===workId?path:await host.getDocumentPath(id);
   if(!docPath){if(id===workId)throw Error('项目主文档暂不可读取');issues.push('一份关联资料未找到，原关联保留；其他资料可继续阅读。');return null;}
   if(selectedId!==undefined&&!docPath.endsWith('/'+id+'.sy'))throw Error('所选资料的原生文档身份无法核验');
   if(id!==workId&&children.includes(id)&&!docPath.startsWith(prefix)){issues.push('一份子文档已移出当前项目，未自动当作外部引用。');return null;}
   if(await this.readerAncestor(docPath,attrs)){if(id===workId)throw Error('Reader 管理文档不能作为项目主体');return null;}
   const title=await host.getDocumentTitle(id);if(!title)throw Error('资料名称暂不可读取，请刷新核对');
   return {documentId:id,title,kind:id===workId?'root' as const:children.includes(id)?'child' as const:'reference' as const,taskIds:[] as string[]};
  }));
  await this.work(workId);
  return {work,materials:rows.filter((r):r is ReaderWorkMaterial=>r!==null),tasks:[],issues};
 }
 async load(workId:string,options:{tasks?:boolean}={}):Promise<ReaderWorkScope>{
  const scope=await this.materials(workId),{store,taskReader,taskLinks}=this.options;
  if(!this.taskIntegration)return scope;
  let links:Awaited<ReturnType<WorkStore['listTasks']>>=[];
  try{links=await store.listTasks(workId);}catch(e){scope.issues.push('任务关系暂不可读：'+reason(e));return scope;}
  if(!options.tasks){scope.tasks=links.map(l=>({id:l.taskId,title:'任务名称尚未加载',completed:false,available:false}));return scope;}
  scope.tasks=await Promise.all(links.map(async link=>{
   try{
    if(link.workId!==workId||link.connectionId!=='siyuan-native-local')throw Error('任务连接或项目归属不可核验');
    const found=await taskReader.getTask(link.taskId);
    if(found.kind!=='found'||found.value.id!==link.taskId)throw Error(found.kind==='unavailable'?found.reason:'原任务已不存在');
    const task=found.value,material=scope.materials.find(m=>m.documentId===task.documentId);if(material)material.taskIds.push(task.id);
    return {id:task.id,title:task.title,completed:task.completed,available:true};
   }catch(e){scope.issues.push(reason(e));return {id:link.taskId,title:'暂不可读取的任务',completed:false,available:false};}
  }));
  const available=new Set(scope.tasks.filter(t=>t.available).map(t=>t.id));
  await Promise.all(scope.materials.map(async material=>{
   try{for(const link of await taskLinks.list(material.documentId))if(available.has(link.taskId)&&!material.taskIds.includes(link.taskId))material.taskIds.push(link.taskId);}
   catch(e){scope.issues.push('任务资料关联暂不可读：'+reason(e));}
  }));
  return scope;
 }
 private async source(workId:string,sourceId:string,selectedId?:string):Promise<ReaderWorkMaterial>{
  checkId(sourceId);const source=(await this.materials(workId,selectedId)).materials.find(m=>m.documentId===sourceId);
  if(!source)throw Error('资料不属于当前项目，或已移动/解除引用；未打开');return source;
 }
 assertSource(workId:string,sourceId:string):Promise<ReaderWorkMaterial>{return this.source(workId,sourceId);}
 // A review checks one article repeatedly while freezing its sources. Work pickers still hydrate their full lists.
 async assertReviewSource(workId:string,sourceId:string):Promise<ReaderWorkMaterial>{
  if(!this.options.readablePaths)return this.source(workId,sourceId,sourceId);
  return (await this.loadSelection(workId,sourceId)).materials[0];
 }
 async loadSelection(workId:string,sourceId:string):Promise<ReaderWorkScope>{
  const {readablePaths,host,service}=this.options;
  if(!readablePaths)return this.load(workId);
  checkId(workId);checkId(sourceId);
  // Recheck both paths and their ancestors in one flushed query. Only
  // unrelated roots need the external-reference list.
  const index=readablePaths([workId,sourceId]);
  const [work,paths]=await Promise.all([this.work(workId,async()=>(await index).get(workId)?.title),index]);
  const root=paths.get(workId),selected=paths.get(sourceId);
  const title=selected&&(selected.title??(workId===sourceId?work.title:await host.getDocumentTitle(sourceId)));
  if(!root||!selected||!title)throw Error('项目或资料已变化，请重新选择。');
  const child=selected.box===root.box&&selected.path.startsWith(root.path.slice(0,-3)+'/');
  if(sourceId!==work.id&&!child&&!(await service.listExternalDocuments(workId)).includes(sourceId))throw Error('资料已移动或解除引用，请重新选择。');
  return {work,materials:[{documentId:sourceId,title,kind:sourceId===work.id?'root':child?'child':'reference',taskIds:[]}],tasks:[],issues:[]};
 }
 async reference(workId:string,sourceId:string,isCurrent:()=>boolean):Promise<void>{
  checkId(sourceId);
  const check=()=>{if(!isCurrent())throw Error('当前项目或页面已变化，未继续引用');};
  check();const original=await this.work(workId);check();
  const validate=async()=>{
   check();const work=await this.work(workId);check();
   if(work.title!==original.title||work.status!==original.status)throw Error('项目已变化，请重新确认引用');
   const attrs=await this.options.host.getAttrs(sourceId);check();
   if(attrs[READER_ATTRS.role])throw Error('阅读笔记和 Reader 管理文档不能作为阅读资料引用');
   const path=await this.options.host.getDocumentPath(sourceId);if(!path)throw Error('引用文档不存在');check();
   if(await this.readerAncestor(path))throw Error('Reader 管理目录中的资料不能作为阅读资料引用');check();
  };
  await validate();
  if((await this.materials(workId)).materials.some(m=>m.documentId===sourceId)){check();return;}
  await this.options.service.linkExternalDocument(workId,sourceId,true,check,validate);
  check();await this.assertSource(workId,sourceId);check();
 }
}
