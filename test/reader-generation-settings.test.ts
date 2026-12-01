import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import type { WorkMapChoice } from '../src/reader/work-map-types.ts';
import { ReaderGenerationSettings, type GenerationAgentSettingsPort, type ReaderGenerationSettingsOptions } from '../src/reader/generation-settings.ts';
const A='20261130120000-work001',B='20261130120000-work002';
const alpha:WorkMapChoice={name:'阅读分析',profile:'reading',agentId:'alpha',connectionId:'hermes-a2a-local',installId:null,identity:'a'.repeat(64)};
const beta:WorkMapChoice={...alpha,name:'课堂练习',profile:'study',agentId:'beta',identity:'b'.repeat(64)};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function gate<T>(){let resolve!:(value:T)=>void,reject!:(reason:Error)=>void;const promise=new Promise<T>((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};}
function fixture(extra:Partial<ReaderGenerationSettingsOptions>={}){
  const dom=new JSDOM('<button id="source">打开设置</button>',{pretendToBeVisual:true});
  const doc=dom.window.document,source=doc.querySelector<HTMLButtonElement>('#source')!;source.focus();
  const stored={map:new Map<string,WorkMapChoice>(),review:new Map<string,WorkMapChoice>()};
  const writes:string[][]=[],changes:string[][]=[],reads:string[][]=[];let closed=0;
  const port=(purpose:'map'|'review'):GenerationAgentSettingsPort=>({
    agents:async id=>{reads.push([purpose,id]);return [alpha,beta];},
    preferredAgent:async id=>stored[purpose].get(id)??null,
    setPreferredAgent:async(id,agent)=>{writes.push([purpose,id,agent.identity]);stored[purpose].set(id,agent);},
    ...(purpose==='review'?{agentPreference:async(id:string)=>({agent:stored.review.get(id)??stored.map.get(id)??null,inherited:!stored.review.has(id)&&stored.map.has(id)})}:{}),
  });
  const options={source,listWorks:async()=>[{id:A,title:'工作甲'},{id:B,title:'工作乙'}],workMaps:port('map'),reviews:port('review'),onChange:(...args:string[])=>{changes.push(args);},onClose:()=>{closed++;},...extra};
  const view=new ReaderGenerationSettings(options);
  const el=<T extends HTMLElement>(selector:string)=>{const node=doc.querySelector<T>(selector);assert.ok(node,selector);return node;};
  const row=(purpose:'map'|'review')=>el<HTMLElement>(`[data-reader-generation-purpose="${purpose}"]`);
  const select=(purpose:'map'|'review')=>row(purpose).querySelector<HTMLSelectElement>('[data-reader-generation-agent]')!;
  const save=(purpose:'map'|'review')=>row(purpose).querySelector<HTMLButtonElement>('[data-reader-generation-save]')!;
  const change=(element:HTMLSelectElement,value:string)=>{element.value=value;element.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  return {dom,doc,view,source,stored,writes,reads,changes,options,row,select,save,el,change,get closed(){return closed;},dispose(){view.dispose(false);dom.window.close();}};
}
test('global settings wait for a named Work and save each generation default only on its own explicit action',async()=>{
  const f=fixture();try{
    await tick();assert.deepEqual(f.reads,[]);assert.equal(f.doc.activeElement,f.el('[data-reader-generation-work]'));
    f.change(f.el('[data-reader-generation-work]'),A);await tick();assert.equal(f.reads.length,2);
    assert.equal(f.select('map').value,'');assert.equal(f.select('review').value,'');
    assert.ok(f.save('map').disabled && f.save('review').disabled);
    f.change(f.select('review'),beta.identity);f.change(f.select('map'),alpha.identity);
    f.save('map').click();await tick();await tick();
    assert.deepEqual(f.writes,[['map',A,alpha.identity]]);assert.deepEqual(f.changes,[ [A,'map','save'] ]);
    assert.equal(f.select('review').value,beta.identity,'refreshing the inherited default must retain the explicitly chosen question Agent');
    assert.match(f.row('review').textContent!,/沿用导图默认/);
    f.save('review').click();await tick();assert.equal(f.stored.map.get(A)?.identity,alpha.identity);assert.equal(f.stored.review.get(A)?.identity,beta.identity);
    assert.deepEqual(f.changes,[[A,'map','save'],[A,'review','save']]);assert.ok(f.save('review').disabled);
    assert.match(f.row('map').textContent!,/原文.*阅读重点/s);assert.match(f.row('review').textContent!,/原文.*本篇.*笔记/s);
  }finally{f.dispose();}
});
test('direct review settings focus the requested use and can pin its inherited Agent as its own default',async()=>{
  const f=fixture({workId:A,workTitle:'工作甲',initialPurpose:'review',pluginName:'demo-reader',listWorks:async()=>assert.fail('direct access must not enumerate other Works')});
  try{f.stored.map.set(A,alpha);await tick();assert.equal(f.doc.activeElement,f.select('review'));
    assert.equal(f.el('[data-reader-generation-settings]').dataset.hermesPlugin,'demo-reader');assert.match(f.row('review').textContent!,/沿用导图默认/);
    assert.equal(f.select('review').value,alpha.identity);assert.equal(f.save('review').disabled,false);
    f.save('review').click();await tick();assert.deepEqual(f.writes,[['review',A,alpha.identity]]);assert.ok(f.save('review').disabled);
    assert.doesNotMatch(f.row('review').textContent!,/沿用导图默认/);
  }finally{f.dispose();}
});
test('an unavailable saved identity is identified and preserved across refresh until the reader explicitly chooses a verified replacement',async()=>{
  const old={...alpha,name:'旧分析',profile:'retired'};const f=fixture({workId:A});
  try{f.stored.map.set(A,old);await tick();assert.equal(f.select('map').value,'');assert.match(f.row('map').textContent!,/旧分析/);assert.match(f.row('map').textContent!,/目录/);
    f.el<HTMLButtonElement>('[data-reader-generation-refresh]').click();await tick();assert.deepEqual(f.writes,[]);assert.equal(f.select('map').value,'');
    assert.deepEqual(f.changes.sort(),[[A,'map','refresh'],[A,'review','refresh']]);
    f.change(f.select('map'),alpha.identity);assert.equal(f.save('map').disabled,false);f.save('map').click();await tick();assert.deepEqual(f.writes,[['map',A,alpha.identity]]);
  }finally{f.dispose();}
});
test('late directories, failed writes and stale controls cannot change a different Work',async()=>{
  const aRead=gate<WorkMapChoice[]>(),aWrite=gate<void>();let first=true;const writes:string[]=[];
  const maps:GenerationAgentSettingsPort={agents:async id=>id===A&&first?(first=false,aRead.promise):[beta],preferredAgent:async()=>null,setPreferredAgent:async id=>{writes.push(id);await aWrite.promise;}};
  const f=fixture({workMaps:maps});try{
    await tick();const work=f.el<HTMLSelectElement>('[data-reader-generation-work]');f.change(work,A);await tick();f.change(work,B);await tick();
    aRead.resolve([alpha]);await tick();assert.equal(f.select('map').querySelector('option[value="'+alpha.identity+'"]'),null);
    f.change(work,A);await tick();f.change(f.select('map'),beta.identity);f.save('map').click();f.save('map').click();await tick();
    f.change(work,B);await tick();assert.equal(f.select('map').value,'');aWrite.reject(Error('甲的配对失效'));await tick();
    assert.deepEqual(writes,[A]);assert.doesNotMatch(f.row('map').textContent!,/甲的配对失效/);assert.deepEqual(f.changes,[]);
  }finally{f.dispose();}
});
test('the configuration guide and host connection dialog are reachable on an empty or unpaired catalog and safely restore the invoking focus',async()=>{
  const returns:(()=>void)[]=[];const f=fixture({workId:A,workMaps:{agents:async()=>{throw Error('本机 Bridge 尚未配对');},preferredAgent:async()=>alpha},reviews:{agents:async()=>[],preferredAgent:async()=>null},openConnectionSettings:(_source,back)=>{returns.push(back);}});
  try{await tick();assert.match(f.row('map').textContent!,/本机 Bridge 尚未配对/);assert.match(f.row('review').textContent!,/暂无.*Agent/);
    const help=f.el('[data-reader-generation-help]');assert.match(help.textContent!,/A2A/);assert.match(help.textContent!,/HERMES_READER_A2A_URL/);assert.match(help.textContent!,/HERMES_READER_A2A_AGENTS/);assert.match(help.textContent!,/重启|重新启动/);assert.match(f.el('[role="dialog"]').textContent!,/profile/);
    const connection=f.el<HTMLButtonElement>('[data-reader-generation-connection]'),root=f.el('[data-reader-generation-settings]');connection.click();assert.equal(root.hidden,true);returns[0]();assert.equal(root.hidden,false);assert.equal(f.doc.activeElement,connection);
    connection.click();returns[0]();assert.equal(root.hidden,true);returns[1]();connection.click();f.view.dispose();returns[2]();assert.equal(root.isConnected,false);assert.equal(f.doc.activeElement,f.source);assert.equal(f.closed,1);
  }finally{f.dispose();}
});
test('a delayed reload preserves the newer catalog and a reader’s current focus, and Escape returns to the opening control',async()=>{
  const old=gate<WorkMapChoice[]>();let first=true;
  const f=fixture({workId:A,workMaps:{agents:async()=>first?(first=false,old.promise):[beta],preferredAgent:async()=>null,setPreferredAgent:async()=>{}}});
  try{await tick();const refresh=f.el<HTMLButtonElement>('[data-reader-generation-refresh]');refresh.focus();refresh.click();await tick();
    old.resolve([alpha]);await tick();assert.equal(f.doc.activeElement,refresh);assert.equal(f.select('map').querySelector('option[value="'+alpha.identity+'"]'),null);
    refresh.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(f.el('body').querySelector('[data-reader-generation-settings]'),null);assert.equal(f.doc.activeElement,f.source);
  }finally{f.dispose();}
});

test('global unavailable Works are named and disabled, and an untitled scoped entry resolves only its own ID',async()=>{
  const listWorks=async()=>[{id:B,title:'已失效工作乙',unavailable:true},{id:A,title:'准确工作甲'}];
  const g=fixture({listWorks});try{await tick();const list=g.el<HTMLSelectElement>('[data-reader-generation-work]');const unavailable=[...list.options].find(o=>o.value===B)!;assert.ok(unavailable.disabled);assert.match(unavailable.textContent!,/已失效工作乙/);g.change(list,B);await tick();assert.deepEqual(g.reads,[]);}finally{g.dispose();}
  const scoped=fixture({workId:A,listWorks});try{await tick();assert.match(scoped.el('[role="dialog"]').textContent!,/准确工作甲/);assert.deepEqual(scoped.reads,[['map',A],['review',A]]);}finally{scoped.dispose();}
});

for (const leave of ['switch','dispose'] as const) test(`queued writes lose authority on ${leave} and cannot persist the obsolete Work selection`,async()=>{
  const begin=gate<void>(),release=gate<void>();let written=false;
  const maps:GenerationAgentSettingsPort={agents:async()=>[alpha],preferredAgent:async()=>null,
    setPreferredAgent:async(_id,_choice,current?:()=>boolean)=>{begin.resolve();await release.promise;if(current&&!current())throw Error('入口已变化');written=true;}};
  const f=fixture({workMaps:maps});try{
    await tick();const work=f.el<HTMLSelectElement>('[data-reader-generation-work]');f.change(work,A);await tick();f.change(f.select('map'),alpha.identity);f.save('map').click();await begin.promise;
    if(leave==='switch') f.change(work,B); else f.view.dispose();release.resolve();await tick();assert.equal(written,false);assert.deepEqual(f.changes,[]);
  }finally{release.resolve();f.dispose();}
});
test('an untitled deep link waiting for its Work name leaves the reader’s later focus intact',async()=>{
  const directory=gate<readonly {id:string;title:string}[]>();const f=fixture({workId:A,initialPurpose:'review',listWorks:()=>directory.promise});try{
    const refresh=f.el<HTMLButtonElement>('[data-reader-generation-refresh]');refresh.focus();directory.resolve([{id:A,title:'工作甲'}]);await tick();assert.equal(f.doc.activeElement,refresh);
  }finally{f.dispose();}
});

test('losing a staged Agent during refresh requires a new choice before an inherited default can be saved',async()=>{
  let catalog=[alpha,beta];const writes:WorkMapChoice[]=[];
  const f=fixture({workId:A,reviews:{agents:async()=>catalog,agentPreference:async()=>({agent:alpha,inherited:true}),setPreferredAgent:async(_id,choice)=>{writes.push(choice);}}});
  try{await tick();f.change(f.select('review'),beta.identity);catalog=[alpha];f.el<HTMLButtonElement>('[data-reader-generation-refresh]').click();await tick();
    assert.equal(f.select('review').value,'');assert.equal(f.save('review').disabled,true);assert.match(f.row('review').textContent!,/重新选择/);f.save('review').click();assert.deepEqual(writes,[]);
    f.change(f.select('review'),alpha.identity);f.save('review').click();await tick();assert.deepEqual(writes,[alpha]);
  }finally{f.dispose();}
});

const apiChoice: WorkMapChoice = {...alpha, connectionId:'reader-model-api',agentId:'reader-api',name:'API · inference.example',profile:'synthetic-model',identity:'c'.repeat(64)};
const blankApi = {revision:0,configured:false,baseUrl:'',model:'',keyPresent:false};
const configuredApi = {revision:7,configured:true,baseUrl:'https://inference.example/v1',model:'synthetic-model',keyPresent:true};
function apiControls(f:ReturnType<typeof fixture>) {
  const el=<T extends HTMLElement=HTMLElement>(name:string)=>f.el<T>('[data-reader-model-api-'+name+']');
  const button=(name:string)=>el<HTMLButtonElement>(name);
  const input=(name:string)=>el<HTMLInputElement>(name);
  function enter(name:string,value:string) {
    const field=input(name);field.value=value;field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));return field;
  }
  return {el,button,input,enter};
}

