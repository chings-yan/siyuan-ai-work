import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkbenchActionCenter,type CenterTask} from '../src/work/action-center.ts';
import {SiYuanWorkHost} from '../src/work/siyuan-host.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function setup(view:'actions'|'tasks'='actions'){
 const dom=new JSDOM('<body><button id="opener">返回</button></body>');
 const doc=dom.window.document;
 const opener=doc.querySelector('button')!;opener.focus();
 const actions:string[]=[];
 let watch=()=>{},reads=0,unsubs=0,request:AbortSignal|undefined;
 let jobs:CenterTask[]=[];
 const center=new WorkbenchActionCenter({doc,name:'test',shortcuts:[
  {label:'待办收集箱',hint:'全局',run(){actions.push('inbox');}},
  {label:'打开群聊',hint:'Hermes',run(){actions.push('rooms');}},
 ],tasks:()=>jobs,works:async signal=>{reads++;request=signal;return [{label:'<b>工作</b>',hint:'打开',run(){actions.push('work');}}];},
 observe:notify=>{watch=notify;return ()=>{unsubs++;};},closed:()=>actions.push('closed'),report:t=>actions.push(t)},view);
 const input=doc.querySelector('input')!;
 const query=(value:string)=>{input.value=value;input.dispatchEvent(new dom.window.Event('input'));};
 const key=(key:string,isComposing=false)=>input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,isComposing}));
 return {dom,doc,center,input,key,query,opener,actions,update:(ts:CenterTask[])=>{jobs=ts;watch();},get reads(){return reads;},get signal(){return request;},get unsubs(){return unsubs;}};
}

test('shortcuts respect IME and restore focus, local search never probes Hermes or work titles',()=>{
 const t=setup();
 t.query('@');assert.equal(t.doc.querySelectorAll('article').length,1);
 t.key('Enter',true);assert.deepEqual(t.actions,[]);
 t.key('Enter');t.center.dispose();
 assert.deepEqual(t.actions,['closed','rooms']);assert.equal(t.reads,0);assert.equal(t.unsubs,1);
 assert.equal(t.doc.activeElement,t.opener);assert.equal(t.doc.querySelector('dialog'),null);
 t.dom.window.close();
});
test('work titles are text, loaded only once per view, released on close',async()=>{
 const t=setup();t.query('#');t.query('#工');await tick();assert.equal(t.reads,1);
 assert.equal(t.doc.querySelector('article b'),null);
 assert.match(t.doc.querySelector('article')!.textContent!,/<b>工作/);
 t.key('Enter');assert.deepEqual(t.actions,['closed','work']);assert.equal(t.signal?.aborted,true);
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
