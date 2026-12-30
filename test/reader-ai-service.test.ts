import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,W,V,S,T} from './helpers/reader-ai-fixture.ts';
import {BridgeError} from '../src/bridge.ts';
test('real binding is Work-rooted; switching sources keeps the same authoritative session without local history replay',async()=>{const f=await fixture();const c=await f.ai.create(W,'serve-local');assert.equal(f.remote.get(c.id)!.documentRootId,W);assert.equal((await f.work.chatLink(c.id))!.workId,W);
 await f.ai.draft(W,c.id,'第一问');await f.ai.send(W,c.id,S,'document');await f.ai.draft(W,c.id,'第二问');await f.ai.send(W,c.id,T,'document');
 assert.equal(f.creates.length,1);assert.equal(f.calls.length,2);assert.equal(JSON.parse(f.calls[1].text).question,'第二问');assert.doesNotMatch(f.calls[1].system+f.calls[1].text,/第一问|合成回答/);assert.match(JSON.parse(f.calls[1].text).material.text,/source2/);assert.doesNotMatch(f.calls[1].system,/source2/);assert.equal((await f.ai.state(W)).chats[0].storedSessionId,'authoritative-'+c.id);assert.equal((await f.make().history(W,c.id)).length,4);assert.deepEqual((await f.ai.state(V)).chats,[]);
});
test('lost create acknowledgement recovers the same durable chatId and cannot allocate a second pending chat',async()=>{const f=await fixture();const save=f.storage.saveData;let fail=true;f.storage.saveData=async(k,v:any)=>{if(fail&&k.startsWith('reader-ai-')&&v.chats[0]?.bindingState==='pending'){fail=false;throw Error('synthetic write lost');}return save(k,v);};
 await assert.rejects(f.ai.create(W,'serve-local'));const id=(await f.store.read(W)).chats[0].id;await assert.rejects(f.ai.create(W,'serve-local'),/核对|恢复/);await f.make().recover(W,id);assert.equal((await f.store.read(W)).chats[0].bindingState,'pending');assert.deepEqual(f.creates,[id]);
});
test('uncertain send survives recreation, blocks repeat and recovers only after matching authoritative history',async()=>{const f=await fixture();const c=await f.ai.create(W,'serve-local');f.mode='unknown';await f.ai.draft(W,c.id,'只发一次');await f.ai.send(W,c.id,S,'document');
 assert.ok((await f.store.read(W)).chats[0].run);await assert.rejects(f.make().send(W,c.id,S,'document'),/核对|未决/);await f.make().recover(W,c.id);assert.ok((await f.store.read(W)).chats[0].run);assert.equal(f.calls.length,1);
 f.mode='complete';f.messages.get(c.id)!.push({id:'2',role:'assistant',content:'稍后完成'});await f.make().recover(W,c.id);assert.equal((await f.store.read(W)).chats[0].run,null);assert.deepEqual(await f.work.listPending(),[]);
});
test('remote identity drift or active Bridge changes cannot send to a different container',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'问');f.remote.get(c.id)!.documentRootId=V;await assert.rejects(f.ai.send(W,c.id,S,'document'),/身份|绑定/);assert.equal(f.calls.length,0);
 f.remote.get(c.id)!.documentRootId=W;f.config={bridgeUrl:'http://127.0.0.1:8783',capabilityToken:'synthetic-token'};await assert.rejects(f.ai.send(W,c.id,S,'document'),/连接|Bridge/);assert.equal(f.calls.length,0);
});
test('archive/restore/local-delete only change Reader visibility and preserve formal binding plus artifacts',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');f.data.set('synthetic-knowledge',{notes:'keep',map:'keep'});
 await f.ai.lifecycle(W,c.id,'archived');assert.equal((await f.ai.state(W)).activeChatId,null);await f.ai.lifecycle(W,c.id,'active');assert.equal((await f.ai.state(W)).activeChatId,c.id);await f.ai.lifecycle(W,c.id,'deleted-local');assert.ok(await f.work.chatLink(c.id));assert.ok(f.remote.has(c.id));assert.deepEqual(f.data.get('synthetic-knowledge'),{notes:'keep',map:'keep'});await assert.rejects(f.ai.select(W,c.id),/删除|可用/);
});
test('only owned run ticket may stop; accepted run remains unresolved until history verification',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await assert.rejects(f.ai.stop(W,c.id),/本次|运行/);let release!:()=>void;f.gate=()=>new Promise(r=>{release=r;});await f.ai.draft(W,c.id,'问');const sending=f.ai.send(W,c.id,S,'document');while(!release)await new Promise(r=>setImmediate(r));await f.ai.stop(W,c.id);assert.deepEqual(f.stops,[{id:c.id,runId:'owned-run'}]);release();await sending;});
test('known pre-admission refusal retains draft and clears only its own durable intent',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');f.mode='rejected';await f.ai.draft(W,c.id,'保留');await assert.rejects(f.ai.send(W,c.id,S,'document'));assert.equal((await f.store.read(W)).chats[0].run,null);assert.equal((await f.store.read(W)).chats[0].draft,'保留');assert.equal((await f.work.listPending()).length,0);});
test('refusal never transiently clears the unsent draft, even if an empty-draft write would fail',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'不能丢');const save=f.storage.saveData;f.storage.saveData=async(k,v:any)=>{if(k.startsWith('reader-ai-')&&v.chats[0]?.draft==='')throw Error('draft clear unavailable');return save(k,v);};f.mode='rejected';await assert.rejects(f.ai.send(W,c.id,S,'none'));assert.equal((await f.store.read(W)).chats[0].run,null);assert.equal((await f.store.read(W)).chats[0].draft,'不能丢');});
test('pre-submit source/view change keeps the draft and makes no upstream request',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'保存');await assert.rejects(f.ai.send(W,c.id,S,'document',async()=>{},()=>false),/切换/);assert.equal(f.calls.length,0);assert.equal((await f.store.read(W)).chats[0].draft,'保存');});
test('Bridge token change during streaming leaves a durable unknown instead of confirming an old response',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'原凭证');f.eventHook=()=>{f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'synthetic-new-token'};};await assert.rejects(f.ai.send(W,c.id,S,'none'),/配置/);assert.ok((await f.store.read(W)).chats[0].run);assert.equal(f.calls.length,1);assert.doesNotMatch(JSON.stringify([...f.data.values()]),/synthetic-new-token|synthetic-token/);});
test('lost create acknowledgement cannot recover onto a different pairing at the same URL',async()=>{const f=await fixture(),save=f.storage.saveData;let fail=true;f.storage.saveData=async(k,v:any)=>{if(fail&&k.startsWith('reader-ai-')&&v.chats[0]?.bindingState==='pending'){fail=false;throw Error('lost acknowledgement');}return save(k,v);};await assert.rejects(f.ai.create(W,'serve-local'));const id=(await f.ai.state(W)).chats[0].id;f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'different-synthetic-pairing'};f.chatReadHook=()=>{throw new BridgeError('missing on replacement',404,'chat_not_found');};await assert.rejects(f.make().recover(W,id),/配对|连接/);assert.equal(f.creates.length,1);});
test('connection catalog displayed under one pairing cannot create under another',async()=>{const f=await fixture();await f.ai.connections(W);f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'different-synthetic-pairing'};await assert.rejects(f.ai.create(W,'serve-local'),/配对|连接/);assert.equal(f.creates.length,0);});
test('revoked material after remote preflight is rechecked before any prompt submission',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'不能发送已撤销资料');f.chatReadHook=()=>{f.sourceAvailable=false;};await assert.rejects(f.ai.send(W,c.id,S,'document'),/撤销/);assert.equal(f.calls.length,0);assert.equal((await f.ai.state(W)).chats[0].draft,'不能发送已撤销资料');});
test('two independent Reader chats cannot promote to the same authoritative history',async()=>{const f=await fixture(),a=await f.ai.create(W,'serve-local'),b=await f.ai.create(W,'serve-local');for(const c of [a,b])Object.assign(f.remote.get(c.id)!,{state:'ready',storedSessionId:'synthetic-duplicate-session'});
 const results=await Promise.allSettled([f.ai.recover(W,a.id),f.make().recover(W,b.id)]);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal((await f.work.listChats(W)).filter(c=>c.storedSessionId==='synthetic-duplicate-session').length,1);
});
test('an identical foreign question cannot acknowledge an unknown send lacking an owned receipt',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'开头');await f.ai.send(W,c.id,S,'none');f.mode='unreceived';await f.ai.draft(W,c.id,'继续');await f.ai.send(W,c.id,S,'none');f.messages.get(c.id)!.push({id:'3',role:'user',content:'继续'},{id:'4',role:'assistant',content:'另一个客户端的回答'});f.mode='complete';await f.ai.recover(W,c.id);const state=(await f.ai.state(W)).chats[0];assert.ok(state.run);assert.equal(state.draft,'继续');assert.equal((await f.work.listPending()).length,1);});
test('malformed run:false is not idle authority',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');f.mode='unknown';await f.ai.draft(W,c.id,'问');await f.ai.send(W,c.id,S,'none');f.messages.get(c.id)!.push({id:'2',role:'assistant',content:'回答'});f.statusOverride={chatId:c.id,state:'ready',lastRunState:'complete',run:false};await assert.rejects(f.ai.recover(W,c.id),/状态/);assert.ok((await f.ai.state(W)).chats[0].run);});
test('late history cannot replace newer replies or recreate a deleted chat activity',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');await f.ai.draft(W,c.id,'第一轮');await f.ai.send(W,c.id,S,'none');let release!:(value:unknown)=>void,held:any,first=true;f.snapshotHook=async s=>{if(first){first=false;held=s;return new Promise(r=>{release=r;});}return s;};
 const old=f.ai.history(W,c.id);void old.catch(()=>{});while(!release)await new Promise(r=>setImmediate(r));await f.ai.draft(W,c.id,'第二轮');await f.ai.send(W,c.id,S,'none');assert.equal(f.ai.view(c.id).messages.length,4);release(held);await assert.rejects(old,/失效/);assert.equal(f.ai.view(c.id).messages.length,4);
 first=true;const late=f.ai.history(W,c.id);void late.catch(()=>{});release=undefined as any;while(!release)await new Promise(r=>setImmediate(r));await f.ai.lifecycle(W,c.id,'deleted-local');release(held);await assert.rejects(late,/失效|删除/);assert.equal(f.ai.view(c.id).messages.length,0);
});
test('unknown chat can be hidden locally while its pending intent, draft and canonical link survive',async()=>{const f=await fixture(),c=await f.ai.create(W,'serve-local');f.mode='unknown';await f.ai.draft(W,c.id,'未知问题');await f.ai.send(W,c.id,S,'none');const before=(await f.ai.state(W)).chats[0];await f.ai.lifecycle(W,c.id,'deleted-local');const after=(await f.ai.state(W)).chats[0];assert.equal(after.lifecycle,'deleted-local');assert.deepEqual(after.run,before.run);assert.equal(after.draft,before.draft);assert.ok(await f.work.chatLink(c.id));assert.equal((await f.work.listPending()).length,1);});

