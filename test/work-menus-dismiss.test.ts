import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkController} from '../src/work/controller.ts';
import {WorkQuickPicker} from '../src/work/quick-picker.ts';
import * as ui from '../src/ui.ts';
const {createChatShell}=ui;
const tick=()=>new Promise(r=>setTimeout(r,0));
function taskFixture(reader:()=>Promise<any>){
 const dom=new JSDOM(`<body><main id="editor"></main>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
 const controller=new WorkController({host:{} as any,store:{} as any,service:{} as any,taskReader:{listRecent:reader} as any,
  currentDocumentId:()=>'',currentFocusBlockId:()=>null,currentChatId:()=>null,isBusy:()=>false,hasPendingWrite:()=>false,
  openDocument:async()=>{},onWorkChanged:async()=>{},onLinkCurrentChat:async()=>{},status:()=>{}});
 controller.attach(root);
 const disposeTools=ui.bindDockTools(root);
 const openTasks=()=>{
  if(root.querySelector<HTMLElement>('[data-dock-tools-menu]')!.hidden)root.querySelector<HTMLButtonElement>('[data-action="dock-tools"]')!.click();
  const recent=root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]')!;
  assert.equal(recent.closest('[hidden]'),null);recent.click();
 };
 return {controller,dom,root,openTasks,close(){disposeTools();controller.detach();dom.window.close();}};
}

test('任务菜单分隔标题与文档信息，默认收起新建关联并能明确关闭',async()=>{
 const f=taskFixture(async()=>({kind:'found',value:[
  {id:'linked-task',title:'核对虚构项目记录与下一步行动安排',documentId:'20261009120000-aaaaaaa',completed:false},
  {id:'unlinked-task',title:'整理虚构待办',documentId:null,completed:false},
 ]}));try{
  const options=(f.controller as any).options;
  options.host.getDocumentTitle=async()=>'虚构记录文档';options.onCreateTask=async()=>{};options.onLinkTask=async()=>{};options.onOpenPage=()=>{};
  (f.controller as any).workId='20261009120001-bbbbbbb';
  const button=f.root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]')!,menu=f.root.querySelector<HTMLElement>('[data-recent-task-menu]')!;
  f.openTasks();await tick();
  const rows=menu.querySelectorAll('article');assert.equal(rows.length,2,'每项任务应有独立列表行');
  assert.equal(rows[0].querySelector('strong')?.textContent,'核对虚构项目记录与下一步行动安排');
  assert.equal(rows[0].querySelector('small')?.textContent,'文档：虚构记录文档');
  assert.equal(rows[1].querySelector('small')?.textContent,'没有关联文档');assert.equal(rows[1].querySelector('button'),null);
  const actions=menu.querySelector<HTMLDetailsElement>('.sac-task-menu-actions');assert.ok(actions);assert.equal(actions.open,false);
  assert.ok(actions.querySelector('[data-work-action="create-task"]'));assert.ok(actions.querySelector('[data-work-action="link-task"]'));
  assert.ok(menu.querySelector('[data-work-action="manage-tasks"]'));
  const close=menu.querySelector<HTMLButtonElement>('[data-work-action="close-tasks"]');assert.ok(close);close.click();
  assert.equal(menu.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');assert.equal(f.dom.window.document.activeElement,button);
 }finally{f.close();}
});

test('task menu search uses native matches, preserves focus and discards late or dismissed results',async()=>{
  let release!:(v:any)=>void;const f=taskFixture(async()=>({kind:'found',value:[{id:'recent',title:'最近任务'}]}));
  try{
    (f.controller as any).options.taskReader.search=async(q:string)=>q==='旧'?new Promise(r=>release=r):{kind:'found',value:[{id:'older',title:'搜索匹配任务'}]};
    f.openTasks();await tick();
    const input=f.root.querySelector<HTMLInputElement>('[data-recent-task-search]');assert.ok(input);input.focus();
    input.value='旧';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));
    input.value='新';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));release({kind:'found',value:[{id:'late',title:'迟到任务'}]});await tick();
    assert.equal(f.root.querySelector('[data-recent-task-search]'),input);assert.equal(f.dom.window.document.activeElement,input);
    assert.ok(f.root.querySelector('[data-recent-task-menu] [data-task-id="older"]'));assert.equal(f.root.querySelector('[data-recent-task-menu] [data-task-id="late"]'),null);
    input.value='旧';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,220));f.dom.window.document.body.click();release({kind:'found',value:[{id:'hidden',title:'收起后迟到'}]});await tick();
    assert.equal(f.root.querySelector<HTMLElement>('[data-recent-task-menu]')!.hidden,true);assert.equal(f.root.querySelector('[data-task-id="hidden"]'),null);
  }finally{f.close();}
});
test('task menu dismisses on an outside editor click even when the editor stops bubbling',async()=>{
 const f=taskFixture(async()=>({kind:'found',value:[]}));try{
  const button=f.root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]')!,menu=f.root.querySelector<HTMLElement>('[data-recent-task-menu]')!;
  f.openTasks();await tick();assert.equal(menu.hidden,false);
  menu.dispatchEvent(new f.dom.window.Event('pointerdown',{bubbles:true}));assert.equal(menu.hidden,false);
  const editor=f.dom.window.document.querySelector<HTMLElement>('#editor')!;editor.addEventListener('pointerdown',e=>e.stopPropagation());
  editor.dispatchEvent(new f.dom.window.Event('pointerdown',{bubbles:true}));assert.equal(menu.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
  f.openTasks();await tick();f.dom.window.document.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(menu.hidden,true);
 }finally{f.close();}
});
test('task loading cannot reopen a dismissed menu and detached listeners no longer handle clicks',async()=>{
 let release!:(v:any)=>void;const f=taskFixture(()=>new Promise(r=>{release=r;}));try{
  const button=f.root.querySelector<HTMLButtonElement>('[data-work-action="recent-tasks"]')!,menu=f.root.querySelector<HTMLElement>('[data-recent-task-menu]')!;
  f.openTasks();f.dom.window.document.body.click();assert.equal(menu.hidden,true);
  release({kind:'found',value:[{id:'late',title:'迟到任务',completed:false}]});await tick();assert.equal(menu.hidden,true);
  f.controller.detachRoot(f.root);menu.hidden=false;f.dom.window.document.body.click();assert.equal(menu.hidden,false);
 }finally{f.close();}
});
test('Work menu also handles captured editor pointer events and programmatic outside clicks',async()=>{
 const dom=new JSDOM(`<body><main id="editor"></main>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
 const view=new WorkQuickPicker(root,{load:async()=>[],currentDocument:()=>null,currentWork:()=>null,enter:async()=>{},link:async()=>{},create:async()=>{},browse:()=>{},status:()=>{},confirm:()=>false});
 const button=root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!,menu=root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
 button.click();await tick();const editor=dom.window.document.querySelector<HTMLElement>('#editor')!;editor.addEventListener('pointerdown',e=>e.stopPropagation());
 editor.dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));assert.equal(menu.hidden,true);
 button.click();await tick();dom.window.document.body.click();assert.equal(menu.hidden,true);view.dispose();dom.window.close();
});

