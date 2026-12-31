import {journalId} from '../work/local-journal.ts';
import {scopesOf} from '../todos/projection.ts';
import {deadlineOf,validDate} from '../todos/timing.ts';
import {categoryName} from '../category.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import type {TodoRef} from '../todos/types.ts';
import type {TodoService,TodoFields} from '../todos/service.ts';
// @ts-expect-error The supplied standalone module validates approvals and signs plans in memory.
import {prepareCommit,commitReviewed} from '../../scripts/shot/core.mjs';
// @ts-expect-error Supplied TodoService field adapter.
import {toTodoInput} from '../../scripts/shot/duxing-mapping.mjs';

export type Project={id:string;name:string;group?:string};
export type Selection={id:string;approved:boolean;title:string;projectId:string|null;category?:string;note?:string;
  plannedDate?:string|null;plannedTime?:string|null;dueDate?:string|null;dueTime?:string|null};
type Entry=Required<Omit<Selection,'approved'|'id'|'category'>>&{operationKey:string};
type Options={
  inbox:TodoRef;service:TodoService;signal:AbortSignal;
  projects(id?:string):Promise<Project[]>;
  journal:{load(k:string):Promise<string|null>;reserve(k:string,v:string):Promise<void>};
};
type Report={complete:boolean;results:{status:string;id?:string;operationKey:string}[]};

export function review(result:{batchId:string;drafts:{id:string}[]},rows:Selection[],projects:Project[],tags:string[]){
  const approved=rows.filter(r=>r.approved===true).map(r=>{
    const tag=categoryName(r.category);
    if(tag&&!tags.includes(tag)||typeof r.title!=='string'||r.title.trim().length>500||
      r.note!==undefined&&(typeof r.note!=='string'||r.note.length>500||/[\ud800-\udfff]/u.test(r.note))||
      r.plannedDate&&!validDate(r.plannedDate)||r.dueDate&&!validDate(r.dueDate))throw Error('请核对任务内容。');
    return {...r,title:r.title.replace(/\u200b/g,''),projectId:r.projectId||null,category:tag,confirmInbox:!r.projectId,note:r.note??''};
  });
  const plan:{payload:Entry[]}=prepareCommit(result,approved,projects);
  const category=new Map(plan.payload.map((row,i)=>[row.operationKey,approved[i].category]));
  return {plan,category,projects};
}
const normalized=(title:string)=>title.toLowerCase().normalize('NFKC').replace(/\s+/g,'');
const checkInbox=(a:TodoRef|undefined,b:TodoRef)=>{
  if(!a||a.id!==b.id||a.box!==b.box)throw Error('收集箱已变更');
};

// Reserve before appending. On a crash the immutable claim survives even when
// SiYuan returned no block id. A claim alone is never proof of a successful save.
export async function submit({plan,category,projects}:ReturnType<typeof review>,options:Options):Promise<Report>{
  const {service,signal,inbox,journal}=options;
  const expected=new Map(plan.payload.map(row=>[row.operationKey,row]));
  const receipts=new Map<string,string>();
  const digest=(row:Entry)=>journalId([inbox.id,inbox.box,normalized(row.title),row.projectId,
    row.plannedDate,row.plannedTime,row.dueDate,row.dueTime]);
  const key=(row:Entry,kind:string)=>journalId([kind,row.operationKey]);
  const stamp=(row:Entry)=>journalId([digest(row),row.title,category.get(row.operationKey),...(row.note?[row.note]:[])]);
  const old=new Map(projects.map(p=>[p.id,p]));
  const currentProjects=async(id?:string)=>{
    const current=await options.projects(id);
    return current.filter(p=>old.get(p.id)?.name===p.name&&old.get(p.id)?.group===p.group);
  };
  // One initial membership read for the batch, then recheck just the chosen
  // destination at each append. Inbox-only collection needs no project scan.
  let members:Promise<Project[]>|undefined;
  return commitReviewed(plan,{
    capabilities:{durableIdempotency:true},
    listProjects:()=>members??=(plan.payload.some(row=>row.projectId)?currentProjects():Promise.resolve([])),
    async findByOperationKey(op:string){
      const row=expected.get(op)!;
      const marker=await journal.load(key(row,'intent'));
      if(marker===null)return null;
      const id=await journal.load(key(row,'block'));
      if(marker!==stamp(row)||!id||!validId(id))throw Error('请核对上次写入');
      receipts.set(id,op);
      return {id};
    },
    async searchDuplicates(row:Entry){
      const state=await service.read();
      checkInbox(state.inbox,inbox);
      const scopes=scopesOf(state);
      const ids=Object.keys(state.items).filter(id=>state.items[id].manual);
      const search=row.title.slice(0,120).replace(/[\ud800-\udbff]$/,'');
      let cursor:string|undefined;
      for(let i=0;i<16;i++){
        signal.throwIfAborted();
        const page=await service.kernel.list({scopes,ids,limit:128,search,cursor});
        const found=page.find(t=>{
          const m=state.items[t.id];
          return normalized(t.title)===normalized(row.title)&&(m?.workId??null)===row.projectId&&
            (m?.due||'')===(row.plannedDate||'')+(row.plannedTime?'T'+row.plannedTime:'')&&
            (deadlineOf(m)||'')===(row.dueDate||'')+(row.dueTime?'T'+row.dueTime:'');
        });
        if(found)return [found];
        if(page.length<128){
          if(await journal.load(digest(row))!==null)throw Error('有相同的写入待核对');
          return [];
        }
        cursor=page.at(-1)!.id;
      }
      throw Error('未能完成查重');
    },
    async create(row:Entry){
      const input:{title:string;fields:TodoFields}=toTodoInput(row);
      // The host treats an omitted deadline on a scheduled task as a legacy
      // deadline equal to the start. Explicitly clear it for plan-only rows.
      if(input.fields.due&&!input.fields.deadline)input.fields.deadline='';
      input.fields.category=category.get(row.operationKey);
      const result=await service.add(input,{
        async beforeAppend(target){
          checkInbox(target,inbox);
          if(row.projectId&&!(await currentProjects(row.projectId)).some(p=>p.id===row.projectId))throw Error('项目已变更');
          signal.throwIfAborted();
          await journal.reserve(key(row,'intent'),stamp(row));
          await journal.reserve(digest(row),key(row,'intent'));
          signal.throwIfAborted();
        },
        async appended(task){
          if(!validId(task.id)||task.rootId!==inbox.id||task.box!==inbox.box)throw Error('无法核对任务');
          await journal.reserve(key(row,'block'),task.id);
          receipts.set(task.id,row.operationKey);
        }
      });
      if(result.warning)throw Error('请核对附加信息');
      return {id:result.task.id};
    },
    async read(id:string){
      const operationKey=receipts.get(id);
      if(!operationKey)return null;
      const task=await service.kernel.get(id);
      const state=await service.read();
      checkInbox(state.inbox,inbox);
      const m=state.items[id],due=deadlineOf(m);
      if(!task||task.done||task.id!==id||task.rootId!==inbox.id||task.box!==inbox.box||
         m&&(m.rootId!==task.rootId||m.box!==task.box)||(m?.category||'')!==category.get(operationKey))return null;
      return {id,operationKey,title:task.title,projectId:m?.workId??null,note:m?.note||'',
        plannedDate:m?.due?.slice(0,10)||null,plannedTime:m?.due?.slice(11)||null,
        dueDate:due?.slice(0,10)||null,dueTime:due?.slice(11)||null};
    }
  },signal);
}
