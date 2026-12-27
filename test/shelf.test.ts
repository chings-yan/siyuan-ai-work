import test from 'node:test';
import assert from 'node:assert/strict';
import {ReadingShelf} from '../src/work/shelf.ts';
import {READER_ATTRS as A} from '../src/reader/types.ts';
import {defaultWorkspaceUi} from '../src/reader/ui-state.ts';
import type {CatalogSnapshot,CatalogWork} from '../src/work/catalog.ts';

const id=(n:number)=>'20260701000000-'+String(n).padStart(7,'0');
const op=(n:number)=>'a4cc0cbf-65a4-4fe3-aef6-'+String(n).padStart(12,'0');
const live=()=>true;
const reading=(work:number,source:number,reader:number)=>({workId:id(work),sourceId:id(source),workspaceId:id(reader),
  operationId:op(reader),title:'书 '+source,material:'document' as const});
function row(n:number,...sources:number[]):CatalogWork{
  const key=id(n);
  return {id:key,record:{value:{id:key,title:'工作区 '+n,goal:'',status:'active'}},tasks:{value:[]},rooms:{value:[]},chats:{value:[]},
    documents:{value:sources.map(source=>({id:id(source),kind:'external',title:{value:'原文 '+source},readerEligible:true,sourceState:'verified'}))},
    resume:{value:null}};
}
const snapshot=(...works:CatalogWork[]):CatalogSnapshot=>({works,continueWorks:[],recentTasks:{kind:'found',value:[]}});
function setup(){
  const disk=new Map<string,unknown>(),reads:string[]=[],writes:string[]=[],positions:string[]=[];
  const store={
    async loadData(key:string){reads.push(key);return disk.get(key);},
    async saveData(key:string,value:unknown){writes.push(key);disk.set(key,structuredClone(value));}
  };
  const shelf=new ReadingShelf(store,async w=>{
    positions.push(w);
    const ui=defaultWorkspaceUi(w);
    if(w===id(78)){
      ui.activeResource={kind:'pdf',attachmentDocumentId:id(110)};
      ui.pdfPosition={attachmentDocumentId:id(110),page:28};
    }else ui.sourcePosition={blockId:id(901),scrollTop:420,offset:2};
    return ui;
  },async ids=>{
    if(ids.includes(id(90)))throw Error('offline');
    return Object.fromEntries(ids.map(w=>[w,{id:w,type:'doc',[A.schema]:'1',[A.workspace]:w,[A.role]:'reader-workspace',
      [A.source]:id(17),title:'独立文章 · 阅读'}]));
  });
  function bind(work:number,source:number,reader:number,at?:number){
    const k='reader-work-v1-'+id(work);
    const previous=disk.get(k) as {bindings:Record<string,unknown>}|undefined;
    disk.set(k,{schemaVersion:1,workId:id(work),activeTaskId:null,activeSourceId:at?id(source):null,rightTab:'ai',mapMode:'outline',
      updatedAt:at?new Date(at).toISOString():null,
      bindings:{...previous?.bindings,[id(source)]:{workspaceId:reader?id(reader):null,operationId:op(reader)}}});
  }
  return {disk,shelf,reads,writes,positions,bind};
}

test('旧版书架按原文汇总多个阅读位置，排除普通资料、任务文档和未完成的绑定，展示实际页码',async()=>{
  const f=setup();
  f.bind(1,10,77);f.bind(1,11,78,2);f.bind(2,10,79,1);f.bind(3,14,0);
  const a=row(1,10,11,12),b=row(2,10,13);
  a.documents.value![0].title.value='未来 · EPUB';
  const data=snapshot(a,b,row(3,14));
  const result=await f.shelf.start(data,false).next(live);
  assert.deepEqual(result.books.map(b=>b.sourceId),[id(11),id(10)]);
  assert.equal(result.books[0].entries[0].position,'第 28 页');
  assert.equal(result.books[0].entries[0].kind,'pdf');
  assert.equal(result.books[1].entries[1].kind,'epub');
  assert.equal(result.books[1].ambiguous,false);
  assert.deepEqual(result.books[1].entries.map(e=>e.workspaceId),[id(79),id(77)]);
  assert.equal(result.books[1].entries[1].position,'已保存位置');
  f.bind(1,10,77,1);
  assert.equal((await f.shelf.start(data,true).next(live)).books[0].ambiguous,true);
  assert.deepEqual(f.writes,[]);
});

