import type {TodoPeriod} from './period.ts';

// This is a persisted creation record. A future UI rename must not invalidate it.
export const inboxDocumentTitle = '收集箱';

// Only pending creations have a reserved title. Users can freely rename existing documents.
export const isInboxReservationTitle=(title:string)=>title===inboxDocumentTitle || title==='待办收集箱';

export interface TodoRef { id:string; title:string; box?:string }
export interface NativeTodo extends TodoRef { rootId:string; box:string; done:boolean; marker?:string; updated:string; parentId?:string;
  // Receipts only live in the active view. Never write them to native blocks.
  undoChildren?:{items:NativeTodo[];workId?:string};
  undoReopen?:true; restoreMarker?:'/'; advancedTo?:string;
  undoRepeat?:{before:import('./service.ts').TodoMeta;after:import('./service.ts').TodoMeta};
}
export interface TodoScope extends TodoRef { kind:'document'|'notebook' }
export function sameNative(a:NativeTodo,b?:NativeTodo|null){
  return !!b && a.id===b.id && a.rootId===b.rootId && a.box===b.box && a.title===b.title &&
    a.done===b.done && a.marker===b.marker && a.parentId===b.parentId && a.updated===b.updated;
}
export type TodoLink=Pick<NativeTodo,'id'|'box'|'rootId'|'parentId'|'done'>;
export interface TodoIdRange {from:string;before:string}
export function inTodoIdRange(id:string,range?:TodoIdRange){
  return !range || (id>=range.from && id<range.before);
}
export interface TodoQuery { ids?:string[]; scopes?:TodoScope[]; idRange?:TodoIdRange; cursor?:string; limit:number; done?:boolean; search?:string }
export interface TodoKernel {
  notebooks():Promise<TodoRef[]>;
  document(id:string):Promise<TodoRef|null>;
  createInbox(notebook:string,reservedId?:string,reservedTitle?:string):Promise<TodoRef>;
  list(query:TodoQuery):Promise<NativeTodo[]>;
  scan?(query:TodoQuery):Promise<TodoLink[]>;
  links?(ids:readonly string[]):Promise<TodoLink[]>;
  openChildren?(task:NativeTodo):Promise<string[]>;
  openBranches?(task:NativeTodo,parents:string[]):Promise<{id:string;parentId:string}[]>;
  get(id:string):Promise<NativeTodo|null>;
  create(parentId:string,title:string,box?:string,expectedRoot?:string):Promise<NativeTodo>;
  prepareRename?(task:NativeTodo,title:string,doc:Document):Promise<()=>Promise<void>>;
  reparent?(task:NativeTodo,parent:NativeTodo|null,checkChild?:(id:string)=>void):Promise<NativeTodo>;
  toggle(task:NativeTodo,done:boolean,strict?:boolean,restoreMarker?:'/'|' '):Promise<NativeTodo>;
}
// A snapshot of verified members of one selected workspace group. An empty
// map means no matches, never "all". No metadata is copied into task records.
export interface WorkGroupScope {
  readonly workId?:string;
  readonly name:string;
  readonly works:ReadonlyMap<string,string>;
  readonly choices?:ReadonlyMap<string,string>;
}
export type VerifyGroupWork=(id:string,group:WorkGroupScope)=>Promise<boolean>;
export function inWorkGroup(group:WorkGroupScope|undefined,workId?:string):boolean {
  return !group || (!!workId && group.works.has(workId));
}
export interface TodoFilters { period?:TodoPeriod; hasReminder?:boolean; repeating?:boolean; source?:string; important?:boolean; day?:string }
export type TaskStatus='open'|'done'|'all';
export interface TodoSeed {
  layout?:'board'|'list'|'plan';
  status?:TaskStatus;
  includeDone?:boolean;
  unassigned?:boolean;
  selectScope?:(workId?:string,unassigned?:boolean)=>WorkGroupScope|undefined|false;
  filters?:TodoFilters; group?:WorkGroupScope; category?:string; dueDay?:string; draft?:string; aiText?:string; view?:'inbox'|'today'|'later'|'unscheduled'|'all'|'done'; keyword?:string; compose?:boolean; workNames?:ReadonlyMap<string,string>; hiddenWorks?:ReadonlySet<string>; workId?:string; documentId?:string; blockId?:string; text?:string; bind?:boolean }
