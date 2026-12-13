import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ReaderMapCanvas} from '../src/reader/map-canvas.ts';
import {readCanvasRecord,type CanvasLayout} from '../src/reader/map-canvas-state.ts';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';
import type {ReaderMapEditing} from '../src/reader/mindmap.ts';
import type {SavedWorkMap} from '../src/reader/work-map-types.ts';

const tree:ReaderTreeNode={id:'root',text:'核心问题',readingRole:'topic',sourceRefs:[],children:[
  {id:'claim',text:'<img src=x onerror=alert(1)> 一段原文观点',readingRole:'claim',sourceRefs:[{kind:'document',documentId:'20261211000000-source1',digest:'a'.repeat(64)}],children:[]},
  {id:'thought',text:'我的理解',sourceRefs:[],children:[]}
]};
function fixture(layout?:CanvasLayout){
 const dom=new JSDOM('<div data-reader-map-viewport><button data-reader-map-readable></button><main></main></div>'),el=dom.window.document.querySelector('main')!;
 Object.defineProperties(el,{clientWidth:{value:800},clientHeight:{value:600}});
 const layouts:CanvasLayout[]=[],adds:{id:string;point:unknown}[]=[],edits:string[]=[],located:string[]=[],selected:string[]=[],unreferenced:string[]=[];
 const editing:ReaderMapEditing={select:n=>selected.push(n.id),edit:n=>edits.push(n.id),add:(n,point)=>adds.push({id:n.id,point}),personalIds:new Set(['thought']),layout,layoutChange:l=>layouts.push(l)};
 const map=new ReaderMapCanvas(el,tree,(_ref,n)=>{located.push(n.id);},editing,n=>unreferenced.push(n.id));
 const node=(id:string)=>el.querySelector<HTMLElement>('[data-reader-canvas-card="'+id+'"]')!;
 const pointer=(target:Element,type:string,x:number,y:number,options:MouseEventInit={})=>{const e=new dom.window.MouseEvent(type,{bubbles:true,clientX:x,clientY:y,button:0,...options});Object.defineProperty(e,'pointerId',{value:1});target.dispatchEvent(e);};
 return {dom,el,map,node,pointer,layouts,adds,edits,located,selected,unreferenced,close:()=>{map.dispose();dom.window.close();}};
}
test('canvas cards keep plain text, type labels and original evidence without mutating AI data',()=>{
 const before=JSON.stringify(tree),h=fixture();try{
  assert.equal(h.el.querySelector('img,script'),null);assert.match(h.node('claim').textContent!,/<img src=x/);
  assert.match(h.node('claim').textContent!,/原文主张/);assert.match(h.node('thought').textContent!,/我的笔记/);
  h.node('claim').querySelector<HTMLButtonElement>('[data-reader-canvas-evidence]')!.click();assert.deepEqual(h.located,['claim']);
  assert.equal(JSON.stringify(tree),before);
 }finally{h.close();}
});
test('layout chooser changes axes and restores each layout without rebuilding content or disabling notes',()=>{
 const h=fixture();try{
  const chooser=h.el.querySelector<HTMLSelectElement>('[data-reader-canvas-layout]')!,select=(value:string)=>{chooser.value=value;chooser.dispatchEvent(new h.dom.window.Event('change'));};
  const text=h.node('claim').textContent,first={x:h.node('claim').style.left,y:h.node('claim').style.top};
  select('tree');assert.equal(h.el.dataset.readerCanvasMode,'tree');assert.ok(parseFloat(h.node('claim').style.top)>parseFloat(h.node('root').style.top));
  h.map.readable();const view=h.layouts.at(-1)!.view!;assert.equal(view.scale,1);assert.ok(view.y+parseFloat(h.node('root').style.top)<120,'tree starts near the top so the first screen has room for child concepts');
  select('outline');assert.equal(h.node('claim').style.left,'40px');assert.ok(parseFloat(h.node('thought').style.top)>parseFloat(h.node('claim').style.top));
  h.node('claim').querySelector<HTMLButtonElement>('[data-reader-map-add-branch]')!.click();assert.equal(h.adds[0].id,'claim');
  select('structure');assert.deepEqual({x:h.node('claim').style.left,y:h.node('claim').style.top},first);assert.equal(h.node('claim').textContent,text);
 }finally{h.close();}
});
test('dragging a card writes only its presentation position and restores without rewriting parentage',()=>{
 const h=fixture(),before=JSON.stringify(tree);let last:CanvasLayout;
 try{const card=h.node('claim'),left=parseFloat(card.style.left),top=parseFloat(card.style.top),handle=card.querySelector<HTMLElement>('[data-reader-canvas-handle]')!;
  h.pointer(handle,'pointerdown',100,100);h.pointer(h.el,'pointermove',175,130);h.pointer(h.el,'pointerup',175,130);
  assert.equal(parseFloat(card.style.left),left+75);assert.equal(parseFloat(card.style.top),top+30);
  assert.equal(h.layouts.length,1);last=h.layouts[0];assert.deepEqual(last.positions.claim,{x:left+75,y:top+30});assert.ok(last.positions.root);assert.equal(JSON.stringify(tree),before);
 }finally{h.close();}
 const restored=fixture(last!);try{assert.equal(restored.node('claim').style.left,last!.positions.claim.x+'px');assert.equal(restored.node('claim').style.top,last!.positions.claim.y+'px');}finally{restored.close();}
});
test('connector click and drag both add exactly one branch with the original parent',()=>{
 const h=fixture();try{const port=h.node('claim').querySelector<HTMLElement>('[data-reader-map-add-branch]')!;
  h.pointer(port,'pointerdown',120,120);h.pointer(h.el,'pointerup',120,120);port.click();assert.equal(h.adds.length,1);assert.equal(h.adds[0].id,'claim');assert.ok(h.adds[0].point);
  h.pointer(port,'pointerdown',120,120);h.pointer(h.el,'pointermove',310,260);assert.ok(h.el.querySelector('.reader-canvas-pending-line'));
  h.pointer(h.el,'pointerup',310,260);assert.equal(h.adds.length,2);assert.equal(h.adds[1].id,'claim');assert.equal(h.el.querySelector('.reader-canvas-pending-line'),null);
 }finally{h.close();}
});
test('cancelled drag restores the previous card position and does not persist a half gesture',()=>{
 const h=fixture();try{const c=h.node('thought'),before={left:c.style.left,top:c.style.top};h.pointer(c.querySelector('[data-reader-canvas-handle]')!,'pointerdown',60,60);h.pointer(h.el,'pointermove',260,200);h.pointer(h.el,'pointercancel',260,200);assert.equal(c.style.left,before.left);assert.equal(c.style.top,before.top);assert.equal(h.layouts.length,0);}finally{h.close();}
});
test('keyboard movement and edit work without drag; Enter during composition does not submit',()=>{
 const h=fixture();try{const c=h.node('thought'),x=parseFloat(c.style.left);c.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}));assert.equal(parseFloat(c.style.left),x+24);
  c.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));assert.deepEqual(h.edits,[]);
  c.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));assert.deepEqual(h.edits,['thought']);
 }finally{h.close();}
});
test('zoom is bounded and a pending wheel viewport is flushed when leaving the map',()=>{
 const h=fixture();try{for(let i=0;i<20;i++)h.map.zoom(-1);assert.equal(h.el.dataset.readerCanvasScale,'15');for(let i=0;i<40;i++)h.map.zoom(1);assert.equal(h.el.dataset.readerCanvasScale,'200');
  h.el.dispatchEvent(new h.dom.window.WheelEvent('wheel',{deltaX:45,deltaY:60,bubbles:true,cancelable:true}));const before=h.layouts.length;h.map.flush();assert.equal(h.layouts.length,before+1);assert.ok(h.layouts.at(-1)!.view);h.map.flush();assert.equal(h.layouts.length,before+1);
 }finally{h.close();}
});
test('a detached canvas card cannot open evidence or create a branch after disposal',()=>{
 const h=fixture();const evidence=h.node('claim').querySelector<HTMLButtonElement>('button')!,port=h.node('claim').querySelector<HTMLButtonElement>('[data-reader-map-add-branch]')!;h.map.dispose();evidence.click();port.click();assert.deepEqual(h.located,[]);assert.deepEqual(h.adds,[]);h.close();
});
test('unknown, cross-map and unsafe layout records are refused without discarding fields',()=>{
 const map={workId:'work',mapDocumentId:'map',operationId:'operation'} as SavedWorkMap;
 const valid=readCanvasRecord(undefined,map);assert.deepEqual(valid.positions,{});
 for(const raw of [{...valid,schemaVersion:2},{...valid,mapId:'other'},{...valid,extra:true},{...valid,positions:{root:{x:Infinity,y:0}}},{...valid,view:{x:0,y:0,scale:0}},{...valid,positions:JSON.parse('{"__proto__":{"x":0,"y":0}}')}]){
  const before=JSON.stringify(raw);assert.throws(()=>readCanvasRecord(raw,map),/原记录已保留/);assert.equal(JSON.stringify(raw),before);
 }
 const changed={...valid,positions:{claim:{x:30,y:40}},view:{x:10,y:10,scale:.8}};assert.deepEqual(readCanvasRecord(changed,map),changed);
});

