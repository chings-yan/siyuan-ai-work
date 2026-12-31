import {projectLabel} from './destinations.ts';
import {taskLabels} from '../todos/labels.ts';
import type {TodoSeed,WorkGroupScope} from '../todos/types.ts';
import {filterStatus,type FilterSnapshot} from '../todos/saved-filters.ts';
import {defaultCalendarView,type PlanView} from './calendar-schedule.ts';
import {pageIcon,type PageIcon} from './page-icons.ts';

export type WorkArea='home'|'shelf'|'calendar'|'works'|'tasks'|'inbox';
type TaskArea='tasks'|'inbox';
type DateState={day:string;view?:PlanView;category?:string;planning:boolean};
type TaskState=FilterSnapshot & Pick<TodoSeed,'layout'|'unassigned'>;
interface Mounted<T> {
  canLeave(silent?:boolean):boolean;
  readonly projectCounts?:ReadonlyMap<string,number>;
  applyProjectScope?(select:()=>WorkGroupScope|undefined,unassigned?:boolean):boolean|undefined;
  refreshTasks?():void;
  snapshot():T;
  dispose():void|Promise<void>;
}
export interface ScenePorts {
  calendar(host:HTMLElement,state:DateState,group:WorkGroupScope|undefined,closed:()=>void):Mounted<DateState>;
  tasks(host:HTMLElement,seed:TodoSeed,section:(area:TaskArea)=>void,closed:()=>void):Mounted<TaskState>;
}
const links:[WorkArea,PageIcon,string][]=[
  ['home','home','首页'],['shelf','book','书架'],['calendar','planned','日历'],
  ['works','layers',projectLabel],['tasks','checklist',taskLabels.tasks],['inbox','todos',taskLabels.inbox]
];
export const dockDestinations=[
  ['home','home','首页'],['daily-note','document','今日笔记'],['calendar','planned','日历'],
  ['works','layers',projectLabel],['todos','checklist',taskLabels.tasks],['inbox','todos',taskLabels.inbox]
] as const;
export function navigation(area:WorkArea,tools:string,filter:boolean,shelf=false,todayNote=false,writing:boolean|'history'=false,
  hint:(key:string)=>string=()=>''){
  const today=todayNote?`<button type="button" data-page-action="today-note" title="${writing==='history'?'回到今天的笔记':'在工作台写今天的日记'}" ${hint('daily-note')} ${writing===true?'aria-current="page"':''}>${pageIcon('document')}<span>今日笔记</span></button>`:'';
  const entries=links.filter(([id])=>shelf||id!=='shelf').map(([id,icon,name])=>(id==='calendar'?today:'')+
    `<button type="button" data-page-action="navigate" data-area="${id}" ${hint(id==='tasks'?'todos':id)} ${!writing&&area===id?'aria-current="page"':''}>${pageIcon(icon)}<span>${name}</span></button>`).join('');
  return `<nav class="sac-work-nav" aria-label="工作台主导航">
    <div class="sac-nav-pages">${entries}</div>
    ${!writing&&area==='inbox'?'<div data-inbox-projects data-work-group-filter role="group" aria-label="分配到项目"></div>':
      filter?`<div class="sac-nav-groups" data-work-group-filter role="group" aria-label="${area==='tasks'?'按项目筛选任务':'项目范围'}" hidden></div>`:''}
    <div class="sac-nav-actions">${tools}</div>
  </nav>`;
}
export function isArea(value?:string):value is WorkArea{return links.some(([key])=>key===value);}
export function isPanel(value:WorkArea):value is 'calendar'|TaskArea{
  return value==='calendar'||value==='tasks'||value==='inbox';
}

// The owner keeps only small view preferences across mounts, never a second
// list, storage subscription, schedule board or copy of a task journal.
export class WorkScenes {
  private live?:{panel:Mounted<DateState|TaskState>;token:object};
  private tasks?:TaskState;
  private parkedTaskStatus?:TodoSeed['status'];
  private inbox?:TaskState;
  private lastCalendar?:DateState;
  constructor(private ports:ScenePorts,private readonly changed:(state:{day?:string;category?:string;view?:PlanView})=>void){}
  get mounted(){return !!this.live;}
  get state(){return this.live?.panel.snapshot();}
  canLeave(silent=false){return this.live?.panel.canLeave(silent)??true;}
  refreshTasks(){
    const panel=this.live?.panel;
    if(!panel?.refreshTasks)return false;
    panel.refreshTasks();return true;
  }
  get projectCounts(){return this.live?.panel.projectCounts;}
  applyProjectScope(select:()=>WorkGroupScope|undefined,unassigned=false){
    return this.live?.panel.applyProjectScope?.(select,unassigned);
  }
  forgetFilter(){if(this.tasks)this.tasks={layout:this.tasks.layout,view:'all',category:this.tasks.category,status:this.tasks.status};}
  // Opening a specific preview must not inherit an unrelated search or completed filter.
  showTaskList(view:'today'|'all'){this.tasks={view,status:'open'};}
  expandAgenda(){this.lastCalendar=undefined;}
  mount(area:'calendar'|TaskArea,host:HTMLElement,scope:DateState&Pick<TodoSeed,'selectScope'|'unassigned'>&{group?:WorkGroupScope;hiddenWorks?:ReadonlySet<string>;workNames?:ReadonlyMap<string,string>},section:(area:TaskArea)=>void,closed:()=>void){
    if(this.live)return;
    const token={};
    const current=()=>this.live?.token===token;
    const close=()=>{if(current()){this.release(false);closed();}};
    if(area==='calendar'){
      const previous=this.lastCalendar;
      const state={day:scope.day,category:scope.category,planning:previous?.planning??true,
        view:previous?.view==='day'&&previous.day===scope.day?'day' as const:scope.view??defaultCalendarView};
      this.live={panel:this.ports.calendar(host,state,scope.group,close),token};
    }else{
      const saved=area==='inbox'?this.inbox:this.tasks;
      const status=saved?.status??this.parkedTaskStatus;
      const seed:TodoSeed={
        selectScope:scope.selectScope,
        keyword:saved?.keyword,filters:saved?.filters,workNames:scope.workNames,hiddenWorks:scope.hiddenWorks,
        ...(area==='inbox'?{view:'inbox',category:saved?.category}
          :{...scope.unassigned&&{unassigned:true},...status&&{status},layout:this.tasks?.layout??(this.tasks?'list':'board'),view:this.tasks?.view??'all',category:scope.category,group:scope.group})
      };
      this.live={panel:this.ports.tasks(host,seed,next=>{if(current())section(next);},close),token};
    }
  }
  // Refreshing the same page preserves the live status. Navigation leaves
  // it unspecified so the next entry can apply the user's opening preference.
  park(){this.release(true,true);}
  release(dispose=true,park=false){
    // Navigation can leave a parked diary source with no panel mounted.
    if(!park)this.parkedTaskStatus=undefined;
    const live=this.live;
    if(!live)return;
    this.live=undefined;
    const state=live.panel.snapshot();
    if('day' in state){
      this.lastCalendar=state;
      this.changed(state);
    }else if(state.view==='inbox')this.inbox=state;
    else {
      const {view,category,layout,keyword,filters}=state;
      this.tasks={view:view==='done'?'all':view,category,layout,keyword,filters};
      if(park)this.parkedTaskStatus=filterStatus(state);
      this.changed({category});
    }
    if(dispose)void live.panel.dispose();
  }
}
