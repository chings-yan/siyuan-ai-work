import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import {WorkPage,WORK_PAGE_CSS} from '../src/work/page.ts';
import {CSS} from '../src/styles.ts';
import {scopePluginStyles} from '../src/plugin-identity.ts';
import {dropdown} from '../src/work/surface.ts';
import {workStatusLabels} from '../src/work/status-ui.ts';
import type {CatalogWork} from '../src/work/catalog.ts';

test('五个工作区只显示一个工作区列表，搜索与状态叠加，保持键盘焦点和工具入口',async t=>{
  const dom=new JSDOM('<body><div id="work"></div></body>',{pretendToBeVisual:true});
  const doc=dom.window.document,root=doc.getElementById('work')!;
  const rows:CatalogWork[]=Array.from({length:5},(_,i)=>{
    const id='20261226110500-000000'+i;
    return {id,record:{value:{id,title:'资料 <svg onload=bad> '+i,goal:i<2?'整理来源':'归档',status:i?'active':'completed'}},
      documents:{value:[]},tasks:{value:[]},rooms:{value:[]},chats:{value:[]},resume:{value:null}};
  });
  let loads=0;
  const noop=async()=>{};
  const work=new WorkPage(root,{taskIntegration:false,context:null,catalog:{load:async()=>{
    loads++;return {works:rows,continueWorks:[],recentTasks:{kind:'found',value:[]}};
  }},actions:{create:noop,enter:noop,resume:noop,openDocument:noop,linkDocument:noop,
    shortcuts:()=>{},todos:()=>{},settings:()=>{},setStatus:async()=>false}});
  t.after(()=>{work.dispose();dom.window.close();});
  await work.refresh();
  const one=(selector:string)=>{
    const found=root.querySelectorAll<HTMLButtonElement>(selector);
    assert.equal(found.length,1,selector);return found[0];
  };
  for(const action of ['settings','shortcuts','todos'])one('.sac-home-rail [data-page-action='+action+']');
  one('[data-page-action=create]');
  assert.equal(one('h2').textContent,'项目');
  assert.doesNotMatch(root.textContent!,/我的项目|全部项目/);
  assert.equal(root.querySelector('[data-page-action=list], [data-page-action=filtered-list], [data-page-action=show-more], [data-work-status]'),null);
  assert.equal(root.querySelectorAll('[data-work-card]').length,5);
  for(const status of ['all',...Object.keys(workStatusLabels)])one('.sac-home-rail [data-home-status='+status+']');
  assert.equal(root.querySelector('svg[onload]'),null);
  for(const svg of root.querySelectorAll('svg'))assert.equal(svg.getAttribute('aria-hidden'),'true');
  const input=root.querySelector<HTMLInputElement>('[data-work-search]')!;
  const filter=(value:string)=>{
    input.focus();input.value=value;input.setSelectionRange(1,1);
    input.dispatchEvent(new dom.window.Event('input',{bubbles:true}));
    assert.equal(doc.activeElement,input);
    assert.equal(input.selectionStart,1);
  };
  filter('整理');
  assert.equal(root.querySelectorAll('[data-work-card]').length,2);
  assert.equal(one('[data-home-status=all]').textContent!.trim().replace(/\s/g,''),'全部2');
  assert.equal(one('[data-home-status=active]').textContent!.trim().replace(/\s/g,''),'进行中1');
  one('[data-home-status=active]').click();
  assert.equal(one('[data-work-card]').dataset.workCard,rows[1].id);
  filter(' 进行中 ');
  assert.equal(root.querySelectorAll('[data-work-card]').length,4);
  filter('资料 <SVG');
  assert.equal(root.querySelectorAll('[data-work-card]').length,4);
  one('[data-home-status=completed]').click();
  const entry=one('[data-page-action=detail]');
  entry.focus();entry.click();
  one('[data-page-action=back]').click();
  assert.equal(doc.activeElement,one('[data-page-action=detail]'));
  assert.equal(one('[data-work-search]').value,'资料 <SVG');
  assert.equal(one('[data-home-status=completed]').getAttribute('aria-pressed'),'true');
  assert.equal(one('[data-work-card]').dataset.workCard,rows[0].id);
  assert.equal(root.querySelector('svg[onload]'),null);
  assert.equal(loads,1);
});

test('工作台和协作控件使用同一组思源主题值，尺寸取决于插件容器',()=>{
  const css=scopePluginStyles(WORK_PAGE_CSS+CSS,'test-work');
  for(const v of ['--b3-theme-primary','--b3-theme-on-primary','--b3-theme-background','--b3-theme-on-background','--b3-mask-background'])
    assert.ok(css.includes(v),v);
  assert.match(css,/@container work-page/);
  assert.match(css,/\[data-hermes-plugin="test-work"\] \.sac-home-rail/);
  assert.doesNotMatch(css,/#(?:[a-f0-9]{3,8})\b|\b(?:rgba?|hsla?)\(/i);
});

test('主题下拉菜单同时设置控件和弹层，保留高对比度及原生列表',()=>{
  const css=scopePluginStyles(CSS,'test-work');
  const field='[data-hermes-plugin="test-work"] '+dropdown;
  assert.ok(css.includes('@supports (appearance:base-select)'));
  assert.ok(css.includes('@media (forced-colors:none)'));
  assert.ok(css.includes(field+'::picker(select){appearance:base-select}'));
  assert.ok(css.includes(field+' option:checked'));
  assert.ok(css.includes(field+' option::checkmark'));
  const dom=new JSDOM('<select></select><select multiple></select><select size="3"></select><div class="reader-editor"><select></select></div>');
  assert.deepEqual([...dom.window.document.querySelectorAll(dropdown)],[dom.window.document.querySelector('select')]);
  dom.window.close();
});

test('只限制本插件普通下拉列表的高度，跟随窗口，卸载后不再处理',async()=>{
  const {bindPickerBounds}=await import('../src/work/picker-bounds.ts');
  const dom=new JSDOM('<div id="toolbar"></div><div data-hermes-plugin="demo"><select><option>A</option></select><select size="5"></select><div class="protyle"><select></select></div></div><select></select>');
  const win=dom.window,doc=win.document,top=doc.getElementById('toolbar')!;
  const fields=doc.querySelectorAll('select');
  Object.defineProperty(win,'innerHeight',{value:450,configurable:true});
  top.getBoundingClientRect=()=>new win.DOMRect(0,0,800,80);
  for(const f of fields)f.getBoundingClientRect=()=>new win.DOMRect(0,380,120,30);
  const stop=bindPickerBounds(doc,'demo');
  const space=(n:number)=>fields[n].style.getPropertyValue('--sac-picker-space');
  fields[0].focus();assert.equal(space(0),'288px');
  Object.defineProperty(win,'innerHeight',{value:900});
  win.dispatchEvent(new win.Event('resize'));assert.equal(space(0),'360px');
  for(const n of [1,2,3]){fields[n].focus();assert.equal(space(n),'');}
  stop();
  fields[0].style.removeProperty('--sac-picker-space');
  fields[0].focus();assert.equal(space(0),'');
  win.close();
});
