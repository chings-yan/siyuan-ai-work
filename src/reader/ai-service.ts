import {bridgeSettingsPath} from '../work/destinations.ts';
import {settingsFailure,type SessionModelTarget} from '../session-model-settings.ts';
import type {ReaderAiTasks} from './ai-tasks.ts';
import {aiTaskChanged} from './ai-task-labels.ts';
import {linkedSessionIds,sessionSummaries} from '../hermes-session-list.ts';
import type {HermesBotRoomPort} from '../work/hermes-bot-room-panel.ts';
import {articleQuestionEvidence} from './article-whole.ts';
import {BridgeError,BridgeRunRejectedError,validatedLocalIssue,validatedStudioIssue,createBridgeClient,catalogConfig,type CatalogConfig as Config,type BridgeConfig,type ChatView,type ConnectionView,type HermesHistorySnapshot,type HermesHistorySnapshotMessage} from '../bridge.ts';
import type {ChatLink,PendingOperation,WorkStore} from '../work/store.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import {ReaderAiStore,checkedReaderConnection,type ReaderAiChat,type ReaderAiRun,type ReaderAiScope} from './ai-store.ts';
import type {ReaderAiContextPort,ReaderQuestionScope} from './ai-context.ts';
import {identifyReaderQuestion,prepareReaderQuestion,readerDisplayQuestion,readerMaterialPreview} from './question-turn.ts';
import type {ReaderAnswerSource} from './answer-sources.ts';
import {adoptionDigest} from '../work/answer-adoption.ts';
import {pdfQuestionEvidence,type ReaderPdfQuestionEvidence} from './pdf-question.ts';

export type ReaderAiClient=Pick<ReturnType<typeof createBridgeClient>,'listConnections'|'createChat'|'chatForChat'|'historySnapshotForChat'|'statusForChat'|'streamChatForChat'|'stopChat'> & Partial<Pick<ReturnType<typeof createBridgeClient>,'listCandidates'|'listChats'|'bindChat'>>;
export interface ReaderAiConnectionChoice extends ConnectionView {pairingNamespace:string}
export interface ReaderAiConnectionCatalog {
 choices:ReaderAiConnectionChoice[];
 unavailable:Pick<ConnectionView,'id'|'kind'|'state'|'localIssue'|'studioIssue'>[];
}
export interface ReaderAiOptions {
 aiTasks?:ReaderAiTasks;
 preferredConnection?:(choices:ReaderAiConnectionChoice[])=>ConnectionView|undefined;
 botRooms?:(workId:string,current:()=>boolean,signal:AbortSignal,preferLocal:boolean)=>HermesBotRoomPort;
 store:ReaderAiStore;work:ReturnType<WorkStore['checkedChatPort']>;
 pending:Pick<WorkStore,'listPending'|'setPending'|'clearPending'>;context:ReaderAiContextPort;config:()=>Config;
 client?:(config:BridgeConfig,root:string)=>ReaderAiClient;
}
export interface ReaderAiActivity {earlier?:number;answerSources:Record<string,string>;pdfSources:Record<string,ReaderPdfQuestionEvidence[]>;busy:boolean;partial:string;notice:string;messages:HermesHistorySnapshotMessage[];canStop:boolean}
interface Activity extends Omit<ReaderAiActivity,'messages'|'pdfSources'> {
 controller?:AbortController;runId?:string;config?:Config;history?:DisplayHistory;
}
interface DisplayHistory {
 messages:HermesHistorySnapshotMessage[];
 visible:number;
 pdf:ReaderPdfQuestionEvidence[];
 // For a user row this is its own source (1-based), for a reply the number of preceding sources.
 pdfCounts:Map<string,number>;
 materialUserRows:Set<string>;
}
const fault=(message:string)=>new Error(message);
const same=(a:unknown,b:unknown):boolean=>{
 if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
 const x=a as Record<string,unknown>,y=b as Record<string,unknown>,keys=Object.keys(x);return keys.length===Object.keys(y).length&&keys.every(k=>Object.hasOwn(y,k)&&same(x[k],y[k]));
};
const publicScope=(s:ReaderAiScope):ReaderAiScope=>s.kind==='article-document'?articleQuestionEvidence(s):(s.kind==='pdf-pages'||s.kind==='pdf-document')?pdfQuestionEvidence(s):s.kind==='selection'?
 {kind:s.kind,documentId:s.documentId,title:s.title,digest:s.digest,blockId:s.blockId}:
 {kind:s.kind,documentId:s.documentId,title:s.title,digest:s.digest};
