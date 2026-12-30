import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TodoService,TODO_KEY,type TodoState} from '../src/todos/service.ts';
import {DailyLinks} from '../src/work/daily-tasks-links.ts';
import type {NativeTodo,TodoKernel} from '../src/todos/types.ts';
import {PlanEditor} from '../src/work/calendar-plan-editor.ts';
import type {ExistingDocument} from '../src/work/create.ts';

const id=(n:number)=>'20261230101010-'+String(n).padStart(7,'0');
const box=id(1),rootId=id(2),diary=id(4),doc=id(5),other=id(6),key='daily-tasks-v1-'+diary;
const task:NativeTodo={id:id(3),box,rootId,title:'写提纲',done:false,updated:'1'};
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
function fixture(){
  const state:TodoState={schema:1,inbox:{id:rootId,box,title:'收集箱'},scopes:[],items:{[task.id]:{rootId,box,source:id(88)}}};
  const disk=new Map<string,unknown>([[TODO_KEY,state]]);
  const info={fail:'',current:true,nativeReads:0};
  const storage={loadData:(k:string)=>structuredClone(disk.get(k)),saveData(k:string,v:unknown){
    if(info.fail===k)throw Error('offline');
    disk.set(k,structuredClone(v));
  }};
  const titles=new Map([[doc,'资料 <em>笔记</em>'],[diary,'2026-12-30'],[other,'另一篇']]);
  const kernel={
    async get(){info.nativeReads++;return info.current?task:null;},
    async document(k:string){return titles.has(k)?{id:k,box,title:titles.get(k)!}:null;},
    async list(){return [task];}
  } as unknown as TodoKernel;
  const opened:string[]=[],phrases:string[]=[];
  const port={
    listNotebooks:async()=>[{id:box,name:'工作本'}],
    async searchDocuments(q:string,_:string[]):Promise<ExistingDocument[]>{
      phrases.push(q);return [...titles].filter(([,title])=>title.includes(q)).map(([id,title])=>({id,title,notebookId:box}));
    },
    async open(k:string){opened.push(k);}
  };
  const service=new TodoService(storage,kernel,undefined,port);
  const links=new DailyLinks(storage,service),documents=service.documents!;
  return {disk,storage,kernel,info,port,state,titles,links,documents,service,opened,phrases};
}

test('日记和任务两端共享关联，重开后仍有反查，不保存标题、内容或副本',async()=>{
  const f=fixture(),live=()=>true;
  await f.links.change(diary,task,true,live);
  const docs=new TodoService(f.storage,f.kernel,undefined,f.port).documents!;
  assert.deepEqual((await docs.list(task,0,live)).rows.map(d=>d.id),[diary]);
  await docs.change(task,doc,true,live);
  await docs.change(task,doc,true,live);
  assert.equal((await f.links.read(doc)).length,1);
  assert.equal((await f.links.page(diary,0,live)).rows.get(task.id)?.task.title,task.title);
  assert.equal((await docs.list(task,0,live)).rows.length,2);
  f.titles.set(doc,'改过标题');
  assert.equal((await docs.list(task,0,live)).rows.find(d=>d.id===doc)?.title,'改过标题');
  await docs.change(task,diary,false,live);
  assert.deepEqual(await f.links.read(diary),[]);
  await f.links.change(doc,task,false,live);
  assert.equal((await docs.list(task,0,live)).rows.length,0);
  assert.deepEqual(await f.service.read(),f.state);
  assert.doesNotMatch(JSON.stringify([...f.disk]),/提纲|改过标题|资料|2026-12-30/);
});

test('索引只是线索，保存失败、旧记录、移出范围和已删文档都不能误关联',async()=>{
  const f=fixture(),live=()=>true;
  f.info.fail=key;
  await assert.rejects(f.documents.change(task,diary,true,live));
  assert.equal((await f.documents.list(task,0,live)).rows.length,0);
  f.info.fail='';
  await assert.rejects(f.documents.change(task,rootId,true,live));
  await assert.rejects(f.documents.change(task,id(100),true,live));
  await assert.rejects(f.documents.change(task,other,true,()=>false));
  f.info.current=false;
  await assert.rejects(f.documents.change(task,other,true,live));
  f.info.current=true;
  f.disk.set('daily-tasks-v1-'+doc,{schema:1,tasks:[{id:task.id,box,rootId}]});
  await f.links.page(doc,0,live);
  assert.equal((await f.documents.list(task,0,live)).rows[0].id,doc);
  f.titles.delete(doc);
  await assert.rejects(f.documents.open(doc,live));
  assert.deepEqual(f.opened,[]);
  await f.documents.change(task,doc,false,live);
  assert.equal((await f.links.read(doc)).length,0);
});

