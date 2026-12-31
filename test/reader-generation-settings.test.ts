import {resolveReadingModel} from '../src/reader/generation-model.ts';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createServer} from 'node:http';
import {BridgeError,HermesBridgeClient} from '../src/bridge.ts';
import {CAP,listen,close} from './helpers/reader-a2a-fixture.ts';
import type {ReaderApiProviderChange, ReaderApiProviders} from '../src/bridge.ts';
import type {WorkMapChoice} from '../src/reader/work-map-types.ts';
import {ReaderGenerationModelService} from '../src/reader/generation-model-service.ts';
import {ReaderModelApiSettingsSession} from '../src/reader/model-api-settings-session.ts';
import {ReaderGenerationSettings,generationTarget,type ReaderGenerationSettingsOptions} from '../src/reader/generation-settings.ts';

const A = '20261130120000-work001', B = '20261130120000-work002';
const alpha:WorkMapChoice = {name:'精读助手', profile:'reading', agentId:'alpha', connectionId:'hermes-a2a-local', installId:null, identity:'a'.repeat(64)};
const beta:WorkMapChoice = {...alpha, name:'课堂助手', profile:'study', agentId:'beta', identity:'b'.repeat(64)};
function apiChoice(name:string, profile:string, letter:string):WorkMapChoice {
  const identity = letter.repeat(64);
  return {...alpha, connectionId:'reader-model-api', agentId:'reader-api-'+identity.slice(0,32), name, profile, identity};
}
const first = apiChoice('松林', 'small', 'c'), large = apiChoice('松林', 'large', 'd'), second = apiChoice('平湖', 'small', 'e');
const pineId='11111111-1111-4111-8111-111111111111', lakeId='22222222-2222-4222-8222-222222222222';
const directory:ReaderApiProviders = {revision:7,providers:[
  {id:pineId,name:'松林',baseUrl:'https://pine.example/v1',keyPresent:true,models:[{model:'small',identity:first.identity},{model:'large',identity:large.identity}]},
  {id:lakeId,name:'平湖',baseUrl:'http://127.0.0.1:9100/v1',keyPresent:false,models:[{model:'small',identity:second.identity}]},
]};
const blank:ReaderApiProviders = {revision:0,providers:[]};
test('reading settings show the failed Studio stage and keep the saved model without a new selection',async()=>{
 const id='f'.repeat(64),saved={...alpha,connectionId:'reader-hermes',agentId:'hermes-studio-'+id.slice(0,32),identity:id,name:'Studio example/model'};
 let writes=0;
 const f=fixture({workId:A,models:{agents:async()=>[],modelCatalog:async()=>({agents:[],sources:{hermes:'unreachable',api:'unconfigured'},
   diagnostics:{version:1,hermes:[{kind:'studio',state:'unreachable',timeoutMs:10000,checks:[
     {stage:'models',code:'ok',elapsedMs:3,httpStatus:200},{stage:'device',code:'http_error',elapsedMs:4,httpStatus:503}]}]}} as any),
   agentPreference:async()=>({agent:null,inherited:false,unavailable:saved}),setPreferredAgent:async()=>{writes++;}}});
 try{
   for(let i=0;i<8;i++)await tick();
   assert.match(f.control('status').textContent!,/Studio.*设备.*503/);
   assert.match(f.control('current').textContent!,/Studio example\/model/);
   assert.ok(f.button('save').disabled);assert.equal(writes,0);
 }finally{f.dispose();}
});
test('reading model effort is selected once for Work and survives settings reopening',async()=>{
 const high={...first,name:first.name+' · 思考 high',identity:'f'.repeat(64),agentId:'reader-api-'+ 'f'.repeat(32)};
 let chosen:WorkMapChoice=first;
 const f=fixture({workId:A,workTitle:'合成工作区',models:{agents:async()=>[first,high],modelCatalog:async()=>({agents:[first,high],reasoning:[{identity:high.identity,modelIdentity:first.identity,effort:'high'}]}),
   agentPreference:async()=>({agent:chosen,inherited:false}),setPreferredAgent:async(_id,a)=>{chosen=a;}}});
 try{
  for(let i=0;i<8;i++)await tick();
  assert.equal(f.select('model').value,first.identity);
  assert.match(f.doc.querySelector('.reader-generation-summary')!.textContent!,/使用此模型.*本项目.*导读.*导图.*题卡.*对话/);
  assert.ok(!f.visible(f.control('apply-hint')));
  f.change('effort','high');assert.equal(chosen.identity,first.identity);
  assert.ok(f.visible(f.control('apply-hint')));f.button('save').click();for(let i=0;i<8;i++)await tick();
  assert.equal(chosen.identity,high.identity);assert.equal(f.select('effort').value,'high');
  assert.equal(f.select('model').value,first.identity);assert.equal(f.select('model').options.length,3);
  f.change('effort','');f.button('save').click();for(let i=0;i<8;i++)await tick();assert.equal(chosen.identity,first.identity);
 }finally{f.dispose();}
});
const tick = () => new Promise<void>(resolve=>setImmediate(resolve));
function gate<T>() {
  let resolve!:(value:T)=>void, reject!:(reason:Error)=>void;
  const promise=new Promise<T>((ok,err)=>{resolve=ok; reject=err;});
  return {promise,resolve,reject};
}
function fixture(extra:Partial<ReaderGenerationSettingsOptions>={}) {
  const dom = new JSDOM('<button id="source">打开设置</button>',{pretendToBeVisual:true});
  const doc=dom.window.document, source=doc.querySelector<HTMLButtonElement>('#source')!;
  source.focus();
  const stored=new Map<string,WorkMapChoice>(), writes:string[]=[], changes:string[]=[], reads:string[]=[];
  const providerWrites:ReaderApiProviderChange[]=[];
  let providerChanges=0,closed=0;
  const options:ReaderGenerationSettingsOptions={
    source, listWorks:async()=>[{id:A,title:'工作甲'},{id:B,title:'工作乙'}],
    models:{agents:async id=>{reads.push(id);return [alpha,beta,first,large,second];},
      agentPreference:async id=>({agent:stored.get(id)??null,inherited:false}),
      setPreferredAgent:async(id,choice,current)=>{assert.ok(current?.());writes.push(id);stored.set(id,choice);}},
    modelProviders:{read:async()=>directory,save:async input=>{providerWrites.push(input);return directory;}},
    onChange:id=>changes.push(id),onModelApiSaved:()=>{providerChanges++;},onClose:()=>{closed++;},...extra,
  };
  const view=new ReaderGenerationSettings(options);
  function el<T extends HTMLElement=HTMLElement>(selector:string) {
    const node=doc.querySelector<T>(selector);assert.ok(node,selector);return node;
  }
  const control=<T extends HTMLElement=HTMLElement>(name:string)=>el<T>('[data-reader-generation-'+name+']');
  const provider=<T extends HTMLElement=HTMLElement>(name:string)=>el<T>('[data-reader-provider-'+name+']');
  const button=(name:string)=>control<HTMLButtonElement>(name);
  const select=(name:string)=>control<HTMLSelectElement>(name);
  const action=(name:string)=>provider<HTMLButtonElement>(name);
  const field=(name:string)=>provider<HTMLInputElement|HTMLTextAreaElement>(name);
  const sourceType=(value:'hermes'|'codex'|'api')=>el<HTMLInputElement>('[data-reader-generation-source="'+value+'"]');
  const change=(name:string,value:string)=>{const elem=select(name);elem.value=value;elem.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  const enter=(name:string,value:string)=>{const input=field(name);input.value=value;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));return input;};
  const visible=(element:HTMLElement)=>!element.closest('[hidden]');
  const navigateToProviders=()=>{sourceType('api').click();action('manage').click();};
  const entryAction=(id:string,name:string)=>el<HTMLButtonElement>('[data-reader-provider-entry][data-provider-id="'+id+'"] [data-reader-provider-'+name+']').click();
  return {dom,doc,source,el,control,provider,button,select,action,field,sourceType,change,enter,visible,navigateToProviders,entryAction,
    writes,reads,stored,changes,providerWrites,view,get closed(){return closed;},get providerChanges(){return providerChanges;},dispose(){view.dispose(false);dom.window.close();}};
}

