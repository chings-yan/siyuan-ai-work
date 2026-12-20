import type {StoragePort} from '../work/store.ts';
import {adoptionDigest} from '../work/answer-adoption.ts';
import type {ReaderTreeNode} from './contracts.ts';
import type {GuideSnapshot,ChapterGuide} from './document-analysis-service.ts';
import type {KnowledgeContext} from './knowledge-outline.ts';
import {GuideBranches,buildGuideGraph,type GuideGraph} from './guide-graph.ts';
import {MapAnnotationsPanel} from './map-annotations-panel.ts';
import {ReaderMapCanvas} from './map-canvas.ts';
import type {ReaderMapEditing} from './mindmap.ts';
import type {CanvasPresentation,CanvasLayout} from './map-canvas-state.ts';
import {mapNodeIndex} from './map-annotations.ts';

export interface GuideSelection {snapshot:GuideSnapshot;selected?:ChapterGuide;context:KnowledgeContext}
type Scope='section'|'chapter'|'book';
interface Options {
  host:HTMLElement;workId:string;sourceId:string;storage?:StoragePort;
  close:()=>void;
  locate:(headingId?:string,page?:number)=>void;
  deep?:(headingId?:string)=>void;
}

/** An in-place lens over the two auxiliary panes. Neither Protyle instance
 * nor the persistent Reader mode is replaced when entering/leaving the map. */
