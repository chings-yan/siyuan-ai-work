import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkBotRoomPort, type BotRoomChoice, type BotRoomDetail } from '../src/work/hermes-bot-rooms.ts';

const W = '20261130120000-aaaaaaa', V = '20261130120000-bbbbbbb';
const first: BotRoomChoice = { ref:{ connectionId:'serve-local', profile:'default', installId:'install1', authorityGatewayId:'install1', authorityEpoch:1, roomId:'room1', accessId:'a'.repeat(64) }, name:'同名房间' };
const second: BotRoomChoice = { ...first, ref:{...first.ref,roomId:'room2'} };
const detail=(room:BotRoomChoice):BotRoomDetail=>({room:{...room,members:[]},events:[],canSend:true,pending:null,historyTruncated:false});
function fixture(){
  const data=new Map<string,unknown>();
  const state={live:true,works:new Set([W,V]),rooms:[first,second],sendCalls:0,
    openCalls:0,writerBusy:false,afterList:()=>{},open:async (ref:typeof first.ref)=>detail({ref,name:first.name})};
  const port=(workId:string)=>createWorkBotRoomPort({
    workId, current:()=>state.live, hasWork:async id=>state.works.has(id),
    storage:{loadData:key=>structuredClone(data.get(key)),saveData:(key,value)=>{data.set(key,structuredClone(value));}},
    withWriter:async run=>{if(state.writerBusy)throw Error('另一个窗口正在操作');return run();},
    client:{botRooms:async()=>{state.afterList();return {source:{connectionId:first.ref.connectionId,installId:first.ref.installId,profile:first.ref.profile},rooms:state.rooms};},
      openBotRoom:ref=>{state.openCalls++;return state.open(ref);},
      sendBotRoom:async(_ref,message)=>{state.sendCalls++;return {state:'accepted',messageId:message.messageId};}}
  });
  return {port,state,data};
}
test('only verified canonical room refs are linked under the named Work; reads never import or persist history',async()=>{
  const f=fixture(), p=f.port(W);
  assert.deepEqual(await p.listLinked(),[]);
  const choices=await p.discover();
  await assert.rejects(p.open(first));
  await p.link(choices[0],()=>true);await p.link(choices[0],()=>true);await p.link(choices[1],()=>true);
  assert.deepEqual(await f.port(W).listLinked(),[first,second]);
  assert.deepEqual(await f.port(V).listLinked(),[]);
  assert.equal(f.state.openCalls,0,'association must not read message history or retire any pending send');
  assert.deepEqual(await p.open(first),detail(first));
  assert.doesNotMatch(JSON.stringify([...f.data.values()]),/"events"|"members"|"pending"/);
  await p.unlink(first,()=>true);assert.deepEqual(await p.listLinked(),[second]);
});
test('ref checks reject switched authority, repeated discovery IDs, corrupt stored links, mismatched or missing Work',async()=>{
  const f=fixture(),p=f.port(W);await p.link(first,()=>true);
  f.state.open=async ref=>detail({name:first.name,ref:{...ref,authorityEpoch:ref.authorityEpoch+1}});
  await assert.rejects(p.open(first));
  f.state.rooms=[first,{...second,ref:{...second.ref,authorityEpoch:2}}];
  await assert.rejects(p.link(second,()=>true));
  f.state.rooms=[first,first];await assert.rejects(p.discover());
  f.state.works.delete(W);await assert.rejects(p.listLinked());f.state.works.add(W);
  const [key]=f.data.keys();const bad={schemaVersion:1,workId:V,rooms:[]};
  f.data.set(key,bad);await assert.rejects(p.unlink(first,()=>true));assert.deepEqual(f.data.get(key),bad);
});
test('losing context during authority read never writes a link, or dispatches a send for an unlinked Work',async()=>{
  const f=fixture(),p=f.port(W);
  const msg={messageId:'8602786f-5b91-4e83-bee7-cb22f2be8263',text:'合成测试'};
  await assert.rejects(p.send(first,msg,()=>true));assert.equal(f.state.sendCalls,0);
  f.state.afterList=()=>{f.state.live=false;};
  await assert.rejects(p.link(first,()=>true));assert.equal(f.data.size,0);
  f.state.live=true;f.state.afterList=()=>{};await p.link(first,()=>true);
  await assert.rejects(p.send(first,msg,()=>false));assert.equal(f.state.sendCalls,0);
  await p.send(first,msg,()=>true);assert.equal(f.state.sendCalls,1);
});