const arranged:CanvasLayout={positions:{root:{x:0,y:180},claim:{x:400,y:0},thought:{x:400,y:300}},view:{x:100,y:50,scale:.5}};
function clickTool(h:ReturnType<typeof fixture>,name:string){h.el.querySelector<HTMLButtonElement>('[data-reader-canvas-tool="'+name+'"]')!.click();}
function keys(h:ReturnType<typeof fixture>,key:string,extra:KeyboardEventInit={},target:Element=h.el){target.dispatchEvent(new h.dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...extra}));}
function shiftClick(h:ReturnType<typeof fixture>,id:string){h.node(id).dispatchEvent(new h.dom.window.MouseEvent('click',{bubbles:true,shiftKey:true}));}
const selected=(h:ReturnType<typeof fixture>)=>[...h.el.querySelectorAll<HTMLElement>('.reader-canvas-card[data-selected=true]')].map(c=>c.dataset.readerCanvasCard);

test('marquee uses canvas coordinates after zoom and pan; moving a selection preserves graph and relative positions',()=>{
 const before=JSON.stringify(tree),h=fixture(arranged);try{
  clickTool(h,'select');h.pointer(h.el,'pointerdown',275,40);h.pointer(h.el,'pointermove',475,280);h.pointer(h.el,'pointerup',475,280);
  assert.deepEqual(selected(h),['claim','thought']);assert.equal(h.layouts.length,0);assert.deepEqual(h.located,[]);
  h.pointer(h.node('claim').querySelector('[data-reader-canvas-handle]')!,'pointerdown',320,60);h.pointer(h.el,'pointermove',380,90);h.pointer(h.el,'pointerup',380,90);
  assert.equal(h.layouts.length,1);assert.deepEqual(h.layouts[0].positions.claim,{x:520,y:60});assert.deepEqual(h.layouts[0].positions.thought,{x:520,y:360});assert.deepEqual(h.layouts[0].positions.root,arranged.positions.root);
  assert.equal(JSON.stringify(tree),before);assert.match(h.el.querySelector('.reader-canvas-selection-status')!.textContent!,/已选 2/);
 }finally{h.close();}
});
test('Shift selection can add and remove cards without opening evidence; additive marquee can be cancelled',()=>{
 const h=fixture(arranged);try{
  shiftClick(h,'root');shiftClick(h,'claim');assert.deepEqual(selected(h),['root','claim']);shiftClick(h,'claim');assert.deepEqual(selected(h),['root']);
  h.pointer(h.el,'pointerdown',275,40,{shiftKey:true});h.pointer(h.el,'pointermove',475,280,{shiftKey:true});assert.equal(selected(h).length,3);
  keys(h,'Escape');assert.deepEqual(selected(h),['root']);assert.equal(h.el.querySelector('.reader-canvas-marquee'),null);assert.equal(h.layouts.length,0);assert.deepEqual(h.located,[]);
 }finally{h.close();}
});
test('group movement is one undo step; redo and a subsequent move persist positions without altering note content',()=>{
 const h=fixture(arranged);try{
  shiftClick(h,'claim');shiftClick(h,'thought');keys(h,'ArrowRight');const changed=h.layouts.at(-1)!;
  assert.deepEqual(changed.positions.claim,{x:424,y:0});assert.deepEqual(changed.positions.thought,{x:424,y:300});
  keys(h,'z',{ctrlKey:true});assert.equal(h.node('claim').style.left,'400px');assert.equal(h.node('thought').style.left,'400px');
  keys(h,'z',{metaKey:true,shiftKey:true});assert.deepEqual(h.layouts.at(-1),changed);
  clickTool(h,'undo');keys(h,'ArrowDown');assert.ok(h.el.querySelector<HTMLButtonElement>('[data-reader-canvas-tool=redo]')!.disabled);
  assert.equal(h.node('thought').querySelector('.reader-canvas-card-text')!.textContent,'我的理解');assert.deepEqual(h.adds,[]);assert.deepEqual(h.edits,[]);
  const last=h.layouts.at(-1)!,restored=fixture(last);try{assert.equal(restored.node('claim').style.top,'24px');assert.equal(restored.node('thought').style.top,'324px');}finally{restored.close();}
 }finally{h.close();}
});
test('a cancelled group drag, lost pointer capture and disposal never commit partial positions',()=>{
 for(const end of ['pointercancel','lostpointercapture','dispose']){const h=fixture(arranged);try{
  shiftClick(h,'claim');shiftClick(h,'thought');const c=h.node('claim'),n=h.node('thought');
  h.pointer(c.querySelector('[data-reader-canvas-handle]')!,'pointerdown',300,100);h.pointer(h.el,'pointermove',400,200);
  if(end==='dispose')h.map.dispose();else h.pointer(h.el,end,400,200);
  assert.equal(c.style.left,'400px');assert.equal(n.style.left,'400px');assert.equal(h.layouts.length,0);
 }finally{h.close();}}
});
test('keyboard selection and group movement are bounded together, retaining their spacing',()=>{
 const h=fixture({positions:{root:{x:0,y:0},claim:{x:999990,y:20},thought:{x:999960,y:120}},view:{x:0,y:0,scale:1}});try{
  shiftClick(h,'claim');shiftClick(h,'thought');keys(h,'ArrowRight',{shiftKey:true});assert.equal(h.node('claim').style.left,'1000000px');assert.equal(h.node('thought').style.left,'999970px');
  clickTool(h,'undo');assert.equal(h.node('claim').style.left,'999990px');assert.equal(h.node('thought').style.left,'999960px');
 }finally{h.close();}
});
test('space and middle-button pan temporarily without moving cards; blur returns the chosen tool',()=>{
 const h=fixture(arranged);try{
  clickTool(h,'select');keys(h,' ');h.pointer(h.node('claim').querySelector('[data-reader-canvas-handle]')!,'pointerdown',300,100);h.pointer(h.el,'pointermove',360,130);h.pointer(h.el,'pointerup',360,130);
  assert.deepEqual(h.layouts.at(-1)!.view,{x:160,y:80,scale:.5});assert.deepEqual(h.layouts.at(-1)!.positions,arranged.positions);
  h.dom.window.dispatchEvent(new h.dom.window.Event('blur'));assert.equal(h.el.dataset.readerCanvasTool,'select');
  h.pointer(h.el,'pointerdown',100,100,{button:1});h.pointer(h.el,'pointermove',80,80,{button:1});h.pointer(h.el,'pointerup',80,80,{button:1});assert.deepEqual(h.layouts.at(-1)!.view,{x:140,y:60,scale:.5});
 }finally{h.close();}
});
test('editing input, IME and controls do not trigger canvas shortcuts or background pan',()=>{
 const h=fixture(arranged);try{
  shiftClick(h,'claim');keys(h,'ArrowRight');const writes=h.layouts.length;
  const input=h.dom.window.document.createElement('textarea');h.el.append(input);keys(h,'z',{ctrlKey:true},input);keys(h,'a',{ctrlKey:true},input);keys(h,' ',{},input);keys(h,'ArrowRight',{isComposing:true});assert.equal(h.layouts.length,writes);assert.equal(selected(h).length,1);
  const toolbar=h.el.querySelector('[data-reader-canvas-tools]')!;h.pointer(toolbar,'pointerdown',20,20);h.pointer(h.el,'pointermove',80,80);h.pointer(h.el,'pointerup',80,80);toolbar.dispatchEvent(new h.dom.window.WheelEvent('wheel',{bubbles:true,deltaY:30}));h.map.flush();assert.equal(h.layouts.length,writes);
 }finally{h.close();}
});
test('mini-map navigation commits once and retains zoom; cancellation restores the viewport',()=>{
 const h=fixture(arranged);try{
  clickTool(h,'navigator');const nav=h.el.querySelector<SVGSVGElement>('.reader-canvas-navigator')!;
  nav.getBoundingClientRect=()=>({x:0,y:0,left:0,top:0,right:180,bottom:112,width:180,height:112,toJSON(){}});
  assert.equal(nav.querySelectorAll('.reader-canvas-nav-card').length,3);
  h.pointer(nav,'pointerdown',80,50);h.pointer(nav,'pointermove',110,80);assert.equal(h.layouts.length,0);h.pointer(nav,'pointerup',110,80);
  assert.equal(h.layouts.length,1);assert.equal(h.layouts[0].view!.scale,.5);assert.notDeepEqual(h.layouts[0].view,arranged.view);assert.deepEqual(h.layouts[0].positions,arranged.positions);
  const transform=h.el.querySelector<HTMLElement>('.reader-canvas-world')!.style.transform;
  h.pointer(nav,'pointerdown',20,20);h.pointer(nav,'pointercancel',20,20);assert.equal(h.layouts.length,1);assert.equal(h.el.querySelector<HTMLElement>('.reader-canvas-world')!.style.transform,transform);
  keys(h,'ArrowRight',{},nav);assert.equal(h.layouts.length,2);assert.equal(h.layouts[1].view!.x,h.layouts[0].view!.x-80);
 }finally{h.close();}
});
test('layout changes keep their own positions and discard the previous view undo history',()=>{
 const h=fixture(arranged);try{
  shiftClick(h,'claim');keys(h,'ArrowRight');const chooser=h.el.querySelector<HTMLSelectElement>('[data-reader-canvas-layout]')!;
  chooser.value='tree';chooser.dispatchEvent(new h.dom.window.Event('change'));assert.ok(h.el.querySelector<HTMLButtonElement>('[data-reader-canvas-tool=undo]')!.disabled);
  const x=h.node('claim').style.left;keys(h,'z',{ctrlKey:true});assert.equal(h.node('claim').style.left,x);
  chooser.value='free';chooser.dispatchEvent(new h.dom.window.Event('change'));assert.equal(h.node('claim').style.left,'424px');
 }finally{h.close();}
});
test('free placement routes connections to the appropriate side without changing parentage',()=>{
 const h=fixture({positions:{root:{x:500,y:0},claim:{x:0,y:0},thought:{x:500,y:400}},view:{x:0,y:0,scale:1}});try{
  const lines=[...h.el.querySelectorAll('.reader-canvas-connections path')].map(p=>p.getAttribute('d'));
  assert.match(lines[0]!,/^M 500 60 C /);assert.match(lines[0]!,/296 60$/);assert.match(lines[1]!,/^M 648 120 C /);assert.match(lines[1]!,/648 400$/);
  assert.equal(tree.children[0].id,'claim');assert.equal(tree.children[1].id,'thought');
 }finally{h.close();}
});
test('retained toolbar or navigator elements cannot save data after disposal',()=>{
 const h=fixture(arranged);try{
  shiftClick(h,'claim');keys(h,'ArrowRight');const undo=h.el.querySelector<HTMLButtonElement>('[data-reader-canvas-tool=undo]')!,nav=h.el.querySelector<SVGSVGElement>('.reader-canvas-navigator')!;
  h.map.dispose();const writes=h.layouts.length;undo.click();keys(h,'ArrowRight',{},nav);h.pointer(nav,'pointerdown',30,20);h.pointer(nav,'pointerup',30,20);assert.equal(h.layouts.length,writes);
 }finally{h.close();}
});

