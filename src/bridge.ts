import { isValidDocumentRootId } from './core.ts';
import type { ChatThread } from './chat.ts';
import {boundedModelSettings,MODEL_SETTINGS_MESSAGES,type SessionModelChange,type ModelSettingsTimers} from './session-model-settings.ts';

import type { BotRoomMessage, BotRoomRef } from './work/hermes-bot-rooms.ts';

export { isValidDocumentRootId } from './core.ts';

export type HermesSession = { id:string; title?:string; source?:string; message_count?:number; last_active?:number|string; preview?:string; [key:string]:unknown };
export type HermesMessage = { id?:string|number; session_id?:string; role:string; content?:string; timestamp?:number|string; [key:string]:unknown };
export type BridgeConfig = { bridgeUrl:string; capabilityToken?:string; documentRootId?:string; signal?:AbortSignal; modelSettingsTimers?:ModelSettingsTimers };
export interface ReaderApiSettings {revision:number;baseUrl:string;model:string;keyPresent:boolean;configured:boolean}
export interface ReaderApiSettingsInput {expectedRevision:number;baseUrl:string;model:string;apiKey?:string}
export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:8782';
export function resolveBridgeUrl(settings: { bridgeUrl?: unknown; baseUrl?: unknown }|null|undefined): string {
  return typeof settings?.bridgeUrl === 'string' && settings.bridgeUrl.trim() ? settings.bridgeUrl : DEFAULT_BRIDGE_URL;
}
export class BridgeError extends Error { status:number; code?:string; constructor(message:string,status:number,code?:string){super(message);this.name='BridgeError';this.status=status;this.code=code;} }
export function checkedBridgeUrl(value:string):string{
  let parsed:URL;try{parsed=new URL(value.trim());}catch{throw new BridgeError('请输入有效的本机 Bridge 地址',400,'invalid_bridge_url');}
  if(parsed.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(parsed.hostname)||parsed.username||parsed.password||parsed.pathname!=='/'||parsed.search||parsed.hash)throw new BridgeError('Bridge 地址只能使用本机回环地址，例如 http://127.0.0.1:8782',400,'invalid_bridge_url');
  return parsed.origin;
}
// Only the original run.started stream may issue this opaque stop ticket.
export type StreamDelta = { delta?:string; done?:boolean; event?:string; raw?:unknown; runId?:string };
export type ChatStatus = {chatId:string;state:string;lastRunState:string|null;run?:{state:'intent'|'streaming'|'queued'|'unknown';isOwner:boolean}};
export class BridgeRunRejectedError extends BridgeError {}
export type ChatRunResult = { state:'complete'|'queued'|'interrupted'|'failed'|'unknown'; text:string };
function startedRunId(data:Record<string,unknown>):string|undefined {
  return typeof data.runId==='string'&&data.runId.length>0&&data.runId.length<=256&&!/[\r\n]/.test(data.runId)?data.runId:undefined;
}
// Studio's terminal output is a full snapshot, not another delta. Keep received
// text when a producer sends only usage, an empty output, or an invalid field.
function completedReply(data:Record<string,unknown>,received:string):string {
  for(const key of ['output','text','content']){
    const value=data[key];if(typeof value==='string'&&value.trim())return value;
  }
  return received;
}
function messageDelta(data:Record<string,unknown>):string|undefined {
  for(const key of ['delta','text','content'])if(typeof data[key]==='string')return data[key] as string;
  return undefined;
}
export type StudioReadWarning = 'studio_sessions_unresolved';
export function validatedStudioReadWarning(value:unknown):StudioReadWarning|undefined{return value==='studio_sessions_unresolved'?value:undefined;}
export type ConnectionView = { id:string; kind:'serve'|'studio'|'legacy-api'; displayName:string; state:string; profile:string; installId:string|null; readWarning?:StudioReadWarning };
export type ChatView = { chatId:string; connectionId:string; kind:'serve'|'studio'|'legacy-api'; profile:string; documentRootId:string; title:string; state:string; storedSessionId:string|null; installId:string|null };
export const HERMES_HISTORY_SNAPSHOT_CAPABILITY = 'hermes-history-snapshot-v1';
export type HermesHistorySnapshotMessage = { id:string; role:'user'|'assistant'|'system'; content:string };
export type HermesHistorySnapshot = {
  schemaVersion:1; complete:true; completeness:'display-history'; consistency:'two-complete-reads-match';
  source:{chatId:string;documentRootId:string;connectionId:string;kind:'serve'|'studio';profile:string;storedSessionId:string;installId:string|null};
  messages:HermesHistorySnapshotMessage[];
};

