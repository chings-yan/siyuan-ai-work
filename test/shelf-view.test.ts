import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {JSDOM} from 'jsdom';
import {ShelfView,type ShelfCursor} from '../src/work/shelf-view.ts';
import {ReadingShelf} from '../src/work/shelf.ts';
import {defaultWorkspaceUi} from '../src/reader/ui-state.ts';
import type {ShelfEntry,ShelfBook,ShelfState} from '../src/work/shelf.ts';

const entry=(id:number,fields:Partial<ShelfEntry>={}):ShelfEntry=>({
  sourceId:'source'+id,workspaceId:'reader'+id,workId:'work'+id,title:'书 '+id,workTitle:'项目 '+id,
  kind:'pdf',position:'第 '+id+' 页',at:1000-id,...fields
});
const book=(...entries:ShelfEntry[]):ShelfBook=>({sourceId:entries[0].sourceId,entries,ambiguous:false});
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(t:TestContext,home=false,cursor?:ShelfCursor,setOnShelf?:(e:ShelfEntry,on:boolean)=>Promise<void>,extra:Partial<ConstructorParameters<typeof ShelfView>[2]>={}){
  const dom=new JSDOM('<main><section></section></main>');
  const doc=dom.window.document,host=doc.querySelector('section')!;
  const actions:string[]=[],opened:ShelfEntry[]=[];
  let open=async()=>{};
  const view=new ShelfView(host,home,{
    setOnShelf,all:()=>actions.push('all'),choose:()=>actions.push('choose'),works:()=>actions.push('works'),work:id=>actions.push(id),
    more:()=>actions.push('more'),refresh:()=>actions.push('refresh'),
    open:async e=>{opened.push(e);await open();},...extra
  },cursor);
  host.parentElement!.addEventListener('click',()=>actions.push('bubbled'));
  const find=(selector:string)=>{const el=host.querySelector<HTMLElement>(selector);assert.ok(el,selector);return el;};
  const click=(selector:string)=>{const button=find(selector);button.focus();button.click();};
  const show=(books:ShelfBook[],state?:Partial<ShelfState>)=>view.update({books,loading:false,more:false,...state});
  const search=(query:string)=>{
    const input=find('[data-shelf-search]') as HTMLInputElement;
    input.focus();input.value=query;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));return input;
  };
  t.after(()=>{view.dispose();dom.window.close();});
  return {host,doc,dom,view,actions,opened,find,click,show,search,onOpen:(fn:()=>Promise<void>)=>{open=fn;}};
}

async function pagedShelf(t:TestContext,wait?:(n:number)=>Promise<void>){
  const id=(n:number)=>'20260701000000-'+String(n).padStart(7,'0');
  const items=Array.from({length:38},(_,i)=>({sourceId:id(100+i),workspaceId:id(i+1),material:'document',title:'文章 '+(i+1)}));
  const disk=new Map<string,unknown>([
    ['reader-shelf-v1',{schemaVersion:1,items:items.map((item,i)=>({...item,at:100-i}))}],
    ['reader-books-v1',{schemaVersion:1,items:items.slice(1)}]
  ]);
  let active=0,peak=0;
  const reads:number[]=[],indexes:string[]=[];
  const shelf=new ReadingShelf({loadData:k=>{indexes.push(k);return disk.get(k);},saveData:()=>assert.fail()},async w=>{
    const n=Number(w.slice(-7)),ui=defaultWorkspaceUi(w);
    reads.push(n);peak=Math.max(peak,++active);
    try{
      await wait?.(n);
      if(n===20){
        ui.activeResource={kind:'pdf',attachmentDocumentId:id(301)};
        ui.pdfPosition={attachmentDocumentId:id(301),page:28};
      }else ui.sourcePosition={blockId:id(300),scrollTop:100,offset:0};
      return ui;
    }finally{active--;}
  },async()=>assert.fail());
  const session=shelf.start(null,false);
  const f=fixture(t,false,undefined,async()=>{},{
    search:session.search.bind(session),positions:session.positions?.bind(session)
  });
  const state=await session.next(()=>true);
  f.view.update(state);
  await tick();
  return {...f,state,reads,indexes,id,get peak(){return peak;}};
}