async function displayHistory(rows:readonly HermesHistorySnapshotMessage[],materialUserRows:Set<string>,singleField:boolean):Promise<DisplayHistory>{
 const messages:HermesHistorySnapshotMessage[]=[],pdf:ReaderPdfQuestionEvidence[]=[],pdfCounts=new Map<string,number>();
 let visible=0;
 for(const row of rows){
  if(row.role!=='system')visible++;
  if(row.role==='user'&&materialUserRows.has(row.id)){
   const {question,evidence}=await readerMaterialPreview(row.content,singleField);
   if(evidence)pdfCounts.set(row.id,pdf.push(evidence));
   messages.push({...row,content:question});
  }else{
   if(row.role==='assistant'&&pdf.length)pdfCounts.set(row.id,pdf.length);
   messages.push(row.role==='user'?{...row,content:readerDisplayQuestion(row.content,false,singleField)}:row);
  }
 }
 // Detach short strings from potentially much larger JSON response / material buffers.
 return structuredClone({messages,visible,pdf,pdfCounts,materialUserRows});
}
export const readerPendingRun=(workId:string,chatId:string,r:ReaderAiRun):PendingOperation=>({id:'chat-run:'+chatId,kind:'chat',workId,state:'unknown',details:'Reader 发送结果待核对；attemptId='+r.attemptId,updatedAt:r.intentAt});
export function readerChatLink(workId:string,c:ReaderAiChat):ChatLink{return {chatId:c.id,workId,documentRootId:workId,connectionId:c.connection.id,adapter:c.connection.kind,profile:c.connection.profile,installId:c.connection.installId,storedSessionId:c.storedSessionId,title:c.title,state:c.bindingState==='ready'?'ready':'pending'};}

