import {bridgeSettingsPath} from '../work/destinations.ts';
import {BridgeError,checkedBridgeUrl,HermesBridgeClient} from '../bridge.ts';
import {runModelConversation,type ModelStep} from './agent.ts';
import type {ModelChatContext,ModelChatScope,ModelChatTarget,ModelChatCatalog,ModelChatReasoning} from './contracts.ts';
import type {ModelChatStore} from './store.ts';

import {subscriptionStep,type SubscriptionAction,type SubscriptionPort} from './subscription.ts';

type Pairing={bridgeUrl:string;capabilityToken:string};
type Client=SubscriptionPort & {
 modelChatCatalog(kind:'api'|'codex',signal?:AbortSignal):Promise<ModelChatCatalog>;
 modelChatReasoning?(target:ModelChatTarget,signal?:AbortSignal):Promise<ModelChatReasoning|undefined>;
 modelChatTurn(input:ModelStep&{target:ModelChatTarget},signal?:AbortSignal):Promise<string>;
};
interface Options{
 store:ModelChatStore;
 config:()=>{bridgeUrl:string;capabilityToken?:string};
 verifyScope?:(scope:ModelChatScope)=>Promise<void>;
 client?:(config:Pairing,documentRootId?:string)=>Client;
}
const changed=()=>Error('对话范围或本机连接已变化，请在原对话中核对。');
const key=(scope:ModelChatScope,id:string)=>scope.kind+'/'+scope.id+'/'+id;

export class ModelChatService {
 readonly store:ModelChatStore;
 private readonly active=new Map<string,{controller:AbortController;kind:ModelChatScope['kind'];id:number;title?:string}>();
 private sequence=0;
 // Project only the current attempt. A stale stop control must never cancel the next prompt.
 running(){
  return Array.from(this.active,([slot,row])=>({kind:row.kind,id:row.id,title:row.title,
   stop:()=>{if(this.active.get(slot)===row)row.controller.abort();}
  }));
 }
 private readonly listeners=new Set<()=>void>();
 private disposed=false;
 constructor(private readonly options:Options){this.store=options.store;}
 private pairing():Pairing {
  const {bridgeUrl,capabilityToken}=this.options.config();
  if(!capabilityToken)throw new BridgeError('请先在「'+bridgeSettingsPath+'」中完成本机配对。',401,'bridge_pairing_required');
  return {bridgeUrl:checkedBridgeUrl(bridgeUrl),capabilityToken};
 }
 private connected(origin:Pairing){
  const now=this.pairing();
  if(this.disposed||now.bridgeUrl!==origin.bridgeUrl||now.capabilityToken!==origin.capabilityToken)throw changed();
 }
 private client(config:Pairing,id?:string):Client{return this.options.client?.(config,id)??new HermesBridgeClient({...config,documentRootId:id});}
 async codexSubscription(action:SubscriptionAction,signal:AbortSignal) {
  const origin=this.pairing();this.connected(origin);
  await subscriptionStep(origin,this.client(origin),action,signal);
  this.connected(origin);
 }
 async catalog(kind:'api'|'codex',signal?:AbortSignal){
  const origin=this.pairing();this.connected(origin);
  const catalog=await this.client(origin).modelChatCatalog(kind,signal);
  signal?.throwIfAborted();this.connected(origin);return catalog;
 }
 async reasoning(target:ModelChatTarget,signal?:AbortSignal):Promise<ModelChatReasoning|undefined>{
  signal?.throwIfAborted();
  if(target.kind==='openclaw')return;
  if(target.kind==='codex')return (await this.catalog('codex',signal)).reasoning?.[target.identity];
  const origin=this.pairing();this.connected(origin);
  const result=await this.client(origin).modelChatReasoning?.(target,signal);
  signal?.throwIfAborted();this.connected(origin);return result;
 }
 subscribe(listener:()=>void){this.listeners.add(listener);return ()=>{this.listeners.delete(listener);};}
 changed(){for(const listener of this.listeners)listener();}
 busy(scope:ModelChatScope,chatId:string){return this.active.has(key(scope,chatId));}
 stop(scope:ModelChatScope,chatId:string){this.active.get(key(scope,chatId))?.controller.abort();}
 async send(scope:ModelChatScope,chatId:string,question:string,prepare:(()=>Promise<ModelChatContext>)|undefined,current:()=>boolean):Promise<void>{
  const slot=key(scope,chatId), origin=this.pairing();
  if(this.active.has(slot))throw Error('此对话正在等待答复。');
  const controller=new AbortController(),signal=controller.signal;
  this.active.set(slot,{controller,kind:scope.kind,id:++this.sequence});this.changed();
  let operation:string|undefined, dispatched=false;
  const check=()=>{signal.throwIfAborted();this.connected(origin);if(!current())throw changed();};
  const verify=async()=>{check();await this.options.verifyScope?.(scope);check();};
  try{
   await verify();const prepared=await prepare?.(),context=prepared?.article?{...prepared,article:structuredClone(prepared.article)}:prepared?.pdf?{...prepared,pdf:structuredClone(prepared.pdf)}:prepared;
   await verify();await context?.revalidate?.();await verify();
   const attempt=await this.store.begin(scope,chatId,question,context?.sourceDocumentId??null,question,context?.pdf,context?.article);
   operation=attempt.id;this.active.get(slot)!.title=attempt.title;this.changed();
   const client=this.client(origin,scope.id);
   const answer=await runModelConversation({history:attempt.messages,question:attempt.question,context,signal,verify,
    step:async input=>{await verify();dispatched=true;return client.modelChatTurn({...input,target:attempt.target},signal);}});
   // Accept the completed reply only in its immutable original local conversation.
   signal.throwIfAborted();this.connected(origin);
   await this.store.complete(scope,chatId,operation,answer.text,answer.sources);
  }catch(error){
   if(operation){
    const refused=error instanceof BridgeError&&[400,401,403,404,409,413,422,429].includes(error.status);
    // An uncertain disk write may have released this operation or already confirmed it.
    // settle() checks the original lease and persisted intent before changing any record.
    await this.store.fail(scope,chatId,operation,signal.aborted?'cancelled':dispatched&&!refused?'unknown':'failed').catch(()=>{});
   }
   throw error;
  }finally{this.active.delete(slot);this.changed();}
 }
 async answer(scope:ModelChatScope,chatId:string,messageId:string,sourceId:string){
  if(this.disposed||scope.kind!=='reader')throw changed();
  const state=await this.store.read(scope),chat=state.chats.find(c=>c.id===chatId&&c.lifecycle==='active');
  const message=chat?.messages.find(m=>m.id===messageId&&m.role==='assistant'&&m.sourceDocumentId===sourceId);
  if(!message||this.disposed)throw Error('无法核对本条模型回答与当前原文的归属。');
  return {workId:scope.id,sessionId:chatId,chatId,messageId,content:message.content};
 }
 dispose(){this.disposed=true;this.listeners.clear();for(const {controller} of this.active.values())controller.abort();this.store.dispose();}
}