test('compact Reader cache keeps authoritative history, search and unverified pasted envelopes distinct',async()=>{
 const f=await fixture(),{id}=await f.ai.create(W,'serve-local');
 try{
  await f.ai.draft(W,id,'原文里有哪些观点？');
  await f.ai.send(W,id,S,'document');
  const original=f.calls[0].text;
  f.messages.get(id)!.push({id:'3',role:'system',content:'不参与显示分页'},{id:'4',role:'user',content:original});
  const history=await f.ai.history(W,id);
  assert.equal(history[0].content,original);
  history[1].content='修改返回值不影响历史';
  const page=f.ai.view(id,2);
  assert.equal(page.earlier,1);
  assert.deepEqual(page.messages.map(m=>m.content),['合成回答',original]);
  page.messages[0].content='修改视图也不影响历史';
  assert.deepEqual(f.ai.view(id).messages.map(m=>m.content),['原文里有哪些观点？','合成回答','不参与显示分页',original]);
  await f.ai.create(W,'serve-local');
  assert.deepEqual([...f.ai.localAnswers(id,S)],['合成回答']);
  assert.deepEqual([...f.ai.localAnswers(id,T)],[]);
 }finally{f.ai.dispose();}
});

test('私有连接更换监听端口后沿用原会话身份，仍拒绝不同配对',async()=>{
 const f=await fixture();
 const initial={bridgeUrl:'http://127.0.0.1:18782',capabilityToken:'synthetic-token'};
 f.config=initial;
 const chat=await f.ai.create(W,'serve-local');
 const moved={...initial,pairingOrigin:initial.bridgeUrl,bridgeUrl:'http://127.0.0.1:39881'};
 f.config=moved;
 await f.ai.draft(W,chat.id,'继续上次的阅读');
 await f.ai.send(W,chat.id,S,'document');
 assert.equal(f.creates.length,1);assert.equal(f.calls.length,1);
 f.config={...moved,capabilityToken:'different-token'};
 await f.ai.draft(W,chat.id,'留在本机');
 await assert.rejects(f.ai.send(W,chat.id,S,'document'),/配对/);
 assert.equal(f.calls.length,1);
});