test('the home offers one model picker and one explicitly applied model for a named Work',async()=>{
  const f=fixture();try{
    await tick();assert.equal(f.doc.activeElement,f.select('work'));assert.deepEqual(f.reads,[]);
    assert.equal(f.doc.querySelectorAll('[data-reader-generation-save]').length,1,'one Work has one model selection');
    assert.equal(f.button('save').textContent,'使用此模型');
    assert.equal(f.sourceType('hermes').type,'radio');assert.equal(f.sourceType('api').name,f.sourceType('hermes').name);
    assert.ok(!f.visible(f.sourceType('hermes')) && !f.visible(f.sourceType('api')));
    assert.doesNotMatch(f.el('[role=dialog]').textContent!,/提示词|[Ss]kill|内置生成规则|HERMES_READER_|A2A|gateway setup/);
    f.change('work',A);await tick();assert.deepEqual(f.reads,[A]);assert.equal(f.select('agent').value,'');assert.ok(f.button('save').disabled);
    assert.ok(f.visible(f.el('.dx-trigger')));assert.equal(f.visible(f.select('model')),false);
    f.change('agent',alpha.identity);assert.deepEqual(f.writes,[]);
    assert.match(f.control('destination').textContent!,/原文.*阅读笔记.*Hermes.*精读助手/);
    assert.doesNotMatch(f.control('destination').textContent!,/阅读重点/);
    f.button('save').click();f.button('save').click();await tick();
    assert.deepEqual(f.writes,[A]);assert.equal(f.stored.get(A)?.identity,alpha.identity);assert.deepEqual(f.changes,[A]);
    assert.match(f.control('current').textContent!,/精读助手/);assert.ok(f.button('save').disabled);
    f.change('work',B);await tick();assert.equal(f.select('agent').value,'');assert.deepEqual(f.writes,[A]);
  }finally{f.dispose();}
});

test('a saved API opens directly on its provider and model and switching same-name models requires confirmation',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',initialPurpose:'review',pluginName:'reader-test',listWorks:async()=>assert.fail('a named entry is already scoped')});
  try{
    f.stored.set(A,second);await tick();assert.match(f.control('work-name').textContent!,/工作甲/);
    assert.equal(f.doc.activeElement,f.el('.dx-trigger'),'a directly opened Work focuses the model picker');
    assert.equal(f.control('settings').dataset.hermesPlugin,'reader-test');assert.ok(f.sourceType('api').checked);
    assert.equal(f.visible(f.select('agent')),false);assert.equal(f.select('provider').value,lakeId);assert.equal(f.select('model').value,second.identity);
    assert.ok(f.button('save').disabled);assert.match(f.control('destination').textContent!,/127\.0\.0\.1:9100/);
    f.change('provider',pineId);assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);
    assert.match(f.control('current').textContent!,/平湖/);assert.equal(f.select('model').options.length,3);
    f.change('model',first.identity);assert.match(f.control('destination').textContent!,/pine\.example/);
    assert.match(f.control('destination').textContent!,/small/);assert.doesNotMatch(f.control('destination').textContent!,/127\.0\.0\.1/);
    f.sourceType('hermes').click();assert.equal(f.select('agent').value,'');assert.deepEqual(f.writes,[]);
    f.sourceType('api').click();f.change('provider',pineId);f.change('model',large.identity);f.button('save').click();await tick();
    assert.equal(f.stored.get(A)?.identity,large.identity);assert.deepEqual(f.changes,[A]);
  }finally{f.dispose();}
});

test('conflicting legacy selections are named and stay unresolved until a current target is chosen',async()=>{
  let saved:WorkMapChoice|null=null;
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[alpha,beta],
    agentPreference:async()=>saved?{agent:saved,inherited:false}:{agent:null,inherited:false,conflict:{map:alpha,review:beta}},
    setPreferredAgent:async(_id,choice)=>{saved=choice;}}});
  try{await tick();assert.match(f.control('current').textContent!,/导图.*精读助手.*题卡.*课堂助手/);
    assert.equal(f.select('agent').value,'');assert.ok(f.button('save').disabled);f.button('refresh').click();await tick();
    assert.deepEqual(f.changes,[]);f.change('agent',beta.identity);f.button('save').click();await tick();
    assert.deepEqual(saved,beta);assert.deepEqual(f.changes,[A]);assert.doesNotMatch(f.control('current').textContent!,/精读助手/);
  }finally{f.dispose();}
});

test('a retired source or a disappearing staged API endpoint cannot fall back to a name match',async()=>{
  const retired={...first,identity:'f'.repeat(64),name:'退役服务'};
  let catalog=[first,large,second,beta], available=directory;
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>catalog,
    agentPreference:async()=>({agent:null,inherited:false,unavailable:retired}),setPreferredAgent:async()=>assert.fail('no implicit write')},
    modelProviders:{read:async()=>available,save:async()=>available}});
  try{await tick();assert.match(f.control('current').textContent!,/退役服务/);assert.match(f.control('current').textContent!,/不可用/);
    assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);
    f.change('provider',pineId);f.change('model',first.identity);assert.equal(f.button('save').disabled,false);
    available={revision:8,providers:[directory.providers[1]]};catalog=[second,beta];
    f.button('refresh').click();await tick();assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);
    assert.doesNotMatch(f.control('destination').textContent!,/127\.0\.0\.1/);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});

test('API identities absent from the real generation catalog cannot be chosen even when configured',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[alpha,second],preferredAgent:async()=>null,setPreferredAgent:async()=>assert.fail('unsupported target')}});
  try{await tick();f.sourceType('api').click();f.change('provider',pineId);
    assert.ok([...f.select('model').options].filter(o=>o.value).every(o=>o.disabled));
    assert.match(f.control('status').textContent!,/不可用/);f.change('model',first.identity);f.button('save').click();assert.deepEqual(f.changes,[]);
    f.change('provider',lakeId);f.change('model',second.identity);assert.equal(f.button('save').disabled,false);
  }finally{f.dispose();}
});

test('late Work loads and a write awaiting authority cannot update a different Work',async()=>{
  const old=gate<WorkMapChoice[]>(),began=gate<void>(),release=gate<void>();let firstRead=true;const committed:string[]=[];
  const f=fixture({models:{agents:async id=>id===A&&firstRead?(firstRead=false,old.promise):[beta],preferredAgent:async()=>null,
    setPreferredAgent:async(id,_choice,current)=>{began.resolve();await release.promise;if(!current?.())throw Error('retired');committed.push(id);}}});
  try{await tick();f.change('work',A);await tick();f.change('work',B);await tick();old.resolve([alpha]);await tick();
    assert.equal([...f.select('agent').options].some(o=>o.value===alpha.identity),false);
    f.change('work',A);await tick();f.change('agent',beta.identity);assert.equal(f.button('save').disabled,false);f.button('save').click();await began.promise;
    f.change('work',B);await tick();release.resolve();await tick();assert.deepEqual(committed,[]);assert.deepEqual(f.changes,[]);
    assert.equal(f.select('agent').value,'');assert.doesNotMatch(f.control('status').textContent!,/retired/);
  }finally{old.resolve([]);release.resolve();f.dispose();}
});

