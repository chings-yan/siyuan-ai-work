export interface TodoRef { id:string; title:string; box?:string }
export interface NativeTodo extends TodoRef { rootId:string; box:string; done:boolean; marker?:string; updated:string; parentId?:string }
export interface TodoScope extends TodoRef { kind:'document'|'notebook' }
export interface TodoQuery { ids?:string[]; scopes?:TodoScope[]; cursor?:string; limit:number; done?:boolean; search?:string }
export interface TodoKernel {
  notebooks():Promise<TodoRef[]>;
  document(id:string):Promise<TodoRef|null>;
  createInbox(notebook:string,reservedId?:string):Promise<TodoRef>;
  list(query:TodoQuery):Promise<NativeTodo[]>;
  get(id:string):Promise<NativeTodo|null>;
  create(parentId:string,title:string,box?:string,expectedRoot?:string):Promise<NativeTodo>;
  toggle(task:NativeTodo,done:boolean,strict?:boolean):Promise<NativeTodo>;
}
export interface TodoSeed { draft?:string; aiText?:string; view?:'today'|'later'|'all'; compose?:boolean; workNames?:ReadonlyMap<string,string>; workId?:string; documentId?:string; blockId?:string; text?:string; bind?:boolean }
