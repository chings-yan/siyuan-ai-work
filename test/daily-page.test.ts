import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {Protyle} from 'siyuan';
import {todayKey} from '../src/todos/date.ts';
import {DailyPage,type DiaryPort} from '../src/work/daily-page.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const book='20261216100000-0000001',id='20261216100000-0000002';
function fixture(t:TestContext,existing=true,custom?:DiaryPort['notes']['resolve'],request={day:todayKey(),existing:false}){
  const dom=new JSDOM('<main></main>',{pretendToBeVisual:true});
  const host=dom.window.document.querySelector('main')!;
  const editors:Protyle[]=[],calls:string[]=[];
  const state={visible:true,uploading:false,fail:false,focus:0,flushes:0,closed:0,created:0};
  const port:DiaryPort={
    editors,report:assert.fail,
    notes:{resolve:custom??(async(day,mode,current,expected)=>{
      assert.equal(day,todayKey());assert.ok(current());calls.push(mode);
      if(mode==='create'){assert.equal(expected,book);existing=true;}
      return {book,id:existing?id:undefined};
    })},
    tasks:{storage:{loadData:()=>undefined,saveData:()=>assert.fail()},service:{} as DiaryPort['tasks']['service']},
    create(el,doc,ready){
      assert.equal(doc,id);
      state.created++;el.classList.add('protyle');
      const contentElement=el.ownerDocument.createElement('div');
      contentElement.innerHTML='<div class="protyle-wysiwyg">笔记</div>';
      el.append(contentElement);ready();
      return {
        protyle:{element:el,contentElement},focus:()=>state.focus++,isUploading:()=>state.uploading,
        async flushPendingTransactions(){state.flushes++;if(state.fail)throw Error('save failed');},
        destroy(){state.closed++;}
      } as unknown as Protyle;
    },
    openWindow:doc=>{assert.equal(doc,id);calls.push('window');}
  };
  const page=new DailyPage(host,request,port,{visible:()=>state.visible,back:'项目任务',calendar(){},returnToSource(){}});
  const click=(key:string)=>host.querySelector<HTMLButtonElement>('[data-diary="'+key+'"]')!.click();
  t.after(()=>{page.dispose();dom.window.close();});
  return {host,page,click,state,editors,calls};
}
test('只浏览空白日记不创建文档，首次写作与独立窗口复用同一篇日记',async t=>{
  const f=fixture(t,false);await tick();
  assert.deepEqual(f.calls,['read']);assert.equal(f.editors.length,0);
  f.click('write');f.click('write');await tick();
  assert.deepEqual(f.calls,['read','create']);assert.equal(f.state.focus,1);assert.equal(f.editors.length,1);
  f.click('window');await tick();assert.deepEqual(f.calls,['read','create','window']);
  assert.equal(f.state.flushes,1);
  assert.equal(await f.page.leave(),true);await tick();
  assert.equal(f.state.flushes,2);assert.equal(f.state.closed,1);assert.equal(f.editors.length,0);
});
test('输入法、上传或保存失败时保留编辑器，允许之后重试',async t=>{
  const f=fixture(t);await tick();
  const sheet=f.host.querySelector('[data-diary-sheet]')!;
  const Event=f.host.ownerDocument.defaultView!.Event;
  sheet.dispatchEvent(new Event('compositionstart'));
  assert.equal(await f.page.leave(),false);
  const status=()=>f.host.querySelector('[data-diary-status]')?.textContent??'';
  assert.match(status(),/输入/);
  sheet.dispatchEvent(new Event('compositionend'));
  f.state.uploading=true;assert.equal(await f.page.leave(),false);assert.match(status(),/上传/);
  f.state.uploading=false;f.state.fail=true;assert.equal(await f.page.leave(),false);assert.match(status(),/笔记.*保存.*重试/);
  assert.equal(f.state.closed,0);assert.equal(f.host.inert,false);
  f.state.fail=false;f.click('window');f.click('window');await tick();
  assert.equal(status(),'');assert.equal(f.calls.filter(c=>c==='window').length,1);
  assert.equal(await f.page.leave(),true);await tick();
  assert.equal(f.state.closed,1);
});
test('隐藏时释放编辑器，显示时恢复阅读位置，不重复挂载',async t=>{
  const f=fixture(t);await tick();
  f.editors[0].protyle!.contentElement!.scrollTop=456;
  f.state.visible=false;await f.page.park();await tick();
  assert.equal(f.state.closed,1);assert.equal(f.editors.length,0);
  f.page.resume();assert.equal(f.state.created,1);
  f.state.visible=true;f.page.resume();f.page.resume();await tick();
  assert.equal(f.state.created,2);assert.equal(f.editors.length,1);
  assert.equal(f.editors[0].protyle!.contentElement!.scrollTop,456);
  assert.deepEqual(f.calls,['read','existing']);
});
test('隐藏后立即重开，过期的日记读取不能覆盖新页面',async t=>{
  let done!:()=>void,n=0;
  const pending=new Promise<void>(r=>done=r);
  const f=fixture(t,true,async()=>{
    if(++n===1){await pending;return {book,id:book};}
    return {book,id};
  });
  f.state.visible=false;await f.page.park();
  f.state.visible=true;f.page.resume();await tick();
  done();await tick();assert.equal(f.state.created,1);assert.equal(f.editors.length,1);
  assert.equal(f.host.querySelector('[data-diary-status]')?.textContent,'');
});
test('离开后迟到的日记结果不再构建编辑器',async t=>{
  let done!:()=>void;
  const pending=new Promise<void>(r=>done=r);
  const f=fixture(t,true,async()=>{await pending;return {book,id};});
  f.page.dispose();done();await tick();
  assert.equal(f.state.created,0);assert.equal(f.host.childElementCount,0);
});

