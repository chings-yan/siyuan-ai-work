import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ReaderMindMap, readerMapData, type ReaderMapFactory, type ReaderMapInstance } from '../src/reader/mindmap.ts';
import type { ReaderOutlineMap, ReaderTreeNode } from '../src/reader/contracts.ts';
import {MapReadingView} from '../src/reader/map-reading-view.ts';
import {readerMapsMarkup} from '../src/reader/maps-panel.ts';
import {markPluginRoot,scopePluginStyles} from '../src/plugin-identity.ts';
import {READER_MAP_APPEARANCE_CSS} from '../src/reader/map-appearance.ts';
const map:ReaderOutlineMap={schemaVersion:1,mapDocumentId:'20261115090000-map0001',kind:'outline',sourceDocumentId:'20261115090000-source1',workspaceId:null,title:'原文大纲',scope:{kind:'full-document'},sourceSnapshotDigest:'digest',generatedBy:null,tree:{id:'root',text:'<script>plain label</script>',sourceRefs:[{kind:'document',documentId:'20261115090000-source1',digest:'digest'}],children:[{id:'child',text:'第一章',sourceRefs:[{kind:'block',documentId:'20261115090000-source1',blockId:'20261115090000-head001',digest:'digest'}],children:[]}]}};
const tick=async()=>{for(let i=0;i<4;i++)await new Promise<void>(r=>setImmediate(r));};