test('并发关联保留各端修改，分页获取标题，搜索范围和记录条数受限',async()=>{
  const f=fixture(),live=()=>true;
  const docs=Array.from({length:12},(_,n)=>id(n+21));
  for(const d of docs)f.titles.set(d,d);
  await Promise.all(docs.map(d=>f.documents.change(task,d,true,live)));
  let calls=0;
  const read=f.kernel.document;
  f.kernel.document=async id=>{calls++;return read(id);};
  const first=await f.documents.list(task,0,live);
  assert.equal(calls,6);assert.equal(first.more,true);
  const last=await f.documents.list(task,first.next,live);
  assert.equal(last.more,false);
  assert.deepEqual([...first.rows,...last.rows].map(d=>d.id).sort(),docs);
  await f.documents.search(task,'  ',live);
  assert.deepEqual(f.phrases,[]);
  f.port.searchDocuments=async()=>[other,rootId,task.id,...docs,...docs,...Array.from({length:25},(_,i)=>id(i+50))]
    .map(k=>({id:k,title:'文章',notebookId:k===other?id(999):box}));
  const result=await f.documents.search(task,'文章',live);
  assert.equal(new Set(result.map(d=>d.id)).size,30);
  assert.ok(!result.some(d=>[other,rootId,task.id].includes(d.id)));
});

test('任务编辑搜索忽略过期结果，取消不写，保存后可从任务打开，搜索回车不提交表单',async t=>{
  const f=fixture(),dom=new JSDOM('<section></section>');
  const host=dom.window.document.querySelector('section')!;
  const create=()=>new PlanEditor(host,f.service,{day:'2026-12-30'},{task,meta:f.state.items[task.id]});
  let editor=create();
  t.after(()=>{editor.dispose();dom.window.close();});
  const one=(sel:string)=>{const el=host.querySelector<HTMLInputElement>(sel);assert.ok(el,sel);return el;};
  const search=async(q:string)=>{
    const input=one('[data-document-query]');input.value=q;
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    const key=new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true});
    input.dispatchEvent(key);assert.ok(key.defaultPrevented);await tick();
  };
  // Windows IMEs can finish with compositionend and no final plain input.
  f.titles.set(other,'李先生面试');
  const ime=one('[data-document-query]');ime.value='李';
  ime.dispatchEvent(new dom.window.InputEvent('input',{bubbles:true,isComposing:true}));
  ime.dispatchEvent(new dom.window.CompositionEvent('compositionend',{bubbles:true,data:'李'}));
  await new Promise(resolve=>setTimeout(resolve,270));
  assert.deepEqual(f.phrases,['李']);
  assert.match(one('[data-document-add]').textContent!,/李先生面试/);
  assert.equal(editor.edited,false);
  let respond!:(rows:ExistingDocument[])=>void;
  const query=f.port.searchDocuments.bind(f.port);
  f.port.searchDocuments=(q,books)=>q==='旧'?new Promise(resolve=>respond=resolve):query(q,books);
  await search('旧');await search('资料');
  respond([{id:other,title:'过期文档',notebookId:box}]);await tick();
  assert.doesNotMatch(host.textContent!,/过期文档/);
  assert.equal(host.querySelector('em'),null);
  one('[data-document-add]').click();
  assert.equal(f.disk.size,1);
  editor.dispose();host.replaceChildren();editor=create();await tick();
  assert.equal(host.querySelector('[data-document-open]'),null);
  await search('资料');one('[data-document-add]').click();
  await editor.documents!.save();
  await tick();
  assert.equal((await f.links.read(doc)).length,1);
  one('[data-document-open]').click();await tick();assert.deepEqual(f.opened,[doc]);
});
