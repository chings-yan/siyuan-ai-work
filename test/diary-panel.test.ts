import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test,{type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {todayKey} from '../src/todos/date.ts';
import {DiaryNative} from '../src/work/diary-native.ts';
import {mountDiaryPanel} from '../src/work/diary-panel.ts';
import {DiaryTags} from '../src/work/diary-tags.ts';

const id=(n:number)=>'20261231000000-'+String(n).padStart(7,'0');
const doc=id(1),ref={id:doc,book:id(2),day:todayKey()};
const tick=()=>new Promise<void>(done=>setImmediate(done));

async function mount(t:TestContext){
  const dom=new JSDOM('<main data-diary-links></main>'),host=dom.window.document.querySelector('main')!;
  const db=new DatabaseSync(':memory:');
  db.exec(`create table blocks(id text primary key,root_id text,type text,content text);
    create virtual table blocks_fts using fts5(root_id unindexed,tag);
    create table spans(root_id text,block_id text,type text,content text);`);
  const series=(base:number)=>Array.from({length:27},(_,i)=>id(base+i+1));
  const groups={backlinks:series(100),mentions:series(200),similar:series(300)};
  const title=(n:number)=>n===27?'尾页 <img> Example':'文档 '+n;
  const refs=(items:string[])=>{
    const rows=items.map((id,i)=>({id,name:title(i+1)}));
    return [{id:doc,name:'自身'},...rows.slice(0,8),...rows];
  };
  for(const [i,root] of groups.similar.entries()){
    db.prepare("insert into blocks values (?,?,'d',?)").run(root,root,title(i+1));
    db.prepare('insert into blocks_fts values (?,?)').run(root,'#主题#');
    db.prepare('insert into blocks_fts values (?,?)').run(root,i%2===0?'#专题#':'#主题#');
  }
  const calls:string[]=[],opened:string[]=[],events={generated:0,writes:0,failTags:false,failRefs:false,failOpen:false,
    failDoc:false,failInline:false,docTags:'主题,专题'};
  const native=new DiaryNative(async(path,body,signal)=>{
    signal.throwIfAborted();
    calls.push(String(body.stmt??path));
    if(path==='/api/query/sql'){
      if(events.failTags&&String(body.stmt).includes('blocks_fts'))throw Error('private details');
      if(events.failInline&&String(body.stmt).includes('from spans'))throw Error('private details');
      return db.prepare(String(body.stmt)).all();
    }
    if(path==='/api/ref/getBacklink2'){
      if(events.failRefs)throw Error('offline');
      return {backlinks:refs(groups.backlinks),backmentions:refs(groups.mentions)};
    }
    if(path==='/api/attr/getBlockAttrs'){
      if(events.failDoc)throw Error('private details');
      return {id:doc,type:'doc',tags:events.docTags};
    }
    throw Error(path);
  },host.ownerDocument);
  const service=new DiaryTags({
    storage:{loadData:()=>undefined,saveData:()=>{events.writes++;}},
    native,verify:async()=>false,generate:async()=>{events.generated++;return [];},report:()=>{}
  });
  const panel=mountDiaryPanel(host,{service,settings:()=>assert.fail('不应打开模型设置'),open:async id=>{
    if(events.failOpen)throw Error('unavailable');
    opened.push(id);
  }},ref,async()=>true,()=>{});
  t.after(()=>{
    if(host.childElementCount)panel.dispose(true);
    service.dispose();dom.window.close();db.close();
    assert.equal(events.writes,0);assert.equal(events.generated,0);
    assert.ok(!calls.some(call=>/\/api\/block|setBlockAttrs|markdown|history/i.test(call)));
  });
  const button=(name:string)=>host.querySelector<HTMLButtonElement>('['+name+']')!;
  const ids=()=>[...host.querySelectorAll<HTMLElement>('[data-tag-list] [data-jump]')].map(row=>row.dataset.jump);
  const click=async(name:string)=>{button(name).click();await tick();};
  const input=host.querySelector<HTMLInputElement>('[data-tag-search]')!;
  const search=async(term:string,enter=true)=>{
    input.value=term;input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    if(enter)input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
    await tick();
  };
  await tick();
  return {groups,service,native,events,opened,host,calls,panel,button,ids,click,input,search,db};
}

test('无模型时三类关联各显示 6 条预览，按需查看 27 篇、翻页、按标题搜索并跳到精确原文',async t=>{
  const {groups,host,calls,opened,button,ids,click,input,search}=await mount(t);
  assert.equal(button('data-tag-run').textContent,'选择提炼模型');
  for(const [group,expected] of Object.entries(groups)){
    await click('data-tag-tab='+group);
    assert.equal(button('data-tag-tab='+group).getAttribute('aria-pressed'),'true');
    assert.deepEqual(ids(),expected.slice(0,6));
    assert.equal(button('data-tag-more').textContent,'查看全部');
    if(group!=='similar')assert.equal(calls.filter(q=>q.includes('blocks_fts')).length,0);
    else assert.match(button('data-tag-help').textContent!,/不创建引用/);
    await click('data-tag-more');
    assert.equal(host.ownerDocument.activeElement,input);
    assert.equal(button('data-tag-prev').disabled,true);
    assert.deepEqual(ids(),expected.slice(0,12));
    const seen=ids();
    await click('data-tag-next');seen.push(...ids());
    await click('data-tag-next');seen.push(...ids());
    assert.deepEqual(seen,expected);
    assert.equal(button('data-tag-next').disabled,true);
    await click('data-tag-prev');assert.deepEqual(ids(),expected.slice(12,24));
    await search('eXaMpLe');
    assert.deepEqual(ids(),expected.slice(-1));
    assert.equal(button('data-tag-prev').disabled,true);
    assert.equal(host.querySelector('img'),null);
    await click('data-jump');assert.equal(opened.at(-1),expected.at(-1));
    await search('不存在');assert.match(button('data-tag-list').textContent!,/没有匹配/);
    await search('');assert.deepEqual(ids(),expected.slice(0,12));
    await click('data-tag-more');assert.deepEqual(ids(),expected.slice(0,6));
  }
  assert.equal(calls.filter(q=>q==='/api/ref/getBacklink2').length,1);
});

test('单标签分页仅定位本篇一次，同标签翻页失败可原地重试，原文跳转失败有提示',async t=>{
  const {groups,events,service,opened,button,ids,click}=await mount(t);
  const located:string[]=[],idForParagraph=id(99);
  service.anchors=async(root,tag)=>{assert.equal(root,doc);located.push(tag);return [idForParagraph];};
  await click('data-native-tag=专题');
  const expected=groups.similar.filter((_,i)=>i%2===0);
  assert.deepEqual(ids(),expected.slice(0,6));
  await click('data-jump="'+idForParagraph+'"');assert.deepEqual(opened,[idForParagraph]);
  await click('data-tag-more');
  events.failTags=true;await click('data-tag-next');
  assert.match(button('data-tag-list').textContent!,/暂时无法读取同标签/);
  assert.doesNotMatch(button('data-tag-list').textContent!,/private/);
  events.failTags=false;await click('data-tag-retry');
  assert.deepEqual(ids(),expected.slice(12));
  assert.deepEqual(located,['专题']);
  events.failOpen=true;await click('data-jump="'+expected[12]+'"');
  assert.match(button('data-tag-progress').textContent!,/无法打开原文/);
  events.failRefs=true;await click('data-tag-refresh');
  await click('data-tag-tab=mentions');
  assert.match(button('data-tag-list').textContent!,/暂时无法读取提及/);
  events.failRefs=false;await click('data-tag-retry');
  assert.deepEqual(ids(),groups.mentions.slice(0,6));
});

test('搜索、切换类型、刷新和释放会取消迟到的同标签查询与段落定位',async t=>{
  const {groups,service,native,host,panel,input,ids,click,search}=await mount(t);
  let release!:()=>void;
  const pending=new Promise<void>(done=>{release=done;});
  const signals:AbortSignal[]=[];
  const forTag=native.forTag.bind(native);
  native.forTag=async(doc,names,signal,page)=>{
    if(typeof names!=='string'&&page?.search!=='旧查询')return forTag(doc,names,signal,page);
    signals.push(signal);await pending;
    return [{id:id(88),title:'迟到的查询'}];
  };
  service.anchors=async(_id,_tag,signal)=>{signals.push(signal!);await pending;return [id(89)];};
  await click('data-tag-tab=similar');await click('data-tag-more');
  await search('旧查询');await search('尾页');
  assert.deepEqual(ids(),groups.similar.slice(-1));
  await click('data-native-tag=主题');await click('data-tag-refresh');
  await click('data-tag-tab=mentions');
  assert.equal(signals.length,5);assert.ok(signals.every(s=>s.aborted));
  release();await tick();
  assert.deepEqual(ids(),groups.mentions.slice(0,6));
  assert.doesNotMatch(host.textContent!,/迟到的查询|本篇定位/);
  await click('data-tag-tab=similar');await click('data-tag-more');
  await search('旧查询',false);
  panel.dispose(true);
  assert.equal(input.oninput,null);assert.equal(input.onkeydown,null);assert.equal(host.onclick,null);
  input.dispatchEvent(new host.ownerDocument.defaultView!.Event('compositionend'));
  await new Promise(done=>setTimeout(done,220));
  assert.equal(signals.length,5);
  assert.equal(host.childElementCount,0);
});

test('刷新后忽略旧索引，关闭时中断尚未完成的分页，不能再更新宿主',async t=>{
  const {groups,native,host,panel,ids,click}=await mount(t);
  let release!:()=>void;
  const pending=new Promise<void>(done=>{release=done;});
  const related=native.related.bind(native);
  let stale:AbortSignal|undefined,loading:AbortSignal|undefined;
  native.related=async(_id,signal)=>{
    stale=signal;await pending;
    return {backlinks:[{id:id(4),title:'已过期'}]};
  };
  await click('data-tag-refresh');
  native.related=related;
  await click('data-tag-refresh');
  assert.ok(stale?.aborted);
  assert.deepEqual(ids(),groups.backlinks.slice(0,6));
  await click('data-tag-tab=similar');await click('data-tag-more');
  native.forTag=async(_id,_names,signal)=>{
    loading=signal;await pending;
    return [{id:id(7),title:'已释放'}];
  };
  await click('data-tag-next');
  panel.dispose(true);
  assert.ok(loading?.aborted);
  host.textContent='另一个页面';
  release();await tick();
  assert.equal(host.textContent,'另一个页面');
});

test('慢刷新保留第二页提及、搜索选区、列表位置，刷新期间输入优先，迟到结果不抢焦点',async t=>{
  const {native,groups,host,input,ids,click,search,button}=await mount(t);
  await click('data-tag-tab=mentions');await click('data-tag-more');await search('文档');await click('data-tag-next');
  const list=button('data-tag-list'),expected=groups.mentions.slice(12,24);
  list.scrollTop=82;input.focus();input.setSelectionRange(1,2);
  const refresh=native.related.bind(native);
  let done!:()=>void;
  const hold=new Promise<void>(resolve=>done=resolve);
  native.related=async(...args)=>{await hold;return refresh(...args);};
  await click('data-tag-refresh');
  assert.equal(list.getAttribute('aria-busy'),'true');
  assert.deepEqual(ids(),expected);assert.equal(list.scrollTop,82);
  assert.equal(input.disabled,false);assert.equal(host.ownerDocument.activeElement,input);
  done();await tick();
  assert.deepEqual(ids(),expected);assert.equal(list.scrollTop,82);
  assert.equal(input.value,'文档');assert.equal(button('data-tag-page').textContent,'第 2 页');
  assert.equal(input.selectionStart,1);assert.equal(input.selectionEnd,2);
  assert.equal(button('data-tag-tab=mentions').getAttribute('aria-pressed'),'true');
  native.related=async(...args)=>{await new Promise<void>(resolve=>done=resolve);return refresh(...args);};
  await click('data-tag-refresh');await search('尾页');
  button('data-tag-fold').focus();done();await tick();
  assert.deepEqual(ids(),groups.mentions.slice(-1));
  assert.equal(host.ownerDocument.activeElement,button('data-tag-fold'));
  assert.equal(button('data-tag-page').textContent,'第 1 页');
});

test('后台提炼结束只刷新关联，不丢同标签、展开页、段落、原文焦点与滚动位置',async t=>{
  const {service,host,groups,button,click,input,search,ids}=await mount(t);
  service.anchors=async()=>[id(72),id(73)];
  await click('data-native-tag=主题');await click('data-tag-more');await search('文档');await click('data-tag-next');
  const list=button('data-tag-list'),anchors=button('data-tag-anchors'),doc=host.ownerDocument;
  list.scrollTop=45;anchors.scrollTop=12;
  const finished=async()=>{
    for(const busy of [ref.id,undefined]){
      Object.defineProperty(service,'busy',{value:busy,configurable:true});service['notify']();
    }
    await tick();
  };
  for(const select of ['data-jump="'+groups.similar[17]+'"','data-native-tag=主题','data-jump="'+id(73)+'"']){
    button(select).focus();await finished();
    assert.equal(doc.activeElement,button(select));
    assert.equal(list.scrollTop,45);assert.equal(anchors.scrollTop,12);
    assert.equal(button('data-native-tag=主题').getAttribute('aria-pressed'),'true');
    assert.equal(button('data-tag-more').getAttribute('aria-expanded'),'true');
    assert.equal(input.value,'文档');assert.deepEqual(ids(),groups.similar.slice(12,24));
  }
  await click('data-tag-fold');await finished();
  assert.equal(button('data-tag-detail').hidden,true);
  await click('data-tag-fold');assert.deepEqual(ids(),groups.similar.slice(12,24));
});

test('刷新时原文移除定位邻项，反链尾页消失回退最近有结果的一页，读失败保留原页重试',async t=>{
  const {events,groups,host,button,ids,click}=await mount(t);
  await click('data-tag-more');await click('data-tag-next');await click('data-tag-next');
  button('data-jump="'+groups.backlinks[25]+'"').focus();groups.backlinks.splice(25,1);
  await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.backlinks.slice(24));
  assert.equal(host.ownerDocument.activeElement,button('data-jump="'+groups.backlinks[25]+'"'));
  groups.backlinks.splice(24);await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.backlinks.slice(12));assert.equal(button('data-tag-page').textContent,'第 2 页');
  assert.equal(button('data-tag-next').disabled,true);
  events.failRefs=true;await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.backlinks.slice(12));assert.ok(button('data-tag-retry'));
  events.failRefs=false;await click('data-tag-retry');
  assert.deepEqual(ids(),groups.backlinks.slice(12));assert.equal(button('data-tag-retry'),null);
});