for(const name of ['siyuan-ai-collab','siyuan-hermes-workbench'])test('scoped map palette follows the host theme without styling another plugin: '+name,()=>{
 const dom=new JSDOM('<html data-theme-mode="light"><head></head><body><main class="hermes-reader"></main><aside class="hermes-reader"></aside></body></html>');
 const doc=dom.window.document,root=doc.querySelector<HTMLElement>('main')!,other=doc.querySelector<HTMLElement>('aside')!;
 markPluginRoot(root,name);markPluginRoot(other,'another-plugin');const style=doc.createElement('style');style.textContent=scopePluginStyles(READER_MAP_APPEARANCE_CSS,name);doc.head.append(style);
 try{
  // jsdom returns unresolved CSS declarations. The host can replace colors
  // without changing its mode flag, so resolve the role through host tokens.
  for(const mode of ['light','dark','1']){
   doc.documentElement.dataset.themeMode=mode;
   const colors=dom.window.getComputedStyle(root);
   assert.match(colors.getPropertyValue('--reader-map-claim'),/var\(--b3-card-success-color/);
   assert.match(colors.getPropertyValue('--reader-map-caveat'),/var\(--b3-card-warning-color/);
   assert.match(colors.getPropertyValue('--reader-map-topic'),/var\(--b3-theme-primary\)/);
   assert.equal(colors.getPropertyValue('--b3-theme-primary'),'');
  }
  assert.equal(dom.window.getComputedStyle(other).getPropertyValue('--reader-map-claim'),'');
 }finally{dom.window.close();}
});

test('map colors distinguish real roles and depth without classifying old untyped nodes or mutating saved trees',async()=>{
 const c=canvas();c.show();let options:Record<string,unknown>|undefined;
 const tree:ReaderTreeNode={id:'book',text:'核心问题',readingRole:'topic',sourceRefs:[],children:['claim','caveat','inference'].map((r,i)=>({id:'n'+i,text:'合成观点 '+i,readingRole:r as ReaderTreeNode['readingRole'],sourceRefs:[],children:[]}))};
 tree.children.push({id:'legacy',text:'旧图正文',sourceRefs:[],children:[]});const before=JSON.stringify(tree);
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
 const adapter=new ReaderMindMap(c.element,{tree},()=>{},e=>assert.fail(String(e)),async()=>o=>{options=o;return instance;});
 try{await tick();const data=options!.data as any,render=options!.customCreateNodeContent as any;
  const labels=[data,...data.children].map(n=>render({getData:(k:string)=>n.data[k]}) as HTMLElement);
  assert.equal(new Set(labels.slice(0,4).map(n=>n.style.getPropertyValue('--reader-node-accent'))).size,4);
  assert.deepEqual(labels.slice(0,4).map(n=>n.dataset.readerMapNodeRole),['topic','claim','caveat','inference']);
  assert.match(labels[1].textContent!,/原文主张/);assert.match(labels[2].textContent!,/条件与局限/);assert.match(labels[3].textContent!,/AI 推论/);
  assert.equal(labels[4].dataset.readerMapNodeRole,undefined);assert.doesNotMatch(labels[4].textContent!,/原文主张/);
  assert.equal(labels[0].dataset.readerMapDepth,'0');assert.equal(labels[4].dataset.readerMapDepth,'1');
  assert.equal(JSON.stringify(tree),before);
 }finally{adapter.dispose();c.dom.window.close();}
});
test('legacy unlabeled topics have no inactive evidence button while their sourced children still locate',()=>{
 const dom=new JSDOM('<div id="panel">'+readerMapsMarkup()+'</div>'),el=dom.window.document.getElementById('panel')!;
 const selected:string[]=[],view=new MapReadingView(el,()=>{},()=>{});
 try{
  const tree={...map.tree,sourceRefs:[]};view.show(tree,node=>selected.push(node.id));
  el.querySelector<HTMLButtonElement>('[data-reader-map-view="reading"]')!.click();
  assert.equal(el.querySelector('[data-reader-map-node-evidence="root"]'),null);
  el.querySelector<HTMLButtonElement>('[data-reader-map-node-evidence="child"]')!.click();
  assert.deepEqual(selected,['child']);
 }finally{view.dispose();dom.window.close();}
});
function canvas(){const dom=new JSDOM('<html><body><div id="map"></div></body></html>');const element=dom.window.document.getElementById('map')!;let visible=false;Object.defineProperties(element,{clientWidth:{get:()=>visible?640:0},clientHeight:{get:()=>visible?400:0}});return {dom,element,show:()=>{visible=true;}};}
test('map waits for usable geometry, uses readonly plain labels, and clicks stored source references',async()=>{
  const c=canvas(),refs:unknown[]=[];let options:Record<string,unknown>|undefined;let click:(...args:any[])=>void=()=>{};let destroyed=0;
  const instance:ReaderMapInstance={on:(event,callback)=>{if(event==='node_click')click=callback;},off:()=>{},resize:()=>{},destroy:()=>{destroyed++;},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
  const adapter=new ReaderMindMap(c.element,map,ref=>{refs.push(ref);},error=>assert.fail(String(error)),async()=>arg=>{options=arg;return instance;});await tick();assert.equal(options,undefined);c.show();adapter.resize();await tick();
  assert.equal((options as Record<string,unknown>|undefined)?.readonly,true);assert.equal((readerMapData(map.tree) as any).data.richText,false);assert.equal((readerMapData(map.tree) as any).data.text,'<script>plain label</script>');
  click({getData:()=> 'child'});assert.deepEqual(refs,[map.tree.children[0].sourceRefs[0]]);adapter.dispose();adapter.dispose();click({getData:()=> 'child'});assert.equal(refs.length,1);assert.equal(destroyed,1);c.dom.window.close();
});
test('closing while map module loads cannot create a late canvas or deliver a late failure',async()=>{
  const c=canvas();c.show();let resolve!:(factory:ReaderMapFactory)=>void;const pending=new Promise<ReaderMapFactory>(r=>resolve=r);const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),()=>pending);adapter.dispose();resolve(()=>{assert.fail('closed map must not instantiate');});await tick();c.dom.window.close();
  const failed=canvas();failed.show();let reject!:(error:Error)=>void;const promise=new Promise<ReaderMapFactory>((_r,j)=>reject=j);let failures=0;const closing=new ReaderMindMap(failed.element,map,()=>{},()=>{failures++;},()=>promise);closing.dispose();reject(Error('module read failed'));await tick();assert.equal(failures,0);failed.dom.window.close();
});

test('late native theme stylesheet load updates map colors and listener is released on dispose',async()=>{
 const c=canvas();c.show();let background='#fff';const applied:Record<string,unknown>[]=[];
 c.dom.window.getComputedStyle=(()=>({getPropertyValue:(name:string)=>name==='--b3-theme-background'?background:name==='--b3-theme-on-background'?'#ddd':'#555'})) as any;
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:theme=>{applied.push(theme);},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>()=>instance);await tick();
 c.dom.window.document.documentElement.dataset.themeMode='dark';await tick();
 const link=c.dom.window.document.createElement('link');link.rel='stylesheet';c.dom.window.document.head.append(link);await tick();
 background='#1e1e1e';link.dispatchEvent(new c.dom.window.Event('load'));await tick();assert.equal(applied.at(-1)?.backgroundColor,background);
 const before=applied.length;adapter.dispose();background='#fff';link.dispatchEvent(new c.dom.window.Event('load'));await tick();assert.equal(applied.length,before);c.dom.window.close();
});
test('map labels use inert text content without per-character SVG layout or HTML interpretation',async()=>{
 const c=canvas();c.show();let options:Record<string,unknown>|undefined;
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>arg=>{options=arg;return instance;});await tick();
 assert.equal(options?.isUseCustomNodeContent,true);const label='<img src=x onerror="alert(1)">\n中文 👩🏽‍💻 '+ '很长的章节标题'.repeat(80);
 const render=options?.customCreateNodeContent as (node:{getData:(key:string)=>unknown})=>HTMLElement;assert.equal(typeof render,'function');const node=render({getData:key=>key==='text'?label:undefined});
 assert.equal(node.textContent,label);assert.equal(node.childElementCount,0);assert.equal(node.querySelector('img,script,a'),null);assert.equal(node.style.whiteSpace,'pre-wrap');assert.equal(node.style.overflowWrap,'anywhere');assert.ok(node.style.maxWidth);assert.match(node.style.color,/var\(--b3-theme-on-background/);
 adapter.dispose();c.dom.window.close();
});
test('unrelated host attribute and stylesheet events do not redraw an unchanged map palette',async()=>{
 const c=canvas();c.show();let calls=0;
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{calls++;},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>()=>instance);await tick();c.dom.window.document.documentElement.style.setProperty('--unrelated','1');await tick();const link=c.dom.window.document.createElement('link');link.rel='stylesheet';c.dom.window.document.head.append(link);link.dispatchEvent(new c.dom.window.Event('load'));await tick();assert.equal(calls,0);adapter.dispose();c.dom.window.close();
});
test('empty labels retain a visible target and host font changes invalidate map geometry',async()=>{
 const c=canvas();c.show();let options:Record<string,unknown>|undefined;let family='Arial';const applied:Record<string,any>[]=[];
 c.dom.window.getComputedStyle=(()=>({getPropertyValue:(name:string)=>name==='--b3-font-family'?family:name==='--b3-theme-background'?'#fff':name==='--b3-theme-on-background'?'#222':'#ddd'})) as any;
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:theme=>applied.push(theme),view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>arg=>{options=arg;return instance;});await tick();const label=(options!.customCreateNodeContent as any)({getData:()=>''}) as HTMLElement;
 assert.equal(label.textContent,'');assert.ok(parseFloat(label.style.minWidth)>0);assert.ok(parseFloat(label.style.minHeight)>0);
 family='monospace';c.dom.window.document.documentElement.style.setProperty('--b3-font-family',family);await tick();assert.equal(applied.at(-1)?.node.fontFamily,family);adapter.dispose();c.dom.window.close();
});

