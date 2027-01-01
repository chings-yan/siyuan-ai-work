import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ModelChatStore} from '../src/model-chat/store.ts';
import {ModelChatService} from '../src/model-chat/service.ts';
import {ModelChatPanel, type ModelChatPanelOptions} from '../src/model-chat/panel.ts';
import type {ModelChatTarget} from '../src/model-chat/contracts.ts';

const scope = {kind:'reader',id:'20261115090000-work001'} as const;
const api:ModelChatTarget = {kind:'api',id:'profile-alpha',model:'glm-study',label:'智谱',identity:'1'.repeat(64)};
const second:ModelChatTarget = {...api,id:'profile-beta',model:'glm-long',label:'智谱',identity:'2'.repeat(64)};
const openclaw:ModelChatTarget = {kind:'openclaw',id:'local-host',model:'openclaw/study',label:'本机阅读 Agent',identity:'3'.repeat(64)};

function view() {
  const dom=new JSDOM('<!doctype html><main data-hermes-plugin="test-plugin"><section></section></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector<HTMLElement>('section')!;
  const field=<T extends HTMLElement>(name:string)=>{
    const element=root.querySelector<T>('[data-mc-'+name+']');
    assert.ok(element,'应显示控件 '+name);return element;
  };
  function choose(name:string,label:string) {
    const select=field<HTMLSelectElement>(name);
    const opt=[...select.options].find(option=>option.textContent!.includes(label));
    assert.ok(opt,'目录中缺少 '+label);assert.equal(opt.disabled,false);
    select.value=opt.value;select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  }
  function type(value:string) {
    const input=field<HTMLTextAreaElement>('input');
    input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));return input;
  }
  return {dom,root,field,choose,type};
}

type Catalog = Awaited<ReturnType<ModelChatPanelOptions['service']['catalog']>>;
function deferred<T>() {
  let resolve!:(value:T)=>void;
  const promise=new Promise<T>(done=>{resolve=done;});return {promise,resolve};
}
const tick=()=>new Promise<void>(resolve=>setTimeout(resolve,0));
type Client=NonNullable<ConstructorParameters<typeof ModelChatService>[0]['client']>;
type Turn=ReturnType<Client>['modelChatTurn'];
function localService(t:import('node:test').TestContext,catalog:ReturnType<Client>['modelChatCatalog'],turn:Turn=async()=>assert.fail('此视图操作不得发送问题')) {
  const values=new Map<string,unknown>();
  const store=new ModelChatStore({loadData:async k=>structuredClone(values.get(k)),saveData:async(k,v)=>{values.set(k,structuredClone(v));}},'ui-test');
  const service=new ModelChatService({store,config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:'f'.repeat(64)}),
    client:()=>({modelChatCatalog:catalog,modelChatTurn:turn})});
  t.after(()=>service.dispose());return service;
}

// The catalog probes are external. With an empty local index, opening this view must stay read-only.
test('opening ordinary chat loads saved providers, while a late Codex login check cannot replace the chosen API',async t=>{
  const {dom,root,field,choose}=view();
  const native=deferred<Catalog>(),probes:string[]=[];
  const service=localService(t,async kind=>{probes.push(kind);return kind==='codex'?native.promise:{choices:[api,second,openclaw]};});
  const panel=new ModelChatPanel({element:root,scope,service});
  assert.deepEqual(probes,[]);
  try {
    await panel.open();assert.deepEqual(probes,['api']);assert.equal(root.dataset.hermesPlugin,'test-plugin');
    choose('provider','智谱');choose('model','glm-long');
    assert.match(field('auth').textContent!,/标准 API/);
    field<HTMLButtonElement>('accounts').click();await tick();
    assert.deepEqual(probes,['api'],'choosing local logins never probes an account');
    assert.equal(field('local-logins').hidden,false);assert.equal(field('fields').hidden,true);
    assert.equal(field<HTMLButtonElement>('create').disabled,true);
    field<HTMLButtonElement>('codex').click();assert.equal(probes.filter(kind=>kind==='codex').length,1);
    field<HTMLButtonElement>('api').click();await tick();
    native.resolve({choices:[],notice:'请先在本机完成 Codex 登录。'});await tick();
    assert.equal(field<HTMLButtonElement>('create').disabled,false);
    assert.equal(field<HTMLSelectElement>('model').selectedOptions[0].textContent,'glm-long');
    assert.doesNotMatch(field('catalog-status').textContent!,/登录/);
    choose('provider','本机阅读 Agent');assert.match(field('auth').textContent!,/OpenClaw/);
    assert.match(field('method-hint').textContent!,/Agent.*工具|工具.*Agent/);
  } finally {panel.dispose();dom.window.close();}
});

