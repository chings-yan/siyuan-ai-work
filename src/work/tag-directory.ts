import {readTags,tagsAttribute} from './work-tags.ts';
import type {StoragePort} from './store.ts';
import type {TodoState} from '../todos/service.ts';

export type ProjectTags=ReadonlyMap<string,readonly string[]>;
export interface TagProjects{
  read():Promise<ProjectTags>;
  write(id:string,next:readonly string[],expected:readonly string[]|undefined,current:()=>boolean):Promise<void>;
}
// A preview holds just the identities and exact ordered values it authorises.
// A later confirm with the same counts but different members is never sufficient.
export class TagImpact extends Set<string>{
  readonly projects=new Map<string,readonly string[]>();
  constructor(name:string,items:TodoState['items'],rows?:ProjectTags){
    super();
    for(const id in items)if(items[id].category===name)this.add(id);
    for(const [id,tags] of rows??[])if(tags.includes(name))this.projects.set(id,tags);
  }
}
export function collectTags(rows:Map<string,readonly string[]>,id:string,attrs:Record<string,string>){
  if(attrs['custom-ai-work-v0']!=='1'||attrs.id&&attrs.id!==id)throw Error('项目已变化，请刷新后重新核对标签。');
  if(!attrs[tagsAttribute])return;
  const tags=readTags(attrs);
  if(!tags)throw Error('存在未知格式的项目标签，已停止全局修改。');
  rows.set(id,tags);
}
const same=(a:readonly string[]|undefined,b:readonly string[])=>!!a&&a.length===b.length&&a.every((v,i)=>v===b[i]);

export function previewProjects(rows:ProjectTags,expected:ReadonlySet<string>,from:string,to?:string){
  if(!(expected instanceof TagImpact))throw Error('请先核对项目和任务数量。');
  const result=new Map<string,readonly string[]>();
  for(const [id,tags] of rows){
    if(to&&tags.includes(to))throw Error('项目中已有同名标签，请换一个名称。');
    if(!tags.includes(from))continue;
    if(!same(expected.projects.get(id),tags))throw Error('项目标签已变化，请重新核对。');
    result.set(id,to?tags.map(t=>t===from?to:t):tags.filter(t=>t!==from));
  }
  if(result.size!==expected.projects.size)throw Error('关联项目已变化，请重新核对。');
  return result;
}

// Invoked under the palette and todo journal locks. Persist a bounded recovery
// record before any multi-document change. Never copy notes, titles or drafts.
export async function tagCommit(storage:StoragePort,key:string,projects:TagProjects,rows:ProjectTags,
    updates:ProjectTags,from:string,to:string|undefined,current:()=>boolean,
    original:unknown,palette:unknown,readTasks:()=>Promise<TodoState>,commit:(stage:(state:TodoState)=>Promise<void>)=>Promise<unknown>){
  const applied:string[]=[];
  const tasks:string[][]=[];
  let saved=false,uncertain=false;
  try{
    await commit(async state=>{
      for(const id in state.items){
        const meta=state.items[id];
        if(meta.category===from)tasks.push([id,meta.rootId,meta.box]);
      }
      if(!current())throw Error('标签窗口已关闭。');
      await storage.saveData('tag-change-backup-v1',{schema:1,from,to:to??null,palette:original??null,
        tasks,projects:Array.from(updates,([id,after])=>[id,rows.get(id),after])});
      for(const [id,tags] of updates){
        if(!current())throw Error('标签窗口已关闭。');
        try{await projects.write(id,tags,rows.get(id),current);}
        catch(error){
          // A failed readback may follow a successful write. Only compensate
          // where the storage still matches the exact post-image.
          try{
            const now=(await projects.read()).get(id)??[];
            if(same(now,tags))applied.push(id);
            else if(!same(now,rows.get(id)!))uncertain=true;
          }catch{uncertain=true;}
          throw error;
        }
        applied.push(id);
      }
      if(!current())throw Error('标签窗口已关闭。');
      try{
        await storage.saveData(key,palette);
        saved=true;
      }catch(error){
        // A failed acknowledgement cannot establish whether the palette
        // was written. Re-read before deciding whether to undo other writes.
        const actual=await Promise.resolve().then(()=>storage.loadData(key)).catch(()=>null);
        saved=JSON.stringify(actual)===JSON.stringify(palette);
        uncertain=!saved&&JSON.stringify(actual)!==JSON.stringify(original);
        throw error;
      }
    });
  }catch(error){
    if(saved){
      // A write error may mean "committed but acknowledgement lost". Roll
      // back only with a verified pre-image of every affected task.
      const state=await readTasks().catch(()=>undefined);
      if(!state||!tasks.every(([id,root,box])=>{
        const now=state.items[id];
        return now?.category===from&&now.rootId===root&&now.box===box;
      }))throw Error('任务写入结果待核对。请保留 tag-change-backup-v1，重新打开后核查，勿重复提交。');
      try{
        if(JSON.stringify(await storage.loadData(key))!==JSON.stringify(palette))throw Error();
        await storage.saveData(key,original??{schema:1,mode:'smart',colors:[]});
      }catch{uncertain=true;}
    }
    for(const id of applied.reverse()){
      try{await projects.write(id,rows.get(id)!,updates.get(id),()=>true);}
      catch{uncertain=true;}
    }
    if(uncertain)throw Error('部分写入结果待核对，请保留 tag-change-backup-v1 并刷新。');
    throw error;
  }
}