test('caveat and inference labels name their role on the graph and clicks preserve the original node identity',async()=>{
  const c=canvas();c.show();
  let options:Record<string,unknown>|undefined;
  let click:(...args:any[])=>void=()=>{};
  const selected:string[]=[];
  const tree:ReaderTreeNode={id:'root',text:'原文',readingRole:'topic',sourceRefs:[],children:[
    {id:'c',text:'样本量 <b>有限</b>',readingRole:'caveat',sourceRefs:map.tree.sourceRefs,children:[]},
    {id:'i',text:'可能需要更多数据',readingRole:'inference',sourceRefs:[],children:[]}
  ]};
  const instance:ReaderMapInstance={on:(event,fn)=>{if(event==='node_click')click=fn;},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
  const adapter=new ReaderMindMap(c.element,{tree},(ref,node)=>{assert.equal(ref,map.tree.sourceRefs[0]);selected.push(node.id);},
    error=>assert.fail(String(error)),async()=>arg=>{options=arg;return instance;},node=>{selected.push(node.id);});
  try {
    await tick();
    const data=options!.data as {children:{data:Record<string,string>}[]};
    const render=options!.customCreateNodeContent as (node:{getData:(key:string)=>unknown})=>HTMLElement;
    for(const [index,role,label] of [[0,'caveat','条件与局限'],[1,'inference','AI 推论']] as const) {
      const dataNode=data.children[index].data;
      assert.equal(dataNode.uid,tree.children[index].id);
      const node={getData:(key:string)=>dataNode[key]}, element=render(node);
      assert.equal(element.dataset.readerMapNodeRole,role);
      assert.ok(element.textContent!.includes(label));
      assert.ok(element.textContent!.includes(tree.children[index].text));
      assert.equal(element.querySelector('b'),null);
      click(node);
    }
    assert.deepEqual(selected,['c','i']);
    assert.equal(Object.hasOwn((readerMapData(map.tree) as {data:{}}).data,'readingRole'),false);
  } finally {adapter.dispose();c.dom.window.close();}
});
test('renderer data keeps its own copy of nested passage evidence',()=>{
  const ref={...map.tree.sourceRefs[0],quote:'原句',passage:{id:'P1',section:'正文',sectionIndex:0,context:'原句在这里。',quoteOffset:0}};
  const original={...map.tree,sourceRefs:[ref]};
  const rendered=readerMapData(original) as {data:{sourceRefs:(typeof ref)[]}};
  rendered.data.sourceRefs[0].passage.context='显示层修改';
  assert.equal(original.sourceRefs[0].passage.context,'原句在这里。');
});

test('large maps start at readable scale and expose an explicit reset after full-map overview',async()=>{
 const c=canvas();c.show();let options:Record<string,unknown>|undefined;let reset=0;
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}},
  renderer:{root:{},moveNodeToCenter:(_node:unknown,scale?:boolean)=>{assert.equal(scale,true);reset++;}}} as ReaderMapInstance;
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>arg=>{options=arg;return instance;});
 try{await tick();assert.equal(options?.fit,false,'fitting every node into a short canvas makes all text unreadable');
  (adapter as any).readable();assert.equal(reset,1);
 }finally{adapter.dispose();c.dom.window.close();}
});

