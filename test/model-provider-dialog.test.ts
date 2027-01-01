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
 const search=root().querySelector<HTMLInputElement>('[data-reader-provider-search]')!;
 const preset=root().querySelector<HTMLSelectElement>('[data-reader-provider-preset]')!;
 search.value='a';search.dispatchEvent(new dom.window.Event('input'));
 assert.ok(preset.size>1&&preset.options.length>preset.size);
 assert.equal(dom.window.getComputedStyle(preset).overflow,'auto');
 search.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 assert.equal(doc.activeElement,preset);
 search.value='';search.dispatchEvent(new dom.window.Event('input'));
 assert.ok(!preset.hasAttribute('size'));
 assert.equal(dom.window.getComputedStyle(preset).overflow,'hidden');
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
 assert.match(doc.querySelector('[data-reader-provider-status]')!.textContent!,/模型与连接.*订阅与连接.*Hermes 与本机 Bridge/);
 assert.ok(doc.querySelector<HTMLButtonElement>('[data-reader-provider-add]')!.disabled);
 const pair=doc.querySelector<HTMLButtonElement>('[data-pair]')!;
 assert.equal(pair.textContent,'前往配对');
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
 assert.match(global.status.textContent!,/用 ChatGPT 登录/);
 assert.doesNotMatch(global.status.textContent!,/终端|codex login|CLI/);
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

test('订阅套餐支持直接浏览器授权，完成后展示真实目录，不提交 API 草稿或登录内容',async t=>{
 const dom=new JSDOM('<button id="settings">设置</button>'),doc=dom.window.document;
 const requests:string[]=[];
 const server=createServer(async(req,res)=>{
  assert.equal(req.headers['x-siyuan-collab-token'],CAP);
  assert.equal(req.headers['x-siyuan-document-root'],undefined);
  if(req.url==='/reader/api-providers')return send(res,{data:{revision:1,providers:[]}});
  if(req.url==='/model-chat/subscription'){
    let data='';for await(const chunk of req)data+=chunk;
    const body=JSON.parse(data);assert.deepEqual(Object.keys(body),['action']);
    requests.push(body.action);return send(res,{data:{state:body.action==='login'?'connected':'ready'}});
  }
  if(req.url==='/model-chat/catalog?kind=codex'){
    requests.push('catalog');return send(res,{data:{managed:true,choices:[{kind:'codex',id:'codex:text',model:'text-model',identity:'7'.repeat(64),label:'Codex · text-model'}]}});
  }
  send(res,{},404);
 });
 const bridgeUrl=await listen(server);
 const h=openModelChatProviders(doc.querySelector('button')!,'codex',()=>({bridgeUrl,capabilityToken:CAP}),()=>{},()=>{});
 t.after(async()=>{h.close();dom.window.close();await close(server);});
 const el=(key:string)=>doc.querySelector<HTMLButtonElement>('[data-reader-provider-'+key+']')!;
 for(let i=0;i<100&&el('add').disabled;i++)await new Promise(r=>setTimeout(r,10));
 el('add').click();el('preset').value='codex';el('preset').dispatchEvent(new dom.window.Event('change'));
 assert.deepEqual(requests,[]);
 const start=doc.querySelector<HTMLButtonElement>('[data-codex-connect]');
 assert.ok(start&&!start.closest('[hidden]'));assert.match(start.textContent!,/ChatGPT/);
 assert.match(el('codex').textContent!,/下载.*MB/);
 start.click();
 for(let i=0;i<150&&!el('codex-status').textContent!.includes('text-model');i++)await new Promise(r=>setTimeout(r,10));
 assert.deepEqual(requests,['prepare','login','catalog']);
 assert.match(el('codex-status').textContent!,/text-model/);
 assert.equal(doc.querySelector('[data-codex-disconnect]')!.textContent,'退出登录');
 assert.match(el('codex').textContent!,/不会取消订阅/);
});

test('准备后切换连接时，登录不会落到另一个服务上',async()=>{
 const {ReaderModelApiSettingsSession}=await import('../src/reader/model-api-settings-session.ts');
 let address='http://127.0.0.1:45671';
 const calls:string[]=[];
 const port=new ReaderModelApiSettingsSession(()=>({bridgeUrl:address,capabilityToken:CAP}),
  cfg=>({codexSubscription:async(action:string)=>{calls.push(cfg.bridgeUrl+' '+action);}} as any));
 const signal=new AbortController().signal;
 await port.codexSubscription('prepare',signal);
 address='http://127.0.0.1:45672';
 await assert.rejects(port.codexSubscription('login',signal),{code:'reader_api_pairing_changed'});
 assert.deepEqual(calls,['http://127.0.0.1:45671 prepare']);
});
