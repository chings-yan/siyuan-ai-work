import {hasVerifiedReadback} from '../work/plugin-storage.ts';
import {enqueueReaderWrite} from './write-queue.ts';
import {isArticleQuestionEvidence,type ArticleQuestionEvidence} from './article-whole.ts';
import {ReaderAnswerSources} from './answer-sources.ts';
import {checkedBridgeUrl,type ConnectionView} from '../bridge.ts';
import type {StoragePort} from '../work/store.ts';
import {isReaderPdfQuestionEvidence,type ReaderPdfQuestionEvidence} from './pdf-question.ts';

export type ReaderAiScope =
 | {kind:'none'|'document';documentId:string|null;title:string;digest:string|null}
 | {kind:'selection';documentId:string;title:string;digest:string;blockId:string}
 | ReaderPdfQuestionEvidence | ArticleQuestionEvidence;
export interface ReaderAiRun {terminalReplyDigest?:string;attemptId:string;question:string;scope:ReaderAiScope;beforeId:string|null;acceptedUserId:string|null;state:'unknown'|'queued'|'interrupted'|'failed';intentAt:string}
export interface ReaderAiChat {
 id:string;title:string;origin:string;pairingNamespace:string;connection:ConnectionView;storedSessionId:string|null;
 bindingState:'creating'|'pending'|'ready';lifecycle:'active'|'archived'|'deleted-local';draft:string;
 lastScope:ReaderAiScope|null;run:ReaderAiRun|null;
}
export interface ReaderAiState {schemaVersion:1;workId:string;activeChatId:string|null;chats:ReaderAiChat[]}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&Object.keys(v).every(k=>keys.includes(k));
const doc=(v:unknown):v is string=>typeof v==='string'&&/^\d{14}-[a-z0-9]{7}$/.test(v);
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const text=(v:unknown,max=512):v is string=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\u0000\r\n]/.test(v);
const invalid=()=>Error('Reader AI 索引无效或损坏；已停止覆盖');
function scope(v:unknown):boolean {
 if(!object(v)||!text(v.title))return false;
 if(v.kind==='article-document')return isArticleQuestionEvidence(v);
 if((v.kind==='pdf-pages'||v.kind==='pdf-document'))return isReaderPdfQuestionEvidence(v);
 const fields=['kind','documentId','title','digest'];
 if(v.kind==='selection')fields.push('blockId');
 if(!exact(v,fields))return false;
 if(v.kind==='none')return v.documentId===null&&v.digest===null;
 if(!doc(v.documentId)||typeof v.digest!=='string'||!/^[a-f0-9]{64}$/.test(v.digest))return false;
 return v.kind==='document'||v.kind==='selection'&&doc(v.blockId)&&v.blockId!==v.documentId;
}
export function checkedReaderConnection(v:unknown):ConnectionView {
 if(!object(v)||!text(v.id)||!['serve','studio'].includes(String(v.kind))||!text(v.displayName)||!text(v.profile)||v.state!=='ready'||!(v.installId===null||text(v.installId)))throw Error('仅支持身份可核验的已就绪 Serve/Studio 连接');
 if(v.kind==='serve'&&!text(v.installId))throw Error('Serve 安装身份未核验');
 return {id:v.id,kind:v.kind as 'serve'|'studio',displayName:v.displayName,state:'ready',profile:v.profile,installId:v.installId as string|null};
}
function validRunKeys(r:Record<string,unknown>):boolean{
 const keys=['attemptId','question','scope','beforeId','acceptedUserId','state','intentAt'];
 if(Object.hasOwn(r,'terminalReplyDigest')){
  if(typeof r.terminalReplyDigest!=='string' || !/^[a-f0-9]{64}$/.test(r.terminalReplyDigest))return false;
  keys.push('terminalReplyDigest');
 }
 return exact(r,keys);
}
function parse(v:unknown,workId:string):ReaderAiState{
 if(!doc(workId))throw invalid();
 if(v===undefined||v==='')return {schemaVersion:1,workId,activeChatId:null,chats:[]};
 if(!object(v)||!exact(v,['schemaVersion','workId','activeChatId','chats'])||v.schemaVersion!==1||v.workId!==workId||!Array.isArray(v.chats)||v.chats.length>200)throw invalid();
 const seen=new Set<string>();
 for(const c of v.chats){
  if(!object(c)||!exact(c,['id','title','origin','pairingNamespace','connection','storedSessionId','bindingState','lifecycle','draft','lastScope','run'])||!uuid(c.id)||seen.has(c.id)||!text(c.title)||typeof c.origin!=='string'||checkedBridgeUrl(c.origin)!==c.origin||typeof c.pairingNamespace!=='string'||!/^bridge:[a-f0-9]{64}$/.test(c.pairingNamespace)||!object(c.connection)||!exact(c.connection,['id','kind','displayName','state','profile','installId'])||!(c.storedSessionId===null||text(c.storedSessionId))||!['creating','pending','ready'].includes(String(c.bindingState))||c.bindingState==='ready'&&!c.storedSessionId||!['active','archived','deleted-local'].includes(String(c.lifecycle))||typeof c.draft!=='string'||c.draft.length>12000||!(c.lastScope===null||scope(c.lastScope)))throw invalid();
  checkedReaderConnection(c.connection);seen.add(c.id);
  if(c.run!==null){const r=c.run;if(!object(r)||!validRunKeys(r)||!uuid(r.attemptId)||typeof r.question!=='string'||!r.question.trim()||r.question.length>12000||!scope(r.scope)||![r.beforeId,r.acceptedUserId].every(id=>id===null||typeof id==='string'&&/^[1-9]\d*$/.test(id)&&Number.isSafeInteger(Number(id)))||!['unknown','queued','interrupted','failed'].includes(String(r.state))||typeof r.intentAt!=='string'||!Number.isFinite(Date.parse(r.intentAt))||c.bindingState==='creating')throw invalid();}
 }
 if(v.activeChatId!==null&&(!uuid(v.activeChatId)||!v.chats.some(c=>c.id===v.activeChatId&&c.lifecycle==='active')))throw invalid();
 return structuredClone(v) as unknown as ReaderAiState;
}
/** Reader display metadata only. Canonical Hermes histories remain remote. */
export class ReaderAiStore {
 private readonly queues=new Map<string,Promise<void>>();
 readonly answerSources:ReaderAnswerSources;
 constructor(private readonly storage:StoragePort,private readonly withWriter?:<T>(workId:string,run:()=>Promise<T>)=>Promise<T>){this.answerSources=new ReaderAnswerSources(storage);}
 async read(workId:string):Promise<ReaderAiState>{return parse(await this.storage.loadData('reader-ai-v1-'+workId),workId);}
 mutate<T>(workId:string,change:(state:ReaderAiState)=>T|Promise<T>):Promise<T>{
  const execute=async()=>{const state=await this.read(workId),result=await change(state),safe=parse(state,workId),key='reader-ai-v1-'+workId;
   await this.storage.saveData(key,safe);if(!hasVerifiedReadback(this.storage)&&JSON.stringify(await this.read(workId))!==JSON.stringify(safe))throw Error('Reader AI 写后读回不一致；请核对原操作');return result;};
  return enqueueReaderWrite(this.queues,workId,()=>this.withWriter?this.withWriter(workId,execute):this.lock(workId,execute));
 }
 private async lock<T>(workId:string,run:()=>Promise<T>):Promise<T>{
  if(!globalThis.navigator?.locks)throw Error('宿主缺少 Reader AI 写入锁');
  return navigator.locks.request('hermes-reader-ai-v1:'+workId,{ifAvailable:true},async lock=>{if(!lock)throw Error('另一个窗口正在更新 AI 会话，请稍后核对');return run();});
 }
}

export { parse as parseReaderAiState };