test('offline or unsigned sources allow provider management but never invent an available model',async t=>{
  const {dom,root,field}=view();let managers=0;
  const service=localService(t,async kind=>({choices:[],notice:kind==='codex'?'请在本机 Codex 登录后刷新。':'请先配对本机 Bridge。'}));
  const panel=new ModelChatPanel({element:root,scope,service,manageProviders:()=>{managers++;}});
  try {
    await panel.open();assert.equal(field<HTMLButtonElement>('create').disabled,true);
    assert.match(field('catalog-status').textContent!,/配对/);
    field<HTMLButtonElement>('manage').click();await tick();assert.equal(managers,1);
    assert.equal(field('plans').querySelector('summary')!.textContent,'我的订阅如何接入？');
    assert.match(field('plans').textContent!,/MiniMax/);
    field<HTMLButtonElement>('accounts').click();field<HTMLButtonElement>('codex').click();await tick();assert.match(field('catalog-status').textContent!,/本机 Codex 登录/);
    assert.equal(field<HTMLButtonElement>('create').disabled,true);assert.equal(root.querySelector('input[type=password]'),null);
    assert.match(root.textContent!,/GLM Coding Plan/);
  } finally {panel.dispose();dom.window.close();}
});

const articleId='20261203000000-source1';
test('a catalog refresh preserves the insertion point, selected history text, unsaved draft and the bound model',async t=>{
  const {dom,root,field,type}=view(),document=root.ownerDocument;
  const service=localService(t,async()=>({choices:[openclaw]}));
  const existing=await service.store.create(scope,second,'比较两篇文章'),question='为什么结论不同？';
  await service.store.setDraft(scope,existing.id,question);
  const operation=await service.store.begin(scope,existing.id,question,null,question);
  await service.store.complete(scope,existing.id,operation.id,'两篇文章使用了不同的样本。');
  await service.store.setDraft(scope,existing.id,'草稿中的选区');
  const panel=new ModelChatPanel({element:root,scope,service});
  try {
    await panel.open();assert.equal(field<HTMLTextAreaElement>('input').value,'草稿中的选区');
    const answer=field('log').querySelector('[data-message-id="'+operation.id+'-assistant"]');assert.ok(answer);
    const text=answer.querySelector('.sac-markdown-fallback')!.firstChild!;
    const range=document.createRange();range.setStart(text,0);range.setEnd(text,4);
    document.getSelection()!.addRange(range);
    await panel.refresh();assert.equal(document.getSelection()!.toString(),'两篇文章');
    const input=type('我正在输入的问题');input.focus();input.setSelectionRange(2,5,'backward');
    await panel.refresh();assert.equal(document.activeElement,input);assert.equal(input.value,'我正在输入的问题');
    assert.deepEqual([input.selectionStart,input.selectionEnd,input.selectionDirection],[2,5,'backward']);
    assert.match(field('source').textContent!,/智谱.*glm-long/);
    await panel.flushDraft();assert.equal((await service.store.read(scope)).chats[0].draft,'我正在输入的问题');
  } finally {panel.dispose();dom.window.close();}
});