test('同标签刷新保留旧页直到新结果可用，空尾页回退，读取失败不丢筛选',async t=>{
  const {events,native,groups,button,ids,click}=await mount(t);
  await click('data-native-tag=主题');await click('data-tag-more');await click('data-tag-next');await click('data-tag-next');
  const original=native.related.bind(native);
  native.related=async()=>{throw Error('offline');};
  await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.similar.slice(24));
  assert.equal(button('data-native-tag=主题').getAttribute('aria-pressed'),'true');
  native.related=original;
  events.failTags=true;await click('data-tag-retry');
  assert.deepEqual(ids(),groups.similar.slice(24));
  events.failTags=false;
  const load=native.forTag.bind(native);
  let done!:()=>void;
  const hold=new Promise<void>(resolve=>done=resolve);
  native.forTag=async(doc,names,signal,page)=>{
    if(page?.after===groups.similar[23]){await hold;return [];}
    return (await load(doc,names,signal,page)).slice(0,12);
  };
  await click('data-tag-retry');
  assert.deepEqual(ids(),groups.similar.slice(24));
  done();await tick();
  assert.deepEqual(ids(),groups.similar.slice(12,24));
  assert.equal(button('data-tag-page').textContent,'第 2 页');
  assert.equal(button('data-tag-next').disabled,true);
});

