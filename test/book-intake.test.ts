import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {BookIntake,showBookDialog,type BookChoice,type BookPorts} from '../src/work/book-intake.ts';
import {WorkCreator} from '../src/work/create.ts';
import {WorkStore} from '../src/work/store.ts';
import {WorkService,type WorkHost} from '../src/work/service.ts';

const doc='20261203000000-abcdef0',project='20261203000001-abcdef0',box='20261203000002-abcdef0';
const current=()=>true;
const source:BookChoice={title:'我的书',documentId:doc};
function fixture(){
 const disk=new Map<string,unknown>(),attrs=new Map<string,Record<string,string>>();
 const host:WorkHost={
  getDocumentTitle:async()=>source.title,getDocumentPath:async id=>'/'+id+'.sy',
  getAttrs:async id=>attrs.get(id)??{},setAttrs:async(id,a)=>{attrs.set(id,{...attrs.get(id),...a});},
  getChildren:async()=>[],getBlockMarkdown:async()=>'',appendMarkdown:async()=>assert.fail(),prependMarkdown:async()=>assert.fail()
 };
 const store=new WorkStore({loadData:async key=>disk.get(key),saveData:async(key,value)=>{disk.set(key,structuredClone(value));}});
 const service=new WorkService(host,store);
 const notebooks=[{id:box,name:'笔记'}];
 let creates=0;
 const creator=new WorkCreator({...host,listNotebooks:async()=>notebooks,getDocumentNotebook:async()=>box,
   searchDocuments:async()=>[],getDocumentIdsByPath:async()=>[],createDocument:async()=>{creates++;return project;},findCreatedDocuments:async()=>[project]},
   store,service,{listRecent:async()=>({kind:'found',value:[]}),getTask:async()=>({kind:'missing'})},{taskIntegration:false});
 const linked:string[][]=[],pinned:string[][]=[];
 const ports:BookPorts={creator,service,setup:async()=>({notebooks,notebookId:box,works:[]}),
   search:async()=>[{...source,id:doc,notebookId:box}],file:async()=>{throw Error('仅测试文档');},
   locate:async choice=>({owners:await store.listWorks(),sourceId:choice.documentId}),
   reference:async(w,d)=>{linked.push([w,d]);},pin:async(w,d)=>{pinned.push([w,d]);}};
 return {ports,service,store,attrs,intake:new BookIntake(ports),linked,pinned,creates:()=>creates};
}
test('添加现有文档沿用原文，不复制正文，过期的空归属不创建第二个项目',async()=>{
 const f=fixture();
 await f.intake.save(source,'',box,current);
 assert.equal((await f.service.readWork(doc))?.bookSourceId,doc);
 assert.deepEqual(f.pinned,[[doc,doc]]);assert.equal(f.creates(),0);
 await assert.rejects(f.intake.save(source,'',box,current),/已.*项目/);
 await f.intake.save(source,doc,box,current);
 assert.deepEqual(await f.store.listWorks(),[doc]);assert.deepEqual(f.linked,[]);
});
test('资料选已有项目只做引用，已退出的请求不会挂到别的项目',async()=>{
 const f=fixture();await f.service.createFromDocument({documentId:project,goal:'',approved:true});
 f.ports.locate=async()=>({sourceId:doc,owners:[]});
 await f.intake.save(source,project,box,current);
 assert.deepEqual(f.linked,[[project,doc]]);assert.deepEqual(f.pinned,[[project,doc]]);
 assert.equal((await f.service.readWork(project))?.bookSourceId,undefined);
 await assert.rejects(f.intake.save(source,project,box,()=>false));
 assert.equal(f.linked.length,1);
});
test('导入中断后用同一文件恢复原项目，随后重新添加不再导入',async()=>{
 const f=fixture();let n=0;
 const choice:BookChoice={title:'一本书',file:{key:'pdf:'+'a'.repeat(64),import:async()=>{
   if(++n===1)throw Error('模拟中断');return doc;}}};
 f.ports.locate=async()=>f.creates()?{reserved:project,owners:[project],sourceId:n>1?doc:undefined}:{owners:[]};
 await assert.rejects(f.intake.save(choice,'',box,current),/中断/);
 assert.equal(f.pinned.length,0);
 // Retry in the same dialog, where the original destination was a new project.
 await f.intake.save(choice,'',box,current);
 await f.intake.save(choice,project,box,current);
 assert.equal((await f.service.readWork(project))?.bookSourceId,doc);
 assert.equal(f.creates(),1);assert.equal(n,2);assert.deepEqual(f.pinned,[[project,doc],[project,doc]]);
});
test('书架弹窗搜索后优先选择已关联的项目，取消无写入；提交只执行一次',async t=>{
 const f=fixture();const dom=new JSDOM('<main><button>添加书籍</button></main>',{pretendToBeVisual:true});
 t.after(()=>dom.window.close());
 const root=dom.window.document.querySelector('main')!;
 await f.service.createFromDocument({documentId:project,goal:'',approved:true});
 const setup=f.ports.setup;
 f.ports.setup=async signal=>({...await setup(signal),works:[{id:project,title:'调研'}]});
 const opened:string[]=[];
 const click=(s:string)=>root.querySelector<HTMLButtonElement>(s)!.click();
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 async function start(){
  showBookDialog(root.querySelector('button')!,f.intake,current,async(w,d)=>{opened.push(w,d);});
  await tick();const field=root.querySelector<HTMLInputElement>('input[type=search]')!;
  field.value='我';field.dispatchEvent(new dom.window.Event('input'));
  await new Promise(resolve=>setTimeout(resolve,260));
  click('[data-book-result]');await tick();
  assert.equal(root.querySelector<HTMLSelectElement>('[data-book-owner]')!.value,project);
 }
 await start();click('[data-book-cancel]');assert.equal(f.pinned.length,0);
 await start();const button=root.querySelector<HTMLButtonElement>('[type=submit]')!;
 button.click();button.click();await tick();await tick();
 assert.deepEqual(opened,[project,doc]);assert.equal(f.pinned.length,1);assert.equal(root.querySelector('dialog'),null);
});

test('只按所选文档与引用匹配项目，过滤未注册的上级，拒绝改名和非原文',async()=>{
 const {locateBook}=await import('../src/work/book-intake.ts');
 const lookup={ids:async()=>[project],attrs:async()=>({}),query:async()=>[{work_id:project},{work_id:doc}],
  documents:{readablePaths:async()=>new Map([[doc,{box,path:'/'+doc+'.sy',title:'我的书'}]])}};
 assert.deepEqual(await locateBook(source,lookup),{sourceId:doc,owners:[project]});
 await assert.rejects(locateBook({...source,title:'其他书'},lookup),/改名/);
 await assert.rejects(locateBook(source,{...lookup,documents:{readablePaths:async()=>new Map()}}));
});
test('重复选同一文件时，项目原文标记和已导入文件不一致则停止',async()=>{
 const {locateBook}=await import('../src/work/book-intake.ts');
 const key='pdf:'+'a'.repeat(64),choice={title:'书',file:{key,import:async()=>doc}};
 await assert.rejects(locateBook(choice,{ids:async()=>[project],attrs:async()=>({
  'custom-ai-work-v0':'1','custom-ai-work-book-import':key,'custom-ai-work-book-source':doc
 }),query:async()=>[{id:project,name:'custom-ai-work-book-import'}],
 documents:{readablePaths:async()=>new Map([[doc,{box,path:'/'+project+'/'+doc+'.sy',title:'别的文件'}]])}}));
});
