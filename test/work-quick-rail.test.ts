import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {mountQuickRail} from '../src/work/quick-rail.ts';
import {ProjectVisibility} from '../src/work/project-visibility.ts';

test('思源侧栏从文档直达四个入口，不写入原生停靠顺序，卸载后不留节点',()=>{
  const dom=new JSDOM('<div id="dockLeft"><div class="dock__items"><span></span></div></div>');
  const doc=dom.window.document,opened:string[]=[];
  const off=mountQuickRail(doc,'test',key=>opened.push(key),key=>key==='calendar'?'Alt+C':'');
  assert.equal(doc.querySelector('.dock__items')!.children.length,1);
  assert.equal(doc.querySelector('[data-rail-page=calendar]')!.getAttribute('title'),'日历 · Alt+C');
  for(const b of doc.querySelectorAll<HTMLButtonElement>('[data-rail-page]'))b.click();
  assert.deepEqual(opened,['home','calendar','works','todos']);
  off?.();assert.equal(doc.querySelector('[data-work-rail]'),null);
  dom.window.close();
});
test('项目显示偏好按插件身份隔离且在重新打开时保留',()=>{
  const one=new ProjectVisibility('test-rail-1'),two=new ProjectVisibility('test-rail-2');
  const before=globalThis.localStorage;
  const dom=new JSDOM('',{url:'https://example.invalid'});
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:dom.window.localStorage});
  try{
    assert.equal(one.hidden,false);one.hidden=true;
    assert.equal(two.hidden,false);assert.equal(new ProjectVisibility('test-rail-1').hidden,true);
  }finally{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:before});dom.window.close();}
});