function checkedHistorySnapshot(body:unknown,chatId:string,documentRootId:string|undefined):HermesHistorySnapshot {
  const value=(body as {snapshot?:any}|null)?.snapshot;
  const source=value?.source,ids=new Set<string>();
  const invalid=()=>{throw new BridgeError('历史完整性尚未核验；回复进度保持原样',502,'history_snapshot_unverified');};
  if(!value||value.schemaVersion!==1||value.complete!==true||value.completeness!=='display-history'||value.consistency!=='two-complete-reads-match'
    ||!source||source.chatId!==chatId||source.documentRootId!==documentRootId||!isValidDocumentRootId(source.documentRootId)
    ||!['serve','studio'].includes(source.kind)||!['connectionId','profile','storedSessionId'].every(key=>typeof source[key]==='string'&&source[key].length>0)
    ||!(source.installId===null||typeof source.installId==='string'&&source.installId.length>0)||!Array.isArray(value.messages))invalid();
  const messages:HermesHistorySnapshotMessage[]=value.messages.map((message:any)=>{
    if(!message||typeof message.id!=='string'||! /^[1-9]\d*$/.test(message.id)||!Number.isSafeInteger(Number(message.id))||ids.has(message.id)
      ||!['user','assistant','system'].includes(message.role)||typeof message.content!=='string')invalid();
    ids.add(message.id);return {id:message.id,role:message.role,content:message.content};
  });
  return {schemaVersion:1,complete:true,completeness:'display-history',consistency:'two-complete-reads-match',source:{chatId:source.chatId,documentRootId:source.documentRootId,connectionId:source.connectionId,kind:source.kind,profile:source.profile,storedSessionId:source.storedSessionId,installId:source.installId},messages};
}
export type LegacyClassification = { chatId:string; connectionId:string; adapter:'studio'|'legacy-api'; profile:string; storedSessionId:string; documentRootId:string; installId:null };
export type ChatRouteTarget = Pick<ChatThread,'id'|'adapter'|'state'|'connectionId'|'legacyBridgeUrl'|'storedSessionId'|'hermesSessionId'>;
export type ChatRoute = { kind:'legacy'; bridgeUrl:string; sessionId:string } | { kind:'v2'; chatId:string };

