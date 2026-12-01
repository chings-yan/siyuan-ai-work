import { isValidDocumentRootId } from '../core.ts';
import type { StoragePort } from './store.ts';

/** Gateway-issued identity. Names and the currently selected ordinary chat are not identities. */
export type BotRoomRef = {
  connectionId:string; profile:string; installId:string; authorityGatewayId:string;
  authorityEpoch:number; roomId:string; accessId:string;
};
export type BotRoomChoice = {ref:BotRoomRef; name:string};
export type BotRoomMessage = {messageId:string; text:string};
export type BotRoomMember = {id:string; profile:string; handle:string; name:string; target?:{kind:'local'|'peer'; profile:string; installationId?:string}};
export type BotRoomEvent = {id:string; seq:number; kind:string; author:string; text:string; createdAt:number; clientMessageId?:string};
export type BotRoomDetail = {
  room:BotRoomChoice & {members:BotRoomMember[]}; events:BotRoomEvent[]; historyTruncated:boolean;
  canSend:boolean; readOnlyReason?:string; pending:BotRoomMessage|null;
};
type BotRoomLinks = {schemaVersion:1; workId:string; rooms:BotRoomChoice[]};
type Ports = {
  workId:string; current:()=>boolean; hasWork:(id:string)=>Promise<boolean>; storage:StoragePort;
  withWriter?:<T>(run:()=>Promise<T>)=>Promise<T>;
  client:{botRooms():Promise<unknown>; openBotRoom(ref:BotRoomRef):Promise<unknown>; sendBotRoom(ref:BotRoomRef,message:BotRoomMessage):Promise<unknown>};
};
const object = (v:unknown):v is Record<string,unknown> => Boolean(v && typeof v==='object' && !Array.isArray(v));
const label = (v:unknown,max=512):v is string => typeof v==='string' && !!v.trim() && v.length<=max && !/[\x00-\x1f\x7f]/.test(v);
const name = (v:unknown):v is string => typeof v==='string' && !!v.trim() && [...v].length<=200;
const invalid = () => new Error('Hermes 群聊的身份或返回格式无法核对，请刷新房间');
const changed = () => new Error('工作区、房间关联或连接已改变，请重新进入群聊');
const identifier = (v:unknown):v is string => typeof v==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const positive = (v:unknown):v is number => typeof v==='number'&&Number.isSafeInteger(v)&&v>0;
const refFields = ['connectionId','profile','installId','authorityGatewayId','roomId','accessId','authorityEpoch'] as const;
function refFrom(v:unknown):BotRoomRef {
  if(!object(v) || !identifier(v.connectionId) || !identifier(v.profile) || !identifier(v.installId) || !identifier(v.authorityGatewayId) ||
     !positive(v.authorityEpoch) || !identifier(v.roomId) || typeof v.accessId!=='string' || !/^[0-9a-f]{64}$/.test(v.accessId))throw invalid();
  return {connectionId:v.connectionId,profile:v.profile,installId:v.installId,authorityGatewayId:v.authorityGatewayId,
    authorityEpoch:v.authorityEpoch,roomId:v.roomId,accessId:v.accessId};
}
export const botRoomRefKey = (ref:BotRoomRef):string => JSON.stringify(refFields.map(k=>ref[k]));
function choice(v:unknown):BotRoomChoice {
  if(!object(v)||!name(v.name))throw invalid();
  return {ref:refFrom(v.ref),name:v.name};
}
function choices(v:unknown):BotRoomChoice[] {
  if(!Array.isArray(v)||v.length>10000)throw invalid();
  const rows=v.map(choice);
  if(new Set(rows.map(row=>botRoomRefKey(row.ref))).size!==rows.length)throw invalid();
  return rows;
}
export function parseWorkBotRoomLinks(v:unknown,workId:string):BotRoomLinks {
  if(!isValidDocumentRootId(workId))throw changed();
  if(v===undefined||v==='')return {schemaVersion:1,workId,rooms:[]};
  if(!object(v)||v.schemaVersion!==1||v.workId!==workId||Object.keys(v).length!==3||!Array.isArray(v.rooms)||
     !v.rooms.every(row=>object(row)&&Object.keys(row).length===2&&object(row.ref)&&Object.keys(row.ref).length===refFields.length))throw invalid();
  return {schemaVersion:1,workId,rooms:choices(v.rooms)};
}
const uuid = (v:unknown):v is string=>typeof v==='string'&&/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(v);
// Gateway groups.send follows Python str.strip and measures the UTF-8 payload.
export const botRoomStoredText = (text:string):string => text.replace(/^[\p{White_Space}\x1c-\x1f]+|[\p{White_Space}\x1c-\x1f]+$/gu,'');
export function validBotRoomText(text:unknown):text is string {
  return typeof text==='string' && text.length<=65536 && !/[\uD800-\uDFFF]/u.test(text) &&
    !!botRoomStoredText(text) && new TextEncoder().encode(text).length<=65536;
}
function isMessage(v:unknown):v is BotRoomMessage {
  return object(v)&&uuid(v.messageId)&&validBotRoomText(v.text);
}
function isMember(v:unknown):v is BotRoomMember {
  return object(v)&&identifier(v.id)&&identifier(v.profile)&&identifier(v.handle)&&name(v.name)&&(v.target===undefined||
    object(v.target)&&(v.target.kind==='local'||v.target.kind==='peer')&&label(v.target.profile)&&
      (v.target.installationId===undefined||label(v.target.installationId)));
}
function isEvent(v:unknown):v is BotRoomEvent {
  return object(v)&&label(v.id)&&positive(v.seq)&&label(v.kind)&&typeof v.author==='string'&&typeof v.text==='string'&&
    (v.clientMessageId===undefined||v.kind==='message.user'&&uuid(v.clientMessageId))&&
    typeof v.createdAt==='number'&&Number.isSafeInteger(v.createdAt)&&v.createdAt>=0;
}
function detailFrom(value:unknown,ref:BotRoomRef):BotRoomDetail {
  if(!object(value)||!object(value.room))throw invalid();
  const room=choice(value.room), members=value.room.members, events=value.events;
  if(botRoomRefKey(room.ref)!==botRoomRefKey(ref)||!Array.isArray(members)||!members.every(isMember)||
     new Set(members.map(m=>m.id)).size!==members.length||!Array.isArray(events)||!events.every(isEvent)||
     !events.every((e,i)=>!i||e.seq>events[i-1].seq)||new Set(events.map(e=>e.id)).size!==events.length||
     typeof value.canSend!=='boolean'||typeof value.historyTruncated!=='boolean'||
     (value.readOnlyReason!==undefined&&typeof value.readOnlyReason!=='string')||
     (value.pending!==null&&!isMessage(value.pending)))throw invalid();
  return {room:{...room,members},events,canSend:value.canSend,historyTruncated:value.historyTruncated,
    ...(value.readOnlyReason?{readOnlyReason:value.readOnlyReason}:{}),pending:value.pending};
}
export function createWorkBotRoomPort(options:Ports) {
  const {workId,storage,client}=options, key='work-hermes-bot-rooms-v1-'+workId;
  const check=(visible?:()=>boolean)=>{if(!options.current() || (visible && !visible()))throw changed();};
  const checkWork=async(visible?:()=>boolean)=>{
    check(visible);if(!isValidDocumentRootId(workId)||!await options.hasWork(workId))throw changed();check(visible);
  };
  const read=async(visible?:()=>boolean)=>{
    await checkWork(visible);
    const state=parseWorkBotRoomLinks(await storage.loadData(key),workId);check(visible);
    return state;
  };
  const bound=(state:BotRoomLinks,room:BotRoomChoice)=>state.rooms.find(r=>botRoomRefKey(r.ref)===botRoomRefKey(room.ref));
  const requireLink=async(room:BotRoomChoice,visible?:()=>boolean)=>{
    const found=bound(await read(visible),choice(room));if(!found)throw changed();return found;
  };
  const exclusive=async<T>(run:()=>Promise<T>)=>{
    if(options.withWriter)return options.withWriter(run);
    if(!globalThis.navigator?.locks)throw Error('当前宿主缺少群聊关联写入锁，仍可查看已有房间');
    return navigator.locks.request(key,{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)throw Error('另一个窗口正在操作此工作区的群聊，请稍后重试');return run();
    });
  };
  const openRemote=async(ref:BotRoomRef)=>detailFrom(await client.openBotRoom(ref),ref);
  const discover=async(visible?:()=>boolean)=>{
      await checkWork(visible);const result=await client.botRooms();check(visible);
      if(!object(result)||!object(result.source))throw invalid();
      const source=result.source, rows=choices(result.rooms);
      if(!label(source.connectionId)||!label(source.installId)||!label(source.profile)||
        !rows.every(r=>r.ref.connectionId===source.connectionId&&r.ref.installId===source.installId&&r.ref.profile===source.profile))throw invalid();
      return rows;
  };
  return {
    listLinked:async()=>(await read()).rooms,
    discover,
    open:async(room:BotRoomChoice)=>{
      const stored=await requireLink(room);
      const result=await openRemote(stored.ref);
      await requireLink(stored);return result;
    },
    link:async(room:BotRoomChoice,visible:()=>boolean)=>{
      const selected=choice(room);
      const rooms=await discover(visible);
      const registered=rooms.find(r=>botRoomRefKey(r.ref)===botRoomRefKey(selected.ref));
      if(!registered)throw changed();
      await exclusive(async()=>{
        const state=await read(visible);
        const existing=bound(state,registered);
        if(existing?.name===registered.name)return;
        const rooms=existing?state.rooms.map(r=>r===existing?registered:r):[...state.rooms,registered];
        await storage.saveData(key,{...state,rooms});check(visible);
      });
    },
    unlink:async(room:BotRoomChoice,visible:()=>boolean)=>exclusive(async()=>{
      const state=await read(visible), existing=bound(state,choice(room));
      if(!existing)throw changed();
      await storage.saveData(key,{...state,rooms:state.rooms.filter(r=>r!==existing)});check(visible);
    }),
    send:async(room:BotRoomChoice,message:BotRoomMessage,visible:()=>boolean)=>{
      let dispatched=false;
      try{
        await exclusive(async()=>{
          if(!isMessage(message))throw invalid();
          const stored=await requireLink(room,visible);check(visible);
          dispatched=true;
          const receipt=await client.sendBotRoom(stored.ref,{messageId:message.messageId,text:message.text});check(visible);
          if(!object(receipt)||receipt.state!=='accepted'||receipt.messageId!==message.messageId)
            throw Error('Hermes 尚未确认这条消息，请先核对原房间记录');
        });
      }catch(error){
        if(dispatched)throw error;
        throw Object.assign(Error(error instanceof Error?error.message:'工作区未能核验，草稿已保留'),{code:'work_bot_not_dispatched'});
      }
    }
  };
}
