import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {ReaderAiService} from '../src/reader/ai-service.ts';
import type {ChatView} from '../src/bridge.ts';
import {fixture,W,S,T,V} from './helpers/reader-ai-fixture.ts';
import type {HermesBotRoomPort} from '../src/work/hermes-bot-room-panel.ts';

const until=async(condition:()=>boolean)=>{
 const end=Date.now()+3000;
 while(!condition()&&Date.now()<end)await new Promise(r=>setTimeout(r,5));
 assert.ok(condition());
};
async function lab(t:TestContext,botRooms?:(workId:string,current:()=>boolean,signal:AbortSignal)=>HermesBotRoomPort){
 const f=await fixture(),binds:string[]=[],reads:string[]=[],ids:string[]=[];
 const candidates=[{id:'ext-1',title:'阅读教练 <img src=x>',message_count:2},{id:'ext-2',title:'阅读教练 <img src=x>',message_count:8}];
 let loseReceipt=false;
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,botRooms,client:(config,root)=>({
   ...f.serviceOptions.client(config,root),
   listCandidates:async(connectionId:string)=>{reads.push(connectionId);return {data:candidates};},
   listChats:async()=>({data:[...f.remote.values()].filter(row=>row.documentRootId===root)}),
   bindChat:async(chatId:string,connectionId:string,storedSessionId:string,title:string)=>{
     binds.push(storedSessionId);ids.push(chatId);
     const chat:ChatView={chatId,connectionId,storedSessionId,title,kind:'serve',installId:f.connection.installId,profile:'default',documentRootId:root,state:'ready'};
     f.remote.set(chatId,chat);f.messages.set(chatId,[{id:'1',role:'user',content:'怎样读这一章？'},{id:'2',role:'assistant',content:'已有会话的回答 '+storedSessionId}]);
     if(loseReceipt)throw Error('没有收到回执');
     return {chat};
   }
 })});
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
 let visible=true;
 const scope={sourceId:S,workId:W};
 const mount=()=>new ReaderAiPanel({element:root,workId:scope.workId,service:ai,isVisible:()=>visible,source:()=>({id:scope.sourceId,title:'原文'})});
 let panel:ReaderAiPanel|undefined;
 t.after(()=>{panel?.dispose();ai.dispose();f.ai.dispose();dom.window.close();});
 const el=(sel:string)=>root.querySelector<HTMLButtonElement>(sel)!;
 const start=async(show=true)=>{panel?.dispose();visible=show;panel=mount();if(show)await until(()=>!el('[data-reader-ai-new]').disabled);};
 const reveal=()=>{visible=true;panel?.visibilityChanged();};
 const hide=()=>{visible=false;panel?.visibilityChanged();};
 const choice=(await ai.connections(W))[0];
 return {ai,f,binds,reads,ids,dom,root,el,start,reveal,hide,scope,candidates,choice,set loseReceipt(v:boolean){loseReceipt=v;}};
}
test('hiding the Reader releases the directory and resumes its search, filter, page and scroll without binding or sending',async t=>{
 const signals:AbortSignal[]=[];
 const h=await lab(t,(_work,_current,signal)=>{
  signals.push(signal);
  return {listLinked:async()=>[],discover:async()=>[],link:async()=>assert.fail(),unlink:async()=>assert.fail(),
   open:async()=>assert.fail(),send:async()=>assert.fail()};
 });
 for(let i=0;i<40;i++)h.candidates.push({id:'match-'+i,title:'阅读位置 '+i,message_count:1});
 await h.start();await until(()=>!!h.el('[data-reader-ai-bind]'));
 const search=h.el('[data-reader-ai-search]');
 search.value='阅读位置';search.dispatchEvent(new h.dom.window.Event('input'));
 h.el('[data-reader-ai-filter="chat"]').click();
 h.el('.reader-ai-results > button').click();
 const results=h.el('.reader-ai-results');
 results.scrollTop=937;results.dispatchEvent(new h.dom.window.Event('scroll'));
 results.scrollTop=0; // display:none can make scrollTop return zero before visibilityChanged.
 h.hide();h.hide();
 assert.equal(signals[0].aborted,true);assert.equal(h.el('[data-reader-ai-search]'),null);
 h.candidates.push({id:'match-new',title:'阅读位置 新消息',message_count:1});
 h.reveal();await until(()=>!!h.el('[data-reader-ai-bind]'));
 assert.notEqual(h.el('[data-reader-ai-search]'),search);
 assert.equal(h.el('[data-reader-ai-search]').value,'阅读位置');
 assert.equal(h.el('[data-reader-ai-filter="chat"]').getAttribute('aria-pressed'),'true');
 assert.equal(h.root.querySelectorAll('[data-reader-ai-bind]').length,41);
 assert.equal(h.el('.reader-ai-results').scrollTop,937);
 assert.equal(h.reads.length,2);assert.deepEqual(h.binds,[]);assert.deepEqual(h.f.calls,[]);
 assert.doesNotMatch(JSON.stringify([...h.f.data.values()]),/阅读位置/);
});
test('a manually opened search survives hiding over an active chat, but returning to the chat dismisses it',async t=>{
 const h=await lab(t);const chat=await h.ai.create(W,h.choice.id);await h.start();
 h.el('[data-reader-ai-existing]').click();await until(()=>!!h.el('[data-reader-ai-bind]'));
 h.el('[data-reader-ai-search]').value='ext-2';h.hide();h.reveal();
 await until(()=>!!h.el('[data-reader-ai-bind]'));
 assert.equal(h.el('[data-reader-ai-search]').value,'ext-2');
 assert.equal(h.root.querySelectorAll('[data-reader-ai-bind]').length,1);
 h.el('[data-reader-ai-existing]').click();await until(()=>!h.el('[data-reader-ai-search]'));
 h.hide();h.reveal();await until(()=>!h.el('[data-reader-ai-refresh]').disabled);
 assert.equal(h.el('[data-reader-ai-search]'),null);assert.equal(h.el('[data-reader-ai-chat]').value,chat.id);
});
test('new input while rechecking a suspended directory wins over the previous search',async t=>{
 const h=await lab(t);await h.start();await until(()=>!!h.el('[data-reader-ai-bind]'));
 h.el('[data-reader-ai-search]').value='ext-1';h.hide();
 const catalog=h.ai.connectionCatalog.bind(h.ai);
 let release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 h.ai.connectionCatalog=async work=>{await held;return catalog(work);};
 try{
  h.reveal();const input=h.el('[data-reader-ai-search]');
  assert.equal(input.value,'');assert.equal(h.reads.length,1);
  input.value='ext-2';input.dispatchEvent(new h.dom.window.Event('input'));
  release();await until(()=>!!h.el('[data-reader-ai-bind]'));
  assert.equal(h.el('[data-reader-ai-search]').value,'ext-2');
  assert.equal(h.root.querySelectorAll('[data-reader-ai-bind]').length,1);
  assert.equal(h.reads.length,2);
 }finally{release();}
});
test('a suspended query never crosses sources, workspaces or a replaced pairing',async t=>{
 const h=await lab(t);await h.start();await until(()=>!!h.el('[data-reader-ai-bind]'));
 h.el('[data-reader-ai-search]').value='私密搜索';h.hide();h.scope.sourceId=T;h.reveal();
 await until(()=>!!h.el('[data-reader-ai-bind]'));assert.equal(h.el('[data-reader-ai-search]').value,'');
 h.el('[data-reader-ai-search]').value='旧配对';h.hide();
 h.f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'replacement'};h.reveal();
 await until(()=>!h.el('[data-reader-ai-refresh]').disabled);
 assert.equal(h.el('[data-reader-ai-search]').value,'');assert.equal(h.reads.length,2);
 const select=h.el('[data-reader-ai-connection]');select.value=h.choice.id;select.dispatchEvent(new h.dom.window.Event('change'));
 await until(()=>!!h.el('[data-reader-ai-bind]'));assert.equal(h.el('[data-reader-ai-search]').value,'');
 h.el('[data-reader-ai-search]').value='新配对';h.hide();h.scope.workId=V;await h.start();
 await until(()=>!!h.el('[data-reader-ai-bind]'));assert.equal(h.el('[data-reader-ai-search]').value,'');
});
test('Reader can discover and bind a selected Hermes conversation inline without creating a thread or sending material',async t=>{
 const h=await lab(t);await h.start(false);
 await new Promise(r=>setTimeout(r,15));assert.deepEqual(h.reads,[]);
 h.reveal();
 await until(()=>h.root.querySelectorAll('[data-reader-ai-bind]').length===2);
 assert.equal(h.root.querySelector('img'),null);assert.deepEqual(h.binds,[]);
 const search=h.root.querySelector<HTMLInputElement>('[data-reader-ai-search]')!;
 search.value='ext-2';search.dispatchEvent(new h.dom.window.Event('input'));
 assert.equal(h.root.querySelectorAll('[data-reader-ai-bind]').length,1);
 h.el('[data-reader-ai-bind]').click();
 await until(()=>h.el('[data-reader-ai-history]').textContent!.includes('已有会话的回答 ext-2'));
 const id=h.ids[0];
 assert.equal((await h.ai.state(W)).activeChatId,id);
 assert.equal((await h.f.work.chatLink(id))!.storedSessionId,'ext-2');
 assert.equal((await h.ai.state(V)).chats.length,0);
 assert.ok(!JSON.stringify([...h.f.data.values()]).includes('已有会话的回答'));
 await h.start();assert.equal(h.el('[data-reader-ai-chat]').value,id);
 assert.deepEqual(h.binds,['ext-2']);assert.deepEqual(h.f.calls,[]);assert.deepEqual(h.f.creates,[]);
});
test('a lost bind response reuses the exact remote link, preserving other drafts, archived state and Work ownership',async t=>{
 const h=await lab(t),live=()=>true,old=await h.ai.create(W,h.choice.id);
 await h.ai.draft(W,old.id,'我的草稿');h.loseReceipt=true;
 await assert.rejects(h.ai.bindExisting(W,h.choice,'ext-1',live));
 assert.equal((await h.ai.state(W)).activeChatId,old.id);
 h.loseReceipt=false;
 const c=await h.ai.bindExisting(W,h.choice,'ext-1',live);assert.equal(c.id,h.ids[0]);
 await h.ai.lifecycle(W,c.id,'archived');
 const archived=await h.ai.bindExisting(W,h.choice,'ext-1',live);
 assert.equal(archived.lifecycle,'archived');assert.equal((await h.ai.state(W)).activeChatId,old.id);
 assert.equal((await h.ai.state(W)).chats[0].draft,'我的草稿');
 await assert.rejects(h.ai.bindExisting(V,h.choice,'ext-1',live));
 await assert.rejects(h.ai.bindExisting(W,h.choice,'ext-2',()=>false));
 await assert.rejects(h.ai.bindExisting(W,h.choice,'missing',live));
 h.f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'replacement'};
 await assert.rejects(h.ai.bindExisting(W,h.choice,'ext-2',live));
 assert.deepEqual(h.binds,['ext-1']);assert.deepEqual(h.f.calls,[]);
});
test('Reader discovers the local book club, explicitly links it to this Work, opens its history and returns to the reading draft',async t=>{
 const room={name:'读书小组',ref:{roomId:'room1',profile:'default',connectionId:'hermes-local',installId:'fixture',authorityGatewayId:'gateway',authorityEpoch:1,accessId:'a'.repeat(64)}};
 let linked=false,opened=0,discoveries=0;
 const h=await lab(t,(workId,current,signal)=>{
  assert.equal(workId,W);assert.ok(current()&&!signal.aborted);
  return {
   listLinked:async()=>linked?[room]:[],discover:async()=>{discoveries++;return [room];},
   link:async r=>{assert.equal(r.name,room.name);linked=true;},unlink:async()=>{linked=false;},send:async()=>assert.fail('no automatic send'),
   open:async()=>{opened++;assert.ok(linked);return {room:{...room,members:[]},events:[{id:'e1',seq:1,kind:'message.member',text:'你认为关键证据是什么？',author:'阅读教练',createdAt:1}],historyTruncated:false,canSend:false,pending:null};}
  };
 });
 const c=await h.ai.create(W,h.choice.id);await h.start();
 const draft=h.root.querySelector<HTMLTextAreaElement>('[data-reader-ai-draft]')!;draft.value='别丢草稿';draft.dispatchEvent(new h.dom.window.Event('input'));
 assert.equal(discoveries,0);assert.equal(h.el('[data-reader-ai-rooms]').getAttribute('aria-label'),'管理 Hermes 群聊');h.el('[data-reader-ai-rooms]').click();
 await until(()=>!!h.el('[data-bot-room-action=link]'));assert.equal(linked,false);assert.equal(opened,0);
 assert.match(h.el('[data-hermes-bot-rooms]').textContent!,/读书小组/);
 h.el('[data-bot-room-action=link]').click();
 await until(()=>!!h.el('[data-bot-room-history]'));assert.match(h.el('[data-bot-room-history]').textContent!,/关键证据/);
 h.el('[data-bot-room-action=close]').click();
 assert.equal(h.root.querySelector('[data-hermes-bot-rooms]'),null);assert.equal(draft.value,'别丢草稿');
 assert.equal((await h.ai.state(W)).activeChatId,c.id);assert.equal((await h.ai.state(W)).chats[0].draft,'别丢草稿');
 assert.deepEqual(h.f.calls,[]);
});
test('if only archives remain, offer their titles immediately; failure to read a transcript is retryable, not an empty chat',async t=>{
 const h=await lab(t);
 const c=await h.ai.bindExisting(W,h.choice,'ext-1',()=>true);
 await h.ai.lifecycle(W,c.id,'archived');
 let reads=0;
 h.f.snapshotHook=async s=>{if(++reads===1)throw Error('暂时断开');return s;};
 await h.start();
 await until(()=>!!h.el('[data-reader-ai-bind]'));
 assert.match(h.el('[data-reader-ai-existing]').textContent!,/已归档/);
 h.el('[data-reader-ai-existing]').click();
 await until(()=>!h.root.querySelector('.reader-ai-home')!.hasAttribute('hidden'));
 assert.ok(h.el('[data-reader-ai-open-archived]'));
 assert.match(h.el('[data-reader-ai-history]').textContent!,/阅读教练/);
 assert.ok(h.el('.reader-ai-session details').hidden);assert.equal(reads,0);
 h.el('[data-reader-ai-open-archived]').click();
 await until(()=>!!h.el('[data-reader-ai-retry-history]'));
 assert.doesNotMatch(h.el('[data-reader-ai-history]').textContent!,/提一个问题|先创建/);
 assert.ok(h.el('.reader-ai-composer').hidden);
 h.el('[data-reader-ai-retry-history]').click();
 await until(()=>h.el('[data-reader-ai-history]').textContent!.includes('已有会话的回答'));
 assert.equal((await h.ai.state(W)).chats[0].lifecycle,'archived');
 assert.equal(reads,2);assert.deepEqual(h.binds,['ext-1']);assert.deepEqual(h.f.calls,[]);
 h.el('[data-reader-ai-restore]').click();
 await until(()=>!h.el('.reader-ai-composer').hidden);
 assert.equal((await h.ai.state(W)).activeChatId,c.id);
});