async function until(predicate:()=>boolean|Promise<boolean>) {
  const expires=Date.now()+2000;
  while(!await predicate()){assert.ok(Date.now()<expires,'操作未在预期时间完成');await tick();}
}
async function fixture(t:import('node:test').TestContext,reply:(messages:{role:string;content:string}[],signal?:AbortSignal)=>Promise<string>) {
  const ui=view(),bridgeCalls:{target:ModelChatTarget;messages:{role:string;content:string}[]}[]=[];
  const service=localService(t,async kind=>({choices:kind==='api'?[api,second,openclaw]:[]}),
    async(input,signal)=>{bridgeCalls.push(structuredClone(input));return reply(input.messages,signal);});
  const store=service.store;
  let selection=true,captures=0;const adopted:{content:string;current:()=>boolean}[]=[];
  const panel=new ModelChatPanel({element:ui.root,scope,service,sourceDocumentId:()=>articleId,
    shares:[{id:'article',label:'当前原文'},{id:'selection',label:'原文选段',available:()=>selection}],
    prepare:async id=>{captures++;return {title:'合成原文',text:id==='selection'?'两组样本的温度相同。':'两组样本的温度相同。第二段未选。',sourceDocumentId:articleId};},
    adopt:async(_id,_message,content,current)=>{adopted.push({content,current});},
  });
  t.after(()=>{panel.dispose();ui.dom.window.close();});await panel.open();
  return {...ui,panel,store,bridgeCalls,adopted,captures:()=>captures,unselect:()=>{selection=false;panel.updateShares();}};
}

test('new and resumed chats use their bound model and share only the selected passage for the current question',async t=>{
  const f=await fixture(t,async()=> '两组温度相同，比较时应检查其他实验条件。');
  const {field}=f;
  f.choose('provider','智谱');f.choose('model','glm-long');field<HTMLButtonElement>('create').click();
  await until(()=>!field<HTMLTextAreaElement>('input').disabled&&field('source').textContent!.includes('glm-long'));
  f.type('哪一个条件相同？');assert.equal(f.panel.selectShare('selection'),true);
  field<HTMLButtonElement>('send').click();await until(()=>!!field('log').querySelector('[data-copy-reply]'));
  assert.equal(f.bridgeCalls.length,1);assert.equal(f.bridgeCalls[0].target.identity,second.identity);
  assert.match(f.bridgeCalls[0].messages[0].content,/两组样本的温度相同/);assert.doesNotMatch(f.bridgeCalls[0].messages[0].content,/第二段未选/);
  field<HTMLButtonElement>('adopt').click();await tick();assert.equal(f.adopted[0].current(),true);
  assert.equal(f.panel.selectShare('none'),true);f.type('和上一条有什么关系？');field<HTMLButtonElement>('send').click();
  await until(()=>field('log').querySelectorAll('[data-copy-reply]').length===2);
  assert.equal(f.captures(),1);assert.equal(f.bridgeCalls[1].messages.length,3);
  assert.equal(f.bridgeCalls[1].messages.at(-1)!.content,'和上一条有什么关系？');
  const id=(await f.store.read(scope)).activeChatId!;f.type('下次再讨论的草稿');
  field<HTMLButtonElement>('new').click();await until(()=>!field('picker').hidden);
  f.choose('provider','本机阅读 Agent');field<HTMLButtonElement>('create').click();
  await until(()=>field('source').textContent!.includes('openclaw/study'));
  assert.equal(f.adopted[0].current(),false);assert.equal(field<HTMLTextAreaElement>('input').value,'');
  const chats=field<HTMLSelectElement>('chat');chats.value=id;chats.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>field<HTMLTextAreaElement>('input').value==='下次再讨论的草稿');
  assert.match(field('source').textContent!,/智谱.*glm-long/);assert.equal(f.bridgeCalls.length,2);
  f.panel.selectShare('selection');f.unselect();assert.equal(field<HTMLButtonElement>('send').disabled,true);
});

