import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {askDecision,cancelDecision,chooseDecision,editDecision} from '../src/decision.ts';
import {bindDismissibleMenu} from '../src/work/dismissible-menu.ts';
import {answerNext} from './helpers/decision.ts';

const options={title:'移除记录？',message:'《<img onerror=alert(1)>》\n原文保留。',accept:'移除记录',danger:true};
function setup(){
 const dom=new JSDOM('<main><div><button>编辑</button></div></main>',{pretendToBeVisual:true});
 const doc=dom.window.document,owner=doc.querySelector('button')!;
 owner.focus();
 const get=(key:string)=>doc.querySelector<HTMLButtonElement>('[data-decision-'+key+']')!;
 const esc=()=>doc.activeElement!.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
 return {dom,doc,owner,get,esc};
}
test('全局确认不调用系统对话框，标题和正文只作文本，危险操作默认焦点在取消',async t=>{
 const {doc,dom,get,owner,esc}=setup();t.after(()=>dom.window.close());
 const answer=askDecision(owner,options);
 assert.ok(doc.querySelector('dialog[open][data-decision][data-danger]'));
 assert.equal(get('message').textContent,options.message);assert.equal(doc.querySelector('img'),null);
 assert.equal(doc.activeElement,get('cancel'));
 assert.equal(await askDecision(owner,options),false);
 esc();assert.equal(await answer,false);
 assert.equal(doc.activeElement,owner);assert.equal(doc.querySelector('dialog'),null);
 const approval=answerNext(doc);
 assert.equal(await askDecision(owner,options),true);assert.equal(await approval,options.message);
});
test('对话摘要允许编辑和跳过，按 Esc 取消整次新建',async t=>{
 const {doc,dom,get,owner,esc}=setup();t.after(()=>dom.window.close());
 const source='</textarea><img src=x>';
 const edit=editDecision(owner,options,source);
 assert.equal(get('input').value,source);assert.equal(doc.querySelector('img'),null);
 get('input').value='新摘要';get('accept').click();assert.equal(await edit,'新摘要');
 const skip=editDecision(owner,options,source);get('cancel').click();assert.equal(await skip,'');
 const all=chooseDecision(owner,options);esc();assert.equal(await all,null);
});
test('父页面隐藏、销毁、插件卸载及原确认框被移除时取消，已过期的按钮永不批准',async t=>{
 const {doc,dom,get,owner}=setup();t.after(()=>dom.window.close());
 const parent=owner.parentElement!;
 for(const end of ['hide','remove','unload','dialog']){
  const pending=askDecision(owner,options),old=get('accept');
  if(end==='hide')parent.hidden=true;
  if(end==='remove')owner.remove();
  if(end==='unload')cancelDecision(doc);
  if(end==='dialog')doc.querySelector('dialog')!.remove();
  old.click();
  assert.equal(await pending,false);
  assert.equal(doc.querySelector('dialog'),null);
  parent.hidden=false;parent.append(owner);
 }
 const pending=askDecision(owner,options);
 parent.hidden=true;
 assert.equal(await pending,false);
});
test('在工作区选择器上方确认时，指针和 Escape 只作用于顶层',async t=>{
 const {doc,dom,get,owner,esc}=setup();t.after(()=>dom.window.close());
 let dismissals=0;
 const release=bindDismissibleMenu(owner.parentElement,owner.parentElement,owner,()=>dismissals++);
 const approval=askDecision(owner,options);
 get('accept').dispatchEvent(new dom.window.Event('pointerdown',{bubbles:true}));
 get('accept').click();assert.ok(await approval);assert.equal(dismissals,0);
 const second=askDecision(owner,options);esc();assert.equal(await second,false);
 assert.equal(dismissals,0);esc();assert.equal(dismissals,1);release();
});
test('产品代码没有宿主 confirm、prompt 或 alert 入口',()=>{
 const files=readdirSync('src',{recursive:true,encoding:'utf8'}).filter(path=>path.endsWith('.ts'));
 const calls=/\b(?:window|globalThis|defaultView)[?!]?\.(?:confirm|prompt|alert)\s*(?:\?\.)?\(/;
 assert.deepEqual(files.filter(path=>calls.test(readFileSync('src/'+path,'utf8'))),[]);
});
