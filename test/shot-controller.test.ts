import {billingFixture} from './helpers/todo-billing.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {ScreenshotController,shortcut} from '../src/screenshot/controller.ts';
import type {AiChoice} from '../src/todos/assistant.ts';
import {TodoService,type TodoState} from '../src/todos/service.ts';
import type {NativeTodo} from '../src/todos/types.ts';

const png=readFileSync('test/fixtures/shot-ocr.png','base64');
const choice:AiChoice={kind:'api',key:'a'.repeat(64),label:'当前模型',billing:'plan'};
const inbox={id:'20260101120000-0000000',box:'20260101120000-0000001',title:'收集箱'};
const projects=[{id:'20260101120000-0000002',name:'财务',group:'工作'}];
function setup(){
  const dom=new JSDOM('<section></section>',{url:'http://localhost:6806/stage/build/app/'});
  const win=dom.window as any,host=win.document.querySelector('section') as HTMLElement;
  const frames:any[]=[],keys:string[]=[],calls:string[]=[];
  const journal=new Map<string,string>(),created:NativeTodo[]=[],viewed:string[]=[];
  let state:TodoState={schema:1,inbox,items:{},scopes:[]};
  const service=new TodoService({
    loadData:()=>structuredClone(state),saveData:(_name:string,value:unknown)=>{state=structuredClone(value) as TodoState}
  },{
    async notebooks(){throw Error()},async document(id:string){return id===inbox.id?inbox:null},async createInbox(){throw Error()},async toggle(){throw Error()},
    async list(){return created},
    async get(id:string){return created.find(t=>t.id===id)??null},
    async create(rootId:string,title:string,box:string){
      const task={id:'20260101120000-100000'+created.length,rootId,title,box,updated:'20260101120000',done:false};
      created.push(task);
      return task;
    }
  });
  let send:(v:any)=>void=()=>{},vision='unknown';
  const binding={close(){calls.push('close')},update(_id:string,m:object){frames.push(m)},
    async load(key:string){return journal.get(key)??null},
    async reserve(key:string,value:string){if(journal.has(key))throw Error();journal.set(key,value)},
    async ocr(){calls.push('ocr');return {text:'财务项目交付统计表'}}};
  win.siyuan={config:{system:{workspaceDir:'workspace'}}};
  win.require=(name:string)=>name==='process'?{platform:'win32'}:name==='path'?{join:(...v:string[])=>v.join('/')}:
    {getCurrentWebContents:()=>({id:1,getURL:()=>win.location.href}),require:()=>({
      install(id:number,key:string,scope:string,cb:typeof send){
        if(key==='Ctrl+Alt+R')throw Error('CONFLICT');keys.push(key);send=cb;return binding;
      }
    })};
  const options={name:'siyuan-ai-collab',window:win,assistant:()=>({
    catalog:async()=>[choice],screenshotModel:async()=>({connectionId:choice.key,modelId:'alias',protocol:'host-text',vision}),
    screenshotTurn:async(_choice:unknown,r:any,image:string)=>{
      calls.push(r.kind);assert.ok(!r.system.includes(projects[0].id));
      if(r.kind==='vision'){assert.equal(image,png);throw Object.assign(Error(),{code:'VISION_UNSUPPORTED'})}
      assert.equal(image,'');
      return JSON.stringify({tasks:[{title:'交付统计表',plannedDate:'2034-11-18',evidence:'财务项目交付统计表',
        projectId:projects[0].id,category:'工作',note:'模型备注'}]});
    }
  }),projects:async()=>projects,tags:async()=>['工作'],service,report:()=>{},changed:()=>{calls.push('changed')},
    tagColor:(_name:string)=>'#4779df',manageTags:async()=>{calls.push('manageTags')},
    checkTag:async(tag:string)=>{calls.push('check:'+tag)},openTask:async(id:string)=>{viewed.push(id)}};
  const create=()=>new ScreenshotController(options as any);
  return {create,host,dom,keys,calls,frames,options,journal,created,viewed,
    emit:(msg:object)=>send({id:'capture-1',...msg}),enableVision:()=>vision='yes'};
}
const tick=()=>new Promise(resolve=>setTimeout(resolve,20));
test('opt-in only, saved binding released, same model OCR fallback and explicit project selection only', async t=>{
  const f=setup(),shot=f.create();
  t.after(()=>{shot.dispose();f.dom.window.close()});
  shot.start();
  assert.equal(f.keys.length,0);
  const unmount=shot.mount(f.host);
  const q=(name:string)=>f.host.querySelector<HTMLInputElement>('[data-shot="'+name+'"]')!;
  q('enabled').click();await tick();
  q('model').querySelector('button')!.click();await tick();q('model').querySelector<HTMLButtonElement>('[role=option]')!.click();
  q('save').click();await tick();
  assert.deepEqual(f.keys,['Ctrl+Alt+T']);
  f.enableVision();
  f.emit({type:'capture',png});await tick();
  assert.deepEqual(f.calls,['vision','ocr','ocr']);
  const review=f.frames.at(-1);
  assert.equal(review.type,'review');
  assert.equal(review.rows[0].plannedDate,null);
  assert.equal(review.rows[0].projectId,null);
  assert.ok(!review.rows[0].category&&!review.rows[0].note);
  f.emit({type:'cancel'});
  f.emit({type:'confirm',rows:review.rows.map((r:any)=>({...r,approved:true}))});
  await tick();
  assert.equal(f.created.length+f.journal.size,0);
  unmount();shot.dispose();
  assert.equal(f.calls.at(-1),'close');
  const after=f.create();after.start();await tick();assert.equal(f.keys.length,2);
  after.mount(f.host);q('enabled').click();assert.equal(f.calls.filter(c=>c==='close').length,2);
  after.dispose();
});
async function begin(t:test.TestContext,f:ReturnType<typeof setup>){
  const shot=f.create();
  shot.start();const unmount=shot.mount(f.host);
  t.after(()=>{unmount();shot.dispose();f.dom.window.close();});
  const click=(selector:string)=>f.host.querySelector<HTMLButtonElement>(selector)!.click();
  click('[data-shot=enabled]');click('.dx-trigger');await tick();
  click('[role=option]');click('[data-shot=save]');await tick();
  f.emit({type:'capture',png});await tick();
  return unmount;
}
test('批量只添加勾选的任务，默认不分配，手选项目、标签和备注可回读，设置打开和关闭后都只能查看已核实的任务',async t=>{
  const f=setup(),assistant=f.options.assistant();
  assistant.screenshotTurn=async()=>JSON.stringify({tasks:['交付','统计表','财务'].map(title=>({
    title,evidence:'财务项目交付统计表',projectId:projects[0].id,note:'自动备注'
  }))});
  f.options.assistant=()=>assistant;
  const closeSettings=await begin(t,f);
  const review=f.frames.at(-1);
  assert.equal(review.type,'review');
  assert.deepEqual(review.tags,['工作']);
  const [first,second,third]=review.rows;
  const rows=[{...first,approved:true},{...second,approved:true,projectId:projects[0].id,category:'工作',
    title:'确认'.repeat(90),note:'手写备注'},{...third,approved:false}];
  f.emit({type:'confirm',rows});f.emit({type:'confirm',rows});await tick();
  assert.deepEqual(f.created.map(t=>t.title),['交付',rows[1].title]);
  const [a,b]=f.created;
  const {items}=await f.options.service.read();
  assert.equal(items[a.id]?.workId,undefined);assert.equal(items[a.id]?.note,undefined);
  assert.equal(items[b.id].workId,projects[0].id);
  assert.equal(items[b.id].category,'工作');assert.equal(items[b.id].note,'手写备注');
  assert.equal(f.calls.filter(c=>c==='changed').length,1);
  assert.equal(f.calls.filter(c=>c==='check:工作').length,1);
  const result=f.frames.at(-1);
  assert.match(result.title,/已添加 2 项/);
  assert.deepEqual(result.receipts.map((r:any)=>r.id),[a.id,b.id]);
  assert.deepEqual(result.receipts.map((r:any)=>r.destination),['已添加到「收集箱（未分配）」 · 无标签','已添加到「财务」 · #工作']);
  assert.ok(!JSON.stringify([...f.journal]).includes('手写备注'));
  f.emit({type:'view',taskId:inbox.id});f.emit({type:'view',taskId:b.id,id:'expired'});
  assert.deepEqual(f.viewed,[]);
  f.emit({type:'view',taskId:b.id});await tick();
  closeSettings();
  f.emit({type:'view',taskId:a.id});await tick();
  f.emit({type:'cancel'});f.emit({type:'view',taskId:a.id});
  assert.deepEqual(f.viewed,[b.id,a.id]);
});
test('查看截图回执失败只重试打开，连按、取消或过期结果都不会重写任务或关闭其他回执',async t=>{
  const f=setup();
  await begin(t,f);
  const rows=f.frames.at(-1).rows.map((row:any)=>({...row,approved:true,category:'工作'}));
  f.emit({type:'confirm',rows});await tick();
  const [task]=f.created,view={type:'view',taskId:task.id};
  let done!:()=>void;
  f.options.openTask=async id=>{
    f.viewed.push(id);
    await new Promise<void>(resolve=>{done=resolve});
    if(f.viewed.length!==2)throw Error('模拟打开失败');
  };
  f.emit(view);f.emit(view);
  assert.deepEqual(f.viewed,[task.id]);
  done();await tick();
  assert.deepEqual(f.frames.at(-1),{type:'view-result',taskId:task.id,failed:true});
  f.emit(view);done();await tick();
  assert.deepEqual(f.frames.at(-1),{type:'view-result',taskId:task.id,failed:false});
  const frames=f.frames.length;
  f.emit(view);f.emit({type:'cancel'});done();await tick();
  assert.equal(f.frames.length,frames);
  assert.equal(f.viewed.length,3);
  assert.equal(f.created.length,1);
  assert.equal(f.calls.filter(c=>c==='changed').length,1);
});
test('旧窗口已选标签失效时不写入，可保留本次核对内容重新选择',async t=>{
  const f=setup();
  await begin(t,f);
  const [row]=f.frames.at(-1).rows;
  f.options.tags=async()=>['已更名'];
  const confirm=(category:string)=>f.emit({type:'confirm',rows:[{...row,category,approved:true}]});
  confirm('工作');await tick();
  assert.equal(f.frames.at(-1).type,'invalid');
  assert.deepEqual(f.frames.at(-1).tags,['已更名']);
  assert.equal(f.created.length+f.journal.size,0);
  confirm('已更名');await tick();
  assert.equal(f.created.length,1);
  assert.equal((await f.options.service.read()).items[f.created[0].id].category,'已更名');
});
test('管理标签时暂停确认，只更新当前截图的标签目录和颜色，不再发起识别',async t=>{
  const f=setup();
  let finish:()=>void=()=>{};
  f.options.manageTags=async()=>{f.calls.push('manage');await new Promise<void>(resolve=>{finish=resolve;})};
  await begin(t,f);
  const original=f.frames.at(-1);
  assert.equal(original.canManageTags,true);assert.deepEqual(original.tagColors,['#4779df']);
  const confirm=()=>f.emit({type:'confirm',rows:[{...original.rows[0],category:'新建',approved:true}]});
  f.emit({type:'manageTags'});f.emit({type:'manageTags'});confirm();await tick();
  assert.equal(f.frames.at(-1),original);assert.equal(f.created.length+f.journal.size,0);
  f.options.tags=async()=>['工作','新建'];
  f.options.tagColor=name=>name==='新建'?'#778899':'#123456';
  finish();await tick();
  assert.equal(f.frames.at(-1).type,'tags');assert.deepEqual(f.frames.at(-1).tags,['工作','新建']);
  assert.deepEqual(f.frames.at(-1).tagColors,['#123456','#778899']);
  assert.deepEqual(f.calls,['ocr','ocr','manage']);
  confirm();await tick();
  assert.equal((await f.options.service.read()).items[f.created[0].id].category,'新建');
});
test('管理标签失败可返回审阅，取消后的迟到回调不会恢复窗口或创建任务',async t=>{
  const f=setup();
  f.options.manageTags=async()=>{throw Error()};
  await begin(t,f);
  f.emit({type:'manageTags'});await tick();
  const failed=f.frames.at(-1);
  assert.equal(failed.type,'tags');assert.match(failed.message,/无法刷新/);
  f.options.manageTags=async()=>{};
  f.emit({type:'manageTags'});f.emit({type:'cancel'});await tick();
  assert.equal(f.frames.at(-1),failed);assert.equal(f.created.length+f.journal.size,0);
});
test('识图未获授权时停止，不调用其他模型、OCR 或项目和标签目录',async t=>{
  const f=setup(),assistant=f.options.assistant();
  f.enableVision();
  assistant.screenshotTurn=async(c,r)=>{
    f.calls.push(r.kind+':'+(c as typeof choice).key);
    throw Object.assign(Error(),{code:'model_chat_auth'});
  };
  f.options.assistant=()=>assistant;
  f.options.projects=async()=>{f.calls.push('projects');return []};
  f.options.tags=async()=>{f.calls.push('tags');return []};
  await begin(t,f);
  assert.deepEqual(f.calls,['vision:'+choice.key]);
  assert.equal(f.frames.at(-1).type,'result');
  assert.equal(f.created.length+f.journal.size,0);
});
test('核对时同一连接的计费标记变化，停止添加并提示重新选择',async t=>{
  const f=setup(),assistant=f.options.assistant();
  let metered=false;
  assistant.catalog=async()=>{
    return [{...choice,billing:metered?'metered':'plan'}];
  };
  f.options.assistant=()=>assistant;
  await begin(t,f);
  metered=true;
  f.emit({type:'confirm',rows:[{...f.frames.at(-1).rows[0],approved:true}]});await tick();
  assert.match(f.frames.at(-1).message,/重新选择/);
  assert.equal(f.created.length+f.journal.size,0);
});
test('shortcut capture rejects reserved and unmodified keys',()=>{
  const key=(code:string,mods={})=>shortcut({code,ctrlKey:true,...mods} as KeyboardEvent);
  assert.equal(key('KeyT',{altKey:true}),'Ctrl+Alt+T');
  for(const k of ['KeyC','KeyV','KeyX','KeyS','F4','Delete'])assert.equal(key(k),'');
  assert.equal(key('KeyT',{altKey:true,metaKey:true}),'');
  assert.equal(key('KeyT',{altKey:true,isComposing:true}),'');
});