test('global API settings show the public destination before editing and save only the confirmed proposal through the paired Bridge',async()=>{
  const writes:unknown[]=[],saved:string[]=[];
  const f=fixture({modelApi:{read:async()=>blankApi,save:async input=>{writes.push(input);return configuredApi;}},onModelApiSaved:()=>saved.push('saved')});
  try{await tick();const a=apiControls(f);assert.match(f.el('[data-reader-model-api]').textContent!,/接入模型 API/);
    assert.match(a.el('summary').textContent!,/尚未|未配置/);assert.deepEqual(f.reads,[]);
    a.button('edit').click();assert.equal(a.input('key').type,'password');assert.equal(a.input('key').value,'');
    a.enter('url',configuredApi.baseUrl);a.enter('model',configuredApi.model);const password=a.enter('key','test-only-private-value');
    a.button('preview').click();assert.deepEqual(writes,[]);assert.match(a.el('proposal').textContent!,/https:\/\/inference\.example\/v1/);
    assert.match(a.el('proposal').textContent!,/synthetic-model/);assert.match(a.el('proposal').textContent!,/密钥/);assert.equal(password.getAttribute('value'),null);
    assert.doesNotMatch(f.el('body').outerHTML,/test-only-private-value/);
    a.enter('model','draft-model');a.button('confirm').click();assert.deepEqual(writes,[],'edits invalidate the previous confirmation');
    a.enter('model',configuredApi.model);a.button('preview').click();a.button('confirm').click();a.button('confirm').click();
    assert.equal(password.value,'','the in-flight request holds the only submitted copy');
    await tick();assert.deepEqual(writes,[{expectedRevision:0,baseUrl:configuredApi.baseUrl,model:configuredApi.model,apiKey:'test-only-private-value'}]);
    assert.deepEqual(saved,['saved']);assert.deepEqual(f.writes,[]);assert.deepEqual(f.reads,[]);
    assert.match(a.el('summary').textContent!,/inference\.example/);assert.match(a.el('summary').textContent!,/synthetic-model/);assert.doesNotMatch(f.el('body').outerHTML,/test-only-private-value/);
  }finally{f.dispose();}
});