test('a lost Work-save response requires a fresh read before retrying and reports no private error body',async()=>{
  let persisted:WorkMapChoice|null=null,writes=0;
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[alpha],preferredAgent:async()=>persisted,
    setPreferredAgent:async(_id,choice)=>{writes++;persisted=choice;throw Error('private-response-body');}}});
  try{await tick();f.change('agent',alpha.identity);f.button('save').click();await tick();
    assert.ok(f.button('save').disabled);assert.match(f.control('status').textContent!,/刷新|重新读取/);
    assert.doesNotMatch(f.el('body').outerHTML,/private-response-body/);assert.deepEqual(f.changes,[]);
    f.button('save').click();f.button('refresh').click();await tick();
    assert.equal(writes,1);assert.match(f.control('current').textContent!,/精读助手/);assert.deepEqual(f.changes,[A]);assert.ok(f.button('save').disabled);
  }finally{f.dispose();}
});

test('missing Works, failed preference reads and a slow scoped entry preserve focus and previous settings',async()=>{
  const workList=gate<{id:string;title:string;unavailable?:boolean}[]>();
  const scoped=fixture({workId:A,listWorks:()=>workList.promise,models:{agents:async()=>[beta],preferredAgent:async()=>{throw Error('private-field');},setPreferredAgent:async()=>assert.fail('unverified current model')}});
  try{scoped.button('refresh').focus();workList.resolve([{id:A,title:'准确工作甲'}]);await tick();
    assert.equal(scoped.doc.activeElement,scoped.button('refresh'));assert.match(scoped.control('work-name').textContent!,/准确工作甲/);
    assert.match(scoped.control('current').textContent!,/读取|核实/);assert.doesNotMatch(scoped.el('body').outerHTML,/private-field/);
    scoped.change('agent',beta.identity);assert.ok(scoped.button('save').disabled);
  }finally{scoped.dispose();}
  const f=fixture({listWorks:async()=>[{id:A,title:'已失效',unavailable:true}]});try{await tick();assert.ok([...f.select('work').options].find(o=>o.value===A)?.disabled);
    f.change('work',A);await tick();assert.deepEqual(f.reads,[]);
  }finally{f.dispose();}
});

test('adding a first API provider sends only the confirmed revision and leaves the Work selection untouched',async()=>{
  const writes:ReaderApiProviderChange[]=[];let data=blank;
  const f=fixture({modelProviders:{read:async()=>data,save:async input=>{writes.push(input);return data={revision:1,providers:[directory.providers[0]]};}}});
  try{await tick();f.navigateToProviders();f.action('add').click();
    assert.ok(f.visible(f.field('name')));assert.equal(f.doc.activeElement,f.field('name'));assert.equal((f.field('key') as HTMLInputElement).type,'password');
    f.enter('name','松林');f.enter('url','https://pine.example/v1');f.enter('models','small\nlarge');const key=f.enter('key','synthetic-private');
    assert.deepEqual(writes,[]);f.action('save').click();f.action('save').click();assert.equal(key.value,'');await tick();
    assert.deepEqual(writes,[{action:'save',expectedRevision:0,name:'松林',baseUrl:'https://pine.example/v1',models:['small','large'],apiKey:'synthetic-private'}]);
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.reads,[]);assert.equal(f.providerChanges,1);assert.doesNotMatch(f.el('body').outerHTML,/synthetic-private/);
    assert.match(f.provider('entry').textContent!,/松林/);f.action('back').click();assert.equal(f.doc.activeElement,f.el('.dx-trigger'));
    assert.equal(f.select('provider').value,'');assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);
    f.change('work',A);await tick();assert.ok(f.sourceType('api').checked,'selecting a first Work keeps the access method the reader just configured');
  }finally{f.dispose();}
});