test('global registration conflict releases old key and allows a corrected recording, Escape cancels recording',async t=>{
  const f=setup(),shot=f.create();
  t.after(()=>{shot.dispose();f.dom.window.close()});
  shot.start();shot.mount(f.host);
  const q=(name:string)=>f.host.querySelector<HTMLInputElement>('[data-shot="'+name+'"]')!;
  q('enabled').click();await tick();q('model').querySelector('button')!.click();await tick();q('model').querySelector<HTMLButtonElement>('[role=option]')!.click();
  q('save').click();await tick();
  function record(key:string){
    q('record').click();
    q('record').dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key,code:'Key'+key,altKey:true,ctrlKey:true,bubbles:true}));
  }
  record('Escape');assert.equal(q('key').textContent,'Ctrl + Alt + T');
  record('R');q('save').click();await tick();
  assert.equal(q('enabled').checked,false);assert.equal(q('fields').hidden,false);
  assert.equal(q('key').textContent,'Ctrl + Alt + R');
  assert.match(q('status').textContent!,/占用/);
  assert.deepEqual(f.calls,['close']);
  record('P');q('save').click();await tick();
  assert.equal(q('enabled').checked,true);
  assert.deepEqual(f.keys,['Ctrl+Alt+T','Ctrl+Alt+P']);
  f.emit({type:'capture',png});f.emit({type:'cancel'});await tick();
  assert.ok(!f.calls.includes('ocr')&&!f.calls.includes('vision'));
  assert.ok(!f.frames.some(x=>x.type==='review'));
});