test('a moving leaf keeps other paths and minimap DOM intact including across cancellation',()=>{
 const h=fixture(arranged);
 try{
  clickTool(h,'navigator');
  const paths=[...h.el.querySelectorAll('.reader-canvas-connections path')];
  const markers=[...h.el.querySelectorAll('.reader-canvas-nav-card')];
  const path=paths.map(p=>p.getAttribute('d')),left=markers.map(r=>r.getAttribute('x'));
  assert.equal(paths.length,2);
  const handle=h.node('claim').querySelector('[data-reader-canvas-handle]')!;
  h.pointer(handle,'pointerdown',300,100);
  for(let i=1;i<=10;i++)h.pointer(h.el,'pointermove',300+i*10,120);
  assert.ok([...paths,...markers].every(node=>node.isConnected));
  assert.notEqual(paths[0].getAttribute('d'),path[0]);
  assert.equal(paths[1].getAttribute('d'),path[1]);
  assert.notEqual(markers[1].getAttribute('x'),left[1]);
  assert.equal(markers[2].getAttribute('x'),left[2]);
  h.pointer(h.el,'pointercancel',400,120);
  assert.equal(h.node('claim').style.transform,'');
  assert.deepEqual(paths.map(p=>p.getAttribute('d')),path);
  assert.deepEqual(markers.map(r=>r.getAttribute('x')),left);
  assert.equal(h.layouts.length,0);
 }finally{h.close();}
});
test('reopening a hidden minimap synchronizes the latest move and selection without a new write',()=>{
 const h=fixture(arranged);try{
  clickTool(h,'navigator');clickTool(h,'navigator');
  shiftClick(h,'claim');keys(h,'ArrowRight');
  clickTool(h,'navigator');
  const marker=h.el.querySelector('.reader-canvas-nav-selected')!;
  assert.equal(marker.getAttribute('x'),String(h.layouts[0].positions.claim.x));
  assert.equal(h.layouts.length,1);
 }finally{h.close();}
});