test('the production Bridge can list, bind, verify and reopen a Desktop chat without creating a session or running the model',async t=>{
 const {mkdtemp,rm}=await import('node:fs/promises'),{join}=await import('node:path'),{tmpdir}=await import('node:os');
 // @ts-expect-error Built-in Bridge implementation accepts a local Gateway.
 const {createBridgeServer}=await import('../scripts/bridge.mjs');
 const dir=await mkdtemp(join(tmpdir(),'reader-existing-')),capability='c'.repeat(64);
 const calls:string[]=[],messages=[{row_id:7,role:'user',text:'我在 Hermes 提过的问题'},{row_id:8,role:'assistant',text:'从证据出发'}];
 const localGateway={
  connection:{id:'hermes-local',kind:'serve',profile:'default'},probe:async()=>({state:'ready',installId:'installation'}),
  open:async(install:string)=>{
   assert.equal(install,'installation');
   return {client:{list:async()=>({sessions:[{id:'stored-desktop',title:'我在读的书'}]}),
    history:async(id:string)=>{assert.equal(id,'stored-desktop');return {count:2,messages,snapshotRecords:messages};}}};
  }
 };
 const {server}=createBridgeServer({capability,localGateway,connections:{connections:[]},bindingsFile:join(dir,'test.json')});
 server.on('request',(r:{url:string;method:string})=>calls.push(r.method+' '+r.url));
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));await rm(dir,{recursive:true,force:true});});
 const f=await fixture(),config=()=>({bridgeUrl:'http://127.0.0.1:'+server.address().port,capabilityToken:capability});
 const make=()=>new ReaderAiService({...f.serviceOptions,store:f.store,config,client:undefined});
 const first=make(),second=make();t.after(()=>{first.dispose();second.dispose();f.ai.dispose();});
 const choice=(await first.connections(W))[0];
 assert.equal(choice.id,'hermes-local');
 const {rows}=await first.existingSessions(W,choice);
 assert.equal(rows[0].title,'我在读的书');
 assert.deepEqual(calls,['GET /connections','GET /connections/hermes-local/sessions']);
 const c=await first.bindExisting(W,choice,rows[0].id,()=>true);
 assert.equal((await first.history(W,c.id))[1].content,'从证据出发');
 const reopened=await second.bindExisting(W,choice,rows[0].id,()=>true);
 assert.equal(reopened.id,c.id);
 assert.equal((await second.history(W,c.id))[0].content,'我在 Hermes 提过的问题');
 assert.deepEqual(calls.filter(c=>!c.startsWith('GET ')),['POST /chats/bind']);
 assert.equal((await f.work.listChats(W)).length,1);
});

