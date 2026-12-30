import {answerNext} from './helpers/decision.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {ReaderAiService,type ReaderAiClient} from '../src/reader/ai-service.ts';
import {fixture,W,S,T} from './helpers/reader-ai-fixture.ts';
const tick=async()=>{for(let i=0;i<24;i++)await new Promise<void>(r=>setTimeout(r,2));};
async function mounted(){const f=await fixture(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;let source=S;const panel=new ReaderAiPanel({element:root,workId:W,service:f.ai,source:()=>({id:source,title:'合成资料'}),beforeCapture:async()=>{}});await tick();return {...f,dom,root,panel,get source(){return source;},set source(v:string){source=v;}};}
const click=(root:Element,s:string)=>(root.querySelector(s) as HTMLButtonElement).click();
test('AI panel creates a real service chat, sends with explicit scope, restores selection and text-only history',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();const input=f.root.querySelector('textarea')!;input.value='界面提问';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));click(f.root,'[data-reader-ai-send]');await tick();assert.equal(JSON.parse(f.calls[0].text).question,'界面提问');assert.match(f.root.textContent!,/合成回答/);assert.match(f.root.textContent!,/全文|原文/);
 const id=(await f.ai.state(W)).activeChatId!;f.messages.get(id)!.push({id:'3',role:'assistant',content:'<img src=x onerror=alert(1)>'});click(f.root,'[data-reader-ai-recover]');await tick();assert.equal(f.root.querySelector('img'),null);assert.match(f.root.textContent!,/<img/);
 f.panel.dispose();const second=new ReaderAiPanel({element:f.root,workId:W,service:f.ai,source:()=>({id:T,title:'另一资料'})});await tick();assert.equal((f.root.querySelector('[data-reader-ai-chat]') as HTMLSelectElement).value,id);assert.match(f.root.textContent!,/界面提问/);assert.equal(f.creates.length,1);second.dispose();
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}});
test('archive can be restored; local delete explicitly retains remote history and does not offer Agent aliases',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();const id=(await f.ai.state(W)).activeChatId!;click(f.root,'[data-reader-ai-archive]');await tick();assert.equal((await f.ai.state(W)).chats[0].lifecycle,'archived');
 const select=f.root.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')!;assert.ok(!Array.from(select.options).some(o=>o.value===id));click(f.root,'[data-reader-ai-archived]');await tick();select.value=id;select.dispatchEvent(new f.dom.window.Event('change'));await tick();click(f.root,'[data-reader-ai-restore]');await tick();assert.equal((await f.ai.state(W)).chats[0].lifecycle,'active');
 const yes=answerNext(f.dom.window.document);click(f.root,'[data-reader-ai-delete]');const message=await yes;await tick();assert.match(message,/Hermes.*保留/);assert.match(message,/笔记.*导图/);assert.equal((await f.ai.state(W)).chats[0].lifecycle,'deleted-local');assert.ok(await f.work.chatLink(id));assert.equal(f.root.querySelector('[data-reader-agent-select]'),null);assert.match(f.root.textContent!,/Agent.*未验证/);
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}});
test('material changes before native capture completes never submit a stale context',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();let release!:()=>void;f.panel.dispose();const panel=new ReaderAiPanel({element:f.root,workId:W,service:f.ai,source:()=>({id:f.source||S,title:'资料'}),beforeCapture:()=>new Promise(r=>{release=r;})});await tick();const input=f.root.querySelector('textarea')!;input.value='旧资料问题';input.dispatchEvent(new f.dom.window.Event('input'));click(f.root,'[data-reader-ai-send]');await tick();panel.dispose();release();await tick();assert.equal(f.calls.length,0);assert.equal((await f.ai.state(W)).chats[0].draft,'旧资料问题');
 }finally{f.ai.dispose();f.dom.window.close();}});