export function resolveThreadRoute(thread:ChatRouteTarget):ChatRoute|null {
  if(thread.adapter==='unresolved'||thread.state==='source-unknown')return null;
  const legacyAdapter=thread.adapter==='studio'||thread.adapter==='legacy-api';
  const originalUrl=thread.legacyBridgeUrl||(legacyAdapter&&thread.connectionId&&/^https?:\/\//.test(thread.connectionId)?thread.connectionId:undefined);
  if(legacyAdapter&&originalUrl){
    const sessionId=thread.storedSessionId||thread.hermesSessionId;
    if(!sessionId)throw new BridgeError('旧 Chat 缺少已确认的会话标识',409,'binding_unknown');
    return {kind:'legacy',bridgeUrl:originalUrl,sessionId};
  }
  if((thread.adapter==='studio'&&thread.connectionId!=='studio-default')
    ||(thread.adapter==='legacy-api'&&thread.connectionId!=='legacy-api')
    ||(thread.adapter==='serve'&&(!thread.connectionId||/^https?:\/\//.test(thread.connectionId))))throw new BridgeError('Chat 缺少已确认的路由绑定',409,'binding_unknown');
  return {kind:'v2',chatId:thread.id};
}

export async function readThreadMessages(thread:ChatRouteTarget&Pick<ChatThread,'documentRootId'>,config:Omit<BridgeConfig,'documentRootId'>):Promise<{data:HermesMessage[]}|null> {
  const route=resolveThreadRoute(thread);
  if(!route)return null;
  const client=createBridgeClient({...config,bridgeUrl:route.kind==='legacy'?route.bridgeUrl:config.bridgeUrl},thread.documentRootId);
  if(route.kind==='legacy'){const result=await client.messages(route.sessionId);return {data:result.data};}
  return client.messagesForChat(route.chatId);
}

const newRoute = (path:string) => /^\/(connections|chats|legacy-bindings|reader|hermes-bots)([/?]|$)/.test(path);
const safeNewError:Record<string,string> = {
  ...MODEL_SETTINGS_MESSAGES,
  reader_api_invalid:'请核对模型 API 基础地址、模型标识和密钥格式',
  reader_api_key_required:'请为此地址输入 API 密钥；仅本机 HTTP 服务可明确选择无密钥',
  reader_api_conflict:'模型 API 设置已变化，请刷新后重新核对',
  reader_api_storage:'无法安全核对 Bridge 私有目录中的模型 API 设置',
  reader_api_local:'模型 API 设置只接受本机配对请求',
  reader_api_unsupported:'请更新配套 Bridge 后再配置模型 API',
  reader_api_protocol:'Bridge 返回的模型 API 设置摘要无法核验',
  reader_api_network:'模型 API 设置请求未获确认，请检查本机 Bridge 后刷新',
  hermes_bots_unconfigured:'请在配套 Bridge 中连接支持 Bot 群聊的 Hermes Serve',
  hermes_bots_offline:'Hermes 群聊服务当前未连接，请确认本机 Serve 已启动',
  hermes_bots_auth:'Hermes 未授予这个连接访问群聊的权限，请核对 Serve 连接',
  hermes_bots_unsupported:'当前 Hermes 网关未提供群聊能力，请核对 Serve 版本',
  hermes_bots_stale:'群聊或连接身份已变化，请重新查找并核对关联',
  hermes_bots_invalid:'群聊请求无效，请核对所选房间和消息',
  hermes_bots_timeout:'Hermes 群聊请求超时，请重新核对当前房间',
  hermes_bots_protocol:'Hermes 群聊响应无法核对，请检查配套版本',
  hermes_bots_read_only:'当前群聊只允许查看',
  hermes_bots_send_unknown:'Hermes 尚未确认这条消息，请重新打开原房间核对',
  hermes_bots_send_refused:'Hermes 已确认未接收本次发送，可以修改草稿后再试',
  hermes_bots_storage:'Bridge 暂时无法核对该房间的待确认消息，请保留原消息并检查私有数据目录',
  hermes_bots_pending:'这个房间有待核对的发送，请先处理原消息',
  reader_map_invalid:'阅读生成请求范围或格式无效', reader_map_too_large:'阅读生成请求或结果超出大小限制',
  reader_map_digest_mismatch:'原文快照摘要不符，请重新核对资料', reader_map_unconfigured:'请为新版 Bridge 配置 Hermes A2A 和专用阅读 Agent',
  reader_map_focus_mismatch:'阅读重点与原请求不符，请核对同一份导图生成记录',
  reader_map_config_invalid:'Hermes A2A 地址或 Agent 配置无效', reader_map_agent_denied:'此 Agent 未在专用阅读 Agent 列表中启用',
  reader_map_agent_changed:'Agent 身份已变化，请刷新目录', reader_map_upstream_auth:'Hermes A2A 认证失败，请核对配套服务凭证',
  reader_map_unavailable:'Hermes A2A 暂时不可访问，请确认服务后核对原任务', reader_map_protocol:'Hermes A2A 响应不符合阅读生成接口要求',
  reader_map_scope:'任务的工作区、资料或 Agent 归属不符', reader_map_not_found:'配套 Bridge 找不到原请求，请核对原连接与数据目录',
  reader_map_unverified:'Hermes 未能核验同一 Agent 的生成结果，请核对原任务', reader_map_task_failed:'Hermes 任务未完成生成，请查看该任务状态',
  reader_map_storage:'配套 Bridge 的生成记录未能核验，请检查原数据目录',
  install_mismatch:'Hermes 安装身份已变化，请核对连接后再继续', install_changed:'Hermes 安装身份已变化，请核对连接后再继续',
  session_busy:'这段对话正在处理；草稿已保留，请等待原轮次结束',
  session_result_unknown:'这段对话上次运行结果待核对；草稿已保留，请核对原会话',
  session_identity_unknown:'会话运行身份待核对；草稿已保留，请核对原连接',
  session_claimed:'该会话已有其他关联，请核对原文档或 Work 中的已有对话',
  chat_conflict:'本次 Chat 标识已有不一致绑定，请核对已有对话与原关联',
  connection_changed:'Hermes 连接配置已变化，请核对原连接后再继续',
  auth_failed:'Hermes 认证失败，请核对连接凭证', source_unknown:'Chat 来源待确认，请先核对并关联',
  document_scope_required:'请先打开一个思源文档', invalid_document_root:'请先打开一个思源文档',
  history_snapshot_unsupported:'此历史来源暂不支持核验回复进度',
  history_snapshot_unverified:'历史完整性尚未核验；回复进度保持原样',
  history_snapshot_changed:'历史或关联正在变化；回复进度保持原样',
  history_snapshot_timeout:'历史核验超时；回复进度保持原样',
};
export function bridgeErrorDiagnostic(error:unknown):{status?:number;code?:string}{
  if(!(error instanceof BridgeError))return {};
  const status=Number.isInteger(error.status)&&error.status>=100&&error.status<=599?error.status:undefined;
  const code=typeof error.code==='string'&&Object.hasOwn(safeNewError,error.code)?error.code:undefined;
  return {...(status===undefined?{}:{status}),...(code===undefined?{}:{code})};
}
function bridgeHttpError(response:Response, data:any, path:string):BridgeError {
  const code=typeof data?.error?.code==='string'?data.error.code:undefined;
  const message=(newRoute(path)||/^\/sessions\/[^/]+\/model-settings$/.test(path)) ? (code && Object.hasOwn(safeNewError,code) && safeNewError[code]) || `Bridge 请求失败（HTTP ${response.status}）` : data?.error?.message||data?.error||`Bridge HTTP ${response.status}`;
  return new BridgeError(message,response.status,code);
}

export function isValidByteStringHeaderValue(value:unknown): value is string {
  if (typeof value !== 'string' || /[\r\n]/.test(value)) return false;
  for (let index = 0; index < value.length; index++) if (value.charCodeAt(index) > 0xff) return false;
  return true;
}

function headerRecord(value:HeadersInit|undefined):Record<string,string> {
  if (!value) return {};
  if (typeof Headers !== 'undefined' && value instanceof Headers) {
    const result:Record<string,string> = {};
    value.forEach((headerValue, name) => { result[name] = headerValue; });
    return result;
  }
  if (Array.isArray(value)) return Object.fromEntries(value.map(([name, headerValue]) => [name, String(headerValue)]));
  return Object.fromEntries(Object.entries(value).map(([name, headerValue]) => [name, String(headerValue)]));
}

function checkedHeaders(value:Record<string,string>):Record<string,string> {
  for (const headerValue of Object.values(value)) {
    if (!isValidByteStringHeaderValue(headerValue)) throw new BridgeError('Bridge 请求头包含不安全字符，已阻止请求',400,'invalid_header_value');
  }
  return value;
}

async function readerResponseJson(response:Response,botRoom=false):Promise<unknown>{
  const limit=2*1024*1024;
  const large=()=>botRoom?new BridgeError('群聊响应超过 2 MiB 大小上限',413,'hermes_bots_protocol'):new BridgeError('阅读生成响应超过 2 MiB 大小上限',413,'reader_map_too_large');
  if(Number(response.headers.get('content-length'))>limit){void response.body?.cancel().catch(()=>{});throw large();}
  if(!response.body)return {};
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true}),pieces:string[]=[];
  let bytes=0,complete=false;
  try{
    while(true){
      const {value,done}=await reader.read();if(done)break;
      bytes+=value.byteLength;if(bytes>limit)throw large();pieces.push(decoder.decode(value,{stream:true}));
    }
    pieces.push(decoder.decode());complete=true;
    try{return JSON.parse(pieces.join(''));}catch{return {};}
  }finally{
    if(!complete)void reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
}

interface ReaderRunIdentity {
  operationId:string;sourceId:string;sourceDigest:string;agentId:string;agentIdentity:string;connectionId?:'reader-model-api';
}

function readerApiSummary(value:unknown,submittedKey?:string):ReaderApiSettings{
  const invalid=()=>new BridgeError(safeNewError.reader_api_protocol,502,'reader_api_protocol');
  if(!value||typeof value!=='object'||Object.keys(value).length!==1||!('data' in value))throw invalid();
  const data=value.data;
  if(!data||typeof data!=='object'||Array.isArray(data))throw invalid();
  const keys=['revision','baseUrl','model','keyPresent','configured'];
  if(Object.keys(data).length!==keys.length||!keys.every(key=>Object.hasOwn(data,key)))throw invalid();
  const {revision,baseUrl,model,keyPresent,configured}=data as ReaderApiSettings;
  if(!Number.isSafeInteger(revision)||revision<0||typeof model!=='string'||typeof baseUrl!=='string'||
      typeof configured!=='boolean'||typeof keyPresent!=='boolean')throw invalid();
  if(configured){
    if(!revision||!model.trim()||model.length>128||/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(model)||baseUrl.length>2048||/[\s\\?#%]/u.test(baseUrl))throw invalid();
    let url:URL;try{url=new URL(baseUrl);}catch{throw invalid();}
    const local=url.protocol==='http:'&&(url.hostname==='localhost'||url.hostname==='[::1]'||/^127\.(\d{1,3}\.){2}\d{1,3}$/.test(url.hostname));
    if(url.username||url.password||!local&&(url.protocol!=='https:'||!keyPresent))throw invalid();
    if(submittedKey&&(baseUrl.includes(submittedKey)||model.includes(submittedKey)))throw invalid();
  }else if(revision||baseUrl||model||keyPresent)throw invalid();
  return {revision,baseUrl,model,keyPresent,configured};
}
export interface ReaderMapRunKey extends ReaderRunIdentity {
  qualityVersion?:2;focusDigest?:string;
}
export interface ReaderMapRunInput extends ReaderMapRunKey {sourceTitle:string;text:string;focus?:string}
type ArticleReviewIdentity = ReaderRunIdentity & {reviewVersion:1|2;notesDigest?:never};
type NotesReviewIdentity = ReaderRunIdentity & {reviewVersion:3;notesDigest:string};
export type ReaderReviewRunKey = ArticleReviewIdentity | NotesReviewIdentity;
export type ReaderReviewRunInput = {sourceTitle:string;text:string} & (
  (ArticleReviewIdentity & {notesText?:never}) | (NotesReviewIdentity & {notesText:string})
);

export class HermesBridgeClient {
  constructor(private readonly config:BridgeConfig) {}
  private requestHeaders(path:string, initial?:HeadersInit):Record<string,string>{
    const headers:Record<string,string>={'Content-Type':'application/json',...headerRecord(initial)};
    if(path==='/health') return checkedHeaders(headers);
    if(newRoute(path) && !this.config.capabilityToken) throw new BridgeError('缺少 Bridge 能力凭证',401,'auth_failed');
    const documentScoped=path!=='/connections'&&path!=='/reader/api-settings'&&!path.startsWith('/hermes-bots/');
    if(documentScoped && !isValidDocumentRootId(this.config.documentRootId)) throw new BridgeError('请先打开一个思源文档',400,'invalid_document_root');
    if(this.config.capabilityToken) headers['X-Siyuan-Collab-Token']=this.config.capabilityToken;
    if(documentScoped) headers['X-Siyuan-Document-Root']=this.config.documentRootId!;
    return checkedHeaders(headers);
  }
  private async request<T>(path:string, init:RequestInit={}):Promise<T>{
    const headers=this.requestHeaders(path,init.headers);
    const base=checkedBridgeUrl(this.config.bridgeUrl); const response=await fetch(`${base}${path}`,{...init,signal:init.signal??this.config.signal,headers,redirect:'error',credentials:'omit'});
    const botRoom=path.startsWith('/hermes-bots/');
    const data:any=path.startsWith('/reader/')||botRoom?await readerResponseJson(response,botRoom):await response.json().catch(()=>({}));
    if(!response.ok){
      const remoteCode=data?.error?.code;
      if(botRoom&&response.status===401&&remoteCode==='unauthorized')
        throw new BridgeError('Bridge 拒绝了当前配对，请在全局设置的「Hermes 连接」中核对原连接',401,'auth_failed');
      if(botRoom&&response.status===403&&remoteCode==='origin_denied')
        throw new BridgeError('Bridge 未允许当前思源来源，请核对配套连接',403,'auth_failed');
      const missingGroupRoute=response.status===404&&!Object.hasOwn(safeNewError,remoteCode??'') || response.status===403&&remoteCode==='document_scope_required';
      if(botRoom&&missingGroupRoute)
        throw new BridgeError('当前 Bridge 找不到群聊接口，请核对已安装的配套 Bridge 版本',404,'hermes_bots_unsupported');
      throw bridgeHttpError(response,data,path);
    }
    return data as T;
  }
  private async groupRequest(path:string,body?:object):Promise<unknown>{
    const scope=this.config.signal, controller=new AbortController();
    const abort=()=>controller.abort();
    if(scope?.aborted)abort();else scope?.addEventListener('abort',abort,{once:true});
    const timeout=setTimeout(abort,30000);
    try{
      return await this.request(path,{signal:controller.signal,...(body?{method:'POST',body:JSON.stringify(body)}:{})});
    }finally{clearTimeout(timeout);scope?.removeEventListener('abort',abort);}
  }
  botRooms(){return this.groupRequest('/hermes-bots/rooms');}
  openBotRoom(ref:BotRoomRef){return this.groupRequest('/hermes-bots/rooms/open',{ref});}
  sendBotRoom(ref:BotRoomRef,message:BotRoomMessage){return this.groupRequest('/hermes-bots/rooms/send',{ref,messageId:message.messageId,text:message.text});}
  private async readerApiSettingsRequest(input?:ReaderApiSettingsInput):Promise<{data:ReaderApiSettings}>{
    let response:unknown;
    try{
      const timeout=AbortSignal.timeout(45000);
      const signal=this.config.signal?AbortSignal.any([this.config.signal,timeout]):timeout;
      response=await this.request('/reader/api-settings',{signal,...(input?{method:'POST',body:JSON.stringify(input)}:{})});
    }catch(error){
      const status=error instanceof BridgeError?error.status:503;
      let code='reader_api_network';
      if(error instanceof BridgeError){
        if(status===401||error.code==='origin_denied')code='auth_failed';
        else if(status===404||error.code==='document_scope_required')code='reader_api_unsupported';
        else if(error.code?.startsWith('reader_api_')&&Object.hasOwn(safeNewError,error.code))code=error.code;
      }
      throw new BridgeError(safeNewError[code],status,code);
    }
    return {data:readerApiSummary(response,input?.apiKey)};
  }
  readerApiSettings(){return this.readerApiSettingsRequest();}
  saveReaderApiSettings(input:ReaderApiSettingsInput){return this.readerApiSettingsRequest(input);}
  mapAgents():Promise<unknown>{
    // Older companions ignore Accept; older readers keep their Hermes-only catalog.
    return this.request('/reader/map-agents',{headers:{Accept:'application/vnd.hermes-workbench.reader-model-api+json, application/json'}});
  }
  startMapRun(body:ReaderMapRunInput):Promise<unknown>{return this.request('/reader/map-runs',{method:'POST',body:JSON.stringify(body)});}
  inspectMapRun(body:ReaderMapRunKey):Promise<unknown>{return this.request('/reader/map-runs/inspect',{method:'POST',body:JSON.stringify(body)});}
  startReviewRun(body:ReaderReviewRunInput):Promise<unknown>{return this.request('/reader/review-runs',{method:'POST',body:JSON.stringify(body)});}
  inspectReviewRun(body:ReaderReviewRunKey):Promise<unknown>{return this.request('/reader/review-runs/inspect',{method:'POST',body:JSON.stringify(body)});}
  private settingsRequest(path:string,change?:{expectedRevision:string;change:SessionModelChange},signal?:AbortSignal){
    return boundedModelSettings(active=>this.request<unknown>(path,{signal:active,...(change?{method:'POST',body:JSON.stringify(change)}:{})}),Boolean(change),[signal,this.config.signal],this.config.modelSettingsTimers);
  }
  modelSettingsForChat(chatId:string,signal?:AbortSignal){return this.settingsRequest(`/chats/${encodeURIComponent(chatId)}/model-settings`,undefined,signal);}
  updateModelSettingsForChat(chatId:string,expectedRevision:string,change:SessionModelChange,signal?:AbortSignal){return this.settingsRequest(`/chats/${encodeURIComponent(chatId)}/model-settings`,{expectedRevision,change},signal);}
  modelSettings(sessionId:string,signal?:AbortSignal){return this.settingsRequest(`/sessions/${encodeURIComponent(sessionId)}/model-settings`,undefined,signal);}
  updateModelSettings(sessionId:string,expectedRevision:string,change:SessionModelChange,signal?:AbortSignal){return this.settingsRequest(`/sessions/${encodeURIComponent(sessionId)}/model-settings`,{expectedRevision,change},signal);}
  health(){return this.request<{ok:boolean;service:string}>('/health');}
  listSessions(){return this.request<{data:HermesSession[]}>('/sessions');}
  listStudioSessions(){return this.request<{data:HermesSession[];readWarning?:StudioReadWarning}>('/studio/sessions');}
  listConnections(){return this.request<{data:ConnectionView[];meta?:unknown}>('/connections');}
  listCandidates(connectionId:string){return this.request<{data:HermesSession[];readWarning?:StudioReadWarning}>(`/connections/${encodeURIComponent(connectionId)}/sessions`);}
  legacyBindings(){return this.request<{data:LegacyClassification[]}>('/legacy-bindings');}
  createChat(chatId:string,connectionId:string,title:string){return this.request<{chat:ChatView}>('/chats',{method:'POST',body:JSON.stringify({chat_id:chatId,connection_id:connectionId,title})});}
  bindChat(chatId:string,connectionId:string,storedSessionId:string,title:string){return this.request<{chat:ChatView}>('/chats/bind',{method:'POST',body:JSON.stringify({chat_id:chatId,connection_id:connectionId,stored_session_id:storedSessionId,title,confirm:true})});}
  listChats(connectionId?:string){return this.request<{data:ChatView[]}>(`/chats${connectionId?'?connection_id='+encodeURIComponent(connectionId):''}`);}
  statusForChat(chatId:string){return this.request<ChatStatus>(`/chats/${encodeURIComponent(chatId)}/status`);}
  messagesForChat(chatId:string){return this.request<{data:HermesMessage[]}>(`/chats/${encodeURIComponent(chatId)}/messages`);}
  async historySnapshotForChat(chatId:string,signal?:AbortSignal):Promise<HermesHistorySnapshot>{
    const parents=[...new Set([signal,this.config.signal].filter((item):item is AbortSignal=>!!item))];
    if(parents.some(parent=>parent.aborted))throw new DOMException('The operation was aborted','AbortError');
    const controller=new AbortController(),deadline=performance.now()+10_000;let rejectCancelled!:(reason:unknown)=>void;
    const cancelled=new Promise<never>((_,reject)=>{rejectCancelled=reject;});
    const abort=()=>{rejectCancelled(new DOMException('The operation was aborted','AbortError'));controller.abort();};
    for(const parent of parents)parent.addEventListener('abort',abort,{once:true});
    const timer=setTimeout(()=>{rejectCancelled(new BridgeError('历史核验超时；回复进度保持原样',504,'history_snapshot_timeout'));controller.abort();},10_000);
    try{const result=checkedHistorySnapshot(await Promise.race([this.request<unknown>(`/chats/${encodeURIComponent(chatId)}/messages/snapshot`,{signal:controller.signal}),cancelled]),chatId,this.config.documentRootId);
      if(performance.now()>=deadline)throw new BridgeError('历史核验超时；回复进度保持原样',504,'history_snapshot_timeout');return result;}
    finally{clearTimeout(timer);for(const parent of parents)parent.removeEventListener('abort',abort);controller.abort();}
  }
  chatForChat(chatId:string){return this.request<{chat:ChatView}>(`/chats/${encodeURIComponent(chatId)}`);}
  stopChat(chatId:string,runId?:string){return this.request<{state:'interrupted'|'unknown'|'not_running'}>(`/chats/${encodeURIComponent(chatId)}/stop`,{method:'POST',body:JSON.stringify(runId?{runId}:{})});}
  async streamChatForChat(chatId:string,text:string,context:{systemMessage?:string},onEvent:(event:StreamDelta)=>void,signal?:AbortSignal):Promise<ChatRunResult>{
    const path=`/chats/${encodeURIComponent(chatId)}/chat/stream`;
    const headers=this.requestHeaders(path);
    const activeSignal=signal??this.config.signal,base=checkedBridgeUrl(this.config.bridgeUrl);
    let response:Response;
    try { response=await fetch(`${base}${path}`,{method:'POST',signal:activeSignal,headers,redirect:'error',credentials:'omit',body:JSON.stringify({message:text,system_message:context.systemMessage})}); }
    catch { return {state:'unknown',text:''}; }
    if(!response.ok){const data:any=await response.json().catch(()=>({}));const error=bridgeHttpError(response,data,path);
      // These fixed codes on this V2 route prove admission refused before SSE/upstream send.
      if(response.status===409&&['session_busy','session_result_unknown','session_identity_unknown'].includes(error.code||''))throw new BridgeRunRejectedError(error.message,error.status,error.code);
      throw error;}
    if(!response.body)return {state:'unknown',text:''};
    const reader=response.body.getReader(); const decoder=new TextDecoder(); let buffer=''; let received=''; let final:ChatRunResult|null=null;
    const emit=(block:string)=>{
      for(const [event,data] of parseSseEvents(block)){
        if(final)return;
        const delta=event==='message.delta' ? messageDelta(data) : undefined;
        const runId=event==='run.started'?startedRunId(data):undefined;
        onEvent({event,raw:data,...(delta===undefined?{}:{delta}),...(runId?{runId}:{})});
        if(delta!==undefined)received+=delta;
        if(event==='run.queued')final={state:'queued',text:received};
        else if(event==='run.unknown')final={state:'unknown',text:received};
        else if(event==='run.failed')final={state:'failed',text:received};
        else if(event==='run.interrupted')final={state:'interrupted',text:received};
        else if(event==='run.completed')final={state:data.state && data.state!=='complete'?'unknown':'complete',text:completedReply(data,received)};
      }
    };
    try {
      while(!final){const {value,done}=await reader.read();if(done){buffer+=decoder.decode();break;}buffer+=decoder.decode(value,{stream:true});const parts=buffer.split(/\r?\n\r?\n/);buffer=parts.pop()||'';for(const part of parts)emit(part);}
      if(buffer.trim()&&!final)emit(buffer);
      return final||{state:'unknown',text:received};
    } catch { return final||{state:'unknown',text:received}; }
    finally {reader.releaseLock();}
  }
  bindStudioSession(sessionId:string){return this.request<{binding:HermesSession}>('/studio/bind',{method:'POST',body:JSON.stringify({session_id:sessionId})});}
  async createSession(title:string, sessionId?:string){const result=await this.request<{session?:HermesSession;data?:HermesSession}>('/sessions',{method:'POST',body:JSON.stringify({title,session_id:sessionId})}); const session=result.session??result.data; if(!session?.id) throw new BridgeError('Bridge returned an invalid session',502,'invalid_session_response'); return {session};}
  messages(sessionId:string){return this.request<{session_id:string;data:HermesMessage[]}>(`/sessions/${encodeURIComponent(sessionId)}/messages`);}
  chat(sessionId:string,message:string,context?:{systemMessage?:string},signal?:AbortSignal){return this.request<{session_id:string;message:{role:string;content:string}}>(`/sessions/${encodeURIComponent(sessionId)}/chat`,{method:'POST',signal,body:JSON.stringify({message,system_message:context?.systemMessage})});}
  async streamChat(sessionId:string,message:string,context?:{systemMessage?:string},onDelta?:(delta:StreamDelta)=>void,signal?:AbortSignal):Promise<string>{
    const headers=this.requestHeaders('/chat/stream');
    const activeSignal=signal??this.config.signal; const response=await fetch(`${checkedBridgeUrl(this.config.bridgeUrl)}/sessions/${encodeURIComponent(sessionId)}/chat/stream`,{method:'POST',signal:activeSignal,headers,redirect:'error',credentials:'omit',body:JSON.stringify({message,system_message:context?.systemMessage})});
    if(!response.ok) { const data:any=await response.json().catch(()=>({})); throw new BridgeError(data.error?.message||`Bridge HTTP ${response.status}`,response.status,data.error?.code); }
    if(!response.body) throw new BridgeError('会话流未收到完成确认',409,'chat_result_unknown');
    const reader=response.body.getReader(); const decoder=new TextDecoder(); let buffer=''; let full=''; let finished=false; let completed=false; let aborted=false;
    const abortReader=()=>{aborted=true; void reader.cancel();}; activeSignal?.addEventListener('abort',abortReader,{once:true});
    const interaction=(event:string):never=>{ void reader.cancel(); throw new BridgeError('需在 Hermes Studio 处理',409,'studio_interaction_required'); };
    const emit=(raw:string)=>{
      if(finished)return;
      const lines=raw.split(/\r?\n/); let event='message'; const data:string[]=[];
      for(const line of lines){ if(line.startsWith('event:')) event=line.slice(6).trim()||'message'; else if(line.startsWith('data:')) data.push(line.slice(5).trim()); }
      if(!data.length)return; const value=data.join('\n');
      // Control terminators end the stream; their SSE names are not acceptance evidence.
      if(value==='[DONE]'){if(!finished){finished=true;onDelta?.({done:true});}return;}
      let parsed:any,validObject=false; try{parsed=JSON.parse(value);validObject=Boolean(parsed&&typeof parsed==='object'&&!Array.isArray(parsed));}catch{parsed={data:value};}
      // Acceptance requires a formal SSE frame with a parsed object, never the text fallback.
      if(event==='run.started'||event==='run.queued'){
        if(!validObject)return;
        const runId=event==='run.started'?startedRunId(parsed):undefined;
        onDelta?.({event,raw:parsed,...(runId?{runId}:{})});
        if(event==='run.queued')finished=true;
        return;
      }
      if(event==='approval.requested'||event==='clarify.requested') interaction(event);
      if(event==='run.failed') throw new BridgeError(String(parsed?.error?.message??parsed?.error??parsed?.message??'Studio run failed'),502,'studio_run_failed');
      if(event==='run.unknown'||event==='run.interrupted'){finished=true;onDelta?.({event,raw:parsed});return;}
      if(event==='run.completed'){if(!validObject)return;full=completedReply(parsed,full);completed=true;finished=true;onDelta?.({done:true,event,raw:parsed});return;}
      if(event==='message.delta'||event==='message' || event==='delta'){
        const choice=parsed?.choices?.[0]?.delta?.content;
        const delta=messageDelta(parsed)??(typeof choice==='string'?choice:'');
        if(delta){full+=delta;onDelta?.({delta,event,raw:parsed});}
      }
      if(parsed?.done&&!finished){finished=true;onDelta?.({done:true,raw:parsed});}
    };
    try { while(!finished&&!aborted){ const {value,done}=await reader.read(); if(done)break; buffer+=decoder.decode(value,{stream:true}); const parts=buffer.split(/\r?\n\r?\n/); buffer=parts.pop()||''; for(const part of parts)emit(part); } if(aborted) throw new DOMException('The operation was aborted','AbortError'); if(buffer.trim()&&!finished)emit(buffer); if(!completed)throw new BridgeError('会话流未收到完成确认',409,'chat_result_unknown'); return full; }
    finally { activeSignal?.removeEventListener('abort',abortReader); reader.releaseLock(); }
  }
}
export function createBridgeClient(config: Omit<BridgeConfig, 'documentRootId'>, documentRootId: string): HermesBridgeClient {
  return new HermesBridgeClient({...config, documentRootId});
}
export async function syncDocumentSessions(config:Omit<BridgeConfig,'documentRootId'>,documentRootId:string|null|undefined):Promise<{data:HermesSession[];documentScoped:boolean}>{
  if(!isValidDocumentRootId(documentRootId)){await new HermesBridgeClient(config).health();return {data:[],documentScoped:false};}
  const client=createBridgeClient(config,documentRootId);
  const result=await client.listSessions();
  return {data:result.data,documentScoped:true};
}
export function bridgeMessagesToChat(data:HermesMessage[]):Array<{id?:string;role:'user'|'assistant';content:string}>{
  const remoteId=(value:unknown):string|undefined=>typeof value==='number'
    ? Number.isSafeInteger(value)&&value>0?String(value):undefined
    : typeof value==='string'&&value.length>0&&value.length<=1024&&value.trim()===value&&!/[\u0000-\u001f\u007f]/.test(value)?value:undefined;
  const counts=new Map<string,number>();
  for(const message of data){const id=remoteId(message.id);if(id!==undefined)counts.set(id,(counts.get(id)||0)+1);}
  return data.filter(message=>message.role==='user'||message.role==='assistant').map(message=>{
    const id=remoteId(message.id);
    return {role:message.role as 'user'|'assistant',content:String(message.content??''),...(id!==undefined&&counts.get(id)===1?{id}:{})};
  });
}
export function parseSseEvents(text:string): Array<[string, Record<string, unknown>]> {
  return text.split(/\r?\n\r?\n/).flatMap(block => {
    let event = 'message';
    const data: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).trim());
    }
    if (!data.length || data.join('') === '[DONE]') return [];
    try { const parsed=JSON.parse(data.join('\n'));return parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?[[event,parsed]] as Array<[string,Record<string,unknown>]>:[]; } catch { return []; }
  });
}
export function sessionScope(documentRootId:string){return `siyuan:${documentRootId}:`;}
export function isOwnedSession(title:string|undefined,documentRootId:string){return String(title||'').startsWith(sessionScope(documentRootId));}