test('只保存实际阅读的去重索引，按工作区和原文恢复，重命名后仍能找到且不用日历记录',async()=>{
  const f=setup();
  f.bind(1,10,77);f.bind(1,11,78,1);f.bind(2,10,79,2);
  const A=reading(1,10,77),B=reading(2,10,79);
  await Promise.all([f.shelf.remember({...A,body:'不可收集的正文'} as typeof A),f.shelf.remember(B)]);
  await new Promise(resolve=>setTimeout(resolve,5));
  const pending=f.shelf.remember(A);
  const result=await f.shelf.start(snapshot(row(1,10,11),row(2,10)),false).next(live);
  await pending;
  assert.deepEqual(result.books[0].entries.map(e=>e.workspaceId),[id(77),id(79)]);
  assert.equal(result.books[0].entries[0].title,'原文 10');
  assert.equal(result.books[0].ambiguous,false);
  assert.deepEqual([...new Set(f.writes)],['reader-shelf-v1']);
  assert.doesNotMatch(JSON.stringify(f.disk.get('reader-shelf-v1')),/正文|blockId|notes|anchor/);
  assert.ok(f.reads.every(k=>k.startsWith('reader-')));
  await assert.rejects(f.shelf.remember({...A,operationId:undefined}));
});

test('损坏或未来版本不覆盖，旧单篇记录缺失不阻断其他书籍，也不将单篇资料绑定到工作区',async()=>{
  const f=setup();
  f.disk.set('reader-shelf-v1',{schemaVersion:2,items:[]});
  f.disk.set('reader-work-v1-'+id(1),{broken:true});
  f.disk.set('reader-v1-recent',{schemaVersion:1,workspaceIds:[id(90),id(91)]});
  f.bind(2,11,77,1);
  const result=await f.shelf.start(snapshot(row(1,10),row(2,11,17)),false).next(live);
  assert.ok(result.warning);
  assert.deepEqual(result.books.map(b=>b.sourceId),[id(11),id(17)]);
  assert.equal(result.books[1].entries[0].title,'独立文章');
  assert.equal(result.books[1].entries[0].workId,undefined);
  await assert.rejects(f.shelf.remember(reading(2,11,77)));
  assert.deepEqual(f.writes,[]);
});

test('原工作区缺失、同一来源改绑或移出工作区均不冒用其他笔记',async()=>{
  const f=setup();
  await f.shelf.remember(reading(1,10,77));await f.shelf.remember(reading(2,11,78));await f.shelf.remember(reading(3,12,79));
  f.bind(1,10,81,3);f.bind(2,11,78,2);
  const result=await f.shelf.start(snapshot(row(1,10),row(2)),false).next(live);
  assert.equal(result.books[0].entries[0].workspaceId,id(81));
  const entries=result.books.flatMap(book=>book.entries);
  assert.deepEqual(entries.filter(e=>e.unavailable).map(e=>e.workspaceId).sort(),[id(77),id(78),id(79)]);
  assert.equal(entries.find(e=>e.workId===id(3))?.workMissing,true);
});

test('一万个工作区只按批读取旧索引，首页命中最近三本时不再查旧索引，切走不再请求位置',async()=>{
  const f=setup();
  const data=snapshot(...Array.from({length:10000},(_,i)=>row(i+1,20,21,22)));
  f.bind(20,20,100,1);
  const session=f.shelf.start(data,false);
  assert.equal((await session.next(live)).more,true);
  assert.equal(f.reads.length,21); // Two history indexes, one book index and a batch of 18 workspaces.
  assert.equal((await session.next(live)).books[0].sourceId,id(20));
  f.reads.length=0;f.positions.length=0;
  await Promise.all([20,21,22].map((s,i)=>f.shelf.remember(reading(1,s,101+i))));
  f.reads.length=0;
  const home=await f.shelf.start(data,true).next(live);
  assert.equal(home.books.length,3);
  assert.equal(f.reads.length,2);
  assert.equal(f.positions.length,3);
  f.positions.length=0;
  await session.next(()=>false);
  assert.equal(f.positions.length,0);
});