test('我的书架和最近阅读只补查可见位置，翻回不重读，搜索与普通翻页打开同一 PDF',async t=>{
  const f=await pagedShelf(t);
  const shown=()=>f.host.querySelectorAll('[data-shelf-open]');
  const range=(from:number,count:number)=>Array.from({length:count},(_,i)=>from+i);
  assert.deepEqual(f.reads,range(2,18));
  const before=f.indexes.length;
  f.click('[data-shelf-next]');await tick();
  assert.equal(shown().length,18);
  assert.match(f.find('[data-shelf-open]').textContent!,/文章 20.*第 28 页/);
  assert.equal(f.doc.activeElement,f.find('[data-shelf-open]'));
  assert.match(f.find('.sac-shelf-nav').textContent!,/19–36.*共 37/);
  assert.deepEqual(f.reads,range(2,36));
  f.click('[data-shelf-open]');await tick();f.click('[data-shelf-prev]');await tick();
  f.click('[data-shelf-mode=recent]');await tick();
  assert.match(f.find('[data-shelf-open]').textContent!,/文章 1.*已保存位置/);
  f.click('[data-shelf-next]');await tick();
  assert.equal(f.host.querySelectorAll('[data-shelf-open]').length,18);
  assert.ok([...shown()].every(row=>/已保存位置|第 28 页/.test(row.textContent!)));
  assert.deepEqual(f.reads,[...range(2,36),1]);assert.equal(f.indexes.length,before);
  f.click('[data-shelf-next]');await tick();
  assert.deepEqual(f.reads,[...range(2,36),1,38]);assert.equal(f.indexes.length,before);
  f.search('文章 20');await new Promise(resolve=>setTimeout(resolve,220));
  assert.match(f.find('[data-shelf-open]').textContent!,/文章 20.*第 28 页/);
  f.click('[data-shelf-open]');await tick();
  assert.deepEqual(f.opened.map(e=>[e.workspaceId,e.kind,e.position]),[[f.id(20),'pdf','第 28 页'],[f.id(20),'pdf','第 28 页']]);
  assert.ok(f.peak<=3);
});

test('书架快速翻页丢弃旧批次，返回可复用已读位置，释放后不继续读取或覆盖页面',async t=>{
  let release!:()=>void;
  const slow=new Promise<void>(done=>release=done);
  const f=await pagedShelf(t,async n=>{if(n>=20)await slow;});
  f.click('[data-shelf-next]');await tick();
  assert.deepEqual(f.reads.slice(18),[20,21,22]);
  f.click('[data-shelf-next]');await tick();
  assert.ok(f.peak<=3);release();await tick();
  assert.deepEqual(f.reads.slice(18),[20,21,22,38]);
  assert.match(f.find('[data-shelf-open]').textContent!,/文章 38.*已保存位置/);
  assert.equal(f.state.books[19].entries[0].position,undefined);
  f.click('[data-shelf-prev]');await tick();
  assert.match(f.find('[data-shelf-open]').textContent!,/文章 20.*第 28 页/);
  assert.equal(f.reads.length,new Set(f.reads).size);
  f.click('[data-shelf-mode=recent]');f.view.dispose();f.host.textContent='已释放';await tick();
  assert.equal(f.host.textContent,'已释放');assert.ok(!f.reads.includes(1));
});

test('首页只展示前三个来源，标题和位置按文本显示，空态与书架入口独立',t=>{
  const f=fixture(t,true);
  assert.equal(f.find('h2').textContent,'继续阅读');
  assert.equal(f.host.querySelector('[data-shelf-works]'),null);
  f.show([]);f.click('[data-shelf-works]');
  const first=entry(1,{title:'<img src=x> "雨"',position:'第 8 页 <b>'});
  f.show([book(first),book(entry(2,{kind:'epub'})),book(entry(3,{kind:'document'})),book(entry(4))],{more:true});
  assert.equal(f.host.querySelectorAll('[data-shelf-open]').length,3);
  assert.equal(f.host.querySelector('img,b,[data-page-action],[data-shelf-more],[data-shelf-search],[data-shelf-work],[data-shelf-choose]'),null);
  assert.equal(f.find('[data-shelf-open] strong').textContent,first.title);
  assert.match(f.find('[data-shelf-open] small').textContent!,/第 8 页 <b>/);
  f.click('[data-shelf-open] strong');f.click('[data-shelf-all]');
  assert.deepEqual(f.opened,[first]);assert.deepEqual(f.actions,['works','all']);
});

