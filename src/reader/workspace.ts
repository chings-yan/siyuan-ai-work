import {bridgeSettingsPath,shelfActionHint,shelfActionLabel,shelfResultLabel} from '../work/destinations.ts';
import {aiTasksLabel} from './ai-task-labels.ts';
import {taskLabels} from '../todos/labels.ts';
import type {ReaderTaskTarget} from './ai-tasks.ts';
import type {ReaderOpening} from './contracts.ts';
import {notebookLabels,outlineLines,chapterAnchors} from './notebook.ts';
import {notebookMaps} from './notebook-maps.ts';
import {notebookDialog} from './notebook-dialog.ts';
import type {NotebookMap} from './notebook.ts';
import type {GuideChange} from './guide-revisions.ts';
import {GuideGraphPanel,type GuideSelection} from './guide-graph-panel.ts';
import {noteStructureDialog} from './note-structure-dialog.ts';
import {isValidDocumentRootId} from '../core.ts';
import {ReadingDesk,bookRoomScope,roomSeed,type DeskEntry} from './reading-desk.ts';
import {caption,sample,readingMatcher,noteText,type ReadingItem,type ReadingPlace} from './reading-memory.ts';
import {guideBindings,readingPin} from './reading-route.ts';
import {readingHierarchy,titleChanges,SOURCE_HEADING} from './note-structure.ts';
import {ReaderPdfWholePanel} from './pdf-whole-panel.ts';
import {prepareGuide} from './guide-preparation.ts';
import {guideError} from './analysis-connection.ts';
import {ReaderChapterMenus} from './chapter-menus.ts';
import {readingAnchor,restoreReadingAnchor,rememberReadingWindow,sameReadingAnchor,takeReadingWindow,visibleChapter} from './reading-position.ts';
import {bindReadingDivider} from './reading-divider.ts';
import {readerViewMarkup,sourceNotesGeometry,sourceMapGeometry,type ReaderViewMode} from './view-mode.ts';
import type {AnalysisDocument,GuideSnapshot,ReaderArticleDocument,ReaderDocumentAnalysisService} from './document-analysis-service.ts';
import {ReaderStudyGuidePanel} from './study-guide-panel.ts';
import {ReaderNotesGuide} from './notes-guide.ts';
import {guideNote} from './guide-note.ts';
import {ReaderArticleAnalysisPanel} from './article-analysis-panel.ts';
import type {ReaderArticleWhole} from './article-whole.ts';
import type {ReaderPdfWhole} from './pdf-whole.ts';
import {retireClosedEditor} from './protyle-retire.ts';
import {finishEmbeddedBody} from './protyle-focus.ts';
import {createEmbeddedEditor,releaseEmbeddedDrag} from './protyle-drag.ts';
import type { Protyle } from 'siyuan';
import { pluginIdentity } from '../plugin-identity.ts';
import { readerNoteId, type ReaderNoteSelection } from './contracts.ts';
import {assertNoteWorkspace} from './note-selection.ts';
import { readerNotePicker } from './note-picker.ts';
import { readerTemplateDialog } from './template-dialog.ts';
import type { ReaderLibraryPort, ReaderWorkspace, ReaderHeading, ReaderNotesHeading, ReaderTreeNode } from './contracts.ts';
import { ReaderUiStore, readerGeometry, type ReaderWorkspaceUi, type ReaderRightTab, type ReaderTool, type GuideView, type ReaderPane } from './ui-state.ts';
import { ReaderMapsPanel,readerMapsMarkup } from './maps-panel.ts';
import {ReaderToolsPlacement} from './sidebar.ts';
import {ReaderAiPanel,ReaderQuestionPanel,type ReaderChatMode,type ReaderModelChatOptions,type ReaderNoteAnswer} from './ai-panel.ts';
import {readReaderExcerpt,readNoteSelection} from './source-excerpt.ts';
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
import type {ReviewPort, ReviewRun, ShelfReview} from './review-types.ts';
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
  operationId?:string;
  title:string;
  taskTitle?:string;
  rightTab:ReaderRightTab;
  mapMode:'outline'|'ai';
  chatMode?:ReaderChatMode;
  toggleSidebar?:()=>void;
  materials:ReaderWorkMaterial[];
  loadMaterials?:()=>Promise<ReaderWorkMaterial[]>;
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
export type ReaderEditor=Pick<Protyle,'protyle'|'destroy'|'resize'|'reload'> & {flushPendingTransactions?:()=>Promise<void>;isUploading?:()=>boolean};
export type ReaderProtyleOptions=ConstructorParameters<typeof Protyle>[2];
export interface ReaderEditorOwner {element:HTMLElement;editors:ReaderEditor[]}
type NavigationSide='source'|'notes';
interface NavigationState {status:'loading'|'ready'|'error';error:string;generation:number}
interface EditorSlot {
  editor?:ReaderEditor;scroller?:HTMLElement;ready:boolean;removeScroll?:()=>void;generation:object;
  resumeAnchor?:ReaderWorkspaceUi['sourcePosition'];
  inputRevision?:number;composing?:boolean;
  edited?:boolean;unmeasured?:boolean;parked?:boolean;restoring?:boolean;restorePending?:boolean;
}
const READER_INACTIVE_MS=12_000;
const maxToolWidth=({contentWidth,dividerWidth}:ReturnType<typeof readerGeometry>)=>
  Math.min(4000,Math.max(300,contentWidth-2*dividerWidth-800));