test('new provider presets stage official URLs and discard typed credentials before switching hosts',async()=>{
  const f=fixture();
  try{
    await tick();f.navigateToProviders();f.action('add').click();
    const select=f.provider<HTMLSelectElement>('preset');
    const choose=(value:string)=>{select.value=value;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
    assert.ok(f.visible(select));assert.equal(select.value,'custom');
    f.enter('key','synthetic-previous-secret');choose('zhipu');
    assert.equal(f.field('key').value,'');
    assert.equal(f.field('url').value,'https://open.bigmodel.cn/api/paas/v4');
    assert.match(f.provider('preset-help').textContent!,/标准 API/);
    f.enter('key','synthetic-standard-secret');f.enter('url','https://other.example/v1');
    assert.equal(f.field('key').value,'');assert.equal(select.value,'custom');assert.equal(f.provider('key-label').textContent,'API 密钥');
    choose('zhipu');
    f.enter('key','synthetic-standard-secret');choose('openclaw');
    assert.equal(f.field('key').value,'');assert.equal(f.field('url').value,'http://127.0.0.1:18789/v1');
    assert.equal(f.field('models').value,'openclaw/default');
    assert.match(f.provider('preset-help').textContent!,/OpenClaw.*Coding Plan|Coding Plan.*OpenClaw/);
    assert.deepEqual(f.providerWrites,[]);
    f.enter('key','synthetic-gateway-bearer');f.action('save').click();await tick();
    assert.deepEqual(f.providerWrites,[{action:'save',expectedRevision:7,name:'本机 OpenClaw',billing:'local',
      baseUrl:'http://127.0.0.1:18789/v1',models:['openclaw/default'],apiKey:'synthetic-gateway-bearer'}]);
    f.entryAction(pineId,'edit');assert.equal(f.visible(select),false);
    assert.equal(f.field('url').value,'https://pine.example/v1');assert.equal(f.field('key').value,'');
    f.action('cancel').click();f.action('add').click();assert.equal(select.value,'custom');
    assert.equal(f.field('key').value,'');assert.equal(f.field('url').value,'');
    assert.deepEqual(f.writes,[]);
  }finally{f.dispose();}
});

test('provider editing verifies names, models and destination changes, and never carries a secret to another endpoint',async()=>{
  const writes:ReaderApiProviderChange[]=[];
  const f=fixture({modelProviders:{read:async()=>directory,save:async input=>{writes.push(input);return {...directory,revision:8};}}});
  try{await tick();f.navigateToProviders();f.entryAction(pineId,'edit');assert.equal(f.field('key').value,'');assert.equal(f.field('models').value,'small\nlarge');
    f.enter('name','平湖');f.action('save').click();assert.match(f.provider('status').textContent!,/名称/);assert.deepEqual(writes,[]);
    f.enter('name','松林');f.enter('models','small\nsmall');f.action('save').click();assert.match(f.provider('status').textContent!,/重复/);
    f.enter('models','large');f.action('save').click();await tick();
    assert.deepEqual(writes[0],{action:'save',expectedRevision:7,id:pineId,name:'松林',baseUrl:'https://pine.example/v1',models:['large']});
    f.entryAction(pineId,'edit');const key=f.enter('key','old-typed-private');f.enter('url','https://different.example/v1');assert.equal(key.value,'');
    f.action('save').click();assert.equal(writes.length,1);assert.match(f.provider('status').textContent!,/密钥/);
    f.enter('url','http://127.0.0.1:9101/v1');f.action('save').click();await tick();
    assert.deepEqual(writes[1],{action:'save',expectedRevision:8,id:pineId,name:'松林',baseUrl:'http://127.0.0.1:9101/v1',models:['small','large'],apiKey:''});
    assert.deepEqual(f.changes,[]);assert.doesNotMatch(f.el('body').outerHTML,/old-typed-private/);
  }finally{f.dispose();}
});

test('removing a named provider is cancellable and refreshes a selected Work without applying a fallback',async()=>{
  const writes:ReaderApiProviderChange[]=[];let data=directory;
  const f=fixture({workId:A,workTitle:'工作甲',modelProviders:{read:async()=>data,save:async input=>{
    writes.push(input);return data={revision:8,providers:[directory.providers[1]]};
  }}});
  try{f.stored.set(A,first);await tick();f.navigateToProviders();f.entryAction(pineId,'remove');
    assert.match(f.provider('removal').textContent!,/松林/);assert.deepEqual(writes,[]);f.action('cancel-remove').click();
    f.entryAction(pineId,'remove');f.action('confirm-remove').click();await tick();
    assert.deepEqual(writes,[{action:'remove',expectedRevision:7,id:pineId}]);assert.equal(f.doc.querySelector('[data-provider-id="'+pineId+'"]'),null);
    f.action('back').click();assert.match(f.control('current').textContent!,/松林.*不可用|不可用.*松林/);
    assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);assert.deepEqual(f.writes,[]);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});

test('a lost provider-save response clears the credential and requires a new public summary before editing',async()=>{
  let reads=0,writes=0;
  const f=fixture({modelProviders:{read:async()=>{reads++;return directory;},save:async()=>{writes++;throw Error('private-server-text');}}});
  try{await tick();f.navigateToProviders();f.entryAction(pineId,'edit');const key=f.enter('key','never-expose-this');
    f.action('save').click();await tick();assert.equal(key.value,'');assert.match(f.provider('status').textContent!,/重新读取/);
    assert.ok(f.action('add').disabled);assert.doesNotMatch(f.el('body').outerHTML,/private-server-text|never-expose-this/);
    f.action('reload').click();await tick();assert.equal(reads,2);f.entryAction(pineId,'edit');assert.equal(f.field('key').value,'');assert.equal(writes,1);
  }finally{f.dispose();}
});

test('cancel, Back, nested connection, Escape and disposal release secrets and restore accessible focus',async()=>{
  const back:(()=>void)[]=[];
  const f=fixture({workId:A,workTitle:'工作甲',openConnectionSettings:(_source,done)=>back.push(done)});
  try{await tick();f.navigateToProviders();f.entryAction(pineId,'edit');let key=f.enter('key','only-in-input');
    f.action('cancel').click();assert.equal(key.value,'');assert.equal(f.doc.activeElement,f.el('[data-provider-id="'+pineId+'"] [data-reader-provider-edit]'));
    f.entryAction(pineId,'edit');key=f.enter('key','only-in-input');key.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(key.value,'');f.action('back').click();assert.equal(f.doc.activeElement,f.el('.dx-trigger'));
    f.button('connection').click();assert.ok(f.control('settings').hidden);back[0]();assert.equal(f.doc.activeElement,f.button('connection'));await tick();
    f.button('connection').click();back[0]();assert.ok(f.control('settings').hidden);back[1]();await tick();
    f.navigateToProviders();f.entryAction(pineId,'edit');key=f.enter('key','only-in-input');f.button('close').click();
    assert.equal(key.value,'');assert.equal(f.doc.activeElement,f.source);assert.equal(f.closed,1);assert.deepEqual(f.providerWrites,[]);
  }finally{f.dispose();}
});

test('a late superseded read cannot reveal the previous provider list or take keyboard focus',async()=>{
  const late=gate<ReaderApiProviders>();let calls=0;
  const f=fixture({workId:A,workTitle:'工作甲',modelProviders:{read:async()=>++calls===1?late.promise:{revision:8,providers:[directory.providers[1]]},save:async()=>blank}});
  try{await tick();const refresh=f.button('refresh');refresh.focus();refresh.click();await tick();late.resolve(directory);await tick();assert.equal(f.doc.activeElement,refresh);
    f.sourceType('api').click();assert.deepEqual([...f.select('provider').options].map(o=>o.value),['',lakeId]);
    f.button('close').focus();f.button('close').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true}));
    assert.ok(f.control('settings').contains(f.doc.activeElement));assert.notEqual(f.doc.activeElement,f.button('close'));
    f.doc.activeElement!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.doc.activeElement,f.source);
  }finally{late.resolve(blank);f.dispose();}
});


test('a change event from the previous access method cannot activate a hidden destination',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲'});try{
    await tick();f.change('agent',alpha.identity);f.sourceType('api').click();f.change('provider',pineId);
    f.change('agent',alpha.identity);assert.ok(f.button('save').disabled);assert.equal(f.control('destination').textContent,'');
    f.change('model',large.identity);f.sourceType('hermes').click();
    f.change('provider',pineId);f.change('model',large.identity);f.button('save').click();assert.deepEqual(f.writes,[]);
    assert.ok(f.button('save').disabled);assert.equal(f.control('destination').textContent,'');
  }finally{f.dispose();}
});

test('finishing a provider save leaves keyboard focus with a reader who moved during the write',async()=>{
  const result=gate<ReaderApiProviders>();
  const f=fixture({modelProviders:{read:async()=>directory,save:()=>result.promise}});
  try{await tick();f.navigateToProviders();f.entryAction(pineId,'edit');f.enter('models','large');f.action('save').click();
    f.button('close').focus();result.resolve({...directory,revision:8});await tick();
    assert.equal(f.doc.activeElement,f.button('close'));assert.match(f.provider('status').textContent!,/已保存/);
  }finally{result.resolve(directory);f.dispose();}
});


test('consecutive API model switches in one Work use fresh offers from the real revisioned preference store',async()=>{
  const documents=new Map<string,unknown>();
  const models=new ReaderGenerationModelService({
    storage:{loadData:async key=>documents.get(key),saveData:async(key,data)=>{documents.set(key,data);}},
    session:async()=>({pairing:'bridge:'+'7'.repeat(64)}),assertSession:()=>{},work:async()=>{},
    catalog:async()=>structuredClone([first,large]),withWriter:async(_key,write)=>write(),
  });
  const f=fixture({workId:A,workTitle:'工作甲',models});try{
    await tick();f.sourceType('api').click();f.change('provider',pineId);
    f.change('model',first.identity);f.button('save').focus();f.button('save').click();
    assert.ok(f.control('choice').contains(f.doc.activeElement)&&!f.doc.activeElement!.matches(':disabled'),'the modal retains usable focus while Apply is disabled');
    await tick();assert.equal(f.doc.activeElement,f.el('.dx-trigger'));
    assert.equal((await models.preferredAgent(A))?.identity,first.identity);
    f.change('model',large.identity);assert.equal(f.button('save').disabled,false);f.button('save').click();await tick();
    assert.equal((await models.preferredAgent(A))?.identity,large.identity);
    assert.deepEqual(f.changes,[A,A]);assert.match(f.control('current').textContent!,/large/);
  }finally{f.dispose();}
});

test('Tab and Escape still reach the active modal after a non-control surface takes keyboard focus',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲'});try{
    await tick();
    (f.doc.activeElement as HTMLElement).blur();assert.equal(f.doc.activeElement,f.doc.body);
    const tab=new f.dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true});
    f.doc.body.dispatchEvent(tab);assert.equal(f.doc.activeElement,f.button('close'));assert.ok(tab.defaultPrevented);
    f.button('close').blur();const escape=new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});
    f.doc.body.dispatchEvent(escape);assert.equal(f.doc.querySelector('[data-reader-generation-settings]'),null);assert.equal(f.doc.activeElement,f.source);
  }finally{f.dispose();}
});