test('explicit refresh also reloads the open Desktop directory, but returning focus does not trigger another list read',async t=>{
 const h=await lab(t);await h.start();
 await until(()=>!!h.el('[data-reader-ai-bind]'));
 h.dom.window.dispatchEvent(new h.dom.window.Event('focus'));
 await until(()=>!h.el('[data-reader-ai-refresh]').disabled);
 assert.equal(h.reads.length,1);
 h.el('[data-reader-ai-refresh]').click();await until(()=>h.reads.length===2&&!!h.el('[data-reader-ai-bind]'));
 assert.equal(h.reads.length,2);
 assert.deepEqual(h.binds,[]);assert.deepEqual(h.f.calls,[]);
});

test('long client chats show the latest exchange first and keep earlier messages available without another history request',async t=>{
 const h=await lab(t);
 const first=await h.ai.bindExisting(W,h.choice,'ext-1',()=>true);
 h.f.messages.set(first.id,Array.from({length:171},(_,i)=>({id:String(i+1),role:i%3===0?'system':i%2?'user':'assistant',content:'记录 '+(i+1)+'。'})));
 let reads=0;h.f.snapshotHook=async s=>{reads++;return s;};
 await h.start();const log=h.el('[data-reader-ai-history]');
 await until(()=>log.textContent!.includes('记录 171。'));
 assert.ok(log.querySelectorAll('article').length<=60);
 assert.doesNotMatch(log.textContent!,/记录 2。/);
 h.el('[data-reader-ai-earlier]').click();await until(()=>log.textContent!.includes('记录 2。'));
 assert.equal(log.querySelectorAll('article').length,114);assert.doesNotMatch(log.textContent!,/记录 1。/);
 assert.equal(h.el('[data-reader-ai-earlier]'),null);assert.equal(reads,1);
 assert.equal(h.ai.view(first.id).messages.length,171);assert.deepEqual(h.f.calls,[]);
});

