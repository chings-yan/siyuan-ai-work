import {todayKey} from './date.ts';
import type {Lane} from './lanes.ts';
import {periodDate,periodWindow} from './period.ts';
import {plannedLane,scopesOf,sourceKey,within,type TodoFilter,type TodoView} from './projection.ts';
import {filterStatus} from './saved-filters.ts';
import type {TodoFields,TodoState} from './service.ts';
import {laterTime,todayTime} from './timing.ts';
import {inWorkGroup,type NativeTodo,type TaskStatus,type TodoKernel,type TodoLink} from './types.ts';

export interface BrowseFilter extends TodoFilter {
  view:TodoView;
  search?:string;
  status?:TaskStatus;
  includeDone?:boolean;
  unassigned?:boolean;
  plan?:boolean;
  board?:boolean;
}
const inScope=(f:BrowseFilter,m:TodoFields)=>f.unassigned?!m.workId:inWorkGroup(f.group,m.workId);
const tagged=(f:BrowseFilter,m:TodoFields)=>f.category===undefined||f.category===(m.category??'');
const statusOf=(f:BrowseFilter)=>f.view==='inbox'?'open':filterStatus(f);
const visibleStatus=(status:TaskStatus,done:boolean)=>status==='all'||done===(status==='done');

function baseFilter(f:BrowseFilter,today:string){
  const span=f.period&&periodWindow(f.period,today);
  return (m:TodoFields)=>{
    if(f.view==='inbox'&&m.workId||f.important&&!m.important||f.hasReminder&&!m.reminder||f.repeating&&!m.repeat)return false;
    if(f.period&&span&&!periodDate(m,f.period,span))return false;
    switch(f.view){
      case 'today':return !!todayTime(m,today);
      case 'later':return !!laterTime(m,today,f.day);
      case 'unscheduled':return !m.due;
      default:return true;
    }
  };
}

export function matchesDraft(f:BrowseFilter,m:TodoFields,title:string,state:TodoState){
  if(!visibleStatus(statusOf(f),false)||!inScope(f,m)||!tagged(f,m)||!baseFilter(f,todayKey())(m))return false;
  if(f.search&&!title.toLowerCase().includes(f.search.toLowerCase()))return false;
  if(!f.source)return true;
  const inbox=state.inbox;
  return !!inbox&&within(scopesOf(state).filter(s=>sourceKey(s)===f.source),{rootId:inbox.id,box:inbox.box??''});
}

const plus=(map:Map<string,number>,name:string)=>map.set(name,(map.get(name)??0)+1);
export class TaskResults {
  readonly projects=new Map<string,number>();
  readonly tags=new Map<string,number>();
  readonly lanes:Record<Lane,string[]>={today:[],later:[],unscheduled:[],done:[]};
  readonly list:string[]=[];
  readonly counts={open:0,done:0,all:0};
  readonly status:TaskStatus;
  readonly total:number;
  constructor(state:TodoState,filter:BrowseFilter,open:string[],done:string[]){
    const today=todayKey(),accept=baseFilter(filter,today),items=state.items;
    this.status=statusOf(filter);
    const board=filter.board&&this.status!=='done';
    const empty:TodoFields={};
    const collect=(ids:string[],completed:boolean)=>{
      const visible=visibleStatus(this.status,completed),status=completed?'done':'open';
      for(const id of ids){
        const m=items[id]??empty;
        if(!accept(m))continue;
        const project=inScope(filter,m),tag=tagged(filter,m);
        // Count the whole scope. Only project the selected status into page IDs.
        if(project&&tag)++this.counts[status];
        if(!visible)continue;
        // Each menu previews the result of replacing just its own criterion.
        if(project)plus(this.tags,m.category??'');
        if(tag)plus(this.projects,m.workId??'');
        if(!project||!tag)continue;
        if(board)this.lanes[completed?'done':plannedLane(m.due,today)].push(id);
        else this.list.push(id);
      }
    };
    collect(open,false);
    if(filter.view!=='inbox')collect(done,true);
    this.counts.all=this.counts.open+this.counts.done;
    this.total=this.counts[this.status];
    const span=filter.period&&periodWindow(filter.period,today);
    const when=(id:string)=>{
      const m=items[id];
      if(!m)return '~';
      if(filter.plan)return m.due||'~';
      if(filter.period&&span)return periodDate(m,filter.period,span)!;
      if(filter.view==='today')return todayTime(m,today)!;
      if(filter.view==='later')return laterTime(m,today,filter.day)!;
      return m.due||m.deadline||'~';
    };
    const order=(a:string,b:string)=>{
      const x=when(a),y=when(b);
      return x===y?Number(!!items[b]?.important)-Number(!!items[a]?.important)||(a<b?1:-1):x<y?-1:1;
    };
    if(board){
      this.lanes.today.sort(order);
      this.lanes.later.sort(order);
    }else if(filter.plan||filter.period||filter.view==='today'||filter.view==='later'||filter.important||filter.repeating||filter.hasReminder)
      this.list.sort(order);
  }
}