test('secondary dock tools expose document, search and global task actions and return keyboard focus',()=>{
 const dom=new JSDOM(`<body><main></main>${createChatShell()}</body>`),root=dom.window.document.querySelector<HTMLElement>('.hwb-chat')!;
 const tool=root.querySelector<HTMLButtonElement>('[data-action="dock-tools"]'),menu=root.querySelector<HTMLElement>('[data-dock-tools-menu]');
 assert.ok(tool,'secondary tools trigger');assert.ok(menu);
 const dispose=ui.bindDockTools(root);
 try{
  assert.equal(menu.hidden,true);tool.click();assert.equal(menu.hidden,false);
  const associations=menu.querySelector<HTMLButtonElement>('[data-dock-tab="associations"]')!;
  assert.equal(dom.window.document.activeElement,associations);
  assert.ok(menu.querySelector('[data-dock-tab="knowledge"]'));assert.ok(menu.querySelector('[data-work-action="recent-tasks"]'));
  associations.click();assert.equal(menu.hidden,true);assert.equal(dom.window.document.activeElement,tool);
  tool.click();dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(menu.hidden,true);assert.equal(dom.window.document.activeElement,tool);assert.equal(tool.getAttribute('aria-expanded'),'false');
  tool.click();dom.window.document.querySelector('main')!.dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));assert.equal(menu.hidden,true);
  dispose();tool.click();assert.equal(menu.hidden,true);
 }finally{dispose();dom.window.close();}
});