test('retaining a secret is limited to the same Base URL, a new loopback destination can be keyless, and a remote destination needs a fresh secret',async()=>{
  let summary={...configuredApi};const writes:unknown[]=[];
  const f=fixture({modelApi:{read:async()=>summary,save:async input=>{writes.push(input);return summary={...summary,baseUrl:input.baseUrl,model:input.model,revision:summary.revision+1,keyPresent:input.apiKey===undefined||!!input.apiKey};}}});
  try{await tick();const a=apiControls(f);a.button('edit').click();assert.equal(a.input('url').value,summary.baseUrl);assert.equal(a.input('key').value,'');
    a.enter('model','synthetic-two');a.button('preview').click();assert.match(a.el('proposal').textContent!,/沿用|保留/);a.button('confirm').click();await tick();
    assert.deepEqual(writes,[{expectedRevision:7,baseUrl:configuredApi.baseUrl,model:'synthetic-two'}]);
    a.button('edit').click();a.enter('url','https://different.example/v1');a.button('preview').click();assert.match(a.el('status').textContent!,/密钥/);a.button('confirm').click();assert.equal(writes.length,1);
    a.enter('url','http://remote.example/v1');a.enter('key','bogus-test-secret');a.button('preview').click();
    assert.match(a.el('status').textContent!,/HTTPS|本机/);assert.equal(a.button('confirm').disabled,true);
    a.enter('url','http://127.0.0.1:11434/v1');a.enter('key','');a.button('preview').click();assert.match(a.el('proposal').textContent!,/无密钥|免密钥/);
    a.button('confirm').click();await tick();assert.deepEqual(writes[1],{expectedRevision:8,baseUrl:'http://127.0.0.1:11434/v1',model:'synthetic-two',apiKey:''});
  }finally{f.dispose();}
});

