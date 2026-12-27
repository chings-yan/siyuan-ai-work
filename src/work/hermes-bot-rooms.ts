import type { HermesRoomTasks } from './room-tasks.ts';
import { isValidDocumentRootId } from '../core.ts';
import type { StoragePort } from './store.ts';
import { roomScopeFields, validRoomScope, type RoomScope } from './room-store.ts';

/** Gateway-issued identity. Names and the currently selected ordinary chat are not identities. */
export type BotRoomRef = {
  connectionId:string; profile:string; installId:string; authorityGatewayId:string;
  authorityEpoch:number; roomId:string; accessId:string;
};
export type BotRoomChoice = {ref:BotRoomRef; name:string};
export type BotRoomListing = BotRoomChoice & {updatedAt?:number; memberCount?:number};
export type BotRoomTarget = Pick<BotRoomMember,'id'|'handle'|'profile'>;
export type BotRoomMessage = {messageId:string; text:string; targets?:BotRoomTarget[]};
export type RoomSkill = {name:string;description:string};
export type RoomSkillInput = {member:BotRoomTarget|null;name:string;instruction:string};
export type RoomSkillResult = {kind:'member';name:string}|{kind:'private';text:string};
export type RoomPause = {discussionId:string;pauseId:string};
export type RoomControl = {action:'stop'}|({action:'continue'} & RoomPause);
export type BotRoomMember = {id:string; profile:string; handle:string; name:string; target?:{kind:'local'|'peer'; profile:string; installationId?:string}};
export type BotRoomEvent = {id:string; seq:number; kind:string; author:string; text:string; createdAt:number; clientMessageId?:string; discussionId?:string};
export type BotRoomDetail = {
  room:BotRoomChoice & {members:BotRoomMember[]}; events:BotRoomEvent[]; historyTruncated:boolean;
  canSend:boolean; readOnlyReason?:string; pending:BotRoomMessage|null;
  controls?:{stop?:true;resume?:RoomPause};
  activity?:{seq:number;working:boolean};
};
type BotRoomLinks = RoomScope & {schemaVersion:1; rooms:BotRoomChoice[]};
type Ports = {
  roomTasks?:HermesRoomTasks;
  current:()=>boolean; storage:StoragePort; onLinksChanged?:()=>void;
  onUnlink?:(roomKey:string)=>Promise<unknown>;
  withWriter?:<T>(run:()=>Promise<T>)=>Promise<T>;
  preferLocal?:boolean;
  client:{
    botRooms(preferLocal?:boolean):Promise<unknown>; openBotRoom(ref:BotRoomRef,afterSeq?:number):Promise<unknown>; sendBotRoom(ref:BotRoomRef,message:BotRoomMessage):Promise<unknown>;
    botRoomSkills?(ref:BotRoomRef,member:BotRoomTarget|null):Promise<unknown>;
    runBotRoomSkill?(ref:BotRoomRef,input:RoomSkillInput):Promise<unknown>;
    controlBotRoom?(ref:BotRoomRef,input:RoomControl):Promise<unknown>;
  };
} & ({workId:string; hasWork:(id:string)=>Promise<boolean>} |
     {workId:null; documentRootId:string; hasDocument:(id:string)=>Promise<boolean>});
