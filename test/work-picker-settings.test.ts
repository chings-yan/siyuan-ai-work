import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { WorkQuickPicker } from '../src/work/quick-picker.ts';
import { SettingsDialog } from '../src/work/settings-dialog.ts';
import type { BridgeInspection } from '../src/work/connection-settings.ts';
import { createChatShell } from '../src/ui.ts';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

test('dock Work control opens a local menu; entering and linking are distinct actions', async () => {
  const dom = new JSDOM(`<!doctype html><body>${createChatShell()}</body>`);
  const root = dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const input = root.querySelector<HTMLTextAreaElement>('textarea')!;
  input.value = '保留草稿';
  const entered: string[] = [], linked: string[] = [];
  let browsed = 0;
  const picker = new WorkQuickPicker(root, {
    load: async () => [{id:'20260929120000-aaaaaaa',title:'季度培训复盘',goal:'形成行动方案',status:'active'}],
    currentDocument: () => ({id:'20260929120001-aaaaaaa',title:'培训访谈记录'}),
    currentWork: () => null,
    enter: async id => {entered.push(id);},
    link: async (id, doc) => {linked.push(`${id}:${doc.id}`);},
    create: async () => {},
    browse: () => {browsed++;},
    status: () => {},
    confirm: () => true,
  });
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();
  await tick();
  assert.equal(browsed, 0);
  assert.equal(root.querySelector<HTMLElement>('[data-work-quick-menu]')!.hidden, false);
  assert.match(root.querySelector('[data-work-quick-menu]')!.textContent||'', /季度培训复盘/);
  root.querySelector<HTMLButtonElement>('[data-quick-action="link"]')!.click();
  await tick();
  assert.deepEqual(linked, ['20260929120000-aaaaaaa:20260929120001-aaaaaaa']);
  assert.deepEqual(entered, []);
  assert.equal(input.value, '保留草稿');
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();
  await tick();
  root.querySelector<HTMLButtonElement>('[data-quick-action="enter"]')!.click();
  await tick();
  assert.deepEqual(entered, ['20260929120000-aaaaaaa']);
  picker.dispose(); dom.window.close();
});