const team=(name:string,id:string)=>({name,memberCount:3,ref:{roomId:id,profile:'default',connectionId:'serve-local',installId:'synthetic-install',authorityGatewayId:'g',authorityEpoch:1,accessId:'c'.repeat(64)}});
test('one search finds chats and reading groups, opens the chosen room and prioritizes linked discussions on return',async t=>{
 const group=team('阅读教练的小组','alpha'),stranger=team('其他设备','beta');
 stranger.ref.installId='another-install';
 let linked=false,opened=0,reads=0;
 const h=await lab(t,()=>({
  listLinked:async()=>linked?[group]:[],discover:async()=>{reads++;return [group,stranger];},
  link:async r=>{assert.equal(r.ref.roomId,'alpha');linked=true;},unlink:async()=>assert.fail('unexpected unlink'),
  open:async r=>{opened++;assert.ok(linked);return {room:{...r,members:[]},events:[{id:'event',seq:1,kind:'message.member',text:'讨论内容',author:'教练',createdAt:1}],historyTruncated:false,canSend:false,pending:null};},
  send:async()=>assert.fail('unexpected send')
 }));
 await h.start();await until(()=>!!h.el('[data-reader-ai-enter-room]')&&!!h.el('[data-reader-ai-bind]'));
 const input=h.root.querySelector<HTMLInputElement>('[data-reader-ai-search]')!;
 assert.equal(h.root.querySelectorAll('[data-reader-ai-enter-room]').length,1);
 assert.doesNotMatch(h.root.innerHTML,/其他设备|cccccccccccc/);
 input.value='阅读教练';input.dispatchEvent(new h.dom.window.Event('input'));
 assert.equal(h.root.querySelectorAll('[role=listitem]').length,3);
 h.el('[data-reader-ai-filter="group"]').click();
 assert.equal(h.root.querySelectorAll('[role=listitem]').length,1);
 h.el('[data-reader-ai-filter="all"]').click();
 assert.equal(reads,1);assert.equal(h.reads.length,1);assert.equal(opened,0);assert.equal(linked,false);
 h.el('[data-reader-ai-enter-room]').click();
 await until(()=>!!h.el('[data-bot-room-history]'));assert.equal(opened,1);
 h.el('[data-bot-room-action=close]').click();
 await until(()=>!!h.el('[data-reader-ai-enter-room]')&&!!h.el('[data-reader-ai-bind]'));
 assert.match(h.el('[role=listitem]').textContent!,/阅读教练的小组/);assert.match(h.el('[data-reader-ai-enter-room]').textContent!,/打开群聊/);
 assert.deepEqual(h.binds,[]);assert.deepEqual(h.f.calls,[]);assert.deepEqual(h.f.creates,[]);
});

