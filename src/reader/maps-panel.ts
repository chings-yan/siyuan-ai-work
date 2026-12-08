import type {ReaderLibraryPort,ReaderWorkspace,ReaderTreeNode,ReaderHeading,ReaderOutlineStatus,ReaderMapScope} from './contracts.ts';
import type {ReaderWorkspaceUi} from './ui-state.ts';
import {ReaderMindMap} from './mindmap.ts';
import {MapReadingView,mapReadingControls} from './map-reading-view.ts';
import {ReaderWorkMapsPanel} from './work-maps-panel.ts';
import {WorkMapEvidence, hasSavedWorkMapQuality, type MapNodeLocation} from './work-map-evidence.ts';
import type {WorkMapPort} from './work-map-types.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import type {OpenGenerationSettings} from './workspace.ts';
export const readerMapsMarkup=()=>`<div class="reader-map-bar"><div class="reader-map-modes" role="tablist" aria-label="导图模式"><button class="reader-button" role="tab" data-reader-map-mode="outline">原文导图</button><button class="reader-button" role="tab" data-reader-map-mode="ai">AI 导图</button></div><span class="reader-spacer"></span><button class="reader-button" data-reader-map-setup aria-expanded="true" hidden>生成新图</button><button class="reader-button" data-reader-map-expand>扩大</button></div><div class="reader-map-caption" data-reader-map-caption></div><div data-reader-outline-tools><div class="reader-map-bar"><button class="reader-button" data-reader-outline-check>检查更新</button><button class="reader-button" data-reader-outline-update disabled>更新大纲</button></div><div class="reader-map-caption" data-reader-outline-state role="status"></div></div><label class="reader-map-bar" data-reader-ai-map-picker hidden>已保存导图<select class="reader-map-choice" data-reader-ai-map-select aria-label="已保存 AI 导图"></select></label>${mapReadingControls}<div class="reader-empty" data-reader-map-empty hidden></div><div class="reader-map-viewport" data-reader-map-viewport><div class="reader-map-bar" data-reader-map-zoom-controls><button class="reader-button" data-reader-map-readable title="恢复可读字号并回到中心主题">阅读字号</button><button class="reader-button" data-reader-map-fit title="查看整张导图的结构">全图概览</button><button class="reader-button" data-reader-map-zoom="1" aria-label="放大导图">＋</button><button class="reader-button" data-reader-map-zoom="-1" aria-label="缩小导图">−</button><span data-reader-map-status role="status"></span><button class="reader-button" data-reader-map-retry hidden>重试</button></div><div class="reader-map-canvas" data-reader-map-canvas></div><div class="reader-map-reading-list" data-reader-map-reading-list role="region" aria-label="导图分支阅读" tabindex="0" hidden></div></div><p class="reader-map-hint" data-reader-map-hint hidden>拖动平移 · 点击节点查看依据</p><div class="reader-map-footer" data-reader-ai-generation hidden><button class="reader-button" data-reader-map-generate disabled>生成 AI 导图（仅限 Work）</button><p class="reader-source-caption">此处可查看本阅读记录的已保存导图。要生成新图，请从阅读首页进入 Work。</p></div>`;
interface Options {pdfSource?:()=>{scope:Extract<ReaderMapScope,{kind:'pdf-pages'|'pdf-document'}>|null;label:string}|null;workMaps?:WorkMapPort;openGenerationSettings?:OpenGenerationSettings;sourceChapter?:()=>Pick<ReaderHeading,'id'|'text'>|undefined;sourceExcerpt?:()=>ReaderExcerpt|null;beforeCapture?:()=>Promise<void>;isCurrentSource?:()=>boolean;beginOutlineCheck?:()=>((headings:ReaderHeading[])=>boolean);beforeOutlineCheck?:()=>Promise<void>;workId?:string;element:HTMLElement;workspace:ReaderWorkspace;library:ReaderLibraryPort;state:()=>ReaderWorkspaceUi;persist:(patch:Partial<ReaderWorkspaceUi>)=>void;locate:(ref:ReaderTreeNode['sourceRefs'][number],isCurrent?:()=>boolean)=>void|Promise<void>}
const message=(error:unknown)=>error instanceof Error?error.message:String(error);
/** Older payloads can carry arbitrary extra keys. Retain only the original navigation fields. */
function legacyMapTree(node:ReaderTreeNode):ReaderTreeNode {
  const sourceRefs = node.sourceRefs.filter(ref=>ref.kind!=='pdf-page').map(({kind,documentId,digest,blockId,quote}) => ({
    kind,documentId,digest,...(blockId ? {blockId} : {}),...(typeof quote === 'string' ? {quote} : {})
  }));
  return {id:node.id,text:node.text,sourceRefs,children:node.children.map(legacyMapTree)};
}
/** The mode, saved selection and async rendering are separate from the top-level tools tab. */
export class ReaderMapsPanel {
  private readonly readingList:MapReadingView;
  private map?:ReaderMindMap;private generation=0;private locationGeneration=0;private disposed=false;
  private documentActive=true;
  private reading=false;
  private readingView(value:boolean){
    this.reading=value;this.options.element.classList.toggle('reader-map-reading',value);
    const button=this.query<HTMLButtonElement>('[data-reader-map-setup]');
    button.setAttribute('aria-expanded',String(!value));button.textContent=value?(this.options.state().mapMode==='outline'&&!this.options.pdfSource?.()?'大纲选项':'取材 / 生成新图'):'返回导图';
    this.resize();
  }
  private outline?:ReaderOutlineStatus;private updating=false;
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
    this.readingList=new MapReadingView(options.element,id=>this.map?.focus(id),()=>this.resize());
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
          this.draw(map.tree, identity, (preview ? '只读预览 · ' : '已保存 · 只读快照 · ') + map.title, locate, () => this.isCurrent(generation), unreferenced);
        }
      });
    } else if (!options.workId) {
      this.savedEvidence = new WorkMapEvidence(this.query('[data-reader-ai-map-picker]'));
    }
    this.query<HTMLButtonElement>('[data-reader-map-setup]').onclick=()=>this.readingView(!this.reading);
    this.query<HTMLButtonElement>('[data-reader-map-readable]').onclick=()=>this.map?.readable();
    options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-mode]').forEach(button=>{
      button.onclick=()=>{const mode=button.dataset.readerMapMode as 'outline'|'ai';if(mode!==options.state().mapMode){options.persist({mapMode:mode});void this.load();}};
      button.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();const mode=event.key==='Home'?'outline':event.key==='End'?'ai':options.state().mapMode==='ai'?'outline':'ai';const next=this.query<HTMLButtonElement>(`[data-reader-map-mode="${mode}"]`);next.click();next.focus();};
    });
    this.query<HTMLSelectElement>('[data-reader-ai-map-select]').onchange=event=>{const id=(event.target as HTMLSelectElement).value;if(this.workMaps){this.workMaps.selectSaved(id);return;}options.persist({activeAiMapDocumentId:id||null});void this.load();};
    this.query<HTMLButtonElement>('[data-reader-map-retry]').onclick=()=>void this.load();
    this.query<HTMLButtonElement>('[data-reader-outline-check]').onclick=()=>{if(!this.updating)void this.load();};
    this.query<HTMLButtonElement>('[data-reader-outline-update]').onclick=()=>void this.updateOutline();void this.load();
  }
  private query<T extends HTMLElement=HTMLElement>(selector:string):T{return this.options.element.querySelector<T>(selector)!;}
  private reset(){this.readingList.reset();this.map?.dispose();this.map=undefined;const canvas=this.query('[data-reader-map-canvas]');canvas.replaceChildren();delete canvas.dataset.mapDocumentId;delete canvas.dataset.previewOperationId;canvas.hidden=true;this.query('[data-reader-map-hint]').hidden=true;this.query('[data-reader-map-setup]').hidden=true;this.query('[data-reader-map-empty]').hidden=true;this.query('[data-reader-map-retry]').hidden=true;this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-fit],[data-reader-map-zoom],[data-reader-map-readable]').forEach(b=>b.disabled=true);}
  private empty(text:string){this.readingView(false);this.query('[data-reader-map-status]').textContent='';const el=this.query('[data-reader-map-empty]');el.textContent=text;el.hidden=false;}
  private draw(tree:ReaderTreeNode, identity:{mapDocumentId?:string;previewOperationId?:string}, status:string, locate:MapNodeLocation, current:()=>boolean, unreferenced?:(node:ReaderTreeNode)=>void) {
    this.reset();
    const canvas=this.query('[data-reader-map-canvas]');
    Object.assign(canvas.dataset,identity);
    canvas.hidden=false;
    this.query('[data-reader-map-hint]').hidden=false;
    this.query('[data-reader-map-setup]').hidden=false;
    this.readingView(true);
    this.query('[data-reader-map-status]').textContent=status;this.query('[data-reader-map-status]').title=status;
    const visible=()=>current()&&this.map===diagram;
    const diagram:ReaderMindMap=new ReaderMindMap(canvas,{tree},(ref,node)=>{if(visible())return locate(ref,visible,node);},error=>{
      if(visible()){this.reset();this.empty('导图显示失败：'+message(error));this.query('[data-reader-map-retry]').hidden=false;}
    },undefined,node=>{if(visible())unreferenced?.(node);});
    this.map=diagram;
    this.readingList.show(tree,node=>{if(!visible())return;if(node.sourceRefs.length)void locate(node.sourceRefs[0],visible,node);else unreferenced?.(node);});
    this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-fit],[data-reader-map-zoom],[data-reader-map-readable]').forEach(button=>button.disabled=false);
  }
  private async load(updateError?:string){
    if(this.disposed||!this.sourceAvailable)return;const pdf=!!this.options.pdfSource?.(),generation=++this.generation,mode=pdf?'ai':this.options.state().mapMode;this.reset();this.workMaps?.hide();this.savedEvidence?.hide();this.outline=undefined;
    this.options.element.classList.remove('reader-show-saved-evidence');
    this.query('[data-reader-outline-tools]').hidden=mode!=='outline';this.outlineNotice('正在检查内核已保存章节…');this.outlineControls(true);
    this.options.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-mode]').forEach(button=>{button.hidden=pdf&&button.dataset.readerMapMode==='outline';button.disabled=pdf&&button.dataset.readerMapMode==='outline';const selected=button.dataset.readerMapMode===mode;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;});
    this.query('[data-reader-ai-map-picker]').hidden=mode!=='ai';this.query('[data-reader-ai-generation]').hidden=mode!=='ai';
    this.query('[data-reader-map-caption]').textContent=mode==='outline'?'非 AI · 文档共享 · 按原文章节生成；更新大纲保留现有笔记。':'AI 导图 · 当前工作区独立保存 · 只读';
    this.query('[data-reader-map-status]').textContent='正在读取已保存导图…';const current=()=>this.isCurrent(generation);
    try{
      let map;
      if(mode==='outline'){
        map=await this.options.library.loadOutlineMap(this.options.workspace);if(!current())return;
        try {
          const publish=this.options.beginOutlineCheck?.();
          await this.options.beforeOutlineCheck?.();
          if(!current())return;
          const status=await this.options.library.inspectOutlineMap(this.options.workspace);if(!current())return;
          map=status.map;
          if(publish?.(status.headings)===false){this.outline=undefined;this.outlineNotice('章节目录或选择已更新，请重新检查；当前显示已保存图。',true);}
          else{this.outline=status;this.outlineNotice(this.outlineDescription());}
        }catch(error){if(!current())return;this.outlineNotice('无法核验章节是否最新：'+message(error)+'。当前仍显示已保存图。',true);}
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
        if(!maps.length){if(selected)this.options.persist({activeAiMapDocumentId:null});this.empty('此工作区暂无已保存的 AI 导图。原文导图仍可在另一模式查看。');return;}
        if(selected&&!maps.some(item=>item.mapDocumentId===selected)){this.options.persist({activeAiMapDocumentId:null});this.empty('之前选择的 AI 导图已不存在或不属于当前工作区，请重新选择。');return;}
        const id=selected??maps[0].mapDocumentId;select.value=id;if(!selected)this.options.persist({activeAiMapDocumentId:id});map=await this.options.library.loadAiMap(this.options.workspace,id);
      }
      if(!current())return;
      if(map.sourceDocumentId!==this.options.workspace.sourceDocumentId||map.kind!==mode||(mode==='ai'&&map.workspaceId!==this.options.workspace.workspaceId))throw Error('导图与当前模式或工作区不符');
      if(mode==='outline')this.options.persist({activeMapDocumentId:map.mapDocumentId});
      const identity={mapDocumentId:map.mapDocumentId},status=(map.kind==='ai'?'已保存 · 只读快照 · ':'已读回 · ')+map.title;
      if(map.kind==='ai' && this.savedEvidence && hasSavedWorkMapQuality(map)) {
        const {select,unreferenced}=this.savedEvidence.show(map,this.options.workspace.sourceDocumentId,this.options.locate);
        this.options.element.classList.add('reader-show-saved-evidence');
        this.draw(map.tree,identity,status,select,current,unreferenced);
      } else {
        this.draw(legacyMapTree(map.tree),identity,status,(ref,visible)=>mode==='outline'?this.locateOutline(ref,generation):this.options.locate(ref,visible),current);
      }
    }catch(error){if(current()){this.empty('无法读取导图：'+message(error));this.query('[data-reader-map-retry]').hidden=false;this.outlineControls(false);}}
  }
  private outlineDescription():string {
    if(this.outline?.pendingRequest)return '上次更新待核验；核验原操作不会重复写入。';
    return this.outline?.stale?'原文章节已变化，当前为已保存的大纲。更新仅作用于共享导图。':'大纲与已保存章节一致。';
  }
  private outlineNotice(text:string,error=false){const notice=this.query('[data-reader-outline-state]');notice.textContent=text;notice.classList.toggle('reader-error',error);}
  private outlineControls(checking=false){
    this.query<HTMLButtonElement>('[data-reader-outline-check]').disabled=this.updating||checking;
    const button=this.query<HTMLButtonElement>('[data-reader-outline-update]');button.disabled=this.updating||checking||!this.outline||(!this.outline.stale&&!this.outline.pendingRequest);
    button.textContent=this.updating?'正在核验…':this.outline?.pendingRequest?'核验上次更新':'更新大纲';
    this.query('[data-reader-outline-tools]').setAttribute('aria-busy',String(this.updating||checking));
  }
  private async updateOutline(){
    if(this.disposed||!this.documentActive||this.updating||this.options.state().mapMode!=='outline'||!this.outline||(!this.outline.stale&&!this.outline.pendingRequest))return;
    const generation=this.generation,request=this.outline.pendingRequest??{operationId:crypto.randomUUID(),expectedPayloadDigest:this.outline.payloadDigest,expectedSourceDigest:this.outline.currentSnapshotDigest};
    this.updating=true;this.outlineControls();this.outlineNotice('正在更新并读回共享大纲…');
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
      this.outline=status;this.outlineControls();
      if(status.currentSnapshotDigest!==ref.digest){this.outlineNotice('原文章节已变化，请检查并更新大纲后再定位。',true);return;}
      await this.options.locate(ref,current);
    }catch(error){if(current())this.outlineNotice('无法核验来源：'+message(error),true);}
  }
  refresh(){void this.load();}
  resize(){this.map?.resize();}
  fit(){this.map?.fit();}
  zoom(direction:1|-1){this.map?.zoom(direction);}
  dispose(){if(this.disposed)return;this.disposed=true;++this.generation;this.readingList.dispose();this.workMaps?.dispose();this.savedEvidence?.hide();this.map?.dispose();this.map=undefined;}
}
