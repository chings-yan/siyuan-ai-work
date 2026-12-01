import test from 'node:test';
import assert from 'node:assert/strict';
import {WorkStore,type ChatLink} from '../src/work/store.ts';
const W='20261120000000-work001';
const link:ChatLink={chatId:'chat-synthetic',workId:W,documentRootId:W,connectionId:'serve-local',adapter:'serve',profile:'default',installId:'synthetic-install',storedSessionId:null,title:'合成会话',state:'pending'};
test('Reader canonical port refuses cached fallback and rechecks identity inside queued writes',async()=>{
 const data=new Map<string,unknown>();const raw={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};const work=new WorkStore(raw);await work.registerWork(W);
 let fail=false,current=true;const checked={loadData:async(k:string)=>{if(fail)throw Error('native unavailable');const value=await raw.loadData(k);current=false;return value;},saveData:raw.saveData};
 const port=work.checkedChatPort(checked);await assert.rejects(port.linkChat(link,()=>{if(!current)throw Error('pairing changed');}),/pairing changed/);assert.equal(await work.chatLink(link.chatId),null);
 fail=true;await assert.rejects(port.listWorks(),/native unavailable/);await assert.rejects(port.chatLink(link.chatId),/native unavailable/);
});
test('Reader checked canonical writes share the existing Work mutation queue and require readback',async()=>{
 const data=new Map<string,unknown>();const raw={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};const work=new WorkStore(raw);await work.registerWork(W);const port=work.checkedChatPort(raw);
 await Promise.all([port.linkChat(link),work.registerWork('20261120000000-work002')]);assert.equal((await port.listWorks()).length,2);assert.deepEqual(await port.chatLink(link.chatId),link);
 raw.saveData=async()=>{};await assert.rejects(port.confirmChatSession(link,'synthetic-stored'),/读回/);
});

test('checking Work membership for reading AI settings leaves a legacy-only namespace byte-for-byte intact',async()=>{
 const legacy={schema:1,works:[W],chats:[],tasks:[],pins:{}};
 const writes:string[]=[];
 const storage={loadData:async(key:string)=>key==='work-formal-v1'?structuredClone(legacy):undefined,saveData:async(key:string)=>{writes.push(key);}};
 const port=new WorkStore(storage).checkedChatPort(storage);
 assert.deepEqual(await port.listWorks(),[W]);
 assert.deepEqual(writes,[]);
});
