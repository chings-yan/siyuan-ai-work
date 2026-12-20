import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';
import {ReaderMapCanvas} from '../src/reader/map-canvas.ts';
import type {CanvasLayout} from '../src/reader/map-canvas-state.ts';
import {ReaderMindMap, type ReaderMapInstance} from '../src/reader/mindmap.ts';

const node=(id:string,children:ReaderTreeNode[]=[]):ReaderTreeNode=>({id,text:id,sourceRefs:[],children});
const tree=node('book',[node('chapter',[node('example',[node('thought')]),node('idea')]),node('conclusion')]);
function shell(){
  const dom=new JSDOM('<section data-reader-map-viewport><button data-reader-map-readable></button><main></main></section>');
  const el=dom.window.document.querySelector('main')!;
  Object.defineProperties(el,{clientWidth:{value:860},clientHeight:{value:620}});
  const get=(s:string)=>{const e=el.querySelector<HTMLElement>(s);assert.ok(e,s);return e;};
  const key=(key:string,target:Element=el,options:KeyboardEventInit={})=>target.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,...options}));
  const choose=(level:number,select=false)=>{
    get('[data-reader-map-levels]').click();
    get('[data-reader-'+(select?'select-level':'show-level')+'="'+level+'"]').click();
  };
  return {dom,el,get,key,choose};
}
function setup(opts:{draft?:boolean;mode?:'free'|'structure'|'tree'|'outline';tree?:ReaderTreeNode;layout?:CanvasLayout;raf?:boolean}={}){
  const h=shell(),layouts:CanvasLayout[]=[],callbacks=new Map<number,FrameRequestCallback>();
  let next=0;
  if(opts.raf){
    h.dom.window.requestAnimationFrame=fn=>{callbacks.set(++next,fn);return next;};
    h.dom.window.cancelAnimationFrame=id=>{callbacks.delete(id);};
  }
  const tick=()=>{const batch=[...callbacks.values()];callbacks.clear();for(const fn of batch)fn(10);};
  const draft=h.dom.window.document.createElement('textarea');draft.value='尚未保存的草稿';
  const map=new ReaderMapCanvas(h.el,opts.tree??tree,()=>assert.fail('no evidence'),{
    personalIds:new Set(['thought']),edit:()=>{},select:()=>{},
    ...(opts.draft?{draft:{id:'draft',parentId:'example',element:draft}}:{}),
  },undefined,{mode:opts.mode??'structure',layout:opts.layout??{positions:{},view:null},change:l=>layouts.push(l)});
  const cards=()=>[...h.el.querySelectorAll<HTMLElement>('[data-reader-canvas-card]')].map(c=>c.dataset.readerCanvasCard!).sort();
  const at=(id:string)=>h.get('[data-reader-canvas-card="'+id+'"]');
  const pointer=(type:string,x:number,target:Element=h.el)=>{
    const e=new h.dom.window.MouseEvent(type,{bubbles:true,cancelable:true,clientX:x,clientY:100,button:0});
    Object.defineProperty(e,'pointerId',{value:2});target.dispatchEvent(e);
  };
  const wheel=(dy:number)=>h.el.dispatchEvent(new h.dom.window.WheelEvent('wheel',{deltaY:dy,bubbles:true,cancelable:true}));
  const world=h.get('.reader-canvas-world');
  return {...h,map,callbacks,tick,wheel,layouts,pointer,world,at,cards,draft,close(){map.dispose();h.dom.window.close();}};
}
test('level 1 is the root. Filtering compacts structure, prunes edges and minimap, then restores the exact viewport and coordinates',()=>{
  const h=setup(),snapshot=JSON.stringify(tree);
  try{
    const start=h.world.style.transform,original=h.at('conclusion').style.top;
    h.get('[data-reader-canvas-tool=navigator]').click();
    h.choose(2);
    assert.deepEqual(h.cards(),['book','chapter','conclusion']);
    assert.notEqual(h.at('conclusion').style.top,original);
    assert.equal(h.el.querySelectorAll('.reader-canvas-connections path').length,2);
    assert.equal(h.el.querySelectorAll('.reader-canvas-nav-card').length,3);
    h.key('1');assert.deepEqual(h.cards(),['book']);
    h.key('0');assert.equal(h.cards().length,6);
    assert.equal(h.el.querySelectorAll('.reader-canvas-nav-card').length,6);
    assert.equal(h.at('conclusion').style.top,original);
    assert.equal(h.world.style.transform,start);assert.equal(h.layouts.length,0);
    assert.equal(JSON.stringify(tree),snapshot);
  }finally{h.close();}
});
for(const mode of ['free','structure','outline','tree'] as const)test('same-level selection moves only that row, undo is safe after expanding · '+mode,()=>{
  const h=setup({mode});try{
    h.map.focus('book');const before=h.layouts[0].positions;
    h.choose(2);h.choose(2,true);
    assert.equal(h.el.querySelectorAll('[data-selected=true]').length,2);
    h.key('ArrowDown');const after=h.layouts.at(-1)!.positions;
    for(const id of Object.keys(before))assert.deepEqual(after[id],{x:before[id].x,y:before[id].y+(['chapter','conclusion'].includes(id)?24:0)});
    h.key('0');assert.equal(parseFloat(h.at('conclusion').style.top),after.conclusion.y);
    h.key('z',h.el,{ctrlKey:true});assert.deepEqual(h.layouts.at(-1)!.positions,before);
    h.choose(1);h.key('a',h.el,{ctrlKey:true});h.key('ArrowRight');
    assert.deepEqual(h.layouts.at(-1)!.positions.thought,before.thought);
  }finally{h.close();}
});
test('find reveals hidden personal notes. Editing, shortcuts and menu focus never swallow input',()=>{
  const h=setup();try{
    h.key('2');h.key('1',h.el,{isComposing:true});h.key('1',h.el,{altKey:true});
    assert.equal(h.cards().length,3);
    h.key('f',h.el,{ctrlKey:true});const input=h.get('[data-reader-canvas-find]') as HTMLInputElement;
    h.key('1',input);assert.equal(h.cards().length,3);
    input.value='thought';input.dispatchEvent(new h.dom.window.Event('input'));
    assert.equal(h.get('[data-find-hit]'),h.at('thought'));h.key('Escape',input);
    h.get('[data-reader-map-levels]').click();h.key('Escape',h.get('[data-reader-show-level="2"]'));
    assert.equal(h.get('[data-reader-map-levels]').getAttribute('aria-expanded'),'false');
    assert.equal(h.dom.window.document.activeElement,h.get('[data-reader-map-levels]'));
  }finally{h.close();}
  const edit=setup({draft:true});try{
    edit.key('1');assert.equal(edit.at('draft'),edit.draft);assert.equal(edit.draft.value,'尚未保存的草稿');
    assert.equal(edit.layouts.length,0);
  }finally{edit.close();}
});
test('the visible menu accepts its advertised number keys and returns focus to the canvas',()=>{
  const h=setup();try{
    const opener=h.get('[data-reader-map-levels]');
    opener.click();
    const step=h.get('[data-reader-show-level="0"]');
    assert.equal(h.dom.window.document.activeElement,step);
    h.key('2',step,{ctrlKey:true});
    h.key('1',step,{isComposing:true});
    assert.equal(opener.getAttribute('aria-expanded'),'true');
    h.key('2',step);
    assert.equal(h.cards().length,3);
    assert.equal(opener.getAttribute('aria-expanded'),'false');
    assert.equal(h.dom.window.document.activeElement,h.el);
    h.key('0');assert.equal(h.cards().length,6);
  }finally{h.close();}
});
test('frame batching consumes all deltas, persists the final drag, cancels without a late paint and flushes on disposal',()=>{
  const h=setup({raf:true});try{
    const start=h.world.style.transform;
    for(let i=0;i<20;i++)h.wheel(3);
    assert.equal(h.callbacks.size,1);assert.equal(h.world.style.transform,start);h.tick();
    assert.notEqual(h.world.style.transform,start);h.map.flush();assert.equal(h.layouts.length,1);
    const before=h.layouts.at(-1)!;
    h.pointer('pointerdown',100,h.get('[data-reader-canvas-handle=chapter]'));
    for(let i=1;i<=7;i++)h.pointer('pointermove',100+i*5);
    assert.equal(h.callbacks.size,1);
    h.pointer('pointerup',141);assert.equal(h.callbacks.size,0);h.tick();
    assert.equal(h.layouts.at(-1)!.positions.chapter.x,before.positions.chapter.x+41);
    const saved=h.world.style.transform;
    h.pointer('pointerdown',100);h.pointer('pointermove',152);h.pointer('pointercancel',152);h.tick();
    assert.equal(h.world.style.transform,saved);
    h.wheel(19);h.map.dispose();assert.equal(h.callbacks.size,0);h.tick();
    assert.equal(h.layouts.length,3);assert.equal(h.layouts.at(-1)!.view!.y,before.view!.y-19);
  }finally{h.close();}
});
test('subpixel minimap motion is deferred while the card follows the pointer and caught up on release',()=>{
  const h=setup({tree:node('root',Array.from({length:49},(_,i)=>node('part'+i)))});
  try{
    h.get('[data-reader-canvas-tool=navigator]').click();
    h.pointer('pointerdown',100,h.get('[data-reader-canvas-handle=root]'));
    const marker=h.get('.reader-canvas-nav-selected'),x=Number(marker.getAttribute('x'));
    h.pointer('pointermove',108);
    assert.ok(h.at('root').style.transform.includes('8px'));
    assert.equal(Number(marker.getAttribute('x')),x);
    h.pointer('pointerup',108);
    assert.equal(Number(marker.getAttribute('x')),x+8);
    assert.equal(h.layouts.at(-1)!.positions.root.x,x+8);
  }finally{h.close();}
});
test('mid-sized maps keep same-level selection when cards move beyond the viewport',()=>{
  const h=setup({tree:node('root',Array.from({length:49},(_,i)=>node('part'+i)))});
  try{
    h.map.focus('part0');assert.ok(h.cards().length<50);
    h.choose(2,true);
    h.map.focus('part48');assert.equal(h.at('part48').dataset.selected,'true');
    h.map.focus('part0');assert.equal(h.at('part0').dataset.selected,'true');
  }finally{h.close();}
});
test('large trees cull distant edges, retain crossing paths and remount the right cards after focus',()=>{
  const h=setup({tree:node('root',Array.from({length:90},(_,i)=>node('section'+i,[node('leaf'+i)])))});
  try{
    h.map.focus('leaf0');assert.ok(h.at('leaf0'));
    assert.ok(h.el.querySelectorAll('.reader-canvas-connections path').length<50);
    h.map.focus('leaf89');assert.ok(h.at('leaf89'));
    h.choose(1);assert.equal(h.el.querySelectorAll('.reader-canvas-connections path').length,0);
    h.map.focus('leaf35');assert.ok(h.at('leaf35'));assert.ok(h.el.querySelector('.reader-canvas-connections path'));
  }finally{h.close();}
});
test('original map reprojects plain vendor data without changing saved tree or link identities',async()=>{
  const h=shell(),snapshot=JSON.stringify(tree),states:any[]=[];
  const vendor={setLayout(){},setData:(data:unknown)=>states.push(data),on(){},off(){},resize(){},destroy(){}} as unknown as ReaderMapInstance;
  const map=new ReaderMindMap(h.el,{tree},()=>{},err=>assert.fail(String(err)),async()=>()=>vendor);
  try{
    await new Promise(r=>setTimeout(r,0));
    h.choose(2);assert.equal(states.at(-1).children[0].children.length,0);
    assert.equal(h.el.querySelector('[data-reader-select-level]'),null);
    map.focus('thought');assert.equal(states.at(-1).children[0].children[0].children[0].data.uid,'thought');
    h.choose(1);assert.deepEqual(states.at(-1).children,[]);h.choose(0);
    assert.equal(states.at(-1).children.length,2);assert.equal(JSON.stringify(tree),snapshot);
  }finally{map.dispose();h.dom.window.close();}
});