test('最近阅读列表有上限，超过上限的工作区记录从原绑定找回',async()=>{
  const f=setup();
  for(let i=1;i<=104;i++)await f.shelf.remember(reading(1,i,700+i));
  const index=f.disk.get('reader-shelf-v1') as {items:unknown[]};
  assert.equal(index.items.length,96);
  for(let i=1;i<=104;i++)f.bind(1,i,700+i);
  const result=await f.shelf.start(snapshot(row(1,...Array.from({length:104},(_,i)=>i+1))),false).next(live);
  assert.equal(result.books.length,104);
  assert.ok(f.positions.length<=18);
});

test('旧版单篇记录与工作区绑定重复时，移除资料不会留下可以绕开原工作区的副本',async()=>{
  const f=setup();
  f.disk.set('reader-v1-recent',{schemaVersion:1,workspaceIds:[id(91)]});
  f.bind(1,17,91,1);
  const data=snapshot(row(1,20));
  const result=await f.shelf.start(data,false).next(live);
  assert.equal(result.books.length,1);
  assert.equal(result.books[0].entries.length,1);
  assert.equal(result.books[0].entries[0].workId,id(1));
  assert.ok(result.books[0].entries[0].unavailable);
  f.bind(1,17,0);
  assert.equal((await f.shelf.start(data,false).next(live)).books.length,0);
});

test('一万个工作区直达书架只读取有阅读记录的标题。后续页的绑定也不能当作单篇续读',async()=>{
  const f=setup(),requested:string[][]=[];
  const works=async()=>Array.from({length:10000},(_,i)=>id(i+1));
  f.bind(1,40000,40001,1);f.bind(21,17,91,2);
  f.disk.set('reader-v1-recent',{schemaVersion:1,workspaceIds:[id(91)]});
  const shelf=new ReadingShelf({loadData:k=>{f.reads.push(k);return f.disk.get(k);},saveData:()=>assert.fail()},
    async w=>defaultWorkspaceUi(w),async ([w])=>({[w]:{id:w,[A.schema]:'1',[A.role]:'reader-workspace',[A.source]:id(17),[A.workspace]:w}}),
    {works,names:async ids=>{requested.push(ids);return new Map(ids.map(k=>[k,{title:'文档 '+k}]))}});
  const session=shelf.start(null,false);
  const state=await session.next(live);
  assert.equal(f.reads.length,21); // Two history indexes, one book index and a batch of 18 workspaces.
  assert.deepEqual(requested,[[id(1),id(40000)]]);
  assert.equal(state.books[0].entries[0].workTitle,'文档 '+id(1));
  assert.equal(state.books[0].entries[0].title,'文档 '+id(40000));
  const unscoped=state.books[1].entries[0];
  await assert.rejects(shelf.verifyStandalone(unscoped,live));
  const later=await session.next(live);
  assert.equal(later.books[0].entries.length,1);
  assert.equal(later.books[0].entries[0].workId,id(21));
});