test('stopping keeps the question for explicit recovery; refresh, archive, restore and delete never resubmit it',async t=>{
  const f=await fixture(t,async(_messages,signal)=>new Promise<string>((_ok,reject)=>{
    if(signal?.aborted){reject(signal.reason);return;}signal?.addEventListener('abort',()=>reject(signal.reason),{once:true});
  }));
  const archiveGate=deferred<void>(),lifecycle=f.store.lifecycle.bind(f.store);
  t.after(()=>archiveGate.resolve());
  f.store.lifecycle=async (...args:Parameters<ModelChatStore['lifecycle']>)=>{
    await lifecycle(...args);
    if(args[2]==='archive')await archiveGate.promise;
  };
  const {field}=f;field<HTMLButtonElement>('create').click();await until(()=>!!field('source').textContent);
  f.type('这句话怎么理解？');field<HTMLButtonElement>('send').click();await until(()=>f.bridgeCalls.length===1&&!field('stop').hidden);
  field<HTMLButtonElement>('stop').click();await until(()=>!field('recover').hidden);
  await f.panel.refresh();assert.equal(f.bridgeCalls.length,1);assert.equal(field<HTMLButtonElement>('send').disabled,true);
  field<HTMLButtonElement>('recover').click();await until(()=>field('recover').hidden);
  assert.equal(field<HTMLTextAreaElement>('input').value,'这句话怎么理解？');assert.equal(f.bridgeCalls.length,1);
  field<HTMLButtonElement>('archive').click();await until(()=>(f.store.read(scope)).then(s=>s.chats[0].lifecycle==='archived'));
  // Persistence can finish before the view action. Exercise that boundary before waiting for its next usable control.
  assert.equal(field<HTMLButtonElement>('archived').disabled,true);
  assert.equal(f.bridgeCalls.length,1);
  archiveGate.resolve();await until(()=>!field<HTMLButtonElement>('archived').disabled);
  field<HTMLButtonElement>('archived').click();await until(()=>!field('restore').hidden);
  assert.equal(field<HTMLTextAreaElement>('input').readOnly,true);
  field<HTMLButtonElement>('restore').click();await until(()=>!field<HTMLTextAreaElement>('input').readOnly);
  field<HTMLButtonElement>('delete').click();await until(()=>!field('confirm').hidden);
  field<HTMLButtonElement>('cancel-delete').click();assert.equal((await f.store.read(scope)).chats.length,1);
  field<HTMLButtonElement>('delete').click();field<HTMLButtonElement>('confirm-delete').click();
  await until(()=>f.store.read(scope).then(s=>s.chats.length===0));assert.equal(f.bridgeCalls.length,1);
});

test('a hidden Reader never finishes an interrupted Codex catalog check or reopens it without an explicit check',async t=>{
  const f=view(),gate=deferred<Catalog>(),probes:string[]=[];let visible=true;
  const service=localService(t,async kind=>{
    probes.push(kind);
    return kind==='codex'&&probes.filter(k=>k==='codex').length===1?gate.promise:{choices:kind==='api'?[api]:[],notice:kind==='codex'?'请在本机登录 Codex。':''};
  });
  const panel=new ModelChatPanel({element:f.root,scope,service,current:()=>visible});
  t.after(()=>{panel.dispose();f.dom.window.close();});await panel.open();
  f.field<HTMLButtonElement>('accounts').click();f.field<HTMLButtonElement>('codex').click();visible=false;panel.visibilityChanged();
  gate.resolve({choices:[{...api,kind:'codex',label:'过期身份'}]});await tick();
  visible=true;panel.visibilityChanged();await tick();
  await panel.refresh(); // Called when the common provider editor closes in a different visible panel.
  assert.equal(probes.filter(k=>k==='codex').length,1);
  assert.equal(f.field<HTMLButtonElement>('create').disabled,true);assert.equal(f.field<HTMLButtonElement>('refresh').disabled,false);
  assert.doesNotMatch(f.field('provider').textContent!,/过期身份/);
  f.field<HTMLButtonElement>('refresh').click();await until(()=>probes.filter(k=>k==='codex').length===2);
  await until(()=>f.field('catalog-status').textContent!.includes('请在本机登录 Codex'));
});

test('a failed draft save keeps local typing across refresh until the person expressly chooses a draft',async t=>{
  const f=view(),service=localService(t,async()=>({choices:[api]}));
  const chat=await service.store.create(scope,api);
  const panel=new ModelChatPanel({element:f.root,scope,service});
  t.after(()=>{panel.dispose();f.dom.window.close();});await panel.open();
  await service.store.setDraft(scope,chat.id,'另一窗口的草稿');
  const editor=f.type('这里没有保存的输入');editor.focus();editor.setSelectionRange(1,4);
  await assert.rejects(panel.flushDraft(),/草稿/);await panel.refresh();
  assert.match(f.field('status').textContent!,/草稿/);assert.equal(editor.value,'这里没有保存的输入');
  assert.deepEqual([editor.selectionStart,editor.selectionEnd],[1,4]);
  assert.equal((await service.store.read(scope)).chats[0].draft,'另一窗口的草稿');
  f.field<HTMLButtonElement>('load-draft').click();await until(()=>editor.value==='另一窗口的草稿');
  assert.equal(f.field('save-draft').hidden,true);assert.equal(f.field('load-draft').hidden,true);
});