test('the active map alone retains its depth across a remount, including the next layout',()=>{
  const h=shell(),preference={limit:0},save=()=>assert.fail('changing depth should not persist a layout');
  const open=(pref:{limit:number})=>new ReaderMapCanvas(h.el,tree,()=>{},undefined,undefined,{mode:'tree',layout:{positions:{},view:null},change:save},pref);
  let graph=open(preference);
  try{
    h.choose(2);graph.dispose();graph=open(preference);
    assert.equal(h.el.querySelectorAll('[data-reader-canvas-card]').length,3);
    assert.equal(h.get('[data-reader-map-levels]').dataset.limit,'2');
    graph.dispose();graph=open({limit:0});
    assert.equal(h.el.querySelectorAll('[data-reader-canvas-card]').length,6);
    assert.equal(preference.limit,2);
  }finally{graph.dispose();h.dom.window.close();}
});
test('a branch that crosses the viewport stays connected when both cards are offscreen',()=>{
  const children=Array.from({length:84},(_,i)=>node('item'+i));
  const positions=Object.fromEntries(children.map(c=>[c.id,{x:3000,y:5000}]));
  positions.root={x:-1500,y:100};positions.item0={x:1800,y:100};
  const h=setup({tree:node('root',children),layout:{positions,view:{x:0,y:0,scale:1}}});
  try{
    assert.equal(h.cards().length,0);
    assert.ok([...h.el.querySelectorAll('path')].some(p=>p.getAttribute('d')?.endsWith('1800 160')));
  }finally{h.close();}
});
test('leaving a low zoom overview releases cards again, without requiring a pan',()=>{
  const h=setup({tree:node('root',Array.from({length:120},(_,i)=>node('item'+i)))});
  try{
    h.map.fit();const atOverview=h.cards().length;
    for(let i=0;i<11;i++)h.map.zoom(1);
    assert.ok(h.cards().length<atOverview/2);
  }finally{h.close();}
});
test('wheel updates stay inside long text until it reaches the edge, then pass through to the canvas',()=>{
  const h=setup({raf:true});
  try{
    const body=h.at('thought').querySelector<HTMLElement>('.reader-canvas-card-text')!;
    Object.defineProperties(body,{scrollHeight:{value:600},clientHeight:{value:200}});
    const wheel=()=>body.dispatchEvent(new h.dom.window.WheelEvent('wheel',{deltaY:50,bubbles:true,cancelable:true}));
    assert.ok(wheel());assert.equal(h.callbacks.size,0);
    body.scrollTop=400;assert.equal(wheel(),false);assert.equal(h.callbacks.size,1);h.tick();
    h.map.flush();assert.equal(h.layouts.length,1);
  }finally{h.close();}
});

