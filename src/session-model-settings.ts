import type {ChatRoute} from './bridge.ts';
export const MODEL_SETTINGS_CAPABILITY='hermes-session-model-settings-v1';
export type SessionModelSource={connectionId:string;kind:'serve'|'studio';profile:string;storedSessionId:string;installId:string|null};
export type SessionModelChange={kind:'model'|'reasoning';value:string};
export type SessionModelSettings={schemaVersion:1;source:SessionModelSource;revision:string;state:'ready'|'unsupported';current:{modelKey:string|null;model:string|null;provider:string|null;reasoningEffort:string|null;reasoningEffortWire:string|null;modelDefault:boolean;reasoningDefault:boolean};models:Array<{key:string;model:string;provider:string;label:string;reasoningEfforts:string[]|null}>;canSetModel:boolean;canSetReasoning:boolean;reasoningMode:'native'|'requested'|'unavailable';reasoningOptions:string[]|null;reason?:'protocol_unsupported'|'reasoning_unavailable'};
export type SessionModelTarget={bridgeUrl:string;capabilityToken:string;documentRootId:string;route:ChatRoute;source:SessionModelSource};
export type ModelSettingsTimers={setTimeout:(callback:()=>void,ms:number)=>ReturnType<typeof setTimeout>;clearTimeout:(timer:ReturnType<typeof setTimeout>)=>void};
export const MODEL_SETTINGS_MESSAGES:Record<string,string>={
 model_settings_auth_failed:'会话设置认证失败，请检查原有连接。',model_settings_unsupported:'当前配套不支持安全修改此会话设置，可升级配套后刷新。',
 model_settings_source_mismatch:'会话设置来源无法核实，请核对原连接后刷新。',model_settings_invalid_change:'该设置选项当前不可用，请刷新核对。',
 model_settings_revision_conflict:'会话设置已变化，请刷新后重新选择。',model_settings_timeout:'读取会话设置超时，请刷新核对。',
 model_settings_read_failed:'无法读取会话设置，请检查连接后刷新。',model_settings_write_unknown:'设置结果尚未确认，请只读刷新核对，勿重复提交。',
 model_settings_confirmation_required:'此选择需要在原 Hermes 中确认，完成后请刷新核对。',model_settings_deferred:'选择已待生效，请只读刷新核对。',
 model_settings_readback_failed:'设置已提交，但无法确认当前值，请只读刷新核对。',
};
const ADMISSION_MESSAGES:Record<string,string>={session_busy:'这段对话正在处理，请结束后只读刷新设置。',session_result_unknown:'这段对话结果待核对，请在原会话核对后只读刷新设置。'};
export function modelSettingsError(error:unknown,write=false):string{
 const code=(error as {code?:string}|null)?.code;
 if(code&&Object.hasOwn(MODEL_SETTINGS_MESSAGES,code))return MODEL_SETTINGS_MESSAGES[code];
 if(code&&Object.hasOwn(ADMISSION_MESSAGES,code))return ADMISSION_MESSAGES[code];
 return write?MODEL_SETTINGS_MESSAGES.model_settings_write_unknown:MODEL_SETTINGS_MESSAGES.model_settings_read_failed;
}
export function settingsFailure(code:string):Error&{code:string;status:number}{return Object.assign(new Error(MODEL_SETTINGS_MESSAGES[code]||MODEL_SETTINGS_MESSAGES.model_settings_read_failed),{code,status:502});}
const object=(v:unknown):v is Record<string,any>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(v:unknown,max=512):v is string=>typeof v==='string'&&v.length<=max&&!/[\u0000-\u001f\u007f]/.test(v);
const nonempty=(v:unknown,max=512):v is string=>text(v,max)&&v.length>0&&v.trim()===v;
const efforts=['','none','minimal','low','medium','high','xhigh','max','ultra'];
const options=(v:unknown):v is string[]|null=>v===null||Array.isArray(v)&&v.length<=efforts.length&&new Set(v).size===v.length&&v.every(x=>efforts.includes(x));
export function sameModelSource(a:SessionModelSource,b:SessionModelSource):boolean{return ['connectionId','kind','profile','storedSessionId','installId'].every(k=>(a as any)[k]===(b as any)[k]);}
export function parseSessionModelSettings(body:unknown,expected:SessionModelSource):SessionModelSettings{
 const invalid=():never=>{throw settingsFailure('model_settings_source_mismatch');};
 if(!object(body)||!object(body.settings))return invalid();const v=body.settings,s=v.source,c=v.current;
 if(v.schemaVersion!==1||!object(s)
  ||!['serve','studio'].includes(s.kind)
  ||!['connectionId','profile','storedSessionId'].every(k=>nonempty(s[k]))||!(s.installId===null||nonempty(s.installId))||!sameModelSource(s as SessionModelSource,expected)||!nonempty(v.revision,128)||! /^[a-f0-9]{64}$/.test(v.revision)
  ||!['ready','unsupported'].includes(v.state)
  ||!object(c)
  ||!['modelKey','model','provider','reasoningEffort','reasoningEffortWire'].every(k=>c[k]===null||text(c[k],k==='modelKey'?4096:512))||typeof c.modelDefault!=='boolean'||typeof c.reasoningDefault!=='boolean'||(c.modelDefault&&c.model!=='')||(c.reasoningDefault&&c.reasoningEffort!=='')
  ||typeof v.canSetModel!=='boolean'
  ||typeof v.canSetReasoning!=='boolean'
  ||!['native','requested','unavailable'].includes(v.reasoningMode)
  ||!options(v.reasoningOptions)
  ||!Array.isArray(v.models)||v.models.length>10_000||(v.reason!==undefined&&!['protocol_unsupported','reasoning_unavailable'].includes(v.reason)))return invalid();
 const keys=new Set<string>();const models=v.models.map((m:unknown)=>{if(!object(m)||!nonempty(m.key,4096)||keys.has(m.key)||!nonempty(m.model)||!nonempty(m.provider)||!text(m.label)||!options(m.reasoningEfforts))return invalid();keys.add(m.key);return {key:m.key,model:m.model,provider:m.provider,label:m.label,reasoningEfforts:m.reasoningEfforts===null?null:[...m.reasoningEfforts]};});
 if(v.canSetModel&&!models.length||v.canSetReasoning&&(!v.reasoningOptions?.length||v.reasoningMode==='unavailable'))return invalid();
 return {schemaVersion:1,source:{connectionId:s.connectionId,kind:s.kind,profile:s.profile,storedSessionId:s.storedSessionId,installId:s.installId},revision:v.revision,state:v.state,current:{modelKey:c.modelKey,model:c.model,provider:c.provider,reasoningEffort:c.reasoningEffort,reasoningEffortWire:c.reasoningEffortWire,modelDefault:c.modelDefault,reasoningDefault:c.reasoningDefault},models,canSetModel:v.canSetModel,canSetReasoning:v.canSetReasoning,reasoningMode:v.reasoningMode,reasoningOptions:v.reasoningOptions===null?null:[...v.reasoningOptions],...(v.reason?{reason:v.reason}: {})};
}
/** The deadline covers credentials, transport and body reads, even when fetch ignores cancellation. */
export async function boundedModelSettings<T>(work:(signal:AbortSignal)=>Promise<T>,write:boolean,parents:Array<AbortSignal|undefined>=[],timers?:ModelSettingsTimers):Promise<T>{
 const controller=new AbortController(),clock=timers??{setTimeout:(callback:()=>void,ms:number)=>globalThis.setTimeout(callback,ms),clearTimeout:(timer:ReturnType<typeof setTimeout>)=>globalThis.clearTimeout(timer)};let reject!:(reason:unknown)=>void;
 const cancelled=new Promise<never>((_,no)=>{reject=no;});
 const abort=(timeout=false)=>{reject(settingsFailure(write?'model_settings_write_unknown':timeout?'model_settings_timeout':'model_settings_read_failed'));controller.abort();};
 const listener=()=>abort();const signals=[...new Set(parents.filter((p):p is AbortSignal=>!!p))];
 if(signals.some(s=>s.aborted))throw settingsFailure(write?'model_settings_write_unknown':'model_settings_read_failed');
 for(const parent of signals)parent.addEventListener('abort',listener,{once:true});
 const timer=clock.setTimeout(()=>abort(true),write?75_000:50_000);
 try{return await Promise.race([work(controller.signal),cancelled]);}
 finally{clock.clearTimeout(timer);for(const parent of signals)parent.removeEventListener('abort',listener);controller.abort();}
}
export async function readSessionModelSettings(target:SessionModelTarget,signal?:AbortSignal,timers?:ModelSettingsTimers):Promise<SessionModelSettings>{
 const {createBridgeClient}=await import('./bridge.ts');
 const {parseCompanionMetadata}=await import('./work/connection-report.ts');
 return boundedModelSettings(async active=>{
  const client=createBridgeClient({bridgeUrl:target.bridgeUrl,capabilityToken:target.capabilityToken,signal:active},target.documentRootId);let source=target.source;
  if(target.route.kind==='legacy'){
   // Legacy URL is a Bridge identity, never a registry connection ID. Prove both on that original Bridge.
   const reply=await client.listConnections();if(active.aborted)throw settingsFailure('model_settings_read_failed');
   if(!parseCompanionMetadata(reply.meta)?.capabilities.includes(MODEL_SETTINGS_CAPABILITY))throw settingsFailure('model_settings_unsupported');
   const rows=Array.isArray(reply.data)?reply.data.filter(row=>row.kind==='studio'&&row.profile==='default'):[];
   if(rows.length!==1||!nonempty(rows[0].id))throw settingsFailure('model_settings_source_mismatch');
   source={...target.source,connectionId:rows[0].id};
  }
  const body=target.route.kind==='legacy'?await client.modelSettings(target.route.sessionId,active):await client.modelSettingsForChat(target.route.chatId,active);
  return parseSessionModelSettings(body,source);
 },false,[signal],timers);
}
export async function updateSessionModelSettings(target:SessionModelTarget,revision:string,change:SessionModelChange,signal?:AbortSignal):Promise<SessionModelSettings>{
 const {createBridgeClient}=await import('./bridge.ts');
 const client=createBridgeClient({bridgeUrl:target.bridgeUrl,capabilityToken:target.capabilityToken},target.documentRootId);
 const body=target.route.kind==='legacy'?await client.updateModelSettings(target.route.sessionId,revision,change,signal):await client.updateModelSettingsForChat(target.route.chatId,revision,change,signal);
 return parseSessionModelSettings(body,target.source);
}
/** Do not put remote URLs/config-like labels into the product surface. HTML is always rendered as text. */
export function modelSettingsLabel(value:string):string{return /https?:\/\/|(?:api[_-]?key|authorization|bearer|sk-proj-|base_url|token\s*=)|\b(?:127|10)\.\d+\.\d+\.\d+|\b192\.168\.\d+\.\d+|\b172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|\[?::1\]?/i.test(value)?'名称不可显示':value;}