test('Reader token bursts preserve completed rows and avoid rereading the Work chat list',async()=>{
 const f=await fixture(),{id}=await f.ai.create(W,'serve-local');
 await f.ai.draft(W,id,'第一次');await f.ai.send(W,id,S,'document');
 let delta!:(text:string)=>void,release!:()=>void;
 const gate=new Promise<void>(resolve=>{release=resolve;});
 const ai=new ReaderAiService({...f.serviceOptions,store:f.store,client:(config,root)=>{
  const base=f.serviceOptions.client(config,root);
  return {...base,streamChatForChat:async(id,input,context,emit)=>{
   delta=text=>emit({event:'message.delta',delta:text});
   return base.streamChatForChat(id,input,context,emit);
  }} as ReaderAiClient;
 }});
 f.gate=()=>gate;
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
 const panel=new ReaderAiPanel({element:root,workId:W,service:ai,source:()=>({id:S,title:'合成资料'})});
 let sending:Promise<void>|undefined;
 try{
  await tick();await ai.draft(W,id,'第二次');
  sending=ai.send(W,id,S,'document');await tick();
  const row=root.querySelector('.reader-ai-message-assistant');
  assert.ok(row);
  let reads=0;
  const state=ai.state.bind(ai);ai.state=async work=>{reads++;return state(work);};
  for(let i=0;i<100;i++)delta('字');
  await tick();
  assert.equal(reads,0);
  assert.equal(root.querySelector('.reader-ai-message-assistant'),row);
  assert.equal(root.querySelector('.reader-ai-stream')?.textContent,'字'.repeat(100));
  release();await sending;await tick();
  assert.equal(root.querySelector('.reader-ai-stream'),null);
  assert.equal(root.querySelectorAll('.reader-ai-message-assistant').length,2);
 }finally{release();await sending;panel.dispose();ai.dispose();f.ai.dispose();dom.window.close();}
});

test('a source switch during a delete decision keeps the local chat',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();
 const yes=answerNext(f.dom.window.document);click(f.root,'[data-reader-ai-delete]');f.source=T;
 await yes;await tick();assert.equal((await f.ai.state(W)).chats[0].lifecycle,'active');
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}});

test('reading chat loads only its own session on expansion and verifies model and reasoning writes without changing the draft',async()=>{
 const f=await mounted(),original=globalThis.fetch;
 try{
  click(f.root,'[data-reader-ai-new]');await tick();
  const input=f.root.querySelector('textarea')!;
  const type=(s:string)=>{input.value=s;input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));};
  type('第一问');click(f.root,'[data-reader-ai-send]');await tick();
  const id=(await f.ai.state(W)).activeChatId!;
  const target=await f.ai.modelTarget(W,id);
  assert.deepEqual(target.route,{kind:'v2',chatId:id});
  const calls:string[]=[],changes:unknown[]=[];
  let modelKey='a',reasoningEffort='low';
  globalThis.fetch=async(url,init)=>{
   calls.push(new URL(String(url)).pathname);
   if(init?.method==='POST'){
    const {change}=JSON.parse(String(init.body));changes.push(change);
    if(change.kind==='model')modelKey=change.value;else reasoningEffort=change.value;
   }
   return Response.json({settings:{schemaVersion:1,source:target.source,revision:'a'.repeat(64),state:'ready',
    current:{modelKey,model:modelKey,provider:'Provider',reasoningEffort,reasoningEffortWire:null,modelDefault:false,reasoningDefault:false},
    models:['a','b'].map(key=>({key,model:key,provider:'Provider',label:key,reasoningEfforts:['low','high']})),
    canSetModel:true,canSetReasoning:true,reasoningMode:'native',reasoningOptions:['','low','high']}});
  };
  type('保留这段草稿');await tick();assert.equal(calls.length,0);
  const details=f.root.querySelector<HTMLDetailsElement>('.reader-session-model')!;
  assert.equal(details.querySelector('summary')!.textContent,'当前会话模型');
  assert.ok(!details.hidden);details.open=true;await tick();
  const model=details.querySelector<HTMLSelectElement>('[data-model-model]')!;
  const effort=details.querySelector<HTMLSelectElement>('[data-model-reasoning]')!;
  assert.equal(model.value,'a');assert.equal(effort.value,'low');
  model.value='b';model.dispatchEvent(new f.dom.window.Event('change'));await tick();
  assert.equal(model.value,'b');
  effort.value='high';effort.dispatchEvent(new f.dom.window.Event('change'));await tick();
  assert.equal(effort.value,'high');assert.equal(input.value,'保留这段草稿');
  assert.deepEqual(changes,[{kind:'model',value:'b'},{kind:'reasoning',value:'high'}]);
  assert.ok(calls.every(s=>s==='/chats/'+id+'/model-settings'));
  details.open=false;await tick();
  assert.equal(details.querySelector('select'),null);
 }finally{globalThis.fetch=original;f.panel.dispose();f.ai.dispose();f.dom.window.close();}
});

