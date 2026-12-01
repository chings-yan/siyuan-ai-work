import { isValidDocumentRootId } from '../core.ts';
import type { StoragePort } from '../work/store.ts';

interface CreationRequest {
  schemaVersion:1;sourceId:string;title:string;operationId:string;
  state:'pending'|'completed';workspaceId:string|null;
}
const operationId=(value:unknown):value is string=>typeof value==='string'&&/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(value);
const validTitle=(value:unknown):value is string=>typeof value==='string'&&value.trim().length>0&&value.length<=512&&!/[\r\n\u0000]/.test(value);

/** UI request identity survives an unknown native result, browser reload and service replacement. */
export class ReaderCreationRequests {
  constructor(private readonly storage:StoragePort){}
  private async read(sourceId:string):Promise<CreationRequest|null>{
    if(!isValidDocumentRootId(sourceId))throw Error('原文文档 ID 无效');
    const value=await this.storage.loadData('reader-v1-request-'+sourceId);
    if(value===undefined||value==='')return null;
    const v=value as Partial<CreationRequest>|null;
    if(!v||v.schemaVersion!==1||v.sourceId!==sourceId||!validTitle(v.title)||!operationId(v.operationId)||
      (v.state==='pending'?v.workspaceId!==null:v.state!=='completed'||!isValidDocumentRootId(v.workspaceId)))throw Error('Reader 创建请求记录损坏，已停止新建');
    return v as CreationRequest;
  }
  private async save(request:CreationRequest):Promise<void>{
    await this.storage.saveData('reader-v1-request-'+request.sourceId,request);
    if(JSON.stringify(await this.read(request.sourceId))!==JSON.stringify(request))throw Error('Reader 创建请求写后核验失败，请恢复原操作');
  }
  async pending(sourceId:string):Promise<CreationRequest|null>{const request=await this.read(sourceId);return request?.state==='pending'?request:null;}
  async resume(sourceId:string,operationId:string):Promise<CreationRequest>{const request=await this.pending(sourceId);if(!request||request.operationId!==operationId)throw Error('原创建请求已变化，请重新选择；未发起新建');return request;}
  async begin(sourceId:string,title:string):Promise<CreationRequest>{
    const previous=await this.read(sourceId);if(previous?.state==='pending')return previous;
    if(!validTitle(title))throw Error('工作区名称格式无效');
    const request:CreationRequest={schemaVersion:1,sourceId,title:title.trim(),operationId:crypto.randomUUID(),state:'pending',workspaceId:null};
    await this.save(request);return request;
  }
  async complete(request:CreationRequest,workspaceId:string):Promise<void>{
    if(!isValidDocumentRootId(workspaceId))throw Error('Workspace ID 无效');
    const current=await this.read(request.sourceId);
    if(current?.operationId!==request.operationId)throw Error('创建请求身份发生变化，未覆盖记录');
    await this.save({...request,state:'completed',workspaceId});
  }
}