// Recheck the collection on every journal read, including changes in other
// windows. Only small, validated source keys are retained across menu changes.
export function taskSources(state:TodoState,f:BrowseFilter){
  const all=scopesOf(state),scopes=all.filter(s=>!f.source||sourceKey(s)===f.source);
  const manual=!f.source||f.source==='manual';
  const ids:string[]=[],tags=new Set<string>();
  let possible=!(f.important||f.hasReminder||f.repeating||f.period);
  for(const id in state.items){
    const m=state.items[id];
    if(m.manual&&manual)ids.push(id);
    if(m.category&&(m.manual||within(all,m)))tags.add(m.category);
    if(!possible&&(!f.important||m.important)&&(!f.hasReminder||m.reminder)&&(!f.repeating||m.repeat)&&
        (!f.period||m.due||m.deadline))possible=true;
  }
  const pending=f.view==='inbox';
  const key=JSON.stringify([f.search,f.source,pending,scopes.map(s=>[s.kind,s.id,s.box]),ids]);
  return {scopes,ids,tags,possible,key,pending};
}

// The native checkbox is authoritative. The local journal has neither completion
// status nor a row for every collected task. Keep only IDs, scoped to this panel.
export class TaskIndex {
  private open:string[]=[];
  private done:string[]=[];
  constructor(readonly key:string){}
  get cacheable(){return this.open.length+this.done.length<=8192;}
  project(state:TodoState,filter:BrowseFilter){return new TaskResults(state,filter,this.open,this.done);}
  // Both ID lists follow the scan's descending block order. Preserve it
  // when applying one verified marker write, including an undo on a later page.
  private position(ids:string[],id:string){
    let lo=0,hi=ids.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(ids[mid]>id)lo=mid+1;else hi=mid;
    }
    return lo;
  }
  afterToggle(task:NativeTodo){
    const from=task.done?this.open:this.done,to=task.done?this.done:this.open;
    const start=this.position(from,task.id),end=this.position(to,task.id);
    if(to[end]===task.id)return this;
    if(from[start]!==task.id)return;
    from.splice(start,1);
    to.splice(end,0,task.id);
    return this;
  }
  matchesStatus(rows:readonly NativeTodo[]){
    return rows.every(row=>row.done===(this.done[this.position(this.done,row.id)]===row.id));
  }
  static async read(kernel:TodoKernel,state:TodoState,f:BrowseFilter,source:ReturnType<typeof taskSources>,current:()=>boolean){
    const {scopes,ids,pending,key}=source,index=new TaskIndex(key);
    const manual=!f.source||f.source==='manual';
    if(!ids.length&&!scopes.length)return index;
    let cursor:string|undefined;
    const limit=256;
    while(current()){
      const query={ids,scopes,cursor,limit,search:f.search,...pending&&{done:false}};
      const batch:TodoLink[]=await (kernel.scan?.(query)??kernel.list(query));
      if(!current())return index;
      for(const t of batch){
        const m=state.items[t.id];
        if(m&&(m.rootId!==t.rootId||m.box!==t.box))continue;
        if(manual&&m?.manual||within(scopes,t))(t.done?index.done:index.open).push(t.id);
      }
      if(batch.length<limit)break;
      const next=batch.at(-1)!.id;
      if(cursor&&next>=cursor)throw Error('任务读取顺序异常，请刷新后重试。');
      cursor=next;
    }
    return index;
  }
}

export async function readVisible(kernel:TodoKernel,state:TodoState,ids:string[],filter:BrowseFilter){
  if(!ids.length)return [];
  const rows=await kernel.list({ids,limit:ids.length,search:filter.search});
  const byId=new Map(rows.map(t=>[t.id,t]));
  const accept=baseFilter(filter,todayKey()),status=statusOf(filter),visible:NativeTodo[]=[];
  const scopes=scopesOf(state).filter(s=>!filter.source||sourceKey(s)===filter.source);
  for(const id of ids){
    const t=byId.get(id),m=state.items[id];
    if(!t||m&&(m.rootId!==t.rootId||m.box!==t.box)||!visibleStatus(status,t.done)||!accept(m??{}))continue;
    if((!filter.source||filter.source==='manual')&&m?.manual||within(scopes,t))visible.push(t);
  }
  return visible;
}
