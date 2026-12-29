import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkbenchActionCenter,type CenterTask,type Shortcut} from '../src/work/action-center.ts';
import {SiYuanWorkHost} from '../src/work/siyuan-host.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function setup(view:'actions'|'tasks'='actions',project=false,shortcuts?:Shortcut[]){
 const dom=new JSDOM('<body><button id="opener">返回</button></body>');
 const doc=dom.window.document;
 const opener=doc.querySelector('button')!;opener.focus();
 const actions:string[]=[];
 let watch=()=>{},reads=0,unsubs=0,request:AbortSignal|undefined;
 let jobs:CenterTask[]=[];
 const center=new WorkbenchActionCenter({doc,name:'test',captureTodo:draft=>{actions.push('draft='+draft);},
  captureProjectTodo:project?draft=>{actions.push('project='+draft);}:undefined,shortcuts:shortcuts??[
  {label:'收集箱',keywords:'待办收集箱',hint:'全局',run(){actions.push('inbox');}},
  {label:'打开群聊',hint:'Hermes',run(){actions.push('rooms');}},
 ],tasks:()=>jobs,works:async signal=>{reads++;request=signal;return [{label:'<b>工作区设计</b>',hint:'打开',run(){actions.push('work');}}];},
 observe:notify=>{watch=notify;return ()=>{unsubs++;};},closed:()=>actions.push('closed'),report:t=>actions.push(t)},view);
 const input=doc.querySelector('input')!;
 const query=(value:string)=>{input.value=value;input.dispatchEvent(new dom.window.Event('input'));};
 const key=(key:string,isComposing=false)=>input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,isComposing}));
 return {dom,doc,center,input,key,query,opener,actions,update:(ts:CenterTask[])=>{jobs=ts;watch();},get reads(){return reads;},get signal(){return request;},get unsubs(){return unsubs;}};
}