for(const source of ['failDoc','failInline'] as const)test('标签来源缺失保留第二页、选择与焦点，重试核对后才移除失效标签 '+source,async t=>{
  const {events,host,button,ids,click,input,search,groups,calls,db}=await mount(t);
  const inline=source==='failDoc'?'专题':'主题';
  events.docTags=source==='failDoc'?'主题':'专题';
  db.prepare("insert into spans values (?,?,'tag',?)").run(doc,id(9),inline);
  await click('data-tag-refresh');await click('data-native-tag=主题');
  await click('data-tag-more');await search('文档');await click('data-tag-next');
  const list=button('data-tag-list'),focus=button('data-jump="'+groups.similar[17]+'"');
  focus.focus();list.scrollTop=49;
  const reads=()=>calls.filter(q=>q.includes('blocks_fts')).length,before=reads();
  events[source]=true;
  await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.similar.slice(12,24));
  assert.equal(host.ownerDocument.activeElement,focus);assert.equal(list.scrollTop,49);
  assert.equal(button('data-tag-tab=similar').getAttribute('aria-pressed'),'true');
  assert.equal(button('data-native-tag=主题').getAttribute('aria-pressed'),'true');
  assert.equal(input.value,'文档');assert.equal(button('data-tag-page').textContent,'第 2 页');
  assert.equal(list.getAttribute('aria-busy'),'false');assert.equal(reads(),before);
  assert.match(host.textContent!,/部分标签.*重试/);assert.doesNotMatch(host.textContent!,/private/);
  events[source]=false;await click('data-tag-retry');
  assert.equal(button('data-tag-retry'),null);assert.equal(reads(),before+1);
  assert.equal(host.ownerDocument.activeElement,focus);
  assert.equal(button('data-native-tag=主题').getAttribute('aria-pressed'),'true');
  assert.deepEqual(ids(),groups.similar.slice(12,24));
  events.docTags='专题';db.exec('delete from spans');
  await click('data-tag-refresh');
  assert.equal(button('data-native-tag=主题'),null);
  assert.equal(button('data-tag-page').textContent,'第 1 页');
  assert.deepEqual(ids(),groups.similar.filter((_,i)=>i%2===0).slice(0,12));
});