test('keyboard opening another dialog releases the workspace picker and prevents a late search from stealing focus',async()=>{
 const dom=new JSDOM('<body>'+createChatShell()+'<section role="dialog"><button id="clock">番茄钟</button></section></body>');
 const doc=dom.window.document,root=doc.querySelector<HTMLElement>('.hwb-chat')!;
 let finish!:(items:[])=>void;
 const view=new WorkQuickPicker(root,{load:()=>new Promise(r=>finish=r),currentDocument:()=>null,currentWork:()=>null,enter:async()=>{},link:async()=>{},create:async()=>{},browse:()=>{},status:()=>{},confirm:()=>false});
 try{
   const button=root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!,menu=root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
   button.click();const clock=doc.getElementById('clock')!;clock.focus();finish([]);await tick();
   assert.equal(menu.hidden,true);assert.equal(menu.childElementCount,0);
   assert.equal(doc.activeElement,clock);assert.equal(button.getAttribute('aria-expanded'),'false');
 }finally{view.dispose();dom.window.close();}
});

test('Escape 逐层关闭子菜单，其他弹窗的操作不会传回父菜单',async()=>{
 const f=taskFixture(async()=>({kind:'found',value:[]}));
 try{
   f.openTasks();await tick();
   const doc=f.dom.window.document,outer=f.root.querySelector<HTMLElement>('[data-dock-tools-menu]')!;
   const inner=f.root.querySelector<HTMLElement>('[data-recent-task-menu]')!;
   const esc=()=>doc.activeElement!.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
   const dialog=doc.createElement('section');dialog.setAttribute('aria-modal','true');dialog.setAttribute('role','dialog');
   const accept=doc.createElement('button');dialog.append(accept);doc.body.append(dialog);
   accept.focus();accept.click();assert.equal(esc(),true);assert.equal(doc.activeElement,accept);
   assert.equal(inner.hidden,false);assert.equal(outer.hidden,false);
   dialog.remove();inner.querySelector<HTMLInputElement>('input')!.focus();
   assert.equal(esc(),false);
   assert.equal(inner.hidden,true);assert.equal(outer.hidden,false);
   assert.equal(doc.activeElement,f.root.querySelector('[data-work-action="recent-tasks"]'));
   assert.equal(esc(),false);assert.equal(outer.hidden,true);
   assert.equal(doc.activeElement,f.root.querySelector('[data-action="dock-tools"]'));
 }finally{f.close();}
});

test('对话操作菜单键盘打开后先关闭子菜单，第二次 Esc 才退出外层',async t=>{
 const {bindActionMenu}=await import('../src/work/action-menu.ts');
 const {bindDismissibleMenu}=await import('../src/work/dismissible-menu.ts');
 const dom=new JSDOM('<main><button>工具</button><section><details><summary>管理对话</summary><div><button disabled>禁用</button><button>归档</button></div></details></section></main>');
 const doc=dom.window.document,outer=doc.querySelector('section')!,summary=doc.querySelector('summary')!,details=doc.querySelector('details')!;
 const quit=bindDismissibleMenu(doc.querySelector('main'),outer,doc.querySelector('button'),()=>{outer.hidden=true;});
 const stop=bindActionMenu(details);
 t.after(()=>{stop();quit();dom.window.close();});
 summary.focus();summary.click();await tick();
 const esc=()=>doc.activeElement!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 assert.equal(doc.activeElement,details.querySelector('button:enabled'));
 esc();assert.equal(outer.hidden,false);assert.equal(details.open,false);assert.equal(doc.activeElement,summary);
 esc();assert.equal(outer.hidden,true);
});