test('an archive change from another window keeps an unsaved local question available to copy before switching',async t=>{
  const f=view(),service=localService(t,async()=>({choices:[api,second]}));
  const first=await service.store.create(scope,api,'第一项'),secondChat=await service.store.create(scope,second,'第二项');
  await service.store.select(scope,first.id);
  const panel=new ModelChatPanel({element:f.root,scope,service});
  t.after(()=>{panel.dispose();f.dom.window.close();});await panel.open();
  await service.store.lifecycle(scope,first.id,'archive');
  const editor=f.type('仍在输入的资料比较');editor.focus();editor.setSelectionRange(0,4);
  service.changed();await until(()=>f.field('status').textContent!.includes('复制'));
  assert.equal(editor.value,'仍在输入的资料比较');assert.deepEqual([editor.selectionStart,editor.selectionEnd],[0,4]);
  assert.equal(f.field<HTMLButtonElement>('send').disabled,true);assert.match(f.field('status').textContent!,/复制/);
  f.field<HTMLButtonElement>('discard-draft').click();await until(()=>f.field<HTMLSelectElement>('chat').value===secondChat.id);
  assert.equal(editor.value,'');assert.deepEqual((await service.store.read(scope)).chats.map(c=>c.draft),['','']);
});

test('订阅套餐跳转只在发起新对话的面板读取一次 Codex，退出选择后不再响应旧回调',async t=>{
 const {root,field,dom}=view(),probes:string[]=[];
 const target:ModelChatTarget={...api,kind:'codex',label:'Codex · sample',model:'sample'};
 const service=localService(t,async kind=>{probes.push(kind);return {choices:kind==='api'?[api]:[target]};});
 let use:(()=>void)|undefined;
 const panel=new ModelChatPanel({element:root,scope,service,manageProviders:(_opener,select)=>{use=select;}});
 try{
  await panel.open();field<HTMLButtonElement>('manage').click();
  assert.deepEqual(probes,['api']);assert.ok(use);use();use();await tick();
  assert.deepEqual(probes,['api','codex']);
  assert.equal(field<HTMLSelectElement>('model').selectedOptions[0].textContent,'sample');
  assert.equal(field<HTMLButtonElement>('create').disabled,false);
  assert.equal((await service.store.read(scope)).chats.length,0);
  field<HTMLButtonElement>('api').click();await tick();use();await tick();
  assert.deepEqual(probes,['api','codex','api']);
 }finally{panel.dispose();dom.window.close();}
});

test('切换到 Codex 只读目录，主动登录后恢复选择，离开面板会取消授权',async t=>{
  const {dom,root,field}=view();
  let ok=false,hold=false,aborted=false;
  const actions:string[]=[];
  const service=localService(t,async kind=>kind==='api'?{choices:[api]}:ok?{choices:[{...api,kind:'codex',model:'text-demo'}]}:{choices:[],issue:'chat_codex_unavailable'});
  Object.assign(service,{codexSubscription:async(action:string,signal:AbortSignal)=>{
    actions.push(action);
    if(hold)await new Promise<void>(resolve=>signal.addEventListener('abort',()=>{aborted=true;resolve();},{once:true}));
    if(action==='login')ok=true;
  }});
  const panel=new ModelChatPanel({element:root,scope,service});
  try{
    await panel.open();field('accounts').click();field('codex').click();await tick();
    const login=()=>root.querySelector<HTMLButtonElement>('[data-codex-connect]')!;
    assert.ok(login());assert.equal(actions.length,0);
    login().click();await tick();
    assert.deepEqual(actions,['prepare','login']);assert.match(field('model').textContent!,/text-demo/);
    ok=false;hold=true;field('refresh').click();await tick();
    login().click();field('api').click();await tick();
    assert.equal(aborted,true);assert.equal(actions.length,3);
  }finally{panel.dispose();dom.window.close();}
});

