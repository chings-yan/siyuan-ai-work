import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {TodoDaily,DailyPlan} from '../src/todos/daily.ts';
import type {AiChoice,TodoAssistant} from '../src/todos/assistant.ts';
import type {ReminderTarget,TodoHermes} from '../src/todos/hermes.ts';
import {DailyPanel} from '../src/todos/daily-panel.ts';

const model:AiChoice={key:'a'.repeat(64),kind:'api',label:'<img src=x>模型',billing:'unspecified'};
const room:ReminderTarget={key:'b'.repeat(64),kind:'room',label:'读书会'};
const chat:ReminderTarget={key:'c'.repeat(64),kind:'chat',label:'<img src=x>伙伴'};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function setup(t:TestContext,initial?:DailyPlan){
  const dom=new JSDOM('<section class="hwb-inbox"><main></main></section>');
  const root=dom.window.document.querySelector('main')!,controller=new AbortController();
  t.after(()=>{controller.abort();dom.window.close();});
  let plan=initial;
  const calls:string[]=[],saved:Array<DailyPlan|undefined>=[];
  const daily={
    current:()=>({plan,status:plan?'上次已提醒':''}),
    save:(value?:DailyPlan)=>{saved.push(value);plan=value;},
    preview:async()=>{calls.push('local');return '<img src=x>仅在本机预览';},
  };
  const assistant={catalog:async(kind:AiChoice['kind'],_s:AbortSignal)=>{calls.push(kind);return [{...model,kind}];}};
  const hermes={catalog:async(_s:AbortSignal)=>{calls.push('hermes');return [room,chat];}};
  const mount=()=>new DailyPanel(root,daily as unknown as TodoDaily,assistant as unknown as TodoAssistant,
    hermes as unknown as TodoHermes,controller.signal);
  const el=(id:string)=>root.querySelector<HTMLInputElement>('[data-daily-'+id+']')!;
  const set=(id:string,value:string)=>{el(id).value=value;el(id).dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  const click=(id:string)=>el(id).click();
  const open=()=>el('model').querySelector('button')!.click();
  const pick=(kind:string)=>el('model').querySelector<HTMLButtonElement>('[data-dx-key^="'+kind+':"]')!.click();
  return {root,controller,calls,saved,assistant,hermes,daily,mount,el,set,click,open,pick};
}

test('local reminder and preview require no directory requests and are off until the user saves',async t=>{
  const f=setup(t);f.mount();
  assert.deepEqual(f.calls,[]);assert.deepEqual(f.saved,[]);
  assert.equal(f.el('channel').value,'local');
  assert.equal(f.el('stop').hidden,true);
  assert.equal(f.el('consent').checked,false);
  assert.match(f.root.textContent!,/逾期.*今天.*24/);
  f.click('preview');await tick();
  assert.deepEqual(f.calls,['local']);
  assert.match(f.root.textContent!,/仅在本机预览/);
  assert.equal(f.root.querySelector('img'),null);
  f.set('time','');assert.equal(f.el('save').disabled,true);
  f.set('time','08:45');f.click('save');
  assert.deepEqual(f.saved,[{time:'08:45',channel:'local'}]);
  assert.equal(f.el('stop').hidden,false);
  f.click('stop');assert.deepEqual(f.saved.at(-1),undefined);assert.equal(f.saved.length,2);
  assert.equal(f.el('stop').hidden,true);
});

test('model and Hermes require explicit choices, scope disclosure and renewed consent on every change',async t=>{
  const f=setup(t);f.mount();
  f.set('channel','both');f.set('kind','ai');f.open();await tick();
  assert.deepEqual(f.calls.sort(),['api','codex','hermes']);
  assert.equal(f.el('save').disabled,true);
  assert.match(f.el('model').querySelector('button')!.textContent!,/选择模型/);assert.equal(f.el('target').value,'');
  f.set('target',room.key);f.pick('api');
  assert.equal(f.el('save').disabled,true);
  assert.match(f.root.textContent!,/回复.*用量/);
  f.click('consent');assert.equal(f.el('save').disabled,false);
  f.set('target',chat.key);
  assert.equal(f.el('consent').checked,false);
  f.click('consent');f.open();await tick();f.pick('codex');
  assert.equal(f.el('consent').checked,false);
  f.click('consent');
  f.click('preview');await tick();
  assert.equal(f.root.querySelector('img'),null);
  f.click('save');
  assert.deepEqual(f.saved,[{time:f.el('time').value,channel:'both',model:{...model,kind:'codex'},target:chat}]);
  assert.equal(f.el('consent').checked,false);
  assert.deepEqual(f.calls,['api','codex','hermes','api','codex','local']);
});

test('reopening a saved plan does not contact services and local-only saves discard old recipients',t=>{
  const f=setup(t,{time:'07:15',channel:'hermes',model,target:room});f.mount();
  assert.equal(f.el('time').value,'07:15');assert.equal(f.el('target').value,room.key);
  assert.ok(f.el('model').textContent!.includes(model.label));
  assert.equal(f.el('save').disabled,true);assert.equal(f.el('consent').checked,false);
  assert.deepEqual(f.calls,[]);
  f.set('channel','local');f.set('kind','local');f.click('save');
  assert.deepEqual(f.saved,[{time:'07:15',channel:'local'}]);
});

test('failed or unstable directories cannot authorize external delivery and a failed save is not reported as enabled',async t=>{
  const f=setup(t);f.mount();
  f.hermes.catalog=async()=>[{...room,key:''}];
  f.set('channel','hermes');await tick();
  assert.equal(f.el('save').disabled,true);
  f.hermes.catalog=async()=>{throw Error('private');};
  f.click('refresh-target');await tick();
  assert.doesNotMatch(f.root.textContent!,/private/);
  assert.equal(f.el('save').disabled,true);assert.deepEqual(f.saved,[]);
  f.set('channel','local');
  f.daily.save=()=>{throw Error('private');};
  f.click('save');assert.equal(f.el('stop').hidden,true);
  assert.doesNotMatch(f.root.textContent!,/private/);
});

test('changing model and leaving settings abort outstanding reads and ignore late results',async t=>{
  const f=setup(t);f.mount();
  const signals:AbortSignal[]=[],resolves:Array<()=>void>=[];
  f.assistant.catalog=(kind,s)=>new Promise(resolve=>{signals.push(s);resolves.push(()=>resolve([{...model,kind}]));});
  f.set('kind','ai');f.open();f.open();f.open();
  assert.equal(signals[0].aborted,true);
  resolves[0]();await tick();assert.match(f.el('model').querySelector('button')!.textContent!,/选择模型/);
  f.controller.abort();assert.equal(signals[2].aborted,true);
  f.root.textContent='another panel';
  resolves[2]();await tick();assert.equal(f.root.textContent,'another panel');
});

test('consent applies only to the selected target and schedule even if restored controls skipped change events',async t=>{
  const f=setup(t);f.mount();
  f.set('channel','hermes');await tick();
  f.set('target',room.key);f.click('consent');
  f.el('target').value=chat.key;
  f.click('save');
  assert.deepEqual(f.saved,[]);
  assert.equal(f.el('consent').checked,false);
  f.click('consent');
  f.el('time').value='13:00';f.click('save');
  assert.deepEqual(f.saved,[]);
  f.click('consent');f.click('save');
  assert.deepEqual(f.saved,[{time:'13:00',channel:'hermes',target:chat}]);
});

test('disabling an active reminder leaves keyboard focus in the dialog',t=>{
  const f=setup(t,{channel:'local',time:'09:00'});f.mount();
  f.el('stop').focus();
  f.click('stop');
  assert.equal(f.el('stop').hidden,true);
  assert.equal(f.root.ownerDocument.activeElement,f.el('time'));
});

test('每日简报连接订阅后仍需主动选择模型和确认，不会自动开启提醒',async t=>{
 const f=setup(t);let ready=false;
 f.assistant.catalog=async kind=>ready?[{...model,kind}]:[];
 Object.assign(f.assistant,{codexSubscription:async(action:string)=>{if(action==='login')ready=true;}});
 f.mount();f.set('kind','ai');f.open();await tick();f.root.querySelector<HTMLButtonElement>('[data-model-manage]')!.click();await tick();
 const btn=f.root.querySelector<HTMLButtonElement>('[data-codex-connect]');
 assert.ok(btn);btn.click();await tick();
 assert.ok(f.el('model').querySelector('[role=option]'));assert.match(f.el('model').querySelector('button')!.textContent!,/选择模型/);
 assert.equal(f.el('consent').checked,false);assert.ok(f.el('save').disabled);assert.deepEqual(f.saved,[]);
});

test('简报模型目录读取失败时撤销本次勾选，保留原计划且不切换到同名连接',async t=>{
  const initial:DailyPlan={time:'09:15',channel:'local',model:{...model,kind:'codex'}};
  const f=setup(t,initial);f.mount();
  f.click('consent');assert.equal(f.el('save').disabled,false);
  f.assistant.catalog=async kind=>{
    if(kind==='codex')throw Error('offline');
    return [{...model,kind}];
  };
  f.open();await tick();
  assert.equal(f.el('consent').checked,false);
  assert.equal(f.el('consent').disabled,true);
  assert.equal(f.el('save').disabled,true);
  assert.match(f.el('model').textContent!,/不可用/);
  f.click('save');assert.deepEqual(f.saved,[]);
  assert.deepEqual(f.daily.current().plan,initial);
  f.pick('api');assert.equal(f.el('save').disabled,true);
  f.click('consent');assert.equal(f.el('save').disabled,false);
});

test('旧简报设置与额度已变的选择均不能被目录刷新自动授权，重选后仍须确认',async t=>{
  const {billing,...legacy}=model;
  for(const saved of [legacy,{...model,billing:'plan' as const}]){
    const f=setup(t,{time:'09:00',channel:'local',model:saved});
    f.assistant.catalog=async kind=>[{...model,kind,billing:'metered'}];
    f.mount();
    if(!('billing' in saved))assert.equal(f.el('consent').disabled,true);
    else f.click('consent');
    f.open();await tick();
    assert.equal(f.el('consent').disabled,true);
    assert.equal(f.el('consent').checked,false);
    assert.match(f.el('model').textContent!,/重新选择/);
    assert.deepEqual(f.daily.current().plan?.model,saved);
    f.pick('api');assert.equal(f.el('save').disabled,true);
    f.click('consent');f.click('save');
    assert.deepEqual(f.saved.at(-1)?.model,{...model,billing:'metered'});
  }
});