test('switching away detaches drawing and minimap while preserving draft identity and viewport',()=>{
  const h=setup({draft:true,mode:'free'});
  try{
    h.map.zoom(-1);h.get('[data-reader-canvas-tool=navigator]').click();
    const pose=h.world.style.transform,cards=h.cards(),markers=h.el.querySelectorAll('.reader-canvas-nav-card').length;
    assert.ok(markers>0);
    for(let i=0;i<3;i++){
      h.el.hidden=true;h.map.resize();h.map.suspend();
      assert.deepEqual(h.cards(),['draft']);
      assert.equal(h.el.querySelectorAll('.reader-canvas-connections path,.reader-canvas-nav-card').length,0);
      assert.equal(h.at('draft'),h.draft);assert.equal(h.draft.value,'尚未保存的草稿');
      h.el.hidden=false;h.map.resize();
      assert.equal(h.world.style.transform,pose);assert.deepEqual(h.cards(),cards);
      assert.equal(h.el.querySelectorAll('.reader-canvas-nav-card').length,markers);
      assert.equal(h.el.querySelectorAll('.reader-canvas-connections path').length,cards.length-1);
    }
  }finally{h.close();}
});
test('canvas keeps a filtered projection and zoom across hidden-tab memory release',()=>{
  const h=setup();
  try{
    h.choose(2);h.map.zoom(1);
    const view=h.world.style.transform;
    h.map.suspend();assert.equal(h.cards().length,0);
    h.map.resize();assert.equal(h.world.style.transform,view);
    assert.deepEqual(h.cards(),['book','chapter','conclusion']);
    h.choose(0);assert.equal(h.cards().length,6);
  }finally{h.close();}
});
test('readonly outline releases the vendor and restores exact layout, collapsed branch, level and viewport',async()=>{
  const h=shell(),options:Record<string,unknown>[]=[];
  let destroyed=0,updates=0;
  const root={data:{uid:'book',expand:false},children:[]},view={state:{x:80,y:10,scale:1.5}};
  const map=new ReaderMindMap(h.el,{tree},()=>{},e=>assert.fail(String(e)),async()=>input=>{
    options.push(input);
    return {getData:()=>({root,layout:'organizationStructure',view}),setData:()=>{updates++;},on(){},off(){},setLayout(){},
      destroy(){destroyed++;},resize(){},setThemeConfig(){},view:{fit(){},enlarge(){},narrow(){}}};
  });
  try{
    await new Promise(r=>setTimeout(r,0));
    assert.equal(options[0].enableDragModifyNodeWidth,false);h.choose(2);assert.equal(updates,1);
    h.el.hidden=true;map.resize();map.suspend();assert.equal(destroyed,1);
    h.el.hidden=false;map.resize();await new Promise(r=>setTimeout(r,0));
    assert.equal(options[1].layout,'organizationStructure');assert.deepEqual(options[1].viewData,view);
    assert.deepEqual(options[1].data,root);assert.equal(updates,1);
    assert.equal(h.el.querySelectorAll('[data-reader-outline-layout]').length,1);
    h.choose(0);assert.equal(updates,2);
    map.dispose();assert.equal(destroyed,2);
  }finally{map.dispose();h.dom.window.close();}
});
test('a drawing that finishes after suspension cannot clear its replacement, queued vendor draws are cancelled',async()=>{
  const h=shell(),end=new Set<()=>void>();
  const destroyed:number[]=[];
  let mounted=0,timerFired=false;
  const map=new ReaderMindMap(h.el,{tree},()=>{},e=>assert.fail(String(e)),async()=>input=>{
    const id=++mounted,surface=input.el as HTMLElement;
    const renderer={root:{},moveNodeToCenter(){},isRendering:id===1,
      renderTimer:id===2?setTimeout(()=>{timerFired=true;},1) as unknown as number:undefined};
    surface.dataset.instance=String(id);
    return {getData:()=>({root:{data:{uid:'book'}},layout:'logicalStructure',view:{}}),renderer,
      on:(event,fn)=>{if(id===1&&event==='node_tree_render_end')end.add(fn);},
      off:(event,fn)=>{if(event==='node_tree_render_end')end.delete(fn);},resize(){},setThemeConfig(){},
      destroy(){destroyed.push(id);surface.replaceChildren();},view:{fit(){},enlarge(){},narrow(){}}};
  });
  try{
    await new Promise(r=>setTimeout(r,0));map.suspend();
    assert.equal(h.el.querySelector('[data-instance="1"]'),null);assert.equal(destroyed.length,0);
    map.resize();await new Promise(r=>setTimeout(r,0));
    assert.equal(end.size,1);for(const finish of end)finish();
    assert.deepEqual(destroyed,[1]);assert.ok(h.el.querySelector('[data-instance="2"]'));
    map.dispose();await new Promise(r=>setTimeout(r,5));
    assert.equal(timerFired,false);assert.deepEqual(destroyed,[1,2]);assert.equal(end.size,0);
  }finally{map.dispose();h.dom.window.close();}
});

