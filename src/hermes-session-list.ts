import type {ChatLink} from './work/store.ts';
import type {ConnectionView,HermesSession} from './bridge.ts';

export type Summary={id:string;title:string;count?:number;preview?:string};

export function sessionSummaries(data:HermesSession[]):Summary[]{
 if(!Array.isArray(data))throw Error('无法读取 Hermes 会话列表，请刷新后重试。');
 const seen=new Set<string>();
 return data.map(row=>{
  if(!row||typeof row.id!=='string'||!row.id.trim()||row.id.length>512||/[\x00-\x1f]/.test(row.id)||seen.has(row.id))
   throw Error('会话标识无法核对，请刷新后重试。');
  seen.add(row.id);
  const title=typeof row.title==='string'?row.title.replace(/[\x00-\x1f]/g,' ').trim().slice(0,512):'';
  return {id:row.id,title:title||'未命名会话',preview:typeof row.preview==='string'?row.preview:undefined,count:Number.isSafeInteger(row.message_count)?row.message_count:undefined};
 });
}

// Directory metadata is read-only. A failed index must not look like an empty
// index or cancel the independent request to Hermes.
export async function linkedSessionIds(read:()=>Promise<ChatLink[]>,workId:string|null,documentRootId:string,c:ConnectionView,bridgeUrl:string){
 let links:ChatLink[];
 try{links=await read();}catch{return null;}
 const ids=new Set<string>();
 for(const link of links){
  if(link.workId===workId&&link.documentRootId===documentRootId&&link.connectionId===c.id&&
     link.adapter===c.kind&&link.profile===c.profile&&link.installId===c.installId&&link.state==='ready'&&
     (!link.legacyBridgeUrl||link.legacyBridgeUrl===bridgeUrl)&&link.storedSessionId)ids.add(link.storedSessionId);
 }
 return ids;
}
