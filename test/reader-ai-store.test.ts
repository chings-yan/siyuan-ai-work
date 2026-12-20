import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderAiStore,type ReaderAiChat} from '../src/reader/ai-store.ts';
const W='20261120000000-work001',V='20261120000000-work002';
export function chat():ReaderAiChat{return {id:'1eeb9e80-633e-456d-a8bf-cfc56b9d3662',title:'阅读问答',origin:'http://127.0.0.1:8782',pairingNamespace:'bridge:'+'a'.repeat(64),connection:{id:'serve-local',kind:'serve',displayName:'Hermes',profile:'default',installId:'install-synthetic',state:'ready'},storedSessionId:null,bindingState:'creating',lifecycle:'active',draft:'',lastScope:null,run:null};}
function fixture(){const data=new Map<string,unknown>();const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};const make=()=>new ReaderAiStore(storage,async(_id,run)=>run());return {data,storage,make,store:make()};}
test('Reader chat drafts and local lifecycle survive reopening and remain Work-scoped',async()=>{
 const f=fixture();await f.store.mutate(W,s=>{s.chats.push(chat());s.activeChatId=s.chats[0].id;});
 await f.store.mutate(W,s=>{s.chats[0].draft='尚未发送';s.chats[0].lifecycle='archived';s.activeChatId=null;});
 assert.equal((await f.make().read(W)).chats[0].draft,'尚未发送');assert.deepEqual((await f.store.read(V)).chats,[]);
 await f.store.mutate(W,s=>{s.chats[0].lifecycle='active';s.activeChatId=s.chats[0].id;});
 await f.store.mutate(W,s=>{s.chats[0].lifecycle='deleted-local';s.chats[0].draft='';s.activeChatId=null;});
 assert.equal((await f.make().read(W)).chats[0].id,chat().id);assert.equal(f.data.size,1);
});
test('malformed schema, duplicate chat IDs, foreign active ID, and credentials fail closed',async()=>{
 const f=fixture();f.data.set('reader-ai-v1-'+W,{schemaVersion:99,workId:W});const before=structuredClone(f.data.get('reader-ai-v1-'+W));
 await assert.rejects(f.store.mutate(W,()=>{}),/损坏|无效/);assert.deepEqual(f.data.get('reader-ai-v1-'+W),before);f.data.clear();
 for(const change of [(s:any)=>s.chats.push(chat(),chat()),(s:any)=>s.activeChatId=chat().id,(s:any)=>{s.chats.push({...chat(),token:'synthetic-do-not-persist'});}])await assert.rejects(f.store.mutate(W,change),/损坏|无效/);
 assert.equal(f.data.size,0);
});
test('write acknowledgement must match readback; sequential mutations preserve both updates',async()=>{
 const f=fixture();await Promise.all([f.store.mutate(W,s=>{s.chats.push(chat());}),f.store.mutate(W,s=>{s.chats[0].draft='new draft';})]);assert.equal((await f.store.read(W)).chats[0].draft,'new draft');
 f.storage.saveData=async()=>{};await assert.rejects(f.store.mutate(W,s=>{s.chats[0].draft='lost';}),/读回/);
});
test('selected context persists its block identity and digest without retaining the article text',async()=>{
 const f=fixture(),meta={kind:'selection' as const,documentId:'20261120000000-source1',blockId:'20261120000000-block01',title:'合成原文',digest:'c'.repeat(64)};
 await f.store.mutate(W,s=>{s.chats.push({...chat(),lastScope:meta});});
 assert.deepEqual((await f.make().read(W)).chats[0].lastScope,meta);
 for(const bad of [{...meta,text:'多余正文'},{...meta,blockId:undefined},{...meta,blockId:meta.documentId},{...meta,kind:'document'},{...meta,kind:'none',documentId:null,digest:null}]) {
  await assert.rejects(f.store.mutate(W,s=>{s.chats[0].lastScope=bad as any;}),/无效|损坏/);
 }
 assert.deepEqual((await f.make().read(W)).chats[0].lastScope,meta);
});

test('completed writer tails release caller data without losing a queued successor',async()=>{
  const {store}=fixture();
  const queue=(store as unknown as {queues:Map<string,Promise<void>>}).queues;
  const payload=chat();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>release=resolve);
  const first=store.mutate(W,state=>{state.chats.push(payload);return payload;});
  const second=store.mutate(W,async state=>{await gate;state.chats[0].draft='updated';});
  const tail=queue.get(W)!;
  assert.equal(await first,payload);
  assert.equal(queue.get(W),tail);
  release();await second;
  assert.equal(queue.size,0);
  assert.equal((await store.read(W)).chats[0].draft,'updated');
  await assert.rejects(store.mutate(W,()=>{throw Error('fail');}),/fail/);
  assert.equal(queue.size,0);
});