test('搜索项目旧称和任务时优先定位入口本身，清空搜索恢复导航顺序',()=>{
 const t=setup('actions',false,[
  {label:'工作台首页',hint:'查看项目和任务',run(){}},
  {label:'项目列表',hint:'查看和筛选所有项目',run(){}},
  {label:'任务',hint:'查看任务列表',run(){}}
 ]);
 for(const [query,expected] of [['工作区','项目列表'],['任务','任务'],['项目','项目列表'],['','工作台首页']]){
  t.query(query);
  assert.equal(t.doc.querySelector('[data-current] span')!.textContent,expected);
 }
 assert.equal(t.reads,0);
 t.center.dispose();t.dom.window.close();
});
test('当前项目可用时加号可选项目，默认仍为独立收集箱，输入时不读取项目列表',()=>{
 const t=setup('actions',true);
 t.query('＋ 周五分享读书笔记');
 assert.match(t.doc.querySelector('[data-current]')!.textContent!,/收集箱/);
 t.key('ArrowDown');
 assert.match(t.doc.querySelector('[data-current]')!.textContent!,/添加到当前项目/);
 t.key('Enter');
 assert.deepEqual(t.actions,['closed','project=周五分享读书笔记']);
 assert.equal(t.reads,0);
 t.dom.window.close();
});
test('shortcuts respect IME and restore focus, local search never probes Hermes or work titles',()=>{
 const t=setup();
 t.query('@');assert.equal(t.doc.querySelectorAll('article').length,1);
 t.key('Enter',true);assert.deepEqual(t.actions,[]);
 t.key('Enter');t.center.dispose();
 assert.deepEqual(t.actions,['closed','rooms']);assert.equal(t.reads,0);assert.equal(t.unsubs,1);
 assert.equal(t.doc.activeElement,t.opener);assert.equal(t.doc.querySelector('dialog'),null);
 t.dom.window.close();
});
test('search describes its current shortcuts, keeps keyboard selection, and switches the hints with the view',()=>{
 const t=setup(),doc=t.doc;
 const prefixes=doc.getElementById(t.input.getAttribute('aria-describedby')!)!;
 const list=doc.getElementById(t.input.getAttribute('aria-controls')!)!;
 assert.deepEqual(Array.from(prefixes.querySelectorAll('kbd'),key=>key.textContent),['#','+','@']);
 assert.equal(list.querySelector('[data-current] [data-main]')?.id,t.input.getAttribute('aria-activedescendant'));
 assert.equal(list.querySelector('article svg')?.getAttribute('aria-hidden'),'true');
 t.key('ArrowDown');
 assert.equal(list.querySelector('[data-current] [data-main]')?.id,t.input.getAttribute('aria-activedescendant'));
 assert.match(list.querySelector('[data-current]')!.textContent!,/打开群聊/);
 t.query('AI任务');
 assert.match(list.querySelector('[data-current]')!.textContent!,/AI 任务/);
 t.key('Enter');
 assert.equal(prefixes.hidden,true);
 assert.equal(t.input.hasAttribute('aria-describedby'),false);
 assert.equal(t.input.hasAttribute('aria-activedescendant'),false);
 assert.equal(doc.activeElement,t.input);
 doc.querySelector<HTMLButtonElement>('[data-tab=actions]')!.click();
 assert.equal(prefixes.hidden,false);
 assert.equal(t.input.getAttribute('aria-describedby'),prefixes.id);
 assert.equal(t.reads,0);
 doc.querySelector<HTMLButtonElement>('[data-close]')!.click();
 assert.equal(doc.activeElement,t.opener);
 t.dom.window.close();
});
test('actions and task colors follow the host theme without a separate palette',()=>{
 const t=setup();
 const css=t.doc.querySelector('dialog style')!.textContent!;
 for(const token of ['--b3-theme-primary','--b3-theme-on-primary','--b3-theme-background','--b3-theme-on-background','--b3-card-success-color','--b3-card-error-color','--b3-mask-background']){
   assert.ok(css.includes(token),token);
 }
 assert.doesNotMatch(css,/#(?:[a-f0-9]{3,8})\b|\b(?:rgba?|hsla?)\(/i);
 t.center.dispose();t.dom.window.close();
});
test('work titles are text, loaded only once per view, released on close',async()=>{
 const t=setup();t.query('#');t.query('#工作区设计');await tick();assert.equal(t.reads,1);
 assert.equal(t.doc.querySelector('article b'),null);
 assert.match(t.doc.querySelector('article')!.textContent!,/<b>工作区设计/);
 t.key('Enter');assert.deepEqual(t.actions,['closed','work']);assert.equal(t.signal?.aborted,true);
 t.dom.window.close();
});
test('快捷操作保留任务名称里的原文，不把旧称替换成项目',()=>{
 const t=setup();
 t.query('+ 重新规划工作区');t.key('Enter');
 assert.deepEqual(t.actions,['closed','draft=重新规划工作区']);
 assert.equal(t.reads,0);
 t.dom.window.close();
});
test('closing during a read cancels remaining batches and ignores the late result',async()=>{
 const t=setup();t.query('#');t.key('Escape');await tick();
 assert.equal(t.signal?.aborted,true);assert.equal(t.doc.querySelector('dialog'),null);
 t.update([]);await tick();assert.equal(t.unsubs,1);t.dom.window.close();
});
test('live task view filters by workspace, preserves target on reorder, and never retries unknown receipts',async()=>{
 const t=setup('tasks');
 const item:CenterTask={id:'guide',kind:'导读',title:'<img>导读',location:'原工作区',detail:'文章',state:'running',done:5,total:19,open(){t.actions.push('go');}};
 const pending:CenterTask={id:'review',kind:'复习',title:'题卡',detail:'回执',state:'pending',open(){t.actions.push('inspect');}};
 t.update([pending,item]);await tick();
 assert.equal(t.doc.querySelector('img'),null);assert.match(t.doc.querySelector('article')!.textContent!,/5 \/ 19/);
 assert.equal(t.doc.querySelector('progress')!.value,5);t.query('原工作区');
 assert.equal(t.doc.querySelectorAll('article').length,1);t.query('');
 t.key('ArrowDown');
 t.update([{...item,state:'done'},pending]);await tick();
 assert.equal(t.doc.querySelector('[data-current]')?.getAttribute('data-job'),'review');
 assert.equal(t.doc.querySelectorAll('[data-job=review] button').length,1);
 assert.equal(t.doc.querySelectorAll('[data-job=review] [data-control]').length,0);
 t.key('Enter');assert.deepEqual(t.actions,['closed','inspect']);t.dom.window.close();
});
test('only explicit controls change task state, double click cannot retry, errors stay in the panel',async()=>{
 const t=setup('tasks');let calls=0;
 t.update([{id:'task',kind:'PDF',title:'材料',detail:'识别中',state:'running',pause:async()=>{calls++;await tick();throw Error('任务已变化');}}]);await tick();
 t.key('Enter');assert.equal(calls,0);
 const pause=t.doc.querySelector<HTMLButtonElement>('[data-control="暂停"]')!;
 pause.click();pause.click();await tick();await tick();
 assert.equal(calls,1);assert.match(t.doc.querySelector('footer')!.textContent!,/任务已变化/);
 t.key('Escape');assert.equal(t.unsubs,1);t.dom.window.close();
});
const ids=Array.from({length:208},(_,i)=>'20261225000000-'+String(i).padStart(7,'0'));
test('workspace pickers do six bounded index calls for 208 entries, preserving order and eligibility',async()=>{
 let calls=0;
 const host=new SiYuanWorkHost(async (path,body)=>{
  calls++;
  if(path.includes('batchGet'))return Object.fromEntries((body.ids as string[]).map(id=>[id,{'custom-ai-work-v0':id===ids[0]?'0':'1'}]));
  assert.equal(path,'/api/query/sql');assert.doesNotMatch(String(body.stmt),new RegExp(ids[0]));
  return ids.filter(id=>String(body.stmt).includes(id)).reverse().map(id=>({id,content:'名称'+id}));
 });
 const results=await host.selectableWorks(ids);
 assert.equal(calls,6);assert.deepEqual(results.map(w=>w.id),ids);
 assert.equal(results[0].unavailable,true);assert.equal(results[1].title,'名称'+ids[1]);
});
test('incompatible kernels use bounded fallback and cancelling does not fan out',async()=>{
 const ctrl=new AbortController();let calls=0;
 const host=new SiYuanWorkHost(async(path,body)=>{
  calls++;
  if(path.includes('batchGet'))return {unknown:{id:'other'}};
  if(path.includes('getBlockAttrs')){await tick();ctrl.abort();return {'custom-ai-work-v0':'1'};}
  throw Error('No title query after close');
 });
 await host.selectableWorks(ids,ctrl.signal);assert.equal(calls,5);
});

test('task state filter combines with search, stays live and never runs a hidden operation',async()=>{
 const t=setup('tasks');
 const rows:CenterTask[]=['running','paused','pending','done'].map((state,i)=>({
   id:String(i),kind:'导读',title:'原文 '+i,detail:'阅读',state:state as CenterTask['state'],open:()=>{t.actions.push(state);}
 }));
 t.update(rows);await tick();
 const picker=t.doc.querySelector<HTMLSelectElement>('[data-job-filter]')!;
 assert.ok(picker);
 assert.equal(picker.hidden,false);
 picker.value='pending';picker.dispatchEvent(new t.dom.window.Event('change'));
 assert.deepEqual(Array.from(t.doc.querySelectorAll('article'),a=>a.dataset.job),['2']);
 t.query('原文 0');assert.equal(t.doc.querySelectorAll('article').length,0);
 t.key('Enter');assert.deepEqual(t.actions,[]);
 t.query('原文');
 t.update(rows.map(row=>row.state==='pending'?{...row,state:'done'}:row));await tick();
 assert.equal(t.doc.querySelectorAll('article').length,0);
 assert.equal(picker.value,'pending');
 assert.equal(t.reads,0);
 t.center.show('actions');assert.equal(picker.hidden,true);
 t.center.dispose();t.dom.window.close();
});

test('加号仅预填待办，保留大小写和标点，不提前读工作区',()=>{
 const t=setup();
 t.query('+ 明天10点跟进 ABC <b>Q4</b>');
 assert.equal(t.doc.querySelectorAll('article').length,1);
 assert.equal(t.doc.querySelector('article b'),null);
 t.key('Enter',true);assert.deepEqual(t.actions,[]);
 t.key('Enter');
 assert.deepEqual(t.actions,['closed','draft=明天10点跟进 ABC <b>Q4</b>']);
 assert.equal(t.reads,0);
 t.dom.window.close();
});

test('点击前缀只切换搜索范围，保留输入和焦点，确认后才预填待办',async()=>{
 const t=setup();
 const prefix=(symbol:string)=>t.doc.querySelector<HTMLButtonElement>(`[data-prefix="${symbol}"]`)!;
 t.query('读书 ABC');
 prefix('@').click();
 assert.equal(t.input.value,'@读书 ABC');
 assert.equal(prefix('@').getAttribute('aria-pressed'),'true');
 assert.equal(t.doc.activeElement,t.input);
 assert.equal(t.reads,0);
 prefix('#').click();await tick();
 assert.equal(t.input.value,'#读书 ABC');
 assert.equal(t.reads,1);
 prefix('#').click();
 assert.equal(t.input.value,'读书 ABC');
 assert.equal(prefix('#').getAttribute('aria-pressed'),'false');
 prefix('+').click();
 assert.match(t.doc.querySelector('article')!.textContent!,/读书 ABC/);
 assert.deepEqual(t.actions,[]);
 t.key('Enter');assert.deepEqual(t.actions,['closed','draft=读书 ABC']);
 t.dom.window.close();
});

test('键盘焦点随任务排序移动，聚焦控制按钮不执行任务',async()=>{
 const t=setup('tasks');
 const a:CenterTask={id:'a',title:'摘要',kind:'导读',detail:'已暂停',state:'paused',resume:()=>{t.actions.push('resume');}};
 const b:CenterTask={id:'b',title:'导图',kind:'导图',detail:'处理中',state:'running',open:()=>{t.actions.push('open');}};
 t.update([a,b]);await tick();
 t.doc.querySelector<HTMLButtonElement>('[data-control]')!.focus();
 assert.equal(t.doc.querySelector('[data-current]')?.getAttribute('data-job'),'a');
 t.update([a,{...b,state:'done'}]);await tick();
 assert.equal(t.doc.activeElement?.getAttribute('data-control'),'继续');
 assert.equal(t.doc.querySelector('[data-current]')?.getAttribute('data-job'),'a');
 assert.deepEqual(t.actions,[]);
 t.key('Escape');assert.equal(t.doc.activeElement,t.opener);t.dom.window.close();
});
