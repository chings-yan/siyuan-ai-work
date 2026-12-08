import type { ReaderTreeNode } from './contracts.ts';
import {mapNodeAppearance} from './map-appearance.ts';
export {readerMapRoleLabels} from './map-appearance.ts';
export interface ReaderMapInstance {on(event:string,callback:(...args:any[])=>void):void;off(event:string,callback:(...args:any[])=>void):void;resize():void;destroy():void;setThemeConfig(options:Record<string,unknown>):void;view:{fit():void;enlarge():void;narrow():void};renderer?:{root:unknown;findNodeByUid?(id:string):unknown;moveNodeToCenter(node:unknown,resetScale?:boolean):void}}
export type ReaderMapFactory=(options:Record<string,unknown>)=>ReaderMapInstance;
const defaultFactory=async():Promise<ReaderMapFactory>=>{const {default:MindMap}=await import('simple-mind-map/index.js');return options=>new MindMap(options);};
/** Store plain labels only; neither rich text nor user-supplied HTML is enabled. */
export function readerMapData(node:ReaderTreeNode,depth=0):unknown {
  return {
    data:{uid:node.id, text:node.text, sourceRefs:structuredClone(node.sourceRefs), richText:false, expand:true,readerDepth:depth,
      ...(node.readingRole ? {readingRole:node.readingRole} : {})},
    children:node.children.map(child=>readerMapData(child,depth+1))
  };
}
export class ReaderMindMap {
  private instance?:ReaderMapInstance;private disposed=false;private pending=false;private themeObserver?:MutationObserver;private resizeObserver?:ResizeObserver;
  private themeKey='';
  private focusId?:string;
  private readonly rendered=()=>{if(this.focusId)this.focus(this.focusId);};
  private readonly themeLoaded=(event:Event)=>{const target=event.target as Element|null;if(target?.tagName==='LINK'&&target.getAttribute('rel')?.split(/\s+/).includes('stylesheet'))this.applyTheme();};
  private readonly nodes=new Map<string,ReaderTreeNode>();
  private readonly click=(node:{getData?:(key:string)=>unknown;nodeData?:{data?:{uid?:string}}})=>{
    const uid=node.getData?.('uid')??node.nodeData?.data?.uid;
    const selected=typeof uid==='string'?this.nodes.get(uid):undefined;
    if(this.disposed||!selected)return;
    if(selected.sourceRefs.length)void this.locate(selected.sourceRefs[0],selected);else this.unreferenced?.(selected);
  };
  constructor(private readonly element:HTMLElement,private readonly map:{tree:ReaderTreeNode},private readonly locate:(ref:ReaderTreeNode['sourceRefs'][number],node:ReaderTreeNode)=>void|Promise<void>,private readonly error:(error:unknown)=>void,private readonly loader:()=>Promise<ReaderMapFactory>=defaultFactory,private readonly unreferenced?:(node:ReaderTreeNode)=>void){
    const collect=(node:ReaderTreeNode)=>{this.nodes.set(node.id,node);node.children.forEach(collect);};collect(map.tree);
    const win=element.ownerDocument.defaultView;if(win?.MutationObserver){this.themeObserver=new win.MutationObserver(()=>this.applyTheme());this.themeObserver.observe(element.ownerDocument.documentElement,{attributes:true,attributeFilter:['data-theme-mode','data-light-theme','data-dark-theme','style','class']});}
    if(win?.ResizeObserver){this.resizeObserver=new win.ResizeObserver(()=>this.resize());this.resizeObserver.observe(element);}
    // SiYuan changes the mode before its linked theme CSS finishes loading.
    element.ownerDocument.addEventListener('load',this.themeLoaded,true);
    this.resize();
  }
  private theme():Record<string,unknown>{const win=this.element.ownerDocument.defaultView,style=win?.getComputedStyle(this.element);const background=style?.getPropertyValue('--b3-theme-background').trim()||'#fff',color=style?.getPropertyValue('--b3-theme-on-background').trim()||'#222',border=style?.getPropertyValue('--b3-border-color').trim()||'#c9cdd4',fontFamily=style?.getPropertyValue('--b3-font-family').trim()||'sans-serif';return {backgroundColor:background,lineColor:border,root:{fillColor:background,color,borderColor:border,fontFamily},second:{fillColor:background,color,borderColor:border,fontFamily},node:{fillColor:background,color,borderColor:border,fontFamily}};}
  private applyTheme(){if(this.disposed||!this.instance)return;const theme=this.theme(),key=JSON.stringify(theme);if(key===this.themeKey)return;this.instance.setThemeConfig(theme);this.themeKey=key;}
  /** Official custom-node hook avoids synchronous SVG getBBox for every character. */
  private label(node:{getData:(key:string)=>unknown}):HTMLElement{
    const content=this.element.ownerDocument.createElement('div');content.textContent=String(node.getData('text')??'');
    content.style.cssText='display:inline-block;box-sizing:border-box;min-width:28px;min-height:33px;max-width:320px;padding:6px 10px;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.5;font-family:var(--b3-font-family, sans-serif);color:var(--b3-theme-on-background, #222);';
    mapNodeAppearance(content,node.getData('readingRole'),Number(node.getData('readerDepth')??0));
    return content;
  }
  resize():void{
    if(this.disposed||!this.element.isConnected||this.element.clientWidth<=0||this.element.clientHeight<=0)return;
    if(this.instance){this.instance.resize();return;}if(this.pending)return;this.pending=true;
    void this.loader().then(factory=>{if(this.disposed||!this.element.isConnected||this.element.clientWidth<=0||this.element.clientHeight<=0)return;
      const theme=this.theme();this.themeKey=JSON.stringify(theme);
      this.instance=factory({el:this.element,data:readerMapData(this.map.tree),readonly:true,layout:'logicalStructure',fit:false,initRootNodePosition:['15%','50%'],themeConfig:theme,isUseCustomNodeContent:true,customCreateNodeContent:(node:{getData:(key:string)=>unknown})=>this.label(node),enableFreeDrag:false,mousewheelAction:'move',enableShortcutOnlyWhenMouseInSvg:true,undoRedoLimit:0});this.instance.on('node_click',this.click);this.instance.on('node_tree_render_end',this.rendered);
    }).catch(error=>{if(!this.disposed)this.error(error);}).finally(()=>{this.pending=false;});
  }
  focus(id:string):void{
    if(this.disposed||!this.nodes.has(id))return;this.focusId=id;
    const renderer=this.instance?.renderer,node=renderer?.findNodeByUid?.(id)??(id===this.map.tree.id?renderer?.root:undefined);
    if(node&&renderer){this.focusId=undefined;renderer.moveNodeToCenter(node,true);}
  }
  readable():void{if(!this.disposed&&this.instance?.renderer)this.instance.renderer.moveNodeToCenter(this.instance.renderer.root,true);}
  fit():void{if(!this.disposed)this.instance?.view.fit();}
  zoom(direction:1|-1):void{if(!this.disposed){if(direction===1)this.instance?.view.enlarge();else this.instance?.view.narrow();}}
  dispose():void{if(this.disposed)return;this.disposed=true;this.resizeObserver?.disconnect();this.themeObserver?.disconnect();this.element.ownerDocument.removeEventListener('load',this.themeLoaded,true);if(this.instance){this.instance.off('node_click',this.click);this.instance.off('node_tree_render_end',this.rendered);this.instance.destroy();this.instance=undefined;}}
}
