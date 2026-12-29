import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {todayKey} from '../src/todos/date.ts';
import {chooseDailyNotebook,DailyNotes,markDailyNotes} from '../src/work/daily-notes.ts';
import {SettingsDialog} from '../src/work/settings-dialog.ts';

const book='20280229080000-0000001',second='20280229080000-0000002',id='20280229080000-0000003';
const books=[{id:book,name:'个人 <script>'},{id:second,name:'项目笔记'}];
const tick=()=>new Promise<void>(r=>setImmediate(r));
const note=(day:string,box=book)=>({name:'custom-dailynote-'+day.replaceAll('-',''),block_id:id,box});
const fixture=(opts:Partial<ConstructorParameters<typeof DailyNotes>[0]>={})=>{
  const calls:string[]=[],opened:string[]=[],reported:string[]=[],writes:string[]=[];
  let data:unknown,rows:unknown=[];
  const daily=new DailyNotes({
    storage:{loadData:()=>data,saveData:(key,v)=>{writes.push(key);data=v;}},
    appId:()=> 'client',notebooks:async()=>books,nativeNotebook:()=>book,choose:async()=>second,
    api:async(path,body)=>{
      calls.push(path);
      if(path==='/api/query/sql')return rows;
      assert.deepEqual(body,{notebook:book,app:'client'});return {id};
    },
    open:async id=>{opened.push(id);},report:m=>reported.push(m),changed:()=>{},...opts
  });
  return {daily,calls,opened,writes,reported,rows:(list:unknown)=>{rows=list;}};
};
test('today uses the native SiYuan journal once for rapid repeated clicks and reuses moved or renamed notes',async()=>{
  const f=fixture();
  await Promise.all([f.daily.today(),f.daily.today(),f.daily.today()]);
  assert.deepEqual(f.calls,['/api/query/sql','/api/filetree/createDailyNote']);
  assert.deepEqual(f.opened,[id]);assert.deepEqual(f.writes,[]);
  f.rows([note(todayKey())]);
  await f.daily.today();
  assert.equal(f.calls.at(-1),'/api/query/sql');assert.deepEqual(f.opened,[id,id]);
});
test('a selected notebook is saved separately from projects and tasks, changes from other windows are protected',async()=>{
  const f=fixture({nativeNotebook:()=>''});
  f.rows([note(todayKey(),second)]);
  assert.ok(await f.daily.today());
  assert.equal(await f.daily.notebook(),second);
  assert.deepEqual(f.writes,['daily-notebook-v1']);
  await assert.rejects(()=>f.daily.setNotebook(book,''),/已变化/);
  await f.daily.setNotebook(book,second);assert.equal(await f.daily.notebook(),book);
  const canceled=fixture({nativeNotebook:()=>'',choose:async()=>undefined});
  assert.equal(await canceled.daily.today(),false);assert.deepEqual(canceled.calls,[]);assert.deepEqual(canceled.writes,[]);
});
test('ambiguous, invalid, closed and unreadable notebooks do not create duplicate documents or fall back to another book',async()=>{
  for(const list of [null,[note(todayKey(),second)],[{...note(todayKey()),block_id:'invalid'}],
    [note(todayKey()),{...note(todayKey()),block_id:second}]]){
    const f=fixture();f.rows(list);
    assert.equal(await f.daily.today(),false);assert.deepEqual(f.calls,['/api/query/sql']);assert.deepEqual(f.opened,[]);
  }
  const closed=fixture({notebooks:async()=>[books[1]]});
  await closed.daily.setNotebook(book,'');await closed.daily.today();
  assert.deepEqual(closed.calls,[]);assert.match(closed.reported[0],/全局设置/);
});
test('calendar links only read visible dates and never pass non-today dates to the creation endpoint',async()=>{
  const day='2028-02-29';
  let calls=0;
  const f=fixture({api:async(path,body)=>{
    assert.equal(path,'/api/query/sql');calls++;
    const stmt=String(body.stmt);
    assert.match(stmt,/name in .*custom-dailynote-20280229/);
    assert.doesNotMatch(stmt,/select \*|content|markdown/i);
    return [note(day)];
  }});
  const dates=f.daily.dates('2028-02-01',day);
  assert.equal(f.daily.dates('2028-02-01',day),dates);
  assert.deepEqual(await dates,new Set([day]));assert.equal(calls,1);
  assert.equal(f.daily.dates('2028-02-01',day),dates,'repaint should reuse the visible dates');
  await f.daily.setNotebook(second,'');
  assert.equal((await f.daily.dates('2028-02-01',day)).size,0,'never show previous notebook results');
  await f.daily.setNotebook(book,second);
  assert.equal((await f.daily.dates('2028-01-01',day)).size,0);
  assert.equal(await f.daily.openExisting(day,()=>true),true);
  assert.equal(await f.daily.openExisting('2028-02-30',()=>true),false);
  assert.equal(calls,3);assert.deepEqual(f.opened,[id]);
  const missing=fixture();
  assert.equal(await missing.daily.openExisting(day,()=>true),false);
  assert.deepEqual(missing.calls,['/api/query/sql']);assert.match(missing.reported[0],/已移动/);
});
test('stale calendar views and disposed windows drop asynchronous results',async()=>{
  const dom=new JSDOM('<main><button data-jump="2028-02-29"></button></main>');
  const root=dom.window.document.querySelector('main')!;
  const f=fixture();
  f.rows([note('2028-02-29')]);
  await markDailyNotes(root,f.daily,'2028-02-29','2028-02-29',()=>false);
  assert.equal(root.querySelector('[data-daily-note]'),null);
  const opening=f.daily.today();
  f.daily.dispose();await opening;
  assert.deepEqual(f.opened,[]);assert.deepEqual(f.calls,['/api/query/sql']);
  dom.window.close();
});
test('first use requires an explicit choice and closing the plugin releases the chooser',async()=>{
  const dom=new JSDOM('<button>今日笔记</button>');
  const doc=dom.window.document;
  const stop=new AbortController();
  const choose=()=>chooseDailyNotebook(doc,'test',books,stop.signal);
  const first=choose();
  const field=doc.querySelector('select')!;
  assert.equal(field.value,'');assert.equal(doc.querySelector('script'),null);
  field.value=second;field.dispatchEvent(new dom.window.Event('change'));
  doc.querySelector<HTMLButtonElement>('[data-open]')!.click();
  assert.equal(await first,second);assert.equal(doc.querySelector('[role=dialog]'),null);
  const next=choose();stop.abort();assert.equal(await next,undefined);
  assert.equal(doc.querySelector('[role=dialog]'),null);dom.window.close();
});
test('global settings keep journal and task destinations separate and only create the inbox explicitly',async()=>{
  const dom=new JSDOM('<button>设置</button>'),doc=dom.window.document;
  const changes:string[]=[];
  const dialog=new SettingsDialog(doc,{bridgeUrl:()=> 'http://127.0.0.1:8782',bridgeStatus:()=>'',save:async()=>{},
    listNotebooks:async()=>books,saveDefaultNotebook:async()=>{changes.push('project');},
    dailyNotebookId:async()=>'',saveDailyNotebook:async id=>{changes.push('daily '+id);},
    inboxNotebook:async()=>({created:false}),createInbox:async id=>{changes.push('inbox '+id);return id;}
  });
  dialog.open(doc.body);await tick();
  const choose=(name:string,id:string)=>{
    const select=doc.querySelector<HTMLSelectElement>('[data-setting='+name+']')!;
    select.value=id;select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));
  };
  const click=async(name:string)=>{doc.querySelector<HTMLButtonElement>('[data-settings-action='+name+']')!.click();await tick();};
  choose('dailyNotebook',book);choose('taskNotebook',second);
  await click('save-daily');assert.deepEqual(changes,['daily '+book]);
  await click('create-inbox');assert.deepEqual(changes,['daily '+book,'inbox '+second]);
  assert.equal(doc.querySelector<HTMLSelectElement>('[data-setting=taskNotebook]')!.disabled,true);
  assert.equal(doc.querySelector('script'),null);
  dialog.dispose();dom.window.close();
});

test('浏览空白日记仅查询，写作时重新核对笔记本与已有日记',async()=>{
  const f=fixture(),day=todayKey();
  assert.deepEqual(await f.daily.resolve(day,'read',()=>true),{book});
  f.rows([note(day)]);
  assert.deepEqual(await f.daily.resolve(day,'create',()=>true,book),{book,id});
  assert.deepEqual(f.calls,['/api/query/sql','/api/query/sql']);
  await f.daily.setNotebook(second,'');
  await assert.rejects(()=>f.daily.resolve(day,'create',()=>true,book),/已更改/);
  assert.equal(await f.daily.resolve(day,'create',()=>false,second),undefined);
  assert.equal(f.calls.length,2);
});
