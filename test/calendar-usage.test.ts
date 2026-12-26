import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {CalendarUsage} from '../src/work/calendar-usage.ts';
import type {CalendarActivity,CalendarDelta} from '../src/work/calendar-history.ts';

const docId='20261210120000-0000001';
const book:Extract<CalendarActivity,{kind:'reading'}>={
  kind:'reading',sourceId:'20261210120000-0000002',workspaceId:'20261210120000-0000003',
  workId:'20261210120000-0000004',title:'阅读样例',material:'document',
};
const documentActivity={kind:'document',sourceId:docId,title:'文档样例'};
const key='calendar-enabled-test';
type Row={entry:CalendarActivity;delta?:CalendarDelta};

function fixture(t:TestContext,options:{at?:number;paused?:boolean}={}){
  const dom=new JSDOM(`<body>
    <div class="layout__wnd--active" data-type="wnd">
      <div class="layout-tab-bar"><button class="item--focus" data-id="native"></button></div>
      <div class="layout-tab-container">
        <div class="protyle" data-id="native">
          <div class="protyle-title__input" contenteditable="true">文档样例</div>
          <div class="protyle-wysiwyg" contenteditable="true">
            <p id="text">正文不应写入</p><span contenteditable="false" id="locked"></span><input id="search">
          </div>
        </div>
        <div data-id="reader" hidden>
          <div class="hermes-reader" data-reader-workspace="book">
            <div class="protyle"><div class="protyle-wysiwyg" id="notes" contenteditable="true"></div></div>
          </div>
        </div>
      </div>
    </div>
    <textarea id="other"></textarea></body>`,{pretendToBeVisual:true,url:'https://app.example.test/'});
  const win=dom.window,doc=win.document;
  const el=(selector:string)=>doc.querySelector<HTMLElement>(selector)!;
  const native={element:el('.protyle[data-id=native]'),block:{rootID:docId}};
  const reader=el('.hermes-reader'),panel=el('.layout-tab-container > [data-id=reader]');
  function select(active:'reader'|'native'){
    el('.item--focus').dataset.id=active;
    panel.hidden=active!=='reader';
    native.element.hidden=active!=='native';
  }
  if(options.paused)win.localStorage.setItem(key,'paused');
  let now=options.at??new Date(2026,11,14,10).getTime();
  const calls:Row[]=[];
  t.mock.timers.enable({apis:['setTimeout']});
  const usage=new CalendarUsage({
    doc,now:()=>now,editor:()=>({protyle:native}),
    history:{record:(entry,delta)=>calls.push(structuredClone({entry,delta}))},
    preferences:{storage:win.localStorage,key},
  });
  t.after(()=>{usage.dispose();t.mock.timers.reset();win.close();});
  const advance=(ms:number)=>{now+=ms;t.mock.timers.tick(ms);};
  function input(data:string|null,type='insertText',selector='#text',isComposing=false){
    el(selector).dispatchEvent(new win.InputEvent('input',{bubbles:true,data,inputType:type,isComposing}));
  }
  function compose(type:'compositionstart'|'compositionend',data=''){
    el('#text').dispatchEvent(new win.CompositionEvent(type,{bubbles:true,data}));
  }
  const event=(type:string,selector='#text')=>el(selector).dispatchEvent(new win.Event(type,{bubbles:true}));
  function hide(hidden:boolean){
    Object.defineProperty(doc,'hidden',{configurable:true,value:hidden});
    doc.dispatchEvent(new win.Event('visibilitychange'));
  }
  const opens=()=>calls.filter(row=>!row.delta).map(row=>row.entry);
  function totals(predicate:(row:Row)=>boolean=()=>true){
    let chars=0,ms=0;
    for(const row of calls)if(row.delta&&predicate(row)){chars+=row.delta.inputChars;ms+=row.delta.activeMs;}
    return {chars,ms};
  }
  return {win,usage,el,native,select,reader,panel,input,compose,hide,advance,event,calls,opens,totals};
}

test('仅计算编辑区实际键入的非空白字符；忽略粘贴、删除、拖入、表单输入和只读区域',t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.input('甲 A🙂\n');f.input('乙','insertReplacementText');
  f.input('修改','insertText','.protyle-title__input');
  f.input('粘贴内容','insertFromPaste');f.input('拖入','insertFromDrop');
  f.input(null,'deleteContentBackward');f.input(null,'historyUndo');
  for(const selector of ['#search','#locked','#other'])f.input('忽略','insertText',selector);
  f.advance(1500);f.usage.stop();
  assert.deepEqual(f.totals(),{chars:6,ms:1500});
  assert.deepEqual(f.opens(),[documentActivity]);
  assert.doesNotMatch(JSON.stringify(f.calls),/甲|粘贴内容|正文不应写入|忽略|🙂/);
});

test('中文输入法只计提交结果，忽略预编辑、同轮重复输入和取消的候选',async t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.compose('compositionstart');
  f.input('p','insertCompositionText','#text',true);f.input('pin yin','insertText','#text',true);
  f.input('拼音','insertText');f.compose('compositionend','拼音');f.input('拼音');
  await Promise.resolve();
  f.input('！');
  f.compose('compositionstart');f.input('取消','insertCompositionText','#text',true);f.compose('compositionend');
  f.usage.stop();
  assert.deepEqual(f.totals(),{chars:3,ms:0});
});

