import type {ReaderLibraryPort,ReaderWorkspace,ReaderTreeNode,ReaderHeading,ReaderOutlineStatus,ReaderMapScope} from './contracts.ts';
import type {ReaderWorkspaceUi,ReaderTool} from './ui-state.ts';
import {ReaderMindMap,type ReaderMapEditing} from './mindmap.ts';
import {MapAnnotationsPanel} from './map-annotations-panel.ts';
import {CanvasPalette} from './map-studio.ts';
import {ReaderMapCanvas} from './map-canvas.ts';
import type {CanvasPresentation} from './map-canvas-state.ts';
import type {StoragePort} from '../work/store.ts';
import {MapReadingView,mapReadingControls} from './map-reading-view.ts';
import {ReaderWorkMapsPanel} from './work-maps-panel.ts';
import {WorkMapEvidence, hasSavedWorkMapQuality, type MapNodeLocation} from './work-map-evidence.ts';
import type {WorkMapPort} from './work-map-types.ts';
import type {NotebookMap} from './notebook.ts';
import {aiNotebookSource} from './notebook-maps.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import type {OpenGenerationSettings} from './workspace.ts';
export const readerMapsMarkup=()=>`<div class="reader-map-bar"><div class="reader-map-modes" role="tablist" aria-label="导图模式"><button class="reader-button" role="tab" data-reader-map-mode="outline">目录图</button><button class="reader-button" role="tab" data-reader-map-mode="ai">AI 导图</button></div><span class="reader-spacer"></span><div class="reader-map-actions"><button type="button" class="reader-button" data-reader-map-notebook hidden title="从这张 AI 导图的观点分支新建阅读笔记">用图建笔记</button><button class="reader-button" data-reader-map-setup aria-expanded="true" hidden>生成新图</button><button class="reader-button" data-reader-map-expand>扩大</button></div></div><div class="reader-map-caption" data-reader-map-caption></div><div data-reader-outline-tools><div class="reader-map-bar"><button class="reader-button" data-reader-outline-check>检查更新</button><button class="reader-button" data-reader-outline-update disabled>更新目录图</button></div><div class="reader-map-caption" data-reader-outline-state role="status"></div></div><label class="reader-map-bar" data-reader-ai-map-picker hidden>已保存导图<select class="reader-map-choice" data-reader-ai-map-select aria-label="已保存 AI 导图"></select></label>${mapReadingControls}<div class="reader-empty" data-reader-map-empty hidden></div><div class="reader-map-viewport" data-reader-map-viewport><div class="reader-map-bar" data-reader-map-zoom-controls><button class="reader-button" data-reader-map-readable title="恢复可读字号并回到中心主题">阅读字号</button><button class="reader-button" data-reader-map-fit title="查看整张导图的结构">全图概览</button><button class="reader-button" data-reader-map-zoom="1" aria-label="放大导图">＋</button><button class="reader-button" data-reader-map-zoom="-1" aria-label="缩小导图">−</button><span data-reader-map-status role="status"></span><button class="reader-button" data-reader-map-retry hidden>重试</button></div><div class="reader-map-canvas" data-reader-map-canvas></div><div class="reader-map-reading-list" data-reader-map-reading-list role="region" aria-label="导图分支阅读" tabindex="0" hidden></div></div><p class="reader-map-hint" data-reader-map-hint hidden>拖动平移 · 点击节点查看依据</p><div class="reader-map-footer" data-reader-ai-generation hidden><button class="reader-button" data-reader-map-generate disabled>生成 AI 导图（仅限 Work）</button><p class="reader-source-caption">此处可查看本阅读记录的已保存导图。要生成新图，请从阅读首页进入 Work。</p></div>`;
interface Options {newNotebook?:(map:NotebookMap)=>void;annotationStorage?:StoragePort;pdfSource?:()=>{scope:Extract<ReaderMapScope,{kind:'pdf-pages'|'pdf-document'}>|null;label:string}|null;workMaps?:WorkMapPort;openGenerationSettings?:OpenGenerationSettings;sourceChapter?:()=>Pick<ReaderHeading,'id'|'text'>|undefined;sourceExcerpt?:()=>ReaderExcerpt|null;beforeCapture?:()=>Promise<void>;isCurrentSource?:()=>boolean;beginOutlineCheck?:()=>((headings:ReaderHeading[])=>boolean);beforeOutlineCheck?:()=>Promise<void>;workId?:string;element:HTMLElement;workspace:ReaderWorkspace;library:ReaderLibraryPort;state:()=>Omit<ReaderWorkspaceUi,'rightTab'>&{rightTab:ReaderTool};persist:(patch:Partial<ReaderWorkspaceUi>)=>void;locate:(ref:ReaderTreeNode['sourceRefs'][number],isCurrent?:()=>boolean)=>void|Promise<void>}
const message=(error:unknown)=>error instanceof Error?error.message:String(error);
// The rendered tree and source navigation own their copies already. Refresh
// needs only the verification metadata, even after following a node to text.
function outlineMetadata({payloadDigest,currentSnapshotDigest,stale,pendingRequest}:ReaderOutlineStatus){
  return {payloadDigest,currentSnapshotDigest,stale,pendingRequest};
}
/** Older payloads can carry arbitrary extra keys. Retain only the original navigation fields. */
function legacyMapTree(node:ReaderTreeNode):ReaderTreeNode {
  const sourceRefs = node.sourceRefs.filter(ref=>ref.kind!=='pdf-page').map(({kind,documentId,digest,blockId,quote}) => ({
    kind,documentId,digest,...(blockId ? {blockId} : {}),...(typeof quote === 'string' ? {quote} : {})
  }));
  return {id:node.id,text:node.text,sourceRefs,children:node.children.map(legacyMapTree)};
}
/** The mode, saved selection and async rendering are separate from the top-level tools tab. */
export class ReaderMapsPanel {
  private readonly palette:CanvasPalette;
  // Session-only. Remounting for annotation changes or switching layouts keeps
  // this map's reading depth without extending the saved layout format.
  private readonly levelPreferences=new Map<string,{limit:number}>();
  private readonly readingList:MapReadingView;
  private readonly annotations?:MapAnnotationsPanel;
  private annotationRender?:(tree:ReaderTreeNode,editing?:ReaderMapEditing,focus?:string,presentation?:CanvasPresentation)=>void;
  async flushAnnotations(){if(this.map instanceof ReaderMapCanvas)this.map.flush();await this.annotations?.flush();}
  private map?:ReaderMindMap|ReaderMapCanvas;private generation=0;private locationGeneration=0;private disposed=false;
  private documentActive=true;
  private reading=false;
  private suspended=false;
  private pendingGraph?:()=>void;
  private drawing=0;
  private settingUp=false;
  selectTask(savedId?:string){
    this.workMaps?.selectTask(savedId);
    this.settingUp=false;
  }
  prepareGeneration(scope:'chapter'|'full-document'){
    if(!this.workMaps||this.disposed)return;
    this.settingUp=true;this.readingView(false);
    this.workMaps.prepareGeneration(scope);
  }
  private readingView(value:boolean){
    this.reading=value;this.options.element.classList.toggle('reader-map-reading',value);
    const button=this.query<HTMLButtonElement>('[data-reader-map-setup]');
    button.setAttribute('aria-expanded',String(!value));button.textContent=value?(this.options.state().mapMode==='outline'&&!this.options.pdfSource?.()?'目录图选项':'生成新图'):'返回画布';
    this.updateViewport();
  }
  private outline?:ReturnType<typeof outlineMetadata>;private updating=false;
  private readonly workMaps?: ReaderWorkMapsPanel;
  private readonly savedEvidence?: WorkMapEvidence;
  generationPreferenceChanged(){this.workMaps?.generationPreferenceChanged();}
  sourceScopeChanged(){this.workMaps?.sourceScopeChanged();}
  private get sourceAvailable(){return this.documentActive||!!this.options.pdfSource?.();}
  setDocumentActive(active:boolean){
    if(this.documentActive===active)return;
    this.documentActive=active;
    if(!this.sourceAvailable){++this.generation;this.workMaps?.hide();return;}
    if(this.options.state().rightTab==='maps')void this.load();
  }
  constructor(private readonly options:Options){
    this.palette=new CanvasPalette(this.query('[data-reader-map-viewport]'),options.annotationStorage);
    this.readingList=new MapReadingView(options.element,id=>this.map?.focus(id),()=>this.updateViewport());
    const menu=options.element.ownerDocument.createElement('details');menu.className='reader-map-view-menu';menu.innerHTML='<summary>视图与图例</summary>';
    menu.append(this.query('[data-reader-map-reading-controls]'),this.query('[data-reader-map-legend]'));
    this.query('[data-reader-map-viewport]').append(menu);
    if(options.workId&&options.workMaps?.loadNotes&&options.workMaps.saveNote&&options.annotationStorage){
      this.annotations=new MapAnnotationsPanel({element:options.element,workId:options.workId,sourceId:options.workspace.sourceDocumentId,service:options.workMaps,storage:options.annotationStorage,
        render:(tree,editing,focus,presentation)=>this.annotationRender?.(tree,editing,focus,presentation),
        locate:node=>{if(node.sourceRefs.length)void options.locate(node.sourceRefs[0]);}});
    }
    if (options.workId && options.workMaps) {
      this.workMaps = new ReaderWorkMapsPanel({
        ...options, workId: options.workId, service: options.workMaps,
        savedSelection: () => options.state().activeAiMapDocumentId,
        remember: id => options.persist({activeAiMapDocumentId:id}),
        refresh: () => this.refresh(),
        prepareNew: () => this.readingView(false),
        empty: text => {this.reset();this.empty(text);},
        draw: (map, preview, locate, unreferenced) => {
          const generation = this.generation;
          const identity = !preview && 'mapDocumentId' in map ? {mapDocumentId:map.mapDocumentId} : {previewOperationId:map.operationId};
          if(this.annotations?.composingText){this.annotations.notice('请先完成当前中文输入，再刷新导图。');return;}
          this.draw(map.tree, identity, (preview ? '只读预览 · ' : '已保存 · 只读快照 · ') + map.title, locate, () => this.isCurrent(generation), unreferenced);
          this.showNotebookAction(aiNotebookSource({workspace:options.workspace,workId:options.workId,pdf:!!options.pdfSource?.()},map));
          if(preview)this.annotations?.preview();else if('mapDocumentId' in map)void this.annotations?.show(map);
        }
      });
    } else if (!options.workId) {
      this.savedEvidence = new WorkMapEvidence(this.query('[data-reader-ai-map-picker]'));
    }
    // The evidence controller is initialized against the panel before the picker
    // joins the single canvas toolbar. Its ownership and event handlers stay intact.
    this.query('.reader-map-bar .reader-spacer').before(this.query('[data-reader-ai-map-picker]'));
    this.query<HTMLButtonElement>('[data-reader-map-setup]').onclick=()=>{this.settingUp=false;this.readingView(!this.reading);};
    this.query<HTMLButtonElement>('[data-reader-map-readable]').onclick=()=>this.map?.readable();
    options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-mode]').forEach(button=>{
      button.onclick=()=>{const mode=button.dataset.readerMapMode as 'outline'|'ai';if(mode!==options.state().mapMode)void this.withSavedDraft(()=>{this.settingUp=false;options.persist({mapMode:mode});void this.load();});};
      button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const mode=event.key==='Home'?'outline':event.key==='End'?'ai':options.state().mapMode==='ai'?'outline':'ai';const next=this.query<HTMLButtonElement>(`[data-reader-map-mode="${mode}"]`);next.click();next.focus();};
    });
    this.query<HTMLSelectElement>('[data-reader-ai-map-select]').onchange=event=>{const select=event.target as HTMLSelectElement,id=select.value;void this.withSavedDraft(()=>{if(this.workMaps){this.workMaps.selectSaved(id);return;}options.persist({activeAiMapDocumentId:id||null});void this.load();},()=>{select.value=options.state().activeAiMapDocumentId??'';});};
    this.query<HTMLButtonElement>('[data-reader-map-retry]').onclick=()=>void this.load();
    this.query<HTMLButtonElement>('[data-reader-outline-check]').onclick=()=>{if(!this.updating)void this.load();};
    this.query<HTMLButtonElement>('[data-reader-outline-update]').onclick=()=>void this.updateOutline();void this.load();
  }
  private query<T extends HTMLElement=HTMLElement>(selector:string):T{return this.options.element.querySelector<T>(selector)!;}
  private async withSavedDraft(run:()=>void,failed?:()=>void){
    // A navigation intent cancels the previous source jump immediately, even
    // while a pending canvas/draft write is still being verified.
    ++this.locationGeneration;
    try{await this.flushAnnotations();if(!this.disposed)run();}
    catch(e){if(!this.disposed){this.annotations?.notice(message(e));failed?.();}}
  }
  private reset(){this.pendingGraph=undefined;++this.drawing;this.showNotebookAction();if(this.map instanceof ReaderMapCanvas)this.map.flush();this.annotations?.hide();this.annotationRender=undefined;this.readingList.reset();this.map?.dispose();this.map=undefined;const canvas=this.query('[data-reader-map-canvas]');canvas.replaceChildren();delete canvas.dataset.mapDocumentId;delete canvas.dataset.previewOperationId;canvas.hidden=true;this.query('[data-reader-map-hint]').hidden=true;this.query('[data-reader-map-setup]').hidden=true;this.query('[data-reader-map-empty]').hidden=true;this.query('[data-reader-map-retry]').hidden=true;this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-fit],[data-reader-map-zoom],[data-reader-map-readable]').forEach(b=>b.disabled=true);}
  private visibleNotebookMap?:NotebookMap;
  get notebookMapId(){return this.visibleNotebookMap?.id;}
  private showNotebookAction(source?:NotebookMap){
    const button=this.query<HTMLButtonElement>('[data-reader-map-notebook]');
    this.visibleNotebookMap=source;
    button.hidden=!source||!this.options.newNotebook;
    button.onclick=source?()=>{if(!this.disposed&&this.options.state().rightTab==='maps')this.options.newNotebook?.(source);}:null;
  }
  private empty(text:string){this.readingView(false);this.query('[data-reader-map-status]').textContent='';const el=this.query('[data-reader-map-empty]');el.textContent=text;el.hidden=false;}
  private draw(tree:ReaderTreeNode, identity:{mapDocumentId?:string;previewOperationId?:string}, status:string, locate:MapNodeLocation, current:()=>boolean, unreferenced?:(node:ReaderTreeNode)=>void) {
    this.reset();
    const canvas=this.query('[data-reader-map-canvas]');
    Object.assign(canvas.dataset,identity);
    const key=identity.previewOperationId?'preview:'+identity.previewOperationId:'map:'+identity.mapDocumentId;
    const preference=this.levelPreferences.get(key)??{limit:0};
    this.levelPreferences.set(key,preference);
    canvas.hidden=false;
    this.query('[data-reader-map-hint]').hidden=false;
    this.query('[data-reader-map-setup]').hidden=false;
    if(identity.previewOperationId)this.settingUp=false;
    this.readingView(!this.settingUp);
    this.query('[data-reader-map-status]').textContent=status;this.query('[data-reader-map-status]').title=status;
    const render=(tree:ReaderTreeNode,editing?:ReaderMapEditing,focus?:string,presentation?:CanvasPresentation)=>{
      if(!current())return;
      this.map?.dispose();this.map=undefined;canvas.replaceChildren();
      const drawing=++this.drawing;
      // Evidence and review actions in branch reading work without a graph.
      // A new projection supersedes the previous one, even before it mounts.
      const visible=()=>current()&&drawing===this.drawing;
      const location=(ref:ReaderTreeNode['sourceRefs'][number],node:ReaderTreeNode)=>{if(visible())return locate(ref,visible,node);};
      const unsourced=(node:ReaderTreeNode)=>{if(visible())unreferenced?.(node);};
      const failed=(error:unknown)=>{
        if(visible()){this.reset();this.empty('导图显示失败：'+message(error));this.query('[data-reader-map-retry]').hidden=false;}
      };
      this.pendingGraph=()=>{
        if(!visible())return;
        try{
          const diagram=this.options.state().mapMode==='ai'||this.options.pdfSource?.()
            ?new ReaderMapCanvas(canvas,tree,location,editing,unsourced,presentation,preference)
            :new ReaderMindMap(canvas,{tree},location,failed,undefined,unsourced,editing,preference);
          this.map=diagram;
          if(diagram instanceof ReaderMapCanvas)this.palette.mount(canvas);
          if(focus)diagram.focus(focus);
        }catch(error){failed(error);}
      };
      // Mount an active draft immediately so its actual textarea stays owned
      // by the canvas while IME composition, selection and saves are pending.
      if(editing?.draft){this.mountGraph();if(!visible())return;}
      const annotations=this.annotations;
      this.readingList.show(tree,node=>{
        if(!visible())return;
        if(node.sourceRefs.length)void locate(node.sourceRefs[0],visible,node);else unreferenced?.(node);
      },editing?.personalIds&&annotations?{
        ids:editing.personalIds,marked:id=>annotations.isMarked(id),
        toggle:async id=>{if(visible())await annotations.toggleReview(id);},
      }:undefined);
    };
    this.annotationRender=render;render(tree);
    this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-fit],[data-reader-map-zoom],[data-reader-map-readable]').forEach(button=>button.disabled=false);
  }
  private async load(updateError?:string){
    try{await this.flushAnnotations();}catch(e){if(!this.disposed)this.annotations?.notice(message(e));return;}
    if(this.disposed||!this.sourceAvailable)return;const pdf=!!this.options.pdfSource?.(),generation=++this.generation,mode=pdf?'ai':this.options.state().mapMode;this.reset();this.workMaps?.hide();this.savedEvidence?.hide();this.outline=undefined;
    this.options.element.classList.remove('reader-show-saved-evidence');
    this.query('[data-reader-outline-tools]').hidden=mode!=='outline';this.outlineNotice('正在检查内核已保存章节…');this.outlineControls(true);
    this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-mode]').forEach(button=>{button.hidden=pdf&&button.dataset.readerMapMode==='outline';button.disabled=pdf&&button.dataset.readerMapMode==='outline';const selected=button.dataset.readerMapMode===mode;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;});
    this.query('[data-reader-ai-map-picker]').hidden=mode!=='ai';this.query('[data-reader-ai-generation]').hidden=mode!=='ai';
    this.query('[data-reader-map-caption]').textContent=mode==='outline'?'目录图按原文章节排列，点击标题可跳转。更新目录图会保留已有笔记。':'AI 导图 · 当前工作区独立保存 · 只读';
    this.query('[data-reader-map-status]').textContent='正在读取已保存导图…';const current=()=>this.isCurrent(generation);
    try{
      let map;
      if(mode==='outline'){
        // Inspection already loads and validates the saved map. Avoid a second
        // workspace and payload read unless freshness cannot be established.
        try {
          const publish=this.options.beginOutlineCheck?.();
          await this.options.beforeOutlineCheck?.();
          if(!current())return;
          const status=await this.options.library.inspectOutlineMap(this.options.workspace);if(!current())return;
          map=status.map;
          if(publish?.(status.headings)===false){this.outline=undefined;this.outlineNotice('章节目录或选择已更新，请重新检查；当前显示已保存图。',true);}
          else{this.outline=outlineMetadata(status);this.outlineNotice(this.outlineDescription());}
        }catch(error){
          if(!current())return;
          map=await this.options.library.loadOutlineMap(this.options.workspace);
          if(!current())return;
          this.outlineNotice('无法核验章节是否最新：'+message(error)+'。当前仍显示已保存图。',true);
        }
        if(updateError)this.outlineNotice(updateError+'；'+(this.outline?this.outlineDescription():'请重新检查。'),true);
        this.outlineControls(false);
      }
      else {
        if(this.options.workId){
          if(this.workMaps){
            this.query('[data-reader-map-caption]').textContent='AI 导图 · 当前 Work 的成果';
            if(current())this.workMaps.open(current);return;
          }
          this.query('[data-reader-ai-map-picker]').hidden=true;
          this.query('[data-reader-map-generate]').textContent='生成 AI 导图（服务未配置）';
          this.query('[data-reader-ai-generation] p').textContent='请检查 Reader 插件版本及 Work 导图配置。旧版阅读记录仍可从首页打开。';
          this.empty('当前环境未配置 Work 导图服务。');return;
        }
        const maps=await this.options.library.listAiMaps(this.options.workspace);if(!current())return;
        const select=this.query<HTMLSelectElement>('[data-reader-ai-map-select]');select.replaceChildren();select.disabled=!maps.length;
        const selected=this.options.state().activeAiMapDocumentId;
        const blank=this.options.element.ownerDocument.createElement('option');blank.value='';blank.textContent=maps.length?'选择已保存的 AI 图':'暂无已保存图';select.append(blank);
        for(const item of maps){const option=this.options.element.ownerDocument.createElement('option');option.value=item.mapDocumentId;option.textContent=item.title;select.append(option);}
        if(!maps.length){if(selected)this.options.persist({activeAiMapDocumentId:null});this.empty('此工作区暂无已保存的 AI 导图。可切换到「目录图」查看书本结构。');return;}
        if(selected&&!maps.some(item=>item.mapDocumentId===selected)){this.options.persist({activeAiMapDocumentId:null});this.empty('之前选择的 AI 导图已不存在或不属于当前工作区，请重新选择。');return;}
        const id=selected??maps[0].mapDocumentId;select.value=id;if(!selected)this.options.persist({activeAiMapDocumentId:id});map=await this.options.library.loadAiMap(this.options.workspace,id);
      }
      if(!current())return;
      if(map.sourceDocumentId!==this.options.workspace.sourceDocumentId||map.kind!==mode||(mode==='ai'&&map.workspaceId!==this.options.workspace.workspaceId))throw Error('导图与当前模式或工作区不符');
      if(mode==='outline')this.options.persist({activeMapDocumentId:map.mapDocumentId});
      const identity={mapDocumentId:map.mapDocumentId},status=map.kind==='ai'?'已保存 · 只读快照 · '+map.title:'目录图';
      if(map.kind==='ai' && this.savedEvidence && hasSavedWorkMapQuality(map)) {
        const {select,unreferenced}=this.savedEvidence.show(map,this.options.workspace.sourceDocumentId,this.options.locate);
        this.options.element.classList.add('reader-show-saved-evidence');
        this.draw(map.tree,identity,status,select,current,unreferenced);
      } else {
        const tree=legacyMapTree(map.tree);
        if(map.kind==='outline'&&tree.text==='原文大纲')tree.text='目录图';
        this.draw(tree,identity,status,(ref,visible)=>mode==='outline'?this.locateOutline(ref,generation):this.options.locate(ref,visible),current);
      }
      if(map.kind==='ai')this.showNotebookAction(aiNotebookSource({workspace:this.options.workspace,pdf},map));
    }catch(error){if(current()){this.empty('无法读取导图：'+message(error));this.query('[data-reader-map-retry]').hidden=false;this.outlineControls(false);}}
  }
  private outlineDescription():string {
    if(this.outline?.pendingRequest)return '上次更新待核验；核验原操作不会重复写入。';
    return this.outline?.stale?'原文章节已变化。更新目录图可同步最新章节。':'目录图与已保存章节一致。';
  }
  private outlineNotice(text:string,error=false){const notice=this.query('[data-reader-outline-state]');notice.textContent=text;notice.classList.toggle('reader-error',error);}
  private outlineControls(checking=false){
    this.query<HTMLButtonElement>('[data-reader-outline-check]').disabled=this.updating||checking;
    const button=this.query<HTMLButtonElement>('[data-reader-outline-update]');button.disabled=this.updating||checking||!this.outline||(!this.outline.stale&&!this.outline.pendingRequest);
    button.textContent=this.updating?'正在核验…':this.outline?.pendingRequest?'核验上次更新':'更新目录图';
    this.query('[data-reader-outline-tools]').setAttribute('aria-busy',String(this.updating||checking));
  }
  private async updateOutline(){
    if(this.disposed||!this.documentActive||this.updating||this.options.state().mapMode!=='outline'||!this.outline||(!this.outline.stale&&!this.outline.pendingRequest))return;
    const generation=this.generation,request=this.outline.pendingRequest??{operationId:crypto.randomUUID(),expectedPayloadDigest:this.outline.payloadDigest,expectedSourceDigest:this.outline.currentSnapshotDigest};
    this.updating=true;this.outlineControls();this.outlineNotice('正在更新目录图…');
    let error:string|undefined;
    try {await this.options.beforeOutlineCheck?.();if(this.isCurrent(generation))await this.options.library.refreshOutlineMap(this.options.workspace,request);}
    catch(e){error='更新未确认：'+message(e);}
    finally {this.updating=false;}
    if(this.disposed)return;
    if(this.isCurrent(generation))await this.load(error);
    else this.outlineControls();
  }
  private isCurrent(generation:number){return !this.disposed&&this.sourceAvailable&&generation===this.generation&&this.options.state().rightTab==='maps';}
  private async locateOutline(ref:ReaderTreeNode['sourceRefs'][number],generation:number){
    const location=++this.locationGeneration;
    const current=()=>this.isCurrent(generation)&&location===this.locationGeneration&&this.options.state().mapMode==='outline';if(!current())return;
    try {
      const publish=this.options.beginOutlineCheck?.();
      await this.options.beforeOutlineCheck?.();if(!current())return;
      const status=await this.options.library.inspectOutlineMap(this.options.workspace);if(!current())return;
      if(publish?.(status.headings)===false)return;
      this.outline=outlineMetadata(status);this.outlineControls();
      if(status.currentSnapshotDigest!==ref.digest){this.outlineNotice('原文章节已变化，请检查并更新目录图后再定位。',true);return;}
      await this.options.locate(ref,current);
    }catch(error){if(current())this.outlineNotice('无法核验来源：'+message(error),true);}
  }
  refresh(){void this.load();}
  private mountGraph(){
    const mount=this.pendingGraph;this.pendingGraph=undefined;
    mount?.();
  }
  private updateViewport(){
    if(this.suspended){this.map?.suspend();return;}
    if(this.pendingGraph&&this.options.element.dataset.readerMapView==='graph')this.mountGraph();
    else this.map?.resize();
  }
  suspend(){this.suspended=true;this.readingList.suspend();this.map?.suspend();}
  resize(){this.suspended=false;this.readingList.resume();this.updateViewport();}
  fit(){this.map?.fit();}
  zoom(direction:1|-1){this.map?.zoom(direction);}
  dispose(){if(this.disposed)return;this.disposed=true;this.pendingGraph=undefined;++this.generation;if(this.map instanceof ReaderMapCanvas)this.map.flush();this.annotations?.dispose();this.readingList.dispose();this.workMaps?.dispose();this.savedEvidence?.hide();this.map?.dispose();this.map=undefined;}
}