test('reload, nested pairing, cancel and disposal retire the API form, its retained password and any obsolete Bridge summary',async()=>{
  const old=gate<typeof blankApi>(),returns:(()=>void)[]=[],writes:unknown[]=[];let reads=0;
  const f=fixture({modelApi:{read:async()=>++reads===1?old.promise:configuredApi,save:async input=>{writes.push(input);return configuredApi;}},
    openConnectionSettings:(_button,back)=>returns.push(back)});
  try{await tick();const a=apiControls(f);a.button('reload').click();await tick();old.resolve(blankApi);await tick();
    assert.match(a.el('summary').textContent!,/inference\.example/);
    for (const leave of ['cancel','reload','pairing','close']){
      a.button('edit').click();const key=a.enter('key','synthetic-sensitive');a.button('preview').click();
      const confirm=a.button('confirm');
      if(leave==='pairing'){f.el<HTMLButtonElement>('[data-reader-generation-connection]').click();assert.equal(key.value,'');returns[0]();}
      else if(leave==='close'){f.view.dispose();} else a.button(leave).click();
      assert.equal(key.value,'');confirm.click();await tick();assert.deepEqual(writes,[]);
    }
  }finally{old.resolve(blankApi);f.dispose();}
});

test('a rejected pairing or settings revision sends no secret to the DOM and requires a fresh public summary before editing again',async()=>{
  let reads=0;
  const f=fixture({modelApi:{read:async()=>{reads++;return configuredApi;},save:async()=>{throw Error('stale-pairing test-only-opaque-credential');}}});
  try{await tick();const a=apiControls(f);a.button('edit').click();a.enter('key','test-only-opaque-credential');a.button('preview').click();a.button('confirm').click();await tick();
    assert.match(a.el('status').textContent!,/重新读取/);assert.doesNotMatch(f.el('body').outerHTML,/test-only-opaque-credential/);assert.ok(a.button('edit').disabled);
    a.button('reload').click();await tick();assert.equal(reads,2);a.button('edit').click();assert.equal(a.input('key').value,'');
  }finally{f.dispose();}
});

