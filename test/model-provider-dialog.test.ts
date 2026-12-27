import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {JSDOM} from 'jsdom';
import {openModelChatProviders} from '../src/model-chat/providers.ts';
import {CAP,close,listen} from './helpers/reader-a2a-fixture.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
test('全局设置可独立打开服务商，键盘可返回，关闭后不保留样式、凭据或延迟请求',async t=>{
 const dom=new JSDOM('<button id="settings">全局设置</button><div class="reader-generation-overlay" id="other"></div>');
 const doc=dom.window.document,opener=doc.querySelector('button')!;
 const server=createServer((req,res)=>{
  assert.equal(req.url,'/reader/api-providers');
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({data:{revision:1,providers:[]}}));
 });
 const bridgeUrl=await listen(server);
 t.after(async()=>{dom.window.close();await close(server);});
 const calls:string[]=[];
 const open=()=>openModelChatProviders(opener,'one',()=>({bridgeUrl,capabilityToken:CAP}),
   changed=>calls.push('close '+changed),()=>calls.push('pair'));
 const root=()=>doc.querySelector<HTMLElement>('[data-model-chat-providers]')!;
 const escape=()=>doc.activeElement!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 const first=open();
 assert.equal(dom.window.getComputedStyle(root()).position,'fixed');
 assert.notEqual(dom.window.getComputedStyle(doc.getElementById('other')!).position,'fixed');
 assert.ok(root().contains(doc.activeElement));
 const add=root().querySelector<HTMLButtonElement>('[data-reader-provider-add]')!;
 for(let n=0;n<100&&add.disabled;n++)await new Promise(r=>setTimeout(r,10));
 assert.equal(add.disabled,false);
 add.click();
 const key=root().querySelector<HTMLInputElement>('[data-reader-provider-key]')!;
 key.value='fixture-only';key.focus();escape();
 assert.ok(root()?.isConnected);
 assert.equal(key.value,'');
 assert.equal(doc.activeElement,add);
 escape();first.close();
 assert.equal(doc.activeElement,opener);
 assert.equal(root(),null);
 assert.equal(doc.querySelectorAll('style').length,0);
 const second=open();
 second.close();await tick();
 assert.equal(doc.querySelectorAll('style').length,0);
 assert.deepEqual(calls,['close false','close false']);
});
test('未配对时可直接进入 Hermes 连接，并结束旧面板',async t=>{
 const dom=new JSDOM('<button>设置</button>');t.after(()=>dom.window.close());
 const doc=dom.window.document,calls:string[]=[];
 openModelChatProviders(doc.querySelector('button')!,'two',()=>({bridgeUrl:'http://127.0.0.1:8782'}),
   ()=>calls.push('close'),()=>calls.push('connect'));
 await tick();
 assert.match(doc.querySelector('[data-reader-provider-status]')!.textContent!,/Hermes 连接/);
 assert.ok(doc.querySelector<HTMLButtonElement>('[data-reader-provider-add]')!.disabled);
 const pair=doc.querySelector<HTMLButtonElement>('[data-pair]')!;
 assert.match(pair.textContent!,/Hermes 连接/);
 pair.click();
 assert.deepEqual(calls,['close','connect']);
 assert.equal(doc.querySelector('[data-model-chat-providers],style'),null);
});