test('最近位置可直接继续，其他位置独立打开，刷新保留选择，Esc 返回展开按钮',async t=>{
  const f=fixture(t);
  const a=entry(1),b=entry(2,{sourceId:a.sourceId}),c=entry(3,{sourceId:a.sourceId});
  f.show([book(a,b,c)]);
  f.click('[data-shelf-open]');await tick();assert.deepEqual(f.opened,[a]);
  f.click('[data-shelf-toggle]');
  const selector='[data-shelf-context=reader2]';
  assert.match(f.find(selector).textContent!,/项目 2.*第 2 页/);
  f.find(selector).focus();f.show([book(entry(8)),book(a,c,b)]);
  assert.equal(f.doc.activeElement,f.find(selector));
  f.find(selector).dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{bubbles:true,key:'Escape'}));
  assert.equal(f.doc.activeElement,f.find('[data-shelf-toggle][aria-expanded=false]'));
  f.click('[data-shelf-toggle]');f.click(selector);
  assert.deepEqual(f.opened,[a,b]);
});

test('无法判断最近位置时，点击标题只展开选择，必须明确选中阅读记录',t=>{
  const f=fixture(t,true);
  const a=entry(1),b=entry(2,{at:a.at,sourceId:a.sourceId});
  f.show([{...book(a,b),ambiguous:true}]);
  f.click('[data-shelf-open]');
  assert.equal(f.opened.length,0);
  assert.equal(f.host.querySelectorAll('[data-shelf-context]').length,2);
  f.click('[data-shelf-context=reader2]');
  assert.deepEqual(f.opened,[b]);
});

test('最近位置并列时，搜索明确限定到一个工作区即可直接继续',t=>{
  const f=fixture(t);
  const a=entry(1),b=entry(2,{at:a.at,sourceId:a.sourceId});
  f.show([{...book(a,b),ambiguous:true}]);
  f.search('项目 2');
  assert.equal(f.host.querySelector('[data-shelf-toggle]'),null);
  assert.match(f.find('[data-shelf-open]').textContent!,/第 2 页 · 项目 2/);
  f.click('[data-shelf-open]');assert.deepEqual(f.opened,[b]);
});

test('书架可回到确切的工作区查看讨论与任务，未关联的记录没有工作区入口',t=>{
  const f=fixture(t);
  const a=entry(1),b=entry(2,{sourceId:a.sourceId});
  f.show([book(a,b),book(entry(3,{workId:undefined}))]);
  assert.match(f.find('[data-shelf-open]').textContent!,/项目 1/);
  assert.equal(f.host.querySelectorAll('[data-shelf-work]').length,1);
  f.click('[data-shelf-choose]');
  f.click('[data-shelf-work=work1]');f.click('[data-shelf-toggle]');f.click('[data-shelf-work=work2]');
  assert.deepEqual(f.actions,['choose','work1','work2']);assert.deepEqual(f.opened,[]);
});

test('同一来源的多条记录也可分页，不重复首选位置',t=>{
  const f=fixture(t);
  const entries=Array.from({length:47},(_,i)=>entry(i,{sourceId:'one'}));
  f.show([book(...entries)]);f.click('[data-shelf-toggle]');
  assert.equal(f.host.querySelector('[data-shelf-context=reader0]'),null);
  assert.ok(f.host.querySelectorAll('[data-shelf-context]').length<entries.length-1);
  while(f.host.querySelector('[data-shelf-next]'))f.click('[data-shelf-next]');
  f.click('[data-shelf-context=reader46]');assert.deepEqual(f.opened,[entries[46]]);
});