test('per-purpose defaults identify Hermes and API independently of agent slug, disclose inputs, and require an explicit API choice',async()=>{
  const hermes={...alpha,agentId:apiChoice.agentId};const writes:WorkMapChoice[]=[];const service:GenerationAgentSettingsPort={agents:async()=>[apiChoice,hermes],preferredAgent:async()=>null,setPreferredAgent:async(_id,agent)=>{writes.push(agent);}};
  const f=fixture({workId:A,workTitle:'工作甲',workMaps:service,reviews:service});
  try{await tick();for(const purpose of ['map','review'] as const){
      const sel=f.select(purpose),dest=f.row(purpose).querySelector<HTMLElement>('[data-reader-generation-destination]');assert.ok(dest);
      assert.equal(sel.value,'');assert.equal(sel.querySelector<HTMLOptionElement>('[data-reader-generation-source="api"]')?.value,apiChoice.identity);
      assert.equal(sel.querySelector<HTMLOptionElement>('[data-reader-generation-source="hermes"]')?.value,hermes.identity);
      f.change(sel,apiChoice.identity);assert.match(dest.textContent!,/inference\.example/);assert.match(dest.textContent!,/synthetic-model/);
      assert.match(dest.textContent!,purpose==='map'?/原文.*重点/:/原文.*笔记/);f.change(sel,hermes.identity);
      assert.match(dest.textContent!,/Hermes.*阅读分析/);assert.doesNotMatch(dest.textContent!,/inference\.example/);
    }assert.deepEqual(writes,[]);f.change(f.select('review'),apiChoice.identity);f.save('review').click();await tick();assert.deepEqual(writes,[apiChoice]);
  }finally{f.dispose();}
});