test('slow or failing room discovery never blocks private results, loses a draft, or exposes a stale room',async t=>{
 let reject!:(reason:Error)=>void;
 const h=await lab(t,()=>({
  listLinked:async()=>[],discover:()=>new Promise((_,fail)=>{reject=fail;}),
  link:async()=>assert.fail(),unlink:async()=>assert.fail(),open:async()=>assert.fail(),send:async()=>assert.fail()
 }));
 const c=await h.ai.create(W,h.choice.id);await h.ai.draft(W,c.id,'继续追问');
 await h.start();assert.deepEqual(h.reads,[]);
 h.el('[data-reader-ai-existing]').click();
 await until(()=>!!h.el('[data-reader-ai-bind]'));
 reject(Error('gateway details should stay private'));
 await until(()=>h.el('.reader-ai-directory-status').textContent!.includes('群聊暂不可用'));
 assert.doesNotMatch(h.root.innerHTML,/gateway details/);
 const input=h.el('[data-reader-ai-search]');
 input.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 await until(()=>!h.el('[data-reader-ai-search]'));
 assert.equal(h.el('[data-reader-ai-draft]').value,'继续追问');assert.deepEqual(h.f.calls,[]);
});

test('a slow directory check never flashes the archive page or closes search while the user types',async t=>{
 const h=await lab(t);
 const chat=await h.ai.bindExisting(W,h.choice,'ext-1',()=>true);
 await h.ai.lifecycle(W,chat.id,'archived');
 const inspect=h.ai.connectionCatalog.bind(h.ai);
 let release!:()=>void;
 const wait=new Promise<void>(r=>{release=r;});
 h.ai.connectionCatalog=async work=>{await wait;return inspect(work);};
 await h.start(false);h.reveal();
 try{
  await until(()=>!!h.el('[data-reader-ai-open-archived]'));
  assert.equal(h.el('.reader-ai-home').hidden,true);
  assert.equal(h.el('.reader-ai-directory').hidden,false);
  const input=h.root.querySelector<HTMLInputElement>('[data-reader-ai-search]')!;
  assert.equal(input.disabled,false);
  input.value='ext-2';input.dispatchEvent(new h.dom.window.Event('input'));
  assert.doesNotMatch(h.el('.reader-ai-directory').textContent!,/没有匹配|请选择|还没有/);
  release();await until(()=>!!h.el('[data-reader-ai-bind]'));
  assert.equal(input,h.el('[data-reader-ai-search]'));
  assert.equal(h.root.querySelectorAll('[data-reader-ai-bind]').length,1);
  assert.equal(input.value,'ext-2');
  assert.deepEqual(h.binds,['ext-1']);
 }finally{release();}
});
test('a second reveal during a pending source check waits for the new pairing before listing sessions',async t=>{
 const h=await lab(t);await h.start();await until(()=>!!h.el('[data-reader-ai-bind]'));
 const original=h.ai.connectionCatalog.bind(h.ai);
 let release!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 let checks=0,ready=false;
 h.ai.connectionCatalog=async id=>{
  const ticket=++checks;
  const result=await original(id);
  if(ticket===1){ready=true;await held;}
  return result;
 };
 try{
  h.el('[data-reader-ai-search]').value='旧资料';h.hide();h.scope.sourceId=T;h.reveal();
  await until(()=>ready);
  assert.equal(h.el('[data-reader-ai-search]').value,'');
  h.hide();
  h.f.config={bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'replacement'};
  h.reveal();
  assert.equal(h.el('[data-reader-ai-bind]'),null);
  release();
  await until(()=>!h.el('[data-reader-ai-refresh]').disabled);
  assert.equal(checks,2);
  const choice=h.el('[data-reader-ai-connection]');
  assert.equal(choice.value,'');assert.deepEqual(h.reads,[h.choice.id]);
  choice.value=h.choice.id;choice.dispatchEvent(new h.dom.window.Event('change'));
  await until(()=>!!h.el('[data-reader-ai-bind]'));
  assert.equal(h.el('[data-reader-ai-search]').value,'');
  assert.deepEqual(h.reads,[h.choice.id,h.choice.id]);
  assert.deepEqual(h.binds,[]);
 }finally{release();}
});