test('书架分页限制节点数，本地搜索跨页且按工作区命中准确位置，加载旧记录不重置输入',t=>{
  const f=fixture(t);
  const books=Array.from({length:82},(_,i)=>book(entry(i)));
  const older=entry(99,{sourceId:'source81',workTitle:'旧版 Alpha'});
  books[81].entries.push(older);
  f.show(books,{more:true});
  const count=f.host.querySelectorAll('[data-shelf-book]').length;
  assert.ok(count>1&&count<books.length);
  f.click('[data-shelf-next]');
  assert.equal(f.doc.activeElement,f.find('[data-shelf-open]'));
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,count);
  f.click('[data-shelf-prev]');
  const input=f.search('  ALPHA ');
  input.setSelectionRange(2,4);
  f.show(books,{more:true,loading:true});
  assert.equal(f.doc.activeElement,input);
  assert.deepEqual([input.selectionStart,input.selectionEnd],[2,4]);
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,1);
  f.show(books,{more:true});
  f.click('[data-shelf-more]');assert.deepEqual(f.actions,['more']);
  assert.match(f.find('[data-shelf-book]').textContent!,/旧版 Alpha/);
  f.click('[data-shelf-open]');assert.deepEqual(f.opened,[older]);
});

test('不可用记录可重新核验或返回工作区；打开失败后仅重试该位置，释放时不再回写',async t=>{
  const f=fixture(t);
  const a=entry(1,{unavailable:'资料已移除'}),b=entry(2);
  f.show([book(a),book(b)]);
  assert.match(f.find('[data-shelf-book]').textContent!,/资料已移除/);
  f.click('[data-shelf-retry]');f.click('[data-shelf-work]');
  assert.deepEqual(f.actions,['refresh','work1']);assert.equal(f.opened.length,0);
  f.onOpen(async()=>{throw Error('private');});
  f.click('[data-shelf-open]');f.click('[data-shelf-open]');await tick();
  assert.deepEqual(f.opened,[b]);assert.doesNotMatch(f.host.textContent!,/private/);
  const retry='[data-shelf-book=source2] [data-shelf-retry]';
  assert.equal(f.doc.activeElement,f.find(retry));
  f.onOpen(async()=>{});f.click(retry);
  assert.deepEqual(f.opened,[b,b]);
  f.view.dispose();const markup=f.host.innerHTML;
  await tick();f.show([]);assert.equal(f.host.innerHTML,markup);
});

test('返回书架后保留搜索、页码和展开的来源，用新读取的记录继续',t=>{
  const books=Array.from({length:24},(_,i)=>book(entry(i)));
  books[23].entries.push(entry(99,{sourceId:'source23'}));
  const f=fixture(t);
  f.show(books);f.search('书');f.click('[data-shelf-next]');f.click('[data-shelf-toggle]');
  const cursor=f.view.snapshot();f.view.dispose();
  const fresh=fixture(t,false,cursor);
  fresh.show([],{loading:true});
  const current=entry(99,{sourceId:'source23',position:'第 110 页'});
  books[23].entries[1]=current;fresh.show(books);
  assert.equal((fresh.find('[data-shelf-search]') as HTMLInputElement).value,'书');
  fresh.click('[data-shelf-context=reader99]');assert.deepEqual(fresh.opened,[current]);
});

test('移除工作区后不显示失效入口，重试和重新加载都可清除旧错误',async t=>{
  const f=fixture(t,true);
  f.show([book(entry(1,{unavailable:'找不到原工作区',workMissing:true}))]);
  assert.equal(f.host.querySelector('[data-shelf-work]'),null);
  f.click('[data-shelf-retry]');assert.deepEqual(f.actions,['refresh']);
  f.show([book(entry(1))]);assert.equal(f.doc.activeElement,f.find('[data-shelf-open]'));
  f.onOpen(async()=>{throw Error();});
  f.click('[data-shelf-open]');await tick();f.find('[data-shelf-retry]');
  f.show([book(entry(1))]);assert.equal(f.host.querySelector('[data-shelf-retry]'),null);
});

