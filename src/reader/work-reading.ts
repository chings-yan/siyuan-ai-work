import type {StoragePort} from '../work/store.ts';
import type {ReaderLibraryPort,ReaderWorkspace} from './contracts.ts';
import type {ReaderWorkContextPort} from './work-context.ts';
import type {ReaderRightTab} from './ui-state.ts';
import type {ReaderPdfLocation} from './pdf-attachment.ts';

export interface ReaderWorkReadingState {
 schemaVersion:1;workId:string;activeSourceId:string|null;activeTaskId:string|null;
 rightTab:ReaderRightTab;mapMode:'outline'|'ai';updatedAt:string|null;
 bindings:Record<string,{operationId:string;workspaceId:string|null}>;
}
export interface RecentWorkReading {
 workId:string;sourceId:string;workspaceId:string;operationId:string;title:string;
 pdf?:ReaderPdfLocation;
}
type Patch=Partial<Pick<ReaderWorkReadingState,'activeTaskId'|'rightTab'|'mapMode'>>;
interface Options {storage:StoragePort;context:ReaderWorkContextPort;library:ReaderLibraryPort;withWriter?:<T>(workId:string,run:()=>Promise<T>)=>Promise<T>}
const id=(v:unknown):v is string=>typeof v==='string'&&/^\d{14}-[a-z0-9]{7}$/.test(v);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&Object.keys(v).every(k=>keys.includes(k));
const invalid=()=>Error('Work 阅读索引无效或损坏，已停止覆盖；旧阅读记录保留');
const empty=(workId:string):ReaderWorkReadingState=>({schemaVersion:1,workId,activeSourceId:null,activeTaskId:null,rightTab:'ai',mapMode:'outline',updatedAt:null,bindings:{}});
export function parseWorkReadingState(value:unknown,workId:string):ReaderWorkReadingState{
 if(!id(workId))throw invalid();if(value===undefined||value==='')return empty(workId);
 if(!object(value)||!exact(value,['schemaVersion','workId','activeSourceId','activeTaskId','rightTab','mapMode','updatedAt','bindings'])||value.schemaVersion!==1||value.workId!==workId||!(value.activeSourceId===null||id(value.activeSourceId))||!(value.activeTaskId===null||typeof value.activeTaskId==='string'&&value.activeTaskId.length>0&&value.activeTaskId.length<=512)||!['ai','maps','materials'].includes(String(value.rightTab))||!['outline','ai'].includes(String(value.mapMode))||!(value.updatedAt===null||typeof value.updatedAt==='string'&&Number.isFinite(Date.parse(value.updatedAt)))||!object(value.bindings))throw invalid();
 const workspaceIds=new Set<string>();
 for(const [source,b] of Object.entries(value.bindings)){
  if(!id(source)||!object(b)||!exact(b,['operationId','workspaceId'])||typeof b.operationId!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(b.operationId)||!(b.workspaceId===null||id(b.workspaceId)))throw invalid();
  if(b.workspaceId){if(workspaceIds.has(b.workspaceId))throw invalid();workspaceIds.add(b.workspaceId);}
 }
 if(value.activeSourceId&&!value.bindings[value.activeSourceId as string])throw invalid();
 return structuredClone(value) as unknown as ReaderWorkReadingState;
}