test('the 0.4.1 missing-provider-route reply offers a companion update in both the home and provider manager',async t=>{
  const server=createServer((_req,res)=>{res.writeHead(403,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{code:'document_scope_required',message:'old-private-response'}}));});
  const origin=await listen(server);t.after(()=>close(server));
  const client=new HermesBridgeClient({bridgeUrl:origin,capabilityToken:CAP}),read=gate<void>();
  const f=fixture({workId:A,workTitle:'工作甲',modelProviders:{read:async()=>{
    try{return (await client.readerApiProviders()).data;}finally{read.resolve();}
  },save:async()=>assert.fail('an unsupported store must not write')}});
  try{await read.promise;await tick();f.sourceType('api').click();
    assert.match(f.control('status').textContent!,/更新配套 Bridge/);f.action('manage').click();
    assert.match(f.provider('status').textContent!,/更新配套 Bridge/);
    assert.ok(f.action('add').disabled);assert.doesNotMatch(f.el('body').outerHTML,/old-private-response/);
  }finally{f.dispose();}
});

test('returning from connection settings reloads the catalogs and keeps the exact unsaved API destination',async()=>{
  let back!:()=>void,providerReads=0,readDestinations=[alpha,first,large,second];
  const f=fixture({workId:A,workTitle:'工作甲',openConnectionSettings:(_button,done)=>{back=done;},
    models:{agents:async()=>readDestinations,preferredAgent:async()=>alpha,setPreferredAgent:async()=>assert.fail('return must never apply a model')},
    modelProviders:{read:async()=>{providerReads++;return directory;},save:async()=>directory}});
  try{
    await tick();f.sourceType('api').click();f.change('provider',lakeId);f.change('model',second.identity);
    f.button('connection').click();assert.ok(f.control('settings').hidden);
    readDestinations=[beta,first,second];back();await tick();
    assert.ok(f.sourceType('api').checked);assert.equal(f.select('provider').value,lakeId);
    assert.equal(f.select('model').value,second.identity);assert.equal(f.button('save').disabled,false);
    assert.match(f.control('destination').textContent!,/127\.0\.0\.1:9100/);
    assert.equal(providerReads,2);assert.deepEqual(f.changes,[]);
    f.sourceType('hermes').click();assert.deepEqual([...f.select('agent').options].map(o=>o.value),['',beta.identity]);
  }finally{f.dispose();}
});

test('changes from the shared provider directory refresh choices without losing an open edit or selecting a new default',async()=>{
  let entries=directory;
  const f=fixture({workId:A, modelProviders:{read:async()=>entries,save:async()=>{throw Error('unexpected save');}}});
  try{
    await tick();f.navigateToProviders();f.entryAction(pineId,'edit');f.enter('name','草稿中的服务名称');
    entries={revision:8,providers:[directory.providers[1]]};
    f.view.providersChanged();await tick();
    assert.equal(f.field('name').value,'草稿中的服务名称');
    f.action('cancel').click();f.action('back').click();await tick();
    assert.equal([...f.select('provider').options].some(o=>o.value===pineId),false);
    entries={revision:9,providers:directory.providers};
    f.view.providersChanged();await tick();
    assert.equal([...f.select('provider').options].some(o=>o.value===pineId),true);
    assert.deepEqual(f.writes,[]);assert.deepEqual(f.providerWrites,[]);
  }finally{f.dispose();}
});

test('the reading catalog distinguishes an unavailable Hermes from a usable API without choosing a fallback',async()=>{
  const catalog={agents:[first,second],sources:{hermes:'unreachable',api:'ready'}} as const;
  const saved:WorkMapChoice[]=[];
  const f=fixture({workId:A,workTitle:'工作甲',models:{
    agents:async()=>[first,second],modelCatalog:async()=>({...catalog,agents:[...catalog.agents]}),
    preferredAgent:async()=>saved.at(-1)??null,setPreferredAgent:async(_id,agent)=>{saved.push(agent);}
  }});
  try{
    await tick();assert.ok(f.sourceType('hermes').checked);assert.ok(f.select('agent').disabled);
    assert.match(f.control('status').textContent!,/无法连接.*Hermes.*阅读|Hermes.*阅读.*无法连接/);
    assert.equal(f.button('save').disabled,true);assert.deepEqual(saved,[]);
    f.button('use-api').click();
    f.el<HTMLButtonElement>('[data-dx-key="'+second.identity+'"]').click();
    assert.equal(f.select('provider').value,lakeId);assert.deepEqual(saved,[]);
    f.button('save').click();await tick();assert.deepEqual(saved,[second]);
  }finally{f.dispose();}
});

test('the Hermes access method gives a specific next action for each empty reading source',async t=>{
  for(const [state,reason] of [
    ['unconfigured',/尚未配置|尚未接入/],['unauthorized',/拒绝.*授权|认证失败/],
    ['empty',/名单|目录.*为空/],['invalid',/配置.*无效|无法核验/],['unsupported',/Hermes 服务.*生成接口/],
  ] as const){
    await t.test(state,async()=>{
      const f=fixture({workId:A,workTitle:'工作甲',models:{
        agents:async()=>[],modelCatalog:async()=>({agents:[],sources:{hermes:state,api:'unconfigured'}}),
        preferredAgent:async()=>null,setPreferredAgent:async()=>assert.fail('no usable target'),
      }});
      try{
        await tick();assert.match(f.control('status').textContent!,reason);
        assert.ok(f.select('agent').disabled);assert.ok(f.visible(f.button('hermes-help')));
        f.button('hermes-help').click();
        assert.match(f.control('help').textContent!,/Studio|Serve/);
        assert.match(f.control('help').textContent!,/阅读 Agent/);
        assert.match(f.control('help').textContent!,/刷新/);
        assert.doesNotMatch(f.control('help').textContent!,/提示词|[Ss]kill/);
      }finally{f.dispose();}
    });
  }
});

test('an older catalog can offer a named model without implying an absent Hermes reading service was checked',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',models:{
    agents:async()=>[first],preferredAgent:async()=>null,setPreferredAgent:async()=>assert.fail('no implicit choice'),
  }});
  try{
    await tick();assert.match(f.control('status').textContent!,/Bridge.*(未提供|未报告|未返回).*状态|更新.*Bridge/);
    assert.doesNotMatch(f.control('status').textContent!,/尚未配置.*Agent|未连接.*阅读服务/);
    f.button('use-api').click();f.el<HTMLButtonElement>('[data-dx-key="'+first.identity+'"]').click();
    assert.equal(f.button('save').disabled,false);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});

test('failed catalog reads distinguish Bridge pairing, denied authorization, reachability and compatibility',async t=>{
  const cases=[
    ['unpaired',new BridgeError('private-read-error',401,'reader_bridge_unpaired'),/配对.*Bridge|Bridge.*配对/],
    ['unauthorized',new BridgeError('private-read-error',401,'auth_failed'),/拒绝.*(授权|凭证)|认证失败/],
    ['offline',new TypeError('private-read-error'),/无法连接.*Bridge|Bridge.*无法连接/],
    ['older',new BridgeError('private-read-error',404,'reader_generation_unsupported'),/更新.*Bridge/],
    ['upstream auth',new BridgeError('private-read-error',503,'reader_map_upstream_auth'),/Hermes.*阅读.*(拒绝|授权|凭证)/],
  ] as const;
  for(const [label,error,want] of cases){
    await t.test(label,async()=>{
      const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>{throw error;},preferredAgent:async()=>null}});
      try{
        await tick();assert.match(f.control('status').textContent!,want);
        assert.ok(f.button('save').disabled);assert.doesNotMatch(f.el('body').outerHTML,/private-read-error/);
      }finally{f.dispose();}
    });
  }
});