test('默认只显示加入书架的来源，从最近阅读加入或移出，不打开、不删除阅读记录',async t=>{
  const changes:[string,boolean][]=[];
  const write=async(e:ShelfEntry,on:boolean)=>{changes.push([e.sourceId,on]);};
  const a=book(entry(1)),b=book(entry(2,{kind:'document',title:'周报'}));
  const f=fixture(t,false,undefined,write);
  f.show([a,b]);
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,0);
  assert.match(f.host.textContent!,/最近阅读/);
  f.click('[data-shelf-mode="recent"]');
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,2);
  f.click('[data-shelf-book="source2"] [data-shelf-mark]');
  await tick();
  assert.equal(f.opened.length,0);
  assert.equal(f.doc.activeElement,f.find('[data-shelf-book=source2] [data-shelf-mark=remove]'));
  const cursor=f.view.snapshot();
  assert.equal(cursor.mode,'recent');
  f.click('[data-shelf-mode="books"]');
  assert.match(f.find('[data-shelf-open]').textContent!,/周报/);
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,1);
  assert.match(f.find('[data-shelf-mark]').textContent!,/移出书架/);
  assert.match(f.find('[data-shelf-mark]').title,/保留原文、笔记和阅读进度/);
  f.click('[data-shelf-mark]');await tick();
  assert.match(f.host.textContent!,/原文、笔记和阅读进度已保留/);
  assert.equal(f.host.querySelector('[data-shelf-open]'),null);
  assert.ok(f.host.contains(f.doc.activeElement));
  f.click('[data-shelf-mode="recent"]');
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,2);
  assert.deepEqual(changes,[['source2',true],['source2',false]]);
});

test('按工作区搜索后只加入所选位置，阻止重复保存，失败可重试，切换模式清空搜索',async t=>{
  let reject!:(e:Error)=>void;
  const calls:string[]=[];
  const a=entry(1),other=entry(2,{sourceId:a.sourceId});
  const f=fixture(t,false,{mode:'recent',page:0,query:'项目 2'},async e=>{
    calls.push(e.workspaceId);
    if(calls.length===1)await new Promise<void>((_,r)=>{reject=r;});
  });
  f.show([book(a,other),{...book(entry(3)),onShelf:true,shelfOnly:true}]);
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,1);
  f.click('[data-shelf-mark]');f.click('[data-shelf-mark]');
  assert.deepEqual(calls,['reader2']);
  reject(Error('private'));await tick();
  assert.doesNotMatch(f.host.textContent!,/private/);
  assert.match(f.host.textContent!,/未能|无法/);
  assert.match(f.find('[data-shelf-mark]').textContent!,/加入书架/);
  f.click('[data-shelf-mark]');await tick();
  f.search('');
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,1);
  f.search('项目 2');
  f.click('[data-shelf-mode="books"]');
  assert.equal((f.find('[data-shelf-search]') as HTMLInputElement).value,'');
  assert.equal(f.host.querySelectorAll('[data-shelf-book]').length,2);
  assert.deepEqual(calls,['reader2','reader2']);
});

test('书架读取失败时保留最近阅读，禁用改动并能重试',t=>{
  const f=fixture(t,false,undefined,async()=>assert.fail());
  f.show([book(entry(1))],{shelfUnavailable:true});
  assert.match(f.host.textContent!,/书架.*重试/);
  f.click('[data-shelf-mode="recent"]');
  assert.equal(f.host.querySelector('[data-shelf-mark]:not(:disabled)'),null);
  f.click('[data-shelf-open]');
  assert.equal(f.opened.length,1);
});

test('还没有阅读记录时，可直接从我的书架选择资料，无需先进入空的最近阅读',t=>{
  const f=fixture(t,false,undefined,async()=>assert.fail());
  f.show([]);
  assert.match(f.host.textContent!,/资料标题旁.*加入书架/);
  assert.doesNotMatch(f.host.textContent!,/更多操作/);
  assert.equal(f.host.querySelector('[data-shelf-pick]'),null);
  f.click('[data-shelf-works]');
  assert.deepEqual(f.actions,['works']);
});

test('我的书架只提示加载未读出的书，不把更早的未标记文档列为书籍',t=>{
  const f=fixture(t,false,undefined,async()=>assert.fail());
  f.show([book(entry(1))],{more:true,moreBooks:true});
  assert.equal(f.find('[data-shelf-more]').textContent,'加载更多书籍');
  f.click('[data-shelf-more]');
  assert.deepEqual(f.actions,['more']);
  f.show([book(entry(1)),{...book(entry(2)),onShelf:true}],{more:true,moreBooks:false});
  assert.equal(f.host.querySelector('[data-shelf-more]'),null);
  assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source2');
  f.click('[data-shelf-mode="recent"]');
  assert.equal(f.find('[data-shelf-more]').textContent,'加载更早的记录');
});