test('附件在保存期间开始上传时保留原编辑器，停止上传后可离开',async t=>{
  const f=fixture(t);await tick();
  const leaving=f.page.leave();f.state.uploading=true;
  assert.equal(await leaving,false);assert.equal(f.state.closed,0);
  assert.match(f.host.querySelector('[data-diary-status]')!.textContent!,/上传/);
  f.state.uploading=false;assert.equal(await f.page.leave(),true);
});
test('隐藏且已释放编辑器后可以直接离开日记，不重复保存',async t=>{
  const f=fixture(t);await tick();
  f.state.visible=false;await f.page.park();await tick();
  assert.equal(f.state.flushes,1);assert.equal(f.editors.length,0);
  assert.equal(await f.page.leave(),true);assert.equal(f.state.flushes,1);
});


test('新窗口在核对日记前不可用，空白日期明确将新建，写入后复用同一篇',async t=>{
  const f=fixture(t,false);
  const btn=f.host.querySelector<HTMLButtonElement>('[data-diary=window]')!;
  assert.equal(btn.disabled,true);
  await tick();
  assert.equal(btn.disabled,false);
  assert.match(btn.textContent!,/新建.*新窗口/);
  assert.deepEqual(f.calls,['read']);
  f.click('window');f.click('window');await tick();
  assert.deepEqual(f.calls,['read','create','window']);
  assert.equal(btn.textContent,'在新窗口打开');
  assert.equal(f.state.created,1);
});

test('从日历进入历史日记，标题与去向对应当天，不为缺失记录创建今日文档',async t=>{
  const day='2020-02-29',calls:string[]=[];
  const f=fixture(t,true,async(key,mode)=>{
    assert.equal(key,day);calls.push(mode);return {book};
  },{day,existing:true});
  await tick();
  assert.match(f.host.querySelector('h2')!.textContent!,/2020年2月29日/);
  assert.match(f.host.querySelector('[data-diary=calendar]')!.textContent!,/日历/);
  assert.equal(f.host.querySelector('[data-diary=write]'),null);
  assert.equal(f.host.querySelector<HTMLButtonElement>('[data-diary=window]')!.disabled,true);
  assert.deepEqual(calls,['existing']);
});

test('离开途中再次输入会留在日记，下一次确认保存才释放',async t=>{
  const f=fixture(t,true);await tick();
  const leaving=f.page.leave();
  f.host.querySelector('[data-diary-sheet]')!.dispatchEvent(new f.host.ownerDocument.defaultView!.Event('input',{bubbles:true}));
  assert.equal(await leaving,false);
  assert.equal(f.state.closed,0);
  assert.match(f.host.querySelector('[data-diary-status]')!.textContent!,/新内容/);
  assert.equal(await f.page.leave(),true);
});
