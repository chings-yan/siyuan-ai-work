import {answerNext} from './helpers/decision.ts';
import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate, setTimeout} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {drainLocal, journalId} from '../src/work/local-journal.ts';
import {RoomMemory,forgetRoom} from '../src/work/room-memory.ts';
import {botRoomRefKey} from '../src/work/hermes-bot-rooms.ts';
import {mountHermesBotRooms, type HermesBotRoomPort} from '../src/work/hermes-bot-room-panel.ts';
import {bookRoomScope, ReadingDesk} from '../src/reader/reading-desk.ts';
import {day, dueToday, matchReading, nextReview, personalPrompt, ReadingMemory, recordId, sample, type ReadingSeed} from '../src/reader/reading-memory.ts';

const work='20261213093000-abcdefg', other='20261213093001-abcdefg';
const book='20261214093000-abcdefg', book2='20261214093001-abcdefg';
const place={book,title:'研究方法',chapter:'20261214093333-abcdefg',section:'证据'};
const seed:ReadingSeed={...place,kind:'群聊',topic:'因果关系',question:'如何检验？',quote:'他人的看法',thought:'比较干预前后'};
function storage() {
  const data=new Map<string,unknown>();
  return {data,reads:0,writes:0,loadData(key:string){this.reads++;return structuredClone(data.get(key));},
    saveData(key:string,value:unknown){this.writes++;data.set(key,structuredClone(value));}};
}
test('draft scope includes work, source and stable room identity, position flushes with draft',async()=>{
  const s=storage();
  const memo=(w=work,b=book,k='a')=>new RoomMemory({storage:s,...bookRoomScope(w,b)},k,e=>assert.fail(String(e)));
  const first=memo();await first.read();
  for (let i=0;i<120;i++)first.edit({turn:'q',offset:i,draft:'草稿'+i});
  assert.equal(s.writes,0);
  await first.flush();assert.equal(s.writes,1);
  const next=memo(),value=await next.read();
  assert.equal(value.offset,119);assert.equal(value.draft,'草稿119');
  for(const m of [memo(other),memo(work,book2),memo(work,book,'b')])assert.equal((await m.read()).draft,'');
  await next.beforeSend();
  assert.equal((await memo().read()).draft,'');
});
test('two panels cannot both submit a shared draft',async()=>{
  const s=storage(),scope={storage:s,scope:'one'};
  const a=new RoomMemory(scope,'r',()=>{}),b=new RoomMemory(scope,'r',()=>{});
  await a.read();a.edit({draft:'同一份消息'});await a.flush();await b.read();
  await a.beforeSend();await assert.rejects(b.beforeSend(),/另一窗口/);
  assert.equal((await a.read()).draft,'');
});
test('concurrent room composers merge scroll updates but never overwrite a different draft',async()=>{
  const s=storage(),scope={storage:s,scope:'one'};
  const a=new RoomMemory(scope,'r',e=>assert.fail(String(e))),b=new RoomMemory(scope,'r',()=>{});
  await Promise.all([a.read(),b.read()]);
  a.edit({draft:'原草稿'});b.edit({offset:35});
  await Promise.all([a.flush(),b.flush()]);
  b.edit({draft:'冲突'});await assert.rejects(b.flush(),/另一窗口/);
  const record=await a.read();
  assert.equal(record.draft,'原草稿');assert.equal(record.offset,35);
});
test('unlink removes all book drafts under a binding and fences writes from open panels',async()=>{
  const s=storage(),a=bookRoomScope(work,book),b=bookRoomScope(work,book2);
  const open=(slot:typeof a)=>new RoomMemory({storage:s,...slot},'r',()=>{});
  const x=open(a),y=open(b);await Promise.all([x.read(),y.read()]);
  x.edit({draft:'甲'});y.edit({draft:'乙'});await Promise.all([x.flush(),y.flush()]);
  assert.equal((await open(b).read()).draft,'乙');
  await forgetRoom(s,a.scope,'r');
  x.edit({draft:'过期编辑'});await assert.rejects(x.flush(),/重新绑定/);
  for(const scope of [a,b])assert.equal((await open(scope).read()).draft,'');
});
test('journal serializes concurrent saves, deduplicates and rejects stale changes or corrupt data',async()=>{
  const s=storage(),a=new ReadingMemory(s,work),b=new ReadingMemory(s,work);
  await Promise.all([a.save(seed,false,false),b.save({...seed,topic:'证据强度'},false,false),b.save(seed,false,false)]);
  const items=await a.list();assert.equal(items.length,2);
  await a.change(items[0],'review');
  await assert.rejects(b.change(items[0],'remove'),/其他窗口/);
  assert.deepEqual(await new ReadingMemory(s,other).list(),[]);
  const key=[...s.data.keys()][0];s.data.set(key,{schema:9});
  await assert.rejects(b.save(seed,false,false),/保留/);
  assert.deepEqual(s.data.get(key),{schema:9});
});
test('one recent discussion per source, chapter and room; a new chapter never erases a prior turn',async()=>{
  const memory=new ReadingMemory(storage(),work);
  const row={...place,room:journalId(['group']),name:'阅读',turn:'first'};
  await memory.visit(row);await memory.visit({...row,turn:'second'});await memory.visit({...row,chapter:'pdf-9',turn:'third'});
  assert.deepEqual((await memory.discussions(book)).map(r=>r.turn),['third','second']);
  assert.deepEqual(await memory.discussions(book2),[]);
});
test('coaching excludes quotes and disabled thoughts, matches a new book by topic only',async()=>{
  const memory=new ReadingMemory(storage(),work);
  const rows=await memory.save(seed,false,false);
  assert.equal(personalPrompt(rows,place,seed.topic),undefined);
  assert.throws(()=>memory.save({...seed,thought:''},true,false));
  const on=await memory.change(rows[0],'personal');
  const target={...place,book:book2};
  assert.equal(personalPrompt(on,target,'时间管理'),undefined);
  const text=personalPrompt(on,target,'能推出因果关系吗？')!.prompt;
  assert.ok(text.includes(seed.thought));assert.ok(!text.includes(seed.quote));
  const off=await memory.change(on[0],'personal');
  assert.equal(personalPrompt(off,place,seed.topic),undefined);
  assert.equal(matchReading(seed,'因果  干预'),true);
  assert.equal(sample('ab🍎xyz',4),'ab…');
});
test('scheduling uses 10 minutes after a lapse, then 1/3/7/14/28/56/90 days and groups of five',async()=>{
  const memory=new ReadingMemory(storage(),work);
  const now=1750000000000;
  const [first]=await memory.rateChapter(seed,false,now);
  assert.equal(first.due,now+600000);assert.equal(dueToday([first],first.due-1).length,0);
  let last=first;
  for(const n of [1,3,7,14,28,56,90,90]){
    const next=nextReview(last,true,last.due);assert.equal(next.due-last.due,day*n);last=next;
  }
  assert.equal(dueToday(Array.from({length:8},()=>first),first.due).length,5);
  const rows=await memory.change(first,'review',now);
  assert.equal(rows[0].due,0);
});
function roomFixture(t:TestContext) {
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const host=dom.window.document.querySelector('main')!,s=storage();
  const room={ref:{connectionId:'gw-a',profile:'default',installId:'install-a',authorityGatewayId:'gw-primary',
    authorityEpoch:1,roomId:'room-a',accessId:'1'.repeat(64)},name:'阅读组'};
  const events=Array.from({length:400},(_,i)=>({id:'m'+i,seq:i+1,kind:i%2?'message.member':'message.user',
    text:'讨论 '+i,author:'群成员',createdAt:0}));
  let sent=0,unmount=()=>{};
  const mount=async(start?:string)=>{
    unmount=mountHermesBotRooms(host,{
      port:{open:async()=>({room:{...room,members:[]},events,canSend:true,historyTruncated:false,pending:null}),
        send:async()=>{sent++;throw Error('未确认');}} as unknown as HermesBotRoomPort,
      current:()=>true,dock:{reader:true,document:false,title:'测试',initialRoom:room,drafts:new Map(),settings(){}},
      reading:{start},memory:{storage:s,scope:'one'}
    });
    await setImmediate();
  };
  const click=(name:string)=>host.querySelector<HTMLButtonElement>('[data-bot-room-action="'+name+'"]')!.click();
  const field=()=>host.querySelector('textarea')!;
  function write(text:string){field().value=text;field().dispatchEvent(new dom.window.Event('input'));}
  t.after(async()=>{unmount();await drainLocal(s);dom.window.close();});
  return {host,field,write,click,mount,roomKey:botRoomRefKey(room.ref),unmount:()=>unmount(),sent:()=>sent,s};
}
test('400-message room opens a small batch, previous messages are reachable in order and resume restores the chosen turn',async t=>{
  const f=roomFixture(t);await f.mount();
  const rows=()=>[...f.host.querySelectorAll('.sac-bot-messages li')];
  assert.equal(rows().length,36);f.click('earlier');assert.equal(rows().length,96);
  for(let i=0;i<6;i++)f.click('earlier');
  assert.equal(rows().length,400);assert.match(rows()[0].textContent!,/讨论 0$/);
  f.click('read-turns');f.click('previous-turn');f.write('正在想');
  f.unmount();await drainLocal(f.s);await f.mount();
  assert.match(f.host.querySelector('.sac-bot-reading')!.textContent!,/讨论 396/);
  assert.equal(f.field().value,'正在想');assert.equal(f.sent(),0);
});
test('an external draft update stops dispatch and restores the editable local text',async t=>{
  const f=roomFixture(t);await f.mount();f.write('当前窗口');
  // The other composer uses the same owner and verified room reference.
  const other=new RoomMemory({storage:f.s,scope:'one'},f.roomKey,()=>{});
  await other.read();other.edit({draft:'另一窗口'});await other.flush();
  f.click('send');assert.equal(f.field(),null);
  await setImmediate();
  assert.equal(f.sent(),0);assert.equal(f.field().value,'当前窗口');
  assert.equal(f.field().readOnly,false);assert.equal((await other.read()).draft,'另一窗口');
});
test('unknown dispatch cannot reappear as a fresh editable draft on reopen',async t=>{
  const f=roomFixture(t);await f.mount();f.write('只发送一次');f.click('send');
  await setImmediate();await drainLocal(f.s);f.unmount();await f.mount();
  assert.equal(f.sent(),1);assert.equal(f.field().value,'');
});
function deskFixture(t:TestContext,extra:Partial<ConstructorParameters<typeof ReadingDesk>[0]>={}){
  const dom=new JSDOM('<main><div class="reader-source-tools"><span class="reader-spacer"></span></div></main>');
  const host=dom.window.document.querySelector('main')!,s=storage();
  const desk=new ReadingDesk({host,storage:s,work,current:()=>true,place:()=>place,allowed:()=>new Set([book,book2]),
    local:()=>[],selection:()=>undefined,jump:()=>{},error:e=>assert.fail(String(e)),...extra});
  const click=(text:string)=>{
    const b=[...host.querySelectorAll('button')].find(n=>n.textContent?.includes(text));
    assert.ok(b,'missing '+text);b.click();
  };
  t.after(()=>{desk.dispose();dom.window.close();});
  return {dom,desk,host,s,click};
}
test('closed desk is lazy, review hides the answer, grading persists and search never leaks a removed book',async t=>{
  const {desk,host,s,click,dom}=deskFixture(t);
  assert.equal(s.reads,0);
  await desk.memory.save(seed,false,true);await desk.memory.save({...seed,book:other,thought:'已移除的资料'},true,true);
  desk.open();await setImmediate();click('复习 · 1');
  assert.ok(!host.textContent?.includes(seed.thought));click('翻看答案');
  assert.ok(host.textContent?.includes(seed.thought));click('记住了');await setImmediate();
  assert.match(host.textContent!,/这一组复习完成/);
  const field=host.querySelector<HTMLInputElement>('input[type=search]')!;
  field.value='因果';field.dispatchEvent(new dom.window.Event('input'));await setTimeout(200);
  assert.match(host.textContent!,/找到 1 条/);assert.ok(!host.textContent?.includes('已移除的资料'));
  assert.equal((await desk.memory.list()).find(r=>r.id===recordId(seed))?.interval,1);
});
test('status subscription lives only on Continue, stale map results cannot replace the active page',async t=>{
  let active=0,release!:(hits:ReadingSeed[])=>void;
  const {desk,host,dom,click}=deskFixture(t,{
    observeStatus(render){active++;render('处理 7 / 30 页');return ()=>{active--;};},
    searchMore:()=>new Promise(done=>{release=done;})
  });
  desk.open();await setImmediate();assert.equal(active,1);assert.match(host.textContent!,/7 \/ 30/);
  const field=host.querySelector<HTMLInputElement>('input[type=search]')!;
  field.value='因果';field.dispatchEvent(new dom.window.Event('input'));await setTimeout(200);
  click('查找已保存');assert.equal(active,0);click('继续');assert.equal(active,1);
  release([seed]);await setImmediate();assert.doesNotMatch(host.textContent!,/找到 1 条/);
  desk.dispose();assert.equal(active,0);assert.equal(host.querySelector('.reading-sheet'),null);
});
test('an update retires the previous cue; editing does not publish the new thought by default',async()=>{
  const memory=new ReadingMemory(storage(),work);
  const [first]=await memory.save(seed,true,false);
  const next=await memory.save({...seed,previous:first.id,thought:'看反例'},false,false);
  assert.equal(personalPrompt(next,place,seed.topic),undefined);
  assert.equal(next[1].thought,seed.thought);
});
test('inserting a saved observation only fills the map draft, unsaved typing can cancel close',async t=>{
  const {desk,host,dom,click}=deskFixture(t);
  await desk.memory.save(seed,false,false);
  let inserted='';
  desk.open(undefined,text=>{inserted=text;});await setImmediate();
  click(seed.thought);assert.equal(inserted,'');click('插入导图草稿');
  assert.match(inserted,/他人的看法/);assert.match(inserted,/比较干预前后/);
  desk.open();await setImmediate();click('记下想法');
  const thought=host.querySelector('textarea')!;
  thought.value='未完成';thought.dispatchEvent(new dom.window.Event('input'));
  const cancel=answerNext(dom.window.document,false);
  click('×');await cancel;await setImmediate();assert.ok(thought.isConnected);
  const stale=answerNext(dom.window.document);
  click('‹ 返回');thought.value='又写了一句';thought.dispatchEvent(new dom.window.Event('input'));
  await stale;await setImmediate();assert.ok(thought.isConnected);assert.equal(thought.value,'又写了一句');
  const accept=answerNext(dom.window.document);
  click('×');await accept;await setImmediate();assert.equal(thought.isConnected,false);
});
test('removing a reading memory needs an explicit in-app decision',async t=>{
  const {desk,dom,click}=deskFixture(t);
  await desk.memory.save(seed,false,false);desk.open();await setImmediate();click(seed.thought);click('更多');
  const remove=[...dom.window.document.querySelectorAll('button')].find(b=>b.textContent==='移除')!;
  remove.focus();
  const cancel=answerNext(dom.window.document,false);click('移除');await cancel;await setImmediate();
  assert.equal(dom.window.document.activeElement,remove);
  assert.equal((await desk.memory.list()).length,1);
  const accept=answerNext(dom.window.document);click('移除');assert.match(await accept,/原笔记、导图和会话会保留/);await setImmediate();
  assert.equal((await desk.memory.list()).length,0);
});
test('comparing two books keeps both origins and saving a new judgment does not mutate either original',async t=>{
  const {desk,host,click}=deskFixture(t);
  const second={...seed,book:book2,title:'另一本书',thought:'排除共同原因'};
  await desk.memory.save(seed,false,false);await desk.memory.save(second,false,false);
  desk.open();await setImmediate();click('对照');click(second.thought);click(seed.thought);
  assert.equal(host.querySelectorAll('.reading-split article').length,2);
  click('写下新判断');
  host.querySelector<HTMLTextAreaElement>('[aria-label="我的判断"]')!.value='先寻找反例';
  click('保存');await setImmediate();
  const rows=await desk.memory.list();
  assert.equal(rows.length,3);assert.equal(rows[0].book,book2);
  assert.equal(rows[0].previous,recordId(second));assert.equal(rows[0].compared,recordId(seed));
  assert.equal(rows[1].thought,second.thought);assert.equal(rows[2].thought,seed.thought);
});