test('阅读返回时按实际工作区定位到重排后的页和同名资料，之后翻页不被重置',t=>{
  const f=fixture(t,false,{query:'书',page:1,mode:'recent'});
  const books=[book(entry(1),entry(1,{workspaceId:'second',workId:'other'})),...Array.from({length:21},(_,i)=>book(entry(i+2)))];
  f.view.update({books,loading:false,more:false},{sourceId:'source1',workspaceId:'second'});
  assert.equal(f.view.snapshot().page,0);
  assert.ok(f.find('[data-shelf-context="second"]'));
  f.click('[data-shelf-next]');
  assert.equal(f.view.snapshot().page,1);
});

test('书架首次使用直接添加，已有书后仍只有一个添加入口，可选择项目接着读',t=>{
 const dom=new JSDOM('<main></main>');t.after(()=>dom.window.close());
 const host=dom.window.document.querySelector('main')!;
 let adds=0;
 const view=new ShelfView(host,false,{add:()=>{adds++;},setOnShelf:async()=>{},choose(){},works(){},all(){},refresh(){},more(){},open:async()=>{},work(){}});
 t.after(()=>view.dispose());
 view.update({books:[],loading:false,more:false});
 assert.match(host.textContent!,/同名阅读项目/);
 assert.equal(host.querySelector('[data-shelf-works]'),null);
 const add=()=>{const buttons=host.querySelectorAll<HTMLButtonElement>('[data-shelf-add]');assert.equal(buttons.length,1);buttons[0].click();};
 add();
 view.update({books:[{...book(entry(1),entry(2,{sourceId:'source1'})),onShelf:true}],loading:false,more:false});
 add();assert.equal(adds,2);
 assert.match(host.querySelector('[data-shelf-toggle]')!.textContent!,/2 个项目/);
 assert.match(host.querySelector('[data-shelf-work]')!.textContent!,/项目 1/);
});

test('仅主书显示阅读项目入口，普通同名资料仍指向普通项目',t=>{
 const f=fixture(t);
 const e=entry(1,{workTitle:'书 1'});
 f.show([book({...e,bookProject:true})]);
 assert.match(f.find('[data-shelf-work]').textContent!,/查看阅读项目/);
 f.show([book(e)]);
 assert.doesNotMatch(f.find('[data-shelf-work]').textContent!,/阅读项目/);
});

test('全书架查询防抖、慢响应隔离，按原分页返回，重试不重置筛选',async t=>{
  const queries:string[]=[];
  const initial=Array.from({length:24},(_,i)=>({...book(entry(i)),onShelf:true}));
  const matches=initial.map((_,i)=>({...book(entry(i+201,{documentTitle:'深处原稿'})),onShelf:true}));
  let release!:()=>void;
  const old=new Promise<void>(resolve=>{release=resolve;});
  const wait=()=>new Promise(resolve=>setTimeout(resolve,210));
  let failed=true;
  const f=fixture(t,false,undefined,async()=>{},{
    search:(query,mode,current)=>{
      queries.push(query+'/'+mode);let n=0;
      return {next:async()=>{
        if(query==='先查'){await old;assert.equal(current(),false);}
        if(query==='失败'&&failed){failed=false;throw Error('模拟读取失败');}
        const books=query==='先查'||query==='空'?[]:matches.slice(0,++n*18);
        return {books,more:false,moreBooks:books.length===18,loading:false};
      }};
    }
  });
  f.show(initial);f.click('[data-shelf-next]');f.search('先');f.search('先查');await wait();
  f.search('深处');await wait();release();await tick();
  assert.deepEqual(queries,['先查/books','深处/books']);
  assert.match(f.find('[data-shelf-open]').textContent!,/深处原稿/);
  f.click('[data-shelf-more]');await tick();f.click('[data-shelf-open]');await tick();
  assert.equal(f.opened[0].workspaceId,'reader219');
  f.show(initial);assert.equal(f.view.snapshot().page,1);
  f.click('[data-search-clear]');assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source18');
  f.search('失败');await wait();f.click('[data-shelf-results] [data-shelf-refresh]');await wait();
  assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source201');
  f.search('空');await wait();assert.match(f.host.textContent!,/没有找到/);
  f.search('未发送');f.view.dispose();await wait();assert.ok(!queries.includes('未发送/books'));
});

