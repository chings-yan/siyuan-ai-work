import {readerViewMarkup,sourceMapGeometry,type ReaderViewMode} from './view-mode.ts';
import type {AnalysisDocument,GuideSnapshot,ReaderArticleDocument,ReaderDocumentAnalysisService} from './document-analysis-service.ts';
import {ReaderStudyGuidePanel} from './study-guide-panel.ts';
import {ReaderNotesGuide} from './notes-guide.ts';
import {guideNote} from './guide-note.ts';
import {ReaderArticleAnalysisPanel} from './article-analysis-panel.ts';
import type {ReaderArticleWhole} from './article-whole.ts';
import type {ReaderPdfWhole} from './pdf-whole.ts';
import type { Protyle } from 'siyuan';
import { pluginIdentity } from '../plugin-identity.ts';
import { readerNoteId, type ReaderNoteSelection } from './contracts.ts';
import { readerNotePicker } from './note-picker.ts';
import { readerTemplateDialog } from './template-dialog.ts';
import type { ReaderLibraryPort, ReaderWorkspace, ReaderHeading, ReaderNotesHeading, ReaderTreeNode } from './contracts.ts';
import { ReaderUiStore, readerGeometry, type ReaderWorkspaceUi, type ReaderLayout, type ReaderScrollAnchor, type ReaderRightTab } from './ui-state.ts';
import { ReaderMapsPanel,readerMapsMarkup } from './maps-panel.ts';
import {ReaderAiPanel,ReaderQuestionPanel,type ReaderChatMode,type ReaderModelChatOptions,type ReaderNoteAnswer} from './ai-panel.ts';
import {readReaderExcerpt} from './source-excerpt.ts';
import {readerPdfModelContext,type ReaderAiContextPort,type ReaderExcerpt,type ReaderPdfQuestionEvidence} from './ai-context.ts';
import {ReaderPdfRangePanel} from './pdf-range.ts';
import type {ReaderPdfTextPort} from './pdf-text.ts';
import type {ModelChatContext,ModelChatMountContext} from '../model-chat/contracts.ts';
import {readerAnswerDialog} from './answer-dialog.ts';
import {attributedReaderAnswer} from './answer-note.ts';
import type {ReaderAiService} from './ai-service.ts';
import type {WorkMapChoice,WorkMapPort} from './work-map-types.ts';
import {generationTarget} from './generation-settings.ts';
import {ReaderReviewPanel} from './review-panel.ts';
import type {ReviewPort, ReviewRun} from './review-types.ts';
import type {StoragePort} from '../work/store.ts';
import {focusDetail,WorkFocusPanel} from '../work/focus-panel.ts';
import type {FocusPort} from '../work/focus-timer.ts';
import {ReaderSourcePicker} from './source-picker.ts';
import {ReaderWorkspacePicker} from './workspace-picker.ts';
import {ReaderPdfView, readerMaterialSwitch, readerPdfViewport, readerPdfCard, readerPdfTools, type ReaderMaterialMode, type ReaderPdfNoteTarget} from './pdf-view.ts';
import type {ReaderReturnAction,ReaderWorkActions,ReaderWorkMaterial} from './work-context.ts';
export interface ReaderWorkNavigation extends ReaderWorkActions {
  workId:string;
  sourceId?:string;
  title:string;
  taskTitle?:string;
  rightTab:ReaderRightTab;
  mapMode:'outline'|'ai';
  chatMode?:ReaderChatMode;
  materials:ReaderWorkMaterial[];
  onChatMode?:(mode:ReaderChatMode)=>void;
  verifyMaterial?:()=>Promise<void>;
  verifyPdfScope?:()=>Promise<void>;
  isCurrentSource?:()=>boolean;
  flushWorkState?:()=>Promise<void>;
  chooseSource:()=>void;
  chooseWork:()=>void;
  chooseTask?:()=>void;
  selectSource:(id:string)=>Promise<void>;
  onUiChange:(patch:Partial<ReaderWorkspaceUi>)=>void;
}
export type ReaderEditor=Pick<Protyle,'protyle'|'destroy'|'resize'|'reload'> & {flushPendingTransactions?:()=>Promise<void>};
export type ReaderProtyleOptions=ConstructorParameters<typeof Protyle>[2];
export interface ReaderEditorOwner {element:HTMLElement;editors:ReaderEditor[]}
type NavigationSide='source'|'notes';
interface NavigationState {status:'loading'|'ready'|'error';error:string;generation:number}
interface EditorSlot {editor?:ReaderEditor;scroller?:HTMLElement;ready:boolean;removeScroll?:()=>void;generation:object}
export type OpenGenerationSettings = (kind:'map'|'review',source:HTMLElement,onSaved?:()=>void)=>void;
export interface ReaderWorkspaceOptions extends ReaderModelChatOptions {articleWhole?:ReaderArticleWhole;pdfWhole?:ReaderPdfWhole;pdfText?:ReaderPdfTextPort;articleContext?:ReaderAiContextPort;studyStorage?:StoragePort;pluginName?:string;initialMaterial?:'pdf'|'document';openNativePdf?:(assetPath:string,page?:number)=>Promise<void>;openGenerationSettings?:OpenGenerationSettings;openConnectionSettings?:(source:HTMLElement)=>void;workMaps?:WorkMapPort;reviews?:ReviewPort;ai?:ReaderAiService;workContext?:ReaderWorkNavigation;custom:ReaderEditorOwner;workspaceId:string;library:ReaderLibraryPort;store:ReaderUiStore;createProtyle:(element:HTMLElement,options:ReaderProtyleOptions)=>ReaderEditor;openPicker:()=>void;createWorkspace:(sourceId:string,title:string)=>Promise<ReaderWorkspace>;pendingCreation:(sourceId:string)=>Promise<{sourceId:string;title:string;operationId:string}|null>;resumeCreation:(sourceId:string,operationId:string)=>Promise<ReaderWorkspace>;openWorkspace:(workspaceId:string)=>Promise<void>;onError:(error:unknown)=>void;onTitle?:(title:string)=>void}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
export async function waitForReaderSaves(writes:Array<Promise<void>|undefined>):Promise<void>{
  const results=await Promise.allSettled(writes);
  const failed=results.find(result=>result.status==='rejected');
  if(failed)throw failed.reason;
}
export function isReaderViewVisible(element:HTMLElement):boolean{
  if(!element.isConnected)return false;
  for(let node:HTMLElement|null=element;node;node=node.parentElement){
    if(node.hidden||node.classList.contains('fn__none')||node.style.display==='none'||node.getAttribute('aria-hidden')==='true')return false;
  }
  return true;
}
export function readerWorkActionButtons(root:HTMLElement,work:ReaderWorkActions&{workId:string},options:{
  isCurrent:()=>boolean;beforeOpen?:()=>Promise<void>;onError:(error:unknown)=>void;returnAction?:ReaderReturnAction;
}):HTMLButtonElement[]{
  const buttons:HTMLButtonElement[]=[];
  const actions: Array<[string,string,ReaderWorkActions['openWorkTasks']]> = [
    ['readerOpenWorkChat','工作对话',work.openWorkChat],
    ['readerOpenWorkTasks','工作区待办',work.openWorkTasks],
    ['readerOpenWorkDetail','返回工作区',work.openWorkDetail],
  ];
  const origin=options.returnAction;
  if(origin)actions.unshift(['readerReturn',origin.label,(_workId,current)=>origin.open(current)]);
  for(const [attribute,label,open] of actions){
    if(!open)continue;
    const button=root.ownerDocument.createElement('button');
    button.type='button';button.className='reader-button';button.dataset[attribute]='';button.textContent=label;
    if(attribute==='readerReturn')button.title=label;
    const current=()=>button.isConnected&&isReaderViewVisible(root)&&options.isCurrent();
    button.onclick=async()=>{
      if(button.disabled||!current())return;
      buttons.forEach(action=>action.disabled=true);
      try{
        await options.beforeOpen?.();
        if(current())await open(work.workId,current);
      }catch(error){if(current())options.onError(error);}
      finally{buttons.forEach(action=>action.disabled=false);}
    };
    buttons.push(button);
  }
  return buttons;
}
export class ReaderWorkspaceView {
  readonly ready:Promise<void>;
  private readonly tabIdPrefix:string;
  private readonly noteChangedEvent:string;
  private finishEditors!:()=>void;private cancelEditors!:(error:Error)=>void;
  private readonly editorsReady=new Promise<void>((resolve,reject)=>{this.finishEditors=resolve;this.cancelEditors=reject;});
  private disposed=false;private workspace?:ReaderWorkspace;private ui?:ReaderWorkspaceUi;
  private sourceHeadings:ReaderHeading[]=[];private notesHeadings:ReaderNotesHeading[]=[];
  private readonly slots:{source:EditorSlot;notes:EditorSlot}={source:{ready:false,generation:{}},notes:{ready:false,generation:{}}};
  private readonly pendingScroll=new Set<NavigationSide>();
  private readonly chapterGeneration={source:0,notes:0};
  private readonly navigation:Record<NavigationSide,NavigationState>={source:{status:'loading',error:'',generation:0},notes:{status:'loading',error:'',generation:0}};
  private templateOpening=false;
  private note?:ReaderNoteSelection;
  private noteChanging=false;
  private noteRevision=0;
  private composingNote=false;
  private noteRefreshDeferred=false;
  private wasVisible=false;
  private readonly destroyed=new WeakSet<ReaderEditor>();private scrollTimer?:ReturnType<typeof setTimeout>;
  private unsubscribe?:()=>void;private visibility?:MutationObserver;private resizeObserver?:ResizeObserver;private map?:ReaderMapsPanel;private sourcePicker?:ReaderSourcePicker;private workspacePicker?:ReaderWorkspacePicker;
  private aiPanel?:ReaderQuestionPanel;private excerptButton?:HTMLButtonElement;
  private sourceExcerpt:ReaderExcerpt|null=null;
  private pdf?:ReaderPdfView;
  private pdfRange?:ReaderPdfRangePanel;
  private pdfRangeElement?:HTMLElement;
  private pdfLocationRevision=0;
  private pdfQuestions?:HTMLElement;
  private pdfChat?:ReturnType<NonNullable<ReaderModelChatOptions['openModelChat']>>;
  private reviewPanel?:ReaderReviewPanel;
  private focusPanel?:WorkFocusPanel;
  private workButtons:HTMLButtonElement[]=[];
  private compact=false;
  private compactToolsOpen=false;
  private measuredWidth=0;
  private readonly cleanup:Array<()=>void>=[];private dialog?:HTMLElement;private dialogFocus?:HTMLElement;
  private readonly element:HTMLElement;
  constructor(private readonly options:ReaderWorkspaceOptions){
    const prefix=pluginIdentity(options.pluginName).key+'-reader';
    this.tabIdPrefix=prefix+'-'+crypto.randomUUID();
    this.noteChangedEvent=prefix+'-note-change';
    this.element=options.custom.element;this.element.classList.add('hermes-reader');this.element.style.position='relative';this.element.textContent='正在读取 Reader Workspace…';void this.editorsReady.catch(()=>{});this.ready=this.mount();void this.ready.catch(error=>{if(!this.disposed){this.dispose();this.element.replaceChildren();const message=this.element.ownerDocument.createElement('div');message.className='reader-error';message.setAttribute('role','alert');message.textContent='Reader 无法打开：'+reason(error);this.element.append(message);const back=this.element.ownerDocument.createElement('button');back.className='reader-button';back.textContent='返回工作区列表';back.onclick=this.options.openPicker;this.element.append(back);}});}
  private query<T extends HTMLElement=HTMLElement>(selector:string):T{return this.element.querySelector<T>(selector)!;}
  private async mount(){
    const {library,store,workspaceId}=this.options;
    const workspace=await library.loadWorkspace(workspaceId);if(this.disposed)return;
    const selectedSource=this.options.workContext?.sourceId;
    if(selectedSource&&(workspace.workspaceId!==workspaceId||workspace.sourceDocumentId!==selectedSource))throw Error('原生阅读记录与工作区选择的资料不符，请重新打开。');
    const [ui,note]=await Promise.all([store.loadWorkspace(workspaceId),this.readNoteSelection(workspace),store.ready()]);if(this.disposed)return;
    if(this.options.workContext){ui.rightTab=this.options.workContext.rightTab;ui.mapMode=this.options.workContext.mapMode;}
    this.workspace=workspace;this.note=note;this.ui=ui;this.options.onTitle?.(workspace.title);
    this.element.dataset.readerWorkspace=workspace.workspaceId;
    this.element.innerHTML=`<header class="reader-toolbar"><button class="reader-home-link" data-reader-picker title="返回首页：选择资料或继续阅读">Reader <span>阅读首页</span></button><span class="reader-spacer"></span><button class="reader-workspace-switch" data-reader-switch-workspace aria-haspopup="dialog"><span class="reader-eyebrow">工作区</span><strong class="reader-workspace-title" data-reader-title></strong><span aria-hidden="true">⌄</span></button>${readerViewMarkup}<details class="reader-toolbar-more"><summary title="更多操作">更多</summary><div class="reader-toolbar-menu"><button data-reader-verify>检查保存状态</button></div></details></header><div class="reader-status" data-reader-status data-quiet="true" role="status">更改由思源自动保存 · 原文与笔记独立滚动</div><div class="reader-status" data-reader-storage-status role="alert" hidden></div><div class="reader-body-scroll"><main class="reader-columns" data-reader-columns><section class="reader-column reader-source" aria-label="当前阅读资料"><header class="reader-column-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-source-kind>当前资料 · 思源文档</span><strong class="reader-source-title" data-reader-source-title></strong></div><span class="reader-spacer"></span><button class="reader-button reader-source-select" data-reader-select-source aria-haspopup="dialog">选择资料 <span aria-hidden="true">⌄</span></button></header>${readerMaterialSwitch}<div data-reader-document-navigation><div class="reader-chapter-field"><span>本篇章节</span><select class="reader-source-outline" data-reader-source-outline aria-label="原文章节"></select><button data-reader-source-navigation-refresh aria-label="刷新原文章节目录" title="刷新原文章节目录">↻</button></div><p class="reader-navigation-status" data-reader-source-navigation-status role="status" hidden></p></div><div class="reader-editor" data-reader-source-editor></div>${readerPdfViewport}</section><div class="reader-divider" data-reader-divider="reading" role="separator" aria-label="调整原文与笔记比例" aria-orientation="vertical" tabindex="0"></div><section class="reader-column reader-notes" aria-label="共享阅读笔记"><header class="reader-column-header reader-note-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-note-kind></span><strong class="reader-section-title reader-note-title" data-reader-note-title></strong></div><button type="button" data-reader-note-picker aria-haspopup="dialog">选择笔记 <span aria-hidden="true">⌄</span></button></header><div class="reader-notes-toc"><div class="reader-notes-tools"><button data-reader-notes-outline-toggle aria-haspopup="true" aria-expanded="false"></button><button type="button" data-reader-template aria-haspopup="dialog" title="预览并插入笔记模板">插入写作提示</button></div><p class="reader-navigation-status" data-reader-notes-navigation-status role="status" hidden></p><div class="reader-toc-list" data-reader-notes-outline-list hidden><button data-reader-notes-navigation-refresh>刷新目录</button><div data-reader-notes-heading-list></div></div></div><div class="reader-editor" data-reader-notes-editor></div></section><div class="reader-divider" data-reader-divider="right" role="separator" aria-label="调整右栏宽度" aria-orientation="vertical" tabindex="0"></div><aside class="reader-column reader-right" data-reader-right><div class="reader-tabs" role="tablist" aria-label="Reader 工具"><button role="tab" data-reader-tab="ai">AI</button><button role="tab" data-reader-tab="maps">导图</button><button role="tab" data-reader-tab="materials">资料</button><button data-reader-collapse title="收起右栏" aria-label="收起右栏">›</button></div><section class="reader-right-panel" data-reader-panel="ai" role="tabpanel"><div class="reader-unavailable"><h3>AI 尚未接通</h3><p>本轮可使用原文、共享笔记及原文大纲图。真实 Agent、聊天、范围选择和结果采纳暂不可用。</p><p>默认 Agent：未配置。本工作区不会发送笔记或资料到 AI。</p></div></section><section class="reader-right-panel reader-map-panel" data-reader-panel="maps" role="tabpanel" hidden>${readerMapsMarkup()}</section><section class="reader-right-panel" data-reader-panel="materials" role="tabpanel" hidden><h3 class="reader-section-title">本篇资料</h3><p class="reader-unavailable">本篇原文与附件由同篇原文的工作区共享。</p><button class="reader-material-card" data-reader-material-current aria-pressed="true"><strong data-reader-material-title></strong><span data-reader-document-card-state>思源原文 · 正在左侧阅读</span></button>${readerPdfCard}</section>${readerPdfTools}</aside></main></div>`;
    this.element.querySelectorAll('button').forEach(button=>button.classList.add('reader-button'));
    this.query('[data-reader-title]').textContent=workspace.title;this.query('[data-reader-source-title]').textContent=workspace.sourceTitle;this.query('[data-reader-material-title]').textContent=workspace.sourceTitle;
    this.renderWorkContext();this.renderNoteHeader();this.renderOutlines();this.bind();
    this.pdf=new ReaderPdfView({
      root:this.element,workspace,library,state:()=>this.ui!,persist:patch=>this.persist(patch),
      isCurrent:()=>!this.disposed&&this.visible()&&(this.options.workContext?.isCurrentSource?.()??true),
      initialMaterial:this.options.initialMaterial,verifyPdfScope:this.options.workContext?.verifyMaterial??this.options.workContext?.verifyPdfScope,openNativePdf:this.options.openNativePdf,beforePdf:()=>this.prepareNavigation(),
      beforeDocument:async()=>{await waitForReaderSaves([this.map?.flushAnnotations(),this.aiPanel?.flushDraft(),this.pdfChat?.flushDraft?.()]);},
      noteTarget:purpose=>this.pdfNoteTarget(purpose),
      modeChanged:(mode,previous)=>this.materialChanged(mode,previous),status:(message,error)=>this.status(message,error),
    });
    this.wasVisible=this.visible();this.unsubscribe=store.subscribe(()=>this.applyLayout());this.applyLayout();
    this.mountEditor('source');this.openNoteEditor();this.wasVisible=this.visible();this.observe();this.pdf.start();
    if(this.options.workContext){let timeout:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([this.editorsReady,new Promise<void>((_,reject)=>{timeout=setTimeout(()=>reject(Error('原生编辑器未能及时就绪，当前资料保留')),30000);})]);}finally{if(timeout)clearTimeout(timeout);}}
  }
  async showPdf(location?:Parameters<ReaderPdfView['showPdf']>[0]):Promise<void>{await this.ready;await this.pdf?.showPdf(location);}
  mountFocusTimer(timer:FocusPort):void{
    const work=this.options.workContext;
    if(!work||this.disposed||this.focusPanel)return;
    const {workId,title}=work;
    const host=this.element.ownerDocument.createElement('div');
    host.className='reader-focus-timer';
    host.innerHTML=focusDetail(workId,{compact:true});
    this.query(':scope > .reader-toolbar > .reader-toolbar-more').before(host);
    const visible=()=>!this.disposed&&isReaderViewVisible(host)&&!host.closest('[inert]')&&host.ownerDocument.visibilityState!=='hidden';
    const panel=this.focusPanel=new WorkFocusPanel(host,timer,visible,id=>id===workId?title:undefined,()=>workId);
    this.cleanup.push(()=>panel.dispose());
    void panel.refresh();
  }
  async showDocument():Promise<void>{await this.ready;await this.pdf?.showDocument();}
  private pdfNoteTarget(purpose:'write'|'read'):ReaderPdfNoteTarget|undefined{
    const workspace=this.workspace,note=this.note,editor=this.slots.notes.editor;
    if(!workspace||!note||!editor||!this.slots.notes.ready||note.unavailable||this.noteChanging||this.composingNote)return;
    const writing=purpose==='write';
    if(writing&&this.navigation.notes.status!=='ready')return;
    const headingId=writing?this.ui?.notesChapterId??null:null;
    const heading=this.notesHeadings.find(item=>item.id===headingId);
    if(headingId&&!heading)return;
    return {workspace,headingId,label:'《'+note.title+'》'+(heading?'的「'+heading.text+'」':'末尾'),
      isCurrent:()=>!this.disposed&&this.workspace===workspace&&this.slots.notes.editor===editor&&!this.noteChanging&&
        !this.composingNote&&!this.note?.unavailable&&(!writing||this.navigation.notes.status==='ready'&&(this.ui?.notesChapterId??null)===headingId),
      flush:async()=>{await editor.flushPendingTransactions?.();},reload:()=>editor.reload(false)};
  }
  private async readNoteSelection(workspace:ReaderWorkspace):Promise<ReaderNoteSelection>{
    const documentId=readerNoteId(workspace),linked=!!workspace.linkedNotesDocumentId;
    const fallback={documentId,linked,title:linked?'已选笔记':'阅读笔记',defaultTitle:'阅读笔记'};
    try{
      const library=this.options.library;
      if(!library.noteSelection){
        if(linked)throw Error('无法核对已选笔记，请重新打开资料。');
        return fallback;
      }
      const actual=await library.noteSelection(workspace);
      if(actual.documentId!==documentId||actual.linked!==linked)throw Error('本篇笔记选择已变化，请重新选择。');
      return actual;
    }catch(error){return {...fallback,unavailable:reason(error)};}
  }
  private renderNoteHeader(){
    const note=this.note;
    if(!note)return;
    this.query('[data-reader-notes-editor]').dataset.readerManagedNotes=String(!note.linked);
    const title=this.query('[data-reader-note-title]');title.textContent=title.title=note.title;
    this.query('[data-reader-note-kind]').textContent=note.linked?'阅读笔记 · 已选思源笔记':'本篇共享 · 默认笔记';
    const picker=this.query<HTMLButtonElement>('[data-reader-note-picker]');
    picker.hidden=!this.options.library.setNoteSelection;picker.title='选择已有思源笔记或恢复本篇默认笔记';
    this.query('.reader-notes-toc').hidden=!!note.unavailable;
    const scope=this.element.querySelector<HTMLSelectElement>('[data-reader-review-scope]');
    if(scope){
      const combined=scope.querySelector<HTMLOptionElement>('option[value="combined"]')!;
      combined.textContent=note.linked?'原文＋《'+note.title+'》':'原文＋本篇阅读笔记';
      combined.disabled=!!note.unavailable;
      if(note.unavailable)scope.value='article';
      if(scope.onchange)scope.dispatchEvent(new this.element.ownerDocument.defaultView!.Event('change'));
    }
  }
  private openNoteEditor(){
    const note=this.note;
    if(!note)return;
    if(!note.unavailable){this.mountEditor('notes');void this.refreshNavigation('notes',false);return;}
    const slot=this.slots.notes;
    slot.generation={};slot.removeScroll?.();
    if(slot.editor)this.destroyEditor(slot.editor);
    this.slots.notes={generation:{},ready:false};
    const host=this.query('[data-reader-notes-editor]'),message=host.ownerDocument.createElement('p');
    message.className='reader-missing-note';message.setAttribute('role','status');
    message.textContent=note.unavailable+'。可在上方「选择笔记」中重新选择。';host.replaceChildren(message);
    this.navigation.notes.status='ready';this.notesHeadings=[];this.renderOutlines();
    if(this.slots.source.ready)this.finishEditors();
  }
  private applyNoteSelection(workspace:ReaderWorkspace,note:ReaderNoteSelection){
    const changed=this.note?.documentId!==note.documentId;
    const reopen=changed||Boolean(this.note?.unavailable)!==Boolean(note.unavailable);
    const refreshPicker=reopen&&this.dialog?.hasAttribute('data-reader-note-dialog');
    if(reopen){
      this.workspace=workspace;
      ++this.navigation.notes.generation;++this.chapterGeneration.notes;
      this.templateOpening=false;this.notesHeadings=[];
      this.reviewPanel?.dispose();this.reviewPanel=undefined;
      this.closeDialog();
      if(changed)this.persist({notesPosition:{blockId:null,offset:0,scrollTop:0},notesChapterId:null});
    }
    this.note=note;this.renderNoteHeader();
    if(reopen)this.openNoteEditor();
    if(refreshPicker)this.chooseNote();
  }
  private async refreshNoteSelection(){
    const workspace=this.workspace,library=this.options.library;
    if(!workspace||!library.noteSelection||this.disposed||this.noteChanging)return;
    if(this.composingNote){this.noteRefreshDeferred=true;return;}
    const revision=++this.noteRevision;
    const current=()=>!this.disposed&&!this.noteChanging&&!this.composingNote&&this.noteRevision===revision&&this.workspace===workspace;
    try{
      const latest=await library.loadWorkspace(workspace.workspaceId);
      if(!current()||latest.sourceDocumentId!==workspace.sourceDocumentId||latest.notesDocumentId!==workspace.notesDocumentId)return;
      const note=await this.readNoteSelection(latest);
      if(!current())return;
      if(this.note?.documentId!==note.documentId||Boolean(this.note?.unavailable)!==Boolean(note.unavailable)){
        await this.slots.notes.editor?.flushPendingTransactions?.();
        if(!current())return;
      }
      this.applyNoteSelection(latest,note);
    }catch(error){if(current())this.status('未能同步本篇笔记：'+reason(error),true);}
  }
  private chooseNote(){
    if(this.disposed||this.dialog||this.reviewPanel||this.noteChanging)return;
    const trigger=this.query<HTMLButtonElement>('[data-reader-note-picker]');
    const workspace=this.workspace,note=this.note,library=this.options.library;
    if(!workspace||!note||!library.setNoteSelection||!this.visible())return;
    const doc=this.element.ownerDocument;
    const current=()=>!this.disposed&&this.workspace===workspace&&this.dialog===dialog&&(this.options.workContext?.isCurrentSource?.()??true);
    const dialog:HTMLElement=readerNotePicker({
      document:doc,selection:note,sourceId:workspace.sourceDocumentId,defaultId:workspace.notesDocumentId,
      search:query=>library.searchNotes?library.searchNotes(workspace,query):library.searchSources(query),
      close:()=>{if(this.dialog===dialog&&!this.noteChanging)this.closeDialog();},
      change:async targetId=>{
        if(!current()||this.noteChanging)throw Error('阅读资料已切换，请重新选择。');
        this.noteChanging=true;++this.noteRevision;
        try{
          await this.slots.notes.editor?.flushPendingTransactions?.();
          if(!current())throw Error('笔记选择已失效。');
          const saved=await library.setNoteSelection!(workspace,targetId,current);
          if(saved.workspaceId!==workspace.workspaceId||saved.sourceDocumentId!==workspace.sourceDocumentId||saved.notesDocumentId!==workspace.notesDocumentId||
             readerNoteId(saved)!==(targetId??workspace.notesDocumentId))throw Error('未能核对所选笔记，请重新打开资料。');
          const selected=await this.readNoteSelection(saved);
          if(current()){
            this.closeDialog();this.applyNoteSelection(saved,selected);
            this.status(selected.unavailable??('正在使用《'+selected.title+'》'),!!selected.unavailable);
          }
          // Other mounted views re-read native ownership, including split tabs of the same article.
          this.element.dispatchEvent(new doc.defaultView!.CustomEvent(this.noteChangedEvent,{bubbles:true,detail:workspace.sourceDocumentId}));
        }finally{
          this.noteChanging=false;
          if(this.dialog===dialog)void this.refreshNoteSelection();
        }
      }
    });
    this.dialogFocus=trigger;this.dialog=dialog;this.element.append(dialog);
    dialog.querySelector<HTMLInputElement>('[data-reader-note-search]')?.focus();
    // Opening is local. Reconcile background changes without delaying the chooser.
    void this.refreshNoteSelection();
  }
  private get sourceMapView(){return this.options.store.view.mode==='source-map';}
  private get activeTool():ReaderRightTab{return this.sourceMapView?'maps':this.ui?.rightTab??'ai';}
  private get documentActive(){return !this.pdf||this.pdf.mode==='document';}
  private get pdfAiActive(){return this.pdf?.mode==='pdf'&&!!this.options.pdfText&&!!this.options.workContext;}
  private materialChanged(mode:ReaderMaterialMode, previous:ReaderMaterialMode){
    if(this.disposed||!this.workspace)return;
    const document=mode==='document';
    this.query('[data-reader-source-editor]').hidden=!document;
    this.query('[data-reader-document-navigation]').hidden=!document;
    const reviews=this.element.querySelector<HTMLElement>('.reader-source-actions');if(reviews)reviews.hidden=mode==='loading';
    this.query('[data-reader-source-kind]').textContent=document?'当前资料 · 思源文档':mode==='pdf'?'当前资料 · PDF 原页':this.pdf?.primaryOnly?'当前资料 · PDF':'当前资料';
    const currentWorkRow=this.element.querySelector<HTMLElement>('[data-reader-current-work-source]');if(currentWorkRow)currentWorkRow.hidden=!!this.pdf?.primaryOnly;
    this.query('[data-reader-source-title]').textContent=mode==='pdf'?this.pdf?.fileName??'PDF':this.workspace.sourceTitle;
    this.query('[data-reader-verify]').textContent=document?'检查保存状态':'检查笔记保存状态';
    if(previous!==mode){
      this.closeGuide();this.readyGuide=undefined;this.guideReady=false;this.notesGuide?.clear();void this.refreshGuideIndicator();
      this.bookPanel?.dispose();this.bookPanel=undefined;this.element.querySelector('[data-reader-analyze-book]')?.setAttribute('aria-expanded','false');this.reviewPanel?.dispose();this.reviewPanel=undefined;
      this.aiPanel?.dispose();this.aiPanel=undefined;this.excerptButton?.remove();this.excerptButton=undefined;
    }
    if(previous==='pdf'&&mode!=='pdf'){
      this.pdfRange?.dispose();this.pdfRange=undefined;this.pdfRangeElement?.remove();this.pdfRangeElement=undefined;
    }
    if(this.pdfAiActive)this.preparePdfTools();
    this.map?.setDocumentActive(document);
    if(previous==='pdf'&&mode!=='pdf'){
      this.pdfChat?.dispose();this.pdfChat=undefined;this.pdfQuestions?.remove();this.pdfQuestions=undefined;
    }
    if(mode==='pdf'&&!this.pdfAiActive)this.addPdfQuestions();
    if(!document)this.sourceExcerpt=null;
    if(document){
      if(previous!=='document')this.restore('source');
      this.ensureAi();
      if(previous!=='document'||this.navigation.source.generation===0)void this.refreshNavigation('source',false);
    }else{
      ++this.navigation.source.generation;++this.chapterGeneration.source;
      this.reviewPanel?.dispose();this.reviewPanel=undefined;
      if(!this.pdfAiActive){this.aiPanel?.dispose();this.aiPanel=undefined;this.excerptButton?.remove();this.excerptButton=undefined;}
      if(this.dialog?.hasAttribute('data-reader-adopt-dialog'))this.closeDialog();
    }
    this.applyLayout();if(this.pdfAiActive)this.ensureAi();
  }
  private preparePdfTools(){
    if(this.pdfRange||!this.workspace||!this.options.workContext||!this.options.pdfText)return;
    const element=this.element.ownerDocument.createElement('section');this.pdfRangeElement=element;
    this.query('.reader-tabs').after(element);
    this.pdfRange=new ReaderPdfRangePanel({whole:this.options.pdfWhole,openModel:source=>this.options.openGenerationSettings?.('map',source),element,workId:this.options.workContext.workId,sourceId:this.workspace.sourceDocumentId,service:this.options.pdfText,
      savedPage:()=>this.ui?.pdfPosition?.page,isCurrent:()=>!this.disposed&&this.pdfAiActive&&(this.options.workContext?.isCurrentSource?.()??true),
      changed:()=>{this.map?.sourceScopeChanged();this.aiPanel?.updateShares();}});
    void this.pdfRange.start();
  }
  private addPdfQuestions(){
    const work=this.options.workContext,open=this.options.openModelChat;
    if(!work||!open||this.pdfQuestions)return;
    const tools=this.query('[data-reader-pdf-tools]'),section=this.element.ownerDocument.createElement('div');
    section.dataset.readerPdfQuestions='';section.hidden=true;
    section.innerHTML='<button type="button" class="reader-button" data-reader-pdf-model>打开模型对话 · 仅提问</button><div data-reader-model-chat hidden></div>';
    const button=section.querySelector('button')!,host=section.querySelector<HTMLElement>('[data-reader-model-chat]')!;
    const current=()=>!this.disposed&&this.pdfQuestions===section&&this.pdf?.mode==='pdf'&&this.ui?.rightTab==='ai'&&
      this.visible()&&!tools.hidden&&!section.hidden&&!this.element.ownerDocument.hidden&&this.element.style.visibility!=='hidden'&&(work.isCurrentSource?.()??true);
    button.onclick=()=>{
      if(this.pdfChat||!current())return;
      button.hidden=true;host.hidden=false;
      try{
        this.pdfChat=open(host,{scope:{kind:'reader',id:work.workId},current,shares:[],prepare:async()=>{
          throw Error('PDF 模型对话仅发送本轮输入的问题。');
        }});
      }catch(error){button.hidden=false;host.hidden=true;host.replaceChildren();this.status(reason(error),true);}
    };
    this.pdfQuestions=section;tools.append(section);
  }
  private renderWorkContext(){
    const context=this.options.workContext;if(!context)return;
    this.query('[data-reader-title]').textContent=context.title;
    const picker=this.query('[data-reader-picker]');picker.title=picker.textContent='选择阅读工作区';
    picker.classList.remove('reader-home-link');
    this.query('[data-reader-tab="ai"]').textContent='阅读问答';
    this.query('[data-reader-switch-workspace]').title='切换阅读工作区';
    if(context.chooseTask){
      const task=this.element.ownerDocument.createElement('button');
      task.className='reader-button reader-task-filter';task.dataset.readerWorkTaskButton='';
      task.textContent='筛选资料：'+context.taskTitle;task.title='按任务筛选阅读资料';
      task.setAttribute('aria-haspopup','dialog');task.onclick=context.chooseTask;
      this.query('.reader-toolbar-menu').append(task);
    }
    this.addAnalysisEntry();
    if(this.options.reviews && this.workspace)this.addReviewEntry(context,this.options.reviews);
    this.setReturnAction();
    const panel=this.query('[data-reader-panel="materials"]');panel.querySelector('h3')!.textContent='当前工作区资料';
    const help=panel.querySelector<HTMLElement>('p')!;help.textContent='先读本工作区内容，再按需引用其他资料。阅读笔记按每篇资料共享。';
    const list=this.element.ownerDocument.createElement('div');list.className='reader-work-material-overview';
    for(const kind of ['internal','reference']){
      const heading=this.element.ownerDocument.createElement('h4');heading.textContent=kind==='internal'?'本工作区资料':'已引用资料';list.append(heading);
      for(const material of context.materials.filter(m=>kind==='internal'?m.kind!=='reference':m.kind==='reference')){const b=this.element.ownerDocument.createElement('button');b.className='reader-button reader-source-result';b.textContent=material.title;if(material.documentId===this.workspace!.sourceDocumentId)b.dataset.readerCurrentWorkSource='';b.setAttribute('aria-pressed',String(material.documentId===this.workspace!.sourceDocumentId));b.onclick=()=>{void context.selectSource(material.documentId).catch(e=>this.status(reason(e),true));};list.append(b);}
    }
    this.query('[data-reader-pdf-card]').after(list);
  }
  private bookPanel?:ReaderArticleAnalysisPanel;
  private guidePanel?:ReaderStudyGuidePanel;private guideRevision=0;private guideReady=false;private guideRefreshRevision=0;private openCombinedReview?:()=>void;
  private notesGuide?:ReaderNotesGuide;
  private readyGuide?:{document:ReaderArticleDocument;analysis:ReaderDocumentAnalysisService;study:GuideSnapshot};
  private openExistingReview?:()=>void;
  private refreshReviewModel?:()=>void;
  private refreshReviewEntry?:()=>void;
  private addReviewEntry(work:ReaderWorkNavigation,service:ReviewPort){
    const doc=this.element.ownerDocument;
    const footer=doc.createElement('footer'),button=doc.createElement('button');
    const label=doc.createElement('label'),scope=doc.createElement('select');
    label.textContent='出题范围';
    scope.dataset.readerReviewScope='';
    for(const [value,title] of [['combined','原文＋本篇阅读笔记'],['article','仅原文']]){
      const option=doc.createElement('option');option.value=value;option.textContent=title;scope.append(option);
    }
    label.append(scope);
    footer.className='reader-source-actions';
    button.type='button';
    button.className='reader-button';
    button.dataset.readerFinishReview='';
    button.setAttribute('aria-haspopup','dialog');
    button.textContent='读完，开始复习';
    const explain=()=>{
      button.title=this.guideReady?'直接复习已准备的章节题卡。也可在题卡中主动选择结合最新笔记出题。':scope.value==='combined'?'生成时将原文和《'+(this.note?.title??'阅读笔记')+'》中已写的正文发送给所选 Agent。只有模板时仅用原文。':'生成时只向所选 Agent 发送当前原文。';
      button.setAttribute('aria-haspopup',this.guideReady?'false':'dialog');
      button.setAttribute('aria-description',button.title);
    };
    this.refreshReviewEntry=explain;
    scope.onchange=explain;explain();
    const detail=doc.createElement('details'),summary=doc.createElement('summary');summary.textContent='复习选项';detail.append(summary,label);footer.append(button,detail);
    const current=()=>(this.pdfAiActive||this.documentActive) && !this.disposed && this.visible() && (work.isCurrentSource?.()??true);
    const openSettings=this.options.openGenerationSettings;
    let shownModel:WorkMapChoice|null=null;
    if(openSettings){
      const settings=doc.createElement('button');
      settings.type='button';settings.className='reader-button';settings.dataset.readerReviewGenerationSettings='';
      settings.textContent='阅读模型';settings.setAttribute('aria-haspopup','dialog');
      settings.onclick=()=>{if(current()&&!this.reviewPanel)openSettings('review',settings);};
      const model=doc.createElement('small');model.dataset.readerReviewModel='';
      let version=0;
      this.refreshReviewModel=()=>{
        const request=++version;
        shownModel=null; model.textContent='正在读取阅读模型…';
        const update=(agent:WorkMapChoice|null,issue?:string)=>{
          if(this.disposed||request!==version||!footer.parentNode)return;
          shownModel=agent; model.textContent=agent?generationTarget(agent):issue??'尚未选择阅读模型';
        };
        void Promise.resolve().then(()=>service.agentPreference
          ?service.agentPreference(work.workId).then(preference=>update(preference.agent,preference.conflict?'旧设置有两个模型，请选择本工作区的阅读模型。':preference.unavailable?'阅读模型当前不可用':undefined))
          :service.preferredAgent?.(work.workId).then(choice=>update(choice))??update(null)
        ).catch(()=>update(null,'阅读模型暂时无法核对'));
      };
      detail.append(settings,model);
    }
    this.query('[data-reader-document-navigation]').before(footer);
    const analysis=this.query<HTMLButtonElement>('[data-reader-analyze-book]');
    const saved=doc.createElement('button');saved.type='button';saved.className='reader-button';saved.textContent='已有题卡';saved.dataset.readerSavedReview='';footer.insertBefore(saved,detail);
    this.refreshReviewModel?.();
    const open=(existingOnly=false)=>{
      const workspace=this.workspace;
      if(!workspace||this.reviewPanel||this.dialog||!current())return;
      const pdfMode=this.pdfAiActive,activeService=service.forMaterial?.(pdfMode)??service;
      const sameReading=()=>current()&&this.workspace===workspace&&this.pdfAiActive===pdfMode;
      let selectedService=activeService;
      let locatedEvidence=false;
      const panel:ReaderReviewPanel=new ReaderReviewPanel({
        host:this.element,workId:work.workId,workspace,service:activeService,autoGenerate:!existingOnly,prepareMaterial:()=>{this.reviewPanel?.dispose();this.reviewPanel=undefined;void this.openBookAnalysis(analysis).catch(e=>this.status(reason(e),true));},noteTitle:this.note?.title,isCurrent:sameReading,
        ...(openSettings?{consentedModel:shownModel}:{}),
        studyStorage:this.options.studyStorage,
        noteWrite:this.reviewNoteWriter(workspace,work.workId,()=>selectedService,()=>sameReading()&&this.reviewPanel===panel),
        locateEvidence:this.options.library.locateReviewQuote ? async(run,index,passage,isCurrent)=>{
          const live=()=>sameReading()&&isCurrent()&&this.workspace===workspace;
          const card=await this.checkedStudyCard(selectedService,workspace,work.workId,run,index,live);
          const citation=card.passage===passage ? card : card.support?.passage===passage ? card.support : null;
          if (!citation) throw Error('当前题卡缺少这段引文。');
          const side=passage.startsWith('N') ? 'notes' : 'source';
          if (side==='notes'&&run.notesDocumentId!==readerNoteId(workspace)) throw Error('这段引文属于另一篇笔记。');
          if(side==='source'&&pdfMode){
            const restored=await this.options.pdfWhole?.restore(work.workId,workspace.sourceDocumentId);
            if(!restored?.ready||!live())throw Error('请先恢复整份 PDF 分析后定位引文。');
            const hits=restored.document.pages.filter(p=>p.text.includes(citation.quote));if(hits.length!==1)throw Error('此引文无法唯一定位到当前 PDF，请对照原页核对。');
            const material=await this.options.pdfWhole!.captureQuestion(work.workId,workspace.sourceDocumentId,restored.ready.questionScope);
            await this.openPdfEvidence(material,hits[0].page,live);locatedEvidence=true;return;
          }
          const slot=this.slots[side];
          if (!slot.ready || !slot.editor) throw Error('编辑器尚未就绪，请稍后再定位。');
          await slot.editor.flushPendingTransactions?.();
          if (!live()) throw Error('阅读资料已切换。');
          const block=await this.options.library.locateReviewQuote!(workspace,side,citation.quote,doc);
          if (!live()) throw Error('阅读资料或题卡已切换。');
          const node=slot.scroller?.querySelector<HTMLElement>('[data-node-id="'+block+'"]');
          if (slot.scroller && node) {
            slot.scroller.scrollTop+=node.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;
            this.capture(side);this.scheduleScroll();
          } else this.mountEditor(side,block);
          locatedEvidence=true;
        } : undefined,
        resolveScope:scope.value==='combined'?async isCurrent=>{
          await this.flushReviewEditors(true);
          if(!isCurrent())throw Error('阅读资料已切换，请返回当前资料复习。');
          if(!activeService.forReading)throw Error('当前版本缺少合并笔记复习能力，可选择仅原文。');
          const resolved=await activeService.forReading(work.workId,workspace,isCurrent);
          if(isCurrent())selectedService=resolved.service;
          return resolved;
        }:undefined,
        beforeCapture:includesNotes=>this.flushReviewEditors(!!includesNotes),openSettings:this.options.openConnectionSettings,openGenerationSettings:openSettings,
        onClose:()=>{
          if(this.reviewPanel!==panel)return;
          panel.dispose();
          this.reviewPanel=undefined;
          if(current()&&!locatedEvidence)(existingOnly?saved:button).focus({preventScroll:true});
        }
      });
      this.reviewPanel=panel;
    };
    this.openCombinedReview=()=>{scope.value='combined';explain();open();};
    this.openExistingReview=()=>open(true);
    const review=(existingOnly:boolean)=>{
      if(!current()||this.reviewPanel||this.dialog)return;
      if(!this.guideReady){open(existingOnly);return;}
      if(this.guidePanel)this.closeGuide();
      void this.openGuide(!existingOnly);
    };
    button.onclick=()=>review(false);saved.onclick=()=>review(true);
  }
  private addAnalysisEntry(){
    const noteHost=this.element.ownerDocument.createElement('div');noteHost.dataset.readerNotesGuide='';
    this.query('[data-reader-notes-editor]').before(noteHost);
    this.notesGuide=new ReaderNotesGuide({host:noteHost,
      open:(review,chapterId)=>{this.closeGuide();void this.openGuide(review,chapterId);},
      writeNote:chapterId=>{void this.openGuideNote(chapterId);},
      refresh:()=>{void (async()=>{try{if(this.documentActive)await this.flushSource();await this.refreshGuideIndicator();}catch(e){if(!this.disposed)this.invalidateGuide(reason(e));}})();}});
    const source=this.query('[data-reader-source-editor]');
    const changed=()=>{if(!this.documentActive)return;this.closeGuide();this.invalidateGuide('原文已更改，刷新导读以核对资料。');};
    source.addEventListener('input',changed);this.cleanup.push(()=>{source.removeEventListener('input',changed);this.notesGuide?.dispose();});
    const host=this.element.ownerDocument.createElement('div');host.dataset.readerAnalysisTools='';host.className='reader-analysis-tools';
    host.innerHTML='<div class="reader-analysis-bar"><button type="button" class="reader-button" data-reader-analyze-book aria-expanded="false">AI 全文分析</button><span class="reader-source-caption">问答 · 导图共用</span><button type="button" class="reader-button" data-reader-study-guide-open aria-expanded="false">章节导读 / 题卡</button><span class="reader-source-caption" data-reader-study-progress role="status"></span></div><div data-reader-analysis-body></div>';
    const fold=this.element.ownerDocument.createElement('details');fold.className='reader-analysis-entry';fold.innerHTML='<summary>分析与复习<span data-reader-background-label></span></summary>';
    fold.append(host.querySelector('.reader-analysis-bar')!);host.prepend(fold);
    this.query('[data-reader-right] > .reader-tabs').after(host);
    const trigger=host.querySelector<HTMLButtonElement>('[data-reader-analyze-book]')!;
    const guide=host.querySelector<HTMLButtonElement>('[data-reader-study-guide-open]')!;guide.onclick=()=>{if(this.guidePanel)this.closeGuide();else void this.openGuide();};
    const work=this.options.workContext,workspace=this.workspace;if(work&&workspace){
      for(const analysis of [this.options.articleWhole?.analysis,this.options.pdfWhole?.analysis])if(analysis){let count=-1;this.cleanup.push(analysis.subscribeSource(work.workId,workspace.sourceDocumentId,(a,preview)=>{
        if(this.disposed||analysis!==(this.pdfAiActive?this.options.pdfWhole?.analysis:this.options.articleWhole?.analysis))return;
        const status=host.querySelector('[data-reader-study-progress]')!;status.textContent=a.state==='running'?'后台分析 · '+(a.progress?.completed??0)+' / '+(a.progress?.total??'…'):a.state==='error'?'分析待处理':a.state==='paused'?'分析已暂停':'';
        fold.querySelector('[data-reader-background-label]')!.textContent=a.state==='running'?
          (a.progress?.priority??(a.progress?.phase==='merge'?'跨章节整合':'后台分析'))+' · '+(a.progress?.completed??0)+' / '+(a.progress?.total??'…'):status.textContent;
        if(a.state!=='running'||a.progress?.phase==='section'&&count!==a.progress.completed&&a.progress.completed>0){count=a.progress?.completed??0;void this.refreshGuideIndicator(preview);}
      }));}
      void this.refreshGuideIndicator();
    }
    trigger.onclick=()=>{this.closeGuide();if(this.bookPanel){this.bookPanel.dispose();this.bookPanel=undefined;trigger.setAttribute('aria-expanded','false');this.map?.sourceScopeChanged();return;}void this.openBookAnalysis(trigger).catch(e=>this.status(reason(e),true));};
  }
  private async openBookAnalysis(trigger:HTMLElement){
    this.closeGuide();
    const work=this.options.workContext,workspace=this.workspace;if(!work||!workspace||this.disposed)return;
    if(this.ui?.rightTab==='materials')this.openTool('maps');
    if(this.options.store.layout.rightCollapsed)await this.options.store.updateLayout({rightCollapsed:false});
    if(this.compact)this.compactToolsOpen=true;this.applyLayout();
    if(this.pdfAiActive){this.pdfRangeElement?.querySelector<HTMLButtonElement>('[data-pdf-mode="whole"]')?.click();this.pdfRangeElement?.querySelector<HTMLElement>('[data-whole-analyze]')?.focus();return;}
    if(!this.documentActive||this.bookPanel)return;
    if(!this.options.articleWhole)throw Error('请先在连接设置中连接阅读服务，再选择阅读模型。');
    this.bookPanel=new ReaderArticleAnalysisPanel({host:this.query('[data-reader-analysis-body]'),service:this.options.articleWhole,workId:work.workId,sourceId:workspace.sourceDocumentId,
      chapterTitle:()=>this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text,
      current:()=>!this.disposed&&this.documentActive&&this.workspace===workspace&&(work.isCurrentSource?.()??true),before:()=>this.flushSource(),openModel:b=>this.options.openGenerationSettings?.('map',b),
      changed:()=>{this.map?.sourceScopeChanged();this.aiPanel?.updateShares();},
      close:()=>{this.bookPanel?.dispose();this.bookPanel=undefined;trigger.setAttribute('aria-expanded','false');trigger.focus();this.map?.sourceScopeChanged();this.aiPanel?.updateShares();}});
    trigger.setAttribute('aria-expanded','true');
  }
  private async guideMaterial(){
    const work=this.options.workContext,workspace=this.workspace;if(!work||!workspace)return null;
    if(this.pdfAiActive&&this.options.pdfWhole){const document=await this.options.pdfWhole.pdf.readPreparedDocument(work.workId,workspace.sourceDocumentId);return document?{document,analysis:this.options.pdfWhole.analysis}:null;}
    if(this.documentActive&&this.options.articleWhole){const document=await this.options.articleWhole.source.readPreparedDocument(work.workId,workspace.sourceDocumentId);return {document,analysis:this.options.articleWhole.analysis};}
    return null;
  }
  private async openGuideNote(chapterId:string){
    const workspace=this.workspace,work=this.options.workContext,note=this.note;
    if(!workspace||!work||!note||note.unavailable||this.dialog||!this.options.library.saveGuideNote)return;
    const pdf=this.pdfAiActive,current=()=>!this.disposed&&this.workspace===workspace&&this.note?.documentId===note.documentId&&this.pdfAiActive===pdf&&(work.isCurrentSource?.()??true);
    try{
      if(this.documentActive)await this.flushSource();await this.slots.notes.editor?.flushPendingTransactions?.();
      if(!current()||this.dialog)return;
      const material=await this.guideMaterial();if(!material)throw Error('请先准备当前资料的章节导读。');
      const snapshot=await material.analysis.study(material.document),chapter=snapshot.chapters.find(c=>c.id===chapterId);
      if(!chapter||!snapshot.jobId)throw Error('本章导读已变化，请刷新后选择。');
      const response=await guideNote(work.workId,snapshot.jobId,workspace.sourceTitle,chapter);
      const headings=await this.options.library.notesOutline(workspace);
      if(!headings.length&&note.linked)headings.push({id:note.documentId,text:'笔记末尾',sourceHeadingId:null});
      if(!headings.length)throw Error('请先在笔记中选择一个章节。');
      if(!current()||this.dialog)return;
      const exact=headings.filter(h=>h.text===chapter.title||chapter.title.endsWith(' › '+h.text));
      const verify=async()=>{
        if(!current())throw Error('资料或笔记已切换，未继续写入。');
        const fresh=await this.guideMaterial(),latest=fresh?await fresh.analysis.study(fresh.document):null;
        if(!current()||!latest||latest.jobId!==snapshot.jobId||JSON.stringify(latest.chapters.find(c=>c.id===chapterId))!==JSON.stringify(chapter))throw Error('原文或章节导读已变化，请重新预览。');
      };
      this.dialogFocus=this.element.ownerDocument.activeElement as HTMLElement;
      const dialog=readerAnswerDialog({document:this.element.ownerDocument,title:workspace.sourceTitle,noteTitle:note.title,headings,purpose:'guide',content:response.content,
        selected:this.ui?.notesChapterId??(exact.length===1?exact[0].id:headings.length===1?headings[0].id:null),
        close:()=>{if(this.dialog===dialog)this.closeDialog();},save:async headingId=>{
          await this.slots.notes.editor?.flushPendingTransactions?.();await verify();
          await this.options.library.saveGuideNote!(workspace,headingId,response,()=>current()&&this.dialog===dialog,verify);
          if(!current())return;this.slots.notes.editor?.reload(false);this.closeDialog();this.status('导读已追加到《'+note.title+'》，可以接着写自己的理解。');
        }});
      this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
    }catch(e){if(current())this.status(reason(e),true);}
  }
  private invalidateGuide(message:string){
    ++this.guideRefreshRevision;
    this.readyGuide=undefined;this.guideReady=false;
    this.refreshReviewEntry?.();this.notesGuide?.clear(message);
  }
  private async refreshGuideIndicator(preview?:AnalysisDocument){
    const revision=++this.guideRefreshRevision,pdf=this.pdfAiActive;
    const analysis=pdf?this.options.pdfWhole?.analysis:this.options.articleWhole?.analysis;
    const same=preview&&preview.workId===this.options.workContext?.workId&&
      preview.sourceDocumentId===this.workspace?.sourceDocumentId&&pdf===('pages' in preview);
    try{
      const material=same&&analysis?{document:preview,analysis}:await this.guideMaterial();
      if(this.disposed||revision!==this.guideRefreshRevision)return;
      const study=material?await material.analysis.study(material.document):null;
      if(this.disposed||revision!==this.guideRefreshRevision||pdf!==this.pdfAiActive||this.options.workContext?.isCurrentSource?.()===false)return;
      const ready=study?.chapters.filter(c=>c.ready&&c.questions.length).length??0;this.guideReady=ready>0;
      this.readyGuide=ready&&study&&material&&this.visible()&&!this.element.ownerDocument.hidden&&'analysisVersion' in material.document?
        {document:material.document,analysis:material.analysis,study}:undefined;
      this.notesGuide?.update(study,pdf?undefined:this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text);
      this.refreshReviewEntry?.();
      const button=this.element.querySelector('[data-reader-study-guide-open]');if(button)button.textContent='章节导读 / 题卡'+(ready?' · '+ready+' 节已备':'');
    }catch{if(!this.disposed&&revision===this.guideRefreshRevision){this.invalidateGuide('导读暂未就绪，可准备或刷新。你的笔记仍可正常编辑。');}/* Opening the guide reports source/record validation errors in place. */}
  }
  private closeGuide(){++this.guideRevision;this.guidePanel?.dispose();this.guidePanel=undefined;if(!this.bookPanel)this.element.querySelector('[data-reader-analysis-body]')?.replaceChildren();this.element.classList.remove('reader-guide-open');this.element.querySelector('[data-reader-study-guide-open]')?.setAttribute('aria-expanded','false');}
  private async openGuide(review=false,chapterId?:string){
    const workspace=this.workspace,work=this.options.workContext;if(!workspace||!work||this.disposed||this.guidePanel)return;
    if(this.pendingScroll.has('source'))this.readScroll('source');
    if(this.ui?.rightTab==='materials')this.openTool('ai');
    if(this.options.store.layout.rightCollapsed)await this.options.store.updateLayout({rightCollapsed:false});
    if(this.compact)this.compactToolsOpen=true;this.applyLayout();
    this.bookPanel?.dispose();this.bookPanel=undefined;this.query('[data-reader-analyze-book]').setAttribute('aria-expanded','false');
    const revision=++this.guideRevision,pdf=this.pdfAiActive,current=()=>!this.disposed&&revision===this.guideRevision&&this.workspace===workspace&&this.pdfAiActive===pdf&&(work.isCurrentSource?.()??true);
    const host=this.query('[data-reader-analysis-body]');host.textContent='正在核对本篇导读与题卡…';
    try{
      const prepared=this.readyGuide;
      const live=prepared&&this.documentActive&&!pdf&&prepared.analysis===this.options.articleWhole?.analysis&&
        prepared.document.workId===work.workId&&prepared.document.sourceDocumentId===workspace.sourceDocumentId?prepared:undefined;
      if(!live&&this.documentActive)await this.flushSource();
      if(!current())return;
      const material=live??await this.guideMaterial();if(!current())return;
      if(!material)throw Error(pdf?'请先准备整份 PDF，取得正文后即可准备导读与题卡。':'请先连接阅读服务并选择阅读模型。');
      host.replaceChildren();this.element.classList.add('reader-guide-open');this.query('[data-reader-study-guide-open]').setAttribute('aria-expanded','true');
      this.guidePanel=new ReaderStudyGuidePanel({host,document:material.document,analysis:material.analysis,review,chapterId,
        page:pdf?this.ui?.pdfPosition?.page:undefined,chapterTitle:pdf?undefined:this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text,
        initial:live?.study,beforeRecheck:()=>this.flushSource(),
        verified:study=>{
          if(!current()||!live||this.readyGuide!==live)return;
          if(!study.chapters.some(c=>c.ready&&c.questions.length)){
            this.invalidateGuide('本篇暂无已备题卡，请刷新导读。');return;
          }
          if(study.jobId!==live.study.jobId||study.readyBatches!==live.study.readyBatches)
            this.notesGuide?.update(study,this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text);
          live.study=study;
        },
        invalidated:()=>{
          if(current()&&live===this.readyGuide)this.invalidateGuide('资料或题卡暂时无法核实，请刷新导读。');
        },
        existing:this.openExistingReview?()=>{this.closeGuide();this.openExistingReview?.();}:undefined,
        writeNote:chapterId=>{void this.openGuideNote(chapterId);},
        close:()=>{this.closeGuide();this.query('[data-reader-study-guide-open]').focus();this.map?.resize();},
        combined:this.openCombinedReview?()=>{this.closeGuide();this.openCombinedReview?.();}:undefined,
        openModel:b=>this.options.openGenerationSettings?.('review',b)});
    }catch(e){if(current()){host.textContent=reason(e);host.setAttribute('role','status');}}
  }
  private async checkedStudyCard(service:ReviewPort,workspace:ReaderWorkspace,workId:string,run:ReviewRun,index:number,current:()=>boolean) {
    if (!current()) throw Error('题卡已关闭或阅读资料已切换。');
    const saved=await service.read(workId,workspace.sourceDocumentId);
    if (!current() || !saved || saved.state!=='ready' || saved.workId!==workId || saved.sourceId!==workspace.sourceDocumentId ||
        saved.workspaceId!==workspace.workspaceId || saved.operationId!==run.operationId || saved.sourceDigest!==run.sourceDigest ||
        saved.notesDigest!==run.notesDigest || saved.notesDocumentId!==run.notesDocumentId ||
        (saved.notesDocumentId!==undefined && saved.notesDocumentId!==readerNoteId(workspace)) ||
        !Number.isInteger(index) || index<0 || !saved.cards[index] ||
        JSON.stringify(saved.cards[index])!==JSON.stringify(run.cards[index])) {
      throw Error('题卡、资料或阅读笔记已变化，请重新打开当前题卡。');
    }
    return saved.cards[index];
  }
  private reviewNoteWriter(workspace:ReaderWorkspace,workId:string,service:()=>ReviewPort,active:()=>boolean) {
    const library=this.options.library;
    const save=library.saveReviewResponse;
    if (!save || this.note?.unavailable) return undefined;
    const current=()=>active() && this.workspace===workspace && readerNoteId(workspace)===this.note?.documentId &&
      !this.note.unavailable && !this.composingNote && this.slots.notes.ready;
    const check=()=>{if (!current()) throw Error('当前阅读笔记已变化，请回到原文并重新打开复习。');};
    return {
      selected:()=>this.ui?.notesChapterId??null,
      list:async()=>{
        check();
        await this.slots.notes.editor?.flushPendingTransactions?.();
        const chapters=await library.notesOutline(workspace);
        check();
        if (!chapters.length && workspace.linkedNotesDocumentId) {
          return [{id:workspace.linkedNotesDocumentId,text:'笔记正文（末尾）',sourceHeadingId:null}];
        }
        return chapters;
      },
      save:async(run:ReviewRun,index:number,headingId:string,text:string,isCurrent:()=>boolean)=>{
        const stillHere=()=>current()&&isCurrent();
        const verify=async()=>{
          await this.checkedStudyCard(service(),workspace,workId,run,index,stillHere);
        };
        await verify();
        await this.slots.notes.editor?.flushPendingTransactions?.();
        await save.call(library,workspace,headingId,{workId,operationId:run.operationId,cardIndex:index,content:text},stillHere,verify);
        if (stillHere()) this.slots.notes.editor?.reload(false);
      },
    };
  }
  private async flushSource(){
    const slot=this.slots.source;
    if(!this.documentActive)throw Error('此工具需要切换到思源原文。');
    if(!slot.ready||!slot.editor)throw Error('原文编辑器尚未就绪，请稍后重试');
    await slot.editor.flushPendingTransactions?.();
  }
  private async flushReviewEditors(includesNotes:boolean){
    const sourceSave=()=>this.pdfAiActive?(this.options.workContext?.verifyPdfScope?.()??Promise.resolve()):this.flushSource();
    if(!includesNotes)return sourceSave();
    const notes=this.slots.notes;
    if(!notes.ready||!notes.editor)throw Error('笔记编辑器尚未就绪，请稍后重试。');
    await waitForReaderSaves([sourceSave(),notes.editor.flushPendingTransactions?.()]);
  }
  setReturnAction(returnAction?:ReaderReturnAction):void{
    const context=this.options.workContext;
    if(this.disposed||!context)return;
    this.workButtons.forEach(button=>button.remove());
    this.workButtons=readerWorkActionButtons(this.element,context,{
      returnAction,isCurrent:()=>!this.disposed&&(context.isCurrentSource?.()??true),
      beforeOpen:()=>waitForReaderSaves([this.prepareNavigation(),context.flushWorkState?.()]),onError:error=>this.status(reason(error),true),
    });
    const picker=this.query('[data-reader-picker]');
    const back=this.workButtons.find(button=>button.hasAttribute('data-reader-return'))
      ??this.workButtons.find(button=>button.hasAttribute('data-reader-open-work-detail'))??picker;
    picker.classList.remove('reader-back');
    back.classList.add('reader-back');
    this.query('.reader-toolbar').prepend(back);
    const menu=this.query('.reader-toolbar-menu');
    menu.prepend(...[...this.workButtons,picker].filter(button=>button!==back));
  }
  private async setViewMode(mode:ReaderViewMode){
    if(this.disposed||mode===this.options.store.view.mode)return;
    if(this.composingNote){this.status('请先完成当前中文输入，再切换布局。',true);return;}
    try{await this.prepareNavigation();if(this.disposed)return;
      if(mode==='source-map')this.persist({mapMode:'ai'});
      await this.options.store.updateView({mode});this.applyLayout();this.map?.refresh();
    }catch(e){this.status(reason(e),true);}
  }
  private bind(){
    this.element.querySelectorAll<HTMLButtonElement>('[data-reader-view]').forEach(b=>b.onclick=()=>void this.setViewMode(b.dataset.readerView as ReaderViewMode));
    if(this.options.workContext&&(this.options.workMaps||this.options.ai||this.options.openModelChat))this.watchSourceSelection();
    this.query('[data-reader-picker]').onclick=this.options.openPicker;
    this.query('[data-reader-select-source]').onclick=()=>this.selectOriginal();
    this.query('[data-reader-switch-workspace]').onclick=()=>this.selectWorkspace();
    this.query('[data-reader-verify]').onclick=()=>void this.verify();
    this.query('[data-reader-note-picker]').onclick=()=>this.chooseNote();
    this.query('[data-reader-template]').onclick=()=>void this.openTemplate();
    this.query('[data-reader-source-navigation-refresh]').onclick=()=>void this.refreshNavigation('source');
    this.query('[data-reader-notes-navigation-refresh]').onclick=()=>void this.refreshNavigation('notes');
    this.query<HTMLSelectElement>('[data-reader-source-outline]').onchange=e=>{const id=(e.target as HTMLSelectElement).value;if(id)void this.selectChapter('source',id).catch(error=>this.status(reason(error),true));};
    this.query('[data-reader-notes-outline-toggle]').onclick=()=>{const opening=this.options.store.layout.notesOutlineCollapsed;this.layout({notesOutlineCollapsed:!opening});if(opening)void this.refreshNavigation('notes');};
    this.query('[data-reader-collapse]').onclick=()=>{
      if(this.compact)this.closeCompactTools();
      else this.layout({rightCollapsed:!this.options.store.layout.rightCollapsed});
    };
    this.query('[data-reader-map-expand]').onclick=()=>{
      if(!this.compact)this.layout({mapExpanded:!this.options.store.layout.mapExpanded});
    };
    this.query('[data-reader-map-fit]').onclick=()=>this.map?.fit();
    this.element.querySelectorAll<HTMLElement>('[data-reader-map-zoom]').forEach(button=>button.onclick=()=>this.map?.zoom(Number(button.dataset.readerMapZoom) as 1|-1));
    const tabs=Array.from(this.element.querySelectorAll<HTMLButtonElement>('[data-reader-tab]'));
    for(const [index,button] of tabs.entries()){
      button.onclick=()=>this.openTool(button.dataset.readerTab as ReaderRightTab);
      button.onkeydown=event=>{
        const rail=this.compact&&!this.compactToolsOpen;
        const keys:Record<string,number>={Home:0,End:tabs.length-1,ArrowLeft:(index+tabs.length-1)%tabs.length,ArrowRight:(index+1)%tabs.length};
        if(rail){keys.ArrowDown=keys.ArrowRight;keys.ArrowUp=keys.ArrowLeft;}
        const next=keys[event.key];if(next===undefined)return;
        event.preventDefault();if(!rail)tabs[next].click();tabs[next].focus();
      };
    }
    const more=this.query<HTMLDetailsElement>('.reader-toolbar-more'),summary=more.querySelector('summary')!;
    const closeMenu=()=>{more.open=false;summary.focus({preventScroll:true});};
    this.query('.reader-toolbar-menu').addEventListener('click',event=>{
      if(more.open&&(event.target as Element).closest('button'))closeMenu();
    },true);
    const dismissMenu=(event:Event)=>{if(more.open&&!more.contains(event.target as Node))more.open=false;};
    const doc=this.element.ownerDocument;
    doc.addEventListener('pointerdown',dismissMenu,true);
    this.cleanup.push(()=>doc.removeEventListener('pointerdown',dismissMenu,true));
    const key=(event:KeyboardEvent)=>{
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||this.noteChanging)return;
      if(this.dialog)this.closeDialog();
      else if(more.open)closeMenu();
      else if(this.compact&&this.compactToolsOpen&&this.query('[data-reader-right]').contains(event.target as Node))this.closeCompactTools();
      else if(!this.options.store.layout.notesOutlineCollapsed)this.layout({notesOutlineCollapsed:true});
    };
    const outside=(event:Event)=>{if(!this.element.querySelector('.reader-notes-toc')?.contains(event.target as Node)&&!this.options.store.layout.notesOutlineCollapsed)this.layout({notesOutlineCollapsed:true});};
    this.element.addEventListener('keydown',key);this.element.addEventListener('pointerdown',outside);this.cleanup.push(()=>this.element.removeEventListener('keydown',key),()=>this.element.removeEventListener('pointerdown',outside));
    this.element.querySelectorAll<HTMLElement>('[data-reader-divider]').forEach(divider=>this.bindDivider(divider));
  }
  private openTool(tab:ReaderRightTab){
    if(this.disposed||!this.ui)return;this.closeGuide();
    if(this.sourceMapView&&tab!=='maps'){void this.setViewMode('three-column').then(()=>{if(!this.sourceMapView)this.openTool(tab);});return;}
    const recheck=tab==='maps'&&this.ui.rightTab!==tab?this.map:undefined;
    if(this.compact)this.compactToolsOpen=true;
    if(tab!==this.ui.rightTab)this.persist({rightTab:tab});
    this.applyLayout();recheck?.refresh();
    if(tab==='materials')void this.pdf?.refreshMaterials();
  }
  async showQuestionPanel():Promise<void>{
    if(this.disposed||!this.ui)return;
    this.openTool('ai');
    if(!this.compact&&this.options.store.layout.rightCollapsed){
      try{await this.options.store.updateLayout({rightCollapsed:false});}
      catch(error){this.storageError(error);}
    }
  }
  private closeCompactTools(){
    this.compactToolsOpen=false;
    this.applyLayout();
    this.query(`[data-reader-tab="${this.ui!.rightTab}"]`).focus({preventScroll:true});
  }
  private bindDivider(divider:HTMLElement){
    const right=divider.dataset.readerDivider==='right';
    const disabled=()=>!this.sourceMapView&&right&&(this.compact||this.options.store.layout.rightCollapsed||(this.ui?.rightTab==='maps'&&this.options.store.layout.mapExpanded));
    divider.onkeydown=event=>{if(disabled()||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const sign=event.key==='ArrowRight'?1:-1;if(right&&this.sourceMapView){void this.options.store.updateView({sourceMapRatio:Math.max(30,Math.min(65,this.options.store.view.sourceMapRatio+sign))}).catch(e=>this.storageError(e));return;}if(right)this.layout({rightWidth:Math.max(300,Math.min(4000,this.options.store.layout.rightWidth-sign*20))});else this.layout({leftRatio:Math.max(38,Math.min(62,this.options.store.layout.leftRatio+sign))});};
    const win=this.element.ownerDocument.defaultView;let cancel:(()=>void)|undefined;
    divider.onpointerdown=event=>{if(event.button!==0||disabled())return;event.preventDefault();cancel?.();
      if(right&&this.sourceMapView){
        const start=event.clientX,ratio=this.options.store.view.sourceMapRatio;
        const move=(e:PointerEvent)=>{void this.options.store.updateView({sourceMapRatio:Math.max(30,Math.min(65,ratio+(e.clientX-start)/Math.max(1,this.measuredWidth)*100))}).catch(e=>this.storageError(e));};
        const done=()=>{win?.removeEventListener('pointermove',move);win?.removeEventListener('pointerup',done);win?.removeEventListener('pointercancel',done);cancel=undefined;};cancel=done;
        win?.addEventListener('pointermove',move);win?.addEventListener('pointerup',done);win?.addEventListener('pointercancel',done);return;
      }
const start=event.clientX,layout=this.options.store.layout;const geometry=readerGeometry(layout,this.ui!.rightTab,this.measuredWidth,this.compactToolsOpen);const initial=right?geometry.rightWidth:layout.leftRatio;let preview:Partial<ReaderLayout>|undefined;
      const move=(e:PointerEvent)=>{preview=right?{rightWidth:Math.max(300,Math.min(4000,initial-(e.clientX-start)))}:{leftRatio:Math.max(38,Math.min(62,initial+(e.clientX-start)/(geometry.sourceWidth+geometry.notesWidth)*100))};this.applyLayout({...layout,...preview});};
      const cleanup=()=>{win?.removeEventListener('pointermove',move);win?.removeEventListener('pointerup',up);win?.removeEventListener('pointercancel',abort);cancel=undefined;};
      const up=()=>{cleanup();if(preview)this.layout(preview);};const abort=()=>{cleanup();this.applyLayout();};cancel=abort;
      win?.addEventListener('pointermove',move);win?.addEventListener('pointerup',up);win?.addEventListener('pointercancel',abort);
    };this.cleanup.push(()=>cancel?.());
  }
  /** Optional navigation reads never grant identity or creation authority. */
  private async refreshNavigation(side:NavigationSide,flush=true):Promise<boolean>{
    if(this.disposed||!this.workspace||(side==='source'&&!this.documentActive)||(side==='notes'&&this.note?.unavailable))return false;
    if(side==='notes')this.templateOpening=false;
    const state=this.navigation[side],generation=++state.generation;++this.chapterGeneration[side];state.status='loading';state.error='';this.renderOutlines();
    const current=()=>!this.disposed&&generation===state.generation;
    try {
      if(flush)await this.slots[side].editor?.flushPendingTransactions?.();if(!current())return false;
      const headings=side==='source'?await this.options.library.sourceOutline(this.workspace.sourceDocumentId):await this.options.library.notesOutline(this.workspace);
      if(!current())return false;this.acceptNavigation(side,headings);return true;
    }catch(error){if(current()){state.status='error';state.error=reason(error);this.renderOutlines();}return false;}
  }
  private acceptNavigation(side:NavigationSide,headings:ReaderHeading[]|ReaderNotesHeading[]){
    if(this.disposed||!this.ui)return;
    const state=this.navigation[side];state.status='ready';state.error='';
    if(side==='source')this.sourceHeadings=headings as ReaderHeading[];else this.notesHeadings=headings as ReaderNotesHeading[];
    const key=side==='source'?'sourceChapterId':'notesChapterId',selected=this.ui[key];
    // Only a successful complete read proves that a saved chapter no longer exists.
    if(selected&&!headings.some(h=>h.id===selected))this.persist({[key]:null});this.renderOutlines();
  }
  private renderOutlines(){
    if(!this.ui)return;const doc=this.element.ownerDocument,sourceState=this.navigation.source,notesState=this.navigation.notes;
    if(this.documentActive)this.notesGuide?.follow(sourceState.status==='ready'?this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text:undefined);
    const select=this.query<HTMLSelectElement>('[data-reader-source-outline]');select.replaceChildren();const empty=doc.createElement('option');empty.value='';
    empty.textContent=sourceState.status==='loading'?'正在读取章节…':sourceState.status==='error'?'目录暂不可用':this.sourceHeadings.length?'跳转本篇章节…':'全文 · 暂无标题章节';select.append(empty);
    for(const heading of this.sourceHeadings){const option=doc.createElement('option');option.value=heading.id;option.textContent='　'.repeat(Math.min(heading.level-1,5))+heading.text;select.append(option);}
    select.value=this.ui.sourceChapterId??'';select.disabled=sourceState.status!=='ready';
    const list=this.query('[data-reader-notes-heading-list]');list.replaceChildren();
    for(const heading of this.notesHeadings){const button=doc.createElement('button');button.className='reader-button';button.dataset.readerNotesHeading=heading.id;button.textContent=heading.text;button.setAttribute('aria-current',String(heading.id===this.ui.notesChapterId));button.disabled=notesState.status!=='ready';button.onclick=()=>void this.selectChapter('notes',heading.id);list.append(button);}
    if(!this.notesHeadings.length&&notesState.status==='ready')list.textContent='暂无笔记章节，可在笔记中添加标题后刷新。';
    for(const side of ['source','notes'] as const){const state=this.navigation[side],notice=this.query(`[data-reader-${side}-navigation-status]`),button=this.query<HTMLButtonElement>(`[data-reader-${side}-navigation-refresh]`);
      notice.hidden=state.status!=='error';notice.textContent=state.status==='error'?'目录暂不可用：'+state.error+'。原文和笔记仍可阅读，请重试目录。':'';button.disabled=false;button.setAttribute('aria-busy',String(state.status==='loading'));
    }
    this.query<HTMLButtonElement>('[data-reader-template]').disabled=this.templateOpening||!!this.note?.unavailable||notesState.status!=='ready';this.renderToc();this.pdf?.refreshCitation();
    this.map?.sourceScopeChanged();
  }
  private renderToc(){if(!this.ui)return;const heading=this.notesHeadings.find(h=>h.id===this.ui!.notesChapterId),state=this.navigation.notes;this.query('[data-reader-notes-outline-toggle]').textContent=state.status==='loading'?'目录 · 正在读取…':state.status==='error'?'目录 · 暂不可用（点击重试）':`目录 · ${heading?.text??'未选择章节'} · ${this.notesHeadings.length} 节`;}
  private async selectChapter(side:NavigationSide,id:string){
    const reading=this.refreshNavigation(side),generation=this.chapterGeneration[side];
    if(!await reading||this.disposed||generation!==this.chapterGeneration[side])return;
    const headings=side==='source'?this.sourceHeadings:this.notesHeadings;
    if(!headings.some(h=>h.id===id)){this.status('该章节已不存在或不再属于当前文档，未跳到同名章节。',true);return;}
    this.persist(side==='source'?{sourceChapterId:id}:{notesChapterId:id});this.renderOutlines();if(side==='source')this.focusReading(this.sourceHeadings.find(h=>h.id===id)?.text);if(side==='notes')this.layout({notesOutlineCollapsed:true});
    const slot=this.slots[side],node=slot.scroller?.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
    if(node&&slot.scroller){slot.scroller.scrollTop+=node.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;this.capture(side);return;}
    try{await slot.editor?.flushPendingTransactions?.();if(this.disposed||generation!==this.chapterGeneration[side])return;this.mountEditor(side,id);}catch(error){this.status(reason(error),true);}
  }
  private mountEditor(side:'source'|'notes',blockId?:string){if(this.disposed||!this.workspace||!this.ui)return;const slot=this.slots[side],generation={};slot.generation=generation;slot.removeScroll?.();if(slot.editor)this.destroyEditor(slot.editor);slot.editor=undefined;slot.ready=false;slot.scroller=undefined;
    const host=this.query(`[data-reader-${side}-editor]`);host.replaceChildren();const rootId=side==='source'?this.workspace.sourceDocumentId:readerNoteId(this.workspace);
    const editor=this.options.createProtyle(host,{blockId:blockId??rootId,rootId,action:blockId?['cb-get-context']:['cb-get-all'],render:{title:false,breadcrumb:false,gutter:true,scroll:true},after:loaded=>{
      const native=loaded as ReaderEditor;if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}
      queueMicrotask(()=>{if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}slot.ready=true;slot.scroller=native.protyle.contentElement??host.querySelector<HTMLElement>('.protyle-content')??undefined;
        if(slot.scroller){if(!blockId)this.restore(side);
          const onScroll=()=>{
            if(this.disposed)return;
            this.pendingScroll.add(side);this.scheduleScroll();
          };
          slot.scroller.addEventListener('scroll',onScroll,{passive:true});
          slot.removeScroll=()=>{this.pendingScroll.delete(side);slot.scroller?.removeEventListener('scroll',onScroll);};}
        if(this.slots.source.ready&&(this.slots.notes.ready||this.note?.unavailable))this.finishEditors();
        if(side==='notes')this.pdf?.refreshCitation();
        this.resize();
      });
    }});
    if(this.disposed||slot.generation!==generation){this.destroyEditor(editor);return;}slot.editor=editor;this.options.custom.editors.push(editor);
  }
  private destroyEditor(editor:ReaderEditor){if(this.destroyed.has(editor))return;this.destroyed.add(editor);this.options.custom.editors=this.options.custom.editors.filter(item=>item!==editor);try{editor.destroy();}catch(error){this.options.onError(error);}}
  private restore(side:'source'|'notes'){const scroller=this.slots[side].scroller,anchor=this.ui?.[side==='source'?'sourcePosition':'notesPosition'];if(!scroller||!anchor)return;const block=anchor.blockId?scroller.querySelector<HTMLElement>(`[data-node-id="${anchor.blockId}"]`):null;scroller.scrollTop=block?scroller.scrollTop+block.getBoundingClientRect().top-scroller.getBoundingClientRect().top-anchor.offset:anchor.scrollTop;}
  private capture(side:'source'|'notes'){if(side==='notes'&&this.sourceMapView)return;const slot=this.slots[side];if(!this.ui||!slot.ready||!slot.scroller||(side==='source'&&!this.documentActive))return;const scroller=slot.scroller,top=scroller.getBoundingClientRect().top;const node=Array.from(scroller.querySelectorAll<HTMLElement>('[data-node-id]')).find(block=>block.getBoundingClientRect().bottom>top);const anchor:ReaderScrollAnchor={blockId:node?.dataset.nodeId??null,offset:node?node.getBoundingClientRect().top-top:0,scrollTop:Math.max(0,scroller.scrollTop)};this.ui[side==='source'?'sourcePosition':'notesPosition']=anchor;}
  /** Keep the scroll event cheap. Only read geometry at rest, on navigation
   * or immediately before an action that depends on the current chapter. */
  private readScroll(side:NavigationSide){
    const moved=this.pendingScroll.delete(side);
    const previous=this.ui?.sourcePosition.scrollTop;
    this.capture(side);
    if(!moved||side!=='source'||!this.documentActive||!this.ui||this.navigation.source.status!=='ready'||
      this.ui.sourcePosition.scrollTop===previous||!this.sourceHeadings.length)return;
    const scroller=this.slots.source.scroller;
    if(!scroller||!scroller.clientHeight)return;
    const top=scroller.getBoundingClientRect().top;
    const line=top+Math.min(48,scroller.clientHeight*.12);
    const headings=new Map(this.sourceHeadings.map(h=>[h.id,h]));
    let chapter:ReaderHeading|undefined;
    for(const el of scroller.querySelectorAll<HTMLElement>('[data-type="NodeHeading"][data-node-id]')){
      const heading=headings.get(el.dataset.nodeId!);
      if(!heading)continue;
      const rect=el.getBoundingClientRect();
      if(!rect.height)continue;
      if(rect.top>line)break;
      chapter=heading;
    }
    // With partial Protyle loads the preceding heading can be outside the DOM.
    // Do not borrow another document's heading or infer one by its title.
    if(!chapter||chapter.id===this.ui.sourceChapterId)return;
    this.ui.sourceChapterId=chapter.id;
    this.query<HTMLSelectElement>('[data-reader-source-outline]').value=chapter.id;
    this.notesGuide?.follow(chapter.text);
    this.focusReading(chapter.text);
    this.map?.sourceScopeChanged();
  }
  private focusReading(title?:string){
    const work=this.options.workContext,sourceId=this.workspace?.sourceDocumentId;
    if(title&&work&&sourceId&&this.documentActive&&!this.pdfAiActive){
      this.options.articleWhole?.analysis.prioritizeSource?.(work.workId,sourceId,title);
    }
  }
  private scrollState(){
    return {sourceChapterId:this.ui!.sourceChapterId,sourcePosition:this.ui!.sourcePosition,notesPosition:this.ui!.notesPosition};
  }
  private scheduleScroll(){
    clearTimeout(this.scrollTimer);
    this.scrollTimer=setTimeout(()=>{
      this.scrollTimer=undefined;
      if(!this.ui||this.disposed)return;
      for(const side of this.pendingScroll)this.readScroll(side);
      this.persist(this.scrollState());
    },180);
  }
  private persist(patch:Partial<ReaderWorkspaceUi>){if(!this.ui||!this.workspace)return;this.ui={...this.ui,...patch};this.options.workContext?.onUiChange(patch);void this.options.store.updateWorkspace(this.workspace.workspaceId,patch).catch(error=>this.storageError(error));}
  private layout(patch:Parameters<ReaderUiStore['updateLayout']>[0]){void this.options.store.updateLayout(patch).catch(error=>this.storageError(error));}
  private storageError(error:unknown){if(this.disposed)this.options.onError(error);else{const status=this.query('[data-reader-storage-status]');status.hidden=false;status.dataset.error='true';status.textContent='阅读位置或布局未保存：'+reason(error);}}
  status(message:string,error=false,quiet=false){
    if(this.disposed)return;
    const status=this.element.querySelector<HTMLElement>('[data-reader-status]');if(!status)return;
    status.dataset.quiet=String(quiet&&!error);status.textContent=message;
    status.dataset.error=String(error);status.setAttribute('role',error?'alert':'status');
  }
  private applyLayout(preview?:ReaderLayout){
    if(this.disposed||!this.ui)return;
    this.measuredWidth=this.element.clientWidth||this.measuredWidth;
    const layout=preview??this.options.store.layout;
    const dual=this.sourceMapView,tab=this.activeTool;
    const geometry=dual?sourceMapGeometry(this.measuredWidth,this.options.store.view.sourceMapRatio):readerGeometry(layout,tab,this.measuredWidth,this.compactToolsOpen);
    const {compact,toolsOpen,dividerWidth}=geometry;
    this.compact=compact;if(!compact)this.compactToolsOpen=false;
    const rail=compact&&!toolsOpen;
    const columns=this.query('[data-reader-columns]');
    columns.style.gridTemplateColumns=dual?`${geometry.sourceWidth}px ${dividerWidth}px ${geometry.rightWidth}px`:`${geometry.sourceWidth}px ${dividerWidth}px ${geometry.notesWidth}px ${dividerWidth}px ${geometry.rightWidth}px`;
    this.element.dataset.readerView=dual?'source-map':'three-column';
    this.query('.reader-notes').hidden=dual;this.query('[data-reader-divider="reading"]').hidden=dual;
    this.element.querySelectorAll('[data-reader-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.getAttribute('data-reader-view')===this.options.store.view.mode)));
    this.element.dataset.readerLayout=compact?'compact':'wide';
    const right=this.query('[data-reader-right]'),collapse=this.query('[data-reader-collapse]');
    right.dataset.collapsed=String(!toolsOpen);
    right.dataset.readerToolState=rail?'rail':toolsOpen?'open':'folded';
    this.query('.reader-tabs').setAttribute('role',rail?'group':'tablist');
    collapse.hidden=rail||dual;collapse.textContent=toolsOpen?'›':'‹';
    collapse.title=toolsOpen?'收起右栏':'展开右栏';
    collapse.setAttribute('aria-label',collapse.title);collapse.setAttribute('aria-expanded',String(toolsOpen));
    this.query('[data-reader-notes-outline-list]').hidden=layout.notesOutlineCollapsed;
    this.query('[data-reader-notes-outline-toggle]').setAttribute('aria-expanded',String(!layout.notesOutlineCollapsed));
    const expand=this.query('[data-reader-map-expand]');
    expand.hidden=compact||dual;expand.textContent=layout.mapExpanded?'还原':'扩大';expand.setAttribute('aria-expanded',String(layout.mapExpanded));
    const analysisTools=this.element.querySelector<HTMLElement>('[data-reader-analysis-tools]');
    if(analysisTools)analysisTools.hidden=!toolsOpen||this.activeTool==='materials'||(!this.documentActive&&!this.pdfAiActive);
    const materialTools=this.query('[data-reader-pdf-tools]');
    materialTools.hidden=true;
    if(this.pdfRangeElement)this.pdfRangeElement.hidden=!this.pdfAiActive||!toolsOpen||this.activeTool==='materials';
    if(this.pdfQuestions)this.pdfQuestions.hidden=this.pdf?.mode!=='pdf'||this.activeTool!=='ai';
    materialTools.id=this.tabIdPrefix+'-pdf-tools';
    this.element.querySelectorAll<HTMLButtonElement>('[data-reader-tab]').forEach(button=>{
      const tab=button.dataset.readerTab,active=tab===this.activeTool,panel=this.query(`[data-reader-panel="${tab}"]`);
      if(rail){button.removeAttribute('role');button.removeAttribute('aria-selected');button.setAttribute('aria-expanded','false');}
      else{button.setAttribute('role','tab');button.setAttribute('aria-selected',String(active));button.removeAttribute('aria-expanded');}
      button.hidden=dual?tab!=='maps':!compact&&!toolsOpen;button.tabIndex=rail||active?0:-1;button.id=`${this.tabIdPrefix}-${tab}-tab`;
      const articleOnly=tab!=='materials'&&!this.documentActive&&!this.pdfAiActive;
      panel.id=`${this.tabIdPrefix}-${tab}-panel`;panel.hidden=!toolsOpen||!active||articleOnly;
      button.setAttribute('aria-controls',articleOnly?materialTools.id:panel.id);panel.setAttribute('aria-labelledby',button.id);
      if(articleOnly&&active&&toolsOpen){
        materialTools.hidden=false;materialTools.setAttribute('aria-labelledby',button.id);
        this.query('[data-reader-pdf-tool-title]').textContent=tab==='maps'?'PDF 导图':'PDF 阅读问答';
        const loading=this.pdf?.mode==='loading';
        this.query('[data-reader-pdf-tool-description]').textContent=loading?'正在核对本篇资料…':
          this.pdfQuestions&&!this.pdfQuestions.hidden?'模型对话沿用当前会话，只发送你输入的问题。PDF 原页可在左栏阅读。':
            '当前工具只读取思源文档。PDF 原页可在左栏阅读，阅读笔记可在中栏编辑。';
        this.query('[data-reader-tool-document]').hidden=loading||!!this.pdf?.primaryOnly;
      }
    });
    this.query('[data-reader-divider="reading"]').setAttribute('aria-valuenow',String(layout.leftRatio));
    const rightDivider=this.query('[data-reader-divider="right"]'),disabled=!dual&&(compact||!toolsOpen||(tab==='maps'&&layout.mapExpanded));
    rightDivider.setAttribute('aria-label',dual?'调整原文与导图比例':'调整右栏宽度');
    rightDivider.setAttribute('aria-valuenow',String(Math.round(dual?this.options.store.view.sourceMapRatio:geometry.rightWidth)));
    rightDivider.setAttribute('aria-disabled',String(disabled));rightDivider.tabIndex=disabled?-1:0;
    rightDivider.style.cursor=disabled?'default':'col-resize';this.resize();
  }
  private visible(){return isReaderViewVisible(this.element);}
  private observe(){
    const doc=this.element.ownerDocument,win=doc.defaultView;
    const refreshNotes=()=>{if(this.visible())void this.refreshNoteSelection();};
    const notesChanged=(event:Event)=>{
      if(event.target!==this.element&&(event as CustomEvent).detail===this.workspace?.sourceDocumentId)void this.refreshNoteSelection();
    };
    const editor=this.query('[data-reader-notes-editor]');
    const start=()=>{this.composingNote=true;this.pdf?.refreshCitation();};
    const end=()=>{this.composingNote=false;this.pdf?.refreshCitation();if(this.noteRefreshDeferred){this.noteRefreshDeferred=false;void this.refreshNoteSelection();}};
    editor.addEventListener('compositionstart',start);editor.addEventListener('compositionend',end);
    doc.addEventListener(this.noteChangedEvent,notesChanged);win?.addEventListener('focus',refreshNotes);
    this.cleanup.push(()=>{doc.removeEventListener(this.noteChangedEvent,notesChanged);win?.removeEventListener('focus',refreshNotes);editor.removeEventListener('compositionstart',start);editor.removeEventListener('compositionend',end);});
    const visibilityChanged=()=>this.resize();
    doc.addEventListener('visibilitychange',visibilityChanged);
    this.cleanup.push(()=>doc.removeEventListener('visibilitychange',visibilityChanged));
    if(win?.MutationObserver){
      this.visibility=new win.MutationObserver(visibilityChanged);
      for(let node:HTMLElement|null=this.element;node;node=node.parentElement)this.visibility.observe(node,{attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
    }
    if(win?.ResizeObserver){
      const pages=this.query('[data-reader-pdf-pages]');
      this.resizeObserver=new win.ResizeObserver(entries=>{
        if(entries?.length&&entries.every(entry=>entry.target===pages))this.pdf?.layoutChanged();
        else this.applyLayout();
      });
      this.resizeObserver.observe(this.element);this.resizeObserver.observe(pages);
    }
  }
  resize(){
    if(this.disposed||!this.ui)return;
    this.aiPanel?.visibilityChanged();
    this.pdfChat?.visibilityChanged?.();
    if(!this.visible()||this.element.ownerDocument.visibilityState==='hidden'){
      this.wasVisible=false;
      this.readyGuide=undefined;
      this.reviewPanel?.dispose();
      this.reviewPanel=undefined;
      return;
    }
    if(!this.wasVisible){this.wasVisible=true;if(this.guideReady&&!this.readyGuide&&this.documentActive)void this.refreshGuideIndicator();void this.refreshNoteSelection();void this.focusPanel?.refresh(true);}
    this.pdf?.layoutChanged();this.pdfRange?.activate();
    if(this.element.clientWidth>0&&this.element.clientHeight>0){
      if(this.documentActive&&this.slots.source.ready)this.slots.source.editor?.resize();
      if(!this.sourceMapView&&this.slots.notes.ready)this.slots.notes.editor?.resize();
    }
    if(this.activeTool==='maps'&&!this.query('[data-reader-panel="maps"]').hidden){
      void this.ensureMap();
      this.map?.resize();
    }
  }
  private ensureAi(){
    const workspace=this.workspace,work=this.options.workContext;
    const {ai,openModelChat,articleContext}=this.options;
    if(this.aiPanel || (!this.documentActive&&!this.pdfAiActive) || (!ai&&!openModelChat) || !workspace || !work || this.disposed)return;
    const pdfMode=this.pdfAiActive;
    const current=()=>(pdfMode?this.pdfAiActive:this.documentActive) && !this.disposed && this.visible() && !this.element.ownerDocument.hidden && this.element.style.visibility!=='hidden' && (work.isCurrentSource?.()??true);
    const visible=()=>this.ui?.rightTab==='ai' && !this.query('[data-reader-panel="ai"]').hidden &&
      !this.disposed && this.visible() && this.element.style.visibility!=='hidden';
    this.aiPanel=new ReaderQuestionPanel({
      element:this.query('[data-reader-panel="ai"]'),mode:work.chatMode??'hermes',current,visible,
      onMode:mode=>{work.chatMode=mode;work.onChatMode?.(mode);},onError:error=>this.status(reason(error),true),
      hermes:ai?(element,active)=>new ReaderAiPanel({
        element,workId:work.workId,service:ai,openConnectionSettings:this.options.openConnectionSettings,
        isVisible:()=>active()&&visible(),isCurrentSource:()=>active()&&current(),
        source:()=>({id:workspace.sourceDocumentId,title:workspace.sourceTitle}),beforeCapture:()=>pdfMode?this.options.workContext?.verifyPdfScope?.()??Promise.resolve():this.flushSource(),
        pdf:pdfMode?{scope:()=>this.pdfQuestionScope(),label:()=>this.pdfRange?.label()??'请先读取 PDF 页码范围',openPage:(evidence,page,isCurrent)=>this.openPdfEvidence(evidence,page,isCurrent)}:undefined,
        adoptAnswer:this.options.library.saveAnswerToChapter?(answer,verify,live)=>this.previewAnswer(this.workspace!,answer,verify,live):undefined,
      }):undefined,
      model:openModelChat&&articleContext?(element,active)=>openModelChat(element,this.modelContext(work,workspace,articleContext,active)):undefined,
    });
    if(pdfMode)return;
    const action=this.excerptButton=this.element.ownerDocument.createElement('button');
    action.type='button';action.dataset.readerUseSelection='';
    action.className='reader-button reader-excerpt-action';action.textContent='就选段提问';action.hidden=!this.sourceExcerpt;
    this.query('.reader-chapter-field').append(action);
    action.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
    action.onclick=async()=>{
      const captured=this.sourceExcerpt;
      if(!current() || !captured)return;
      try{
        await this.showQuestionPanel();
        if(current()&&this.sourceExcerpt===captured)this.aiPanel?.useExcerpt(captured);
      }catch(e){if(current())this.status(reason(e),true);}
    };
  }
  private modelContext(work:ReaderWorkNavigation,workspace:ReaderWorkspace,article:ReaderAiContextPort,current:()=>boolean):ModelChatMountContext {
    const sourceId=workspace.sourceDocumentId,scope={kind:'reader' as const,id:work.workId};
    const pdfMode=this.pdfAiActive;
    const prepare=async(share:string,question?:string):Promise<ModelChatContext>=>{
      if(pdfMode){
        const range=this.pdfQuestionScope();
        if(share!=='pdf-pages'||!range)throw Error('请先读取 PDF 页码范围。');
        const check=()=>{if(!current()||!this.pdfAiActive||JSON.stringify(this.pdfQuestionScope())!==JSON.stringify(range))throw Error('PDF 或取材页码已变化，请重新确认。');};
        check();await work.verifyPdfScope?.();check();
        const snapshot=await article.capture(work.workId,sourceId,range,question);check();
        return readerPdfModelContext(snapshot,async()=>{check();await work.verifyPdfScope?.();await article.revalidate(work.workId,sourceId,snapshot);check();});
      }
      const excerpt=share==='selection'?this.sourceExcerpt:null;
      if(share!=='document'&&(!excerpt||share!=='selection'||excerpt.documentId!==sourceId))throw Error('请在左栏当前原文中重新选择一段文字。');
      const editor=this.slots.source.editor;
      const check=()=>{
        if(!current()||!editor||this.slots.source.editor!==editor||excerpt&&this.sourceExcerpt!==excerpt)throw Error('阅读资料或选段已变化，请重新确认本轮范围。');
      };
      check();await work.verifyMaterial?.();check();await this.flushSource();check();
      const snapshot=await article.capture(work.workId,sourceId,excerpt??'document',question);
      check();
      if(snapshot.documentId!==sourceId||(snapshot.kind!==share&&!(share==='document'&&snapshot.kind==='article-document'))||snapshot.kind==='selection'&&
         (snapshot.blockId!==excerpt?.blockId||snapshot.text!==excerpt.text))throw Error('所选资料或选段的原生身份无法核验。');
      return {title:snapshot.title,text:snapshot.text,sourceDocumentId:sourceId,...(snapshot.kind==='article-document'?{article:snapshot as import('./article-whole.ts').ArticleQuestionMaterial}:{}),revalidate:async()=>{
        check();await work.verifyMaterial?.();check();await this.flushSource();check();
        await article.revalidate(work.workId,sourceId,snapshot);check();
      }};
    };
    const read=this.options.readModelAnswer;
    const adopt:ModelChatMountContext['adopt']=read&&this.options.library.saveAnswerToChapter?async(chatId,messageId,content,chatCurrent)=>{
      const active=()=>current()&&chatCurrent();
      const verified=async()=>{
        if(!active())throw Error('阅读资料或模型会话已切换，请重新预览。');
        await work.verifyMaterial?.();
        const row=await read(scope,chatId,messageId,sourceId);
        if(!active()||row.chatId!==chatId||row.messageId!==messageId||row.sessionId!==chatId||row.content!==content)throw Error('这条模型回答的会话或原文来源已变化，请重新预览。');
        return {...row,workId:work.workId,origin:'model' as const};
      };
      const answer=await verified();
      await this.previewAnswer(this.workspace!,answer,async()=>{await verified();},active);
    }:undefined;
    return {scope,current,prepare,sourceDocumentId:()=>current()?sourceId:null,
      ...(pdfMode?{initialShare:'pdf-pages',openPdfPage:(evidence:ReaderPdfQuestionEvidence,page:number,isCurrent?:()=>boolean)=>this.openPdfEvidence(evidence,page,isCurrent)}:{}),
      shares:pdfMode?[{id:'pdf-pages',label:'PDF 当前分析资料',available:()=>!!this.pdfQuestionScope()}]:[
      {id:'document',label:'当前资料全文'},
      {id:'selection',label:'原文选区',available:()=>this.sourceExcerpt?.documentId===sourceId},
    ],adopt};
  }
  private async previewAnswer(workspace:ReaderWorkspace,answer:ReaderNoteAnswer,verify:()=>Promise<void>,active:()=>boolean){
    if(this.dialog || this.reviewPanel || !active())return;
    const library=this.options.library,save=library.saveAnswerToChapter;
    if(!save||this.note?.unavailable)throw Error('请先选择可用的阅读笔记。');
    await this.slots.notes.editor?.flushPendingTransactions?.();
    const headings=await library.notesOutline(workspace);
    if(this.dialog || this.reviewPanel || !active() || this.workspace!==workspace)return;
    if(!headings.length)throw Error('请先在共享笔记中添加可用的章节。');
    const doc=this.element.ownerDocument;
    this.dialogFocus=doc.activeElement as HTMLElement;
    const current=()=>!this.disposed && this.dialog===dialog && active() && this.workspace===workspace;
    const close=()=>{
      this.closeDialog();
      if(!answer.origin)this.element.querySelector<HTMLElement>(`[data-reader-ai-adopt="${answer.messageId}"]`)?.focus();
    };
    const dialog:HTMLElement=readerAnswerDialog({
      document:doc,title:workspace.sourceTitle,noteTitle:this.note?.linked?this.note.title:undefined,headings,selected:this.ui?.notesChapterId??null,
      content:attributedReaderAnswer(answer.content,answer.origin),close,save:async headingId=>{
        if(!current())throw Error('阅读资料或会话已切换，请重新预览。');
        await verify();await this.slots.notes.editor?.flushPendingTransactions?.();
        if(!current())throw Error('目标已变化，请重新预览。');
        await save.call(library,workspace,headingId,answer,current,answer.origin==='model'?verify:undefined);
        if(!current())return;
        this.slots.notes.editor?.reload(false);
        this.status('回答已存入共享笔记 · '+(headings.find(h=>h.id===headingId)?.text??'所选章节'));
        close();
      }
    });
    this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
  }
  private watchSourceSelection(){
    const source=this.query('[data-reader-source-editor]'),notes=this.query('[data-reader-notes-editor]'),doc=source.ownerDocument;
    const update=(excerpt:ReaderExcerpt|null)=>{
      if(this.sourceExcerpt?.blockId===excerpt?.blockId&&this.sourceExcerpt?.text===excerpt?.text)return;
      this.sourceExcerpt=excerpt;
      if(this.excerptButton)this.excerptButton.hidden=!excerpt;
      this.aiPanel?.updateShares();
      this.map?.sourceScopeChanged();
    };
    const clear=()=>update(null);
    const read=()=>{
      if(!this.documentActive||!this.visible()||!this.workspace||this.options.workContext?.isCurrentSource?.()===false){clear();return;}
      const selection=doc.getSelection();
      // Focusing a map control can collapse a legitimate range. Keep it until the reader selects or edits material.
      if(selection?.isCollapsed&&(doc.activeElement===this.excerptButton||this.query('[data-reader-right]').contains(doc.activeElement)||
          !source.contains(selection.anchorNode)&&!notes.contains(selection.anchorNode)))return;
      try{update(readReaderExcerpt(source,this.workspace.sourceDocumentId));}catch{clear();}
    };
    doc.addEventListener('selectionchange',read);
    source.addEventListener('pointerup',read);source.addEventListener('keyup',read);source.addEventListener('input',clear);
    notes.addEventListener('focusin',clear);notes.addEventListener('pointerdown',clear);
    this.cleanup.push(()=>{
      doc.removeEventListener('selectionchange',read);
      source.removeEventListener('pointerup',read);source.removeEventListener('keyup',read);source.removeEventListener('input',clear);
      notes.removeEventListener('focusin',clear);notes.removeEventListener('pointerdown',clear);
    });
  }
  private ensureMap(){if((!this.documentActive&&!this.pdfAiActive)||!this.workspace||!this.ui||this.map||this.disposed)return;this.map=new ReaderMapsPanel({annotationStorage:this.options.studyStorage,pdfSource:()=>this.pdfAiActive?{scope:this.pdfRange?.scope()??null,label:this.pdfRange?.label()??'请先读取 PDF 页码范围'}:null,workMaps:this.options.workMaps,openGenerationSettings:this.options.openGenerationSettings,isCurrentSource:this.options.workContext?.isCurrentSource,
    sourceChapter:()=>this.documentActive&&this.navigation.source.status==='ready'?this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId):undefined,
    sourceExcerpt:()=>this.documentActive?this.sourceExcerpt:null,
    beforeCapture:()=>this.pdfAiActive?this.options.workContext?.verifyPdfScope?.()??Promise.resolve():this.flushSource(),
    beforeOutlineCheck:async()=>{await this.slots.source.editor?.flushPendingTransactions?.();},beginOutlineCheck:()=>{
    const read=this.navigation.source.generation,action=this.chapterGeneration.source;
    return headings=>{if(this.disposed||read!==this.navigation.source.generation||action!==this.chapterGeneration.source)return false;++this.navigation.source.generation;++this.chapterGeneration.source;this.acceptNavigation('source',headings);return true;};
  },workId:this.options.workContext?.workId,element:this.query('[data-reader-panel="maps"]'),workspace:this.workspace,library:this.options.library,state:()=>({...this.ui!,rightTab:this.activeTool}),persist:patch=>this.persist(patch),locate:(ref,isCurrent)=>this.locateReference(ref,isCurrent)});}
  private selectWorkspace(){if(this.options.workContext){this.options.workContext.chooseWork();return;}if(!this.workspace||this.workspacePicker||this.sourcePicker)return;this.workspacePicker=new ReaderWorkspacePicker({element:this.element,current:this.workspace,library:this.options.library,create:this.options.createWorkspace,pending:this.options.pendingCreation,resume:this.options.resumeCreation,open:this.options.openWorkspace,onClose:()=>{this.workspacePicker=undefined;}});}
  private selectOriginal(){if(this.options.workContext){this.options.workContext.chooseSource();return;}if(!this.workspace||this.sourcePicker||this.workspacePicker)return;this.sourcePicker=new ReaderSourcePicker({element:this.element,current:this.workspace,library:this.options.library,create:this.options.createWorkspace,pending:this.options.pendingCreation,resume:this.options.resumeCreation,open:this.options.openWorkspace,onClose:()=>{this.sourcePicker=undefined;}});}
  private async locateReference(ref:ReaderTreeNode['sourceRefs'][number],isCurrent:()=>boolean=()=>true){
    if(this.disposed||!this.workspace||!isCurrent())return;
    if(ref.kind==='pdf-page'){
      await this.openPdfEvidence({documentId:ref.documentId,attachmentDocumentId:ref.attachmentDocumentId,sha256:ref.fileDigest,pageCount:ref.totalPages,assetPath:ref.assetPath},ref.page,isCurrent);return;
    }
    if(!this.documentActive)return;
    if(ref.documentId!==this.workspace.sourceDocumentId){this.status('导图来源不属于当前原文，未跳转。',true);return;}
    const generation=++this.chapterGeneration.source;
    if(ref.kind==='block'&&ref.blockId){try{
      await this.options.library.verifySourceBlock(this.workspace.sourceDocumentId,ref.blockId);
      if(this.disposed||generation!==this.chapterGeneration.source||!isCurrent())return;
      const slot=this.slots.source,node=slot.scroller?.querySelector<HTMLElement>(`[data-node-id="${ref.blockId}"]`);
      if(this.sourceHeadings.some(h=>h.id===ref.blockId)){this.persist({sourceChapterId:ref.blockId});this.renderOutlines();}
      if(node&&slot.scroller){slot.scroller.scrollTop+=node.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;this.capture('source');this.scheduleScroll();}
      else{await slot.editor?.flushPendingTransactions?.();if(!this.disposed&&generation===this.chapterGeneration.source&&isCurrent())this.mountEditor('source',ref.blockId);}
    }catch(error){if(generation===this.chapterGeneration.source&&isCurrent())this.status(reason(error),true);}}
    else if(ref.kind==='document'){this.slots.source.scroller?.scrollTo?.({top:0});}
  }
  private pdfQuestionScope(){
    return this.pdfRange?.questionScope()??null;
  }
  private async openPdfEvidence(evidence:Pick<ReaderPdfQuestionEvidence,'documentId'|'attachmentDocumentId'|'sha256'|'pageCount'>&{assetPath?:string},page:number,current:()=>boolean=()=>true){
    const work=this.options.workContext,service=this.options.pdfText;
    if(!work||!service||!this.workspace||!this.pdf||!current()||this.disposed)return;
    if(evidence.documentId!==this.workspace.sourceDocumentId)throw Error('此 PDF 来源属于另一篇资料，请先选择对应资料。');
    const sourceMode=this.pdf.mode,location=++this.pdfLocationRevision;
    if(sourceMode!=='pdf'&&sourceMode!=='document')return;
    const info=await service.inspect(work.workId,this.workspace.sourceDocumentId);
    if(this.disposed||!current()||location!==this.pdfLocationRevision||this.pdf.mode!==sourceMode||work.isCurrentSource?.()===false)return;
    if(info.attachmentDocumentId!==evidence.attachmentDocumentId||info.sha256!==evidence.sha256||info.pageCount!==evidence.pageCount||evidence.assetPath!==undefined&&info.assetPath!==evidence.assetPath||!Number.isSafeInteger(page)||page<1||page>info.pageCount)throw Error('PDF 文件或来源页码已变化，无法定位。');
    await this.pdf.showPdf({attachmentDocumentId:info.attachmentDocumentId,assetPath:info.assetPath,page},()=>!this.disposed&&current()&&location===this.pdfLocationRevision&&this.pdf?.mode===sourceMode);
  }
  private async verify(){if(!this.workspace)return;const button=this.query<HTMLButtonElement>('[data-reader-verify]');button.disabled=true;this.status('正在核对原生已保存内容…');try{const result=await this.options.library.verifySaved(this.workspace);if(!this.disposed)this.status(this.documentActive?`原文和共享笔记均已原生读回（${result.source.length} / ${result.notes.length} 字符）。编辑器待提交输入仍由思源自动保存。`:`已从思源读回共享笔记（${result.notes.length} 字符）。`);}catch(error){this.status('原生读回未通过：'+reason(error),true);}finally{if(!this.disposed)button.disabled=false;}}
  private async openTemplate(){
    if(this.disposed||!this.workspace||this.dialog||this.templateOpening)return;
    const reading=this.refreshNavigation('notes'),generation=this.navigation.notes.generation;this.templateOpening=true;this.renderOutlines();
    try{if(await reading&&!this.disposed&&generation===this.navigation.notes.generation){if(this.notesHeadings.length||this.note?.linked)this.showTemplate();else this.status('暂无可用的笔记章节，请先添加二级标题，再打开模板。');}}
    finally{if(generation===this.navigation.notes.generation){this.templateOpening=false;if(!this.disposed)this.renderOutlines();}}
  }
  private showTemplate(){
    const workspace=this.workspace,note=this.note;
    if(!workspace||!note||note.unavailable||this.dialog)return;
    const doc=this.element.ownerDocument;
    this.dialogFocus=doc.activeElement as HTMLElement;
    const headings=this.notesHeadings.length?this.notesHeadings:[{id:note.documentId,text:'笔记末尾',sourceHeadingId:null}];
    const current=()=>!this.disposed&&this.workspace===workspace&&this.dialog===dialog&&(this.options.workContext?.isCurrentSource?.()??true);
    const dialog:HTMLElement=readerTemplateDialog({
      document:doc,noteTitle:note.title,headings,selected:this.ui?.notesChapterId??null,
      close:()=>{if(this.dialog===dialog)this.closeDialog();},
      insert:async headingId=>{
        await this.slots.notes.editor?.flushPendingTransactions?.();
        if(!current())throw Error('笔记已切换，请重新选择插入位置。');
        await this.options.library.insertTemplate(workspace,headingId,current);
        if(!current())return;
        this.slots.notes.editor?.reload(false);
        await this.refreshNavigation('notes',false);
        if(current())this.status('《'+note.title+'》中的写作提示已核对。');
      }
    });
    this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
  }
  private closeDialog(){this.dialog?.remove();this.dialog=undefined;this.dialogFocus?.focus();this.dialogFocus=undefined;}
  generationPreferenceChanged(kind:'map'|'review'){
    if(this.disposed)return;
    if(kind==='map'){this.map?.generationPreferenceChanged();this.bookPanel?.generationPreferenceChanged();}
    else {this.refreshReviewModel?.();this.reviewPanel?.generationPreferenceChanged();}
  }
  updateWorkTools(rightTab:ReaderRightTab,mapMode:'outline'|'ai'){if(this.disposed||!this.ui)return;const changed=this.ui.mapMode!==mapMode||(rightTab==='maps'&&this.ui.rightTab!=='maps');this.ui.rightTab=rightTab;this.ui.mapMode=mapMode;this.applyLayout();if(changed)this.map?.refresh();}
  async prepareNavigation():Promise<void>{
    if(this.disposed)return;
    await waitForReaderSaves([this.map?.flushAnnotations(),this.aiPanel?.flushDraft(),this.pdfChat?.flushDraft?.(),
      ...Object.values(this.slots).map(async slot=>slot.editor?.flushPendingTransactions?.())]);
    if(this.disposed)return;this.readScroll('source');this.readScroll('notes');
    if(this.ui&&this.workspace)await this.options.store.updateWorkspace(this.workspace.workspaceId,this.scrollState());
  }
  dispose(){if(this.disposed)return;this.cancelEditors(Error('阅读视图已关闭'));if(this.scrollTimer)clearTimeout(this.scrollTimer);this.readScroll('source');this.readScroll('notes');if(this.ui)this.persist(this.scrollState());this.readyGuide=undefined;this.disposed=true;this.closeGuide();this.bookPanel?.dispose();this.pdf?.dispose();this.pdfRange?.dispose();this.pdfChat?.dispose();this.reviewPanel?.dispose();this.sourcePicker?.dispose();this.workspacePicker?.dispose();this.unsubscribe?.();this.visibility?.disconnect();this.resizeObserver?.disconnect();this.map?.dispose();this.aiPanel?.dispose();this.closeDialog();this.cleanup.forEach(fn=>fn());for(const slot of Object.values(this.slots)){slot.generation={};slot.removeScroll?.();if(slot.editor)this.destroyEditor(slot.editor);slot.editor=undefined;}this.options.custom.editors=[];}
}
