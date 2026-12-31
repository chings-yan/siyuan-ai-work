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
  const calls:string[]=[],opened:string[]=[],events={generated:0,writes:0,failTags:false,failRefs:false,failOpen:false};
  const native=new DiaryNative(async(path,body,signal)=>{
    signal.throwIfAborted();
    calls.push(String(body.stmt??path));
    if(path==='/api/query/sql'){
      if(events.failTags&&String(body.stmt).includes('blocks_fts'))throw Error('private details');
      return db.prepare(String(body.stmt)).all();
    }
    if(path==='/api/ref/getBacklink2'){
      if(events.failRefs)throw Error('offline');
      return {backlinks:refs(groups.backlinks),backmentions:refs(groups.mentions)};
    }
    if(path==='/api/attr/getBlockAttrs')return {id:doc,type:'doc',tags:'主题,专题'};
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
  return {groups,service,native,events,opened,host,calls,panel,button,ids,click,input,search};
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
