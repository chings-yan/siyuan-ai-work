import {ChoiceRequired,confirmedChoice,savedChoice,type AiChoice} from './assistant.ts';
import {ReminderNotSent,type ReminderTarget} from './hermes.ts';
import type {TodoService} from './service.ts';
import {deadlineOf,todayTime} from './timing.ts';
import {taskLabels} from './labels.ts';
import {todayKey} from './date.ts';

export interface DailyPlan {
  time:string;
  channel:'local'|'hermes'|'both';
  model?:AiChoice;
  target?:ReminderTarget;
}
// v1 kept both a first-day skip and a durable dispatch claim in day.
// Only an explicit deferred flag can release that skip. Old dates remain claims.
type RecordState={plan:DailyPlan;day?:string;deferred?:true;status?:string}
  |{disabled:true;day:string;plan?:never;deferred?:never};
type Item={title:string;due:string;planned?:true;important?:boolean};
interface Options {
  storage?:Pick<Storage,'getItem'|'setItem'|'removeItem'>;
  key:string;
  api:TodoService;
  local:(message:string)=>void;
  now?:()=>Date;
  brief:(root:string,model:AiChoice,tasks:Item[],today:string,signal:AbortSignal)=>Promise<string>;
  send:(target:ReminderTarget,message:string,signal:AbortSignal)=>Promise<void>;
}

function choice<T extends AiChoice|ReminderTarget>(v:T,kinds:string[]):T{
  if(!v || !kinds.includes(v.kind) || typeof v.label!=='string'|| !v.label.trim() || v.label.length>256 ||
    /[\x00-\x1f\x7f]/.test(v.label) || typeof v.key!=='string' || !/^[a-f0-9]{64}$/.test(v.key))throw Error('请选择有效的模型或接收会话。');
  if(v.kind==='api'||v.kind==='codex')return savedChoice(v) as T;
  return {kind:v.kind,label:v.label,key:v.key} as T;
}
function checked(plan:DailyPlan):DailyPlan{
  if(!plan || !['local','hermes','both'].includes(plan.channel) || typeof plan.time!=='string'||
     !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(plan.time))throw Error('请确认提醒时间和接收位置。');
  return {time:plan.time,channel:plan.channel,
    ...(plan.model!==undefined?{model:choice(plan.model,['api','codex'])}:{}),
    ...(plan.channel!=='local'?{target:choice(plan.target!,['chat','room'])}:{})};
}
const clock=(now:Date)=>String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0');
const trimTitle=(s:string)=>Array.from(s.replace(/[\s\x00-\x1f\x7f]+/g,' ').trim()).slice(0,90).join('');
const unavailable=()=>Error('本机提醒设置不可用，请检查思源桌面存储。');
const noDueTasks=taskLabels.emptyToday+'。',changedTasks='任务已变化，未转发。';
// Keep the original dispatch receipt intact. Only display known legacy system messages differently.
function displayStatus(status?:string,day?:string){
  const prefix=day && status?.startsWith(day+' · ')?day+' · ':'';
  if(status===prefix+'没有到期或逾期的待办。')return prefix+'没有到期或逾期的任务。';
  if(status===prefix+'待办已变化，未转发。')return prefix+changedTasks;
  return status;
}
const list=(items:Item[],more:boolean,today:string)=>{
  const lines=items.map((item,i)=>{
    const d=item.due.slice(0,10),time=item.due.slice(11);
    return (i+1)+'. '+(item.important?'★ ':'')+(item.planned?'今天计划':d<today?'逾期 '+d:'今天截止')+(time?' '+time:'')+'  '+item.title;
  });
  return ['任务提醒 · '+today,...lines,...(more?['还有其他记录，请在「今天」里查看。']:[])].join('\n');
};

