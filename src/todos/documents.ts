import {isValidDocumentRootId as validId} from '../core.ts';
import type {Notebook,ExistingDocument} from '../work/create.ts';
import {collected,DailyLinks,type DailyRef} from '../work/daily-tasks-links.ts';
import {changeLocal,readLocal} from '../work/local-journal.ts';
import type {StoragePort} from '../work/store.ts';
import type {TodoService} from './service.ts';

export type DocumentHost={
  listNotebooks():Promise<Notebook[]>;
  searchDocuments(query:string,notebooks:string[]):Promise<ExistingDocument[]>;
  open(id:string):Promise<void>;
};
export type DocumentChoice={id:string;title:string;book?:string;missing?:boolean};
type Current=()=>boolean;
const stale=()=>Error('任务或文档已变化，请重新打开任务。');
const key=(id:string)=>{
  if(!validId(id))throw stale();
  return 'task-documents-v1-'+id;
};
const size=6;
function ids(raw:unknown):string[]{
  if(raw===undefined||raw==='')return [];
  const value=raw as {schema:number;documents:string[]};
  if(value?.schema!==1||!Array.isArray(value.documents)||!value.documents.every(validId)||
      new Set(value.documents).size!==value.documents.length)throw Error('无法核对已关联的文档，已保留原记录。');
  return value.documents;
}

// The per-document daily link is authoritative in both directions. A small
// per-task lookup only suggests candidates. A failed or interrupted write to
// either file can never make a task appear in the wrong document.
export class TaskDocuments{
  private readonly links:DailyLinks;
  private readonly recent=new Map<string,Set<string>>();
  constructor(private readonly storage:StoragePort,private readonly service:TodoService,private readonly host:DocumentHost){
    this.links=new DailyLinks(storage,service);
  }
  // Older versions wrote only per-document files. Discover those links from
  // the page the user actually opened without scanning or rewriting diaries.
  viewed(doc:string,refs:readonly DailyRef[]){
    this.recent.delete(doc);
    this.recent.set(doc,new Set(refs.map(r=>r.id)));
    if(this.recent.size>32)this.recent.delete(this.recent.keys().next().value!);
  }
  // Called inside the document lock. Always acquire locks in this order.
  async index(doc:string,task:string,add:boolean){
    if(!validId(doc))throw stale();
    await changeLocal(this.storage,key(task),raw=>{
      const list=ids(raw);
      if(list.includes(doc)===add)return raw;
      return {schema:1,documents:add?[doc,...list]:list.filter(id=>id!==doc)};
    });
    if(!add)this.recent.get(doc)?.delete(task);
  }
  async list(task:DailyRef,offset:number,current:Current){
    const candidates=new Set(ids(await readLocal(this.storage,key(task.id))));
    for(const [doc,refs] of this.recent)if(refs.has(task.id))candidates.add(doc);
    const page=[...candidates].slice(offset,offset+size);
    const rows:DocumentChoice[]=[];
    for(const doc of page){
      if(!current())break;
      const references=await this.links.read(doc);
      if(!current()||!references.some(r=>r.id===task.id&&r.box===task.box&&r.rootId===task.rootId))continue;
      const ref=await this.service.kernel.document(doc);
      if(!current())break;
      rows.push(ref?.id===doc?{id:doc,title:ref.title||'未命名文档'}:{id:doc,title:'文档暂不可用',missing:true});
    }
    return {rows,more:offset+size<candidates.size,next:offset+size};
  }
  async search(task:DailyRef,query:string,current:Current,books?:Notebook[]){
    const term=query.trim();
    if(!term||term.length>100||!current())return [];
    books??=await this.host.listNotebooks();
    if(!current())return [];
    const names=new Map(books.map(b=>[b.id,b.name]));
    const results=await this.host.searchDocuments(term,[...names.keys()]);
    if(!current())return [];
    const found:DocumentChoice[]=[];
    for(const d of results){
      if(!validId(d.id)||!names.has(d.notebookId)||d.id===task.id||d.id===task.rootId||found.some(row=>row.id===d.id))continue;
      found.push({id:d.id,title:d.title||'未命名文档',book:names.get(d.notebookId)});
      if(found.length===30)break;
    }
    return found;
  }
  notebooks(){return this.host.listNotebooks();}
  private async verify(doc:string,current:Current){
    if(!current()||!validId(doc)||(await this.service.kernel.document(doc))?.id!==doc||!current())
      throw Error('文档已移动或暂时无法打开，请重新选择。');
  }
  async open(doc:string,current:Current){
    await this.verify(doc,current);
    if(current())await this.host.open(doc);
  }
  async change(task:DailyRef,doc:string,add:boolean,current:Current){
    if(!current()||!validId(doc)||!validId(task.id)||doc===task.id||doc===task.rootId)throw stale();
    if(add)await this.verify(doc,current);
    else{
      const state=await this.service.read();
      if(!current()||!collected(doc,state)(task))throw stale();
    }
    await this.links.change(doc,task,add,current);
  }
}
