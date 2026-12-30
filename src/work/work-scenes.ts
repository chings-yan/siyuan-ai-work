import {projectLabel} from './destinations.ts';
import {taskLabels} from '../todos/labels.ts';
import type {TodoFilters,TodoSeed,WorkGroupScope} from '../todos/types.ts';
import type {TodoView} from '../todos/projection.ts';
import {defaultCalendarView,type PlanView} from './calendar-schedule.ts';
import {pageIcon,type PageIcon} from './page-icons.ts';

export type WorkArea='home'|'shelf'|'calendar'|'works'|'tasks'|'inbox';
type TaskArea='tasks'|'inbox';
type DateState={day:string;view?:PlanView;category?:string;planning:boolean};
type TaskState={layout?:TodoSeed['layout'];view:TodoView;category?:string;keyword?:string;filters?:TodoFilters};
interface Mounted<T> {
  canLeave(silent?:boolean):boolean;
  applyProjectScope?(select:()=>WorkGroupScope|undefined):boolean|undefined;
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
      filter?'<div class="sac-nav-groups" data-work-group-filter role="group" aria-label="项目范围" hidden></div>':''}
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
  private inbox?:TaskState;
  private lastCalendar?:DateState;
  constructor(private ports:ScenePorts,private readonly changed:(state:{day?:string;category?:string;view?:PlanView})=>void){}
  get mounted(){return !!this.live;}
  get state(){return this.live?.panel.snapshot();}
  canLeave(silent=false){return this.live?.panel.canLeave(silent)??true;}
  applyProjectScope(select:()=>WorkGroupScope|undefined){
    return this.live?.panel.applyProjectScope?.(select);
  }
  forgetFilter(){if(this.tasks)this.tasks={layout:this.tasks.layout,view:'all',category:this.tasks.category};}
  // Opening a specific preview must not inherit an unrelated search or completed filter.
  showTaskList(view:'today'|'all'){this.tasks={view};}
  expandAgenda(){this.lastCalendar=undefined;}
  mount(area:'calendar'|TaskArea,host:HTMLElement,scope:DateState&{group?:WorkGroupScope;hiddenWorks?:ReadonlySet<string>;workNames?:ReadonlyMap<string,string>},section:(area:TaskArea)=>void,closed:()=>void){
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
      const seed:TodoSeed={
        keyword:saved?.keyword,filters:saved?.filters,workNames:scope.workNames,hiddenWorks:scope.hiddenWorks,
        ...(area==='inbox'?{view:'inbox',category:saved?.category}
          :{layout:this.tasks?.layout??(this.tasks?'list':'board'),view:this.tasks?.view??'all',category:scope.category,group:scope.group})
      };
      this.live={panel:this.ports.tasks(host,seed,next=>{if(current())section(next);},close),token};
    }
  }
  release(dispose=true){
    const live=this.live;
    if(!live)return;
    this.live=undefined;
    const state=live.panel.snapshot();
    if('day' in state){
      this.lastCalendar=state;
      this.changed(state);
    }else if(state.view==='inbox')this.inbox=state;
    else {this.tasks=state;this.changed({category:state.category});}
    if(dispose)void live.panel.dispose();
  }
}