test('the API manager identifies a rejected Bridge credential without showing the response text',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',modelProviders:{
    read:async()=>{throw new BridgeError('private-pairing-body',401,'auth_failed');},
    save:async()=>assert.fail('read failed'),
  }});
  try{
    await tick();f.sourceType('api').click();assert.match(f.control('status').textContent!,/拒绝.*(授权|凭证)|认证失败/);
    f.action('manage').click();assert.match(f.provider('status').textContent!,/拒绝.*(授权|凭证)|认证失败/);
    assert.ok(f.action('add').disabled);assert.doesNotMatch(f.el('body').outerHTML,/private-pairing-body/);
  }finally{f.dispose();}
});

test('an unpaired user can see the pairing step in the API manager even before selecting a Work',async()=>{
  const modelProviders=new ReaderModelApiSettingsSession(()=>({bridgeUrl:'http://127.0.0.1:8782',capabilityToken:''}));
  const f=fixture({modelProviders});
  try{
    await tick();f.navigateToProviders();assert.match(f.provider('status').textContent!,/配对.*Bridge|Bridge.*配对/);
    assert.ok(f.action('add').disabled);f.action('back').click();
    assert.match(f.control('status').textContent!,/配对/);
  }finally{f.dispose();modelProviders.close();}
});

test('a verified native Hermes model is presented with its name and profile',async()=>{
  const native={...alpha,connectionId:'reader-hermes',name:'Hermes Studio · classroom',agentId:'hermes-studio-'+alpha.identity.slice(0,32)};
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[native],preferredAgent:async()=>null}});
  try{
    await tick();assert.equal(f.select('agent').disabled,false);
    assert.match(f.control('hermes').textContent!,/Agent 或模型/);f.change('agent',native.identity);
    assert.match(f.control('destination').textContent!,/Studio.*classroom/);
    assert.doesNotMatch(f.control('destination').textContent!,/Hermes · Hermes Studio/);
    assert.match(generationTarget(native),/Studio.*classroom.*reading/);
    assert.doesNotMatch(generationTarget(native),/hermes-studio-|[a-f0-9]{32}/);
  }finally{f.dispose();}
});

test('an unverifiable saved API destination keeps its name and never selects the other provider with the same model',async()=>{
  let recovered=false;
  const f=fixture({workId:A,workTitle:'工作甲',models:{
    agents:async()=>[alpha],modelCatalog:async()=>({agents:recovered?[alpha,first,second]:[alpha],
      sources:{hermes:'ready',api:recovered?'ready':'unreachable'}}),
    agentPreference:async()=>recovered?{agent:second,inherited:false}:{agent:null,unavailable:second,inherited:false},
    setPreferredAgent:async()=>assert.fail('refresh cannot resave or substitute providers'),
  }});
  try{
    await tick();assert.ok(f.sourceType('api').checked);assert.equal(f.select('provider').value,'');
    assert.equal(f.select('model').value,'');assert.ok(f.button('save').disabled);
    assert.match(f.control('current').textContent!,/平湖.*暂时无法核验/);
    assert.match(f.control('status').textContent!,/无法读取 API 服务商目录/);
    recovered=true;f.button('refresh').click();await tick();
    assert.equal(f.select('provider').value,lakeId);assert.equal(f.select('model').value,second.identity);
    assert.ok(f.button('save').disabled);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});

test('a temporarily unavailable Hermes source keeps the staged identity until the next successful refresh',async()=>{
  let online=true;
  const f=fixture({workId:A,workTitle:'工作甲',models:{
    agents:async()=>online?[alpha]:[],modelCatalog:async()=>({
      agents:online?[alpha]:[],sources:{hermes:online?'ready':'unreachable',api:'unconfigured'},
    }),preferredAgent:async()=>null,setPreferredAgent:async()=>assert.fail('no explicit save'),
  }});
  try{
    await tick();f.change('agent',alpha.identity);assert.equal(f.button('save').disabled,false);
    online=false;f.button('refresh').click();await tick();assert.equal(f.select('agent').value,'');
    assert.ok(f.button('save').disabled);assert.match(f.control('status').textContent!,/无法连接/);
    online=true;f.button('refresh').click();await tick();assert.equal(f.select('agent').value,alpha.identity);
    assert.equal(f.button('save').disabled,false);
  }finally{f.dispose();}
});

test('an unavailable Studio model has one confirmed switch to local Hermes and never moves on its own',async()=>{
 const id='f'.repeat(64),saved={...alpha,connectionId:'reader-hermes',agentId:'hermes-studio-'+id.slice(0,32),identity:id,name:'Studio example/model'};
 const local={...alpha,connectionId:'reader-hermes',name:'本机 Hermes',profile:'default',agentId:'hermes-serve-'+alpha.identity.slice(0,32),installId:'owner'};
 const writes:string[]=[];
 const f=fixture({workId:A,models:{agents:async()=>[local],modelCatalog:async()=>({agents:[local],sources:{hermes:'ready',api:'unconfigured'},localAgentIdentity:local.identity}),
   agentPreference:async()=>writes.length?{agent:local,inherited:false}:{agent:null,inherited:false,unavailable:saved},setPreferredAgent:async(_id,choice)=>{writes.push(choice.identity);}}});
 try{
   for(let i=0;i<8;i++)await tick();
   assert.match(f.control('current').textContent!,/Studio/);assert.equal(writes.length,0);
   assert.match(f.control('status').textContent!,/本机 Hermes/);
   assert.equal(f.button('save').disabled,false);f.button('save').click();
   for(let i=0;i<8;i++)await tick();
   assert.deepEqual(writes,[local.identity]);assert.match(f.control('current').textContent!,/本机 Hermes/);
 }finally{f.dispose();}
});

const localReader:WorkMapChoice={connectionId:'reader-hermes',identity:'9'.repeat(64),agentId:'hermes-serve-'+'9'.repeat(32),name:'本机 Hermes · 默认模型',profile:'default',installId:'test-owner'};
function localCatalog(){
  return {agents:[localReader],sources:{hermes:'ready',api:'unconfigured'} as const,localAgentIdentity:localReader.identity};
}
function pairedModelSettings(){
  const key='reader-generation-model-v1-'+A;
  const old={schemaVersion:1,workId:A,revision:3,pairing:'bridge:'+'3'.repeat(64),agent:alpha};
  const files=new Map<string,unknown>([[key,structuredClone(old)]]);
  let pairing='bridge:'+'4'.repeat(64),reads=0;
  const service=new ReaderGenerationModelService({
    storage:{loadData:async k=>structuredClone(files.get(k)),saveData:async(k,v)=>{files.set(k,structuredClone(v));}},
    work:async id=>assert.equal(id,A),session:async()=>({pairing}),assertSession:s=>assert.equal(s.pairing,pairing),
    withWriter:async(_k,run)=>run(),catalog:async()=>{reads++;return {...localCatalog(),agents:[localReader,alpha]};}
  });
  return {files,key,old,service,get reads(){return reads;},restore:()=>{pairing=old.pairing;}};
}
test('paired local reader offers a deliberate new selection without losing a previous Bridge choice or implicitly sending',async()=>{
  const m=pairedModelSettings(),f=fixture({models:m.service});
  try{
    await tick();f.change('work',A);await tick();
    assert.equal(f.select('agent').disabled,false,f.control('status').textContent!);
    assert.equal(m.reads,1);assert.match(f.control('status').textContent!,/原连接|其他连接/);
    assert.equal(m.files.size,1);assert.equal(f.select('agent').value,'');
    await assert.rejects(m.service.preferredAgent(A));
    f.change('agent',localReader.identity);assert.ok(!f.button('save').disabled);
    f.button('save').click();await tick();
    assert.deepEqual(f.changes,[A]);assert.deepEqual(m.files.get(m.key),m.old);
    assert.deepEqual((await resolveReadingModel(m.service,A,'导图')).agent,localReader);
    assert.deepEqual(await m.service.preferredAgent(A),localReader);
    m.restore();assert.deepEqual(await m.service.preferredAgent(A),alpha);
  }finally{f.dispose();}
});
test('a verified model remains visible on switching back from API and clearing the placeholder cannot hide it',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[localReader],modelCatalog:async()=>localCatalog()}});
  try{
    await tick();assert.equal(f.select('agent').value,localReader.identity);
    f.sourceType('api').click();f.sourceType('hermes').click();
    assert.equal(f.select('agent').value,localReader.identity);
    f.change('agent','');assert.equal(f.select('agent').value,localReader.identity);
    assert.doesNotMatch(f.control('status').textContent!,/请选择/);
  }finally{f.dispose();}
});
test('a damaged preference is reported separately from a successfully read directory and never silently replaced',async()=>{
  const m=pairedModelSettings();m.files.set(m.key,{schemaVersion:55,privateInfo:'never display'});
  const f=fixture({workId:A,workTitle:'工作甲',models:m.service});
  try{
    await tick();assert.equal(f.select('agent').disabled,false);
    assert.match(f.control('status').textContent!,/记录|版本/);assert.doesNotMatch(f.control('status').textContent!,/模型目录|never display/);
    f.change('agent',localReader.identity);assert.equal(f.button('save').disabled,true);
    await assert.rejects(m.service.preferredAgent(A));assert.equal(m.files.size,1);
  }finally{f.dispose();}
});

