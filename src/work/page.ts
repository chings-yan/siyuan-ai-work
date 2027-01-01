import {reviewScope} from '../todos/completion-review.ts';
import {reopenSelection} from '../todos/completion-plan.ts';
import {reviewSchedule} from './schedule-review.ts';
import {taskLabels} from '../todos/labels.ts';
import {moveTimelineTask} from './timeline-schedule.ts';
import {DailyPage,type DiaryPort,type DiaryRequest} from './daily-page.ts';
import type {CardWindow} from './project-tasks-data.ts';
import {ProjectTasks,projectProgress,type ProjectTaskDraft,type ProjectTaskService} from './project-tasks.ts';
import {ProjectGraph,type GraphService} from './project-graph.ts';
import {ProjectTimeline,timelineState} from './project-timeline.ts';
import {checkDay,type PlanView} from './calendar-schedule.ts';
import {todayKey} from '../todos/date.ts';
import {projectStyle,type ProjectColors} from './project-color.ts';
import {projectSummaries,projectDetail} from './project-overview.ts';
import {chooseProjectColor} from './project-color-dialog.ts';
import {workbenchName, workbenchSubtitle} from '../plugin-identity.ts';
import { createProjectLabel, globalSettingsLabel, projectLabel, hermesGroupLabel, manageHermesGroupsLabel, workListLabel, workPlanLabel, workPlanRoute } from './destinations.ts';
import {periodLabel,type WorkPeriod} from './work-period.ts';
import {categoryFilter,categoryOptions} from '../category.ts';
import {categoryTint,defaultCategories} from './task-tint.ts';
import {openTaskColors} from './task-color-dialog.ts';
import {editWorkTags} from './work-tags-dialog.ts';
import {editPeriod} from './work-period-fields.ts';
import {showBookDialog} from './book-intake.ts';
import type {ShelfPort,ShelfState} from './shelf.ts';
import {shelfPageSize} from './shelf.ts';
import {ShelfView,type ShelfCursor} from './shelf-view.ts';
import {WorkScenes,isArea,isPanel,navigation,type WorkArea,type ScenePorts} from './work-scenes.ts';
import type {NativeTodo,WorkGroupScope} from '../todos/types.ts';
import {byGroup,groupOf,groupsOf,groupScope,sortedGroups,type GroupChoices} from './work-group.ts';
import {positionMenu} from './choice-input.ts';
import {openTaskProjectFilter} from './task-project-filter.ts';
import {chooseWorkGroup} from './work-group-dialog.ts';
import {HomeCalendar,type HomeCalendarPort,type OpenCalendar} from './home-calendar.ts';
import {HomeTodos, type HomeTodoPort} from './home-todos.ts';
import {clearSearch,searchField} from './search-field.ts';
import { pageIcon, type PageIcon } from './page-icons.ts';
export { WORK_PAGE_CSS } from './page-styles.ts';
import { mountHermesBotRooms, type HermesBotRoomPort } from './hermes-bot-room-panel.ts';
import { sessionChoices, sessionLabel, sessionKey, type SessionChoice } from './sessions.ts';
import { workStatusLabels as statuses, workStatusDescriptions } from './status-ui.ts';
import { loadSupplementalTaskLinks, type CatalogDocument, type CatalogSnapshot, type CatalogWork, type WorkCatalog } from './catalog.ts';
import type { ChatLink, ResumeState } from './store.ts';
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
import {focusDetail, focusSummary, WorkFocusPanel, workspaceScreenSelector} from './focus-panel.ts';
import type {FocusPort} from './focus-timer.ts';

export type WorkPageContext = { documentId: string; title: string; focusBlockId: string | null };
type WorkPageSection = 'overview' | 'timeline' | 'graph' | 'documents' | 'tasks' | 'sessions' | 'settings';
type ReadingPosition = {
  scroll:number; sourceId?:string; workspaceId?:string; shelf?:ShelfCursor;
  query:string; group?:string; scopeWork?:string; status:WorkStatus|'all'; limit:number;
};
export type WorkPageRoute = ({ kind: 'home'; area?: 'works'|'shelf'|'inbox'; diary?:DiaryRequest } | { kind: 'list'; mode?: 'enter' | 'link' } | { kind: 'detail'; workId: string; section?: WorkPageSection; fromCalendar?:{day:string;view?:PlanView;category?:string;group?:string}; taskId?: string; documentId?: string }) & {fromReader?:ReadingPosition};
type LinkedTask = NonNullable<CatalogWork['tasks']['value']>[number];
type TaskOwner = { row: CatalogWork; link: LinkedTask };
type Relation = { task: TaskView; material: CatalogDocument; role: 'primary' | 'supplemental' };
type MaterialRelations = { byTask: Map<string, Relation[]>; byMaterial: Map<string, Relation[]>; incomplete: boolean };
type RelationAction = 'task-material' | 'material-task';
type RelationOrigin = { action: RelationAction; workId: string; taskId: string; documentId: string; role: Relation['role'] };
type PageFocus = { action:'link-list' } | { action: 'detail' | 'work-settings' | 'reading-materials'; workId: string } | RelationOrigin;
export type WorkPageActions = {
  calendar?:OpenCalendar;
  todayNote?():void;
  shortcuts?():void;
  openSidebar?():void;
  todos?(workId?:string):void;
  addTodo?(workId:string):void;
  setTags?(id:string,value:readonly string[],expected:readonly string[]|undefined,current:()=>boolean):Promise<void>;
  setPeriod?(id:string,value:WorkPeriod|undefined,expected:WorkPeriod|undefined,current:()=>boolean):Promise<void>;
  resumeReading?(workId:string,reading:RecentWorkReading,current:()=>boolean):Promise<void>;
  resumeDocument?(workId:string,documentId:string,current:()=>boolean):Promise<void>;
  startDocument?(context: WorkPageContext, isCurrent: () => boolean): Promise<void>;
  openReader?(workId: string, isCurrent: () => boolean): Promise<void>;
  openMaterial?(workId: string, documentId: string, isCurrent: () => boolean): Promise<void>;
  addPdfMaterial?(workId:string,file:File,isCurrent:()=>boolean):Promise<void>;
  addEpubMaterial?(workId:string,file:File,isCurrent:()=>boolean,navigationCopy?:boolean):Promise<void>;
  openPdfMaterial?(workId:string,sourceId:string,isCurrent:()=>boolean,selectedId?:string):Promise<void>;
  classifyMaterial?(workId:string,row:CatalogMaterial,category:DocumentCategory,current:()=>boolean):Promise<void>;
  resolveMaterial?(workId:string,row:CatalogMaterial,current:()=>boolean):Promise<ReaderMap|null>;
  openSharedNote?(documentId:string,current:()=>boolean):Promise<void>;
  openTaskDocument?(mode: 'collab' | 'read', workId: string, taskId: string, documentId: string, isCurrent: () => boolean, expectedCompleted?: boolean): Promise<void>;
  enter(workId: string): Promise<void>; resume(workId: string): Promise<void>;
  openDocument(workId: string, documentId: string, current?:()=>boolean): Promise<void>; task?(taskId: string): Promise<void>;
  create(context: WorkPageContext | null, mode?: 'blank' | 'current',groups?:GroupChoices): Promise<void>;
  setGroup?(workId:string,group:string,expected:string|undefined,current:()=>boolean):Promise<void>;
  editTask?(workId:string,taskId:string,current:()=>boolean):Promise<string>;
  settings?():void;createTask?(workId?:string,context?:WorkPageContext|null,current?:()=>boolean):Promise<void>;linkTask?(workId:string,current?:()=>boolean):Promise<boolean|void>; linkDocument(workId: string, context: WorkPageContext, current?:()=>boolean): Promise<boolean | void>;
  addGoal?(workId: string, currentGoal: string, title: string): Promise<void>;
  checkStatus?(workId:string,expectedStatus:WorkStatus,current:()=>boolean):Promise<void>;
  setStatus?(workId:string,status:WorkStatus,expectedStatus:WorkStatus,current:()=>boolean):Promise<boolean>;
  modelChat?(workId:string,current:()=>boolean):void;
  readingModel?(workId:string,source:HTMLElement):void;
  newChat?(workId: string): Promise<void>; associateChat?(workId: string, current?: () => boolean): Promise<void>;
  openChat?(workId: string, link: ChatLink): Promise<void>;
};
const esc = (value: string) => value.replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c]!);
const button = (action: string, label: string, attributes = '') => `<button type="button" data-page-action="${action}" ${attributes}>${label}</button>`;
const toolButton = (action:string, icon:PageIcon, label:string, attributes='') =>
  button(action, pageIcon(icon)+'<span>'+label+'</span>', `class="sac-tool-action" title="${label}" ${attributes}`);