test('branch navigation focuses a known node at reading scale without changing source data',async()=>{
 const c=canvas();c.show();const child={},moves:unknown[]=[];
 const instance:ReaderMapInstance={on:()=>{},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}},
  renderer:{root:{},findNodeByUid:(id:string)=>id==='child'?child:null,moveNodeToCenter:(node:unknown,reset?:boolean)=>{moves.push(node);assert.equal(reset,true);}}} as ReaderMapInstance;
 const adapter=new ReaderMindMap(c.element,map,()=>{},error=>assert.fail(String(error)),async()=>()=>instance);
 try{await tick();(adapter as any).focus('child');(adapter as any).focus('unknown');assert.deepEqual(moves,[child]);}finally{adapter.dispose();c.dom.window.close();}
});
test('reading list mounts on demand and reviews a personal idea from a single branch without touching the source',async()=>{
 const dom=new JSDOM('<main>'+readerMapsMarkup()+'</main>'),el=dom.window.document.querySelector('main')!;
 const view=new MapReadingView(el,()=>{},()=>{}),marked=new Set<string>();
 const button=(selector:string)=>el.querySelector<HTMLButtonElement>(selector)!;
 try{
  const note={id:'n',text:'我的理解',sourceRefs:[],children:[]};
  const personal={...note,children:[{...note,id:'continuation',text:'补充观察'}]};
  const tree={...map.tree,children:[{...note,id:'q',text:'问题',children:[personal]},{...note,id:'b',text:'另一支'}]};
  const before=JSON.stringify(tree);
  view.show(tree,()=>{},{ids:new Set(['n']),marked:id=>marked.has(id),toggle:async id=>{marked.add(id);}});
  const list=el.querySelector('[data-reader-map-reading-list]')!;
  assert.equal(list.childElementCount,0);
  button('[data-reader-map-view="reading"]').click();
  assert.match(list.textContent!,/另一支/);
  button('[data-focus-branch=q]').click();
  assert.doesNotMatch(list.textContent!,/另一支/);
  assert.equal(list.querySelectorAll('[data-branch-review]').length,1);
  assert.equal(button('[data-branch-review=n]').closest('details:not([open])'),null);
  button('[data-branch-review=n]').click();await tick();
  assert.equal(button('[data-branch-review=n]').getAttribute('aria-pressed'),'true');
  button('[data-reader-map-view="graph"]').click();assert.equal(list.childElementCount,0);
  button('[data-reader-map-view="reading"]').click();
  assert.equal(button('[data-branch-review=n]').textContent,'移出复习');
  assert.equal(JSON.stringify(tree),before);
 }finally{view.dispose();dom.window.close();}
});
test('inactive branch releases its DOM after a short switch and restores scroll, folds and pending review results',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const dom=new JSDOM('<main>'+readerMapsMarkup()+'</main>'),el=dom.window.document.querySelector('main')!;
 const view=new MapReadingView(el,()=>{},()=>{}),button=(sel:string)=>el.querySelector<HTMLButtonElement>(sel)!;
 const list=el.querySelector<HTMLElement>('[data-reader-map-reading-list]')!;
 const branch=el.querySelector<HTMLSelectElement>('[data-reader-map-branch]')!;
 let finish!:()=>void,marked=false;
 const pending=new Promise<void>(r=>{finish=r;});
 const leaf=(id:string):ReaderTreeNode=>({id,text:id,children:[],sourceRefs:[]});
 const tree={...map.tree,children:[{...leaf('q'),children:[leaf('n'),{...leaf('section'),children:[leaf('idea')]}]},leaf('b')]};
 try{
  view.show(tree,()=>{},{ids:new Set(['n']),marked:()=>marked,toggle:async()=>{await pending;marked=true;}});
  button('[data-reader-map-view="reading"]').click();button('[data-focus-branch=q]').click();
  const mark=button('[data-branch-review=n]');
  view.suspend();view.resume();t.mock.timers.tick(1000);assert.equal(button('[data-branch-review=n]'),mark);
  list.querySelectorAll('details')[1].open=false;
  list.scrollTop=160;list.dispatchEvent(new dom.window.Event('scroll'));
  mark.click();view.suspend();t.mock.timers.tick(1000);assert.ok(mark.isConnected);
  finish();await tick();
  assert.equal(list.childElementCount,0);assert.equal(branch.length,0);
  view.resume();
  assert.equal(branch.value,'q');assert.equal(list.scrollTop,160);
  assert.deepEqual([...list.querySelectorAll('details')].map(x=>x.open),[true,false]);
  assert.equal(button('[data-branch-review=n]').getAttribute('aria-pressed'),'true');assert.match(list.textContent!,/已加入/);
  view.suspend();view.show({...tree,children:[leaf('new')]},()=>{});view.resume();
  assert.equal(branch.value,'');assert.match(list.textContent!,/new/);assert.equal(list.scrollTop,0);
 }finally{view.dispose();dom.window.close();}
});
test('a delayed outline factory stays dormant until its tab is shown again',async()=>{
 const c=canvas();c.show();
 let load!:(create:ReaderMapFactory)=>void,draws=0;
 const pending=new Promise<ReaderMapFactory>(resolve=>{load=resolve;});
 const outline=new ReaderMindMap(c.element,map,()=>{},e=>assert.fail(String(e)),()=>pending);
 try{
  outline.suspend();
  load(()=>{draws++;return {on(){},off(){},resize(){},destroy(){},setThemeConfig(){},view:{fit(){},enlarge(){},narrow(){}}};});
  await tick();assert.equal(draws,0);
  c.element.classList.add('fn__none');outline.resize();await tick();assert.equal(draws,0);
  c.element.classList.remove('fn__none');outline.resize();await tick();assert.equal(draws,1);
 }finally{outline.dispose();c.dom.window.close();}
});