test('readonly outline keeps source evidence outside SVG and restores sparse collapses and depth without a full export',async()=>{
  const h=shell(),options:Record<string,unknown>[]=[],view={state:{x:50,y:25,scale:1.2}};
  const ref={kind:'block' as const,documentId:'20261201090000-src0001',blockId:'20261201090000-blk0001',digest:'digest'};
  const book={...tree,sourceRefs:[ref]},snapshot=JSON.stringify(book);
  let click:(...args:any[])=>void=()=>{},located=false,updates=0;
  const map=new ReaderMindMap(h.el,{tree:book},(source,original)=>{
    assert.equal(source,ref);assert.equal(original,book);located=true;
  },e=>assert.fail(String(e)),async()=>input=>{
    options.push(input);
    const renderer={renderTree:input.data as any,root:{},moveNodeToCenter(){}};
    return {
      getLayout:()=>'catalogOrganization',getData:()=>assert.fail('Avoid exporting the entire immutable tree'),
      renderer,setData(data){renderer.renderTree=data;updates++;},on(event,cb){if(event==='node_click')click=cb;},off(){},setLayout(){},
      destroy(){view.state.x=0;},resize(){},setThemeConfig(){},view:{getTransformData:()=>view,fit(){},enlarge(){},narrow(){}}
    };
  },undefined,undefined,{limit:3});
  try{
    await new Promise(r=>setTimeout(r,0));
    const initial=options[0].data as any;
    const render=options[0].customCreateNodeContent as (node:{getData:(key:string)=>unknown})=>HTMLElement;
    const label=(depth:number,text:string)=>render({getData:key=>key==='text'?text:key==='readerDepth'?depth:undefined});
    const card=label(2,'第一条');
    card.append(h.dom.window.document.createElement('button'));
    const later=label(5,'<b>另一条</b>');
    assert.equal(later.childElementCount,0);assert.equal(later.textContent,'<b>另一条</b>');
    assert.equal(later.dataset.readerMapDepth,'5');
    assert.equal(later.style.getPropertyValue('--reader-node-accent'),card.style.getPropertyValue('--reader-node-accent'));
    assert.equal(updates,0);assert.equal(Object.hasOwn(initial.data,'sourceRefs'),false);
    assert.deepEqual(initial.children[0].children[0].children,[]);
    initial.children[0].data.expand=false;
    h.el.hidden=true;map.resize();
    initial.children[0].data.expand=true;
    h.el.hidden=false;map.resize();await new Promise(r=>setTimeout(r,0));
    const restored=options[1].data as any;
    assert.equal(restored.children[0].data.expand,false);
    assert.equal(restored.children[1].data.expand,true);
    assert.equal(options[1].layout,'catalogOrganization');
    assert.deepEqual(options[1].viewData,{state:{x:50,y:25,scale:1.2}});
    assert.equal(h.get('[data-reader-map-levels]').dataset.limit,'3');
    click({getData:()=>book.id});assert.ok(located);
    h.choose(0);assert.equal(updates,1);
    assert.equal(JSON.stringify(book),snapshot);
  }finally{map.dispose();h.dom.window.close();}
});
test('a large hidden canvas sheds its graph index, keeping IME, undo, search, zoom and text scroll',()=>{
  const h=setup({draft:true,mode:'free',tree:node('book',[...tree.children,...Array.from({length:150},(_,i)=>node('p'+i))])});
  try{
    h.map.focus('p149');h.at('p149').click();h.key('ArrowRight');
    const x=parseFloat(h.at('p149').style.left);
    h.key('f',h.el,{ctrlKey:true});
    const search=h.get('[data-reader-canvas-find]') as HTMLInputElement;
    search.value='p149';search.dispatchEvent(new h.dom.window.Event('input'));
    h.map.zoom(1);
    const pose=h.world.style.transform,writes=h.layouts.length;
    const body=h.at('p149').querySelector<HTMLElement>('.reader-canvas-card-text')!;
    body.scrollTop=63;body.dispatchEvent(new h.dom.window.Event('scroll'));
    h.draft.focus();h.draft.setSelectionRange(1,3);
    h.draft.dispatchEvent(new h.dom.window.CompositionEvent('compositionstart'));
    for(let i=0;i<3;i++){
      h.el.setAttribute('aria-hidden','true');h.map.resize();h.map.suspend();
      const compact=h.map as unknown as {cards:Map<string,unknown>;connectors:unknown[];incident:Map<string,unknown>};
      assert.deepEqual([compact.cards.size,compact.connectors.length,compact.incident.size],[0,0,0]);
      assert.deepEqual(h.cards(),['draft']);assert.equal(h.at('draft'),h.draft);
      h.el.removeAttribute('aria-hidden');h.map.resize();
      assert.equal(h.world.style.transform,pose);assert.equal(h.layouts.length,writes);
      assert.equal(h.at('p149').dataset.selected,'true');
      assert.equal(h.at('p149').hasAttribute('data-find-hit'),true);
      assert.equal(h.at('p149').querySelector('.reader-canvas-card-text')!.scrollTop,63);
      assert.equal(parseFloat(h.at('p149').style.left),x);
      assert.equal(h.draft.value,'尚未保存的草稿');
      assert.deepEqual([h.draft.selectionStart,h.draft.selectionEnd],[1,3]);
    }
    h.draft.dispatchEvent(new h.dom.window.CompositionEvent('compositionend'));
    h.key('z',h.el,{ctrlKey:true});assert.equal(parseFloat(h.at('p149').style.left),x-24);
  }finally{h.close();}
});
