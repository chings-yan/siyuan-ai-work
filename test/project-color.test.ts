import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {markPluginRoot} from '../src/plugin-identity.ts';
import {ProjectColors,projectStyle} from '../src/work/project-color.ts';
import {WorkPage} from '../src/work/page.ts';

const id='20261201000000-aaaaaaa',other='20261201000000-bbbbbbb';
const tick=()=>new Promise<void>(done=>setImmediate(done));
function fixture(){
  const dom=new JSDOM('<main></main><section></section>',{pretendToBeVisual:true});
  const doc=dom.window.document,root=doc.querySelector('main')!;
  markPluginRoot(root,'test');markPluginRoot(doc.querySelector('section')!,'test');
  const db={reads:0,writes:0,data:undefined as any,fail:false,
    loadData(){this.reads++;return structuredClone(this.data);},
    saveData(_:string,next:unknown){if(this.fail)throw Error('private');this.writes++;this.data=structuredClone(next);}};
  const colors=new ProjectColors(db,'test');
  return {dom,doc,root,db,colors};
}

test('项目配色按需读取，严格校验、自定义与自动均持久化，多个入口不重复读，也不触碰其他插件',async t=>{
  const {dom,doc,db,colors}=fixture();
  t.after(()=>{colors.dispose();dom.window.close();});
  const secondWindow=new JSDOM('<main></main>');
  t.after(()=>secondWindow.window.close());
  const secondDoc=secondWindow.window.document;
  const project=doc.querySelector('main')!,calendar=doc.querySelector('section')!;
  const foreign=doc.createElement('aside');markPluginRoot(foreign,'other');doc.body.append(foreign);
  project.innerHTML='<article'+projectStyle(id)+'></article><article'+projectStyle(other)+'></article>';
  calendar.innerHTML='<button'+projectStyle(id,'top:12%')+'></button>';
  foreign.innerHTML=calendar.innerHTML;
  assert.equal(db.reads,0);
  colors.attach(doc);colors.attach(doc);colors.attach(secondDoc);
  assert.equal(await colors.get(id),undefined);assert.equal(db.reads,1);
  for(const bad of ['#f00','#000000;display:none','url(abc)','ff2233','red'])await assert.rejects(colors.set(id,bad,undefined,()=>true));
  await assert.rejects(colors.set('" bad','#332211',undefined,()=>true));
  await assert.rejects(colors.set(id,'#332211',undefined,()=>false));
  assert.equal(db.writes,0);
  await colors.set(id,'#124ABC',undefined,()=>true);
  assert.equal(await colors.get(id),'#124abc');
  assert.equal(await colors.get(other),undefined);
  const css=()=>doc.querySelector('style[data-project-colors]')?.textContent;
  assert.match(css()!,/\[data-hermes-plugin="test"\] \[data-project-color="20261201000000-aaaaaaa"\]/);
  assert.match(css()!,/#124abc/);
  assert.ok(!css()!.includes(other));
  assert.equal(secondDoc.querySelector('style[data-project-colors]')!.textContent,css());
  const selector=css()!.split('{')[0];
  assert.deepEqual([...doc.querySelectorAll(selector)],[project.firstElementChild,calendar.firstElementChild]);
  assert.equal(calendar.querySelector('button')!.style.top,'12%');
  calendar.insertAdjacentHTML('afterend','<footer></footer>');
  const later=doc.querySelector('footer')!;
  markPluginRoot(later,'test');
  later.innerHTML='<span'+projectStyle(id)+'></span>';
  assert.ok(later.firstElementChild!.matches(selector));
  assert.doesNotMatch(projectStyle('"><script>alert(1)</script>'),/script/);
  assert.equal(projectStyle(undefined,'top:12%'),' style="top:12%"');
  assert.equal(doc.querySelectorAll('style[data-project-colors]').length,1);
  colors.dispose();assert.equal(css(),undefined);
  assert.equal(secondDoc.querySelector('style[data-project-colors]'),null);
  const second=new ProjectColors(db,'test');second.attach(doc);
  assert.equal(await second.get(id),'#124abc');
  await second.set(other,'#aabbcc',undefined,()=>true);
  await second.set(id,undefined,'#124abc',()=>true);
  assert.equal(await second.get(id),undefined);
  assert.equal(await second.get(other),'#aabbcc');
  assert.deepEqual(db.data,{schema:1,colors:{[other]:'#aabbcc'}});
  second.dispose();
});

test('有冲突、保存失败、外部数据损坏或已卸载时不覆盖原色',async t=>{
  const {dom,doc,db,colors}=fixture();t.after(()=>dom.window.close());
  db.data={schema:1,colors:{[id]:'#123456'}};colors.attach(doc);
  assert.equal(await colors.get(id),'#123456');
  db.fail=true;
  await assert.rejects(colors.set(id,'#cccccc','#123456',()=>true));
  assert.equal(await colors.get(id),'#123456');
  db.fail=false;db.data.colors[id]='#334455';
  await assert.rejects(colors.set(id,'#cccccc','#123456',()=>true));
  assert.equal(db.data.colors[id],'#334455');
  db.data.colors[other]='red;display:none';
  await assert.rejects(colors.set(id,undefined,'#334455',()=>true));
  assert.doesNotMatch(doc.querySelector('style[data-project-colors]')!.textContent!,/display/);
  colors.dispose();
  await assert.rejects(colors.set(id,'#222222',undefined,()=>true));
  assert.equal(db.writes,0);
});

test('项目图标和详情共用同一配色面板，支持预设、自选与恢复自动，取消不写入，不重新加载项目',async t=>{
  const {dom,doc,root,db,colors}=fixture();const noop=async()=>{};
  const row={id,record:{value:{id,title:'读 <img>',status:'active' as const,goal:''}},resume:{value:null},
    documents:{value:[]},tasks:{value:[]},rooms:{value:[]},chats:{value:[]}};
  let loads=0;
  const page=new WorkPage(root,{projectColors:colors,taskIntegration:false,context:null,
    catalog:{load:async()=>{loads++;return {works:[row],continueWorks:[row],recentTasks:{kind:'found',value:[]}};}},
    actions:{enter:noop,create:noop,openDocument:noop,linkDocument:noop,resume:noop}});
  t.after(()=>{page.dispose();colors.dispose();dom.window.close();});
  const el=(s:string)=>{const n=root.querySelector<HTMLInputElement>(s);assert.ok(n,s);return n;};
  const click=async(s:string)=>{el(s).click();await tick();};
  const trigger='[data-page-action=project-color]',dialog='[data-project-palette]';
  await page.refresh();await tick();
  const card=el('[data-work-card]'),first=el(trigger);
  await click(trigger);
  assert.equal(doc.querySelector('img'),null);
  el(dialog).dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(db.writes,0);assert.equal(doc.activeElement,first);
  await click(trigger);
  const preset=el('[data-swatch]').dataset.swatch;
  await click('[data-swatch]');
  assert.equal(await colors.get(id),preset);assert.equal(root.querySelector(dialog),null);
  assert.equal(el('[data-work-card]'),card);assert.equal(loads,1);
  await click('[data-page-action=detail]');await click(trigger);
  assert.equal(el('[data-swatch][aria-pressed=true]').dataset.swatch,preset);
  const hex=el('[data-custom-hex]');
  hex.value='not-rgb';await click(dialog+' [type=submit]');assert.equal(db.writes,1);
  hex.value='#112233';await click(dialog+' [type=submit]');
  assert.equal(await colors.get(id),'#112233');
  await click(trigger);await click('[data-color-auto]');
  assert.equal(await colors.get(id),undefined);
  assert.equal(db.writes,3);
});

test('项目创建支持预设和自选色，只在成功建立项目后保存，颜色保存失败不重复创建',async t=>{
  const {WorkCreateForm}=await import('../src/work/create-form.ts');
  const {doc,dom,db,colors}=fixture();
  const previous=globalThis.document;
  Object.assign(globalThis,{document:doc});
  const submitted:unknown[]=[];
  const creator={taskIntegration:false,pending:async()=>[],
    prepare:async()=>({context:null,notebooks:[],notebookId:'',locationError:''}),
    submit:async(input:unknown)=>{submitted.push(input);return {kind:'complete',work:{id:submitted.length===1?id:other,title:'项目'},message:'已创建'};}
  } as unknown as import('../src/work/create.ts').WorkCreator;
  const form=new WorkCreateForm(creator,async()=>{},undefined,undefined,'test',undefined,undefined,colors);
  t.after(()=>{form.dispose();colors.dispose();dom.window.close();Object.assign(globalThis,{document:previous});});
  const field=(selector:string)=>doc.querySelector<HTMLInputElement>(selector)!;
  const submit=async()=>{field('[data-create-action=submit]').click();await tick();};
  const preset='[data-create-color="#369763"]';
  await form.open(null);
  assert.equal(field('[data-create-color=""]').getAttribute('aria-pressed'),'true');
  field(preset).click();
  assert.equal(field(preset).getAttribute('aria-pressed'),'true');
  const custom=field('[name=projectColor]');
  custom.value='#112233';custom.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
  assert.equal(field(preset).getAttribute('aria-pressed'),'false');
  assert.equal(db.writes,0);
  await submit();
  assert.equal(await colors.get(id),'#112233');
  assert.equal(db.writes,1);
  form.dispose();db.fail=true;
  await form.open(null);field(preset).click();await submit();
  assert.match(doc.body.textContent!,/颜色未更改/);
  assert.equal(submitted.length,2);
  assert.equal(doc.querySelector('[data-create-action=submit]'),null);
  assert.ok(field('[data-create-action=enter]'));
});