test('Codex displays only returned levels, binds an explicit choice and changes strength without switching transcripts',async t=>{
  const f=view(),target:ModelChatTarget={...api,kind:'codex',label:'Codex',model:'model-a'};
  const other={...target,model:'model-b',identity:second.identity};
  const sent:ModelChatTarget[]=[];
  const service=localService(t,async()=>({choices:[target,other],reasoning:{
    [target.identity]:{efforts:['low','high'],defaultEffort:'low'},[other.identity]:{efforts:['medium']}
  }}),async input=>{sent.push(input.target);return '已收到';});
  const panel=new ModelChatPanel({element:f.root,scope,service,defaultTarget:()=>({kind:'codex',identity:target.identity,reasoningEffort:'high'})});
  t.after(()=>{panel.dispose();f.dom.window.close();});
  await panel.open();
  const choose=(s:HTMLSelectElement,value:string)=>{s.value=value;s.dispatchEvent(new f.dom.window.Event('change'));};
  const sel=f.field('effort').querySelector('select')!;
  assert.equal(sel.value,'high');assert.deepEqual([...sel.options].map(o=>o.value),['','low','high']);
  f.choose('model','model-b');assert.equal(sel.value,'');assert.deepEqual([...sel.options].map(o=>o.value),['','medium']);
  f.choose('model','model-a');choose(sel,'');
  await panel.refresh(true);assert.equal(sel.value,'');
  choose(sel,'low');await panel.refresh(true);assert.equal(sel.value,'low');f.field('create').click();
  await until(()=>!f.field('compose').hidden&&!f.field<HTMLTextAreaElement>('input').disabled);
  const id=(await service.store.read(scope)).activeChatId!;
  const draft=f.type('我的草稿');
  assert.equal(f.field('refresh').title,'刷新模型目录');
  assert.ok(f.field('refresh').querySelector('svg'));
  assert.equal(f.field('read-level').textContent,'读取思考强度');
  f.field('read-level').click();
  await until(()=>!f.field('current-level').hidden);
  assert.equal(f.field('read-level').getAttribute('aria-label'),'刷新思考强度');
  assert.ok(f.field('read-level').querySelector('svg'));
  const active=f.field('current-level').querySelector('select')!;
  assert.match(f.field('source').textContent!,/当前会话/);
  assert.match(f.field('pinned-hint').textContent!,/新建对话/);
  assert.equal(active.value,'low');
  choose(active,'high');f.field('save-level').click();
  await until(()=>f.field('source').textContent!.includes('思考强度 高')&&!f.field<HTMLButtonElement>('send').disabled);
  assert.equal(draft.value,'我的草稿');
  assert.equal((await service.store.read(scope)).activeChatId,id);
  f.field('send').click();await until(()=>sent.length===1);
  assert.equal(sent[0].identity,target.identity);assert.equal(sent[0].reasoningEffort,'high');
  await until(()=>!!f.field('log').querySelector('[data-copy-reply]'));
  await assert.rejects(service.store.setEffort(scope,id,{...target,reasoningEffort:'low'},''));
  await service.store.setEffort(scope,id,sent[0],'');
  assert.equal((await service.store.read(scope)).chats[0].target.reasoningEffort,undefined);
});

test('opening the model panel with a saved API default does not contact the provider or guess a missing model',async t=>{
  const f=view(),requests:string[]=[];
  const service=localService(t,async kind=>({choices:[api]}));
  service.reasoning=async target=>{requests.push(target.identity);return requests.length===1?{efforts:['low','high']}:undefined;};
  let identity=api.identity;
  const panel=new ModelChatPanel({element:f.root,scope,service,defaultTarget:()=>({kind:'api',identity,reasoningEffort:'high'})});
  t.after(()=>{panel.dispose();f.dom.window.close();});
  await panel.open();assert.deepEqual(requests,[]);
  const select=f.field('effort').querySelector('select')!;
  assert.ok(select.closest('label')!.hidden);
  assert.equal(select.options.length,0);
  assert.match(f.field('effort').textContent!,/上次.*高/);
  f.field('effort').querySelector('button')!.click();await tick();
  assert.deepEqual(requests,[identity]);assert.equal(select.options.length,3);
  assert.equal(select.value,'high');assert.ok(!select.closest('label')!.hidden);
  f.field('effort').querySelector('button')!.click();await tick();
  assert.ok(select.closest('label')!.hidden);
  assert.ok(f.field<HTMLButtonElement>('create').disabled);
  f.field('effort').querySelector<HTMLButtonElement>('[data-effort-reset]')!.click();
  assert.equal(f.field<HTMLButtonElement>('create').disabled,false);
  identity=second.identity;panel.preferencesChanged();await tick();
  assert.ok(f.field('effort').hidden);
  assert.ok(f.field<HTMLButtonElement>('create').disabled);
  assert.equal(f.field<HTMLSelectElement>('model').value,'');
});

