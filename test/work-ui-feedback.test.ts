import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkPage } from '../src/work/page.ts';
import type { WorkStatus } from '../src/work/service.ts';

const W='20261008120000-aaaaaaa';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
test('work conversations lead to a material choice in the same work without opening a chat or Reader',async()=>{
  const f=fixture(),opens:string[]=[];
  try {
    f.actions.openReader=async()=>{opens.push('reader');};
    f.actions.openChat=async()=>{opens.push('chat');};
    const another={...f.row.chats.value[0],workId:'20261008120000-bbbbbbb',title:'其他工作区会话'};
    f.row.chats.value.push(another);
    await f.page.refresh();f.page.show({kind:'detail',workId:W,section:'sessions'});
    const chats=f.root.querySelector('[data-session-kind="hermes"]')!;
    assert.match(chats.textContent!,/季度复盘.*工作对话/);
    assert.doesNotMatch(chats.textContent!,/其他工作区会话/);
    assert.match(f.root.querySelector('[aria-label="阅读问答"]')?.textContent ?? '',/阅读问答.*资料/);
    f.button('[data-page-action="reading-materials"]').click();
    assert.equal(f.root.querySelector('[data-workspace-screen]')?.getAttribute('data-workspace-screen'),W);
    assert.equal(f.root.querySelector('[data-section="documents"]')?.getAttribute('aria-current'),'page');
    assert.deepEqual(opens,[]);
    f.button('[data-page-action="back"]').click();
    assert.equal(f.root.querySelector('[data-section="sessions"]')?.getAttribute('aria-current'),'page');
    assert.equal(f.dom.window.document.activeElement,f.button('[data-page-action="reading-materials"]'));
    delete f.actions.openReader;f.page.show({kind:'detail',workId:W,section:'sessions'});
    assert.equal(f.root.querySelector('[data-page-action="reading-materials"]'),null);
    assert.ok(f.root.querySelector('[data-session-kind="hermes"]'));
  } finally{f.close();}
});
function fixture() {
  const dom=new JSDOM('<body><main></main></body>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  const record={id:W,title:'季度复盘',goal:'确认下一季度行动',status:'active' as WorkStatus};
  const chat={workId:W,chatId:'test-chat',documentRootId:W,connectionId:'test-connection',title:'复盘对话'};
  const room={workId:W,roomId:'test-room',connectionId:'test-ekko',deviceId:'test-device',accountUserId:7,roomNameAtLink:'复盘讨论室'};
  const row={id:W,record:{value:record},resume:{value:null},documents:{value:[{id:W,kind:'root',title:{value:record.title}}]},tasks:{value:[]},chats:{value:[chat]},rooms:{value:[room]}};
  const snapshot:any={works:[row],continueWorks:[],recentTasks:{kind:'found',value:[{id:'task-one',title:'整理访谈',documentId:null,completed:false}]}};
  const changes:Array<{id:string;status:WorkStatus;expected:WorkStatus}>=[];
  let allow=true;
  const actions:any={enter:async()=>{},resume:async()=>{},openDocument:async()=>{},task:async()=>{},create:async()=>{},linkDocument:async()=>{},
    setStatus:async(id:string,status:WorkStatus,expected:WorkStatus,current:()=>boolean)=>{assert.equal(current(),true);if(!allow)return false;changes.push({id,status,expected});record.status=status;return true;}};
  const page=new WorkPage(root,{catalog:{load:async()=>snapshot},context:null,actions});
  const button=(selector:string)=>{
    const value=root.querySelector<HTMLButtonElement>(selector);
    assert.ok(value,selector);
    return value;
  };
  return {dom,root,record,row,page,snapshot,changes,actions,button,setAllow:(value:boolean)=>allow=value,close(){page.dispose();dom.window.close();}};
}

test('首页分别列出工作区与全局任务，工作区卡片保留单一的具名入口',async()=>{
  const f=fixture();try{
    await f.page.refresh();
    const works=f.root.querySelector('[aria-label="项目列表"]');
    const tasks=f.root.querySelector('[aria-label="任务"]');
    assert.ok(works);assert.ok(tasks);assert.notEqual(works,tasks);
    assert.match(works.textContent||'',/季度复盘/);assert.doesNotMatch(tasks.textContent||'',/季度复盘/);
    assert.match(tasks.textContent||'',/整理访谈/);assert.match(tasks.textContent||'',/任务笔记管理/);
    assert.equal(tasks.querySelector('h3')?.textContent,'全部未完成任务');
    const card=works.querySelector('[data-work-card]');assert.ok(card);
    const entries=card.querySelectorAll('button');assert.equal(entries.length,1);
    assert.match(entries[0].textContent||'',/季度复盘/);assert.equal(entries[0].getAttribute('aria-label'),'进入项目 季度复盘');
    entries[0].click();
    assert.ok(f.root.querySelector('[data-linked-tasks]'));
    assert.doesNotMatch(f.root.querySelector('[data-linked-tasks]')!.textContent||'',/整理访谈/);
  }finally{f.close();}
});

for(const [section,content] of [
  ['documents','[data-page-action="document"]'],
  ['tasks','[data-linked-tasks]'],
  ['sessions','[data-session-kind="hermes"]'],
] as const)test(`工作区中的 ${section} 分类显示 ${content} 并保留键盘焦点`,async()=>{
  const f=fixture();try{
    await f.page.refresh();f.page.show({kind:'list'});
    f.button('[data-work-card] [data-page-action="detail"]').click();
    f.button(`[data-section="${section}"]`).click();
    assert.match(f.root.textContent||'',/季度复盘/);
    const selected=f.button(`[data-section="${section}"]`);
    assert.equal(selected.getAttribute('aria-current'),'page');
    assert.equal(f.dom.window.document.activeElement,selected);
    assert.ok(f.root.querySelector(content));
  }finally{f.close();}
});

test('从工作区进入多对话列表，只在明确选择时切换到所选会话',async()=>{
  const f=fixture();try{
    f.row.chats.value.push({...f.row.chats.value[0],chatId:'test-chat-two',title:'另一条虚构对话'});
    const opened:string[][]=[];f.actions.openChat=async(id:string,link:{chatId:string})=>{opened.push([id,link.chatId]);};
    await f.page.refresh();f.page.show({kind:'list'});
    f.button('[data-work-card] [data-page-action="detail"]').click();
    f.button('[data-section="sessions"]').click();
    const group=f.root.querySelector<HTMLElement>('[data-session-kind="hermes"]');assert.ok(group);
    assert.match(group.textContent||'',/侧栏顶部.*会话/);
    assert.equal(group.querySelector('.sac-session-row details'),null);
    assert.match(group.querySelector('.sac-session-row small')!.textContent!,/项目主文档.*季度复盘/);
    assert.doesNotMatch(group.textContent!,/test-connection|test-chat-two/);
    const choices=group.querySelectorAll<HTMLButtonElement>('[data-page-action="session"]');assert.equal(choices.length,2);
    assert.deepEqual(opened,[]);
    choices[1].click();await tick();assert.deepEqual(opened,[[W,'test-chat-two']]);
  }finally{f.close();}
});

test('从资料行打开项目主文档尚未完成时，仍可切换分类并返回资料',async()=>{
  const f=fixture();try{
    let finish!:()=>void;
    f.actions.openDocument=(workId:string,docId:string)=>new Promise<void>(resolve=>{
      assert.deepEqual([workId,docId],[W,W]);finish=resolve;
    });
    f.actions.addEpubMaterial=async()=>{};
    await f.page.refresh();f.page.show({kind:'list'});
    f.button('[data-work-card] [data-page-action="detail"]').click();
    assert.equal(f.root.querySelector('[data-page-action="enter"],[data-page-action="document"],[data-page-action="reimport-epub"]'),null);
    f.button('[data-section="documents"]').click();
    assert.equal(f.root.querySelector('[data-page-action="enter"]'),null);
    assert.equal(f.button('[data-page-action="reimport-epub"]').closest('details'),null);
    f.button('[data-work-materials] [data-page-action="document"]').click();
    assert.equal(typeof finish,'function');
    f.button('[data-section="sessions"]').click();
    assert.equal(f.button('[data-section="sessions"]').getAttribute('aria-current'),'page');
    f.button('[data-section="documents"]').click();
    assert.equal(f.button('[data-section="documents"]').getAttribute('aria-current'),'page');
    assert.equal(f.button('[data-page-action="document"]').dataset.documentId,W);
    finish();await tick();
  }finally{f.close();}
});

for(const section of ['documents','sessions'] as const)test(`主文档缺少资料行时可直接打开，失败后 ${section} 分类仍保留键盘焦点`,async()=>{
  const f=fixture();try{
    let fail!:()=>void;
    f.row.documents.value=[];
    f.actions.enter=(id:string)=>new Promise<void>((_resolve,reject)=>{assert.equal(id,W);fail=()=>reject(Error('虚构打开失败'));});
    await f.page.refresh();f.page.show({kind:'list'});
    f.button('[data-work-card] [data-page-action="detail"]').click();
    assert.equal(f.root.querySelector('[data-page-action="enter"]'),null);
    f.button('[data-section="documents"]').click();
    const enter=f.button('[data-page-action="enter"]');
    assert.equal(enter.closest('details'),null);
    enter.click();assert.equal(typeof fail,'function');
    f.button(`[data-section="${section}"]`).click();
    assert.equal(f.dom.window.document.activeElement,f.button(`[data-section="${section}"]`));
    fail();await tick();
    assert.match(f.root.textContent||'',/虚构打开失败/);
    assert.equal(f.dom.window.document.activeElement,f.button(`[data-section="${section}"]`));
  }finally{f.close();}
});

test('多张工作区卡片的入口分别指向各自的工作区，返回后可以选择另一项',async()=>{
  const f=fixture();try{
    const secondId='20261008120000-bbbbbbb';
    f.snapshot.works.push({...f.row,id:secondId,record:{value:{...f.record,id:secondId,title:'虚构项目'}}});
    await f.page.refresh();f.page.show({kind:'list'});
    for(const [id,title] of [[W,'季度复盘'],[secondId,'虚构项目']]){
      const entry=f.button(`[data-work-card="${id}"] [data-page-action="detail"]`);
      assert.ok(entry.textContent?.includes(title));entry.focus();entry.click();
      assert.equal(f.root.querySelector('h2')?.textContent,title);
      assert.ok(f.root.querySelector('[data-linked-tasks]'));
      f.button('[data-page-action="back"]').click();
      assert.equal(f.dom.window.document.activeElement,f.button(`[data-work-card="${id}"] [data-page-action="detail"]`));
    }
  }finally{f.close();}
});

test('工作区直接变更状态，可撤销；任务完成不自动结束工作区',async()=>{
  const f=fixture();try{
    f.row.tasks.value=[{taskId:'done',lookup:{kind:'found',value:{id:'done',title:'已做完的待办',completed:true,documentId:null}}}] as any;
    await f.page.refresh();f.page.show({kind:'detail',workId:W,section:'settings'});
    assert.equal(f.record.status,'active');assert.deepEqual(f.changes,[]);
    const select=f.root.querySelector<HTMLSelectElement>('[data-work-next-status]');assert.ok(select);
    f.setAllow(false);
    select.value='completed';select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
    assert.equal(f.record.status,'active');assert.equal(select.value,'active');assert.deepEqual(f.changes,[]);
    f.setAllow(true);
    select.value='completed';select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));await tick();
    assert.deepEqual(f.changes,[{id:W,status:'completed',expected:'active'}]);
    assert.match(f.root.querySelector('[data-work-lifecycle]')!.textContent||'',/已完成/);
    f.button('[data-page-action="undo-status"]').click();await tick();
    assert.equal(f.root.querySelector('[data-page-action="undo-status"]'),null);
    assert.deepEqual(f.changes[1],{id:W,status:'active',expected:'completed'});
    assert.equal(f.record.status,'active');assert.equal(f.changes.length,2);
    assert.equal(f.row.chats.value.length,1);assert.equal(f.row.rooms.value.length,1);
  }finally{f.close();}
});

test('会话管理分组只显示当前会话，忽略历史房间数据，文档名和身份提示对应正确的打开目标',async()=>{
  const f=fixture();try{
    let opened:any;f.actions.openChat=async(id:string,link:any)=>{opened={id,link};};
    await f.page.refresh();f.page.show({kind:'detail',workId:W,section:'sessions'});
    const chats=f.root.querySelector('[aria-label="AI 对话"]');const rooms=f.root.querySelector('[aria-label="Ekko 房间"]');
    assert.ok(chats);assert.equal(rooms,null);assert.match(chats.textContent||'',/复盘对话/);assert.doesNotMatch(f.root.textContent||'',/复盘讨论室/);
    assert.doesNotMatch(chats.textContent||'',/复盘讨论室/);
    const context=chats.querySelector<HTMLElement>('.sac-session-row small')!;
    assert.match(context.textContent!,/项目主文档.*季度复盘/);
    assert.match(context.title,/test-chat.*test-connection/);
    assert.equal(chats.querySelector('details'),null);
    chats.querySelector<HTMLButtonElement>('[data-page-action="session"]')!.click();await tick();
    assert.equal(opened.id,W);assert.equal(opened.link.chatId,'test-chat');
  }finally{f.close();}
});