for(const result of ['interrupted','failed'])test('确认中断或失败只解除锁定，保留原始草稿 '+result,async t=>{
 const f=await fixture();t.after(()=>f.ai.dispose());
 const {id}=await f.ai.create(W,'serve-local'),draft='  尚未收到回答  ';
 f.mode=result;
 await f.ai.draft(W,id,draft);
 await f.ai.send(W,id,S,'document');
 const chat=(await f.ai.state(W)).chats[0];
 assert.equal(chat.run,null);
 assert.equal(chat.draft,draft);
 assert.equal(f.calls.length,1);
 assert.match(f.ai.view(id).notice,/草稿.*不会自动重发/);
 assert.equal((await f.make().state(W)).chats[0].draft,draft);
});

test('重复点停止只提交一次，迟到的停止结果不覆盖后续提问',async t=>{
 const {ReaderAiService}=await import('../src/reader/ai-service.ts');
 const f=await fixture(),{id}=await f.ai.create(W,'serve-local');
 let started!:()=>void,release!:()=>void,finishStop!:()=>void,stops=0;
 const firstRunning=new Promise<void>(r=>{started=r;});
 const firstGate=new Promise<void>(r=>{release=r;});
 const stopGate=new Promise<void>(r=>{finishStop=r;});
 f.gate=()=>{started();return firstGate;};
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>({
  ...f.serviceOptions.client(config,root),
  async stopChat(){
   stops++;await stopGate;return {state:'interrupted' as const};
  }
 })});
 t.after(()=>{finishStop();release();ai.dispose();f.ai.dispose();});
 await ai.draft(W,id,'第一问');
 const sending=ai.send(W,id,S,'document');await firstRunning;
 const stopping=Promise.all([ai.stop(W,id),ai.stop(W,id)]);
 await new Promise(r=>setImmediate(r));release();await sending;
 await ai.draft(W,id,'第二问');await ai.send(W,id,S,'document');
 const previous=ai.view(id).notice;finishStop();await stopping;
 assert.equal(stops,1);
 assert.equal(ai.view(id).notice,previous);
 assert.equal(f.calls.length,2);
});