for(const home of [true,false])test('仅可见项目加载已有复习，不把失败当零，按具体范围和工作区打开 '+(home?'首页':'书架'),async t=>{
  let retry=false;
  const seen:string[]=[],opened:string[]=[];
  const f=fixture(t,home,undefined,undefined,{
    review:async e=>{
      seen.push(e.workspaceId);
      if(e.workspaceId==='reader2'&&!retry)throw Error('暂不可读');
      const binding={workId:e.workId!,sourceId:e.sourceId,workspaceId:e.workspaceId,operationId:e.operationId!,kind:e.kind,studyNotesDocumentId:'n',
        generatedAt:'',total:6,known:3,again:1,answered:4,hasDraft:true,pending:2,status:'in-progress' as const};
      return {reviews:e.workspaceId==='reader3'?[]:[
        {...binding,reviewVersion:4 as const,reviewOperationId:'a'},
        {...binding,reviewVersion:5 as const,reviewOperationId:'b',notesDocumentId:'n',status:'completed' as const,pending:0,answered:6}
      ],unavailable:false};
    },open:async(e,target)=>{opened.push(e.workspaceId+'/'+target?.reviewOperationId);}
  });
  f.show(Array.from({length:30},(_,i)=>book(entry(i+1,{operationId:'op'}))));
  await tick();
  assert.equal(seen.length,home?3:18);
  const first='[data-shelf-book=source1] ',second='[data-shelf-book=source2] ';
  assert.match(f.find(first+'[data-shelf-review]').textContent!,/继续复习.*2/);
  assert.equal(f.host.querySelector('[data-shelf-book=source3] [data-shelf-review]'),null);
  assert.doesNotMatch(f.find(second+'[data-shelf-review-retry]').textContent!,/0/);
  retry=true;f.click(second+'[data-shelf-review-retry]');await tick();
  f.click(second+'[data-shelf-review="1"]');await tick();assert.deepEqual(opened,['reader2/b']);
});

test('从匹配项返回重建搜索页，清空后仍回到原来浏览的分页',async t=>{
  const rows=Array.from({length:50},(_,i)=>book(entry(i+1)));
  const filtered=rows.slice(6);
  let ready=0,loads=0;
  const cursor={query:'文档别名',mode:'recent' as const,page:1,beforeSearch:{page:2}};
  const f=fixture(t,false,cursor,undefined,{
    ready:()=>{ready++;},
    search:()=>({next:async()=>({books:filtered.slice(0,18*++loads),loading:false,more:loads<3})})
  });
  f.view.update({books:rows,more:false,loading:false},{sourceId:'source32',workspaceId:'reader32'});
  await new Promise(r=>setTimeout(r,20));
  assert.equal(ready,1);assert.equal(loads,2);
  assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source25');
  f.click('[data-search-clear]');
  assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source37');
  assert.equal(f.view.snapshot().mode,'recent');
});

test('同名同项目的不同来源使用阅读位置标识区分，并打开所选记录',async t=>{
  const f=fixture(t);
  const a=entry(1,{title:'同名读本',workTitle:'研读',workspaceId:'20260417090000-origin1'});
  const b=entry(2,{title:a.title,workTitle:a.workTitle,workspaceId:'20260417090000-origin2'});
  f.show([book(a),book(b)]);
  assert.match(f.find('[data-shelf-open=source1]').textContent!,/阅读位置 origin1/);
  assert.match(f.find('[data-shelf-open=source2]').textContent!,/阅读位置 origin2/);
  f.click('[data-shelf-open=source2]');await tick();
  assert.deepEqual(f.opened,[b]);
  f.show([book(a)]);
  assert.doesNotMatch(f.find('[data-shelf-open=source1]').textContent!,/origin1/);
});

