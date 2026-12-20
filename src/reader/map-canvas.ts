import type {ReaderTreeNode} from './contracts.ts';
import type {ReaderMapEditing} from './mindmap.ts';
import {mapLearningLabel} from './learning-answer.ts';
import {readerMapRoleLabels} from './map-appearance.ts';
import {canvasModes,type CanvasMode,type CanvasLayout,type CanvasPoint,type CanvasPresentation} from './map-canvas-state.ts';
import {mapLayout} from './map-layout.ts';
import {CanvasFind} from './map-canvas-find.ts';
import {CanvasNavigator} from './map-canvas-navigator.ts';
import {MapLevels,type LevelPreference} from './map-levels.ts';
import {projectionOffsets} from './map-canvas-projection.ts';
import {CanvasFrame} from './map-canvas-frame.ts';

import {CanvasWindow,CARD_WIDTH as WIDTH,measureCardBodies,VIRTUAL_THRESHOLD} from './map-canvas-window.ts';

const GAP=88,ROW=44;
const bound=(n:number)=>Math.max(-1000000,Math.min(1000000,n));
const point=(x:number,y:number)=>({x:bound(x),y:bound(y)});
interface Card {node:ReaderTreeNode;depth:number;el?:HTMLElement;scroll?:number;parent?:string;x:number;y:number;height:number}
interface Edge {from:Card;to:Card;path?:SVGPathElement}
type Positions=Record<string,CanvasPoint>;
interface Gesture {id:number;x:number;y:number;kind:'pan'|'card'|'branch'|'marquee';node?:string;start:CanvasPoint;painted?:CanvasPoint;moved:boolean;positions?:Positions;selection:string[];additive?:boolean}
interface Move {before:Positions;after:Positions}
/** HTML cards over SVG connections. Only viewport/positions change when dragging. */
export class ReaderMapCanvas {
  private readonly world:HTMLElement;private readonly lines:SVGSVGElement;
  private readonly cards=new Map<string,Card>();private readonly layout:CanvasLayout;
  // The tree is immutable for the lifetime of the canvas. Moving a card only
  // changes paths incident to it, even when moving multiple branches together.
  private readonly incident=new Map<string,Edge[]>();
  private readonly connectors:Edge[]=[];
  private readonly window=new CanvasWindow();
  private readonly levels:MapLevels;
  private offsets=new Map<string,CanvasPoint>();
  private fullView?:{x:number;y:number;scale:number};
  private readonly frame:CanvasFrame;
  private readonly grid:HTMLElement;
  private readonly percentage:HTMLElement|null;
  private lastScale?:number;
  private wheelBounds?:DOMRect;
  private viewport={width:0,height:0};
  private mode:CanvasMode;private readonly chooser:HTMLSelectElement;private readonly controls:HTMLElement;
  private readonly localLayouts:Partial<Record<CanvasMode,CanvasLayout>>={};
  private readonly find:CanvasFind;
  private readonly navigator:CanvasNavigator;private readonly selectionLabel:HTMLElement;
  private readonly selection=new Set<string>();private tool:'pan'|'select'='pan';private space=false;
  private readonly undoStack:Move[]=[];private readonly redoStack:Move[]=[];
  private readonly toolButtons=new Map<string,HTMLButtonElement>();private marquee?:HTMLElement;
  private view={x:40,y:80,scale:1};private ready=false;private disposed=false;private selected?:string;
  private gesture?:Gesture;private temporary?:SVGPathElement;private suppressClick=0;
  private readonly resizeObserver?:ResizeObserver;private readonly cardObserver?:ResizeObserver;
  private saveTimer?:ReturnType<typeof setTimeout>;
  constructor(private readonly element:HTMLElement,private readonly tree:ReaderTreeNode,
    private readonly locate:(ref:ReaderTreeNode['sourceRefs'][number],node:ReaderTreeNode)=>void|Promise<void>,
    private readonly editing?:ReaderMapEditing,private readonly unreferenced?:(node:ReaderTreeNode)=>void,private readonly presentation?:CanvasPresentation,
    private readonly preference?:LevelPreference){
    this.layout=structuredClone(presentation?.layout??editing?.layout??{positions:{},view:null});
    this.mode=presentation?.mode??(editing?.layout?'free':'structure');
    if(this.layout.view){this.view={...this.layout.view};this.ready=true;}
    element.classList.add('reader-free-canvas');element.tabIndex=0;element.setAttribute('aria-label','阅读画布，拖动标题移动卡片，Shift 框选，空格平移，Ctrl 滚轮缩放，PageUp 和 PageDown 逐卡阅读');
    const doc=element.ownerDocument;
    this.frame=new CanvasFrame(doc.defaultView);
    this.percentage=element.closest('[data-reader-map-viewport]')?.querySelector('[data-reader-map-readable]')??null;
    this.grid=doc.createElement('div');this.grid.className='reader-canvas-grid';this.grid.setAttribute('aria-hidden','true');element.append(this.grid);
    this.world=doc.createElement('div');this.world.className='reader-canvas-world';
    this.controls=doc.createElement('div');this.controls.className='reader-canvas-controls';this.controls.dataset.readerCanvasTools='';
    const toolbar=doc.createElement('div');toolbar.className='reader-canvas-tools';toolbar.setAttribute('role','group');toolbar.setAttribute('aria-label','画布工具');this.controls.append(toolbar);
    const button=(key:string,label:string,svg:string,action:()=>void)=>{const b=doc.createElement('button');b.type='button';b.dataset.readerCanvasTool=key;b.title=label;b.setAttribute('aria-label',label);
      b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">'+svg+'</svg>';
      b.onclick=()=>{if(this.disposed)return;action();this.updateTools();};this.toolButtons.set(key,b);toolbar.append(b);return b;};
    button('pan','抓手：拖动空白移动视野（H / 空格）','<path d="M8 12V5a2 2 0 0 1 4 0v6-8a2 2 0 0 1 4 0v8-5a2 2 0 0 1 4 0v9c0 4-3 7-7 7-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l2 2Z"/>',()=>this.setTool('pan'));
    button('select','框选：拖动空白多选，Shift 点选增减（V）','<path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6"/><path d="m9 9 7 3-3 1-1 3Z"/>',()=>this.setTool('select'));
    button('undo','撤销移动（Ctrl / ⌘ Z）','<path d="m9 4-6 6 6 6M3 10h11a6 6 0 0 1 6 6v4"/>',()=>this.history(false));
    button('redo','重做移动（Ctrl / ⌘ Shift Z）','<path d="m15 4 6 6-6 6m6-6H10a6 6 0 0 0-6 6v4"/>',()=>this.history(true));
    const search=button('find','查找观点或笔记（Ctrl / ⌘ F）','<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',()=>this.find.toggle());
    this.find=new CanvasFind(search,()=>this.cards.values(),id=>{
      if(this.disposed)return;
      this.world.querySelector('[data-find-hit]')?.removeAttribute('data-find-hit');
      if(id){this.focus(id);this.cards.get(id)?.el?.setAttribute('data-find-hit','');}
    });
    button('navigator','小地图：快速定位（M）','<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m6 15 4-5 3 3 5-6"/>',()=>{this.toolButtons.get('navigator')!.setAttribute('aria-pressed',String(this.navigator.toggle()));this.updateNavigator();}).setAttribute('aria-pressed','false');
    const label=doc.createElement('div');label.className='reader-canvas-layout';label.textContent='布局 ';
    this.chooser=doc.createElement('select');this.chooser.setAttribute('aria-label','导图布局');this.chooser.dataset.readerCanvasLayout='';
    for(const [value,label] of Object.entries(canvasModes)){const option=doc.createElement('option');option.value=value;option.textContent=label;this.chooser.append(option);}
    const layoutLabel=doc.createElement('label');
    layoutLabel.className='reader-layout-select';
    layoutLabel.append(this.chooser);
    this.chooser.value=this.mode;label.append(layoutLabel);this.controls.append(label);element.append(this.controls);
    this.chooser.onchange=()=>{
      if(this.disposed)return;
      const mode=this.chooser.value as CanvasMode;this.flush();
      if(this.presentation?.selectMode){this.presentation.selectMode(mode);if(!this.disposed)this.chooser.value=this.mode;return;}
      this.localLayouts[this.mode]=structuredClone(this.layout);this.mode=mode;
      Object.assign(this.layout,structuredClone(this.localLayouts[mode]??{positions:{},view:null}));this.ready=!!this.layout.view;
      this.undoStack.length=0;this.redoStack.length=0;this.updateTools();
      if(this.layout.view)this.view={...this.layout.view};this.arrange(false);this.resize();
    };
    this.lines=doc.createElementNS('http://www.w3.org/2000/svg','svg');this.lines.classList.add('reader-canvas-connections');this.lines.setAttribute('aria-hidden','true');
    this.world.append(this.lines);element.append(this.world);
    this.selectionLabel=doc.createElement('div');this.selectionLabel.className='reader-canvas-selection-status';this.selectionLabel.setAttribute('role','status');this.selectionLabel.setAttribute('aria-live','polite');element.append(this.selectionLabel);
    this.navigator=new CanvasNavigator(element,view=>{this.view={...view,x:bound(view.x),y:bound(view.y)};this.transform();},()=>this.changed());
    this.collect(tree);
    const draft=editing?.draft&&this.cards.get(editing.draft.id);
    this.levels=new MapLevels(element,label,[...this.cards.values()].filter(c=>c!==draft).map(c=>c.depth),{
      show:limit=>this.showLevel(limit),select:level=>this.selectLevel(level),
      beforeOpen:()=>this.find.close(),minimum:draft?draft.depth+1:1
    });
    this.mountInitial();
    this.connect();
    this.arrange(false);
    this.select(editing?.selectedId);
    element.addEventListener('pointerdown',this.down);element.addEventListener('pointermove',this.move);
    element.addEventListener('pointerup',this.up);element.addEventListener('pointercancel',this.cancel);element.addEventListener('lostpointercapture',this.cancel);
    element.addEventListener('scroll',this.scroll,true);
    element.addEventListener('wheel',this.wheel,{passive:false});element.addEventListener('keydown',this.key);
    element.addEventListener('click',this.click);element.addEventListener('dblclick',this.doubleClick);
    const win=doc.defaultView;
    element.addEventListener('keyup',this.keyUp);win?.addEventListener('blur',this.blur);
    if(win?.ResizeObserver){
      this.resizeObserver=new win.ResizeObserver(()=>this.resize());this.resizeObserver.observe(element);
      this.cardObserver=new win.ResizeObserver(entries=>{
        if(this.disposed)return;
        const changed:string[]=[];
        for(const entry of entries){
          const c=this.cards.get((entry.target as HTMLElement).dataset.readerCanvasCard??'');
          if(!c?.el||entry.target!==c.el)continue;
          const height=entry.borderBoxSize?.[0]?.blockSize?Math.round(entry.borderBoxSize[0].blockSize):c.el.offsetHeight;
          if(height&&height!==c.height){c.height=height;changed.push(c.node.id);}
        }
        if(changed.length){this.edges(changed);this.updateNavigator(changed);this.syncWindow(true);}
      });
      for(const c of this.cards.values())if(c.el)this.cardObserver.observe(c.el);
    }
    this.updateTools();this.resize();
    if(preference?.limit){
      if(this.sleeping)this.deferredLevel=preference.limit;
      else this.levels.choose(preference.limit);
    }
  }
  private collect(node:ReaderTreeNode,parent?:string,depth=0){
    const draft=this.editing?.draft;
    this.cards.set(node.id,{node,depth,parent,x:0,y:0,height:120});
    node.children.forEach(n=>this.collect(n,node.id,depth+1));
    if(draft?.parentId===node.id&&!this.cards.has(draft.id)){
      const thought:ReaderTreeNode={id:draft.id,text:'我的想法',sourceRefs:[],children:[]};
      this.cards.set(draft.id,{node:thought,depth:depth+1,parent:node.id,x:0,y:0,height:240});
    }
  }
  private mountInitial(){
    const fragment=this.world.ownerDocument.createDocumentFragment();
    const samples=new Map<string,HTMLElement>(),groups=new Map<HTMLElement,Map<Card,string>>();
    const draft=this.editing?.draft;
    for(const c of this.cards.values()){
      const {node,depth}=c;
      if(node.id===draft?.id){
        c.el=draft.element;c.el.classList.add('reader-canvas-draft');c.el.dataset.readerCanvasCard=node.id;
      }else if(this.cards.size>VIRTUAL_THRESHOLD&&depth>0){
        const personal=this.editing?.personalIds?.has(node.id);
        const kind=(personal?'note':node.readingRole??'plain')+(node.sourceRefs.length?':evidence':'');
        const sample=samples.get(kind);
        if(sample){
          const label=personal?undefined:this.presentation?.caption?.(node.id)??mapLearningLabel(node.text,node.readingRole);
          groups.get(sample)!.set(c,label?.text??node.text);continue;
        }
        c.el=this.card(node,depth);samples.set(kind,c.el);groups.set(c.el,new Map());
      }else c.el=this.card(node,depth);
      fragment.append(c.el);
    }
    this.world.append(fragment);
    measureCardBodies(this.world,groups);
    for(const c of this.cards.values())if(c.el)c.height=c.el.offsetHeight||c.height;
  }
  private sleeping=false;
  private measurements?:Float64Array;
  private deferredFocus?:string;
  private deferredLevel?:number;
  /** The source tree is immutable. Retain measurements in traversal order,
   * not the card/edge index, while an entire Reader or its graph is hidden.
   * Never detach the editable element, including during IME composition. */
  suspend(){
    if(this.disposed||this.sleeping)return;
    this.flush();this.sleeping=true;
    this.cardObserver?.disconnect();
    for(const [id,c] of this.cards){
      if(!c.el||id===this.editing?.draft?.id)continue;
      const text=c.el.querySelector('.reader-canvas-card-text');
      if(text?.scrollTop)c.scroll=text.scrollTop;
      c.el.remove();c.el=undefined;
    }
    this.lines.replaceChildren();this.navigator.clear();this.window.invalidate();
    this.incident.clear();this.connectors.length=0;
    if(this.cards.size>VIRTUAL_THRESHOLD){
      const values=this.measurements=new Float64Array(this.cards.size*2);
      let i=0;
      for(const card of this.cards.values()){
        values[i++]=card.height;values[i++]=card.scroll??0;
      }
      this.cards.clear();
    }
  }
  private restoreCards(){
    const metrics=this.measurements;if(!metrics)return;
    this.measurements=undefined;
    this.collect(this.tree);
    let i=0;
    for(const [id,card] of this.cards){
      const saved=this.layout.positions[id],offset=this.offsets.get(id);
      card.x=saved.x+(offset?.x??0);card.y=saved.y+(offset?.y??0);
      card.height=metrics[i++];card.scroll=metrics[i++];
      if(id===this.editing?.draft?.id)card.el=this.editing.draft.element;
    }
  }
  private syncWindow(force=false){
    if(this.sleeping)return;
    const large=this.cards.size>VIRTUAL_THRESHOLD;
    if(!large&&!force)return;
    if(large&&(!this.viewport.width||!this.viewport.height))return;
    if(force)this.window.invalidate();
    if(large&&!this.window.update(this.view,this.viewport))return;
    for(const edge of this.connectors)this.paintEdge(edge,false);
    const doc=this.world.ownerDocument,active=doc.activeElement;
    const add=doc.createDocumentFragment(),restore:Card[]=[];
    for(const [id,c] of this.cards){
      if(id===this.editing?.draft?.id)continue;
      if(this.visible(c)&&(!large||this.window.includes(c))){
        if(c.el)continue;
        const el=c.el=this.card(c.node,c.depth);
        el.dataset.selected=String(this.selection.has(id));
        if(this.find.current===id)el.setAttribute('data-find-hit','');
        this.place(c);add.append(el);this.cardObserver?.observe(el);
        if(c.scroll)restore.push(c);
      }else if(c.el&&(!this.visible(c)||!c.el.contains(active))){
        this.cardObserver?.unobserve?.(c.el);c.el.remove();c.el=undefined;
      }
    }
    if(add.childElementCount)this.world.append(add);
    for(const c of restore)c.el!.querySelector('.reader-canvas-card-text')!.scrollTop=c.scroll!;
  }
  private scroll=(event:Event)=>{
    const target=event.target as HTMLElement;
    if(!target.classList?.contains('reader-canvas-card-text'))return;
    const c=this.cards.get(target.parentElement?.dataset.readerCanvasCard??'');
    if(c?.el===target.parentElement)c.scroll=target.scrollTop;
  };
  private accent(node:ReaderTreeNode,depth:number){
    const personal=node.id===this.editing?.draft?.id||this.editing?.personalIds?.has(node.id);
    return personal?'note':node.readingRole??(depth===0?'topic':depth===1?'branch':'detail');
  }
  private card(node:ReaderTreeNode,depth:number){
    const doc=this.element.ownerDocument,el=doc.createElement('article');el.className='reader-canvas-card';
    el.dataset.readerCanvasCard=node.id;el.dataset.readerNoteNode=node.id;el.dataset.selected='false';el.tabIndex=0;el.setAttribute('aria-label',node.text);
    const personal=this.editing?.personalIds?.has(node.id),role=node.readingRole;
    el.dataset.readerMapDepth=String(depth);if(role)el.dataset.readerMapNodeRole=role;if(personal)el.dataset.readerMapPersonal='true';
    const part=personal?undefined:this.presentation?.caption?.(node.id)??mapLearningLabel(node.text,role);
    if(this.editing?.isMarked?.(node.id))el.setAttribute('data-in-review','');
    const accent=this.accent(node,depth);el.style.setProperty('--reader-node-accent','var(--reader-map-'+accent+')');
    const header=doc.createElement('div');header.className='reader-canvas-card-handle';header.dataset.readerCanvasHandle=node.id;
    header.title='拖动卡片调整位置';const badge=doc.createElement('span');badge.textContent=personal?'我的笔记':part?part.label:role?readerMapRoleLabels[role]:depth===0?'核心问题':depth===1?'阅读线索':'观点';header.append(badge);
    const grip=doc.createElement('span');grip.textContent='⠿';grip.className='reader-canvas-grip';grip.setAttribute('aria-hidden','true');header.append(grip);
    const body=doc.createElement('div');body.className='reader-canvas-card-text';body.textContent=part?.text??node.text;el.append(header,body);
    if(node.sourceRefs.length){const evidence=doc.createElement('button');evidence.type='button';evidence.className='reader-canvas-evidence';evidence.textContent='原文依据';evidence.insertAdjacentHTML('beforeend','<svg viewBox="0 0 16 16" aria-hidden="true" width="12" height="12" style="margin-left:3px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:1.5"><path d="M4 12L12 4M5 4H12V11"/></svg>');evidence.dataset.readerCanvasEvidence=node.id;el.append(evidence);}
    if(this.editing?.add){const port=doc.createElement('button');port.type='button';port.className='reader-canvas-port';port.textContent='+';port.dataset.readerMapAddBranch=node.id;port.title='点击添加想法，或拖到空白处拉出笔记';port.setAttribute('aria-label','从此观点拉出我的笔记');el.append(port);}
    return el;
  }
  private visible(c:Card){return !this.levels.limit||c.depth<this.levels.limit;}
  private visibleIds(){
    const ids:string[]=[];
    for(const [id,c] of this.cards)if(this.visible(c)&&id!==this.editing?.draft?.id)ids.push(id);
    return ids;
  }
  private selectLevel(level:number){
    if(this.disposed)return;
    if(this.levels.limit&&level>this.levels.limit)this.levels.choose(level);
    const ids=this.visibleIds().filter(id=>this.cards.get(id)!.depth===level-1);
    if(!ids.length)return;
    this.setSelection(ids,true);
    // Keep the reader's position if the requested row is already in view.
    const middle=this.cards.get(ids[Math.floor(ids.length/2)])!;
    const {x,y,scale}=this.view;
    if(middle.x*scale+x<12||(middle.x+WIDTH)*scale+x>this.viewport.width-12||
       middle.y*scale+y<60||(middle.y+middle.height)*scale+y>this.viewport.height-60)this.focus(middle.node.id);
  }
  private showLevel(limit:number){
    if(this.disposed)return;
    this.restoreCards();
    this.flush();
    if(this.preference)this.preference.limit=limit;
    if(limit&&!this.fullView)this.fullView={...this.view};
    const remaining=[...this.selection].filter(id=>this.visible(this.cards.get(id)!));
    if(remaining.length!==this.selection.size)this.setSelection(remaining,true);
    this.project();
    if(limit){
      const draft=this.editing?.draft?.id;
      const anchor=this.cards.get(draft??this.selected??this.tree.id)!;
      this.view=limit===1||this.viewport.width<WIDTH+80||anchor.node.id!==this.tree.id?this.centered(anchor):this.rootView(anchor);
    }else{
      this.view=this.fullView??this.rootView(this.cards.get(this.tree.id)!);
      this.fullView=undefined;
    }
    this.syncWindow(true);this.updateNavigator();this.transform();
  }
  private centered(c:Card){
    const scale=Math.min(1,Math.max(.65,(this.viewport.width-32)/WIDTH));
    return {x:(this.viewport.width-WIDTH*scale)/2-c.x*scale,y:(this.viewport.height-c.height*scale)/2-c.y*scale,scale};
  }
  private project(){
    this.navigator.clear();this.window.invalidate();
    const items=[...this.cards.values()];
    const shape=(c:Card)=>({id:c.node.id,parent:c.parent,height:c.height});
    this.offsets=this.levels.limit?projectionOffsets(items.map(shape),items.filter(c=>this.visible(c)).map(shape),this.tree.id,this.mode):new Map();
    for(const [id,c] of this.cards){
      const saved=this.layout.positions[id],offset=this.offsets.get(id);
      c.x=saved.x+(offset?.x??0);c.y=saved.y+(offset?.y??0);this.place(c);
    }
    // Recalculate existing paths once. syncWindow mounts only intersecting ones.
    for(const edge of this.connectors)if(edge.path)this.paintEdge(edge,true);
  }
  arrange(save=true){
    if(this.disposed)return;if(save)this.layout.positions={};
    this.element.dataset.readerCanvasMode=this.mode;
    const positions=mapLayout([...this.cards.values()].map(c=>({id:c.node.id,parent:c.parent,height:c.height})),this.tree.id,this.mode);
    for(const id of this.cards.keys())if(!Object.hasOwn(this.layout.positions,id))this.layout.positions[id]=positions.get(id)!;
    this.project();
    if(this.levels.limit){
      const root=this.cards.get(this.tree.id)!;
      this.fullView=this.layout.view??this.rootView({...root,...this.layout.positions[this.tree.id]});
      this.view=this.levels.limit===1?this.centered(root):this.rootView(root);
    }
    this.syncWindow(true);this.updateNavigator();
    if(save){this.readable();if(this.fullView)this.changed(true);}
  }
  private place(c:Card){if(!c.el)return;c.el.style.left=c.x+'px';c.el.style.top=c.y+'px';}
  private path(a:CanvasPoint,b:CanvasPoint){const bend=Math.max(44,Math.abs(b.x-a.x)*.5);return `M ${a.x} ${a.y} C ${a.x+bend} ${a.y}, ${b.x-bend} ${b.y}, ${b.x} ${b.y}`;}
  private freePath(p:Card,c:Card){
    const dx=c.x-p.x,dy=c.y+c.height/2-p.y-p.height/2;
    if(Math.abs(dx)>=Math.abs(dy)){
      const sign=dx<0?-1:1,ax=p.x+(sign>0?WIDTH:0),ay=p.y+p.height/2,bx=c.x+(sign>0?0:WIDTH),by=c.y+c.height/2,bend=Math.max(32,Math.abs(bx-ax)*.5)*sign;
      return `M ${ax} ${ay} C ${ax+bend} ${ay}, ${bx-bend} ${by}, ${bx} ${by}`;
    }
    const sign=dy<0?-1:1,ax=p.x+WIDTH/2,ay=p.y+(sign>0?p.height:0),bx=c.x+WIDTH/2,by=c.y+(sign>0?0:c.height),bend=Math.max(32,Math.abs(by-ay)*.5)*sign;
    return `M ${ax} ${ay} C ${ax} ${ay+bend}, ${bx} ${by-bend}, ${bx} ${by}`;
  }
  private line(){const p=this.element.ownerDocument.createElementNS('http://www.w3.org/2000/svg','path');this.lines.append(p);return p;}
  private connect(){
    for(const id of this.cards.keys())this.incident.set(id,[]);
    for(const c of this.cards.values()){
      const p=c.parent&&this.cards.get(c.parent);if(!p)continue;
      const edge:Edge={from:p,to:c};this.connectors.push(edge);
      this.incident.get(p.node.id)!.push(edge);
      this.incident.get(c.node.id)!.push(edge);
    }
  }
  private edges(ids:Iterable<string>){
    const changed=new Set<Edge>();
    for(const id of ids)for(const edge of this.incident.get(id)??[])changed.add(edge);
    for(const edge of changed)this.paintEdge(edge,true);
  }
  private paintEdge(edge:Edge,geometryChanged:boolean){
    if(this.sleeping)return;
    const {from:p,to:c}=edge;
    if(!this.visible(c)||!this.window.crosses(p,c,this.mode==='structure')){
      edge.path?.remove();edge.path=undefined;return;
    }
    if(!edge.path){
      const line=edge.path=this.line();
      line.style.setProperty('--reader-edge','var(--reader-map-'+this.accent(c.node,c.depth)+')');
      if(this.editing?.personalIds?.has(c.node.id)||this.editing?.draft?.id===c.node.id)line.classList.add('reader-canvas-personal-line');
    }else if(!geometryChanged)return;
    const ax=p.x+WIDTH/2,ay=p.y+p.height,bx=c.x+WIDTH/2,by=c.y;
    edge.path.setAttribute('d',this.mode==='free'?this.freePath(p,c):this.mode==='tree'?`M ${ax} ${ay} C ${ax} ${(ay+by)/2}, ${bx} ${(ay+by)/2}, ${bx} ${by}`:this.mode==='outline'?`M ${p.x+16} ${p.y+p.height} V ${c.y+c.height/2} H ${c.x}`:this.path({x:p.x+WIDTH,y:p.y+p.height/2},{x:c.x,y:c.y+c.height/2}));
  }
  private transform=()=>{
    this.wheelBounds=undefined;
    const {x,y,scale}=this.view,spacing=24*scale;
    this.world.style.transform=`translate(${x}px,${y}px) scale(${scale})`;
    // Move a bounded, repeating grid rather than repainting the whole background.
    this.grid.style.transform=`translate3d(${x%spacing}px,${y%spacing}px,0)`;
    if(scale!==this.lastScale){
      this.lastScale=scale;
      this.grid.style.backgroundSize=`${spacing}px ${spacing}px`;
      const percent=String(Math.round(scale*100));
      if(this.element.dataset.readerCanvasScale!==percent){
        this.element.dataset.readerCanvasScale=percent;
        if(this.percentage){
          this.percentage.textContent=percent+'%';
          this.percentage.setAttribute('aria-label','恢复 100% 阅读字号');
        }
      }
    }
    this.syncWindow();this.updateNavigator([]);
  };
  private updateNavigator(changed?:string[],dragging=false){
    if(this.sleeping||!this.navigator.visible)return;
    const boxes=(changed??[...this.cards.keys()]).filter(id=>this.visible(this.cards.get(id)!)).map(id=>{
      const c=this.cards.get(id)!;
      return {id,x:c.x,y:c.y,height:c.height,personal:!!this.editing?.personalIds?.has(id),selected:this.selection.has(id)};
    });
    this.navigator.update(boxes,this.view,this.viewport.width,this.viewport.height,dragging);
  }
  private changed(positions=false){
    // A folded view must not replace the saved camera of the full graph.
    if(this.fullView&&!positions)return;
    this.layout.view={...(this.fullView??this.view)};(this.presentation?.change??this.editing?.layoutChange)?.(structuredClone(this.layout));}
  private local(e:{clientX:number;clientY:number}){const r=this.element.getBoundingClientRect();return {x:(e.clientX-r.left-this.view.x)/this.view.scale,y:(e.clientY-r.top-this.view.y)/this.view.scale};}
  private editable(target:Element|null){return !!target?.closest('textarea,input,select,[contenteditable=true],.reader-annotation-editor');}
  private nextPoint(c:Card){
    const parent=this.positions([c.node.id])[c.node.id],p={x:parent.x+WIDTH+GAP,y:parent.y};
    for(let i=0;i<this.cards.size;i++){
      let obstacle:CanvasPoint&{height:number}|undefined;
      for(const [id,card] of this.cards){
        const other=this.layout.positions[id];
        if(p.x<other.x+WIDTH+20&&p.x+WIDTH+20>other.x&&p.y<other.y+card.height+ROW&&p.y+240+ROW>other.y){
          obstacle={...other,height:card.height};break;
        }
      }
      if(!obstacle)break;p.y=obstacle.y+obstacle.height+ROW;
    }
    return point(p.x,p.y);
  }
  private edit(c:Card){if(this.editing?.personalIds?.has(c.node.id))this.editing.edit(c.node);else if(this.editing?.add)this.editing.add(c.node,this.nextPoint(c));else this.editing?.edit(c.node);}
  private select(id?:string){this.setSelection(id?[id]:[]);}
  private setSelection(ids:string[],notify=false){
    const previous=new Set(this.selection);
    this.selection.clear();for(const id of ids)if(this.cards.has(id)&&this.visible(this.cards.get(id)!)&&id!==this.editing?.draft?.id)this.selection.add(id);
    this.selected=this.selection.values().next().value;
    const changed=[...previous].filter(id=>!this.selection.has(id));
    for(const id of this.selection)if(!previous.has(id))changed.push(id);
    for(const id of changed){
      const el=this.cards.get(id)!.el;
      if(el)el.dataset.selected=String(this.selection.has(id));
    }
    this.selectionLabel.textContent=this.selection.size>1?`已选 ${this.selection.size} 个 · 拖动标题一起移动`:'';this.selectionLabel.hidden=this.selection.size<2;
    if(notify){if(this.selection.size===1)this.editing?.select(this.cards.get(this.selected!)!.node);else this.editing?.deselect?.();}
    if(changed.length)this.updateNavigator(changed);
  }
  private setTool(tool:'pan'|'select'){this.cancelGesture();this.tool=tool;this.updateTools();}
  private updateTools(){
    this.element.dataset.readerCanvasTool=this.space?'pan':this.tool;
    for(const tool of ['pan','select'])this.toolButtons.get(tool)!.setAttribute('aria-pressed',String(this.tool===tool));
    this.toolButtons.get('undo')!.disabled=!this.undoStack.length;this.toolButtons.get('redo')!.disabled=!this.redoStack.length;
  }
  private unproject(id:string,p:CanvasPoint){
    const offset=this.offsets.get(id);
    return point(p.x-(offset?.x??0),p.y-(offset?.y??0));
  }
  private positions(ids:Iterable<string>):Positions{
    return Object.fromEntries([...ids].map(id=>[id,this.unproject(id,this.cards.get(id)!)]));
  }
  private movePositions(positions:Positions,dx=0,dy=0,dragging=false){
    // Clamp the group as a unit so its internal arrangement stays intact.
    const points=Object.values(positions);if(!points.length)return;
    dx=Math.max(-1000000-Math.min(...points.map(p=>p.x)),Math.min(1000000-Math.max(...points.map(p=>p.x)),dx));
    dy=Math.max(-1000000-Math.min(...points.map(p=>p.y)),Math.min(1000000-Math.max(...points.map(p=>p.y)),dy));
    const translation=dragging?`translate(${dx}px,${dy}px)`:'';
    for(const [id,p] of Object.entries(positions)){
      const c=this.cards.get(id);if(!c)continue;
      const offset=this.offsets.get(id);c.x=p.x+dx+(offset?.x??0);c.y=p.y+dy+(offset?.y??0);
      if(c.el)c.el.style.transform=translation;
      if(!dragging)this.place(c);
    }
    const moved=Object.keys(positions);this.edges(moved);this.updateNavigator(moved,dragging);if(!dragging)this.syncWindow(true);
  }
  private recordMove(before:Positions){
    const after=this.positions(Object.keys(before));if(JSON.stringify(before)===JSON.stringify(after))return;
    this.undoStack.push({before,after});if(this.undoStack.length>40)this.undoStack.shift();this.redoStack.length=0;
    Object.assign(this.layout.positions,after);this.changed(true);this.updateTools();
  }
  private history(redo:boolean){
    this.cancelGesture();const from=redo?this.redoStack:this.undoStack,to=redo?this.undoStack:this.redoStack,change=from.pop();if(!change)return;
    const positions=redo?change.after:change.before;this.movePositions(positions);Object.assign(this.layout.positions,positions);to.push(change);this.changed(true);this.updateTools();
  }
  private down=(e:PointerEvent)=>{
    if(this.gesture||e.button!==0&&e.button!==1||this.editable(e.target as Element))return;
    const target=e.target as Element,port=target.closest<HTMLElement>('[data-reader-map-add-branch]'),handle=target.closest<HTMLElement>('[data-reader-canvas-handle]');
    if(target.closest('[data-reader-canvas-tools],.reader-canvas-navigator'))return;
    if(target.closest('button')&&!port)return;
    const pan=this.space||e.button===1;
    if(target.closest('[data-reader-canvas-card]')&&!port&&!handle&&!pan)return;
    const id=port?.dataset.readerMapAddBranch??handle?.dataset.readerCanvasHandle,c=id?this.cards.get(id):undefined;
    if(port&&!this.editing?.add)return;
    if(this.saveTimer)this.flush();
    const previous=[...this.selection],kind=pan?'pan':port?'branch':c?'card':this.tool==='select'||e.shiftKey?'marquee':'pan';
    if(c&&!pan){
      if(e.shiftKey&&!port){const selected=new Set(this.selection);if(selected.has(id!))selected.delete(id!);else selected.add(id!);this.setSelection([...selected],true);
        if(!selected.has(id!)){this.suppressClick=Date.now()+300;e.preventDefault();return;}
      }else if(port||!this.selection.has(id!))this.setSelection([id!],true);
    }
    this.gesture={id:e.pointerId,x:e.clientX,y:e.clientY,kind,node:id,start:kind==='marquee'?this.local(e):{x:this.view.x,y:this.view.y},moved:false,selection:previous,additive:e.shiftKey,
      ...(kind==='card'?{positions:this.positions(this.selection)}:{})};
    this.element.focus({preventScroll:true});this.element.setPointerCapture?.(e.pointerId);this.element.dataset.dragging='true';e.preventDefault();
  };
  private move=(e:PointerEvent)=>{
    const g=this.gesture;if(!g||e.pointerId!==g.id)return;
    if(!g.moved&&Math.hypot(e.clientX-g.x,e.clientY-g.y)<=4)return;
    g.moved=true;e.preventDefault();
    this.frame.schedule(()=>this.paintGesture(g,e));
  };
  private paintGesture(g:Gesture,e:PointerEvent){
    if(g.painted?.x===e.clientX&&g.painted.y===e.clientY)return;
    g.painted={x:e.clientX,y:e.clientY};
    const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(g.kind==='pan'){this.view.x=bound(g.start.x+dx);this.view.y=bound(g.start.y+dy);this.transform();}
    else if(g.kind==='card')this.movePositions(g.positions!,dx/this.view.scale,dy/this.view.scale,true);
    else if(g.kind==='marquee'){
      const p=this.local(e),left=Math.min(p.x,g.start.x),top=Math.min(p.y,g.start.y),right=Math.max(p.x,g.start.x),bottom=Math.max(p.y,g.start.y);
      if(!this.marquee){this.marquee=this.element.ownerDocument.createElement('div');this.marquee.className='reader-canvas-marquee';this.world.append(this.marquee);}
      Object.assign(this.marquee.style,{left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'});
      const hits=[...this.cards].filter(([,c])=>this.visible(c)&&c.x<right&&c.x+WIDTH>left&&c.y<bottom&&c.y+c.height>top).map(([id])=>id);
      this.setSelection([...(g.additive?g.selection:[]),...hits]);
    }else{const c=this.cards.get(g.node!)!;this.temporary??=this.line();this.temporary.classList.add('reader-canvas-pending-line');this.temporary.setAttribute('d',this.path({x:c.x+WIDTH,y:c.y+c.height/2},this.local(e)));}
  }
  private end(){const id=this.gesture?.id;this.gesture=undefined;if(id!==undefined&&this.element.hasPointerCapture?.(id))this.element.releasePointerCapture(id);delete this.element.dataset.dragging;this.temporary?.remove();this.temporary=undefined;this.marquee?.remove();this.marquee=undefined;}
  private up=(e:PointerEvent)=>{
    const g=this.gesture;if(!g||e.pointerId!==g.id)return;
    this.frame.cancel();
    if(g.moved||Math.hypot(e.clientX-g.x,e.clientY-g.y)>4){
      g.moved=true;this.paintGesture(g,e);
    }
    this.end();
    // Pointer capture retargets the subsequent click to the canvas. Complete
    // both click-to-add and drag-to-add here; keyboard clicks still use click.
    if(g.kind==='branch'){this.suppressClick=Date.now()+300;const c=this.cards.get(g.node!)!;this.editing?.add?.(c.node,g.moved?this.unproject(c.node.id,this.local(e)):this.nextPoint(c));return;}
    this.suppressClick=Date.now()+300;
    if(g.kind==='marquee'){this.setSelection(g.moved?[...this.selection]:g.additive?g.selection:[],true);return;}
    if(g.moved){
      if(g.kind==='card'){
        for(const id of Object.keys(g.positions!)){
          const c=this.cards.get(id)!;
          if(c.el)c.el.style.transform='';this.place(c);
        }
        this.syncWindow(true);this.updateNavigator(Object.keys(g.positions!));this.recordMove(g.positions!);
      }else this.changed();
    }
    else if(g.kind==='pan')this.setSelection([],true);
  };
  private cancel=(e:PointerEvent)=>{
    if(this.gesture?.id===e.pointerId)this.cancelGesture();
  };
  private cancelGesture(){const g=this.gesture;if(!g)return;this.frame.cancel();
    if(g.kind==='pan'){Object.assign(this.view,g.start);this.transform();}else if(g.kind==='card')this.movePositions(g.positions!);
    this.setSelection(g.selection,true);this.end();this.suppressClick=Date.now()+300;
  }
  private click=(e:MouseEvent)=>{
    if(Date.now()<this.suppressClick||this.editable(e.target as Element))return;
    const target=e.target as Element,id=target.closest<HTMLElement>('[data-reader-canvas-card]')?.dataset.readerCanvasCard,c=id?this.cards.get(id):undefined;if(!c)return;
    if(e.shiftKey&&!target.closest('button')){const ids=new Set(this.selection);if(ids.has(id!))ids.delete(id!);else ids.add(id!);this.setSelection([...ids],true);return;}
    this.setSelection([id!],true);
    if(target.closest('[data-reader-map-add-branch]')){e.stopPropagation();this.editing?.add?.(c.node,this.nextPoint(c));}
    else if(target.closest('[data-reader-canvas-evidence]')){e.stopPropagation();void this.locate(c.node.sourceRefs[0],c.node);}
    else if(!this.editing){if(c.node.sourceRefs.length)void this.locate(c.node.sourceRefs[0],c.node);else this.unreferenced?.(c.node);}
  };
  private doubleClick=(e:MouseEvent)=>{
    if(this.editable(e.target as Element)||(e.target as Element).closest('button'))return;
    const id=(e.target as Element).closest<HTMLElement>('[data-reader-canvas-card]')?.dataset.readerCanvasCard,c=id?this.cards.get(id):undefined;
    if(c){e.preventDefault();if(this.editing)this.edit(c);else if(c.node.sourceRefs.length)void this.locate(c.node.sourceRefs[0],c.node);else this.unreferenced?.(c.node);}
  };
  private key=(e:KeyboardEvent)=>{
    if(this.sleeping)return;
    if(e.isComposing||this.editable(e.target as Element)||(e.target as Element).closest('button'))return;
    const id=(e.target as Element).closest<HTMLElement>('[data-reader-canvas-card]')?.dataset.readerCanvasCard,c=id?this.cards.get(id):undefined;
    if(!this.gesture&&this.levels.shortcut(e))return;
    if(e.key==='Escape'){if(this.gesture)this.cancelGesture();else this.setSelection([],true);e.preventDefault();return;}
    const modifier=e.ctrlKey||e.metaKey;
    if(modifier&&e.key.toLowerCase()==='f'&&!this.gesture){e.preventDefault();e.stopPropagation();this.find.open();return;}
    if(!modifier&&!e.altKey&&!this.gesture&&['PageDown','PageUp','Home','End'].includes(e.key)){
      const ids=this.visibleIds();
      const current=ids.indexOf(id??this.selected??this.tree.id);
      const next=ids[e.key==='Home'?0:e.key==='End'?ids.length-1:Math.max(0,Math.min(ids.length-1,current+(e.key==='PageDown'?1:-1)))];
      if(next){e.preventDefault();this.focus(next);this.cards.get(next)?.el?.focus({preventScroll:true});}
      return;
    }
    if(modifier&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();e.stopPropagation();this.history(e.key.toLowerCase()==='y'||e.shiftKey);return;}
    if(modifier&&e.key.toLowerCase()==='a'){e.preventDefault();e.stopPropagation();this.setSelection(this.visibleIds(),true);return;}
    if(e.code==='Space'||e.key===' '){e.preventDefault();this.space=true;this.updateTools();return;}
    if(!modifier&&!e.altKey){if(e.key.toLowerCase()==='v')this.setTool('select');else if(e.key.toLowerCase()==='h')this.setTool('pan');else if(e.key.toLowerCase()==='m')this.toolButtons.get('navigator')!.click();}
    if(c&&e.key==='Enter'){e.preventDefault();this.select(id);if(this.editing)this.edit(c);else if(c.node.sourceRefs.length)void this.locate(c.node.sourceRefs[0],c.node);}
    if(!this.gesture&&(c||this.selection.size)&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
      e.preventDefault();if(c&&!this.selection.has(c.node.id))this.setSelection([c.node.id],true);
      const before=this.positions(this.selection),step=e.shiftKey?96:24;
      this.movePositions(before,e.key==='ArrowLeft'?-step:e.key==='ArrowRight'?step:0,e.key==='ArrowUp'?-step:e.key==='ArrowDown'?step:0);this.recordMove(before);
    }
  };
  private keyUp=(e:KeyboardEvent)=>{if(e.code==='Space'||e.key===' '){this.space=false;this.updateTools();}};
  private blur=()=>{this.space=false;this.cancelGesture();this.navigator.cancel();this.updateTools();};
  private wheel=(e:WheelEvent)=>{
    if(this.gesture||this.editable(e.target as Element)||(e.target as Element).closest('[data-reader-canvas-tools]'))return;
    const content=(e.target as Element).closest<HTMLElement>('.reader-canvas-card-text');
    if(content&&!e.ctrlKey&&!e.metaKey&&Math.abs(e.deltaY)>Math.abs(e.deltaX)){
      const remaining=content.scrollHeight-content.clientHeight-content.scrollTop;
      if(e.deltaY>0?remaining>1:content.scrollTop>0)return;
    }
    e.preventDefault();
    if(e.ctrlKey||e.metaKey){
      const bounds=this.wheelBounds??=this.element.getBoundingClientRect();
      this.scale(this.view.scale*Math.exp(-e.deltaY*.004),e.clientX-bounds.left,e.clientY-bounds.top);
    }else{
      const unit=e.deltaMode===1?16:e.deltaMode===2?this.viewport.height:1;
      this.view.x=bound(this.view.x-e.deltaX*unit);this.view.y=bound(this.view.y-e.deltaY*unit);
    }
    this.frame.schedule(this.transform);
    clearTimeout(this.saveTimer);
    this.saveTimer=setTimeout(this.settleWheel,180);
  };
  private settleWheel=()=>{
    clearTimeout(this.saveTimer);this.saveTimer=undefined;
    this.frame.flush();
    if(!this.disposed)this.changed();
  };
  private scale(scale:number,x=this.viewport.width/2,y=this.viewport.height/2){
    const next=Math.max(.15,Math.min(2,scale)),ratio=next/this.view.scale;
    this.view={x:bound(x-(x-this.view.x)*ratio),y:bound(y-(y-this.view.y)*ratio),scale:next};
  }
  private rootView(c:Card){return {x:this.mode==='tree'?(this.element.clientWidth-WIDTH)/2-c.x:40-c.x,y:this.mode==='tree'||this.mode==='outline'?72-c.y:Math.max(60,this.element.clientHeight/2)-c.y-c.height/2,scale:1};}
  resize(){
    if(this.disposed)return;
    if(this.element.closest('[hidden],.fn__none,[aria-hidden="true"]')||this.element.ownerDocument.visibilityState==='hidden'){this.suspend();return;}
    const width=this.element.clientWidth,height=this.element.clientHeight;
    if(!width||!height){
      if(this.viewport.width&&this.viewport.height)this.suspend();
      return;
    }
    this.viewport={width,height};
    this.restoreCards();
    if(!this.ready){this.view=this.rootView(this.cards.get(this.tree.id)!);this.ready=true;}
    if(this.sleeping){
      this.sleeping=false;
      this.connect();
      const draft=this.editing?.draft?.element;
      if(draft)this.cardObserver?.observe(draft);
      const level=this.deferredLevel;this.deferredLevel=undefined;
      if(level)this.levels.choose(level);
      this.syncWindow(true);this.updateNavigator();
      const focus=this.deferredFocus;this.deferredFocus=undefined;
      if(focus)this.focus(focus);
    }
    this.transform();
  }
  focus(id:string){
    if(this.sleeping&&!this.disposed){this.deferredFocus=id;return;}
    const c=this.cards.get(id);if(!c||this.disposed)return;
    if(!this.visible(c))this.levels.choose(c.depth+1);
    this.ready=true;
    if(id===this.tree.id){this.view=this.rootView(c);this.transform();this.changed();return;}
    let left=c.x,right=c.x+WIDTH,top=c.y,bottom=c.y+c.height;
    const parent=c.parent&&this.cards.get(c.parent);
    // Keep a thought's origin in view when the two cards fit at reading scale.
    if(parent&&(this.editing?.draft?.id===id||this.editing?.personalIds?.has(id))){
      const start=Math.min(left,parent.x),end=Math.max(right,parent.x+WIDTH);
      const upper=Math.min(top,parent.y),lower=Math.max(bottom,parent.y+parent.height);
      if(end-start<=this.element.clientWidth-48&&lower-upper<=this.element.clientHeight-112){left=start;right=end;top=upper;bottom=lower;}
    }
    this.view={x:(this.element.clientWidth-left-right)/2,y:(this.element.clientHeight-top-bottom)/2,scale:1};this.transform();this.changed();
  }
  readable(){this.focus(this.selected??this.tree.id);}
  zoom(direction:1|-1){this.scale(this.view.scale*(direction===1?1.2:1/1.2));this.transform();this.changed();}
  flush(){this.cancelGesture();this.navigator.cancel();if(this.saveTimer)this.settleWheel();}
  fit(){if(this.disposed||!this.cards.size)return;const all=[...this.cards.values()].filter(c=>this.visible(c)),left=Math.min(...all.map(c=>c.x)),top=Math.min(...all.map(c=>c.y)),right=Math.max(...all.map(c=>c.x+WIDTH)),bottom=Math.max(...all.map(c=>c.y+c.height));const scale=Math.max(.15,Math.min(1,(this.element.clientWidth-80)/(right-left),(this.element.clientHeight-140)/(bottom-top)));this.view={x:(this.element.clientWidth-(right-left)*scale)/2-left*scale,y:(this.element.clientHeight-(bottom-top)*scale)/2-top*scale,scale};this.transform();this.changed();}
  dispose(){if(this.disposed)return;this.flush();this.disposed=true;this.measurements=undefined;this.resizeObserver?.disconnect();this.cardObserver?.disconnect();
    this.element.removeEventListener('scroll',this.scroll,true);
    this.element.removeEventListener('pointerdown',this.down);this.element.removeEventListener('pointermove',this.move);this.element.removeEventListener('pointerup',this.up);this.element.removeEventListener('pointercancel',this.cancel);this.element.removeEventListener('lostpointercapture',this.cancel);this.element.removeEventListener('wheel',this.wheel);this.element.removeEventListener('keydown',this.key);this.element.removeEventListener('keyup',this.keyUp);this.element.ownerDocument.defaultView?.removeEventListener('blur',this.blur);this.element.removeEventListener('click',this.click);this.element.removeEventListener('dblclick',this.doubleClick);
    const draft=this.editing?.draft?.element;if(draft&&this.world.contains(draft)){draft.hidden=true;this.element.parentElement?.append(draft);delete draft.dataset.readerCanvasCard;draft.classList.remove('reader-canvas-draft');}
    this.levels.dispose();this.frame.cancel();this.grid.remove();this.find.close(false);this.connectors.length=0;this.cards.clear();this.incident.clear();this.navigator.dispose();this.selectionLabel.remove();this.world.remove();this.controls.remove();this.element.classList.remove('reader-free-canvas');delete this.element.dataset.dragging;delete this.element.dataset.readerCanvasScale;delete this.element.dataset.readerCanvasMode;delete this.element.dataset.readerCanvasTool;
  }
}
