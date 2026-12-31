import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,mkdir,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {Worker} from 'node:worker_threads';
import {createRequire} from 'node:module';
import {JSDOM} from 'jsdom';
// @ts-expect-error Native packaging entry
import {buildShot} from '../scripts/shot/build.mjs';

test('offline Chinese and English OCR runs from packaged files only, with network disabled', {timeout:60000}, async t=>{
  const dest=await mkdtemp(join(tmpdir(),'shot-runtime-'));
  t.after(()=>rm(dest,{recursive:true,force:true}));
  const plugin=new Map<string,Buffer>();
  const inputs:string[]=await buildShot(process.cwd(),plugin);
  assert.ok(inputs.some(v=>v.endsWith('tesseract-core-lstm.js')));
  assert.ok(plugin.has('screenshot/tesseract-core-lstm.wasm'));
  assert.ok(!inputs.some(v=>v.includes('node-fetch/')));
  for(const [name,data] of plugin){
    const file=join(dest,name);
    await mkdir(dirname(file),{recursive:true});await writeFile(file,data);
  }
  const worker=new Worker(join(dest,'screenshot','ocr.cjs'),{workerData:await readFile('test/fixtures/shot-ocr.png'),execArgv:[]});
  t.after(async()=>{await worker.terminate()});
  const result=await new Promise<{text:string}>((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject)});
  assert.match(result.text,/TEST TASK/i);
  assert.match(result.text.replace(/\s/g,''),/提交统计表/);
  assert.match(result.text.replace(/\s/g,''),/整理培训名单/);
});

