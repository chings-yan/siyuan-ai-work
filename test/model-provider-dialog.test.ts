import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {JSDOM} from 'jsdom';
import {createBridgeClient} from '../src/bridge.ts';
import {openModelChatProviders} from '../src/model-chat/providers.ts';
import {CAP,close,listen,send} from './helpers/reader-a2a-fixture.ts';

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

test('订阅套餐通过实际 Bridge 会话按需读取 Codex，登录后可重试，转到模型对话只由目标面板读取一次',async t=>{
 const dom=new JSDOM('<button>模型服务商</button>');
 const doc=dom.window.document,opener=doc.querySelector('button')!;
 const providers='GET /reader/api-providers',catalog='GET /model-chat/catalog?kind=codex';
 const requests:string[]=[],events:string[]=[];
 const identity='ab'.repeat(32),model='local-model';
 const choice={kind:'codex',id:'codex:'+model,model,label:'Codex · '+model,identity};
 let loggedIn=false;
 const server=createServer((req,res)=>{
  const request=req.method+' '+req.url;
  requests.push(request);
  if(req.headers['x-siyuan-collab-token']!==CAP)return send(res,{},401);
  if(request===providers)return send(res,{data:{revision:1,providers:[]}});
  if(request===catalog)return send(res,{data:loggedIn?{choices:[choice]}:
    {choices:[],issue:'chat_codex_login',notice:'private-server-diagnostic'}});
  send(res,{},404);
 });
 const bridgeUrl=await listen(server),config=()=>({bridgeUrl,capabilityToken:CAP});
 t.after(async()=>{dom.window.close();await close(server);});
 async function until(ready:()=>boolean){
  for(let n=0;n<150&&!ready();n++)await new Promise(r=>setTimeout(r,10));
  assert.ok(ready());
 }
 async function open(useCodex?:()=>void){
  const handle=openModelChatProviders(opener,'codex-test',config,
    (changed:boolean,openingCodex?:boolean)=>events.push('close '+changed+' '+!!openingCodex),
    ()=>events.push('pair'),useCodex);
  const root=doc.querySelector<HTMLElement>('[data-model-chat-providers]')!;
  const button=(name:string)=>root.querySelector<HTMLButtonElement>('[data-reader-provider-'+name+']')!;
  await until(()=>!button('add').disabled);
  button('add').click();
  const preset=root.querySelector<HTMLSelectElement>('[data-reader-provider-preset]')!;
  assert.ok(preset.querySelector('optgroup[label="订阅套餐"] option[value="codex"]'));
  preset.value='codex';
  preset.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  assert.ok(button('save').hidden&&button('save').disabled);
  assert.ok(!button('codex-action').hidden);
  root.querySelector('form')!.dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  return {handle,root,action:button('codex-action'),status:root.querySelector('[data-reader-provider-codex-status]')!};
 }
 const global=await open();
 assert.deepEqual(requests,[providers]);
 global.action.click();global.action.click();
 await until(()=>!global.action.hasAttribute('aria-busy'));
 assert.match(global.status.textContent!,/codex login/);
 assert.doesNotMatch(global.root.outerHTML,/private-server-diagnostic/);
 assert.deepEqual(requests,[providers,catalog]);
 loggedIn=true;
 global.action.click();
 await until(()=>!global.action.hasAttribute('aria-busy'));
 assert.match(global.status.textContent!,/local-model/);
 assert.ok(!global.root.outerHTML.includes(identity));
 global.handle.close();
 assert.deepEqual(events,['close false false']);
 const target=createBridgeClient(config(),'');
 const targetReads:ReturnType<typeof target.modelChatCatalog>[]=[];
 const chat=await open(()=>{
  events.push(doc.querySelector('[data-model-chat-providers]')?'still-open':'useCodex');
  targetReads.push(target.modelChatCatalog('codex'));
 });
 assert.deepEqual(requests,[providers,catalog,catalog,providers]);
 chat.action.click();chat.action.click();chat.handle.close();
 const results=await Promise.all(targetReads);
 assert.deepEqual(events,['close false false','close false true','useCodex']);
 assert.deepEqual(results.map(r=>r.choices),[[choice]]);
 assert.deepEqual(requests,[providers,catalog,catalog,providers,catalog]);
 assert.equal(doc.querySelector('[data-model-chat-providers],style'),null);
 assert.equal(doc.activeElement,opener);
});

test('旧版组件未提供错误码时，订阅入口仅识别固定提示，不会将未知文本当作诊断',async t=>{
 let notice='请在本机终端运行 codex login，使用 ChatGPT 登录，然后刷新模型列表。';
 const server=createServer((_req,res)=>send(res,{data:{choices:[],notice}}));
 const bridgeUrl=await listen(server);
 t.after(()=>close(server));
 const read=()=>createBridgeClient({bridgeUrl,capabilityToken:CAP},'').modelChatCatalog('codex');
 assert.equal((await read()).issue,'chat_codex_login');
 notice+='private';
 assert.equal((await read()).issue,undefined);
 notice='找不到可用的本机 Codex。请安装官方 Codex CLI，并让 Bridge 能从 PATH 找到它。';
 assert.equal((await read()).issue,'chat_codex_unavailable');
 notice='当前 Codex 版本或本机配置不支持独立文本采样。此版工作台已核验官方 Codex CLI 0.173.0。';
 await assert.rejects(read(),{code:'model_chat_unsupported',message:/更新本机 Bridge/});
});