// Only schedule a single next wake-up. The local record never contains task
// data or credentials. A durable claim precedes both model and chat requests.
export class TodoDaily {
  private timer?:ReturnType<typeof setTimeout>;
  private request?:AbortController;
  private window?:Window;
  private disposed=false;
  constructor(private readonly o:Options){}
  private now(){return this.o.now?.()??new Date();}
  private read():RecordState|undefined{
    const raw=this.o.storage?.getItem(this.o.key);
    if(!raw)return;
    const record=JSON.parse(raw);
    if(record.schema!==1 || (record.day!==undefined && (typeof record.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(record.day)))
      || (record.status!==undefined && typeof record.status!=='string'))throw unavailable();
    if(record.disabled===true && record.day && Object.keys(record).length===3)return {disabled:true,day:record.day};
    if(record.disabled!==undefined || (record.deferred!==undefined && (record.deferred!==true || !record.day)))throw unavailable();
    return {plan:checked(record.plan),day:record.day,deferred:record.deferred,status:record.status};
  }
  current():{plan?:DailyPlan;status?:string}{
    try{
      const record=this.read();
      return record?.plan?{plan:record.plan,status:displayStatus(record.status,record.day)}:{};
    }catch{return {status:'本机设置无法核对，提醒已暂停，请重新设置。'};}
  }
  private write(record:RecordState){
    const {key,storage}=this.o;
    const text=JSON.stringify({schema:1,...record});
    if(!storage)throw unavailable();
    storage.setItem(key,text);
    if(storage.getItem(key)!==text)throw unavailable();
    return text;
  }
  save(plan?:DailyPlan){
    const {key,storage}=this.o;
    if(!storage || this.disposed)throw unavailable();
    const now=this.now(),today=todayKey(now);
    let claimed:string|undefined;
    try{
      const previous=this.read();
      if(previous?.day && previous.day>=today && !previous.deferred)claimed=previous.day;
    }catch{claimed=today;} // A corrupt receipt cannot prove it is safe to send again today.
    if(!plan){
      // Remove all choices on disable. Keep only the day of a possible dispatch.
      if(claimed)this.write({disabled:true,day:claimed});
      else storage.removeItem(key);
    }else{
      const next=checked(plan);
      if(claimed)this.write({plan:next,day:claimed,status:'已保存，从明天开始提醒。'});
      else if(clock(now)>=next.time)this.write({plan:next,day:today,deferred:true,status:'已保存，从明天开始提醒。'});
      else this.write({plan:next,status:'已保存，将在设定时间提醒。'});
    }
    this.request?.abort();this.schedule();
  }
  private currentDay(){try{return this.read()?.day;}catch{return undefined;}}
  private async collect(){
    const state=await this.o.api.read();
    const items:Item[]=[],today=todayKey(this.now());
    let root='',next:string|undefined;
    // Skip checked/deleted items with bounded reads. Never enumerate notebooks.
    for(let i=0;i<6;i++){
      const page=await this.o.api.page(state,'today',undefined,next);
      next=page.next;
      for(const row of page.rows){
        const m=state.items[row.id];
        const due=m&&todayTime(m,today);
        if(!due || row.done)continue;
        if(!root)root=row.rootId;
        items.push({title:trimTitle(row.title),due,...(due!==deadlineOf(m)?{planned:true as const}:{}),...(m.important?{important:true}:{})});
        if(items.length>24)break;
      }
      if(!next || items.length>24)break;
    }
    return {items:items.slice(0,24),more:!!next||items.length>24,root};
  }
  async preview(){
    const {items,more}=await this.collect();
    return items.length?list(items,more,todayKey(this.now())):more?'已达到读取上限，请在「今天」里继续查看。':noDueTasks;
  }
  async check(){
    if(this.disposed || this.request)return;
    const ctrl=new AbortController();
    this.request=ctrl;
    try{
      const claim=()=>{
        if(ctrl.signal.aborted)return;
        const state=this.read(),now=this.now(),day=todayKey(now);
        if(!state?.plan){
          if(state && state.day<day)this.o.storage?.removeItem(this.o.key);
          return;
        }
        if((state.day && state.day>=day) || clock(now)<state.plan.time)return;
        const raw=this.write({plan:state.plan,day,status:'已开始本次提醒，结果未确认时不会自动重发。'});
        return {raw,plan:state.plan,day};
      };
      const locks=globalThis.navigator?.locks;
      // Reject via a promise even when malformed storage throws synchronously.
      const entry=locks?await locks.request(this.o.key,async()=>claim()):claim();
      if(!entry)return;
      const {day,plan,raw}=entry;
      const live=()=>!ctrl.signal.aborted && day===todayKey(this.now()) && this.o.storage?.getItem(this.o.key)===raw;
      const finish=(status:string)=>{if(live())this.write({plan,day,status:day+' · '+status});};
      if(!live())return;
      try{
        const batch=await this.collect();
        if(!live())return;
        if(!batch.items.length){
          if(batch.more)this.o.local('请在「今天」里继续查看任务。');
          finish(batch.more?'已达到单次读取上限。':noDueTasks);return;
        }
        let text=list(batch.items,batch.more,day),fallback='';
        if(plan.model){
          let brief='';
          try{
            if(!confirmedChoice(plan.model))throw new ChoiceRequired();
            brief=await this.o.brief(batch.root,plan.model,batch.items,day,ctrl.signal);
          }catch(error){
            if(error instanceof ChoiceRequired){
              fallback=plan.model.reselect?'AI 简报已暂停。':'AI 简报已暂停，请在「每日提醒」核对额度并重新选择模型。';
              plan.model={...plan.model,reselect:true};
            }else fallback='AI 暂不可用。';
          }
          if(!live())return;
          const current=await this.collect();
          if(!live())return;
          if(JSON.stringify(batch)!==JSON.stringify(current)){
            this.o.local('任务范围或内容有变化，请在「今天」里查看最新安排。');
            finish(changedTasks);return;
          }
          if(brief)text='今日简报 · '+day+'\n'+brief+'\n\n'+text;
        }
        if(plan.channel!=='hermes' || fallback)this.o.local((fallback?fallback+'以下为本地任务。\n':'')+text);
        if(plan.target && !fallback && live()){
          try{await this.o.send(plan.target,text,ctrl.signal);}
          catch(error){
            const reason=error instanceof ReminderNotSent?error.message:'Hermes 提醒未确认，请核对原会话。';
            const notice=reason+'今天不会自动重发。';
            if(live())this.o.local(notice+(plan.channel==='hermes'?'\n'+text:''));
            finish(notice);return;
          }
        }
        finish(fallback?fallback+'仅在本机提醒。':'已提醒。');
      }catch{
        if(live())this.o.local('任务读取未完成，请打开「今天」核对。');
        finish('提醒未完成，请手动核对。');
      }
    }catch{/* No durable claim, no automatic send. */}
    finally{if(this.request===ctrl)this.request=undefined;}
  }
  start(win:Window){
    if(this.window || this.disposed || !this.o.storage)return;
    this.window=win;
    win.addEventListener('storage',this.changed);
    this.schedule(true);
  }
  private changed=(event:StorageEvent)=>{
    if(event.key!==null && event.key!==this.o.key)return;
    if(this.request && event.newValue!==this.o.storage?.getItem(this.o.key))return;
    this.request?.abort();this.schedule();
  };
  private wake=()=>{this.schedule();};
  private schedule(initial=false){
    clearTimeout(this.timer);
    const win=this.window;
    if(!win || this.disposed)return;
    win.removeEventListener('focus',this.wake);
    let state:RecordState|undefined;
    try{state=this.read();}catch{return;}
    if(!state?.plan)return;
    win.addEventListener('focus',this.wake);
    const now=this.now(),at=new Date(now);
    const [hour,minute]=state.plan.time.split(':').map(Number);
    at.setHours(hour,minute,0,0);
    if(state.day && state.day>=todayKey(now))at.setDate(at.getDate()+1);
    const delay=Math.max(initial?12000:1000,at.getTime()-now.getTime());
    this.timer=setTimeout(()=>{void this.check().finally(()=>{
      // A failed storage write must not turn an overdue reminder into a polling loop.
      if(this.currentDay()===todayKey(this.now()))this.schedule();
    });},delay);
  }
  dispose(){
    this.disposed=true;
    this.request?.abort();
    clearTimeout(this.timer);
    this.window?.removeEventListener('storage',this.changed);
    this.window?.removeEventListener('focus',this.wake);
    this.window=undefined;
  }
}