test('书架和最近阅读分开统计，未读完或读取失败时不冒充总数',t=>{
  const f=fixture(t,false,undefined,async()=>{});
  const rows=Array.from({length:18},(_,i)=>({...book(entry(i)),onShelf:true}));
  const nav=()=>f.find('.sac-shelf-nav').textContent!;
  f.show(rows,{more:true,moreBooks:true});
  assert.match(nav(),/已加载 18.*还有更多/);
  assert.doesNotMatch(nav(),/\/ 18|共 18/);
  f.view.loading();assert.match(f.host.textContent!,/正在加载/);
  f.show(rows,{warning:'读取部分失败'});
  assert.match(nav(),/已加载 18/);assert.doesNotMatch(nav(),/共 |还有更多/);
  f.show(rows,{more:true,moreBooks:false});
  assert.match(nav(),/共 18/);
  f.click('[data-shelf-mode=recent]');assert.match(nav(),/还有更多/);
  f.show([...rows,book(entry(19))]);f.click('[data-shelf-next]');
  assert.match(nav(),/19–19.*共 19/);
});

test('翻页失败和再次刷新失败后，重试仍在搜索目标页，清空返回原页',async t=>{
  const rows=Array.from({length:40},(_,i)=>book(entry(i)));
  let failed=false;
  const f=fixture(t,false,{page:1,query:'物理',mode:'recent',beforeSearch:{page:1}},undefined,{
    search:()=>{let n=0;return {next:async()=>{
      if(failed)throw Error('offline');
      return {books:rows.slice(0,18*++n),more:n<3,loading:false};
    }};}
  });
  f.show(rows);const wait=()=>new Promise(resolve=>setTimeout(resolve,25));
  await wait();assert.equal(f.view.snapshot().page,1);
  failed=true;f.click('[data-shelf-more]');await wait();
  assert.match(f.host.textContent!,/重试/);assert.equal(f.view.snapshot().page,1);
  f.click('[data-shelf-results] [data-shelf-refresh]');await wait();
  assert.equal(f.view.snapshot().page,1);assert.doesNotMatch(f.host.textContent!,/没有找到/);
  failed=false;f.click('[data-shelf-results] [data-shelf-refresh]');await wait();
  assert.equal(f.view.snapshot().page,2);assert.equal(f.view.snapshot().query,'物理');
  assert.match(f.find('.sac-shelf-nav').textContent!,/37–40.*共 40/);
  f.click('[data-search-clear]');assert.equal(f.view.snapshot().page,1);
});

for(const home of [false,true])test('单个复习范围直接可见，慢读、重试和过期结果安全 '+home,async t=>{
  let resolve!:()=>void,reads=0;
  const slow=new Promise<void>(r=>{resolve=r;});
  const f=fixture(t,home,undefined,undefined,{review:async e=>{
    const n=++reads;
    if(n===1)await slow;
    if(n===2)throw Error('offline');
    const record={workId:e.workId!,sourceId:e.sourceId,workspaceId:e.workspaceId,operationId:e.operationId!,kind:e.kind,studyNotesDocumentId:'n',
      generatedAt:'',total:5,known:2,again:0,answered:2,hasDraft:true,pending:n===1?5:3,status:'in-progress' as const,
      reviewVersion:5 as const,reviewOperationId:'b',notesDocumentId:'n'};
    return {reviews:[record],unavailable:false};
  }});
  const rows=[book(entry(1,{operationId:'op'}))];
  f.show(rows);assert.match(f.find('[data-shelf-reviews]').textContent!,/读取复习/);
  f.show(rows);await tick();f.click('[data-shelf-review-retry]');
  assert.match(f.find('[data-shelf-reviews]').textContent!,/读取复习/);
  await tick();resolve();await tick();
  const btn=f.find('[data-shelf-review]');
  assert.match(btn.textContent!,/原文＋笔记.*待复习 3 张/);
  assert.equal(f.doc.activeElement,btn);
});

test('恢复后页时仅部分记录可用，不出现反向页码，也不把已读取数量当成总数',t=>{
  const f=fixture(t,false,{query:'',page:2,mode:'recent'});
  f.show(Array.from({length:20},(_,i)=>book(entry(i))),{warning:'部分读取失败'});
  assert.equal(f.view.snapshot().page,2);
  assert.doesNotMatch(f.host.textContent!,/37–20|共 20|没有找到/);
  assert.match(f.host.textContent!,/已加载 20/);
  f.show(Array.from({length:37},(_,i)=>book(entry(i))));
  assert.equal(f.find('[data-shelf-open]').dataset.shelfOpen,'source36');
});
