import { mountHermesBotRooms, type HermesBotRoomPort } from './hermes-bot-room-panel.ts';
import { sessionChoices, sessionLabel, sessionKey, type SessionChoice } from './sessions.ts';
import { workStatusLabels as statuses, workStatusDescriptions } from './status-ui.ts';
import { loadSupplementalTaskLinks, type CatalogDocument, type CatalogSnapshot, type CatalogWork, type WorkCatalog } from './catalog.ts';
import type { ChatLink, ResumeState } from './store.ts';
import type { RoomLink } from './room-store.ts';
import type { WorkRecord, WorkStatus } from './service.ts';
import type { NativeTaskReader, TaskList, TaskView } from '../task/reader.ts';
import type { DocumentTaskLink } from '../task/document-links.ts';
import { taskProgress } from '../task/presentation.ts';
import { isValidDocumentRootId } from '../core.ts';
import { isDocumentCategory, type CatalogMaterial, type DocumentCategory, type MaterialCategory } from './materials.ts';
import type {ReaderMap} from '../reader/contracts.ts';
import type {RecentWorkReading} from '../reader/work-reading.ts';
import {isPdfFileName} from '../reader/pdf-attachment.ts';
import {isEpubName} from '../reader/epub.ts';
import {showMaterialMap} from './material-map.ts';
import {focusDetail, focusSummary, WorkFocusPanel} from './focus-panel.ts';
import type {FocusPort} from './focus-timer.ts';

export type WorkPageContext = { documentId: string; title: string; focusBlockId: string | null };
type WorkPageSection = 'overview' | 'documents' | 'tasks' | 'sessions' | 'settings';
export type WorkPageRoute = { kind: 'home' } | { kind: 'list'; mode?: 'enter' | 'link' } | { kind: 'detail'; workId: string; section?: WorkPageSection; taskId?: string; documentId?: string };
type LinkedTask = NonNullable<CatalogWork['tasks']['value']>[number];
type TaskOwner = { row: CatalogWork; link: LinkedTask };
type Relation = { task: TaskView; material: CatalogDocument; role: 'primary' | 'supplemental' };
type MaterialRelations = { byTask: Map<string, Relation[]>; byMaterial: Map<string, Relation[]>; incomplete: boolean };
type RelationAction = 'task-material' | 'material-task';
type RelationOrigin = { action: RelationAction; workId: string; taskId: string; documentId: string; role: Relation['role'] };
type PageFocus = { action: 'detail' | 'work-settings' | 'reading-materials'; workId: string } | RelationOrigin;
export type WorkPageActions = {
  shortcuts?():void;
  todos?(workId?:string):void;
  resumeReading?(workId:string,reading:RecentWorkReading,current:()=>boolean):Promise<void>;
  resumeDocument?(workId:string,documentId:string,current:()=>boolean):Promise<void>;
  startDocument?(context: WorkPageContext, isCurrent: () => boolean): Promise<void>;
  openReader?(workId: string, isCurrent: () => boolean): Promise<void>;
  openMaterial?(workId: string, documentId: string, isCurrent: () => boolean): Promise<void>;
  addPdfMaterial?(workId:string,file:File,isCurrent:()=>boolean):Promise<void>;
  addEpubMaterial?(workId:string,file:File,isCurrent:()=>boolean,navigationCopy?:boolean):Promise<void>;
  openPdfMaterial?(workId:string,sourceId:string,isCurrent:()=>boolean):Promise<void>;
  classifyMaterial?(workId:string,row:CatalogMaterial,category:DocumentCategory,current:()=>boolean):Promise<void>;
  resolveMaterial?(workId:string,row:CatalogMaterial,current:()=>boolean):Promise<ReaderMap|null>;
  openSharedNote?(documentId:string,current:()=>boolean):Promise<void>;
  openTaskDocument?(mode: 'collab' | 'read', workId: string, taskId: string, documentId: string, isCurrent: () => boolean, expectedCompleted?: boolean): Promise<void>;
  enter(workId: string): Promise<void>; resume(workId: string): Promise<void>;
  openDocument(workId: string, documentId: string, current?:()=>boolean): Promise<void>; task?(taskId: string): Promise<void>;
  create(context: WorkPageContext | null, mode?: 'blank' | 'current'): Promise<void>;
  editTask?(workId:string,taskId:string,current:()=>boolean):Promise<string>;
  settings?():void;createTask?(workId?:string,context?:WorkPageContext|null,current?:()=>boolean):Promise<void>;linkTask?(workId:string,current?:()=>boolean):Promise<boolean|void>; linkDocument(workId: string, context: WorkPageContext, current?:()=>boolean): Promise<boolean | void>;
  addGoal?(workId: string, currentGoal: string): Promise<void>;
  setStatus?(workId:string,status:WorkStatus,expectedStatus:WorkStatus,current:()=>boolean):Promise<boolean>;
  modelChat?(workId:string,current:()=>boolean):void;
  readingModel?(workId:string,source:HTMLElement):void;
  newChat?(workId: string): Promise<void>; associateChat?(workId: string, current?: () => boolean): Promise<void>;
  openChat?(workId: string, link: ChatLink): Promise<void>; associateRoom?(workId: string, current: () => boolean): Promise<void>;
  openRoom?(workId: string, link: RoomLink, current: () => boolean): Promise<void>;
};
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!);
const button = (action: string, label: string, attributes = '') => `<button type="button" data-page-action="${action}" ${attributes}>${label}</button>`;
const errorMarkup = (error: string) => `<p class="sac-page-error" role="alert">${esc(error)} ${button('refresh','重试读取')}</p>`;
const readingSections = { documents: '资料', sessions: '对话' } as const;
const workspaceSections = { tasks: '任务', ...readingSections } as const;
const homeStatusLabels = { all: '全部', ...statuses };
const homeCardLimit = 6;
const statusOptions = (current: WorkStatus) => Object.entries(statuses).map(([value, label]) =>
  `<option value="${value}"${value === current ? ' selected' : ''}>${label}</option>`).join('');
const statusTag = (work?: WorkRecord) => work && Object.hasOwn(statuses, work.status)
  ? `<span class="sac-page-tag" data-status="${work.status}">${statuses[work.status]}</span>` : '';
const readingHint = (hasProgress: boolean) => hasProgress ? '继续上次阅读' : '选择一篇资料';
const intentLabel = (label: string, hint: string) => `<strong>${label}</strong><small>${hint}</small>`;
const maxReadingChecks = 4;
const categoryLabels:Record<MaterialCategory,string>={document:'文档资料',pdf:'PDF 资料',note:'笔记',appendix:'附录',map:'导图'};

