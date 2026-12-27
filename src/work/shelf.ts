import {isValidDocumentRootId as id} from '../core.ts';
import {READER_ATTRS as attrs} from '../reader/types.ts';
import {parseWorkReadingState} from '../reader/work-reading.ts';
import type {ReaderWorkspaceUi} from '../reader/ui-state.ts';
import type {ShelfReading} from '../reader/workspace.ts';
import type {CatalogSnapshot,CatalogWork,CatalogDocument} from './catalog.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import {readWorkRows} from './service.ts';
import type {StoragePort} from './store.ts';

type Recent=ShelfReading&{at:number};
type BookMark=ShelfReading&{material:'document'|'pdf'};
export type ShelfEntry=Omit<Recent,'material'>&{
  kind:'document'|'pdf'|'epub';workTitle:string;position?:string;unavailable?:string;workMissing?:true;
};
export type ShelfBook={sourceId:string;entries:ShelfEntry[];ambiguous:boolean;onShelf?:boolean;shelfOnly?:true};
export type ShelfState={books:ShelfBook[];loading:boolean;more:boolean;moreBooks?:boolean;warning?:string;shelfUnavailable?:true};
export type ShelfPort={
  choose?:()=>void;
  setOnShelf?:(entry:ShelfEntry,onShelf:boolean)=>Promise<void>;
  start:(snapshot:CatalogSnapshot|null,home:boolean)=>Pick<ShelfSession,'next'>;
  open:(entry:ShelfEntry,current:()=>boolean)=>Promise<void>;
};
type Directory={
  works:()=>Promise<string[]>;
  names:(ids:string[])=>Promise<ReadonlyMap<string,{title?:string}>>;
};
type Positions=(workspaceId:string)=>Promise<ReaderWorkspaceUi>;
type Metadata=(ids:string[])=>Promise<Record<string,Record<string,string>>>;
const key='reader-shelf-v1';
const booksKey='reader-books-v1';
const capacity=96;
const operation=/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
const invalid=()=>Error('部分阅读记录暂时无法读取');
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const kindOf=(title:string):ShelfEntry['kind']=>/\.pdf$/i.test(title)?'pdf':/(?:[·.]|\s)\s*epub(?:\s*[（(].*)?$/i.test(title)?'epub':'document';
const label=(title?:string)=>title?.trim().slice(0,240)||'未命名资料';
function validSource(item:unknown):item is BookMark{
  return record(item)&&id(item.sourceId)&&id(item.workspaceId)&&
    (item.workId===undefined?item.operationId===undefined:
      id(item.workId)&&typeof item.operationId==='string'&&operation.test(item.operationId))&&
    (item.material==='document'||item.material==='pdf')&&
    typeof item.title==='string'&&!!item.title.trim()&&item.title.length<=240;
}
const sourceKeys=['sourceId','workspaceId','workId','operationId','title','material'];
function valid(item:unknown):item is Recent{
  return validSource(item)&&'at' in item&&typeof item.at==='number'&&Number.isSafeInteger(item.at)&&item.at>0&&
    Object.keys(item).every(k=>k==='at'||sourceKeys.includes(k));
}
// A book belongs to its source. Its binding is a recovery hint, never proof
// of ownership and never a new reading event.
function bookMarks(raw:unknown):Map<string,BookMark>{
  const bySource=new Map<string,BookMark>();
  if(raw===undefined||raw==='')return bySource;
  if(!record(raw)||raw.schemaVersion!==1||Object.keys(raw).length!==2||!Array.isArray(raw.items))throw invalid();
  for(const item of raw.items){
    if(!validSource(item)||Object.keys(item).some(k=>!sourceKeys.includes(k))||bySource.has(item.sourceId))throw invalid();
    bySource.set(item.sourceId,item);
  }
  return bySource;
}
function recents(raw:unknown):Recent[]{
  if(raw===undefined||raw==='')return [];
  if(!record(raw)||raw.schemaVersion!==1||Object.keys(raw).length!==2||
     !Array.isArray(raw.items)||raw.items.length>capacity||!raw.items.every(valid))throw invalid();
  return raw.items;
}
function standalone(raw:unknown):string[]{
  if(raw===undefined||raw==='')return [];
  if(!record(raw)||raw.schemaVersion!==1||!Array.isArray(raw.workspaceIds)||
    raw.workspaceIds.length>100||!raw.workspaceIds.every(id))throw invalid();
  return [...new Set(raw.workspaceIds)];
}
const identity=(e:ShelfReading)=>[e.workId,e.sourceId,e.workspaceId,e.operationId].join('/');
const byTime=(a:ShelfEntry,b:ShelfEntry)=>Number(!!a.unavailable)-Number(!!b.unavailable)||b.at-a.at;
function group(entries:ShelfEntry[]):ShelfBook[]{
  const groups=new Map<string,ShelfBook>();
  for(const entry of entries.sort(byTime)){
    const book=groups.get(entry.sourceId);
    if(!book)groups.set(entry.sourceId,{sourceId:entry.sourceId,entries:[entry],ambiguous:false});
    else {
      if(book.entries[0].at===entry.at&&!entry.unavailable)book.ambiguous=true;
      book.entries.push(entry);
    }
  }
  return [...groups.values()];
}

/** A bounded recency hint. Reader owns the actual positions, notes and bindings.
 * A damaged or newer index is never repaired by overwriting it. */
export class ReadingShelf {
  constructor(private storage:StoragePort,private position:Positions,private metadata:Metadata,private directory?:Directory){}
  async isOnShelf(sourceId:string){
    if(!id(sourceId))throw invalid();
    return bookMarks(await readLocal(this.storage,booksKey)).has(sourceId);
  }
  async setOnShelf(entry:ShelfReading|ShelfEntry,onShelf:boolean){
    const {workId,operationId,workspaceId,sourceId}=entry;
    if(!id(sourceId)||typeof onShelf!=='boolean')throw invalid();
    const material='kind' in entry?(entry.kind==='pdf'?'pdf':'document'):entry.material??'document';
    const item:BookMark={sourceId,workspaceId,...(workId!==undefined?{workId,operationId}:{}),material,title:label(entry.title)};
    if(onShelf&&(!validSource(item)||(workId===undefined&&operationId!==undefined)||('unavailable' in entry&&entry.unavailable)))throw invalid();
    await changeLocal(this.storage,booksKey,raw=>{
      const marks=bookMarks(raw);
      if(marks.has(sourceId)===onShelf)return raw;
      if(onShelf)marks.set(sourceId,item);
      else marks.delete(sourceId);
      return {schemaVersion:1,items:[...marks.values()]};
    });
  }
  async remember(reading:ShelfReading){
    const {workId,operationId,workspaceId,sourceId,material='document'}=reading;
    const item:Recent={sourceId,workspaceId,...(workId?{workId,operationId}:{}),material,title:label(reading.title),at:Date.now()};
    if(!valid(item))throw invalid();
    await changeLocal(this.storage,key,raw=>{
      const items=recents(raw);
      return {schemaVersion:1,items:[item,...items.filter(i=>identity(i)!==identity(item))].slice(0,capacity)};
    });
  }
  start(snapshot:CatalogSnapshot|null,home:boolean){
    return new ShelfSession(this.storage,this.position,this.metadata,snapshot,home,this.directory);
  }
  // Only legacy single-article records lack a Work operation. Match the old
  // chooser's ownership checks even if another Work is on an unloaded page.
  async verifyStandalone(entry:ShelfEntry,current:()=>boolean){
    if(entry.workId||!this.directory)return;
    const ids=await this.directory.works();
    await readWorkRows(ids,3,async workId=>{
      if(!current())return;
      const {bindings}=parseWorkReadingState(await this.storage.loadData('reader-work-v1-'+workId),workId);
      if(bindings[entry.sourceId]?.workspaceId===null||
        Object.values(bindings).some(binding=>binding.workspaceId===entry.workspaceId))throw invalid();
    });
  }
}

/** Sessions live only while a shelf is visible. Old work bindings have no global
 * index. Read small batches on demand, never enumerate the SiYuan notebook. */
class ShelfSession {
  private works:Map<string,CatalogWork>;
  private backlog:string[];
  private registered?:Set<string>;
  private pendingSources=new Set<string>();
  private bound=new Set<string>();
  private pendingTitles=new Map<ShelfEntry,boolean>();
  private indexed=new Map<string,ShelfEntry[]>();
  private articles:string[]=[];
  private savedArticles=new Map<string,ShelfEntry|undefined>();
  private entries=new Map<string,ShelfEntry>();
  private checked=new Set<string>();
  private initial=true;
  private warning?:string;
  constructor(private storage:StoragePort,private position:Positions,private metadata:Metadata,
    snapshot:CatalogSnapshot|null,private home:boolean,private directory?:Directory){
    this.works=new Map(snapshot?.works.map(row=>[row.id,row]));
    this.backlog=snapshot?[...new Set([...snapshot.continueWorks.map(row=>row.id),...this.works.keys()])].filter(id):[];
    if(snapshot)this.directory=undefined;
  }
  private warn(){this.warning='部分阅读记录暂时无法读取，其他资料仍可继续阅读。';}
  private add(item:Recent,documents?:Map<string,CatalogDocument>){
    const {sourceId,workId,workspaceId,operationId,at}=item;
    if(this.entries.has(identity(item)))return;
    const row=workId?this.works.get(workId):undefined;
    const doc=documents?documents.get(sourceId):row?.documents.value?.find(d=>d.id===sourceId);
    const title=label(item.material==='pdf'?item.title:doc?.title.value||item.title);
    const entry:ShelfEntry={sourceId,workspaceId,workId,operationId,at,title,
      workTitle:workId?row?.record.value?.title||'原工作区':'独立阅读',
      kind:item.material==='pdf'?'pdf':kindOf(title)};
    if(workId){
      this.bound.add(workspaceId);
      if(this.directory&&this.registered?.has(workId))this.pendingTitles.set(entry,item.material==='pdf');
      else if(!row?.record.value||row.record.value.id!==workId){entry.unavailable='找不到原工作区';entry.workMissing=true;}
    }
    if(workId&&!entry.workMissing&&row?.documents.value&&(!doc||doc.sourceState==='excluded'))entry.unavailable='原文已移出工作区或暂时无法打开';
    this.entries.set(identity(item),entry);
  }
  // A direct book-toolbar launch has no catalog. Fetch only titles of the
  // materials on the shelf, without enumerating children, chats or tasks.
  private async titles(current:()=>boolean){
    if(!this.directory||!this.pendingTitles.size||!current())return;
    const ids=new Set<string>();
    for(const entry of this.pendingTitles.keys()){ids.add(entry.workId!);ids.add(entry.sourceId);}
    try{
      const names=await this.directory.names([...ids]);
      for(const [entry,keepTitle] of this.pendingTitles){
        const work=names.get(entry.workId!),source=names.get(entry.sourceId);
        if(!work?.title){entry.unavailable='找不到原工作区';entry.workMissing=true;continue;}
        entry.workTitle=work.title;
        if(!source?.title)entry.unavailable='暂时找不到原文';
        else if(!keepTitle){
          entry.title=label(source.title);
          entry.kind=kindOf(entry.title);
        }
      }
    }catch{this.warn();}
    finally{this.pendingTitles.clear();}
  }
  private async priorWork(workId:string,current:()=>boolean,marks:Map<string,BookMark>){
    try{
      const state=parseWorkReadingState(await this.storage.loadData('reader-work-v1-'+workId),workId);
      if(!current())return;
      const bindings=Object.entries(state.bindings);
      const docs=this.works.get(workId)?.documents.value;
      const documents=docs&&bindings.length>8?new Map(docs.map(d=>[d.id,d])):undefined;
      for(const [sourceId,{workspaceId,operationId}] of bindings){
        if(!workspaceId){this.pendingSources.add(sourceId);continue;}
        const at=sourceId===state.activeSourceId&&state.updatedAt?Date.parse(state.updatedAt):0;
        const mark=marks.get(sourceId);
        const saved=mark?.workId===workId&&mark.workspaceId===workspaceId&&mark.operationId===operationId?mark:undefined;
        this.add({workId,sourceId,workspaceId,operationId,at,title:saved?.title??'原文',material:saved?.material},documents);
      }
      for(const entry of this.indexed.get(workId)??[]){
        const binding=state.bindings[entry.sourceId];
        if(binding?.workspaceId!==entry.workspaceId||binding.operationId!==entry.operationId)entry.unavailable='原来的阅读记录已变化';
      }
    }catch{this.warn();}
  }
  private async priorArticles(ids:string[],current:()=>boolean){
    if(!ids.length||!current())return;
    try{
      const docs=await this.metadata(ids);
      for(const workspaceId of ids){
        const a=docs[workspaceId],sourceId=a?.[attrs.source];
        if(!a||a.id!==workspaceId||a[attrs.schema]!=='1'||a[attrs.role]!=='reader-workspace'||
           a[attrs.workspace]!==workspaceId||!id(sourceId)){this.warn();continue;}
        const title=label(a.title?.replace(/\s*·\s*阅读$/,'')||'原文');
        if(this.savedArticles.has(workspaceId)){
          this.savedArticles.set(workspaceId,{workspaceId,sourceId,at:0,title,kind:kindOf(title),workTitle:'独立阅读'});
        }else this.add({workspaceId,sourceId,at:0,title});
      }
    }catch{
      // A missing document can invalidate an entire native attribute response.
      if(ids.length===1){this.warn();return;}
      await readWorkRows(ids,2,async item=>this.priorArticles([item],current));
    }
  }
  // Use the same bounded batches for older bindings and standalone books.
  // A saved standalone workspace outside both histories must be checked
  // against its native attributes without putting it back in either history.
  private prioritize(marks:Map<string,BookMark>){
    if(!marks.size)return;
    const known=new Set([...this.entries.values()].map(entry=>entry.workspaceId));
    const legacy=new Set(this.articles),works=new Set<string>(),articles=new Set<string>();
    for(const mark of marks.values()){
      if(known.has(mark.workspaceId))continue;
      if(mark.workId)works.add(mark.workId);
      else{
        articles.add(mark.workspaceId);
        if(!legacy.has(mark.workspaceId))this.savedArticles.set(mark.workspaceId,undefined);
      }
    }
    if(works.size)this.backlog=[...this.backlog.filter(w=>works.has(w)),...this.backlog.filter(w=>!works.has(w))];
    if(articles.size)this.articles=[...new Set([...articles,...this.articles])];
  }
  private books(marks:Map<string,BookMark>){
    const books=group([...this.entries.values()]);
    if(!marks.size)return books;
    const present=new Set<string>();
    for(const book of books)if(marks.has(book.sourceId)){
      book.onShelf=true;present.add(book.sourceId);
    }
    if(present.size===marks.size)return books;
    const pending=new Set([...this.backlog,...this.articles]);
    for(const mark of marks.values()){
      const {sourceId,workspaceId,workId,operationId,title,material}=mark;
      if(present.has(sourceId)||pending.has(workId??workspaceId))continue;
      const article=!workId&&!this.bound.has(workspaceId)&&!this.pendingSources.has(sourceId)
        ?this.savedArticles.get(workspaceId):undefined;
      let entry:ShelfEntry;
      if(article?.sourceId===sourceId){
        entry=article;
        if(material==='pdf'){entry.title=title;entry.kind='pdf';}
      }else{
        const work=workId?this.works.get(workId)?.record.value:undefined;
        entry={sourceId,workspaceId,workId,operationId,title,at:0,kind:material==='pdf'?'pdf':kindOf(title),
          workTitle:workId?work?.title||'原工作区':'独立阅读',unavailable:'暂时找不到原来的阅读记录'};
        if(workId&&!work&&!this.registered?.has(workId))entry.workMissing=true;
      }
      books.push({sourceId,entries:[entry],ambiguous:false,onShelf:true,shelfOnly:true});
    }
    return books;
  }
  private async describe(entry:ShelfEntry){
    if(entry.unavailable||this.checked.has(entry.workspaceId))return;
    this.checked.add(entry.workspaceId);
    try{
      const {activeResource,pdfPosition,sourcePosition,sourceChapterId}=await this.position(entry.workspaceId);
      if(activeResource.kind==='pdf'||activeResource.kind==='auto'&&entry.kind==='pdf'){
        entry.kind='pdf';
        if(pdfPosition&&(activeResource.kind!=='pdf'||activeResource.attachmentDocumentId===pdfPosition.attachmentDocumentId))
          entry.position='第 '+pdfPosition.page+' 页';
      }else if(sourceChapterId||sourcePosition.blockId||sourcePosition.scrollTop>0)entry.position='已保存位置';
    }catch{entry.unavailable='暂时读不到上次的位置';}
  }
  async next(current:()=>boolean):Promise<ShelfState>{
    const [saved,index,legacy,ids]=await Promise.allSettled([
      this.home?undefined:readLocal(this.storage,booksKey).then(bookMarks),
      this.initial?readLocal(this.storage,key).then(recents):undefined,
      this.initial?readLocal(this.storage,'reader-v1-recent').then(standalone):undefined,
      this.initial?this.directory?.works():undefined
    ]);
    if(!current())return {books:[],more:false,loading:false};
    const marks=saved.status==='fulfilled'&&saved.value||new Map<string,BookMark>();
    const shelfUnavailable=saved.status==='rejected'?true:undefined;
    if(this.initial){
      this.initial=false;
      if(ids.status==='fulfilled'&&ids.value){
        this.registered=new Set(ids.value.filter(id));
        this.backlog=[...this.registered];
      }else if(ids.status==='rejected')this.warn();
      if(index.status==='fulfilled'&&index.value)for(const item of index.value){
        this.add(item);
        if(item.workId){
          const entries=this.indexed.get(item.workId)??[];
          entries.push(this.entries.get(identity(item))!);
          this.indexed.set(item.workId,entries);
        }
      }
      else this.warn();
      if(legacy.status==='fulfilled'&&legacy.value){
        const known=new Set([...this.entries.values()].map(e=>e.workspaceId));
        this.articles=legacy.value.filter(w=>!known.has(w));
      }else this.warn();
      this.prioritize(marks);
    }
    const fill=!this.home||new Set([...this.entries.values()].filter(e=>!e.unavailable).map(e=>e.sourceId)).size<3;
    if(fill&&current()){
      const workIds=this.backlog.splice(0,this.home?6:18);
      await Promise.all([readWorkRows(workIds,3,async w=>{if(current())await this.priorWork(w,current,marks);}),
        this.priorArticles(this.articles.splice(0,this.home?3:12),current)]);
    }
    for(const [key,entry] of this.entries){
      if(!entry.workId&&(this.bound.has(entry.workspaceId)||this.pendingSources.has(entry.sourceId)))this.entries.delete(key);
    }
    await this.titles(current);
    const books=this.books(marks),marked=marks.size?books.filter(b=>b.onShelf):[];
    const limit=this.home?3:18,visible=marked.slice(0,limit);
    for(const book of books){
      if(visible.length>=limit)break;
      if(!book.onShelf)visible.push(book);
    }
    let reorder=false;
    await readWorkRows(visible.flatMap(b=>b.entries.slice(0,2)),3,async entry=>{
      if(!current()||entry.unavailable)return;
      await this.describe(entry);
      if(entry.unavailable)reorder=true;
    });
    return {books:reorder?this.books(marks):books,loading:false,more:!!(this.backlog.length||this.articles.length),
      moreBooks:marked.length<marks.size,warning:this.warning,shelfUnavailable};
  }
}
