import type { Protyle } from 'siyuan';
import { pluginIdentity } from '../plugin-identity.ts';
import { readerNoteId, type ReaderNoteSelection } from './contracts.ts';
import { readerNotePicker } from './note-picker.ts';
import { readerTemplateDialog } from './template-dialog.ts';
import type { ReaderLibraryPort, ReaderWorkspace, ReaderHeading, ReaderNotesHeading, ReaderTreeNode } from './contracts.ts';
import { ReaderUiStore, readerGeometry, type ReaderWorkspaceUi, type ReaderLayout, type ReaderScrollAnchor, type ReaderRightTab } from './ui-state.ts';
import { ReaderMapsPanel,readerMapsMarkup } from './maps-panel.ts';
import {ReaderAiPanel,type ReaderNoteAnswer} from './ai-panel.ts';
import {readReaderExcerpt} from './source-excerpt.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import {readerAnswerDialog} from './answer-dialog.ts';
import {attributedReaderAnswer} from './answer-note.ts';
import type {ReaderAiService} from './ai-service.ts';
import type {WorkMapPort} from './work-map-types.ts';
import {ReaderReviewPanel} from './review-panel.ts';
import type {ReviewPort} from './review-types.ts';
import {ReaderSourcePicker} from './source-picker.ts';
import {ReaderWorkspacePicker} from './workspace-picker.ts';
import {ReaderPdfView, readerMaterialSwitch, readerPdfViewport, readerPdfCard, readerPdfTools, type ReaderMaterialMode} from './pdf-view.ts';
import type {ReaderReturnAction,ReaderWorkActions,ReaderWorkMaterial} from './work-context.ts';
export interface ReaderWorkNavigation extends ReaderWorkActions {verifyPdfScope?:()=>Promise<void>;isCurrentSource?:()=>boolean;flushWorkState?:()=>Promise<void>;workId:string;title:string;taskTitle:string;rightTab:ReaderRightTab;mapMode:'outline'|'ai';materials:ReaderWorkMaterial[];chooseSource:()=>void;chooseWork:()=>void;chooseTask:()=>void;selectSource:(id:string)=>Promise<void>;onUiChange:(patch:Partial<ReaderWorkspaceUi>)=>void}
export type ReaderEditor=Pick<Protyle,'protyle'|'destroy'|'resize'|'reload'> & {flushPendingTransactions?:()=>Promise<void>};
export type ReaderProtyleOptions=ConstructorParameters<typeof Protyle>[2];
export interface ReaderEditorOwner {element:HTMLElement;editors:ReaderEditor[]}
type NavigationSide='source'|'notes';
interface NavigationState {status:'loading'|'ready'|'error';error:string;generation:number}
interface EditorSlot {editor?:ReaderEditor;scroller?:HTMLElement;ready:boolean;removeScroll?:()=>void;generation:object}
export type OpenGenerationSettings = (kind:'map'|'review',source:HTMLElement,onSaved?:()=>void)=>void;
export interface ReaderWorkspaceOptions {pluginName?:string;initialMaterial?:'pdf'|'document';openNativePdf?:(assetPath:string,page?:number)=>Promise<void>;openGenerationSettings?:OpenGenerationSettings;openConnectionSettings?:(source:HTMLElement)=>void;workMaps?:WorkMapPort;reviews?:ReviewPort;ai?:ReaderAiService;workContext?:ReaderWorkNavigation;custom:ReaderEditorOwner;workspaceId:string;library:ReaderLibraryPort;store:ReaderUiStore;createProtyle:(element:HTMLElement,options:ReaderProtyleOptions)=>ReaderEditor;openPicker:()=>void;createWorkspace:(sourceId:string,title:string)=>Promise<ReaderWorkspace>;pendingCreation:(sourceId:string)=>Promise<{sourceId:string;title:string;operationId:string}|null>;resumeCreation:(sourceId:string,operationId:string)=>Promise<ReaderWorkspace>;openWorkspace:(workspaceId:string)=>Promise<void>;onError:(error:unknown)=>void;onTitle?:(title:string)=>void}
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
  private aiPanel?:ReaderAiPanel;private removeExcerpt?:()=>void;
  private pdf?:ReaderPdfView;
  private reviewPanel?:ReaderReviewPanel;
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
    const [ui,note]=await Promise.all([store.loadWorkspace(workspaceId),this.readNoteSelection(workspace),store.ready()]);if(this.disposed)return;
    if(this.options.workContext){ui.rightTab=this.options.workContext.rightTab;ui.mapMode=this.options.workContext.mapMode;}
    this.workspace=workspace;this.note=note;this.ui=ui;this.options.onTitle?.(workspace.title);
    this.element.dataset.readerWorkspace=workspace.workspaceId;
    this.element.innerHTML=`<header class="reader-toolbar"><button class="reader-home-link" data-reader-picker title="返回首页：选择资料或继续阅读">Reader <span>阅读首页</span></button><span class="reader-spacer"></span><button class="reader-workspace-switch" data-reader-switch-workspace aria-haspopup="dialog"><span class="reader-eyebrow">工作区</span><strong class="reader-workspace-title" data-reader-title></strong><span aria-hidden="true">⌄</span></button><details class="reader-toolbar-more"><summary title="更多操作">更多</summary><div class="reader-toolbar-menu"><button data-reader-verify>检查保存状态</button></div></details></header><div class="reader-status" data-reader-status data-quiet="true" role="status">更改由思源自动保存 · 原文与笔记独立滚动</div><div class="reader-status" data-reader-storage-status role="alert" hidden></div><div class="reader-body-scroll"><main class="reader-columns" data-reader-columns><section class="reader-column reader-source" aria-label="当前阅读资料"><header class="reader-column-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-source-kind>当前资料 · 思源文档</span><strong class="reader-source-title" data-reader-source-title></strong></div><span class="reader-spacer"></span><button class="reader-button reader-source-select" data-reader-select-source aria-haspopup="dialog">选择资料 <span aria-hidden="true">⌄</span></button></header>${readerMaterialSwitch}<div data-reader-document-navigation><div class="reader-chapter-field"><span>本篇章节</span><select class="reader-source-outline" data-reader-source-outline aria-label="原文章节"></select><button data-reader-source-navigation-refresh aria-label="刷新原文章节目录" title="刷新原文章节目录">↻</button></div><p class="reader-navigation-status" data-reader-source-navigation-status role="status" hidden></p></div><div class="reader-editor" data-reader-source-editor></div>${readerPdfViewport}</section><div class="reader-divider" data-reader-divider="reading" role="separator" aria-label="调整原文与笔记比例" aria-orientation="vertical" tabindex="0"></div><section class="reader-column reader-notes" aria-label="共享阅读笔记"><header class="reader-column-header reader-note-header"><div class="reader-heading-group"><span class="reader-eyebrow" data-reader-note-kind></span><strong class="reader-section-title reader-note-title" data-reader-note-title></strong></div><button type="button" data-reader-note-picker aria-haspopup="dialog">选择笔记 <span aria-hidden="true">⌄</span></button></header><div class="reader-notes-toc"><div class="reader-notes-tools"><button data-reader-notes-outline-toggle aria-haspopup="true" aria-expanded="false"></button><button type="button" data-reader-template aria-haspopup="dialog" title="预览并插入笔记模板">插入写作提示</button></div><p class="reader-navigation-status" data-reader-notes-navigation-status role="status" hidden></p><div class="reader-toc-list" data-reader-notes-outline-list hidden><button data-reader-notes-navigation-refresh>刷新目录</button><div data-reader-notes-heading-list></div></div></div><div class="reader-editor" data-reader-notes-editor></div></section><div class="reader-divider" data-reader-divider="right" role="separator" aria-label="调整右栏宽度" aria-orientation="vertical" tabindex="0"></div><aside class="reader-column reader-right" data-reader-right><div class="reader-tabs" role="tablist" aria-label="Reader 工具"><button role="tab" data-reader-tab="ai">AI</button><button role="tab" data-reader-tab="maps">导图</button><button role="tab" data-reader-tab="materials">资料</button><button data-reader-collapse title="收起右栏" aria-label="收起右栏">›</button></div><section class="reader-right-panel" data-reader-panel="ai" role="tabpanel"><div class="reader-unavailable"><h3>AI 尚未接通</h3><p>本轮可使用原文、共享笔记及原文大纲图。真实 Agent、聊天、范围选择和结果采纳暂不可用。</p><p>默认 Agent：未配置。本工作区不会发送笔记或资料到 AI。</p></div></section><section class="reader-right-panel reader-map-panel" data-reader-panel="maps" role="tabpanel" hidden>${readerMapsMarkup()}</section><section class="reader-right-panel" data-reader-panel="materials" role="tabpanel" hidden><h3 class="reader-section-title">本篇资料</h3><p class="reader-unavailable">本篇原文与附件由同篇原文的工作区共享。</p><button class="reader-material-card" data-reader-material-current aria-pressed="true"><strong data-reader-material-title></strong><span data-reader-document-card-state>思源原文 · 正在左侧阅读</span></button>${readerPdfCard}</section>${readerPdfTools}</aside></main></div>`;
    this.element.querySelectorAll('button').forEach(button=>button.classList.add('reader-button'));
    this.query('[data-reader-title]').textContent=workspace.title;this.query('[data-reader-source-title]').textContent=workspace.sourceTitle;this.query('[data-reader-material-title]').textContent=workspace.sourceTitle;
    this.renderWorkContext();this.renderNoteHeader();this.renderOutlines();this.bind();
    this.pdf=new ReaderPdfView({
      root:this.element,workspace,library,state:()=>this.ui!,persist:patch=>this.persist(patch),
      isCurrent:()=>!this.disposed&&this.visible()&&(this.options.workContext?.isCurrentSource?.()??true),
      initialMaterial:this.options.initialMaterial,verifyPdfScope:this.options.workContext?.verifyPdfScope,openNativePdf:this.options.openNativePdf,beforePdf:()=>this.prepareNavigation(),
      modeChanged:(mode,previous)=>this.materialChanged(mode,previous),status:(message,error)=>this.status(message,error),
    });
    this.wasVisible=this.visible();this.unsubscribe=store.subscribe(()=>this.applyLayout());this.applyLayout();
    this.mountEditor('source');this.openNoteEditor();this.wasVisible=this.visible();this.observe();this.pdf.start();
    if(this.options.workContext){let timeout:ReturnType<typeof setTimeout>|undefined;try{await Promise.race([this.editorsReady,new Promise<void>((_,reject)=>{timeout=setTimeout(()=>reject(Error('原生编辑器未能及时就绪，当前资料保留')),30000);})]);}finally{if(timeout)clearTimeout(timeout);}}
  }
  async showPdf():Promise<void>{await this.ready;await this.pdf?.showPdf();}
  async showDocument():Promise<void>{await this.ready;await this.pdf?.showDocument();}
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
  private get documentActive(){return !this.pdf||this.pdf.mode==='document';}
  private materialChanged(mode:ReaderMaterialMode, previous:ReaderMaterialMode){
    if(this.disposed||!this.workspace)return;
    const document=mode==='document';
    this.query('[data-reader-source-editor]').hidden=!document;
    this.query('[data-reader-document-navigation]').hidden=!document;
    const reviews=this.element.querySelector<HTMLElement>('.reader-source-actions');if(reviews)reviews.hidden=!document;
    this.query('[data-reader-source-kind]').textContent=document?'当前资料 · 思源文档':mode==='pdf'?'当前资料 · PDF 原页':this.pdf?.primaryOnly?'当前资料 · PDF':'当前资料';
    const currentWorkRow=this.element.querySelector<HTMLElement>('[data-reader-current-work-source]');if(currentWorkRow)currentWorkRow.hidden=!!this.pdf?.primaryOnly;
    this.query('[data-reader-source-title]').textContent=mode==='pdf'?this.pdf?.fileName??'PDF':this.workspace.sourceTitle;
    this.query('[data-reader-verify]').textContent=document?'检查保存状态':'检查笔记保存状态';
    this.map?.setDocumentActive(document);
    if(document){
      if(previous!=='document')this.restore('source');
      this.ensureAi();
      if(previous!=='document'||this.navigation.source.generation===0)void this.refreshNavigation('source',false);
    }else{
      ++this.navigation.source.generation;++this.chapterGeneration.source;
      this.reviewPanel?.dispose();this.reviewPanel=undefined;
      this.aiPanel?.dispose();this.aiPanel=undefined;this.removeExcerpt?.();this.removeExcerpt=undefined;
      if(this.dialog?.hasAttribute('data-reader-adopt-dialog'))this.closeDialog();
    }
    this.applyLayout();
  }
  private renderWorkContext(){
    const context=this.options.workContext;if(!context)return;
    this.query('[data-reader-title]').textContent=context.title;
    const picker=this.query('[data-reader-picker]');picker.title=picker.textContent='选择阅读工作区';
    picker.classList.remove('reader-home-link');
    this.query('[data-reader-tab="ai"]').textContent='阅读问答';
    this.query('[data-reader-switch-workspace]').title='切换阅读工作区';
    const task=this.element.ownerDocument.createElement('button');task.className='reader-button reader-task-filter';task.dataset.readerWorkTaskButton='';task.textContent='筛选资料：'+context.taskTitle;task.title='按任务筛选阅读资料';task.setAttribute('aria-haspopup','dialog');task.onclick=context.chooseTask;
    this.query('.reader-toolbar-menu').append(task);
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
      button.title=scope.value==='combined'?'生成时将原文和《'+(this.note?.title??'阅读笔记')+'》中已写的正文发送给所选 Agent。只有模板时仅用原文。':'生成时只向所选 Agent 发送当前原文。';
      button.setAttribute('aria-description',button.title);
    };
    scope.onchange=explain;explain();
    footer.append(label,button);
    const current=()=>this.documentActive && !this.disposed && this.visible() && (work.isCurrentSource?.()??true);
    const openSettings=this.options.openGenerationSettings;
    if(openSettings){
      const settings=doc.createElement('button');
      settings.type='button';settings.className='reader-button';settings.dataset.readerReviewGenerationSettings='';
      settings.textContent='题卡 AI 设置';settings.setAttribute('aria-haspopup','dialog');
      settings.onclick=()=>{if(current()&&!this.reviewPanel)openSettings('review',settings);};
      footer.append(settings);
    }
    this.query('[data-reader-source-editor]').after(footer);
    button.onclick=()=>{
      const workspace=this.workspace;
      if(!workspace||this.reviewPanel||this.dialog||!current())return;
      const includesNotes=scope.value==='combined';
      const sameReading=()=>current()&&(!includesNotes||this.workspace===workspace);
      const panel=new ReaderReviewPanel({
        host:this.element,workId:work.workId,workspace,service,noteTitle:this.note?.title,isCurrent:sameReading,
        resolveScope:scope.value==='combined'?async isCurrent=>{
          await this.flushReviewEditors(true);
          if(!isCurrent())throw Error('阅读资料已切换，请返回当前资料复习。');
          if(!service.forReading)throw Error('当前版本缺少合并笔记复习能力，可选择仅原文。');
          return service.forReading(work.workId,workspace,isCurrent);
        }:undefined,
        beforeCapture:includesNotes=>this.flushReviewEditors(!!includesNotes),openSettings:this.options.openConnectionSettings,openGenerationSettings:openSettings,
        onClose:()=>{
          if(this.reviewPanel!==panel)return;
          panel.dispose();
          this.reviewPanel=undefined;
          if(current())button.focus();
        }
      });
      this.reviewPanel=panel;
    };
  }
  private async flushSource(){
    const slot=this.slots.source;
    if(!this.documentActive)throw Error('此工具需要切换到思源原文。');
    if(!slot.ready||!slot.editor)throw Error('原文编辑器尚未就绪，请稍后重试');
    await slot.editor.flushPendingTransactions?.();
  }
  private async flushReviewEditors(includesNotes:boolean){
    if(!includesNotes)return this.flushSource();
    const notes=this.slots.notes;
    if(!notes.ready||!notes.editor)throw Error('笔记编辑器尚未就绪，请稍后重试。');
    await waitForReaderSaves([this.flushSource(),notes.editor.flushPendingTransactions?.()]);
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
  private bind(){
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
    if(this.disposed||!this.ui)return;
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
    const disabled=()=>right&&(this.compact||this.options.store.layout.rightCollapsed||(this.ui?.rightTab==='maps'&&this.options.store.layout.mapExpanded));
    divider.onkeydown=event=>{if(disabled()||!['ArrowLeft','ArrowRight'].includes(event.key))return;event.preventDefault();const sign=event.key==='ArrowRight'?1:-1;if(right)this.layout({rightWidth:Math.max(300,Math.min(4000,this.options.store.layout.rightWidth-sign*20))});else this.layout({leftRatio:Math.max(38,Math.min(62,this.options.store.layout.leftRatio+sign))});};
    const win=this.element.ownerDocument.defaultView;let cancel:(()=>void)|undefined;
    divider.onpointerdown=event=>{if(event.button!==0||disabled())return;event.preventDefault();cancel?.();const start=event.clientX,layout=this.options.store.layout;const geometry=readerGeometry(layout,this.ui!.rightTab,this.measuredWidth,this.compactToolsOpen);const initial=right?geometry.rightWidth:layout.leftRatio;let preview:Partial<ReaderLayout>|undefined;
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
    this.query<HTMLButtonElement>('[data-reader-template]').disabled=this.templateOpening||!!this.note?.unavailable||notesState.status!=='ready';this.renderToc();
  }
  private renderToc(){if(!this.ui)return;const heading=this.notesHeadings.find(h=>h.id===this.ui!.notesChapterId),state=this.navigation.notes;this.query('[data-reader-notes-outline-toggle]').textContent=state.status==='loading'?'目录 · 正在读取…':state.status==='error'?'目录 · 暂不可用（点击重试）':`目录 · ${heading?.text??'未选择章节'} · ${this.notesHeadings.length} 节`;}
  private async selectChapter(side:NavigationSide,id:string){
    const reading=this.refreshNavigation(side),generation=this.chapterGeneration[side];
    if(!await reading||this.disposed||generation!==this.chapterGeneration[side])return;
    const headings=side==='source'?this.sourceHeadings:this.notesHeadings;
    if(!headings.some(h=>h.id===id)){this.status('该章节已不存在或不再属于当前文档，未跳到同名章节。',true);return;}
    this.persist(side==='source'?{sourceChapterId:id}:{notesChapterId:id});this.renderOutlines();if(side==='notes')this.layout({notesOutlineCollapsed:true});
    const slot=this.slots[side],node=slot.scroller?.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
    if(node&&slot.scroller){slot.scroller.scrollTop+=node.getBoundingClientRect().top-slot.scroller.getBoundingClientRect().top;this.capture(side);return;}
    try{await slot.editor?.flushPendingTransactions?.();if(this.disposed||generation!==this.chapterGeneration[side])return;this.mountEditor(side,id);}catch(error){this.status(reason(error),true);}
  }
  private mountEditor(side:'source'|'notes',blockId?:string){if(this.disposed||!this.workspace||!this.ui)return;const slot=this.slots[side],generation={};slot.generation=generation;slot.removeScroll?.();if(slot.editor)this.destroyEditor(slot.editor);slot.editor=undefined;slot.ready=false;slot.scroller=undefined;
    const host=this.query(`[data-reader-${side}-editor]`);host.replaceChildren();const rootId=side==='source'?this.workspace.sourceDocumentId:readerNoteId(this.workspace);
    const editor=this.options.createProtyle(host,{blockId:blockId??rootId,rootId,action:blockId?['cb-get-context']:['cb-get-all'],render:{title:false,breadcrumb:false,gutter:true,scroll:true},after:loaded=>{
      const native=loaded as ReaderEditor;if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}
      queueMicrotask(()=>{if(this.disposed||slot.generation!==generation){this.destroyEditor(native);return;}slot.ready=true;slot.scroller=native.protyle.contentElement??host.querySelector<HTMLElement>('.protyle-content')??undefined;
        if(slot.scroller){if(!blockId)this.restore(side);const onScroll=()=>{if(!this.disposed){this.capture(side);this.scheduleScroll();}};slot.scroller.addEventListener('scroll',onScroll,{passive:true});slot.removeScroll=()=>slot.scroller?.removeEventListener('scroll',onScroll);}
        if(this.slots.source.ready&&(this.slots.notes.ready||this.note?.unavailable))this.finishEditors();
        this.resize();
      });
    }});
    if(this.disposed||slot.generation!==generation){this.destroyEditor(editor);return;}slot.editor=editor;this.options.custom.editors.push(editor);
  }
  private destroyEditor(editor:ReaderEditor){if(this.destroyed.has(editor))return;this.destroyed.add(editor);this.options.custom.editors=this.options.custom.editors.filter(item=>item!==editor);try{editor.destroy();}catch(error){this.options.onError(error);}}
  private restore(side:'source'|'notes'){const scroller=this.slots[side].scroller,anchor=this.ui?.[side==='source'?'sourcePosition':'notesPosition'];if(!scroller||!anchor)return;const block=anchor.blockId?scroller.querySelector<HTMLElement>(`[data-node-id="${anchor.blockId}"]`):null;scroller.scrollTop=block?scroller.scrollTop+block.getBoundingClientRect().top-scroller.getBoundingClientRect().top-anchor.offset:anchor.scrollTop;}
  private capture(side:'source'|'notes'){const slot=this.slots[side];if(!this.ui||!slot.ready||!slot.scroller||(side==='source'&&!this.documentActive))return;const scroller=slot.scroller,top=scroller.getBoundingClientRect().top;const node=Array.from(scroller.querySelectorAll<HTMLElement>('[data-node-id]')).find(block=>block.getBoundingClientRect().bottom>top);const anchor:ReaderScrollAnchor={blockId:node?.dataset.nodeId??null,offset:node?node.getBoundingClientRect().top-top:0,scrollTop:Math.max(0,scroller.scrollTop)};this.ui[side==='source'?'sourcePosition':'notesPosition']=anchor;}
  private scheduleScroll(){if(this.scrollTimer)clearTimeout(this.scrollTimer);this.scrollTimer=setTimeout(()=>{this.scrollTimer=undefined;if(this.ui)this.persist({sourcePosition:this.ui.sourcePosition,notesPosition:this.ui.notesPosition});},180);}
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
    const geometry=readerGeometry(layout,this.ui.rightTab,this.measuredWidth,this.compactToolsOpen);
    const {compact,toolsOpen,dividerWidth}=geometry;
    this.compact=compact;if(!compact)this.compactToolsOpen=false;
    const rail=compact&&!toolsOpen;
    const columns=this.query('[data-reader-columns]');
    columns.style.gridTemplateColumns=`${geometry.sourceWidth}px ${dividerWidth}px ${geometry.notesWidth}px ${dividerWidth}px ${geometry.rightWidth}px`;
    this.element.dataset.readerLayout=compact?'compact':'wide';
    const right=this.query('[data-reader-right]'),collapse=this.query('[data-reader-collapse]');
    right.dataset.collapsed=String(!toolsOpen);
    right.dataset.readerToolState=rail?'rail':toolsOpen?'open':'folded';
    this.query('.reader-tabs').setAttribute('role',rail?'group':'tablist');
    collapse.hidden=rail;collapse.textContent=toolsOpen?'›':'‹';
    collapse.title=toolsOpen?'收起右栏':'展开右栏';
    collapse.setAttribute('aria-label',collapse.title);collapse.setAttribute('aria-expanded',String(toolsOpen));
    this.query('[data-reader-notes-outline-list]').hidden=layout.notesOutlineCollapsed;
    this.query('[data-reader-notes-outline-toggle]').setAttribute('aria-expanded',String(!layout.notesOutlineCollapsed));
    const expand=this.query('[data-reader-map-expand]');
    expand.hidden=compact;expand.textContent=layout.mapExpanded?'还原':'扩大';expand.setAttribute('aria-expanded',String(layout.mapExpanded));
    const materialTools=this.query('[data-reader-pdf-tools]');
    materialTools.hidden=true;
    materialTools.id=this.tabIdPrefix+'-pdf-tools';
    this.element.querySelectorAll<HTMLButtonElement>('[data-reader-tab]').forEach(button=>{
      const tab=button.dataset.readerTab,active=tab===this.ui!.rightTab,panel=this.query(`[data-reader-panel="${tab}"]`);
      if(rail){button.removeAttribute('role');button.removeAttribute('aria-selected');button.setAttribute('aria-expanded','false');}
      else{button.setAttribute('role','tab');button.setAttribute('aria-selected',String(active));button.removeAttribute('aria-expanded');}
      button.hidden=!compact&&!toolsOpen;button.tabIndex=rail||active?0:-1;button.id=`${this.tabIdPrefix}-${tab}-tab`;
      const articleOnly=tab!=='materials'&&!this.documentActive;
      panel.id=`${this.tabIdPrefix}-${tab}-panel`;panel.hidden=!toolsOpen||!active||articleOnly;
      button.setAttribute('aria-controls',articleOnly?materialTools.id:panel.id);panel.setAttribute('aria-labelledby',button.id);
      if(articleOnly&&active&&toolsOpen){
        materialTools.hidden=false;materialTools.setAttribute('aria-labelledby',button.id);
        this.query('[data-reader-pdf-tool-title]').textContent=tab==='maps'?'PDF 导图':'PDF 阅读问答';
        const loading=this.pdf?.mode==='loading';
        this.query('[data-reader-pdf-tool-description]').textContent=loading?'正在核对本篇资料…':
          '当前工具只读取思源文档。PDF 原页可在左栏阅读，阅读笔记可在中栏编辑。';
        this.query('[data-reader-tool-document]').hidden=loading||!!this.pdf?.primaryOnly;
      }
    });
    this.query('[data-reader-divider="reading"]').setAttribute('aria-valuenow',String(layout.leftRatio));
    const rightDivider=this.query('[data-reader-divider="right"]'),disabled=compact||!toolsOpen||(this.ui.rightTab==='maps'&&layout.mapExpanded);
    rightDivider.setAttribute('aria-valuenow',String(Math.round(geometry.rightWidth)));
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
    const start=()=>{this.composingNote=true;};
    const end=()=>{this.composingNote=false;if(this.noteRefreshDeferred){this.noteRefreshDeferred=false;void this.refreshNoteSelection();}};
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
    if(!this.visible()||this.element.ownerDocument.visibilityState==='hidden'){
      this.wasVisible=false;
      this.reviewPanel?.dispose();
      this.reviewPanel=undefined;
      return;
    }
    if(!this.wasVisible){this.wasVisible=true;void this.refreshNoteSelection();}
    this.pdf?.layoutChanged();
    if(this.element.clientWidth>0&&this.element.clientHeight>0){
      if(this.documentActive&&this.slots.source.ready)this.slots.source.editor?.resize();
      if(this.slots.notes.ready)this.slots.notes.editor?.resize();
    }
    if(this.ui.rightTab==='maps'&&!this.query('[data-reader-panel="maps"]').hidden){
      void this.ensureMap();
      this.map?.resize();
    }
  }
  private ensureAi(){
    const workspace=this.workspace,work=this.options.workContext;
    if(this.aiPanel || !this.documentActive || !this.options.ai || !workspace || !work || this.disposed)return;
    const current=()=>this.documentActive && !this.disposed && this.visible() && this.element.style.visibility!=='hidden' && (work.isCurrentSource?.()??true);
    const visible=()=>this.ui?.rightTab==='ai' && !this.query('[data-reader-panel="ai"]').hidden &&
      !this.disposed && this.visible() && this.element.style.visibility!=='hidden';
    this.aiPanel=new ReaderAiPanel({
      element:this.query('[data-reader-panel="ai"]'),workId:work.workId,service:this.options.ai,
      openConnectionSettings:this.options.openConnectionSettings,isVisible:visible,isCurrentSource:current,
      source:()=>({id:workspace.sourceDocumentId,title:workspace.sourceTitle}),
      beforeCapture:()=>this.flushSource(),
      adoptAnswer:this.options.library.saveAnswerToChapter?(answer,verify,active)=>this.previewAnswer(this.workspace!,answer,verify,active):undefined,
    });
    const host=this.query('[data-reader-source-editor]'),doc=host.ownerDocument;
    const action=doc.createElement('button');action.type='button';action.dataset.readerUseSelection='';
    action.className='reader-button reader-excerpt-action';action.textContent='就选段提问';action.hidden=true;
    this.query('.reader-chapter-field').append(action);
    let selected:ReaderExcerpt|null=null;
    const selectionChanged=()=>{
      if(!current())return;
      // Keyboard users can move focus from their highlighted text to this button.
      if(doc.activeElement===action && selected)return;
      try{selected=readReaderExcerpt(host,workspace.sourceDocumentId);}catch{selected=null;}
      action.hidden=!selected;
    };
    doc.addEventListener('selectionchange',selectionChanged);
    host.addEventListener('pointerup',selectionChanged);host.addEventListener('keyup',selectionChanged);
    this.removeExcerpt=()=>{doc.removeEventListener('selectionchange',selectionChanged);host.removeEventListener('pointerup',selectionChanged);host.removeEventListener('keyup',selectionChanged);action.remove();};
    action.onpointerdown=e=>{if(e.button===0)e.preventDefault();};
    action.onclick=async()=>{
      const captured=selected;
      if(!current() || !captured)return;
      try{
        await this.showQuestionPanel();
        if(current())this.aiPanel?.useExcerpt(captured);
      }catch(e){if(current())this.status(reason(e),true);}
    };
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
      this.element.querySelector<HTMLElement>(`[data-reader-ai-adopt="${answer.messageId}"]`)?.focus();
    };
    const dialog:HTMLElement=readerAnswerDialog({
      document:doc,title:workspace.sourceTitle,noteTitle:this.note?.linked?this.note.title:undefined,headings,selected:this.ui?.notesChapterId??null,
      content:attributedReaderAnswer(answer.content),close,save:async headingId=>{
        if(!current())throw Error('阅读资料或会话已切换，请重新预览。');
        await verify();await this.slots.notes.editor?.flushPendingTransactions?.();
        if(!current())throw Error('目标已变化，请重新预览。');
        await save.call(library,workspace,headingId,answer,current);
        if(!current())return;
        this.slots.notes.editor?.reload(false);
        this.status('回答已存入共享笔记 · '+(headings.find(h=>h.id===headingId)?.text??'所选章节'));
        close();
      }
    });
    this.dialog=dialog;this.element.append(dialog);dialog.querySelector('select')?.focus();
  }
  private ensureMap(){if(!this.documentActive||!this.workspace||!this.ui||this.map||this.disposed)return;this.map=new ReaderMapsPanel({workMaps:this.options.workMaps,openGenerationSettings:this.options.openGenerationSettings,isCurrentSource:this.options.workContext?.isCurrentSource,
    beforeCapture:()=>this.flushSource(),
    beforeOutlineCheck:async()=>{await this.slots.source.editor?.flushPendingTransactions?.();},beginOutlineCheck:()=>{
    const read=this.navigation.source.generation,action=this.chapterGeneration.source;
    return headings=>{if(this.disposed||read!==this.navigation.source.generation||action!==this.chapterGeneration.source)return false;++this.navigation.source.generation;++this.chapterGeneration.source;this.acceptNavigation('source',headings);return true;};
  },workId:this.options.workContext?.workId,element:this.query('[data-reader-panel="maps"]'),workspace:this.workspace,library:this.options.library,state:()=>this.ui!,persist:patch=>this.persist(patch),locate:(ref,isCurrent)=>this.locateReference(ref,isCurrent)});}
  private selectWorkspace(){if(this.options.workContext){this.options.workContext.chooseWork();return;}if(!this.workspace||this.workspacePicker||this.sourcePicker)return;this.workspacePicker=new ReaderWorkspacePicker({element:this.element,current:this.workspace,library:this.options.library,create:this.options.createWorkspace,pending:this.options.pendingCreation,resume:this.options.resumeCreation,open:this.options.openWorkspace,onClose:()=>{this.workspacePicker=undefined;}});}
  private selectOriginal(){if(this.options.workContext){this.options.workContext.chooseSource();return;}if(!this.workspace||this.sourcePicker||this.workspacePicker)return;this.sourcePicker=new ReaderSourcePicker({element:this.element,current:this.workspace,library:this.options.library,create:this.options.createWorkspace,pending:this.options.pendingCreation,resume:this.options.resumeCreation,open:this.options.openWorkspace,onClose:()=>{this.sourcePicker=undefined;}});}
  private async locateReference(ref:ReaderTreeNode['sourceRefs'][number],isCurrent:()=>boolean=()=>true){
    if(!this.documentActive||this.disposed||!this.workspace||!isCurrent())return;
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
    if(kind==='map')this.map?.generationPreferenceChanged();
    else this.reviewPanel?.generationPreferenceChanged();
  }
  updateWorkTools(rightTab:ReaderRightTab,mapMode:'outline'|'ai'){if(this.disposed||!this.ui)return;const changed=this.ui.mapMode!==mapMode||(rightTab==='maps'&&this.ui.rightTab!=='maps');this.ui.rightTab=rightTab;this.ui.mapMode=mapMode;this.applyLayout();if(changed)this.map?.refresh();}
  async prepareNavigation():Promise<void>{
    if(this.disposed)return;
    await waitForReaderSaves([this.aiPanel?.flushDraft(),
      ...Object.values(this.slots).map(async slot=>slot.editor?.flushPendingTransactions?.())]);
    if(this.disposed)return;this.capture('source');this.capture('notes');
    if(this.ui&&this.workspace)await this.options.store.updateWorkspace(this.workspace.workspaceId,{sourcePosition:this.ui.sourcePosition,notesPosition:this.ui.notesPosition});
  }
  dispose(){if(this.disposed)return;this.cancelEditors(Error('阅读视图已关闭'));if(this.scrollTimer)clearTimeout(this.scrollTimer);this.capture('source');this.capture('notes');if(this.ui)this.persist({sourcePosition:this.ui.sourcePosition,notesPosition:this.ui.notesPosition});this.disposed=true;this.pdf?.dispose();this.removeExcerpt?.();this.reviewPanel?.dispose();this.sourcePicker?.dispose();this.workspacePicker?.dispose();this.unsubscribe?.();this.visibility?.disconnect();this.resizeObserver?.disconnect();this.map?.dispose();this.aiPanel?.dispose();this.closeDialog();this.cleanup.forEach(fn=>fn());for(const slot of Object.values(this.slots)){slot.generation={};slot.removeScroll?.();if(slot.editor)this.destroyEditor(slot.editor);slot.editor=undefined;}this.options.custom.editors=[];}
}