test('the local model exposes its real reading effort and declared levels in an accessible disclosure with no writes',async()=>{
  let configured:string|null='high';
  const catalog=()=>readReadingModelCatalog({...localCatalog(),localModel:{model:'study-1',route:'pinned',configured,levels:['low','high']}});
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[localReader],modelCatalog:async()=>catalog()}});
  try{
    await tick();
    assert.match(f.select('agent').selectedOptions[0].textContent!,/study-1/);
    assert.equal(f.visible(f.select('effort')),false);
    const info=f.button('effort-info');
    assert.ok(f.visible(info)&&!info.disabled);assert.match(info.textContent!,/高/);
    info.click();assert.equal(info.getAttribute('aria-expanded'),'true');
    const details=f.control('effort-details');assert.ok(f.visible(details));
    assert.match(details.textContent!,/低.*高/);assert.doesNotMatch(details.textContent!,/极高/);
    assert.match(details.textContent!,/按次|单次/);
    info.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{bubbles:true,key:'Escape',cancelable:true}));
    assert.ok(!f.visible(details));assert.equal(f.doc.activeElement,info);
    configured=null;f.button('refresh').click();await tick();
    assert.match(info.textContent!,/跟随|默认/);assert.doesNotMatch(info.textContent!,/中|高/);
    f.sourceType('api').click();assert.equal(f.visible(info),false);
    assert.deepEqual(f.changes,[]);assert.ok(f.button('save').disabled);
  }finally{f.dispose();}
});
test('no local details are invented for older Bridges, unrelated models or untrusted metadata',async()=>{
  const bad={model:'https://private.invalid/a',route:'auto',configured:'test-secret',levels:['low','test-secret']};
  assert.equal(readReadingModelCatalog({...localCatalog(),localModel:bad}).localModel,undefined);
  assert.equal(readReadingModelCatalog({...localCatalog(),localAgentIdentity:alpha.identity,localModel:{route:'auto',configured:null}}).localModel,undefined);
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[localReader],modelCatalog:async()=>localCatalog()}});
  try{
    await tick();
    assert.ok(!f.visible(f.button('effort-info'))&&!f.visible(f.select('effort')));
    assert.ok(f.button('save').disabled);
    assert.equal(f.select('agent').value,localReader.identity);
  }finally{f.dispose();}
});
test('source switches before the initial read completes do not leave a valid local model looking unselected',async()=>{
  const pending=gate<ReturnType<typeof localCatalog>>();
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[localReader],modelCatalog:()=>pending.promise}});
  try{
    f.sourceType('api').click();f.sourceType('hermes').click();pending.resolve(localCatalog());await tick();
    assert.equal(f.select('agent').value,localReader.identity);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});
test('a verified active model gets a Done action, and returning from Hermes rereads its effort once without saving',async()=>{
  let reads=0;
  const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[localReader],modelCatalog:async()=>{
    const configured=++reads===1?'high':'low';
    return readReadingModelCatalog({...localCatalog(),localModel:{model:'reading-1',route:'main',configured}});
  }}});
  try{
    await tick();assert.match(f.control('effort-value').textContent!,/高/);
    assert.ok(f.visible(f.button('done')));assert.ok(!f.visible(f.button('save')));
    const returned=()=>{for(const type of ['blur','focus','focus'])f.dom.window.dispatchEvent(new f.dom.window.Event(type));};
    returned();await tick();assert.equal(reads,2);assert.match(f.control('effort-value').textContent!,/低/);
    f.sourceType('api').click();returned();await tick();assert.equal(reads,2);
    assert.equal(f.visible(f.button('done')),false);
    f.sourceType('hermes').click();f.button('done').click();returned();await tick();
    assert.equal(reads,2);assert.deepEqual(f.changes,[]);assert.equal(f.closed,1);
  }finally{f.dispose();}
});
test('a changed pairing has a specific in-place remediation and two simultaneous choices cannot overwrite each other',async()=>{
  const m=pairedModelSettings(),one=await m.service.settingsSnapshot(A),two=await m.service.settingsSnapshot(A);
  await assert.rejects(resolveReadingModel(m.service,A,'导图'),/原连接.*阅读模型/);
  await assert.rejects(m.service.checkGeneration(A,{pairing:'bridge:'+'4'.repeat(64)},one.catalog.agents[0]),/原连接/);
  await m.service.setPreferredAgent(A,one.catalog.agents[0]);
  await assert.rejects(m.service.setPreferredAgent(A,two.catalog.agents[1]),/已变化/);
  assert.deepEqual(await m.service.preferredAgent(A),localReader);assert.deepEqual(m.files.get(m.key),m.old);
});
test('only opening settings requests optional model metadata',async()=>{
  const modes:boolean[]=[];
  const service=new ReaderGenerationModelService({
    storage:{loadData:async()=>undefined,saveData:async()=>assert.fail('read only')},
    work:async()=>{},session:async()=>({pairing:'bridge:'+'4'.repeat(64)}),assertSession:()=>{},
    catalog:async(_id,_s,details=false)=>{modes.push(details);return localCatalog();}
  });
  await service.modelCatalog(A);await service.settingsSnapshot(A);await service.preferredAgent(A);
  assert.deepEqual(modes,[false,true,false]);
});