test('PDF、EPUB 和普通文档均需明确加入；标记按原文共享，移除不清空最近阅读和工作区记录',async()=>{
  const f=setup();
  const a=row(1,10,11),b=row(2,10,12),data=snapshot(a,b);
  a.documents.value![0].title.value='标题 · EPUB';
  f.bind(1,10,77,5);f.bind(1,11,78,3);f.bind(2,10,79,2);f.bind(2,12,80,1);
  await f.shelf.remember(reading(1,10,77));
  const full=()=>f.shelf.start(data,false).next(live);
  const initial=await full(),before=await f.shelf.start(data,true).next(live);
  assert.equal(initial.books.length,3);
  assert.equal(initial.books[0].entries[0].kind,'epub');
  assert.equal(initial.books[1].entries[0].kind,'pdf');
  assert.equal(initial.books.filter(b=>b.onShelf).length,0);
  const add=initial.books[0].entries[1];
  const titles=[...f.disk.entries()];
  f.writes.length=0;
  await Promise.all([f.shelf.setOnShelf(add,true),f.shelf.setOnShelf(initial.books[0].entries[0],true),
    f.shelf.setOnShelf(initial.books[2].entries[0],true)]);
  assert.deepEqual(f.writes,['reader-books-v1','reader-books-v1']);
  assert.equal(await f.shelf.isOnShelf(id(10)),true);
  const marked=(await full()).books.filter(b=>b.onShelf);
  assert.deepEqual(marked.map(b=>b.sourceId),[id(10),id(12)]);
  assert.equal(marked[0].entries.length,2);
  assert.deepEqual(await f.shelf.start(data,true).next(live),before);
  await f.shelf.setOnShelf(initial.books[0].entries[0],false);
  assert.equal(await f.shelf.isOnShelf(id(10)),false);
  assert.deepEqual((await full()).books.filter(b=>b.onShelf).map(b=>b.sourceId),[id(12)]);
  assert.deepEqual([...f.disk.entries()].filter(([key])=>key!=='reader-books-v1'),titles);
  assert.doesNotMatch(JSON.stringify(f.disk.get('reader-books-v1')),/position|blockId|notes|workTitle|第 28 页|已保存位置/);
});

test('独立文章被两个最近索引淘汰后仍在书架，核对原文和工作区，且不出现在近期或首页',async()=>{
  const f=setup(),data=snapshot();
  const entry={sourceId:id(17),workspaceId:id(91),title:'独立文章',material:'document' as const};
  await f.shelf.setOnShelf(entry,true);
  for(let i=1;i<=97;i++)await f.shelf.remember({sourceId:id(100+i),workspaceId:id(200+i),title:'其他 '+i});
  const full=await f.shelf.start(data,false).next(live),marked=full.books.filter(b=>b.onShelf);
  assert.equal(marked.length,1);
  assert.equal(marked[0].shelfOnly,true);
  assert.equal(marked[0].entries[0].workspaceId,id(91));
  assert.equal(marked[0].entries[0].position,'已保存位置');
  assert.equal(marked[0].entries[0].unavailable,undefined);
  assert.equal(marked[0].entries[0].at,0);
  assert.ok(!(await f.shelf.start(data,true).next(live)).books.some(book=>book.sourceId===id(17)));
  f.bind(1,17,0);
  const pending=await f.shelf.start(snapshot(row(1,17)),false).next(live);
  assert.ok(pending.books.find(b=>b.sourceId===id(17))?.entries[0].unavailable);
  await f.shelf.setOnShelf(entry,false);
  assert.equal((await f.shelf.start(data,false).next(live)).books.length,96);
});

test('单篇原文 ID 不同或所属工作区缺失时只允许移出书架，不借用另一篇文章的阅读位置',async()=>{
  const f=setup();
  await f.shelf.setOnShelf({sourceId:id(18),workspaceId:id(91),title:'原来的书'},true);
  await f.shelf.setOnShelf(reading(1,10,77),true);
  const result=await f.shelf.start(snapshot(),false).next(live);
  assert.equal(result.books.length,2);
  assert.ok(result.books.every(b=>b.onShelf&&b.shelfOnly&&b.entries[0].unavailable));
  assert.deepEqual(f.positions,[]);
  assert.deepEqual(result.books.map(b=>b.sourceId).sort(),[id(10),id(18)]);
  await f.shelf.setOnShelf(result.books[0].entries[0],false);
  assert.equal((await f.shelf.start(snapshot(),false).next(live)).books.length,1);
});

test('已加入的工作区资料优先确认，沿用每次 18 个工作区上限，不覆盖旧的最近索引',async()=>{
  const f=setup(),data=snapshot(...Array.from({length:10000},(_,i)=>row(i+1,10002)));
  f.bind(9999,10002,10003);
  await f.shelf.setOnShelf(reading(9999,10002,10003),true);
  f.reads.length=0;
  const session=f.shelf.start(data,false),state=await session.next(live);
  assert.equal(state.books[0].sourceId,id(10002));
  assert.equal(state.books[0].entries[0].workspaceId,id(10003));
  assert.equal(state.books[0].onShelf,true);
  assert.equal(state.more,true);
  assert.equal(f.reads.filter(k=>k.startsWith('reader-work-v1')).length,18);
  assert.deepEqual(f.writes,['reader-books-v1']);
  await f.shelf.setOnShelf(state.books[0].entries[0],false);
  assert.ok(!(await session.next(live)).books[0].onShelf);
});