test('管理对话使用独立菜单，Esc 回到入口，点击其他区域和卸载均关闭',async t=>{
  const {dom,root,field}=view();
  const panel=new ModelChatPanel({element:root,scope,service:localService(t,async()=>({choices:[api]}))});
  try{
    const menu=field<HTMLDetailsElement>('menu'),summary=menu.querySelector('summary')!;
    assert.equal(summary.textContent,'管理对话');
    summary.click();await tick();assert.equal(menu.open,true);
    field('archived').focus();
    field('archived').dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(menu.open,false);assert.equal(dom.window.document.activeElement,summary);
    summary.click();await tick();root.click();assert.equal(menu.open,false);
    summary.click();await tick();panel.dispose();assert.equal(menu.open,false);
  }finally{panel.dispose();dom.window.close();}
});

test('超时后继续编辑不提交，重发前提示可能已送达，双击和连续回车只发一次',async t=>{
  const f=await fixture(t,async()=>{throw new DOMException('timeout','TimeoutError');});
  const {field}=f;
  field<HTMLButtonElement>('create').click();await until(()=>!!field('source').textContent);
  const draft=f.type('先核对这条消息');
  const send=field<HTMLButtonElement>('send');
  send.click();send.click();
  for(let i=0;i<2;i++)draft.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{ctrlKey:true,key:'Enter'}));
  const recover=field<HTMLButtonElement>('recover');
  await until(()=>!recover.hidden);
  assert.equal(f.bridgeCalls.length,1);
  assert.equal(recover.textContent,'继续编辑草稿');
  assert.match(field('status').textContent!,/可能已.*不会自动重发/);
  recover.click();recover.click();await until(()=>!draft.readOnly);
  await f.panel.refresh();
  assert.equal(draft.value,'先核对这条消息');
  assert.equal(f.bridgeCalls.length,1);
  assert.match(field('status').textContent!,/未确认.*重复/);
  assert.equal(send.textContent,'重新发送');
  f.type('修改问题');assert.equal(send.textContent,'发送');
  assert.doesNotMatch(field('status').textContent!,/重复/);
});

test('目录认证失败只给连接操作，已连接但空目录引导添加服务商',async t=>{
 const {BridgeError}=await import('../src/bridge.ts');
 const ui=view();let empty=false,checks=0;
 const service=localService(t,async()=>{
  if(!empty)throw new BridgeError('Bridge 请求失败（HTTP 401）http://127.0.0.1:8782',401,'unauthorized');
  return {choices:[]};
 });
 const panel=new ModelChatPanel({element:ui.root,scope,service,manageProviders:async()=>{},openConnectionSettings:()=>{checks++;}});
 t.after(()=>{panel.dispose();ui.dom.window.close();});
 await panel.open();
 const status=ui.field('catalog-status');
 assert.doesNotMatch(status.textContent!,/Bridge|401|8782|127\.0/);
 assert.match(status.textContent!,/连接|配对/);
 const check=ui.field<HTMLButtonElement>('connection');
 assert.equal(check.hidden,false);check.click();assert.equal(checks,1);
 empty=true;await panel.refresh();assert.match(status.textContent!,/添加连接/);
 assert.equal(check.hidden,true);
 assert.equal(ui.field<HTMLButtonElement>('create').disabled,true);
});

test('首次使用模型对话缺少本机配对时，直接提供连接入口，不误报服务商认证失败',async t=>{
 const ui=view();
 const store=new ModelChatStore({loadData:async()=>undefined,saveData:async()=>assert.fail('未配对时不应写入')},'unpaired');
 const service=new ModelChatService({store,config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''}),
  client:()=>assert.fail('尚未配对不能读取目录')});
 let opened=0;
 const panel=new ModelChatPanel({element:ui.root,scope,service,openConnectionSettings:()=>{opened++;}});
 t.after(()=>{panel.dispose();service.dispose();ui.dom.window.close();});
 await panel.open();
 const status=ui.field('catalog-status').textContent!;
 assert.match(status,/还没有完成配对/);
 assert.doesNotMatch(status,/认证失败|拒绝|Bridge|HTTP/);
 const button=ui.field<HTMLButtonElement>('connection');
 assert.equal(button.hidden,false);assert.equal(button.textContent,'前往配对');button.click();assert.equal(opened,1);
});

