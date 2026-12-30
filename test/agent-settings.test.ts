import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {SettingsDialog} from '../src/work/settings-dialog.ts';
import {ChatPreferences} from '../src/model-chat/preferences.ts';
import {mountAgentSettings} from '../src/model-chat/agent-settings.ts';
import type {ModelChatCatalog,ModelChatTarget} from '../src/model-chat/contracts.ts';
const next=()=>new Promise(resolve=>setTimeout(resolve,4));
const context={kind:'work' as const,id:'20261125000000-main001'};
const model:ModelChatTarget={kind:'codex',identity:'b'.repeat(64),model:'returned-model',label:'returned-label',id:'example'};
const storage=()=>{
 const map=new Map<string,unknown>();
 return {map,loadData:async(k:string)=>structuredClone(map.get(k)),saveData:async(k:string,v:unknown)=>{map.set(k,structuredClone(v));}};
};

test('global entry keeps Hermes and Agent choices reachable, resolves the real model, refreshes and saves scope overrides only',async()=>{
 const store=storage(),preferences=new ChatPreferences(store);
 const dom=new JSDOM('<body><button>全局设置</button></body>'),doc=dom.window.document;
 let probes=0,changed=0;
 const actions={bridgeUrl:()=> 'http://127.0.0.1:8782',bridgeStatus:()=>'',save:async()=>{},openModelProviders:()=>{},
  mountAgents:(host:HTMLElement)=>mountAgentSettings(host,{preferences,context,hermesStatus:()=>'',changed:()=>changed++,service:{
   catalog:async(kind,signal)=>{probes++;return {choices:[model],reasoning:{[model.identity]:{efforts:['minimal','high','ultra'],defaultEffort:'minimal'}}};},
   reasoning:async()=>undefined,codexSubscription:async()=>{}
  }})};
 const settings=new SettingsDialog(doc,actions),button=(k:string)=>doc.querySelector<HTMLButtonElement>('[data-settings-action="'+k+'"]')!;
 const choose=(control:string,value:string)=>{const el=doc.querySelector<HTMLSelectElement>(control)!;el.value=value;el.dispatchEvent(new dom.window.Event('change'));};
 try{
  settings.open(doc.body);
  for(const id of ['hermes','agents','model-providers'])assert.ok(button(id));
  button('hermes').click();assert.equal(doc.querySelector<HTMLElement>('[data-settings-pane=hermes]')!.hidden,false);
  button('agents').click();await next();assert.equal(probes,0);
  assert.match(doc.querySelector('[data-agent-mode]')!.closest('label')!.parentElement!.textContent!,/默认助手[\s\S]*保存[\s\S]*新对话/);
  choose('[data-agent-mode]','codex');await next();
  assert.equal(doc.querySelector<HTMLSelectElement>('[data-agent-model]')!.value,model.identity);
  const effort=doc.querySelector<HTMLSelectElement>('[data-agent-effort] select')!;
  assert.deepEqual(Array.from(effort.options,o=>o.value),['','minimal','high','ultra']);
  choose('[data-agent-effort] select','high');
  const refresh=doc.querySelector<HTMLButtonElement>('[data-agent-refresh]')!;
  assert.ok(refresh.querySelector('svg'));assert.equal(refresh.title,'刷新可用模型和思考强度');
  refresh.click();refresh.click();assert.equal(refresh.disabled,true);await next();
  assert.equal(refresh.disabled,false);
  assert.equal(probes,2);assert.equal(effort.value,'high');
  doc.querySelector<HTMLButtonElement>('[data-agent-save]')!.click();await next();
  const global={kind:'codex',identity:model.identity,reasoningEffort:'high'};
  assert.deepEqual(preferences.resolve(context),global);
  doc.querySelector<HTMLButtonElement>('[data-agent-local]')!.click();choose('[data-agent-mode]','hermes');
  doc.querySelector<HTMLButtonElement>('[data-agent-save]')!.click();await next();
  assert.equal(changed,2);const loaded=new ChatPreferences(store);await loaded.load();
  assert.equal(loaded.mode({...context,kind:'reader'}),'hermes');
  assert.deepEqual(loaded.resolve({...context,kind:'document'}),global);
  await loaded.save(context,undefined);assert.deepEqual(loaded.resolve(context),global);
  assert.doesNotMatch(JSON.stringify([...store.map.values()]),/returned-label|returned-model/);
  assert.equal(button('ekko'),null);button('hermes').click();assert.equal(doc.querySelector('[data-agent-save]'),null);
 }finally{settings.dispose();dom.window.close();}
});

test('late responses cannot replace an agent, close aborts outstanding reads and an invalid setting is not overwritten',async()=>{
 const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!;
 const store=storage(),preferences=new ChatPreferences(store);
 let resolve!:(result:ModelChatCatalog)=>void,request:AbortSignal|undefined;
 const dispose=mountAgentSettings(root,{preferences,hermesStatus:()=>'',changed:()=>{},service:{
  catalog:(kind,signal)=>{request=signal;return new Promise<ModelChatCatalog>(done=>resolve=done);},reasoning:async()=>undefined,codexSubscription:async()=>{}
 }});
 const change=(value:string)=>{const s=root.querySelector('select')!;s.value=value;s.dispatchEvent(new dom.window.Event('change'));};
 await next();change('codex');change('hermes');assert.ok(request?.aborted);
 resolve({choices:[model]});await next();assert.doesNotMatch(root.textContent!,/returned-model/);
 change('api');dispose();assert.ok(request?.aborted);assert.equal(root.childElementCount,0);
 store.map.set('chat-preferences-v1',{schema:2});await assert.rejects(preferences.save(context,{kind:'hermes'}));
 assert.deepEqual(store.map.get('chat-preferences-v1'),{schema:2});dom.window.close();
});
