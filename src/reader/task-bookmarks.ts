import {changeLocal,readLocal} from '../work/local-journal.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderTaskTarget} from './ai-tasks.ts';

// Jump hints only. A bookmark has no prompts, labels, auth data, counters,
// executable worker state or permission to retry. The owning journal wins.
const key='reader-task-bookmarks-v1';
const limit=24;
const maxAge=30*24*60*60*1000;
const root=(x:unknown):x is string=>typeof x==='string'&&/^\d{14}-[a-z0-9]{7}$/.test(x);
const uuid=(x:unknown):x is string=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const invalid=()=>Error('上次任务索引暂不可用。');
type Mark={at:number;route:ReaderTaskTarget};
type Change={mark:Mark;remove:boolean};
function route(t:ReaderTaskTarget):ReaderTaskTarget|undefined{
  const {kind,sourceId,workId,material,jobId,workspaceId,operationId,chatId,notesDocumentId}=t;
  if(!root(sourceId)||!root(workId)||!(material==='document'||material==='pdf'))return;
  const base={kind,sourceId,workId,material};
  if(kind==='analysis'||kind==='guide'){
    if(typeof jobId==='string'&&/^[0-9a-f]{64}$/.test(jobId))return {...base,jobId};
    return;
  }
  if(!uuid(operationId))return;
  if(kind==='question')return uuid(chatId)?{...base,chatId,operationId}:undefined;
  if(!root(workspaceId))return;
  if(kind==='map')return {...base,workspaceId,operationId};
  if(kind==='review'&&(notesDocumentId===undefined||root(notesDocumentId)))
    return {...base,workspaceId,operationId,...(notesDocumentId?{notesDocumentId}:{})};
}
export function taskSlot(t:ReaderTaskTarget){
  switch(t.kind){
    case 'question':return 'question:'+t.workId+':'+t.chatId;
    case 'map':return 'map:'+t.workId;
    case 'review':return ['review',t.workId,t.sourceId,t.material,t.notesDocumentId].join(':');
    default:return ['analysis',t.workId,t.sourceId,t.material].join(':');
  }
}
function decode(raw:unknown){
  const marks=new Map<string,Mark>();
  if(raw===undefined)return marks;
  const v=raw as {version:1;items:Mark[]};
  if(!v||v.version!==1||!Array.isArray(v.items)||v.items.length>limit||Object.keys(v).length!==2)throw invalid();
  const now=Date.now();
  for(const item of v.items){
    if(!item?.route||Object.keys(item).length!==2||!Number.isSafeInteger(item.at)||item.at<=0)throw invalid();
    const clean=route(item.route);
    if(!clean||Object.keys(clean).length!==Object.keys(item.route).length||marks.has(taskSlot(clean)))throw invalid();
    if(item.at>now+86400_000||item.at<now-maxAge)continue;
    marks.set(taskSlot(clean),{at:item.at,route:clean});
  }
  return marks;
}
export class TaskBookmarks {
  private batch?:Map<string,Change>;
  constructor(private storage:StoragePort){}
  async read(){return decode(await readLocal(this.storage,key));}
  update(target:ReaderTaskTarget,at:number,remove:boolean){
    const clean=route(target);
    if(!clean)return;
    const mutation={mark:{route:clean,at},remove};
    if(this.batch){this.batch.set(taskSlot(clean),mutation);return;}
    // Merge transitions into the same locked read. Don't queue one disk
    // write per progress event or capture documents in pending promises.
    const batch=this.batch=new Map([[taskSlot(clean),mutation]]);
    void changeLocal(this.storage,key,raw=>{
      this.batch=undefined;
      let marks:Map<string,Mark>;
      try{marks=decode(raw);}catch{return raw;}
      let changed=false;
      for(const [slot,{mark,remove}] of batch){
        const prior=marks.get(slot);
        if(prior&&prior.at>mark.at)continue;
        const same=prior&&JSON.stringify(prior.route)===JSON.stringify(mark.route);
        if(remove){
          if(!same)continue;
          marks.delete(slot);
        }else{
          if(same)continue;
          marks.set(slot,mark);
        }
        changed=true;
      }
      if(!changed)return raw;
      return {version:1,items:[...marks.values()].sort((a,b)=>b.at-a.at).slice(0,limit)};
    }).catch(()=>{if(this.batch===batch)this.batch=undefined;});
  }
}