test('截图模型消失时禁止保存，重开目录和同名备选都不能自动改写原设置',async t=>{
  const f=setup(),shot=f.create();
  const assistant=f.options.assistant();
  f.options.assistant=()=>assistant;
  shot.start();const unmount=shot.mount(f.host);
  t.after(()=>{unmount();shot.dispose();f.dom.window.close();});
  const button=(q:string)=>f.host.querySelector<HTMLButtonElement>(q)!;
  const open=async()=>{button('.dx-trigger').click();await tick();};
  button('[data-shot=enabled]').click();await open();
  button('[role=option]').click();const save=button('[data-shot=save]');save.click();await tick();
  const before=JSON.stringify(f.dom.window.localStorage);
  assert.equal(f.keys.length,1);
  const prior=assistant.catalog;
  assistant.catalog=async()=>[{...choice,key:'b'.repeat(64)}];
  await open();
  assert.equal(save.disabled,true);assert.match(button('.dx-warning').textContent!,/不可用/);
  save.click();assert.equal(f.keys.length,1);
  assert.equal(JSON.stringify(f.dom.window.localStorage),before);
  button('.dx-trigger').click();
  assistant.catalog=prior;
  await open();assert.equal(save.disabled,true);
  button('[role=option]').click();assert.equal(save.disabled,false);
  assert.equal(JSON.stringify(f.dom.window.localStorage),before);
});

