import {isValidDocumentRootId as validId} from '../core.ts';
import {ChoiceRequired,confirmedChoice,savedChoice,sameChoice,type AiChoice} from '../todos/assistant.ts';
import {todayKey} from '../todos/date.ts';
import {checkDay} from './calendar-schedule.ts';
import {journalId,changeLocal,readLocal} from './local-journal.ts';
import type {StoragePort} from './store.ts';
import {diaryLabel,type DiaryNative,type DiaryBlock} from './diary-native.ts';

export type DiaryRef={id:string;book:string;day:string};
export type DiaryOptions={enabled:boolean;timed:boolean;time:string;leave:boolean;scope:'doc'|'block';model?:AiChoice};
export const defaultDiaryOptions:DiaryOptions={enabled:false,timed:true,time:'22:30',leave:true,scope:'doc'};
type Job=DiaryRef&{proof?:string;base?:string;failed?:boolean};
type Session={ref:DiaryRef;flush:()=>Promise<boolean>;dirty:boolean;revision:number;base?:string};
type State={schema:1;options:DiaryOptions;jobs:Job[]};
type Fingerprint={id:string;hash:string;anchors?:string[]};
type Port={
  storage:StoragePort;
  native:Pick<DiaryNative,'body'|'related'|'forTag'|'append'>;
  verify:(ref:DiaryRef)=>Promise<boolean>;
  generate:(doc:string,model:AiChoice,paragraphs:string[],signal:AbortSignal)=>Promise<string[][]>;
  report:(message:string)=>void;
  now?:()=>Date;
  connecting?:()=>boolean;
};
const key='daily-tag-queue-v1',cacheKey=(id:string)=>'daily-tag-hashes-'+id;
// Reconfirming the same model keeps pending paragraphs and their baseline.
// Recheck consent separately before each request and any subsequent writes.
const stamp=(s:DiaryOptions)=>journalId([1,s.model?.key,s.scope]);
const sameApproval=(a:DiaryOptions,b:DiaryOptions)=>a.scope===b.scope&&
  (a.model&&b.model?sameChoice(a.model,b.model):a.model===b.model);
const reselect='提炼已暂停，请在「今日笔记」设置中核对额度并重新选择模型。';
const valid=(ref:DiaryRef)=>!!ref&&validId(ref.id)&&validId(ref.book)&&typeof ref.day==='string'&&checkDay(ref.day);
const same=(a:DiaryRef,b:DiaryRef)=>a.id===b.id&&a.book===b.book&&a.day===b.day;
const refOf=({id,book,day}:DiaryRef)=>({id,book,day});
const tagHash=(s:string)=>journalId([diaryLabel(s).toLowerCase()]);
const digest=(rows:DiaryBlock[])=>journalId(rows.map(b=>[b.id,b.text]));
const stale='日记、笔记本或设置已变化，请核对后重试。';
const problem='暂时无法提炼，请核对模型和日记后重试。';
function options(value:DiaryOptions){
  const {enabled,timed,time,leave,scope,model}=value;
  if([enabled,timed,leave].some(x=>typeof x!=='boolean')||!['doc','block'].includes(scope)||
    typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))throw Error('请检查提炼设置和时间。');
  if(enabled&&!timed&&!leave)throw Error('请选择定时或离开时处理。');
  if((enabled&&!model)||(model&&(!['api','codex'].includes(model.kind)||typeof model.key!=='string'||!/^[a-f0-9]{64}$/.test(model.key)
      ||typeof model.label!=='string'||!model.label||model.label.length>512)))throw Error('请先选择可用模型。');
  return {enabled,timed,time,leave,scope:scope as 'doc'|'block',...(model?{model:savedChoice(model)}:{})};
}
function state(raw:unknown):State{
  if(raw===undefined||raw==='')return {schema:1,options:{...defaultDiaryOptions},jobs:[]};
  const data=raw as State;
  if(data?.schema!==1||!Array.isArray(data.jobs)||data.jobs.some(job=>!valid(job)))throw Error('无法读取提炼队列。');
  return {schema:1,options:options(data.options),jobs:data.jobs};
}
function hashes(raw:unknown){
  const value=raw as {stamp:string;rows:Fingerprint[]};
  if(!value||!Array.isArray(value.rows)||!value.rows.every(row=>validId(row?.id)&&typeof row.hash==='string'))return;
  return value;
}