test('全标签列表刷新时单个来源失败也保留旧结果，其他关联仍可刷新',async t=>{
  const {events,button,ids,click,groups,db,host}=await mount(t);
  db.prepare("insert into spans values (?,?,'tag','专题')").run(doc,id(9));
  await click('data-tag-tab=similar');await click('data-tag-more');await click('data-tag-next');
  events.failDoc=true;
  await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.similar.slice(12,24));
  groups.backlinks.shift();
  await click('data-tag-tab=backlinks');await click('data-tag-refresh');
  assert.deepEqual(ids(),groups.backlinks.slice(0,6));
  assert.match(host.textContent!,/部分标签.*重试/);
  events.failDoc=false;await click('data-tag-retry');
  assert.equal(button('data-tag-retry'),null);
});

test('反链和标签一起失败时明确说明仍是旧列表，一次重试恢复两组数据',async t=>{
  const {events,button,ids,click,groups,host}=await mount(t);
  const before=ids();
  groups.backlinks.shift();events.failRefs=true;events.failInline=true;
  await click('data-tag-refresh');
  assert.deepEqual(ids(),before);
  assert.match(button('data-tag-notice').textContent!,/反向链接.*保留/);
  assert.match(button('data-tag-notice').textContent!,/部分标签/);
  assert.equal(host.querySelectorAll('[data-tag-retry]').length,1);
  events.failRefs=false;events.failInline=false;await click('data-tag-retry');
  assert.deepEqual(ids(),groups.backlinks.slice(0,6));assert.equal(button('data-tag-retry'),null);
});