test('未设置或不可读的收集箱禁止注册，快捷截图可直达收集箱设置，绝不自动创建',async t=>{
  const {SettingsDialog}=await import('../src/work/settings-dialog.ts');
  for(const missing of [true,false]){
    const f=setup(),shot=f.create(),doc=f.host.ownerDocument;
    let created=0;
    if(missing)f.options.service.read=async()=>({schema:1,items:{},scopes:[]});
    else f.options.service.kernel.document=async()=>null;
    f.options.service.kernel.createInbox=async()=>{created++;return inbox;};
    const dialog=new SettingsDialog(doc,{
      bridgeUrl:()=>'',bridgeStatus:()=>'',save:async()=>{},listNotebooks:async()=>[{id:inbox.box,name:'测试'}],
      saveDefaultNotebook:async()=>{},inboxNotebook:async()=>({created:false}),createInbox:async()=>{created++;return inbox.box;},
      mountScreenshot:(host,openInbox)=>shot.mount(host,openInbox)
    });
    t.after(()=>{dialog.dispose();shot.dispose();f.dom.window.close();});
    shot.start();dialog.open(f.host,'shot');await tick();
    const q=(name:string)=>doc.querySelector<HTMLInputElement>('[data-shot="'+name+'"]')!;
    q('enabled').click();await tick();
    assert.equal(q('enabled').checked,false);assert.match(q('status').textContent!,/收集箱/);
    assert.deepEqual(f.keys,[]);assert.equal(q('inbox').hidden,false);
    q('inbox').click();await tick();
    assert.equal(doc.querySelector<HTMLElement>('[data-settings-pane=work]')!.hidden,false);
    assert.equal(doc.activeElement,doc.querySelector('[data-setting=taskNotebook]'));
    assert.equal(created,0);
  }
});