test('settings uses a document modal and explains local Bridge address without shrinking chat', async () => {
  const dom = new JSDOM(`<!doctype html><body>${createChatShell()}</body>`);
  const root = dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const saved: string[] = [],inspected:string[]=[],locations:string[]=[];
  const inspection=(url:string):BridgeInspection=>({url,message:'只读核对完成',bridgeAuthenticated:true,hermesReady:false,connections:[],saveOutcome:'not-requested',evidence:{checkedAt:'2026-11-06T12:00:00.000Z',code:'ok',reads:[{attempt:1,step:'health',httpStatus:200},{attempt:1,step:'connections',httpStatus:200}],companion:null}});
  const dialog = new SettingsDialog(dom.window.document, {
    bridgeUrl: () => 'http://127.0.0.1:8782',
    bridgeStatus: () => '已连接',pairingPresent:()=>true,
    save: async () => {assert.fail('legacy save must not bypass confirmation');},
    inspectBridge: async (input,current) => {assert.equal(current(),true);inspected.push(input.url);return inspection(input.url);},
    connectBridge: async (input,current) => {assert.equal(current(),true);assert.equal(input.bridgeOnly,true);saved.push(input.url);return {...inspection(input.url),saveOutcome:'bridge-only'};},
    defaultNotebookId:()=>'',listNotebooks:async()=>[{id:'20260929120001-abcdef0',name:'工作笔记本'}],
    saveDefaultNotebook:async id=>{locations.push(id);},
  });
  dialog.open(root);
  const overlay=dom.window.document.querySelector<HTMLElement>('.sac-settings-overlay')!;
  assert.ok(overlay);
  assert.equal(overlay.querySelector('[data-settings-action=work]')?.textContent,'默认保存位置');
  assert.match(overlay.querySelector('[data-settings-pane=work]')!.textContent!,/默认笔记本.*已有文档不会移动/);
  assert.doesNotMatch(overlay.textContent!,/工作区设置|Work 默认/);
  assert.equal(overlay.querySelector('[role="dialog"]')?.getAttribute('aria-modal'),'true');
  assert.match(overlay.textContent||'', /127\.0\.0\.1.*这台电脑/);
  assert.equal(overlay.querySelector('[data-settings-action="create"]'),null,'Work creation belongs in the Work flow');
  assert.equal(overlay.querySelector('[data-settings-action="link-chat"]'),null,'Chat association belongs in the conversation flow');
  assert.ok(overlay.querySelector('[data-settings-action="ekko"]'),'EKKO connection configuration remains available');
  await tick();
  const location=overlay.querySelector<HTMLSelectElement>('[data-setting="defaultNotebook"]')!;
  assert.match(location.textContent||'',/工作笔记本/);
  location.value='20260929120001-abcdef0';
  overlay.querySelector<HTMLButtonElement>('[data-settings-action="save-location"]')!.click();await tick();
  assert.deepEqual(locations,['20260929120001-abcdef0']);
  assert.equal(root.querySelector('.sac-settings'),null,'settings content must not occupy a dock grid row');
  overlay.querySelector<HTMLButtonElement>('[data-settings-action="hermes"]')!.click();
  const maintenance=overlay.querySelector<HTMLDetailsElement>('[data-settings-help="maintenance"]')!;
  maintenance.querySelector<HTMLElement>('summary')!.click();assert.equal(maintenance.open,true);
  const address=overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!;address.value='http://127.0.0.1:8783';address.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  overlay.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!.click();await tick();
  assert.deepEqual(inspected,['http://127.0.0.1:8783']);assert.deepEqual(saved,[],'inspection must not save');
  overlay.querySelector<HTMLButtonElement>('[data-settings-action="prepare-bridge"]')!.click();await tick();
  assert.deepEqual(saved,[],'maintenance preparation must not save');assert.deepEqual(inspected,['http://127.0.0.1:8783']);
  assert.equal(overlay.querySelector('[data-settings-action="save"]'),null);
  const confirm=overlay.querySelector<HTMLButtonElement>('[data-connection-card] [data-settings-action="confirm-bridge"]')!;
  assert.equal(overlay.querySelectorAll('[data-settings-action="confirm-bridge"]').length,1);assert.equal(confirm.textContent,'仅保存 Bridge 配对');assert.equal(confirm.hidden,false);assert.equal(confirm.closest('[hidden]'),null);assert.equal(dom.window.document.activeElement,confirm);
  confirm.click();await tick();
  assert.deepEqual(saved,['http://127.0.0.1:8783']);
  overlay.querySelector<HTMLButtonElement>('[data-settings-action="close"]')!.click();
  assert.equal(dom.window.document.querySelector('.sac-settings-overlay'),null);
  dialog.dispose();dom.window.close();
});