/** Uses only the existing Bridge protocol. No simulated replies, reconstructed histories or Agent aliases. */
export class ReaderAiService {
 private readonly listeners=new Set<(workId:string,streamChatId?:string)=>void>();private readonly activities=new Map<string,Activity>();private disposed=false;
 private readonly catalogs=new Map<string,ReaderAiConnectionChoice[]>();private readonly publications=new Map<string,number>();
 constructor(private readonly options:ReaderAiOptions){}
 subscribe(fn:(workId:string,streamChatId?:string)=>void):()=>void{this.listeners.add(fn);return ()=>this.listeners.delete(fn);}
 private emit(workId:string,streamChatId?:string){if(!this.disposed)for(const fn of this.listeners)fn(workId,streamChatId);}
 private activity(id:string):Activity{let a=this.activities.get(id);if(!a){a={busy:false,partial:'',notice:'',canStop:false,answerSources:{}};this.activities.set(id,a);}return a;}
 /** Limit only the rendered transcript. History checks and pending-run reconciliation
  * always use the complete snapshot, including the non-displayed system records. */
 *localAnswers(id:string,source:string){
  const a=this.activities.get(id);
  if(a?.history)for(const m of a.history.messages)if(m.role==='assistant'&&a.answerSources[m.id]===source)yield m.content;
 }
 view(id:string,limit?:number):ReaderAiActivity{
  const a=this.activities.get(id),history=a?.history;
  const status={busy:a?.busy??false,partial:a?.partial??'',notice:a?.notice??'',canStop:a?.canStop??false};
  if(limit===0)return {...status,messages:[],answerSources:{},pdfSources:{}};
  const rows=history?.messages??[],messages:HermesHistorySnapshotMessage[]=[];
  if(limit===undefined){
   for(const row of rows)messages.push({...row});
  }else{
   for(let i=rows.length-1;i>=0&&messages.length<limit;i--)if(rows[i].role!=='system')messages.push({...rows[i]});
   messages.reverse();
  }
  const answerSources:ReaderAiActivity['answerSources']={},pdfSources:ReaderAiActivity['pdfSources']={};
  // Clone each evidence record only once per view, never once per preceding turn per reply.
  const pdf=history?.pdf.length ? structuredClone(history.pdf) : [];
  for(const {id,role} of messages){
   if(a?.answerSources[id])answerSources[id]=a.answerSources[id];
   const count=history?.pdfCounts.get(id);
   if(count)pdfSources[id]=role==='user'?[pdf[count-1]]:pdf.slice(0,count);
  }
  return {...status,messages,...(limit===undefined?{}:{earlier:(history?.visible??0)-messages.length}),answerSources,pdfSources};
 }
 async state(workId:string){return this.options.store.read(workId);}
 private async work(workId:string){if(this.disposed)throw fault('Reader AI 已关闭');if(!(await this.options.work.listWorks()).includes(workId))throw fault('项目正式关系已变化，请返回项目重新选择');}
 private configuration(origin?:string):Config{
  const config=catalogConfig(this.options.config());
  if(!config.capabilityToken)throw fault('Hermes Bridge 尚未配对，请先在「'+bridgeSettingsPath+'」中完成配对');
  if(origin&&origin!==(config.pairingOrigin??config.bridgeUrl))throw fault('当前 Bridge 地址与聊天原连接不同；请恢复原连接后核对');
  return config;
 }
 private current(c:Config){
  const live=!this.disposed&&this.configuration();
  if(!live||c.bridgeUrl!==live.bridgeUrl||c.capabilityToken!==live.capabilityToken)
   throw fault('Bridge 配置已变化；原请求结果须核对，未切换会话');
 }
 private async pairing(c:ReaderAiChat):Promise<Config>{const config=this.configuration(c.origin),namespace=await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken!);this.current(config);if(namespace!==c.pairingNamespace)throw fault('Bridge 配对已变化，请恢复此聊天的原配对；未创建或发送');return config;}
 private bump(id:string){const n=(this.publications.get(id)??0)+1;this.publications.set(id,n);return n;}
 private publication(id:string,n:number){if(this.disposed||this.publications.get(id)!==n){const error=fault('旧历史读取已失效，保留较新的结果');error.name='ReaderAiStaleReadError';throw error;}}
 private async request<T>(workId:string,config:Config,run:(client:ReaderAiClient)=>Promise<T>):Promise<T>{
  this.current(config);const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(fault('Bridge 请求超时；请核对原请求，勿重复发送'));},15000);});
   const value=await Promise.race([run((this.options.client??createBridgeClient)({...config,signal:controller.signal},workId)),timeout]);this.current(config);return value;
  }finally{clearTimeout(timer);controller.abort();}
 }
 async connectionCatalog(workId:string):Promise<ReaderAiConnectionCatalog>{
  await this.work(workId);
  const config=this.configuration(),pairingNamespace=await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken!);
  this.current(config);
  const result=await this.request(workId,config,c=>c.listConnections());
  if(!Array.isArray(result.data))throw fault('Bridge 连接目录不可核验');
  const choices=result.data.filter(c=>c?.state==='ready'&&['serve','studio'].includes(c.kind))
   .map(c=>({...checkedReaderConnection(c),pairingNamespace}));
  if(new Set(choices.map(c=>c.id)).size!==choices.length)throw fault('Bridge 连接目录存在重复身份');
  const unavailable=result.data.filter(c=>c&&typeof c.id==='string'&&typeof c.state==='string'&&
   (c.kind==='legacy-api'||(['serve','studio'].includes(c.kind)&&c.state!=='ready')))
   .map(({id,kind,state,localIssue,studioIssue})=>({id,kind,state,
    ...(id==='hermes-local'&&kind==='serve'&&validatedLocalIssue(localIssue)?{localIssue}:{}),
    ...(kind==='studio'&&validatedStudioIssue(studioIssue)?{studioIssue}:{})}));
  this.catalogs.set(workId,choices);
  return {choices:structuredClone(choices),unavailable};
 }
 async connections(workId:string){return (await this.connectionCatalog(workId)).choices;}
 private async chat(workId:string,id:string,allowArchived=false):Promise<ReaderAiChat>{await this.work(workId);const c=(await this.state(workId)).chats.find(c=>c.id===id);if(!c||c.lifecycle==='deleted-local'||!allowArchived&&c.lifecycle!=='active')throw fault('聊天不可用或已从 Reader 本地删除');return c;}
 private mutate<T>(workId:string,run:Parameters<ReaderAiStore['mutate']>[1]):Promise<T>{return this.options.store.mutate(workId,run).then(result=>{this.emit(workId);return result as T;});}
 // Model settings share the same verified project/chat/installation as message dispatch.
 async modelTarget(workId:string,id:string):Promise<SessionModelTarget>{
  const chat=await this.chat(workId,id),{connection,storedSessionId}=chat;
  if(chat.run||this.activities.get(id)?.busy)throw settingsFailure('session_busy');
  if(chat.bindingState!=='ready'||!storedSessionId||(connection.kind!=='studio'&&connection.kind!=='serve'))
    throw settingsFailure('model_settings_unsupported');
  const config=await this.pairing(chat);
  await this.formal(workId,chat);this.current(config);
  return {bridgeUrl:config.bridgeUrl,capabilityToken:config.capabilityToken!,documentRootId:workId,route:{kind:'v2',chatId:id},
   source:{connectionId:connection.id,kind:connection.kind,profile:connection.profile,installId:connection.installId,storedSessionId}};
 }
 async select(workId:string,id:string){await this.chat(workId,id);await this.mutate(workId,s=>{const c=s.chats.find(c=>c.id===id);if(c?.lifecycle!=='active')throw fault('聊天已归档或删除');s.activeChatId=id;});}
 async draft(workId:string,id:string,text:string){await this.chat(workId,id);if(text.length>12000)throw fault('提问不能超过 12000 字符');await this.mutate(workId,s=>{const c=s.chats.find(c=>c.id===id)!;if(c.lifecycle!=='active')throw fault('聊天已归档或删除');c.draft=text;});}
 async lifecycle(workId:string,id:string,next:'active'|'archived'|'deleted-local'){
  await this.chat(workId,id,true);if(this.activity(id).busy)throw fault('本轮仍在运行，请先停止并核对历史');
  this.bump(id);await this.mutate(workId,s=>{const c=s.chats.find(c=>c.id===id)!;if(c.lifecycle==='deleted-local'||!['active','archived','deleted-local'].includes(next))throw fault('聊天已删除或状态无效');c.lifecycle=next;if(next==='active')s.activeChatId=id;else if(s.activeChatId===id)s.activeChatId=s.chats.find(c=>c.lifecycle==='active')?.id??null;if(next==='deleted-local'&&!c.run)c.draft='';});
  if(next==='deleted-local'){this.bump(id);this.activities.delete(id);this.options.aiTasks?.forgetQuestion(workId,id);}
 }
 private checkView(workId:string,c:ReaderAiChat,v:ChatView){
  if(!v||v.chatId!==c.id||v.documentRootId!==workId||v.connectionId!==c.connection.id||v.kind!==c.connection.kind||v.profile!==c.connection.profile||v.installId!==c.connection.installId||!['pending','ready'].includes(v.state)||!(v.storedSessionId===null||typeof v.storedSessionId==='string'&&v.storedSessionId.length>0)||v.state==='ready'&&!v.storedSessionId||c.storedSessionId!==null&&v.storedSessionId!==c.storedSessionId||c.bindingState==='ready'&&v.state!=='ready')throw fault('Bridge Chat 身份或绑定状态不符；已停止发送');
 }

 private async formal(workId:string,c:ReaderAiChat){const link=await this.options.work.chatLink(c.id);if(!link||!same(link,readerChatLink(workId,c)))throw fault('项目对话的关联与 Reader 不符；已停止发送');return link;}
 private async synchronize(workId:string,c:ReaderAiChat,remote:ChatView,config:Config,extraCheck:()=>void=()=>{}):Promise<ReaderAiChat>{
  const check=()=>{this.current(config);extraCheck();};this.checkView(workId,c,remote);check();let link=await this.options.work.chatLink(c.id);check();
  if(!link){await this.options.work.linkChat({...readerChatLink(workId,c),storedSessionId:remote.storedSessionId,state:remote.state as 'pending'|'ready'},check);}
  else{const expected=readerChatLink(workId,c);
   for(const key of ['chatId','workId','documentRootId','connectionId','adapter','profile','installId'] as const)if(link[key]!==expected[key])throw fault('项目正式会话身份不符');
   if(link.storedSessionId!==null&&link.storedSessionId!==remote.storedSessionId)throw fault('权威历史容器发生变化');
   if(remote.state==='ready'&&remote.storedSessionId)await this.options.work.confirmChatSession(link,remote.storedSessionId,check);
   else if(link.state!=='pending'||link.storedSessionId!==remote.storedSessionId)throw fault('远端会话状态与正式绑定不符');
  }
  check();await this.mutate(workId,s=>{check();const latest=s.chats.find(x=>x.id===c.id);if(!latest||latest.lifecycle==='deleted-local'||latest.pairingNamespace!==c.pairingNamespace||latest.origin!==c.origin||!same(latest.connection,c.connection)||latest.storedSessionId!==null&&latest.storedSessionId!==remote.storedSessionId)throw fault('本地会话绑定已变化');latest.storedSessionId=remote.storedSessionId;latest.bindingState=remote.state as 'pending'|'ready';});check();
  const updated=await this.chat(workId,c.id,true);await this.formal(workId,updated);return updated;
 }
 preferredConnection(choices:ReaderAiConnectionChoice[]){return this.options.preferredConnection?.(choices);}
 get botRooms(){return this.options.botRooms;}
 /** The Desktop directory is opt-in. Never fetch transcripts while enumerating titles. */
 async existingSessions(workId:string,choice:ReaderAiConnectionChoice){
  await this.work(workId);
  const config=this.configuration(),pairing=await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken!);
  if(pairing!==choice.pairingNamespace)throw fault('连接已变化，请刷新后重新选择。');
  checkedReaderConnection(choice);
  const result=await this.request(workId,config,b=>{
   if(!b.listCandidates)throw fault('当前连接不支持读取已有会话。');
   return b.listCandidates(choice.id);
  });
  const rows=sessionSummaries(result?.data);
  return {rows,partial:result.readWarning==='studio_sessions_unresolved'};
 }
 async directorySessions(workId:string,choice:ReaderAiConnectionChoice){
  const config=this.configuration();
  const [result,state,linked]=await Promise.all([this.existingSessions(workId,choice),this.state(workId),
   linkedSessionIds(()=>this.options.work.listAllChatsReadOnly(),workId,workId,choice,config.bridgeUrl)]);
  this.current(config);
  const local=new Map(state.chats.filter(c=>c.connection.id===choice.id&&c.connection.kind===choice.kind&&
   c.pairingNamespace===choice.pairingNamespace&&c.connection.installId===choice.installId&&c.connection.profile===choice.profile)
   .map(c=>[c.storedSessionId,c.lifecycle]));
  return {linksUnavailable:!linked,partial:result.partial,rows:result.rows.map(row=>({
   ...row,linked:local.has(row.id)?local.get(row.id)!=='deleted-local':!!linked?.has(row.id),archived:local.get(row.id)==='archived'
  }))};
 }
 /** Only an explicit choice can attach an existing session. Reconcile a lost receipt by
  * looking up the exact remote binding, never by creating a new conversation. */
 async bindExisting(workId:string,choice:ReaderAiConnectionChoice,sessionId:string,current:()=>boolean):Promise<ReaderAiChat>{
  const config=this.configuration();
  const check=()=>{this.current(config);if(!current())throw fault('阅读页或所选连接已变化，请重新选择会话。');};
  check();
  const fresh=(await this.connections(workId)).find(c=>c.id===choice.id);check();
  if(!fresh||!same(choice,fresh))throw fault('连接或配对已变化，请刷新后重新选择。');
  const connection=checkedReaderConnection(fresh);
  const [directory,local,links,pending]=await Promise.all([
   this.existingSessions(workId,choice),this.state(workId),this.options.work.listAllChatsReadOnly(),this.options.pending.listPending(),
  ]);
  check();
  const candidate=directory.rows.find(row=>row.id===sessionId);
  if(!candidate)throw fault('此会话已不在当前连接中，请刷新列表。');
  const matches=(c:ReaderAiChat)=>c.connection.id===choice.id&&c.storedSessionId===sessionId;
  const previous=local.chats.find(matches);
  if(previous&&(previous.pairingNamespace!==choice.pairingNamespace||previous.origin!==(config.pairingOrigin??config.bridgeUrl)||!same(previous.connection,connection)))
   throw fault('此会话的原连接已变化，请核对原配对。');
  if(previous?.lifecycle==='deleted-local')throw fault('此会话已从阅读页移除，可在项目的「会话」中查看。');
  if(!previous&&local.chats.length>=200)throw fault('阅读会话数量已达上限，请在项目查看此会话。');
  const linked=links.filter(link=>link.connectionId===choice.id&&link.adapter===choice.kind&&link.profile===choice.profile&&
   link.installId===choice.installId&&link.storedSessionId===sessionId);
  if(linked.length>1||linked.some(link=>link.workId!==workId||link.documentRootId!==workId))
   throw fault('此会话已关联其他项目或文档，请从原关联处打开。');
  const prior=linked[0];
  if(pending.some(item=>item.kind==='chat'&&item.workId===workId&&item.state==='unknown'&&
   (item.id==='chat:'+prior?.chatId||['connectionId='+choice.id,'documentRootId='+workId,'storedSessionId='+sessionId].every(key=>item.details.split(/\s+/).includes(key)))))
   throw fault('已有一笔关联待核对，请先在项目确认原会话。');
  const existing=await this.request(workId,config,b=>{
   if(!b.listChats)throw fault('当前连接不支持核对已有会话。');
   return b.listChats(connection.id);
  });
  check();
  const remote=existing.data.filter(row=>row.storedSessionId===sessionId&&row.connectionId===choice.id);
  if(remote.length>1||prior&&prior.chatId!==remote[0]?.chatId||previous&&previous.id!==remote[0]?.chatId)
   throw fault('本地与 Hermes 的会话关联不一致，请核对原绑定。');
  const id=remote[0]?.chatId??crypto.randomUUID();
  const chat:ReaderAiChat=previous??{id,connection,origin:config.pairingOrigin??config.bridgeUrl,pairingNamespace:choice.pairingNamespace,
   storedSessionId:sessionId,bindingState:'ready',lifecycle:'active',title:prior?.title??candidate.title,lastScope:null,draft:'',run:null};
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)||!chat.title||chat.title.length>512||/[\0\r\n]/.test(chat.title)||
     chat.bindingState!=='ready'||prior&&!same(prior,readerChatLink(workId,chat))||
     !previous&&local.chats.some(c=>c.id===id))throw fault('此会话需要从项目的原关联打开。');
  const bound=remote[0]??(await this.request(workId,config,b=>{
   if(!b.bindChat)throw fault('当前连接不支持关联已有会话。');
   return b.bindChat(id,connection.id,sessionId,candidate.title);
  })).chat;
  check();this.checkView(workId,chat,bound);
  if(!prior)await this.options.work.linkChat(readerChatLink(workId,chat),check);
  await this.formal(workId,chat);check();
  return this.mutate<ReaderAiChat>(workId,state=>{
   check();
   const row=state.chats.find(c=>c.id===id||matches(c));
   if(row){
    if(!same(row,previous))throw fault('此会话已变化，请重新打开。');
   }else{
    if(previous)throw fault('此会话已移除。');
    state.chats.push(chat);
   }
   if(chat.lifecycle==='active')state.activeChatId=id;
   return chat;
  });
 }
 async create(workId:string,connectionId:string,selection?:ReaderAiConnectionChoice):Promise<ReaderAiChat>{
  await this.work(workId);const config=this.configuration(),pairingNamespace=await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken!);this.current(config);
  const chosen=selection??this.catalogs.get(workId)?.find(c=>c.id===connectionId);if(chosen&&(chosen.id!==connectionId||chosen.pairingNamespace!==pairingNamespace))throw fault('连接目录的配对已变化，请刷新连接后重新选择');
  const fresh=(await this.connections(workId)).find(c=>c.id===connectionId);this.current(config);
  if(!fresh)throw fault('所选 Hermes 连接暂不可用，请查看连接状态。');
  if(chosen&&!same(chosen,fresh))throw fault('所选连接身份已变化，请刷新连接后重新选择');
  const connection=checkedReaderConnection(fresh);
  const c:ReaderAiChat={id:crypto.randomUUID(),title:'Reader 阅读问答',origin:config.pairingOrigin??config.bridgeUrl,pairingNamespace,connection,storedSessionId:null,bindingState:'creating',lifecycle:'active',draft:'',lastScope:null,run:null};
  await this.mutate(workId,s=>{this.current(config);if(s.chats.some(c=>c.bindingState==='creating'&&c.lifecycle!=='deleted-local'))throw fault('已有新建会话待核对，请恢复原请求');s.chats.push(c);s.activeChatId=c.id;});
  try{const {chat}=await this.request(workId,config,b=>b.createChat(c.id,connection.id,c.title));return await this.synchronize(workId,c,chat,config);}
  catch{
   const text='还不能确认对话是否已创建。请点「恢复原对话」，无需再次新建。';
   this.activity(c.id).notice=text;this.emit(workId);throw fault(text);
  }
 }
 private snapshotIdentity(workId:string,c:ReaderAiChat,s:HermesHistorySnapshot){
  const identity={chatId:c.id,documentRootId:workId,connectionId:c.connection.id,kind:c.connection.kind,profile:c.connection.profile,storedSessionId:c.storedSessionId,installId:c.connection.installId};
  if(s.schemaVersion!==1||s.complete!==true||s.completeness!=='display-history'||s.consistency!=='two-complete-reads-match'||!same(s.source,identity))throw fault('权威历史身份或完整性不可核验');
 }
 async history(workId:string,id:string):Promise<HermesHistorySnapshotMessage[]>{
  const generation=this.bump(id),check=()=>this.publication(id,generation);
  const c=await this.chat(workId,id,true),config=await this.pairing(c);await this.formal(workId,c);check();
  if(c.run&&!this.activities.get(id)?.busy)this.options.aiTasks?.question(workId,id,c.run,'pending');
  const {chat}=await this.request(workId,config,b=>b.chatForChat(id));check();this.checkView(workId,c,chat);
  if(c.bindingState==='pending'&&chat.state==='pending')return [];
  const ready=await this.synchronize(workId,c,chat,config,check),snapshot=await this.request(workId,config,b=>b.historySnapshotForChat(id));check();this.snapshotIdentity(workId,ready,snapshot);
  const latest=await this.chat(workId,id,true);this.current(config);check();if(!same(latest.connection,ready.connection)||latest.storedSessionId!==ready.storedSessionId)throw fault('历史发布前会话已变化');
  const {answerSources,materialUserRows}=await this.options.store.answerSources.confirmed(workId,id,ready.storedSessionId!,snapshot.messages);
  const pending=latest.run,user=pending?.acceptedUserId && snapshot.messages.find(m=>m.role==='user' && m.id===pending.acceptedUserId);
  if(pending && user && await identifyReaderQuestion(pending,user.content)==='material')materialUserRows.add(user.id);
  const history=await displayHistory(snapshot.messages,materialUserRows,ready.connection.kind==='serve');
  this.current(config);check();
  const activity=this.activity(id);
  activity.history=history;activity.answerSources=answerSources;
  this.emit(workId);return snapshot.messages;
 }
 async answerForNotes(workId:string,id:string,sourceId:string,messageId:string){
  const c=await this.chat(workId,id,true);
  if(!c.storedSessionId || c.run || this.activity(id).busy)throw fault('本轮回答仍待核对，请先核对历史。');
  await this.options.context.revalidate(workId,sourceId);
  const rows=await this.history(workId,id),latest=await this.chat(workId,id,true);
  const row=rows.find(m=>m.id===messageId && m.role==='assistant');
  if(latest.storedSessionId!==c.storedSessionId || latest.run || this.activity(id).busy || !row || !row.content.trim() ||
   this.activity(id).answerSources[messageId]!==sourceId)throw fault('这条回答的来源与本篇原文无法核对。');
  return {workId,chatId:id,sessionId:c.storedSessionId,messageId,content:row.content};
 }
 async verifyQuestionTask(workId:string,id:string,attemptId:string){
  const c=await this.chat(workId,id,true);
  if(c.run&&c.run.attemptId!==attemptId)throw fault(aiTaskChanged('本次提问'));
  await this.pairing(c);
  await this.formal(workId,c);
  return c.lifecycle;
 }
 async recover(workId:string,id:string):Promise<void>{if(this.activity(id).busy)throw fault('本次请求仍在运行，请稍后核对');return this.reconcile(workId,id);}
 private async reconcile(workId:string,id:string):Promise<void>{
  let c=await this.chat(workId,id,true);const config=await this.pairing(c),a=this.activity(id);
  let remote:ChatView;
  try{remote=(await this.request(workId,config,b=>b.chatForChat(id))).chat;}
  catch(e){if(c.bindingState==='creating'&&e instanceof BridgeError&&e.status===404){remote=(await this.request(workId,config,b=>b.createChat(id,c.connection.id,c.title))).chat;}else throw e;}
  c=await this.synchronize(workId,c,remote,config);
  if(c.bindingState==='pending'){
   if(c.run&&!a.busy)this.options.aiTasks?.question(workId,id,c.run,'pending');
   a.notice=c.run?'尚未确认上次提问是否送达。草稿已保留，不会自动重发。':'对话已就绪，可以提问。';this.emit(workId);return;}
  const messages=await this.history(workId,id),published=a.history,status=await this.request(workId,config,b=>b.statusForChat(id));
  if(!status||status.chatId!==id||status.state!=='ready'||!(status.lastRunState===null||typeof status.lastRunState==='string')||Object.hasOwn(status,'run')&&(!status.run||typeof status.run!=='object'||!['intent','streaming','queued','unknown'].includes(status.run.state)||typeof status.run.isOwner!=='boolean'))throw fault('远端运行状态不可核验');
  if(c.run){
   const index=c.run.beforeId===null?-1:messages.findIndex(m=>m.id===c.run!.beforeId);
   const later=index>=0||c.run.beforeId===null?messages.slice(index+1):[],users=later.filter(m=>m.role==='user');
   const after=users.length===1?later.slice(later.indexOf(users[0])+1):[];
   const receipt=c.run.acceptedUserId!==null&&users[0]?.id===c.run.acceptedUserId;
   const replies=after.filter(m=>m.role==='assistant' && m.content.trim());
   const matched=users.length===1?await identifyReaderQuestion(c.run,users[0].content):null;
   const terminal=c.run.terminalReplyDigest;
   const final=replies.length===1 ? replies[0] : undefined;
   const matchesTerminal=!!terminal && !!final && await adoptionDigest(final.content)===terminal;
   const ownedUser=c.run.acceptedUserId===null ? matchesTerminal : receipt;
   const owns=!!matched && ownedUser && (!terminal || matchesTerminal);
   // Older paired Studio Bridges expose no lastRunState. A previously observed terminal
   // receipt can stand in only when that exact reply is in this same, currently idle history.
   const complete=status.lastRunState==='complete' || (c.connection.kind==='studio' && status.lastRunState===null && matchesTerminal);
   if(!Object.hasOwn(status,'run') && owns && ((complete && replies.length>0) || receipt && ['interrupted','failed'].includes(status.lastRunState??''))){
    let proof:ReaderAnswerSource|undefined;
    if(complete && final && matched==='material' && c.run.scope.documentId){
     proof={turnId:c.run.attemptId,documentId:c.run.scope.documentId,userId:users[0].id,userDigest:await adoptionDigest(users[0].content),
      messageId:final.id,answerDigest:await adoptionDigest(final.content)};
    }
    // A receipt for the question alone is not a successful answer. Keep
    // the original text for editing after a confirmed stop or failure.
    await this.clearRun(workId,c,c.run,complete,proof);
    this.options.aiTasks?.question(workId,id,c.run,complete?'done':'error');
    if(proof&&published&&a.history===published){
     // A terminal reply may be the first proof when the initial receipt was lost.
     const next=published.materialUserRows.has(proof.userId)?published:
      await displayHistory(messages,new Set(published.materialUserRows).add(proof.userId),c.connection.kind==='serve');
     if(a.history===published){a.history=next;a.answerSources[proof.messageId]=proof.documentId;}
    }
    a.partial='';
    a.notice=complete?'已收到回复。':(status.lastRunState==='interrupted'?'上次回答已中断。':'上次回答失败。')+'草稿已保留，可继续编辑，不会自动重发。';
   }else a.notice='还没有确认上次回复。草稿已保留，不会自动重发。';
  }else a.notice='已更新消息。';this.emit(workId);
 }
 private async clearRun(workId:string,c:ReaderAiChat,run:ReaderAiRun,consumeDraft=true,proof?:ReaderAnswerSource){
  const expected=readerPendingRun(workId,c.id,run),pending=(await this.options.pending.listPending()).find(p=>p.id===expected.id);
  if(pending&&!same(pending,expected))throw fault('未决记录已变化，不能清除其他请求');
  if(proof){
   await this.options.store.mutate(workId,async state=>{
    const latest=state.chats.find(chat=>chat.id===c.id);
    if(latest?.run?.attemptId!==run.attemptId || !latest.storedSessionId || latest.storedSessionId!==c.storedSessionId)throw fault('回答所属的会话已变化。');
    await this.options.store.answerSources.record(workId,c.id,latest.storedSessionId,proof);
   });
  }
  if(pending&&await this.options.pending.clearPending(expected.id,expected)===false)throw fault('未决记录已变化，请重新核对');
  await this.mutate(workId,s=>{const latest=s.chats.find(x=>x.id===c.id)!;if(!latest.run||latest.run.attemptId!==run.attemptId)throw fault('本轮请求身份已变化');latest.run=null;if(consumeDraft&&latest.draft.trim()===run.question)latest.draft='';});
 }
 async send(workId:string,id:string,sourceId:string,scope:ReaderQuestionScope,beforeCapture?:()=>Promise<void>,isCurrent:()=>boolean=()=>true):Promise<void>{
  const a=this.activity(id);if(a.busy)throw fault('本次请求仍在运行');a.busy=true;a.notice='正在核对原文与会话…';a.partial='';this.emit(workId);
  this.bump(id);
  let c:ReaderAiChat|undefined,run:ReaderAiRun|undefined,submitted=false,config:Config|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  try{
   c=await this.chat(workId,id);if(c.run||c.bindingState==='creating')throw fault('上一请求未决，请先核对历史');const question=c.draft.trim();if(!question)throw fault('请先输入问题');
   config=await this.pairing(c);await this.formal(workId,c);
   if((await this.options.pending.listPending()).some(p=>p.id==='chat-run:'+id))throw fault('项目中有未决发送，请先核对');
   await beforeCapture?.();if(!isCurrent())throw fault('资料已切换，未提交；草稿保留');
   const context=await this.options.context.capture(workId,sourceId,scope,question);this.current(config);if(!isCurrent())throw fault('资料已切换，未提交；草稿保留');
   const {chat}=await this.request(workId,config,b=>b.chatForChat(id));this.checkView(workId,c,chat);
   if(chat.state!==c.bindingState||chat.storedSessionId!==c.storedSessionId)throw fault('会话已变化，请先核对历史');
   const messages=c.bindingState==='ready'?await this.history(workId,id):[];
   const attemptId=crypto.randomUUID(),wire=prepareReaderQuestion(question,context,attemptId);
   run={attemptId,question,scope:publicScope(context),beforeId:messages.at(-1)?.id??null,acceptedUserId:null,state:'unknown',intentAt:new Date().toISOString()};
   this.current(config);await this.formal(workId,c);if(!isCurrent())throw fault('资料已切换，未提交；草稿保留');
   const frozen=c;
   await this.mutate(workId,s=>{const latest=s.chats.find(x=>x.id===id)!;if(latest.lifecycle!=='active'||latest.run||latest.draft.trim()!==question||latest.storedSessionId!==frozen.storedSessionId)throw fault('草稿或会话发生变化，未提交');latest.run=run!;latest.lastScope=run!.scope.kind==='selection'?null:run!.scope;});
   await this.options.pending.setPending(readerPendingRun(workId,id,run),{ifAbsent:true});
   await this.formal(workId,c);await this.options.context.revalidate(workId,sourceId,context);
   this.current(config);if(!isCurrent())throw fault('资料已切换，未提交；草稿保留');
   const controller=new AbortController();a.controller=controller;a.config=config;timer=setTimeout(()=>controller.abort(),180000);
   const client=(this.options.client??createBridgeClient)({...config,signal:controller.signal},workId);submitted=true;this.options.aiTasks?.question(workId,id,run,'running');a.notice='已提交，等待 Hermes 回复…';this.emit(workId);
   let receipt:Promise<unknown>=Promise.resolve(),receiptError:unknown;
   const result=await client.streamChatForChat(id,wire.input,{systemMessage:wire.instructions},event=>{
    if(a.controller!==controller||controller.signal.aborted)return;
    try{this.current(config!);}catch{controller.abort();return;}
    if(event.event==='run.started'&&event.runId&&!a.runId){a.runId=event.runId;a.canStop=true;}
    const rowId=(event.raw as {userRowId?:unknown}|undefined)?.userRowId;
    if(event.event==='run.started'&&event.runId&&typeof rowId==='number'&&Number.isSafeInteger(rowId)&&rowId>0){receipt=receipt.then(()=>this.mutate(workId,s=>{const r=s.chats.find(x=>x.id===id)?.run;if(r?.attemptId!==run!.attemptId)throw fault('本轮接收回执身份已变化');r.acceptedUserId=String(rowId);})).catch(e=>{receiptError=e;});}
    if(event.delta)a.partial+=event.delta;
    this.emit(workId,event.delta&&event.event!=='run.started'?id:undefined);
   },controller.signal);
   await receipt;if(receiptError)throw receiptError;this.current(config);a.partial=result.text||a.partial;
   const outcome=result.state;
   const terminalReply=outcome==='complete' && a.runId && a.partial.trim()?await adoptionDigest(a.partial):undefined;
   if(outcome!=='complete' || terminalReply)await this.mutate(workId,s=>{
    const r=s.chats.find(x=>x.id===id)?.run;
    if(!r || r.attemptId!==run!.attemptId)throw fault('运行回执所属的提问已变化。');
    if(outcome!=='complete')r.state=outcome;
    if(terminalReply)r.terminalReplyDigest=terminalReply;
   });
   a.notice=outcome==='complete'?'正在检查回复是否已保存…':'上次回复未确认，不会自动重发。';
   await this.reconcile(workId,id);
  }catch(e){
   if(submitted&&run&&e instanceof BridgeRunRejectedError)this.options.aiTasks?.question(workId,id,run,'error');
   if(c&&run&&(!submitted||e instanceof BridgeRunRejectedError)){
    // A known admission refusal or cancellation before POST cannot have run upstream.
    // Keep the exact draft; clear only this attempt's own durable blocker.
    try{const current=(await this.state(workId)).chats.find(x=>x.id===id);if(current?.run?.attemptId===run.attemptId)await this.clearRun(workId,current,run,false);}catch{a.notice='未决记录暂不能清除，请核对原请求。';}
   }
   a.notice=submitted&&!(e instanceof BridgeRunRejectedError)?'上次回复未确认。草稿已保留，不会自动重发。':e instanceof BridgeRunRejectedError?'Hermes 未接受上次提问。草稿已保留，请稍后再试。':e instanceof Error?e.message:'提问未发出，草稿已保留。';throw e;
  }finally{
   if(submitted&&run)this.options.aiTasks?.question(workId,id,run,'waiting');
   clearTimeout(timer);a.busy=false;a.canStop=false;a.controller=undefined;a.runId=undefined;a.config=undefined;this.emit(workId);}
 }
 async stop(workId:string,id:string){
  const a=this.activities.get(id);
  if(!a?.busy||!a.runId||!a.config||!a.controller)throw fault('本次提问已结束或还不能停止，请检查回复。');
  // The next attempt may reuse the chat and even the remote run ID.
  const {runId,config,controller}=a;
  const current=()=>!this.disposed&&a.controller===controller&&a.runId===runId;
  await this.chat(workId,id);
  if(!current()||!a.canStop)return;
  a.canStop=false;this.emit(workId);
  try{
   const response=await this.request(workId,config,b=>b.stopChat(id,runId));
   if(!current())return;
   a.notice=response.state==='interrupted'?'Hermes 已确认停止，正在检查回复。':'还不能确认是否已停止，请稍后检查回复。';
   this.emit(workId);
  }catch(error){
   if(!current())return;
   a.canStop=true;this.emit(workId);throw error;
  }
 }
 dispose(){this.disposed=true;for(const a of this.activities.values())a.controller?.abort();this.activities.clear();this.catalogs.clear();this.publications.clear();this.listeners.clear();}
}
