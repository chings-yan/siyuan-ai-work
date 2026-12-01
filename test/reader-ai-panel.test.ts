import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderAiPanel} from '../src/reader/ai-panel.ts';
import {fixture,W,S,T} from './helpers/reader-ai-fixture.ts';
const tick=async()=>{for(let i=0;i<24;i++)await new Promise<void>(r=>setTimeout(r,2));};
async function mounted(){const f=await fixture(),dom=new JSDOM('<main></main>',{pretendToBeVisual:true}),root=dom.window.document.querySelector('main')!;let source=S,confirmText='';const panel=new ReaderAiPanel({element:root,workId:W,service:f.ai,source:()=>({id:source,title:'合成资料'}),beforeCapture:async()=>{},confirm:text=>{confirmText=text;return true;}});await tick();return {...f,dom,root,panel,set source(v:string){source=v;},get confirmText(){return confirmText;}};}
const click=(root:Element,s:string)=>(root.querySelector(s) as HTMLButtonElement).click();
test('AI panel creates a real service chat, sends with explicit scope, restores selection and text-only history',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();const input=f.root.querySelector('textarea')!;input.value='界面提问';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));click(f.root,'[data-reader-ai-send]');await tick();assert.equal(JSON.parse(f.calls[0].text).question,'界面提问');assert.match(f.root.textContent!,/合成回答/);assert.match(f.root.textContent!,/全文|原文/);
 const id=(await f.ai.state(W)).activeChatId!;f.messages.get(id)!.push({id:'3',role:'assistant',content:'<img src=x onerror=alert(1)>'});click(f.root,'[data-reader-ai-recover]');await tick();assert.equal(f.root.querySelector('img'),null);assert.match(f.root.textContent!,/<img/);
 f.panel.dispose();const second=new ReaderAiPanel({element:f.root,workId:W,service:f.ai,source:()=>({id:T,title:'另一资料'})});await tick();assert.equal((f.root.querySelector('[data-reader-ai-chat]') as HTMLSelectElement).value,id);assert.match(f.root.textContent!,/界面提问/);assert.equal(f.creates.length,1);second.dispose();
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}});
test('archive can be restored; local delete explicitly retains remote history and does not offer Agent aliases',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();const id=(await f.ai.state(W)).activeChatId!;click(f.root,'[data-reader-ai-archive]');await tick();assert.equal((await f.ai.state(W)).chats[0].lifecycle,'archived');
 const select=f.root.querySelector<HTMLSelectElement>('[data-reader-ai-chat]')!;assert.ok(!Array.from(select.options).some(o=>o.value===id));click(f.root,'[data-reader-ai-archived]');await tick();select.value=id;select.dispatchEvent(new f.dom.window.Event('change'));await tick();click(f.root,'[data-reader-ai-restore]');await tick();assert.equal((await f.ai.state(W)).chats[0].lifecycle,'active');
 click(f.root,'[data-reader-ai-delete]');await tick();assert.match(f.confirmText,/Hermes.*保留/);assert.match(f.confirmText,/笔记.*导图/);assert.ok(await f.work.chatLink(id));assert.equal(f.root.querySelector('[data-reader-agent-select]'),null);assert.match(f.root.textContent!,/Agent.*未验证/);
 }finally{f.panel.dispose();f.ai.dispose();f.dom.window.close();}});
test('material changes before native capture completes never submit a stale context',async()=>{const f=await mounted();try{
 click(f.root,'[data-reader-ai-new]');await tick();let release!:()=>void;f.panel.dispose();const panel=new ReaderAiPanel({element:f.root,workId:W,service:f.ai,source:()=>({id:f.source||S,title:'资料'}),beforeCapture:()=>new Promise(r=>{release=r;})});await tick();const input=f.root.querySelector('textarea')!;input.value='旧资料问题';input.dispatchEvent(new f.dom.window.Event('input'));click(f.root,'[data-reader-ai-send]');await tick();panel.dispose();release();await tick();assert.equal(f.calls.length,0);assert.equal((await f.ai.state(W)).chats[0].draft,'旧资料问题');
 }finally{f.ai.dispose();f.dom.window.close();}});