const baselineId=(record:{stamp:string;rows:Fingerprint[]})=>journalId([record.stamp,record.rows.map(row=>[row.id,row.hash])]);

// Serialize the entire decision to send, across SiYuan windows. File write
// locks alone cannot prevent two workers charging for the same queued edit.
const localRuns=new Map<string,Promise<void>>();
async function exclusive(id:string,run:()=>Promise<void>){
  if(globalThis.navigator?.locks)return navigator.locks.request('duxing-diary-run-'+id,run);
  const queued=(localRuns.get(id)??Promise.resolve()).then(run,run);
  localRuns.set(id,queued);
  try{await queued;}finally{if(localRuns.get(id)===queued)localRuns.delete(id);}
}

// Only a dirty document's identity is queued. Text stays in SiYuan, including
// when closing the application. Per-note caches contain opaque hashes only.
export class DiaryTags {
  private data=state(undefined);
  private ready?:Promise<void>;
  private disposed=false;
  private alarm?:ReturnType<typeof setTimeout>;
  private session?:Session;
  private checkpointTimer?:ReturnType<typeof setTimeout>;
  private active?:{id:string;controller:AbortController};
  private listeners=new Set<()=>void>();
  private last?:{id:string;text:string};
  private draining?:Promise<void>;
  private generation=0;
  constructor(private port:Port){}
  get settings(){return this.data.options;}
  get jobs():readonly Job[]{return this.data.jobs;}
  get busy(){return this.active?.id;}
  get native(){return this.port.native;}
  private now(){return this.port.now?.()??new Date();}
  observe(fn:()=>void){this.listeners.add(fn);return ()=>{this.listeners.delete(fn);};}
  private notify(){if(!this.disposed)for(const fn of this.listeners)fn();}
  status(id:string){
    if(this.busy===id)return '正在提炼…';
    if(this.settings.model&&!confirmedChoice(this.settings.model))return reselect;
    if(this.last?.id===id)return this.last.text;
    const job=this.jobs.find(j=>j.id===id);
    return job?.failed?'提炼未完成，可重试。':job?'待自动提炼':'';
  }
  start(){
    return this.ready??=readLocal(this.port.storage,key).then(raw=>{
      this.data=state(raw);this.notify();this.schedule();
    }).catch(error=>{this.ready=undefined;throw error;});
  }
  private async update(fn:(data:State)=>State){
    this.data=await changeLocal(this.port.storage,key,raw=>fn(state(raw)));
    this.notify();this.schedule();
  }
  async configure(input:DiaryOptions,expected=this.settings){
    await this.start();
    const next=options(input),preserve=next.enabled&&this.settings.enabled&&stamp(next)===stamp(this.settings);
    const session=this.session;
    if(!preserve&&next.enabled&&session&&(!await session.flush()||session!==this.session||this.disposed))
      throw Error('请先保存当前日记，再开启自动提炼。');
    this.generation++;this.active?.controller.abort();
    await this.update(old=>{
      if(journalId([old.options])!==journalId([options(expected)]))throw Error('设置已变化，请重新打开后再试。');
      return {schema:1,options:next,jobs:next.enabled&&stamp(next)===stamp(old.options)?old.jobs:[]};
    });
    this.last=undefined;
    if(this.session&&!preserve){
      clearTimeout(this.checkpointTimer);
      this.session.base=undefined;
      this.session.dirty=false;
      if(next.enabled)await this.baseline(this.session.ref);
    }
    this.notify();
  }
  async opened(ref:DiaryRef,flush:()=>Promise<boolean>){
    if(!valid(ref)||ref.day!==todayKey(this.now()))return;
    const session=this.session={ref,flush,dirty:false,revision:0};
    await this.start();
    if(this.session!==session||this.disposed)return;
    if(this.settings.enabled)await this.baseline(ref);
  }
  // At opt-in, leave unchanged pre-existing paragraphs out of the automatic request.
  private async baseline(ref:DiaryRef){
    const session=this.session,version=stamp(this.settings);
    if(!session||session.dirty)return;
    const data=hashes(await readLocal(this.port.storage,cacheKey(ref.id)));
    const body=await this.native.body(ref.id,AbortSignal.timeout(10000));
    const live=()=>session===this.session&&!session.dirty&&!this.disposed&&version===stamp(this.settings)&&this.settings.enabled;
    if(!live())return;
    const pending=this.jobs.find(j=>j.id===ref.id);
    if(pending&&data&&data.stamp===version&&pending.base===baselineId(data)&&pending.proof===digest(body)){
      session.base=pending.base;
      return;
    }
    const previous=new Map((data?.stamp===version?data.rows:[]).map(item=>[item.id,item]));
    const snapshot={stamp:version,rows:body.map(b=>{
      const hash=journalId([b.text]),old=previous.get(b.id);
      return old?.hash===hash?old:{id:b.id,hash};
    })};
    if(!data||baselineId(data)!==baselineId(snapshot))
      await changeLocal(this.port.storage,cacheKey(ref.id),raw=>live()?snapshot:raw);
    if(live())session.base=baselineId(snapshot);
  }
  async changed(ref:DiaryRef){
    const s=this.session;
    if(!s||!same(s.ref,ref)||this.disposed)return;
    s.revision++;
    const interrupted=this.busy===ref.id&&!this.active?.controller.signal.aborted;
    if(interrupted)this.cancel(ref.id);
    const dirty=s.dirty;s.dirty=true;this.last=undefined;
    clearTimeout(this.checkpointTimer);
    if(this.settings.enabled)this.checkpointTimer=setTimeout(()=>{
      if(s===this.session&&s.dirty&&!this.disposed&&!this.active)
        void this.checkpoint(s,false).catch(()=>this.port.report('日记暂未确认保存，无法安排补处理。'));
    },6000);
    if(dirty&&!interrupted)return;
    await this.start();
    if(!this.settings.enabled||ref.day!==todayKey(this.now()))return;
    try{
      const job:Job={...refOf(ref),...(s.base?{base:s.base}:{})};
      await this.update(data=>data.options.enabled?{...data,jobs:[...data.jobs.filter(x=>x.id!==ref.id),job]}:data);
    }catch(error){s.dirty=false;throw error;}
  }
  async closed(ref:DiaryRef,flushed:boolean){
    const s=this.session;
    if(!s||!same(s.ref,ref))return;
    clearTimeout(this.checkpointTimer);
    this.session=undefined;
    if(!s.dirty||this.disposed||!flushed)return;
    await this.start();
    await this.checkpoint(s,true);
  }
  private async checkpoint(s:Session,leaving:boolean){
    const {ref,revision,base}=s;
    const valid=()=>this.settings.enabled&&!this.disposed&&s.dirty&&revision===s.revision&&
      ref.day===todayKey(this.now())&&(leaving?!this.session:s===this.session);
    if(!valid()||!base||!leaving&&!await s.flush()){this.schedule();return;}
    // A receipt is valid only for the exact saved text on the day of the edit.
    const proof=digest(await this.native.body(ref.id,AbortSignal.timeout(10000)));
    if(valid())await this.update(d=>valid()?{...d,jobs:d.jobs.map(j=>same(j,ref)&&j.base===base?{...j,proof}:j)}:d);
  }
  private when(job:Job):number{
    if(!this.settings.enabled||job.failed||this.settings.model?.reselect)return Infinity;
    if(!this.settings.timed)return this.settings.leave&&this.session?.ref.id!==job.id?0:Infinity;
    return new Date(job.day+'T'+this.settings.time+':00').getTime();
  }
  private schedule(){
    clearTimeout(this.alarm);this.alarm=undefined;
    if(this.disposed||this.active||!this.jobs.length)return;
    const due=this.jobs.reduce((n,j)=>Math.min(n,this.when(j)),Infinity);
    if(!Number.isFinite(due))return;
    const waiting=this.port.connecting?.();
    this.alarm=setTimeout(()=>{void this.pump().catch(()=>this.port.report('待提炼日记暂时无法读取，请稍后重试。'));},
      Math.max(waiting?15000:1500,Math.min(86400000,due-this.now().getTime())));
  }
  pump(){
    return this.draining??=this.drain().finally(()=>{this.draining=undefined;});
  }
  private async drain(){
    await this.start();
    if(this.port.connecting?.()){this.schedule();return;}
    for(const job of this.jobs){
      if(this.disposed||this.active)break;
      if(!this.jobs.some(j=>j.id===job.id))continue;
      if(this.when(job)<=this.now().getTime())await this.run(job,true);
    }
    this.schedule();
  }
  cancel(id:string){if(this.active?.id===id)this.active.controller.abort();}
  async forget(id:string){
    this.cancel(id);
    await this.update(d=>({...d,jobs:d.jobs.filter(j=>j.id!==id)}));
  }
  async anchors(id:string,tag:string,signal?:AbortSignal){
    if(!validId(id)||signal?.aborted||this.disposed)return [];
    const data=hashes(await readLocal(this.port.storage,cacheKey(id)));
    const hash=tagHash(tag);
    const candidates=data?.rows.filter(b=>Array.isArray(b.anchors)&&b.anchors.includes(hash));
    if(!candidates?.length||signal?.aborted||this.disposed)return [];
    const timeout=AbortSignal.timeout(10000);
    const body=await this.native.body(id,signal?AbortSignal.any([signal,timeout]):timeout);
    if(signal?.aborted||this.disposed)return [];
    const live=new Map(body.map(row=>[row.id,journalId([row.text])]));
    return candidates.filter(b=>live.get(b.id)===b.hash).map(b=>b.id);
  }
  dispose(){
    this.disposed=true;clearTimeout(this.alarm);clearTimeout(this.checkpointTimer);
    this.active?.controller.abort();this.session=undefined;this.listeners.clear();
  }
  async run(ref:DiaryRef,auto=false){
    await this.start();
    if(this.disposed||this.active||!valid(ref))return;
    const generation=this.generation;
    await exclusive(ref.id,async()=>{
      if(this.active||this.disposed||this.generation!==generation)return;
      const saved=state(await readLocal(this.port.storage,key));
      if(this.active||this.disposed||this.generation!==generation)return;
      const sameModel=sameApproval(this.settings,saved.options);
      this.data=saved;
      if(!sameModel||saved.options.model?.reselect||auto&&!saved.jobs.some(j=>same(j,ref)&&this.when(j)<=this.now().getTime())){
        this.schedule();this.notify();return;
      }
      await this.extract(ref,auto);
    });
  }
  private async extract(ref:DiaryRef,auto:boolean){
    const config=this.settings,model=config.model,version=this.generation;
    const job=this.jobs.find(j=>same(j,ref));
    const today=ref.day===todayKey(this.now());
    if(!model||auto&&(!config.enabled||!job)||!today&&!job)return;
    const active=this.active={id:ref.id,controller:new AbortController()};
    const cancel=active.controller.signal,signal=AbortSignal.any([cancel,AbortSignal.timeout(90000)]);
    const session=this.session,revision=session?.revision;
    const liveEditor=session?.ref.id===ref.id&&session.dirty&&!!session.base&&session.base===job?.base;
    const current=()=>!this.disposed&&!signal.aborted&&version===this.generation&&
      (!session||session.ref.id!==ref.id||session.revision===revision)&&
      (!this.session||this.session.ref.id!==ref.id||this.session===session);
    const verified=async()=>{
      if(!current()||!await this.port.verify(ref)||!current())return false;
      const saved=state(await readLocal(this.port.storage,key));
      return current()&&sameApproval(saved.options,config)&&(!auto||saved.options.enabled&&saved.jobs.some(j=>same(j,ref)));
    };
    this.notify();
    let failure=problem,waitingForSave=false;
    try{
      if(session?.ref.id===ref.id&&!await session.flush()){
        waitingForSave=true;failure='等待日记保存完成后再试。';throw Error();
      }
      if(!await verified()||(!today||auto&&!liveEditor)&&!job?.proof){failure=stale;throw Error();}
      const rows=await this.native.body(ref.id,signal),proof=digest(rows);
      if(!current()||!liveEditor&&job?.proof&&job.proof!==proof){failure=stale;throw Error();}
      const stored=hashes(await readLocal(this.port.storage,cacheKey(ref.id)));
      if((auto||!today)&&(!stored||stored.stamp!==stamp(config)||baselineId(stored)!==job?.base)){
        failure=stale;throw Error();
      }
      const previous=new Map((stored?.stamp===stamp(config)?stored.rows:[]).map(item=>[item.id,item]));
      const changed:DiaryBlock[]=[];
      const next:Fingerprint[]=rows.map(block=>{
        const hash=journalId([block.text]),old=previous.get(block.id);
        if(old?.hash===hash)return old;
        if(block.text.trim())changed.push(block);
        return {id:block.id,hash};
      });
      let text='正文未变化，已跳过。';
      if(changed.length){
        if(changed.length>120||JSON.stringify(changed.map(b=>b.text)).length>16000){
          failure='未处理的内容过多，请分段整理或手动添加标签。';throw Error();
        }
        if(!await verified()||ref.day!==todayKey(this.now())&&(!job?.proof||job.proof!==proof||!stored||baselineId(stored)!==job.base)){
          failure=stale;throw Error();
        }
        if(!confirmedChoice(model))throw new ChoiceRequired();
        const values=await this.port.generate(ref.id,model,changed.map(b=>b.text),signal);
        const labels=new Map<string,string>(),points=new Map(next.map(x=>[x.id,x]));
        for(const [i,block] of changed.entries()){
          const anchors=new Set<string>();
          for(const value of values[i]){
            const label=diaryLabel(value),name=label.toLowerCase();
            if(!label||!labels.has(name)&&labels.size>=(config.scope==='doc'?3:8))continue;
            if(!labels.has(name))labels.set(name,label);
            if(config.scope==='block')anchors.add(tagHash(label));
          }
          if(anchors.size)points.get(block.id)!.anchors=[...anchors];
        }
        const unchanged=async()=>{
          if(!await verified())return false;
          const body=await this.native.body(ref.id,signal);
          return current()&&proof===digest(body);
        };
        if(!await unchanged()){failure=stale;throw Error();}
        failure='标签写入未确认。请检查思源文档标签后重试。';
        const added=labels.size?await this.native.append(ref.id,ref.id,[...labels.values()],signal,unchanged):[];
        text=added.length?'已新增 '+added.length+' 个标签。':'已提炼，没有新标签。';
      }
      if(!current()){failure=stale;throw Error();}
      await changeLocal(this.port.storage,cacheKey(ref.id),raw=>{
        if(!current())return raw;
        return {stamp:stamp(config),rows:next};
      });
      if(!current()){failure=stale;throw Error();}
      if(session?.ref.id===ref.id){
        session.dirty=false;
        session.base=baselineId({stamp:stamp(config),rows:next});
      }
      if(job)await this.update(d=>({...d,jobs:d.jobs.filter(j=>j.id!==ref.id)}));
      this.last={id:ref.id,text};
    }catch(error){
      if(this.disposed||this.generation!==version||session?.ref.id===ref.id&&session.revision!==revision)return;
      const blocked=!cancel.aborted&&error instanceof ChoiceRequired;
      if(blocked)failure=reselect;
      if(cancel.aborted)failure='提炼已取消。';
      this.last={id:ref.id,text:failure};
      if(blocked||job&&!(waitingForSave&&!auto)){
        if(!blocked&&job&&session?.ref.id===ref.id)session.dirty=false;
        let report=false;
        await this.update(d=>{
          if(!sameApproval(config,d.options))return d;
          report=auto&&!cancel.aborted&&!model.reselect;
          return {...d,...blocked&&{options:{...d.options,model:{...model,reselect:true}}},
            jobs:d.jobs.map(j=>same(j,ref)?{...j,failed:true}:j)};
        });
        if(report)this.port.report(ref.day+' '+failure+(blocked?'':' 可在「设置 → 今日笔记」重试。'));
      }
    }finally{
      this.active=undefined;this.notify();this.schedule();
    }
  }
}