export class GuideGraphPanel {
  private readonly element:HTMLElement;
  private readonly surface:HTMLElement;
  private graph?:GuideGraph;
  private canvas?:ReaderMapCanvas;
  private annotations?:MapAnnotationsPanel;
  private scope:Scope='section';
  private active?:ReaderTreeNode;
  private tree?:ReaderTreeNode;
  private activeScope?:Scope;
  private indexed?:{tree:ReaderTreeNode;nodes:Map<string,ReaderTreeNode>};
  private editing?:ReaderMapEditing;
  private presentation?:CanvasPresentation;
  private selection?:GuideSelection;
  private version=0;
  private disposed=false;
  private suspended=false;
  private readonly layouts=new Map<string,CanvasLayout>();
  private readonly levels=new Map<string,{limit:number}>();
  private full=false;
  constructor(private readonly options:Options){
    const root=this.element=options.host.ownerDocument.createElement('section');
    root.dataset.guideGraph='';root.className='reader-map-panel reader-guide-graph';
    root.setAttribute('role','region');root.setAttribute('aria-label','导读图');
    root.innerHTML=`<div class="reader-map-bar">
      <button type="button" class="reader-button" data-graph-close>‹ 返回导读</button>
      <div class="reader-map-modes" role="group" aria-label="导读图范围">
        <button class="reader-button" data-graph-scope="section">本节</button>
        <button class="reader-button" data-graph-scope="chapter">本章</button>
        <button class="reader-button" data-graph-scope="book">全书</button>
      </div>
      <span class="reader-spacer"></span>
      <button class="reader-button" data-graph-deep title="打开 AI 导图设置，确认范围后再调用模型">AI 深度生成…</button>
      <button class="reader-button" data-graph-expand>展开</button>
    </div>
    <div class="reader-graph-heading"><strong></strong><span role="status"></span></div>
    <div class="reader-map-viewport" data-reader-map-viewport>
      <div class="reader-map-canvas"></div>
      <div class="reader-map-bar" data-reader-map-zoom-controls>
        <button class="reader-button" data-reader-map-readable>阅读字号</button><button class="reader-button" data-graph-fit>全图</button>
        <button class="reader-button" data-graph-in aria-label="放大">＋</button><button class="reader-button" data-graph-out aria-label="缩小">−</button>
      </div>
    </div>`;
    options.host.append(root);this.surface=this.q('.reader-map-canvas');
    this.q('[data-graph-close]').onclick=options.close;
    this.q('[data-graph-fit]').onclick=()=>this.canvas?.fit();
    this.q('[data-reader-map-readable]').onclick=()=>this.canvas?.readable();
    this.q('[data-graph-in]').onclick=()=>this.canvas?.zoom(1);
    this.q('[data-graph-out]').onclick=()=>this.canvas?.zoom(-1);
    const expand=this.q('[data-graph-expand]');
    expand.onclick=()=>{
      this.full=!this.full;root.toggleAttribute('data-full',this.full);
      expand.textContent=this.full?'还原':'展开';this.canvas?.resize();
    };
    const deep=this.q('[data-graph-deep]');deep.hidden=!options.deep;
    deep.onclick=()=>options.deep?.(this.active&&this.graph?.sources.get(this.active.id)?.id);
    for(const b of root.querySelectorAll<HTMLButtonElement>('[data-graph-scope]')){
      b.onclick=()=>{
        if(this.annotations?.composingText||this.editing?.draft)return this.notice('先保存或收起想法，再切换范围');
        this.scope=b.dataset.graphScope as Scope;this.draw();
      };
    }
    root.onkeydown=e=>{
      if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing&&!this.annotations?.composingText){
        e.preventDefault();e.stopPropagation();options.close();
      }
    };
    this.q('[data-graph-close]').focus({preventScroll:true});
  }
  private q(selector:string){return this.element.querySelector<HTMLElement>(selector)!;}
  private notice(message:string){this.q('.reader-graph-heading span').textContent=message;}
  async update(value:GuideSelection){
    const {context:c,snapshot}=value,prior=this.selection;
    if(this.disposed)return;
    const edition=snapshot.revisions?.current??snapshot.jobId;
    const sameEdition=prior&&(prior.snapshot.revisions?.current??prior.snapshot.jobId)===edition;
    if(sameEdition&&this.graph&&prior.snapshot.readyBatches===snapshot.readyBatches&&
      prior.context.headings===c.headings&&prior.context.pdf===c.pdf){
      this.selection=value;
      if(prior.selected?.id!==value.selected?.id||prior.context.currentId!==c.currentId){
        if(this.editing?.draft||this.annotations?.composingText){this.notice('正在写想法，已保留原图');return;}
        if(this.scope!=='book')this.draw();
      }
      return;
    }
    if(this.editing?.draft||this.annotations?.composingText){this.notice('正在写想法，稍后重新打开可看新进度');return;}
    const version=++this.version;
    try{
      await this.flush();
      const {storage,workId,sourceId}=this.options;
      const digest=await adoptionDigest(JSON.stringify([workId,sourceId,c.pdf,edition]));
      if(this.disposed||version!==this.version)return;
      if(this.editing?.draft||this.annotations?.composingText){this.notice('正在写想法，已保留原图');return;}
      this.canvas?.dispose();this.annotations?.dispose();this.annotations=undefined;
      if(!sameEdition){this.layouts.clear();this.levels.clear();}
      this.selection=value;
      const graph=this.graph=buildGuideGraph(c.title,c.headings,snapshot.chapters,c.pdf);
      this.tree=graph.tree;this.presentation=undefined;this.editing=undefined;
      if(!prior&&value.selected&&!value.selected.questions.length)this.scope='chapter';
      if(!storage){this.draw();return;}
      const map={workId,sourceDocumentId:sourceId,mapDocumentId:'guide-'+digest,operationId:digest,
        sourceSnapshotDigest:digest,title:c.title,tree:graph.tree};
      const panel=this.annotations=new MapAnnotationsPanel({element:this.element,storage,workId,sourceId,localGuide:true,
        service:new GuideBranches(storage,map),locate:node=>this.locate(node),
        render:(tree,editing,focus,presentation)=>{
          if(this.disposed||this.graph!==graph)return;
          this.tree=tree;this.editing=editing;this.presentation=presentation;
          this.draw(focus);
        }
      });
      await panel.show(map);
      if(!this.disposed&&this.graph===graph&&!this.surface.querySelector('.reader-canvas-world'))this.draw();
    }catch(e){if(!this.disposed&&version===this.version)this.notice(e instanceof Error?e.message:'导读图暂不可用');}
  }
  private locate(node:ReaderTreeNode){
    const heading=this.graph?.sources.get(node.id),c=this.graph?.locations.get(node.id);
    if(heading)this.options.locate(heading.id);
    else if(c&&this.selection?.context.pdf)this.options.locate(undefined,c.unit);
  }
  private draw(focus?:string){
    if(this.disposed||!this.selection||!this.graph||!this.tree)return;
    const {selected,context,snapshot}=this.selection;
    const {sections,owners,byHeading}=this.graph;
    const section=selected?sections.get(selected.id):!context.pdf&&byHeading.get(context.currentId??'');
    const owner=section&&owners.get(section.id),chapter=owner&&byHeading.get(owner.id);
    if(this.indexed?.tree!==this.tree)this.indexed={tree:this.tree,nodes:mapNodeIndex(this.tree)};
    const indices=this.indexed.nodes;
    const chapterAvailable=!!chapter&&(chapter!==section||chapter.children.some(n=>this.graph!.sources.has(n.id)));
    if(this.scope==='chapter'&&!chapterAvailable)this.scope='section';
    if(!section)this.scope='book';
    const target=this.scope==='chapter'?chapter:this.scope==='section'?section:this.tree;
    let root=target&&indices.get(target.id)||this.tree;
    if(this.scope==='section')root={...root,children:root.children.filter(n=>!this.graph!.sources.has(n.id))};
    const wanted=this.editing?.draft?.parentId??focus;
    if(wanted&&!mapNodeIndex(root).has(wanted)){this.scope='book';root=this.tree;}
    // The toolbar lives outside the canvas. Clear its previous target even
    // when the old card is no longer part of the new projection.
    if(this.editing&&!this.editing.draft&&!focus&&this.active&&
        (this.active.id!==root.id||this.activeScope!==this.scope)){
      this.editing.deselect?.();
      this.editing={...this.editing,selectedId:undefined};
    }
    this.active=root;this.activeScope=this.scope;
    for(const b of this.element.querySelectorAll<HTMLButtonElement>('[data-graph-scope]')){
      const scope=b.dataset.graphScope;
      b.setAttribute('aria-pressed',String(scope===this.scope));
      b.disabled=scope==='section'&&!section;
      if(scope==='chapter')b.hidden=!chapterAvailable;
      if(scope==='section')b.textContent=context.pdf?'本段':'本节';
      if(scope==='book')b.textContent=context.pdf?'全文':'全书';
    }
    const name=this.q('.reader-graph-heading strong');
    name.title=name.textContent=root.text;
    const prepared=snapshot.chapters.filter(c=>c.ready).length;
    this.notice(prepared<snapshot.chapters.length?'已备 '+prepared+'/'+snapshot.chapters.length+' · 复用导读':'来自已有导读 · 无需再生成');
    const key=this.scope+'-'+root.id+'-'+this.presentation?.mode;
    const overview=this.scope==='book'&&indices.size>70&&!this.editing?.personalIds?.size;
    const preference=this.levels.get(key)??{limit:overview?2:0};
    this.levels.set(key,preference);
    this.canvas?.dispose();
    const presentation:CanvasPresentation=this.presentation??{mode:'outline',layout:{positions:{},view:null},change:()=>{}};
    const captions=this.graph.captions;
    // Scope cameras are independent. A book pan must not move the next section off screen.
    const local=this.scope!=='book'?{...presentation,layout:this.layouts.get(key)??{positions:{},view:null},
      change:(layout:CanvasLayout)=>this.layouts.set(key,structuredClone(layout))}:presentation;
    this.canvas=new ReaderMapCanvas(this.surface,root,()=>{},this.editing,n=>this.locate(n),{...local,caption:id=>captions.get(id)},preference);
    if(this.suspended)this.canvas.suspend();
    if(focus)this.canvas.focus(focus);
  }
  suspend(){this.suspended=true;this.canvas?.suspend();}
  resize(){this.suspended=false;this.canvas?.resize();}
  async flush(){this.canvas?.flush();await this.annotations?.flush();}
  dispose(){
    if(this.disposed)return;
    this.disposed=true;++this.version;this.canvas?.dispose();this.annotations?.dispose();this.element.remove();
  }
}
