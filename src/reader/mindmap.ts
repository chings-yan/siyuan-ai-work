import {createReadonlyOutline} from './outline-svg.ts';
import {MapLevels,type LevelPreference} from './map-levels.ts';
import type { ReaderTreeNode } from './contracts.ts';
import {mapNodeAppearance} from './map-appearance.ts';
import type {CanvasLayout,CanvasPoint} from './map-canvas-state.ts';
export {readerMapRoleLabels} from './map-appearance.ts';
export interface OutlineRenderNode {
  data:{uid:string;expand?:boolean;[key:string]:unknown};
  children?:OutlineRenderNode[];
}
interface OutlineResume {
  layout:string;view:unknown;limit:number;
  collapsed?:Set<string>;
  root?:unknown;
}
export interface ReaderMapInstance {
  getLayout?():string;
  getData?(withConfig:true):{root:unknown;layout:string;view:unknown};
  on(event:string,callback:(...args:any[])=>void):void;
  off(event:string,callback:(...args:any[])=>void):void;
  resize():void;destroy():void;
  setLayout?(layout:string):void;setData?(data:unknown):void;
  setThemeConfig(options:Record<string,unknown>):void;
  view:{getTransformData?():unknown;fit():void;enlarge():void;narrow():void};
  renderer?:{
    renderTree?:OutlineRenderNode;root:unknown;isRendering?:boolean;renderTimer?:number;
    findNodeByUid?(id:string):unknown;moveNodeToCenter(node:unknown,resetScale?:boolean):void;
  };
}
export type ReaderMapFactory=(options:Record<string,unknown>)=>ReaderMapInstance;
export interface ReaderMapEditing {
  select:(node:ReaderTreeNode)=>void;edit:(node:ReaderTreeNode)=>void;
  add?:(node:ReaderTreeNode,point?:CanvasPoint)=>void;personalIds?:Set<string>;isMarked?:(id:string)=>boolean;label?:string;
  selectedId?:string;draft?:{id:string;parentId:string;element:HTMLElement};
  layout?:CanvasLayout;layoutChange?:(layout:CanvasLayout)=>void;
  deselect?:()=>void;evidence?:(node:ReaderTreeNode)=>void;
}
const defaultFactory=async():Promise<ReaderMapFactory>=>{const {default:MindMap}=await import('simple-mind-map/index.js');return options=>new MindMap(options);};
/** Store plain labels only; neither rich text nor user-supplied HTML is enabled. */
export function readerMapData(node:ReaderTreeNode,depth=0,limit=0):unknown {
  return projectNode(node,depth,limit,true);
}
// Evidence is resolved by uid against the original nodes. Only standalone exports
// need their own deep copy; the SVG renderer deep-clones its entire input.
function projectNode(node:ReaderTreeNode,depth:number,limit:number,evidence:boolean,collapsed?:ReadonlySet<string>):unknown {
  return {
    data:{uid:node.id, text:node.text,richText:false,expand:!collapsed?.has(node.id),readerDepth:depth,
      ...(evidence?{sourceRefs:structuredClone(node.sourceRefs)}:{}),
      ...(node.readingRole ? {readingRole:node.readingRole} : {})},
    children:limit&&depth+1>=limit?[]:node.children.map(child=>projectNode(child,depth+1,limit,evidence,collapsed))
  };
}
// In simple-mind-map 0.14 the readonly export copies the render tree twice,
// clears the active selection and serializes the viewport. The outline has no
// mutable content or positioning. Only the expansion flags need to survive.
function outlineState(instance:ReaderMapInstance,limit:number):OutlineResume|undefined {
  const tree=instance.renderer?.renderTree;
  if(tree&&instance.getLayout&&instance.view.getTransformData){
    const collapsed=new Set<string>();
    const visit=(node:OutlineRenderNode)=>{
      if(node.data.expand===false)collapsed.add(node.data.uid);
      if(node.children)for(const child of node.children)visit(child);
    };
    visit(tree);
    return {collapsed,layout:instance.getLayout(),view:structuredClone(instance.view.getTransformData()),limit};
  }
  // Providers exposing only the public, serializable export remain supported.
  const state=instance.getData?.(true);
  if(state?.root&&state.view&&state.layout)return {root:state.root,layout:state.layout,view:state.view,limit};
}
export class ReaderMindMap {
  private instance?:ReaderMapInstance;private disposed=false;private pending=false;private themeObserver?:MutationObserver;private resizeObserver?:ResizeObserver;
  private themeKey='';
  private resume?:OutlineResume;
  private paused=false;
  private focusId?:string;
  private layoutControl?:HTMLElement;
  private surface?:HTMLElement;
  private readonly depths=new Map<string,number>();
  private readonly plainLabels=new Map<number,HTMLElement>();
  private levels?:MapLevels;
  private readonly levelKey=(event:KeyboardEvent)=>{this.levels?.shortcut(event);};
  private readonly rendered=()=>{if(this.focusId)this.focus(this.focusId);};
  private readonly themeLoaded=(event:Event)=>{const target=event.target as Element|null;if(target?.tagName==='LINK'&&target.getAttribute('rel')?.split(/\s+/).includes('stylesheet'))this.applyTheme();};
  private readonly nodes=new Map<string,ReaderTreeNode>();
  private readonly click=(node:{getData?:(key:string)=>unknown;nodeData?:{data?:{uid?:string}}})=>{
    const uid=node.getData?.('uid')??node.nodeData?.data?.uid;
    const selected=typeof uid==='string'?this.nodes.get(uid):undefined;
    if(this.disposed||!selected)return;
    if(this.editing){this.editing.select(selected);return;}
    if(selected.sourceRefs.length)void this.locate(selected.sourceRefs[0],selected);else this.unreferenced?.(selected);
  };
  private readonly doubleClick=(node:{getData?:(key:string)=>unknown;nodeData?:{data?:{uid?:string}}})=>{
    const uid=node.getData?.('uid')??node.nodeData?.data?.uid,selected=typeof uid==='string'?this.nodes.get(uid):undefined;
    if(!this.disposed&&selected)this.editing?.edit(selected);
  };
  private readonly editLabel=(event:Event)=>{
    if(!this.editing||this.disposed||event.type==='keydown'&&((event as KeyboardEvent).key!=='Enter'||(event as KeyboardEvent).isComposing))return;
    const target=event.target as Element|null,label=target?.closest<HTMLElement>('[data-reader-note-node]');
    if(!label||!this.element.contains(label))return;
    event.stopPropagation();event.preventDefault();this.doubleClick({getData:key=>key==='uid'?label.dataset.readerNoteNode:undefined});
  };
  private readonly addBranch=(event:Event)=>{
    const button=(event.target as Element|null)?.closest<HTMLElement>('[data-reader-map-add-branch]');if(!button||!this.element.contains(button)||!this.editing?.add)return;
    event.preventDefault();event.stopPropagation();if(event.type!=='click')return;
    const node=this.nodes.get(button.dataset.readerMapAddBranch??'');if(node&&!this.disposed)this.editing.add(node);
  };
  constructor(private readonly element:HTMLElement,private readonly map:{tree:ReaderTreeNode},private readonly locate:(ref:ReaderTreeNode['sourceRefs'][number],node:ReaderTreeNode)=>void|Promise<void>,private readonly error:(error:unknown)=>void,private readonly loader?:()=>Promise<ReaderMapFactory>,private readonly unreferenced?:(node:ReaderTreeNode)=>void,private readonly editing?:ReaderMapEditing,private readonly preference?:LevelPreference){
    const win=element.ownerDocument.defaultView;if(win?.MutationObserver){this.themeObserver=new win.MutationObserver(()=>this.applyTheme());this.themeObserver.observe(element.ownerDocument.documentElement,{attributes:true,attributeFilter:['data-theme-mode','data-light-theme','data-dark-theme','style','class']});}
    if(win?.ResizeObserver){this.resizeObserver=new win.ResizeObserver(()=>this.resize());this.resizeObserver.observe(element);}
    // SiYuan changes the mode before its linked theme CSS finishes loading.
    element.ownerDocument.addEventListener('load',this.themeLoaded,true);
    if(editing){element.addEventListener('dblclick',this.editLabel);element.addEventListener('keydown',this.editLabel);element.addEventListener('click',this.addBranch,true);element.addEventListener('mousedown',this.addBranch,true);}
    this.resize();
  }
  private theme():Record<string,unknown>{const win=this.element.ownerDocument.defaultView,style=win?.getComputedStyle(this.element);const background=style?.getPropertyValue('--b3-theme-background').trim()||'Canvas',color=style?.getPropertyValue('--b3-theme-on-background').trim()||'CanvasText',border=style?.getPropertyValue('--b3-border-color').trim()||'currentColor',fontFamily=style?.getPropertyValue('--b3-font-family').trim()||'sans-serif';return {backgroundColor:background,lineColor:border,root:{fillColor:background,color,borderColor:border,fontFamily},second:{fillColor:background,color,borderColor:border,fontFamily},node:{fillColor:background,color,borderColor:border,fontFamily}};}
  private applyTheme(){if(this.disposed||!this.instance)return;const theme=this.theme(),key=JSON.stringify(theme);if(key===this.themeKey)return;this.instance.setThemeConfig(theme);this.themeKey=key;}
  /** Official custom-node hook avoids synchronous SVG getBBox for every character. */
  private label(node:{getData:(key:string)=>unknown}):HTMLElement{
    const depth=Number(node.getData('readerDepth')??0),role=node.getData('readingRole');
    // At most three inert templates per visible outline. Cloning avoids parsing
    // the same inline styles and setting CSS properties for every chapter.
    const key=Math.min(2,depth),plain=!role&&!this.editing&&Number.isSafeInteger(depth)&&depth>=0;
    const cached=plain&&this.plainLabels.get(key);
    if(cached){
      const label=cached.cloneNode(false) as HTMLElement;
      label.dataset.readerMapDepth=String(depth);label.textContent=String(node.getData('text')??'');
      return label;
    }
    const content=this.element.ownerDocument.createElement('div');content.textContent=String(node.getData('text')??'');
    content.style.cssText='display:inline-block;box-sizing:border-box;min-width:28px;min-height:33px;max-width:320px;padding:6px 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.5;font-family:var(--b3-font-family, sans-serif);color:var(--b3-theme-on-background);';
    mapNodeAppearance(content,role,depth);
    if(plain)this.plainLabels.set(key,content.cloneNode(false) as HTMLElement);
    if(this.editing){
      content.dataset.readerNoteNode=String(node.getData('uid')??'');content.tabIndex=0;content.setAttribute('role','button');
      content.title=this.editing.label??'双击或按 Enter 编辑笔记';
      const uid=String(node.getData('uid')??'');
      if(this.editing.personalIds?.has(uid)){
        content.dataset.readerMapPersonal='true';content.style.setProperty('--reader-node-accent','var(--reader-map-note, var(--b3-theme-primary))');
        const badge=content.ownerDocument.createElement('small');badge.textContent='我的笔记';badge.style.cssText='display:block;font-size:11px;font-weight:600;color:var(--reader-node-accent);';content.prepend(badge);
      }
      if(this.editing.add){const button=content.ownerDocument.createElement('button');button.type='button';button.textContent='＋';button.dataset.readerMapAddBranch=uid;button.setAttribute('aria-label','从此节点添加想法分支');button.title='添加我的想法';button.style.cssText='display:inline-block;margin-left:8px;border:1px solid var(--b3-border-color);border-radius:50%;width:23px;height:23px;padding:0;background:var(--b3-theme-background);color:var(--b3-theme-on-background);cursor:pointer;font-size:16px;line-height:20px;';content.append(button);}
      // SimpleMindMap suppresses node_dblclick in readonly mode. Keep its mutation
      // commands disabled and open the native block editor from our plain label.
      // Events are delegated on the canvas: the vendor clones this label for SVG.
    }
    return content;
  }
  private index(node:ReaderTreeNode,depth=0){
    this.nodes.set(node.id,node);this.depths.set(node.id,depth);
    for(const child of node.children)this.index(child,depth+1);
  }
  suspend(){
    this.paused=true;
    if(this.disposed||!this.instance)return;
    const state=outlineState(this.instance,this.levels?.limit??0);
    if(!state)return;
    this.resume=state;
    this.releaseRenderer();
  }
  private hidden(){
    return !this.element.isConnected||this.element.closest('[hidden],.fn__none,[aria-hidden="true"]')||
      this.element.ownerDocument.visibilityState==='hidden'||this.element.clientWidth<=0||this.element.clientHeight<=0;
  }
  resize():void{
    if(this.disposed)return;
    if(this.hidden()){this.suspend();return;}
    this.paused=false;
    if(this.instance){this.instance.resize();return;}if(this.pending)return;this.pending=true;
    const factoryPromise=this.loader?.()??(this.editing?defaultFactory():Promise.resolve(createReadonlyOutline));
    void factoryPromise.then(factory=>{if(this.disposed||this.paused||this.hidden())return;
      const theme=this.theme();this.themeKey=JSON.stringify(theme);
      const saved=this.resume;
      // Project the remembered depth before construction. Passing a full tree
      // and immediately calling setData otherwise runs two clone/layout paths.
      const limit=saved?.limit??this.preference?.limit??0;
      const initialLimit=Number.isInteger(limit)&&limit>0?limit:0;
      this.index(this.map.tree);
      if(this.focusId&&!this.nodes.has(this.focusId))this.focusId=undefined;
      // The source outline is read-only. In 0.14.0-fix.3 the unused width
      // handles bind two window listeners per node which survive destroy().
      // Reader drawing/editing uses its own canvas and is unaffected.
      // An in-flight vendor layout spans multiple tasks. Give it its own
      // surface so late completion cannot clear a newer graph or its toolbar.
      const surface=this.surface=this.element.ownerDocument.createElement('div');
      surface.style.cssText='width:100%;height:100%;position:relative;overflow:hidden';
      this.element.prepend(surface);
      this.instance=factory({
        el:surface,data:saved?.root??projectNode(this.map.tree,0,initialLimit,false,saved?.collapsed),
        readonly:true,enableDragModifyNodeWidth:false,layout:saved?.layout??'logicalStructure',
        ...(saved?{viewData:saved.view}:{}),fit:false,initRootNodePosition:['15%','50%'],
        themeConfig:theme,isUseCustomNodeContent:true,
        customCreateNodeContent:(node:{getData:(key:string)=>unknown})=>this.label(node),
        enableFreeDrag:false,mousewheelAction:'move',enableShortcutOnlyWhenMouseInSvg:true,undoRedoLimit:0
      });
      this.instance.on('node_click',this.click);this.instance.on('node_tree_render_end',this.rendered);
      this.resume=undefined;
      if(this.instance.setLayout){
        const bar=this.element.ownerDocument.createElement('div');bar.className='reader-canvas-controls reader-outline-controls';
        const label=this.element.ownerDocument.createElement('div');label.className='reader-canvas-layout';label.textContent='布局 ';
        const select=this.element.ownerDocument.createElement('select');select.setAttribute('aria-label','目录图布局');select.dataset.readerOutlineLayout='';
        for(const [value,text] of Object.entries({logicalStructure:'横向结构',organizationStructure:'纵向树状',catalogOrganization:'目录结构'})){const option=this.element.ownerDocument.createElement('option');option.value=value;option.textContent=text;select.append(option);}
        if(saved)select.value=saved.layout;
        select.onchange=()=>{if(this.disposed)return;this.instance?.setLayout?.(select.value);this.focusId=this.map.tree.id;};label.append(select);bar.append(label);this.element.append(bar);this.layoutControl=bar;
        if(this.instance.setData){
          this.element.tabIndex=0;
          this.element.addEventListener('keydown',this.levelKey);
          let restoring=true;
          this.levels=new MapLevels(this.element,label,this.depths.values(),{show:limit=>{
            if(this.disposed||restoring)return;
            if(this.preference)this.preference.limit=limit;
            this.focusId=this.map.tree.id;
            this.instance?.setData?.(projectNode(this.map.tree,0,limit,false));
          }});
          if(initialLimit)this.levels.choose(initialLimit);
          if(!saved&&this.levels.limit&&!this.focusId)this.focusId=this.map.tree.id;
          restoring=false;
        }
      }
    }).catch(error=>{if(!this.disposed)this.error(error);}).finally(()=>{this.pending=false;});
  }
  focus(id:string):void{
    if(this.disposed)return;
    if(!this.instance){this.focusId=id;return;}
    if(!this.nodes.has(id))return;
    const level=this.depths.get(id)!+1;
    if(this.levels?.limit&&level>this.levels.limit){
      this.levels.choose(level);this.focusId=id;return;
    }
    this.focusId=id;
    const renderer=this.instance?.renderer,node=renderer?.findNodeByUid?.(id)??(id===this.map.tree.id?renderer?.root:undefined);
    if(node&&renderer){this.focusId=undefined;renderer.moveNodeToCenter(node,true);}
  }
  readable():void{if(!this.disposed&&this.instance?.renderer)this.instance.renderer.moveNodeToCenter(this.instance.renderer.root,true);}
  fit():void{if(!this.disposed)this.instance?.view.fit();}
  zoom(direction:1|-1):void{if(!this.disposed){if(direction===1)this.instance?.view.enlarge();else this.instance?.view.narrow();}}
  private releaseRenderer(){
    this.levels?.dispose();this.levels=undefined;
    this.nodes.clear();this.depths.clear();this.plainLabels.clear();
    this.element.removeEventListener('keydown',this.levelKey);
    this.layoutControl?.remove();this.layoutControl=undefined;
    this.surface?.remove();this.surface=undefined;
    const instance=this.instance;this.instance=undefined;
    if(!instance)return;
    instance.off('node_click',this.click);
    instance.off('node_tree_render_end',this.rendered);
    // simple-mind-map 0.14 schedules even its first render with a timer.
    // destroy() nulls el but does not cancel this timer or an active layout.
    const finish=()=>{
      instance.off('node_tree_render_end',finish);
      if(instance.renderer?.renderTimer!=null)clearTimeout(instance.renderer.renderTimer);
      instance.destroy();
    };
    if(instance.renderer?.isRendering)instance.on('node_tree_render_end',finish);
    else finish();
  }
  dispose():void{
    if(this.disposed)return;
    this.disposed=true;this.resume=undefined;this.resizeObserver?.disconnect();this.themeObserver?.disconnect();
    this.element.ownerDocument.removeEventListener('load',this.themeLoaded,true);
    this.element.removeEventListener('dblclick',this.editLabel);this.element.removeEventListener('keydown',this.editLabel);
    this.element.removeEventListener('click',this.addBranch,true);this.element.removeEventListener('mousedown',this.addBranch,true);
    this.releaseRenderer();
  }
}
