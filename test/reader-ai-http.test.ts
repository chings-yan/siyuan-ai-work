import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {ReaderAiService} from '../src/reader/ai-service.ts';
import {ReaderAiStore} from '../src/reader/ai-store.ts';
import {adoptionDigest} from '../src/work/answer-adoption.ts';
import {WorkStore} from '../src/work/store.ts';
import type {ChatView,HermesHistorySnapshotMessage} from '../src/bridge.ts';

test('synthetic HTTP/SSE bridge exercises the production client: scoped headers, UTF-8, persistent history and local-only delete',async()=>{
 const W='20261120000000-work001',S='20261120000000-source1',token='synthetic-reader-validation-token';
 const rows=new Map<string,ChatView>(),messages=new Map<string,HermesHistorySnapshotMessage[]>(),seen:{method:string;path:string;root:unknown;body:any}[]=[];
 let drop=false;
 const server=createServer(async(req,res)=>{
  let raw='';for await(const b of req)raw+=b;const path=req.url!,body=raw?JSON.parse(raw):null;assert.equal(req.headers['x-siyuan-collab-token'],token);seen.push({method:req.method!,path,root:req.headers['x-siyuan-document-root'],body});
  const json=(v:unknown,code=200)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(v));};
  if(path==='/connections'){json({data:[{id:'serve-local',kind:'serve',displayName:'合成测试',state:'ready',profile:'default',installId:'synthetic-install'}]});return;}
  if(path==='/chats'){const id=body.chat_id;if(!rows.has(id)){rows.set(id,{chatId:id,connectionId:body.connection_id,documentRootId:W,kind:'serve',profile:'default',installId:'synthetic-install',storedSessionId:null,title:body.title,state:'pending'});messages.set(id,[]);}json({chat:rows.get(id)});return;}
  const match=/^\/chats\/([^/]+)(.*)$/.exec(path);assert.ok(match);const id=match[1],route=match[2],chat=rows.get(id)!,history=messages.get(id)!;
  if(!route){json({chat});return;}
  if(route==='/status'){json({chatId:id,state:chat.state,lastRunState:drop?'unknown':'complete',...(drop?{run:{state:'unknown',isOwner:false}}:{})});return;}
  if(route==='/messages/snapshot'){const {chatId,documentRootId,connectionId,kind,profile,storedSessionId,installId}=chat;json({snapshot:{schemaVersion:1,complete:true,completeness:'display-history',consistency:'two-complete-reads-match',source:{chatId,documentRootId,connectionId,kind,profile,storedSessionId,installId},messages:history}});return;}
  if(route==='/chat/stream'){
   chat.state='ready';chat.storedSessionId='stored-'+id;history.push({id:String(history.length+1),role:'user',content:body.message});
   res.writeHead(200,{'Content-Type':'text/event-stream'});
   const frames=`event: run.started\ndata: ${JSON.stringify({runId:'synthetic-owned-run',userRowId:history.length})}\n\nevent: message.delta\ndata: {"delta":"合成中文🌍回答"}\n\n`+(drop?'':`event: run.completed\ndata: {"text":"合成中文🌍回答"}\n\n`);
   if(!drop)history.push({id:String(history.length+1),role:'assistant',content:'合成中文🌍回答'});
   const bytes=Buffer.from(frames);for(let i=0;i<bytes.length;i+=2)res.write(bytes.subarray(i,i+2));res.end();return;
  }
  json({},404);
 });
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const data=new Map<string,unknown>(),storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}},work=new WorkStore(storage);await work.registerWork(W);
 const options={store:new ReaderAiStore(storage,async(_id,run)=>run()),work:work.checkedChatPort(storage),pending:work.pendingPort(storage),config:()=>({bridgeUrl:`http://127.0.0.1:${(server.address() as AddressInfo).port}`,capabilityToken:token}),context:{capture:async()=>({kind:'document' as const,documentId:S,title:'合成原文',text:'授权原文事实，不包含笔记',digest:await adoptionDigest('授权原文事实，不包含笔记')}),revalidate:async()=>{}}};
 const ai=new ReaderAiService(options);
 try{
  const c=await ai.create(W,'serve-local');await ai.draft(W,c.id,'第一轮');await ai.send(W,c.id,S,'document');assert.equal(ai.view(c.id).messages[1].content,'合成中文🌍回答');
  const restarted=new ReaderAiService(options);assert.equal((await restarted.history(W,c.id)).length,2);drop=true;await restarted.draft(W,c.id,'第二轮');await restarted.send(W,c.id,S,'document');assert.ok((await ai.state(W)).chats[0].run);await assert.rejects(restarted.send(W,c.id,S,'document'),/未决/);
  drop=false;messages.get(c.id)!.push({id:'4',role:'assistant',content:'断流后合成完成'});await restarted.recover(W,c.id);await restarted.lifecycle(W,c.id,'deleted-local');restarted.dispose();
  const requests=seen.filter(x=>x.path.endsWith('/chat/stream'));assert.equal(requests.length,2);assert.equal(JSON.parse(requests[1].body.message).question,'第二轮');assert.equal(JSON.parse(requests[1].body.message).material.text,'授权原文事实，不包含笔记');assert.doesNotMatch(requests[1].body.system_message,/授权原文事实/);assert.deepEqual(Object.keys(requests[1].body).sort(),['message','system_message']);assert.doesNotMatch(requests[1].body.system_message,/第一轮/);
  assert.ok(seen.filter(x=>x.path!=='/connections').every(x=>x.root===W));assert.equal(seen.filter(x=>x.method==='DELETE').length,0);assert.equal(rows.size,1);assert.doesNotMatch(JSON.stringify([...data.values()]),new RegExp(token));
 }finally{ai.dispose();server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));}
});