test('截图选择保存并恢复原额度，旧记录不激活，刷新目录不自动同意变更',async t=>{
  const f=setup(),shot=f.create(),assistant=f.options.assistant();
  let billing:AiChoice['billing']='plan';
  assistant.catalog=async()=>[{...choice,billing}];
  f.options.assistant=()=>assistant;
  const storage=f.dom.window.localStorage;
  shot.start();const unmount=shot.mount(f.host);
  const q=(selector:string)=>f.host.querySelector<HTMLInputElement>(selector)!;
  t.after(()=>{shot.dispose();f.dom.window.close();});
  q('[data-shot=enabled]').click();await tick();q('.dx-trigger').click();await tick();
  q('[role=option]').click();q('[data-shot=save]').click();await tick();
  const key=storage.key(0)!;
  const pref=JSON.parse(storage.getItem(key)!);
  assert.equal(pref.choice.billing,'plan');unmount();shot.dispose();
  billing='metered';
  const restored=f.create();restored.start();await tick();
  const close=restored.mount(f.host);
  q('.dx-trigger').click();await tick();
  assert.match(q('.dx-warning').textContent!,/重新选择/);assert.ok(q('[data-shot=save]').disabled);
  assert.deepEqual(JSON.parse(storage.getItem(key)!),pref);
  close();restored.dispose();
  delete pref.choice.billing;
  storage.setItem(key,JSON.stringify(pref));const previous=f.keys.length;
  const legacy=f.create();legacy.start();await tick();legacy.mount(f.host);
  assert.equal(f.keys.length,previous);assert.equal(q('[data-shot=enabled]').checked,false);
  assert.match(q('[data-shot=status]').textContent!,/重新选择/);
  assert.equal(JSON.parse(storage.getItem(key)!).choice.label,choice.label);
  legacy.dispose();
});

