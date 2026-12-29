import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomLinkStore, type RoomLink } from '../src/work/room-store.ts';
const A='20261012120000-aaaaaaa',B='20261012120001-bbbbbbb';
const work:RoomLink={workId:'work-a',connectionId:'connection-a',deviceId:'device-a',accountUserId:7,roomId:'room-a',roomNameAtLink:'虚构房间'};
const link=(documentRootId=A):RoomLink=>({...work,workId:null,documentRootId});
function storage(){const values=new Map<string,any>();return {values,loadData:async(key:string)=>structuredClone(values.get(key)),saveData:async(key:string,value:unknown)=>{values.set(key,structuredClone(value));}};}
test('ordinary documents and legacy Work persist the same remote room as three exact independent scopes',async()=>{
 const s=storage(),rooms=new RoomLinkStore(s,async()=>['work-a']);
 await rooms.linkRoom(work);await rooms.linkRoom(link());await rooms.linkRoom(link(B));await rooms.linkRoom({...link(),roomNameAtLink:'changed'});
 const restarted=new RoomLinkStore(s,async()=>['work-a']);assert.deepEqual(await restarted.listForWork('work-a'),[work]);assert.deepEqual(await restarted.listForDocument(A),[link()]);assert.deepEqual(await restarted.listForDocument(B),[link(B)]);
 assert.deepEqual(s.values.get('work-rooms-v1'),{schema:1,links:[work,link(),link(B)]});
 await rooms.unlinkRoom(link(B));assert.deepEqual(await rooms.listForDocument(A),[link()]);
 await assert.rejects(rooms.linkRoom({...link(B),accountUserId:8}),/身份|冲突/);
 await assert.rejects(rooms.assertLinked(null,work,'room-a',B),/未关联|身份/);
});
test('null, absent and empty Work or invalid document fields are never interchangeable',async()=>{
 for(const malformed of [{...work,workId:null},{...work,workId:''},{...work,workId:undefined},{...link(),documentRootId:'bad'},{...work,documentRootId:A}]){
  const s=storage();const bad={schema:1,links:[malformed]};s.values.set('work-rooms-v1',bad);const rooms=new RoomLinkStore(s,async()=>['work-a']);await assert.rejects(rooms.linkRoom(link()),/损坏|版本/);assert.deepEqual(s.values.get('work-rooms-v1'),bad);
 }
});
test('document links preserve an existing nonempty formal relationship snapshot and reject duplicate stored scopes',async()=>{
 const s=storage();const formal={schema:2,works:['work-a'],chats:[{chatId:'fictional-existing',workId:'work-a',documentRootId:A}],tasks:[{taskId:'fictional-task',workId:'work-a'}],pins:{'fictional-existing':[{documentId:A,kind:'document',blockId:null}]}};s.values.set('work-formal-v2',structuredClone(formal));const rooms=new RoomLinkStore(s,async()=>['work-a']);await rooms.linkRoom(work);await rooms.linkRoom(link());assert.deepEqual(s.values.get('work-formal-v2'),formal);
 const bad={schema:1,links:[link(),link()]};s.values.set('work-rooms-v1',bad);await assert.rejects(rooms.linkRoom(link(B)),/损坏|版本/);assert.deepEqual(s.values.get('work-rooms-v1'),bad);
});
