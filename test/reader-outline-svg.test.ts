import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderMindMap} from '../src/reader/mindmap.ts';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';

const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));
const node=(id:string,children:ReaderTreeNode[]=[]):ReaderTreeNode=>({
  id,text:id,sourceRefs:[{kind:'document',documentId:'20261225000000-doc0001',digest:'a'.repeat(64)}],children
});
function mount(tree:ReaderTreeNode){
  const dom=new JSDOM('<main></main>'),win=dom.window,doc=win.document,el=doc.querySelector('main')!;
  Object.defineProperties(el,{clientWidth:{value:860},clientHeight:{value:620}});
  const calls:string[]=[],reads:string[]=[],failures:unknown[]=[];
  win.Element.prototype.getBoundingClientRect=function(){
    const label=this.hasAttribute('data-reader-map-depth');
    if(label)reads.push(this.textContent??'');
    return new win.DOMRect(0,0,label?100:860,label?40:620);
  };
  const map=new ReaderMindMap(el,{tree},(ref,original)=>{assert.equal(ref,original.sourceRefs[0]);calls.push(original.id);},e=>failures.push(e));
  const get=(s:string)=>{const item=el.querySelector(s);assert.ok(item,s);return item;};
  const click=(s:string)=>get(s).dispatchEvent(new win.MouseEvent('click',{bubbles:true}));
  const pose=()=>get('.smm-container').getAttribute('transform');
  const layout=(value:string)=>{
    const select=get('[data-reader-outline-layout]') as HTMLSelectElement;
    select.value=value;select.dispatchEvent(new win.Event('change'));
  };
  return {map,win,el,get,calls,reads,failures,pose,layout,click,close(){map.dispose();win.close();}};
}
test('readonly SVG measures once, delegates evidence and keeps folding, layout, zoom and depth separate from the source',async()=>{
  const tree=node('book',[node('a',[node('b',[node('c')]),node('d')]),node('e')]);
  tree.children[1].text='<a href="here">plain</a>';
  const snapshot=structuredClone(tree),h=mount(tree);
  const folded=()=>h.get('.smm-expand-btn[aria-expanded=false]');
  try{
    await tick();assert.deepEqual(h.failures,[]);
    assert.equal(h.el.querySelectorAll('.smm-node').length,6);
    assert.equal(h.el.querySelector('a'),null);assert.equal(h.reads.length,6);
    h.click('[data-reader-map-depth="3"]');assert.deepEqual(h.calls,['c']);
    h.layout('organizationStructure');await tick();
    assert.equal(h.reads.length,6);
    h.click('.smm-expand-btn');await tick();
    assert.equal(h.el.querySelectorAll('.smm-node').length,3);
    assert.equal(folded().textContent,'3');assert.deepEqual(h.calls,['c']);
    h.map.zoom(1);const transform=h.pose();
    h.map.suspend();assert.equal(h.el.querySelector('svg'),null);
    h.map.resize();await tick();
    assert.equal(h.pose(),transform);assert.equal(folded().textContent,'3');
    assert.equal((h.get('[data-reader-outline-layout]') as HTMLSelectElement).value,'organizationStructure');
    h.click('.smm-expand-btn');await tick();
    h.layout('catalogOrganization');await tick();
    assert.equal(h.el.querySelectorAll('.smm-node').length,6);
    h.el.dispatchEvent(new h.win.KeyboardEvent('keydown',{key:'2',bubbles:true}));await tick();
    assert.equal(h.el.querySelectorAll('.smm-node').length,3);
    h.map.focus('c');await tick();
    assert.equal(h.el.querySelectorAll('.smm-node').length,6);
    assert.deepEqual(tree,snapshot);
  }finally{h.close();}
});
test('the outline handles both wheel axes, drag, keyboard zoom and closes cleanly during a gesture',async()=>{
  const h=mount(node('root',Array.from({length:230},(_,i)=>node('item-'+i))));
  try{
    await tick();assert.deepEqual(h.failures,[]);
    const svg=h.get('svg'),doc=h.win.document;
    svg.dispatchEvent(new h.win.WheelEvent('wheel',{deltaX:45,deltaY:-45,bubbles:true}));
    assert.equal(h.pose(),'matrix(1,0,0,1,-100,100)');
    svg.dispatchEvent(new h.win.MouseEvent('mousedown',{button:0,clientX:120,clientY:80,bubbles:true}));
    h.win.dispatchEvent(new h.win.MouseEvent('mousemove',{clientX:140,clientY:65}));
    assert.equal(h.pose(),'matrix(1,0,0,1,-80,85)');
    svg.dispatchEvent(new h.win.MouseEvent('mouseenter'));
    const zoom=()=>new h.win.KeyboardEvent('keydown',{ctrlKey:true,key:'=',bubbles:true,cancelable:true});
    assert.equal(doc.body.dispatchEvent(zoom()),false);assert.match(h.pose()!,/^matrix\(1\.2,/);
    h.map.fit();assert.notEqual(h.pose(),'matrix(1,0,0,1,-80,85)');
    h.map.readable();assert.equal(h.pose(),'matrix(1,0,0,1,251,-20)');
    h.map.dispose();
    assert.equal(doc.body.dispatchEvent(zoom()),true);
    assert.equal(h.win.dispatchEvent(new h.win.MouseEvent('mousemove',{cancelable:true})),true);
    assert.equal(h.el.childElementCount,0);
    svg.dispatchEvent(new h.win.MouseEvent('click',{bubbles:true}));assert.deepEqual(h.calls,[]);
  }finally{h.close();}
});