test('折叠期间刷新可完成，保留搜索与分页，重新展开显示最近的关联',async t=>{
  const {groups,button,ids,click,input,search}=await mount(t);
  await click('data-tag-more');await search('文档');await click('data-tag-next');await click('data-tag-fold');
  groups.backlinks.splice(14,1);
  await click('data-tag-refresh');
  assert.equal(button('data-tag-fold').getAttribute('aria-expanded'),'false');
  assert.equal(button('data-tag-refresh').textContent,'刷新');
  assert.equal(button('data-tag-list').getAttribute('aria-busy'),'false');
  await click('data-tag-fold');
  assert.equal(input.value,'文档');assert.deepEqual(ids(),groups.backlinks.slice(12,24));
});

test('同标签已翻页很深时结果清空不会线性重查，失败重试保留键盘焦点',async t=>{
  const {native,button,click,host}=await mount(t);
  let calls=0,empty=false;
  native.forTag=async(_doc,_names,_signal,page)=>{
    calls++;
    if(empty)return [];
    const start=page?.after?Number(page.after.slice(-7)):0;
    return Array.from({length:page!.limit},(_,i)=>({id:id(start+i+1),title:'日记'+i}));
  };
  await click('data-tag-tab=similar');await click('data-tag-more');
  for(let i=0;i<31;i++)await click('data-tag-next');
  native.forTag=(()=>{const before=native.forTag;let first=true;return async(...args:Parameters<typeof before>)=>{
    if(first){first=false;throw Error('offline');}
    return before(...args);
  };})();
  await click('data-tag-refresh');button('data-tag-retry').focus();empty=true;calls=0;
  await click('data-tag-retry');
  assert.equal(host.ownerDocument.activeElement,button('data-tag-refresh'));
  assert.equal(button('data-tag-page').textContent,'第 1 页');
  assert.ok(calls<=7);
});