test('quick association rejects a document change after opening the menu', async () => {
  const dom=new JSDOM(`<!doctype html><body>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  let current={id:'20260929120001-aaaaaaa',title:'原文档'},linked=0,confirmed=0,status='';
  const picker=new WorkQuickPicker(root,{load:async()=>[{id:'20260929120000-aaaaaaa',title:'目标 Work',goal:'',status:'active'}],currentDocument:()=>current,currentWork:()=>null,enter:async()=>{},link:async()=>{linked++;},create:async()=>{},browse:()=>{},status:message=>{status=message;},confirm:()=>{confirmed++;return true;}});
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();await tick();
  current={id:'20260929120002-aaaaaaa',title:'新文档'};
  root.querySelector<HTMLButtonElement>('[data-quick-action="link"]')!.click();await tick();
  assert.equal(linked,0);assert.equal(confirmed,0);assert.match(status,/文档已变化/);
  picker.dispose();dom.window.close();
});

test('关联确认未读到名称时明确给出文档 ID，避免把 ID 当成文档名称',async()=>{
  const dom=new JSDOM(`<body>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const source='20261009120000-aaaaaaa';let confirmation='';
  const picker=new WorkQuickPicker(root,{load:async()=>[{id:'20261009120001-bbbbbbb',title:'虚构工作',goal:'',status:'active'}],currentDocument:()=>({id:source,title:source}),currentWork:()=>null,enter:async()=>{},link:async()=>{assert.fail('取消不能关联');},create:async()=>{},browse:()=>{},status:()=>{},confirm:message=>{confirmation=message;return false;}});
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();await tick();
  assert.match(root.querySelector('.sac-quick-context')!.textContent||'',/名称待核对/);
  root.querySelector<HTMLButtonElement>('[data-quick-action="link"]')!.click();await tick();
  assert.match(confirmation,/资料文档：当前文档（名称待核对）\n文档 ID：20261009120000-aaaaaaa/);
  assert.match(confirmation,/目标工作区：虚构工作/);
  picker.dispose();dom.window.close();
});

test('quick Work search keeps the input node during Chinese composition', async () => {
  const dom=new JSDOM(`<!doctype html><body>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const picker=new WorkQuickPicker(root,{load:async()=>[{id:'20260929120000-aaaaaaa',title:'季度培训复盘',goal:'',status:'active'}],currentDocument:()=>null,currentWork:()=>null,enter:async()=>{},link:async()=>{},create:async()=>{},browse:()=>{},status:()=>{},confirm:()=>true});
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();await tick();
  assert.match(root.querySelector('.sac-quick-results')?.textContent||'',/未设置目标/);
  const input=root.querySelector<HTMLInputElement>('[data-quick-search]')!;
  input.value='季';input.dispatchEvent(new dom.window.InputEvent('input',{bubbles:true,isComposing:true}));
  assert.equal(root.querySelector('[data-quick-search]'),input,'IME must retain its composition target');
  assert.match(root.querySelector('.sac-quick-results')?.textContent||'',/季度培训复盘/);
  picker.dispose();dom.window.close();
});

test('failed EKKO connection action keeps the settings modal open and shows a visible error', async () => {
  const dom=new JSDOM(`<!doctype html><body>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
  const dialog=new SettingsDialog(dom.window.document,{bridgeUrl:()=>'',bridgeStatus:()=>'',save:async()=>{},checkEkko:async()=>{throw new Error('fictional-token private-path');}});
  dialog.open(root);dom.window.document.querySelector<HTMLButtonElement>('[data-settings-action="ekko"]')!.click();await tick();
  const overlay=dom.window.document.querySelector<HTMLElement>('.sac-settings-overlay');
  assert.ok(overlay,'connection failure must keep the dialog visible');
  assert.match(overlay.querySelector('[role="alert"]')?.textContent||'',/EKKO 暂不可用/);
  assert.doesNotMatch(overlay.querySelector('[role="alert"]')?.textContent||'',/fictional-token|private-path/);
  dialog.close();
  dom.window.close();
});

const workA='20260929120000-aaaaaaa',workB='20260929120000-bbbbbbb',missingWork='20260929120000-ccccccc';
const quickRows=[
  {id:workA,title:'合成培训',goal:'整理论文',status:'active',hasReadingProgress:true},
  {id:workB,title:'合成报告',goal:'走访记录',status:'active'},
  {id:missingWork,title:'已移除的工作区',goal:'',status:'',error:'标记已移除'},
];
function navigationPicker(overrides:Partial<ConstructorParameters<typeof WorkQuickPicker>[1]>={}) {
  const dom=new JSDOM(`<body><main></main>${createChatShell()}</body>`),doc=dom.window.document;
  const root=doc.querySelector<HTMLElement>('.hwb-chat')!,menu=root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
  const input=root.querySelector<HTMLTextAreaElement>('textarea')!;input.value='尚未发送的文档草稿';
  const messages=root.querySelector<HTMLElement>('[data-messages]')!;messages.textContent='原会话历史';
  const calls:string[]=[],notices:string[]=[];
  let work:string|null=workA;
  const picker=new WorkQuickPicker(root,{
    load:async()=>quickRows.map(row=>({...row})),currentWork:()=>work,currentDocument:()=>({id:'doc',title:'合成访谈'}),
    enter:async id=>{calls.push('enter '+id);},read:async id=>{calls.push('read '+id);},tasks:async id=>{calls.push('tasks '+id);},
    settings:async id=>{calls.push('settings '+id);},link:async(id,document)=>{calls.push('link '+id+' '+document.id);},
    create:async()=>{calls.push('create');},browse:()=>{calls.push('browse');},status:message=>{notices.push(message);},confirm:()=>true,...overrides,
  });
  const selector=root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!;
  const button=(action:string,id?:string)=>menu.querySelector<HTMLButtonElement>(`[data-quick-action="${action}"]${id?`[data-work-id="${id}"]`:''}`);
  return {dom,doc,root,menu,selector,input,messages,calls,notices,picker,button,setWork:(id:string|null)=>{work=id;},close(){picker.dispose();dom.window.close();}};
}

test('工作区选择器按行提供阅读或续读，显式关联、新建与管理各有独立动作',async()=>{
  const f=navigationPicker();try{
    f.selector.click();await tick();assert.equal(f.menu.querySelector('h2')?.textContent,'选择工作区');
    assert.equal(f.menu.getAttribute('aria-label'),'选择工作区');
    assert.equal(f.button('browse')?.textContent,'管理工作区');
    assert.equal(f.button('read',workA)?.textContent,'继续阅读');assert.equal(f.button('read',workB)?.textContent,'阅读资料');
    assert.equal(f.button('read',missingWork),null);assert.equal(f.button('enter',missingWork),null);
    assert.equal(f.button('settings',workA)?.textContent,'目标与计划');assert.equal(f.button('settings',workB),null);
    assert.ok(f.button('link',workB));assert.ok(f.button('enter',workB));f.button('read',workB)!.click();await tick();
    f.selector.click();await tick();f.button('settings',workA)!.click();await tick();
    f.selector.click();await tick();f.button('browse')!.click();await tick();
    f.selector.click();await tick();f.button('create')!.click();await tick();
    assert.deepEqual(f.calls,['read '+workB,'settings '+workA,'browse','create']);assert.equal(f.input.value,'尚未发送的文档草稿');
  }finally{f.close();}
});

test('待办请求重试后，直接按选中的工作区查看待办，不进入聊天或关联文档',async()=>{
  let attempt=0;const f=navigationPicker({load:async()=>{if(++attempt===1)throw Error('暂不可读');return quickRows;}});try{
    f.setWork(null);assert.equal(typeof f.picker.openFor,'function');await f.picker.openFor('tasks');
    assert.match(f.menu.querySelector('[role="alert"]')?.textContent||'',/暂不可读/);f.button('retry')!.click();await tick();
    assert.match(f.menu.querySelector('h2')?.textContent||'',/选择工作区.*待办/);
    assert.equal(f.button('read',workA),null);assert.equal(f.button('link',workA),null);assert.equal(f.button('enter',workA),null);
    assert.equal(f.button('tasks',missingWork),null);f.button('tasks',workB)!.click();await tick();
    assert.deepEqual(f.calls,['tasks '+workB]);assert.equal(f.menu.hidden,true);assert.equal(f.messages.textContent,'原会话历史');
  }finally{f.close();}
});

test('取消仍在加载的阅读选择将焦点交回阅读入口，旧列表不能覆盖新的待办选择',async()=>{
  let oldLoad!:(rows:typeof quickRows)=>void;let count=0;
  const f=navigationPicker({load:async()=>++count===1?new Promise(resolve=>{oldLoad=resolve;}):quickRows});try{
    f.setWork(null);assert.equal(typeof f.picker.openFor,'function');
    const old=f.picker.openFor('read');f.doc.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    assert.equal(f.menu.hidden,true);assert.equal(f.doc.activeElement,f.root.querySelector('[data-action="work-read"]'));
    await f.picker.openFor('tasks');oldLoad([]);await old;assert.ok(f.button('tasks',workA));
    f.button('close')!.click();assert.equal(f.doc.activeElement,f.root.querySelector('[data-action="work-tasks"]'));
    f.selector.click();await tick();assert.equal(f.menu.querySelector('h2')?.textContent,'选择工作区');assert.ok(f.button('enter',workA));
    assert.deepEqual(f.calls,[]);assert.equal(f.input.value,'尚未发送的文档草稿');
  }finally{f.close();}
});

test('设置只适用于已核对的当前工作区，选择期间切换工作区会拒绝旧入口',async()=>{
  const f=navigationPicker();try{
    f.selector.click();await tick();const previous=f.button('settings',workA);assert.ok(previous);
    f.setWork(workB);previous.click();await tick();assert.deepEqual(f.calls,[]);assert.match(f.notices.at(-1)||'',/已变化/);
    f.setWork(missingWork);if(!f.menu.hidden)f.selector.click();f.selector.click();await tick();assert.equal(f.button('settings'),null);
  }finally{f.close();}
});

test('阅读请求被另一工作区选择替代时，迟来的错误不会关闭或污染新列表',async()=>{
  let fail!:()=>void,current!:()=>boolean;let reads=0;
  const f=navigationPicker({read:async(_id,isCurrent)=>{reads++;current=isCurrent;await new Promise<void>((_,reject)=>{fail=()=>reject(Error('过期阅读错误'));});}});
  try{
    assert.equal(typeof f.picker.openFor,'function');await f.picker.openFor('read');const read=f.button('read',workA);assert.ok(read);
    read.click();read.click();assert.equal(reads,1);assert.equal(current(),true);
    await f.picker.openFor('tasks');assert.equal(current(),false);fail();await tick();assert.equal(f.menu.hidden,false);
    assert.deepEqual(f.notices,[]);assert.ok(f.button('tasks',workB));assert.doesNotMatch(f.menu.textContent||'',/过期/);
  }finally{f.close();}
});

test('阅读进度延迟或失败时仍可选工作区，补齐进度时保留搜索和已聚焦的入口',async()=>{
  let finish!:(value:boolean)=>void;const progress:string[]=[];
  const f=navigationPicker({
    load:async()=>quickRows.map(row=>({...row,hasReadingProgress:undefined})),
    hasReadingProgress:async id=>{progress.push(id);if(id===workB)throw Error('进度不可用');return new Promise(resolve=>{finish=resolve;});},
  });
  try{
    f.selector.click();await tick();assert.ok(f.button('enter',workA));assert.equal(f.button('read',workB)?.textContent,'阅读资料');
    const search=f.menu.querySelector<HTMLInputElement>('[data-quick-search]')!;search.value='培训';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
    const read=f.button('read',workA);assert.ok(read);read.focus();finish(true);await tick();
    assert.equal(f.doc.activeElement,read);assert.equal(read.textContent,'继续阅读');assert.equal(f.button('read',workB),null);
    assert.deepEqual(progress,[workA,workB]);assert.deepEqual(f.notices,[]);
    await f.picker.openFor('tasks');assert.deepEqual(progress,[workA,workB]);assert.ok(f.button('tasks',workB));
  }finally{f.close();}
});

for(const change of ['close','other-picker','work','document','dispose','keep-open'] as const)
test(`显式关联等待写入时核对原选择、工作区和文档（${change}）`,async()=>{
  let documentId='20260929120001-ddddddd',release!:()=>void;const writes:string[]=[];
  const f=navigationPicker({
    currentDocument:()=>({id:documentId,title:'原资料'}),
    link:async(id,doc,isCurrent)=>{
      await new Promise<void>(resolve=>{release=resolve;});
      if(isCurrent && !isCurrent())throw Error('关联之前页面已变化');
      writes.push(id+' '+doc.id);
    },
  });
  try{
    f.selector.click();await tick();f.button('link',workB)!.click();assert.equal(typeof release,'function');
    assert.equal(f.menu.hidden,false,'确认后应保持菜单，直到关联成功或用户取消');
    if(change==='close')f.button('close')!.click();
    if(change==='other-picker')await f.picker.openFor('tasks');
    if(change==='work')f.setWork(workB);
    if(change==='document')documentId='20260929120002-eeeeeee';
    if(change==='dispose')f.picker.dispose();
    release();await tick();
    assert.deepEqual(writes,change==='keep-open'?[workB+' 20260929120001-ddddddd']:[]);
    if(change==='keep-open')assert.equal(f.menu.hidden,true);
    if(change==='other-picker')assert.ok(f.button('tasks',workB));
  }finally{f.close();}
});

test('disabled task integration turns an old quick-picker destination into a Work list and ignores retired task actions',async()=>{
 const f=navigationPicker({taskIntegration:false});
 try{
  f.root.querySelector('[data-action="work-tasks"]')?.remove();
  await f.picker.openFor('tasks');
  assert.equal(f.menu.querySelector('h2')?.textContent,'选择工作区');
  assert.doesNotMatch(f.menu.textContent||'',/任务|待办/);
  assert.equal(f.button('tasks',workA),null);assert.ok(f.button('enter',workA));assert.ok(f.button('link',workB));
  const stale=f.doc.createElement('button');stale.dataset.quickAction='tasks';stale.dataset.workId=workA;f.menu.append(stale);
  stale.click();await tick();assert.deepEqual(f.calls,[]);assert.equal(f.menu.hidden,false);
  f.button('close')!.click();assert.equal(f.doc.activeElement,f.selector);
  assert.equal(f.input.value,'尚未发送的文档草稿');assert.equal(f.messages.textContent,'原会话历史');
 }finally{f.close();}
});