const errorMarkup = (error: string) => `<p class="sac-page-error" role="alert">${esc(error)} ${button('refresh','重试读取')}</p>`;
const readingSections = { documents: '资料', sessions: '对话' } as const;
const workspaceSections = { tasks: '任务', ...readingSections } as const;
const homeStatusLabels = { all: '全部', ...statuses };
const workBatchSize = 20;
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
  private area:WorkArea='home';
  private readonly scenes?:WorkScenes;
  private readonly areaScroll={home:0,works:0,shelf:0};
  private shelf?:ShelfView;
  private closeBookDialog?:()=>void;
  private catalogDeferred=false;
  private shelfCursor?:ShelfCursor;
  private readerPosition?:{route:WorkPageRoute;position:ReadingPosition};
  private route: WorkPageRoute = {kind:'home'};
  private history: {route: WorkPageRoute; area:WorkArea; query: string; group?:string; scopeWork?:string; status: WorkStatus | 'all'; limit: number; scroll: number; origin?: PageFocus}[] = [];
  private query = '';
  private group?:string;
  private scopeWork?:string;
  private openScope?:string;
  private scopeLimit=workBatchSize;
  private taskGroup?:WorkGroupScope;
  private tasksUnassigned=false;
  private closeProjectFilter?:()=>void;
  private foldedGroups=new Set<string>();
  private status: WorkStatus | 'all' = 'all';
  private limit = workBatchSize;
  private inboxProjectLimit=workBatchSize;
  private inboxGroup?:string;
  private preferredStatus:WorkStatus|'all'='all';
  private chooseStatus(value:WorkStatus|'all'){
    this.status=this.preferredStatus=value;
    if(this.options.projectVisibility)this.options.projectVisibility.status=value;
  }
  private returnScroll?: number;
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
  private statusFeedback?: {
    node: HTMLElement; timer: ReturnType<typeof setTimeout>;
    undo?: {button: HTMLButtonElement; id: string; before: WorkStatus; after: WorkStatus; items?:NativeTodo[]};
  };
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
  private bookPositions=new Map<string,string|null>();
  private readingProgress = new Map<string, boolean>();
  private recentReadings = new Map<string, RecentWorkReading|null>();
  private homeResumes?:Map<string,ResumeState>;
  private readingButtons = new Map<string, HTMLButtonElement>();
  private readingObserver?: IntersectionObserver;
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
  private readonly homeCalendar?:HomeCalendar;
  private projectRequest=0;
  private summaryTimer?:ReturnType<typeof setTimeout>;
  private graph?:ProjectGraph;
  private graphCursor?:ReturnType<ProjectGraph['cursor']>;
  private projectTasks?:ProjectTasks;
  // Only offsets survive navigation. Task records stay with the mounted view.
  private readonly projectWindows={home:new Map<string,CardWindow>(),works:new Map<string,CardWindow>()};
  private readonly projectDrafts=new Map<string,ProjectTaskDraft>();
  private readonly expandedRecent=new Set<string>();
  private compactProjects=false;
  // Only per-row exceptions are retained. Newly paged projects follow the default.
  private readonly projectOverrides=new Set<string>();
  private diary?:DailyPage;
  private beforeDiary=0;
  private focusExpanded?:string;
  private timeline?:ProjectTimeline;
  private timelineMode=false;
  private overviewTime=timelineState();
  private detailTime=timelineState();
  private detailTimeId?:string;
  private readonly homeTodos?:HomeTodos;
  private newWorkId?:string;
  private readonly focusPanel?: WorkFocusPanel;
  constructor(private readonly root: HTMLElement, private readonly options: {
    pluginName?:string;
    projectColors?:ProjectColors;
    projectVisibility?:{hidden:boolean;showBooks?:boolean;compact?:boolean;status?:WorkStatus|'all'};
    scenes?:ScenePorts;
    shelf?:ShelfPort;
    taskIntegration?:boolean;
    homeTodos?:HomeTodoPort;
    graphService?:GraphService;
    projectService?:ProjectTaskService;
    verifyTransfer?:(id:string,group?:WorkGroupScope)=>Promise<boolean>;
    shortcutLabel?:(key:string)=>string;
    diaryGroups?:(current:()=>boolean)=>Promise<string[]>;
    diary?:DiaryPort;
    homeCalendar?:HomeCalendarPort;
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
    if(options.scenes||options.projectService||options.projectVisibility){
      this.status=this.preferredStatus=options.projectVisibility?.status??'active';
      this.compactProjects=!!options.projectVisibility?.compact;
    }
    options.projectColors?.attach(root.ownerDocument);
    const colors=options.homeCalendar?.taskColors;
    colors?.attach(root.ownerDocument);
    this.stopTags=colors?.observe((from,to)=>{
      const snapshot=this.snapshot;
      if(!snapshot||this.disposed||!from)return;
      for(const row of snapshot.works){
        const tags=row.record.value?.tags;
        if(!tags?.includes(from))continue;
        const next=to?tags.map(n=>n===from?to:n):tags.filter(n=>n!==from);
        this.patchMetadata(snapshot,row.id,{tags:next.length?next:undefined});
      }
      if(this.homeCalendar?.cursor().category===from)this.homeCalendar.adopt({category:to});
      if(!this.panelArea)this.refreshHomeTodos(false,true);
    });
    if(options.scenes&&options.taskIntegration===false&&options.homeCalendar?.agenda&&options.homeTodos){
      this.scenes=new WorkScenes(options.scenes,state=>this.homeCalendar?.adopt(state));
    }
    if(options.homeCalendar&&options.actions.calendar){
      this.homeCalendar=new HomeCalendar(options.homeCalendar,(day,plan,intent)=>{
        if(this.scenes&&plan&&(!intent||intent.kind==='browse')){
          this.scenes.expandAgenda();
          this.navigate('calendar');
        }
        else options.actions.calendar?.(day,plan,this.scenes&&intent?.kind==='edit'
          ?{...intent,openProjectTimeline:(id,at)=>this.openProjectTimeline(id,at)}:intent);
      },
        ()=>!this.disposed&&this.route.kind==='home'&&this.area==='home'&&isWorkPageVisible(this.root),{
          root,preview:id=>this.homeTodos?.scheduleRow(id),projectNames:()=>this.workNames(),
          selectAgendaView:()=>this.scenes?.expandAgenda(),
          filterCategory:(category,defer)=>this.homeTodos?.setCategory(category,defer),
          changed:()=>this.refreshHomeTodos(false,true)
        });
    }
    if(options.homeTodos && options.taskIntegration===false){
      const home=options.homeTodos;
      this.homeTodos=new HomeTodos(root,{...home,open:seed=>{
        if(seed.workNames&&this.hideCompleted)seed.hiddenWorks=this.hiddenWorks();
        home.open(seed);
      }},
        ()=>!this.disposed && this.route.kind==='home' && this.area==='home' && isWorkPageVisible(this.root),
        id=>this.snapshot?.works.find(row=>row.id===id && row.record.value?.id===id)?.record.value?.title,
        ()=>this.workNames(),options.homeCalendar?.agenda?()=>{
          this.homeCalendar?.refresh(true);
          if(this.area==='home'&&this.projectTasks)this.refreshProjectTasks();
        }:undefined);
    }
    if (options.focusTimer) this.focusPanel = new WorkFocusPanel(root, options.focusTimer, () => isWorkPageVisible(root),
      id => this.snapshot?.works.find(row => row.id === id)?.record.value?.title);
    root.addEventListener('click', this.click);
    root.addEventListener('input', this.filter);
    root.addEventListener('change', this.filter);
    root.addEventListener('scroll',this.onPageScroll,true);
    this.render();
  }
  private get hideBooks(){return this.options.projectVisibility?.showBooks===false;}
  private visibleProject(row:CatalogWork){return !this.hideBooks||!row.record.value?.bookSourceId;}
  private get hideCompleted(){return !!this.options.projectVisibility?.hidden;}
  private hiddenWorks(){
    if(!this.hideCompleted)return;
    return new Set(this.snapshot?.works.filter(row=>row.record.value?.status==='completed').map(row=>row.id));
  }
  workNames(){
    const names=new Map<string,string>();
    for(const {id,record} of this.snapshot?.works??[]){
      if(record.value?.id===id&&isValidDocumentRootId(id))names.set(id,record.value.title);
    }
    return names;
  }
  private get canTimeline(){return !!(this.scenes&&this.options.actions.calendar&&this.options.homeTodos);}
  openProjectTimeline(workId:string,day?:string){
    if(!this.canTimeline||this.disposed||this.pending||!isWorkPageVisible(this.root))return;
    if(!isValidDocumentRootId(workId)||!this.snapshot?.works.some(row=>row.id===workId&&row.record.value?.id===workId)){
      const status=this.root.querySelector<HTMLElement>('[data-scene-host] [data-schedule] [role=status]');
      const message='找不到关联项目，请刷新后重试。';
      if(status)status.textContent=message;else this.updateNotice(message);
      return;
    }
    this.detailTime=timelineState();this.detailTimeId=workId;
    if(day&&checkDay(day))this.detailTime.day=day;
    this.show({kind:'detail',workId,section:'timeline'});
  }
  private timelineSwitch(){
    if(!this.canTimeline)return '';
    return '<div class="sac-time-switch" role="group" aria-label="项目视图">'+
      button('project-view','列表','data-view="list" aria-pressed="'+!this.timelineMode+'"')+
      button('project-view','时间线','data-view="timeline" aria-pressed="'+this.timelineMode+'"')+'</div>';
  }
  private get canGraph(){return !this.tasksEnabled&&this.canTimeline&&!!this.options.graphService;}
  private mountGraph(){
    const service=this.options.graphService,route=this.route,snapshot=this.snapshot;
    if(!service||!this.canGraph||route.kind!=='detail'||route.section!=='graph'||
       this.displayedFocusWork()!==route.workId||!isValidDocumentRootId(route.workId))return;
    const host=this.root.querySelector<HTMLElement>('[data-graph-host]');
    if(!host)return;
    const current=()=>!this.disposed&&!this.loading&&this.route===route&&this.snapshot===snapshot&&
      this.root.contains(host)&&isWorkPageVisible(this.root);
    if(!current())return;
    this.graph=new ProjectGraph(host,service,route.workId,current,(id,day)=>{
      if(!this.pending&&current())this.options.actions.calendar?.(day??todayKey(this.options.homeCalendar?.now?.()),
        true,{kind:'edit',id,timelineWorkId:route.workId});
    },this.graphCursor);
    this.graphCursor=undefined;
  }
  private releaseProjectViews(){
    if(this.graph)this.graphCursor=this.graph.cursor();
    this.graph?.dispose();
    this.graph=undefined;
    this.releaseTimeline();
  }
  private releaseTimeline(){
    this.timeline?.dispose();
    this.timeline=undefined;
  }
  private mountTimeline(){
    const port=this.options.homeTodos,route=this.route;
    const host=this.root.querySelector<HTMLElement>('[data-time-host]');
    if(!host||!this.canTimeline||!port||this.loading||!isWorkPageVisible(this.root))return;
    const single=route.kind==='detail';
    if(single&&this.detailTimeId!==route.workId){this.detailTimeId=route.workId;this.detailTime=timelineState();}
    const source=single?this.snapshot?.works.filter(w=>w.id===route.workId):this.byStatus(this.homeWorks());
    const rows:WorkRecord[]=[];
    for(const {record,id} of source??[]){
      const w=record.value;
      if(w?.id===id&&isValidDocumentRootId(id)&&Object.hasOwn(statuses,w.status))rows.push(w);
    }
    if(!rows.length){host.textContent='暂无可显示的项目。';return;}
    const agenda=this.options.homeCalendar?.agenda;
    const snapshot=this.snapshot;
    const current=()=>!this.disposed&&!this.loading&&this.route===route&&snapshot===this.snapshot&&
      this.root.contains(host)&&isWorkPageVisible(this.root);
    this.timeline=new ProjectTimeline(host,rows,single?this.detailTime:this.overviewTime,{
      source:port.service,single,editable:!!this.options.actions.setPeriod,
      today:todayKey(this.options.homeCalendar?.now?.()),
      current:()=>!this.disposed&&this.route===route&&isWorkPageVisible(this.root),
      moveTask:agenda?async(id,task,part,day,trigger,through)=>{
        const work=rows.find(w=>w.id===id);
        if(!work||this.pending||!this.timeline?.owns(trigger,id))throw Error('项目已变化，请刷新后重试。');
        return moveTimelineTask(agenda,work,task,part,day,current,()=>this.timeline?.refresh(),reviewSchedule(host,agenda.kernel,current),through);
      }:undefined,
      movePeriod:async(work,next,trigger)=>{
        const write=this.options.actions.setPeriod,id=work.id;
        if(!write||!snapshot||!this.timeline?.owns(trigger,id))throw Error('项目已变化，请刷新后重试。');
        const save=async(value:WorkPeriod|undefined,expected:WorkPeriod|undefined)=>{
          if(!current()||this.pending)throw Error('项目已变化，请刷新后重试。');
          this.setPending(true);
          try{
            await write(id,value,expected,current);
            if(this.disposed||snapshot!==this.snapshot)return;
            this.patchMetadata(snapshot,id,{period:value});
            if(current())this.timeline?.updatePeriod(id,value);
          }finally{this.setPending(false);}
        };
        const previous=work.period;
        await save(next,previous);
        return {message:'项目周期已更新 · '+periodLabel(next),undo:()=>save(previous,next)};
      },
      open:id=>this.openProjectTimeline(id,this.overviewTime.day),
      edit:(workId,id,day)=>this.options.actions.calendar?.(day,true,{kind:'edit',id,timelineWorkId:workId})
    });
  }
  private stopProjectTasks(){
    this.projectTasks?.dispose();this.projectTasks=undefined;
    this.projectRequest++;
    if(this.summaryTimer)clearTimeout(this.summaryTimer);
    this.summaryTimer=undefined;
  }
  private refreshProjectTasks(adding=false){
    this.stopProjectTasks();
    const port=this.options.homeTodos,request=this.projectRequest,route=this.route;
    if(!port||!this.canTimeline||this.loading||this.disposed||!this.snapshot)return;
    const current=()=>request===this.projectRequest&&!this.disposed&&this.route===route&&isWorkPageVisible(this.root);
    if(!current())return;
    const service=this.options.projectService;
    const detail=route.kind==='detail'&&(adding||route.section==='tasks')&&this.displayedFocusWork()===route.workId;
    const composeOnly=detail&&route.section!=='tasks';
    const list=route.kind==='home'&&this.area==='works'&&!this.timelineMode;
    const recent=route.kind==='home'&&this.area==='home';
    if(service&&!this.diary&&(detail||list||recent)){
      const picker=this.root.querySelector<HTMLSelectElement>('[data-project-tag]');
      const category=this.homeCalendar?.cursor().category;
      if(picker){
        picker.hidden=!list||category===undefined;
        picker.innerHTML=categoryOptions([],category);
      }
      if(!detail&&!this.root.querySelector('div[data-project-summary]:not([hidden]),[data-project-progress]'))return;
      // Other detail tabs share the composer without mounting a second task list.
      if(composeOnly){
        const title=this.root.querySelector('[data-workspace-screen] .sac-workspace-title');
        if(!title)return;
        this.root.querySelector('[data-project-compose-only]')?.remove();
        title.insertAdjacentHTML('afterend','<div data-project-compose-only><div data-pt-status role="status"></div><div data-pt-form></div></div>');
      }
      this.projectTasks=new ProjectTasks(this.root,service,detail?route.workId:undefined,
        todayKey(this.options.homeCalendar?.now?.()),current,(workId,id,day)=>{
          if(current()&&!this.pending)this.options.actions.calendar?.(day,true,{kind:'edit',id,timelineWorkId:workId});
        },this.projectDrafts,recent?()=>{
          this.homeTodos?.refresh();
          this.homeCalendar?.refresh(true);
        }:composeOnly?()=>{this.timeline?.refresh();this.graph?.refresh();}:undefined,id=>this.options.verifyTransfer?.(id,detail?undefined:this.taskGroup)??Promise.resolve(true),
        (id,card)=>this.recordProjectExpansion(card,id,true),
        detail?undefined:recent?this.projectWindows.home:this.projectWindows.works,this.returnScroll,this.options.homeCalendar?.taskColors,
        list&&picker?{category,group:this.taskGroup,scope:()=>new Set(this.byStatus(this.homeWorks()).map(w=>w.id)),
          clear:()=>this.homeCalendar?.adopt({category:undefined})}:undefined);
      return;
    }
    if(route.kind==='detail'&&route.section==='tasks'){
      const host=this.root.querySelector<HTMLElement>('[data-project-todos]'),id=route.workId;
      if(!host||this.displayedFocusWork()!==id||!isValidDocumentRootId(id))return;
      const live=()=>current()&&this.root.contains(host);
      host.onclick=null;
      void projectDetail(host,port.service,id,todayKey(this.options.homeCalendar?.now?.()),live,(task,day)=>{
        if(!this.pending)this.options.actions.calendar?.(day,true,{kind:'edit',id:task,timelineWorkId:id});
      }).catch(()=>{if(live())host.textContent='任务暂时无法读取，请刷新重试。';});
      return;
    }
    if(route.kind!=='home'||this.area!=='works'||this.timelineMode)return;
    // Coalesce changes while typing or flipping through filters. No per-card listener.
    this.summaryTimer=setTimeout(()=>{
      this.summaryTimer=undefined;
      if(!current())return;
      const targets=new Map<string,HTMLElement>();
      for(const el of this.root.querySelectorAll<HTMLElement>('[data-project-summary]')){
        const id=el.dataset.workId;
        if(id&&isValidDocumentRootId(id)&&el.closest<HTMLElement>('[data-work-card]')?.dataset.workCard===id)targets.set(id,el);
      }
      void projectSummaries(port.service,new Set(targets.keys()),current).then(results=>{
        if(!current())return;
        for(const [id,el] of targets){
          const row=results.get(id);
          if(!row)continue;
          el.textContent=!row.total?'暂无任务':!row.open?'已完成 '+row.total+' 项':
            '未完成 '+row.open+' 项'+(row.title?' · '+row.title:'');
          el.title=el.textContent;
        }
      },()=>{if(current())for(const el of targets.values())el.textContent='任务暂不可用';});
    },90);
  }
  private get panelArea(){return this.route.kind==='home'&&isPanel(this.area);}
  private releaseShelf(){
    this.closeBookDialog?.();this.closeBookDialog=undefined;
    if(this.shelf&&this.root.querySelector('[data-shelf-view=full]'))this.shelfCursor=this.shelf.snapshot();
    this.shelf?.dispose();
    this.shelf=undefined;
  }
  private mountShelf(){
    const host=this.root.querySelector<HTMLElement>('[data-reading-shelf]');
    const port=this.options.shelf,snapshot=this.snapshot,route=this.route;
    if(!host||!port||this.loading||(!snapshot&&!this.catalogDeferred)||!isWorkPageVisible(this.root))return;
    this.releaseShelf();
    const home=this.area==='home',session=port.start(snapshot,home);
    const position=this.readerPosition?.route===route?this.readerPosition.position:undefined;
    const cursor=home?undefined:this.shelfCursor;
    const current=()=>!this.disposed&&this.shelf===view&&isWorkPageVisible(this.root);
    const view:ShelfView=this.shelf=new ShelfView(host,home,{
      add:!home&&port.intake&&port.readBook?trigger=>{
        if(!current())return;
        this.closeBookDialog?.();
        this.closeBookDialog=showBookDialog(trigger,port.intake!,current,async(workId,sourceId)=>{
          if(!current())return;
          this.releaseShelf();
          this.shelfCursor={mode:'books',page:0,query:''};
          await this.refresh();
          const here=()=>!this.disposed&&this.route===route;
          if(!here())return;
          try{await port.readBook!(workId,sourceId,here);}
          catch(e){if(here())this.updateNotice('已加入书架，打开阅读失败。'+(e instanceof Error?e.message:''));}
        },()=>{this.closeBookDialog=undefined;});
      }:undefined,
      setOnShelf:port.setOnShelf,choose:port.choose,all:()=>this.navigate('shelf'),works:()=>this.navigate('works'),
      work:workId=>this.show({kind:'detail',workId}),
      // Activating Reader hides this page before the native tab finishes opening.
      open:(entry,review)=>port.open(entry,()=>!this.disposed&&this.route===route,review),
      review:port.review,search:session.search?.bind(session),positions:session.positions?.bind(session),
      current,ready:()=>this.restoreReadingPosition(true),
      more:()=>void next(),refresh:()=>void this.refresh()
    },cursor);
    let state:ShelfState={books:[],more:true,loading:false};
    const next=async(restorePage=0)=>{
      if(!current()||state.loading||!(state.more||state.moreBooks))return;
      state={...state,loading:true};
      view.loading();
      try{
        do{
          state=await session.next(current);
          if(!current())return;
          const library=cursor?.mode==='books';
          const count=state.books.filter(book=>library?book.onShelf:!book.shelfOnly).length;
          if(!restorePage||count>restorePage*shelfPageSize||state.warning||state.shelfUnavailable||
             !(library?state.moreBooks:state.more))break;
        }while(current());
      }
      catch{state={...state,loading:false,warning:'暂时无法读取书架，请重试。'};}
      if(current())view.update(state,this.readerPosition?.position===position?position:undefined);
    };
    void next(cursor?.query?cursor.beforeSearch?.page:cursor?.page);
  }
  // Explicit navigation opens the collection. Back and Reader resume restore the previous filter.
  private enterShelf(){
    if(this.shelfCursor?.mode!=='recent')return;
    this.shelfCursor=undefined;
    this.areaScroll.shelf=0;
  }
  private sourceLabel(route:WorkPageRoute,area:WorkArea){
    if(route.kind==='detail')return route.section==='graph'?'项目关系图':route.section==='timeline'?'项目时间线':
      route.section==='documents'?'项目资料':route.section==='sessions'?'项目对话':route.section==='settings'?'目标与计划':'项目任务';
    if(route.kind==='list')return '文档关联';
    return ({home:'首页',works:this.timelineMode?'项目时间线':'项目列表',calendar:'日历',tasks:'任务',inbox:'收集箱',shelf:'书架'})[area];
  }
  // Retain only coordinates. A reader tab can outlive the entire Work page.
  readerOrigin(sourceId?:string,workspaceId?:string,materialWorkId?:string):{label:string;route:WorkPageRoute}{
    const {route,area}=this;
    if(materialWorkId&&(route.kind!=='detail'||route.workId!==materialWorkId))
      return {label:'返回项目资料',route:{kind:'detail',workId:materialWorkId,section:'documents'}};
    const fromReader:ReadingPosition={scroll:this.sourceScroll(),sourceId,workspaceId,
      query:this.query,group:this.group,scopeWork:this.scopeWork,status:this.status,limit:this.limit,
      shelf:area==='shelf'?this.shelf?.snapshot()??this.shelfCursor:undefined};
    if(route.kind==='detail'&&route.section!=='documents'&&sourceId&&
       this.snapshot?.works.find(row=>row.id===route.workId)?.record.value?.bookSourceId===sourceId)
      return {label:'返回'+this.sourceLabel(route,area),route:{...route,fromReader}};
    if(route.kind==='detail')return {label:'返回项目资料',route:{
      kind:'detail',section:'documents',workId:route.workId,documentId:sourceId??route.documentId,fromReader}};
    return {label:'返回'+this.sourceLabel(route,area),route:{kind:'home',
      area:area==='shelf'||area==='works'?area:undefined,fromReader}};
  }
  private restoreReadingPosition(shelfReady=false){
    const request=this.readerPosition;
    if(!request||request.route!==this.route||this.disposed||this.loading||!isWorkPageVisible(this.root))return;
    const {sourceId,workspaceId,scroll}=request.position;
    const shelf=this.route.kind==='home'&&this.area!=='works'&&this.options.shelf;
    if(shelf&&!shelfReady)return;
    this.readerPosition=undefined;
    const candidates=this.root.querySelectorAll<HTMLElement>(shelf?'[data-shelf-book]':
      this.route.kind==='detail'?'[data-material-id]':'[data-page-action=resume-reading]');
    const row=Array.from(candidates).find(el=>(el.dataset.shelfBook??el.dataset.materialId??el.dataset.documentId)===sourceId);
    const selected=shelf?Array.from(row?.querySelectorAll<HTMLElement>('[data-shelf-context]')??[])
      .find(el=>el.dataset.shelfContext===workspaceId)??row?.querySelector<HTMLElement>('[data-shelf-open]'):row;
    selected?.focus({preventScroll:true});
    if(this.root.firstElementChild)this.root.firstElementChild.scrollTop=this.scrollTop=scroll;
  }
  private sourceScroll(){
    return this.root.querySelector('[data-diary-page]')?this.beforeDiary:
      this.parkedRows?.scrollTop??this.root.firstElementChild?.scrollTop??0;
  }
  private openDiary(request:DiaryRequest){
    const port=this.options.diary;
    if(!port||!checkDay(request.day)||this.disposed||this.pending||!this.scenes?.canLeave())return;
    if(this.diary){
      if(this.diary.request.day!==request.day)void this.leaveDiary(()=>this.openDiary(request));
      else this.diary.resume();
      return;
    }
    // Preserve the source route and its history, but release its heavy views.
    this.beforeDiary=this.sourceScroll();
    this.scenes.park();this.homeCalendar?.unmount();this.homeTodos?.park();
    this.stopProjectTasks();this.releaseProjectViews();this.releaseShelf();
    this.clearReadingQueue();this.clearStatusFeedback();this.parkedRows=undefined;
    this.closeBotRooms();this.closeMaterialMap?.();this.closeMaterialMap=undefined;
    delete this.root.dataset.modelChatWork;delete this.root.dataset.workTasksId;
    this.root.innerHTML='<div class="sac-work-page" data-scene="diary"><div class="sac-desk">'+this.nav(request.day===todayKey()?true:'history')+
      '<main data-diary-page aria-label="每日笔记"></main></div></div>';
    const host=this.root.querySelector<HTMLElement>('[data-diary-page]')!;
    this.diary=new DailyPage(host,request,port,{
      visible:()=>!this.disposed&&this.root.contains(host)&&isWorkPageVisible(this.root),
      back:this.sourceLabel(this.route,this.area),
      returnToSource:()=>void this.leaveDiary(()=>this.returnFromDiary()),
      calendar:()=>void this.leaveDiary(()=>{
        this.scenes?.expandAgenda();
        this.homeCalendar?.adopt({...this.homeCalendar.cursor(),day:request.day,view:'day'});
        this.navigate('calendar');
      })
    });
    this.syncDiaryGroups();
    this.focusPanel?.paint();
  }
  private syncDiaryGroups(){
    const nav=this.root.querySelector<HTMLElement>('.sac-nav-groups');
    if(!nav||!this.diary)return;
    if(this.snapshot&&this.snapshotWorkId===undefined){
      this.syncGroupFilter(nav);
      return;
    }
    if(this.loading||!this.options.diaryGroups)return;
    const view=this.diary,current=()=>!this.disposed&&this.diary===view&&this.root.contains(nav);
    void this.options.diaryGroups(current).then(groups=>{
      if(current())this.syncGroupFilter(nav,groups);
    }).catch(()=>{/* A sidebar read must never block writing the diary. */});
  }
  private async leaveDiary(next:()=>void){
    const view=this.diary;
    if(!view||!await view.leave()||this.disposed||this.diary!==view)return;
    this.diary=undefined;
    next();
  }
  private returnFromDiary(){
    this.returnScroll=this.beforeDiary;
    if(!this.snapshot&&!this.loading&&!this.onShelf){void this.refresh();return;}
    this.renderRoute();
  }
  private navigate(area:WorkArea){
    if(this.diary){void this.leaveDiary(()=>this.navigate(area));return;}
    if(this.area===area&&this.route.kind==='home'&&this.root.querySelector('[data-diary-page]')){
      this.returnFromDiary();return;
    }
    if(area==='shelf'&&!this.options.shelf)return;
    if(!this.scenes||this.pending||this.disposed)return;
    if(this.route.kind!=='home'){
      this.show({kind:'home'},undefined,area);
    }else if(area!==this.area){
      if(!this.scenes.canLeave())return;
      if(!isPanel(this.area))this.areaScroll[this.area]=this.sourceScroll();
      this.scenes.release();
      if(area==='shelf')this.enterShelf();
      this.area=area;
      this.route={kind:'home'};
      this.returnScroll=isPanel(area)?0:this.areaScroll[area];
      this.returnFocus=undefined;this.notice='';
      if((this.catalogDeferred||!this.snapshot&&!this.loading)&&area!=='shelf'){void this.refresh();return;}
      this.render();
      if(area==='home')this.refreshHomeTodos();
    }
    if(area==='inbox')this.ensureInboxProjects();
    const search=area==='works'?this.root.querySelector<HTMLElement>('[data-work-search]'):null;
    (search??this.root.querySelector<HTMLElement>('.sac-nav-pages [aria-current]'))?.focus({preventScroll:true});
  }
  private nav(writing:boolean|'history'=false){
    const actions=this.options.actions;
    const hint=(key:string)=>{
      const value=this.options.shortcutLabel?.(key);
      return value?'data-keytip="'+esc(value)+'"':'';
    };
    const tools=(actions.openSidebar?toolButton('open-sidebar','sidebar','对话侧栏',hint('sidebar')):'')+
      (actions.shortcuts?toolButton('shortcuts','shortcuts','快捷操作','aria-haspopup="dialog" '+hint('quick-actions')):'')+
      (actions.settings?toolButton('settings','settings',globalSettingsLabel,'aria-haspopup="dialog"'):'');
    const home=this.route.kind==='home';
    const filter=home&&this.area==='inbox'||!!actions.setGroup&&(!!writing||home&&this.area!=='shelf');
    return navigation(home?this.area:'works',tools,filter,!!this.options.shelf,!!actions.todayNote,writing,hint);
  }
  private ensureInboxProjects(){
    if(this.area!=='inbox'||this.diary||this.route.kind!=='home')return;
    const nav=this.root.querySelector<HTMLElement>('[data-scene=inbox] .sac-work-nav');
    if(!nav)return;
    let list=nav.querySelector<HTMLElement>('[data-inbox-projects]');
    if(!list){
      list=nav.ownerDocument.createElement('div');
      list.dataset.inboxProjects='';list.dataset.workGroupFilter='';
      list.setAttribute('role','group');list.setAttribute('aria-label','分配到项目');
      nav.insertBefore(list,nav.querySelector('.sac-nav-actions'));
    }
    list.hidden=false;
    if(!list.childElementCount)this.renderInboxProjects(list);
  }
  private renderScene(){
    const scenes=this.scenes,area=this.area;
    if(!scenes||!isPanel(area)||!this.homeCalendar)return;
    if(scenes.mounted){this.ensureInboxProjects();return;}
    this.clearReadingQueue();
    this.releaseProjectViews();
    this.homeCalendar.unmount();this.homeTodos?.park();
    delete this.root.dataset.modelChatWork;delete this.root.dataset.workTasksId;
    this.root.innerHTML=`<div class="sac-work-page" data-scene="${area}"><div class="sac-desk" data-full>
      ${this.nav()}<main data-scene-host tabindex="-1" aria-label="${area==='calendar'?'日历':area==='tasks'?taskLabels.tasks:taskLabels.inbox}"></main></div></div>`;
    const select=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
    if(select)this.syncGroupFilter(select);
    const host=this.root.querySelector<HTMLElement>('[data-scene-host]')!;
    this.focusPanel?.paint();
    if(!isWorkPageVisible(this.root))return;
    if(this.loading&&this.group!==undefined&&area!=='inbox'){
      host.textContent='正在读取分组…';return;
    }
    const scope=this.homeCalendar.cursor();
    scenes.mount(area,host,{...scope,unassigned:this.tasksUnassigned,
      selectScope:this.selectTaskProject,hiddenWorks:this.hiddenWorks(),workNames:area==='calendar'?undefined:this.workNames()},next=>{
      if(this.disposed||this.area===next)return;
      this.area=next;
      this.root.querySelector<HTMLElement>('[data-scene]')!.dataset.scene=next;
      host.setAttribute('aria-label',next==='tasks'?taskLabels.tasks:taskLabels.inbox);
      const nav=this.root.querySelector('.sac-work-nav')!;
      nav.outerHTML=this.nav();
      const filter=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(filter)this.syncGroupFilter(filter);
    },()=>this.navigate('home'));
  }
  focusScene(area:WorkArea){
    if(this.disposed||this.area!==area||!this.panelArea||!this.scenes?.mounted||!isWorkPageVisible(this.root))return false;
    if(area==='inbox')this.ensureInboxProjects();
    const host=this.root.querySelector<HTMLElement>('[data-scene-host]');
    if(!host?.contains(this.root.ownerDocument.activeElement))host?.focus({preventScroll:true});
    return true;
  }
  private get tasksEnabled(): boolean { return this.options.taskIntegration !== false; }
  private get defaultSection(): WorkPageSection { return this.tasksEnabled||this.canTimeline?'tasks':'documents'; }
  private get sections() {
    if(this.options.projectService&&this.canGraph)return {tasks:'任务',timeline:'时间线',graph:'关系图',documents:'文档与资料',sessions:'对话'};
    return this.tasksEnabled ? workspaceSections : this.canTimeline?{...workspaceSections,timeline:'时间线',...(this.canGraph?{graph:'关系图'}:{})}:readingSections; }
  displayedFocusWork():string|null {
    if(this.diary)return null;
    if(this.disposed || this.route.kind!=='detail')return null;
    const id=this.route.workId;
    return this.snapshot?.works.some(row=>row.id===id && row.record.value?.id===id) ? id : null;
  }
  setContext(context: WorkPageContext | null): void { this.context = context; this.render(); }
  /** Returns true when the new route starts its own catalog refresh. */
  show(route: WorkPageRoute, origin?: PageFocus,area:WorkArea='home'): boolean {
    if (this.disposed) return false;
    if(route.kind==='home'&&route.diary&&this.options.diary){this.openDiary(route.diary);return true;}
    if(this.diary){
      void this.leaveDiary(()=>{if(!this.show(route,origin,area))void this.refresh();});
      return true;
    }
    if(this.scenes){
      if(!this.scenes.canLeave())return true;
      this.scenes.release();
    }
    const {fromReader}=route;
    if(fromReader){route={...route};delete route.fromReader;}
    this.readerPosition=undefined;
    if (route.kind==='home' && route.area) {
      if(this.scenes)area=route.area==='shelf'&&!this.options.shelf?'home':route.area;
      route={kind:'home'};
    }
    if(route.kind==='home'&&area==='shelf'&&this.area!=='shelf')this.enterShelf();
    // Old tabs and commands can still request the former full list. Only
    // document association needs a separate selection screen.
    if (route.kind === 'list' && route.mode !== 'link') route = {kind:'home'};
    if (route.kind === 'detail') {
      if(route.section==='timeline'&&!this.canTimeline||route.section==='graph'&&!this.canGraph)route={...route,section:this.defaultSection};
      if (!this.tasksEnabled && !this.canTimeline && (!route.section || route.section === 'overview' || route.section === 'tasks')) {
        route = {kind:'detail', workId:route.workId, section:'documents'};
      } else if (!route.section || route.section === 'overview') {
        route = {...route, section:this.defaultSection};
      }
    }
    this.returnFocus = undefined;
    this.returnScroll = undefined;
    const sameMaterials=fromReader&&route.kind==='detail'&&this.route.kind==='detail'&&
      route.section==='documents'&&this.route.section==='documents'&&route.workId===this.route.workId;
    if (!sameMaterials&&JSON.stringify(route) !== JSON.stringify(this.route)) {
      this.taskGeneration++;if(this.taskTimer)clearTimeout(this.taskTimer);this.taskLoading=false;this.taskQuery='';this.taskResult=null;
      const home=this.history.find(entry=>entry.route.kind==='home');
      if(this.scenes&&this.route.kind==='home'&&!isPanel(this.area)){
        this.areaScroll[this.area]=this.sourceScroll();
      }
      if (route.kind === 'home') this.history = [];
      else this.history.push({route:{...this.route},area:this.area,query:this.query,group:this.group,scopeWork:this.scopeWork,status:this.status,origin,
        limit:this.limit,scroll:this.sourceScroll()});
      if (route.kind !== 'detail') {
        const previous=route.kind==='home'&&this.scenes?home:undefined;
        this.query=previous?.query??'';
        this.group=route.kind==='home'?home?.group:undefined;
        this.scopeWork=route.kind==='home'?home?.scopeWork:undefined;
        this.status=route.kind==='list'?'all':previous?.status??this.preferredStatus;
        this.limit=previous?.limit??workBatchSize;
        if(previous&&!isPanel(area))this.returnScroll=this.areaScroll[area];
      }
    }
    // A standalone calendar closes before the project tab opens. Carry just
    // its cursor and filter, never the original modal, task list or listeners.
    if(route.kind==='detail'&&route.section==='timeline'&&route.fromCalendar&&checkDay(route.fromCalendar.day)){
      const {fromCalendar,...detail}=route;
      this.detailTime=timelineState();this.detailTime.day=fromCalendar.day;this.detailTimeId=detail.workId;
      this.scenes?.expandAgenda();this.homeCalendar?.adopt(fromCalendar);
      this.history=[{route:{kind:'home'},area:'calendar',group:fromCalendar.group,query:this.query,status:this.status,limit:this.limit,scroll:0}];
      route=detail;
    }
    if(route.kind==='home')this.area=area;
    this.route = {...route}; this.notice = '';
    if(fromReader){
      this.readerPosition={route:this.route,position:fromReader};
      if(this.route.kind==='home'){
        this.releaseShelf();
        if(fromReader.shelf)this.shelfCursor=fromReader.shelf;
        this.query=fromReader.query;this.group=fromReader.group;this.scopeWork=fromReader.scopeWork;this.status=fromReader.status;this.limit=fromReader.limit;
        this.syncTaskGroup();
      }
      this.returnScroll=fromReader.scroll;
    }
    this.requestedRowFocus = this.hasRequestedRow(route);
    return this.renderRoute();
  }
  private renderRoute(): boolean {
    const workId = this.route.kind === 'detail' ? this.route.workId : undefined;
    const changingRead = this.loading && this.loadingWorkId !== workId;
    const needsNewSnapshot = this.snapshot && this.snapshotWorkId !== undefined && this.snapshotWorkId !== workId;
    const needsMaterials = this.snapshot && this.options.catalog.hasMaterialCatalog && this.route.kind==='detail' && this.route.section==='documents'
      && !this.snapshot?.works.find(row=>row.id===workId)?.materials;
    if (this.catalogDeferred&&!this.onShelf || changingRead || needsNewSnapshot || needsMaterials) {
      void this.refresh();
      return true;
    }
    const returning=this.route.kind==='home' && this.area==='home' && this.snapshot && !this.root.querySelector('[data-home-todos]');
    this.render();
    if(returning)this.refreshHomeTodos();
    return false;
  }
  private syncTaskGroup(){
    const rows=this.snapshot?.works??[];
    if(this.scopeWork&&this.snapshot&&!this.loading){
      const row=rows.find(row=>row.id===this.scopeWork);
      if(row&&groupOf(row)!==undefined)this.group=groupOf(row);
      else this.scopeWork=undefined;
    }
    const next=groupScope(rows,this.group,this.taskGroup,this.hideCompleted,this.scopeWork);
    if(next===this.taskGroup)return false;
    this.taskGroup=next;
    this.homeTodos?.setGroup(next);
    this.homeCalendar?.setGroup(next);
    return true;
  }
  private readonly selectTaskProject=(id?:string,unassigned?:boolean)=>{
    if(this.disposed||this.pending||this.loading||!this.snapshot||!this.scenes?.mounted)return false as const;
    const row=id&&this.snapshot.works.find(r=>r.id===id);
    if(id&&(!row||groupOf(row)===undefined))return false as const;
    return this.setTaskScope(row?groupOf(row):undefined,id,unassigned);
  };
  private setTaskScope(name?:string,id?:string,unassigned=false){
    const changed=this.tasksUnassigned!==unassigned;
    this.tasksUnassigned=unassigned;
    if(this.group!==name||this.scopeWork!==id)this.selectGroup(name,id);
    else if(changed){
      const control=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(control)this.syncGroupFilter(control);
    }
    return this.taskGroup;
  }
  private applyTaskScope(name?:string,id?:string,unassigned=false){
    if(name===this.group&&id===this.scopeWork&&unassigned===this.tasksUnassigned)return true;
    const applied=this.scenes?.applyProjectScope(()=>this.setTaskScope(name,id,unassigned),unassigned);
    if(applied!==undefined)return applied;
    if(!this.scenes?.canLeave())return false;
    this.scenes.park();
    this.setTaskScope(name,id,unassigned);
    this.renderScene();
    return true;
  }
  private selectGroup(name?:string,id?:string){
    if(this.group===name&&this.scopeWork===id)return;
    if(name!==undefined)this.tasksUnassigned=false;
    this.scopeWork=id;this.openScope=name;this.scopeLimit=workBatchSize;
    this.group=name;this.scenes?.forgetFilter();
    this.newWorkId=undefined;
    const control=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
    if(control)this.syncGroupFilter(control);
    // updateHomeResults mounts the filtered list or timeline. Don't start
    // another task read on the previous set of project cards first.
    if(this.syncTaskGroup()&&this.area!=='tasks'&&this.area!=='works'&&this.area!=='inbox'&&!this.timeline)this.refreshHomeTodos(false,true);
  }
  refreshHomeTodos(added=false,tasksOnly=false,scheduledDay?:string):void {
    if(this.diary){this.diary.refreshTasks();return;}
    if(this.route.kind==='home'&&this.area==='shelf')return;
    if(this.panelArea){
      if(tasksOnly&&this.scenes?.refreshTasks())return;
      if(this.scenes?.mounted&&this.scenes.canLeave(true)){
        this.scenes.park();this.renderScene();
      }
      return;
    }
    if(this.graph){this.graph.refresh();return;}
    if(this.timeline){this.timeline.refresh();return;}
    if(this.canTimeline&&(this.route.kind==='detail'||this.area==='works')){
      this.refreshProjectTasks();return;
    }
    if(this.projectTasks||this.expandedRecent.size)this.refreshProjectTasks();
    this.homeTodos?.refresh(added);this.homeCalendar?.refresh(tasksOnly,scheduledDay);
  }
  calendarSelection(){
    const home=this.homeCalendar;
    if(!home||this.disposed)return;
    if(!this.scenes||this.area==='home')return home.selection();
    if(this.route.kind!=='home'||!isWorkPageVisible(this.root))return;
    const state=this.scenes.state,cursor=home.cursor();
    if(state&&'day' in state)return {...cursor,...state};
    return state&&state.view!=='inbox'?{...cursor,category:state.category}:cursor;
  }
  restoreCalendar(day:string,category:string|undefined,changed:boolean,writing:boolean){
    if(this.area==='works'||this.area==='shelf')this.homeCalendar?.adopt({day,category});
    else this.homeCalendar?.restore(day,category,changed,writing);
  }
  refreshHomeCalendar():void {this.homeCalendar?.refresh();}
  createdWork(id:string):void {
    if(this.route.kind!=='home'||!isValidDocumentRootId(id))return;
    this.foldedGroups.clear();
    this.newWorkId=id;this.query='';this.status='active';this.limit=workBatchSize;this.returnScroll=0;
  }
  private get onShelf(){return this.route.kind==='home'&&this.area==='shelf'&&!!this.options.shelf;}
  async refresh(): Promise<void> {
    if (this.disposed) return;
    if(this.diary){this.diary.resume();return;}
    if(this.onShelf){
      // Launching Reader from its toolbar must not enumerate Work materials,
      // chats or tasks. Load the normal catalog when returning to those pages.
      this.generation++;this.loading=false;this.loadingWorkId=undefined;
      this.snapshot=null;this.snapshotWorkId=undefined;this.catalogDeferred=true;
      this.recentReadings.clear();this.bookPositions.clear();this.readingProgress.clear();this.homeResumes=undefined;
      this.render();return;
    }
    this.catalogDeferred=false;
    const focus = this.focusPanel?.refresh();
    const generation = ++this.generation;
    const workId = this.route.kind === 'detail' ? this.route.workId : undefined;
    this.loadingWorkId = workId;
    if (this.snapshotWorkId !== undefined && this.snapshotWorkId !== workId) this.snapshot = null;
    this.bookPositions=new Map();
    this.readingProgress = new Map();
    this.recentReadings = new Map();
    this.homeResumes=undefined;
    this.loading = true; this.render();
    // Never start an unrestricted task read while restoring a selected group.
    if(this.group===undefined&&!this.panelArea)this.refreshHomeTodos();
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
    const grouped=this.route.kind==='home'&&this.group!==undefined;
    if(grouped){
      const created=this.newWorkId&&this.snapshot.works.find(row=>row.id===this.newWorkId);
      if(created){this.scopeWork=undefined;if(groupOf(created)!==this.group)this.group=undefined;}
      const changed=this.syncTaskGroup();
      if(changed&&this.panelArea&&this.area!=='inbox'&&this.scenes?.canLeave(true))this.scenes.park();
    }
    this.loading = false; this.render();
    if(this.diary)this.syncDiaryGroups();
    if(grouped&&!this.panelArea&&!this.timeline)this.refreshHomeTodos();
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
    if(this.diary){void this.diary.park();return;}
    if((this.shelf||this.homeCalendar||this.statusFeedback)&&!isWorkPageVisible(this.root)){
      this.stopProjectTasks();
      this.releaseShelf();
      this.homeCalendar?.park();
      if(this.graph){this.graphCursor=this.graph.cursor();this.graph.dispose();this.graph=undefined;}
      const host=this.root.querySelector<HTMLElement>('[data-time-host]');
      if(host&&!this.root.querySelector('dialog[open]')){
        this.releaseTimeline();host.replaceChildren();
      }
      if(this.scenes?.canLeave(true))this.scenes.park();
      this.clearStatusFeedback();
    }
    if(this.disposed||this.loading||this.pending||this.parkedRows||this.botPanel||this.closeMaterialMap||
        this.pdfPicker||this.epubPicker||this.pdfImports.size||!this.snapshot||
        !this.root.closest('.fn__none,[hidden],[aria-hidden="true"]'))return;
    const container=this.root.querySelector<HTMLElement>('[data-home-work-results],[data-work-results],[data-work-materials]');
    if(!container||container.contains(this.root.ownerDocument.activeElement)||
       container.querySelectorAll('article').length<64||container.querySelector('details[open]'))return;
    // Retain even collapsed, uncommitted classification selections.
    for(const field of container.querySelectorAll('select')){
      if(!field.selectedOptions[0]?.defaultSelected)return;
    }
    this.parkedRows={container,scrollTop:this.scrollTop};
    this.clearReadingQueue();
    container.replaceChildren();
  }
  private restoreRows():void {
    const parked=this.parkedRows;
    this.parkedRows=undefined;
    if(!parked||!this.root.contains(parked.container))return;
    if(this.route.kind!=='detail'){
      parked.container.innerHTML=this.route.kind==='home' ? this.homeWorkResults(this.homeWorks()) : this.cards();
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
    if(this.diary){this.diary.resume();return;}
    if(this.panelArea){this.renderScene();return;}
    this.restoreRows();
    this.restoreReadingPosition();
    if(!this.graph&&this.root.querySelector('[data-graph-host]')){
      this.mountGraph();void this.focusPanel?.refresh(true);return;
    }
    if(!this.timeline&&this.root.querySelector('[data-time-host]')){
      this.mountTimeline();void this.focusPanel?.refresh(true);return;
    }
    this.mountShelf();
    if(this.shelf&&this.area==='shelf')return;
    this.refreshHomeTodos();
    void this.focusPanel?.refresh(true);
    this.bookPositions=new Map();
    this.readingProgress = new Map();
    this.recentReadings = new Map();
    this.scheduleReadingLabels();
    if(this.route.kind==='home'&&this.snapshot&&!this.loading)void this.refreshDocumentEntries();
  }
  private async refreshDocumentEntries():Promise<void>{
    const read=this.options.documentResumes,route=this.route,generation=this.recentReadings;
    if(!read||!this.root.querySelector('[data-page-action="resume-document"],[data-page-action="resume-chat"]'))return;
    const saved=await read().catch(()=>[]);
    if(this.disposed||route!==this.route||generation!==this.recentReadings||!this.snapshot||!isWorkPageVisible(this.root))return;
    const rows=new Map(this.snapshot.works.map(row=>[row.id,row]));
    this.homeResumes=new Map(saved.filter(entry=>entry&&rows.has(entry.workId)).map(entry=>[entry.workId,entry]));
    for(const button of this.root.querySelectorAll<HTMLButtonElement>('[data-page-action="resume-document"]')){
      const row=rows.get(button.dataset.workId!),doc=row&&this.homeResumeDocument(row);
      button.hidden=!doc;
      if(doc)button.dataset.documentId=doc.id;else delete button.dataset.documentId;
      this.resumeLabel(button,doc?'继续文档协作《'+doc.title.value+'》':'');
    }
    for(const button of this.root.querySelectorAll<HTMLButtonElement>('[data-page-action="resume-chat"]')){
      const row=rows.get(button.dataset.workId!),chat=row&&this.homeChat(row);
      button.hidden=!chat;
      if(button.dataset.short)this.resumeLabel(button,chat?'继续对话 · '+chat.title:'');
      else button.title=chat?.title??'';
    }
  }
  private clearReadingQueue(): void {
    this.readingObserver?.disconnect();
    this.readingObserver = undefined;
    this.readingButtons.clear();
    this.readingQueue = [];
  }
  private scheduleReadingLabels(): void {
    this.clearReadingQueue();
    if (this.loading || !isWorkPageVisible(this.root)) return;
    const buttons = this.root.querySelectorAll<HTMLButtonElement>('[data-page-action="open-reader"], [data-page-action="resume-reading"], [data-page-action="read-book"]');
    const Observer = this.root.ownerDocument.defaultView?.IntersectionObserver;
    // A resume label can need several storage reads, including PDF metadata.
    // Observe the row, since the label itself stays hidden until verified.
    if (Observer && buttons.length > 6 && this.route.kind === 'home') {
      this.readingObserver = new Observer((entries,observer) => {
        if (observer !== this.readingObserver || this.disposed) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          observer.unobserve(entry.target);
          const id = (entry.target as HTMLElement).dataset.workCard;
          if (id && !this.recentReadings.has(id)&&!this.bookPositions.has(id)) this.readingQueue.unshift(id);
        }
        this.startReadingChecks();
      }, {root:this.root.firstElementChild,rootMargin:'160px 0px'});
    }
    for (const button of buttons) {
      const id = button.dataset.workId!;
      this.readingButtons.set(id, button);
      if(button.dataset.pageAction==='read-book'){
        const row=button.closest('[data-work-card]');
        if(this.bookPositions.has(id))this.paintBook(button,this.bookPositions.get(id)??null);
        else if(this.readingObserver&&row)this.readingObserver.observe(row);
        else this.readingQueue.push(id);
      }else if(button.dataset.pageAction==='resume-reading'){
        const row = button.closest('[data-work-card]');
        if(this.recentReadings.has(id))this.setReadingEntry(button,this.recentReadings.get(id)??null);
        else if(this.readingObserver && row)this.readingObserver.observe(row);
        else this.readingQueue.push(id);
      }else if (this.options.hasReadingProgress&&!this.readingProgress.has(id)) this.readingQueue.push(id);
    }
    this.readingQueue.reverse();
    this.startReadingChecks();
  }
  private startReadingChecks(): void {
    const workers = Math.min(maxReadingChecks - this.readingWorkers, this.readingQueue.length);
    for (let i = 0; i < workers; i++) void this.readLabels();
  }
  private resumeLabel(button:HTMLButtonElement,label:string){
    if(button.dataset.short){
      button.title=label;
      button.setAttribute('aria-label',label);
      button.textContent=label?button.dataset.short:'';
    }else button.textContent=label;
  }
  private setReadingEntry(button:HTMLButtonElement,reading:RecentWorkReading|null):void {
    button.hidden=!reading;
    if(!reading){delete button.dataset.documentId;this.resumeLabel(button,'');return;}
    button.dataset.documentId=reading.sourceId;
    this.resumeLabel(button,'继续阅读《'+reading.title+'》'+(reading.pdf?.page?' · 第 '+reading.pdf.page+' 页':''));
  }
  private async readLabels(): Promise<void> {
    this.readingWorkers++;
    try {
      while (!this.disposed && this.readingQueue.length && isWorkPageVisible(this.root)) {
        const id = this.readingQueue.pop()!;
        const book=this.readingButtons.get(id);
        if(book?.dataset.pageAction==='read-book'){
          const positions=this.bookPositions,sourceId=book.dataset.documentId!;
          positions.set(id,null);
          let position:string|null=null;
          try{position=await this.options.shelf?.bookPosition?.(id,sourceId)??null;}catch{/* Still allow opening the verified source. */}
          if(this.disposed||positions!==this.bookPositions)continue;
          positions.set(id,position);
          const button=this.readingButtons.get(id);
          if(button?.dataset.pageAction==='read-book'&&button.dataset.documentId===sourceId)this.paintBook(button,position);
          continue;
        }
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
        const hint = this.readingButtons.get(id)?.querySelector('[data-read-label]');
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
  private stopTags?:()=>void;
  dispose(): void {
    this.stopTags?.();
    this.closeProjectFilter?.();
    this.diary?.dispose();this.diary=undefined;
    this.stopProjectTasks();this.projectDrafts.clear();
    this.projectWindows.home.clear();this.projectWindows.works.clear();
    this.expandedRecent.clear();this.projectOverrides.clear();
    this.releaseProjectViews();
    this.releaseShelf();
    this.clearStatusFeedback();
    this.scenes?.release();
    this.homeCalendar?.unmount();this.homeCalendar?.setGroup(undefined);
    this.homeTodos?.dispose();
    this.focusPanel?.dispose();
    this.closeMaterialMap?.();
    this.disposed = true; this.closeBotRooms(); this.generation++;
    this.pdfPicker?.input.remove();this.pdfPicker=undefined;this.pdfRetry=undefined;
    this.epubPicker?.input.remove();this.epubPicker=undefined;this.epubRetry=undefined;
    delete this.root.dataset.workTasksId;delete this.root.dataset.modelChatWork;
    this.clearReadingQueue(); this.bookPositions.clear();this.readingProgress.clear();this.recentReadings.clear();this.homeResumes=undefined;
    this.taskGeneration++;if(this.taskTimer)clearTimeout(this.taskTimer);
    this.root.removeEventListener('click',this.click);this.root.removeEventListener('input',this.filter);this.root.removeEventListener('change',this.filter);
    this.root.removeEventListener('scroll',this.onPageScroll,true);
    this.parkedRows=undefined;this.snapshot=null;this.taskResult=null;
    this.taskGroup=undefined;this.taskTitles.clear();this.history=[];this.foldedGroups.clear();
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
    if(target.matches('select[data-material-class]')){
      if(event.type==='change')void this.changeMaterialClass(event.target as HTMLSelectElement);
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
    if(target.matches('select[data-inbox-group]')){
      if(event.type==='change'&&this.area==='inbox'&&!this.loading&&!this.pending){
        const list=target.closest<HTMLElement>('[data-inbox-projects]');
        if(!list)return;
        this.inboxGroup=target.value;
        this.inboxProjectLimit=workBatchSize;
        this.renderInboxProjects(list);
        list.querySelector<HTMLElement>('[data-inbox-group]')?.focus({preventScroll:true});
      }
      return;
    }
    if(target.matches('select[data-project-tag]')){
      if(event.type==='change'&&this.route.kind==='home'&&this.area==='works'&&!this.pending&&!this.loading){
        const category=categoryFilter(target.value);
        this.homeCalendar?.adopt({category});
        this.projectTasks?.setTag(category);
      }
      return;
    }
    if(target.matches('select[data-work-group-filter],select[data-project-group-filter]')){
      if(event.type==='change'&&this.route.kind==='home'){
        const selector=target.hasAttribute('data-project-group-filter')?'select[data-project-group-filter]':'select[data-work-group-filter]';
        if(this.loading || this.pending || target!==this.root.querySelector(selector)){
          target.value=this.group??'*';return;
        }
        if(this.area==='tasks'){
          if(!this.applyTaskScope(target.value==='*'?undefined:target.value))target.value=this.group??'*';
          return;
        }
        if(this.panelArea){
          if(!this.scenes?.canLeave()){target.value=this.group??'*';return;}
          this.scenes.release();
          this.selectGroup(target.value==='*'?undefined:target.value);
          this.renderScene();
          this.root.querySelector<HTMLElement>('[data-work-group-filter]')?.focus({preventScroll:true});
          return;
        }
        this.selectGroup(target.value==='*'?undefined:target.value);
        this.updateHomeResults();
      }
      return;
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
    if (this.route.kind === 'home') {
      this.updateHomeResults();
      return;
    }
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
      const message = documentId ? '关联文档标识无效，请在任务插件中核对。' : supplemental ? '尚未指定主文档，可在任务插件中选择。' : '没有关联文档，可在任务插件中为这项任务选择文档。';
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
    const collab = button('task-collab', intentLabel('文档协作', '编辑原文 · 工作对话'), attrs+' title="编辑原文 · 本项目的工作对话" aria-description="编辑原文 · 本项目的工作对话"');
    const reader = this.options.actions.openReader && this.readableMaterial(owner.row, documentId)
      ? button('task-read', intentLabel('阅读与笔记', '共享笔记 · 阅读问答'), attrs+' title="阅读原文、写笔记或提问" aria-description="阅读原文、写笔记或提问"') : '';
    const outside = this.options.actions.openReader && !reader ? '<small>Reader 可阅读本项目的原文和已引用的资料。</small>' : '';
    return documentRow(`<fieldset class="sac-task-document-actions" aria-label="打开关联文档"${this.pending ? ' disabled' : ''}>${collab}${reader}</fieldset>`) + outside;
  }
  private visibleTasks(): TaskList | null | undefined {
    return this.taskQuery.trim() ? this.taskResult : this.snapshot?.recentTasks;
  }
  private taskMarkup():string {
    if(this.taskLoading)return '<p role="status">正在搜索未完成任务…</p>';
    const result=this.visibleTasks();
    if(!result)return '<p>正在读取任务…</p>';
    if(result.kind==='unavailable'&&/未注册|未安装/.test(result.reason))return `<div class="sac-task-unavailable"><strong>关联已有任务</strong><p>安装或启用“任务笔记管理”后，可在这里选择任务。也可以先新建项目。</p>${button('refresh','启用后重试')}</div>`;
    if(result.kind==='unavailable')return this.taskQuery.trim()?`<p class="sac-page-error" role="alert">${esc(result.reason)} ${button('retry-task','重试任务搜索')}</p>`:errorMarkup(result.reason);
    const skipped = result.unverifiedCount ? `<p role="status">有 ${result.unverifiedCount} 条任务记录无法核实，请在任务插件中核对。</p>` : '';
    if(!result.value.length)return skipped || '<p>暂无匹配的未完成任务。</p>';
    const owners = this.taskOwners();
    return skipped+(this.taskQuery.trim()?'<p>搜索结果（最多 30 条）</p>':'')+result.value.map(task=>{
      const owner = owners.get(task.id);
      const work = owner && this.confirmedTask(task,owner) ? owner.row.record.value : null;
      return `<article class="sac-task-row"><div class="sac-task-title"><span aria-hidden="true">○</span><strong>${esc(task.title)}</strong></div>${work?`<small>项目 · ${esc(work.title)}</small>`:''}${this.taskDocumentActions(task,owner,false)}</article>`;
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
  private currentEntry(action: 'open-reader' | 'read-material' | 'read-pdf' | 'open-derived' | 'document' | 'task-collab' | 'task-read' | 'link' | RelationAction, attributes: DOMStringMap): () => boolean {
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
  private boundMaterial(target:HTMLButtonElement|HTMLSelectElement){
    const route=this.route,{workId,documentId,materialBinding}=target.dataset;
    if(route.kind!=='detail'||route.section!=='documents'||route.workId!==workId||!isValidDocumentRootId(documentId)||
       target.closest<HTMLElement>('[data-material-id]')?.dataset.materialId!==documentId)return;
    return this.snapshot?.works.find(work=>work.id===workId)?.materials?.value?.items.find(item=>
      item.workId===workId&&item.id===documentId&&this.materialBinding(item)===materialBinding);
  }

  private async changeMaterialClass(field:HTMLSelectElement){
    const next=field.value,route=this.route,save=this.options.actions.classifyMaterial;
    const snapshot=this.snapshot,row=this.boundMaterial(field);
    // Only a committed change writes. The label keeps the verified value until
    // the project catalog confirms the move, including on a failed write.
    field.value=field.dataset.materialClass!;
    if(!save||this.loading||this.pending||field.disabled||!isDocumentCategory(next)||!row?.classifiable||
       row.derived||row.kind==='root'||row.id===row.workId||field.value!==row.category||next===row.category)return;
    const current=()=>!this.disposed&&!this.loading&&this.route===route&&this.root.contains(field)&&
      this.snapshot===snapshot&&isWorkPageVisible(field);
    if(!current())return;
    this.setPending(true);
    try{
      await save(row.workId,row,next,current);
      if(!current())return;
      this.notice='';
      await this.refresh();
      if(!this.disposed&&this.route===route&&isWorkPageVisible(this.root))
        this.root.querySelector<HTMLElement>('[data-material-id="'+row.id+'"]:not([data-material-role])')?.focus();
    }catch(error){
      if(current())this.updateNotice(error instanceof Error?error.message:'未能保存分类，请重试。');
    }finally{this.setPending(false);}
  }

  private async materialAction(action:'open-derived'|'document'|'read-material'|'read-pdf',target:HTMLButtonElement):Promise<void>{
    const row=this.boundMaterial(target);
    if(!row)return;
    const workId=row.workId,current=this.currentEntry(action,target.dataset),actions=this.options.actions;
    if(!current())return;
    try{
      if(!actions.resolveMaterial)return;
      const map=await actions.resolveMaterial(workId,row,current);
      if(!current())return;
      if(action==='read-pdf'){
        if(!map&&row.category==='pdf'&&row.derived?.role==='reader-pdf')
          await actions.openPdfMaterial?.(workId,row.derived.sourceDocumentId,current,row.id);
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
    if((event.target as Element).closest('[data-diary-page]'))return;
    const target = (event.target as Element).closest<HTMLButtonElement>('button[data-page-action]');
    if (!target || this.disposed || target.matches(':disabled')) return;
    const action = target.dataset.pageAction, id = target.dataset.workId || '';
    if (!this.tasksEnabled && action?.split('-').includes('task')) return;
    if(action==='clear-search')return clearSearch(target);
    if(action==='today-note'){
      if(this.options.diary)this.openDiary({day:todayKey()});else this.options.actions.todayNote?.();return;
    }
    if(action==='toggle-focus'&&this.route.kind==='detail'&&this.route.workId===id){
      const panel=this.root.querySelector<HTMLElement>('section.sac-work-focus[data-focus-work]');
      if(!panel||panel.dataset.focusWork!==id)return;
      this.focusExpanded=panel.hidden?id:undefined;
      panel.hidden=!panel.hidden;
      target.setAttribute('aria-expanded',String(!panel.hidden));
      if(!panel.hidden)this.focusPanel?.paint();
      return;
    }
    if(action==='show-scope'){
      const list=target.parentElement?.querySelector<HTMLElement>('.sac-scope-list');
      if(!list)return;
      if(list.hasAttribute('popover')){list.hidePopover();return;}
      list.setAttribute('popover','auto');
      list.showPopover();
      target.setAttribute('aria-expanded','true');
      const release=positionMenu(target,list,()=>{
        if(list.matches(':popover-open'))list.hidePopover();
        else release();
      },245,360);
      list.onbeforetoggle=event=>{
        if((event as ToggleEvent).newState!=='closed')return;
        release();
        list.onbeforetoggle=null;
        queueMicrotask(()=>list.removeAttribute('popover'));
        list.removeAttribute('style');
        target.setAttribute('aria-expanded','false');
      };
      list.querySelector<HTMLElement>('[aria-pressed=true]')?.focus({preventScroll:true});
      return;
    }
    if(action==='expand-scope'||action==='more-scope'){
      const container=target.closest<HTMLElement>('.sac-nav-groups');
      if(!container||this.diary||this.loading)return;
      if(action==='more-scope')this.scopeLimit+=workBatchSize;
      else{
        this.openScope=this.openScope===target.value?undefined:target.value;
        this.scopeLimit=workBatchSize;
      }
      const list=target.closest<HTMLElement>('.sac-scope-list')!;
      const before=list.scrollTop,group=target.value;
      this.syncGroupFilter(container);
      list.scrollTop=before;
      Array.from(container.querySelectorAll<HTMLButtonElement>('[data-page-action=expand-scope]'))
        .find(b=>b.value===group)?.focus({preventScroll:true});
      return;
    }
    if(action==='pick-project'&&this.area==='tasks'&&this.route.kind==='home'){
      if(this.loading||this.pending||!this.snapshot||!target.hasAttribute('data-task-project-filter'))return;
      if(target.getAttribute('aria-expanded')==='true'){
        this.closeProjectFilter?.();
        return;
      }
      const snapshot=this.snapshot;
      this.closeProjectFilter=openTaskProjectFilter(target,snapshot.works,this.taskGroup,this.hideCompleted,(name,id,unassigned)=>{
        if(!target.isConnected||this.snapshot!==snapshot||this.loading||this.pending||this.area!=='tasks')return;
        this.applyTaskScope(name,id,unassigned);
      },()=>{this.closeProjectFilter=undefined;},this.scenes?.projectCounts,this.tasksUnassigned);
      return;
    }
    if(action==='filter-group'){
      if(this.loading||this.pending||!target.closest('.sac-nav-groups'))return;
      const value=target.value==='*'?undefined:target.value;
      if(this.diary){
        void this.leaveDiary(()=>{
          // Only change the filter after the editor has allowed navigation.
          if(this.route.kind!=='home')this.navigate('works');
          this.query='';this.status=this.preferredStatus;this.limit=workBatchSize;
          this.selectGroup(value);
          if(this.root.querySelector('[data-diary-page]'))this.navigate('works');
          else if(!this.loading)this.updateHomeResults();
        });
        return;
      }
      if(this.route.kind!=='home')return;
      target.closest<HTMLElement>('.sac-scope-list[popover]')?.hidePopover();
      const id=target.dataset.scopeWork;
      if(id&&!this.snapshot?.works.some(row=>row.id===id&&groupOf(row)===value))return;
      // In Projects a named row is a destination. Tasks and Calendar use the
      // same tree to narrow the current view without abandoning its draft.
      if(id&&this.area==='works'){
        this.show({kind:'detail',workId:id});return;
      }
      if(this.area==='tasks'){
        if(!this.applyTaskScope(value,id,target.hasAttribute('data-unassigned')))return;
      }else if(value===this.group&&id===this.scopeWork)return;
      else if(this.panelArea){
        if(!this.scenes?.canLeave())return;
        this.scenes.release();
        this.selectGroup(value,id);
        this.renderScene();
      }else{
        this.selectGroup(value,id);
        this.updateHomeResults();
      }
      const compact=this.root.querySelector<HTMLElement>('[data-page-action=show-scope]');
      const active=compact?.offsetWidth?compact:this.root.querySelector<HTMLElement>('.sac-nav-groups [aria-pressed=true]');
      active?.focus({preventScroll:true});
      active?.scrollIntoView?.({block:'nearest',inline:'nearest'});
      return;
    }
    if(action==='project-view'){
      if(!this.canTimeline||this.route.kind!=='home'||this.area!=='works'||this.pending||this.loading)return;
      const next=target.dataset.view==='timeline';
      if(next===this.timelineMode)return;
      this.timelineMode=next;
      const tags=this.root.querySelector<HTMLElement>('[data-project-tag]');
      if(next&&tags)tags.hidden=true;
      for(const el of this.root.querySelectorAll<HTMLElement>('.sac-time-switch button'))el.setAttribute('aria-pressed',String(el===target));
      this.updateHomeResults(false);
      return;
    }
    if(action==='navigate'&&isArea(target.dataset.area)){
      this.navigate(target.dataset.area);return;
    }
    if(action==='todos'&&this.scenes&&this.homeTodos&&this.route.kind==='home'&&this.area==='home'&&target.closest('[data-home-todos]')){
      if(this.pending)return;
      this.scenes.showTaskList(this.homeTodos.listView);
      this.navigate('tasks');return;
    }
    if(action==='jump-works'&&this.route.kind==='home'){
      const header=this.root.querySelector<HTMLElement>('.sac-home-main .sac-page-header');
      header?.scrollIntoView?.({block:'start',inline:'nearest'});
      header?.querySelector<HTMLElement>('[data-work-search],[data-page-action=create]')?.focus({preventScroll:true});
      return;
    }
    if(action==='clear-todo-category'&&this.route.kind==='home'){
      this.homeCalendar?.setCategory();
      this.root.querySelector<HTMLElement>('[data-todo-view][aria-pressed=true]')?.focus({preventScroll:true});
      return;
    }
    if(action==='todo-source'&&this.homeCalendar?.ignore(event as MouseEvent))return;
    if((action==='todo-focus'||action==='todo-toggle'||action==='todo-undo')&&(event as MouseEvent).detail>1)return;
    if(this.route.kind==='home' && (action==='add-todo'||action==='work-todos'||action==='toggle-project-todos') && target.closest('[data-work-card]')){
      const card=target.closest<HTMLElement>('[data-work-card]');
      if(this.loading||this.pending||!isWorkPageVisible(this.root)||!this.root.contains(card)||
         card?.dataset.workCard!==id||!isValidDocumentRootId(id)||
         !this.snapshot?.works.some(row=>row.id===id&&row.record.value?.id===id))return;
      if(action==='toggle-project-todos'||action==='add-todo'){
        if(!this.toggleProjectTasks(card,id,action==='add-todo'))return;
        if(action==='add-todo'&&!this.projectTasks?.compose(id))this.options.actions.addTodo?.(id);
      }
      else if(this.options.actions.todos)this.options.actions.todos(id);
      else this.options.homeTodos?.open({workId:id,workNames:this.workNames()});
      return;
    }
    if(this.route.kind==='home' && (action==='work-todos'||action==='quick-todos'||target.closest('[data-home-todos]')) && this.homeTodos?.handle(target))return;
    if(action==='calendar'){
      this.options.actions.calendar?.();
      return;
    }
    if(action==='open-sidebar'){this.options.actions.openSidebar?.();return;}
    if(action==='inbox-next'&&this.area==='inbox'){
      const list=target.closest<HTMLElement>('[data-inbox-projects]');
      if(!list||this.loading)return;
      const start=this.inboxProjectLimit;
      this.inboxProjectLimit+=workBatchSize;
      this.renderInboxProjects(list);
      list.querySelectorAll<HTMLElement>('[data-inbox-project]')[start]?.focus();
      return;
    }
    if(action==='shortcuts'){this.options.actions.shortcuts?.();return;}
    if(action==='todos'){
      this.options.actions.todos?.(this.route.kind==='detail'?this.route.workId:undefined);
      return;
    }
    if (action === 'back') {
      const leaving=this.route;
      const previous=this.history.pop();this.route=previous?.route||{kind:'home'};this.query=previous?.query||'';this.group=previous?.group;this.scopeWork=previous?.scopeWork;this.status=previous?.status??this.preferredStatus;
      this.area=previous?.area??'home';
      this.limit = previous?.limit ?? workBatchSize;
      this.returnScroll = this.route.kind === 'detail' ? undefined : previous?.scroll;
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
    if(action==='toggle-group'&&this.route.kind==='home'){
      const key=target.dataset.group;
      if(key===undefined||this.query.trim()||this.group!==undefined||this.loading)return;
      if(this.foldedGroups.has(key))this.foldedGroups.delete(key);else this.foldedGroups.add(key);
      this.updateHomeResults(false);
      Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-page-action=toggle-group]'))
        .find(button=>button.dataset.group===key)?.focus({preventScroll:true});
      return;
    }
    if(action==='add-todo'&&this.route.kind==='detail'&&this.route.workId===id){
      if(!this.pending&&this.displayedFocusWork()===id&&isValidDocumentRootId(id)){
        if(!this.projectTasks&&this.options.projectService&&this.route.section!=='tasks')this.refreshProjectTasks(true);
        if(!this.projectTasks?.compose(id))this.options.actions.addTodo?.(id);
      }
      return;
    }
    if(action==='work-tags'){void this.changeTags(target,id);return;}
    if(action==='edit-period'){
      this.changePeriod(target,id);return;
    }
    if(action==='project-color'){
      const {route,snapshot}=this,colors=this.options.projectColors;
      const work=snapshot?.works.find(row=>row.id===id)?.record.value;
      if(!colors||!work||!isValidDocumentRootId(id)||work.id!==id||
        !(route.kind==='home'&&target.closest<HTMLElement>('[data-work-card]')?.dataset.workCard===id||
          route.kind==='detail'&&route.workId===id&&target.closest<HTMLElement>('[data-workspace-screen]')?.dataset.workspaceScreen===id))return;
      const current=()=>!this.disposed&&!this.pending&&!this.loading&&this.route===route&&this.snapshot===snapshot&&
        this.root.contains(target)&&target.dataset.workId===id&&isWorkPageVisible(this.root);
      if(current())chooseProjectColor(target,id,work.title,colors,current);
      return;
    }
    if(action==='work-group'){
      this.chooseGroup(target,id);
      return;
    }
    if(action==='toggle-summaries'&&this.route.kind==='home'&&this.area==='works'){
      if(this.pending||this.loading||this.timelineMode)return;
      const hosts=Array.from(this.root.querySelectorAll<HTMLElement>('[data-home-work-results] div[data-project-summary]'));
      const expanded=target.dataset.expand==='true';
      if(!hosts.length||this.projectTasks&&!this.projectTasks.setAllExpanded(hosts,expanded))return;
      this.compactProjects=!expanded;
      if(this.options.projectVisibility)this.options.projectVisibility.compact=!expanded;
      this.projectOverrides.clear();
      for(const host of hosts){
        host.hidden=!expanded;
        this.paintProjectExpansion(host.closest<HTMLElement>('[data-work-card]')!,expanded);
      }
      if(!this.projectTasks&&expanded)this.refreshProjectTasks();
      this.syncSummaryAction();
      return;
    }
    if(action==='show-books'&&this.route.kind==='home'&&this.options.projectVisibility){
      if(this.pending||this.loading)return;
      this.options.projectVisibility.showBooks=this.hideBooks;
      target.setAttribute('aria-checked',String(!this.hideBooks));
      const groups=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(groups)this.syncGroupFilter(groups);
      this.updateHomeResults(true,true);
      return;
    }
    if(action==='hide-completed'&&this.route.kind==='home'&&this.options.projectVisibility){
      this.options.projectVisibility.hidden=!this.hideCompleted;
      target.setAttribute('aria-checked',String(this.hideCompleted));
      if(this.hideCompleted&&this.status==='completed')this.chooseStatus('active');
      this.syncTaskGroup();
      const groups=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(groups)this.syncGroupFilter(groups);
      this.updateHomeResults();
      return;
    }
    if (action === 'home-filter' && this.route.kind === 'home') {
      const status = target.dataset.homeStatus as typeof this.status | undefined;
      if (!status || !Object.hasOwn(homeStatusLabels, status) || status === this.status) return;
      this.chooseStatus(status);
      const groups=this.area==='works'&&this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(groups)this.syncGroupFilter(groups);
      this.updateHomeResults();
      return;
    }
    if (action === 'show-more' && this.route.kind === 'home') {
      this.showMoreWorks(target);
      return;
    }
    if (action === 'clear-filters' && this.route.kind === 'home') {
      this.chooseStatus('all');
      const groups=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(groups)this.syncGroupFilter(groups);
      this.query = '';
      this.foldedGroups.clear();
      this.selectGroup();
      const input = this.root.querySelector<HTMLInputElement>('[data-work-search]');
      if (input) input.value = '';
      this.updateHomeResults();
      input?.focus();
      return;
    }
    if (action === 'link-list' && this.context && this.route.kind === 'home') {
      this.show({kind:'list', mode:'link'}, {action});
      return;
    }
    if(action==='project-docs'||action==='project-todos'){
      const recent=action==='project-docs'&&this.area==='home'&&this.scenes&&target.closest('.sac-resume-list');
      if(this.route.kind!=='home'||(this.area!=='works'&&!recent)||this.pending||this.loading||
          target.closest<HTMLElement>('[data-work-card]')?.dataset.workCard!==id||!isValidDocumentRootId(id)||
          !this.snapshot?.works.some(row=>row.id===id&&row.record.value?.id===id))return;
      this.show({kind:'detail',workId:id,section:action==='project-docs'?'documents':'tasks'});
      return;
    }
    if (action === 'detail') { this.show({kind:'detail',workId:id});return; }
    if (action === 'work-settings') {
      if(this.route.kind==='detail'&&this.route.workId===id&&this.route.section!=='settings'){
        this.show(workPlanRoute(id));
        this.root.querySelector<HTMLElement>('.sac-page-tabs [aria-current]')?.focus({preventScroll:true});
      }
      return;
    }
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
      // The former settings deep link is now a peer tab. Only consume the
      // extra history entry made by that tab, never a cross-workspace jump.
      const previous=this.history.at(-1)?.route;
      if(this.route.section==='settings'&&previous?.kind==='detail'&&previous.workId===this.route.workId&&previous.section!=='settings')this.history.pop();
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
    if (action === 'undo-status') { this.undoStatus(target); return; }
    if(action==='review-open'){
      const route=this.route,work=this.snapshot?.works.find(row=>row.id===id)?.record.value;
      const current=()=>!this.disposed&&this.route===route&&this.root.contains(target)&&
        target.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject===id&&isWorkPageVisible(this.root);
      if(work?.id===id&&work.status==='completed'&&current())void this.changeWorkStatus(work,'completed',current,target);
      return;
    }
    if (action === 'set-status') {
      const route = this.route, work = this.snapshot?.works.find(row => row.id === id)?.record.value;
      const next = target.dataset.nextStatus;
      if (!work || work.id !== id || !next || !Object.hasOwn(statuses,next)) { this.updateNotice('请刷新后重新选择项目状态'); return; }
      const current = () => !this.disposed && this.route === route && route.kind === 'detail' && route.workId === id
        && route.section === 'settings' && target.closest<HTMLElement>('[data-workspace-settings]')?.dataset.workspaceSettings === id
        && this.root.contains(target) && isWorkPageVisible(this.root);
      void this.changeWorkStatus(work, next as WorkStatus, current, target);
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
      if ((action==='open-derived'||action==='document'||action==='read-material'||action==='read-pdf')&&
          (this.options.catalog.hasMaterialCatalog||target.dataset.materialBinding)){
        await this.materialAction(action,target);
      }
      else if (action === 'enter') await actions.enter(id);
      else if(action==='resume-chat'){
        if(!this.scenes||this.route.kind!=='home'||this.area!=='home'||this.loading||
           target.closest<HTMLElement>('[data-work-card]')?.dataset.workCard!==id||!isWorkPageVisible(target))return;
        const row=this.snapshot?.works.find(work=>work.id===id),link=row&&this.homeChat(row);
        if(link)await actions.openChat?.(id,link);
      }
      else if(action==='read-book'){
        const route=this.route,source=target.dataset.documentId;
        const current=()=>{
          const row=this.snapshot?.works.find(w=>w.id===id);
          return !!source&&!!row&&row.record.value?.bookSourceId===source&&!!this.homeMaterial(row,source,true)&&
            !this.disposed&&!this.loading&&this.route===route&&this.root.contains(target)&&isWorkPageVisible(target)&&
            (route.kind==='detail'?route.workId===id:route.kind==='home'&&target.closest<HTMLElement>('[data-work-card]')?.dataset.workCard===id);
        };
        if(source&&current())await this.options.shelf?.readBook?.(id,source,current);
      }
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
      else if (action === 'create'||action==='create-existing') {
        const mode=action==='create-existing'?'current':'blank';
        if(this.options.actions.setGroup)await actions.create(this.context,mode,{names:groupsOf(this.snapshot?.works??[]),selected:this.group});
        else await actions.create(this.context,mode);
      }
      else if(action==='create-task'){const route=this.route;await actions.createTask?.(route.kind==='detail'?route.workId:undefined,this.context,()=>!this.disposed&&this.route===route);}
      else if(action==='link-task'){const route=this.route;const completed=await actions.linkTask?.(id,()=>!this.disposed&&this.route===route);if(completed!==false&&!this.disposed&&this.route===route)await this.refresh();}
      else if (action === 'add-goal') {
        const work=this.snapshot?.works.find(row=>row.id===id)?.record.value;
        if(work?.id===id && this.route.kind==='detail' && this.route.section==='settings' && this.route.workId===id)
          await actions.addGoal?.(id,work.goal,work.title);
      }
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
      else if(action==='session'){
        const row=this.snapshot?.works.find(row=>row.id===id);
        const choice=row&&sessionChoices(id,row.chats.value||[]).find(item=>sessionKey(item)===target.dataset.sessionKey);
        if(choice)await actions.openChat?.(id,choice.link);
      }
      else if (action === 'chat') { const link=this.snapshot?.works.find(row=>row.id===id)?.chats.value?.[Number(target.dataset.index)];if(link)await actions.openChat?.(id,link); }
    });
  };
  private updateNotice(message:string):void {
    this.clearStatusFeedback();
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
    for (const field of this.root.querySelectorAll<HTMLSelectElement|HTMLButtonElement>('[data-material-class],[data-quick-work-status],[data-page-action=set-status],[data-page-action=work-group],[data-page-action=work-tags],[data-page-action=edit-period],[data-page-action=add-goal],[data-page-action=add-todo],[data-page-action=toggle-project-todos],[data-page-action=toggle-summaries]')) field.disabled = pending || this.loading;
    // The fieldset blocks a second gesture without revoking the selected button's own eligibility.
    for(const group of this.root.querySelectorAll<HTMLFieldSetElement>('fieldset.sac-task-document-actions'))group.disabled=pending;
  }
  private ownsMetadata(trigger:HTMLElement,id:string){
    const route=this.route;
    return route.kind==='detail'&&route.workId===id&&
      trigger.closest<HTMLElement>('[data-workspace-screen]')?.dataset.workspaceScreen===id&&
      (route.section==='settings'?trigger.closest<HTMLElement>('[data-workspace-settings]')?.dataset.workspaceSettings===id:
        trigger.closest<HTMLElement>('[data-work-meta]')?.dataset.workMeta===id);
  }
  private patchMetadata(snapshot:CatalogSnapshot,id:string,patch:Partial<Pick<WorkRecord,'group'|'period'|'tags'>>){
    for(const rows of [snapshot.works,snapshot.continueWorks]){
      const row=rows.find(item=>item.id===id);
      if(row?.record.value?.id===id)row.record={value:{...row.record.value,...patch}};
    }
    // Keep the active pane, drafts, scroll position and task projection intact.
    const header=this.root.querySelector<HTMLElement>('[data-work-meta="'+id+'"]');
    if(header){
      const work=snapshot.works.find(row=>row.id===id)?.record.value;
      if(work)header.innerHTML=this.metadataControls(work);
    }else if(this.route.kind==='detail'&&this.route.section==='settings')this.render();
  }
  private async changeTags(trigger:HTMLButtonElement,id:string){
    const {route,snapshot}=this,write=this.options.actions.setTags;
    const work=snapshot?.works.find(row=>row.id===id)?.record.value;
    if(!snapshot||!write||!work||work.id!==id||this.pending||this.loading||!isValidDocumentRootId(id)||!this.ownsMetadata(trigger,id))return;
    const current=()=>!this.disposed&&this.route===route&&snapshot===this.snapshot&&!this.loading&&
      this.root.contains(trigger)&&isWorkPageVisible(this.root)&&trigger.dataset.workId===id&&this.ownsMetadata(trigger,id);
    const colors=this.options.homeCalendar?.taskColors;
    let names:Set<string>|undefined;
    try{
      names=new Set<string>(colors?await colors.directory():defaultCategories);
      if(!colors)for(const row of snapshot.works)for(const name of row.record.value?.tags??[])names.add(name);
    }catch{/* Keep editing available without suggesting unverified names. */}
    if(!current()||this.pending||this.root.querySelector('.sac-tags-dialog'))return;
    editWorkTags(trigger,work.title,work.tags??[],names,async next=>{
      if(!current()||this.pending)throw Error('项目已变化，请刷新后再修改标签。');
      this.setPending(true);
      try{
        await write(id,next,work.tags,current);
        if(this.disposed||this.route!==route||snapshot!==this.snapshot||this.loading)return;
        this.patchMetadata(snapshot,id,{tags:next.length?next:undefined});
        return isWorkPageVisible(this.root)?this.root.querySelector<HTMLElement>('[data-page-action=work-tags]'):null;
      }finally{this.setPending(false);}
    },colors?.canManage?()=>openTaskColors(trigger,colors,[],work.tags?.[0]):undefined);
  }
  private changePeriod(trigger:HTMLButtonElement,id:string){
    const {route,snapshot}=this,write=this.options.actions.setPeriod;
    const work=snapshot?.works.find(row=>row.id===id)?.record.value;
    if(!snapshot||!write||!work||work.id!==id||this.pending||this.loading||!isValidDocumentRootId(id)||
       !(this.timeline?.owns(trigger,id)||this.ownsMetadata(trigger,id)))return;
    const expected=work.period;
    const current=()=>!this.disposed&&this.route===route&&snapshot===this.snapshot&&!this.loading&&
      this.root.contains(trigger)&&isWorkPageVisible(this.root)&&trigger.dataset.workId===id;
    editPeriod(trigger,work.title,expected,async next=>{
      if(!current()||this.pending)throw Error('项目已变化，请刷新后再修改日期。');
      this.setPending(true);
      try{
        await write(id,next,expected,current);
        // A tab may become hidden during the kernel write. Apply its verified result
        // to the same snapshot without taking focus from the user's new tab.
        if(this.disposed||this.route!==route||snapshot!==this.snapshot||this.loading)return;
        const onTrack=this.timeline?.owns(trigger,id);
        this.patchMetadata(snapshot,id,{period:next});
        this.timeline?.updatePeriod(id,next);
        if(onTrack&&isWorkPageVisible(this.root))return this.root.querySelector<HTMLElement>(`[data-time-project="${id}"] [data-page-action=edit-period]`);
        return isWorkPageVisible(this.root)?this.root.querySelector<HTMLElement>(`[data-page-action=edit-period][data-work-id="${id}"]`):null;
      }finally{this.setPending(false);}
    });
  }
  private chooseGroup(trigger:HTMLButtonElement,id:string){
    const write=this.options.actions.setGroup;
    const snapshot=this.snapshot,route=this.route;
    if(!write||!snapshot||this.pending||this.loading||!isValidDocumentRootId(id)||
      !(route.kind==='home'&&trigger.closest<HTMLElement>('[data-work-card]')?.dataset.workCard===id||
        this.ownsMetadata(trigger,id)))return;
    const row=snapshot.works.find(w=>w.id===id),work=row?.record.value;
    if(!work||work.id!==id)return;
    const expected=work.group;
    const current=()=>!this.disposed&&this.route===route&&snapshot===this.snapshot&&!this.loading&&
      this.root.contains(trigger)&&isWorkPageVisible(this.root)&&trigger.dataset.workId===id;
    chooseWorkGroup(trigger,work.title,expected,groupsOf(snapshot.works),async next=>{
      if(!current()||this.pending)throw Error('请刷新后再调整分组。');
      this.setPending(true);
      try{
        await write(id,next,expected,current);
        // A tab may become hidden during the kernel write. Apply its verified result
        // to the same snapshot without taking focus from the user's new tab.
        if(this.disposed||this.route!==route||snapshot!==this.snapshot||this.loading)return;
        // Only a change to the active membership needs a new task projection.
        // Never widen an emptied group silently to the whole workspace list.
        this.patchMetadata(snapshot,id,{group:next||undefined});
        if(this.newWorkId===id)this.newWorkId=undefined;
        this.foldedGroups.delete(next);
        if(route.kind==='detail'){
          if(this.group!==undefined)this.syncTaskGroup();
          return isWorkPageVisible(this.root)?this.root.querySelector<HTMLElement>('[data-page-action=work-group]'):null;
        }
        if(this.group!==undefined&&this.syncTaskGroup())this.refreshHomeTodos(false,true);
        const selector=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
        if(selector)this.syncGroupFilter(selector);
        this.updateHomeResults(false);
        const target=this.root.querySelector<HTMLElement>('[data-page-action=work-group][data-work-id="'+id+'"]');
        const fallback=selector&&!selector.hidden?selector:this.root.querySelector<HTMLElement>('[data-work-search]');
        this.updateNotice(target?'':'「'+work.title+'」'+(next?'已移至「'+next+'」':'已移出分组'));
        return isWorkPageVisible(this.root)?target??fallback:null;
      }finally{this.setPending(false);}
    });
  }
  private renderInboxProjects(list:HTMLElement){
    if(this.loading){
      list.innerHTML='<span class="sac-nav-caption">正在读取项目…</span>';return;
    }
    // This picker is local to the drop targets. Do not remount the inbox
    // or change the group selected in Tasks, Calendar and Projects.
    const group=this.inboxGroup??this.group??'*';
    const counts=new Map<string,number>();
    let total=0,available=0,rows='';
    for(const row of this.snapshot?.works??[]){
      const work=row.record.value;
      if(!work||work.id!==row.id||!isValidDocumentRootId(row.id)||this.hideCompleted&&work.status==='completed')continue;
      const name=groupOf(row)??'';
      counts.set(name,(counts.get(name)??0)+1);
      available++;
      if(group!=='*'&&name!==group)continue;
      if(++total>this.inboxProjectLimit)continue;
      const title=esc(work.title);
      rows+=button('detail','<i aria-hidden="true"></i><span>'+title+'</span>',
        'data-inbox-project data-work-id="'+row.id+'" title="'+title+' · 点击进入项目，拖入任务以分配"'+projectStyle(row.id));
    }
    const more=total-this.inboxProjectLimit;
    if(more>0)rows+=button('inbox-next','再显示 '+Math.min(more,workBatchSize)+' 个项目');
    const failed=!this.snapshot||!!this.snapshot.error;
    const text=failed?'项目暂不可用':group!=='*'?'该分组暂无项目':
      this.hideCompleted&&this.snapshot?.works.length?'已隐藏已完成项目':'暂无项目';
    if(group!=='*'&&!counts.has(group))counts.set(group,0);
    const groups=sortedGroups(new Set([...counts.keys()].filter(Boolean)));
    if(counts.has(''))groups.push('');
    const picker=groups.length>1||group!=='*'?'<select data-inbox-group aria-label="按分组筛选可分配的项目" title="仅筛选下方项目">'+
      ['*',...groups].map(key=>'<option value="'+esc(key)+'"'+(key===group?' selected':'')+'>'+
        (key==='*'?'全部分组':esc(key||'未分组'))+'（'+(key==='*'?available:counts.get(key))+' 个项目）</option>').join('')+'</select>':'';
    list.innerHTML='<div data-inbox-heading><span>分配到项目</span><small>'+(picker?'拖入任务':total+' 个项目')+'</small>'+picker+'</div>'+
      '<div data-inbox-targets>'+(total?rows:'<span class="sac-nav-caption">'+text+'</span>'+
        (failed?button('refresh','重新读取项目'):group==='*'?button('navigate','查看项目','data-area="works"'):''))+'</div>';
  }
  private syncGroupFilter(select:HTMLElement,diaryGroups?:readonly string[]){
    if(select.hasAttribute('data-inbox-projects')){this.renderInboxProjects(select);return;}
    const rows=this.snapshot?.works??[];
    const projectList=this.area==='works'&&!this.diary;
    const narrow=this.hideCompleted&&!diaryGroups;
    const visible=projectList?this.byStatus(this.hideBooks?rows.filter(row=>this.visibleProject(row)):rows):
      narrow?rows.filter(row=>row.record.value?.status!=='completed'):rows;
    const names=diaryGroups?sortedGroups(new Set(diaryGroups.filter(Boolean))):groupsOf(visible);
    if(!diaryGroups&&!narrow&&(!projectList||this.status==='all'&&!this.hideBooks)&&this.foldedGroups.size&&!this.loading){
      const seen=new Set([...names,'']);
      for(const name of this.foldedGroups)if(!seen.has(name))this.foldedGroups.delete(name);
    }
    if(this.group&&!names.includes(this.group))names.push(this.group);
    select.hidden=!names.length&&this.group===undefined&&(!select.classList.contains('sac-nav-groups')||!visible.some(row=>row.record.value));
    if(select.classList.contains('sac-nav-groups')){
      const picker=this.root.querySelector<HTMLSelectElement>('[data-project-group-filter]');
      if(picker){
        picker.hidden=select.hidden;
        this.fillGroupChoices(picker,names);
      }
      if(select.hidden){select.replaceChildren();return;}
      const counts=new Map<string,number>();
      let total=0;
      for(const row of diaryGroups??visible){
        const name=typeof row==='string'?row:groupOf(row);
        if(name===undefined)continue;
        total++;counts.set(name,(counts.get(name)??0)+1);
      }
      const keys=['*',...names];
      if(counts.has('')||this.group==='')keys.push('');
      const expanded=this.diary?undefined:this.openScope;
      let members='',seen=0;
      if(expanded!==undefined)for(const row of visible){
        if(groupOf(row)!==expanded||!row.record.value||!isValidDocumentRootId(row.id))continue;
        if(++seen>this.scopeLimit&&row.id!==this.scopeWork)continue;
        const title=esc(row.record.value.title);
        members+=button('filter-group','<span>'+title+'</span>',
          'value="'+esc(expanded)+'" data-scope-work="'+row.id+'" aria-pressed="'+(this.scopeWork===row.id)+'" title="'+title+'"'+projectStyle(row.id));
      }
      if(seen>this.scopeLimit)members+=button('more-scope','更多项目','value="'+esc(expanded!)+'"');
      const tasks=this.area==='tasks'&&!this.diary;
      const caption=tasks?'按项目筛选任务':projectList&&this.status!=='all'?'项目范围 · '+homeStatusLabels[this.status]:'项目范围';
      const markup='<span class="sac-nav-caption">'+caption+'</span>'+keys.map(key=>{
        const label=esc(key==='*'?(this.area==='works'||this.diary||tasks?'全部项目':'全部任务'):key||'未分组');
        const count=key==='*'?total:counts.get(key)??0;
        const active=!(tasks&&this.tasksUnassigned)&&(this.group??'*')===key&&(!this.scopeWork||expanded!==key);
        const pick=button('filter-group','<span>'+label+'</span><small>'+count+' 个项目</small>',
          'value="'+esc(key)+'" aria-pressed="'+active+'" title="'+label+' · '+count+' 个项目"'+(this.loading?' disabled':''));
        if(key==='*'&&tasks)return pick+button('filter-group','<span>收集箱（未分配）</span>',
          'value="*" data-unassigned aria-pressed="'+this.tasksUnassigned+'"'+(this.loading?' disabled':''));
        if(key==='*'||this.diary||!count)return pick;
        return '<div class="sac-scope-row">'+button('expand-scope',expanded===key?'⌄':'›',
          'value="'+esc(key)+'" aria-label="展开或收起「'+label+'」项目" aria-expanded="'+(expanded===key)+'"')+pick+'</div>'+
          (expanded===key?members:'');
      }).join('');
      let list=select.querySelector<HTMLElement>('.sac-scope-list');
      if(!list){
        select.innerHTML=button('show-scope','<span></span>⌄','aria-expanded="false" aria-haspopup="true" aria-label="选择项目范围"')+
          '<div class="sac-scope-list"></div>';
        list=select.querySelector<HTMLElement>('.sac-scope-list')!;
      }
      list.innerHTML=markup;
      const current=this.scopeWork?visible.find(row=>row.id===this.scopeWork)?.record.value?.title:undefined;
      select.querySelector<HTMLElement>('[data-page-action=show-scope] span')!.textContent=
        current||(tasks&&this.tasksUnassigned?'收集箱（未分配）':this.group===undefined?'项目范围':this.group||'未分组');
      return;
    }
    this.fillGroupChoices(select as HTMLSelectElement,names);
  }
  private fillGroupChoices(select:HTMLSelectElement,names:string[]){
    select.disabled=this.loading;
    select.toggleAttribute('data-selected',this.group!==undefined);
    select.title='筛选项目、日历和任务 · '+(this.group===undefined?'全部分组':this.group||'未分组');
    const ungrouped=this.group===''||this.snapshot?.works.some(row=>groupOf(row)==='');
    select.innerHTML=select.hidden?'':['*',...names,...ungrouped?['']:[]].map(key=>'<option value="'+esc(key)+'"'+
      ((this.group??'*')===key?' selected':'')+'>'+(key==='*'?'全部分组':esc(key||'未分组'))+'</option>').join('');
  }
  private chooseQuickStatus(field: HTMLSelectElement): void {
    const route = this.route, id = field.dataset.workId, expected = field.dataset.currentStatus;
    const next = field.value;
    if (expected) field.value = expected;
    if (this.pending || field.disabled || !id || !expected || next === expected || !Object.hasOwn(statuses, next)) return;
    const owner = field.closest<HTMLElement>('[data-work-card], [data-workspace-screen], [data-workspace-settings]');
    const current = () => !this.disposed && this.route === route && !this.loading && this.root.contains(field) && owner?.contains(field) === true
      && field.dataset.workId === id && (owner?.dataset.workCard ?? owner?.dataset.workspaceScreen ?? owner?.dataset.workspaceSettings) === id
      && (route.kind !== 'detail' || route.workId === id) && (route.kind !== 'list' || route.mode !== 'link')
      && isWorkPageVisible(this.root);
    const work = this.snapshot?.works.find(row => row.id === id)?.record.value;
    if (!current() || !work || work.id !== id) return;
    if (work.status !== expected) { this.updateNotice('项目状态已变化，请刷新后重新选择。'); return; }
    void this.changeWorkStatus(work, next as WorkStatus, current, field);
  }
  private clearStatusFeedback(): void {
    const feedback = this.statusFeedback;
    if (!feedback) return;
    this.statusFeedback = undefined;
    clearTimeout(feedback.timer);
    feedback.node.remove();
  }
  private showStatusFeedback(work: WorkRecord, before?: WorkStatus,items?:NativeTodo[],note?:string): void {
    const host = this.root.querySelector(this.route.kind === 'home' ? '.sac-home-main' : '.sac-page-inner');
    if (!host) return;
    this.clearStatusFeedback();
    const doc = this.root.ownerDocument, node = doc.createElement('p');
    node.className = 'sac-page-notice sac-status-feedback';
    node.dataset.pageNotice = '';
    node.setAttribute('role','status');
    node.setAttribute('aria-live','polite');
    const message = doc.createElement('span');
    message.textContent = note??work.title;
    const action = doc.createElement('b');
    action.textContent = (before ? '已改为' : '已恢复为')+statuses[work.status]+(items?.length?' · '+items.length+' 项任务':'');
    node.append(message);if(!note)node.append(action);
    const timer = setTimeout(() => this.clearStatusFeedback(), before ? 12000 : 3500);
    this.statusFeedback = {node,timer};
    if (before) {
      const undo = doc.createElement('button');
      undo.type = 'button';
      undo.dataset.pageAction = 'undo-status';
      undo.dataset.workId = work.id;
      undo.textContent = '撤销';
      undo.setAttribute('aria-label','撤销，将「'+work.title+'」恢复为'+statuses[before]);
      node.append(undo);
      this.statusFeedback.undo = {button:undo,id:work.id,before,after:work.status,items};
    }
    host.append(node);
  }
  private undoStatus(target: HTMLButtonElement): void {
    const undo = this.statusFeedback?.undo;
    if (!undo || undo.button !== target || target.dataset.workId !== undo.id || !this.root.contains(target)) return;
    const work = this.snapshot?.works.find(row => row.id === undo.id)?.record.value;
    if (!work || work.id !== undo.id || work.status !== undo.after) {
      this.updateNotice('项目状态已变化，请刷新后核对。');
      return;
    }
    // The original row may have disappeared under the active filter.
    // Consume this button now, then use the saved status as the write guard.
    const route = this.route, generation = this.generation;
    const current = () => !this.disposed && this.route === route && this.generation === generation
      && !this.loading && isWorkPageVisible(this.root);
    void this.changeWorkStatus(work, undo.before, current, target, true,undo.items);
  }
  private async changeWorkStatus(work: WorkRecord, next: WorkStatus, current: () => boolean,
    trigger: HTMLSelectElement | HTMLButtonElement, undo = false,restore?:NativeTodo[]): Promise<void> {
    const write = this.options.actions.setStatus, snapshot = this.snapshot;
    const {id,status:before} = work;
    const reconcile=next===before&&before==='completed'&&trigger.dataset.pageAction==='review-open';
    if (!write || !snapshot || this.pending || this.loading || !current() || next===before&&!reconcile ||
        !isValidDocumentRootId(id) || !Object.hasOwn(statuses,before)) return;
    const route = this.route, doc = this.root.ownerDocument, generation = this.generation;
    // A new search can replace the card while the write is already committed.
    // Keep updating the same catalog, never a replacement page or newer reload.
    const samePage = () => !this.disposed && this.route === route && this.generation === generation &&
      this.snapshot === snapshot && isWorkPageVisible(this.root);
    // A themed select can focus an option until change finishes.
    const restoreFocus = trigger.contains(doc.activeElement);
    let refreshed = false;
    this.updateNotice('');
    this.setPending(true);
    const source=this.options.projectService??this.options.homeTodos?.service;
    let completed:NativeTodo[]|undefined,refreshTasks=false;
    try {
      if(next==='completed'&&source){
        const live=()=>current()&&samePage()&&work.status===before;
        const review=await reviewScope(this.root,source,{workId:id,title:work.title,selectionOnly:reconcile},live,async()=>{
          if(!live())throw Error('项目状态已变化，请刷新后重试。');
          await this.options.actions.checkStatus?.(id,before,live);
        });
        if(!review||!live())return;
        completed=review.changed;
        refreshTasks=!!completed;
        if(!review.proceed){
          if(review.message)this.showStatusFeedback(work,undefined,undefined,review.message);
          refreshTasks=true;
          return;
        }
      }
      if(reconcile)return;
      if (trigger.tagName === 'SELECT') trigger.value = next;
      if (!await write(id, next, before, current) || !samePage()){
        if(completed&&samePage())this.updateNotice('任务已完成，项目状态未确认，请刷新核对。');
        return;
      }
      // Verify this workspace only. Keep the active calendar, reading state,
      // task lists and material details in place.
      const readback = await this.options.catalog.load(id,false);
      if (!samePage()) return;
      const saved = readback.works.find(row => row.id === id)?.record.value;
      const row = snapshot.works.find(row => row.id === id);
      if (readback.error || saved?.id !== id || saved.status !== next || row?.record.value?.id !== id) {
        this.updateNotice('项目状态未能核对，请刷新后查看。');
        return;
      }
      if (row.record.value.status !== next) row.record = {value:{...row.record.value,status:next}};
      snapshot.continueWorks = snapshot.continueWorks.filter(item => item.id !== id);
      if (next === 'active' && row.resume.value) {
        snapshot.continueWorks.push(row);
        snapshot.continueWorks.sort((a,b) => Date.parse(b.resume.value!.updatedAt)-Date.parse(a.resume.value!.updatedAt));
      }
      const field=this.root.querySelector<HTMLSelectElement>('[data-quick-work-status][data-work-id="'+id+'"]');
      if(field){field.dataset.currentStatus=next;field.value=next;}
      const completionChanged=this.hideCompleted&&(before==='completed'||next==='completed');
      if(completionChanged)this.syncTaskGroup();
      if(completionChanged||route.kind==='home'&&this.area==='works'&&this.status!=='all'){
        const groups=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
        if(groups)this.syncGroupFilter(groups);
      }
      if(route.kind==='home')this.updateHomeResults(false,true);
      else if(route.kind==='detail'){
        const lifecycle=this.root.querySelector('[data-work-lifecycle]');
        if(lifecycle){
          const template=doc.createElement('template');
          template.innerHTML=this.workPlan(saved);
          const replacement=template.content.querySelector('[data-work-lifecycle]');
          if(replacement)lifecycle.replaceWith(replacement);
        }
      }else this.render();
      refreshed = true;
      if(!refreshTasks&&before==='completed')this.projectTasks?.status(id);
      if(restore&&source){
        refreshTasks=true;
        try{await reopenSelection(source,id,restore,samePage);}
        catch{if(samePage())this.updateNotice('项目已恢复，部分任务未能撤销，请核对最新状态。');return;}
      }
      if(samePage())this.showStatusFeedback(saved, undo ? undefined : before,completed??restore);
    } catch (error) {
      if (current()) this.updateNotice((completed?'任务已完成，项目状态未确认。':'')+(error instanceof Error ? error.message : String(error)));
    } finally {
      if(refreshTasks&&samePage()){
        this.projectTasks?.refreshProject(id);
        this.timeline?.refresh();
        this.graph?.refresh();
        if(this.area==='home'&&route.kind==='home'){this.homeTodos?.refresh();this.homeCalendar?.refresh(true);}
      }
      if (!this.disposed) {
        if (!refreshed && trigger.tagName === 'SELECT' && this.root.contains(trigger)) trigger.value = before;
        this.setPending(false);
      }
      if (restoreFocus && this.route === route && (refreshed || current()) && (trigger.contains(doc.activeElement) || doc.activeElement === doc.body)) {
        const replacement = this.root.querySelector<HTMLElement>('[data-quick-work-status][data-work-id="'+id+'"]');
        (replacement?.closest('details:not([open])')?.querySelector('summary') || replacement ||
          this.root.querySelector<HTMLElement>('[data-home-status][aria-pressed="true"], [data-work-status]'))?.focus({preventScroll:true});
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
        if(kind==='hermes')this.root.querySelector<HTMLElement>(`.sac-session-group[data-session-kind="hermes"]`)?.focus();
        else if(section&&Object.hasOwn(this.sections,section))this.root.querySelector<HTMLElement>(`.sac-page-tabs [data-section="${section}"]`)?.focus();
      }
    }
  }
  private bookButton(row:CatalogWork,detail=false){
    const source=row.record.value?.bookSourceId;
    if(!source||!this.options.shelf?.readBook||!this.homeMaterial(row,source,true))return '';
    const read=button('read-book','开始阅读','data-work-id="'+esc(row.id)+'" data-document-id="'+esc(source)+'"');
    return detail?'<div data-book-summary>'+pageIcon('book')+'阅读项目<small></small>'+read+'</div>':read;
  }
  private paintBook(button:HTMLButtonElement,position:string|null){
    button.textContent=position===null?'开始阅读':'继续阅读';
    const detail=button.closest('[data-book-summary]')?.querySelector('small');
    if(detail)detail.textContent=position||'';
    if(position)button.title='上次阅读 · '+position;
  }
  private readerButton(row: CatalogWork): string {
    if (!this.options.actions.openReader || row.record.value?.id !== row.id) return '';
    return button('open-reader', pageIcon('book')+'<span data-read-label>'+readingHint(this.readingProgress.get(row.id) === true)+'</span>', `data-work-id="${esc(row.id)}"`);
  }
  private quickStatus(row: CatalogWork): string {
    const work = row.record.value;
    if (!this.options.actions.setStatus || !work || work.id !== row.id || !isValidDocumentRootId(row.id)
        || !Object.hasOwn(statuses,work.status) || (this.route.kind === 'list' && this.route.mode === 'link')) return '';
    return this.statusSelect(work);
  }
  private statusSelect(work:WorkRecord, settings=false):string {
    return `<select data-quick-work-status ${settings?'data-work-next-status ':''}data-work-id="${esc(work.id)}" data-current-status="${work.status}" aria-label="更改「${esc(work.title)}」的项目状态"${this.pending || this.loading ? ' disabled' : ''}>${statusOptions(work.status)}</select>`;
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
  private homeChat(row:CatalogWork){
    const saved=this.homeResumes?this.homeResumes.get(row.id):row.resume.value;
    if(!saved?.chatId||!this.homeResumeDocument(row))return;
    // A resume record has no connection id. Do not guess when different
    // Hermes profiles have a chat with the same id.
    const matches=row.chats.value?.filter(link=>link.workId===row.id&&link.chatId===saved.chatId);
    const chat=matches?.length===1?matches[0]:undefined;
    if(chat?.state==='ready'&&chat.connectionId&&chat.documentRootId===saved.documentId)return chat;
  }
  private homeEntries(row:CatalogWork,compact=false):string {
    if(this.route.kind!=='home'||row.record.value?.id!==row.id||!isValidDocumentRootId(row.id))return '';
    const attrs='data-work-id="'+esc(row.id)+'"';
    const shortcut=(action:string,short:string,full:string,extra:string)=>{
      const label=esc(full);
      return compact
        ?button(action,full?short:'',attrs+extra+` data-short="${short}" title="${label}" aria-label="${label}"`)
        :button(action,label,attrs+extra);
    };
    const book=this.bookButton(row);
    const reading=book||(!(this.scenes&&this.options.shelf&&this.area==='home')&&this.options.recentReading&&this.options.actions.resumeReading&&row.documents.value?.some(doc=>doc.sourceState==='verified'&&doc.readerEligible)
      ?shortcut('resume-reading','阅读','',' hidden'):'');
    const doc=this.homeResumeDocument(row);
    const collab=this.options.actions.resumeDocument&&row.record.value.status==='active'&&row.documents.value?.some(item=>item.sourceState==='verified'&&item.title.value?.trim())
      ?shortcut('resume-document','协作',doc?'继续文档协作《'+doc.title.value+'》':'',doc?' data-document-id="'+esc(doc.id)+'"':' hidden'):'';
    let chat='';
    if(this.scenes&&this.area==='home'&&this.options.actions.openChat&&row.chats.value?.length){
      const link=this.homeChat(row);
      chat=compact?shortcut('resume-chat','对话',link?'继续对话 · '+link.title:'',link?'':' hidden')
        :button('resume-chat','继续对话',attrs+(link?' title="'+esc(link.title)+'"':' hidden'));
    }
    return reading||collab||chat?'<div class="sac-home-entries">'+reading+collab+chat+'</div>':'';
  }
  private toggleProjectTasks(card:HTMLElement,id:string,adding:boolean){
    const host=card.querySelector<HTMLElement>('div[data-project-summary]');
    const toggle=card.querySelector<HTMLButtonElement>('[data-page-action=toggle-project-todos]');
    if(!host||!toggle)return adding; // Legacy pages open the standalone composer.
    if(host.dataset.workId!==id||toggle.dataset.workId!==id)return false;
    if(adding&&!host.hidden)return true;
    const expanded=host.hidden;
    if(this.projectTasks&&!this.projectTasks.setExpanded(id,host,expanded))return false;
    host.hidden=!expanded;
    if(adding&&expanded&&this.projectTasks)host.dataset.ptPeek='';
    else this.recordProjectExpansion(card,id,expanded);
    if(expanded&&!this.projectTasks)this.refreshProjectTasks();
    return true;
  }
  private recordProjectExpansion(card:HTMLElement,id:string,expanded:boolean){
    if(this.area==='home'){
      if(expanded)this.expandedRecent.add(id);else this.expandedRecent.delete(id);
    }else{
      if(expanded===this.compactProjects)this.projectOverrides.add(id);else this.projectOverrides.delete(id);
      this.syncSummaryAction();
    }
    this.paintProjectExpansion(card,expanded);
  }
  private syncSummaryAction(){
    const control=this.root.querySelector<HTMLButtonElement>('[data-page-action=toggle-summaries]');
    if(!control)return;
    const list=this.root.querySelector('[data-home-work-results]');
    control.hidden=this.timelineMode||!list?.querySelector('div[data-project-summary]');
    if(control.hidden)return;
    const expand=!list?.querySelector('div[data-project-summary]:not([hidden])');
    control.dataset.expand=String(expand);
    control.textContent=expand?'展开全部':'收起全部';
    control.title=expand?'展开所有项目的任务预览':'只显示项目行，收起全部任务预览';
    control.setAttribute('aria-label',control.textContent+'任务预览');
  }
  private paintProjectExpansion(card:HTMLElement,expanded:boolean){
    const toggle=card.querySelector<HTMLButtonElement>('[data-page-action=toggle-project-todos]');
    if(!toggle)return;
    toggle.setAttribute('aria-expanded',String(expanded));
    toggle.title=this.projectToggleLabel(expanded);
    toggle.setAttribute('aria-label',toggle.title+' · '+card.getAttribute('aria-label'));
  }
  private projectToggleLabel(expanded:boolean){return expanded?'收起任务':'展开任务';}
  private projectDisclosure(row:CatalogWork,recent=false){
    if(!this.options.projectService||!this.canTimeline||this.route.kind!=='home'||
      row.record.value?.id!==row.id||!isValidDocumentRootId(row.id))return;
    const id=row.id,expanded=recent?this.expandedRecent.has(id):this.compactProjects===this.projectOverrides.has(id);
    const label=this.projectToggleLabel(expanded);
    return {
      toggle:button('toggle-project-todos',pageIcon('checklist')+taskLabels.tasks+pageIcon('next'),
        `data-work-id="${id}" aria-expanded="${expanded}" title="${label}" aria-label="${label} · ${esc(row.record.value.title)}"`),
      host:`<div data-project-summary data-work-id="${id}"${expanded?'':' hidden'}></div>`
    };
  }
  private projectFiles(row:CatalogWork){
    const docs=button('project-docs',pageIcon('document')+'文档',
      `data-work-id="${esc(row.id)}" title="查看项目文档与资料" aria-label="文档 · ${esc(row.record.value!.title)}"`);
    return `<div class="sac-project-files">${docs}${this.homeEntries(row,true)}</div>`;
  }
  private projectTaskActions(row:CatalogWork,recent=false,toggle=''):string {
    const work=row.record.value;
    if(this.route.kind!=='home'||work?.id!==row.id||!isValidDocumentRootId(row.id))return '';
    const attrs=`data-work-id="${esc(row.id)}"`+(recent&&this.canTimeline&&this.options.projectService?'':' aria-haspopup="dialog"');
    const title=esc(work.title);
    if(toggle){
      const add=this.options.actions.addTodo?toolButton('add-todo','create','添加任务',
        'data-work-id="'+esc(row.id)+'" aria-haspopup="dialog" aria-label="添加任务 · '+title+'"'):'';
      return `<div class="sac-project-tasks">${toggle}${add}</div>`;
    }
    const list=!recent&&(this.options.actions.todos||this.homeTodos)
      ?toolButton('work-todos','checklist',taskLabels.tasks,attrs+` aria-label="查看项目任务 · ${title}"`):'';
    const add=this.options.actions.addTodo?button('add-todo',pageIcon('create')+(list?'':taskLabels.tasks),
      attrs+` title="${taskLabels.create}" aria-label="${taskLabels.create} · ${title}"`):'';
    return list||add?`<div class="sac-project-tasks">${list}${add}</div>`:'';
  }
  private colorButton(work:WorkRecord|undefined,icon=''){
    if(!this.options.projectColors||!work||!isValidDocumentRootId(work.id))return '';
    if(work.bookSourceId)return button('project-color',pageIcon('book'),`data-reading-project data-work-id="${work.id}" aria-haspopup="dialog" title="阅读项目 · 更改颜色" aria-label="更改阅读项目「${esc(work.title)}」的颜色"`);
    return button('project-color',icon||pageIcon('down'),`data-work-id="${work.id}" aria-haspopup="dialog" title="更改项目颜色" aria-label="更改「${esc(work.title)}」的项目颜色"`);
  }
  private card(row: CatalogWork): string {
    const work = row.record.value, title = esc(work?.title || row.id), id = esc(row.id);
    const goal = work?.goal ? `<span class="sac-card-goal" title="${esc(work.goal)}">${esc(work.goal)}</span>` : '';
    const control = this.quickStatus(row);
    const status = control ? '' : statusTag(work);
    const tasks = this.tasksEnabled ? `<span data-task-progress="${id}">${this.progressLabel(row)}</span>` : '';
    const linking = this.route.kind === 'list' && this.route.mode === 'link';
    const focusId = this.focusPanel && !linking && work?.id === row.id && isValidDocumentRootId(row.id)
      ? this.focusPanel.cardDescriptionPrefix + '-' + row.id : '';
    const focus = focusId ? `<span id="${focusId}"><span class="sac-focus-label">累计专注 </span><span data-focus-work-total="${id}">读取中…</span></span>` : '';
    const meta = status || tasks || focus ? `<span class="sac-card-meta">${status}${tasks}${focus}</span>` : '';
    const text = `<span class="sac-card-name"><span class="sac-card-title">${title}</span>${this.periodCaption(work)}${goal}</span>${meta}`;
    const disclosure=this.area==='works'?this.projectDisclosure(row):undefined;
    const enterLabel=disclosure?'':`<span class="sac-card-enter" aria-hidden="true">${pageIcon('next')}</span>`;
    const action = linking
      ? `<div class="sac-card-summary">${text}</div>${this.context?.documentId === row.id ? '<small>当前文档不能作为自己的引用。</small>' : work && this.context ? button('link','关联当前文档作为资料',`data-work-id="${id}"`) : ''}`
      : button('detail', text+enterLabel, `class="sac-card-entry" data-work-id="${id}" aria-label="进入项目 ${title}"${focusId ? ` aria-describedby="${focusId}"` : ''}`);
    const group=this.options.actions.setGroup&&this.route.kind==='home'&&work?.id===row.id&&isValidDocumentRootId(row.id)
      ?button('work-group',esc(work.group||'分组'),`data-work-id="${id}" aria-haspopup="dialog" title="设置分组 · ${esc(work.group||'未分组')}" aria-label="调整「${title}」的分组，当前${esc(work.group||'未分组')}"`):'';
    const color=this.route.kind==='home'&&work?.id===row.id?this.colorButton(work):'';
    const progress=disclosure?projectProgress:'';
    const entry=color||disclosure?`<div class="sac-project-entry">${color}${action}${progress}</div>`:action;
    const todoButton=this.projectTaskActions(row,false,disclosure?.toggle);
    if(disclosure){
      return `<article class="sac-project-row" data-work-card="${id}" aria-label="${title}"${projectStyle(row.id)}>
        ${entry}${todoButton}<div class="sac-work-row-tools">${group}${control}</div>${this.projectFiles(row)}
        ${disclosure.host}${row.record.error?errorMarkup(row.record.error):''}
      </article>`;
    }
    const controls=todoButton||group?`<div class="sac-work-row-tools">${group}${todoButton}${control}</div>`:control;
    const summary=this.canTimeline&&this.route.kind==='home'&&this.area==='works'&&work?.id===row.id&&isValidDocumentRootId(row.id)
      ?`<div class="sac-project-summary">
          ${button('project-todos','任务',`data-work-id="${id}" data-project-summary`)}
          ${button('project-docs',pageIcon('document')+'文档',`data-work-id="${id}" title="查看项目文档与资料"`)}
        </div>`:'';
    return `<article data-work-card="${id}" aria-label="${title}"${projectStyle(row.id)}${controls ? ' class="sac-editable-work"' : ''}>${entry}${controls}${summary}${this.homeEntries(row)}${row.record.error ? errorMarkup(row.record.error) : ''}</article>`;
  }
  private searchWorks(rows: CatalogWork[]): CatalogWork[] {
    const query = this.query.trim().toLocaleLowerCase();
    if (!query) return rows;
    return rows.filter(row=>{
      const work=row.record.value;
      return !work || `${work.title} ${work.goal} ${work.group??''} ${work.tags?.join(' ')??''} ${work.status} ${statuses[work.status]}`.toLocaleLowerCase().includes(query);
    });
  }
  private cards(): string {
    // A failed read must remain visible when choosing a document's destination.
    const rows=this.searchWorks(this.snapshot?.works ?? []).filter(row=>
      !row.record.value || this.status==='all' || row.record.value.status===this.status);
    return rows.map(row=>this.card(row)).join('')||`<p class="sac-page-empty">${this.snapshot?.error?'列表暂不可读取，请重试':this.query||this.status!=='all'?'没有符合条件的项目':'还没有项目，可新建项目或使用已有文档'}</p>`;
  }
  private filters(): string {
    return `<div class="sac-page-filters">${searchField('work',this.query)}<select data-work-status aria-label="筛选项目状态"><option value="all">全部状态</option>${Object.entries(statuses).map(([value,label])=>`<option value="${value}" ${value===this.status?'selected':''}>${label}</option>`).join('')}</select></div><div class="sac-page-grid" data-work-results>${this.cards()}</div>`;
  }
  private periodCaption(work?:WorkRecord){
    return work?.period?`<span class="sac-work-period">${pageIcon('planned')}${esc(periodLabel(work.period))}</span>`:'';
  }
  private metadataControls(work:WorkRecord){
    const {setPeriod,setTags,setGroup}=this.options.actions;
    const control=(action:string,icon:PageIcon,label:string,content:string)=>button(action,pageIcon(icon)+content,
      `data-work-id="${esc(work.id)}" aria-haspopup="dialog" title="${esc(label)}" aria-label="${esc(label)}"`);
    const period=periodLabel(work.period);
    const time=setPeriod?control('edit-period','planned','设置项目周期'+(period?' · '+period:''),esc(period||'设置周期')):this.periodCaption(work);
    const group=setGroup?control('work-group','layers','项目分组 · '+(work.group||'未分组'),'<span>'+esc(work.group||'分组')+'</span>'):'';
    const tags=work.tags??[];
    const labels=tags.slice(0,2).map(name=>'<span data-tag-label style="--hwb-category:'+categoryTint(name)+'">'+esc(name)+'</span>').join('');
    const tag=setTags?control('work-tags','tag','项目标签'+(tags.length?' · '+tags.join('、'):''),labels+(tags.length>2?' +'+(tags.length-2):'')||'添加标签'):'';
    return time+tag+group;
  }
  private workPlan(work:WorkRecord):string {
    const id = `data-work-id="${esc(work.id)}"`;
    const actions=this.options.actions;
    const start = work.status === 'active' ? '' : button('set-status', work.status === 'planned' ? '开始工作' : '恢复工作', `${id} data-next-status="active"`);
    const finish = work.status === 'completed' ? '' : button('set-status', '标记完成', `${id} data-next-status="completed"`);
    const item=(label:string,value:string,control:string,extra='')=>
      `<div class="sac-plan-row" ${extra}><h3>${label}</h3><div>${value}</div><div class="sac-page-actions">${control}</div></div>`;
    return `<section data-workspace-settings="${esc(work.id)}" aria-label="${workPlanLabel}">
      ${item('项目目标',esc(work.goal||'尚未填写'),actions.addGoal ? button('add-goal',work.goal?'查看与修改':'添加目标',id):'')}
      ${item('计划周期',esc(periodLabel(work.period)||'未设日期'),actions.setPeriod?button('edit-period',work.period?'调整日期':'设置日期',id+' aria-haspopup="dialog"'):'')}
      ${actions.setTags?item('项目标签',esc(work.tags?.join('、')||'未设置'),button('work-tags',work.tags?.length?'编辑标签':'添加标签',id+' aria-haspopup="dialog"')):''}
      ${item('分组',esc(work.group||'未分组'),actions.setGroup?button('work-group','更改分组',id+' aria-haspopup="dialog"'):'')}
      ${item('项目状态',statuses[work.status]+' · '+workStatusDescriptions[work.status],actions.setStatus?start+finish:'','data-work-lifecycle')}
    </section>`;
  }
  private sessionGroup(work:WorkRecord,choices:SessionChoice[],row:CatalogWork):string {
    const error=row.chats.error;
    const id=work.id;
    const label='AI 对话';
    const model=this.options.actions.modelChat?`<section class="sac-session-group" aria-label="模型对话"><div class="sac-section-heading"><h3>模型对话</h3>${button('model-chat','打开模型对话',`data-work-id="${esc(id)}"`)}</div><p>选择自己的模型服务商或本机账户，聊天记录保存在此项目。</p></section>`:'';
    const actions=`${this.options.actions.newChat?button('new-chat','新建 Hermes 对话',`data-work-id="${esc(id)}"`):''}${this.options.actions.associateChat?button('associate-chat','关联已有对话',`data-work-id="${esc(id)}"`):''}`;
    const titles=new Map(row.documents.value?.filter(doc=>doc.sourceState==='verified').map(doc=>[doc.id,doc.title.value]));
    const rows=choices.map(choice=>{
      const {chatId,connectionId,documentRootId}=choice.link;
      const title=titles.get(documentRootId);
      const context=documentRootId===id?'项目主文档 · '+work.title:title?'关联文档 · '+title:'关联文档暂不可读';
      const ids=esc(`对话 ID：${chatId} · 连接：${connectionId} · 文档 ID：${documentRootId}`);
      return `<article class="sac-session-row"><div><strong>${esc(sessionLabel(choice))}</strong><small title="${ids}">${esc(context)}</small></div>${button('session','打开对话',`data-work-id="${esc(id)}" data-session-key="${esc(sessionKey(choice))}"`)}</article>`;
    }).join('');
    const heading = '工作对话';
    const description = `「${esc(work.title)}」的任务可沿用这个项目的工作对话。有多段且尚未选定时，打开文档后可在侧栏顶部选择会话。`;
    return `${model}<section class="sac-session-group" data-session-kind="hermes" aria-label="${label}" tabindex="-1"><div class="sac-section-heading"><h3>${heading} <span>Hermes</span></h3><div class="sac-page-actions">${actions}</div></div><p>${description}</p>${error?errorMarkup(error):rows||`<p class="sac-page-empty">尚未关联${heading}。</p>`}</section>`;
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
      ? `<p role="status">${tasks.some(link => link.taskId === requested && link.connectionId === 'siyuan-native-local') ? '无法唯一核对这项任务的项目归属，请刷新关联列表。' : '这项任务已与当前项目解除关联。'}</p>` : '';
    const items = tasks.map(link => {
      const check = link.lookup, id = esc(link.taskId), owner = owners.get(link.taskId);
      const formal = owner?.row === row && owner.link === link ? owner : undefined;
      const selected = Boolean(requested && requested === link.taskId && formal);
      const title = check.kind === 'found' ? check.value.title : link.taskId;
      let body: string, status='', edit='';
      if (check.kind === 'unavailable') body = errorMarkup(check.reason);
      else if (check.kind === 'missing') body = '<p>任务已不存在；保留原关联供核对。</p>';
      else if (link.connectionId !== 'siyuan-native-local') body = '<small>任务属于其他连接，请在原连接核对。</small>';
      else if (link.workId !== row.id || check.value.id !== link.taskId) body = '<small>项目与任务的关联信息不一致，请刷新核对。</small>';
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
    return missing + supplementalWarning + (items || '<p>这个项目还没有关联任务。</p>');
  }
  private materialTools(row: CatalogWork, items: CatalogMaterial[] = []): string {
    const attrs = `data-work-id="${esc(row.id)}"`;
    const native = row.record.value?.id === row.id && !items.some(doc=>doc.id===row.id&&!doc.derived)
      ? button('enter','打开主文档',attrs+' title="在思源中打开项目主文档"') : '';
    const saved = row.resume.value;
    const title = saved && this.homeMaterial(row,saved.documentId)?.title.value;
    const resume = row.record.value?.status==='active' && saved?.workId===row.id
      ? button('resume','继续上次协作',attrs+' title="回到'+(title?'《'+esc(title)+'》':'文档')+'上次协作的位置"') : '';
    const link = this.context && this.context.documentId !== row.id ? button('link','关联当前文档作为资料',attrs) : '';
    const pdf = this.options.actions.addPdfMaterial ? button('add-pdf','添加 PDF',attrs)+button('retry-pdf','重试添加 PDF',attrs+' hidden') : '';
    const epub = this.options.actions.addEpubMaterial
      ? button('add-epub','添加 EPUB',attrs+' title="保留电子书原件，按章节导入思源正文，无需 OCR"')+
        button('retry-epub','继续导入 EPUB',attrs+' hidden')+
        button('reimport-epub','修复 EPUB 目录（副本）',attrs+' title="选择原文件，按书中目录导入副本。原资料、笔记和导图会保留，副本使用新笔记。"') : '';
    const tools = native+resume+(this.bookButton(row)?'':this.readerButton(row))+link+pdf+epub;
    return (tools?`<div class="sac-page-actions sac-material-tools">${tools}</div>`:'')+
      (row.resume.error ? errorMarkup(row.resume.error) : '');
  }
  private materials(row: CatalogWork): string {
    if (!row.documents.value) return this.materialTools(row)+errorMarkup(row.documents.error);
    if (row.materials?.error) return this.materialTools(row)+errorMarkup(row.materials.error);
    if (this.options.catalog.hasMaterialCatalog && !row.materials) return this.materialTools(row)+'<p role="status">正在核对项目资料…</p>';
    const listing=row.materials?.value;
    const items:CatalogMaterial[]=listing?.items??row.documents.value.filter(doc=>doc.sourceState!=='excluded'&&doc.sourceState!=='unverified')
      .map(doc=>({...doc,workId:row.id,category:'document',classifiable:false}));
    const relations=this.tasksEnabled ? this.materialRelations(row) : undefined;
    const selected=this.route.kind==='detail'&&this.route.section==='documents'?this.route.documentId:undefined;
    const isSelected=(doc:CatalogMaterial)=>(doc.id===selected&&(!doc.derived?.linked||doc.derived.role==='reader-pdf'))||Boolean(doc.derived?.pdf?.primary&&doc.derived.sourceDocumentId===selected);
    const missing=selected&&!items.some(isSelected)?'<p role="status">这份资料已移出当前项目或暂不可读取。</p>':'';
    const issues=listing?.issues.map(issue=>`<p role="status">${esc(issue)}</p>`).join('')??'';
    const renderRow=(doc:CatalogMaterial)=>{
      const derived=doc.derived;
      const binding=listing?' data-material-binding="'+esc(this.materialBinding(doc))+'"':'';
      const attrs=`data-work-id="${esc(row.id)}" data-document-id="${esc(doc.id)}"${binding}`;
      const source=derived?` data-material-role="${derived.role}" data-source-document-id="${esc(derived.sourceDocumentId)}"`:'';
      const kind=doc.kind==='root'?'项目主文档':doc.kind==='child'?'本项目子文档':'引用资料';
      const origin=doc.kind==='external'?'引用资料':'本项目资料';
      const actions=this.options.actions;
      let caption=kind,open='';
      if(!derived)open=doc.id===row.id?button('document','打开主文档',attrs+' title="在思源中打开项目主文档"'):button('document','在思源中打开',attrs);
      else if(derived.role==='reader-pdf'){
        caption=derived.pdf?.primary?origin:`${origin} · 关联原文《${esc(derived.sourceTitle)}》`;
        if(actions.resolveMaterial&&actions.openPdfMaterial)open=button('read-pdf','阅读 PDF',attrs);
      }else{
        const scope=derived.role==='reader-ai-map'?'本项目 AI 导图':derived.role==='reader-outline-map'?'文章共享 · 目录图':'文章共享 · 阅读笔记';
        caption=`${origin} · ${scope} · 来源《${esc(derived.sourceTitle)}》`;
        if(actions.resolveMaterial&&(derived.role!=='reader-notes'||actions.openSharedNote))
          open=button('open-derived',derived.role==='reader-notes'?'打开共享笔记':'查看导图',attrs);
      }
      const read=!derived&&actions.openReader&&actions.openMaterial&&this.readableMaterial(row,doc.id)
        ?button('read-material','打开阅读',attrs):'';
      const editor=doc.classifiable&&!derived&&doc.kind!=='root'&&doc.id!==row.id&&this.options.actions.classifyMaterial
        ?`<select data-material-class="${doc.category}" ${attrs} aria-label="更改《${esc(doc.title.value||'未命名文档')}》在本项目中的分类" title="更改分类，仅对本项目生效"${this.pending||this.loading?' disabled':''}>
            ${(['document','note','appendix'] as const).map(value=>`<option value="${value}"${doc.category===value?' selected':''}>${categoryLabels[value]}</option>`).join('')}
          </select>`:'';
      const taskSource=derived?.pdf?.primary?row.documents.value?.find(item=>item.id===derived.sourceDocumentId):!derived?doc:undefined;
      const tasks=taskSource && relations?`<div data-material-relations="${esc(taskSource.id)}">${this.materialTasksMarkup(row,taskSource,relations)}</div>`:'';
      return `<article class="sac-material-row" data-material-id="${esc(doc.id)}"${source} tabindex="-1"${isSelected(doc)?' aria-current="true"':''}><div><strong>${esc(doc.title.value||doc.id)}</strong><small>${caption}</small>${tasks}</div><div class="sac-page-actions">${read}${open}${editor}</div></article>`;
    };
    const categories=(Object.keys(categoryLabels) as MaterialCategory[]).map(category=>({category,docs:items.filter(doc=>doc.category===category)}))
      .filter(({docs})=>docs.length>0);
    const index=categories.length>1?categories.map(({category,docs})=>button('material-group',categoryLabels[category]+' '+docs.length,
      `data-work-id="${esc(row.id)}" data-material-target="${category}"`)).join(''):'';
    const groups=categories.map(({category,docs})=>{
      const sections=([['本项目的资料',false],['已引用的资料',true]] as const).map(([label,external])=>{
        const rows=docs.filter(doc=>(doc.kind==='external')===external).map(renderRow);
        const heading=external||rows.length!==docs.length?`<h4>${label}</h4>`:'';
        return rows.length?`<section aria-label="${label}">${heading}${rows.join('')}</section>`:'';
      }).join('');
      const hint=category==='appendix'?'<small>可将思源文档归为附录。</small>':'';
      return `<div class="sac-material-category" data-material-category="${category}" role="group" aria-label="${categoryLabels[category]}" tabindex="-1"><h3>${categoryLabels[category]}</h3>${hint}${sections}</div>`;
    }).join('');
    const warning = relations ? `<p data-relations-warning role="status"${relations.incomplete?'':' hidden'}>部分任务与资料的关联暂不可核实，以下显示已核实的关联。</p>` : '';
    return this.materialTools(row,items)+`<div data-work-materials role="region" tabindex="-1" aria-label="项目资料">${index?`<nav data-material-index class="sac-page-actions" aria-label="按资料分类定位">${index}</nav>`:''}${missing}${issues}${warning}${groups||(!missing&&!issues?'<p>还没有资料。可以添加 PDF、EPUB 或关联思源文档。</p>':'')}</div>`;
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
    if (!row) return this.loading || this.snapshot?.error ? '' : '<p>项目尚未载入，请刷新核对。</p>';
    const work = row.record.value, workId = `data-work-id="${esc(id)}"`;
    if (!work) return `<h2>${projectLabel}</h2>${errorMarkup(row.record.error)}`;
    if (work.id !== row.id || !Object.hasOwn(statuses,work.status)) return `<h2>${projectLabel}</h2>${errorMarkup('项目身份或状态暂不可核对，请刷新后再试。')}`;
    const compact=!!this.options.projectService;
    const model=this.options.actions.readingModel&&(!compact||section==='documents')?button('reading-model','阅读模型',workId+' aria-haspopup="dialog"'):'';
    const planning=section==='settings';
    const tabs = Object.entries(this.sections).map(([key,label]) =>
      button('section',label,`data-section="${key}" ${section === key ? 'aria-current="page"' : ''}`)).join('')+
      button('work-settings',workPlanLabel,workId+(planning?' aria-current="page"':''));
    const status=planning&&this.options.actions.setStatus?this.statusSelect(work,true):this.quickStatus(row)||statusTag(work);
    const add=this.options.actions.addTodo?toolButton('add-todo','create',compact?'添加任务':taskLabels.create,
      workId+' aria-haspopup="dialog"'):'';
    const clock=this.focusPanel&&isValidDocumentRootId(id);
    const collapsed=compact&&this.focusExpanded!==id;
    const focus=clock?focusDetail(id).replace('<section ',collapsed?'<section hidden ':'<section '):'';
    const toggle=clock&&compact?button('toggle-focus','专注计时',workId+' aria-expanded="'+!collapsed+'"'):'';
    const controls=planning?'':this.metadataControls(work);
    const header = `<div class="sac-workspace-title"><div><div class="sac-work-line"><h2${projectStyle(id)}>${this.colorButton(work)}${esc(work.title)}</h2>
      ${controls?`<div data-work-meta="${esc(id)}" role="group" aria-label="项目属性">${controls}</div>`:''}</div>
      ${work.goal&&!planning ? `<p>${esc(work.goal)}</p>` : ''}</div>
      <div class="sac-page-actions">${status}${toggle}${model}${add}</div></div>
      ${this.bookButton(row,true)}${focus}
      <nav class="sac-page-actions sac-page-tabs" aria-label="工作内容分类">${tabs}</nav>`;
    let content: string;
    if(planning)content=this.workPlan(work);
    else if(section==='graph'&&this.canGraph)content='<section data-graph-host'+projectStyle(id)+' aria-label="任务关系图"></section>';
    else if(section==='timeline'&&this.canTimeline)content='<div data-time-host></div>';
    else if(section==='tasks'&&this.canTimeline)content=`<section data-project-todos${this.options.actions.todos?' data-task-tools':''}${projectStyle(id)} aria-label="${taskLabels.work}">正在读取任务…</section>`;
    else if (section === 'documents') {
      content = this.materials(row);
    } else if (section === 'sessions') {
      const choices = sessionChoices(id,row.chats.value || []);
      const reading = this.options.actions.openReader
        ? `<section class="sac-reading-conversation" aria-label="阅读问答"><div><h3>阅读问答</h3><p>在阅读页提问。切换本项目的资料后，可以继续这段对话。</p></div>${button('reading-materials','选择资料去阅读',workId)}</section>` : '';
      const botRooms=this.options.botRooms
        ? `<section class="sac-session-group" data-session-kind="hermes-bots" aria-label="${hermesGroupLabel}"><div class="sac-section-heading"><h3>${hermesGroupLabel}</h3><div class="sac-page-actions">${button('bot-rooms',manageHermesGroupsLabel,workId)}</div></div><p>与 Hermes Desktop 的 Bot 在群内讨论。</p></section>` : '';
      content = this.sessionGroup(work,choices,row) + reading + botRooms;
    } else {
      const actions = `${this.options.actions.linkTask ? button('link-task','关联已有任务',workId) : ''}${this.options.actions.createTask ? button('create-task',taskLabels.create) : ''}`;
      const browse = row.tasks.value?.length === 0 ? button('section','选择资料','data-section="documents"') : '';
      content = `<section class="sac-workspace-tasks"><div class="sac-section-heading"><div><h3>${taskLabels.work}</h3><small data-task-progress="${esc(id)}">${this.progressLabel(row)}</small></div><div class="sac-page-actions">${actions}</div></div>
        <div data-linked-tasks tabindex="-1" role="region" aria-label="${taskLabels.work}">${this.linkedTasks(row)}</div>${browse}</section>`;
    }
    return `<main data-workspace-screen="${esc(id)}" aria-label="${esc(work.title)} 项目">${header}${content}</main>`;
  }
  private homeWorks(): CatalogWork[] {
    const data = this.snapshot;
    if (!data) return [];
    if(this.scenes&&this.area==='home'){
      const latest=new Map<string,CatalogWork>();
      const add=(row:CatalogWork)=>{
        if(!this.visibleProject(row)||!row.record.value||this.scopeWork&&this.scopeWork!==row.id||this.group!==undefined&&groupOf(row)!==this.group)return;
        if(this.hideCompleted&&row.record.value.status==='completed')return;
        if(row.id===this.newWorkId||row.record.value.status==='active')latest.set(row.id,row);
      };
      if(this.newWorkId){const item=data.works.find(row=>row.id===this.newWorkId);if(item)add(item);}
      for(const rows of [data.continueWorks,data.works]){
        for(const row of rows){if(latest.size===3)break;add(row);}
      }
      return [...latest.values()];
    }
    const ordered = new Map<string, CatalogWork>();
    const created=this.newWorkId && data.works.find(row=>row.id===this.newWorkId);
    if(created)ordered.set(created.id,created);
    for (const row of data.continueWorks) ordered.set(row.id, row);
    for (const row of data.works) ordered.set(row.id, row);
    return byGroup(this.searchWorks([...ordered.values()].filter(row=>this.visibleProject(row))),this.group,this.newWorkId).filter(row=>!this.scopeWork||row.id===this.scopeWork);
  }
  private workCounts(works: CatalogWork[]) {
    const counts = new Map<WorkStatus | 'all', number>([['all', works.length]]);
    for (const row of works) {
      const status = row.record.value?.status;
      if (status) counts.set(status,(counts.get(status) ?? 0) + 1);
    }
    if(this.hideCompleted)counts.set('all',works.length-(counts.get('completed')??0));
    return counts;
  }
  private homeFilters(works: CatalogWork[]): string {
    const counts = this.workCounts(works);
    const choices = Object.entries(homeStatusLabels).map(([value, label]) => {
      const status = value as keyof typeof homeStatusLabels;
      const caption = this.snapshot && !this.snapshot.error ? `${label} <span>${counts.get(status) ?? 0}</span>` : label;
      return button('home-filter', pageIcon(status)+caption, `data-home-status="${status}" aria-pressed="${this.status === status}"`);
    });
    const visibility=this.options.projectVisibility?button('hide-completed','隐藏已完成项目',
      'role="checkbox" aria-checked="'+this.hideCompleted+'" title="同时从任务归属和收集箱的项目选项中隐藏，仍可在「已完成」中查看"'):'';
    const display=visibility&&(this.options.shelf||this.snapshot?.works.some(row=>row.record.value?.bookSourceId))
      ?'<details class="sac-project-display"><summary>显示内容</summary>'+button('show-books','显示阅读项目',
        'role="checkbox" aria-checked="'+!this.hideBooks+'" title="控制项目列表、时间线和最近项目。书架与任务保留。"')+visibility+'</details>':visibility;
    const disclosure=this.canTimeline&&this.options.projectService?button('toggle-summaries','','hidden'):'';
    return `<div class="sac-home-statuses" role="group" aria-label="按项目状态筛选">${choices.join('')}${disclosure}${display}</div>`;
  }
  // Reconcile cards only if a status edit actually affects the search,
  // order or membership. Keep the other cards, progress and task pages alive.
  private patchProjectGrid(results:HTMLElement,works:CatalogWork[]){
    const grid=results.querySelector<HTMLElement>('.sac-home-cards');
    if(!grid||this.timelineMode)return false;
    const grouped=this.groupRows(this.byStatus(works));
    if(!grouped.rows.length)return false;
    const visible=grouped.rows.slice(0,this.limit).filter(row=>{
      const key=groupOf(row);
      return !grouped.canFold||key===undefined||!this.foldedGroups.has(key);
    });
    const cards=[...grid.querySelectorAll<HTMLElement>(':scope > [data-work-card]')];
    if(cards.length===visible.length&&cards.every((c,i)=>c.dataset.workCard===visible[i].id)&&
       !grouped.folded&&visible.length<this.limit)return true;
    const existing=new Map(cards.map(card=>[card.dataset.workCard!,card]));
    const template=results.ownerDocument.createElement('template');
    template.innerHTML=this.homeWorkResults(works);
    const next=template.content.querySelector('.sac-home-cards');
    if(!next)return false;
    const scroll=results.closest<HTMLElement>('.sac-work-page');
    const top=scroll?.getBoundingClientRect().top??0;
    const anchor=scroll?.scrollTop?visible.map(row=>existing.get(row.id))
      .find(c=>c&&c.getBoundingClientRect().bottom>top):undefined;
    const y=anchor?.getBoundingClientRect().top;
    // Keep unaffected rows connected, including their focused controls.
    const keep=new Set(visible.map(row=>row.id));
    for(const child of [...grid.children])if(!keep.has((child as HTMLElement).dataset.workCard!))child.remove();
    let cursor=grid.firstElementChild;
    for(const child of [...next.children]){
      const key=(child as HTMLElement).dataset.workCard;
      const card=key&&existing.get(key)||child;
      if(card!==cursor)grid.insertBefore(card,cursor);
      cursor=card.nextElementSibling;
    }
    for(const child of [...results.children])if(child!==grid)child.remove();
    while(next.previousElementSibling)grid.before(template.content.firstElementChild!);
    next.remove();
    grid.after(...template.content.children);
    this.projectTasks?.syncCards();
    if(scroll&&anchor&&y!==undefined)scroll.scrollTop+=anchor.getBoundingClientRect().top-y;
    return true;
  }
  private updateHomeResults(reset=true,preserveCards=false): void {
    if(reset){this.limit = workBatchSize;this.overviewTime.page=0;this.overviewTime.expanded.clear();}
    this.returnScroll = undefined;
    const works = this.homeWorks(), counts = this.workCounts(works);
    for (const choice of this.root.querySelectorAll<HTMLElement>('[data-home-status]')) {
      const status = choice.dataset.homeStatus as typeof this.status;
      choice.setAttribute('aria-pressed', String(status === this.status));
      const count = choice.querySelector('span');
      if (count) count.textContent = String(counts.get(status) ?? 0);
    }
    const results = this.root.querySelector<HTMLElement>('[data-home-work-results]');
    if(results&&!(preserveCards&&this.patchProjectGrid(results,works))){
      this.releaseTimeline();
      results.innerHTML=this.homeWorkResults(works);
      this.mountTimeline();
      this.refreshProjectTasks();
    }
    this.syncSummaryAction();
    this.focusPanel?.paint();
    this.scheduleReadingLabels();
  }
  private byStatus(works: CatalogWork[]): CatalogWork[] {
    if(this.status==='all'&&this.hideCompleted)return works.filter(row=>row.record.value?.status!=='completed');
    return this.status === 'all' ? works : works.filter(row => row.record.value?.status === this.status);
  }
  private moreWorks(total:number,folded=false): string {
    if (total <= this.limit) return '';
    return `<div class="sac-more-results"><small>已显示 ${this.limit} / ${total} ${folded?'项':'个项目'}</small>${button('show-more','显示更多'+pageIcon('down'))}</div>`;
  }
  private showMoreWorks(trigger: HTMLButtonElement): void {
    const grid = this.root.querySelector<HTMLElement>('.sac-home-cards');
    const footer = trigger.closest('.sac-more-results');
    if (!grid || !footer || grid.nextElementSibling !== footer) return;
    const matches = this.groupRows(this.byStatus(this.homeWorks()));
    const offset = this.limit;
    this.limit += workBatchSize;
    grid.insertAdjacentHTML('beforeend',this.groupCards(matches,offset));
    footer.outerHTML = this.moreWorks(matches.rows.length,matches.folded);
    this.refreshProjectTasks();
    this.focusPanel?.paint();
    this.scheduleReadingLabels();
    const next=matches.rows[offset];
    if(!next)return;
    const target=Array.from(grid.querySelectorAll<HTMLButtonElement>('[data-page-action=detail]')).find(row=>row.dataset.workId===next.id)
      ??Array.from(grid.querySelectorAll<HTMLButtonElement>('[data-page-action=toggle-group]')).find(row=>row.dataset.group===groupOf(next));
    target?.focus({preventScroll:true});
  }
  private groupRows(rows:CatalogWork[]){
    const counts=new Map<string,number>();
    const headings=this.group===undefined&&rows.some(row=>groupOf(row));
    const canFold=headings&&!this.query.trim();
    let folded=false;
    if(headings){
      // A folded group takes one slot, regardless of how many works it holds.
      // Never mount hidden cards or start their reading-progress checks.
      rows=rows.filter(row=>{
        const key=groupOf(row);
        if(key===undefined)return true;
        const count=counts.get(key)??0;
        counts.set(key,count+1);
        if(!canFold||!this.foldedGroups.has(key))return true;
        folded=true;
        return !count;
      });
    }
    return {rows,counts,headings,canFold,folded};
  }
  private groupCards({rows,counts,headings,canFold}:ReturnType<WorkPage['groupRows']>,start=0){
    let html='';
    for(let index=start;index<Math.min(rows.length,this.limit);index++){
      const row=rows[index],key=groupOf(row);
      const folded=canFold&&key!==undefined&&this.foldedGroups.has(key);
      if(headings&&(index===0||key!==groupOf(rows[index-1]))){
        const title=key===undefined?'暂不可读取':esc(key||'未分组');
        const heading=canFold&&key!==undefined?button('toggle-group',pageIcon(folded?'next':'down')+title+'<span>'+counts.get(key)+'</span>',
          'data-group="'+esc(key)+'" aria-expanded="'+!folded+'"'):title;
        html+='<h3 data-work-group-heading>'+heading+'</h3>';
      }
      if(!folded)html+=this.card(row);
    }
    return html;
  }
  private homeWorkResults(works: CatalogWork[]): string {
    if (!this.snapshot?.works.length && !works.length) {
      if (this.snapshot?.error) return '<p class="sac-page-empty">项目列表暂不可读取。</p>';
      if (!this.snapshot || this.loading) return '<p class="sac-page-empty">正在读取项目列表…</p>';
      return `<div class="sac-first-use" data-first-use><p>还没有项目。可以新建，也可以从已有文档开始。</p>${button('create-existing','使用已有文档')}</div>`;
    }
    if(this.scenes&&this.area==='home'){
      if(!works.length)return '<p class="sac-page-empty">暂无进行中的项目。</p>';
      return '<div class="sac-resume-list">'+works.map(row=>{
        const title=esc(row.record.value!.title),id=esc(row.id),group=groupOf(row);
        const color=this.colorButton(row.record.value,pageIcon('layers'));
        const disclosure=this.projectDisclosure(row,true);
        return `<article data-work-card="${id}" aria-label="${title}"${projectStyle(row.id)}${disclosure?' class="sac-project-row"':''}>
          ${color}${button('detail',(color?'':pageIcon('layers'))+'<strong>'+title+'</strong>'+(group?'<span>'+esc(group)+'</span>':'')+(disclosure?'':pageIcon('next')),
            'data-work-id="'+id+'" aria-label="进入项目 '+title+'"')}
          ${disclosure?projectProgress:''}
          ${this.projectTaskActions(row,true,disclosure?.toggle)}
          ${disclosure?this.projectFiles(row):this.homeEntries(row)}
          ${disclosure?.host??''}
        </article>`;
      }).join('')+'</div>';
    }
    const matches = this.byStatus(works);
    const unreadable = works.filter(row => !row.record.value).length;
    const warning = unreadable ? `<p class="sac-page-error" role="status">${unreadable} 个项目的状态暂不可读取。${button('refresh', '重试读取')}</p>` : '';
    if (!matches.length) {
      if(this.hideBooks&&!works.length&&this.snapshot?.works.some(row=>row.record.value?.bookSourceId)&&!this.query.trim())
        return '<p class="sac-page-empty">没有可显示的项目。可在「显示内容」中勾选「显示阅读项目」。</p>';
      if(this.status==='all'&&this.hideCompleted&&works.length)
        return '<p class="sac-page-empty">符合条件的项目均已完成。可在「已完成」中查看，或取消隐藏。</p>';
      const empty = this.query.trim() || this.group!==undefined ? '没有符合条件的项目。' : `暂无「${homeStatusLabels[this.status]}」项目。`;
      return warning || `<p class="sac-page-empty" role="status">${empty} ${button('clear-filters','清除筛选')}</p>`;
    }
    if(this.area==='works'&&this.timelineMode&&this.canTimeline)return warning+'<div data-time-host></div>';
    const grouped=this.groupRows(matches),cards=this.groupCards(grouped);
    return `${warning}<div class="sac-page-grid sac-home-cards">${cards}</div>${this.moreWorks(grouped.rows.length,grouped.folded)}`;
  }
  private tools(): string {
    const {shortcuts,todos,settings,todayNote} = this.options.actions;
    const dialog = 'aria-haspopup="dialog"';
    return [
      todayNote ? toolButton('today-note','document','今日笔记') : '',
      todos && !(this.homeTodos&&this.route.kind==='home') && !(this.options.projectService&&this.route.kind==='detail') ? toolButton('todos','todos',this.route.kind==='detail'?taskLabels.work:taskLabels.inbox,dialog) : '',
      this.options.actions.calendar && !(this.homeCalendar&&this.route.kind==='home') ? toolButton('calendar','planned','日历',dialog) : '',
      shortcuts ? toolButton('shortcuts','shortcuts','快捷操作',dialog) : '',
      settings ? toolButton('settings','settings',globalSettingsLabel,dialog) : '',
    ].join('');
  }
  private home(feedback:string): string {
    const shelf=this.options.shelf?'<section data-reading-shelf aria-label="阅读书架"></section>':'';
    if(this.scenes&&this.area==='shelf')return `<main class="sac-home-main" aria-label="书架">${feedback}${shelf}</main>`;
    const works = this.homeWorks();
    const search = this.snapshot?.works.length || this.query ? searchField('work',this.query) : '';
    const context = this.context && isValidDocumentRootId(this.context.documentId) ? this.context : null;
    const document = context ? `<section class="sac-home-document" aria-label="当前文档">
      ${pageIcon('document')}<div><span class="sac-home-eyebrow">当前文档</span><h3>${esc(context.title || '未命名文档')}</h3></div>
      <div class="sac-page-actions">${this.options.actions.startDocument ? button('start-document','打开当前文档协作') : ''}${this.snapshot?.works.length ? button('link-list','关联到项目') : ''}</div></section>` : '';
    if(this.scenes){
      const home=this.area==='home';
      const create=toolButton('create','create',createProjectLabel);
      return `<main class="sac-home-main" aria-label="${home?'首页':projectLabel}">
        ${home?shelf+'<section data-home-calendar aria-label="日历"></section>':''}
        <header class="sac-page-header">
          <h2>${home?'最近项目':projectLabel}</h2>${home?'':this.timelineSwitch()}
          ${home?'':'<div class="sac-work-filters">'+search+
            (this.options.projectService&&this.homeCalendar?'<select data-project-tag hidden aria-label="筛选项目中的任务标签" title="筛选项目中的任务，进度按全部任务计算"></select>':'')+
            (this.options.actions.setGroup?'<select data-project-group-filter hidden aria-label="按分组筛选项目、任务和日历"></select>':'')+'</div>'}
          <div class="sac-page-actions">
            ${toolButton('refresh','refresh','刷新')}
            ${home?button('navigate',workListLabel+pageIcon('next'),'data-area="works"'):''}
            ${create}
          </div>
          ${this.focusPanel?focusSummary:''}
        </header>
        ${home?'':this.homeFilters(works)}
        ${feedback}<div data-home-work-results>${this.homeWorkResults(works)}</div>${document}
        ${home?this.homeTodos?.markup(true)??'':''}
      </main>`;
    }
    const tools = this.tools();
    return `<div class="sac-home-layout">
      <nav class="sac-home-rail" aria-label="工作台导航">
        <strong aria-current="page">${pageIcon('layers')}<span class="sac-home-brand">${esc(workbenchName)}${workbenchSubtitle ? ` <small>${esc(workbenchSubtitle)}</small>` : ''}</span></strong>
        <div class="sac-rail-controls">
          ${this.homeTodos?`<div class="sac-rail-links">
            ${toolButton('jump-works','layers',projectLabel)}
            ${toolButton('quick-todos','checklist',taskLabels.tasks,'aria-haspopup="dialog"')}
          </div>`:''}
          ${this.options.actions.setGroup?'<select data-work-group-filter aria-label="选择分组，筛选项目、日历和任务" hidden></select>':''}
          ${tools ? `<div class="sac-rail-tools"><span class="sac-home-eyebrow">常用工具</span>${tools}</div>` : ''}
        </div>
        <span class="sac-home-eyebrow">项目状态</span>${this.homeFilters(works)}
      </nav>
      <main class="sac-home-main" aria-label="${workListLabel}">
        ${this.homeCalendar?'<section data-home-calendar aria-label="日历"></section>':''}
        <header class="sac-page-header">
          <h2>${projectLabel}</h2>
          ${search}
          <div class="sac-page-actions">${toolButton('refresh','refresh','刷新')}${toolButton('create','create',createProjectLabel)}</div>
          ${this.focusPanel ? focusSummary : ''}
        </header>
        ${feedback}<div data-home-work-results>${this.homeWorkResults(works)}</div>${document}
        ${this.homeTodos?.markup()??''}
      </main>
      ${this.tasksEnabled ? this.homeTasks() : ''}
    </div>`;
  }
  private homeTasks(): string {
    const search = this.options.taskReader ? `<label>搜索任务<input data-page-task-search placeholder="搜索任务标题或备注" maxlength="100" value="${esc(this.taskQuery)}"></label>` : '';
    return `<aside class="sac-home-aside"><section class="sac-task-panel" aria-label="${taskLabels.tasks}"><div class="sac-section-heading"><h3>全部未完成任务</h3>
      ${this.options.actions.createTask ? button('create-task',taskLabels.create) : ''}</div><p class="sac-task-source">来自任务笔记管理</p>${search}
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
    const mainSelector=workspaceScreenSelector(!!this.scenes);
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
    if(this.disposed||this.diary)return;
    this.stopProjectTasks();
    this.releaseProjectViews();
    this.releaseShelf();
    this.clearStatusFeedback();
    const sameList = this.route.kind !== 'detail' &&
      this.root.querySelector<HTMLElement>('[data-work-page]')?.dataset.workPage === this.route.kind;
    const scroll = this.returnScroll ?? (sameList ? this.parkedRows?.scrollTop ?? this.root.firstElementChild?.scrollTop : undefined);
    const search = sameList ? this.root.querySelector<HTMLInputElement>('[data-work-search]:focus') : null;
    this.parkedRows=undefined;this.scrollTop=0;
    if(this.botPanel&&!this.botPanel.current())this.closeBotRooms();
    this.closeMaterialMap?.();this.closeMaterialMap=undefined;
    const selected = this.root.querySelector('article[aria-current="true"]');
    const rowFocused = Boolean(selected && this.root.ownerDocument.activeElement === selected);
    const focusedFilter = this.root.querySelector<HTMLElement>('[data-home-status]:focus')?.dataset.homeStatus;
    const data=this.snapshot;
    if(!this.onShelf&&this.route.kind==='home'&&(this.group!==this.taskGroup?.name||this.scopeWork!==this.taskGroup?.workId))this.syncTaskGroup();
    if(this.scenes&&this.panelArea){
      this.renderScene();
      const field=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
      if(field)this.syncGroupFilter(field);
      return;
    }
    const modelWork=this.displayedFocusWork();
    if(modelWork){if(this.root.dataset.modelChatWork!==modelWork)this.root.dataset.modelChatWork=modelWork;}else if(this.root.dataset.modelChatWork)delete this.root.dataset.modelChatWork;
    const taskWork = this.route.kind === 'detail' && this.route.section === 'tasks' ? this.route.workId : undefined;
    if (taskWork && data?.works.some(row => row.id === taskWork && row.record.value?.id === taskWork)) {
      if (this.root.dataset.workTasksId !== taskWork) this.root.dataset.workTasksId = taskWork;
    } else if (this.root.dataset.workTasksId) delete this.root.dataset.workTasksId;
    const feedback = `${this.loading ? '<p role="status">正在读取项目…</p>' : ''}${data?.error ? errorMarkup(data.error) : ''}${this.notice ? `<p role="status" aria-live="polite" class="sac-page-notice" data-page-notice>${esc(this.notice)}</p>` : ''}`;
    let body: string;
    if (this.route.kind === 'detail') body = this.details(this.route.workId,this.route.section);
    else if (this.route.kind === 'list') {
      body = `<div class="sac-section-heading"><h2>选择要关联的项目</h2></div>
        ${this.context ? `<p>待关联文档 · ${esc(this.context.title || this.context.documentId)}</p>${this.filters()}`
          : '<p role="status">请返回项目，重新选择要关联的文档。</p>'}`;
    } else body = this.home(feedback);
    const previous=this.history.at(-1);
    const backLabel=this.options.projectService?'返回'+this.sourceLabel(previous?.route??{kind:'home'},previous?.area??'home'):
      previous?.route.kind==='home'&&previous.area==='calendar'?'返回日历':'返回';
    const header = this.route.kind === 'home' ? '' : `
      <header class="sac-page-header">
        <nav class="sac-breadcrumb" aria-label="工作台导航">
          ${toolButton('back','back',backLabel)}${this.scenes?'':button('home','首页')}${this.options.projectService&&this.route.kind==='detail'?'':pageIcon('next')+'<span aria-current="page">'+(this.route.kind==='detail'?projectLabel:'关联文档')+'</span>'}
        </nav>
        <div class="sac-page-actions">${this.scenes?(this.route.kind==='detail'&&this.options.actions.todos&&!this.options.projectService?toolButton('todos','checklist',taskLabels.work,'aria-haspopup="dialog"'):''):this.tools()}${toolButton('refresh','refresh','刷新')}</div>
      </header>${feedback}`;
    const content=`<div class="sac-page-inner" data-work-page="${this.route.kind}">${header}${body}</div>`;
    const screen=this.scenes
      ?`<div class="sac-work-page" data-scene="${this.route.kind==='home'?this.area:this.route.kind}"><div class="sac-desk">${this.nav()}${content}</div></div>`
      :`<div class="sac-work-page">${content}</div>`;
    if (!this.renderAroundFocusedTimer(screen)) {
      const previous=this.root.firstElementChild;
      if((this.botPanel||this.pdfPicker||this.epubPicker)&&previous?.classList.contains('sac-work-page'))previous.outerHTML=screen;
      else this.root.innerHTML=screen;
    }
    if(this.pending||this.loading)this.setPending(this.pending);
    const groupFilter=this.root.querySelector<HTMLElement>('[data-work-group-filter]');
    if(groupFilter)this.syncGroupFilter(groupFilter);
    if(this.scenes&&(this.route.kind!=='home'||this.area!=='home'))this.homeTodos?.park();
    this.syncSummaryAction();
    this.homeCalendar?.mount(this.root.querySelector('[data-home-calendar]'));
    this.mountShelf();
    this.mountTimeline();
    this.mountGraph();
    if(this.route.kind==='detail'||this.area==='works'||this.area==='home'&&this.options.projectService)this.refreshProjectTasks();
    this.focusPanel?.paint();
    this.syncPdfControls();
    this.syncEpubControls();
    this.scheduleReadingLabels();
    this.revealRequestedRow(rowFocused);
    if (scroll !== undefined && this.root.firstElementChild) {
      this.root.firstElementChild.scrollTop = scroll;
      this.scrollTop = scroll;
      if (!this.loading) this.returnScroll = undefined;
    }
    this.restoreReadingPosition();
    if (search && isWorkPageVisible(this.root)) {
      const input = this.root.querySelector<HTMLInputElement>('[data-work-search]');
      input?.focus({preventScroll:true});
      input?.setSelectionRange(search.selectionStart,search.selectionEnd,search.selectionDirection ?? 'none');
      this.returnFocus = undefined;
    }
    if (this.route.kind === 'home' && focusedFilter && Object.hasOwn(homeStatusLabels, focusedFilter) && isWorkPageVisible(this.root)) {
      this.root.querySelector<HTMLButtonElement>(`[data-home-status="${focusedFilter}"]`)?.focus({preventScroll:true});
      this.returnFocus = undefined;
    }
    const focus = this.returnFocus;
    if (focus && this.route === focus.route && !this.loading && isWorkPageVisible(this.root)) {
      const buttons = this.root.querySelectorAll<HTMLButtonElement>(`[data-page-action="${focus.action}"]`);
      const target = [...buttons].find(el => (!('workId' in focus) || el.dataset.workId === focus.workId) && (!('taskId' in focus) ||
        (el.dataset.taskId === focus.taskId && el.dataset.documentId === focus.documentId && el.dataset.relation === focus.role)));
      this.returnFocus = undefined;
      if (target) target.focus({preventScroll:focus.action==='detail'||focus.action==='work-settings'});
      else if ((focus.action === 'detail' || !('workId' in focus)) && this.route.kind === 'home') {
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