/** New explicit Work bindings never infer ownership from a title or the legacy recent list. */
export class ReaderWorkReading {
 private readonly queues=new Map<string,Promise<unknown>>();
 constructor(private readonly options:Options){}
 read(workId:string):Promise<ReaderWorkReadingState>{return Promise.resolve(this.options.storage.loadData('reader-work-v1-'+workId)).then(v=>parseWorkReadingState(v,workId));}
 private async save(value:ReaderWorkReadingState):Promise<void>{
  const safe=parseWorkReadingState(value,value.workId),key='reader-work-v1-'+value.workId;
  await this.options.storage.saveData(key,safe);
  if(JSON.stringify(await this.read(value.workId))!==JSON.stringify(safe))throw Error('Work 阅读索引写后读回失败；原创建请求已保留');
 }
 private mutate<T>(workId:string,run:()=>Promise<T>):Promise<T>{
  if(!id(workId))return Promise.reject(invalid());
  const execute=()=>this.options.withWriter?this.options.withWriter(workId,run):this.lock(workId,run);
  const promise=(this.queues.get(workId)??Promise.resolve()).then(execute);this.queues.set(workId,promise.catch(()=>{}));return promise;
 }
 private async lock<T>(workId:string,run:()=>Promise<T>):Promise<T>{
  if(!globalThis.navigator?.locks)throw Error('当前宿主缺少 Work 阅读状态写入锁');
  return navigator.locks.request('hermes-reader-work-v1:'+workId,{ifAvailable:true},async lock=>{if(!lock)throw Error('另一个窗口正在更新此工作区，请稍后重试原操作');return run();});
 }
 update(workId:string,patch:Patch):Promise<void>{return this.mutate(workId,async()=>{
  if(Object.keys(patch).some(k=>!['activeTaskId','rightTab','mapMode'].includes(k)))throw invalid();
  await this.save({...await this.read(workId),...patch});
 });}
 open(workId:string,sourceId:string,isCurrent:()=>boolean,expected?:RecentWorkReading):Promise<ReaderWorkspace>{return this.mutate(workId,async()=>{
  const check=()=>{if(!isCurrent())throw Error('阅读页面已关闭或发生变化，未切换资料');};
  check();const source=await this.options.context.assertSource(workId,sourceId);check();
  if(source.documentId!==sourceId)throw Error('资料归属不一致');
  const state=await this.read(workId);check();let binding=state.bindings[sourceId];
  if(expected&&(expected.workId!==workId||expected.sourceId!==sourceId||state.activeSourceId!==sourceId||
     binding?.workspaceId!==expected.workspaceId||binding?.operationId!==expected.operationId))throw Error('上次阅读记录已变化，请返回首页刷新。');
  if(!binding){binding={operationId:crypto.randomUUID(),workspaceId:null};state.bindings[sourceId]=binding;await this.save(state);check();}
  const workspace=binding.workspaceId?await this.options.library.loadWorkspace(binding.workspaceId,binding.operationId):await this.options.library.createWorkspace(sourceId,source.title+' · 阅读',binding.operationId,{remember:false});
  if(workspace.sourceDocumentId!==sourceId||binding.workspaceId&&workspace.workspaceId!==binding.workspaceId||!id(workspace.workspaceId)||!id(workspace.notesDocumentId))throw Error('阅读记录与资料归属不一致，未绑定');
  check();await this.options.context.assertSource(workId,sourceId);check();
  binding.workspaceId=workspace.workspaceId;await this.save(state);check();return workspace;
 });}
 activate(workId:string,sourceId:string,workspaceId:string,isCurrent:()=>boolean,firstTaskId?:string|null,validate?:()=>Promise<void>):Promise<ReaderWorkReadingState>{return this.mutate(workId,async()=>{
  const check=()=>{if(!isCurrent())throw Error('阅读页面已关闭或发生变化，未确认切换');};check();
  const state=await this.read(workId),binding=state.bindings[sourceId];check();
  if(!binding||binding.workspaceId!==workspaceId)throw Error('待打开阅读记录归属已变化');
  const native=await this.options.library.loadWorkspace(workspaceId,binding.operationId);check();if(native.sourceDocumentId!==sourceId)throw Error('阅读记录与资料归属不符');
  await this.options.context.assertSource(workId,sourceId);check();
  await validate?.();check();
  const selected={...state,activeSourceId:sourceId,updatedAt:new Date().toISOString()};
  if(state.activeSourceId===null&&firstTaskId!==undefined)selected.activeTaskId=firstTaskId;
  await this.save(selected);
  // An entry can change while SiYuan acknowledges the write. Restore the last visible source under the same writer lock.
  try{check();await validate?.();check();}catch(error){await this.save(state);throw error;}
  return selected;
 });}
 async flush(workId?:string):Promise<void>{
  if(workId)await this.queues.get(workId);else await Promise.all(this.queues.values());
 }
}
