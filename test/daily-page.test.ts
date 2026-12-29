import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {Protyle} from 'siyuan';
import {todayKey} from '../src/todos/date.ts';
import {DailyPage,type DiaryPort} from '../src/work/daily-page.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const book='20261216100000-0000001',id='20261216100000-0000002';
function fixture(t:TestContext,existing=true,custom?:DiaryPort['notes']['resolve']){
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
  const page=new DailyPage(host,{day:todayKey()},port,{visible:()=>state.visible,back:'项目任务',calendar(){},returnToSource(){}});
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
  sheet.dispatchEvent(new Event('compositionend'));
  f.state.uploading=true;assert.equal(await f.page.leave(),false);
  f.state.uploading=false;f.state.fail=true;assert.equal(await f.page.leave(),false);
  assert.equal(f.state.closed,0);assert.equal(f.host.inert,false);
  f.state.fail=false;assert.equal(await f.page.leave(),true);await tick();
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