/** Shared by the event owner and trailing reads; hidden native tabs never start task reads. */
export function isWorkPageVisible(root:HTMLElement):boolean {
  if(!root.isConnected||root.ownerDocument.visibilityState==='hidden')return false;
  for(let element:HTMLElement|null=root;element;element=element.parentElement){
    if(element.hidden||element.classList.contains('fn__none')||element.getAttribute('aria-hidden')==='true')return false;
    const style=element.ownerDocument.defaultView?.getComputedStyle(element);if(style?.display==='none'||style?.visibility==='hidden')return false;
  }
  return true;
}
export class WorkPage {
  private route: WorkPageRoute = {kind:'home'};
  private history: {route: WorkPageRoute; query: string; status: WorkStatus | 'all'; origin?: PageFocus}[] = [];
  private query = '';
  private status: WorkStatus | 'all' = 'all';
  private homeStatus: keyof typeof homeStatusLabels = 'all';
  private workFilterGeneration = 0;
  private snapshot: CatalogSnapshot | null = null;
  private snapshotWorkId?: string;
  private loadingWorkId?: string;
  private disposed = false;
  private botPanel?: {current:()=>boolean; close:()=>void};
  private generation = 0;
  private loading = false;
  private pending = false;
  private notice = '';
  private context: WorkPageContext | null;
  private taskQuery='';
  private taskTitles=new Map<string,string>();
  private requestedRowFocus = false;
  private returnFocus?: PageFocus & {route: WorkPageRoute};
  private relationRequest = 0;
  private taskResult:TaskList|null=null;
  private taskLoading=false;
  private taskGeneration=0;
  private taskSearchVersion=0;
  private taskTimer?:ReturnType<typeof setTimeout>;
  private taskRefresh:Promise<void>|null=null;
  private taskRefreshRequest:{route:WorkPageRoute;generation:number}|null=null;
  private tasksInvalidatedDuringLoad=false;
  private readingProgress = new Map<string, boolean>();
  private recentReadings = new Map<string, RecentWorkReading|null>();
  private homeResumes?:Map<string,ResumeState>;
  private readingButtons = new Map<string, HTMLButtonElement>();
  private readingQueue: string[] = [];
  private readingWorkers = 0;
  private parkedRows?: {container:HTMLElement;scrollTop:number};
  private scrollTop=0;
  private readonly onPageScroll=(event:Event)=>{
    const page=this.root.firstElementChild;
    if(page&&event.target===page&&!this.parkedRows)this.scrollTop=page.scrollTop;
  };
  private closeMaterialMap?:()=>void;
  private pdfPicker?:{route:WorkPageRoute;input:HTMLInputElement};
  private pdfRetry?:{route:WorkPageRoute;file:File};
  private readonly pdfImports=new Set<string>();
  private epubPicker?:{route:WorkPageRoute;input:HTMLInputElement};
  private epubRetry?:{route:WorkPageRoute;file:File;navigationCopy:boolean};
  private readonly focusPanel?: WorkFocusPanel;
  constructor(private readonly root: HTMLElement, private readonly options: {
    pluginName?:string;
    taskIntegration?:boolean;
    botRooms?:(workId:string,current:()=>boolean,signal:AbortSignal)=>HermesBotRoomPort;
    catalog: Pick<WorkCatalog,'load'> & Partial<Pick<WorkCatalog,'hasMaterialCatalog'>>; context: WorkPageContext | null; actions: WorkPageActions;
    taskReader?: Pick<NativeTaskReader,'search'> & Partial<Pick<NativeTaskReader,'getTask'|'listRecent'>>;
    taskDocumentTitle?: (id: string) => Promise<string>;
    readSupplementalTaskLinks?: (documentIds: readonly string[]) => Promise<DocumentTaskLink[]>;
    hasReadingProgress?: (id: string) => Promise<boolean>;
    recentReading?: (id:string,sourceTitle:(sourceId:string)=>string|undefined) => Promise<RecentWorkReading|null>;
    documentResumes?:()=>Promise<ResumeState[]>;
    focusTimer?: FocusPort;
  }) {
    this.context = options.context;
    if (options.focusTimer) this.focusPanel = new WorkFocusPanel(root, options.focusTimer, () => isWorkPageVisible(root),
      id => this.snapshot?.works.find(row => row.id === id)?.record.value?.title);
    root.addEventListener('click', this.click);
    root.addEventListener('input', this.filter);
    root.addEventListener('change', this.filter);
    root.addEventListener('scroll',this.onPageScroll,true);
    this.render();
  }
  private get tasksEnabled(): boolean { return this.options.taskIntegration !== false; }
  private get defaultSection(): WorkPageSection { return this.tasksEnabled ? 'tasks' : 'documents'; }
  private get sections() { return this.tasksEnabled ? workspaceSections : readingSections; }
  displayedFocusWork():string|null {
    if(this.disposed || this.route.kind!=='detail')return null;
    const id=this.route.workId;
    return this.snapshot?.works.some(row=>row.id===id && row.record.value?.id===id) ? id : null;
  }
  setContext(context: WorkPageContext | null): void { this.context = context; this.render(); }
  /** Returns true when the new route starts its own catalog refresh. */
  show(route: WorkPageRoute, origin?: PageFocus): boolean {
    if (this.disposed) return false;
    if (route.kind === 'detail') {
      if (!this.tasksEnabled && (!route.section || route.section === 'overview' || route.section === 'tasks')) {
        route = {kind:'detail', workId:route.workId, section:'documents'};
      } else if (!route.section || route.section === 'overview') {
        route = {...route, section:this.defaultSection};
      }
    }
    this.returnFocus = undefined;
    if (JSON.stringify(route) !== JSON.stringify(this.route)) {
      this.taskGeneration++;if(this.taskTimer)clearTimeout(this.taskTimer);this.taskLoading=false;this.taskQuery='';this.taskResult=null;
      this.history.push({route:{...this.route},query:this.query,status:this.status,origin});
      if(route.kind!=='detail'){this.query='';this.status='all';}
    }
    this.route = {...route}; this.notice = '';
    this.requestedRowFocus = this.hasRequestedRow(route);
    return this.renderRoute();
  }
  private renderRoute(): boolean {
    const workId = this.route.kind === 'detail' ? this.route.workId : undefined;
    const changingRead = this.loading && this.loadingWorkId !== workId;
    const needsNewSnapshot = this.snapshot && this.snapshotWorkId !== undefined && this.snapshotWorkId !== workId;
    const needsMaterials = this.snapshot && this.options.catalog.hasMaterialCatalog && this.route.kind==='detail' && this.route.section==='documents'
      && !this.snapshot?.works.find(row=>row.id===workId)?.materials;
    if (changingRead || needsNewSnapshot || needsMaterials) {
      void this.refresh();
      return true;
    }
    this.render();
    return false;
  }
  async refresh(): Promise<void> {
    if (this.disposed) return;
    const focus = this.focusPanel?.refresh();
    const generation = ++this.generation;
    const workId = this.route.kind === 'detail' ? this.route.workId : undefined;
    this.loadingWorkId = workId;
    if (this.snapshotWorkId !== undefined && this.snapshotWorkId !== workId) this.snapshot = null;
    this.readingProgress = new Map();
    this.recentReadings = new Map();
    this.homeResumes=undefined;
    this.loading = true; this.render();
    try {
      const snapshot = await this.options.catalog.load(workId,this.route.kind==='detail'&&this.route.section==='documents');
      if (this.disposed || generation !== this.generation) return;
      if (this.tasksEnabled) {
        const rows = workId === undefined ? snapshot.works : snapshot.works.filter(row => row.id === workId);
        const linked = rows.flatMap(row => (row.tasks.value || []).flatMap(task => task.lookup.kind === 'found' ? [task.lookup.value] : []));
        const recent = workId === undefined && snapshot.recentTasks.kind === 'found' ? snapshot.recentTasks.value : [];
        await this.readTaskTitles([...recent,...linked], () => !this.disposed && generation === this.generation);
        if (this.disposed || generation !== this.generation) return;
      }
      this.snapshot = snapshot;
    } catch (error) {
      if (this.disposed || generation !== this.generation) return;
      this.snapshot = {works:[],continueWorks:[],recentTasks:{kind:'unavailable',reason:'尚未读取'},error:error instanceof Error ? error.message : String(error)};
    }
    if (this.disposed || generation !== this.generation) return;
    this.snapshotWorkId = workId;
    this.loading = false; this.render();
    if(this.tasksInvalidatedDuringLoad&&isWorkPageVisible(this.root)){
      this.tasksInvalidatedDuringLoad=false;
      await this.taskRefresh;
      if(!this.disposed&&generation===this.generation)await this.refreshTasks();
    }
    await focus;
  }
  // A large list of native nodes can otherwise stay mounted for the entire
  // time a book is open. Keep the validated snapshot and the live controls
  // around the list. Only park plain, reproducible rows on a hidden tab.
  releaseHiddenRows():void {
    if(this.disposed||this.loading||this.pending||this.parkedRows||this.botPanel||this.closeMaterialMap||
        this.pdfPicker||this.epubPicker||this.pdfImports.size||!this.snapshot||this.route.kind==='home'||
        !this.root.closest('.fn__none,[hidden],[aria-hidden="true"]'))return;
    const container=this.root.querySelector<HTMLElement>('[data-work-results],[data-work-materials]');
    if(!container||container.contains(this.root.ownerDocument.activeElement)||
       container.querySelectorAll('article').length<64||container.querySelector('details[open]'))return;
    // Retain even collapsed, uncommitted classification selections.
    for(const field of container.querySelectorAll('select')){
      if(!field.selectedOptions[0]?.defaultSelected)return;
    }
    this.parkedRows={container,scrollTop:this.scrollTop};
    this.readingButtons.clear();
    this.readingQueue=[];
    container.replaceChildren();
  }
  private restoreRows():void {
    const parked=this.parkedRows;
    this.parkedRows=undefined;
    if(!parked||!this.root.contains(parked.container))return;
    if(this.route.kind==='list'){
      parked.container.innerHTML=this.cards();
      this.focusPanel?.paint();
    }else if(this.route.kind==='detail'){
      const id=this.route.workId,row=this.snapshot?.works.find(item=>item.id===id);
      if(row)parked.container.outerHTML=this.materials(row);
    }
    const page=this.root.firstElementChild;
    if(page)page.scrollTop=parked.scrollTop;
  }
  refreshReadingProgress(): void {
    if (this.disposed || !isWorkPageVisible(this.root)) return;
    this.restoreRows();
    void this.focusPanel?.refresh(true);
    this.readingProgress = new Map();
    this.recentReadings = new Map();
    this.scheduleReadingLabels();
    if(this.route.kind==='home'&&this.snapshot&&!this.loading)void this.refreshDocumentEntries();
  }
  private async refreshDocumentEntries():Promise<void>{
    const read=this.options.documentResumes,route=this.route,generation=this.recentReadings;
    if(!read||!this.root.querySelector('[data-page-action="resume-document"]'))return;
    const saved=await read().catch(()=>[]);
    if(this.disposed||route!==this.route||generation!==this.recentReadings||!this.snapshot||!isWorkPageVisible(this.root))return;
    const rows=new Map(this.snapshot.works.map(row=>[row.id,row]));
    this.homeResumes=new Map(saved.filter(entry=>entry&&rows.has(entry.workId)).map(entry=>[entry.workId,entry]));
    for(const button of this.root.querySelectorAll<HTMLButtonElement>('[data-page-action="resume-document"]')){
      const row=rows.get(button.dataset.workId!),doc=row&&this.homeResumeDocument(row);
      button.hidden=!doc;
      if(doc)button.dataset.documentId=doc.id;else delete button.dataset.documentId;
      button.textContent=doc?'继续文档协作《'+doc.title.value+'》':'';
    }
  }
  private scheduleReadingLabels(): void {
    this.readingButtons.clear();
    this.readingQueue = [];
    if (this.loading || !isWorkPageVisible(this.root)) return;
    for (const button of this.root.querySelectorAll<HTMLButtonElement>('[data-page-action="open-reader"], [data-page-action="resume-reading"]')) {
      const id = button.dataset.workId!;
      this.readingButtons.set(id, button);
      if(button.dataset.pageAction==='resume-reading'){
        if(this.recentReadings.has(id))this.setReadingEntry(button,this.recentReadings.get(id)??null);
        else this.readingQueue.push(id);
      }else if (this.options.hasReadingProgress&&!this.readingProgress.has(id)) this.readingQueue.push(id);
    }
    this.readingQueue.reverse();
    const workers = Math.min(maxReadingChecks - this.readingWorkers, this.readingQueue.length);
    for (let i = 0; i < workers; i++) void this.readLabels();
  }
  private setReadingEntry(button:HTMLButtonElement,reading:RecentWorkReading|null):void {
    button.hidden=!reading;
    if(!reading){delete button.dataset.documentId;button.textContent='';return;}
    button.dataset.documentId=reading.sourceId;
    button.textContent='继续阅读《'+reading.title+'》'+(reading.pdf?.page?' · 第 '+reading.pdf.page+' 页':'');
  }
  private async readLabels(): Promise<void> {
    this.readingWorkers++;
    try {
      while (!this.disposed && this.readingQueue.length && isWorkPageVisible(this.root)) {
        const id = this.readingQueue.pop()!;
        if(this.readingButtons.get(id)?.dataset.pageAction==='resume-reading'){
          const readings=this.recentReadings,row=this.snapshot?.works.find(work=>work.id===id);
          if(!row||!this.options.recentReading)continue;
          readings.set(id,null);
          const titleOf=(source:string)=>this.homeMaterial(row,source,true)?.title.value;
          let reading:RecentWorkReading|null=null;
          try{reading=await this.options.recentReading(id,titleOf);}catch{/* Keep the ordinary Work entry available. */}
          if(this.disposed||readings!==this.recentReadings)continue;
          if(reading&&(reading.workId!==id||!titleOf(reading.sourceId)))reading=null;
          readings.set(id,reading);
          const button=this.readingButtons.get(id);
          if(button?.dataset.pageAction==='resume-reading')this.setReadingEntry(button,reading);
          continue;
        }
        const progress = this.readingProgress;
        progress.set(id, false);
        let hasProgress = false;
        try { hasProgress = await this.options.hasReadingProgress!(id); } catch { /* The card remains usable when its reading index is unavailable. */ }
        if (this.disposed || progress !== this.readingProgress) continue;
        progress.set(id, hasProgress);
        const hint = this.readingButtons.get(id)?.querySelector('small');
        if (hint) hint.textContent = readingHint(hasProgress);
      }
    } finally { this.readingWorkers--; }
  }
  /** Task invalidation never rebuilds filters, status edits, dialogs or the page shell. */
  refreshTasks(): Promise<void> {
    if(!this.tasksEnabled||this.disposed||!isWorkPageVisible(this.root))return Promise.resolve();
    this.revealRequestedRow();
    if(!this.options.taskReader)return Promise.resolve();
    if(this.route.kind==='home'&&this.taskQuery.trim())this.taskSearchVersion++;
    if(this.loading){this.tasksInvalidatedDuringLoad=true;return Promise.resolve();}
    if(!this.snapshot)return Promise.resolve();
    this.tasksInvalidatedDuringLoad=false;
    this.taskRefreshRequest={route:this.route,generation:this.generation};
    if(this.taskRefresh)return this.taskRefresh;
    const read=async()=>{
      while(this.taskRefreshRequest){
        const request=this.taskRefreshRequest;this.taskRefreshRequest=null;
        if(this.disposed||this.route!==request.route||this.generation!==request.generation||!isWorkPageVisible(this.root))continue;
        await this.readTasks(request.route,request.generation);
      }
    };
    this.taskRefresh=read().finally(()=>{
      this.taskRefresh=null;
      const queued=this.taskRefreshRequest;
      if(queued&&!this.disposed&&this.route===queued.route&&this.generation===queued.generation&&isWorkPageVisible(this.root))return this.refreshTasks();
      this.taskRefreshRequest=null;
    });
    return this.taskRefresh;
  }
  private async readTasks(route:WorkPageRoute,generation:number):Promise<void> {
    const snapshot=this.snapshot!,reader=this.options.taskReader!,searchGeneration=this.taskGeneration,query=this.taskQuery;
    const current=()=>!this.disposed&&this.snapshot===snapshot&&this.route===route&&this.generation===generation&&isWorkPageVisible(this.root);
      const inScope = (row: CatalogWork) => route.kind !== 'detail' || row.id === route.workId;
      const rows=await Promise.all(snapshot.works.map(async row=>{
        if(!inScope(row))return row;
        if(!reader.getTask||!row.tasks.value)return {...row};
        const tasks=await Promise.all(row.tasks.value.map(async link=>{
          if(link.connectionId!=='siyuan-native-local')return link;
          try{return {...link,lookup:await reader.getTask!(link.taskId)};}
          catch(error){return {...link,lookup:{kind:'unavailable' as const,reason:error instanceof Error?error.message:String(error)}};}
        }));
        return {...row,tasks:{value:tasks}};
      }));
      if(!current())return;
      if(this.options.readSupplementalTaskLinks){
        await loadSupplementalTaskLinks(rows.filter(inScope),this.options.readSupplementalTaskLinks);
        if(!current())return;
      }
      let recent=snapshot.recentTasks,result=this.taskResult,searchVersion:number|undefined;
      if(route.kind==='home'&&searchGeneration===this.taskGeneration&&query===this.taskQuery){
        try{if(query.trim()){searchVersion=++this.taskSearchVersion;result=await reader.search(query.trim(),30,{allowPartial:true});}else if(reader.listRecent)recent=await reader.listRecent(5,{allowPartial:true});}
        catch(error){const unavailable={kind:'unavailable' as const,reason:error instanceof Error?error.message:String(error)};if(query.trim())result=unavailable;else recent=unavailable;}
      }
      if(!current())return;
      await this.readTaskTitles([...rows.filter(inScope).flatMap(row=>(row.tasks.value||[]).flatMap(task=>task.lookup.kind==='found'?[task.lookup.value]:[])),...(route.kind==='home'&&recent.kind==='found'?recent.value:[]),...(route.kind==='home'&&result?.kind==='found'?result.value:[])], current);
      if(!current())return;
      const byId=new Map(rows.map(row=>[row.id,row]));
      this.snapshot={...snapshot,works:rows,continueWorks:snapshot.continueWorks.map(row=>byId.get(row.id)||row),recentTasks:recent};
      if(searchGeneration===this.taskGeneration&&query===this.taskQuery&&(searchVersion===undefined||searchVersion===this.taskSearchVersion)){this.taskResult=result;if(searchVersion!==undefined)this.taskLoading=false;this.renderTaskResults();}
      for(const element of this.root.querySelectorAll<HTMLElement>('[data-task-progress]')){
        const row=byId.get(element.dataset.taskProgress!);if(row)element.textContent=this.progressLabel(row);
      }
      if(route.kind==='detail'){
        const row=byId.get(route.workId),container=this.root.querySelector<HTMLElement>('[data-linked-tasks]');
        if(row && route.section==='documents')this.refreshMaterialRelations(row);
        if(row&&container){
          const active=this.root.ownerDocument.activeElement as HTMLElement|null;
          const focused=active&&container.contains(active)?{action:active.dataset.pageAction,taskId:active.dataset.taskId,documentId:active.dataset.documentId,row:active.dataset.linkedTaskId}:null;
          const page=this.root.querySelector<HTMLElement>('.sac-work-page'),scroll=page?.scrollTop;
          container.innerHTML=this.linkedTasks(row);
          if(focused){
            const replacement=focused.row
              ? [...container.querySelectorAll<HTMLElement>('[data-linked-task-id]')].find(el=>el.dataset.linkedTaskId===focused.row)
              : [...container.querySelectorAll<HTMLElement>('[data-page-action]')].find(button=>button.dataset.pageAction===focused.action&&button.dataset.taskId===focused.taskId&&button.dataset.documentId===focused.documentId);
            if(replacement)replacement.focus({preventScroll:true});
            else {container.tabIndex=-1;container.focus({preventScroll:true});}
            if(page&&scroll!==undefined)page.scrollTop=scroll;
          }
        }
      }
  }
  closeBotRooms():void { this.botPanel?.close(); }
  private showBotRooms(id:string,invoker:HTMLButtonElement):void {
    const route=this.route, factory=this.options.botRooms;
    if(!factory||route.kind!=='detail'||route.section!=='sessions'||route.workId!==id||!invoker.isConnected)return;
    const current=()=>!this.disposed && this.route===route && isWorkPageVisible(this.root)
      && this.snapshot?.works.some(row=>row.id===id&&row.record.value?.id===id)===true;
    if(!current())return;
    this.closeBotRooms();
    const host=this.root.ownerDocument.createElement('div');
    const controller=new (this.root.ownerDocument.defaultView?.AbortController??AbortController)();
    const active=()=>!controller.signal.aborted&&current();
    let dispose:(()=>void)|undefined;
    const close=()=>{
      if(controller.signal.aborted)return;
      this.botPanel=undefined;controller.abort();dispose?.();host.remove();
      if(current()){
        const launcher=invoker.isConnected?invoker:this.root.querySelector<HTMLElement>('[data-page-action="bot-rooms"]');
        launcher?.focus({preventScroll:true});
      }
    };
    this.root.append(host);
    this.botPanel={current,close};
    try{
      dispose=mountHermesBotRooms(host,{port:factory(id,active,controller.signal),current:active,signal:controller.signal,
        pluginName:this.options.pluginName,invoker,onClose:close});
    }catch(error){close();this.updateNotice(error instanceof Error?error.message:'无法打开 Hermes 群聊');}
  }
  dispose(): void {
    this.focusPanel?.dispose();
    this.closeMaterialMap?.();
    this.disposed = true; this.closeBotRooms(); this.generation++;
    this.pdfPicker?.input.remove();this.pdfPicker=undefined;this.pdfRetry=undefined;
    this.epubPicker?.input.remove();this.epubPicker=undefined;this.epubRetry=undefined;
    delete this.root.dataset.workTasksId;delete this.root.dataset.modelChatWork;
    this.readingQueue = []; this.readingButtons.clear(); this.readingProgress.clear();this.recentReadings.clear();this.homeResumes=undefined;
    this.taskGeneration++;if(this.taskTimer)clearTimeout(this.taskTimer);
    this.root.removeEventListener('click',this.click);this.root.removeEventListener('input',this.filter);this.root.removeEventListener('change',this.filter);
    this.root.removeEventListener('scroll',this.onPageScroll,true);
    this.parkedRows=undefined;this.snapshot=null;this.taskResult=null;
    this.taskTitles.clear();this.history=[];
  }
  private filter = (event: Event): void => {
    const target = event.target as HTMLInputElement;
    if(target===this.epubPicker?.input){
      if(event.type==='change'){const file=target.files?.[0];target.value='';if(file)void this.addEpub(target.dataset.workId!,file,target.dataset.navigationCopy==='true');}return;
    }
    if(target===this.pdfPicker?.input){
      if(event.type==='change'){
        const file=target.files?.[0];
        target.value='';
        if(file)void this.addPdf(target.dataset.workId!,file);
      }
      return;
    }
    if (target.matches('select[data-quick-work-status]')) {
      if (event.type === 'change') this.chooseQuickStatus(event.target as HTMLSelectElement);
      return;
    }
    if(target.matches('[data-page-task-search]')){
      if(!this.tasksEnabled||event.type!=='input')return;
      this.taskQuery=target.value;const generation=++this.taskGeneration;if(this.taskTimer)clearTimeout(this.taskTimer);
      this.taskResult=null;this.taskLoading=Boolean(target.value.trim());this.renderTaskResults();
      if(this.taskLoading)this.taskTimer=setTimeout(()=>void this.searchTasks(target.value.trim(),generation),150);return;
    }
    if (target.matches('[data-work-search]')) {
      if (this.query === target.value) return;
      this.query = target.value;
    } else if (target.matches('[data-work-status]')) {
      if (this.status === target.value) return;
      this.status = target.value as typeof this.status;
    } else return;
    this.workFilterGeneration++;
    // Keep the focused filter and caret intact while updating only its results.
    const cards = this.root.querySelector('[data-work-results]');
    if (cards) { cards.innerHTML = this.cards(); this.focusPanel?.paint(); this.scheduleReadingLabels(); }
  };
  private async searchTasks(query:string,generation:number):Promise<void> {
    if(this.disposed||this.route.kind!=='home'||!this.options.taskReader||generation!==this.taskGeneration||query!==this.taskQuery.trim())return;
    const version=++this.taskSearchVersion;
    let result:TaskList;
    try {result=await this.options.taskReader.search(query,30,{allowPartial:true});}catch(error){result={kind:'unavailable',reason:error instanceof Error?error.message:String(error)};}
    if(this.disposed||generation!==this.taskGeneration||version!==this.taskSearchVersion||this.route.kind!=='home')return;
    if(result.kind==='found')await this.readTaskTitles(result.value, () => !this.disposed && generation === this.taskGeneration && version === this.taskSearchVersion && this.route.kind === 'home');
    if(this.disposed||generation!==this.taskGeneration||version!==this.taskSearchVersion||this.route.kind!=='home')return;
    this.taskResult=result;this.taskLoading=false;this.renderTaskResults();
  }
  private async readTaskTitles(tasks: {documentId: string | null}[], current: () => boolean): Promise<void> {
    const read = this.options.taskDocumentTitle;
    if (!read) return;
    const ids = new Set(tasks.map(task => task.documentId).filter(isValidDocumentRootId));
    const titles = await Promise.all([...ids].map(async id => {
      let title = '';
      try { title = (await read(id)).trim(); } catch { /* An unavailable target cannot offer document actions. */ }
      return [id, title] as const;
    }));
    if (!current()) return;
    for (const [id, title] of titles) {
      if (title) this.taskTitles.set(id, title);
      else this.taskTitles.delete(id);
    }
  }
  private taskOwners(): Map<string, TaskOwner | undefined> {
    const owners = new Map<string, TaskOwner | undefined>();
    if (!this.snapshot || this.snapshot.error) return owners;
    if (this.route.kind === 'home' && this.snapshot.works.some(row => !row.tasks.value)) return owners;
    for (const row of this.snapshot.works) {
      for (const link of row.tasks.value || []) {
        if (link.connectionId !== 'siyuan-native-local') continue;
        const unique = !owners.has(link.taskId) && link.workId === row.id;
        owners.set(link.taskId, unique ? { row, link } : undefined);
      }
    }
    return owners;
  }
  private readableMaterial(row: CatalogWork, documentId: string): CatalogDocument | undefined {
    if (row.record.value?.id !== row.id || !isValidDocumentRootId(row.id) || !isValidDocumentRootId(documentId)) return;
    const doc = row.documents.value?.find(item => item.id === documentId);
    if (doc?.title.value?.trim() && doc.readerEligible !== false) return doc;
  }
  private taskDocument(task: TaskView, owner?: TaskOwner): string {
    const documentId = task.documentId;
    if (!isValidDocumentRootId(documentId)) return '';
    if (this.options.taskDocumentTitle) return this.taskTitles.get(documentId) || '';
    return owner?.row.documents.value?.find(doc => doc.id === documentId)?.title.value?.trim() || '';
  }
  private confirmedTask(task: TaskView, owner: TaskOwner): boolean {
    const checked = owner.link.lookup;
    return isValidDocumentRootId(owner.row.id) && owner.row.record.value?.id === owner.row.id && checked.kind === 'found'
      && checked.value.completed === task.completed && checked.value.id === task.id && checked.value.documentId === task.documentId;
  }
  private materialRelations(row: CatalogWork, owners = this.taskOwners()): MaterialRelations {
    const byTask = new Map<string, Relation[]>(), byMaterial = new Map<string, Relation[]>();
    const documents = row.documents.value || [];
    let incomplete = Boolean(row.tasks.error || row.supplementalTaskLinks?.error || documents.some(doc=>doc.sourceState==='unverified'));
    const materials = new Map(documents.filter(doc => this.isRelationMaterial(doc)).map(doc => [doc.id, doc]));
    const verified = new Map<string, TaskView>();
    const add = (task: TaskView, material: CatalogDocument, role: Relation['role']) => {
      const relation = {task, material, role};
      const taskRows = byTask.get(task.id) || [], docRows = byMaterial.get(material.id) || [];
      if (taskRows.some(item => item.material.id === material.id)) return;
      taskRows.push(relation); docRows.push(relation);
      byTask.set(task.id,taskRows); byMaterial.set(material.id,docRows);
    };
    for (const link of row.tasks.value || []) {
      if (link.lookup.kind === 'missing') continue;
      const owner = owners.get(link.taskId);
      if (owner?.row !== row || owner.link !== link || link.lookup.kind !== 'found' || link.lookup.value.id !== link.taskId
        || !link.lookup.value.title.trim() || !this.confirmedTask(link.lookup.value,owner)) {
        incomplete = true; continue;
      }
      const task = link.lookup.value;
      verified.set(task.id,task);
      const primary = task.documentId && materials.get(task.documentId);
      if (primary) {
        if (this.taskDocument(task,owner)) add(task,primary,'primary');
        else incomplete = true;
      }
    }
    for (const link of row.supplementalTaskLinks?.value || []) {
      const task = verified.get(link.taskId), material = materials.get(link.documentId);
      if (link.connectionId === 'siyuan-native-local' && task && material && task.documentId !== material.id) add(task,material,'supplemental');
    }
    return {byTask, byMaterial, incomplete};
  }
  private isRelationMaterial(doc: CatalogDocument): boolean {
    return isValidDocumentRootId(doc.id) && !!doc.title.value?.trim() && doc.sourceState!=='excluded' && doc.sourceState!=='unverified';
  }
  private relationLinks(action: RelationAction, workId: string, relations: Relation[]): string {
    const toMaterial = action === 'task-material';
    return (['primary','supplemental'] as const).map(role => {
      const label = role === 'primary' ? '主文档' : '补充资料';
      const links = relations.filter(item => item.role === role).map(({task, material}) => {
        const name = toMaterial ? `《${material.title.value}》` : task.title;
        const attrs = `class="sac-relation-link" data-work-id="${esc(workId)}" data-task-id="${esc(task.id)}" data-document-id="${esc(material.id)}" data-relation="${role}"`;
        return button(action,esc(name),`${attrs} aria-label="${toMaterial?'查看'+label:'查看任务'} ${esc(name)}"`);
      });
      if (!links.length) return '';
      return `<div class="sac-relation-links"><small>${toMaterial ? label : '作为'+label+'的任务'}</small>${links.join('')}</div>`;
    }).join('');
  }
  private taskDocumentActions(task: TaskView, owner: TaskOwner | undefined, scoped: boolean, relations: Relation[] = []): string {
    const id = esc(task.id), documentId = task.documentId;
    const supplemental = owner ? this.relationLinks('task-material',owner.row.id,relations.filter(item=>item.role==='supplemental')) : '';
    if (!isValidDocumentRootId(documentId)) {
      // Older native task adapters resolved the document on selection and omitted the field.
      if (!scoped && documentId === undefined && !task.completed && !this.options.actions.openTaskDocument)
        return button('task', '打开关联文档', `data-task-id="${id}"`);
      const message = documentId ? '关联文档标识无效，请在任务插件中核对。' : supplemental ? '尚未指定主文档，可在任务插件中选择。' : '没有关联文档，可在任务插件中为这项待办选择文档。';
      return `<small>${message}</small>` + supplemental;
    }
    const title = this.taskDocument(task, owner);
    const primaryCaption = title ? `<small>${scoped?'主文档':'关联文档'} · 《${esc(title)}》</small>` : '<small>关联文档名称暂不可读取</small>';
    const primary=relations.find(item=>item.role==='primary');
    const caption=primary&&owner?this.relationLinks('task-material',owner.row.id,[primary]):primaryCaption;
    const documentRow=(actions='')=>`<div class="sac-task-document">${caption}${actions}</div>${supplemental}`;
    if ((task.completed && (!scoped || !this.options.actions.openTaskDocument)) || (scoped && !owner)) return documentRow();
    if (this.options.actions.openTaskDocument && ((owner && !this.confirmedTask(task, owner)) || (this.options.taskDocumentTitle && !title))) return documentRow();
    if (!owner || !this.options.actions.openTaskDocument) {
      return documentRow(button('task', '打开关联文档', `data-task-id="${id}"`));
    }
    if (!title) return documentRow();
    const attrs = `data-work-id="${esc(owner.row.id)}" data-task-id="${id}" data-document-id="${esc(documentId)}"` + (task.completed ? ' data-completed="true"' : '');
    const collab = button('task-collab', intentLabel('文档协作', '编辑原文 · 工作对话'), attrs+' title="编辑原文 · 本工作区的工作对话" aria-description="编辑原文 · 本工作区的工作对话"');
    const reader = this.options.actions.openReader && this.readableMaterial(owner.row, documentId)
      ? button('task-read', intentLabel('阅读与笔记', '共享笔记 · 阅读问答'), attrs+' title="用 Reader 阅读原文、共享笔记和阅读问答" aria-description="用 Reader 阅读原文、共享笔记和阅读问答"') : '';
    const outside = this.options.actions.openReader && !reader ? '<small>Reader 可阅读本工作区的原文和已引用的资料。</small>' : '';
    return documentRow(`<fieldset class="sac-task-document-actions" aria-label="打开关联文档"${this.pending ? ' disabled' : ''}>${collab}${reader}</fieldset>`) + outside;
  }
  private visibleTasks(): TaskList | null | undefined {
    return this.taskQuery.trim() ? this.taskResult : this.snapshot?.recentTasks;
  }
  private taskMarkup():string {
    if(this.taskLoading)return '<p role="status">正在搜索未完成任务…</p>';
    const result=this.visibleTasks();
    if(!result)return '<p>正在读取任务…</p>';
    if(result.kind==='unavailable'&&/未注册|未安装/.test(result.reason))return `<div class="sac-task-unavailable"><strong>可选接入任务</strong><p>安装或启用“任务笔记管理”后，可在这里选择待办。现在也可以先建立 Work。</p>${button('refresh','启用后重试')}</div>`;
    if(result.kind==='unavailable')return this.taskQuery.trim()?`<p class="sac-page-error" role="alert">${esc(result.reason)} ${button('retry-task','重试任务搜索')}</p>`:errorMarkup(result.reason);
    const skipped = result.unverifiedCount ? `<p role="status">有 ${result.unverifiedCount} 条任务记录无法核实，请在任务插件中核对。</p>` : '';
    if(!result.value.length)return skipped || '<p>暂无匹配的未完成任务。</p>';
    const owners = this.taskOwners();
    return skipped+(this.taskQuery.trim()?'<p>搜索结果（最多 30 条）</p>':'')+result.value.map(task=>{
      const owner = owners.get(task.id);
      const work = owner && this.confirmedTask(task,owner) ? owner.row.record.value : null;
      return `<article class="sac-task-row"><div class="sac-task-title"><span aria-hidden="true">○</span><strong>${esc(task.title)}</strong></div>${work?`<small>工作区 · ${esc(work.title)}</small>`:''}${this.taskDocumentActions(task,owner,false)}</article>`;
    }).join('');
  }
  private renderTaskResults():void {
    const results=this.root.querySelector<HTMLElement>('[data-page-task-results]');if(!results)return;
    // Read focus at replacement time: an awaited read may outlive a move to a native dialog.
    const active=this.root.ownerDocument.activeElement as HTMLElement|null;
    const focused=active&&results.contains(active)?{action:active.dataset.pageAction,taskId:active.dataset.taskId}:null;
    const page=this.root.querySelector<HTMLElement>('.sac-work-page');
    const top=results.scrollTop,left=results.scrollLeft,pageTop=page?.scrollTop,pageLeft=page?.scrollLeft;
    results.innerHTML=this.taskMarkup();
    if(focused){
      const replacement=focused.action&&focused.taskId?[...results.querySelectorAll<HTMLElement>('[data-page-action][data-task-id]')].find(button=>button.dataset.pageAction===focused.action&&button.dataset.taskId===focused.taskId):undefined;
      (replacement||results).focus({preventScroll:true});
    }
    results.scrollTop=top;results.scrollLeft=left;
    if(page&&pageTop!==undefined&&pageLeft!==undefined){page.scrollTop=pageTop;page.scrollLeft=pageLeft;}
  }
  private currentEntry(action: 'open-reader' | 'read-material' | 'read-pdf' | 'open-derived' | 'classify-material' | 'document' | 'task-collab' | 'task-read' | 'link' | RelationAction, attributes: DOMStringMap): () => boolean {
    const { workId, taskId, documentId, completed, relation, materialBinding } = attributes;
    const route = this.route, search = this.taskGeneration, filter = this.workFilterGeneration;
    return () => {
      if (this.disposed || this.route !== route || (route.kind === 'list' && this.workFilterGeneration !== filter)
        || (route.kind === 'home' && taskId && this.taskGeneration !== search)) return false;
      // Catalog and task refreshes replace buttons while the same selection is being verified.
      const entries = this.root.querySelectorAll<HTMLButtonElement>(`button[data-page-action="${action}"]`);
      for (const entry of entries) {
        if (entry.dataset.workId === workId && entry.dataset.taskId === taskId && entry.dataset.documentId === documentId && entry.dataset.completed === completed && entry.dataset.relation === relation && entry.dataset.materialBinding===materialBinding
          && !entry.disabled && isWorkPageVisible(entry)) return true;
      }
      return false;
    };
  }
  private materialBinding(row:CatalogMaterial):string{
    const derived=row.derived;
    return JSON.stringify([row.workId,row.id,row.kind,row.category,derived?.role,derived?.sourceDocumentId,derived?.linked,derived?.workspaceId,derived?.operationId,
      derived?.pdf&&[derived.pdf.assetPath,derived.pdf.primary,row.title.value]]);
  }
  private async materialAction(action:'classify-material'|'open-derived'|'document'|'read-material'|'read-pdf',target:HTMLButtonElement):Promise<void>{
    const route=this.route,{workId,documentId,materialBinding}=target.dataset;
    if(route.kind!=='detail'||route.section!=='documents'||route.workId!==workId||!isValidDocumentRootId(documentId)||
       target.closest<HTMLElement>('[data-material-id]')?.dataset.materialId!==documentId)return;
    const row=this.snapshot?.works.find(work=>work.id===workId)?.materials?.value?.items.find(item=>
      item.id===documentId&&this.materialBinding(item)===materialBinding);
    if(!row||row.workId!==workId)return;
    const entryCurrent=this.currentEntry(action,target.dataset),actions=this.options.actions;
    const member=()=>this.root.querySelector<HTMLElement>('[data-material-id="'+documentId+'"]:not([data-material-role])');
    const selected=()=>member()?.querySelector<HTMLSelectElement>('[data-material-class]')?.value;
    const next=action==='classify-material'?selected():undefined;
    const current=()=>entryCurrent()&&(action!=='classify-material'||selected()===next);
    if(!current())return;
    try{
      if(action==='classify-material'){
        if(!row.classifiable||!isDocumentCategory(next)||!actions.classifyMaterial)return;
        await actions.classifyMaterial(workId,row,next,current);
        if(!current())return;
        await this.refresh();
        if(this.route===route&&isWorkPageVisible(this.root))member()?.focus({preventScroll:false});
        return;
      }
      if(!actions.resolveMaterial)return;
      const map=await actions.resolveMaterial(workId,row,current);
      if(!current())return;
      if(action==='read-pdf'){
        if(!map&&row.category==='pdf'&&row.derived?.role==='reader-pdf')
          await actions.openPdfMaterial?.(workId,row.derived.sourceDocumentId,current);
      }else if(action==='open-derived'){
        const derived=row.derived;
        if(!derived)return;
        if(derived.role==='reader-notes'&&!map)await actions.openSharedNote?.(row.id,current);
        if(map&&map.mapDocumentId===row.id&&map.sourceDocumentId===derived.sourceDocumentId&&
           (derived.role==='reader-ai-map'?map.kind==='ai':derived.role==='reader-outline-map'&&map.kind==='outline')){
          this.closeMaterialMap?.();
          this.closeMaterialMap=showMaterialMap(this.root,row,map,target);
        }
      }else if(!row.derived&&!map){
        if(action==='document')await actions.openDocument(workId,row.id,current);
        else if(row.readerEligible)await actions.openMaterial?.(workId,row.id,current);
      }
    }catch(error){if(current())throw error;}
  }

