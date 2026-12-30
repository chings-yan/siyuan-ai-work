import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoPanel} from '../src/todos/panel.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';

const id=(n:number)=>'20261219183000-'+String(n).padStart(7,'0');
const box=id(1),rootId=id(2),project=id(3),task=id(4),other=id(5);
async function mount(t:TestContext){
  const dom=new JSDOM('<div class="sac-desk"><nav class="sac-work-nav"><div data-inbox-projects><button data-inbox-project data-work-id="'+project+'">项目甲</button></div></nav><main></main></div>');
  const doc=dom.window.document;
  const get=(s:string)=>doc.querySelector<HTMLElement>(s)!;
  const rows:NativeTodo[]=[{id:task,box,rootId,title:'处理邮件',done:false,updated:'1'}];
  const original={box,rootId,due:'2027-01-15T14:00',endTime:'15:00',category:'工作',note:'内容',source:id(6),important:true};
  const stats={writes:0,available:true,lookups:[] as (string|undefined)[],state:{
    schema:1,inbox:{id:rootId,title:'任务',box},items:{[task]:{...original}},scopes:[]
  } as TodoState};
  const kernel:TodoKernel={
    async get(k){return rows.find(r=>r.id===k)??null;},
    async list(q){return rows.filter(r=>q.scopes?.some(s=>s.id===rootId)||q.ids?.includes(r.id));},
    async notebooks(){return [];},async document(){return null;},
    async toggle(){throw Error();},async createInbox(){throw Error();},async create(){throw Error();}
  };
  const service=new TodoService({loadData(){return structuredClone(stats.state);},saveData(_,v){stats.writes++;stats.state=structuredClone(v) as TodoState;}},kernel,()=>rootId);
  const panel=new TodoPanel(service,{name:'demo',doc,host:get('main'),onSection(){},listen:()=>()=>{},async openBlock(){},
    async works(key){stats.lookups.push(key);return stats.available?[{id:project,title:'项目甲'}]:[];}
  },{view:'inbox',workNames:new Map([[project,'项目甲']])},()=>{});
  t.after(async()=>{await panel.dispose();dom.window.close();});
  const idle=async()=>{for(let n=0;n<30;n++){await new Promise(r=>setTimeout(r,0));if(!get('[aria-busy=true]'))return;}assert.fail('busy');};
  const fire=(target:HTMLElement,type:string)=>{
    const event=new dom.window.Event(type,{bubbles:true,cancelable:true});
    Object.defineProperty(event,'dataTransfer',{value:{setData(){},setDragImage(){}}});
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const click=async(s:string)=>{get(s).click();await idle();};
  await idle();
  return {get,click,fire,idle,stats,original,panel,dom};
}
test('收集箱拖入项目只提交一次，保留分类、排期、原文和输入草稿，可撤销',async t=>{
  const {get,fire,idle,click,stats,original}=await mount(t);
  const title=get('[data-title]') as HTMLInputElement;
  title.value='下一项草稿';
  const row=get('.to-task'),target=get('[data-inbox-project]');
  assert.equal(row.draggable,true);
  assert.equal(fire(target,'drop'),false);
  fire(row,'dragstart');
  assert.ok(fire(target,'dragover'));assert.ok(target.hasAttribute('data-inbox-over'));
  fire(target,'drop');fire(target,'drop');await idle();
  assert.equal(get('[data-inbox-over]'),null);
  assert.deepEqual(stats.state.items[task],{...original,workId:project});
  assert.equal(stats.writes,1);assert.deepEqual(stats.lookups,[project]);
  assert.equal(get('.to-task'),null);assert.equal(title.value,'下一项草稿');
  await click('[data-to=undo-assign]');
  assert.deepEqual(stats.state.items[task],original);assert.equal(stats.writes,2);
  assert.ok(get('.to-task'));assert.equal(title.value,'下一项草稿');
});
test('分配项目快捷选择只在打开时创建选项，目标已删除不写，改由其他窗口分配后不覆盖',async t=>{
  const {get,click,fire,idle,stats}=await mount(t);
  const pick=async()=>{
    await click('[data-to=assign-project]');
    const field=get('select[data-inbox-picker]') as HTMLSelectElement;
    field.value=project;fire(field,'change');await idle();
  };
  assert.equal(get('select[data-inbox-picker]'),null);
  stats.available=false;await pick();
  assert.equal(stats.writes,0);assert.match(get('[data-todo-notice]').textContent!,/项目/);
  stats.available=true;stats.state.items[task].workId=other;
  await pick();
  assert.equal(stats.writes,0);assert.equal(stats.state.items[task].workId,other);
});
test('拖动结束、退出和非收集箱拖放均不能遗留高亮或误分配',async t=>{
  const {get,fire,stats,panel,idle}=await mount(t);
  const row=get('.to-task'),target=get('[data-inbox-project]');
  fire(row,'dragstart');fire(target,'dragover');fire(row,'dragend');
  assert.equal(get('[data-inbox-over]'),null);assert.equal(fire(target,'drop'),false);
  fire(row,'dragstart');fire(target,'dragover');await panel.dispose();
  assert.equal(get('[data-inbox-over]'),null);assert.equal(fire(target,'drop'),false);
  await idle();assert.equal(stats.writes,0);
});

test('撤销分配只改归属，保留其他窗口更新的备注和排期',async t=>{
  const {get,fire,idle,click,stats,original}=await mount(t);
  fire(get('.to-task'),'dragstart');fire(get('[data-inbox-project]'),'drop');await idle();
  const update={note:'新备注',due:'2027-02-01T14:00'};
  Object.assign(stats.state.items[task],update);
  await click('[data-to=undo-assign]');
  assert.deepEqual(stats.state.items[task],{...original,...update});
  assert.equal(stats.writes,2);
});

test('分配后其他任务建立新关联时，撤销会停止并提示，不丢失关系',async t=>{
  const {get,fire,idle,click,stats}=await mount(t);
  fire(get('.to-task'),'dragstart');fire(get('[data-inbox-project]'),'drop');await idle();
  stats.state.items[other]={rootId,box,workId:project,related:[task]};
  await click('[data-to=undo-assign]');
  assert.equal(stats.writes,1);
  assert.equal(stats.state.items[task].workId,project);
  assert.deepEqual(stats.state.items[other].related,[task]);
  assert.match(get('[data-todo-notice]').textContent!,/关联|关系/);
});
