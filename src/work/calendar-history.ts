import { isValidDocumentRootId as validId } from '../core.ts';
import { todayKey } from '../todos/date.ts';
import { changeLocal } from './local-journal.ts';
import type { StoragePort } from './store.ts';

export type CalendarActivity =
  | {kind:'reading'; sourceId:string; workspaceId:string; workId?:string; title:string; material?:'document'|'pdf'}
  | {kind:'document'; sourceId:string; workId?:string; title:string};
export type CalendarEntry = CalendarActivity & {at:number; day:string; inputChars?:number; activeMs?:number};
export type CalendarDelta = {day:string; inputChars:number; activeMs:number};

type Page = {schema:1; month:string; clearedAt:number; items:CalendarEntry[]};
type Batch = {opens:Map<string,CalendarEntry>; deltas:CalendarEntry[]; afterClear?:number};

const limit=512;
const maxCounter=Math.floor(Number.MAX_SAFE_INTEGER/limit);
const invalid=()=>Error('日历记录无法核对，已保留原有数据。');
const failed=()=>Error('日历记录暂时无法保存，请稍后再试。');
const validTime=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=253402300799999;
const validCount=(v:number)=>Number.isSafeInteger(v)&&v>=0&&v<=maxCounter;
function storageKey(month:string):string {
  if(typeof month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw Error('无效的日历月份。');
  return 'calendar-history-v1-'+month;
}
function validDay(day:string,at:number):boolean {
  if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
  const utc=Date.parse(day+'T00:00:00Z');
  // The date belongs to the recording device. Travelling must not move a visit
  // to a different page, even when the reader is now in another time zone.
  return Number.isFinite(utc)&&new Date(utc).toISOString().slice(0,10)===day&&
    at>=utc-14*3600000&&at<utc+38*3600000;
}
function slot(row:CalendarEntry):string {
  return row.day+':'+row.kind+':'+row.sourceId+(row.kind==='reading'?':'+row.workspaceId:'');
}

// Project a fixed set of scalars. Never hold the caller's editor, document,
// selection, raw input or any other application data through the flush delay.
function activity(input:CalendarActivity):CalendarActivity|undefined {
  if(!input)return;
  const {title:text,sourceId,workId,kind}=input;
  if(typeof text!=='string'||!validId(sourceId)||(workId!==undefined&&!validId(workId)))return;
  const title=text.slice(0,256).split(/[\r\n]/,1)[0].replace(/[\p{Cc}\p{Cs}]/gu,'').trim()||'未命名文档';
  const base={sourceId,title,...(workId?{workId}:{})};
  if(kind==='document')return {kind,...base};
  if(kind!=='reading')return;
  const {workspaceId,material}=input;
  if(!validId(workspaceId)||(material!==undefined&&material!=='document'&&material!=='pdf'))return;
  return {kind,...base,workspaceId,...(material?{material}:{})};
}

function decode(raw:unknown,month:string):Page {
  if(raw===undefined)return {schema:1,month,clearedAt:0,items:[]};
  const page=raw as Page;
  if(!page||page.schema!==1||page.month!==month||!validTime(page.clearedAt)||Object.keys(page).length!==4||
    !Array.isArray(page.items)||page.items.length>limit)throw invalid();
  const seen=new Set<string>();
  for(const row of page.items){
    const clean=activity(row);
    if(!clean||clean.title!==row.title||!validTime(row.at)||!validDay(row.day,row.at)||row.day.slice(0,7)!==month||
      (row.inputChars!==undefined&&!validCount(row.inputChars))||(row.activeMs!==undefined&&!validCount(row.activeMs))||
      Object.keys(row).length!==Object.keys(clean).length+2+Number(row.inputChars!==undefined)+Number(row.activeMs!==undefined)||
      seen.has(slot(row)))throw invalid();
    seen.add(slot(row));
  }
  return page;
}

function merge(page:Page,batch:Batch):Page {
  // Insert oldest first so equal timestamps retain their previous ordering.
  const slots=new Map<string,CalendarEntry>();
  for(let i=page.items.length-1;i>=0;i--)slots.set(slot(page.items[i]),page.items[i]);
  let changed=false;
  function add(row:CalendarEntry){
    if(page.clearedAt&&row.at<=page.clearedAt&&!(row.at===page.clearedAt&&batch.afterClear===page.clearedAt))return;
    const key=slot(row),old=slots.get(key);
    const newest=!old||row.at>=old.at;
    if(!newest&&!row.inputChars&&!row.activeMs)return;
    // Deltas still count if another window has already written a newer visit.
    // Only that visit supplies the link, title and material.
    const inputChars=Math.min(maxCounter,(old?.inputChars??0)+(row.inputChars??0));
    const activeMs=Math.min(maxCounter,(old?.activeMs??0)+(row.activeMs??0));
    const next={...(newest?row:old),...(inputChars?{inputChars}:{}),...(activeMs?{activeMs}:{})};
    if(newest)slots.delete(key);
    slots.set(key,next);
    changed=true;
  }
  for(const row of batch.deltas)add(row);
  for(const row of batch.opens.values())add(row);
  if(!changed)return page;
  return {...page,items:[...slots.values()].reverse().sort((a,b)=>b.at-a.at).slice(0,limit)};
}

/** A short write buffer only. No month cache, startup query, poll or global index. */
export class CalendarHistory {
  private readonly pending=new Map<string,Batch>();
  private readonly active=new Set<Promise<unknown>>();
  private timer?:ReturnType<typeof setTimeout>;
  private closed=false;
  private lastClear?:{month:string;at:number};
  constructor(private readonly storage:StoragePort,private readonly now:()=>number=Date.now){}

  record(entry:CalendarActivity,delta?:CalendarDelta):void {
    if(this.closed)return;
    try {
      const clean=activity(entry),now=this.now();
      if(!clean||!validTime(now))return;
      const today=todayKey(new Date(now)),day=delta?delta.day:today;
      if(typeof day!=='string'||day.length!==10||day>today)return;
      const at=day===today?now:new Date(day+'T23:59:59.999').getTime();
      if(!validTime(at)||!validDay(day,at))return;
      const row:CalendarEntry={...clean,day,at};
      if(delta){
        if(!validCount(delta.inputChars)||!Number.isFinite(delta.activeMs)||delta.activeMs<0||!validCount(Math.round(delta.activeMs)))return;
        if(delta.inputChars)row.inputChars=delta.inputChars;
        if(delta.activeMs>=0.5)row.activeMs=Math.round(delta.activeMs);
        if(!row.inputChars&&!row.activeMs)return;
      }
      const key=day.slice(0,7);
      let batch=this.pending.get(key);
      if(!batch){
        batch={opens:new Map(),deltas:[],afterClear:this.lastClear?.month===key?this.lastClear.at:undefined};
        this.pending.set(key,batch);
      }
      // Keep the individual measurement times until the locked merge. A clear
      // in another window may have occurred in the middle of this batch.
      if(delta)batch.deltas.push(row);
      else{
        const id=slot(row),old=batch.opens.get(id);
        if(old&&old.at>at)return;
        batch.opens.delete(id);
        batch.opens.set(id,row);
      }
      if(batch.opens.size+batch.deltas.length>=limit*2||this.pending.size>2)void this.flush().catch(()=>{});
      else if(this.timer===undefined)this.timer=setTimeout(()=>{void this.flush().catch(()=>{});},750);
    }catch{/* A history failure must never block navigation or typing. */}
  }

  private track<T>(job:Promise<T>):Promise<T>{
    this.active.add(job);
    const done=()=>{this.active.delete(job);};
    void job.then(done,done);
    return job;
  }
  private take(key:string):Batch|undefined {
    const batch=this.pending.get(key);
    this.pending.delete(key);
    if(!this.pending.size&&this.timer!==undefined){clearTimeout(this.timer);this.timer=undefined;}
    return batch;
  }
  private commit(month:string):Promise<Page>{
    const key=storageKey(month),batch=this.take(month);
    // changeLocal serializes same-store operations and uses the browser's
    // cross-window lock. Returning the original value skips a physical write.
    let result:Page;
    const job=changeLocal(this.storage,key,raw=>{
      const page=decode(raw,month);
      result=batch?merge(page,batch):page;
      return result===page?raw:result;
    }).then(()=>result);
    return this.track(job);
  }
  async month(key:string):Promise<CalendarEntry[]> {
    const page=await this.commit(key);
    return page.items.map(row=>({...row})).sort((a,b)=>b.at-a.at);
  }
  // The heatmap never needs navigation metadata, a sorted list or clones.
  async visitCounts(month:string,visit:(kind:CalendarEntry['kind'],day:string,ms:number,chars:number)=>void):Promise<void>{
    const page=await this.commit(month);
    for(const row of page.items)visit(row.kind,row.day,row.activeMs??0,row.inputChars??0);
  }
  async clearMonth(month:string):Promise<void>{
    const key=storageKey(month),at=this.now();
    if(!validTime(at)||this.closed)throw invalid();
    this.take(month);
    this.lastClear={month,at};
    // Leave only a timestamp so another window's buffered visits cannot
    // resurrect cleared activity. Later visits are preserved if already saved.
    await this.track(changeLocal(this.storage,key,raw=>{
      const page=decode(raw,month);
      const clearedAt=Math.max(page.clearedAt,at);
      // A device with an ahead-of-time clock may already have written rows
      // dated later today. Only protect visits made while waiting for the lock.
      const lockedAt=this.now();
      return {schema:1,month,clearedAt,items:page.items.filter(row=>row.at>clearedAt&&row.at<=lockedAt)};
    }));
  }
  async flush():Promise<void>{
    const jobs=[...this.active];
    for(const key of this.pending.keys())jobs.push(this.commit(key));
    const results=await Promise.allSettled(jobs);
    if(results.some(result=>result.status==='rejected'))throw failed();
  }
  async dispose():Promise<void>{
    this.closed=true;
    await this.flush().catch(()=>{});
  }
}