  private syncPdfControls():void{
    const add=this.root.querySelector<HTMLButtonElement>('[data-page-action="add-pdf"]');
    if(!add||this.pdfRetry?.route!==this.route)this.pdfRetry=undefined;
    if(!add||this.pdfPicker?.route!==this.route){
      this.pdfPicker?.input.remove();
      this.pdfPicker=undefined;
    }
    if(!add)return;
    const workId=add.dataset.workId!;
    if(!this.pdfPicker){
      // Keep the native picker connected across catalog redraws in the same Work.
      const input=this.root.ownerDocument.createElement('input');
      input.type='file';input.accept='.pdf,application/pdf';input.hidden=true;
      input.dataset.workPdfFile='';input.dataset.workId=workId;input.setAttribute('aria-label','选择 PDF 文件');
      this.pdfPicker={route:this.route,input};this.root.append(input);
    }
    add.disabled=this.pdfImports.has(workId);
    const retry=this.root.querySelector<HTMLButtonElement>('[data-page-action="retry-pdf"]')!;
    retry.hidden=!this.pdfRetry;retry.disabled=add.disabled;
  }

  private async addPdf(workId:string,file:File):Promise<void>{
    const route=this.route,add=this.options.actions.addPdfMaterial;
    const sameWork=()=>!this.disposed&&this.route===route&&route.kind==='detail'&&route.section==='documents'&&route.workId===workId&&
      this.snapshot?.works.some(row=>row.id===workId&&row.record.value?.id===workId)===true;
    const current=()=>sameWork()&&isWorkPageVisible(this.root);
    if(!add||this.pdfImports.has(workId)||!isValidDocumentRootId(workId)||!current())return;
    this.pdfRetry=undefined;
    if(!isPdfFileName(file.name)){
      this.syncPdfControls();this.updateNotice('请选择一个本地 PDF 文件。');return;
    }
    this.pdfImports.add(workId);this.syncPdfControls();this.syncEpubControls();
    this.updateNotice('正在添加《'+file.name+'》…');
    try{
      await add(workId,file,current);
      if(sameWork()){
        this.notice=current()?'已添加《'+file.name+'》。':'';
        await this.refresh();
      }
    }catch(error){
      if(current()){
        this.pdfRetry={route,file};
        this.updateNotice(error instanceof Error?error.message:String(error));
      }else if(sameWork())this.updateNotice('');
    }finally{
      this.pdfImports.delete(workId);
      if(!this.disposed){this.syncPdfControls();this.syncEpubControls();}
    }
  }
  private syncEpubControls():void {
    const add=this.root.querySelector<HTMLButtonElement>('[data-page-action="add-epub"]');
    if(!add||this.epubRetry?.route!==this.route)this.epubRetry=undefined;
    if(!add||this.epubPicker?.route!==this.route){this.epubPicker?.input.remove();this.epubPicker=undefined;}
    if(!add)return;
    if(!this.epubPicker){const input=this.root.ownerDocument.createElement('input');input.type='file';input.accept='.epub,application/epub+zip';input.hidden=true;
      input.dataset.workEpubFile='';input.dataset.workId=add.dataset.workId;input.setAttribute('aria-label','选择 EPUB 电子书');this.epubPicker={route:this.route,input};this.root.append(input);}
    add.disabled=this.pdfImports.has(add.dataset.workId!);
    const copy=this.root.querySelector<HTMLButtonElement>('[data-page-action="reimport-epub"]');if(copy)copy.disabled=add.disabled;
    const retry=this.root.querySelector<HTMLButtonElement>('[data-page-action="retry-epub"]')!;retry.hidden=!this.epubRetry;retry.disabled=add.disabled;
  }
  private async addEpub(workId:string,file:File,navigationCopy=false):Promise<void>{
    const route=this.route,add=this.options.actions.addEpubMaterial;
    const same=()=>!this.disposed&&this.route===route&&route.kind==='detail'&&route.section==='documents'&&route.workId===workId&&this.snapshot?.works.some(w=>w.id===workId&&w.record.value?.id===workId)===true;
    const current=()=>same()&&isWorkPageVisible(this.root);
    if(!add||this.pdfImports.has(workId)||!isValidDocumentRootId(workId)||!current())return;
    this.epubRetry=undefined;if(!isEpubName(file.name)){this.syncEpubControls();this.updateNotice('请选择 EPUB 文件。');return;}
    this.pdfImports.add(workId);this.syncPdfControls();this.syncEpubControls();this.updateNotice('正在导入《'+file.name+'》的章节与插图…');
    try{await add(workId,file,current,navigationCopy);if(same()){this.notice=current()?(navigationCopy?'目录修订副本已添加。旧阅读笔记仍在旧资料下；副本默认新建笔记，不自动搬移内容。':'电子书已添加，原件已保留。'):'';await this.refresh();}}
    catch(error){if(current()){this.epubRetry={route,file,navigationCopy};this.updateNotice(error instanceof Error?error.message:String(error));}else if(same())this.updateNotice('');}
    finally{this.pdfImports.delete(workId);if(!this.disposed){this.syncPdfControls();this.syncEpubControls();}}
  }
  private async followRelation(action: RelationAction, target: HTMLButtonElement): Promise<void> {
    const {workId,taskId,documentId,relation:role} = target.dataset;
    const section = action === 'task-material' ? 'tasks' : 'documents';
    if (this.route.kind !== 'detail' || this.route.section !== section || this.route.workId !== workId
        || !workId || !taskId || !documentId || (role !== 'primary' && role !== 'supplemental')) return;
    const request = ++this.relationRequest;
    const current = this.currentEntry(action,target.dataset);
    if (this.loading) await this.refresh();
    if (this.taskRefresh) await this.taskRefresh;
    if (request !== this.relationRequest || !current()) return;
    const row = this.snapshot?.works.find(work => work.id === workId);
    const relations = row && this.materialRelations(row).byTask.get(taskId);
    if (!relations?.some(item => item.material.id === documentId && item.role === role)) return;
    const next: WorkPageRoute = action === 'task-material' ? {kind:'detail',workId,section:'documents',documentId}
      : {kind:'detail',workId,section:'tasks',taskId};
    this.show(next,{action,workId,taskId,documentId,role});
  }
  private click = (event: Event): void => {
    const target = (event.target as Element).closest<HTMLButtonElement>('button[data-page-action]');
    if (!target || this.disposed || target.matches(':disabled')) return;
    const action = target.dataset.pageAction, id = target.dataset.workId || '';
    if (!this.tasksEnabled && action?.split('-').includes('task')) return;
    if(action==='shortcuts'){this.options.actions.shortcuts?.();return;}
    if(action==='todos'){
      this.options.actions.todos?.(this.route.kind==='detail'?this.route.workId:undefined);
      return;
    }
    if (action === 'back' || action === 'return-workspace') {
      if (action === 'return-workspace') {
        if (this.route.kind !== 'detail' || this.route.section !== 'settings' || this.route.workId !== id) return;
        const prior = this.history[this.history.length - 1]?.route;
        if (prior?.kind !== 'detail' || prior.workId !== id || prior.section === 'settings') {
          this.route = {kind:'detail',workId:id,section:this.defaultSection};
          this.returnFocus = {route:this.route,action:'work-settings',workId:id};
          this.requestedRowFocus = false; this.notice = ''; this.renderRoute(); return;
        }
      }
      const leaving=this.route;
      const previous=this.history.pop();this.route=previous?.route||{kind:'home'};this.query=previous?.query||'';this.status=previous?.status||'all';
      this.returnFocus = undefined;
      if (previous?.origin) this.returnFocus = {route:this.route,...previous.origin};
      else if (leaving.kind === 'detail') {
        if (this.route.kind !== 'detail') this.returnFocus = {route:this.route,action:'detail',workId:leaving.workId};
        else if (leaving.section === 'settings' && leaving.workId === this.route.workId) this.returnFocus={route:this.route,action:'work-settings',workId:leaving.workId};
      }
      this.requestedRowFocus = this.hasRequestedRow(this.route);
      this.notice='';this.renderRoute();return;
    }
    if (action === 'bot-rooms') { this.showBotRooms(id,target);return; }
    if (action === 'home') { this.show({kind:'home'});return; }
    if (action === 'home-filter' && this.route.kind === 'home') {
      const status = target.dataset.homeStatus as typeof this.homeStatus | undefined;
      if (!status || !Object.hasOwn(homeStatusLabels, status) || status === this.homeStatus) return;
      this.homeStatus = status;
      for (const choice of this.root.querySelectorAll<HTMLElement>('[data-home-status]')) {
        choice.setAttribute('aria-pressed', String(choice.dataset.homeStatus === status));
      }
      const results = this.root.querySelector('[data-home-work-results]');
      if (results) results.innerHTML = this.homeWorkResults(this.homeWorks());
      this.focusPanel?.paint();
      this.scheduleReadingLabels();
      return;
    }
    if (action === 'list' || action === 'link-list') { this.show({kind:'list',mode:action === 'link-list' ? 'link' : 'enter'});return; }
    if (action === 'detail') { this.show({kind:'detail',workId:id});return; }
    if (action === 'work-settings') { this.show({kind:'detail',workId:id,section:'settings'});return; }
    if(action==='material-group'){
      const category=target.dataset.materialTarget;
      if(this.route.kind==='detail'&&this.route.section==='documents'&&this.route.workId===id&&category&&Object.hasOwn(categoryLabels,category)){
        const group=this.root.querySelector<HTMLElement>(`[data-material-category="${category}"]`);
        if(group?.querySelector('[data-material-id]')){group.focus();group.scrollIntoView?.({block:'start'});}
      }
      return;
    }
    if (action === 'task-material' || action === 'material-task') {
      const route=this.route;
      void this.followRelation(action,target).catch(error=>{
        if(!this.disposed && this.route===route)this.updateNotice(error instanceof Error ? error.message : String(error));
      });
      return;
    }
    if (action === 'reading-materials' && this.route.kind === 'detail' && this.route.section === 'sessions' && this.route.workId === id && this.options.actions.openReader) {
      this.show({kind:'detail',workId:id,section:'documents'},{action,workId:id});return;
    }
    if (action === 'section' && this.route.kind === 'detail') {
      const section = target.dataset.section as WorkPageSection;
      if (!Object.hasOwn(this.sections, section)) return;
      this.route = {kind: 'detail', workId: this.route.workId, section}; this.requestedRowFocus = false; this.returnFocus = undefined; this.notice = ''; this.renderRoute();
      this.root.querySelector<HTMLButtonElement>('.sac-page-tabs [aria-current="page"]')?.focus();
      return;
    }
    if (action === 'refresh') { void this.refresh();return; }
    if(action==='add-epub'||action==='retry-epub'||action==='reimport-epub'){
      const picker=this.epubPicker;if(!picker||picker.route!==this.route||picker.input.dataset.workId!==id||this.pdfImports.has(id)||!isWorkPageVisible(target))return;
      if(action!=='retry-epub'){picker.input.dataset.navigationCopy=String(action==='reimport-epub');picker.input.click();}
      else if(this.epubRetry?.route===this.route)void this.addEpub(id,this.epubRetry.file,this.epubRetry.navigationCopy);return;
    }
    if(action==='add-pdf'||action==='retry-pdf'){
      const picker=this.pdfPicker;
      if(!picker||picker.route!==this.route||picker.input.dataset.workId!==id||this.pdfImports.has(id)||!isWorkPageVisible(target))return;
      if(action==='add-pdf')picker.input.click();
      else if(this.pdfRetry?.route===this.route)void this.addPdf(id,this.pdfRetry.file);
      return;
    }
    if(action==='retry-task'&&this.route.kind==='home'&&this.taskQuery.trim()){
      const generation=++this.taskGeneration;this.taskLoading=true;this.renderTaskResults();void this.searchTasks(this.taskQuery.trim(),generation);return;
    }
    if (action === 'reading-model') {
      if (this.route.kind !== 'detail' || this.route.workId !== id || !isValidDocumentRootId(id) ||
          !this.snapshot?.works.some(item => item.id === id && item.record.value?.id === id)) return;
      this.options.actions.readingModel?.(id,target);
      return;
    }
    if (action === 'settings') {
      try { this.options.actions.settings?.(); }
      catch (error) { this.updateNotice(error instanceof Error ? error.message : String(error)); }
      return;
    }
    if (this.pending) return;
    if (action === 'set-status') {
      const route = this.route, work = this.snapshot?.works.find(row => row.id === id)?.record.value;
      const next = target.dataset.nextStatus || target.closest('[data-work-lifecycle]')?.querySelector<HTMLSelectElement>('[data-work-next-status]')?.value;
      if (!work || work.id !== id || !next || !Object.hasOwn(statuses,next)) { this.updateNotice('请刷新后重新选择 Work 状态'); return; }
      const current = () => !this.disposed && this.route === route && route.kind === 'detail' && route.workId === id
        && route.section === 'settings' && this.root.contains(target);
      void this.changeWorkStatus(work, next as WorkStatus, current);
      return;
    }
    if(action==='edit-task'){
      const route=this.route,taskId=target.dataset.taskId;
      const task=route.kind==='detail'?this.snapshot?.works.find(row=>row.id===route.workId)?.tasks.value?.find(row=>row.taskId===taskId):undefined;
      if(route.kind!=='detail'||!taskId||task?.connectionId!=='siyuan-native-local'||task.lookup.kind!=='found'||!this.options.actions.editTask)return;
      const current=()=>!this.disposed&&this.route===route;
      this.setPending(true);target.disabled=true;this.updateNotice('正在打开任务…');
      void (async()=>{
        try{const message=await this.options.actions.editTask!(route.workId,taskId,current);if(current())this.updateNotice(message);}
        catch(error){if(current())this.updateNotice(error instanceof Error?error.message:String(error));}
        finally{this.setPending(false);if(target.isConnected)target.disabled=false;}
      })();return;
    }
    void this.perform(async () => {
      const actions = this.options.actions;
      if ((action==='classify-material'||action==='open-derived'||action==='document'||action==='read-material'||action==='read-pdf')&&
          (this.options.catalog.hasMaterialCatalog||target.dataset.materialBinding)){
        await this.materialAction(action,target);
      }
      else if (action === 'enter') await actions.enter(id);
      else if(action==='resume-reading'||action==='resume-document'){
        const route=this.route,sourceId=target.dataset.documentId;
        const row=this.snapshot?.works.find(work=>work.id===id),reading=this.recentReadings.get(id);
        if(route.kind!=='home'||!row||!sourceId||target.closest<HTMLElement>('[data-work-card]')?.dataset.workCard!==id)return;
        const current=()=>!this.disposed&&!this.loading&&this.route===route&&this.root.contains(target)&&target.dataset.documentId===sourceId&&isWorkPageVisible(target)
          &&(action==='resume-document'?this.homeResumeDocument(row)?.id===sourceId:
            !!reading&&reading.sourceId===sourceId&&this.recentReadings.get(id)===reading&&!!this.homeMaterial(row,sourceId,true));
        if(!current())return;
        try{
          if(action==='resume-document')await actions.resumeDocument?.(id,sourceId,current);
          else if(reading)await actions.resumeReading?.(id,reading,current);
        }catch(error){if(current())throw error;}
      }
      else if (action === 'open-reader' || action === 'read-material') {
        const route = this.route;
        const documentId = target.dataset.documentId || '';
        const entryCurrent = this.currentEntry(action, target.dataset);
        const current = () => {
          const row = this.snapshot?.works.find(work => work.id === id);
          return entryCurrent()
            && (route.kind !== 'detail' || route.workId === id) && row?.record.value?.id === id
            && (action !== 'read-material' || Boolean(this.readableMaterial(row, documentId)));
        };
        if(current()){
          try {
            if (action === 'read-material') await actions.openMaterial?.(id,documentId,current);
            else await actions.openReader?.(id,current);
          }
          catch(error){ if(current())throw error; }
        }
      }
      else if (action === 'task-collab' || action === 'task-read') {
        const route = this.route, taskId = target.dataset.taskId || '', documentId = target.dataset.documentId || '';
        const completed = target.dataset.completed === 'true';
        const entryCurrent = this.currentEntry(action, target.dataset);
        const current = () => {
          if (!entryCurrent()) return false;
          const owner = this.taskOwners().get(taskId);
          if (!owner || owner.row.id !== id || owner.link.lookup.kind !== 'found') return false;
          const list = this.visibleTasks();
          const task = route.kind === 'home' && list?.kind === 'found' ? list.value.find(item => item.id === taskId)
            : route.kind === 'detail' && route.workId === id ? owner.link.lookup.value : undefined;
          return Boolean(task && task.completed === completed && task.documentId === documentId && this.confirmedTask(task, owner) && this.taskDocument(task, owner)
            && (action !== 'task-read' || (actions.openReader && this.readableMaterial(owner.row, documentId))));
        };
        if (current()) {
          try { await actions.openTaskDocument?.(action === 'task-read' ? 'read' : 'collab', id, taskId, documentId, current, completed || undefined); }
          catch (error) { if (current()) throw error; }
        }
      }
      else if(action==='start-document'&&this.route.kind==='home'&&this.context&&isValidDocumentRootId(this.context.documentId)){
        const route=this.route,context=this.context,current=()=>!this.disposed&&this.route===route&&this.context===context;
        try{await actions.startDocument?.(context,current);}catch(error){if(current())throw error;}
      }
      else if (action === 'resume') await actions.resume(id);
      else if (action === 'document') await actions.openDocument(id,target.dataset.documentId!);
      else if (action === 'task') {
        const route=this.route;
        const task=route.kind==='detail'?this.snapshot?.works.find(row=>row.id===route.workId)?.tasks.value?.find(row=>row.taskId===target.dataset.taskId):undefined;
        if(task?.lookup.kind==='found'&&!task.lookup.value.documentId)throw Error('这项任务没有关联文档，无法打开');
        await actions.task?.(target.dataset.taskId!);
      }
      else if (action === 'create'||action==='create-existing') await actions.create(this.context,action==='create-existing'?'current':'blank');
      else if(action==='create-task'){const route=this.route;await actions.createTask?.(route.kind==='detail'?route.workId:undefined,this.context,()=>!this.disposed&&this.route===route);}
      else if(action==='link-task'){const route=this.route;const completed=await actions.linkTask?.(id,()=>!this.disposed&&this.route===route);if(completed!==false&&!this.disposed&&this.route===route)await this.refresh();}
      else if (action === 'add-goal') await actions.addGoal?.(id,this.snapshot?.works.find(row=>row.id===id)?.record.value?.goal||'');
      else if (action === 'link' && this.context) {
        const context=this.context,entryCurrent=this.currentEntry('link',target.dataset);
        const current=()=>this.context===context && entryCurrent();
        if(!current())return;
        try { if(await actions.linkDocument(id,context,current)===false || !current())return; }
        catch(error){ if(current())throw error; return; }
        this.notice='当前文档已关联，原位置和本轮发送资料保持不变';await this.refresh();
      }
      else if(action==='model-chat'){const route=this.route;const current=()=>!this.disposed&&this.route===route&&this.displayedFocusWork()===id;if(current())actions.modelChat?.(id,current);}
      else if (action === 'new-chat') await actions.newChat?.(id);
      else if (action === 'associate-chat') {const route=this.route;await actions.associateChat?.(id,()=>!this.disposed&&this.route===route);}
      else if (action === 'associate-room') {const current=this.roomEntryCurrent(id);if(current())await actions.associateRoom?.(id,current);}
      else if(action==='session'){const row=this.snapshot?.works.find(row=>row.id===id);const choice=row&&sessionChoices(id,row.chats.value||[],row.rooms.value||[]).find(item=>sessionKey(item)===target.dataset.sessionKey);if(choice?.kind==='hermes')await actions.openChat?.(id,choice.link);else if(choice?.kind==='ekko') {const current=this.roomEntryCurrent(id);if(current())await actions.openRoom?.(id,choice.link,current);}}
      else if (action === 'chat') { const link=this.snapshot?.works.find(row=>row.id===id)?.chats.value?.[Number(target.dataset.index)];if(link)await actions.openChat?.(id,link); }
      else if (action === 'room') { const link=this.snapshot?.works.find(row=>row.id===id)?.rooms.value?.[Number(target.dataset.index)],current=this.roomEntryCurrent(id);if(link&&current())await actions.openRoom?.(id,link,current); }
    });
  };
  private roomEntryCurrent(id: string): () => boolean {
    const route = this.route;
    return () => !this.disposed && this.route === route && route.kind === 'detail' && route.section === 'sessions'
      && route.workId === id && this.snapshot?.works.some(row => row.id === id && row.record.value?.id === id) === true
      && isWorkPageVisible(this.root);
  }
  private updateNotice(message:string):void {
    this.notice=message;
    let notice=this.root.querySelector<HTMLElement>('[data-page-notice]');
    if(!message){notice?.remove();return;}
    if(!notice){
      notice=this.root.ownerDocument.createElement('p');notice.dataset.pageNotice='';notice.className='sac-page-notice';
      notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');this.root.querySelector('.sac-page-header')?.after(notice);
    }
    notice.textContent=message;
  }
  private setPending(pending:boolean):void {
    this.pending=pending;
    for (const field of this.root.querySelectorAll<HTMLSelectElement>('[data-quick-work-status]')) field.disabled = pending || this.loading;
    // The fieldset blocks a second gesture without revoking the selected button's own eligibility.
    for(const group of this.root.querySelectorAll<HTMLFieldSetElement>('fieldset.sac-task-document-actions'))group.disabled=pending;
  }
  private chooseQuickStatus(field: HTMLSelectElement): void {
    const route = this.route, id = field.dataset.workId, expected = field.dataset.currentStatus;
    const next = field.value;
    if (expected) field.value = expected;
    if (this.pending || field.disabled || !id || !expected || next === expected || !Object.hasOwn(statuses, next)) return;
    const owner = field.closest<HTMLElement>('[data-work-card], [data-workspace-screen]');
    const current = () => !this.disposed && this.route === route && !this.loading && this.root.contains(field) && owner?.contains(field) === true
      && field.dataset.workId === id && (owner?.dataset.workCard ?? owner?.dataset.workspaceScreen) === id
      && (route.kind !== 'detail' || route.workId === id) && (route.kind !== 'list' || route.mode !== 'link')
      && isWorkPageVisible(this.root);
    const work = this.snapshot?.works.find(row => row.id === id)?.record.value;
    if (!current() || !work || work.id !== id) return;
    if (work.status !== expected) { this.updateNotice('工作状态已变化，请刷新后重新选择。'); return; }
    void this.changeWorkStatus(work, next as WorkStatus, current, field);
  }
  private async changeWorkStatus(work: WorkRecord, next: WorkStatus, current: () => boolean, field?: HTMLSelectElement): Promise<void> {
    const write = this.options.actions.setStatus;
    if (!write || this.pending || !current() || next === work.status) return;
    const route = this.route, doc = this.root.ownerDocument;
    let restoreFocus = !!field && doc.activeElement === field;
    let refreshed = false;
    this.updateNotice('');
    this.setPending(true);
    try {
      if (await write(work.id, next, work.status, current) && current()) {
        restoreFocus = restoreFocus && (doc.activeElement === field || doc.activeElement === doc.body);
        this.notice = `“${work.title}”的工作状态已更新为“${statuses[next]}”`;
        await this.refresh();
        refreshed = true;
      }
    } catch (error) {
      if (current()) this.updateNotice(error instanceof Error ? error.message : String(error));
    } finally {
      this.setPending(false);
      if (restoreFocus && this.route === route && (refreshed || current()) && (doc.activeElement === field || doc.activeElement === doc.body)) {
        const replacement = [...this.root.querySelectorAll<HTMLSelectElement>('[data-quick-work-status]')].find(el => el.dataset.workId === work.id);
        (replacement || this.root.querySelector<HTMLElement>('[data-home-status][aria-pressed="true"], [data-work-status]'))?.focus({preventScroll:true});
      }
    }
  }
  private async perform(operation: () => Promise<void>): Promise<void> {
    this.setPending(true);const previousNotice=this.notice;
    try { await operation(); } catch(error) { this.notice=error instanceof Error?error.message:String(error); }
    finally {
      this.setPending(false);
      if(!this.disposed&&this.notice!==previousNotice){
        const active=this.root.ownerDocument.activeElement;
        const kind=active?.matches('.sac-session-group[data-session-kind]')?active.getAttribute('data-session-kind'):null;
        const section=active?.matches('.sac-page-tabs [data-section]')?active.getAttribute('data-section'):null;
        this.render();
        if(kind==='hermes'||kind==='ekko')this.root.querySelector<HTMLElement>(`.sac-session-group[data-session-kind="${kind}"]`)?.focus();
        else if(section&&Object.hasOwn(this.sections,section))this.root.querySelector<HTMLElement>(`.sac-page-tabs [data-section="${section}"]`)?.focus();
      }
    }
  }
  private readerButton(row: CatalogWork): string {
    if (!this.options.actions.openReader || row.record.value?.id !== row.id) return '';
    return button('open-reader', intentLabel('读资料', readingHint(this.readingProgress.get(row.id) === true)), `data-work-id="${esc(row.id)}"`);
  }
  private moreWorkActions(row: CatalogWork): string {
    const attrs = `data-work-id="${esc(row.id)}"`;
    const native = row.record.value?.id === row.id ? button('enter', '在思源中打开工作区主文档', attrs) : '';
    const resume = row.record.value?.status === 'active' && row.resume.value
      ? button('resume', '恢复上次协作的文档位置', attrs) : '';
    const issue = row.resume.error ? errorMarkup(row.resume.error) : '';
    return native || resume || issue
      ? `<details class="sac-work-more"><summary>更多操作</summary><div class="sac-page-actions">${native}${resume}</div>${issue}</details>` : '';
  }
  private quickStatus(row: CatalogWork): string {
    const work = row.record.value;
    if (!this.options.actions.setStatus || !work || work.id !== row.id || !isValidDocumentRootId(row.id)
        || !Object.hasOwn(statuses,work.status) || (this.route.kind === 'list' && this.route.mode === 'link')) return '';
    return `<select data-quick-work-status data-work-id="${esc(row.id)}" data-current-status="${work.status}" aria-label="更改「${esc(work.title)}」的工作状态"${this.pending || this.loading ? ' disabled' : ''}>${statusOptions(work.status)}</select>`;
  }
  private homeMaterial(row:CatalogWork,id:string,reading=false):CatalogDocument|undefined {
    if(row.record.value?.id!==row.id||!isValidDocumentRootId(row.id)||!isValidDocumentRootId(id))return;
    return row.documents.value?.find(doc=>doc.id===id&&doc.sourceState==='verified'&&doc.title.value?.trim()&&(!reading||doc.readerEligible));
  }
  private homeResumeDocument(row:CatalogWork):CatalogDocument|undefined {
    const saved=this.homeResumes?this.homeResumes.get(row.id):row.resume.value;
    return row.record.value?.status==='active'&&saved?.workId===row.id&&Number.isFinite(Date.parse(saved.updatedAt))
      ?this.homeMaterial(row,saved.documentId):undefined;
  }
  private homeEntries(row:CatalogWork):string {
    if(this.route.kind!=='home'||row.record.value?.id!==row.id||!isValidDocumentRootId(row.id))return '';
    const attrs='data-work-id="'+esc(row.id)+'"';
    const reading=this.options.recentReading&&this.options.actions.resumeReading&&row.documents.value?.some(doc=>doc.sourceState==='verified'&&doc.readerEligible)
      ?button('resume-reading','',attrs+' hidden'):'';
    const doc=this.homeResumeDocument(row);
    const collab=this.options.actions.resumeDocument&&row.record.value.status==='active'&&row.documents.value?.some(item=>item.sourceState==='verified'&&item.title.value?.trim())
      ?button('resume-document',doc?'继续文档协作《'+esc(doc.title.value!)+'》':'',attrs+(doc?' data-document-id="'+esc(doc.id)+'"':' hidden')):'';
    return reading||collab?'<div class="sac-home-entries">'+reading+collab+'</div>':'';
  }
  private card(row: CatalogWork): string {
    const work = row.record.value, title = esc(work?.title || row.id), id = esc(row.id);
    const goal = work?.goal ? `<span class="sac-card-goal">${esc(work.goal)}</span>` : '';
    const control = this.quickStatus(row);
    const status = control ? '' : statusTag(work);
    const tasks = this.tasksEnabled ? `<span data-task-progress="${id}">${this.progressLabel(row)}</span>` : '';
    const linking = this.route.kind === 'list' && this.route.mode === 'link';
    const focusId = this.focusPanel && !linking && work?.id === row.id && isValidDocumentRootId(row.id)
      ? this.focusPanel.cardDescriptionPrefix + '-' + row.id : '';
    const focus = focusId ? `<span id="${focusId}">累计专注 <span data-focus-work-total="${id}">读取中…</span></span>` : '';
    const meta = status || tasks || focus ? `<span class="sac-card-meta">${status}${tasks}${focus}</span>` : '';
    const text = `<span class="sac-card-title">${title}</span>${goal}${meta}`;
    const enterLabel=this.route.kind==='home'?'<span class="sac-card-enter" aria-hidden="true">›</span>':'<span class="sac-card-enter">进入工作区 <span aria-hidden="true">→</span></span>';
    const action = linking
      ? `<div class="sac-card-summary">${text}</div>${this.context?.documentId === row.id ? '<small>当前文档不能作为自己的引用。</small>' : work && this.context ? button('link','关联当前文档作为资料',`data-work-id="${id}"`) : ''}`
      : button('detail', text+enterLabel, `class="sac-card-entry" data-work-id="${id}" aria-label="进入工作区 ${title}"${focusId ? ` aria-describedby="${focusId}"` : ''}`);
    return `<article data-work-card="${id}" aria-label="${title}"${control ? ' class="sac-editable-work"' : ''}>${action}${control}${this.homeEntries(row)}${row.record.error ? errorMarkup(row.record.error) : ''}</article>`;
  }
  private cards(): string {
    const rows=(this.snapshot?.works||[]).filter(row=>{
      const work=row.record.value;
      // Unreadable records remain visible under filters so a failure cannot masquerade as an empty result.
      if(!work)return true;
      return (this.status==='all'||work.status===this.status)&&`${work.title} ${work.goal} ${work.status} ${statuses[work.status]}`.toLocaleLowerCase().includes(this.query.trim().toLocaleLowerCase());
    });
    return rows.map(row=>this.card(row)).join('')||`<p class="sac-page-empty">${this.snapshot?.error?'列表暂不可读取，请重试':this.query||this.status!=='all'?'没有符合条件的工作区':'还没有工作区，可新建工作区或使用已有文档'}</p>`;
  }
  private filters(): string {
    return `<div class="sac-page-filters"><input data-work-search aria-label="搜索工作区名称或目标" placeholder="搜索名称、目标或状态" value="${esc(this.query)}"><select data-work-status aria-label="筛选工作区状态"><option value="all">全部状态</option>${Object.entries(statuses).map(([value,label])=>`<option value="${value}" ${value===this.status?'selected':''}>${label}</option>`).join('')}</select></div><div class="sac-page-grid" data-work-results>${this.cards()}</div>`;
  }
  private lifecycle(work:WorkRecord):string {
    const id = `data-work-id="${esc(work.id)}"`;
    const start = work.status === 'active' ? '' : button('set-status', work.status === 'planned' ? '开始工作' : '恢复工作', `${id} data-next-status="active"`);
    const finish = work.status === 'completed' ? '' : button('set-status', '完成 Work', `${id} data-next-status="completed"`);
    const choices = statusOptions(work.status);
    const controls = this.options.actions.setStatus ? `<div class="sac-page-actions">${start}${finish}</div>
      <details><summary>更改状态／结束工作</summary><p>达到预期结果后，手动标记“已完成”；不再推进时标记“已关闭”。${this.tasksEnabled ? '任务完成或 AI 回复结束不会自动结束 Work，' : ''}文档、资料与会话会继续保留。</p>
      <div class="sac-page-actions"><label>改为 <select data-work-next-status aria-label="新的工作状态">${choices}</select></label>${button('set-status', '确认更改', id)}</div></details>` : '';
    return `<section class="sac-work-lifecycle" data-work-lifecycle aria-label="工作状态"><h3>工作状态</h3><div><strong>${statuses[work.status]}</strong><span>${workStatusDescriptions[work.status]}</span></div>${controls}</section>`;
  }
  private sessionGroup(work:WorkRecord,kind:SessionChoice['kind'],choices:SessionChoice[],error?:string):string {
    const id=work.id;
    const hermes=kind==='hermes',label=hermes?'AI 对话':'Ekko 房间';
    const model=hermes&&this.options.actions.modelChat?`<section class="sac-session-group" aria-label="模型对话"><div class="sac-section-heading"><h3>模型对话</h3>${button('model-chat','打开模型对话',`data-work-id="${esc(id)}"`)}</div><p>选择自己的模型服务商或本机账户，聊天记录保存在此工作区。</p></section>`:'';
    const actions=hermes?`${this.options.actions.newChat?button('new-chat','新建 Hermes 对话',`data-work-id="${esc(id)}"`):''}${this.options.actions.associateChat?button('associate-chat','关联已有对话',`data-work-id="${esc(id)}"`):''}`:this.options.actions.associateRoom?button('associate-room','关联 EKKO 房间',`data-work-id="${esc(id)}"`):'';
    const rows=choices.filter(choice=>choice.kind===kind).map(choice=>`<article class="sac-session-row"><div><strong>${esc(sessionLabel(choice))}</strong><details class="sac-session-metadata"><summary>查看关联信息</summary><small>${esc(choice.kind==='hermes'?`ID：${choice.link.chatId} · 连接：${choice.link.connectionId} · 绑定文档：${choice.link.documentRootId}`:`房间 ${choice.link.roomId} · 账号 ${choice.link.accountUserId} · 设备 ${choice.link.deviceId}`)}</small></details></div>${button('session',hermes?'打开对话':'进入房间',`data-work-id="${esc(id)}" data-session-key="${esc(sessionKey(choice))}"`)}</article>`).join('');
    const heading = hermes ? '工作对话' : label;
    const description = hermes ? `「${esc(work.title)}」的任务可沿用这个工作区的工作对话。有多段且尚未选定时，打开文档后可在侧栏顶部选择会话。` : '成员与 Agent 共同讨论，消息发送到房间。';
    return `${model}<section class="sac-session-group" data-session-kind="${kind}" aria-label="${label}" tabindex="-1"><div class="sac-section-heading"><h3>${heading}${hermes?' <span>Hermes</span>':''}</h3><div class="sac-page-actions">${actions}</div></div><p>${description}</p>${error?errorMarkup(error):rows||`<p class="sac-page-empty">尚未关联${hermes?heading:' Ekko 房间'}。</p>`}</section>`;
  }
  private progressLabel(row: CatalogWork): string {
    if (!row.tasks.value) return '任务统计暂不可读取';
    const n = taskProgress(row.tasks.value.map(link => link.lookup));
    if (!n.total) return '未关联任务';
    return [`已完成 ${n.completed}/${n.total}`, n.incomplete && `未完成 ${n.incomplete}`, n.unknown && `未知 ${n.unknown}`, n.missing && `缺失 ${n.missing}`].filter(Boolean).join(' · ');
  }
  private linkedTasks(row:CatalogWork):string {
    if(row.tasks.error)return errorMarkup(row.tasks.error);
    const requested = this.route.kind === 'detail' && this.route.section === 'tasks' ? this.route.taskId : undefined;
    const tasks = row.tasks.value!;
    const owners = this.taskOwners();
    const relations = this.materialRelations(row,owners);
    const requestedOwner = requested ? owners.get(requested) : undefined;
    const missing = requested && requestedOwner?.row !== row
      ? `<p role="status">${tasks.some(link => link.taskId === requested && link.connectionId === 'siyuan-native-local') ? '无法唯一核对这项待办的工作区归属，请刷新关联列表。' : '这项待办已不在当前工作区的正式关联中。'}</p>` : '';
    const items = tasks.map(link => {
      const check = link.lookup, id = esc(link.taskId), owner = owners.get(link.taskId);
      const formal = owner?.row === row && owner.link === link ? owner : undefined;
      const selected = Boolean(requested && requested === link.taskId && formal);
      const title = check.kind === 'found' ? check.value.title : link.taskId;
      let body: string, status='', edit='';
      if (check.kind === 'unavailable') body = errorMarkup(check.reason);
      else if (check.kind === 'missing') body = '<p>任务已不存在；保留原关联供核对。</p>';
      else if (link.connectionId !== 'siyuan-native-local') body = '<small>任务属于其他连接，请在原连接核对。</small>';
      else if (link.workId !== row.id || check.value.id !== link.taskId) body = '<small>工作区与任务的关联信息不一致，请刷新核对。</small>';
      else {
        const task = check.value;
        edit = formal && this.options.actions.editTask
          ? button('edit-task','在任务插件中编辑',`data-work-id="${esc(row.id)}" data-task-id="${id}"`) : '';
        const progress = typeof task.customProgress === 'number' ? `<small>任务插件进度：${task.customProgress}%</small>` : '';
        status = `<small>${task.completed?'已完成':'未完成'}</small>${progress}`;
        body = this.taskDocumentActions(task,formal,true,relations.byTask.get(task.id));
      }
      return `<article data-linked-task-id="${id}" tabindex="-1"${selected?' aria-current="true"':''}><div class="sac-task-heading"><strong>${esc(title)}</strong>${status}${edit}</div>${body}</article>`;
    }).join('');
    const supplementalWarning = row.supplementalTaskLinks?.error ? '<p role="status">补充资料关联暂不可核实。</p>' : '';
    return missing + supplementalWarning + (items || '<p>这个工作区还没有关联待办。</p>');
  }
  private materials(row: CatalogWork): string {
    if (!row.documents.value) return errorMarkup(row.documents.error);
    if (row.materials?.error) return errorMarkup(row.materials.error);
    if (this.options.catalog.hasMaterialCatalog && !row.materials) return '<p role="status">正在核对工作区资料…</p>';
    const listing=row.materials?.value;
    const items:CatalogMaterial[]=listing?.items??row.documents.value.filter(doc=>doc.sourceState!=='excluded'&&doc.sourceState!=='unverified')
      .map(doc=>({...doc,workId:row.id,category:'document',classifiable:false}));
    const relations=this.tasksEnabled ? this.materialRelations(row) : undefined;
    const selected=this.route.kind==='detail'&&this.route.section==='documents'?this.route.documentId:undefined;
    const isSelected=(doc:CatalogMaterial)=>(doc.id===selected&&!doc.derived?.linked)||Boolean(doc.derived?.pdf?.primary&&doc.derived.sourceDocumentId===selected);
    const missing=selected&&!items.some(isSelected)?'<p role="status">这份资料已移出当前工作区或暂不可读取。</p>':'';
    const issues=listing?.issues.map(issue=>`<p role="status">${esc(issue)}</p>`).join('')??'';
    const renderRow=(doc:CatalogMaterial)=>{
      const derived=doc.derived;
      const binding=listing?' data-material-binding="'+esc(this.materialBinding(doc))+'"':'';
      const attrs=`data-work-id="${esc(row.id)}" data-document-id="${esc(doc.id)}"${binding}`;
      const source=derived?` data-material-role="${derived.role}" data-source-document-id="${esc(derived.sourceDocumentId)}"`:'';
      const kind=doc.kind==='root'?'工作区主文档':doc.kind==='child'?'本工作区子文档':'引用资料';
      const origin=doc.kind==='external'?'引用资料':'本工作区资料';
      const actions=this.options.actions;
      let caption=kind,open='';
      if(!derived)open=button('document','在思源中打开',attrs);
      else if(derived.role==='reader-pdf'){
        caption=derived.pdf?.primary?origin:`${origin} · 关联原文《${esc(derived.sourceTitle)}》`;
        if(actions.resolveMaterial&&actions.openPdfMaterial)open=button('read-pdf','阅读 PDF',attrs);
      }else{
        const scope=derived.role==='reader-ai-map'?'本工作区 AI 导图':derived.role==='reader-outline-map'?'文章共享 · 目录图':'文章共享 · 阅读笔记';
        caption=`${origin} · ${scope} · 来源《${esc(derived.sourceTitle)}》`;
        if(actions.resolveMaterial&&(derived.role!=='reader-notes'||actions.openSharedNote))
          open=button('open-derived',derived.role==='reader-notes'?'打开共享笔记':'查看导图',attrs);
      }
      const read=!derived&&actions.openReader&&actions.openMaterial&&this.readableMaterial(row,doc.id)
        ?button('read-material','用 Reader 阅读',attrs):'';
      const editor=doc.classifiable&&this.options.actions.classifyMaterial
        ?`<details class="sac-material-class"><summary>更改分类</summary><label>在此工作区归为<select data-material-class>${(['document','note','appendix'] as const).map(value=>`<option value="${value}"${doc.category===value?' selected':''}>${categoryLabels[value]}</option>`).join('')}</select></label>${button('classify-material','保存分类',attrs)}</details>`:'';
      const taskSource=derived?.pdf?.primary?row.documents.value?.find(item=>item.id===derived.sourceDocumentId):!derived?doc:undefined;
      const tasks=taskSource && relations?`<div data-material-relations="${esc(taskSource.id)}">${this.materialTasksMarkup(row,taskSource,relations)}</div>`:'';
      return `<article class="sac-material-row" data-material-id="${esc(doc.id)}"${source} tabindex="-1"${isSelected(doc)?' aria-current="true"':''}><div><strong>${esc(doc.title.value||doc.id)}</strong><small>${caption}</small>${tasks}</div><div class="sac-page-actions">${read}${open}${editor}</div></article>`;
    };
    const categories=(Object.keys(categoryLabels) as MaterialCategory[]).map(category=>({category,docs:items.filter(doc=>doc.category===category)}))
      .filter(({category,docs})=>category!=='pdf'||docs.length||this.options.actions.addPdfMaterial||this.options.actions.openPdfMaterial);
    const index=categories.map(({category,docs})=>button('material-group',categoryLabels[category]+' '+docs.length,
      `data-work-id="${esc(row.id)}" data-material-target="${category}"${docs.length?'':' disabled'}`)).join('');
    const groups=categories.map(({category,docs})=>{
      const sections=([['本工作区的资料',false],['已引用的资料',true]] as const).map(([label,external])=>{
        const rows=docs.filter(doc=>(doc.kind==='external')===external).map(renderRow);
        return rows.length?`<section aria-label="${label}"><h4>${label}</h4>${rows.join('')}</section>`:'';
      }).join('');
      const hint=category==='appendix'?'<small>可将思源文档归为附录。</small>':'';
      return `<div class="sac-material-category" data-material-category="${category}" role="group" aria-label="${categoryLabels[category]}" tabindex="-1"><h3>${categoryLabels[category]}</h3>${hint}${sections||`<small>暂无${categoryLabels[category]}</small>`}</div>`;
    }).join('');
    const warning = relations ? `<p data-relations-warning role="status"${relations.incomplete?'':' hidden'}>部分任务与资料的关联暂不可核实，以下显示已核实的关联。</p>` : '';
    return `<div data-work-materials role="region" tabindex="-1" aria-label="工作区资料"><nav data-material-index class="sac-page-actions" aria-label="按资料分类定位">${index}</nav>${missing}${issues}${warning}${groups}</div>`;
  }
  private materialTasksMarkup(row: CatalogWork, doc: CatalogDocument, relations: MaterialRelations): string {
    const related = relations.byMaterial.get(doc.id);
    if (related) return this.relationLinks('material-task',row.id,related);
    return !relations.incomplete && this.isRelationMaterial(doc) && row.supplementalTaskLinks?.value ? '<small>暂无关联任务</small>' : '';
  }
  private refreshMaterialRelations(row: CatalogWork): void {
    const list = this.root.querySelector<HTMLElement>('[data-work-materials]');
    if (!list || !row.documents.value) return;
    const relations = this.materialRelations(row);
    const warning = list.querySelector<HTMLElement>('[data-relations-warning]');
    if (warning) warning.hidden = !relations.incomplete;
    const documents = new Map(row.documents.value.map(doc => [doc.id,doc]));
    for (const article of list.querySelectorAll<HTMLElement>('[data-material-id]')) {
      const group = article.querySelector<HTMLElement>('[data-material-relations]');
      const doc = documents.get(group?.dataset.materialRelations??'');
      if (!group || !doc) continue;
      const markup = this.materialTasksMarkup(row,doc,relations);
      if (group.innerHTML === markup) continue;
      const active = list.ownerDocument.activeElement as HTMLElement | null;
      const focused = active && group.contains(active) ? active.dataset : undefined;
      group.innerHTML = markup;
      if (focused) {
        const button = [...group.querySelectorAll<HTMLButtonElement>('button')].find(el=>el.dataset.taskId===focused.taskId && el.dataset.relation===focused.relation);
        (button || article).focus({preventScroll:true});
      }
    }
  }
  private details(id: string, section: WorkPageSection = this.defaultSection): string {
    const row = this.snapshot?.works.find(item => item.id === id);
    if (!row) return this.loading || this.snapshot?.error ? '' : '<p>工作区尚未载入，请刷新核对。</p>';
    const work = row.record.value, workId = `data-work-id="${esc(id)}"`;
    if (!work) return `<h2>工作区</h2>${errorMarkup(row.record.error)}`;
    if (work.id !== row.id || !Object.hasOwn(statuses,work.status)) return `<h2>工作区</h2>${errorMarkup('工作区身份或状态暂不可核对，请刷新后再试。')}`;
    const model=this.options.actions.readingModel?button('reading-model','阅读模型',workId+' aria-haspopup="dialog"'):'';
    if (section === 'settings') {
      return `<section data-workspace-settings><div class="sac-section-heading"><h2>工作区设置</h2>${model}${button('return-workspace','返回工作区',workId)}</div>
        <p>${esc(work.title)}</p><section aria-label="工作目标"><h3>工作目标</h3><p>${esc(work.goal || '尚未填写目标')}</p>
        ${this.options.actions.addGoal ? button('add-goal',work.goal ? '查看／核对目标' : '添加目标（可选）',workId) : ''}</section>${this.lifecycle(work)}</section>`;
    }
    const tabs = Object.entries(this.sections).map(([key,label]) =>
      button('section',label,`data-section="${key}" ${section === key ? 'aria-current="page"' : ''}`)).join('');
    const header = `<div class="sac-workspace-title"><div><h2>${esc(work.title)}</h2>${work.goal ? `<p>${esc(work.goal)}</p>` : ''}</div>
      <div class="sac-page-actions">${this.quickStatus(row) || statusTag(work)}${model}${button('work-settings','工作区设置',workId)}</div></div>
      ${this.focusPanel && isValidDocumentRootId(id) ? focusDetail(id) : ''}
      <nav class="sac-page-actions sac-page-tabs" aria-label="工作内容分类">${tabs}</nav>`;
    let content: string;
    if (section === 'documents') {
      const link = this.context && this.context.documentId !== row.id ? button('link','关联当前文档作为资料',workId) : '';
      const pdf=this.options.actions.addPdfMaterial?button('add-pdf','添加 PDF',workId)+button('retry-pdf','重试添加 PDF',workId+' hidden'):'';
      const epub=this.options.actions.addEpubMaterial?button('add-epub','添加 EPUB',workId+' title="保留电子书原件，按章节导入思源正文，无需 OCR"')+button('retry-epub','继续导入 EPUB',workId+' hidden')+
        '<details><summary>旧 EPUB 目录有误？</summary><p>选择原 EPUB，按正式目录重新导入一个副本。旧正文、笔记和导图保留在旧资料下；副本默认新建笔记，不自动迁移或覆盖。</p>'+button('reimport-epub','创建目录修订副本',workId)+'</details>':'';
      content = `<div class="sac-page-actions sac-material-tools">${pdf}${epub}${this.readerButton(row)}${link}</div>${this.materials(row)}`;
    } else if (section === 'sessions') {
      const choices = sessionChoices(id,row.chats.value || [],row.rooms.value || []);
      const reading = this.options.actions.openReader
        ? `<section class="sac-reading-conversation" aria-label="阅读问答"><div><h3>阅读问答</h3><p>在 Reader 中就选定的资料提问。在这个工作区换读资料时，可以继续同一段阅读问答。</p></div>${button('reading-materials','选择资料去阅读',workId)}</section>` : '';
      const botRooms=this.options.botRooms
        ? `<section class="sac-session-group" data-session-kind="hermes-bots" aria-label="Hermes Bot 群聊"><div class="sac-section-heading"><h3>Hermes Bot 群聊</h3><div class="sac-page-actions">${button('bot-rooms','进入 Hermes 群聊',workId)}</div></div><p>与 Hermes Desktop 的 Bot 在群内讨论。</p></section>` : '';
      content = this.sessionGroup(work,'hermes',choices,row.chats.error) + reading + this.sessionGroup(work,'ekko',choices,row.rooms.error) + botRooms;
    } else {
      const actions = `${this.options.actions.linkTask ? button('link-task','关联已有任务',workId) : ''}${this.options.actions.createTask ? button('create-task','新建任务') : ''}`;
      const browse = row.tasks.value?.length === 0 ? button('section','选择资料','data-section="documents"') : '';
      content = `<section class="sac-workspace-tasks"><div class="sac-section-heading"><div><h3>工作区任务</h3><small data-task-progress="${esc(id)}">${this.progressLabel(row)}</small></div><div class="sac-page-actions">${actions}</div></div>
        <div data-linked-tasks tabindex="-1" role="region" aria-label="工作区待办">${this.linkedTasks(row)}</div>${browse}</section>`;
    }
    return `<main data-workspace-screen="${esc(id)}" aria-label="${esc(work.title)} 工作区">${header}${content}${this.moreWorkActions(row)}</main>`;
  }
  private homeWorks(): CatalogWork[] {
    const data = this.snapshot;
    if (!data) return [];
    return [...new Map([...data.continueWorks, ...data.works].map(row => [row.id, row])).values()];
  }
  private homeFilters(works: CatalogWork[]): string {
    const countsAvailable = this.snapshot && !this.snapshot.error;
    const choices = Object.entries(homeStatusLabels).map(([value, label]) => {
      const count = value === 'all' ? works.length : works.filter(row => row.record.value?.status === value).length;
      const caption = countsAvailable ? `${label} <span>${count}</span>` : label;
      return button('home-filter', caption, `data-home-status="${value}" aria-pressed="${this.homeStatus === value}"`);
    });
    return `<div class="sac-home-statuses" role="group" aria-label="按工作区状态筛选">${choices.join('')}</div>`;
  }
  private homeWorkResults(works: CatalogWork[]): string {
    if (!works.length) {
      if (this.snapshot?.error) return '<p class="sac-page-empty">工作区列表暂不可读取。</p>';
      if (!this.snapshot || this.loading) return '<p class="sac-page-empty">正在读取工作区列表…</p>';
      return `<div class="sac-first-use" data-first-use><p>还没有工作区。可新建工作区，也可选一篇已有文档作为工作区主文档。</p>${button('create-existing','使用已有文档')}</div>`;
    }
    const matches = this.homeStatus === 'all' ? works : works.filter(row => row.record.value?.status === this.homeStatus);
    const unreadable = works.filter(row => !row.record.value).length;
    const warning = unreadable ? `<p class="sac-page-error" role="status">${unreadable} 个工作区的状态暂不可读取。${button('refresh', '重试读取')}</p>` : '';
    if (!matches.length) return warning || `<p class="sac-page-empty" role="status">暂无「${homeStatusLabels[this.homeStatus]}」工作区。</p>`;
    const cards = matches.slice(0, homeCardLimit).map(row => this.card(row)).join('');
    const limit = matches.length > homeCardLimit ? `<small>显示前 ${homeCardLimit} 个，共 ${matches.length} 个工作区。</small>` : '';
    return `${warning}<div class="sac-page-grid sac-home-cards">${cards}</div>${limit}`;
  }
  private home(): string {
    const works = this.homeWorks();
    const context = this.context && isValidDocumentRootId(this.context.documentId) ? this.context : null;
    const document = context ? `<section class="sac-home-document" aria-label="当前文档"><div><span class="sac-home-eyebrow">当前文档</span><h3>${esc(context.title || '未命名文档')}</h3></div><div class="sac-page-actions">
      ${this.options.actions.startDocument ? button('start-document','打开当前文档协作') : ''}${works.length ? button('link-list','关联到工作区') : ''}</div></section>` : '';
    return `<div class="sac-home-layout"><main class="sac-home-main" aria-label="工作列表">
      <div class="sac-section-heading"><h2>我的工作区</h2><div class="sac-page-actions">${button('create','新建工作区')}${button('list','全部工作区')}</div></div>
      ${this.focusPanel ? focusSummary : ''}${this.homeFilters(works)}<div data-home-work-results>${this.homeWorkResults(works)}</div>${document}</main>
      ${this.tasksEnabled ? this.homeTasks() : ''}</div>`;
  }
  private homeTasks(): string {
    const search = this.options.taskReader ? `<label>搜索任务<input data-page-task-search placeholder="搜索任务标题或备注" maxlength="100" value="${esc(this.taskQuery)}"></label>` : '';
    return `<aside class="sac-home-aside"><section class="sac-task-panel" aria-label="待办任务"><div class="sac-section-heading"><h3>全部未完成待办</h3>
      ${this.options.actions.createTask ? button('create-task','新建任务') : ''}</div><p class="sac-task-source">来自任务笔记管理</p>${search}
      <div data-page-task-results tabindex="-1" role="region" aria-label="未完成任务结果">${this.taskMarkup()}</div></section></aside>`;
  }
  private hasRequestedRow(route: WorkPageRoute): boolean {
    return route.kind === 'detail' && ((route.section === 'tasks' && !!route.taskId) || (route.section === 'documents' && !!route.documentId));
  }
  private revealRequestedRow(restore = false): void {
    if ((!this.requestedRowFocus && !restore) || !this.snapshot || (this.loading && !restore) || !isWorkPageVisible(this.root)) return;
    const list = this.root.querySelector<HTMLElement>('[data-linked-tasks], [data-work-materials]');
    if (!list) return;
    const preventScroll = restore && !this.requestedRowFocus;
    this.requestedRowFocus = false;
    const selected = list.querySelector<HTMLElement>('article[aria-current="true"]');
    (selected || list).focus({preventScroll});
  }
  private renderAroundFocusedTimer(screen: string): boolean {
    if (!this.focusPanel || this.route.kind !== 'detail') return false;
    const active = this.root.ownerDocument.activeElement;
    const timer = active?.closest<HTMLElement>('section.sac-work-focus[data-focus-work]');
    if (!timer || timer.dataset.focusWork !== this.route.workId || !this.root.contains(timer)) return false;
    const mainSelector = '.sac-work-page > .sac-page-inner > main[data-workspace-screen]';
    const main = this.root.querySelector<HTMLElement>(':scope > ' + mainSelector);
    if (!main || timer.parentElement !== main || main.dataset.workspaceScreen !== this.route.workId) return false;
    const template = this.root.ownerDocument.createElement('template');
    template.innerHTML = screen;
    const nextMain = template.content.querySelector<HTMLElement>(mainSelector);
    const nextTimer = nextMain?.querySelector<HTMLElement>(':scope > section.sac-work-focus[data-focus-work]');
    if (!nextMain || nextTimer?.dataset.focusWork !== this.route.workId) return false;

    // Chromium discards the selection inside a number input when its node is detached.
    // Refresh the contents around the live timer, including the page header/loading state.
    const replaceSiblings = (current: Element, next: Element) => {
      const incoming = Array.from(next.parentElement!.childNodes);
      const position = incoming.indexOf(next);
      for (const child of Array.from(current.parentElement!.childNodes)) if (child !== current) child.remove();
      current.before(...incoming.slice(0, position));
      current.after(...incoming.slice(position + 1));
    };
    main.setAttribute('aria-label', nextMain.getAttribute('aria-label')!);
    replaceSiblings(timer, nextTimer);
    replaceSiblings(main, nextMain);
    return true;
  }
  private render(): void {
    if(this.disposed)return;
    this.parkedRows=undefined;this.scrollTop=0;
    if(this.botPanel&&!this.botPanel.current())this.closeBotRooms();
    this.closeMaterialMap?.();this.closeMaterialMap=undefined;
    const selected = this.root.querySelector('article[aria-current="true"]');
    const rowFocused = Boolean(selected && this.root.ownerDocument.activeElement === selected);
    const focusedFilter = this.root.querySelector<HTMLElement>('[data-home-status]:focus')?.dataset.homeStatus;
    const data=this.snapshot;
    const modelWork=this.displayedFocusWork();
    if(modelWork){if(this.root.dataset.modelChatWork!==modelWork)this.root.dataset.modelChatWork=modelWork;}else if(this.root.dataset.modelChatWork)delete this.root.dataset.modelChatWork;
    const taskWork = this.route.kind === 'detail' && this.route.section === 'tasks' ? this.route.workId : undefined;
    if (taskWork && data?.works.some(row => row.id === taskWork && row.record.value?.id === taskWork)) {
      if (this.root.dataset.workTasksId !== taskWork) this.root.dataset.workTasksId = taskWork;
    } else if (this.root.dataset.workTasksId) delete this.root.dataset.workTasksId;
    let body: string;
    if (this.route.kind === 'detail') body = this.details(this.route.workId,this.route.section);
    else if (this.route.kind === 'list') {
      const linking = this.route.mode === 'link' && this.context;
      const title = linking ? '选择要关联的工作区' : '全部工作区';
      body = `<div class="sac-section-heading"><h2>${title}</h2>${linking ? '' : button('create','新建工作区')}</div>
        ${linking ? `<p>待关联文档 · ${esc(linking.title || linking.documentId)}</p>` : ''}${this.filters()}`;
    } else body = this.home();
    const back = this.route.kind === 'home' ? '' : button('back','返回');
    const home = this.route.kind === 'home' ? '<span aria-current="page">首页</span>' : button('home','首页');
    const section = this.route.kind === 'detail' ? '工作区' : this.route.kind === 'list' ? '工作区列表' : '';
    const screen = `<div class="sac-work-page"><div class="sac-page-inner">
      <header class="sac-page-row sac-page-header"><nav class="sac-breadcrumb" aria-label="工作台导航"><strong>Hermes Workbench</strong>${home}${section ? `<span>›</span><span>${section}</span>` : ''}</nav>
      <div class="sac-page-actions">${back}${this.options.actions.shortcuts ? button('shortcuts','快捷操作','aria-haspopup="dialog"') : ''}${this.options.actions.todos ? button('todos',this.route.kind==='detail'?'工作区待办':'收集箱','aria-haspopup="dialog"') : ''}${button('refresh','刷新')}${this.options.actions.settings ? button('settings','全局设置') : ''}</div></header>
      ${this.loading ? '<p role="status">正在读取工作区…</p>' : ''}${data?.error ? errorMarkup(data.error) : ''}${this.notice ? `<p role="status" aria-live="polite" class="sac-page-notice" data-page-notice>${esc(this.notice)}</p>` : ''}${body}</div></div>`;
    if (!this.renderAroundFocusedTimer(screen)) {
      const previous=this.root.firstElementChild;
      if((this.botPanel||this.pdfPicker||this.epubPicker)&&previous?.classList.contains('sac-work-page'))previous.outerHTML=screen;
      else this.root.innerHTML=screen;
    }
    this.focusPanel?.paint();
    this.syncPdfControls();
    this.syncEpubControls();
    this.scheduleReadingLabels();
    this.revealRequestedRow(rowFocused);
    if (this.route.kind === 'home' && focusedFilter && Object.hasOwn(homeStatusLabels, focusedFilter) && isWorkPageVisible(this.root)) {
      this.root.querySelector<HTMLButtonElement>(`[data-home-status="${focusedFilter}"]`)?.focus({preventScroll:true});
      this.returnFocus = undefined;
    }
    const focus = this.returnFocus;
    if (focus && this.route === focus.route && !this.loading && isWorkPageVisible(this.root)) {
      const buttons = this.root.querySelectorAll<HTMLButtonElement>(`[data-page-action="${focus.action}"]`);
      const target = [...buttons].find(el => el.dataset.workId === focus.workId && (!('taskId' in focus) ||
        (el.dataset.taskId === focus.taskId && el.dataset.documentId === focus.documentId && el.dataset.relation === focus.role)));
      this.returnFocus = undefined;
      if (target) target.focus({preventScroll:focus.action==='detail'||focus.action==='work-settings'});
      else if (focus.action === 'detail' && this.route.kind === 'home') {
        this.root.querySelector<HTMLButtonElement>('[data-home-status][aria-pressed="true"]')?.focus({preventScroll:true});
      }
      else if ('taskId' in focus) {
        const origin=focus.action==='task-material'
          ? [...this.root.querySelectorAll<HTMLElement>('[data-linked-task-id]')].find(el=>el.dataset.linkedTaskId===focus.taskId)
          : [...this.root.querySelectorAll<HTMLElement>('[data-material-relations]')].find(el=>el.dataset.materialRelations===focus.documentId)
            ?.closest<HTMLElement>('[data-material-id]');
        (origin || this.root.querySelector<HTMLElement>('[data-linked-tasks], [data-work-materials]'))?.focus();
      }
    }
  }
}

