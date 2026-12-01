import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { ReaderMindMap, readerMapData, type ReaderMapFactory, type ReaderMapInstance } from '../src/reader/mindmap.ts';
import type { ReaderOutlineMap, ReaderTreeNode } from '../src/reader/contracts.ts';
const map:ReaderOutlineMap={schemaVersion:1,mapDocumentId:'20261115090000-map0001',kind:'outline',sourceDocumentId:'20261115090000-source1',workspaceId:null,title:'原文大纲',scope:{kind:'full-document'},sourceSnapshotDigest:'digest',generatedBy:null,tree:{id:'root',text:'<script>plain label</script>',sourceRefs:[{kind:'document',documentId:'20261115090000-source1',digest:'digest'}],children:[{id:'child',text:'第一章',sourceRefs:[{kind:'block',documentId:'20261115090000-source1',blockId:'20261115090000-head001',digest:'digest'}],children:[]}]}};
const tick=async()=>{for(let i=0;i<4;i++)await new Promise<void>(r=>setImmediate(r));};
function canvas(){const dom=new JSDOM('<html><body><div id="map"></div></body></html>');const element=dom.window.document.getElementById('map')!;let visible=false;Object.defineProperties(element,{clientWidth:{get:()=>visible?640:0},clientHeight:{get:()=>visible?400:0}});return {dom,element,show:()=>{visible=true;}};}
test('map waits for usable geometry, uses readonly plain labels, and clicks stored source references',async()=>{
  const c=canvas(),refs:unknown[]=[];let options:Record<string,unknown>|undefined;let click:(...args:any[])=>void=()=>{};let destroyed=0;
  const instance:ReaderMapInstance={on:(_event,callback)=>{click=callback;},off:()=>{},resize:()=>{},destroy:()=>{destroyed++;},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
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
  const instance:ReaderMapInstance={on:(_,fn)=>{click=fn;},off:()=>{},resize:()=>{},destroy:()=>{},setThemeConfig:()=>{},view:{fit:()=>{},enlarge:()=>{},narrow:()=>{}}};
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