test('空闲停计后首笔中文输入能重新激活编辑器且不重复计数',t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.advance(60_000);f.advance(30_000);f.advance(12_000);
  f.compose('compositionstart');f.input('zhongwen','insertCompositionText','#text',true);
  f.compose('compositionend','中文');f.input('中文');
  f.advance(1000);f.usage.stop();
  assert.deepEqual(f.totals(),{chars:2,ms:91_000});
});

test('失焦、后台和 pagehide 立即结算，恢复前台后等实际操作再计时',t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.input('一');f.advance(1000);f.win.dispatchEvent(new f.win.Event('blur'));
  f.input('未聚焦');f.usage.switched(f.native);f.advance(20_000);
  f.win.dispatchEvent(new f.win.Event('focus'));f.advance(3000);
  f.event('focusin');f.input('二');f.advance(2000);f.hide(true);
  f.input('后台');f.usage.switched(f.native);f.advance(40_000);f.hide(false);f.advance(4000);
  f.event('pointerdown');f.advance(500);f.win.dispatchEvent(new f.win.Event('pagehide'));
  f.advance(4000);f.input('已退出');f.usage.stop();
  assert.deepEqual(f.totals(),{chars:2,ms:3500});
  assert.equal(f.opens().length,3);
});

test('空闲上限按最后交互计算，定期保存不重复记账，停计后滚动恢复',t=>{
  const f=fixture(t);f.usage.switched(f.native);f.input('开始');
  f.advance(60_000);assert.deepEqual(f.totals(),{chars:2,ms:60_000});
  f.advance(10_000);f.event('wheel');f.advance(20_000);
  f.advance(60_000);f.advance(10_000);
  assert.deepEqual(f.totals(),{chars:2,ms:160_000});
  const n=f.calls.length;f.advance(600_000);assert.equal(f.calls.length,n);
  f.event('wheel');f.advance(1400);f.event('pointerdown','#other');
  f.advance(9000);f.usage.stop();
  assert.deepEqual(f.totals(),{chars:2,ms:161_400});
});

test('跨本地午夜按实际日期拆分时长，次日滚动不会移动前一天的输入',t=>{
  const f=fixture(t,{at:new Date(2026,11,31,23,59,58).getTime()});
  f.usage.switched(f.native);f.input('跨年');
  f.advance(3200);f.event('wheel');f.advance(300);f.input('新年好');
  f.advance(700);f.usage.stop();
  assert.deepEqual(f.totals(row=>row.delta?.day==='2026-12-31'),{chars:2,ms:2000});
  assert.deepEqual(f.totals(row=>row.delta?.day==='2027-01-01'),{chars:3,ms:2200});
});

test('仅前台面板激活计时，阅读内嵌编辑器跟随书和阅读方式，返回原生后独立累计',t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.panel.hidden=false;
  f.usage.reading(book,f.reader);
  f.advance(2000);f.input('原文');
  f.select('reader');f.usage.reading(book,f.reader);
  f.usage.switched({element:f.el('.hermes-reader .protyle'),block:{rootID:docId}});
  f.usage.switched(f.native);f.input('笔记','insertText','#notes');
  f.advance(3000);f.usage.reading(book,f.reader);
  const pdf={...book,material:'pdf' as const};
  f.usage.reading(pdf,f.reader);f.advance(4000);
  f.select('native');f.usage.switched(f.native);
  f.input('文');f.advance(1000);f.usage.stop();
  assert.deepEqual(f.opens(),[documentActivity,book,pdf,documentActivity]);
  assert.deepEqual(f.totals(row=>row.entry.kind==='document'),{chars:3,ms:3000});
  assert.deepEqual(f.totals(row=>row.entry.kind==='reading'&&row.entry.material==='document'),{chars:2,ms:3000});
  assert.deepEqual(f.totals(row=>row.entry.kind==='reading'&&row.entry.material==='pdf'),{chars:0,ms:4000});
});

test('暂停设置跨窗口生效，关闭后停止监听输入、偏好和定时任务',t=>{
  const f=fixture(t,{paused:true});
  assert.equal(f.usage.enabled,false);f.usage.switched(f.native);f.input('不记');f.advance(500);
  assert.equal(f.calls.length,0);
  f.usage.setEnabled(true);assert.equal(f.win.localStorage.getItem(key),'enabled');
  f.usage.switched(f.native);f.input('一次');f.advance(1000);
  f.win.dispatchEvent(new f.win.StorageEvent('storage',{key,newValue:'paused'}));
  f.input('不记');f.advance(5000);assert.equal(f.usage.enabled,false);
  f.usage.setEnabled(true);f.event('focusin');f.advance(3000);
  f.usage.setEnabled(false);assert.equal(f.win.localStorage.getItem(key),'paused');
  f.usage.setEnabled(true);f.usage.switched(f.native);f.advance(500);f.usage.dispose();
  assert.deepEqual(f.totals(),{chars:2,ms:4500});
  const n=f.calls.length;
  f.win.dispatchEvent(new f.win.StorageEvent('storage',{key,newValue:'paused'}));
  f.event('focusin');f.input('退出');f.advance(120_000);f.usage.dispose();
  assert.equal(f.usage.enabled,true);assert.equal(f.calls.length,n);
});

test('销毁活动原生编辑器立即结算，释放其他编辑器不会停掉当前记录',t=>{
  const f=fixture(t);f.usage.switched(f.native);
  f.advance(1200);f.usage.release(f.reader);f.advance(500);f.input('已保存');
  f.usage.release(f.native.element);f.advance(120_000);
  assert.deepEqual(f.totals(),{chars:3,ms:1700});
});