test('阅读页管理对话保留归档和删除，Esc 或离开菜单不会执行命令',async()=>{
 const f=await mounted();
 try{
  click(f.root,'[data-reader-ai-new]');await tick();
  const menu=f.root.querySelector<HTMLDetailsElement>('.reader-ai-session details')!,summary=menu.querySelector('summary')!;
  assert.equal(summary.textContent,'管理对话');
  summary.click();await tick();assert.equal(menu.open,true);
  menu.querySelector('button')!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(menu.open,false);assert.equal(f.dom.window.document.activeElement,summary);
  summary.click();await tick();f.root.click();assert.equal(menu.open,false);
  assert.equal((await f.ai.state(W)).chats[0].lifecycle,'active');
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}
});

test('阅读问答未确认只检查回复，重复点击不会再次发送，收到答复后才能继续',async t=>{
 const f=await fixture(),{id}=await f.ai.create(W,'serve-local');
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
 const panel=new ReaderAiPanel({element:root,workId:W,service:f.ai,source:()=>({id:S,title:'合成资料'})});
 t.after(()=>{panel.dispose();f.ai.dispose();dom.window.close();});await tick();
 f.mode='unknown';
 const input=root.querySelector('textarea')!,send=root.querySelector<HTMLButtonElement>('[data-reader-ai-send]')!;
 input.value='只发一次';input.dispatchEvent(new dom.window.Event('input'));send.click();send.click();await tick();
 const check=root.querySelector<HTMLButtonElement>('[data-reader-ai-recover]')!;
 assert.equal(f.calls.length,1);assert.equal(check.textContent,'检查是否收到回复');
 assert.equal(send.disabled,true);assert.match(root.querySelector('[data-reader-ai-notice]')!.textContent!,/不会自动重发/);
 check.click();check.click();await tick();
 assert.equal(input.value,'只发一次');assert.equal(f.calls.length,1);
 f.mode='complete';f.messages.get(id)!.push({id:'2',role:'assistant',content:'已收到'});
 check.click();await tick();
 assert.equal(input.value,'');assert.equal(input.disabled,false);
 assert.equal(f.calls.length,1);assert.equal(check.textContent,'刷新消息');
});

test('读取原文期间离开可见阅读页面，再返回时草稿仍在且未发出',async t=>{
 const f=await fixture();await f.ai.create(W,'serve-local');
 const dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;
 let visible=true,release!:()=>void;
 const panel=new ReaderAiPanel({element:root,workId:W,service:f.ai,source:()=>({id:S,title:'合成资料'}),
  isVisible:()=>visible,beforeCapture:()=>new Promise(r=>{release=r;})});
 t.after(()=>{panel.dispose();f.ai.dispose();dom.window.close();});await tick();
 const input=root.querySelector('textarea')!;input.value='这是未发出的提问';
 input.dispatchEvent(new dom.window.Event('input'));click(root,'[data-reader-ai-send]');await tick();
 visible=false;panel.visibilityChanged();release();await tick();visible=true;panel.visibilityChanged();await tick();
 assert.equal(f.calls.length,0);assert.equal(input.value,'这是未发出的提问');
});


test('换资料再返回时，旧选段不能重新出现或随草稿发出',async()=>{
 const f=await mounted();
 try{
  click(f.root,'[data-reader-ai-new]');await tick();
  const draft=f.root.querySelector('textarea')!,send=f.root.querySelector<HTMLButtonElement>('[data-reader-ai-send]')!;
  draft.value='解释这一段';draft.dispatchEvent(new f.dom.window.Event('input'));
  const label=f.root.querySelector('[data-reader-ai-source]')!;
  f.panel.useExcerpt({documentId:S,blockId:'20261130000000-block01',text:'潮位下降了两格。'});
  assert.match(label.textContent!,/潮位下降/);assert.equal(send.disabled,false);
  f.source=T;f.panel.updateShares();f.source=S;f.panel.updateShares();
  assert.doesNotMatch(label.textContent!,/潮位下降/);assert.equal(send.disabled,true);
  send.click();await tick();assert.equal(f.calls.length,0);assert.equal(draft.value,'解释这一段');
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}
});
