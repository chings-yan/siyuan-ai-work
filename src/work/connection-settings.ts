import {BridgeError,checkedBridgeUrl as localUrl,DEFAULT_BRIDGE_URL,isValidByteStringHeaderValue,isValidDocumentRootId,validatedStudioReadWarning,validatedStudioIssue,validatedLocalIssue,type LocalHermesIssue,type ConnectionView,type BridgeConfig} from '../bridge.ts';
import {EkkoBridgeClient,type EkkoConnection} from '../ekko/bridge.ts';
import {parseCompanionMetadata,type InspectionEvidence,type InspectionCode,type ReadEvidence,type SaveOutcome} from './connection-report.ts';

async function readJson(url:string,headers:Record<string,string>,fetcher:typeof fetch,read:ReadEvidence,timeout=10000,isCurrent:()=>boolean=()=>true):Promise<{response:Response;data:any}>{
 checkInspectionCurrent(isCurrent);
 const controller=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 // Bound both headers and body, including fetch implementations that ignore abort.
 const deadline=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('读取超时'));},timeout);});
 try{const result=await Promise.race([deadline,(async()=>{
  const response=await fetcher(url,{method:'GET',headers,signal:controller.signal,redirect:'error',credentials:'omit',cache:'no-store'});
  checkInspectionCurrent(isCurrent);
  read.httpStatus=Number.isInteger(response.status)&&response.status>=100&&response.status<=599?response.status:null;
  // A malformed body must not hide an actual 401/403 or fabricate a service status.
  const data=await response.json().catch(()=>undefined);checkInspectionCurrent(isCurrent);return {response,data};
 })()]);checkInspectionCurrent(isCurrent);return result;}finally{clearTimeout(timer);}
}
export type BridgeSettingsInput={url:string;token:string;detect:boolean;connectionId?:string;bridgeOnly?:boolean;useLocal?:boolean;component?:'bundled'|'original'};
function checkInspectionCurrent(isCurrent:()=>boolean):void{if(!isCurrent())throw Object.assign(Error('文档、连接偏好或操作状态已变化，请重新检测'),{saveOutcome:'stale'});}
export type BridgeInspection={url:string;message:string;hermesReady:boolean;bridgeAuthenticated:boolean;connections?:ConnectionView[];selectedConnectionId?:string;requiresSelection?:boolean;offeredLocal?:boolean;evidence?:InspectionEvidence;saveOutcome?:SaveOutcome};
const INSPECTION_ERRORS={invalid_address:'Bridge 地址无效，请填写本机 Bridge 地址',health_unreachable:'本机 Bridge 未响应，请启动 Bridge 后再检测',health_invalid:'这个地址未通过思源连接组件检查'};
export class BridgeInspectionError extends Error{
 constructor(readonly evidence:InspectionEvidence){super(INSPECTION_ERRORS[evidence.code as keyof typeof INSPECTION_ERRORS]??'本机 Bridge 检测未完成，请核对后重试');this.name='BridgeInspectionError';}
}
export const validConnectionId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,160}$/.test(value);
export function localHermes(view:Pick<ConnectionView,'kind'> & {id?:string}):boolean{
 return view.kind==='serve'&&view.id==='hermes-local';
}
export const oldBridgeGuidance=[
 '本机连接组件版本较旧，未找到 Hermes Agent 的命令行入口',
 '请保存工作，从系统托盘完全退出思源，再重新打开，插件会自动连接。若单独运行过 Bridge，请同步更新。'
] as const;
// Compare only known discovery changes. Unknown or prerelease versions are
// not enough evidence to ask the user to restart a working desktop.
function launcherGeneration(version:string|null|undefined):number|undefined {
 if(typeof version!=='string'||version.length>64||!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))return;
 const [major,minor,patch]=version.split('.').map(Number);
 if(major>0||minor>4||minor===4&&patch>=59)return 2;
 return minor===4&&patch>=52?1:0;
}
// Only compare stable release numbers from an authenticated inspection.
export function olderComponent(version:string|null|undefined,current:string):boolean{
 if(!version||launcherGeneration(version)===undefined||launcherGeneration(current)===undefined)return false;
 const running=version.split('.').map(Number),bundled=current.split('.').map(Number);
 const i=running.findIndex((part,i)=>part!==bundled[i]);
 return i>=0&&running[i]<bundled[i];
}
export function outdatedLocalBridge(views:ConnectionView[],bridgeVersion:string|null|undefined,pluginVersion:string,recoveryIssue?:LocalHermesIssue):boolean {
 const bridge=launcherGeneration(bridgeVersion),plugin=launcherGeneration(pluginVersion);
 if(bridge===undefined||plugin===undefined||bridge>=plugin)return false;
 // A private recovery report retains the safe local issue, never the service list.
 if(!views.length)return recoveryIssue==='launcher_missing';
 return views.some(v=>localHermes(v)&&v.state==='offline'&&v.localIssue==='launcher_missing');
}
export function unconfiguredDefaultServe(view:ConnectionView|undefined):boolean {
 return view?.id==='serve-local'&&view.kind==='serve'&&view.profile==='default'&&view.state==='auth_missing'&&view.installId===null;
}
/** Only new chats can use this automatic route. A pinned conversation always resolves by its own binding. */
export function automaticHermes(views:ConnectionView[],savedId?:string):ConnectionView|undefined{
 const saved=views.find(view=>view.id===savedId);
 // Older installs stored the untouched default Serve even without a token.
 // It is not a verified identity. Never switch a denied or custom account.
 if(savedId&&!unconfiguredDefaultServe(saved)&&(!saved||saved.kind!=='studio'||!['offline','auth_missing'].includes(saved.state)))return;
 return views.find(view=>localHermes(view)&&view.state==='ready'&&view.profile==='default'&&Boolean(view.installId?.trim()));
}
export function connectionLabel(view:Pick<ConnectionView,'kind'> & {id?:string}):string{return localHermes(view)?'本机 Hermes':view.kind==='serve'?'Hermes 服务':view.kind==='studio'?'Hermes Studio 服务':'旧会话服务';}
export const STUDIO_PARTIAL_READ_NOTICE='部分会话归属尚未核验，无法关联；已核验归属的会话可继续使用。';
const localGuidance:Record<LocalHermesIssue,readonly [string,string]>={
 package_alias_missing:['已找到 Hermes Agent，命令行入口不可用','请在 Windows 设置的「应用执行别名」中打开 Hermes Agent 的 hermes.exe，然后回到思源。'],
 package_query_failed:['无法读取 Windows 的应用安装信息','请稍后再试，或在 Windows 设置的「应用执行别名」中检查 Hermes Agent 的 hermes.exe 是否启用。'],
 launcher_missing:['未找到 Hermes Agent 的命令行入口','请确认当前 Windows 账号已安装完整版 Hermes Agent，并在「应用执行别名」中启用 hermes.exe。打开 Hermes 后回到思源，插件会自动连接。'],
 launcher_failed:['Hermes 客户端未能启动','请确认能正常打开本机 Hermes，并检查系统是否阻止了它的运行。'],
 gateway_elevated:['Hermes 正在以管理员权限运行','请用普通权限打开 Hermes，和思源保持一致。'],
 gateway_other_session:['Hermes 在另一个系统会话中运行','请在打开思源的同一登录会话中打开 Hermes。'],
 authorization:['Hermes 未允许本机访问','请在同一系统账号下打开 Hermes，完成访问授权。'],
 profile_mismatch:['Hermes 账号配置不匹配','请确认当前 Hermes 已启用默认配置。原对话保持不变。'],
 protocol:['无法确认 Hermes 的版本或身份','请确认桌面端与本机客户端来自同一版本的 Hermes Agent。'],
 timeout:['Hermes 响应超时','插件会在你返回思源时再试。'],
 gateway_read:['暂时无法读取 Hermes 会话','本机客户端已响应，正在等待会话服务恢复。'],
 gateway_offline:['等待 Hermes 启动','打开 Hermes 后回到思源，插件会自动连接。'],
};
export function localProblem(view:Pick<ConnectionView,'state'|'localIssue'>):LocalHermesIssue{
 return validatedLocalIssue(view.localIssue)??(view.state==='auth_failed'?'authorization':view.state==='incompatible'?'protocol':'gateway_offline');
}
export function localHelp(reason:unknown):readonly [string,string]{
 return localGuidance[validatedLocalIssue(reason)??'gateway_offline'];
}
export function connectionAdvice(view:Pick<ConnectionView,'state'|'kind'|'readWarning'|'studioIssue'|'localIssue'> & {id?:string}):string{
 if(localHermes(view)&&view.state!=='ready')return localHelp(localProblem(view)).join('。');
 if(view.kind==='studio'&&view.state==='offline'){
  switch(view.studioIssue){
   case 'timeout':return '读取 Studio 会话超时，稍后会自动重试';
   case 'connection_refused':return 'Studio 连接被拒绝，请检查原来的 Ekko Studio 是否正在运行';
   case 'http_error':return 'Studio 已响应，暂时无法读取会话';
   default:return 'Studio 未连接，请确认原来的 Ekko Studio 正在运行';
  }
 }
 switch(view.state){
  case 'ready':return view.kind==='studio'&&validatedStudioReadWarning(view.readWarning)?`已通过认证与会话读取核验；${STUDIO_PARTIAL_READ_NOTICE}`:view.kind==='legacy-api'?'只可关联旧会话':'已通过认证与会话读取核验';
  case 'auth_missing':return '缺少服务授权凭证，请配置后重试';
  case 'auth_failed':return '原服务拒绝了授权，请核对原服务的授权设置';
  case 'incompatible':return '缺少必要读取协议能力，请核对服务配置';
  case 'install_mismatch':case 'install_changed':return '安装身份不符，请核对原服务';
  case 'configured':case 'connected':return view.kind==='legacy-api'?'旧配套服务已配置，尚未核验读取能力；仅可关联旧会话':'旧配套服务已配置，尚未核验读取能力';
  default:return '服务未连接，可能未运行或不可达，请启动后重试';
 }
}
/** The same validation protects explicit inspection and passive refresh. Upstream names never enter UI. */
export function validatedConnections(value:unknown):ConnectionView[]{
 if(!Array.isArray(value)||!value.every((v:any)=>v&&validConnectionId(v.id)&&['serve','studio','legacy-api'].includes(v.kind)&&typeof v.displayName==='string'&&typeof v.profile==='string'&&v.profile.trim()&&v.profile.length<=160&&['ready','offline','auth_missing','auth_failed','incompatible','install_mismatch','install_changed','connected','configured'].includes(v.state)&&(v.installId===null||typeof v.installId==='string'&&v.installId.trim()&&v.installId.length<=256)&&!(v.kind==='serve'&&v.state==='ready'&&!v.installId))||new Set(value.map(v=>v.id)).size!==value.length)throw Error('Bridge 连接响应无效，请核对服务配置');
 return value.map(v=>({id:v.id,kind:v.kind,profile:v.profile,installId:v.installId,state:v.state,displayName:connectionLabel(v),
  ...(localHermes(v)&&v.state!=='ready'&&validatedLocalIssue(v.localIssue)?{localIssue:validatedLocalIssue(v.localIssue)}:{}),
  ...(v.kind==='studio'&&v.state==='offline'&&validatedStudioIssue(v.studioIssue)?{studioIssue:validatedStudioIssue(v.studioIssue)}:{}),...(v.kind==='studio'&&v.state==='ready'&&validatedStudioReadWarning(v.readWarning)?{readWarning:validatedStudioReadWarning(v.readWarning)}:{})}));
}
/** Authenticated session reading is evidence of reading, not generation or stop support. */
export async function inspectLocalBridge(config:BridgeConfig & {selectedConnectionId?:string},fetcher:typeof fetch=fetch,isCurrent:()=>boolean=()=>true):Promise<BridgeInspection>{
 return inspectBridgeAttempt(config,fetcher,1,isCurrent);
}
async function inspectBridgeAttempt(config:BridgeConfig & {selectedConnectionId?:string},fetcher:typeof fetch,attempt:1|2,isCurrent:()=>boolean):Promise<BridgeInspection>{
 checkInspectionCurrent(isCurrent);
 const reads:ReadEvidence[]=[];let companion:InspectionEvidence['companion']=null;
 const evidence=(code:InspectionCode):InspectionEvidence=>({checkedAt:new Date().toISOString(),code,reads:reads.map(read=>({...read})),companion});
 let url:string;try{url=localUrl(config.bridgeUrl);}catch{throw new BridgeInspectionError(evidence('invalid_address'));}
 const healthRead:ReadEvidence={attempt,step:'health',httpStatus:null};reads.push(healthRead);let health;
 try{health=await readJson(url+'/health',{},fetcher,healthRead,5000,isCurrent);checkInspectionCurrent(isCurrent);}catch{checkInspectionCurrent(isCurrent);throw new BridgeInspectionError(evidence('health_unreachable'));}
 if(!health.response.ok||health.data?.ok!==true||health.data?.service!=='siyuan-ai-collab-bridge')throw new BridgeInspectionError(evidence('health_invalid'));
 const result=(code:InspectionCode,message:string,hermesReady=false,bridgeAuthenticated=false):BridgeInspection=>({url,message,hermesReady,bridgeAuthenticated,requiresSelection:false,evidence:evidence(code),saveOutcome:'not-requested'});
 if(!config.capabilityToken||!isValidByteStringHeaderValue(config.capabilityToken))return result('pairing_required','已找到本机 Bridge；请运行配套 setup / pair 脚本，从本机凭证文件复制配对凭证后核对。AI 可稍后连接');
 const headers:Record<string,string>={'X-Siyuan-Collab-Token':config.capabilityToken};
 const authRead:ReadEvidence={attempt,step:'connections',httpStatus:null};reads.push(authRead);
 try{
  const auth=await readJson(url+'/connections',headers,fetcher,authRead,10000,isCurrent);checkInspectionCurrent(isCurrent);
  if(auth.response.status===403&&auth.data?.error?.code==='origin_denied')return result('origin_denied','Bridge 未允许当前思源窗口访问。');
  if(auth.response.status===401||auth.response.status===403)return result('pairing_rejected','本机 Bridge 已启动；配对凭证未通过，请核对后重新输入');
  if(!auth.response.ok)return result('connections_http_error','Bridge 认证核对失败，尚未保存；请检查本机服务后重试');
  let connections:ConnectionView[];try{connections=validatedConnections(auth.data?.data);}catch{return result('connections_invalid','Bridge 连接响应无效，尚未保存；请核对服务配置');}
  companion=parseCompanionMetadata(auth.data?.meta);
  const usable=connections.filter(v=>v.state==='ready'&&v.kind!=='legacy-api');
  const selectedConnectionId=config.selectedConnectionId||(usable.length===1?usable[0].id:undefined);
  const selected=connections.find(v=>v.id===selectedConnectionId),requiresSelection=!selectedConnectionId&&usable.length>1;
  const ready=selected?.state==='ready'&&selected.kind!=='legacy-api';
  const advice=requiresSelection?'检测到多个可用服务，请选择新建与关联的目标':selected?connectionAdvice(selected):selectedConnectionId?'原选择的服务未找到，请核对或明确选择其他服务':connections.length?'尚无可用的新建目标，请按下方检测结果核对；Work 可继续使用':'未找到已配置的 Hermes 服务，请先启动或配置服务';
  return {...result('ok',`Bridge 已配对；${advice}${ready?'。已核验会话读取，生成与停止仍需实际操作确认':''}`,ready,true),connections,selectedConnectionId,requiresSelection};
 }catch{checkInspectionCurrent(isCurrent);return result('read_incomplete','Bridge 认证核对未完成，尚未保存；请检查服务后重试');}
}