test('large map keeps the full layout, far targets, editor, keyboard selection and review marks while cards leave the viewport',()=>{
 const dom=new JSDOM('<main></main><textarea>草稿内容</textarea>'),el=dom.window.document.querySelector('main')!;
 const draft=dom.window.document.querySelector('textarea')!;
 Object.defineProperties(el,{clientWidth:{value:800},clientHeight:{value:600}});
 const children=Array.from({length:240},(_,i)=>({id:'p'+i,text:'想法 '+i,sourceRefs:[],children:[]}));
 const graph={...tree,children},layouts:CanvasLayout[]=[];
 const map=new ReaderMapCanvas(el,graph,()=>{},{personalIds:new Set(children.map(n=>n.id)),isMarked:id=>id==='p239',
   edit:()=>{},select:()=>{},layoutChange:l=>layouts.push(l),draft:{parentId:tree.id,id:'draft',element:draft}});
 const last=()=>el.querySelector<HTMLElement>('[data-reader-canvas-card=p239]');
 try{
   assert.ok(el.querySelectorAll('[data-reader-canvas-card]').length<50);
   map.focus('p239');
   const l=layouts.at(-1)!;assert.equal(Object.keys(l.positions).length,242);
   assert.ok(l.positions.p239.y+l.view!.y>=0&&l.positions.p239.y+l.view!.y<600);
   assert.ok(last()!.hasAttribute('data-in-review'));last()!.click();
   map.focus(tree.id);assert.equal(last(),null);assert.equal(el.querySelector('textarea'),draft);
   map.focus('p239');assert.equal(last()!.dataset.selected,'true');assert.ok(last()!.hasAttribute('data-in-review'));
   el.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'a',ctrlKey:true}));
   el.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'ArrowDown'}));
   assert.equal(layouts.at(-1)!.positions.p0.y,l.positions.p0.y+24);
   el.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'z',ctrlKey:true}));
   assert.deepEqual(layouts.at(-1)!.positions,l.positions);
   el.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'End'}));
   assert.equal(dom.window.document.activeElement,last());
   assert.equal(draft.value,'草稿内容');
 }finally{map.dispose();dom.window.close();}
});
test('focus a distant personal note without forcing its parent into the frame',()=>{
 const h=fixture({view:null,positions:{[tree.id]:{x:0,y:0},thought:{x:400,y:5000}}});
 try{h.map.focus('thought');assert.equal(h.layouts.at(-1)!.view!.y+5000,240);}finally{h.close();}
});

