import {fingerprintPdf,isPdfFileName} from './pdf-attachment.ts';
import {ReaderAiTasks,type ReaderAiTask,type ReaderTaskTarget,type TaskLabels} from './ai-tasks.ts';
import {drainLocal} from '../work/local-journal.ts';
import {ReaderArticleWhole} from './article-whole.ts';
import {ReaderPdfWhole} from './pdf-whole.ts';
import {ReaderPdfJobs} from './pdf-jobs.ts';
import {ReaderPdfJobsPanel,PDF_JOBS_CSS} from './pdf-jobs-panel.ts';
import {ReaderPdfHostLifecycle} from './pdf-host-lifecycle.ts';
import {ReaderDocumentAnalysisService} from './document-analysis-service.ts';
import type { Plugin, openTab } from 'siyuan';
import {isValidDocumentRootId} from '../core.ts';
import type {FocusPort} from '../work/focus-timer.ts';
import type { StoragePort } from '../work/store.ts';
import type { ReaderLibraryPort, ReaderWorkspace } from './contracts.ts';
import { supportsReaderVersion } from './host.ts';
import { ReaderUiStore } from './ui-state.ts';
import { isReaderViewVisible, ReaderWorkspaceView, type ReadingActivity,type ShelfReading,type BookShelfActions,type ReaderEditor, type ReaderProtyleOptions } from './workspace.ts';
import { READER_CSS } from './styles.ts';
import { ReaderCreationRequests } from './creation-request.ts';
import {ReaderSourcePicker} from './source-picker.ts';
import { registerReaderTab } from './tab-registration.ts';
import {ReaderWorkReading,type RecentWorkReading} from './work-reading.ts';
import {ReaderPdfImports} from './pdf-import.ts';
import {ReaderEpubImports} from './epub-import.ts';
import {pdfAssetUrl} from './pdf-attachment.ts';
import {NativeReaderPdfOcr} from './pdf-ocr.ts';
import {ReaderPdfTextService} from './pdf-text.ts';
import {ReaderWorkHome} from './work-home.ts';
import {ReaderWorkView,type HistoricalReading} from './work-view.ts';
import {markPluginRoot,pluginIdentity,scopePluginStyles} from '../plugin-identity.ts';
import type {ReaderReturnAction,ReaderWorkActions,ReaderWorkContextPort} from './work-context.ts';
export type {ReaderReturnAction} from './work-context.ts';
import {ReaderAiService,type ReaderAiOptions} from './ai-service.ts';
import {ReaderAiStore} from './ai-store.ts';
import {WorkMapService} from './work-map-service.ts';
import type {ReviewBinding,ShelfReview} from './review-types.ts';
import {ReviewService} from './review-service.ts';
import {flushStudyWrites} from './study-session.ts';
import {ReaderGenerationSettings} from './generation-settings.ts';
import {ReaderModelApiSettingsSession} from './model-api-settings-session.ts';
import type {WorkMapArchive} from './work-map-types.ts';
import {ReaderAiContext,type ReaderAiContextPort} from './ai-context.ts';
import type {ReaderModelChatOptions} from './ai-panel.ts';
const finishPreviousUnload = Symbol.for('hermes-workbench.reader-unload.v1');
export interface ReaderCustom {[finishPreviousUnload]?:()=>void;type:string;element:HTMLElement;data:{workspaceId:string|null;workId?:string};editors:ReaderEditor[];tab?:{updateTitle(title:string):void}}
interface WorkSourceEntry {sourceId:string;history?:HistoricalReading;task?:ReaderTaskTarget;returnAction?:ReaderReturnAction;validateSource?:()=>Promise<void>;material?:'document'|'pdf';expectedReading?:RecentWorkReading}
type ReadingBinding=Pick<ShelfReading,'sourceId'|'workspaceId'|'workId'|'operationId'>;
interface TabMount {
  layout?:ReaderUiStore;
  ready?:Promise<void>;
  wake?:(explicit?:boolean)=>void;
  cancel?:()=>void;
}
export interface ReaderFeatureOptions extends ReaderWorkActions,ReaderModelChatOptions {
  openShelf?:()=>Promise<void>;
  onReadingActivity?:(entry:ReadingActivity,element:HTMLElement)=>void;
  bookShelf?:BookShelfActions;
  onShelfReading?:(entry:ShelfReading)=>void;
  taskLabels?:TaskLabels;
  sidebars?:import('./sidebar.ts').ReadingSidebars;
  focusTimer?:FocusPort;
  openActions?:(view:'actions'|'tasks')=>void;
  onModelProvidersChanged?:()=>void;
  ai?:Omit<ReaderAiOptions,'store'|'context'>&{context?:ReaderAiContextPort};
  plugin:Pick<Plugin,'name'|'app'|'models'|'addTab'|'addCommand'|'addTopBar'> & Partial<Pick<Plugin,'getOpenedTab'>>;
  sdk:{openTab:(options:Parameters<typeof openTab>[0])=>Promise<unknown>;createProtyle:(element:HTMLElement,options:ReaderProtyleOptions)=>ReaderEditor};
  workContext?:ReaderWorkContextPort;openConnectionSettings?:(source:HTMLElement,onReturn?:()=>void)=>void;
  pdfSources?:(sourceIds:string[])=>Promise<ReadonlySet<string>>;
  listGenerationWorks?:(workId?:string)=>Promise<{id:string;title:string;unavailable?:boolean}[]>;manageWorks?:()=>void|Promise<void>;
  currentDocumentId:()=>string|null;
  library:ReaderLibraryPort;storage:StoragePort;document?:Document;
}
const reason=(error:unknown)=>error instanceof Error?error.message:String(error);
function hasWorkMapArchive(library:ReaderLibraryPort):library is ReaderLibraryPort&WorkMapArchive {
  const a=library as Partial<WorkMapArchive>;
  return typeof a.listWorkMaps==='function'&&typeof a.loadWorkMap==='function'&&typeof a.saveWorkMap==='function';
}
/** One synchronous registration, immutable Custom.data identity, and one view per host Custom. */
export class ReaderFeature {
  private readonly store:ReaderUiStore;private readonly doc:Document;private style?:HTMLStyleElement;
  private readonly views=new Map<ReaderCustom,ReaderWorkspaceView|ReaderWorkView>();private readonly pending=new Map<ReaderCustom,TabMount>();
  private readonly pickerRenders=new Map<ReaderCustom,object>();private creating=false;private readonly sourcePickers=new Map<ReaderCustom,ReaderSourcePicker>();
  private readonly pickers=new Set<ReaderCustom>();private readonly opening=new Map<string,Promise<unknown>>();
  private shelfRequest?:object;
  private readonly articleEntries=new Map<string,{shelfPdf?:RecentWorkReading['pdf']}>();
  private readonly workEntries=new Map<string,{sourceId?:string;focusing:boolean}>();
  private disposed=false;private topbarAdded=false;
  private unloading?: Promise<void>;
  private storageDrain?: Promise<void>;
  private readonly requests:ReaderCreationRequests;
  private readonly tabId:string;
  private readonly workMaps?:WorkMapService;private readonly ai?:ReaderAiService;private readonly workReading?:ReaderWorkReading;private readonly homes=new Map<ReaderCustom,ReaderWorkHome>();
  private readonly articleContext?:ReaderAiContextPort;
  private readonly pdfText?:ReaderPdfTextService;
  private readonly pdfWhole?:ReaderPdfWhole;
  private readonly articleWhole?:ReaderArticleWhole;
  private readonly pdfJobs?:ReaderPdfJobs;private pdfJobsPanel?:ReaderPdfJobsPanel;
  private pdfLifecycle?:ReaderPdfHostLifecycle;
  private readonly reviews?:ReviewService;
  private readonly tasks:ReaderAiTasks;
  aiTasks():readonly ReaderAiTask[]{return this.tasks.list();}
  restoreAiTasks(){
    if(this.options.taskLabels&&!this.disposed&&!this.unloading)return this.tasks.restore(this.options.taskLabels);
  }
  dismissAiTask(id:string){this.tasks.dismiss(id);}
  observeAiTasks(listener:()=>void){return this.tasks.observe(listener);}
  private task(id:string,action:'open'|'pause'|'resume'){
    if(this.disposed||this.unloading)throw Error('阅读功能已关闭。');
    return this.tasks.target(id,action);
  }
  async openAiTask(id:string){
    const task=this.task(id,'open'),{workId,sourceId,material,workspaceId}=task;
    let expectedWorkspace=workspaceId;
    const stale=()=>Error('原任务或阅读记录已变化，请在项目选择原资料。');
    const validateSource=async()=>{
      if(expectedWorkspace||task.restored){
        const bound=(await this.workReading?.read(workId))?.bindings[sourceId]?.workspaceId;
        if(!bound||expectedWorkspace&&bound!==expectedWorkspace)throw stale();
        expectedWorkspace=bound;
      }
      this.task(id,'open');
    };
    if(task.restored){
      // An index entry never authorizes a request or a new reading binding.
      // Only inspect the original journal after an explicit user action.
      await validateSource();
      if(!this.options.workContext)throw stale();
      await this.options.workContext.assertSource(workId,sourceId);
      if(task.kind==='analysis'||task.kind==='guide'){
        if(!task.jobId||!await this.analysisFor(task).matchesTask(workId,sourceId,task.jobId))throw stale();
      }else if(task.kind==='map'){
        if(!workspaceId||!task.operationId||!await this.workMaps?.matchesTask(workId,sourceId,workspaceId,task.operationId,material==='pdf'))throw stale();
      }else if(task.kind==='question'){
        const chat=(await this.ai?.state(workId))?.chats.find(c=>c.id===task.chatId);
        const scope=chat?.run?.scope;
        if(!scope||chat?.run?.attemptId!==task.operationId||scope.documentId!==sourceId||
          (scope.kind==='pdf-pages'||scope.kind==='pdf-document')!==(material==='pdf'))throw stale();
      }
      // Review panels already check the exact operation and selected notes
      // in existing-only mode, with automatic generation explicitly disabled.
    }
    if(task.kind==='question'){
      if(!this.ai||!task.chatId||!task.operationId)throw Error('阅读问答暂不可用。');
      await this.ai.verifyQuestionTask(workId,task.chatId,task.operationId);
    }
    await validateSource();
    await this.enterWork(workId,{sourceId,material,task,validateSource});
  }
  private analysisFor(target:ReaderTaskTarget){
    const service=(target.material==='pdf'?this.pdfWhole:this.articleWhole)?.analysis;
    if(!service)throw Error('原分析服务暂不可用。');
    return service;
  }
  async pauseAiTask(id:string){
    const task=this.task(id,'pause');
    if(task.kind==='pdf')return this.pdfJobs!.pause(task.workId,task.sourceId,task.operationId);
    this.analysisFor(task).pauseTracked(task.workId,task.sourceId,task.attempt!);
  }
  async resumeAiTask(id:string){
    const task=this.task(id,'resume');
    if(task.kind==='pdf')return this.pdfJobs!.enqueue(task.workId,task.sourceId,task.operationId);
    await this.analysisFor(task).resumeTracked(task.workId,task.sourceId,task.jobId!,task.kind==='guide',()=>{
      this.task(id,'resume');return true;
    });
  }
  private readonly pdfImports?:ReaderPdfImports;
  private readonly epubImports?:ReaderEpubImports;
  private generationSettings?:ReaderGenerationSettings;
  constructor(private readonly options:ReaderFeatureOptions){
    this.requests=new ReaderCreationRequests(options.storage);
    if(options.workContext&&options.library.readPdfForAi){
      const context=options.workContext;
      this.pdfText=new ReaderPdfTextService({storage:options.storage,library:options.library,document:options.document,ocr:new NativeReaderPdfOcr({storage:options.storage}),verifySource:(workId,sourceId)=>
        context.assertReviewSource?context.assertReviewSource(workId,sourceId):context.assertSource(workId,sourceId)});
      this.pdfJobs=new ReaderPdfJobs({pdf:this.pdfText,storage:options.storage,namespace:options.plugin.name});
    }
    this.tasks=new ReaderAiTasks(this.pdfJobs,options.taskLabels?options.storage:undefined);
    if(options.workContext&&(options.ai||options.openModelChat)){
      this.articleContext=options.ai?.context??new ReaderAiContext(options.workContext,undefined,options.document,this.pdfText,()=>this.pdfWhole,()=>this.articleWhole);
    }
    if(options.workContext)this.workReading=new ReaderWorkReading({storage:options.storage,context:options.workContext,library:options.library,positions:id=>this.store.positionIds(id)});
    if(options.workContext)this.epubImports=new ReaderEpubImports({storage:options.storage,context:options.workContext,dom:options.document});
    if(this.workReading && options.workContext && options.library.bindPdfAttachment){
      const reading=this.workReading;
      this.pdfImports=new ReaderPdfImports({storage:options.storage,context:options.workContext,library:options.library,
        prepare:(workId,sourceId,current)=>reading.open(workId,sourceId,current)});
    }
    if(options.ai&&options.workContext&&this.workReading){
      const ai=options.ai,reading=this.workReading,context=this.articleContext!;
      this.ai=new ReaderAiService({...ai,aiTasks:this.tasks,store:new ReaderAiStore(options.storage),context});
      const articleAccess={
        aiTasks:this.tasks,config:ai.config,context,storage:options.storage,
        checkWork:async(workId:string)=>{if(!(await ai.work.listWorks()).includes(workId))throw Error('项目正式关联已变化，请重新打开项目');},
        workspace:async(workId:string,sourceId:string,workspaceId:string,expectedOperationId?:string)=>{
          const binding=(await reading.read(workId)).bindings[sourceId];
          if(!binding||binding.workspaceId!==workspaceId||expectedOperationId!==undefined&&binding.operationId!==expectedOperationId)throw Error('该阅读记录与项目资料不符');
          const workspace=await options.library.loadWorkspace(workspaceId,binding.operationId,expectedOperationId?sourceId:undefined);
          if(workspace.sourceDocumentId!==sourceId||workspace.workspaceId!==workspaceId)throw Error('原生阅读记录与所选资料不符');
          return workspace;
        }
      };
      const reviewSource=options.workContext.assertReviewSource?.bind(options.workContext);
      const reviewContext=!ai.context&&reviewSource?new ReaderAiContext({assertSource:reviewSource}):context;
      this.reviews=new ReviewService({...articleAccess,context:reviewContext,captureMaterial:async(workId,sourceId,pdf,query)=>{
        if(pdf){const value=await this.pdfWhole?.restore(workId,sourceId);if(!value?.ready)throw Error('请先在「AI 全文分析」准备并分析整份 PDF，再开始复习。');return this.pdfWhole!.captureReview(workId,sourceId,value.ready.questionScope,query);}
        return context.capture(workId,sourceId,'document',query);
      },captureNotes:workspace=>{
        if(!options.library.reviewNotes)throw Error('当前宿主缺少共享笔记读取能力，可选择仅原文复习。');
        return options.library.reviewNotes(workspace,this.doc);
      }});
      if(hasWorkMapArchive(options.library))this.workMaps=new WorkMapService({...articleAccess,archive:options.library,pdfContext:this.pdfText,wholePdf:()=>this.pdfWhole});
    }
    if(this.pdfText&&this.workMaps&&options.ai){
      const analysis=new ReaderDocumentAnalysisService({aiTasks:this.tasks,storage:options.storage,config:options.ai.config,pdf:this.pdfText,preferredAgent:id=>this.workMaps!.preferredAgent(id)});
      this.pdfWhole=new ReaderPdfWhole(this.pdfText,analysis,this.pdfJobs);
    }
    if(this.articleContext instanceof ReaderAiContext&&this.workMaps&&options.ai){
      const context=this.articleContext;
      const source={readPreparedDocument:(workId:string,sourceId:string,opts?:{signal?:AbortSignal})=>context.readArticleDocument(workId,sourceId,opts),
        checkDocumentBinding:context.checkArticleDocument.bind(context)};
      this.articleWhole=new ReaderArticleWhole(source,new ReaderDocumentAnalysisService({aiTasks:this.tasks,storage:options.storage,config:options.ai.config,article:source,preferredAgent:id=>this.workMaps!.preferredAgent(id)}));
    }
    this.doc=options.document??document;this.store=new ReaderUiStore(options.storage);
    const owner=this;
    function resized(this:ReaderCustom){
      owner.pending.get(this)?.wake?.();
      owner.views.get(this)?.resize();
    }
    this.tabId=registerReaderTab(options.plugin,{
      init:function(this:ReaderCustom){owner.init(this);},
      destroy:function(this:ReaderCustom){owner.destroy(this);},
      beforeDestroy:function(this:ReaderCustom){
        owner.pending.get(this)?.cancel?.();
        owner.views.get(this)?.dispose();
      },
      resize:resized,update:resized,
    });
    const identity=pluginIdentity(options.plugin.name);
    const langText=options.openShelf?identity.displayName+' · 书架':
      options.workContext?identity.readerTitle+' · 选择阅读项目':'打开 '+identity.readerTitle+' 阅读项目';
    options.plugin.addCommand({langKey:identity.readerCommand,langText,callback:this.openReaderEntry});
  }
  private readonly openReaderEntry=async()=>{
    if(this.disposed||this.unloading)return;
    try{
      if(this.options.openShelf)await this.options.openShelf();
      else await this.open();
    }catch(error){if(!this.disposed&&!this.unloading)this.notice(error);}
  };
  // The host may keep the plugin alive for days after the last reader closes.
  // PDF preparation and settings also own this sheet independently of tabs.
  private readonly notices=new Set<()=>void>();
  private releaseStyles(){
    if(this.pdfJobsPanel||this.notices.size)return;
    for(const ticket of this.pending.values())if(ticket.ready)return;
    this.style?.remove();this.style=undefined;
  }
  private mountStyles(){
    if(this.style||this.disposed)return;
    const style=this.doc.createElement('style'),name=this.options.plugin.name;
    style.dataset.readerStyle=name;
    style.textContent=scopePluginStyles(READER_CSS+'\n'+PDF_JOBS_CSS,name);
    this.doc.head.append(style);this.style=style;
  }
  mountGenerationSettings(host:HTMLElement,manageConnections:()=>void){
    const listWorks=this.options.listGenerationWorks;
    if(this.disposed||this.unloading||!listWorks)return;
    const session=this.options.ai?new ReaderModelApiSettingsSession(this.options.ai.config):undefined;
    return new ReaderGenerationSettings({
      source:host,host,embedded:true,manageConnections,modelProviders:session,
      listWorks:()=>listWorks(),pluginName:this.options.plugin.name,models:this.reviews?.generationSettings(),
      onClose:()=>session?.close(),onChange:id=>this.refreshGenerationChoices(id),
    });
  }
  openGenerationSettings(source:HTMLElement,workId?:string,initialPurpose?:'map'|'review'):void {
    const listWorks=this.options.listGenerationWorks;
    if(this.disposed||this.unloading||!listWorks)return;
    if(this.generationSettings){this.generationSettings.focus();return;}
    const modelApi=this.options.ai?new ReaderModelApiSettingsSession(this.options.ai.config):undefined;
    this.generationSettings=new ReaderGenerationSettings({
      modelProviders:modelApi,
      source,workId,initialPurpose,listWorks:()=>listWorks(workId),pluginName:this.options.plugin.name,
      models:this.reviews?.generationSettings(),openConnectionSettings:this.options.openConnectionSettings,
      onClose:()=>{modelApi?.close();this.generationSettings=undefined;this.releaseStyles();},
      onModelApiSaved:()=>{this.refreshGenerationChoices();this.options.onModelProvidersChanged?.();},
      onChange:id=>this.refreshGenerationChoices(id),
    });
  }
  modelProvidersChanged():void {
    if(this.disposed||this.unloading)return;
    this.generationSettings?.providersChanged();
    this.refreshGenerationChoices();
  }
  private refreshGenerationChoices(workId?:string):void {
    for(const [tab,view] of this.views){
      if(!(view instanceof ReaderWorkView)||workId&&tab.data.workId!==workId)continue;
      view.generationPreferenceChanged('map');
      view.generationPreferenceChanged('review');
    }
  }
  onLayoutReady():void{
    if(this.disposed||this.unloading||this.topbarAdded)return;
    this.topbarAdded=true;
    const identity=pluginIdentity(this.options.plugin.name);
    const title=this.options.openShelf?identity.displayName+' · 书架':
      this.options.workContext?identity.readerTitle+' · 选择阅读项目':identity.readerTitle;
    const entry={id:identity.readerToolbarId,icon:'iconBook',title,position:'right' as const,callback:this.openReaderEntry};
    this.options.plugin.addTopBar(entry);
    if(this.pdfJobs){
      void this.options.library.version().then(version=>{
        if(this.disposed||this.unloading||!supportsReaderVersion(version))return;
        this.pdfLifecycle=new ReaderPdfHostLifecycle(this.pdfJobs!,this.doc);
        const open=()=>{if(this.disposed||this.unloading)return;if(this.pdfJobsPanel&&!this.pdfJobsPanel.closed){this.pdfJobsPanel.focus();return;}this.mountStyles();this.pdfJobsPanel=new ReaderPdfJobsPanel(this.pdfJobs!,this.doc,this.options.plugin.name,(w,s)=>this.enterWork(w,{sourceId:s,material:'pdf'}),()=>{this.pdfJobsPanel=undefined;this.releaseStyles();});};
        const entry={id:identity.readerToolbarId+'-pdf-jobs',icon:'iconHistory',title:'资料处理 · PDF 后台准备',position:'right' as const,callback:open};this.options.plugin.addTopBar(entry);
        this.options.plugin.addCommand({langKey:identity.readerCommand+'-pdf-jobs',langText:'打开资料处理 · PDF 后台准备',callback:open});
        return this.pdfJobs!.start();
      }).catch(error=>this.notice(error));
    }
  }
  open():Promise<void>{if(this.disposed||this.unloading)return Promise.resolve();for(const custom of this.pickers){const ticket=this.pending.get(custom);if(ticket)void this.renderPicker(custom,ticket);}return this.openTab(null,this.options.workContext?'Reader · 选择阅读项目':'Reader · 阅读首页');}
  openWorkspace(workspaceId:string):Promise<void>{if(!/^\d{14}-[a-z0-9]{7}$/.test(workspaceId))return Promise.reject(new Error('阅读记录 ID 无效'));return this.openTab(workspaceId,'Reader');}
  openWork(workId:string,origin?:ReaderReturnAction):Promise<void>{return this.enterWork(workId,undefined,origin);}
  workIdForPanel(panel:HTMLElement):string|null{
    if(this.disposed||this.unloading||!isReaderViewVisible(panel))return null;
    for(const [custom,view] of this.views){
      if(custom.element===panel&&view instanceof ReaderWorkView)return view.workId;
    }
    return null;
  }
  async pinWorkBook(workId:string,sourceId:string,title:string,current:()=>boolean,pdf=false){
    const reading=this.workReading,books=this.options.bookShelf;
    if(!reading||!books)throw Error('书架暂不可用');
    const active=()=>!this.disposed&&!this.unloading&&current();
    const workspace=await reading.open(workId,sourceId,active);
    const binding=(await reading.read(workId)).bindings[sourceId];
    if(!active()||binding?.workspaceId!==workspace.workspaceId)throw Error('阅读记录已变化，请重新选择');
    await books.setOnShelf({workId,sourceId,workspaceId:binding.workspaceId,operationId:binding.operationId,
      title:pdf?title+'.pdf':workspace.sourceTitle||title,material:pdf?'pdf':'document'},true);
  }
  async prepareShelfFile(file:File){
    if(isPdfFileName(file.name)){
      const {sha256}=await fingerprintPdf(file);
      return {title:file.name.slice(0,-4).trim(),file:{key:'pdf:'+sha256,
        import:(id:string,current:()=>boolean)=>this.importWorkPdf(id,file,current)}};
    }
    if(!this.epubImports)throw Error('当前宿主无法添加 EPUB。');
    return this.epubImports.prepare(file);
  }
  async importWorkPdf(workId:string,file:File,isCurrent:()=>boolean):Promise<string>{
    if(!this.pdfImports)throw Error('当前宿主无法添加 PDF。');
    return this.pdfImports.add(workId,file,()=>!this.disposed&&!this.unloading&&isCurrent());
  }
  async importWorkEpub(workId:string,file:File,isCurrent:()=>boolean,navigationCopy=false):Promise<string>{
    if(!this.epubImports)throw Error('当前宿主无法添加 EPUB。');
    return this.epubImports.add(workId,file,()=>!this.disposed&&!this.unloading&&isCurrent(),{navigationCopy});
  }
  private readonly openNativePdf=async(assetPath:string,page?:number):Promise<void>=>{
    pdfAssetUrl(assetPath);
    if(this.disposed||this.unloading)throw Error('阅读页已关闭。');
    if(page!==undefined&&(!Number.isSafeInteger(page)||page<1))throw Error('PDF 页码无效。');
    await this.options.sdk.openTab({app:this.options.plugin.app,pdf:{path:assetPath,page}});
  };
  openWorkSource(workId:string,sourceId:string,returnAction?:ReaderReturnAction,validateSource?:()=>Promise<void>,material?:'document'|'pdf'):Promise<void>{
    if(!isValidDocumentRootId(sourceId))return Promise.reject(Error('阅读资料标识无效，请重新选择资料'));
    return this.enterWork(workId,{sourceId,returnAction,validateSource,material});
  }
  private async enterWork(workId:string,source?:WorkSourceEntry,origin?:ReaderReturnAction):Promise<void>{
    if(!isValidDocumentRootId(workId))throw Error('项目标识无效');
    if(!this.options.workContext)throw Error('项目阅读入口尚不可用');
    if(this.disposed||this.unloading)return;
    if(!source?.history)this.shelfRequest=undefined;
    // SiYuan can briefly expose the old source before resolving openTab.
    const entry={sourceId:source?.sourceId,focusing:!!source};this.workEntries.set(workId,entry);
    const current=()=>!this.disposed&&!this.unloading&&this.workEntries.get(workId)===entry&&(source?.history?.current()??true);
    // Start only reads while SiYuan prepares a new tab. No creation or
    // activation can happen until the right native tab wins the race.
    const prefetch=source&&!source.history&&this.options.library.openSnapshot&&this.workReading&&
      ![...this.pending.keys()].some(c=>c.data?.workId===workId)
      ?{existing:this.workReading.existing(workId,source.sourceId,current,source.expectedReading),
        scope:this.options.workContext.loadSelection?.(workId,source.sourceId)}:undefined;
    if(prefetch){
      void prefetch.existing.catch(()=>{});
      void prefetch.scope?.catch(()=>{});
    }
    try{
      const tab=await this.focusTab(null,'Reader',workId);
      if(!current())return;
      const custom=tab?[...this.pending.keys()].find(c=>(c.tab===tab||c===tab)&&c.data.workId===workId):undefined;
      if(!custom){if(source)throw Error('未找到项目阅读页签，请重新打开');return;}
      const mount=this.pending.get(custom)!;await mount.ready;
      if(!current()||!this.current(custom,mount))return;
      const view=this.views.get(custom);
      if(!(view instanceof ReaderWorkView))throw Error('项目阅读页暂不可用，请重新打开');
      if(source){
        const origin=source.returnAction;
        const returnAction=origin&&{...origin,open:async(visible:()=>boolean)=>{
          const stillHere=()=>visible()&&(!this.workEntries.has(workId)||this.workEntries.get(workId)===entry);
          if(stillHere())await origin.open(stillHere);
        }};
        entry.focusing=false;
        await view.openSource(source.sourceId,returnAction,{
          prefetch,history:source.history,validateSource:source.validateSource,
          material:source.material,task:source.task,
          expectedReading:source.expectedReading,
          isRequested:source.history?current:()=>!this.disposed&&!this.unloading&&this.workEntries.get(workId)?.sourceId===source.sourceId,
        });
      }else view.resume(true,origin);
    }finally{if(this.workEntries.get(workId)===entry)this.workEntries.delete(workId);}
  }
  async bookPosition(workId:string,sourceId:string):Promise<string|null>{
    const state=await this.workReading?.read(workId),binding=state?.bindings[sourceId];
    if(!binding?.workspaceId)return null;
    const {activeResource,pdfPosition,sourceChapterId,sourcePosition}=await this.store.savedWorkspace(binding.workspaceId);
    if(pdfPosition&&(activeResource.kind==='auto'||activeResource.kind==='pdf'&&activeResource.attachmentDocumentId===pdfPosition.attachmentDocumentId))
      return '第 '+pdfPosition.page+' 页';
    if(sourceChapterId||sourcePosition.blockId||sourcePosition.scrollTop>0)return '已保存位置';
    return state?.activeSourceId===sourceId||state?.updatedAt?'':null;
  }
  async hasReadingProgress(workId:string):Promise<boolean>{
    const state=await this.workReading?.read(workId);
    return !!state?.activeSourceId;
  }
  async recentReading(workId:string,sourceTitle:(sourceId:string)=>string|undefined):Promise<RecentWorkReading|null>{
    if(this.disposed||this.unloading||!isValidDocumentRootId(workId))return null;
    const state=await this.workReading?.read(workId),sourceId=state?.activeSourceId;
    if(!state?.updatedAt||!sourceId)return null;
    const binding=state.bindings[sourceId],title=sourceTitle(sourceId)?.trim();
    if(!binding?.workspaceId||!title)return null;
    const entry={workId,sourceId,workspaceId:binding.workspaceId,operationId:binding.operationId,title};
    const {activeResource,pdfPosition}=await this.store.savedWorkspace(binding.workspaceId);
    // A standalone PDF overrides even an older explicit article preference, just as it does in the viewer.
    if(activeResource.kind!=='pdf'&&this.options.pdfSources&&!(await this.options.pdfSources([sourceId])).has(sourceId))return entry;
    const pdf=await this.options.library.readPdfAttachment?.(sourceId);
    if(activeResource.kind==='pdf'&&pdf?.attachmentDocumentId!==activeResource.attachmentDocumentId)return null;
    if(!pdf||activeResource.kind!=='pdf'&&!pdf.primary)return entry;
    if(pdf.sourceDocumentId!==sourceId)return null;
    const page=pdfPosition?.attachmentDocumentId===pdf.attachmentDocumentId?pdfPosition.page:undefined;
    return {...entry,title:pdf.fileName,pdf:{attachmentDocumentId:pdf.attachmentDocumentId,assetPath:pdf.assetPath,page}};
  }
  async reopenReadingActivity(entry:ReadingActivity,current:()=>boolean):Promise<void>{
    if(this.disposed||this.unloading||!current())return;
    this.shelfRequest=undefined;
    if(entry.kind!=='reading'||entry.material!==undefined&&entry.material!=='document'&&entry.material!=='pdf')
      throw Error('原阅读记录或资料关联已变化，请在项目重新选择。');
    await this.reopenExistingReading(entry,current,entry.material);
  }
  savedShelfPosition(workspaceId:string){return this.store.savedWorkspace(workspaceId);}
  async savedShelfReviews(entry:ReadingBinding&Pick<ReviewBinding,'kind'>,current:()=>boolean){
    const {workId,sourceId,workspaceId,operationId,kind}=entry;
    const live=()=>!this.disposed&&!this.unloading&&current();
    if(!workId||!operationId||!live())return {reviews:[],unavailable:false};
    if(!this.reviews)return {reviews:[],unavailable:true};
    return this.reviews.savedReviews({workId,sourceId,workspaceId,operationId,kind},live);
  }
  async reopenShelfReading(entry:ReadingBinding,current:()=>boolean,returnAction?:ReaderReturnAction,review?:ShelfReview):Promise<void>{
    if(this.disposed||this.unloading||!current())return;
    const request=this.shelfRequest={};
    const requested=()=>this.shelfRequest===request&&current();
    try{await this.reopenExistingReading(entry,requested,'saved',returnAction,review);}
    catch(error){if(!this.disposed&&!this.unloading&&requested())throw error;}
    finally{if(this.shelfRequest===request)this.shelfRequest=undefined;}
  }
  /** Only the confirmed binding can be reopened. A shelf item follows its saved
   * material, while a calendar event can request a particular past material. */
  private async reopenExistingReading(entry:ReadingBinding,current:()=>boolean,mode?:'saved'|'document'|'pdf',returnAction?:ReaderReturnAction,review?:ShelfReview):Promise<void>{
    const live=()=>!this.disposed&&!this.unloading&&current();
    if(!live())return;
    const stale=()=>Error('原阅读记录或资料关联已变化，请在项目重新选择。');
    const {sourceId,workspaceId,workId,operationId}=entry;
    if(!isValidDocumentRootId(sourceId)||!isValidDocumentRootId(workspaceId)||
       workId!==undefined&&!isValidDocumentRootId(workId))throw stale();
    if(review){
      if(!this.reviews||!workId||workId!==review.workId||sourceId!==review.sourceId||
         workspaceId!==review.workspaceId||operationId!==review.operationId)throw stale();
      await this.reviews.validateSaved(review,live);
      if(!live())return;
    }
    const {library,workContext}=this.options,reading=this.workReading;
    const [state,saved]=await Promise.all([
      workId?reading?.read(workId):undefined,
      mode==='saved'||mode==='pdf'?this.store.savedWorkspace(workspaceId):undefined
    ]);
    if(!live())return;
    const binding=state?.bindings[sourceId];
    if(workId&&(!workContext||binding?.workspaceId!==workspaceId)||
       operationId!==undefined&&operationId!==binding?.operationId)throw stale();
    const anchors=saved?[saved.sourcePosition.blockId,saved.notesPosition.blockId].filter(isValidDocumentRootId)
      :this.store.positionIds(workspaceId);
    const [{workspace,opening},source]=await Promise.all([
      binding&&library.openSnapshot
        ?library.openSnapshot(workspaceId,binding.operationId,sourceId,anchors).then(opening=>({workspace:opening.workspace,opening}))
        :library.loadWorkspace(workspaceId,binding?.operationId,sourceId).then(workspace=>({workspace,opening:undefined})),
      workId&&workContext?(workContext.assertReviewSource??workContext.assertSource).call(workContext,workId,sourceId):undefined
    ]);
    if(!live())return;
    if(workspace?.workspaceId!==workspaceId||workspace.sourceDocumentId!==sourceId||workspace.state!=='ready'||
       !isValidDocumentRootId(workspace.notesDocumentId)||workId&&source?.documentId!==sourceId)throw stale();
    // A native snapshot can rule out PDF attachments in the same inventory
    // that checked the selected notebook and both saved editor anchors.
    const attachment=mode&&!opening?.noPdf?await library.readPdfAttachment?.(sourceId):undefined;
    if(!live())return;
    const material=mode==='saved'?(saved?.activeResource.kind==='pdf'||attachment?.primary?'pdf':'document'):mode;
    if(material==='document'&&attachment?.primary||review&&(review.kind==='pdf')!==(material==='pdf'))throw stale();
    let pdf:RecentWorkReading['pdf'];
    if(material==='pdf'){
      if(!attachment||attachment.sourceDocumentId!==sourceId||!isValidDocumentRootId(attachment.attachmentDocumentId)||
         saved?.activeResource.kind==='pdf'&&saved.activeResource.attachmentDocumentId!==attachment.attachmentDocumentId)throw stale();
      pdfAssetUrl(attachment.assetPath);
      pdf={attachmentDocumentId:attachment.attachmentDocumentId,assetPath:attachment.assetPath,
        page:saved?.pdfPosition?.attachmentDocumentId===attachment.attachmentDocumentId?saved.pdfPosition.page:undefined};
    }
    if(workId&&state&&reading&&binding){
      const validateSource=async()=>{
        const latest=(await reading.read(workId)).bindings[sourceId];
        if(!live()||latest?.workspaceId!==workspaceId||latest.operationId!==binding.operationId)throw stale();
      };
      await this.enterWork(workId,{sourceId,material,returnAction,history:{workspace,opening,state,pdf,current:live,fromShelf:mode==='saved',review},validateSource});
      return;
    }
    const ticket={shelfPdf:mode==='saved'?pdf:undefined};
    this.articleEntries.set(workspaceId,ticket);
    const requested=()=>live()&&this.articleEntries.get(workspaceId)===ticket;
    try{
      const tab=await this.focusTab(workspaceId,'Reader');
      if(!requested())return;
      const custom=tab?[...this.pending.keys()].find(c=>(c.tab===tab||c===tab)&&c.data.workspaceId===workspaceId):undefined;
      if(!custom)throw stale();
      await this.pending.get(custom)?.ready;
      if(!requested())return;
      const view=this.views.get(custom);
      if(!(view instanceof ReaderWorkspaceView))throw stale();
      await view.reopenMaterial(workspace,requested,material,pdf);
      if(requested()){
        this.articleEntries.delete(workspaceId);
        view.setReturnAction(returnAction);
        view.reportReading(true,true);
      }
    }finally{if(this.articleEntries.get(workspaceId)===ticket)this.articleEntries.delete(workspaceId);}
  }
  async resumeReading(workId:string,expected:RecentWorkReading,isCurrent:()=>boolean,returnAction?:ReaderReturnAction):Promise<void>{
    const context=this.options.workContext;
    if(this.disposed||this.unloading||!isCurrent())return;
    if(!context||expected.workId!==workId)throw Error('阅读记录的项目已变化，请刷新首页。');
    const validate=async()=>{
      const latest=await this.recentReading(workId,id=>id===expected.sourceId?expected.title:undefined);
      if(!latest||latest.workspaceId!==expected.workspaceId||latest.operationId!==expected.operationId||
         latest.pdf?.attachmentDocumentId!==expected.pdf?.attachmentDocumentId||latest.pdf?.assetPath!==expected.pdf?.assetPath||
         latest.pdf?.page!==expected.pdf?.page)throw Error('上次阅读的资料或位置已变化，请刷新首页。');
    };
    const [source,workspace]=await Promise.all([
      (context.assertReviewSource??context.assertSource).call(context,workId,expected.sourceId),
      this.options.library.loadWorkspace(expected.workspaceId,expected.operationId,expected.sourceId),
    ]);
    if(source.documentId!==expected.sourceId||workspace.workspaceId!==expected.workspaceId||workspace.sourceDocumentId!==expected.sourceId)
      throw Error('阅读记录与当前项目的资料不符，请刷新首页。');
    if(this.disposed||this.unloading||!isCurrent())return;
    await validate();
    if(this.disposed||this.unloading||!isCurrent())return;
    await this.enterWork(workId,{sourceId:expected.sourceId,returnAction,expectedReading:expected,validateSource:validate,material:expected.pdf?'pdf':'document'});
  }
  private async openTab(workspaceId:string|null,title:string):Promise<void>{
    this.shelfRequest=undefined;
    const tab=await this.focusTab(workspaceId,title);
    if(workspaceId&&tab&&!this.articleEntries.has(workspaceId)){
      for(const [custom,view] of this.views)if((custom===tab||custom.tab===tab)&&view instanceof ReaderWorkspaceView)
        view.setReturnAction();
    }
  }
  private focusTab(workspaceId:string|null,title:string,workId?:string):Promise<unknown>{
    if(this.disposed||this.unloading)return Promise.resolve();
    const key=workId?'work:'+workId:workspaceId??'picker',pending=this.opening.get(key);if(pending)return pending;
    // 3.8.10 openFile dedupes Custom by type AND deep-equal data. Keep mutable UI state elsewhere.
    const opening=Promise.resolve().then(()=>{
      if(this.disposed||this.unloading)return;
      return this.options.sdk.openTab({app:this.options.plugin.app,custom:{id:this.tabId,icon:'iconBook',title,data:workId?{workspaceId:null,workId}:{workspaceId}},openNewTab:false});
    }).then(tab=>{
      // The host can return a restored tab before removing its hidden class.
      // Wake only the actual target, even when several splits share its data.
      if(tab)for(const [custom,ticket] of this.pending){
        if(custom.tab===tab||custom===tab){ticket.wake?.(true);break;}
      }
      return tab;
    }).finally(()=>{this.opening.delete(key);});this.opening.set(key,opening);return opening;
  }
  private init(custom:ReaderCustom):void{
    if(this.disposed||this.unloading)return;
    custom[finishPreviousUnload]?.();
    custom.editors??=[];
    this.destroy(custom);
    const ticket:TabMount={};
    this.pending.set(custom,ticket);
    const root=custom.element,win=root.ownerDocument.defaultView;
    let visibility:MutationObserver|undefined,attachment:ResizeObserver|undefined;
    let initialized=false;
    ticket.cancel=()=>{
      visibility?.disconnect();
      attachment?.disconnect();
      ticket.wake=ticket.cancel=undefined;
    };
    const check=()=>ticket.wake?.();
    ticket.wake=explicit=>{
      if(!this.current(custom,ticket)||(!initialized&&!explicit))return;
      if(!explicit&&(!isReaderViewVisible(root)||root.style.visibility==='hidden')){
        // Only watch this panel and its ancestors. No document-wide polling
        // or subtree observer while SiYuan restores other notebooks.
        if(win?.MutationObserver){
          visibility??=new win.MutationObserver(check);
          visibility.disconnect();
          for(let node:HTMLElement|null=root;node;node=node.parentElement){
            visibility.observe(node,{attributes:true,attributeFilter:['class','style','hidden','aria-hidden'],childList:node===root.parentElement});
          }
        }
        if(!root.isConnected&&!attachment&&win?.ResizeObserver){
          attachment=new win.ResizeObserver(check);
          attachment.observe(root);
        }
        return;
      }
      ticket.cancel?.();
      this.mount(custom,ticket);
    };
    // SiYuan marks background panels just after constructing their Custom.
    queueMicrotask(()=>{initialized=true;check();});
  }
  // Reuse a live split's layout without keeping closed workspaces in a registry.
  private tabLayout(ticket:TabMount,kind:'work'|'article',id:string){
    for(const other of this.pending.values()){
      if(other.layout?.scope===kind+'-'+id)return ticket.layout=other.layout;
    }
    return ticket.layout=this.store.forLayout(kind,id);
  }
  private mount(custom:ReaderCustom,ticket:TabMount){
    this.mountStyles();
    markPluginRoot(custom.element,this.options.plugin.name);
    custom.element.classList.add('hermes-reader');
    custom.element.textContent='正在检查 Reader 宿主能力…';
    const opening=this.opening.get('work:'+custom.data?.workId);
    const openShelf=this.options.openShelf?this.openReaderEntry:undefined;
    ticket.ready=this.options.library.version().then(version=>{if(!this.current(custom,ticket))return;if(!supportsReaderVersion(version))throw Error(`Reader 需要思源 3.8.10 或更新版本；当前 ${version}。项目、侧栏和连接服务可继续使用。`);if(typeof this.options.sdk.createProtyle!=='function')throw Error('宿主缺少原生 Protyle 能力，Reader 暂不可用。');
      if(custom.data?.workId!==undefined){
        const workId=custom.data.workId;if(!/^\d{14}-[a-z0-9]{7}$/.test(workId)||custom.data.workspaceId!==null||!this.options.workContext||!this.workReading)throw Error('项目阅读页签身份无效或入口不可用');
        const view=new ReaderWorkView({openShelf,canReportReading:()=>!this.workEntries.get(workId)?.focusing,onReadingActivity:this.options.onReadingActivity,onShelfReading:this.options.onShelfReading,bookShelf:this.options.bookShelf,openActions:this.options.openActions,workOpened:name=>this.tasks.work(workId,name),sidebars:this.options.sidebars,articleWhole:this.articleWhole,pdfWhole:this.pdfWhole,pdfText:this.pdfText,defaultChatMode:this.options.defaultChatMode,openAgentSettings:this.options.openAgentSettings,openModelChat:this.options.openModelChat,readModelAnswer:this.options.readModelAnswer,articleContext:this.articleContext,focusTimer:this.options.focusTimer,studyStorage:this.options.storage,pluginName:this.options.plugin.name,openNativePdf:this.openNativePdf,pdfSources:this.options.pdfSources,openGenerationSettings:this.options.listGenerationWorks?(kind,source)=>{
          if(this.current(custom,ticket))this.openGenerationSettings(source,workId,kind);
        }:undefined,addReadingTask:this.options.addReadingTask,openWorkChat:this.options.openWorkChat,openWorkDetail:this.options.openWorkDetail,openWorkTasks:this.options.openWorkTasks,openWorkTodos:this.options.openWorkTodos,workMaps:this.workMaps,reviews:this.reviews,ai:this.ai,openConnectionSettings:this.options.openConnectionSettings,custom,workId,context:this.options.workContext,reading:this.workReading,library:this.options.library,store:this.tabLayout(ticket,'work',workId),createProtyle:this.options.sdk.createProtyle,openPicker:()=>{void this.open().catch(e=>this.notice(e));},createWorkspace:(id,title)=>this.createForSource(id,title),pendingCreation:id=>this.requests.pending(id),resumeCreation:(id,op)=>this.createForSource(id,'',op),openWorkspace:id=>this.openWorkspace(id),openWork:id=>this.openWork(id),onError:e=>this.notice(e),onTitle:title=>{if(this.current(custom,ticket))custom.tab?.updateTitle(title);}});this.views.set(custom,view);
        // A native open may initialize multiple restored splits. Only its returned tab receives the explicit entry.
        if(opening)void opening.then(tab=>{if(tab!==custom.tab&&tab!==custom)view.resume();},()=>view.resume());
        else view.resume();
        return;
      }
      const workspaceId=custom.data?.workspaceId;if(workspaceId===null){this.pickers.add(custom);void this.renderPicker(custom,ticket);return;}
      if(typeof workspaceId!=='string'||!/^\d{14}-[a-z0-9]{7}$/.test(workspaceId))throw Error('Reader 恢复数据缺少有效 阅读记录 ID，已停止自动创建。');
      const shelfPdf=this.articleEntries.get(workspaceId)?.shelfPdf;
      const view=new ReaderWorkspaceView({openShelf,shelfPdf,initialMaterial:shelfPdf?'pdf':undefined,onReadingActivity:this.options.onReadingActivity,onShelfReading:this.options.onShelfReading,bookShelf:this.options.bookShelf,canReportReading:()=>!this.articleEntries.has(workspaceId),openActions:this.options.openActions,pluginName:this.options.plugin.name,openNativePdf:this.openNativePdf,custom,workspaceId,library:this.options.library,store:this.tabLayout(ticket,'article',workspaceId),createProtyle:this.options.sdk.createProtyle,openPicker:()=>{void this.open().catch(error=>this.notice(error));},createWorkspace:(sourceId,title)=>this.createForSource(sourceId,title),pendingCreation:id=>this.requests.pending(id),resumeCreation:(id,op)=>this.createForSource(id,'',op),openWorkspace:id=>this.openWorkspace(id),onTitle:title=>{if(this.current(custom,ticket))custom.tab?.updateTitle(title);},onError:error=>this.notice(error)});this.views.set(custom,view);
    });
    void ticket.ready.catch(error=>{if(this.current(custom,ticket))this.error(custom.element,error);});
  }
  private current(custom:ReaderCustom,ticket:object):boolean{return !this.disposed&&!this.unloading&&this.pending.get(custom)===ticket;}
  private error(element:HTMLElement,error:unknown):void{element.replaceChildren();const message=this.doc.createElement('div');message.className='reader-error';message.setAttribute('role','alert');message.textContent=reason(error);element.append(message);}
  private async renderPicker(custom:ReaderCustom,ticket:object):Promise<void>{
    this.sourcePickers.get(custom)?.dispose();this.sourcePickers.delete(custom);this.homes.get(custom)?.dispose();this.homes.delete(custom);
    if(this.options.workContext&&this.workReading){const home=new ReaderWorkHome({element:custom.element,context:this.options.workContext,reading:this.workReading,library:this.options.library,openWork:id=>this.openWork(id),openLegacy:id=>this.openWorkspace(id),manageWorks:()=>this.options.manageWorks?.()});this.homes.set(custom,home);return;}
    const renderTicket={};this.pickerRenders.set(custom,renderTicket);const isCurrent=()=>this.current(custom,ticket)&&this.pickerRenders.get(custom)===renderTicket;
    const root=custom.element;root.style.position='relative';root.innerHTML=`<div class="reader-picker reader-home">
      <header class="reader-home-hero"><span class="reader-eyebrow">HERMES READER</span><h1>你的阅读工作台</h1><p>选一篇资料，边读边记；回来时从上次继续。</p></header>
      <section class="reader-home-start" data-reader-home-start aria-label="开始阅读">
        <div class="reader-home-section-head"><div><h2>开始阅读</h2><p>选择思源文档，打开原文与共享笔记。</p></div><button class="reader-button reader-primary" data-reader-browse-sources>选择资料 <span aria-hidden="true">＋</span></button></div>
        <div class="reader-current-card"><div class="reader-heading-group"><span class="reader-eyebrow">当前思源文档</span><strong data-reader-current>正在识别当前文档…</strong></div><button class="reader-button" data-reader-read-current disabled>阅读这篇资料 →</button></div>
      </section>
      <section class="reader-home-resume" data-reader-home-resume aria-label="继续阅读">
        <div class="reader-home-section-head"><div><h2>继续阅读</h2><p>打开已有项目，恢复它的原文、笔记与阅读位置。</p></div><button class="reader-button reader-quiet" data-reader-reload-list>刷新列表</button></div>
        <div class="reader-picker-list reader-workspace-grid" data-reader-recent>正在读取项目…</div>
      </section>
      <aside class="reader-home-guide"><p><strong>资料决定读什么，项目记录读到哪里。</strong> 同一篇资料的多个项目共享一份阅读笔记。</p></aside>
      <details class="reader-advanced"><summary>高级：按文档 ID 新建项目</summary><form class="reader-create-form" data-reader-create-form><label>原文文档 ID<input data-reader-source-id required placeholder="输入思源文档 ID"></label><label>项目名称<input data-reader-workspace-name required maxlength="120" placeholder="例如：第一遍精读"></label><button type="submit" data-reader-create>创建并打开</button></form></details>
      <p data-reader-create-status role="status"></p><p class="reader-home-capabilities">在项目的「资料」中可直接添加 PDF，也可以在阅读文章时绑定 PDF。</p>
    </div>`;
    root.querySelectorAll('button').forEach(button=>button.classList.add('reader-button'));
    const browse=(initialSourceId?:string)=>{if(this.sourcePickers.has(custom))return;const picker=new ReaderSourcePicker({element:root,library:this.options.library,initialSourceId,create:(id,title)=>this.createForSource(id,title),pending:id=>this.requests.pending(id),resume:(id,op)=>this.createForSource(id,'',op),open:id=>this.openWorkspace(id),onClose:()=>this.sourcePickers.delete(custom)});this.sourcePickers.set(custom,picker);};
    root.querySelector<HTMLButtonElement>('[data-reader-browse-sources]')!.onclick=()=>browse();

    const sourceInput=root.querySelector<HTMLInputElement>('[data-reader-source-id]')!,titleInput=root.querySelector<HTMLInputElement>('[data-reader-workspace-name]')!,status=root.querySelector<HTMLElement>('[data-reader-create-status]')!;
    let sourceDirty=false,titleDirty=false;sourceInput.oninput=()=>{sourceDirty=true;};titleInput.oninput=()=>{titleDirty=true;};
    const refresh=root.querySelector<HTMLButtonElement>('[data-reader-reload-list]')!,create=root.querySelector<HTMLButtonElement>('[data-reader-create]')!;if(this.creating){create.disabled=true;refresh.disabled=true;sourceInput.disabled=true;titleInput.disabled=true;status.textContent='上一创建请求仍在核验，请等待原生结果。';}
    refresh.onclick=()=>{if(isCurrent())void this.renderPicker(custom,ticket);};
    root.querySelector<HTMLFormElement>('[data-reader-create-form]')!.onsubmit=event=>{event.preventDefault();if(this.creating)return;const sourceId=sourceInput.value.trim(),title=titleInput.value.trim();if(!sourceId||!title){status.textContent='请填写原文文档 ID 和项目名称。';return;}
      const button=root.querySelector<HTMLButtonElement>('[data-reader-create]')!;if(button.disabled)return;this.creating=true;button.disabled=true;refresh.disabled=true;sourceInput.disabled=true;titleInput.disabled=true;status.textContent='正在原生创建并核验共享文档与项目…';
      let confirmed:ReaderWorkspace|null=null;
      void this.requests.begin(sourceId,title).then(async request=>{
        const workspace=await this.options.library.createWorkspace(request.sourceId,request.title,request.operationId);confirmed=workspace;
        // A failed local acknowledgement cannot turn a confirmed native creation into a retryable failure.
        try{await this.requests.complete(request,workspace.workspaceId);}catch(error){this.notice('阅读项目已创建；请求完成记录未能核验，请从最近项目打开，勿重复新建：'+reason(error));}
        if(!isCurrent())return;status.textContent='阅读项目已核验，正在打开…';await this.openWorkspace(workspace.workspaceId);if(isCurrent())void this.renderPicker(custom,ticket);
      }).catch(error=>{if(isCurrent()){status.textContent=(confirmed?'阅读项目已创建，打开未完成；请从最近项目重新打开。':'创建或恢复未完成；重试将沿用原创建请求。')+reason(error);status.setAttribute('role','alert');}}).finally(()=>{this.creating=false;if(isCurrent()){button.disabled=false;refresh.disabled=false;sourceInput.disabled=false;titleInput.disabled=false;}else{for(const picker of this.pickers){const pending=this.pending.get(picker);if(pending)void this.renderPicker(picker,pending);}}});
    };
    const currentId=this.options.currentDocumentId();
    const [sourceResult,recentResult]=await Promise.allSettled([currentId?this.options.library.source(currentId):Promise.resolve(null),this.options.library.recent()]);if(!isCurrent())return;
    const current=root.querySelector<HTMLElement>('[data-reader-current]')!;
    if(sourceResult.status==='fulfilled'&&sourceResult.value){const source=sourceResult.value;current.textContent=source.title;if(!sourceDirty)sourceInput.value=source.sourceDocumentId;if(!titleDirty)titleInput.value=source.title+' · 阅读';const readCurrent=root.querySelector<HTMLButtonElement>('[data-reader-read-current]')!;readCurrent.disabled=false;readCurrent.onclick=()=>browse(source.sourceDocumentId);}
    else current.textContent=sourceResult.status==='rejected'?'当前文档无法作为阅读原文：'+reason(sourceResult.reason):'打开一篇思源文档，或使用上方“选择资料”。';
    const recent=root.querySelector<HTMLElement>('[data-reader-recent]')!;if(recentResult.status==='fulfilled')this.workspaceList(recent,recentResult.value,'还没有阅读记录。选择一篇资料，开始你的第一次阅读。');else {recent.textContent='最近项目读取失败：'+reason(recentResult.reason);recent.setAttribute('role','alert');}
  }
  private async createForSource(sourceId:string,title:string,operationId?:string):Promise<ReaderWorkspace>{
    if(this.creating)throw Error('另一创建请求仍在核验，请等待原操作');this.creating=true;
    try{const request=operationId?await this.requests.resume(sourceId,operationId):await this.requests.begin(sourceId,title);const workspace=await this.options.library.createWorkspace(request.sourceId,request.title,request.operationId);
      try{await this.requests.complete(request,workspace.workspaceId);}catch(error){this.notice('阅读项目已创建；请求完成记录未能核验，请从最近项目打开：'+reason(error));}return workspace;
    }finally{this.creating=false;}
  }
  private workspaceList(element:HTMLElement,workspaces:ReaderWorkspace[],empty:string){element.replaceChildren();if(!workspaces.length){element.textContent=empty;return;}for(const workspace of workspaces){const button=this.doc.createElement('button');button.className='reader-button reader-workspace-card';const name=this.doc.createElement('strong'),source=this.doc.createElement('span'),action=this.doc.createElement('span');name.textContent=workspace.title;source.className='reader-card-caption';source.textContent='资料 · '+workspace.sourceTitle;action.className='reader-card-action';action.textContent='继续阅读 →';button.append(name,source,action);button.dataset.readerOpenWorkspace=workspace.workspaceId;button.onclick=()=>{void this.openWorkspace(workspace.workspaceId).catch(error=>this.notice(error));};element.append(button);}}
  private destroy(custom:ReaderCustom):void{this.homes.get(custom)?.dispose();this.homes.delete(custom);this.sourcePickers.get(custom)?.dispose();this.sourcePickers.delete(custom);this.pending.get(custom)?.cancel?.();this.pending.delete(custom);this.pickerRenders.delete(custom);this.pickers.delete(custom);this.views.get(custom)?.dispose();this.views.delete(custom);this.releaseStyles();}
  private notice(error:unknown):void{this.mountStyles();const message=this.doc.createElement('div');markPluginRoot(message,this.options.plugin.name);message.className='hermes-reader reader-notice';message.setAttribute('role','alert');message.textContent='Reader：'+reason(error);const close=()=>{
      clearTimeout(timer);message.remove();this.notices.delete(close);this.releaseStyles();
    };
    const timer=setTimeout(close,15000);timer.unref?.();
    message.onclick=close;this.notices.add(close);this.doc.body.append(message);
  }
  /** SiYuan waits for onunload before it expires the old instance's storage access. */
  unload(): Promise<void> {
    if (this.unloading) return this.unloading;
    if (this.disposed) return this.storageDrain ?? Promise.resolve();
    const views = [...this.views.values()];
    for(const custom of this.pending.keys()){
      for(const child of custom.element.children)child.setAttribute('inert','');
      // The loader may reach its teardown deadline before our pending native flush finishes.
      // A replacement can detach our editors before mounting its own on this same native Custom.
      custom[finishPreviousUnload]=()=>{this.destroy(custom);delete custom[finishPreviousUnload];};
    }
    let timer: ReturnType<typeof setTimeout>;
    const drain = async () => {
      const prepared = await Promise.allSettled(views.map(view=>view.prepareNavigation()));
      this.dispose();
      await this.storageDrain;
      for (const result of prepared) if (result.status === 'rejected') throw result.reason;
    };
    // The host gives teardown five seconds. Release editors even when a native write never settles.
    const deadline = new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>{
        this.dispose();
        reject(Error('Reader 关闭时等待原生编辑或阅读位置保存超时。'));
      },4000);
    });
    this.unloading=Promise.race([Promise.resolve().then(drain),deadline]).finally(()=>clearTimeout(timer));
    return this.unloading;
  }
  dispose():void {
    this.tasks.dispose();this.articleWhole?.analysis.dispose();this.pdfWhole?.analysis.dispose();this.pdfText?.dispose();
    if(this.disposed)return;
    this.disposed=true;this.articleEntries.clear();
    this.pdfLifecycle?.dispose();const pdfDrain=this.pdfJobs?.dispose();this.pdfJobsPanel?.dispose();
    this.generationSettings?.dispose(false);
    for(const custom of this.pending.keys()){
      this.destroy(custom);
      delete custom[finishPreviousUnload];
      custom.element.textContent=pluginIdentity(this.options.plugin.name).readerTitle+' 已停用，重新启用插件后可继续阅读。';
    }
    this.ai?.dispose();this.workMaps?.dispose();this.reviews?.dispose();
    for(const close of this.notices)close();
    this.style?.remove();this.style=undefined;
    this.storageDrain=Promise.all([pdfDrain,this.store.flush(),this.workReading?.flush(),flushStudyWrites(this.options.storage),drainLocal(this.options.storage)]).then(()=>{});
    void this.storageDrain.catch(error=>this.notice(error));
  }
}