export const WORK_PAGE_CSS = `
.sac-work-page{height:100%;overflow:auto;background:var(--b3-theme-background);color:var(--b3-theme-on-background);font-family:var(--b3-font-family,inherit);font-size:14px;line-height:1.5;container-type:inline-size}
.sac-work-page *{box-sizing:border-box}
.sac-page-inner{max-width:1240px;margin:auto;padding:16px 24px 32px;overflow-wrap:anywhere}
.sac-page-row{display:flex;justify-content:space-between;align-items:center;gap:12px;min-width:0}
.sac-page-header{padding-bottom:12px;border-bottom:1px solid var(--b3-border-color);flex-wrap:wrap}
.sac-page-inner h2{font-size:22px;line-height:1.4;margin:16px 0 8px}
.sac-page-inner h3{font-size:16px;line-height:1.5;margin:0 0 8px}
.sac-page-inner p{line-height:1.6}
.sac-page-inner small{display:block;color:var(--b3-theme-on-surface);margin:8px 0;font-size:12px}
.sac-page-inner button,.sac-page-inner input,.sac-page-inner select{font:inherit;border:1px solid var(--b3-border-color);border-radius:6px;padding:6px 10px;background:var(--b3-theme-background);color:inherit;min-width:0;max-width:100%}
.sac-page-inner input{width:100%;margin-top:8px}
.sac-page-inner button{cursor:pointer;line-height:1.5;overflow-wrap:anywhere}
.sac-page-inner button:hover{background:var(--b3-list-hover,var(--b3-theme-surface));border-color:var(--b3-theme-primary)}
.sac-page-inner button:focus-visible,.sac-page-inner input:focus-visible,.sac-page-inner select:focus-visible,.sac-page-inner summary:focus-visible,.sac-session-group:focus{outline:2px solid var(--b3-theme-primary);outline-offset:2px}
.sac-page-inner button[data-page-action=create]{background:var(--b3-theme-primary);border-color:var(--b3-theme-primary);color:var(--b3-theme-on-primary)}
.sac-page-actions{display:flex;gap:8px;flex-wrap:wrap}
.sac-page-header button,.sac-section-heading>button{border-color:transparent;background:transparent;color:var(--b3-theme-on-surface);font-size:12px}
.sac-page-header button:hover,.sac-section-heading>button:hover{background:var(--b3-list-hover,var(--b3-theme-surface));color:var(--b3-theme-on-background)}
.sac-page-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(260px,100%),1fr));gap:12px}
.sac-page-inner article{padding:12px;border:1px solid var(--b3-border-color);border-radius:8px;background:var(--b3-theme-surface);overflow-wrap:anywhere;margin-bottom:12px;min-width:0}
.sac-page-grid article{margin:0}
.sac-page-inner [data-work-card]{display:flex;flex-direction:column;gap:6px;padding:0}
.sac-page-inner [data-work-card].sac-editable-work{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:4px;padding-inline-end:8px}
.sac-page-inner select[data-quick-work-status]{min-height:32px;padding:4px 6px;font-size:13px;cursor:pointer}
.sac-page-inner select[data-quick-work-status]:disabled{cursor:progress;opacity:.65}
.sac-page-inner .sac-card-entry,.sac-card-summary{display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start;align-items:center;gap:8px 12px;width:100%;min-height:104px;text-align:left;padding:16px 18px}
.sac-page-inner button.sac-card-entry{flex:1;color:inherit;background:transparent;border:0;border-radius:inherit}
.sac-page-inner button.sac-card-entry:hover{background:var(--b3-list-hover,var(--b3-theme-surface))}
.sac-card-title,.sac-card-goal{grid-column:1/-1}
.sac-card-title{font-size:17px;font-weight:600;line-height:1.4;color:var(--b3-theme-on-background)}
.sac-card-goal,.sac-card-meta{color:var(--b3-theme-on-surface)}
.sac-card-goal{font-size:13px}
.sac-card-meta{display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:12px}
.sac-card-enter{justify-self:end;font-size:13px;font-weight:550;color:var(--b3-theme-primary)}
.sac-page-inner [data-work-card]>[data-page-action=link],.sac-page-inner [data-work-card]>.sac-page-error,.sac-page-inner [data-work-card]>small{align-self:start;margin:0 18px 14px}
.sac-breadcrumb,.sac-workspace-title{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.sac-breadcrumb{color:var(--b3-theme-on-surface);font-size:13px}
.sac-breadcrumb strong{color:var(--b3-theme-on-background);font-size:15px;margin-right:10px}
.sac-workspace-title{justify-content:space-between;align-items:flex-start;margin:24px 0 10px}
.sac-workspace-title h2,.sac-home-main>.sac-section-heading h2{margin:0}
.sac-workspace-title p{margin:4px 0;color:var(--b3-theme-on-surface)}
.sac-workspace-title button{font-size:12px}
.sac-workspace-title .sac-page-actions{align-items:center}
.sac-material-tools{align-items:center;margin:12px 0 20px}
.sac-page-inner .sac-material-tools [data-page-action=add-pdf]{background:var(--b3-theme-primary);border-color:var(--b3-theme-primary);color:var(--b3-theme-on-primary)}
.sac-material-tools [data-page-action=add-pdf]:disabled{opacity:.6;cursor:progress}
.sac-material-tools button[data-page-action=open-reader]{display:inline-flex;align-items:center;gap:8px}
.sac-page-inner .sac-material-tools small{margin:0}
.sac-workspace-tasks>[data-linked-tasks]{margin-bottom:12px}
.sac-workspace-tasks .sac-section-heading small{margin:2px 0 0}
.sac-workspace-tasks article{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:14px 4px;margin:0;border:0;border-bottom:1px solid var(--b3-border-color);border-radius:0;background:transparent}
.sac-task-heading,.sac-task-document{display:flex;align-items:center;flex-wrap:wrap;gap:7px 12px;min-width:0}
.sac-task-heading strong{font-size:16px}
.sac-page-inner .sac-task-heading small,.sac-page-inner .sac-task-document>small{margin:0}
.sac-workspace-tasks [data-page-action=edit-task]{margin-inline-start:auto;padding:3px 4px;border:0;background:none;color:var(--b3-theme-on-surface);font-size:12px}
.sac-task-document-actions{display:flex;flex-wrap:wrap;gap:6px;min-inline-size:0;max-width:100%;padding:0;margin:0;border:0}
.sac-task-document-actions:disabled button{opacity:.55;cursor:progress}
.sac-task-document-actions button{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;max-width:100%;min-height:38px;padding:5px 10px;border-radius:6px;text-align:left}
.sac-task-document-actions strong{color:inherit;font-size:13px;font-weight:500;line-height:1.4}
.sac-page-inner .sac-task-document-actions small{margin:0;font-size:12px}
.sac-work-more{font-size:12px;margin-top:20px}
.sac-work-more summary{cursor:pointer;color:var(--b3-theme-on-surface)}
.sac-work-more[open] summary{margin-bottom:6px}
.sac-material-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.sac-material-category{margin:18px 0 24px}
.sac-material-category:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:3px}
.sac-material-category h4{font-size:13px;margin:8px 0;color:var(--b3-theme-on-surface)}
.sac-material-class{position:relative}
.sac-material-class summary{cursor:pointer;color:var(--b3-theme-primary)}
.sac-material-class label{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0}
.sac-material-map{width:min(860px,94vw);max-height:90vh;overflow:auto;padding:18px;border:1px solid var(--b3-border-color);border-radius:10px;color:var(--b3-theme-on-background);background:var(--b3-theme-background)}
.sac-material-map::backdrop{background:rgba(0,0,0,.32)}
.sac-material-map header{display:flex;align-items:start;justify-content:space-between;gap:12px;margin-bottom:12px}
.sac-material-map [data-material-map-canvas]{height:clamp(220px,55vh,580px);width:100%;margin:10px 0;border:1px solid var(--b3-border-color);overflow:hidden}
.sac-material-map summary{cursor:pointer}
.sac-material-row>div:first-child{min-width:0;flex:1 1 220px}
.sac-page-inner .sac-material-row small{margin:2px 0 0}
.sac-relation-links{display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 9px;min-width:0}
.sac-page-inner .sac-relation-links small{margin:0;color:var(--b3-theme-on-surface)}
.sac-page-inner button.sac-relation-link{padding:2px 3px;border:0;background:transparent;color:var(--b3-theme-primary);font:inherit;font-size:13px;text-align:left;overflow-wrap:anywhere;max-width:100%;text-decoration:underline;text-underline-offset:3px}
.sac-page-inner button.sac-relation-link:hover{background:var(--b3-list-hover,var(--b3-theme-surface))}
.sac-page-inner [data-linked-task-id][aria-current=true],.sac-page-inner [data-material-id][aria-current=true]{border-color:var(--b3-theme-primary);box-shadow:inset 3px 0 var(--b3-theme-primary)}
.sac-page-inner [data-material-id]:focus-visible,.sac-page-inner [data-work-materials]:focus-visible,.sac-page-inner [data-linked-task-id]:focus-visible,.sac-page-inner [data-linked-tasks]:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:1px}
.sac-reading-conversation{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;margin:16px 0;padding:14px 0;border-block:1px solid var(--b3-border-color)}
.sac-reading-conversation h3,.sac-reading-conversation p{margin:0}
.sac-reading-conversation p{margin-top:4px;color:var(--b3-theme-on-surface)}
.sac-page-grid .sac-page-row{align-items:flex-start}
.sac-page-inner .sac-work-kind{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-page-tag{font-size:12px;white-space:nowrap;padding:1px 6px;border-radius:4px;color:var(--b3-theme-primary);background:var(--b3-theme-background)}
.sac-page-tag[data-status=paused],.sac-page-tag[data-status=completed],.sac-page-tag[data-status=closed]{color:var(--b3-theme-on-surface)}
.sac-work-goal{margin:0;color:var(--b3-theme-on-surface)}
.sac-page-filters{display:flex;gap:8px;margin:16px 0}
.sac-page-filters input{margin:0;flex:1}
.sac-page-error{color:var(--b3-theme-error);padding:4px 0;font-size:12px;overflow-wrap:anywhere;margin:0}
.sac-page-error button{padding:3px 6px;font-size:12px}
.sac-page-notice{padding:8px 12px;border-radius:8px;background:var(--b3-theme-surface)}
.sac-page-empty{padding:16px;text-align:center;color:var(--b3-theme-on-surface)}
.sac-home-eyebrow{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-home-layout{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(245px,.86fr);gap:30px;align-items:start;margin-top:22px}
.sac-home-main,.sac-home-aside{min-width:0}
.sac-home-main:only-child{grid-column:1/-1}
.sac-focus-summary,.sac-work-focus,.sac-focus-face,.sac-focus-controls{display:flex;align-items:center;flex-wrap:wrap}
.sac-work-page .sac-focus-summary{gap:4px 10px;margin:4px 0 14px;color:var(--b3-theme-on-surface);font-size:13px}
.sac-focus-summary strong,.sac-focus-face strong{color:var(--b3-theme-on-background);font-variant-numeric:tabular-nums}
.sac-work-page .sac-work-focus{gap:8px 16px;margin:12px 0;padding:10px 12px;border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-surface)}
.sac-focus-face{gap:6px 10px}
.sac-work-page .sac-focus-face h3{font-size:14px;margin:0}
.sac-focus-face [data-focus-clock]{font-size:21px;line-height:1.2;letter-spacing:.02em}
.sac-focus-controls{gap:6px}
.sac-work-focus [data-focus-phase],.sac-focus-cumulative,.sac-work-page [data-focus-feedback]{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-focus-cumulative{margin-inline-start:auto;font-variant-numeric:tabular-nums}
.sac-work-page [data-focus-action],.sac-work-page [data-focus-retry]{padding:3px 8px;font-size:13px}
.sac-work-page [data-focus-action]:first-child{color:var(--b3-theme-primary);border-color:var(--b3-theme-primary)}
.sac-work-page [data-focus-action][aria-disabled=true]{opacity:.65;cursor:progress}
.sac-work-page [data-focus-feedback]:empty,.sac-work-page [data-focus-controls]:empty{display:none}
.sac-home-main>.sac-section-heading h2{font-size:25px;letter-spacing:-.025em}
.sac-home-layout .sac-section-heading button{min-height:32px}
.sac-home-layout .sac-section-heading [data-page-action=create],.sac-home-layout .sac-section-heading [data-page-action=list]{border:0;background:transparent}
.sac-home-layout .sac-section-heading [data-page-action=create]{color:var(--b3-theme-primary);font-weight:500}
.sac-home-layout .sac-section-heading [data-page-action=list]{color:var(--b3-theme-on-surface)}
.sac-home-statuses{display:flex;flex-wrap:wrap;gap:4px 6px;margin-bottom:10px}
.sac-home-statuses button{display:inline-flex;align-items:center;gap:5px;min-height:32px;padding:4px 8px;border-color:transparent;color:var(--b3-theme-on-surface);background:transparent;font-size:13px}
.sac-home-statuses button[aria-pressed=true]{background:var(--b3-theme-surface);border-color:var(--b3-theme-primary);color:var(--b3-theme-primary);font-weight:600}
.sac-home-statuses button span{font-size:12px;font-variant-numeric:tabular-nums}
.sac-home-cards.sac-page-grid{display:block}
.sac-home-cards [data-work-card]{border:0;border-bottom:1px solid var(--b3-border-color);border-radius:0;background:transparent}
.sac-home-cards .sac-card-entry{grid-template-columns:minmax(0,1.1fr) minmax(0,.9fr) auto;grid-template-areas:"name meta arrow" "goal meta arrow";align-content:center;min-height:72px;gap:4px 12px;padding:14px 8px}
.sac-home-cards .sac-card-title{grid-area:name}
.sac-home-cards .sac-card-goal{grid-area:goal}
.sac-home-cards .sac-card-meta{grid-area:meta}
.sac-home-cards .sac-card-enter{grid-area:arrow;font-size:19px;color:var(--b3-theme-on-surface)}
.sac-home-entries{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px 12px;padding:0 8px 10px}
.sac-home-entries:not(:has(button:not([hidden]))){display:none}
.sac-home-entries button{background:transparent;border-color:transparent;padding:3px 4px;font-size:13px;text-align:left;color:var(--b3-theme-primary)}
.sac-section-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px;flex-wrap:wrap}
.sac-section-heading h3{margin:0}
.sac-section-heading>button{padding:4px}
.sac-home-document{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:24px;padding:14px 0;border-top:1px solid var(--b3-border-color)}
.sac-home-document>div{min-width:0}
.sac-home-document h3{margin:4px 0;font-size:16px}
.sac-home-document p{margin:4px 0 0;color:var(--b3-theme-on-surface)}
.sac-home-document>button{flex-shrink:0}
.sac-task-panel{padding-inline-start:20px;border-inline-start:1px solid var(--b3-border-color)}
.sac-task-panel>h3{margin:8px 0 4px}
.sac-task-source{font-size:12px;color:var(--b3-theme-on-surface);line-height:1.6;margin:0 0 12px}
.sac-task-panel label{display:block;font-size:12px;color:var(--b3-theme-on-surface)}
.sac-task-panel [data-page-task-results]{margin-top:12px;max-height:min(50vh,430px);overflow:auto;padding:0 4px 4px}
.sac-task-panel article{border:0;border-radius:0;border-bottom:1px solid var(--b3-border-color);background:transparent;padding:8px 0;margin:0;display:grid;gap:4px}
.sac-task-title{display:flex;align-items:baseline;gap:8px;min-width:0}
.sac-task-title>span{color:var(--b3-theme-on-surface);font-size:14px;flex-shrink:0}
.sac-task-panel article strong{font-weight:500;line-height:1.5;min-width:0}
.sac-task-panel article small{margin:0;padding-left:22px}
.sac-task-panel article button{justify-self:start;font-size:12px;padding:4px 6px;margin-left:22px;background:transparent;border-color:transparent;color:var(--b3-theme-primary)}
.sac-task-panel .sac-task-document{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.sac-task-panel .sac-task-document-actions{margin-inline-start:18px}
.sac-task-panel .sac-task-document-actions button{min-height:28px;margin:0;padding:3px 4px;border:0;color:var(--b3-theme-primary)}
.sac-task-panel .sac-task-document-actions button:hover{background:var(--b3-list-hover)}
.sac-task-panel .sac-task-document-actions small{display:none}
.sac-task-panel [data-page-task-results]>p,.sac-task-unavailable p{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-first-use{padding:16px;border:1px solid var(--b3-border-color);border-radius:8px;background:var(--b3-theme-surface)}
.sac-first-use p{margin:0 0 10px;color:var(--b3-theme-on-surface)}
.sac-work-lifecycle{padding:12px;margin-top:16px;border-radius:8px;background:var(--b3-theme-surface)}
.sac-work-lifecycle>div{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.sac-work-lifecycle span{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-work-lifecycle details{margin-top:8px}
.sac-work-lifecycle summary{font-size:12px;cursor:pointer}
.sac-work-lifecycle p{font-size:12px}
.sac-page-tabs{border-bottom:1px solid var(--b3-border-color);margin:20px 0 16px;padding-bottom:8px}
.sac-page-tabs button{background:transparent;border-color:transparent}
.sac-page-tabs [aria-current=page]{border-bottom-color:var(--b3-theme-primary);color:var(--b3-theme-primary);font-weight:600}
.sac-session-group{margin:20px 0;padding:12px 0;border-top:1px solid var(--b3-border-color)}
.sac-session-group .sac-section-heading{margin:0}
.sac-session-group h3 span{font-size:12px;font-weight:400;margin-left:6px;color:var(--b3-theme-on-surface)}
.sac-session-group>p{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-session-group .sac-session-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;border-radius:0;border-top:1px solid var(--b3-border-color);padding:12px 0 0;margin:12px 0 0;background:transparent}
.sac-session-row>div{min-width:0}
.sac-session-row>button{flex-shrink:0}
.sac-session-metadata{font-size:12px;color:var(--b3-theme-on-surface);margin-top:8px}
.sac-session-metadata summary{cursor:pointer}
.sac-work-page [hidden]{display:none}
@container(max-width:900px){
 .sac-home-layout{grid-template-columns:minmax(0,1fr) 240px;gap:16px}
 .sac-page-inner{padding:16px 20px 24px}
 .sac-home-document{align-items:flex-start;flex-direction:column}
}
@container(max-width:660px){
 .sac-page-inner{padding:12px 16px 24px}
 .sac-home-layout{grid-template-columns:minmax(0,1fr);gap:20px}
 .sac-home-cards{grid-template-columns:minmax(0,1fr)}
 .sac-task-panel{padding:12px 0 0;border-left:0;border-top:1px solid var(--b3-border-color)}
 .sac-page-filters{flex-wrap:wrap}
 .sac-page-filters input{min-width:100%}
}
@container(max-width:400px){
 .sac-page-inner{padding:12px 12px 24px}
 .sac-home-cards .sac-card-entry{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"name arrow" "goal arrow" "meta arrow";padding:12px 4px}
 .sac-session-group .sac-session-row{flex-wrap:wrap}
 .sac-page-header button{padding:4px 6px}
}
`;