const moreSummary=`<summary title="调整栏位与更多操作" aria-label="更多操作">
  <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="currentColor">
    <circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.6"/>
    <circle cx="7.5" cy="12" r="1.25"/><circle cx="12" cy="12" r="1.25"/><circle cx="16.5" cy="12" r="1.25"/>
  </svg>
</summary>`;
const arrangementMarkup=`<section data-reader-arrange aria-label="调整阅读布局">
  <header><strong>调整栏位</strong><button type="button" data-reader-layout-reset title="恢复当前布局的默认顺序和宽度">恢复预设</button></header>
  <div class="reader-pane-order" aria-live="polite">
    <span></span><button type="button" data-reader-swap="0">⇄</button>
    <span></span><button type="button" data-reader-swap="1">⇄</button><span></span>
  </div>
  <small>点箭头换位，拖动分隔线调宽</small>
</section>`;
export type OpenGenerationSettings = (kind:'map'|'review',source:HTMLElement,onSaved?:()=>void)=>void;
export interface ReadingActivity {
  kind:'reading';sourceId:string;workspaceId:string;workId?:string;title:string;material?:'document'|'pdf';
}
export type ShelfReading=Omit<ReadingActivity,'kind'>&{operationId?:string};
export interface BookShelfActions {
  isOnShelf(sourceId:string):Promise<boolean>;
  setOnShelf(entry:ShelfReading,on:boolean):Promise<void>;
}
export interface ReaderWorkspaceOptions extends ReaderModelChatOptions {
  bookShelf?:BookShelfActions;
  openShelf?:()=>Promise<void>;
  restoringReview?:boolean;
  shelfPdf?:Parameters<ReaderPdfView['showPdf']>[0];
  onReadingActivity?:(entry:ReadingActivity,element:HTMLElement)=>void;
  onShelfReading?:(entry:ShelfReading)=>void;
  canReportReading?:()=>boolean;
  openActions?:(view:'actions'|'tasks')=>void;
  opening?:ReaderOpening;articleWhole?:ReaderArticleWhole;pdfWhole?:ReaderPdfWhole;pdfText?:ReaderPdfTextPort;articleContext?:ReaderAiContextPort;studyStorage?:StoragePort;pluginName?:string;initialMaterial?:'pdf'|'document';openNativePdf?:(assetPath:string,page?:number)=>Promise<void>;openGenerationSettings?:OpenGenerationSettings;openConnectionSettings?:(source:HTMLElement)=>void;workMaps?:WorkMapPort;reviews?:ReviewPort;ai?:ReaderAiService;workContext?:ReaderWorkNavigation;custom:ReaderEditorOwner;workspaceId:string;library:ReaderLibraryPort;store:ReaderUiStore;createProtyle:(element:HTMLElement,options:ReaderProtyleOptions)=>ReaderEditor;openPicker:()=>void;createWorkspace:(sourceId:string,title:string)=>Promise<ReaderWorkspace>;pendingCreation:(sourceId:string)=>Promise<{sourceId:string;title:string;operationId:string}|null>;resumeCreation:(sourceId:string,operationId:string)=>Promise<ReaderWorkspace>;openWorkspace:(workspaceId:string)=>Promise<void>;onError:(error:unknown)=>void;onTitle?:(title:string)=>void}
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
    ['readerOpenWorkTasks',taskLabels.work,work.openWorkTodos??work.openWorkTasks],
    ['readerOpenWorkDetail',options.returnAction?'查看项目':'返回项目',
      options.returnAction?.projectId===work.workId?undefined:work.openWorkDetail],
  ];
  const origin=options.returnAction;
  if(origin)actions.unshift(['readerReturn',origin.label,(_workId,current)=>origin.open(current)]);
  for(const [attribute,label,open] of actions){
    if(!open)continue;
    const button=root.ownerDocument.createElement('button');
    button.type='button';button.className='reader-button';button.dataset[attribute]='';button.textContent=label;
    if(attribute==='readerReturn')button.title=label;
    if(attribute==='readerOpenWorkChat')button.title='打开项目对话。要提问当前资料，请用「阅读问答」。';
    button.onclick=async event=>{
      // The toolbar and its detached counterpart share this action. A dock
      // may switch to a different book while the original notes are saving.
      const trigger=event.currentTarget as HTMLButtonElement;
      const current=()=>button.isConnected&&trigger.isConnected&&isReaderViewVisible(root)&&options.isCurrent();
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
// Protyle can retain its options until the next native drag or selection
// event. The wrapper lives outside the view so detaching also releases all
// captured workspace, document and UI state, even if the host copied options.
function editorReadyHandler(callback: ReaderProtyleOptions['after']) {
  return {
    after: (editor: Protyle) => callback?.(editor),
    detach: () => {callback = undefined;},
  };
}
export class ReaderWorkspaceView {
  private readonly detachEditor=new WeakMap<ReaderEditor,()=>void>();
  readonly ready:Promise<void>;
  private readonly tabIdPrefix:string;
  private readonly noteChangedEvent:string;
  private finishEditors!:()=>void;private cancelEditors!:(error:Error)=>void;
  private readonly editorsReady=new Promise<void>((resolve,reject)=>{this.finishEditors=resolve;this.cancelEditors=reject;});
  private disposed=false;private workspace?:ReaderWorkspace;private ui?:ReaderWorkspaceUi;
  private menus?:ReaderChapterMenus;
  private readonly headingById=new Map<string,ReaderHeading>();
  private navigationHeadings:ReaderHeading[]=[];
  private sourceHeadings:ReaderHeading[]=[];private notesHeadings:ReaderNotesHeading[]=[];
  private readonly slots:{source:EditorSlot;notes:EditorSlot}={source:{ready:false,generation:{}},notes:{ready:false,generation:{}}};
  private readonly pendingScroll=new Set<NavigationSide>();
  private submittedUi?:ReaderWorkspaceUi;
  private readonly chapterGeneration={source:0,notes:0};
  private readonly navigation:Record<NavigationSide,NavigationState>={source:{status:'loading',error:'',generation:0},notes:{status:'loading',error:'',generation:0}};
  private sectionOpening=false;
  private templateOpening=false;
  private note?:ReaderNoteSelection;
  private noteChanging=false;
  private noteRevision=0;
  private get composingNote(){return !!this.slots.notes.composing;}
  private pinNotes=false;
  private notePin!:HTMLButtonElement;
  private followRevision=0;
  private followedNote?:{sourceId:string;id:string};
  private noteRefreshDeferred=false;
  private wasVisible=false;
  private inactiveTimer?:ReturnType<typeof setTimeout>;
  private inactiveElapsed=false;
  private hiddenNoteTimer?:ReturnType<typeof setTimeout>;
  private visibilityEpoch=0;
  private layoutPending=false;
  private readonly destroyed=new WeakSet<ReaderEditor>();private scrollTimer?:ReturnType<typeof setTimeout>;
  private unsubscribe?:()=>void;private visibility?:MutationObserver;private resizeObserver?:ResizeObserver;private map?:ReaderMapsPanel;private sourcePicker?:ReaderSourcePicker;private workspacePicker?:ReaderWorkspacePicker;
  private aiPanel?:ReaderQuestionPanel;private excerptButton?:HTMLButtonElement;private quoteButton?:HTMLButtonElement;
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
  private articleReturn?:ReaderReturnAction;
  private compact=false;
  private compactToolsOpen=false;
  private singleSide?:NavigationSide;
  private measuredWidth=0;
  private guideView:GuideView='tools';
  private guidePreferenceError?:unknown;
  private get guideScope(){
    const work=this.options.workContext;
    return work?'work-'+work.workId:'article-'+this.options.workspaceId;
  }
  private readonly cleanup:Array<()=>void>=[];private dialog?:HTMLElement;private dialogFocus?:HTMLElement;
  private readonly element:HTMLElement;
  constructor(private readonly options:ReaderWorkspaceOptions){
    const prefix=pluginIdentity(options.pluginName).key+'-reader';
    this.tabIdPrefix=prefix+'-'+crypto.randomUUID();
    this.noteChangedEvent=prefix+'-note-change';
    this.element=options.custom.element;this.element.classList.add('hermes-reader');this.element.style.position='relative';this.element.textContent='正在打开阅读页…';void this.editorsReady.catch(()=>{});this.ready=this.mount();void this.ready.catch(error=>{if(!this.disposed){this.dispose();this.element.replaceChildren();const message=this.element.ownerDocument.createElement('div');message.className='reader-error';message.setAttribute('role','alert');message.textContent='Reader 无法打开：'+reason(error);this.element.append(message);const back=this.element.ownerDocument.createElement('button');back.className='reader-button';back.dataset.readerPicker='';back.textContent=this.options.openShelf?'返回书架':'返回项目列表';back.onclick=this.options.openShelf??this.options.openPicker;this.element.append(back);}});}
  private placement?:ReaderToolsPlacement;
  private query<T extends HTMLElement=HTMLElement>(selector:string):T{
    return (this.placement?this.placement.query<T>(selector):this.element.querySelector<T>(selector))!;
  }
  placeSidebar(host:HTMLElement|null){
    if(this.disposed||!this.placement)return;
    // The native dock disappears before SiYuan expands the editor. Keep
    // the tool open across that transient compact width so chat visibility
    // never drops, which would dispose a live room or its filtered list.
    if(!host&&this.placement.externalColumn&&!this.notesView&&!this.options.store.layout.rightCollapsed){
      this.compactToolsOpen=true;
    }
    this.placement.place(host,this.sourceMapView);
    const toggle=this.query<HTMLButtonElement>('[data-toggle-reader-sidebar]');
    if(toggle)toggle.textContent=host?'收回阅读侧栏':'独立显示阅读侧栏';
    if(host){this.bindSidebarTodos();this.ensureAi();}
    this.applyLayout();
  }
  private async mount(){
    const {library,store,workspaceId}=this.options;
    const opening=this.options.opening;
    this.options.opening=undefined;
    const workspace=opening?.workspace??await library.loadWorkspace(workspaceId);if(this.disposed)return;
    const selectedSource=this.options.workContext?.sourceId;
    if(selectedSource&&(workspace.workspaceId!==workspaceId||workspace.sourceDocumentId!==selectedSource))throw Error('原生阅读记录与项目选择的资料不符，请重新打开。');
    const [ui,note,guideView]=await Promise.all([
      store.loadWorkspace(workspaceId),opening?.note??this.readNoteSelection(workspace),
      store.loadGuideView(this.guideScope).catch(error=>{this.guidePreferenceError=error;return undefined;}),
      store.ready()
    ]);if(this.disposed)return;
    if(note.documentId!==readerNoteId(workspace)||note.linked!==!!workspace.linkedNotesDocumentId)throw Error('本篇笔记选择已变化，请重新选择。');
    const resume=async(root:string,anchor:string|null)=>{
      if(!anchor||anchor===root)return;
      if(opening?.anchorRoots?.has(anchor))return opening.anchorRoots.get(anchor)===root?anchor:undefined;
      try{await (library.verifyEditorAnchor??library.verifySourceBlock).call(library,root,anchor);return anchor;}catch{return;}
    };
    const [sourceAnchor,noteAnchor]=await Promise.all([
      resume(workspace.sourceDocumentId,ui.sourcePosition.blockId),
      note.unavailable?undefined:resume(note.documentId,ui.notesPosition.blockId)
    ]);
    if(this.disposed)return;
    if(this.options.workContext){ui.rightTab=this.options.workContext.rightTab;ui.mapMode=this.options.workContext.mapMode;}
    const hasGuide=this.options.articleWhole||this.options.pdfWhole||!this.options.workContext;
    this.guideView=guideView??(hasGuide&&ui.rightTab==='ai'?'guide':'tools');
    this.workspace=workspace;this.note=note;this.ui=ui;this.submittedUi={...ui};this.options.onTitle?.(workspace.title);
    this.element.dataset.readerWorkspace=workspace.workspaceId;
    this.element.innerHTML=`<header class="reader-toolbar"><button class="reader-home-link" data-reader-picker title="返回首页：选择资料或继续阅读">Reader <span>阅读首页</span></button><span class="reader-spacer"></span><button class="reader-workspace-switch" data-reader-switch-workspace aria-haspopup="dialog"><span class="reader-eyebrow">项目</span><strong class="reader-workspace-title" data-reader-title></strong><span aria-hidden="true">⌄</span></button>${readerViewMarkup}<details class="reader-toolbar-more">${moreSummary}<div class="reader-toolbar-menu"><button data-reader-verify>检查保存状态</button></div></details></header><div class="reader-status" data-reader-status data-quiet="true" role="status">更改由思源自动保存 · 原文与笔记独立滚动</div><div class="reader-status" data-reader-storage-status role="alert" hidden></div><div class="reader-body-scroll"><main class="reader-columns" data-reader-columns><section class="reader-column reader-source" aria-label="当前阅读资料"><header class="reader-column-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-source-kind>思源文档</span><strong class="reader-source-title" data-reader-source-title></strong></div><span class="reader-spacer"></span>${readerMaterialSwitch}<button class="reader-button reader-source-select" data-reader-select-source aria-haspopup="dialog">选择资料 <span aria-hidden="true">⌄</span></button></header><div class="reader-source-tools"><div data-reader-document-navigation><div class="reader-chapter-field"><span>本篇章节</span><select class="reader-source-outline" data-reader-source-outline aria-label="原文章节"></select><button data-reader-source-navigation-refresh aria-label="刷新原文章节目录" title="刷新原文章节目录">↻</button></div><p class="reader-navigation-status" data-reader-source-navigation-status role="status" hidden></p></div></div><div class="reader-editor" data-reader-source-editor></div>${readerPdfViewport}</section><div class="reader-divider" data-reader-divider="reading" role="separator" aria-label="调整原文与笔记比例" aria-orientation="vertical" tabindex="0"></div><section class="reader-column reader-notes" aria-label="共享阅读笔记"><header class="reader-column-header reader-note-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-note-kind></span><strong class="reader-section-title reader-note-title" data-reader-note-title></strong></div><button type="button" data-reader-note-compact aria-expanded="false" title="精简目录，收起空标题，不改动正文">精简</button><button type="button" data-reader-notebook-new aria-haspopup="dialog" title="从目录、空白、导图或模板创建笔记">＋ 新笔记</button><button type="button" data-reader-note-picker aria-haspopup="dialog">选择笔记 <span aria-hidden="true">⌄</span></button></header><div class="reader-notes-toc"><div class="reader-notes-tools"><button data-reader-notes-outline-toggle aria-haspopup="true" aria-expanded="false"></button><button type="button" data-reader-structure hidden title="预览分部、章节与编号的调整">整理标题</button><button type="button" data-reader-section-note hidden>记本节</button><button type="button" data-reader-template aria-haspopup="dialog" title="预览并插入笔记模板">写作提示</button></div><p class="reader-navigation-status" data-reader-notes-navigation-status role="status" hidden></p><div class="reader-toc-list" data-reader-notes-outline-list hidden><button data-reader-notes-navigation-refresh>刷新目录</button><div data-reader-notes-heading-list></div></div></div><div class="reader-editor" data-reader-notes-editor></div></section><div class="reader-divider" data-reader-divider="right" role="separator" aria-label="调整工具栏宽度" aria-orientation="vertical" tabindex="0"></div><aside class="reader-column reader-right" data-reader-right><div class="reader-tabs" role="tablist" aria-label="Reader 工具"><button role="tab" data-reader-tab="guide">导读</button><button role="tab" data-reader-tab="ai">AI</button><button role="tab" data-reader-tab="maps">导图</button><button role="tab" data-reader-tab="materials">资料</button><button data-reader-collapse title="收起工具栏" aria-label="收起工具栏">›</button></div><section class="reader-right-panel" data-reader-panel="guide" role="tabpanel" hidden></section><section class="reader-right-panel" data-reader-panel="ai" role="tabpanel"><div class="reader-unavailable"><h3>AI 尚未接通</h3><p>本轮可使用原文、共享笔记及目录图。真实 Agent、聊天、范围选择和结果采纳暂不可用。</p><p>默认 Agent：未配置。本项目不会发送笔记或资料到 AI。</p></div></section><section class="reader-right-panel reader-map-panel" data-reader-panel="maps" role="tabpanel" hidden>${readerMapsMarkup()}</section><section class="reader-right-panel" data-reader-panel="materials" role="tabpanel" hidden><h3 class="reader-section-title">本篇资料</h3><p class="reader-unavailable">打开同一篇资料的项目共享原文和附件。</p><button class="reader-material-card" data-reader-material-current aria-pressed="true"><strong data-reader-material-title></strong><span data-reader-document-card-state>思源原文 · 正在阅读</span></button>${readerPdfCard}</section>${readerPdfTools}</aside></main></div>`;
    this.placement=new ReaderToolsPlacement(this.element);
    this.query('.reader-tabs').insertAdjacentHTML('afterbegin',
      '<div data-reader-sides hidden role="group" aria-label="选择阅读内容"><button type="button" data-reader-side="source">原文</button><button type="button" data-reader-side="notes">笔记</button></div>');
    this.query('.reader-toolbar-menu').insertAdjacentHTML('afterbegin',arrangementMarkup);
    this.element.querySelectorAll('button').forEach(button=>button.classList.add('reader-button'));
    // A saved source + map layout has no visible notebook. Keep the verified
    // note identity and position, then open the current binding on reveal.
    this.mountEditor('source',sourceAnchor,undefined,true);
    if(!note.unavailable){
      if(this.sourceMapView)this.slots.notes.parked=true;
      else this.mountEditor('notes',noteAnchor,undefined,true);
    }
    this.query('[data-reader-title]').textContent=workspace.title;this.query('[data-reader-source-title]').textContent=workspace.sourceTitle;this.query('[data-reader-material-title]').textContent=workspace.sourceTitle;
    this.menus=new ReaderChapterMenus(this.element,(side,id)=>void this.selectChapter(side,id));
    this.notePin=readingPin(this.query('[data-reader-template]'),'notes',value=>{
      // Resolve pending scroll while still pinned, then follow the actual chapter.
      if(!value&&this.pendingScroll.has('source'))this.readScroll('source');
      this.pinNotes=value;++this.followRevision;
      if(!value&&this.ui?.sourceChapterId)void this.alignNote(this.ui.sourceChapterId);
    });
    this.setupDesk();this.addNotesGuide();this.renderWorkContext();this.renderNoteHeader();this.renderOutlines();this.bind();
    this.pdf=new ReaderPdfView({
      root:this.element,tools:this.placement.tools,workspace,library,state:()=>this.ui!,persist:patch=>{
        this.persist(patch);
        if(patch.pdfPosition)this.notesGuide?.followPage(patch.pdfPosition.page);
      },
      isCurrent:()=>!this.disposed&&this.visible()&&(this.options.workContext?.isCurrentSource?.()??true),
      initialMaterial:this.options.initialMaterial,verifyPdfScope:this.options.workContext?.verifyMaterial??this.options.workContext?.verifyPdfScope,openNativePdf:this.options.openNativePdf,beforePdf:()=>this.prepareNavigation(),
      beforeDocument:async()=>{await waitForReaderSaves([this.guideGraph?.flush(),this.map?.flushAnnotations(),this.aiPanel?.flushDraft(),this.pdfChat?.flushDraft?.()]);},
      noteTarget:purpose=>this.pdfNoteTarget(purpose),
      modeChanged:(mode,previous)=>this.materialChanged(mode,previous),status:(message,error)=>this.status(message,error),
    });
    this.wasVisible=this.visible();this.unsubscribe=store.subscribe(()=>this.applyLayout());this.applyLayout();
    if(opening?.noPdf&&this.options.workContext)this.outlineGate=new Promise<void>(resolve=>{this.publishOutlines=resolve;});
    this.initialSourceOutline=opening?.initialSourceOutline;
    if(note.unavailable)this.openNoteEditor();
    else void this.refreshNavigation('notes',false,opening?.initialOutline);
    this.observe();
    const checked=this.pdf.start(opening?.noPdf,this.options.shelfPdf);
    if(this.options.workContext){
      const ready=checked?Promise.all([this.editorsReady,checked]):this.editorsReady;
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([ready,new Promise<void>((_,reject)=>{timeout=setTimeout(()=>reject(Error('原生编辑器未能及时就绪，当前资料保留')),30000);})]);}
      finally{if(timeout)clearTimeout(timeout);}
    }else if(checked)await checked;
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
  private get externalNote(){return !!this.note?.linked&&!this.note.notebookKind;}
  private renderNoteHeader(){
    const note=this.note;
    if(!note)return;
    this.query('[data-reader-notes-editor]').dataset.readerManagedNotes=String(!this.externalNote);
    const title=this.query('[data-reader-note-title]');title.textContent=title.title=note.title;
    const kind=this.query('[data-reader-note-kind]');
    kind.textContent='项目共用 · '+(note.notebookKind?notebookLabels[note.notebookKind]:note.linked?'关联笔记':'默认笔记');
    kind.title='引用同一篇资料的项目共用这篇笔记，阅读位置各自保留。';
    const picker=this.query<HTMLButtonElement>('[data-reader-note-picker]');
    this.query('[data-reader-notebook-new]').hidden=!this.options.library.createNotebook||!this.options.library.setNoteSelection;
    this.query<HTMLButtonElement>('[data-reader-note-compact]').disabled=!!note.unavailable;
    picker.hidden=!this.options.library.setNoteSelection;picker.title='选择已有思源笔记或恢复本篇默认笔记';
    this.query('.reader-notes-toc').hidden=!!note.unavailable;
    this.renderSectionNote();
    this.notePin.hidden=this.externalNote||!!note.unavailable||!this.documentActive;
    const scope=this.element.querySelector<HTMLSelectElement>('[data-reader-review-scope]');
    if(scope){
      const combined=scope.querySelector<HTMLOptionElement>('option[value="combined"]')!;
      combined.textContent=note.linked?'原文＋《'+note.title+'》':'原文＋本篇阅读笔记';
      combined.disabled=!!note.unavailable;
      if(note.unavailable)scope.value='article';
      if(scope.onchange)scope.dispatchEvent(new this.element.ownerDocument.defaultView!.Event('change'));
    }
  }
  private openNoteEditor(focusNew=false){
    const note=this.note;
    if(!note)return;
    if(!note.unavailable){
      this.mountEditor('notes',undefined,focusNew?()=>{
        const doc=this.element.ownerDocument;
        if(this.dialog||!this.visible()||this.composingNote||this.note?.documentId!==note.documentId||
          doc.activeElement!==doc.body&&doc.activeElement!==this.query('[data-reader-notebook-new]'))return;
        const content=this.slots.notes.scroller?.querySelector<HTMLElement>('.protyle-wysiwyg');
        const anchor=note.notebookKind==='outline'&&this.noteAnchor(this.ui?.sourceChapterId??'');
        const section=anchor&&content?.querySelector<HTMLElement>('['+SOURCE_HEADING+'="'+anchor.id+'"]');
        if(anchor&&!section)return;
        const paragraph=section?section.nextElementSibling:content?.querySelector(':scope > [data-type=NodeParagraph]');
        const line=paragraph?.matches('[data-type=NodeParagraph]')&&paragraph.querySelector<HTMLElement>('[contenteditable=true]');
        if(!line)return;
        if(section&&this.slots.notes.scroller){
          const scroll=this.slots.notes.scroller;
          scroll.scrollTop+=section.getBoundingClientRect().top-scroll.getBoundingClientRect().top-8;
        }
        const range=doc.createRange(),selection=doc.getSelection();
        line.focus({preventScroll:true});range.selectNodeContents(line);range.collapse(false);
        selection?.removeAllRanges();selection?.addRange(range);
      }:undefined);
      void this.refreshNavigation('notes',false);return;
    }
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
  private applyNoteSelection(workspace:ReaderWorkspace,note:ReaderNoteSelection,focusNew=false){
    const changed=this.note?.documentId!==note.documentId;
    const reopen=changed||Boolean(this.note?.unavailable)!==Boolean(note.unavailable);
    const refreshPicker=reopen&&this.dialog?.hasAttribute('data-reader-note-dialog');
    if(reopen){
      this.workspace=workspace;
      ++this.navigation.notes.generation;++this.chapterGeneration.notes;
      this.templateOpening=false;this.notesHeadings=[];
      this.menus?.resetNotes();this.followedNote=undefined;
      if(!this.options.store.layout.notesOutlineCollapsed)this.layout({notesOutlineCollapsed:true});
      this.reviewPanel?.dispose();this.reviewPanel=undefined;
      this.closeDialog();
      if(changed)this.persist({notesPosition:{blockId:null,offset:0,scrollTop:0},notesChapterId:null});
    }
    this.clearNoteActions();
    this.note=note;this.renderNoteHeader();
    if(reopen)this.openNoteEditor(focusNew);
    if(refreshPicker)this.chooseNote();
  }
  private async refreshNoteSelection(){
    const workspace=this.workspace,library=this.options.library;
    if(!workspace||this.disposed||this.noteChanging)return;
    // A shared notebook can change many times while another tab is active.
    // Wake already checks its latest binding before restoring the editor.
    if(!this.visible()||this.element.ownerDocument.hidden)return;
    if(!library.noteSelection){if(!this.note?.linked)await this.resumeEditor('notes');return;}
    if(this.composingNote){this.noteRefreshDeferred=true;return;}
    const revision=++this.noteRevision;
    const current=()=>!this.disposed&&!this.noteChanging&&!this.composingNote&&this.noteRevision===revision&&this.workspace===workspace&&
      this.visible()&&!this.element.ownerDocument.hidden;
    try{
      // Background focus and note-change notifications must revalidate the
      // native selection, but need only one fresh inventory for this Work.
      const operation=this.options.workContext?.operationId;
      const fresh=operation?await library.openSnapshot?.(workspace.workspaceId,operation,workspace.sourceDocumentId):undefined;
      const latest=fresh?.workspace??await library.loadWorkspace(workspace.workspaceId);
      if(!current())return;
      if(latest.workspaceId!==workspace.workspaceId||latest.sourceDocumentId!==workspace.sourceDocumentId||latest.notesDocumentId!==workspace.notesDocumentId){
        if(this.slots.notes.parked)throw Error('本篇资料已变化，请重新核对笔记。');
        return;
      }
      const note=fresh?.note??await this.readNoteSelection(latest);
      if(note.documentId!==readerNoteId(latest)||note.linked!==!!latest.linkedNotesDocumentId)throw Error('本篇笔记选择已变化，请重新打开。');
      if(!current())return;
      if(this.note?.documentId!==note.documentId||Boolean(this.note?.unavailable)!==Boolean(note.unavailable)){
        const check=this.guardEdits('notes');
        check();
        await this.slots.notes.editor?.flushPendingTransactions?.();
        if(!current())return;
        check();
      }
      this.applyNoteSelection(latest,note);
      await this.resumeEditor('notes');
    }catch(error){
      if(!current())return;
      if(this.slots.notes.parked)this.showResumeRetry('notes');
      this.status('未能同步本篇笔记：'+reason(error),true);
    }
  }
  private async switchNote(workspace:ReaderWorkspace,dialog:HTMLElement,current:()=>boolean,
    resolve:()=>Promise<string|null>,focusNew=false){
    const doc=this.element.ownerDocument,library=this.options.library;
    if(!current()||this.noteChanging||this.composingNote)throw Error('阅读资料已切换或仍在输入，请稍后重试。');
    const check=this.guardEdits('notes');
    check();
    this.noteChanging=true;++this.noteRevision;
    try{
      await this.slots.notes.editor?.flushPendingTransactions?.();
      check();
      if(!current())throw Error('笔记选择已失效。');
      const targetId=await resolve();
      check();
      if(!current())throw Error('笔记选择已失效。');
      const saved=await library.setNoteSelection!(workspace,targetId,()=>{check();return current();});
      if(saved.workspaceId!==workspace.workspaceId||saved.sourceDocumentId!==workspace.sourceDocumentId||saved.notesDocumentId!==workspace.notesDocumentId||
         readerNoteId(saved)!==(targetId??workspace.notesDocumentId))throw Error('未能核对所选笔记，请重新打开资料。');
      const selected=await this.readNoteSelection(saved);
      check();
      if(current()){
        this.closeDialog();this.applyNoteSelection(saved,selected,focusNew);
        this.status(selected.unavailable??('正在使用《'+selected.title+'》'),!!selected.unavailable);
      }
      // Other mounted views re-read native ownership, including split tabs of the same article.
      this.element.dispatchEvent(new doc.defaultView!.CustomEvent(this.noteChangedEvent,{bubbles:true,detail:workspace.sourceDocumentId}));
    }finally{
      this.noteChanging=false;
      if(this.dialog===dialog)void this.refreshNoteSelection();
    }
  }
  private newNotebook(initialMap?:NotebookMap){
    const library=this.options.library,workspace=this.workspace,note=this.note,work=this.options.workContext;
    if(!workspace||!note||this.dialog||this.reviewPanel||this.disposed||this.noteChanging||!this.visible()||
       !library.createNotebook||!library.setNoteSelection)return;
    const pdf=!this.documentActive,headings=pdf?[]:this.navigationHeadings;
    const selectedId=(this.activeTool==='maps'&&this.map?.notebookMapId)||this.ui?.activeAiMapDocumentId;
    const current=()=>!this.disposed&&this.dialog===dialog&&this.workspace===workspace&&pdf===!this.documentActive&&
      !this.composingNote&&(work?.isCurrentSource?.()??true);
    const dialog:HTMLElement=notebookDialog({
      document:this.element.ownerDocument,article:workspace.sourceTitle,current:note.title,
      storage:this.options.studyStorage,outline:outlineLines(headings),
      existing:library.listNotebooks?()=>library.listNotebooks!(workspace):undefined,
      initialMap,
      maps:()=>notebookMaps({library,workspace,pdf,workId:work?.workId,maps:this.options.workMaps,selectedId}),
      openAiMap:work&&this.options.workMaps&&(!pdf||this.pdfAiActive)?()=>void this.openDeepMap():undefined,
      submit:async(plan,created,remember)=>{
        await this.switchNote(workspace,dialog,current,async()=>{
          if(created)return created.documentId;
          if(!pdf)await this.slots.source.editor?.flushPendingTransactions?.();
          await work?.verifyMaterial?.();
          let entry;
          try{entry=await library.createNotebook!(workspace,plan,current);}
          catch(e){
            if(plan.kind==='outline'&&current())await this.refreshNavigation('source',false);
            throw e;
          }
          remember(entry);
          return entry.documentId;
        },true);
        if(initialMap&&!this.disposed&&this.note!==note&&this.workspace?.workspaceId===workspace.workspaceId){
          if(this.sourceMapView)await this.setViewMode('source-notes');
          else if(this.compact)this.closeCompactTools();
          else if(this.options.store.layout.mapExpanded)this.layout({mapExpanded:false});
        }
      },
      close:()=>{if(this.dialog===dialog&&!this.noteChanging)this.closeDialog();}
    });
    this.dialogFocus=this.query(initialMap?'[data-reader-map-notebook]':'[data-reader-notebook-new]');this.dialog=dialog;this.element.append(dialog);
    dialog.querySelector<HTMLElement>('[data-nb-kind][aria-pressed=true]')?.focus();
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
      listNotebooks:library.listNotebooks?()=>library.listNotebooks!(workspace):undefined,
      change:targetId=>this.switchNote(workspace,dialog,current,async()=>targetId)
    });
    this.dialogFocus=trigger;this.dialog=dialog;this.element.append(dialog);
    dialog.querySelector<HTMLElement>(library.listNotebooks?'[role=dialog]':'[data-reader-note-search]')?.focus();
    // Opening is local. Reconcile background changes without delaying the chooser.
    void this.refreshNoteSelection();
  }
  private get notesView(){return this.options.store.mode==='source-notes';}
  private get sourceMapView(){return this.options.store.mode==='source-map';}
  private get activeTool():ReaderTool{
    if(this.sourceMapView)return 'maps';
    if(!this.notesView&&this.guideView==='guide')return 'guide';
    return this.ui?.rightTab??'ai';
  }
  private get guideInNotes(){return this.notesView||this.guideView==='notes';}
  private get guideVisible(){return !this.sourceMapView&&(this.guideInNotes||this.activeTool==='guide');}
  private selectGuideView(view:GuideView){
    if(view===this.guideView)return;
    this.guideView=view;
    if(this.guidePreferenceError){this.storageError(this.guidePreferenceError);return;}
    void this.options.store.saveGuideView(this.guideScope,view).catch(error=>this.storageError(error));
  }
  private async moveGuide(){
    if(this.disposed||!this.ui)return;
    if(this.guideInNotes){
      if(this.notesView)await this.setViewMode('three-column');
      if(this.disposed||this.options.store.mode!=='three-column')return;
      this.openTool('guide');
      await this.revealRight();
    }else{
      this.selectGuideView('notes');
      if(this.singleSide)this.singleSide='notes';
      this.compactToolsOpen=false;
      this.applyLayout();
      if(this.ui.rightTab==='maps')this.map?.refresh();
      if(this.ui.rightTab==='materials')void this.pdf?.refreshMaterials();
    }
    if(!this.disposed)this.query('[data-reader-guide-move]').focus({preventScroll:true});
  }
  private placeGuide(){
    const above=this.guideInNotes;
    const host=this.query('[data-reader-notes-guide]');
    const panel=this.query('[data-reader-panel=guide]');
    // Keep the live editor hosts attached. Only the guide changes parents.
    const inPanel=host.parentElement===panel;
    if(inPanel===!above)return;
    if(above)this.query('[data-reader-notes-editor]').before(host);
    else panel.append(host);
    this.notesGuide?.setSideColumn(!above);
  }
  private get hiddenNotebook(){return this.sourceMapView&&this.documentActive;}
  private get cleanHiddenNote(){
    const notes=this.slots.notes;
    return this.hiddenNotebook&&notes.parked===true&&!notes.restoring&&!notes.editor&&!this.noteChanging&&!this.note?.unavailable;
  }
  private get documentActive(){return !this.pdf||this.pdf.mode==='document';}
  private get pdfAiActive(){return this.pdf?.mode==='pdf'&&!!this.options.pdfText&&!!this.options.workContext;}
  private materialChanged(mode:ReaderMaterialMode, previous:ReaderMaterialMode){
    if(this.disposed||!this.workspace)return;
    const document=mode==='document';
    this.renderSectionNote();
    this.notePin.hidden=!document||this.externalNote||!!this.note?.unavailable;
    this.query('[data-reader-source-editor]').hidden=!document;
    this.query('[data-reader-document-navigation]').hidden=!document;
    const reviews=this.element.querySelector<HTMLElement>('.reader-source-actions');if(reviews)reviews.hidden=mode==='loading';
    this.query('[data-reader-source-kind]').textContent=document?'思源文档':mode==='pdf'?'PDF 原页':this.pdf?.primaryOnly?'PDF':'当前资料';
    const shelfMark=this.element.querySelector<HTMLElement>('[data-reader-shelf-mark]');
    if(shelfMark)shelfMark.hidden=!document&&mode!=='pdf';
    const currentWorkRow=this.query<HTMLElement>('[data-reader-current-work-source]');if(currentWorkRow)currentWorkRow.hidden=!!this.pdf?.primaryOnly;
    this.query('[data-reader-source-title]').textContent=mode==='pdf'?this.pdf?.fileName??'PDF':this.workspace.sourceTitle;
    this.query('[data-reader-verify]').textContent=document?'检查保存状态':'检查笔记保存状态';
    if(previous!==mode){
      this.closeGuide();this.resetGuideTask();this.readyGuide=undefined;this.guideReady=false;this.notesGuide?.clear();void this.refreshGuideIndicator();
      this.bookPanel?.dispose();this.bookPanel=undefined;this.query('[data-reader-analyze-book]')?.setAttribute('aria-expanded','false');this.reviewPanel?.dispose();this.reviewPanel=undefined;
      this.aiPanel?.dispose();this.aiPanel=undefined;this.excerptButton?.remove();this.excerptButton=undefined;
    }
    if(previous==='pdf'&&mode!=='pdf'){
      this.pdfRange?.dispose();this.pdfRange=undefined;this.pdfRangeElement?.remove();this.pdfRangeElement=undefined;
    }
    if(mode==='pdf'&&this.slots.notes.parked)void this.refreshNoteSelection();
    if(this.pdfAiActive)this.preparePdfTools();
    this.map?.setDocumentActive(document);
    if(previous==='pdf'&&mode!=='pdf'){
      this.pdfChat?.dispose();this.pdfChat=undefined;this.pdfQuestions?.remove();this.pdfQuestions=undefined;
    }
    if(mode==='pdf'&&!this.pdfAiActive)this.addPdfQuestions();
    if(!document)this.setSourceExcerpt(null);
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
    if((this.notesView&&!this.placement?.external)||this.pdfRange||!this.workspace||!this.options.workContext||!this.options.pdfText)return;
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
    if(context.toggleSidebar){
      const toggle=this.element.ownerDocument.createElement('button');
      toggle.type='button';toggle.className='reader-button';toggle.dataset.toggleReaderSidebar='';
      toggle.textContent='独立显示阅读侧栏';
      toggle.onclick=()=>{try{context.toggleSidebar!();}catch(error){this.status(reason(error),true);}};
      this.query('.reader-toolbar-menu').prepend(toggle);
    }
    const ask=this.query('[data-reader-tab="ai"]');
    ask.innerHTML='<span>阅读</span>问答';
    ask.title='围绕当前资料提问。发送前可查看本轮资料范围。';
    ask.setAttribute('aria-label','阅读问答');
    this.query('[data-reader-switch-workspace]').title='切换阅读项目';
    const settings=this.options.openGenerationSettings;
    if(settings){
      const model=this.element.ownerDocument.createElement('button');
      model.type='button';model.className='reader-button';model.dataset.readerToolbarModel='';
      model.textContent='阅读模型';model.title='设置本项目的模型、思考力度与连接';
      model.setAttribute('aria-haspopup','dialog');
      model.onclick=()=>settings('map',model);
      this.query('.reader-view-modes').after(model);
    }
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
    const panel=this.query('[data-reader-panel="materials"]');panel.querySelector('h3')!.textContent='当前项目资料';
    const help=panel.querySelector<HTMLElement>('p')!;help.textContent='先读本项目内容，再按需引用其他资料。阅读笔记按每篇资料共享。';
    const list=this.element.ownerDocument.createElement('div');list.className='reader-work-material-overview';
    this.query('[data-reader-pdf-card]').after(list);
    const show=(materials:ReaderWorkMaterial[])=>{
      if(this.disposed)return;
      list.replaceChildren();
      for(const kind of ['internal','reference']){
      const heading=this.element.ownerDocument.createElement('h4');heading.textContent=kind==='internal'?'本项目资料':'已引用资料';list.append(heading);
      for(const material of materials.filter(m=>kind==='internal'?m.kind!=='reference':m.kind==='reference')){const b=this.element.ownerDocument.createElement('button');b.className='reader-button reader-source-result';b.textContent=material.title;if(material.documentId===this.workspace!.sourceDocumentId)b.dataset.readerCurrentWorkSource='';b.setAttribute('aria-pressed',String(material.documentId===this.workspace!.sourceDocumentId));b.onclick=()=>{void context.selectSource(material.documentId).catch(e=>this.status(reason(e),true));};list.append(b);}
      }
    };
    if(!context.loadMaterials)show(context.materials);
    else this.loadCatalog=()=>{
      this.loadCatalog=undefined;list.textContent='正在读取项目资料…';
      void context.loadMaterials!().then(show).catch(error=>{
        if(this.disposed)return;
        const retry=list.ownerDocument.createElement('button');
        retry.type='button';retry.className='reader-button';retry.textContent='重新读取';
        retry.onclick=load;list.replaceChildren(reason(error)+' ',retry);
      });
    };
    const load=this.loadCatalog??(()=>{});
  }
  private loadCatalog?:()=>void;
  private bookPanel?:ReaderArticleAnalysisPanel;
  private guidePanel?:ReaderStudyGuidePanel;private guideRevision=0;private guideReady=false;private guideRefreshRevision=0;private openCombinedReview?:()=>void;
  private notesGuide?:ReaderNotesGuide;
  private readyGuide?:{document:ReaderArticleDocument;analysis:ReaderDocumentAnalysisService;study:GuideSnapshot};
  private openExistingReview?:(task?:ReaderTaskTarget,saved?:ShelfReview)=>void;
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
    button.textContent='读完复习';button.setAttribute('aria-label','读完，开始复习');
    const explain=()=>{
      button.title=this.guideReady?'直接复习已备题卡。如需结合最新笔记重新出题，请打开复习选项。':scope.value==='combined'?'生成时将原文和《'+(this.note?.title??'阅读笔记')+'》中已写的正文发送给所选 Agent。只有模板时仅用原文。':'生成时只向所选 Agent 发送当前原文。';
      button.setAttribute('aria-haspopup',this.guideReady?'false':'dialog');
      button.setAttribute('aria-description',button.title);
    };
    this.refreshReviewEntry=explain;
    scope.onchange=explain;explain();
    const detail=doc.createElement('details'),summary=doc.createElement('summary'),sheet=doc.createElement('div');
    summary.title='复习选项';summary.setAttribute('aria-label',summary.title);
    summary.innerHTML='<svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 6h3m4 0h9M2 14h9m4 0h3"/><circle cx="7" cy="6" r="2"/><circle cx="13" cy="14" r="2"/></svg>';
    sheet.className='reader-review-options';sheet.append(label);
    detail.append(summary,sheet);footer.append(button,detail);
    const dismiss=(e:Event)=>{if(detail.open&&!detail.contains(e.target as Node)&&!(e.target as Element).closest?.('.reader-generation-dialog'))detail.open=false;};
    detail.onkeydown=e=>{if(e.key==='Escape'&&detail.open){e.stopPropagation();e.preventDefault();detail.open=false;summary.focus();}};
    doc.addEventListener('pointerdown',dismiss,true);doc.addEventListener('focusin',dismiss,true);
    this.cleanup.push(()=>{doc.removeEventListener('pointerdown',dismiss,true);doc.removeEventListener('focusin',dismiss,true);});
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
          ?service.agentPreference(work.workId).then(preference=>update(preference.agent,preference.conflict?'旧设置有两个模型，请选择本项目的阅读模型。':preference.unavailable?'阅读模型当前不可用':undefined))
          :service.preferredAgent?.(work.workId).then(choice=>update(choice))??update(null)
        ).catch(()=>update(null,'阅读模型暂时无法核对'));
      };
      sheet.append(settings,model);
    }
    this.query('.reader-source-tools').append(footer);
    const analysis=this.query<HTMLButtonElement>('[data-reader-analyze-book]');
    const saved=doc.createElement('button');saved.type='button';saved.className='reader-button';saved.textContent='已有题卡';saved.dataset.readerSavedReview='';
    const recall=this.element.querySelector<HTMLButtonElement>('[data-reading-desk]');
    if(recall){
      // Keep the chapter selector's width and a single review action strip.
      footer.insertBefore(recall,detail);sheet.prepend(saved);
    }else footer.insertBefore(saved,detail);
    // Opening a saved deck does not need the model directory or its connection.
    if(this.options.restoringReview)detail.ontoggle=()=>{
      if(detail.open){detail.ontoggle=null;this.refreshReviewModel?.();}
    };
    else this.refreshReviewModel?.();
    const open=(existingOnly=false,task?:ReaderTaskTarget,savedReview?:ShelfReview)=>{
      const workspace=this.workspace;
      if(!workspace||this.reviewPanel||this.dialog||!current())return;
      const pdfMode=this.pdfAiActive,activeService=service.forMaterial?.(pdfMode)??service;
      const sameReading=()=>current()&&this.workspace===workspace&&this.pdfAiActive===pdfMode;
      let selectedService=activeService;
      let locatedEvidence=false;
      const panel:ReaderReviewPanel=new ReaderReviewPanel({
        rated:this.desk?(card,known)=>{
          const row=this.recallEntry(card.question,[card.answer,card.quote].join('\n'),'全篇自测');
          void this.desk?.memory.rateChapter({...row,kind:'自测'},known).catch(e=>this.status(reason(e),true));
        }:undefined,
        host:this.element,workId:work.workId,workspace,service:activeService,autoGenerate:!existingOnly,savedReview,expectedOperationId:savedReview?.reviewOperationId??task?.operationId,prepareMaterial:()=>{this.reviewPanel?.dispose();this.reviewPanel=undefined;void this.openBookAnalysis(analysis).catch(e=>this.status(reason(e),true));},noteTitle:this.note?.title,isCurrent:sameReading,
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
          if (!(side==='notes'&&this.cleanHiddenNote)) {
            if (!slot.ready || !slot.editor) throw Error('编辑器尚未就绪，请稍后再定位。');
            await slot.editor.flushPendingTransactions?.();
          }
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
        resolveScope:savedReview?async isCurrent=>{
          if(!activeService.resumeSaved)throw Error('无法恢复这次复习。');
          await this.flushReviewEditors(!!savedReview.notesDocumentId);
          const resolved=await activeService.resumeSaved(savedReview,workspace,isCurrent);
          if(isCurrent())selectedService=resolved.service;
          return resolved;
        }:(task?!!task.notesDocumentId:scope.value==='combined')?async isCurrent=>{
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
          if(current()&&!locatedEvidence)(existingOnly?recall??saved:button).focus({preventScroll:true});
        }
      });
      this.reviewPanel=panel;
    };
    this.openCombinedReview=()=>{scope.value='combined';explain();open();};
    this.openExistingReview=(task,record)=>open(true,task,record);
    const generate=doc.createElement('button');
    generate.type='button';generate.className='reader-button';generate.textContent='按所选范围生成题卡';
    generate.title='使用当前阅读模型，可能产生新的模型请求';
    sheet.append(generate);
    generate.onclick=()=>{detail.open=false;if(this.guidePanel)this.closeGuide();open();};
    const review=(existingOnly:boolean)=>{
      if(!current()||this.reviewPanel||this.dialog)return;
      detail.open=false;
      if(this.guidePanel)this.closeGuide();
      if(existingOnly||!this.guideReady){open(existingOnly);return;}
      void this.openGuide(true);
    };
    button.onclick=()=>review(false);saved.onclick=()=>review(true);
  }
  private inlinePdf?:ReaderPdfWholePanel;
  private openPdfPreparation(){
    const service=this.options.pdfWhole,work=this.options.workContext,workspace=this.workspace;
    if(!this.guideVisible||!this.notesGuide||!service||!work||!workspace||!this.pdfAiActive)return;
    this.closeGuide();
    const tray=this.notesGuide.openInline('准备 PDF 导读'),doc=tray.ownerDocument;
    const header=doc.createElement('header'),title=doc.createElement('strong'),back=doc.createElement('button');
    title.textContent='准备 PDF 导读';
    back.type='button';back.className='reader-button';back.textContent=this.guideInNotes?'返回笔记':'返回导读';back.dataset.pdfGuideBack='';
    back.onclick=()=>this.closeGuide(true);
    header.append(title,back);
    const body=doc.createElement('div');tray.replaceChildren(header,body);
    const revision=this.guideRevision;
    const current=()=>!this.disposed&&revision===this.guideRevision&&this.workspace===workspace&&this.pdfAiActive&&this.guideVisible&&(work.isCurrentSource?.()??true);
    this.inlinePdf=new ReaderPdfWholePanel({element:body,service,workId:work.workId,sourceId:workspace.sourceDocumentId,current,
      prepareGuides:true,savedPage:()=>this.ui?.pdfPosition?.page,
      changed:()=>{if(current())this.map?.sourceScopeChanged();},
      openModel:button=>this.options.openGenerationSettings?.('review',button)});
    back.focus({preventScroll:true});void this.inlinePdf.activate();
  }
  private preparationRevision=0;
  private resetGuideTask(){
    ++this.preparationRevision;
    this.notesGuide?.resetTask();
  }
  private async prepareFromNotes(chapterId?:string,jobId?:string,change?:GuideChange){
    const workspace=this.workspace,work=this.options.workContext;
    if(!workspace||!work||this.disposed)return;
    const revision=++this.preparationRevision,pdf=this.pdfAiActive;
    const current=()=>!this.disposed&&this.workspace===workspace&&revision===this.preparationRevision&&
      this.pdfAiActive===pdf&&(work.isCurrentSource?.()??true);
    if(!current())return;
    if(this.pendingScroll.has('source')){
      const previousChapter=this.ui?.sourceChapterId;this.readScroll('source');
      if(previousChapter!==this.ui?.sourceChapterId)chapterId=undefined;
    }
    if(this.documentActive)await this.flushSource();
    if(!current())return;
    // The service re-reads the source, validates the active job and checks
    // the selected edition under its writer lock. Avoid a second preflight
    // over every completed batch just to make the same decision here.
    const open=change&&!pdf&&this.readyGuide;
    const material=open&&open.study.jobId===jobId&&open.document.workId===work.workId&&
      open.document.sourceDocumentId===workspace.sourceDocumentId?open:await this.guideMaterial();
    if(!current())return;
    if(!material){
      if(!change&&pdf&&this.guideVisible&&this.options.pdfWhole){this.openPdfPreparation();return;}
      throw Error(pdf?'请先在「整份资料」准备 PDF 正文，再生成导读。':'请先连接阅读服务，选择阅读模型。');
    }
    const {document,analysis}=material;
    if(change){
      try{await analysis.changeGuide(document,change);}
      catch(e){if(current())throw e;}
      return;
    }
    const snapshot=await analysis.study(document);if(!current())return;
    if(snapshot.jobId!==jobId){
      await this.refreshGuideIndicator(document);
      if(current())throw Error('导读记录已变化，已重新核对。请确认当前章节后再继续。');
      return;
    }
    const focus=chapterId&&snapshot.chapters.some(c=>c.id===chapterId)&&!snapshot.complete?{chapterId}:
      pdf?{page:this.ui?.pdfPosition?.page}:{chapterTitle:this.headingById.get(this.ui?.sourceChapterId??'')?.text};
    try{await prepareGuide(analysis,document,snapshot,focus,current,this.query('[data-notes-guide-open]'));}
    catch(e){if(current())throw e;}
  }
  private guideGraph?:GuideGraphPanel;
  private dropGraph(){
    this.guideGraph?.dispose();this.guideGraph=undefined;
    this.query('.reader-notes').inert=false;this.query('[data-reader-right]').inert=false;
  }
  private async closeGraph(){
    const panel=this.guideGraph;
    if(!panel)return true;
    try{await panel.flush();}
    catch(error){this.status(reason(error),true);return false;}
    if(this.disposed||this.guideGraph!==panel)return false;
    this.dropGraph();
    this.query<HTMLElement>('[data-notes-guide-map]')?.focus({preventScroll:true});
    return true;
  }
  private showGraph(value:GuideSelection|undefined,open:boolean){
    if(this.disposed)return;
    if(!value){if(this.guideGraph)this.dropGraph();return;}
    const work=this.options.workContext,sourceId=this.workspace?.sourceDocumentId;
    if(!work||!sourceId)return;
    if(open&&!this.guideGraph){
      this.guideGraph=new GuideGraphPanel({
        host:this.query('[data-reader-columns]'),storage:this.options.studyStorage,workId:work.workId,sourceId,
        locate:(heading,page)=>{
          if(heading&&this.documentActive)void this.selectChapter('source',heading);
          if(page&&this.pdfAiActive)this.pdf?.jump(page);
        },
        deep:this.options.workMaps?id=>void this.openDeepMap(id):undefined,
        close:()=>void this.closeGraph()
      });
      this.query('.reader-notes').inert=true;this.query('[data-reader-right]').inert=true;
    }
    void this.guideGraph?.update(value);
  }
  revealSavedReview(record:ShelfReview){
    const {workspace,options}=this;
    if(this.disposed||!workspace||options.workContext?.workId!==record.workId||
       options.workContext?.operationId!==record.operationId||workspace.workspaceId!==record.workspaceId||
       workspace.sourceDocumentId!==record.sourceId||this.pdfAiActive!==(record.kind==='pdf')||
       record.studyNotesDocumentId&&readerNoteId(workspace)!==record.studyNotesDocumentId||
       options.workContext.isCurrentSource?.()===false)throw Error('复习资料已变化，请刷新书架。');
    if(this.reviewPanel||this.dialog)throw Error('请先关闭当前面板，再继续复习。');
    this.openExistingReview?.(undefined,record);
    if(!this.reviewPanel)throw Error('复习面板暂不可用，请稍后重试。');
  }
  /** Reveal the existing result. Never reuse a generation button here. */
  async revealAiTask(task:ReaderTaskTarget){
    const {workspace,options}=this;
    if(this.disposed||!workspace||!this.ui||options.workContext?.workId!==task.workId||
      workspace.sourceDocumentId!==task.sourceId||task.workspaceId&&task.workspaceId!==workspace.workspaceId||
      (task.material==='pdf'?!this.pdfAiActive:!this.documentActive)||options.workContext.isCurrentSource?.()===false)
      throw Error('原任务的资料已变化，请在项目重新选择。');
    if(task.kind==='question'){
      await this.showQuestionPanel();
      this.ensureAi();
      if(!task.chatId||!task.operationId||!this.aiPanel)throw Error('原问答暂不可用。');
      await this.aiPanel.revealQuestion(task.chatId,task.operationId);
    }else if(task.kind==='review'){
      if(task.notesDocumentId&&task.notesDocumentId!==readerNoteId(workspace))
        throw Error('这套题卡关联另一篇笔记，请先切回原笔记。');
      this.openExistingReview?.(task);
    }else if(task.kind==='map'){
      if(!await this.closeGraph()||this.disposed)return;
      if(this.notesView)await this.setViewMode('source-map');
      if(this.disposed||this.notesView)return;
      await this.map?.flushAnnotations();
      if(this.disposed||options.workContext.isCurrentSource?.()===false)return;
      const refresh=this.activeTool==='maps'?this.map:undefined;
      this.persist({mapMode:'ai',...(task.mapDocumentId?{activeAiMapDocumentId:task.mapDocumentId}:{})});
      this.map?.selectTask(task.mapDocumentId);
      this.openTool('maps');await this.revealRight();this.ensureMap();
      refresh?.refresh();
    }else if(task.kind==='guide'){
      if(!this.sourceMapView&&!this.guideInNotes){this.openTool('guide');await this.revealRight();}
      await this.openGuide();
    }else{
      await this.openBookAnalysis(this.query('[data-reader-analyze-book]'));
    }
  }
  private async openDeepMap(id?:string){
    try{
      if(!await this.closeGraph()||this.disposed)return;
      if(id&&this.documentActive&&id!==this.ui?.sourceChapterId){
        await this.selectChapter('source',id);
        if(this.ui?.sourceChapterId!==id)return;
      }
      if(this.notesView)await this.setViewMode('source-map');
      if(this.disposed||this.notesView)return;
      await this.map?.flushAnnotations();
      if(this.disposed)return;
      const refresh=this.activeTool==='maps'&&this.ui?.mapMode!=='ai'?this.map:undefined;
      this.persist({mapMode:'ai'});
      this.openTool('maps');await this.revealRight();this.ensureMap();
      refresh?.refresh();
      this.map?.prepareGeneration(id?'chapter':'full-document');
    }catch(error){this.status(reason(error),true);}
  }
  /** User-requested, transient comparison. Do not fetch or send note contents. */
  private noteExcerpt(source:string,id:string){
    if(this.disposed||!this.documentActive||this.externalNote||this.note?.unavailable||this.composingNote||
       this.ui?.sourceChapterId!==source||this.navigation.notes.status!=='ready'||this.noteChanging)return;
    const matches=this.notesHeadings.filter(h=>h.sourceHeadingId===source);
    if(matches.length!==1||matches[0].id!==id)return;
    const heading=this.slots.notes.scroller?.querySelector<HTMLElement>('[data-node-id="'+id+'"]');
    if(!heading||heading.getAttribute(SOURCE_HEADING)!==source)return;
    for(let node=heading.nextElementSibling;node&&!node.matches('[data-type="NodeHeading"]');node=node.nextElementSibling){
      if(!node.matches('[data-type="NodeParagraph"]'))continue;
      const text=node.querySelector('[contenteditable=true]')?.textContent?.replace(/[\u200b\ufeff]/g,'').trim();
      if(text)return Array.from(text).slice(0,160).join('');
    }
  }
  private desk?:ReadingDesk;
  private place():ReadingPlace{
    const w=this.workspace!,chapter=this.ui?.sourceChapterId??'',page=this.ui?.pdfPosition?.page;
    return {book:w.sourceDocumentId,title:sample(w.sourceTitle,512),
      chapter:this.documentActive?chapter:page?'pdf-'+page:'',
      section:this.documentActive?sample(this.headingById.get(chapter)?.text??'',512):page?'第 '+page+' 页':'PDF'};
  }
  private recallEntry(question:string,answer:string,section:string,chapter?:string):DeskEntry{
    return {...this.place(),chapter:chapter??'',section:sample(section,512),topic:caption(question,140),
      kind:'导读',question:sample(question,640),quote:sample(answer,3200),thought:''};
  }
  private *searchable():Iterable<DeskEntry>{
    const place=this.place();
    if(this.documentActive)for(const h of this.navigationHeadings){
      yield {...place,chapter:h.id,section:'',topic:caption(h.text,150),kind:'原文',thought:'',quote:sample(h.text,3200),question:''};
    }
    for(const h of this.notesHeadings){
      yield {...place,chapter:h.sourceHeadingId??'',section:'',topic:caption(h.text,150),kind:'笔记',thought:'',
        quote:sample(h.excerpt||h.text,3200),question:'',jump:()=>void this.selectChapter('notes',h.id)};
    }
    const guide=this.notesGuide?.prepared;
    if(!guide)return;
    const bindings=this.documentActive?guideBindings(this.navigationHeadings,guide.chapters):undefined;
    for(const row of guide.chapters)for(const q of row.questions){
      yield this.recallEntry(q.question,[q.answer,...q.support.map(s=>s.quote)].join('\n'),row.title,bindings?.byGuide.get(row.id)?.id);
    }
  }
  private setupDesk(){
    const {studyStorage:storage,workContext:work,pluginName,workMaps:maps,ai}=this.options;
    if(!storage||!work||!isValidDocumentRootId(work.workId))return;
    const book=this.workspace!.sourceDocumentId,workId=work.workId;
    const current=()=>!this.disposed&&this.visible()&&!this.dialog&&!this.reviewPanel&&
      this.workspace?.sourceDocumentId===book&&(work.isCurrentSource?.()??true);
    const error=(e:unknown)=>{if(!this.disposed)this.status(reason(e),true);};
    const rooms=ai?.botRooms;
    let books=new Set(work.materials.map(m=>m.documentId));
    books.add(book);
    const desk=this.desk=new ReadingDesk({
      host:this.element,storage,work:workId,pluginName,current,place:()=>this.place(),allowed:()=>books,
      refreshBooks:work.loadMaterials?async()=>{
        const available=await work.loadMaterials!();
        if(!available.some(m=>m.documentId===book))throw Error('资料归属已变化，请重新打开。');
        books=new Set(available.map(m=>m.documentId));
      }:undefined,
      local:()=>this.searchable(),error,
      observeStatus:redraw=>{
        // Subscribe only on the "continue" page. Avoid polling the editor or
        // looking up progress nodes on each OCR event.
        const nodes=this.placement!.tools.querySelectorAll<HTMLElement>('[data-reader-study-progress],[data-reader-work-map-progress]');
        let pdf='';
        const render=()=>{
          const labels=[...nodes].filter(n=>!n.hidden).map(n=>n.textContent?.trim());
          redraw([pdf,...labels].filter(Boolean).join('  ·  '));
        };
        const Observer=this.element.ownerDocument.defaultView?.MutationObserver;
        const watcher=Observer&&new Observer(render);
        for(const node of nodes)watcher?.observe(node,{childList:true,characterData:true,subtree:true,attributes:true,attributeFilter:['hidden']});
        const unsubscribe=this.options.pdfWhole?.jobs?.subscribe(jobs=>{
          const row=jobs.find(r=>r.info.workId===workId&&r.info.sourceDocumentId===book);
          const state={queued:'排队中',running:'处理中',error:'待处理',paused:'已暂停'};
          pdf=row&&row.state!=='completed'?'PDF '+state[row.state]+' '+row.completed+' / '+row.info.pageCount+' 页':'';
          render();
        });
        render();
        return ()=>{watcher?.disconnect();unsubscribe?.();};
      },
      rooms:rooms?(active,signal)=>rooms(workId,active,signal,true):undefined,
      selection:()=>{
        const ex=this.documentActive?this.sourceExcerpt:null;
        if(ex?.documentId===book)return {...this.place(),anchor:ex.blockId,kind:'原文',topic:caption(ex.text,80),quote:sample(ex.text,3200),thought:'',question:''};
        const s=this.element.ownerDocument.getSelection();
        if(s&&!s.isCollapsed&&this.slots.notes.scroller?.contains(s.anchorNode)&&this.slots.notes.scroller.contains(s.focusNode)){
          const text=s.toString().trim();
          if(text)return {...this.place(),chapter:'',section:this.note?.title??'',kind:'笔记',topic:caption(text,80),quote:sample(text,3200),thought:'',question:''};
        }
      },
      searchMore:async(query,live)=>{
        const hits:DeskEntry[]=[],matches=readingMatcher(query);
        const check=(kind:'导图'|'问答',section:string,text:string)=>{
          const row:DeskEntry={...this.place(),chapter:'',section:sample(section,512),kind,topic:caption(text,100),quote:text,thought:'',question:''};
          if(matches(row))hits.push({...row,quote:sample(text,3200)});
        };
        if(ai){
          const state=await ai.state(workId);
          for(const chat of state.chats){
            if(!live())return [];
            if(chat.lifecycle==='deleted-local')continue;
            for(const answer of ai.localAnswers(chat.id,book))check('问答',chat.title,answer);
          }
        }
        if(maps&&live()){
          const list=await maps.list(workId);
          for(const m of list){
            if(!live())return [];
            if(m.sourceDocumentId!==book)continue;
            const saved=await maps.load(workId,m.mapDocumentId);
            if(!live())return [];
            if(saved.workId!==workId||saved.sourceDocumentId!==book||saved.mapDocumentId!==m.mapDocumentId)continue;
            const stack=[saved.tree];
            while(stack.length){
              const node=stack.pop()!;check('导图',m.title,node.text);stack.push(...node.children);
            }
            const snapshot=await maps.loadNotes?.(workId,m.mapDocumentId);
            if(snapshot?.sourceDocumentId===book&&snapshot.workId===workId&&snapshot.mapDocumentId===m.mapDocumentId)
              for(const n of snapshot.notes)check('导图',m.title+' · 我的想法',n.text);
          }
        }
        return hits;
      },
      jump:r=>{
        if(!current())return;
        if(r.book!==book){void work.selectSource(r.book).catch(error);return;}
        if(r.chapter.startsWith('pdf-')){
          if(!this.documentActive)this.pdf?.jump(Number(r.chapter.slice(4)));else error(Error('请切换到原 PDF 再定位。'));
        }else if(this.documentActive&&r.anchor){
          const id=r.anchor;
          void this.options.library.verifySourceBlock(book,id).then(async()=>{
            await this.slots.source.editor?.flushPendingTransactions?.();
            if(!current()||!this.documentActive)return;
            const slot=this.slots.source,node=slot.scroller?.querySelector<HTMLElement>('[data-node-id="'+id+'"]');
            if(node&&slot.scroller){
              slot.scroller.scrollTop+=node.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;
              this.capture('source');this.scheduleScroll();
            }else this.mountEditor('source',id);
          }).catch(error);
        }else if(this.documentActive&&this.headingById.has(r.chapter))void this.selectChapter('source',r.chapter);
        else error(Error('当前原文中找不到该章节，摘录已保留。'));
      },
      cards:this.options.reviews?()=>this.openExistingReview?.():undefined,
      write:this.options.library.saveReviewResponse?r=>this.writeRecall(r,current):undefined
    });
    const insert=(event:MouseEvent)=>{
      const target=event.target as HTMLElement;
      if(!target.closest?.('[data-reader-import-memory]'))return;
      const field=target.closest('.reader-annotation-editor')?.querySelector<HTMLTextAreaElement>('[data-map-note-text]');
      if(!field||field.disabled)return;
      desk.open(undefined,text=>{
        if(!field.isConnected||field.disabled||!current())return;
        const value=[field.value,text].filter(Boolean).join('\n\n');
        if(value.length>4000)throw Error('加上当前草稿超过 4000 字符，请先精简摘录。');
        field.value=value;field.dispatchEvent(new field.ownerDocument.defaultView!.Event('input'));
      });
    };
    const tools=this.placement!.tools;
    tools.dataset.readerMemory='';
    tools.addEventListener('click',insert);
    this.cleanup.push(()=>{desk.dispose();tools.removeEventListener('click',insert);});
  }
  private async writeRecall(row:ReadingItem,current:()=>boolean){
    const id=row.id,operationId=[id.slice(0,8),id.slice(8,12),id.slice(12,16),id.slice(16,20),id.slice(20,32)].join('-');
    const content=noteText(row);
    await this.previewExcerpt(row.book,row.chapter,content,operationId,current,async()=>{
      const saved=(await this.desk!.memory.list()).find(x=>x.id===id);
      if(!saved||noteText(saved)!==content)throw Error('记录已变化，请重新打开。');
    });
  }
  private async previewExcerpt(book:string,chapter:string,content:string,operationId:string,current:()=>boolean,
      verifyOrigin:()=>Promise<void>,excerpt?:ReaderExcerpt){
    const w=this.workspace!,note=this.note,library=this.options.library;
    if(!current()||!note||note.unavailable||book!==w.sourceDocumentId)throw Error('请先打开摘录对应的资料和笔记。');
    if(content.length>4000)throw Error('这条记录超过笔记单次写入长度，请先精简摘录。');
    await this.slots.notes.editor?.flushPendingTransactions?.();
    const headings=await library.notesOutline(w);
    if(!current()||this.workspace!==w||this.note!==note)return;
    if(!headings.length)headings.push({id:readerNoteId(w),text:'笔记末尾',sourceHeadingId:null});
    const selected=headings.find(h=>h.sourceHeadingId===chapter)?.id??(headings.length===1?headings[0].id:this.ui?.notesChapterId??null);
    const valid=():boolean=>!this.disposed&&this.visible()&&this.dialog===dialog&&this.workspace===w&&this.note===note&&
      (this.options.workContext?.isCurrentSource?.()??true);
    const verify=async()=>{
      await verifyOrigin();
      if(!valid())throw Error('记录或目标笔记已变化，请重新打开。');
    };
    this.dialogFocus=this.element.ownerDocument.activeElement as HTMLElement;
    const dialog:HTMLElement=readerAnswerDialog({document:this.element.ownerDocument,title:w.sourceTitle,noteTitle:note.title,headings,selected,
      purpose:excerpt?'excerpt':'memory',content,close:()=>this.closeDialog(),save:async headingId=>{
        await this.slots.notes.editor?.flushPendingTransactions?.();await verify();
        await library.saveReviewResponse!(w,headingId,{workId:this.options.workContext!.workId,cardIndex:0,operationId,content},valid,verify);
        if(valid()){
          this.slots.notes.editor?.reload(false);this.closeDialog();this.status('已写入阅读笔记');
          if(excerpt)this.noteTask(excerpt.text,excerpt.blockId);
        }
      }});
    this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
  }

  private addNotesGuide(){
    const noteHost=this.element.ownerDocument.createElement('div');noteHost.dataset.readerNotesGuide='';
    this.query('[data-reader-notes-editor]').before(noteHost);
    this.notesGuide=new ReaderNotesGuide({host:noteHost,
      reflect:this.desk?(host,chapter,q)=>{
        const seed=()=>{
          const h=this.documentActive?guideBindings(this.navigationHeadings,this.notesGuide?.prepared?.chapters??[]).byGuide.get(chapter.id):undefined;
          return this.recallEntry(q.question,[q.answer,...q.support.map(s=>s.quote)].join('\n'),chapter.title,h?.id);
        };
        const keep=host.ownerDocument.createElement('button');keep.type='button';keep.className='reader-button';
        keep.textContent='记想法 · 讨论';keep.onclick=()=>this.desk?.open(seed());host.append(keep);
        host.addEventListener('toggle',()=>{
          if(host.hasAttribute('open'))void this.desk?.coach(host,seed());
          else host.querySelector('[data-personal-prompt]')?.remove();
        });
      }:undefined,
      move:()=>void this.moveGuide(),
      graph:(value,open)=>this.showGraph(value,open),
      deep:this.options.workMaps?()=>void this.openDeepMap(this.documentActive?this.ui?.sourceChapterId??undefined:undefined):undefined,
      knowledge:{
        offline:!this.options.workContext,
        context:()=>({
          title:(this.documentActive?this.workspace?.sourceTitle:this.pdf?.fileName)??'当前资料',
          pdf:!this.documentActive,page:this.ui?.pdfPosition?.page,headings:this.navigationHeadings,notes:this.notesHeadings,
          currentId:this.ui?.sourceChapterId??null,
          noteAnchor:this.noteAnchor(this.ui?.sourceChapterId??'')?.id,
          sourceReady:this.navigation.source.status==='ready',
          noteReady:this.navigation.notes.status==='ready'&&!this.note?.unavailable&&!this.externalNote
        }),
        navigatePage:page=>{if(this.pdfAiActive)this.pdf?.jump(page);},
        excerpt:(source,id)=>this.noteExcerpt(source,id),
        navigate:(side,id,sourceId)=>{if(this.documentActive)void this.selectChapter(side,id,sourceId);}
      },
      prepare:(chapterId,jobId,change)=>this.prepareFromNotes(chapterId,jobId,change),
      settings:this.options.openGenerationSettings?b=>this.options.openGenerationSettings?.('review',b):undefined,
      connect:this.options.openConnectionSettings,
      pause:startedAt=>{
        const analysis=this.pdfAiActive?this.options.pdfWhole?.analysis:this.options.articleWhole?.analysis;
        const work=this.options.workContext;
        if(analysis&&work&&this.workspace)analysis.pauseSource(work.workId,this.workspace.sourceDocumentId,startedAt);
      },
      open:(review,chapterId)=>{this.closeGuide();void this.openGuide(review,chapterId);},
      writeNote:chapterId=>{void this.openGuideNote(chapterId);},
      refresh:()=>{void (async()=>{try{if(this.documentActive)await this.flushSource();await this.refreshGuideIndicator();}catch(e){if(!this.disposed)this.invalidateGuide(reason(e));}})();}});
    const source=this.query('[data-reader-source-editor]');
    const changed=()=>{if(!this.documentActive)return;this.closeGuide();this.invalidateGuide('原文有改动。刷新后可查看对应的导读。');};
    source.addEventListener('input',changed);this.cleanup.push(()=>{source.removeEventListener('input',changed);this.notesGuide?.dispose();});
  }
  private addAnalysisEntry(){
    const host=this.element.ownerDocument.createElement('div');host.dataset.readerAnalysisTools='';host.className='reader-analysis-tools';
    host.innerHTML='<div class="reader-analysis-bar"><button type="button" class="reader-button" data-reader-analyze-book aria-expanded="false">AI 全文分析</button><span class="reader-source-caption">问答 · 导图共用</span><button type="button" class="reader-button" data-reader-study-guide-open aria-expanded="false">章节导读 / 题卡</button><span class="reader-source-caption" data-reader-study-progress role="status"></span></div><div data-reader-analysis-body></div>';
    const fold=this.element.ownerDocument.createElement('details');fold.className='reader-analysis-entry';fold.innerHTML='<summary>分析与复习<span data-reader-background-label></span></summary>';
    fold.append(host.querySelector('.reader-analysis-bar')!);host.prepend(fold);
    this.query('[data-reader-right] > .reader-tabs').after(host);
    const trigger=host.querySelector<HTMLButtonElement>('[data-reader-analyze-book]')!;
    const guide=host.querySelector<HTMLButtonElement>('[data-reader-study-guide-open]')!;
    guide.onclick=()=>{
      if(this.guidePanel){this.closeGuide();return;}
      if(this.sourceMapView){void this.openGuide();return;}
      fold.open=false;
      if(!this.guideInNotes)this.openTool('guide');
      this.notesGuide?.showQuestions();
    };
    const work=this.options.workContext,workspace=this.workspace;if(work&&workspace){
      for(const analysis of [this.options.articleWhole?.analysis,this.options.pdfWhole?.analysis])if(analysis){let count=-1;this.cleanup.push(analysis.subscribeSource(work.workId,workspace.sourceDocumentId,(a,preview,published)=>{
        if(this.disposed||analysis!==(this.pdfAiActive?this.options.pdfWhole?.analysis:this.options.articleWhole?.analysis))return;
        if(work.isCurrentSource?.()===false)return;
        this.notesGuide?.progress(a);
        const status=host.querySelector('[data-reader-study-progress]')!;status.textContent=a.state==='running'?'后台分析 · '+(a.progress?.completed??0)+' / '+(a.progress?.total??'…'):a.state==='error'?'分析待处理':a.state==='paused'?'分析已暂停':'';
        fold.querySelector('[data-reader-background-label]')!.textContent=a.state==='running'?
          (a.progress?.priority??(a.progress?.phase==='merge'?'跨章节整合':'后台分析'))+' · '+(a.progress?.completed??0)+' / '+(a.progress?.total??'…'):status.textContent;
        if(published&&this.readyGuide?.analysis===analysis&&this.readyGuide.study.jobId===published.jobId&&
          this.documentActive&&this.visible()&&!this.element.ownerDocument.hidden){
          void this.refreshGuideIndicator(this.readyGuide.document,published);
          return;
        }
        if(a.state!=='running'||!a.guideChange&&a.progress?.phase==='section'&&count!==a.progress.completed&&a.progress.completed>0){count=a.progress?.completed??0;
          // Keep preparing in the background. A hidden workspace will recheck
          // the latest persisted guide once on reveal, not once per receipt.
          if(!this.visible()||this.element.ownerDocument.hidden){
            this.queuedGuide=undefined;
            ++this.guideRefreshRevision;
            this.guideDeferred=true;
            return;
          }
          if(a.state==='running'&&preview)this.queuePreview(preview);
          else void this.refreshGuideIndicator(preview);
        }
      }));}
      void this.refreshGuideIndicator();
    }
    trigger.onclick=()=>{this.closeGuide();if(this.bookPanel){this.bookPanel.dispose();this.bookPanel=undefined;trigger.setAttribute('aria-expanded','false');this.map?.sourceScopeChanged();return;}void this.openBookAnalysis(trigger).catch(e=>this.status(reason(e),true));};
  }
  private async openBookAnalysis(trigger:HTMLElement){
    this.closeGuide();
    if(this.notesView){
      if(this.pdfAiActive)this.openPdfPreparation();
      else await this.openGuide();
      return;
    }
    const work=this.options.workContext,workspace=this.workspace;if(!work||!workspace||this.disposed)return;
    if(this.activeTool==='guide'&&this.pdfAiActive){
      await this.revealRight();
      this.openPdfPreparation();return;
    }
    if(this.activeTool==='materials'||this.activeTool==='guide')this.openTool('maps');
    await this.revealRight();
    if(this.disposed)return;
    if(this.pdfAiActive){this.pdfRangeElement?.querySelector<HTMLButtonElement>('[data-pdf-mode="whole"]')?.click();this.pdfRangeElement?.querySelector<HTMLElement>('[data-whole-analyze]')?.focus();return;}
    if(!this.documentActive||this.bookPanel)return;
    if(!this.options.articleWhole)throw Error('请先在「'+bridgeSettingsPath+'」中连接阅读服务，再选择阅读模型。');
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
      // While browsing independently the active book and note may both
      // belong to another section. Bind this preview to the guide's ID.
      const guideTarget=!pdf&&!this.externalNote&&this.navigation.source.status==='ready'
        ?guideBindings(this.navigationHeadings,snapshot.chapters).byGuide.get(chapterId):undefined;
      const target=guideTarget?this.noteAnchor(guideTarget.id):undefined;
      const bound=target?headings.filter(h=>h.sourceHeadingId===target.id):[];
      const create=target&&!bound.length&&(!note.notebookKind||note.notebookKind==='outline')&&this.options.library.ensureSectionNote?target:undefined;
      const choice='create-section';
      const destinations=create?[{id:choice,text:'新建本节笔记 · '+create.text,sourceHeadingId:null},...headings]:headings;
      const selected=bound.length===1?bound[0].id:create?choice:
        headings.length===1&&!headings[0].sourceHeadingId?headings[0].id:
        pdf||note.linked?this.ui?.notesChapterId??null:null;
      const verify=async()=>{
        if(!current())throw Error('资料或笔记已切换，未继续写入。');
        const fresh=await this.guideMaterial(),latest=fresh?await fresh.analysis.study(fresh.document):null;
        if(!current()||!latest||latest.jobId!==snapshot.jobId||JSON.stringify(latest.chapters.find(c=>c.id===chapterId))!==JSON.stringify(chapter))throw Error('原文或章节导读已变化，请重新预览。');
      };
      this.dialogFocus=this.element.ownerDocument.activeElement as HTMLElement;
      const dialog=readerAnswerDialog({document:this.element.ownerDocument,title:workspace.sourceTitle,noteTitle:note.title,headings:destinations,purpose:'guide',content:response.content,selected,
        close:()=>{if(this.dialog===dialog)this.closeDialog();},save:async headingId=>{
          await this.slots.notes.editor?.flushPendingTransactions?.();await verify();
          const active=()=>current()&&this.dialog===dialog;
          if(headingId===choice){
            if(!create||!this.options.library.ensureSectionNote)throw Error('无法定位导读章节，请重新选择。');
            headingId=await this.options.library.ensureSectionNote(workspace,create,active);
            if(!active())return;
            await this.refreshNavigation('notes',false);
            await verify();
          }
          await this.options.library.saveGuideNote!(workspace,headingId,response,active,verify);
          if(!current())return;this.slots.notes.editor?.reload(false);this.closeDialog();this.status('导读已追加到《'+note.title+'》，可以接着写自己的理解。');
        }});
      this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
    }catch(e){if(current())this.status(reason(e),true);}
  }
  // Concurrent sections often complete in a burst. Publish one validated
  // preview, then read the newest one. A final/manual refresh supersedes both.
  private queuedGuide?:{next?:AnalysisDocument};
  private queuePreview(doc:AnalysisDocument){
    if(this.queuedGuide){this.queuedGuide.next=doc;return;}
    const task:{next?:AnalysisDocument}={};
    this.queuedGuide=task;
    void this.refreshGuideIndicator(doc,undefined,true).finally(()=>{
      if(this.queuedGuide!==task)return;
      this.queuedGuide=undefined;
      if(!this.disposed&&task.next)this.queuePreview(task.next);
    });
  }
  private guideDeferred=false;
  private invalidateGuide(message:string){
    this.queuedGuide=undefined;
    this.guideDeferred=false;
    this.resetGuideTask();
    ++this.guideRefreshRevision;
    this.readyGuide=undefined;this.guideReady=false;
    this.refreshReviewEntry?.();this.notesGuide?.clear(message);
  }
  private async refreshGuideIndicator(preview?:AnalysisDocument,published?:GuideSnapshot,queued=false){
    if(!queued)this.queuedGuide=undefined;
    const revision=++this.guideRefreshRevision,pdf=this.pdfAiActive;
    const work=this.options.workContext,workspace=this.workspace;
    if(!work||!workspace)return;
    // During a Work switch the editor is staged before its source is active.
    // Read the prepared guide only once the Work owns this view.
    this.guideDeferred=work.isCurrentSource?.()===false;
    if(this.guideDeferred)return;
    const analysis=pdf?this.options.pdfWhole?.analysis:this.options.articleWhole?.analysis;
    const same=preview&&preview.workId===this.options.workContext?.workId&&
      preview.sourceDocumentId===this.workspace?.sourceDocumentId&&pdf===('pages' in preview);
    try{
      const possible=same||!analysis?.mayHaveGuide||await analysis.mayHaveGuide(work.workId,workspace.sourceDocumentId,pdf);
      if(this.disposed||revision!==this.guideRefreshRevision)return;
      const article=possible&&!same&&!pdf&&this.documentActive&&analysis?.openArticleStudy
        ?await analysis.openArticleStudy(work.workId,workspace.sourceDocumentId):undefined;
      const material=article&&analysis?{document:article.document,analysis}:same&&analysis?{document:preview,analysis}:possible?await this.guideMaterial():null;
      if(this.disposed||revision!==this.guideRefreshRevision)return;
      const study=article?.study??(same&&published?published:!material?null:
        queued&&same&&material.analysis.previewStudy
          ?await material.analysis.previewStudy(material.document,this.notesGuide?.prepared)
          :await material.analysis.study(material.document));
      if(this.disposed||revision!==this.guideRefreshRevision||pdf!==this.pdfAiActive)return;
      if(work.isCurrentSource?.()===false){this.guideDeferred=true;return;}
      const ready=study?.chapters.filter(c=>c.ready&&c.questions.length).length??0;this.guideReady=ready>0;
      this.readyGuide=ready&&study&&material&&this.visible()&&!this.element.ownerDocument.hidden&&'analysisVersion' in material.document?
        {document:material.document,analysis:material.analysis,study}:undefined;
      if(material&&!preview)this.notesGuide?.progress(material.analysis.activity(material.document));
      this.notesGuide?.update(study,pdf?undefined:this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text);
      this.refreshReviewEntry?.();
      const button=this.query('[data-reader-study-guide-open]');if(button)button.textContent='章节导读 / 题卡'+(ready?' · '+ready+' 节已备':'');
    }catch{if(!this.disposed&&revision===this.guideRefreshRevision){this.invalidateGuide('导读暂未就绪，可准备或刷新。你的笔记仍可正常编辑。');}/* Opening the guide reports source/record validation errors in place. */}
  }
  private closeGuide(restore=false){
    ++this.guideRevision;
    this.inlinePdf?.dispose();this.inlinePdf=undefined;
    this.notesGuide?.closeInline(restore);
    this.guidePanel?.dispose();this.guidePanel=undefined;if(!this.bookPanel)this.query('[data-reader-analysis-body]')?.replaceChildren();this.element.classList.remove('reader-guide-open');this.placement?.guideChanged();this.query('[data-reader-study-guide-open]')?.setAttribute('aria-expanded','false');}
  private async openGuide(review=false,chapterId?:string){
    const workspace=this.workspace,work=this.options.workContext;if(!workspace||!work||this.disposed||this.guidePanel)return;
    const inline=this.guideVisible;
    if(inline&&!review){this.notesGuide?.showQuestions();return;}
    const revision=++this.guideRevision,pdf=this.pdfAiActive,current=()=>!this.disposed&&revision===this.guideRevision&&this.workspace===workspace&&this.pdfAiActive===pdf&&this.guideVisible===inline&&(work.isCurrentSource?.()??true);
    if(this.pendingScroll.has('source'))this.readScroll('source');
    if(!this.guideInNotes){
      if(!inline&&this.ui?.rightTab==='materials'){this.persist({rightTab:'ai'});this.applyLayout();}
      await this.revealRight();
      if(!current())return;
    }
    if(!inline){
      this.bookPanel?.dispose();this.bookPanel=undefined;this.query('[data-reader-analyze-book]').setAttribute('aria-expanded','false');
    }
    const host=inline?this.notesGuide!.openInline():this.query('[data-reader-analysis-body]');
    host.textContent=review?'正在打开题卡…':'正在打开导读…';
    try{
      const prepared=this.readyGuide;
      const live=prepared&&this.documentActive&&!pdf&&prepared.analysis===this.options.articleWhole?.analysis&&
        prepared.document.workId===work.workId&&prepared.document.sourceDocumentId===workspace.sourceDocumentId?prepared:undefined;
      if(!live&&this.documentActive)await this.flushSource();
      if(!current())return;
      const material=live??await this.guideMaterial();if(!current())return;
      if(!material)throw Error(pdf?'请先准备整份 PDF，取得正文后即可准备导读与题卡。':'请先连接阅读服务并选择阅读模型。');
      host.replaceChildren();
      if(!inline){
        this.element.classList.add('reader-guide-open');this.placement?.guideChanged();this.query('[data-reader-study-guide-open]').setAttribute('aria-expanded','true');
      }
      this.guidePanel=new ReaderStudyGuidePanel({host,inline,
        rated:this.desk?(card,known)=>{
          const q=card.question;
          const row=this.recallEntry(q.question,[q.answer,...q.support.map(s=>s.quote)].join('\n'),card.title,card.sourceId);
          void this.desk?.memory.rateChapter(row,known).catch(e=>this.status(reason(e),true));
        }:undefined,recall:this.notesGuide?.recall,openConnection:this.options.openConnectionSettings,document:material.document,analysis:material.analysis,review,chapterId,
        page:pdf?this.ui?.pdfPosition?.page:undefined,chapterTitle:pdf?undefined:this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text,
        initial:live?.study,beforeRecheck:()=>this.flushSource(),
        verified:study=>{
          if(!current()||!live||this.readyGuide!==live)return;
          if(!study.chapters.some(c=>c.ready&&c.questions.length)){
            this.invalidateGuide('本篇暂无已备题卡，请刷新导读。');return;
          }
          if(study.jobId!==live.study.jobId||study.revisions?.current!==live.study.revisions?.current||study.readyBatches!==live.study.readyBatches)
            this.notesGuide?.update(study,this.sourceHeadings.find(h=>h.id===this.ui?.sourceChapterId)?.text);
          live.study=study;
        },
        invalidated:()=>{
          if(current()&&live===this.readyGuide)this.invalidateGuide('资料或题卡暂时无法核实，请刷新导读。');
        },
        existing:this.openExistingReview?()=>{this.closeGuide();this.openExistingReview?.();}:undefined,
        writeNote:chapterId=>{void this.openGuideNote(chapterId);},
        close:()=>{this.closeGuide(true);if(!inline){this.query('[data-reader-study-guide-open]').focus();this.map?.resize();}},
        combined:this.openCombinedReview?()=>{this.closeGuide();this.openCombinedReview?.();}:undefined,
        openModel:b=>this.options.openGenerationSettings?.('review',b)});
      if(inline){
        const back=host.querySelector<HTMLElement>('[data-study-close]');
        if(back)back.textContent='返回导读';
        back?.focus({preventScroll:true});
      }
    }catch(e){
      if(!current())return;
      if(inline){this.closeGuide(true);this.notesGuide?.failed(e);}
      else{host.textContent=guideError(e);host.setAttribute('role','status');}
    }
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
      !this.note.unavailable && !this.composingNote && (this.slots.notes.ready||this.cleanHiddenNote);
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
    // A parked editor has already flushed, and a never-mounted one has no
    // edits. The review service still verifies the live note and its scope.
    if(!includesNotes||this.cleanHiddenNote)return sourceSave();
    const notes=this.slots.notes;
    if(!notes.ready||!notes.editor)throw Error('笔记编辑器尚未就绪，请稍后重试。');
    await waitForReaderSaves([sourceSave(),notes.editor.flushPendingTransactions?.()]);
  }
  setReturnAction(returnAction?:ReaderReturnAction):void{
    const context=this.options.workContext;
    if(this.disposed)return;
    if(!context){
      if(!this.articleReturn&&!returnAction)return;
      this.articleReturn=returnAction;
      const picker=this.query<HTMLButtonElement>('[data-reader-picker]');
      const label=returnAction?.label??(this.options.openShelf?'返回书架':'阅读首页');
      picker.title=picker.textContent=label;
      return;
    }
    this.workButtons.forEach(button=>button.remove());
    this.workButtons=readerWorkActionButtons(this.element,context,{
      returnAction,isCurrent:()=>!this.disposed&&(context.isCurrentSource?.()??true),
      beforeOpen:()=>waitForReaderSaves([this.prepareNavigation(),context.flushWorkState?.()]),onError:error=>this.status(reason(error),true),
    });
    const picker=this.query('[data-reader-picker]');
    const back=this.workButtons.find(button=>button.hasAttribute('data-reader-return'))
      ??(this.options.openShelf?picker:this.workButtons.find(button=>button.hasAttribute('data-reader-open-work-detail')))??picker;
    picker.classList.remove('reader-back');
    picker.hidden=!!returnAction&&returnAction.label===picker.textContent;
    back.classList.add('reader-back');
    this.query('.reader-toolbar').prepend(back);
    const todos=context.openWorkTodos&&this.workButtons.find(button=>button.hasAttribute('data-reader-open-work-tasks'));
    if(todos){
      todos.textContent=taskLabels.tasks;todos.title='查看当前项目的任务';todos.setAttribute('aria-haspopup','dialog');
      this.query('[data-reader-switch-workspace]').after(todos);
      this.bindSidebarTodos();
    }
    const project=returnAction?.showProject&&this.workButtons.find(button=>button.hasAttribute('data-reader-open-work-detail'));
    if(project){
      project.title='查看项目 · '+context.title;
      (todos||this.query('[data-reader-switch-workspace]')).after(project);
    }
    this.query('[data-reader-arrange]').after(...[...this.workButtons,picker].filter(button=>button!==back&&button!==todos&&button!==project));
  }
  private bindSidebarTodos(){
    if(!this.options.workContext?.openWorkTodos||!this.placement?.external)return;
    const work=this.query('[data-sidebar-work]');
    if(!work)return;
    const action=this.query<HTMLButtonElement>('[data-reader-open-work-tasks]');
    if(!action)return;
    let button=this.query<HTMLButtonElement>('[data-sidebar-todos]');
    if(!button){
      button=work.ownerDocument.createElement('button');
      button.type='button';button.dataset.sidebarTodos='';button.textContent=action.textContent;
      button.title=action.title;button.setAttribute('aria-haspopup','dialog');work.after(button);
    }
    button.onclick=action.onclick;
  }
  private async setViewMode(mode:ReaderViewMode){
    if(this.disposed||mode===this.options.store.mode)return;
    if(this.composingNote){this.status('请先完成当前中文输入，再切换布局。',true);return;}
    try{await this.prepareNavigation();if(this.disposed)return;
      if(this.guideGraph)this.dropGraph();
      if(mode==='source-map')this.persist({mapMode:'ai'});
      await this.options.store.setMode(mode);
    }catch(e){this.status(reason(e),true);}
  }
  private bind(){
    this.element.querySelectorAll<HTMLButtonElement>('[data-reader-view]').forEach(b=>b.onclick=()=>void this.setViewMode(b.dataset.readerView as ReaderViewMode));
    if(this.options.workContext&&(this.options.workMaps||this.options.ai||this.options.openModelChat||this.options.library.saveReviewResponse||this.options.workContext.addReadingTask))this.watchSourceSelection();
    const picker=this.query<HTMLButtonElement>('[data-reader-picker]');
    const {openShelf,workContext}=this.options;
    if(openShelf||workContext){
      picker.title=picker.textContent=openShelf?'返回书架':'选择阅读项目';
      picker.classList.remove('reader-home-link');
    }
    picker.onclick=async()=>{
      const origin=this.articleReturn;
      if(!openShelf&&!origin){this.options.openPicker();return;}
      const current=()=>!this.disposed&&this.articleReturn===origin&&this.visible()&&workContext?.isCurrentSource?.()!==false;
      if(picker.disabled||!current())return;
      picker.disabled=true;
      try{
        await waitForReaderSaves([this.prepareNavigation(),workContext?.flushWorkState?.()]);
        if(current()){
          if(origin)await origin.open(current);
          else await openShelf?.();
        }
      }catch(error){if(current())this.status(reason(error),true);}
      finally{picker.disabled=false;}
    };
    this.query('[data-reader-select-source]').onclick=()=>this.selectOriginal();
    this.query('[data-reader-switch-workspace]').onclick=()=>this.selectWorkspace();
    this.query('[data-reader-verify]').onclick=()=>void this.verify();
    const openActions=this.options.openActions;
    if(openActions){
      const menu=this.query('.reader-toolbar-menu');
      for(const [view,title] of [['tasks',aiTasksLabel],['actions','快捷操作']] as const){
        const button=menu.ownerDocument.createElement('button');
        button.type='button';button.className='reader-button';button.textContent=title;
        button.dataset.readerCenter=view;button.setAttribute('aria-haspopup','dialog');
        button.onclick=()=>openActions(view);
        menu.prepend(button);
      }
    }
    this.query('[data-reader-note-picker]').onclick=()=>this.chooseNote();
    this.query('[data-reader-notebook-new]').onclick=()=>this.newNotebook();
    const compact=this.query<HTMLButtonElement>('[data-reader-note-compact]');
    compact.onclick=()=>{
      const open=compact.getAttribute('aria-expanded')==='true'&&!this.options.store.layout.notesOutlineCollapsed;
      if(!open)this.menus?.compactNotes();
      this.layout({notesOutlineCollapsed:open});
      if(!open)void this.refreshNavigation('notes');
    };
    this.query('[data-reader-section-note]').onclick=()=>void this.openSectionNote();
    this.query('[data-reader-template]').onclick=()=>void this.openTemplate();
    this.query('[data-reader-source-navigation-refresh]').onclick=()=>void this.refreshNavigation('source');
    this.query('[data-reader-notes-navigation-refresh]').onclick=()=>void this.refreshNavigation('notes');
    this.query('[data-reader-structure]').onclick=()=>this.organizeNote();
    this.query('[data-reader-notes-outline-toggle]').onclick=()=>{const opening=this.options.store.layout.notesOutlineCollapsed;this.layout({notesOutlineCollapsed:!opening});if(opening)void this.refreshNavigation('notes');};
    this.query('[data-reader-sides]').onclick=event=>{
      const side=(event.target as HTMLElement).dataset.readerSide;
      if(!this.singleSide||side===this.singleSide||side!=='source'&&side!=='notes')return;
      if(this.composingNote){this.status('请先完成当前中文输入，再切换阅读内容。',true);return;}
      this.singleSide=side;
      this.applyLayout();
    };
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
    for(const button of tabs){
      button.onclick=()=>this.openTool(button.dataset.readerTab as ReaderTool);
      button.onkeydown=event=>{
        const rail=this.compact&&!this.compactToolsOpen;
        const visible=tabs.filter(tab=>!tab.hidden),index=visible.indexOf(button);
        if(index===-1)return;
        const keys:Record<string,number>={Home:0,End:visible.length-1,ArrowLeft:(index+visible.length-1)%visible.length,ArrowRight:(index+1)%visible.length};
        if(rail){keys.ArrowDown=keys.ArrowRight;keys.ArrowUp=keys.ArrowLeft;}
        const next=keys[event.key];if(next===undefined)return;
        event.preventDefault();if(!rail)visible[next].click();visible[next].focus();
      };
    }
    const more=this.query<HTMLDetailsElement>('.reader-toolbar-more'),summary=more.querySelector('summary')!;
    if(this.options.bookShelf)this.bindShelfButton(this.options.bookShelf);
    const arrangement=this.query('[data-reader-arrange]'),columns=this.query('[data-reader-columns]');
    // Keep the native caret/selection when the menu is opened with the mouse.
    more.onmousedown=event=>{
      if(event.button===0&&columns.contains(more.ownerDocument.activeElement)&&
          (summary.contains(event.target as Node)||arrangement.contains(event.target as Node)))event.preventDefault();
    };
    arrangement.onclick=event=>{
      const button=(event.target as Element).closest('button');
      if(!button||this.disposed)return;
      if(this.composingNote){this.status('请先完成当前中文输入，再调整布局。',true);return;}
      const {store}=this.options;
      if(button.hasAttribute('data-reader-layout-reset')){
        this.compactToolsOpen=false;
        void store.resetArrangement().catch(e=>this.storageError(e));
        return;
      }
      const index=Number(button.dataset.readerSwap),order=store.order;
      if(!order[index+1])return;
      [order[index],order[index+1]]=[order[index+1],order[index]];
      void store.updateOrder(order).catch(e=>this.storageError(e));
    };
    const closeMenu=()=>{
      if(more.contains(more.ownerDocument.activeElement))summary.focus({preventScroll:true});
      more.open=false;
    };
    this.query('.reader-toolbar-menu').addEventListener('click',event=>{
      if(more.open&&!arrangement.contains(event.target as Node)&&(event.target as Element).closest('button'))closeMenu();
    },true);
    const dismissMenu=(event:Event)=>{if(more.open&&!more.contains(event.target as Node))more.open=false;};
    const doc=this.element.ownerDocument;
    doc.addEventListener('pointerdown',dismissMenu,true);
    this.cleanup.push(()=>doc.removeEventListener('pointerdown',dismissMenu,true));
    const key=(event:KeyboardEvent)=>{
      if(!event.repeat)this.reportReading(true);
      if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||this.noteChanging)return;
      if(this.dialog)this.closeDialog();
      else if(more.open)closeMenu();
      else if(this.compact&&this.compactToolsOpen&&this.query('[data-reader-right]').contains(event.target as Node))this.closeCompactTools();
      else if(!this.options.store.layout.notesOutlineCollapsed)this.layout({notesOutlineCollapsed:true});
    };
    const outside=(event:Event)=>{this.reportReading(true);if(!compact.contains(event.target as Node)&&!this.element.querySelector('.reader-notes-toc')?.contains(event.target as Node)&&!this.options.store.layout.notesOutlineCollapsed)this.layout({notesOutlineCollapsed:true});};
    this.element.addEventListener('keydown',key);this.element.addEventListener('pointerdown',outside);this.cleanup.push(()=>this.element.removeEventListener('keydown',key),()=>this.element.removeEventListener('pointerdown',outside));
    this.element.querySelectorAll<HTMLElement>('[data-reader-divider]').forEach(divider=>this.bindDivider(divider));
  }
  private openTool(tab:ReaderTool){
    if(this.disposed||!this.ui)return;
    if(this.compact&&this.composingNote){this.status('请先完成当前中文输入，再打开工具。',true);return;}
    if(tab!==this.activeTool||this.element.classList.contains('reader-guide-open'))this.closeGuide();
    if((this.notesView&&!this.placement?.external)||(this.sourceMapView&&tab!=='maps')){void this.setViewMode('three-column').then(()=>{if(this.options.store.mode==='three-column')this.openTool(tab);});return;}
    const recheck=tab==='maps'&&this.activeTool!==tab?this.map:undefined;
    if(this.compact)this.compactToolsOpen=true;
    if(tab==='guide')this.selectGuideView('guide');
    else{
      if(this.guideView!=='notes')this.selectGuideView('tools');
      if(tab!==this.ui.rightTab)this.persist({rightTab:tab});
    }
    this.applyLayout();recheck?.refresh();
    if(tab==='materials')void this.pdf?.refreshMaterials();
  }
  async showQuestionPanel():Promise<void>{
    if(this.disposed||!this.ui)return;
    if(this.placement?.external){
      if(!this.sourceMapView)this.openTool('ai');
      return;
    }
    if(this.notesView||this.sourceMapView)await this.setViewMode('three-column');
    if(this.disposed||this.options.store.mode!=='three-column')return;
    this.openTool('ai');
    await this.revealRight();
  }
  private async revealRight(){
    if(this.placement?.externalColumn)return;
    if(this.compact){
      if(this.composingNote)return;
      if(!this.compactToolsOpen){this.compactToolsOpen=true;this.applyLayout();}
    }else if(this.options.store.layout.rightCollapsed){
      try{await this.options.store.updateLayout({rightCollapsed:false});}
      catch(error){this.storageError(error);}
    }
  }
  private closeCompactTools(){
    this.compactToolsOpen=false;
    this.applyLayout();
    this.query(`[data-reader-tab="${this.activeTool}"]`).focus({preventScroll:true});
  }
  private bindDivider(divider:HTMLElement){
    const right=divider.dataset.readerDivider==='right';
    this.cleanup.push(bindReadingDivider(divider,()=>{
      if(this.disposed||!this.ui||divider.hidden||divider.getAttribute('aria-disabled')==='true')return;
      const {store}=this.options,{mode,order}=store;
      const valid=()=>!this.disposed&&mode===store.mode&&order.join()===store.order.join()&&!divider.hidden&&divider.getAttribute('aria-disabled')!=='true';
      if(mode!=='three-column'){
        const pair=mode==='source-notes';
        const geometry=pair?sourceNotesGeometry(this.measuredWidth,store.notesView.ratio):sourceMapGeometry(this.measuredWidth,store.view.sourceMapRatio);
        return {value:pair?store.notesView.ratio:store.view.sourceMapRatio,min:pair?32:30,max:pair?68:65,unit:'%',step:1,
          pixelsPerUnit:(geometry.contentWidth-geometry.dividerWidth)/(order[0]==='source'?100:-100),
          commit:value=>{if(valid())void (pair?store.updateNotesRatio(value):store.updateView({sourceMapRatio:value})).catch(e=>this.storageError(e));}};
      }
      const g=this.threeColumnGeometry(this.measuredWidth);
      const readingWidth=g.sourceWidth+g.notesWidth;
      if(!readingWidth)return;
      // With tools in the middle, enlarging them shrinks both reading panes.
      // Only the last pane's share moves the tools' right edge.
      const toolsScale=order[0]==='tools'?1:order[2]==='tools'?-1:
        (order[2]==='source'?g.sourceWidth:g.notesWidth)/readingWidth;
      const readingScale=order.indexOf('source')<order.indexOf('notes')?1:-1;
      return right?{value:g.rightWidth,min:300,max:maxToolWidth(g),unit:'px',step:20,pixelsPerUnit:toolsScale,
        commit:value=>{if(valid())this.layout({rightWidth:value});}}:
        {value:store.layout.leftRatio,min:38,max:62,unit:'%',step:1,pixelsPerUnit:readingScale*readingWidth/100,
          commit:value=>{if(valid())this.layout({leftRatio:value});}};
    }));
  }
  /** Optional navigation reads never grant identity or creation authority. */
  // Native outline reads parse the same book as Protyle. Let the first
  // editable viewport and its final binding check finish before competing.
  private outlineGate?:Promise<void>;
  publishOutlines=()=>{};
  private initialSourceOutline?:ReaderOpening['initialSourceOutline'];
  private async refreshNavigation(side:NavigationSide,flush=true,initialOutline?:ReaderOpening['initialOutline']):Promise<boolean>{
    if(this.disposed||!this.workspace||(side==='source'&&!this.documentActive)||(side==='notes'&&this.note?.unavailable))return false;
    if(side==='notes')this.templateOpening=false;
    const state=this.navigation[side],generation=++state.generation;++this.chapterGeneration[side];state.status='loading';state.error='';this.renderOutlines();
    const current=()=>!this.disposed&&generation===state.generation;
    try {
      if(flush)await this.slots[side].editor?.flushPendingTransactions?.();if(!current())return false;
      if(this.outlineGate&&generation===1&&!flush){await this.outlineGate;if(!current())return false;}
      const first=side==='source'&&generation===1&&!flush?this.initialSourceOutline:undefined;
      if(side==='source')this.initialSourceOutline=undefined;
      const headings=side==='source'?await (first?.()??this.options.library.sourceOutline(this.workspace.sourceDocumentId)):await (initialOutline?.()??this.options.library.notesOutline(this.workspace));
      if(!current())return false;this.acceptNavigation(side,headings);return true;
    }catch(error){if(current()){state.status='error';state.error=reason(error);this.renderOutlines();}return false;}
  }
  private acceptNavigation(side:NavigationSide,headings:ReaderHeading[]|ReaderNotesHeading[]){
    if(this.disposed||!this.ui)return;
    const state=this.navigation[side];state.status='ready';state.error='';
    if(side==='source'){
      const items=headings as ReaderHeading[];
      const same=items.length===this.sourceHeadings.length&&items.every((h,i)=>{
        const prev=this.sourceHeadings[i];
        return prev.id===h.id&&prev.text===h.text&&prev.level===h.level&&prev.parentId===h.parentId;
      });
      if(!same){
        this.sourceHeadings=items;this.navigationHeadings=readingHierarchy(items);this.anchors=undefined;
        this.headingById.clear();
        for(const item of items)this.headingById.set(item.id,item);
      }
    }else{
      this.notesHeadings=headings as ReaderNotesHeading[];
      const binding=this.followedNote;
      if(binding&&binding.id===this.ui.notesChapterId){
        const matches=this.notesHeadings.filter(h=>h.sourceHeadingId===binding.sourceId);
        if(matches.length!==1||matches[0].id!==binding.id){
          this.followedNote=undefined;
          this.persist({notesChapterId:null});
        }
      }
    }
    const key=side==='source'?'sourceChapterId':'notesChapterId',selected=this.ui[key];
    // Only a successful complete read proves that a saved chapter no longer exists.
    if(selected&&!headings.some(h=>h.id===selected))this.persist({[key]:null});this.renderOutlines();
  }
  private structureCheck?:{source:ReaderHeading[];notes:ReaderNotesHeading[];needed:boolean};
  private needsStructureUpdate(){
    const source=this.sourceHeadings,notes=this.notesHeadings;
    if(this.structureCheck?.source!==source||this.structureCheck.notes!==notes)
      this.structureCheck={source,notes,needed:titleChanges(source,notes).length>0};
    return this.structureCheck.needed;
  }
  private renderOutlines(){
    if(!this.ui)return;
    const sourceState=this.navigation.source,notesState=this.navigation.notes;
    if(this.documentActive&&sourceState.status==='ready')this.notesGuide?.follow(this.headingById.get(this.ui.sourceChapterId??'')?.text);
    else this.notesGuide?.refreshOutline();
    this.renderSectionNote();
    this.menus?.sourceMenu(this.navigationHeadings,sourceState.status,this.ui.sourceChapterId);
    this.menus?.notesMenu(this.notesHeadings,notesState.status,this.ui.notesChapterId,this.options.store.layout.notesOutlineCollapsed);
    for(const side of ['source','notes'] as const){const state=this.navigation[side],notice=this.query(`[data-reader-${side}-navigation-status]`),button=this.query<HTMLButtonElement>(`[data-reader-${side}-navigation-refresh]`);
      notice.hidden=state.status!=='error';notice.textContent=state.status==='error'?'目录暂不可用：'+state.error+'。原文和笔记仍可阅读，请重试目录。':'';button.disabled=false;button.setAttribute('aria-busy',String(state.status==='loading'));
    }
    this.query('[data-reader-structure]').hidden=!this.options.library.previewNoteStructure||!this.options.library.applyNoteStructure||
      !!this.note?.linked||!!this.note?.unavailable||sourceState.status!=='ready'||notesState.status!=='ready'||
      !this.needsStructureUpdate();
    this.query<HTMLButtonElement>('[data-reader-template]').disabled=this.templateOpening||!!this.note?.unavailable||notesState.status!=='ready';this.renderToc();this.pdf?.refreshCitation();
    this.map?.sourceScopeChanged();
  }
  private anchors?:Map<string,ReaderHeading>;
  private noteAnchor(sourceId:string){
    if(this.note?.notebookKind!=='outline')return this.headingById.get(sourceId);
    return (this.anchors??=chapterAnchors(this.navigationHeadings)).get(sourceId);
  }
  private renderSectionNote(){
    const button=this.query<HTMLButtonElement>('[data-reader-section-note]');
    const sourceId=this.ui?.sourceChapterId,heading=this.noteAnchor(sourceId??'');
    button.hidden=!this.options.library.ensureSectionNote||!heading||!this.documentActive||!this.note||!!this.note.unavailable||this.externalNote;
    if(!heading||button.hidden)return;
    const exists=this.notesHeadings.some(n=>n.sourceHeadingId===heading.id);
    button.textContent=this.sectionOpening?'定位中…':exists?(sourceId!==heading.id?'本章笔记':'本节笔记'):'记本节';
    button.title=(exists?'打开':'在当前笔记末尾创建')+'「'+heading.text+'」的笔记';
    button.disabled=this.sectionOpening||this.navigation.notes.status!=='ready'||this.navigation.source.status!=='ready';
  }
  private async openSectionNote(){
    if(this.pendingScroll.has('source'))this.readScroll('source');
    const workspace=this.workspace,library=this.options.library,editor=this.slots.notes.editor;
    const sourceId=this.ui?.sourceChapterId,heading=this.noteAnchor(sourceId??'');
    if(this.sectionOpening||!workspace||!editor||!heading||!library.ensureSectionNote)return;
    const revision=++this.followRevision;
    const current=()=>!this.disposed&&workspace===this.workspace&&this.documentActive&&!this.sourceMapView&&
      this.navigation.source.status==='ready'&&this.navigation.notes.status==='ready'&&
      this.ui?.sourceChapterId===sourceId&&this.noteAnchor(sourceId??'')?.id===heading.id&&this.headingById.get(heading.id)?.text===heading.text&&
      !this.noteChanging&&!this.note?.unavailable&&!this.externalNote&&!this.composingNote&&
      this.followRevision===revision&&!this.dialog&&(this.options.workContext?.isCurrentSource?.()??true);
    const safe=()=>current()&&this.slots.notes.ready&&editor===this.slots.notes.editor;
    if(!safe())return;
    this.sectionOpening=true;this.renderSectionNote();
    try{
      await editor.flushPendingTransactions?.();
      await this.slots.source.editor?.flushPendingTransactions?.();
      if(!safe())return;
      const id=await library.ensureSectionNote(workspace,heading,safe);
      if(!safe())return;
      const fresh=await library.notesOutline(workspace);
      if(!safe())return;
      const matches=fresh.filter(n=>n.sourceHeadingId===heading.id);
      if(matches.length!==1||matches[0].id!==id)throw Error('本节的笔记关联已变化，请刷新目录。');
      this.acceptNavigation('notes',fresh);
      this.persist({notesChapterId:id,notesPosition:{blockId:id,offset:0,scrollTop:0}});
      this.followedNote={id,sourceId:heading.id};
      this.layout({notesOutlineCollapsed:true});this.renderOutlines();
      const block=()=>this.slots.notes.scroller?.querySelector<HTMLElement>('[data-node-id="'+id+'"]');
      const focus=()=>{
        if(!current())return;
        const title=block(),line=title?.nextElementSibling;
        if(!title||title.getAttribute(SOURCE_HEADING)!==heading.id)return;
        // Never put the caret inside a legacy heading or an unrelated block.
        const edit=line?.matches('[data-type="NodeParagraph"]')?line.querySelector<HTMLElement>('[contenteditable=true]'):undefined;
        const scroll=this.slots.notes.scroller!;
        scroll.scrollTop+=title.getBoundingClientRect().top-scroll.getBoundingClientRect().top-8;
        if(edit){
          const doc=edit.ownerDocument,range=doc.createRange(),selection=doc.getSelection();
          edit.focus({preventScroll:true});range.selectNodeContents(edit);range.collapse(false);
          selection?.removeAllRanges();selection?.addRange(range);
        }
        this.capture('notes');
      };
      if(block())focus();
      else this.mountEditor('notes',id,focus);
    }catch(e){if(current())this.status(reason(e),true);}
    finally{this.sectionOpening=false;if(!this.disposed)this.renderSectionNote();}
  }
  private renderToc(){if(!this.ui)return;const heading=this.notesHeadings.find(h=>h.id===this.ui!.notesChapterId),state=this.navigation.notes;this.query('[data-reader-notes-outline-toggle]').textContent=state.status==='loading'?'目录 · 正在读取…':state.status==='error'?'目录 · 暂不可用（点击重试）':`目录 · ${heading?heading.text+' · ':''}${this.notesHeadings.length} 节`;}
  /** Only move native notes with a single source-block binding. Scrolling a
   * mounted heading is cheap. A partial editor is replaced only after its
   * pending input is flushed and the matching block is reverified. */
  private async alignNote(sourceId:string){
    const revision=++this.followRevision,workspace=this.workspace,slot=this.slots.notes;
    const editor=slot.editor,action=this.chapterGeneration.notes;
    const safe=()=>!this.disposed&&revision===this.followRevision&&workspace===this.workspace&&
      this.ui?.sourceChapterId===sourceId&&this.documentActive&&!this.sourceMapView&&
      !this.pinNotes&&!this.composingNote&&!this.noteChanging&&!this.externalNote&&!this.note?.unavailable&&
      !this.dialog&&action===this.chapterGeneration.notes&&editor===this.slots.notes.editor&&
      this.navigation.notes.status==='ready'&&this.navigation.source.status==='ready'&&
      !this.query('[data-reader-notes-editor]').contains(this.element.ownerDocument.activeElement);
    if(!safe()||!workspace||!editor||!slot.ready)return;
    const anchor=this.noteAnchor(sourceId)?.id;
    if(!anchor)return;
    const matches=this.notesHeadings.filter(h=>h.sourceHeadingId===anchor);
    if(matches.length!==1)return;
    const id=matches[0].id;
    const node=()=>slot.scroller?.querySelector<HTMLElement>('[data-node-id="'+id+'"]');
    const check=this.guardEdits('notes');
    try{
      check();
      if(node()?.getAttribute(SOURCE_HEADING)!==anchor){
        await editor.flushPendingTransactions?.();if(!safe())return;
        check();
        const fresh=await this.options.library.notesOutline(workspace);
        if(!safe())return;
        check();
        const exact=fresh.filter(h=>h.sourceHeadingId===anchor);
        if(exact.length!==1||exact[0].id!==id)return;
        this.notesHeadings=fresh;
      }
      const target=node();
      if(target&&slot.scroller){
        slot.scroller.scrollTop+=target.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;
        this.capture('notes');
      }else{
        this.ui!.notesPosition={blockId:id,offset:0,scrollTop:0};
        this.mountEditor('notes',id);
      }
      this.followedNote={sourceId:anchor,id};
      this.persist({notesChapterId:id,notesPosition:this.ui!.notesPosition});
      this.menus?.notesMenu(this.notesHeadings,'ready',id,this.options.store.layout.notesOutlineCollapsed);
      this.renderToc();
    }catch(e){if(safe())this.status('笔记未能跟随原文，'+reason(e),true);}
  }
  private async selectChapter(side:NavigationSide,id:string,sourceId?:string){
    ++this.followRevision;
    const check=this.guardEdits(side);
    try{check();}catch(error){this.status(reason(error),true);return;}
    const reading=this.refreshNavigation(side),generation=this.chapterGeneration[side];
    if(!await reading||this.disposed||generation!==this.chapterGeneration[side])return;
    try{check();}catch(error){this.status(reason(error),true);return;}
    const anchor=sourceId&&this.noteAnchor(sourceId)?.id;
    if(sourceId&&(!anchor||!this.documentActive||this.externalNote||this.ui?.sourceChapterId!==sourceId||
      this.navigation.source.status!=='ready'||!this.headingById.has(sourceId)||
      this.notesHeadings.filter(note=>note.sourceHeadingId===anchor).length!==1||
      !this.notesHeadings.some(note=>note.id===id&&note.sourceHeadingId===anchor))){
      this.status('本节与笔记的关联已变化，请重新选择。',true);return;
    }
    const headings=side==='source'?this.sourceHeadings:this.notesHeadings;
    if(!headings.some(h=>h.id===id)){this.status('该章节已不存在或不再属于当前文档，未跳到同名章节。',true);return;}
    const current=()=>!this.disposed&&generation===this.chapterGeneration[side];
    // A paged-out chapter needs one more native save. Keep the old position
    // and the chapter list available until the jump actually succeeds.
    try{if(!await this.visitBlock(side,id,current)||!current())return;}
    catch(error){if(current())this.status(reason(error),true);return;}
    if(side==='notes')this.followedNote=undefined;else this.setSourceExcerpt(null);
    this.persist(side==='source'?{sourceChapterId:id,sourcePosition:this.ui!.sourcePosition}
      :{notesChapterId:id,notesPosition:this.ui!.notesPosition});
    this.renderOutlines();
    if(side==='source'){
      this.focusReading(this.sourceHeadings.find(h=>h.id===id)?.text);
      void this.alignNote(id);
    }else this.layout({notesOutlineCollapsed:true});
  }
  private async visitBlock(side:NavigationSide,id:string,current:()=>boolean,savePosition=false){
    const slot=this.slots[side],generation=slot.generation;
    const scroll=()=>{
      const body=slot.scroller,node=body?.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
      if(!body||!node)return false;
      body.scrollTop+=node.getBoundingClientRect().top-body.getBoundingClientRect().top;
      this.capture(side);
      if(savePosition)this.scheduleScroll();
      return true;
    };
    const check=this.guardEdits(side);
    check();
    if(scroll())return true;
    await slot.editor?.flushPendingTransactions?.();
    if(this.disposed||this.slots[side]!==slot||slot.generation!==generation||!current())return;
    check();
    // Native pagination can fill the missing block while edits are saving.
    // Reuse that editor and its selection/undo history whenever possible.
    if(!scroll()){
      this.mountEditor(side,id);
      // Native pagination can outlive this tab. Keep the verified destination
      // until the editor can report the actual paragraph and offset.
      this.ui![side==='source'?'sourcePosition':'notesPosition']={blockId:id,offset:0,scrollTop:0};
      if(savePosition)this.scheduleScroll();
    }
    return true;
  }
  private mountEditor(side:'source'|'notes',blockId?:string,afterReady?:()=>void,resume=false){if(this.disposed||!this.workspace||!this.ui)return;const slot=this.slots[side],generation={};slot.generation=generation;slot.removeScroll?.();if(slot.editor)this.destroyEditor(slot.editor);slot.editor=undefined;slot.ready=false;slot.scroller=undefined;
    slot.resumeAnchor=undefined;
    slot.edited=slot.unmeasured=slot.parked=slot.restoring=slot.restorePending=false;
    // One host per instance. A late native teardown or resize must never see
    // the next chapter's controls, or hold a reference back to this tab.
    const shell=this.query(`[data-reader-${side}-editor]`);
    const host=shell.ownerDocument.createElement('div');
    host.dataset.readerNative='';shell.replaceChildren(host);
    const rootId=side==='source'?this.workspace.sourceDocumentId:readerNoteId(this.workspace);
    // The verified root bounds SiYuan's scroll request. Never start a
    // separate editor on either endpoint of the previous window.
    const range=resume&&blockId?takeReadingWindow(this.options.store.readingWindowOwner,rootId,blockId):undefined;
    const ready=editorReadyHandler(loaded=>{
      const native=loaded as ReaderEditor;if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}
      queueMicrotask(()=>{finishEmbeddedBody(native);if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}slot.ready=true;slot.scroller=native.protyle.contentElement??host.querySelector<HTMLElement>('.protyle-content')??undefined;
        if(range&&blockId&&!slot.scroller?.querySelector('.protyle-wysiwyg > [data-node-id="'+blockId+'"]')){
          // Edits can invalidate the window. It has already been consumed.
          this.mountEditor(side,blockId,afterReady,true);return;
        }
        if(slot.scroller){
          if(!blockId||resume){
            // A global view change or a quick tab switch can hide the editor
            // while the host is loading its first block.
            if(this.canMeasure(side))this.restore(side);
            else slot.restorePending=true;
          }
          else{
            // cb-get-context fills the window around the block but does not
            // scroll an embedded Protyle to it. Move only this editor.
            const target=slot.scroller.querySelector<HTMLElement>('[data-node-id="'+blockId+'"]');
            if(target)slot.scroller.scrollTop+=target.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;
          }
          const onScroll=()=>{
            if(this.disposed)return;
            if(!this.wasVisible)return;
            slot.unmeasured=true;this.pendingScroll.add(side);this.scheduleScroll();
          };
          slot.scroller.addEventListener('scroll',onScroll,{passive:true});
          slot.removeScroll=()=>{this.pendingScroll.delete(side);slot.scroller?.removeEventListener('scroll',onScroll);};}
        if(this.slots.source.ready&&(this.slots.notes.ready||this.slots.notes.parked||this.note?.unavailable))this.finishEditors();
        if(side==='notes'){
          this.pdf?.refreshCitation();
          if(!blockId&&slot.scroller)this.firstQuoteHint(slot.scroller);
        }
        this.resize();afterReady?.();
        if(this.inactiveElapsed&&slot.generation===generation)void this.parkEditor(side,this.visibilityEpoch);
      });
    });
    const editor=createEmbeddedEditor(host,()=>this.options.createProtyle(host,{blockId:range?rootId:blockId??rootId,rootId,
      ...(range?{scrollAttr:range}:{}),action:range?['cb-get-rootscroll']:blockId?['cb-get-context']:[],render:{title:false,breadcrumb:false,gutter:true,scroll:true},after:ready.after}));
    this.detachEditor.set(editor,ready.detach);
    if(this.disposed||slot.generation!==generation){this.destroyEditor(editor);return;}slot.editor=editor;this.options.custom.editors.push(editor);
  }
  private destroyEditor(editor:ReaderEditor,flushed=false){
    if(this.destroyed.has(editor))return;
    this.destroyed.add(editor);
    finishEmbeddedBody(editor);
    releaseEmbeddedDrag(editor);
    this.detachEditor.get(editor)?.();
    this.detachEditor.delete(editor);
    this.options.custom.editors=this.options.custom.editors.filter(item=>item!==editor);
    // A native document-level listener can hold the first wysiwyg or its
    // Protyle after destroy. Only retire the content owned by this instance,
    // never a replacement, another split, or a still-live editor on failure.
    const content=editor.protyle?.contentElement;
    const host=content?.parentElement;
    const owned=host?.hasAttribute('data-reader-native')&&this.element.contains(host);
    if(owned&&host&&content&&editor.protyle.element===host&&
        typeof editor.protyle.getInstance==='function'&&host.classList.contains('protyle')){
      host.remove();
      queueMicrotask(retireClosedEditor.bind(null,editor,host,content,this.options.onError,flushed));
      return;
    }
    const body=owned?content?.querySelector(':scope > .protyle-wysiwyg'):null;
    try{
      editor.destroy();
      if(owned&&host&&content&&content.parentElement===host&&this.element.contains(host)){
        if(body?.parentElement===content)body.replaceChildren();
        content.remove();
        if(this.disposed)host.remove();
      }
    }catch(error){this.options.onError(error);}
  }
  private restore(side:NavigationSide){
    const slot=this.slots[side],anchor=this.ui?.[side==='source'?'sourcePosition':'notesPosition'];
    if(slot.scroller&&anchor)slot.resumeAnchor=restoreReadingAnchor(slot.scroller,anchor);
  }
  private settleResume(slot:EditorSlot){
    if(slot.scroller&&slot.resumeAnchor)slot.resumeAnchor=restoreReadingAnchor(slot.scroller,slot.resumeAnchor,true);
  }
  private canMeasure(side:NavigationSide){
    return (side==='source'?this.documentActive:!this.sourceMapView)&&this.visible()&&!this.element.ownerDocument.hidden;
  }
  private capture(side:NavigationSide){
    const slot=this.slots[side];
    if(!this.ui||!slot.ready||!slot.scroller||slot.restorePending||!this.canMeasure(side))return;
    this.settleResume(slot);
    const point=readingAnchor(slot.scroller);
    slot.unmeasured=false;
    if(point.node&&point.anchor.blockId&&this.workspace)rememberReadingWindow(this.options.store.readingWindowOwner,
      side==='source'?this.workspace.sourceDocumentId:readerNoteId(this.workspace),point.node);
    this.ui[side==='source'?'sourcePosition':'notesPosition']=point.anchor;
    return point;
  }
  /** Keep the scroll event cheap. Only read geometry at rest, on navigation
   * or immediately before an action that depends on the current chapter. */
  private readScroll(side:NavigationSide){
    const moved=this.pendingScroll.delete(side);
    const previous=this.ui?.sourcePosition;
    const point=this.capture(side);
    if(!point||!moved||side!=='source'||!this.documentActive||!this.ui||this.navigation.source.status!=='ready'||
      !previous||sameReadingAnchor(this.ui.sourcePosition,previous)||!this.sourceHeadings.length)return;
    const scroller=this.slots.source.scroller;
    if(!scroller||!scroller.clientHeight)return;
    const chapter=visibleChapter(scroller,point,this.headingById);
    // With partial Protyle loads the preceding heading can be outside the DOM.
    // Do not borrow another document's heading or infer one by its title.
    if(!chapter||chapter.id===this.ui.sourceChapterId)return;
    this.ui.sourceChapterId=chapter.id;this.renderSectionNote();
    this.menus?.sourceMenu(this.navigationHeadings,'ready',chapter.id);
    this.notesGuide?.follow(chapter.text);
    this.focusReading(chapter.text);
    void this.alignNote(chapter.id);
    this.map?.sourceScopeChanged();
  }
  private focusReading(title?:string){
    const work=this.options.workContext,sourceId=this.workspace?.sourceDocumentId;
    if(title&&work&&sourceId&&this.documentActive&&!this.pdfAiActive){
      this.options.articleWhole?.analysis.prioritizeSource?.(work.workId,sourceId,title);
    }
  }
  private scrollState(){
    // Closing one split must not undo a sibling's progress on the other side.
    const {sourcePosition,sourceChapterId,notesPosition}=this.ui!,before=this.submittedUi!;
    const changed:Partial<ReaderWorkspaceUi>={};
    if(sourceChapterId!==before.sourceChapterId||!sameReadingAnchor(sourcePosition,before.sourcePosition)){
      changed.sourcePosition=sourcePosition;
      changed.sourceChapterId=sourceChapterId;
    }
    if(!sameReadingAnchor(notesPosition,before.notesPosition))changed.notesPosition=notesPosition;
    return changed;
  }
  private writeUi(patch:Partial<ReaderWorkspaceUi>){
    Object.assign(this.submittedUi!,patch);
    return this.options.store.updateWorkspace(this.workspace!.workspaceId,patch);
  }
  private scheduleScroll(){
    clearTimeout(this.scrollTimer);
    this.scrollTimer=setTimeout(()=>{
      this.scrollTimer=undefined;
      if(!this.ui||this.disposed)return;
      for(const side of this.pendingScroll)this.readScroll(side);
      this.reportReading(true);
      this.persist(this.scrollState());
    },180);
  }
  private persist(patch:Partial<ReaderWorkspaceUi>){
    if(!this.ui||!this.workspace||!Object.keys(patch).length)return;
    this.ui={...this.ui,...patch};this.options.workContext?.onUiChange(patch);
    void this.writeUi(patch).catch(error=>this.storageError(error));
  }
  private layout(patch:Parameters<ReaderUiStore['updateLayout']>[0]){void this.options.store.updateLayout(patch).catch(error=>this.storageError(error));}
  private storageError(error:unknown){if(this.disposed)this.options.onError(error);else{const status=this.query('[data-reader-storage-status]');status.hidden=false;status.dataset.error='true';status.textContent='阅读位置或布局未保存：'+reason(error);}}
  status(message:string,error=false,quiet=false){
    if(this.disposed)return;
    const status=this.element.querySelector<HTMLElement>('[data-reader-status]');if(!status)return;
    status.dataset.quiet=String(quiet&&!error);status.textContent=message;
    status.dataset.error=String(error);status.setAttribute('role',error?'alert':'status');
  }
  private threeColumnGeometry(width:number){
    const store=this.options.store;
    const geometry=readerGeometry(store.layout,this.activeTool,width,this.compactToolsOpen);
    if(!this.placement?.externalColumn)return geometry;
    const reading=geometry.contentWidth-geometry.dividerWidth;
    const sourceWidth=reading*store.layout.leftRatio/100;
    return {...geometry,sourceWidth,notesWidth:reading-sourceWidth,rightWidth:0};
  }
  private arrangeColumns(geometry:ReturnType<typeof readerGeometry>,companion:boolean){
    const columns=this.query('[data-reader-columns]');
    const saved=this.options.store.order;
    const external=this.placement?.externalColumn;
    const side=this.singleSide;
    let order=saved;
    if(external)order=saved.filter(pane=>pane!=='tools');
    else if(side)order=saved.filter(pane=>pane==='tools'||!companion&&pane===side);
    else if(companion)order=saved.filter(pane=>pane!=='notes');
    const {contentWidth,sourceWidth,notesWidth,rightWidth,dividerWidth}=geometry;
    const widths={source:sourceWidth,notes:notesWidth,tools:rightWidth};
    if(side){
      if(companion)widths.tools=contentWidth;
      else widths[side]=contentWidth-dividerWidth-rightWidth;
    }
    const tracks=order.map(pane=>widths[pane]);
    columns.style.gridTemplateColumns=tracks.map(width=>width+'px').join(' '+dividerWidth+'px ');
    // The guide graph shares the larger contiguous space beside the source.
    const index=order.indexOf('source');
    const before=tracks.slice(0,index).reduce((n,w)=>n+w+dividerWidth,0);
    const after=tracks.slice(index+1).reduce((n,w)=>n+w+dividerWidth,0);
    columns.style.setProperty('--guide-left',(side||before>after?0:before+sourceWidth+dividerWidth)+'px');
    columns.style.setProperty('--guide-right',(!side&&before>after?after+sourceWidth+dividerWidth:0)+'px');
    const key=saved.join(' ')+(external?' external':companion?' companion':'')+(side?' '+side:'');
    if(columns.dataset.readerOrder===key)return;
    columns.dataset.readerOrder=key;
    // Never detach a native editor, its selection, an iframe or the live map.
    const selectors:Record<ReaderPane,string>={source:'.reader-source',notes:'.reader-notes',tools:'.reader-right'};
    order.forEach((pane,i)=>this.query(selectors[pane]).style.gridColumn=String(i*2+1));
    // Preserve both native editor viewports without leaving invisible
    // controls in the keyboard focus order or adding implicit grid columns.
    columns.toggleAttribute('data-reader-companion',companion);
    for(const name of ['source','notes'] as const){
      const pane=this.query(selectors[name]);
      pane.inert=(!!side||companion)&&!order.includes(name);
      if(pane.inert)pane.style.gridColumn=this.query(selectors[companion?'tools':side!]).style.gridColumn;
    }
    const sides=this.query('[data-reader-sides]');
    sides.hidden=!side||companion;
    sides.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.readerSide===side)));
    this.query('[data-reader-divider="reading"]').style.gridColumn=order[0]==='tools'?'4':'2';
    this.query('[data-reader-divider="right"]').style.gridColumn=order.length===2||order[0]==='tools'?'2':'4';
    const names={source:'原文',notes:'笔记',tools:this.sourceMapView?'导图':'工具'};
    const labels=saved.map(pane=>names[pane]);
    const preview=this.query('.reader-pane-order');
    preview.querySelectorAll('span').forEach((label,i)=>{
      label.hidden=!labels[i];label.textContent=labels[i]??'';
    });
    preview.querySelectorAll<HTMLButtonElement>('button').forEach((swap,i)=>{
      swap.hidden=!labels[i+1];
      if(!swap.hidden){
        swap.title='交换'+labels[i]+'和'+labels[i+1];
        swap.setAttribute('aria-label',swap.title);
      }
    });
  }
  private applyLayout(){
    if(this.disposed||!this.ui)return;
    if(this.element.dataset.readerView&&!this.visible()){
      this.layoutPending=true;this.resize();return;
    }
    this.layoutPending=false;
    // A theme can inset the tab. Its usable reading width excludes that
    // padding. Keep the previous measurement while a hidden tab is zero-sized.
    this.measuredWidth=this.query('[data-reader-columns]').clientWidth||this.element.clientWidth||this.measuredWidth;
    const layout=this.options.store.layout;
    const dual=this.sourceMapView,pair=this.notesView,tab=this.activeTool;
    const previous=this.element.dataset.readerView;
    this.placement?.updateMode(dual);
    const geometry=pair?sourceNotesGeometry(this.measuredWidth,this.options.store.notesView.ratio):dual?sourceMapGeometry(this.measuredWidth,this.options.store.view.sourceMapRatio):this.threeColumnGeometry(this.measuredWidth);
    const external=this.placement?.externalColumn;
    const compact=!external&&geometry.compact,toolsOpen=external||geometry.toolsOpen;
    this.compact=compact;if(!compact&&!external)this.compactToolsOpen=false;
    const rail=compact&&!toolsOpen,companion=compact&&toolsOpen;
    // With less than two text columns plus a rail, keep the active editor
    // readable. This is a per-window projection, never a saved view mode.
    if(compact&&geometry.contentWidth<540){
      this.singleSide??=this.query('.reader-notes').contains(this.element.ownerDocument.activeElement)?'notes':'source';
    }else this.singleSide=undefined;
    this.arrangeColumns(geometry,companion);
    this.element.dataset.readerView=this.options.store.mode;
    this.query('[data-reader-right]').hidden=pair&&!external;
    this.query('[data-reader-divider="right"]').hidden=pair||!!external||!!this.singleSide&&companion;
    this.query('.reader-notes').hidden=dual;this.query('[data-reader-divider="reading"]').hidden=dual||companion||!!this.singleSide;
    this.element.querySelectorAll('[data-reader-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.getAttribute('data-reader-view')===this.options.store.mode)));
    this.element.dataset.readerLayout=compact?'compact':'wide';
    this.placeGuide();
    const right=this.query('[data-reader-right]'),collapse=this.query('[data-reader-collapse]');
    right.dataset.collapsed=String(!toolsOpen);
    right.dataset.readerToolState=rail?'rail':toolsOpen?'open':'folded';
    this.query('.reader-tabs').setAttribute('role',rail?'group':'tablist');
    const toolIndex=this.options.store.order.indexOf('tools');
    collapse.hidden=rail||dual||!!external;
    const returnLabel=this.singleSide==='source'?'原文':'笔记';
    collapse.textContent=companion?returnLabel:toolIndex===1?(toolsOpen?'−':'+'):(toolIndex===0)===toolsOpen?'‹':'›';
    collapse.title=companion?'收起工具，返回'+returnLabel+' (Esc)':toolsOpen?'收起工具栏':'展开工具栏';
    collapse.setAttribute('aria-label',collapse.title);collapse.setAttribute('aria-expanded',String(toolsOpen));
    this.query('[data-reader-notes-outline-list]').hidden=layout.notesOutlineCollapsed;
    this.menus?.notesMenu(this.notesHeadings,this.navigation.notes.status,this.ui.notesChapterId,layout.notesOutlineCollapsed||dual);
    this.query('[data-reader-notes-outline-toggle]').setAttribute('aria-expanded',String(!layout.notesOutlineCollapsed));
    const expand=this.query('[data-reader-map-expand]');
    expand.hidden=compact||dual||!!external;expand.textContent=layout.mapExpanded?'还原':'扩大';expand.setAttribute('aria-expanded',String(layout.mapExpanded));
    const analysisTools=this.query<HTMLElement>('[data-reader-analysis-tools]');
    const showAnalysis=toolsOpen&&(tab==='ai'||tab==='maps');
    if(analysisTools)analysisTools.hidden=!showAnalysis||(!this.documentActive&&!this.pdfAiActive);
    const materialTools=this.query('[data-reader-pdf-tools]');
    materialTools.hidden=true;
    if((!pair||external)&&this.pdfAiActive)this.preparePdfTools();
    if(this.pdfRangeElement)this.pdfRangeElement.hidden=!this.pdfAiActive||!showAnalysis;
    if(this.pdfQuestions)this.pdfQuestions.hidden=this.pdf?.mode!=='pdf'||this.activeTool!=='ai';
    materialTools.id=this.tabIdPrefix+'-pdf-tools';
    right.querySelectorAll<HTMLButtonElement>('[data-reader-tab]').forEach(button=>{
      const tab=button.dataset.readerTab,active=tab===this.activeTool,panel=this.query(`[data-reader-panel="${tab}"]`);
      if(rail){button.removeAttribute('role');button.removeAttribute('aria-selected');button.setAttribute('aria-expanded','false');}
      else{button.setAttribute('role','tab');button.setAttribute('aria-selected',String(active));button.removeAttribute('aria-expanded');}
      button.hidden=dual?tab!=='maps':(!compact&&!toolsOpen)||(tab==='guide'&&this.guideInNotes);button.tabIndex=rail||active?0:-1;button.id=`${this.tabIdPrefix}-${tab}-tab`;
      const articleOnly=tab!=='guide'&&tab!=='materials'&&!this.documentActive&&!this.pdfAiActive;
      panel.id=`${this.tabIdPrefix}-${tab}-panel`;panel.hidden=!toolsOpen||!active||articleOnly;
      if(dual&&this.placement?.external&&tab==='ai'){
        panel.hidden=articleOnly;
        panel.removeAttribute('aria-labelledby');
        return;
      }
      if(tab==='materials'&&!panel.hidden)this.loadCatalog?.();
      button.setAttribute('aria-controls',articleOnly?materialTools.id:panel.id);panel.setAttribute('aria-labelledby',button.id);
      if(articleOnly&&active&&toolsOpen){
        materialTools.hidden=false;materialTools.setAttribute('aria-labelledby',button.id);
        this.query('[data-reader-pdf-tool-title]').textContent=tab==='maps'?'PDF 导图':'PDF 阅读问答';
        const loading=this.pdf?.mode==='loading';
        this.query('[data-reader-pdf-tool-description]').textContent=loading?'正在核对本篇资料…':
          this.pdfQuestions&&!this.pdfQuestions.hidden?'模型对话沿用当前会话，只发送你输入的问题。PDF 原页可在原文栏阅读。':
            '当前工具只读取思源文档。可在原文栏阅读 PDF 原页，在笔记栏编辑阅读笔记。';
        this.query('[data-reader-tool-document]').hidden=loading||!!this.pdf?.primaryOnly;
      }
    });
    const split=this.query('[data-reader-divider="reading"]');
    const readingRatio=Math.round(pair?this.options.store.notesView.ratio:layout.leftRatio);
    split.setAttribute('aria-valuemin',pair?'32':'38');split.setAttribute('aria-valuemax',pair?'68':'62');
    split.setAttribute('aria-valuenow',String(readingRatio));
    split.setAttribute('aria-valuetext','原文占阅读区的 '+readingRatio+'%');
    const rightDivider=this.query('[data-reader-divider="right"]'),disabled=!dual&&(compact||!toolsOpen||(tab==='maps'&&layout.mapExpanded));
    const toolValue=Math.round(dual?this.options.store.view.sourceMapRatio:geometry.rightWidth);
    rightDivider.setAttribute('aria-label',dual?'调整原文与导图比例':'调整工具栏宽度');
    rightDivider.setAttribute('aria-valuemin',String(dual?30:disabled?toolValue:300));
    rightDivider.setAttribute('aria-valuemax',String(dual?65:disabled?toolValue:maxToolWidth(geometry)));
    rightDivider.setAttribute('aria-valuenow',String(toolValue));
    rightDivider.setAttribute('aria-valuetext',dual?'原文占阅读区的 '+toolValue+'%':toolValue+' 像素');
    rightDivider.setAttribute('aria-disabled',String(disabled));rightDivider.tabIndex=disabled?-1:0;
    rightDivider.style.cursor=disabled?'default':'col-resize';
    if(previous!==this.options.store.mode){
      if(previous)this.closeGuide();
      if(previous==='source-map'&&!dual&&this.wasVisible&&this.slots.notes.parked)void this.refreshNoteSelection();
      if(!pair&&this.pdf){
        if(!dual||this.placement?.external)this.ensureAi();
        if(this.map&&tab==='maps'&&toolsOpen)this.map.refresh();
      }
    }
    this.resize();
  }
  private visible(){return isReaderViewVisible(this.element);}
  private refreshShelfMark?:()=>void;
  private bindShelfButton(books:BookShelfActions){
    const doc=this.element.ownerDocument,kind=this.query('[data-reader-source-kind]');
    const bar=doc.createElement('span'),button=doc.createElement('button');
    bar.className='reader-source-meta';kind.before(bar);bar.append(kind,button);
    button.type='button';button.className='reader-button';button.dataset.readerShelfMark='';
    button.disabled=true;button.textContent='读取书架…';
    const sourceId=this.workspace!.sourceDocumentId;
    const live=()=>!this.disposed&&this.workspace?.sourceDocumentId===sourceId;
    const current=()=>live()&&this.options.workContext?.isCurrentSource?.()!==false&&this.visible();
    let writing=false,revision=0,onShelf:boolean|undefined;
    const paint=(on?:boolean)=>{
      onShelf=on;button.disabled=false;
      button.textContent=on===undefined?'重试书架':shelfActionLabel(on);
      button.title=on===undefined?'暂时无法读取书架，点击重试':shelfActionHint(on);
      button.setAttribute('aria-description',button.title);
    };
    const refresh=async()=>{
      if(writing||!live())return;
      const request=++revision;
      button.disabled=true;
      try{
        const on=await books.isOnShelf(sourceId);
        if(request===revision&&live())paint(on);
      }catch{if(request===revision&&live())paint();}
    };
    button.onclick=async event=>{
      if(event.detail>1||button.disabled||writing||!current())return;
      if(onShelf===undefined)return refresh();
      const material=this.pdf?.mode,workspace=this.workspace;
      if(!workspace||(material!=='pdf'&&material!=='document')){
        this.status('请等待资料打开后再试。');return;
      }
      const target=!onShelf;
      writing=true;button.disabled=true;
      try{
        await books.setOnShelf({...this.readingSource(workspace,material),operationId:this.options.workContext?.operationId},target);
        if(live())paint(target);
        if(current())this.status(shelfResultLabel(target));
      }catch{
        if(current())this.status('未能更新书架，请重试。',true);
        writing=false;
        await refresh();
      }finally{writing=false;}
    };
    this.refreshShelfMark=()=>void refresh();
    this.cleanup.push(()=>{++revision;button.onclick=null;this.refreshShelfMark=undefined;});
  }
  private readingSource(workspace:ReaderWorkspace,material:'document'|'pdf'):Omit<ReadingActivity,'kind'>{
    const work=this.options.workContext;
    return {sourceId:workspace.sourceDocumentId,workspaceId:workspace.workspaceId,
      ...(work?{workId:work.workId}:{}),title:(material==='pdf'?this.pdf?.fileName:undefined)||workspace.sourceTitle,material};
  }
  private recordedMaterial?:'document'|'pdf';
  private shelfMaterial?:'document'|'pdf';
  private nextReadingDay=0;
  /** Visibility and editor callbacks can run many times. Only an actual interaction
   * may start a new day on an otherwise unchanged, already visible resource. */
  reportReading(interaction=false,activated=false){
    const workspace=this.workspace,material=this.pdf?.mode;
    if(this.disposed||!workspace||(material!=='document'&&material!=='pdf'))return;
    const report=this.recordedMaterial!==material||interaction&&Date.now()>=this.nextReadingDay?this.options.onReadingActivity:undefined;
    // Reuse the activation gate, never read the shelf on each resize or edit.
    const shelfChanged=activated||this.shelfMaterial!==material;
    const shelf=shelfChanged?this.options.onShelfReading:undefined;
    const mark=shelfChanged?this.refreshShelfMark:undefined;
    if(!report&&!shelf&&!mark)return;
    const work=this.options.workContext;
    if(!this.slots.source.ready||!(this.slots.notes.ready||this.slots.notes.parked||this.note?.unavailable)||
       this.element.ownerDocument.hidden||!this.visible()||this.element.closest('[inert]')||
       work?.isCurrentSource?.()===false||this.options.canReportReading?.()===false)return;
    for(let node:HTMLElement|null=this.element;node;node=node.parentElement)if(node.style.visibility==='hidden')return;
    if(this.element.checkVisibility&&!this.element.checkVisibility({visibilityProperty:true}))return;
    const entry=this.readingSource(workspace,material);
    if(mark||shelf)this.shelfMaterial=material;
    mark?.();
    if(shelf){
      try{
        void Promise.resolve(shelf({...entry,...(work?.operationId?{operationId:work.operationId}:{})})).catch(()=>{});
      }catch{/* Shelf history is optional and independent of the calendar. */}
    }
    if(!report)return;
    const tomorrow=new Date();
    this.nextReadingDay=tomorrow.setHours(24,0,0,0);
    this.recordedMaterial=material;
    try{
      const result=report({kind:'reading',...entry},this.element);
      void Promise.resolve(result).catch(()=>{});
    }catch{/* The activity log must never interrupt native reading. */}
  }
  async reopenMaterial(expected:ReaderWorkspace,current:()=>boolean,material?:'document'|'pdf',pdf?:Parameters<ReaderPdfView['showPdf']>[0]){
    await this.ready;
    if(!current())return;
    if(this.disposed||!this.workspace)throw Error('阅读记录对应的资料已变化。');
    // An already open split may still show a notebook selected before another
    // window changed the native link. Only follow a freshly verified link.
    if(this.workspace.linkedNotesDocumentId!==expected.linkedNotesDocumentId)await this.refreshNoteSelection();
    if(!current())return;
    assertNoteWorkspace(expected,this.workspace);
    if(material==='pdf')await this.pdf?.showPdf(pdf,current);
    if(material==='document')await this.pdf?.showDocument();
    if(current()&&material&&this.pdf?.mode!==material)throw Error('原阅读资料已不可用，请重新选择。');
  }
  private cancelHiddenNote(){
    clearTimeout(this.hiddenNoteTimer);
    this.hiddenNoteTimer=undefined;
  }
  private scheduleHiddenNote(){
    if(!this.hiddenNotebook||!this.slots.notes.ready){
      this.cancelHiddenNote();return;
    }
    if(this.hiddenNoteTimer!==undefined)return;
    const epoch=this.visibilityEpoch;
    this.hiddenNoteTimer=setTimeout(()=>{
      this.hiddenNoteTimer=undefined;
      if(this.hiddenNotebook&&this.visible())void this.parkEditor('notes',epoch);
    },READER_INACTIVE_MS);
  }
  private cancelInactive(){
    clearTimeout(this.inactiveTimer);this.inactiveTimer=undefined;this.inactiveElapsed=false;
    ++this.visibilityEpoch;
  }
  private canPark(side:NavigationSide,slot:EditorSlot){
    const doc=this.element.ownerDocument,body=slot.scroller;
    const hiddenPane=side==='notes'&&this.hiddenNotebook&&!this.reviewPanel&&!this.guidePanel;
    if(slot.composing||this.disposed||!this.element.isConnected||this.visible()&&!hiddenPane||this.element.style.visibility==='hidden'||
      !slot.ready||!slot.editor||!body||slot.unmeasured||slot.edited||this.dialog||this.noteChanging||
      this.composingNote||this.templateOpening||this.sectionOpening||this.options.workContext?.isCurrentSource?.()===false)return false;
    if(side==='source'&&!this.documentActive)return false;
    const native=slot.editor.protyle;
    const history=native.undo as {undoStack?:unknown[];redoStack?:unknown[]}|undefined;
    try{
      if(slot.editor.isUploading?.()||native.upload?.isUploading||history?.undoStack?.length||history?.redoStack?.length)return false;
    }catch{return false;}
    const selection=doc.getSelection(),host=native.element;
    return !host.contains(doc.activeElement)&&!host.contains(selection?.anchorNode??null)&&
      !host.contains(selection?.focusNode??null)&&
      !body.querySelector('audio,video,iframe,object,embed,[data-type="NodeWidget"],.protyle-wysiwyg--select');
  }
  private async parkEditor(side:NavigationSide,epoch:number){
    const slot=this.slots[side],editor=slot.editor,generation=slot.generation;
    if(!editor||epoch!==this.visibilityEpoch||!this.canPark(side,slot))return;
    try{await editor.flushPendingTransactions?.();}
    catch{return;} // A failed save must leave the original editor intact.
    if(epoch!==this.visibilityEpoch||this.slots[side]!==slot||slot.generation!==generation||!this.canPark(side,slot))return;
    slot.generation={};slot.removeScroll?.();
    this.slots[side]={generation:{},ready:false,parked:true};
    this.destroyEditor(editor,true);
  }
  private showResumeRetry(side:NavigationSide){
    const retry=this.element.ownerDocument.createElement('button');
    retry.className='reader-button';retry.textContent=side==='source'?'重新打开原文':'重新打开笔记';
    retry.onclick=()=>void (side==='notes'?this.refreshNoteSelection():this.resumeEditor(side));
    this.query(`[data-reader-${side}-editor]`).replaceChildren(retry);
  }
  private async resumeEditor(side:NavigationSide){
    const slot=this.slots[side],workspace=this.workspace;
    if(!workspace||!slot.parked||slot.restoring||this.disposed||!this.visible()||side==='notes'&&this.hiddenNotebook)return;
    const root=side==='source'?workspace.sourceDocumentId:readerNoteId(workspace);
    const anchor=this.ui?.[side==='source'?'sourcePosition':'notesPosition'].blockId;
    const generation=slot.generation,library=this.options.library;
    slot.restoring=true;
    let block:string|undefined;
    try{
      if(anchor&&anchor!==root){
        try{await (library.verifyEditorAnchor??library.verifySourceBlock).call(library,root,anchor);block=anchor;}
        catch{ /* Deleted or moved. Reopen only the known document root. */ }
      }
      if(this.disposed||this.slots[side]!==slot||slot.generation!==generation||!this.visible()||side==='notes'&&this.hiddenNotebook)return;
      this.mountEditor(side,block,undefined,true);
    }catch(error){
      if(this.disposed||this.slots[side]!==slot||slot.editor)return;
      slot.parked=true;
      this.showResumeRetry(side);
      this.status('恢复阅读时遇到问题，'+reason(error),true);
    }finally{slot.restoring=false;}
  }
  private observe(){
    const doc=this.element.ownerDocument,win=doc.defaultView;
    const refreshNotes=()=>{if(this.visible())void this.refreshNoteSelection();};
    const notesChanged=(event:Event)=>{
      if(event.target!==this.element&&(event as CustomEvent).detail===this.workspace?.sourceDocumentId)void this.refreshNoteSelection();
    };
    for(const side of ['source','notes'] as const){
      const shell=this.query(`[data-reader-${side}-editor]`);
      const changed=(event:Event)=>{
        const slot=this.slots[side];
        slot.inputRevision=(slot.inputRevision??0)+1;
        slot.resumeAnchor=undefined;slot.edited=true;this.reportReading(true);
        if(side==='notes'&&(event.type==='input'||event.type==='compositionstart'))++this.followRevision;
        if(event.type==='compositionstart'){
          slot.composing=true;
          if(side==='notes')this.pdf?.refreshCitation();
        }
      };
      const end=()=>{
        this.slots[side].composing=false;
        if(side!=='notes')return;
        this.pdf?.refreshCitation();
        if(this.noteRefreshDeferred){this.noteRefreshDeferred=false;void this.refreshNoteSelection();}
      };
      shell.addEventListener('compositionend',end,true);
      this.cleanup.push(()=>shell.removeEventListener('compositionend',end,true));
      // Keep editor-local undo, IME and selection for the life of an edit.
      for(const type of ['beforeinput','input','compositionstart','paste','cut','drop']){
        shell.addEventListener(type,changed,true);
        this.cleanup.push(()=>shell.removeEventListener(type,changed,true));
      }
    }
    doc.addEventListener(this.noteChangedEvent,notesChanged);win?.addEventListener('focus',refreshNotes);
    this.cleanup.push(()=>{doc.removeEventListener(this.noteChangedEvent,notesChanged);win?.removeEventListener('focus',refreshNotes);});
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
  private editorResizeFrame?:number;
  private cancelEditorResize(){
    if(this.editorResizeFrame===undefined)return;
    this.element.ownerDocument.defaultView?.cancelAnimationFrame?.(this.editorResizeFrame);
    this.editorResizeFrame=undefined;
  }
  private scheduleEditorResize(){
    if(this.editorResizeFrame!==undefined||!(this.documentActive&&this.slots.source.ready||!this.sourceMapView&&this.slots.notes.ready))return;
    // A native resize queues a trailing scan of charts, databases and code
    // blocks. The two ready callbacks, host events and ResizeObserver often
    // describe the same layout. Resolve the current slots once before paint.
    const resize=()=>{
      this.editorResizeFrame=undefined;
      if(this.disposed||!this.visible()||this.element.ownerDocument.hidden||
         this.element.clientWidth<=0||this.element.clientHeight<=0)return;
      if(this.documentActive&&this.slots.source.ready){this.slots.source.editor?.resize();this.settleResume(this.slots.source);}
      if(!this.sourceMapView&&this.slots.notes.ready){this.slots.notes.editor?.resize();this.settleResume(this.slots.notes);}
    };
    const win=this.element.ownerDocument.defaultView;
    if(win?.requestAnimationFrame)this.editorResizeFrame=win.requestAnimationFrame(resize);
    else resize();
  }
  resize(){
    if(this.disposed||!this.ui)return;
    this.aiPanel?.visibilityChanged();
    this.pdfChat?.visibilityChanged?.();
    const visible=this.visible();
    const hidden=!visible||this.element.ownerDocument.visibilityState==='hidden';
    this.guidePanel?.setSuspended(hidden);
    if(hidden){
      this.shelfMaterial=undefined;
      this.cancelEditorResize();
      this.cancelHiddenNote();
      // A tab can finish opening in the background, or be hidden after the
      // window was minimized. Its grace period belongs to the tab itself.
      const background=!visible&&this.element.isConnected&&this.element.style.visibility!=='hidden';
      if(background&&this.inactiveTimer===undefined&&!this.inactiveElapsed){
        const epoch=++this.visibilityEpoch;
        this.inactiveTimer=setTimeout(()=>{
          this.inactiveTimer=undefined;this.inactiveElapsed=true;
          void this.parkEditor('source',epoch);void this.parkEditor('notes',epoch);
        },READER_INACTIVE_MS);
      }else if(!background&&(this.inactiveTimer!==undefined||this.inactiveElapsed))this.cancelInactive();
      this.wasVisible=false;
      this.map?.suspend();this.guideGraph?.suspend();
      this.readyGuide=undefined;
      this.reviewPanel?.dispose();
      this.reviewPanel=undefined;
      return;
    }
    if(this.layoutPending){this.applyLayout();return;}
    if((this.guideDeferred&&this.options.workContext?.isCurrentSource?.()!==false)||
      (!this.wasVisible&&this.guideReady&&!this.readyGuide&&this.documentActive))void this.refreshGuideIndicator();
    if(!this.wasVisible){
      this.cancelInactive();this.wasVisible=true;
      void this.resumeEditor('source');
      // Re-check a shared note before attempting to reopen its old document.
      void this.refreshNoteSelection();
      void this.focusPanel?.refresh(true);
    }
    for(const side of ['source','notes'] as const){
      const slot=this.slots[side];
      if(!slot.ready||!(slot.restorePending||slot.unmeasured)||!this.canMeasure(side))continue;
      if(slot.restorePending){slot.restorePending=false;this.restore(side);}
      // A scroll stopped just before the panel disappeared. Read it once
      // after layout settles, without delaying the next input or tab switch.
      if(slot.unmeasured&&!this.pendingScroll.has(side)){
        this.pendingScroll.add(side);this.scheduleScroll();
      }
    }
    this.scheduleHiddenNote();
    this.guideGraph?.resize();
    this.pdf?.layoutChanged();if(!this.notesView||this.placement?.external)this.pdfRange?.activate();
    this.scheduleEditorResize();
    this.reportReading();
    if((!this.notesView||this.placement?.externalColumn)&&this.activeTool==='maps'&&!this.query('[data-reader-panel="maps"]').hidden){
      void this.ensureMap();
      this.map?.resize();
    }else this.map?.suspend();
  }
  private ensureAi(){
    const workspace=this.workspace,work=this.options.workContext;
    const {ai,openModelChat,articleContext}=this.options;
    if(((this.notesView||this.sourceMapView)&&!this.placement?.external)||this.aiPanel || (!this.documentActive&&!this.pdfAiActive) || (!ai&&!openModelChat) || !workspace || !work || this.disposed)return;
    const pdfMode=this.pdfAiActive;
    const current=()=>(pdfMode?this.pdfAiActive:this.documentActive) && !this.disposed && this.visible() && !this.element.ownerDocument.hidden && this.element.style.visibility!=='hidden' && (work.isCurrentSource?.()??true);
    const visible=()=>!this.query('[data-reader-panel="ai"]').hidden &&
      !this.disposed && this.visible() && this.element.style.visibility!=='hidden';
    this.aiPanel=new ReaderQuestionPanel({
      element:this.query('[data-reader-panel="ai"]'),mode:work.chatMode??this.options.defaultChatMode?.(work.workId)??'hermes',current,visible,
      settings:this.options.openAgentSettings?source=>this.options.openAgentSettings!(source,work.workId):undefined,
      onMode:mode=>{work.chatMode=mode;work.onChatMode?.(mode);},onError:error=>this.status(reason(error),true),
      hermes:ai?(element,active)=>new ReaderAiPanel({
        memory:this.desk?{storage:this.options.studyStorage!,...bookRoomScope(work.workId,workspace.sourceDocumentId)}:undefined,
        reading:this.desk?{
          visit:(room,turn)=>this.desk?.visit(this.place(),room,turn),
          capture:(room,event,turn)=>this.desk?.open(roomSeed(this.place(),room,turn,event.author,event.text))
        }:undefined,
        capture:this.desk?text=>this.desk?.open({...this.place(),kind:'问答',topic:caption(text,80),thought:'',quote:sample(text,3200),question:''}):undefined,
        element,workId:work.workId,workTitle:work.title,pluginName:this.options.pluginName,service:ai,openConnectionSettings:this.options.openConnectionSettings,
        isVisible:()=>active()&&visible(),isCurrentSource:()=>active()&&current(),
        sourceExcerpt:()=>this.sourceExcerpt,excerptChapter:()=>this.excerptChapter,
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
      if(share!=='document'&&(!excerpt||share!=='selection'||excerpt.documentId!==sourceId))throw Error('请在当前原文中重新选择一段文字。');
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
    const selection=()=>this.sourceExcerpt?.documentId===sourceId?this.sourceExcerpt:null;
    const selectionLabel=()=>{
      const picked=selection();
      return picked?['原文选区',caption(picked.text,36),caption(this.excerptChapter,28)].filter(Boolean).join(' · '):'原文选区';
    };
    const pages=()=>this.pdfRange?.label()??'请先读取 PDF 页码范围';
    return {scope,current,prepare,sourceDocumentId:()=>current()?sourceId:null,
      ...(pdfMode?{initialShare:'pdf-pages',openPdfPage:(evidence:ReaderPdfQuestionEvidence,page:number,isCurrent?:()=>boolean)=>this.openPdfEvidence(evidence,page,isCurrent)}:{}),
      shares:pdfMode?[{id:'pdf-pages',get label(){return pages();},available:()=>!!this.pdfQuestionScope()}]:[
      {id:'document',label:'全文 · '+caption(workspace.sourceTitle,36)},
      {id:'selection',get label(){return selectionLabel();},available:()=>!!selection()},
    ],adopt};
  }
  private async previewAnswer(workspace:ReaderWorkspace,answer:ReaderNoteAnswer,verify:()=>Promise<void>,active:()=>boolean){
    if(this.dialog || this.reviewPanel || !active())return;
    const library=this.options.library,save=library.saveAnswerToChapter;
    if(!save||this.note?.unavailable)throw Error('请先选择可用的阅读笔记。');
    await this.slots.notes.editor?.flushPendingTransactions?.();
    const headings=await library.notesOutline(workspace);
    if(this.dialog || this.reviewPanel || !active() || this.workspace!==workspace)return;
    const appendToNote=!headings.length&&!!this.note?.notebookKind;
    if(appendToNote)headings.push({id:readerNoteId(workspace),text:'笔记末尾',sourceHeadingId:null});
    if(!headings.length)throw Error('请先在共享笔记中添加可用的章节。');
    const doc=this.element.ownerDocument;
    this.dialogFocus=doc.activeElement as HTMLElement;
    const current=()=>!this.disposed && this.dialog===dialog && active() && this.workspace===workspace;
    const close=()=>{
      this.closeDialog();
      if(!answer.origin)this.query<HTMLElement>(`[data-reader-ai-adopt="${answer.messageId}"]`)?.focus();
    };
    const dialog:HTMLElement=readerAnswerDialog({
      document:doc,title:workspace.sourceTitle,noteTitle:this.note?.linked?this.note.title:undefined,headings,selected:appendToNote?readerNoteId(workspace):this.ui?.notesChapterId??null,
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
  private excerptChapter='';
  private setSourceExcerpt(excerpt:ReaderExcerpt|null){
    if(this.sourceExcerpt?.documentId===excerpt?.documentId&&this.sourceExcerpt?.blockId===excerpt?.blockId&&this.sourceExcerpt?.text===excerpt?.text)return;
    const previous=this.sourceExcerpt;
    this.sourceExcerpt=excerpt;
    if(!excerpt)this.excerptChapter='';
    else if(previous?.blockId!==excerpt.blockId||previous.documentId!==excerpt.documentId){
      // Use only a heading preceding the selected block in this mounted page.
      const start=this.element.ownerDocument.getSelection()?.getRangeAt(0).startContainer;
      const element=start?.nodeType===1?start as Element:start?.parentElement;
      let block=element?.closest('.protyle-wysiwyg > [data-node-id]');
      for(let i=0;block&&i<128&&!block.matches('[data-type="NodeHeading"]');i++)block=block.previousElementSibling;
      this.excerptChapter=this.headingById.get(block?.getAttribute('data-node-id')??'')?.text??'';
    }
    if(this.excerptButton)this.excerptButton.hidden=!excerpt;
    if(this.quoteButton)this.quoteButton.hidden=!excerpt;
    this.aiPanel?.updateShares();
    this.map?.sourceScopeChanged();
  }
  private clearNoteActions=()=>{
    this.element.querySelector('[data-reader-note-task]')?.remove();
    this.element.querySelector('[data-reader-first-quote]')?.remove();
  };
  private firstQuoteHint(scroller:HTMLElement){
    if(this.externalNote||!this.quoteButton||!this.documentActive||this.element.querySelector('[data-reader-first-quote]'))return;
    const body=scroller.querySelector('.protyle-wysiwyg');
    if(!body||body.childElementCount>24)return;
    for(const block of body.children){
      if(block.matches('[data-type=NodeHeading][custom-hermes-reader-source-heading-id]'))continue;
      if(!block.matches('[data-type=NodeParagraph]')||block.querySelector('[contenteditable=true]')?.textContent?.trim())return;
    }
    const hint=scroller.ownerDocument.createElement('small');
    hint.dataset.readerFirstQuote='';hint.textContent='选中一句原文，点「摘录到笔记」。';
    this.query('[data-reader-notes-editor]').before(hint);
  }
  private noteTask(text:string,blockId:string,fromNote=false){
    const work=this.options.workContext,open=work?.addReadingTask;
    if(!open||!work||!isValidDocumentRootId(blockId))return;
    const header=this.query('.reader-notes-tools'),note=this.note,workspace=this.workspace;
    if(!note||!workspace||note.unavailable||this.noteChanging)return;
    this.element.querySelector('[data-reader-first-quote]')?.remove();
    let add=header.querySelector<HTMLButtonElement>('[data-reader-note-task]');
    if(!add){
      add=this.element.ownerDocument.createElement('button');add.type='button';add.className='reader-button';
      add.dataset.readerNoteTask='';add.textContent='＋ 建任务';add.setAttribute('aria-haspopup','dialog');
      add.onpointerdown=e=>{if(e.button===0)e.preventDefault();};header.append(add);
    }
    const draft=caption(text,120);
    add.dataset.fromNote=String(fromNote);
    add.title='添加到「'+work.title+'」 · '+draft;
    add.onclick=async()=>{
      const current=()=>!this.disposed&&this.visible()&&add.isConnected&&workspace===this.workspace&&note===this.note&&!this.noteChanging&&(work.isCurrentSource?.()??true);
      if(!current()||add.disabled)return;
      add.disabled=true;
      try{
        await work.verifyMaterial?.();
        if(fromNote)await this.slots.notes.editor?.flushPendingTransactions?.();
        if(current())await this.options.library.verifyEditorAnchor?.(fromNote?note.documentId:workspace.sourceDocumentId,blockId);
        if(current())await open(work.workId,draft,blockId,current);
      }catch(e){if(current())this.status(reason(e),true);}
      finally{add.disabled=false;}
    };
  }
  private watchSourceSelection(){
    const source=this.query('[data-reader-source-editor]'),notes=this.query('[data-reader-notes-editor]'),doc=source.ownerDocument;
    const work=this.options.workContext!;
    if(this.options.library.saveReviewResponse){
      const quote=this.quoteButton=doc.createElement('button');
      quote.type='button';quote.className='reader-button reader-excerpt-action';quote.hidden=true;
      quote.dataset.readerQuote='';quote.textContent='摘录到笔记';quote.setAttribute('aria-haspopup','dialog');
      this.query('.reader-chapter-field').append(quote);
      quote.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
      quote.onclick=async()=>{
        const ex=this.sourceExcerpt;
        const current=()=>!this.disposed&&this.visible()&&!this.dialog&&this.documentActive&&this.sourceExcerpt===ex&&(work.isCurrentSource?.()??true);
        if(!ex||!current()||quote.disabled)return;
        quote.disabled=true;
        try{
          await this.flushSource();
          if(current())await this.previewExcerpt(ex.documentId,this.ui?.sourceChapterId??'',ex.text,crypto.randomUUID(),current,
            async()=>{await work.verifyMaterial?.();await this.options.library.verifySourceBlock(ex.documentId,ex.blockId);},ex);
        }catch(e){if(!this.disposed)this.status(reason(e),true);}
        finally{quote.disabled=false;}
      };
    }
    const clear=()=>this.setSourceExcerpt(null);
    const read=()=>{
      if(!this.visible()||!this.workspace||work.isCurrentSource?.()===false){clear();return;}
      const selection=doc.getSelection();
      if(work.addReadingTask&&selection&&this.note&&notes.contains(selection.anchorNode)){
        const draft=readNoteSelection(notes,this.note.documentId);
        if(draft)this.noteTask(draft.text,draft.blockId,true);
        else if(!doc.activeElement?.hasAttribute('data-reader-note-task'))
          this.element.querySelector('[data-reader-note-task][data-from-note=true]')?.remove();
      }
      if(!this.documentActive){clear();return;}
      // Focusing a map control can collapse a legitimate range. Keep it until the reader selects or edits material.
      if(selection?.isCollapsed&&(doc.activeElement===this.excerptButton||doc.activeElement===this.quoteButton||this.query('[data-reader-right]').contains(doc.activeElement)||
          !source.contains(selection.anchorNode)&&!notes.contains(selection.anchorNode)))return;
      try{this.setSourceExcerpt(readReaderExcerpt(source,this.workspace.sourceDocumentId));}catch{clear();}
    };
    doc.addEventListener('selectionchange',read);
    source.addEventListener('pointerup',read);source.addEventListener('keyup',read);source.addEventListener('input',clear);
    notes.addEventListener('input',this.clearNoteActions);
    notes.addEventListener('focusin',clear);notes.addEventListener('pointerdown',clear);
    this.cleanup.push(()=>{
      doc.removeEventListener('selectionchange',read);
      source.removeEventListener('pointerup',read);source.removeEventListener('keyup',read);source.removeEventListener('input',clear);
      notes.removeEventListener('input',this.clearNoteActions);
      notes.removeEventListener('focusin',clear);notes.removeEventListener('pointerdown',clear);
    });
  }
  private ensureMap(){if((!this.documentActive&&!this.pdfAiActive)||!this.workspace||!this.ui||this.map||this.disposed)return;this.map=new ReaderMapsPanel({
    newNotebook:this.options.library.createNotebook&&this.options.library.setNoteSelection?map=>this.newNotebook(map):undefined,
    annotationStorage:this.options.studyStorage,pdfSource:()=>this.pdfAiActive?{scope:this.pdfRange?.scope()??null,label:this.pdfRange?.label()??'请先读取 PDF 页码范围'}:null,workMaps:this.options.workMaps,openGenerationSettings:this.options.openGenerationSettings,isCurrentSource:this.options.workContext?.isCurrentSource,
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
      const current=()=>!this.disposed&&generation===this.chapterGeneration.source&&isCurrent();
      if(!await this.visitBlock('source',ref.blockId,current,true)||!current())return;
      if(this.sourceHeadings.some(h=>h.id===ref.blockId)){this.persist({sourceChapterId:ref.blockId});this.renderOutlines();}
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
  private async verify(){
    const workspace=this.workspace,button=this.query<HTMLButtonElement>('[data-reader-verify]');
    if(!workspace||button.disabled||this.disposed)return;
    const check=this.guardEdits(),note=readerNoteId(workspace),article=this.documentActive;
    const current=()=>!this.disposed&&this.workspace?.workspaceId===workspace.workspaceId&&
      readerNoteId(this.workspace)===note&&this.documentActive===article;
    button.disabled=true;
    try{
      check();
      this.status('正在核对思源中的内容…');
      await this.flushEditors();
      if(!current())return;
      check();
      const result=await this.options.library.verifySaved(workspace);
      if(!current())return;
      check();
      this.status(article?'已核对思源中的原文和笔记（'+result.source.length+' / '+result.notes.length+' 字）。':
        '已核对思源中的笔记（'+result.notes.length+' 字）。');
    }catch(error){if(current())this.status('未能确认保存，请保留当前页面。'+reason(error),true);}
    finally{if(!this.disposed)button.disabled=false;}
  }
  private organizeNote(){
    const workspace=this.workspace,note=this.note,library=this.options.library,doc=this.element.ownerDocument;
    if(!workspace||!note||note.linked||note.unavailable||this.dialog||!library.previewNoteStructure||!library.applyNoteStructure)return;
    const current=()=>!this.disposed&&this.workspace===workspace&&this.dialog===dialog&&!this.noteChanging&&
      !this.composingNote&&this.note?.documentId===note.documentId&&(this.options.workContext?.isCurrentSource?.()??true);
    const flush=async()=>{
      await Promise.all(['source','notes'].map(side=>this.slots[side as NavigationSide].editor?.flushPendingTransactions?.()));
      if(!current())throw Error('当前笔记已变化，请重新打开。');
    };
    this.dialogFocus=this.query('[data-reader-structure]');
    const dialog:HTMLElement=noteStructureDialog(doc,async()=>{
      await flush();return library.previewNoteStructure!(workspace,doc);
    },async plan=>{
      await flush();await library.applyNoteStructure!(workspace,doc,plan,current);
      if(!current())return;
      this.slots.notes.editor?.reload(false);
      await this.refreshNavigation('notes',false);
      this.dialogFocus=this.query('[data-reader-notes-outline-toggle]');
      if(current())this.status('已整理 '+plan.changes.length+' 个笔记标题。');
    },()=>{if(this.dialog===dialog)this.closeDialog();});
    this.dialog=dialog;this.element.append(dialog);dialog.querySelector<HTMLButtonElement>('[data-reader-structure-cancel]')!.focus();
  }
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
  updateWorkTools(rightTab:ReaderRightTab,mapMode:'outline'|'ai'){if(this.disposed||!this.ui)return;const changed=this.ui.mapMode!==mapMode||(rightTab==='maps'&&this.ui.rightTab!=='maps');this.ui.rightTab=rightTab;this.ui.mapMode=mapMode;this.applyLayout();if(changed&&!this.notesView)this.map?.refresh();}
  // A native flush only covers input already queued at its start. Guard the
  // same edit revision through readback and any subsequent source activation.
  guardEdits(side?:NavigationSide){
    const watched=(side?[side]:['source','notes'] as const).map(key=>({key,revision:this.slots[key].inputRevision}));
    return ()=>{
      for(const {key,revision} of watched){
        const slot=this.slots[key];
        if(slot.composing)throw Error('请先完成当前中文输入，再试一次。');
        if(slot.editor?.isUploading?.()||slot.editor?.protyle.upload?.isUploading)throw Error('附件正在上传，请上传完成后再试。');
        if(slot.inputRevision!==revision)throw Error('检测到新输入，请完成编辑后再试。');
      }
    };
  }
  private flushEditors(){
    return waitForReaderSaves(Object.values(this.slots).map(async slot=>slot.editor?.flushPendingTransactions?.()));
  }
  async prepareNavigation():Promise<void>{
    if(this.disposed)return;
    const check=this.guardEdits();
    check();
    await waitForReaderSaves([this.guideGraph?.flush(),this.map?.flushAnnotations(),this.aiPanel?.flushDraft(),this.pdfChat?.flushDraft?.(),
      this.flushEditors()]);
    if(this.disposed)return;
    check();
    this.readScroll('source');this.readScroll('notes');
    if(this.ui&&this.workspace)await this.writeUi(this.scrollState());
    if(!this.disposed)check();
  }
  dispose(){
    if(this.disposed)return;
    this.publishOutlines();
    this.placement?.place(null,false);
    this.placement=undefined;
    this.queuedGuide=undefined;
    this.cancelInactive();
    this.cancelEditorResize();
    this.cancelHiddenNote();
    this.cancelEditors(Error('阅读视图已关闭'));
    if(this.scrollTimer)clearTimeout(this.scrollTimer);
    this.readScroll('source');this.readScroll('notes');
    if(this.ui)this.persist(this.scrollState());
    this.disposed=true;
    this.readyGuide=undefined;
    this.guideGraph?.dispose();this.closeGuide();this.bookPanel?.dispose();
    this.pdf?.dispose();this.pdfRange?.dispose();this.pdfChat?.dispose();
    this.reviewPanel?.dispose();this.sourcePicker?.dispose();this.workspacePicker?.dispose();
    this.unsubscribe?.();this.visibility?.disconnect();this.resizeObserver?.disconnect();
    this.map?.dispose();this.aiPanel?.dispose();this.closeDialog();
    for(const fn of this.cleanup.splice(0))fn();
    for(const slot of Object.values(this.slots)){
      slot.generation={};slot.removeScroll?.();
      if(slot.editor)this.destroyEditor(slot.editor);
      slot.editor=slot.scroller=slot.removeScroll=undefined;
    }
    this.options.custom.editors=[];
    // The native host may retain a destroyed editor or an abort stack until
    // its next drag. Sever the closed view's heavy data and detached panels.
    this.map=this.aiPanel=this.bookPanel=this.reviewPanel=undefined;
    this.guideGraph=this.notesGuide=this.desk=this.focusPanel=undefined;
    this.pdf=this.pdfChat=this.pdfRange=this.pdfRangeElement=this.pdfQuestions=undefined;
    this.sourcePicker=this.workspacePicker=this.excerptButton=this.quoteButton=undefined;this.sourceExcerpt=null;
    this.refreshReviewModel=this.refreshReviewEntry=this.openExistingReview=this.loadCatalog=undefined;
    this.workButtons=[];this.headingById.clear();this.anchors=undefined;
    this.navigationHeadings=[];this.sourceHeadings=[];this.notesHeadings=[];
    this.unsubscribe=this.visibility=this.resizeObserver=undefined;
    this.menus=undefined;
    if(this.notePin&&this.element.contains(this.notePin))this.element.replaceChildren();
  }
}