export async function detectLocalBridge(config:BridgeConfig & {selectedConnectionId?:string},fetcher:typeof fetch=fetch,isCurrent:()=>boolean=()=>true):Promise<BridgeInspection>{
 const candidates=[...new Set([config.bridgeUrl,DEFAULT_BRIDGE_URL].map(value=>{try{return localUrl(value);}catch{return '';}}).filter(Boolean))];
 const reads:ReadEvidence[]=[];let first:BridgeInspection|undefined,lastError:BridgeInspectionError|undefined;
 const completed=(found:BridgeInspection):BridgeInspection=>({...found,evidence:{...found.evidence!,checkedAt:new Date().toISOString(),reads:[...reads]}});
 for(const [index,bridgeUrl] of candidates.entries()){
  try{const found=await inspectBridgeAttempt({...config,bridgeUrl},fetcher,(index+1) as 1|2,isCurrent);checkInspectionCurrent(isCurrent);reads.push(...found.evidence!.reads);if(found.bridgeAuthenticated)return completed(found);first??=found;}
  catch(error){checkInspectionCurrent(isCurrent);if(error instanceof BridgeInspectionError){reads.push(...error.evidence.reads);lastError=error;}}
 }
 if(first)return completed(first);
 throw new BridgeInspectionError({checkedAt:new Date().toISOString(),code:lastError?.evidence.code??'invalid_address',reads,companion:null});
}
const sameAccount=(a:EkkoConnection,b:EkkoConnection)=>a.id===b.id&&a.deviceId===b.deviceId&&a.accountUserId===b.accountUserId;
function verified(connection:EkkoConnection|null):connection is EkkoConnection{
 return Boolean(connection&&/^[A-Za-z0-9_-]{1,160}$/.test(connection.id)&&/^[A-Za-z0-9_-]{1,160}$/.test(connection.deviceId)&&Number.isSafeInteger(connection.accountUserId)&&connection.accountUserId>0&&connection.state==='connected');
}
/** Settings never enters rooms. Uncertain application creation cannot be retried implicitly. */
export class EkkoSettingsConnection{
 private busy=false;private unresolved=false;private expected?:EkkoConnection;
 constructor(private readonly config:()=>BridgeConfig,private readonly operationBusy:()=>boolean,private readonly invalidateRoomViews:()=>void){}
 get unknown():boolean{return this.unresolved;}
 get isPairing():boolean{return this.busy;}
 clearUnknown():void{if(!this.busy){this.unresolved=false;this.expected=undefined;}}
 private unchanged(config:BridgeConfig):boolean{const now=this.config();return now.bridgeUrl===config.bridgeUrl&&now.capabilityToken===config.capabilityToken;}
 private async bounded<T>(config:BridgeConfig,action:(client:EkkoBridgeClient)=>Promise<T>):Promise<T>{
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),15000);
  try{return await action(new EkkoBridgeClient({...config,signal:controller.signal}));}finally{clearTimeout(timer);}
 }
 async check():Promise<EkkoConnection|null>{
  if(this.busy)throw Error('正在配对，请等待结果');
  const config={...this.config()},expected=this.expected;
  const {connection}=await this.bounded(config,client=>client.connection());
  if(!this.unchanged(config))throw Error('Bridge 连接已变化，请重新核对账号');
  // An older existing account is not evidence that an unknown POST succeeded.
  if(!this.busy&&expected&&this.expected===expected&&verified(connection)&&sameAccount(expected,connection)){this.unresolved=false;this.expected=undefined;}
  return connection;
 }
 async pair(input:{baseUrl:string;username:string;password:string}):Promise<EkkoConnection>{
  const preflight=(message:string)=>Object.assign(Error(message),{pairingUnknown:false});
  if(this.busy||this.operationBusy())throw preflight('请先完成当前操作，再更改 EKKO 账号连接');
  if(this.unresolved)throw Error('上次配对结果未确认，请先在 EKKO 核对应用连接');
  let base:URL;try{base=new URL(input.baseUrl);}catch{throw preflight('EKKO 地址应为 http://127.0.0.1:8748');}
  if(base.protocol!=='http:'||base.hostname!=='127.0.0.1'||!base.port||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw preflight('EKKO 地址应为 http://127.0.0.1:8748（使用实际端口）');
  if(!input.username.trim()||!input.password||input.username.length>256||input.password.length>4096||input.baseUrl.length>128)throw preflight('请填写有效的 EKKO 地址、账号和本次密码');
  const config={...this.config()};try{localUrl(config.bridgeUrl);}catch{throw preflight('请先配置本机 Bridge 地址');}
  if(!config.capabilityToken||!isValidByteStringHeaderValue(config.capabilityToken))throw preflight('请先配对本机 Bridge');
  this.busy=true;this.expected=undefined;let accountMayChange=true;
  try{
   const paired=await this.bounded(config,client=>client.pair({...input,baseUrl:base.origin}));
   if(!verified(paired.connection))throw Error('配对身份尚未确认');
   this.expected=paired.connection;
   const checked=await this.bounded(config,client=>client.connection());
   if(!this.unchanged(config)||!verified(checked.connection)||!sameAccount(paired.connection,checked.connection))throw Error('配对身份发生变化');
   this.unresolved=false;this.expected=undefined;return checked.connection;
  }catch(error){
   if(!this.expected&&error instanceof BridgeError&&['ekko_auth_failed','unauthorized','origin_denied','bridge_capability_required','ekko_invalid_address','ekko_pairing_input_invalid'].includes(error.code||'')){
    accountMayChange=false;throw preflight(error.code==='ekko_auth_failed'?'EKKO 账号或密码未通过，请核对后重新输入':'配对请求被拒绝，请核对本机 Bridge 配对配置和 EKKO 地址');
   }
   this.unresolved=true;throw Error('配对结果未确认；请先核对当前连接及 EKKO 的应用连接，不要重复提交');
  }
  finally{this.busy=false;if(accountMayChange)this.invalidateRoomViews();}
 }
}
