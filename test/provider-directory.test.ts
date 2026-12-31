import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {ReaderApiProviders,ReaderApiProviderChange,ReaderModelsQuery,ReaderDiscoveredModels} from '../src/bridge.ts';
import {BridgeError} from '../src/bridge.ts';
import {ReaderProviderEditor, type ReaderModelProvidersPort} from '../src/reader/provider-editor.ts';

const saved:ReaderApiProviders={revision:9,providers:[{
  id:'11111111-1111-4111-8111-111111111111',name:'我的模型',baseUrl:'https://models.example/v1',
  protocol:'anthropic-messages',keyPresent:true,models:[{model:'manual',identity:'1'.repeat(64)}],
}]};
const tick=()=>new Promise<void>(done=>setImmediate(done));

async function openEditor(t:{after(fn:()=>void):void},discover?:ReaderModelProvidersPort['discover'],snapshot:ReaderApiProviders=saved,save?:ReaderModelProvidersPort['save'],
  codex?:ReaderModelProvidersPort['codex'],useCodex?:()=>void){
  const dom=new JSDOM('<section></section>'), doc=dom.window.document, root=doc.querySelector('section')!;
  const saves:ReaderApiProviderChange[]=[];
  const editor=new ReaderProviderEditor(root,{read:async()=>snapshot,save:async input=>{saves.push(input);return save?save(input):snapshot;},discover,codex},
    ()=>root.isConnected,()=>{},()=>{},()=>editor.hide(),useCodex);
  editor.open();await editor.reload();
  t.after(()=>{editor.hide();dom.window.close();});
  const field=<T extends HTMLElement=HTMLElement>(name:string)=>{
    const element=root.querySelector<T>('[data-reader-provider-'+name+']');
    assert.ok(element,'provider control '+name);
    return element;
  };
  const button=(name:string)=>field<HTMLButtonElement>(name);
  const input=(name:string)=>field<HTMLInputElement|HTMLTextAreaElement>(name);
  const select=(name:string)=>field<HTMLSelectElement>(name);
  const enter=(name:string,value:string)=>{
    const el=input(name);el.value=value;el.dispatchEvent(new dom.window.Event('input',{bubbles:true}));return el;
  };
  const choose=(name:string,value:string)=>{
    const el=select(name);el.value=value;el.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  };
  const choices=()=>[...root.querySelectorAll<HTMLInputElement>('[data-reader-provider-choice]')];
  const submit=()=>field('form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  return {editor,root,field,button,input,select,enter,choose,choices,submit,saves};
}

test('finding a service by name or region leaves the draft intact until its preset is chosen',async t=>{
  const f=await openEditor(t);
  f.button('add').click();
  const preset=f.select('preset');
  assert.ok(preset.querySelector('optgroup[label="云端 API"]'));
  assert.ok(preset.querySelector('optgroup[label="聚合服务"]'));
  assert.ok(preset.querySelector('optgroup[label="本地运行"]'));
  f.enter('name','草稿名称');f.enter('models','manual-id');f.enter('key','dummy-secret');
  f.enter('search','  qWEn  ');
  const options=[...preset.options].filter(option=>option.value);
  assert.ok(options.some(option=>option.textContent?.includes('北京')));
  assert.ok(options.some(option=>option.textContent?.includes('新加坡')));
  assert.ok(!options.some(option=>option.value==='anthropic'));
  assert.equal(f.input('name').value,'草稿名称');
  assert.equal(f.input('key').value,'dummy-secret');
  f.enter('search','no-such-provider-0000');
  assert.equal([...preset.options].filter(option=>option.value).length,0);
  assert.match(f.field('search-status').textContent!,/没有|未找到/);
  f.enter('search','Claude');f.choose('preset','anthropic');
  assert.equal(f.input('url').value,'https://api.anthropic.com/v1');
  assert.equal(f.select('protocol').value,'anthropic-messages');
  assert.equal(f.input('key').value,'');
  assert.match(f.field<HTMLAnchorElement>('doc').href,/^https:\/\/platform\.claude\.com\//);
  f.enter('search','');f.choose('preset','openai');
  assert.equal(f.select('protocol').value,'openai-responses');
  f.choose('preset','openai-chat');assert.equal(f.select('protocol').value,'openai-chat');
  assert.deepEqual(f.saves,[]);
});

test('standard API and subscription presets present the corresponding credentials and destinations',async t=>{
  const f=await openEditor(t);
  f.button('add').click();
  for(const [id,base] of [
    ['gemini','https://generativelanguage.googleapis.com/v1beta/openai'],
    ['deepseek','https://api.deepseek.com'],
    ['qwen-cn','https://dashscope.aliyuncs.com/compatible-mode/v1'],
    ['qwen-intl','https://dashscope-intl.aliyuncs.com/compatible-mode/v1'],
    ['kimi','https://api.moonshot.cn/v1'],
    ['kimi-intl','https://api.moonshot.ai/v1'],
    ['minimax-cn','https://api.minimax.cn/v1'],
    ['minimax','https://api.minimax.io/v1'],
    ['zhipu','https://open.bigmodel.cn/api/paas/v4'],['zai','https://api.z.ai/api/paas/v4'],
    ['openrouter','https://openrouter.ai/api/v1'],
    ['ollama','http://127.0.0.1:11434/v1'],['lmstudio','http://127.0.0.1:1234/v1'],['vllm','http://127.0.0.1:8000/v1'],
  ]){
    f.choose('preset',id);
    assert.equal(f.input('url').value,base,id);
    assert.equal(f.select('protocol').value,'openai-chat');
    assert.equal(f.input('models').value,'','account model IDs must not be assumed');
  }
  f.choose('preset','minimax-cn');const regular=f.input('name').value;f.enter('key','dummy-standard');
  f.choose('preset','minimax-plan-cn');
  assert.equal(f.input('url').value,'https://api.minimax.cn/v1');assert.notEqual(f.input('name').value,regular);
  assert.match(f.field('key-label').textContent!,/订阅|套餐/);assert.equal(f.input('key').value,'');
  f.choose('preset','minimax-plan');assert.equal(f.input('url').value,'https://api.minimax.io/v1');
  for(const id of ['aliyun-plan-openclaw','glm-plan-openclaw']){
    f.choose('preset',id);
    assert.equal(f.input('url').value,'http://127.0.0.1:18789/v1');
    assert.equal(f.input('models').value,'openclaw/default');assert.match(f.field('key-label').textContent!,/网关/);
  }
});

test('订阅套餐中的 Codex 可搜索，按需读取，不复用密钥、不写入 API 服务商',async t=>{
  let api=0,codex=0;
  const f=await openEditor(t,async()=>{api++;return {models:[],truncated:false};},saved,undefined,
    async()=>{codex++;return ['gpt-fixture','gpt-fixture','codex-other'];});
  f.button('add').click();f.choose('preset','openai');f.enter('key','old-key');f.enter('models','api-only');
  for(const term of ['Codex','ＣｈａｔＧＰＴ','OpenAI','订阅']){
    f.enter('search',term);
    const option=f.select('preset').querySelector('optgroup[label="订阅套餐"] option[value="codex"]');
    assert.equal(option?.textContent,'Codex · ChatGPT 登录');
  }
  f.choose('preset','codex');
  assert.equal(f.field('codex').hidden,false);
  assert.match(f.field('codex').textContent!,/模型对话.*AI 写入.*每日提醒.*简报/s);
  assert.match(f.field('codex').textContent!,/阅读模型.*Codex.*导读.*导图.*题卡/);
  for(const key of ['key','url','models'])assert.equal(f.input(key).value,'');
  for(const key of ['draft','save']){
    assert.ok(f.field(key).hidden);assert.ok(f.field<HTMLFieldSetElement>(key).disabled);
  }
  f.button('discover').click();f.submit();f.button('save').click();await tick();
  assert.equal(api,0);assert.equal(codex,0);
  const action=f.button('codex-action');
  assert.equal(action.textContent,'读取本机 Codex 模型');
  action.click();action.click();await tick();assert.equal(codex,1);
  assert.match(f.field('codex-status').textContent!,/gpt-fixture、codex-other/);
  assert.equal(f.input('models').value,'');assert.equal(f.saves.length,0);
  f.choose('preset','anthropic');
  assert.equal(f.field('codex').hidden,true);assert.equal(f.field('codex-status').textContent,'');
  assert.ok(!f.field('draft').hidden&&!f.button('save').disabled&&!f.button('save').hidden);
  assert.equal(f.input('key').value,'');
  f.enter('models','api-only');f.enter('key','new-key');f.submit();await tick();
  assert.equal(f.saves.length,1);assert.equal(f.saves[0].action,'save');
  if(f.saves[0].action==='save')assert.equal(f.saves[0].apiKey,'new-key');
});

test('切换到 Codex 会中断之前 API 草稿的模型读取，迟到的 API 结果不会写回',async t=>{
  let signal:AbortSignal|undefined,finish!:(value:ReaderDiscoveredModels)=>void;
  const f=await openEditor(t,(_query,s)=>{signal=s;return new Promise(resolve=>{finish=resolve;});},saved,undefined,async()=>['codex-id']);
  f.button('add').click();f.choose('preset','openai');f.enter('key','dummy-api-key');
  f.button('discover').click();f.choose('preset','codex');
  assert.equal(signal?.aborted,true);
  f.button('codex-action').click();await tick();
  finish({models:['previous-api-model'],truncated:false});await tick();
  assert.match(f.field('codex-status').textContent!,/codex-id/);
  assert.doesNotMatch(f.root.outerHTML,/previous-api-model|dummy-api-key/);
  assert.deepEqual(f.choices(),[]);assert.deepEqual(f.saves,[]);
});

test('更换预设、离开搜索结果、返回或关闭后取消 Codex 读取，迟到的结果不污染下一次读取',async t=>{
  const pending:{signal:AbortSignal;finish:(models:string[])=>void}[]=[];
  const f=await openEditor(t,undefined,saved,undefined,signal=>new Promise(finish=>pending.push({signal,finish})));
  const action=f.button('codex-action');
  f.button('add').click();f.choose('preset','codex');action.click();
  for(const leave of [()=>f.choose('preset','openai'),()=>f.enter('search','ollama'),()=>f.editor.escape(),()=>f.editor.hide()]){
    const last=pending.at(-1)!;
    leave();assert.equal(last.signal.aborted,true);assert.equal(f.field('codex').hidden,true);
    action.click();assert.equal(pending.at(-1),last);
    if(f.root.hidden)f.editor.open();
    if(f.field('form').hidden)f.button('add').click();
    f.enter('search','');f.choose('preset','codex');action.click();
    assert.notEqual(pending.at(-1),last);
    last.finish(['stale-model']);await tick();
    assert.doesNotMatch(f.root.textContent!,/stale-model/);assert.equal(action.getAttribute('aria-busy'),'true');
  }
  pending.at(-1)!.finish(['current-model']);await tick();assert.match(f.root.textContent!,/current-model/);
  assert.deepEqual(f.saves,[]);
});

test('本机 Codex 的失败、空目录和不可信结果只显示安全提示，可直接重试',async t=>{
  const replies=[...['chat_codex_login','chat_codex_unavailable','chat_codex_unsupported','chat_codex_timeout','model_chat_unsupported','reader_api_pairing_changed']
    .map(code=>new BridgeError('private-message',409,code)),new Error('private-message'),[],
    ['<img src=private-message>'],['gpt-retry']];
  const f=await openEditor(t,undefined,saved,undefined,async()=>{
    const value=replies.shift()!;if(value instanceof Error)throw value;return value;
  });
  f.button('add').click();f.choose('preset','codex');
  for(const expected of [/用 ChatGPT 登录/,/未找到.*登录/,/不兼容/,/超时/,/更新.*Bridge/,/配对/,/未能读取/,/没有可用/,/未能读取/,/gpt-retry/]){
    f.button('codex-action').click();await tick();
    assert.match(f.field('codex-status').textContent!,expected);
    assert.doesNotMatch(f.root.outerHTML,/private-message/);
    assert.ok(!f.button('codex-action').disabled);
  }
  assert.deepEqual(f.saves,[]);
});

test('从模型对话进入时，用户点击后才交由对话面板读取 Codex，避免重复探测',async t=>{
  let jumps=0,reads=0;
  const f=await openEditor(t,undefined,saved,undefined,async()=>{reads++;return [];},()=>{jumps++;f.editor.hide();});
  f.button('add').click();f.choose('preset','codex');
  assert.equal(jumps,0);assert.equal(f.button('codex-action').textContent,'在模型对话中使用');
  f.button('codex-action').click();f.button('codex-action').click();await tick();
  assert.equal(jumps,1);assert.equal(reads,0);assert.deepEqual(f.saves,[]);
});

test('model discovery explicitly queries the draft, preserves concurrent edits, and merges checkbox and manual selections',async t=>{
  let finish!:(result:ReaderDiscoveredModels)=>void;
  const calls:ReaderModelsQuery[]=[];
  const f=await openEditor(t,async query=>{calls.push(query);return new Promise(done=>{finish=done;});});
  f.button('add').click();f.choose('preset','anthropic');
  assert.equal(f.button('discover').textContent,'检查连接并读取模型');
  f.enter('key','dummy-only-here');f.enter('models','handwritten\ncommon');
  assert.deepEqual(calls,[]);
  f.button('discover').click();f.button('discover').click();
  assert.deepEqual(calls,[{expectedRevision:9,baseUrl:'https://api.anthropic.com/v1',protocol:'anthropic-messages',apiKey:'dummy-only-here'}]);
  f.enter('name','工作室');f.enter('models','handwritten\ncommon\nadded-while-reading');
  finish({models:['common','large','other'],truncated:true});await tick();
  assert.equal(f.input('name').value,'工作室');assert.equal(f.input('key').value,'dummy-only-here');
  assert.match(f.field('discovery-status').textContent!,/部分|更多|截断/);
  assert.match(f.field('discovery-status').textContent!,/已读取 3 个模型/);
  assert.deepEqual(f.choices().map(c=>[c.value,c.checked]),[['common',true],['large',false],['other',false]]);
  f.choices()[1].click();f.choices()[2].click();f.choices()[0].click();
  assert.equal(f.input('models').value,'handwritten\nadded-while-reading\nlarge\nother');
  f.enter('models','manual-only\nother');assert.deepEqual(f.choices().map(c=>c.checked),[false,false,true]);
  assert.deepEqual(f.saves,[]);f.button('save').click();await tick();
  assert.deepEqual(f.saves,[{action:'save',expectedRevision:9,billing:'metered',name:'工作室',baseUrl:'https://api.anthropic.com/v1',
    models:['manual-only','other'],protocol:'anthropic-messages',apiKey:'dummy-only-here'}]);
  assert.doesNotMatch(f.root.outerHTML,/dummy-only-here/);
});

test('stale settings or pairing invalidate a discovery draft until an explicit reload',async t=>{
  for(const [status,code,reason] of [
    [409,'reader_api_conflict',/设置.*变化/],[409,'reader_api_pairing_changed',/配对.*变化/],
    [401,'auth_failed',/配对/],[403,'reader_api_local',/配对/],
  ] as const){
    const f=await openEditor(t,async()=>{throw new BridgeError('fixture-private',status,code);});
    f.button('edit').click();f.enter('key','synthetic-private');
    f.button('discover').click();await tick();
    assert.equal(f.editor.state,'unavailable');assert.equal(f.field('form').hidden,true);
    assert.equal(f.input('key').value,'');assert.equal(f.button('reload').hidden,false);
    assert.match(f.field('status').textContent!,reason);
    assert.doesNotMatch(f.root.textContent!,/fixture-private|也可手动填写/);
    f.submit();f.button('add').click();assert.equal(f.field('form').hidden,true);assert.deepEqual(f.saves,[]);
    f.button('reload').click();await tick();f.button('edit').click();
    assert.equal(f.field('form').hidden,false);assert.equal(f.input('key').value,'');
  }
});

test('a rejected provider key is distinct from local pairing and does not erase manual models',async t=>{
  const f=await openEditor(t,async()=>{throw new BridgeError('fixture-private',422,'reader_api_models_auth');});
  f.button('edit').click();f.enter('models','manual-model');f.button('discover').click();await tick();
  assert.match(f.field('discovery-status').textContent!,/服务商.*密钥/);
  assert.doesNotMatch(f.field('discovery-status').textContent!,/手动|配对|fixture-private/);
  assert.equal(f.input('models').value,'manual-model');assert.deepEqual(f.saves,[]);
});

test('a definite validation rejection can be corrected without resubmitting or keeping the key',async t=>{
  const f=await openEditor(t,undefined,saved,async()=>{throw new BridgeError('fixture-private',400,'reader_api_invalid');});
  f.button('add').click();f.choose('preset','anthropic');
  f.enter('name','my-provider');f.enter('models','manual-model');f.enter('key','synthetic-private');
  f.button('save').click();await tick();
  assert.equal(f.saves.length,1);assert.equal(f.input('key').value,'');
  assert.equal(f.field('form').hidden,false);assert.equal(f.input('models').value,'manual-model');
  assert.equal(f.select('protocol').value,'anthropic-messages');assert.equal(f.input('name').value,'my-provider');
  assert.match(f.field('status').textContent!,/未保存.*密钥/);
  assert.doesNotMatch(f.root.textContent!,/尚未确认|fixture-private|synthetic-private/);
  f.button('save').click();await tick();assert.equal(f.saves.length,1);
  f.enter('key','replacement-private');f.button('save').click();await tick();assert.equal(f.saves.length,2);
  f.editor.escape();assert.equal(f.field('form').hidden,true);assert.doesNotMatch(f.field('status').textContent!,/未保存/);
});

test('a rejected save identifies the local cause without displaying upstream messages or retrying',async t=>{
  for(const [status,code,reason] of [
    [409,'reader_api_conflict',/设置.*变化/],[401,'auth_failed',/配对/],[403,'reader_api_local',/配对/],
  ] as const){
    const f=await openEditor(t,undefined,saved,async()=>{throw new BridgeError('fixture-private',status,code);});
    f.button('edit').click();f.enter('key','synthetic-private');f.button('save').click();await tick();
    assert.equal(f.saves.length,1);assert.equal(f.input('key').value,'');
    assert.equal(f.button('reload').hidden,false);assert.equal(f.button('add').disabled,true);
    assert.match(f.field('status').textContent!,reason);
    assert.doesNotMatch(f.root.textContent!,/尚未确认|fixture-private|synthetic-private/);
  }
});

test('editing may use a saved key only for its original canonical address and protocol',async t=>{
  const calls:ReaderModelsQuery[]=[];
  const f=await openEditor(t,async query=>{calls.push(query);return {models:[],truncated:false};});
  f.button('edit').click();assert.equal(f.select('protocol').value,'anthropic-messages');
  assert.equal(f.input('key').value,'');f.enter('url','https://MODELS.example:443/v1/');
  f.button('discover').click();await tick();
  assert.deepEqual(calls,[{expectedRevision:9,id:saved.providers[0].id,baseUrl:'https://models.example/v1',protocol:'anthropic-messages'}]);
  f.enter('key','dummy-entered');f.choose('protocol','openai-chat');
  assert.equal(f.input('key').value,'');assert.doesNotMatch(f.field('key-hint').textContent!,/保留/);
  f.button('discover').click();assert.equal(calls.length,1);assert.match(f.field('discovery-status').textContent!,/密钥/);
  f.enter('key','dummy-different');f.button('discover').click();await tick();
  assert.deepEqual(calls[1],{expectedRevision:9,baseUrl:'https://models.example/v1',protocol:'openai-chat',apiKey:'dummy-different'});
  f.button('save').click();await tick();
  assert.deepEqual(f.saves,[{action:'save',expectedRevision:9,id:saved.providers[0].id,name:'我的模型',baseUrl:'https://models.example/v1',
    models:['manual'],protocol:'openai-chat',apiKey:'dummy-different'}]);
});

test('cancelling, closing or changing a discovery binding discards late replies and never saves',async t=>{
  const pending:{finish:(result:ReaderDiscoveredModels)=>void;signal?:AbortSignal}[]=[];
  const f=await openEditor(t,(_input,signal)=>new Promise(finish=>pending.push({finish,signal})));
  f.button('add').click();f.choose('preset','ollama');f.button('discover').click();
  const late={models:['stale-model'],truncated:false};
  for(const next of [()=>f.enter('url','http://127.0.0.1:9001/v1'),()=>f.choose('protocol','openai-responses'),
    ()=>f.enter('key','dummy-replacement'),()=>f.choose('preset','lmstudio'),()=>f.button('cancel').click()]){
    const last=pending.at(-1)!;next();assert.equal(last?.signal?.aborted,true);
    last.finish(late);await tick();assert.equal(f.choices().length,0);
    if(f.field('form').hidden){f.button('add').click();f.choose('preset','vllm');}
    f.button('discover').click();
  }
  const last=pending.at(-1)!;f.editor.hide();last.finish(late);await tick();f.editor.open();f.button('add').click();
  assert.equal(f.choices().length,0);assert.deepEqual(f.saves,[]);
});

test('listing failures allow a manual save and a full model selection can be changed without dropping manual IDs',async t=>{
  let fail=true;
  const f=await openEditor(t,async()=>{if(fail)throw Error('private-upstream-detail');return {models:['added','existing','spare'],truncated:false};});
  f.button('add').click();f.choose('preset','ollama');f.enter('models','existing');
  f.button('discover').click();await tick();
  assert.match(f.field('discovery-status').textContent!,/手动/);assert.doesNotMatch(f.root.textContent!,/private-upstream-detail/);
  fail=false;f.button('discover').click();await tick();
  const manual=Array.from({length:30},(_,i)=>'manual-'+i).join('\n');
  f.enter('models',manual+'\nexisting');f.choices()[0].click();f.choices()[2].click();
  assert.equal(f.input('models').value,manual+'\nexisting\nadded');assert.equal(f.choices()[2].disabled,true);
  f.choices()[1].click();assert.equal(f.choices()[2].disabled,false);f.choices()[2].click();
  f.button('save').click();await tick();assert.equal(f.saves.length,1);
  assert.equal(f.saves[0].action,'save');
  if(f.saves[0].action==='save')assert.deepEqual(f.saves[0].models,[...manual.split('\n'),'added','spare']);
});

test('a late listing cannot attach to an address replaced before its change event fires',async t=>{
  let finish!:(value:ReaderDiscoveredModels)=>void;
  const f=await openEditor(t,()=>new Promise(resolve=>{finish=resolve;}));
  f.button('add').click();f.choose('preset','ollama');f.button('discover').click();
  f.input('url').value='http://127.0.0.1:5555/v1';
  finish({models:['from-previous-host'],truncated:false});await tick();
  assert.equal(f.choices().length,0);
  assert.doesNotMatch(f.root.textContent!,/from-previous-host/);assert.equal(f.saves.length,0);
});

test('an older Bridge or unsupported model directory still allows an explicitly entered model to be saved',async t=>{
  for(const discover of [undefined,async()=>{throw Error('upstream-private');},
    async()=>{throw new BridgeError('unsupported-route',403,'reader_api_unsupported');}]){
    const f=await openEditor(t,discover);
    f.button('add').click();f.choose('preset','vllm');f.button('discover').click();await tick();
    assert.match(f.field('discovery-status').textContent!,/手动/);assert.doesNotMatch(f.root.outerHTML,/upstream-private/);
    f.enter('models','local/served-model');f.button('save').click();await tick();
    assert.deepEqual(f.saves,[{action:'save',expectedRevision:9,billing:'local',name:'本机 vLLM',baseUrl:'http://127.0.0.1:8000/v1',
      models:['local/served-model'],apiKey:''}]);
  }
});

test('searching for another destination hides the previous credentials and guards save and discovery until a choice',async t=>{
  const calls:ReaderModelsQuery[]=[];
  const f=await openEditor(t,async query=>{calls.push(query);return {models:[],truncated:false};});
  f.button('add').click();f.choose('preset','openclaw');f.enter('key','dummy-gateway');
  f.enter('search','DeepSeek');
  assert.ok(f.input('key').closest('[hidden]'));
  assert.ok(f.select('preset').size>1,'the matching service is a visible row');
  assert.ok([...f.select('preset').options].some(option=>option.value==='deepseek'));
  f.button('discover').click();f.submit();f.button('save').click();await tick();
  assert.deepEqual(calls,[]);assert.deepEqual(f.saves,[]);
  f.button('clear-search').click();assert.equal(f.select('preset').value,'openclaw');assert.equal(f.input('key').value,'dummy-gateway');
  f.enter('search','DeepSeek');f.choose('preset','deepseek');assert.equal(f.input('key').value,'');
  assert.equal(f.input('key').closest('[hidden]'),null);assert.equal(f.input('url').value,'https://api.deepseek.com');
  f.enter('search','unsupported-product-987');f.button('use-custom').click();
  assert.equal(f.select('preset').value,'custom');assert.equal(f.input('url').value,'');assert.deepEqual(f.saves,[]);
});

test('a complete API method URL cannot be used for new bindings and legacy base paths remain editable',async t=>{
  const calls:ReaderModelsQuery[]=[];
  const snapshot={...saved,providers:[{...saved.providers[0],baseUrl:'https://models.example/v1/messages'}]};
  const f=await openEditor(t,async query=>{calls.push(query);return {models:[],truncated:false};},snapshot);
  f.button('add').click();f.choose('preset','anthropic');f.enter('models','custom-text');
  for(const route of ['/responses','/messages','/models']){
    f.enter('url','https://new.example/v1'+route);f.enter('key','dummy-user-key');
    f.button('discover').click();f.submit();await tick();
    assert.deepEqual(calls,[]);assert.deepEqual(f.saves,[]);assert.match(f.field('status').textContent!,/基础地址/);
  }
  f.button('cancel').click();f.button('edit').click();f.button('discover').click();await tick();
  assert.deepEqual(calls,[{expectedRevision:9,id:saved.providers[0].id,baseUrl:'https://models.example/v1/messages',protocol:'anthropic-messages'}]);
  f.enter('models','renamed');f.submit();await tick();assert.equal(f.saves.length,1);
});
