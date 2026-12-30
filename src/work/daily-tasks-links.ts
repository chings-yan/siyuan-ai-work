import {isValidDocumentRootId as validId} from '../core.ts';
import {scopesOf,within} from '../todos/projection.ts';
import type {TodoState} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';
import type {ScheduleRow,ScheduleService} from './calendar-schedule.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import type {StoragePort} from './store.ts';

// Only keep stable references, scoped to a single SiYuan daily document. The
// native block and the task service remain the only owners of task content.
export type DailyRef=Pick<NativeTodo,'id'|'box'|'rootId'>;
export const dailyPageSize=10;
type Data={schema:1;tasks:DailyRef[]};
type Source=Pick<ScheduleService,'read'|'kernel'|'documents'>;

const key=(doc:string)=>{
  if(!validId(doc))throw Error('请先打开日记。');
  return 'daily-tasks-v1-'+doc;
};
const valid=(r:DailyRef)=>r&&validId(r.id)&&validId(r.box)&&validId(r.rootId);
const same=(a:DailyRef,b:DailyRef)=>a.id===b.id&&a.rootId===b.rootId&&a.box===b.box;
class StaleLink extends Error{}
const stale=()=>new StaleLink('任务或收集范围已变化，请刷新后重试。');
function decode(raw:unknown,doc:string):Data{
  if(raw===undefined||raw==='')return {schema:1,tasks:[]};
  const data=raw as Data;
  if(data?.schema!==1||!Array.isArray(data.tasks)||
     !data.tasks.every(t=>valid(t)&&t.rootId!==doc&&t.id!==doc)||new Set(data.tasks.map(t=>t.id)).size!==data.tasks.length)
    throw Error('无法核对文档的任务关联，已保留原数据。');
  return data;
}

export function collected(doc:string,state:TodoState){
  const scopes=scopesOf(state);
  return (row:DailyRef)=>{
    const m=state.items[row.id];
    return valid(row)&&row.id!==doc&&row.rootId!==doc&&(!m||m.rootId===row.rootId&&m.box===row.box)&&
      (!!m?.manual||within(scopes,row));
  };
}

export class DailyLinks{
  constructor(private storage:StoragePort,private service:Source){}
  async read(doc:string){
    return decode(await readLocal(this.storage,key(doc)),doc).tasks;
  }
  async page(doc:string,start:number,current:()=>boolean){
    const tasks=await this.read(doc);
    const total=tasks.length;
    const offset=start>=total?0:Math.max(0,start);
    const refs=tasks.slice(offset,offset+dailyPageSize);
    if(current())this.service.documents?.viewed(doc,refs);
    const rows=new Map<string,ScheduleRow>();
    const page={refs,rows,total,offset};
    if(!refs.length||!current())return page;
    const state=await this.service.read();
    const allowed=collected(doc,state);
    const wanted=new Map(refs.filter(allowed).map(r=>[r.id,r]));
    if(!wanted.size||!current())return page;
    const batch=await this.service.kernel.list({ids:[...wanted.keys()],limit:wanted.size});
    if(current())for(const task of batch){
      const ref=wanted.get(task.id);
      if(ref&&same(ref,task))rows.set(task.id,{task,meta:state.items[task.id]});
    }
    return page;
  }
  // Check membership under the same per-document lock as the write. A
  // dropped scope or moved block must never authorize a fresh block read.
  async change(doc:string,ref:DailyRef,add:boolean,current:()=>boolean){
    const {id,box,rootId}=ref;
    if(!valid(ref)||doc===rootId||id===doc)throw stale();
    await changeLocal(this.storage,key(doc),async raw=>{
      const {tasks}=decode(raw,doc);
      if(!current())throw stale();
      const previous=tasks.find(t=>t.id===id);
      if(previous&&!same(previous,ref))throw stale();
      if(!add)return !previous?raw:{schema:1,tasks:tasks.filter(t=>t.id!==id)};
      const state=await this.service.read();
      if(!current()||!collected(doc,state)(ref))throw stale();
      const task=await this.service.kernel.get(id);
      if(!current()||!task||!same(ref,task))throw stale();
      // Write the discovery key first. Readers always check this document's
      // record, even if a subsequent write fails or its receipt is lost.
      await this.service.documents?.index(doc,id,true);
      if(!current())throw stale();
      if(previous)return raw;
      return {schema:1,tasks:[{id,box,rootId},...tasks]};
    });
    if(!add&&this.service.documents){
      // Recheck after the successful unlink, so a concurrent re-attach wins.
      await changeLocal(this.storage,key(doc),async raw=>{
        if(!decode(raw,doc).tasks.some(t=>t.id===id))await this.service.documents!.index(doc,id,false);
        return raw;
      }).catch(()=>{}); // An obsolete lookup cannot make a removed link visible.
    }
  }
  // change() checks the latest links under the document lock, including
  // when another view completed a previous attempt. A lost acknowledgement
  // can also follow a successful save, so read back before offering a retry.
  async attachCreated(doc:string,ref:DailyRef,current:()=>boolean){
    try{
      await this.change(doc,ref,true,current);
      return 'linked';
    }catch(error){
      if(!current()||error instanceof StaleLink)return 'unknown';
      try{
        const existing=(await this.read(doc)).find(t=>t.id===ref.id);
        if(!existing)return 'missing';
        return same(ref,existing)?'linked':'unknown';
      }catch{return 'unknown';}
    }
  }
  async verify(doc:string,ref:DailyRef,current:()=>boolean){
    const refs=await this.read(doc);
    if(!current()||!refs.some(t=>same(t,ref)))throw stale();
    const state=await this.service.read();
    if(!current()||!collected(doc,state)(ref))throw stale();
    return state;
  }
}
