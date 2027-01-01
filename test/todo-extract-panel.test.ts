import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {AiChoice,TodoAssistant} from '../src/todos/assistant.ts';
import type {TodoService} from '../src/todos/service.ts';
import {UnconfirmedAppend} from '../src/todos/inbox-id.ts';
import {ExtractPanel} from '../src/todos/extract-panel.ts';

const box='20261014090000-box0001',workId='20261014090000-wrk0001',source='20261014090000-doc0001';
const tick=()=>new Promise<void>(r=>setImmediate(r));
function setup(t:TestContext,inbox=true,proposals?:Awaited<ReturnType<TodoAssistant['extract']>>,view?:(id:string)=>Promise<void>){
 const dom=new JSDOM('<main></main>'),root=dom.window.document.querySelector('main')!,ctl=new AbortController();
 t.after(()=>{ctl.abort();dom.window.close();});
 const sends:string[]=[],writes:Parameters<TodoService['add']>[0][]=[],busy:boolean[]=[],saved:number[]=[];
 let notebooks=0;
 const assistant={catalog:async(kind:AiChoice['kind']):Promise<AiChoice[]>=>[{kind,key:kind,label:kind+' model'}],
  extract:async(choice:AiChoice,text:string,_today:string,signal:AbortSignal)=>{
   sends.push(choice.key+' '+text);signal.throwIfAborted();
   return proposals??[{title:'<img src=x>',due:'2026-08-01T16:45',important:true},{title:'第二条'},{title:'第三条'}];
  }};
 const api={read:async()=>inbox?{inbox:{id:source,title:'旧待办 <img src=x>'}}:{},kernel:{notebooks:async()=>{notebooks++;return [{id:box,title:'私有笔记本'}];}},
  add:async(input:Parameters<TodoService['add']>[0]):Promise<{warning?:string}>=>{writes.push(input);return {};}};
 new ExtractPanel(root,api as unknown as TodoService,assistant as unknown as TodoAssistant,{
  signal:ctl.signal,view,draft:'选中原话',workId,workTitle:'产品',source,verifyWork:async id=>{assert.equal(id,workId);},
  onBusy:v=>busy.push(v),onSaved:n=>saved.push(n)});
 const get=(q:string)=>root.querySelector<HTMLInputElement>(q)!;
 const set=(q:string,value:string)=>{get(q).value=value;get(q).dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
 const click=(q:string)=>get(q).click();
 const pick=async(kind:string)=>{click('.dx-trigger');await tick();click('[data-dx-key="'+kind+':'+kind+'"]');};
 const load=async()=>{await pick('codex');click('[data-generate]');await tick();};
 return {pick,assistant,api,root,ctl,sends,writes,busy,saved,click,set,get,load,get notebooks(){return notebooks;}};
}
test('nothing sent on mount or selection, sends only edited preview, saves selected fields once to independent inbox',async t=>{
 const h=setup(t);
 assert.equal(h.get('textarea').value,'选中原话');await h.pick('api');
 assert.deepEqual(h.sends,[]);assert.match(h.root.textContent!,/api model/);
 h.set('textarea','只发送这句');h.click('[data-generate]');h.click('[data-generate]');await tick();
 assert.deepEqual(h.sends,['api 只发送这句']);assert.equal(h.notebooks,0);assert.equal(h.root.querySelector('img'),null);
 assert.equal(h.get('[data-write-target]').textContent,'写入思源文档「旧待办 <img src=x>」');
 assert.equal(h.get('[data-title-edit]').getAttribute('aria-label'),'第 1 项任务名称');
 assert.equal(h.get('[data-title-edit]').value,'<img src=x>');assert.equal(h.get('[data-save]').disabled,true);
 h.click('[data-choose]');h.set('[data-title-edit]','改标题');h.set('[data-day]','2026-08-02');
 h.click('[data-save]');h.click('[data-save]');await tick();
 assert.equal(h.writes.length,1);assert.equal(h.writes[0].title,'改标题');
 assert.equal(h.writes[0].fields.due,'2026-08-02T16:45');assert.equal(h.writes[0].fields.deadline,'');assert.equal(h.writes[0].fields.important,true);
 assert.equal(h.writes[0].source,undefined);assert.equal(h.writes[0].fields.workId,undefined);
 assert.deepEqual(h.busy,[true,false]);assert.deepEqual(h.saved,[1]);
});
test('first inbox requires a notebook, assigns work and source only after explicit opt-in',async t=>{
 const h=setup(t,false);await h.load();assert.equal(h.notebooks,1);
 h.click('[data-all]');h.click('[data-save]');await tick();assert.equal(h.writes.length,0);
 h.set('[data-notebook]',box);h.click('[data-work]');h.click('[data-source]');h.click('[data-save]');await tick();
 assert.equal(h.writes.length,3);assert.equal(h.writes[0].notebook,box);
 assert.equal(h.writes[1].fields.workId,workId);assert.equal(h.writes[2].source,source);
});
test('partial uncertainty locks confirmed and unknown rows, never retries them on a second commit',async t=>{
 const h=setup(t);await h.load();
 const add=h.api.add;h.api.add=async input=>{await add(input);if(h.writes.length===2)throw new UnconfirmedAppend();return {};};
 h.click('[data-all]');h.click('[data-save]');await tick();
 assert.deepEqual(h.saved,[1]);assert.equal(h.writes.length,2);assert.match(h.root.textContent!,/未确认/);
 h.click('[data-save]');await tick();
 assert.deepEqual(h.writes.map(r=>r.title),['<img src=x>','第二条','第三条']);assert.deepEqual(h.saved,[1,1]);
 assert.equal(h.get('[data-save]').disabled,true);
});
test('stale catalogs and late responses are ignored, switching panels never submits a write',async t=>{
 const h=setup(t);const load=h.assistant.catalog;
 let done!:()=>void;const gate=new Promise<void>(r=>done=r);
 h.assistant.catalog=async k=>{if(k==='api')await gate;return load(k);};
 await h.pick('codex');done();await tick();
 assert.match(h.root.textContent!,/codex model/);assert.doesNotMatch(h.root.textContent!,/api model/);
 h.click('[data-generate]');h.ctl.abort();await tick();assert.deepEqual(h.writes,[]);assert.equal(h.root.textContent,'');
});
test('retrying a notebook read never sends the text twice, validates the full batch before any append',async t=>{
 const h=setup(t,false);const notebooks=h.api.kernel.notebooks;
 let fail=true;
 h.api.kernel.notebooks=async()=>{if(fail)throw Error('读取失败');return notebooks();};
 await h.load();fail=false;h.click('output button');await tick();assert.equal(h.sends.length,1);
 h.set('[data-notebook]',box);h.click('[data-all]');
 const rows=h.root.querySelectorAll<HTMLInputElement>('[data-title-edit]');
 rows[2].value='   ';h.click('[data-save]');await tick();assert.equal(h.writes.length,0);
 rows[2].value=rows[1].value;h.click('[data-save]');await tick();
 assert.equal(h.writes.length,0);assert.match(h.root.textContent!,/重复/);
 rows[2].value='新任务';h.click('[data-save]');await tick();assert.equal(h.writes.length,3);
});
test('known pre-write failure retries only remaining items, secondary write warnings stay visible',async t=>{
 const h=setup(t);await h.load();
 const add=h.api.add;let fail=true;
 h.api.add=async input=>{
  if(input.title==='第二条'&&fail)throw Error('写入前检查失败');
  await add(input);return input.title==='第三条'?{warning:'附加信息未保存'}:{};
 };
 h.click('[data-all]');h.click('[data-save]');await tick();
 assert.equal(h.writes.length,1);assert.deepEqual(h.saved,[1]);
 fail=false;h.click('[data-save]');await tick();
 assert.equal(h.writes.length,3);assert.deepEqual(h.saved,[1,2]);
 assert.match(h.root.textContent!,/附加信息未保存/);
 assert.equal(h.get('[data-save]').disabled,true);
});
test('invalid root instruction retains preview and oversized input never reaches the model',async t=>{
 const h=setup(t,false);
 h.assistant.extract=async()=>{throw Error('请先选择收集箱或可用的文档。');};
 await h.load();assert.match(h.root.textContent!,/打开一篇思源文档/);
 assert.equal(h.get('textarea').value,'选中原话');assert.equal(h.writes.length,0);
 h.set('textarea','啊'.repeat(8001));h.get('textarea').dispatchEvent(new h.root.ownerDocument.defaultView!.Event('input'));
 assert.equal(h.get('[data-generate]').disabled,true);
});
test('interrupting a batch never starts the next item or marks the result complete',async t=>{
 const h=setup(t);await h.load();
 let release!:()=>void;const gate=new Promise<void>(r=>release=r);
 const add=h.api.add;h.api.add=async input=>{await add(input);await gate;return {};};
 h.click('[data-all]');h.click('[data-save]');h.click('[data-save]');await tick();
 h.ctl.abort();release();await tick();
 assert.equal(h.writes.length,1);assert.deepEqual(h.saved,[]);assert.equal(h.root.textContent,'');
});

test('keyboard focus survives hiding input and disabling completed proposals',async t=>{
 const f=setup(t);
 await f.pick('api');
 f.get('[data-generate]').focus();f.click('[data-generate]');await tick();
 assert.equal(f.root.ownerDocument.activeElement,f.get('[data-choose]'));
 f.click('[data-all]');f.get('[data-save]').focus();f.click('[data-save]');await tick();
 assert.equal(f.root.ownerDocument.activeElement,f.get('output'));
});


test('提取预览中已有截止可修改或移除，无截止默认收起，可补充后确认',async t=>{
 const h=setup(t,true,[{title:'交稿',due:'2026-08-01',deadline:'2026-08-03T17:00'},{title:'约会',deadline:'2026-08-06'},{title:'读书'}]);
 await h.load();
 const row=(n:number)=>'[data-entry]:nth-child('+n+') ';
 assert.equal(h.root.querySelectorAll('[data-deadline-day]').length,2);
 assert.equal(h.get(row(1)+'[data-deadline-time]').value,'17:00');
 assert.equal(h.get(row(2)+'[data-day]').value,'');
 h.click('[data-all]');
 h.set(row(1)+'[data-day]','2026-08-02');
 h.set(row(1)+'[data-deadline-time]','18:45');
 h.click(row(2)+'[data-remove-deadline]');
 h.click(row(3)+'[data-add-deadline]');
 h.set(row(3)+'[data-deadline-time]','17:00');
 h.click('[data-save]');await tick();
 assert.equal(h.writes.length,0);
 assert.match(h.get('output').textContent!,/截止日期/);
 h.set(row(3)+'[data-deadline-day]','2026-08-07');
 h.click('[data-save]');await tick();
 assert.deepEqual(h.writes.map(r=>[r.fields.due,r.fields.deadline]),[['2026-08-02','2026-08-03T18:45'],[undefined,''],[undefined,'2026-08-07T17:00']]);
 assert.equal(h.sends.length,1);
});

test('同一任务名和计划有不同的截止日时可分别确认，完全重复仍会拦截',async t=>{
 const h=setup(t,true,[{title:'核对账单',deadline:'2026-08-03'},{title:'核对账单',deadline:'2026-08-04'}]);
 await h.load();h.click('[data-all]');h.set('[data-deadline-day]','2026-08-04');
 h.click('[data-save]');await tick();
 assert.equal(h.writes.length,0);
 assert.match(h.get('output').textContent!,/重复/);
 h.set('[data-deadline-day]','2026-08-03');h.click('[data-save]');await tick();
 assert.deepEqual(h.writes.map(r=>r.fields.deadline),['2026-08-03','2026-08-04']);
});

test('提取任务可直接连接订阅，授权成功仅刷新模型，保留原始输入',async t=>{
 const f=setup(t);let ready=false;
 f.assistant.catalog=async kind=>ready?[{kind,key:'key',label:'chatgpt text'}]:[];
 Object.assign(f.assistant,{codexSubscription:async(action:string)=>{if(action==='login')ready=true;}});
 f.click('.dx-trigger');await tick();f.click('[data-model-manage]');await tick();
 assert.ok(f.get('[data-codex-connect]'));f.click('[data-codex-connect]');await tick();
 assert.equal(f.get('textarea').value,'选中原话');
 assert.match(f.get('[data-model]').textContent!,/chatgpt text/);assert.deepEqual(f.sends,[]);assert.deepEqual(f.writes,[]);
});

test('提取模型失效后停用生成，同名 API 须主动选择，重新打开也不恢复旧授权',async t=>{
 const f=setup(t);
 await f.pick('codex');
 assert.equal(f.get('[data-generate]').disabled,false);
 f.assistant.catalog=async kind=>kind==='api'?[{kind,key:'api',label:'codex model'}]:[];
 f.click('.dx-trigger');await tick();
 assert.equal(f.get('[data-generate]').disabled,true);
 assert.match(f.get('.dx-warning').textContent!,/不可用/);
 f.click('[data-generate]');assert.deepEqual(f.sends,[]);
 f.click('[data-dx-key="api:api"]');
 assert.equal(f.get('[data-generate]').disabled,false);
 f.click('[data-generate]');await tick();
 assert.deepEqual(f.sends,['api 选中原话']);
});

test('批量确认的已保存行仍能查看、失败重试，归属不随下次选择变化',async t=>{
 const viewed:string[]=[];
 const h=setup(t,true,undefined,async id=>{viewed.push(id);if(viewed.length===1)throw Error('offline');});
 const add=h.api.add;
 h.api.add=async input=>{await add(input);return {task:{id:source},warning:undefined};};
 await h.load();h.click('[data-work]');h.set('[name=category]','学习');
 h.click('[data-choose]');h.click('[data-save]');h.click('[data-save]');await tick();
 h.click('[data-work]');h.set('[name=category]','更换标签');
 const button=h.get('[data-view-task]');
 assert.ok(button&&!button.matches(':disabled'));
 assert.match(button.parentElement!.textContent!,/产品.*#学习/);
 button.click();await tick();assert.match(button.textContent!,/重试/);
 button.click();await tick();assert.deepEqual(viewed,[source,source]);
 assert.equal(h.writes.length,1);
});

test('发送前发现额度变化时保留输入，重选前无法再次提取',async t=>{
  const {ChoiceRequired}=await import('../src/todos/assistant.ts');
  const f=setup(t);let attempts=0;
  f.assistant.extract=async()=>{attempts++;throw new ChoiceRequired();};
  await f.pick('api');f.set('textarea','我编辑过的草稿');
  f.click('[data-generate]');await tick();
  assert.equal(f.get('textarea').value,'我编辑过的草稿');assert.match(f.root.textContent!,/重新选择/);
  assert.equal(f.get('[data-generate]').disabled,true);
  f.click('[data-generate]');assert.equal(attempts,1);
  await f.pick('api');assert.equal(f.get('[data-generate]').disabled,false);
  assert.equal(f.get('textarea').value,'我编辑过的草稿');
});