test('未来版本、损坏数据、重复来源不覆盖，读书记录独立可用',async()=>{
  const f=setup(),entry=reading(1,10,77);
  f.bind(1,10,77);
  await f.shelf.setOnShelf(entry,true);
  const item=(f.disk.get('reader-books-v1') as {items:object[]}).items[0];
  for(const raw of [{schemaVersion:2,items:[]},{schemaVersion:1,items:[item,item]},
    {schemaVersion:1,items:[{...item,private:'保留'}]},{schemaVersion:1,items:[],newField:true},null]){
    f.disk.set('reader-books-v1',raw);
    await assert.rejects(f.shelf.isOnShelf(id(10)));
    await assert.rejects(f.shelf.setOnShelf(entry,true));
    await assert.rejects(f.shelf.setOnShelf(entry,false));
    const state=await f.shelf.start(snapshot(row(1,10)),false).next(live);
    assert.ok(state.shelfUnavailable);
    assert.equal(state.books[0].sourceId,id(10));
    assert.equal(state.books[0].entries[0].unavailable,undefined);
    assert.deepEqual(f.disk.get('reader-books-v1'),raw);
  }
  f.disk.delete('reader-books-v1');
  await assert.rejects(f.shelf.setOnShelf({...entry,operationId:undefined},true));
  await assert.rejects(f.shelf.setOnShelf({...entry,workspaceId:''},true));
  assert.deepEqual(f.writes,['reader-books-v1']);
});

test('只在仍有书待核对时显示书架的加载更多，最近阅读独立翻页',async()=>{
  const f=setup(),data=snapshot(...Array.from({length:64},(_,i)=>row(i+1,1000+i)));
  for(let i=0;i<19;i++){
    f.bind(i+1,1000+i,2000+i);
    await f.shelf.setOnShelf(reading(i+1,1000+i,2000+i),true);
  }
  const session=f.shelf.start(data,false),first=await session.next(live);
  assert.equal(first.moreBooks,true);
  assert.equal(first.books.filter(b=>b.onShelf).length,18);
  const next=await session.next(live);
  assert.equal(next.books.filter(b=>b.onShelf).length,19);
  assert.equal(next.moreBooks,false);
  assert.equal(next.more,true);
  assert.equal((await f.shelf.start(data,true).next(live)).moreBooks,false);
  f.disk.set('reader-books-v1',{schemaVersion:9,items:[]});
  assert.equal((await f.shelf.start(data,false).next(live)).moreBooks,false);
});

test('跨页加载 13 本旧独立书，保持 12 本每批，不让它们出现在最近阅读里',async()=>{
  const f=setup(),batches:number[]=[];
  const shelf=new ReadingShelf({loadData:k=>f.disk.get(k),saveData:()=>assert.fail()},async w=>defaultWorkspaceUi(w),
    async ids=>{
      batches.push(ids.length);
      return Object.fromEntries(ids.map(w=>[w,{id:w,[A.schema]:'1',[A.workspace]:w,[A.role]:'reader-workspace',
        [A.source]:id(Number(w.slice(-7))+100),title:'文章 '+w}]));
    });
  for(let i=1;i<=13;i++)await f.shelf.setOnShelf({sourceId:id(i+100),workspaceId:id(i),title:'文章 '+i},true);
  const session=shelf.start(null,false),first=await session.next(live);
  assert.equal(first.moreBooks,true);
  assert.equal(first.books.length,12);
  const next=await session.next(live);
  assert.equal(next.moreBooks,false);
  assert.equal(next.books.length,13);
  assert.ok(next.books.every(b=>b.onShelf&&b.shelfOnly&&!b.entries[0].unavailable));
  assert.deepEqual(batches,[12,1]);
});