test('an unavailable local writer prevents submission and reports an explicitly editable first-attempt draft',async()=>{
  const f=fixture(),p=f.port(W),msg={messageId:'8441d687-2c88-46e9-aaaa-868f93541fe1',text:'等待窗口释放'};
  await p.link(first,()=>true);
  f.state.writerBusy=true;await assert.rejects(p.send(first,msg,()=>true),{code:'work_bot_not_dispatched'});assert.equal(f.state.sendCalls,0);
  f.state.writerBusy=false;await p.send(first,msg,()=>true);assert.equal(f.state.sendCalls,1);
});

test('ordinary document links never share storage with Work, even with the same root and exact room',async()=>{
  const {data,port}=fixture();
  const documents=new Set([W,V]);
  const doc=(documentRootId:string)=>createWorkBotRoomPort({
    workId:null,documentRootId,current:()=>true,hasDocument:async id=>documents.has(id),
    storage:{loadData:key=>structuredClone(data.get(key)),saveData:(key,value)=>{data.set(key,structuredClone(value));}},
    withWriter:run=>run(),client:{
      botRooms:async()=>({source:{connectionId:'serve-local',installId:'install1',profile:'default'},rooms:[first,second]}),
      openBotRoom:async()=>detail(first),sendBotRoom:async()=>assert.fail('do not send'),
    },
  });
  await port(W).link(first,()=>true);
  const before=structuredClone(data.get('work-hermes-bot-rooms-v1-'+W));
  assert.deepEqual(await doc(W).listLinked(),[]);
  await doc(W).link(first,()=>true);await doc(W).link(first,()=>true);
  await doc(V).link(second,()=>true);
  assert.deepEqual(await doc(W).listLinked(),[first]);
  assert.deepEqual(await doc(V).listLinked(),[second]);
  await doc(W).unlink(first,()=>true);
  assert.deepEqual(await doc(W).listLinked(),[]);
  assert.deepEqual(await port(W).listLinked(),[first]);
  assert.deepEqual(data.get('work-hermes-bot-rooms-v1-'+W),before);
  documents.delete(V);
  await assert.rejects(doc(V).open(second));
  await assert.rejects(doc(V).send(second,{messageId:'8441d687-2c88-46e9-aaaa-868f93541fe1',text:'不要发送'},()=>true),{code:'work_bot_not_dispatched'});
  documents.add(V);
  const key='document-hermes-bot-rooms-v1-'+V;
  const corrupted={...data.get(key) as object,documentRootId:W};
  data.set(key,corrupted);
  await assert.rejects(doc(V).unlink(second,()=>true));
  assert.deepEqual(data.get(key),corrupted);
});

test('discovery orders rooms by recent activity without persisting directory metadata or opening messages',async()=>{
  const f=fixture(),p=f.port(W);
  f.state.rooms=[Object.assign({},first,{updatedAt:10,memberCount:2}),Object.assign({},second,{updatedAt:20,memberCount:4})];
  const rooms=await p.discover();
  assert.deepEqual(rooms,[f.state.rooms[1],f.state.rooms[0]]);
  await p.link(rooms[0],()=>true);
  assert.deepEqual(await p.listLinked(),[second]);
  assert.equal(f.state.openCalls,0);assert.equal(f.state.sendCalls,0);
});