test('已启用的截图跨恢复发现按量变更，停止识图和 OCR，关闭提示后保持暂停至用户重选',async t=>{
  const {state,assistant}=billingFixture(t,inbox.id),f=setup();
  Object.assign(f.options,{assistant});
  const until=async(ready:()=>boolean)=>{
    for(let i=0;i<100&&!ready();i++)await tick();
    assert.ok(ready());
  };
  const first=f.create();first.start();const close=first.mount(f.host);
  const button=(q:string)=>f.host.querySelector<HTMLButtonElement>(q)!;
  button('[data-shot=enabled]').click();await tick();button('.dx-trigger').click();await until(()=>!!button('[role=option]'));
  button('[role=option]').click();button('[data-shot=save]').click();await tick();
  close();first.dispose();state.billing='metered';
  const before=f.create();before.start();await tick();
  f.emit({type:'capture',png});await until(()=>f.frames.at(-1)?.type==='result');
  assert.match(f.frames.at(-1).message,/重新选择/);assert.deepEqual(state.requests,[]);
  assert.ok(!f.calls.includes('ocr'));assert.equal(f.created.length,0);
  f.emit({type:'cancel'});before.dispose();
  const next=f.create();t.after(()=>{next.dispose();f.dom.window.close();});
  next.start();await tick();next.mount(f.host);
  assert.equal(f.keys.length,2);
  assert.equal(f.host.querySelector<HTMLInputElement>('[data-shot=enabled]')!.checked,false);
  button('[data-shot=enabled]').click();await tick();
  assert.equal(button('[data-shot=save]').disabled,true);
  button('.dx-trigger').click();await until(()=>!!button('[role=option]'));button('[role=option]').click();button('[data-shot=save]').click();await tick();
  assert.equal(f.keys.length,3);
  state.answer=JSON.stringify({tasks:[]});f.emit({type:'capture',png});await until(()=>state.requests.length===2);
  assert.deepEqual(state.requests,['/model-chat/image-capability','/model-chat/image']);
});

test('保存时再次检查收集箱，关闭设置或取消启用后，迟到的核对结果不能注册新键',async t=>{
  for(const mode of ['unmount','disable','missing']){
    const f=setup(),shot=f.create();
    t.after(()=>{shot.dispose();f.dom.window.close();});
    shot.start();const unmount=shot.mount(f.host);
    const click=(q:string)=>f.host.querySelector<HTMLButtonElement>(q)!.click();
    click('[data-shot=enabled]');await tick();click('.dx-trigger');await tick();click('[role=option]');
    let release!:()=>void;
    const delayed=new Promise<void>(r=>release=r);
    f.options.service.kernel.document=async()=>{await delayed;return mode==='missing'?null:inbox;};
    click('[data-shot=save]');
    if(mode==='unmount')unmount();
    if(mode==='disable')click('[data-shot=enabled]');
    release();await tick();
    assert.deepEqual(f.keys,[]);assert.equal(f.created.length,0);
    if(mode==='missing')assert.match(f.host.querySelector('[data-shot=status]')!.textContent!,/收集箱/);
  }
});
