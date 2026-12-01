import {adoptionDigest} from '../../src/work/answer-adoption.ts';
import {ReaderAiService} from '../../src/reader/ai-service.ts';
import {ReaderAiStore} from '../../src/reader/ai-store.ts';
import {WorkStore} from '../../src/work/store.ts';
import {BridgeRunRejectedError,type ChatView,type HermesHistorySnapshotMessage,type StreamDelta} from '../../src/bridge.ts';
export const W='20261120000000-work001',V='20261120000000-work002',S='20261120000000-source1',T='20261120000000-source2';
export async function fixture(kind:'serve'|'studio'='serve'){
 const data=new Map<string,unknown>();const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const work=new WorkStore(storage);await work.registerWork(W);await work.registerWork(V);
 const store=new ReaderAiStore(storage,async(_id,run)=>run()),remote=new Map<string,ChatView>(),messages=new Map<string,HermesHistorySnapshotMessage[]>(),calls:{id:string;text:string;system:string}[]=[],stops:unknown[]=[],creates:string[]=[];
 let config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic-token'},mode='complete',captured:string[]=[];
 const connection={id:kind+'-local',kind,displayName:'Hermes synthetic',state:'ready',profile:'default',installId:'synthetic-install'};
 let gate:(()=>Promise<void>)|undefined,eventHook:((e:StreamDelta)=>void)|undefined,chatReadHook:(()=>void|Promise<void>)|undefined,sourceAvailable=true,snapshotHook:((snapshot:any)=>Promise<any>)|undefined,statusOverride:unknown;
 const client=(_config:unknown,root:string)=>({
  listConnections:async()=>({data:[connection]}),
  createChat:async(id:string,connectionId:string,title:string)=>{creates.push(id);if(!remote.has(id)){remote.set(id,{chatId:id,connectionId,kind,profile:'default',installId:connection.installId,documentRootId:root,title,state:'pending',storedSessionId:null});messages.set(id,[]);}return {chat:structuredClone(remote.get(id)!)};},
  chatForChat:async(id:string)=>{await chatReadHook?.();return {chat:structuredClone(remote.get(id)!)};},
  historySnapshotForChat:async(id:string)=>{const c=remote.get(id)!,s={schemaVersion:1 as const,complete:true as const,completeness:'display-history' as const,consistency:'two-complete-reads-match' as const,source:{chatId:id,documentRootId:root,connectionId:c.connectionId,kind,profile:c.profile,installId:c.installId,storedSessionId:c.storedSessionId!},messages:structuredClone(messages.get(id)!)};return snapshotHook?await snapshotHook(s):s;},
  statusForChat:async(id:string)=>(statusOverride??{chatId:id,state:remote.get(id)!.state,lastRunState:mode==='rejected'?null:mode,...(mode==='unknown'?{run:{state:'unknown' as const,isOwner:false}}:{})}) as any,
  streamChatForChat:async(id:string,text:string,ctx:{systemMessage?:string},event:(e:StreamDelta)=>void)=>{
   if(mode==='rejected')throw new BridgeRunRejectedError('busy',409,'session_busy');
   if(mode==='unreceived'){calls.push({id,text,system:ctx.systemMessage!});return {state:'unknown' as const,text:''};}
   calls.push({id,text,system:ctx.systemMessage!});const c=remote.get(id)!,rows=messages.get(id)!;c.state='ready';c.storedSessionId='authoritative-'+id;rows.push({id:String(rows.length+1),role:'user',content:text});
   event({event:'run.started',runId:'owned-run',raw:{userRowId:rows.length}});eventHook?.({event:'run.started'});if(gate)await gate();event({event:'message.delta',delta:'合成回答'});
   if(mode==='complete')rows.push({id:String(rows.length+1),role:'assistant',content:'合成回答'});
   return {state:mode as 'complete'|'unknown',text:'合成回答'};
  },stopChat:async(id:string,runId?:string)=>{stops.push({id,runId});return {state:'interrupted' as const};}
 });
 const context={capture:async(_w:string,id:string,kind:'none'|'document')=>{captured.push(id);if(!sourceAvailable)throw Error('资料已撤销');return {kind,documentId:kind==='none'?null:id,title:'合成资料',digest:kind==='none'?null:await adoptionDigest('只有原文 '+id),text:kind==='none'?'':'只有原文 '+id};},revalidate:async()=>{if(!sourceAvailable)throw Error('资料已撤销');}};
 const make=()=>new ReaderAiService({store,work:work.checkedChatPort(storage),pending:work.pendingPort(storage),context,config:()=>config,client});const ai=make();
 return {ai,make,store,work,storage,data,remote,messages,calls,stops,creates,captured,connection,serviceOptions:{work:work.checkedChatPort(storage),pending:work.pendingPort(storage),config:()=>config,client,context},set mode(v:string){mode=v;},set config(v:typeof config){config=v;},set gate(v:()=>Promise<void>){gate=v;},set eventHook(v:(e:StreamDelta)=>void){eventHook=v;},set chatReadHook(v:()=>void|Promise<void>){chatReadHook=v;},set sourceAvailable(v:boolean){sourceAvailable=v;},set snapshotHook(v:(snapshot:any)=>Promise<any>){snapshotHook=v;},set statusOverride(v:unknown){statusOverride=v;}};
}