test('find on the canvas searches offscreen notes and cycles without editing or selecting them',()=>{
 const dom=new JSDOM('<main></main>'),el=dom.window.document.querySelector('main')!;
 Object.defineProperties(el,{clientWidth:{value:800},clientHeight:{value:600}});
 const children=Array.from({length:201},(_,i)=>({id:'p'+i,text:[1,199].includes(i)?'论证 ABC '+i:'想法 '+i,sourceRefs:[],children:[]}));
 const layouts:CanvasLayout[]=[];
 const graph=new ReaderMapCanvas(el,{...tree,children},()=>{},{personalIds:new Set(children.map(n=>n.id)),edit:()=>assert.fail('unexpected edit'),select:()=>assert.fail('unexpected selection'),layoutChange:l=>layouts.push(l)});
 try{
  el.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'f',ctrlKey:true}));
  const input=el.querySelector<HTMLInputElement>('[data-reader-canvas-find]')!;
  assert.equal(dom.window.document.activeElement,input);
  input.value='论证 abc';input.dispatchEvent(new dom.window.Event('input'));
  const hit=()=>el.querySelector('[data-find-hit]')?.getAttribute('data-reader-canvas-card');
  assert.equal(hit(),'p1');const before=layouts.at(-1)!.positions;
  const press=(key:string,shiftKey=false)=>input.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,shiftKey}));
  press('Enter');assert.equal(hit(),'p199');assert.deepEqual(layouts.at(-1)!.positions,before);
  press('Enter',true);assert.equal(hit(),'p1');
  input.value='不存在';input.dispatchEvent(new dom.window.Event('input'));assert.equal(hit(),undefined);
  press('Escape');assert.equal(dom.window.document.activeElement,el);
  assert.equal(el.querySelector('[data-reader-canvas-find]'),null);
 }finally{graph.dispose();dom.window.close();}
});