const object = (v:unknown):v is Record<string,unknown> => Boolean(v && typeof v==='object' && !Array.isArray(v));
const label = (v:unknown,max=512):v is string => typeof v==='string' && !!v.trim() && v.length<=max && !/[\x00-\x1f\x7f]/.test(v);
const name = (v:unknown):v is string => typeof v==='string' && !!v.trim() && [...v].length<=200;
const invalid = () => new Error('Hermes 群聊的身份或返回格式无法核对，请刷新群聊');
const changed = () => new Error('文档、工作区或群聊关联已变化，请重新打开群聊');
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
function listings(v:unknown):BotRoomListing[] {
  const rows=choices(v);
  return rows.map((room,i)=>{
    const {updatedAt,memberCount}=(v as Record<string,unknown>[])[i];
    return {...room,
      ...(positive(updatedAt)&&updatedAt<=8.64e15?{updatedAt}:{}),
      ...(typeof memberCount==='number'&&Number.isSafeInteger(memberCount)&&memberCount>=0?{memberCount}:{})};
  }).sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0));
}
function storageKey(scope:RoomScope){
  if(!validRoomScope(scope)||!isValidDocumentRootId(scope.workId??scope.documentRootId))throw changed();
  return scope.workId===null?'document-hermes-bot-rooms-v1-'+scope.documentRootId:'work-hermes-bot-rooms-v1-'+scope.workId;
}
function parseLinks(v:unknown,scope:RoomScope):BotRoomLinks {
  const fields=roomScopeFields(scope);
  if(v===undefined||v==='')return {schemaVersion:1,...fields,rooms:[]};
  if(!object(v)||v.schemaVersion!==1||v.workId!==scope.workId||!validRoomScope(v)||
     v.documentRootId!==scope.documentRootId||Object.keys(v).length!==(scope.workId===null?4:3)||!Array.isArray(v.rooms)||
     !v.rooms.every(row=>object(row)&&Object.keys(row).length===2&&object(row.ref)&&Object.keys(row.ref).length===refFields.length))throw invalid();
  return {schemaVersion:1,...fields,rooms:choices(v.rooms)};
}
export function parseWorkBotRoomLinks(v:unknown,workId:string) {
  const scope={workId};storageKey(scope);
  return parseLinks(v,scope);
}
/** The dock lists local names only. Opening a room rechecks both the owner and the full signed reference. */
export async function listBotRoomLinks(storage:StoragePort,scope:RoomScope){
  return parseLinks(await storage.loadData(storageKey(scope)),scope).rooms;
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
    (v.discussionId===undefined||v.kind==='message.member'&&identifier(v.discussionId))&&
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
  const controls=value.controls,resume=object(controls)?controls.resume:undefined;
  if(controls!==undefined && (!object(controls) || (controls.stop!==undefined && controls.stop!==true) ||
    (resume!==undefined && (!object(resume)||!identifier(resume.discussionId)||!identifier(resume.pauseId)))))throw invalid();
  const activity=value.activity;
  return {room:{...room,members},events,canSend:value.canSend,historyTruncated:value.historyTruncated,
    ...(object(activity)&&(activity.seq===0||positive(activity.seq))&&typeof activity.working==='boolean' ?
      {activity:{seq:activity.seq,working:activity.working}}:{}),
    ...(controls ? {controls:controls as BotRoomDetail['controls']} : {}),
    ...(value.readOnlyReason?{readOnlyReason:value.readOnlyReason}:{}),pending:value.pending};
}
export function createWorkBotRoomPort(options:Ports) {
  const {storage,client}=options, key=storageKey(options), scope=roomScopeFields(options);
  const check=(visible?:()=>boolean)=>{if(!options.current() || (visible && !visible()))throw changed();};
  const checkOwner=async(visible?:()=>boolean)=>{
    check(visible);
    const exists=options.workId===null?await options.hasDocument(options.documentRootId):await options.hasWork(options.workId);
    if(!exists)throw changed();
    check(visible);
  };
  const read=async(visible?:()=>boolean)=>{
    await checkOwner(visible);
    const state=parseLinks(await storage.loadData(key),scope);check(visible);
    return state;
  };
  const save=async(state:BotRoomLinks,visible:()=>boolean,removed?:string)=>{
    check(visible);
    await storage.saveData(key,state);
    try{if(removed)await options.onUnlink?.(removed);}
    finally{options.onLinksChanged?.();}
    check(visible);
  };
  const bound=(state:BotRoomLinks,room:BotRoomChoice)=>state.rooms.find(r=>botRoomRefKey(r.ref)===botRoomRefKey(room.ref));
  const requireLink=async(room:BotRoomChoice,visible?:()=>boolean)=>{
    const found=bound(await read(visible),choice(room));if(!found)throw changed();return found;
  };
  const exclusive=async<T>(run:()=>Promise<T>)=>{
    if(options.withWriter)return options.withWriter(run);
    if(!globalThis.navigator?.locks)throw Error('当前环境无法安全修改群聊关联，仍可查看已关联的群聊');
    return navigator.locks.request(key,{mode:'exclusive',ifAvailable:true},async lock=>{
      if(!lock)throw Error('另一个窗口正在修改群聊关联，请稍后重试');return run();
    });
  };
  const openRemote=async(ref:BotRoomRef)=>detailFrom(await client.openBotRoom(ref),ref);
  const command=async(room:BotRoomChoice,visible:()=>boolean,invoke:(ref:BotRoomRef)=>Promise<unknown>|undefined)=>{
    const stored=await requireLink(room,visible);check(visible);
    const req=invoke(stored.ref);
    if(!req)throw Error('请更新配套 Bridge 后再使用群聊命令。');
    const result=await req;
    await requireLink(stored,visible);check(visible);
    if(!object(result))throw invalid();
    return result;
  };
  const discover=async(visible?:()=>boolean)=>{
      await checkOwner(visible);const result=await client.botRooms(options.preferLocal);check(visible);
      if(!object(result)||!object(result.source))throw invalid();
      const source=result.source, rows=listings(result.rooms);
      if(!label(source.connectionId)||!label(source.installId)||!label(source.profile)||
        !rows.every(r=>r.ref.connectionId===source.connectionId&&r.ref.installId===source.installId&&r.ref.profile===source.profile))throw invalid();
      return rows;
  };
  return {
    roomTasks:options.roomTasks,roomCurrent:options.current,
    listLinked:async()=>(await read()).rooms,
    discover,
    open:async(room:BotRoomChoice)=>{
      const stored=await requireLink(room);
      const result=await openRemote(stored.ref);
      await requireLink(stored);return result;
    },
    follow:async(room:BotRoomChoice,afterSeq:number,visible:()=>boolean)=>{
      const data=await command(room,visible,ref=>client.openBotRoom(ref,afterSeq));
      if(data.unchanged===true&&typeof data.working==='boolean')return {working:data.working};
      return detailFrom(data,room.ref);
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
        const link=choice(registered); // Live timestamps and member counts belong to the directory only.
        const rooms=existing?state.rooms.map(r=>r===existing?link:r):[...state.rooms,link];
        await save({...state,rooms},visible);
      });
    },
    unlink:async(room:BotRoomChoice,visible:()=>boolean)=>exclusive(async()=>{
      const state=await read(visible), existing=bound(state,choice(room));
      if(!existing)throw changed();
      await save({...state,rooms:state.rooms.filter(r=>r!==existing)},visible,botRoomRefKey(existing.ref));
    }),
    skills:async(room:BotRoomChoice,member:BotRoomTarget|null,visible:()=>boolean):Promise<RoomSkill[]>=>{
      const data=await command(room,visible,ref=>client.botRoomSkills?.(ref,member));
      if(data.profile!==(member?.profile??room.ref.profile)||!Array.isArray(data.skills)||data.skills.length>1024||
        !data.skills.every(row=>object(row)&&label(row.name,256)&&/^[\p{L}\p{N}][\p{L}\p{N}-]{0,127}$/u.test(row.name)&&label(row.description,180)))throw invalid();
      return data.skills;
    },
    skill:async(room:BotRoomChoice,input:RoomSkillInput,visible:()=>boolean):Promise<RoomSkillResult>=>{
      const data=await command(room,visible,ref=>client.runBotRoomSkill?.(ref,input));
      if(input.member&&data.kind==='member'&&label(data.name,320)&&!data.name.includes('@'))return {kind:'member',name:data.name};
      if(!input.member&&data.kind==='private'&&typeof data.text==='string'&&data.text.trim()&&data.text.length<=262144)return {kind:'private',text:data.text};
      throw invalid();
    },
    control:async(room:BotRoomChoice,input:RoomControl,visible:()=>boolean)=>exclusive(async()=>{
      const data=await command(room,visible,ref=>client.controlBotRoom?.(ref,input));
      if(data.action!==input.action)throw invalid();
      if(input.action==='continue'&&data.discussionId===input.discussionId)return 'Hermes 已继续讨论。';
      if(input.action==='stop'&&typeof data.cancelled==='number'&&Number.isSafeInteger(data.cancelled)&&data.cancelled>=0)
        return data.cancelled ? 'Hermes 已停止 '+data.cancelled+' 个任务。' : 'Hermes 已确认停止，当前没有运行中的任务。';
      throw invalid();
    }),
    send:async(room:BotRoomChoice,message:BotRoomMessage,visible:()=>boolean)=>{
      let dispatched=false;
      try{
        await exclusive(async()=>{
          if(!isMessage(message))throw invalid();
          const stored=await requireLink(room,visible);check(visible);
          dispatched=true;
          const receipt=await client.sendBotRoom(stored.ref,{messageId:message.messageId,text:message.text,
            ...(message.targets?{targets:message.targets}:{})});check(visible);
          if(!object(receipt)||receipt.state!=='accepted'||receipt.messageId!==message.messageId)
            throw Error('Hermes 尚未确认这条消息，请先核对原群聊记录');
        });
      }catch(error){
        if(dispatched)throw error;
        throw Object.assign(Error(error instanceof Error?error.message:'工作区未能核验，草稿已保留'),{code:'work_bot_not_dispatched'});
      }
    }
  };
}