// @ts-expect-error Electron main process module with injected native handles in these tests.
import {attach,region,corner,journal,validCombo} from '../scripts/shot/desktop.cjs';
import {EventEmitter} from 'node:events';
test('global shortcut is exclusive, does not steal another owner and cleans up on navigation or quit',()=>{
  const app=new EventEmitter(),owner=new EventEmitter();
  const bindings=new Map<string,()=>void>();
  const unregister=(key:string)=>bindings.delete(key);
  const mock={app,webContents:{fromId:()=>owner},globalShortcut:{
    isRegistered:(key:string)=>bindings.has(key),unregister,
    register(key:string,cb:()=>void){if(key==='Ctrl+Alt+R')return false;bindings.set(key,cb);return true}
  }};
  const combo='Ctrl+Alt+T';
  for(const k of ['Ctrl+C','Ctrl+V','Ctrl+X','Ctrl+S','Alt+F4','Super+L','Win+Shift+S','A','Ctrl+A','Shift+T','Alt+Tab','Ctrl+Alt+Delete'])
    assert.equal(validCombo(k),false,k);
  const bind=(k:string)=>attach(mock,8,k,()=>{});
  const first=bind(combo);
  assert.equal(bindings.size,1);
  assert.throws(()=>bind(combo),/CONFLICT/);
  assert.throws(()=>bind('Ctrl+Alt+R'),/CONFLICT/);
  assert.equal(bindings.size,1);
  owner.emit('did-start-navigation',{},'http://localhost',false,true);
  assert.equal(bindings.size,0);
  const other=bind(combo);first.close();
  assert.equal(bindings.size,1);
  app.emit('will-quit');other.close();
  assert.equal(bindings.size,0);
  assert.equal(owner.listenerCount('destroyed'),0);
  assert.equal(app.listenerCount('before-quit'),0);
});
test('physical crop is clipped to the selected display, popup stays inside its work area',()=>{
  const display={bounds:{x:-1440,y:-50,width:1440,height:960},workArea:{x:-1440,y:-50,width:1440,height:900},scaleFactor:1.5};
  const screen={dipToScreenPoint:()=>({x:-2160,y:-75})};
  assert.deepEqual(region(screen,display,{x:100,y:10,width:150,height:90}),{x:-2010,y:-60,width:225,height:135});
  assert.throws(()=>region(screen,display,{x:1400,y:0,width:300,height:300}));
  assert.throws(()=>region(screen,display,{x:1,y:1,width:1,height:1}));
  const rect=corner(display.workArea,500);
  assert.ok(rect.x+rect.width<0&&rect.x>=-1440&&rect.y+rect.height<850);
});
test('打包后的独立窗口支持副屏框选、批量核对、过期标签重选和逐项回执', {timeout:15000},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'shot-popup-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const files=new Map<string,Buffer>(),desktop=join(dir,'desktop.cjs');
  await buildShot(process.cwd(),files);await writeFile(desktop,files.get('screenshot/desktop.cjs')!);
  const packaged=createRequire(import.meta.url)(desktop);
  const windows:Popup[]=[],events:any[]=[];
  class Popup extends EventEmitter{
    dom=new JSDOM('<body></body>',{runScripts:'outside-only'});
    webContents=Object.assign(new EventEmitter(),{setWindowOpenHandler(){},
      executeJavaScript:async(code:string)=>this.dom.window.eval(code)});
    focused=false;closed=false;visible=false;
    constructor(){super();windows.push(this)}
    async loadURL(){} setBounds(){} setAlwaysOnTop(){} show(){this.visible=true} showInactive(){} hide(){this.visible=false}
    focus(){this.focused=true}
    isDestroyed(){return this.closed}
    destroy(){this.closed=true;this.dom.window.close();this.emit('closed')}
  }
  const displays=[{id:1,x:0,y:0,scaleFactor:1},{id:2,x:-1280,y:-100,scaleFactor:1.25}].map(d=>{
    const bounds={x:d.x,y:d.y,width:1280,height:960};
    return {...d,bounds,workArea:bounds};
  });
  const screen=Object.assign(new EventEmitter(),{getAllDisplays:()=>displays,getCursorScreenPoint:()=>({x:-10,y:100}),
    getDisplayNearestPoint:()=>displays[1],dipToScreenPoint:()=>({x:-1600,y:-125})});
  let trigger:()=>Promise<void>,captured:(id:string)=>void,crop:unknown;
  const session=new Promise<string>(resolve=>{captured=resolve});
  let ownerFocused=0;
  const owner=Object.assign(new EventEmitter(),{getOwnerBrowserWindow:()=>({
    isDestroyed:()=>false,show(){},focus(){ownerFocused++}
  })});
  const port=packaged.attach({app:new EventEmitter(),webContents:{fromId:()=>owner},BrowserWindow:Popup,screen,
    globalShortcut:{isRegistered:()=>false,register(_key:string,fn:typeof trigger){trigger=fn;return true},unregister(){}}
  },1,'Ctrl+Alt+T',(e:any)=>{events.push(e);if(e.type==='capture')captured(e.id)},
  async(rect:unknown)=>{crop=rect;return readFile('test/fixtures/shot-ocr.png')});
  t.after(()=>port.close());
  await Promise.all([trigger!(),trigger!()]);
  assert.equal(windows.length,2);assert.ok(windows[1].focused);
  const overlay=windows[1].dom.window.document.body as any;
  overlay.setPointerCapture=()=>{};
  overlay.onpointerdown({target:overlay,button:0,pointerId:1,clientX:10,clientY:20});
  overlay.onpointerup({clientX:210,clientY:140});
  const id=await session;
  assert.deepEqual(crop,{x:-1587,y:-100,width:250,height:150});
  const win=windows[2].dom.window,doc=win.document;
  const row={id:'1',title:'统计表',evidence:'财务项目<img src="any">',projectId:'finance',category:'工作'};
  port.update(id,{type:'review',title:'两项任务',unassigned:'收集箱（未分配）',rows:[row,{...row,id:'2'}],
    projects:[{id:'finance',name:'财务'}],tags:['工作','新标签'],tagColors:['#4888ff','#447755'],canManageTags:true});
  const [first,second]=doc.querySelectorAll<HTMLElement>('[data-task-create]');
  assert.deepEqual(Array.from(first.querySelectorAll('label [aria-label]'),e=>e.getAttribute('aria-label')),
    ['任务名称','所属项目','任务标签','计划日期','开始时间','截止日期','截止时间','备注']);
  assert.equal(doc.querySelector('img'),null);
  assert.deepEqual(Array.from(doc.querySelectorAll<HTMLInputElement>('select,[name=category]'),el=>el.value),['','','','']);
  const tag=first.querySelector<HTMLButtonElement>('[name=category]')!,note=first.querySelector('textarea')!;
  const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
  note.value='手写备注';
  note.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  second.querySelector<HTMLInputElement>('[type=checkbox]')!.click();
  assert.equal(doc.querySelector('dialog'),null);
  tag.click();
  const search=doc.querySelector<HTMLInputElement>('dialog input')!;
  search.value='作';search.dispatchEvent(new win.Event('input'));
  const matches=doc.querySelectorAll<HTMLButtonElement>('dialog .tags button');
  assert.equal(matches.length,1);assert.equal(matches[0].textContent,'#工作');
  assert.equal(matches[0].style.getPropertyValue('--tag-color'),'#4888ff');
  matches[0].click();assert.equal(tag.value,'工作');
  tag.click();doc.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));
  assert.equal(doc.querySelector('dialog'),null);
  tag.click();doc.querySelector<HTMLButtonElement>('[data-manage-tags]')!.click();await tick();
  assert.equal(windows[2].visible,false);assert.equal(ownerFocused,1);
  assert.deepEqual(events.at(-1),{type:'manageTags',id});
  port.update(id,{type:'tags',tags:['工作','生活'],tagColors:['#663399','#987654']});
  assert.equal(windows[2].visible,true);assert.ok(windows[2].focused);
  assert.equal(tag.value,'工作');assert.equal(tag.style.getPropertyValue('--tag-color'),'#663399');
  assert.equal(note.value,'手写备注');
  tag.click();
  assert.deepEqual(Array.from(doc.querySelectorAll('dialog .tags button'),b=>b.textContent),['#工作','#生活']);
  doc.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Escape'}));
  const [cancel,add]=doc.querySelectorAll<HTMLButtonElement>('footer button');
  assert.equal(cancel.textContent,'取消');assert.equal(add.textContent,'添加');assert.equal(add.disabled,false);
  add.click();add.click();await tick();
  assert.deepEqual(events.map(e=>e.type),['capture','manageTags','confirm']);
  assert.equal(events.at(-1).rows[1].approved,false);
  port.update(id,{type:'invalid',message:'标签已变更',tags:['新标签']});
  assert.ok(add.disabled);assert.equal(note.value,'手写备注');
  tag.click();doc.querySelector<HTMLButtonElement>('dialog .tags button')!.click();
  assert.equal(add.disabled,false);
  first.querySelector<HTMLInputElement>('[data-title]')!.dispatchEvent(new win.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
  await tick();
  assert.equal(events.at(-1).rows[0].category,'新标签');assert.equal(events.at(-1).rows[0].projectId,null);
  port.update(id,{type:'result',title:'已添加 1 项',receipts:[{id:'verified',title:'统计表',destination:'收集箱'}]});
  const view=doc.querySelector<HTMLButtonElement>('[data-view-task=verified]')!;
  assert.equal(view.textContent,'查看任务');
  view.focus();view.click();view.click();await tick();
  assert.deepEqual(events.at(-1),{type:'view',id,taskId:'verified'});
  assert.equal(view.textContent,'查看中…');
  assert.equal(view.getAttribute('aria-disabled'),'true');
  port.update(id,{type:'view-result',taskId:'unverified',failed:true});
  assert.equal(view.textContent,'查看中…');
  port.update(id,{type:'view-result',taskId:'verified',failed:true});
  assert.equal(view.textContent,'暂时无法查看，请重试');
  assert.equal(doc.activeElement,view);
  view.click();await tick();
  assert.deepEqual(events.at(-1),{type:'view',id,taskId:'verified'});
  port.update(id,{type:'view-result',taskId:'verified',failed:false});
  assert.equal(view.textContent,'查看任务');
  assert.equal(view.hasAttribute('aria-disabled'),false);
  await trigger!();assert.equal(windows.length,5);assert.ok(windows[2].closed);
  const latest=windows[4].dom.window;
  latest.document.dispatchEvent(new latest.KeyboardEvent('keydown',{key:'Escape'}));await tick();
  assert.ok(windows.every(w=>w.closed));
  assert.deepEqual(events.map(e=>e.type),['capture','manageTags','confirm','confirm','view','view','cancel','cancel']);
});
test('journal writes exclusive, durable claims across two instances and refuses unsafe keys',async t=>{
  const dest=await mkdtemp(join(tmpdir(),'shot-claim-'));
  t.after(()=>rm(dest,{recursive:true,force:true}));
  const key='a'.repeat(64),value='b'.repeat(64);
  const a=journal(dest),b=journal(dest);
  assert.equal(await a.load(key),null);
  const both=await Promise.allSettled([a.reserve(key,value),b.reserve(key,value)]);
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(await journal(dest).load(key),value);
  await assert.rejects(a.load('../file'));
  await assert.rejects(b.reserve(key,'私密文本'));
});