const subId='9'.repeat(64);
const subscription:WorkMapChoice={agentId:'reader-codex-'+subId.slice(0,32),name:'Codex',profile:'model-a',connectionId:'reader-codex',identity:subId,installId:null};
test('订阅模型从阅读设置保存、切换工作区和重新打开都与导图和题卡一致，不会自动改投其他模型',async()=>{
 const data=new Map<string,unknown>(),calls:boolean[]=[];
 let login=true;
 const models=new ReaderGenerationModelService({
  storage:{loadData:async k=>structuredClone(data.get(k)),saveData:async(k,v)=>{data.set(k,structuredClone(v));}},
  session:async()=>({pairing:'bridge:'+'8'.repeat(64)}),assertSession:()=>{},work:async()=>{},withWriter:async(_k,fn)=>fn(),
  catalog:async(_work,_s,details,codex)=>{
   if(!codex)return {agents:[alpha]};
   calls.push(!!details);
   return {agents:login?[subscription]:[],sources:{hermes:'unknown',api:'unknown',codex:login?'ready':'unauthorized'}};
  }
 });
 const f=fixture({models});
 try{
  await tick();f.change('work',A);await tick();assert.equal(calls.length,0);
  f.sourceType('codex').click();await tick();
  assert.deepEqual(calls,[true]);assert.ok(f.visible(f.el('.dx-trigger')));assert.ok(!f.visible(f.select('provider')));
  assert.equal(f.select('agent').options[1].textContent,'model-a');
  assert.ok(f.button('save').disabled);f.change('agent',subId);
  assert.match(f.control('destination').textContent!,/Codex · model-a/);
  assert.ok(!f.visible(f.select('effort')));assert.equal(data.size,0);
  f.button('save').click();await tick();
  assert.deepEqual(f.changes,[A]);assert.equal(data.size,1);
  assert.deepEqual(calls,[true,true,false],'保存实时复核，确认回读复用本机目录');
  assert.ok(f.visible(f.button('done')));
  f.change('work',B);await tick();assert.ok(f.sourceType('hermes').checked);
  assert.equal(calls.length,3);assert.equal(await models.preferredAgent(B),null);
  f.change('work',A);await tick();assert.ok(f.sourceType('codex').checked);
  assert.equal(f.select('agent').value,subId);
  f.sourceType('hermes').click();await tick();assert.equal(f.select('agent').options[1].textContent,alpha.name);
  assert.match(f.control('current').textContent!,/Codex · model-a$/);
  f.sourceType('codex').click();await tick();assert.equal(f.select('agent').value,subId);
  for(const kind of ['导图','题卡'] as const)assert.deepEqual((await resolveReadingModel(models,A,kind)).agent,subscription);
  login=false;f.button('refresh').click();await tick();
  assert.match(f.control('status').textContent!,/用 ChatGPT 登录/);assert.ok(f.button('save').disabled);
  assert.match(f.control('current').textContent!,/Codex · model-a/);
  await assert.rejects(models.preferredAgent(A),/不可用/);
  assert.match((await resolveReadingModel(models,A,'题卡')).issue,/尚未登录 Codex.*阅读模型/);
  login=true;
 }finally{f.dispose();}
 const reopened=fixture({workId:A,models});try{
  await tick();assert.ok(reopened.sourceType('codex').checked);assert.equal(reopened.select('agent').value,subId);
 }finally{reopened.dispose();}
});

test('从服务商预设回到唯一的 Codex 选择器，切换接入方式和关闭会取消探测',async()=>{
 const pending=gate<any>(),signals:AbortSignal[]=[];
 const f=fixture({workId:A,models:{agents:async()=>[],settingsSnapshot:async(_id,codex,signal)=>{
  if(codex){signals.push(signal!);return pending.promise;}
  return {catalog:{agents:[alpha]},preference:{agent:alpha,inherited:false}};
 }}});
 try{
  await tick();f.navigateToProviders();f.action('add').click();f.enter('preset','codex');
  f.field('preset').dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.equal(f.action('codex-action').textContent,'在阅读模型中使用');
  f.action('codex-action').click();await tick();
  assert.ok(f.sourceType('codex').checked);assert.equal(signals.length,1);
  f.sourceType('hermes').click();await tick();assert.ok(signals[0].aborted);
  assert.equal(f.select('agent').value,alpha.identity);
  f.sourceType('codex').click();await tick();f.button('close').click();assert.ok(signals[1].aborted);
  pending.resolve({catalog:{agents:[subscription]}});await tick();assert.equal(f.closed,1);
 }finally{f.dispose();}
});

test('阅读模型直接连接 ChatGPT，完成后只刷新当前工作区，切换来源会取消登录',async()=>{
 const calls:string[]=[];let ready=false,hold=false,stopped=false;
 const f=fixture({workId:A,models:{agents:async()=>[],settingsSnapshot:async(_id,codex)=>({
  catalog:codex?{agents:ready?[subscription]:[],sources:{hermes:'unknown',api:'unknown',codex:ready?'ready':'unconfigured'}}:{agents:[alpha]},
  preference:{agent:null,inherited:false}
 })},modelProviders:{read:async()=>blank,save:async()=>blank,
  codexSubscription:async(action:string,signal:AbortSignal)=>{
   calls.push(action);
   if(hold)await new Promise<void>(resolve=>signal.addEventListener('abort',()=>{stopped=true;resolve();},{once:true}));
   if(action==='login')ready=true;
  }} as any});
 try{
  await tick();f.sourceType('codex').click();await tick();
  const button=()=>f.control('choice').querySelector<HTMLButtonElement>('[data-codex-connect]');
  assert.ok(button()&&!button()!.closest('[hidden]'));assert.deepEqual(calls,[]);
  assert.ok(!f.visible(f.select('agent')));assert.ok(!f.visible(f.button('save')));
  button()!.click();await tick();await tick();
  assert.deepEqual(calls,['prepare','login']);assert.equal(f.select('agent').options[1].textContent,'model-a');
  assert.equal(f.select('agent').value,'');assert.equal(f.writes.length,0);
  ready=false;hold=true;f.button('refresh').click();await tick();
  button()!.click();await tick();f.sourceType('hermes').click();await tick();
  assert.ok(stopped);assert.equal(calls.length,3);assert.ok(!ready);
 }finally{f.dispose();}
});

test('阅读模型明确不支持推理时不显示选择器和只读强度入口',async()=>{
 const f=fixture({workId:A,workTitle:'读书',models:{agents:async()=>[localReader],modelCatalog:async()=>({
   ...localCatalog(),localModel:{route:'pinned',model:'study',unsupported:true}
 })}});
 try{
  await tick();
  assert.equal(f.visible(f.button('effort-info')),false);
  assert.equal(f.visible(f.select('effort')),false);
  assert.equal(f.select('agent').value,localReader.identity);
 }finally{f.dispose();}
});

test('one in-place picker shows Codex and API budgets, saves only the exact chosen reading target',async()=>{
 const saved:WorkMapChoice[]=[],calls:(boolean|undefined)[]=[];
 const plan={...subscription,profile:'small'};
 const f=fixture({workId:A,workTitle:'工作甲',models:{agents:async()=>[],settingsSnapshot:async(_,codex)=>{
   calls.push(codex);
   return {catalog:{agents:codex?[plan]:[first,second]},preference:{agent:saved[0]??null,inherited:false}};
 },setPreferredAgent:async(_,target)=>{saved.push(target);}}});
 try{
   await tick();assert.deepEqual(calls,[undefined]);
   const picker=f.doc.querySelector<HTMLButtonElement>('.dx-trigger')!;
   picker.click();await tick();
   assert.deepEqual(calls,[undefined,true]);
   const entries=Array.from(f.doc.querySelectorAll<HTMLButtonElement>('.dx-menu [role=option]'));
   assert.equal(entries.length,3);
   assert.match(entries[0].textContent!,/small.*ChatGPT/);
   entries[0].click();await tick();
   assert.match(picker.textContent!,/ChatGPT/);assert.equal(saved.length,0);
   f.button('save').click();await tick();assert.deepEqual(saved,[plan]);
 }finally{f.dispose();}
});