test('new conversation picks one of two identically named models in place and binds its exact identity',async t=>{
 const {root,field,dom}=view();
 const plan:ModelChatTarget={...api,identity:'f'.repeat(64),kind:'codex',label:'Codex'};
 const service=localService(t,async kind=>({choices:[kind==='codex'?plan:api]}));
 let opened=0;
 const panel=new ModelChatPanel({element:root,scope,service,manageProviders:()=>{opened++;}});
 try{
   await panel.open();root.querySelector<HTMLButtonElement>('.dx-trigger')!.click();await tick();
   const rows=root.querySelectorAll<HTMLButtonElement>('.dx-menu [role=option]');
   assert.equal(rows.length,2);assert.equal(opened,0);rows[0].click();
   assert.match(root.querySelector('.dx-trigger')!.textContent!,/glm-study.*ChatGPT/);
   field('create').click();
   // The store checksums and reads back the binding before showing the composer.
   await until(()=>!field('compose').hidden);
   assert.equal((await service.store.read(scope)).chats[0].target.identity,plan.identity);
 }finally{panel.dispose();dom.window.close();}
});

test('missing default never enables a prior manual target, even when it has the same name',async t=>{
 const f=view(),previous={...second,model:api.model,label:'同名按量账户'};
 let list=[api,previous];
 const service=localService(t,async kind=>({choices:kind==='api'?list:[]}));
 const panel=new ModelChatPanel({element:f.root,scope,service,defaultTarget:()=>({kind:'api',identity:api.identity})});
 t.after(()=>{panel.dispose();f.dom.window.close();});
 await panel.open();f.root.querySelector<HTMLButtonElement>('.dx-trigger')!.click();await tick();
 f.root.querySelector<HTMLButtonElement>('[data-dx-key="'+previous.identity+'"]')!.click();f.field('create').click();
 await until(()=>!f.field('compose').hidden);
 list=[previous];f.field('new').click();await until(()=>!f.field('picker').hidden);
 await tick();assert.ok(f.field<HTMLButtonElement>('create').disabled);
 assert.doesNotMatch(f.root.querySelector('.dx-trigger')!.textContent!,/同名按量/);
 f.field('create').click();await tick();assert.equal((await service.store.read(scope)).chats.length,1);
});

test('无直达按钮时指向真实配对页，不误导用户切换服务商',async t=>{
 const ui=view();
 const store=new ModelChatStore({loadData:async()=>undefined,saveData:async()=>assert.fail()},'pair-path');
 const service=new ModelChatService({store,config:()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''}),
   client:()=>assert.fail('未配对不读目录')});
 const panel=new ModelChatPanel({element:ui.root,scope,service});
 t.after(()=>{panel.dispose();service.dispose();ui.dom.window.close();});
 await panel.open();
 assert.match(ui.field('catalog-status').textContent!,/全局设置 → 模型与连接 → 订阅与连接 → Hermes 与本机 Bridge/);
});
test('会话绑定行仅显示当前连接身份的额度声明，刷新后不沿用旧值',async t=>{
 const f=view();
 let metered=true;
 const service=localService(t,async kind=>({choices:kind==='api'?[api,second]:[],
   billing:{[second.identity]:'local',[api.identity]:metered?'metered':'plan'}}));
 const panel=new ModelChatPanel({element:f.root,scope,service});
 t.after(()=>{panel.dispose();f.dom.window.close();});
 await panel.open();f.root.querySelector<HTMLButtonElement>('.dx-trigger')!.click();await tick();
 f.root.querySelector<HTMLButtonElement>('[data-dx-key="'+api.identity+'"]')!.click();f.field('create').click();
 await until(()=>!f.field('compose').hidden);
 assert.match(f.field('source').textContent!,/按量/);
 metered=false;await panel.refresh();
 assert.match(f.field('source').textContent!,/套餐/);
 assert.doesNotMatch(f.field('source').textContent!,/按量/);
});
