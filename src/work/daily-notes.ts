import {isValidDocumentRootId as validId} from '../core.ts';
import {todayKey} from '../todos/date.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import {checkDay,dayKeys} from './calendar-schedule.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import {pageIcon} from './page-icons.ts';
import type {StoragePort} from './store.ts';

type Notebook={id:string;name:string};
type Port={
  storage:StoragePort;
  appId():string;
  notebooks():Promise<Notebook[]>;
  nativeNotebook():string;
  choose(books:Notebook[]):Promise<string|undefined>;
  api(path:string,body:Record<string,unknown>,signal:AbortSignal):Promise<unknown>;
  open(id:string):Promise<void>;
  report(message:string):void;
  changed():void;
};
export type DailyNoteLinks=Pick<DailyNotes,'dates'|'openExisting'>;
const key='daily-notebook-v1';
const marker=(day:string)=>'custom-dailynote-'+day.replaceAll('-','');
const unavailable='请到「全局设置 → 默认保存位置」选择一个已打开的今日笔记本。';
function choice(raw:unknown){
  if(raw===undefined||raw==='')return '';
  const value=raw as {schema:unknown;notebook:unknown};
  if(value?.schema!==1||value.notebook!==''&&!validId(value.notebook))throw Error(unavailable);
  return value.notebook;
}

// Only the notebook choice is persisted. SiYuan owns the journal, path and
// template. No editor instance or document text is retained by this module.
export class DailyNotes {
  private pending?:Promise<void>;
  private disposed=false;
  private generation=0;
  private querying?:{key:string;result:Promise<Set<string>>;expires:number};
  constructor(private port:Port){}
  dispose(){this.disposed=true;this.generation++;this.querying=undefined;}
  async notebook(){return choice(await readLocal(this.port.storage,key));}
  private changed(){
    this.generation++;this.querying=undefined;
    if(!this.disposed)this.port.changed();
  }
  async setNotebook(id:string,expected:string){
    if(this.disposed||id!==''&&!validId(id))throw Error(unavailable);
    await changeLocal(this.port.storage,key,raw=>{
      if(this.disposed||choice(raw)!==expected)throw Error('保存位置已变化，请重新打开设置。');
      return {schema:1,notebook:id};
    });
    this.changed();
  }
  private async index(book:string,start:string,end:string){
    if(!validId(book)||!checkDay(start)||!checkDay(end)||end<start)throw Error(unavailable);
    const days=dayKeys(start,end);
    if(days.at(-1)!==end)throw Error('日期范围过长。');
    const names=new Map(days.map(day=>[marker(day),day]));
    // Exact attribute names only. At most 42 dates, no document or block text.
    const stmt=`select block_id, name, box from attributes where box='${book}' and block_id=root_id and name in (${[...names.keys()].map(s=>"'"+s+"'").join(',')}) limit ${days.length+1}`;
    const rows=await this.port.api('/api/query/sql',{stmt},AbortSignal.timeout(5000));
    if(!Array.isArray(rows)||rows.length>days.length+1)throw Error('无法核对笔记。');
    const ids=new Map<string,string>();
    for(const item of rows){
      const day=names.get(item?.name);
      if(!day||item.box!==book||!validId(item.block_id))throw Error('无法核对笔记。');
      // Do not guess which of two duplicate notes the user intended.
      ids.set(day,ids.has(day)&&ids.get(day)!==item.block_id?'':item.block_id);
    }
    return ids;
  }
  dates(start:string,end:string){
    if(this.disposed)return Promise.resolve(new Set<string>());
    // A task edit can repaint the board several times. Share just one interval
    // of date strings across this burst. Opening a document always rechecks it.
    const k=start+'|'+end+'|'+this.port.nativeNotebook();
    if(this.querying?.key===k&&this.querying.expires>Date.now())return this.querying.result;
    const version=this.generation;
    const result=(async()=>{
      const book=await this.notebook()||this.port.nativeNotebook();
      if(this.disposed||version!==this.generation||!validId(book))return new Set<string>();
      const notes=await this.index(book,start,end);
      return new Set<string>(!this.disposed&&version===this.generation?[...notes.keys()]:[]);
    })().catch(()=>new Set<string>());
    this.querying={key:k,result,expires:Infinity};
    void result.then(()=>{if(this.querying?.result===result)this.querying.expires=Date.now()+1500;});
    return result;
  }
  // Calendar links only open an existing document. Older SiYuan versions
  // ignore a date argument on createDailyNote and would create today's note.
  openExisting(day:string,current:()=>boolean){
    if(!checkDay(day))return Promise.resolve(false);
    return this.open(day,current);
  }
  today(){return this.open(undefined,()=>true);}
  // One notebook resolver for the inline editor, calendar and standalone SDK.
  // Reading an empty day never creates a document. Always recheck at write time.
  async resolve(day:string,mode:'read'|'create'|'existing',current:()=>boolean,expectedBook?:string):Promise<{book:string;id?:string}|undefined>{
    if(!checkDay(day)||this.disposed||!current())return;
    const books=await this.port.notebooks();
    const saved=await this.notebook();
    const active=()=>!this.disposed&&current();
    if(!active())return;
    let book=saved||this.port.nativeNotebook();
    if(!saved&&!books.some(n=>n.id===book)&&mode!=='existing'&&books.length){
      const selected=books.length===1&&!book?books[0].id:await this.port.choose(books);
      if(!selected||!active())return;
      if(!books.some(n=>n.id===selected))throw Error(unavailable);
      await this.setNotebook(selected,'');
      book=selected;
    }
    if(!validId(book)||!books.some(n=>n.id===book)){this.port.report(unavailable);return;}
    if(expectedBook&&book!==expectedBook)throw Error('今日笔记本已更改，请重新打开今日笔记。');
    const version=this.generation;
    const resolve=async()=>{
      if(!active()||version!==this.generation)return;
      const id=(await this.index(book,day,day)).get(day);
      if(!active()||version!==this.generation)return;
      if(id===''){this.port.report('当天有多篇日记，请在思源中选择要打开的文档。');return;}
      if(id)return {book,id};
      if(mode==='existing'){this.port.report('当天笔记已移动或删除，请刷新日历。');return;}
      if(day!==todayKey())throw Error('日期已变化，请重新打开今日笔记。');
      if(mode==='read')return {book};
      if((await this.notebook()||this.port.nativeNotebook())!==book||!active()||version!==this.generation||day!==todayKey())return;
      const created=await this.port.api('/api/filetree/createDailyNote',
        {notebook:book,app:this.port.appId()},AbortSignal.timeout(15000)) as {id?:string};
      if(!validId(created?.id))throw Error(unavailable);
      if(!active()||version!==this.generation)return;
      this.changed();
      return {book,id:created.id as string};
    };
    return globalThis.navigator?.locks
      ?await navigator.locks.request('sac-daily-note-'+book,resolve):await resolve();
  }
  private async open(requested:string|undefined,current:()=>boolean){
    if(this.pending||this.disposed||!current())return false;
    let opened=false;
    const run=async()=>{
      const active=()=>!this.disposed&&current();
      const id=(await this.resolve(requested??todayKey(),requested?'existing':'create',current))?.id;
      if(!id||!active())return;
      await this.port.open(id);
      opened=true;
    };
    this.pending=run();
    try{await this.pending;}
    catch{if(!this.disposed&&current())this.port.report('未能打开笔记，请检查笔记本和思源的日记保存路径。');}
    finally{this.pending=undefined;}
    return opened;
  }
}

// Keep a separate, keyboard-accessible action next to the date. No button
// within a button and no per-day listeners. A failed lookup never blocks tasks.
export async function markDailyNotes(root:HTMLElement,api:DailyNoteLinks,start:string,end:string,current:()=>boolean){
  const dates=await api.dates(start,end);
  if(!current()||!dates.size)return;
  for(const field of root.querySelectorAll<HTMLElement>('[data-jump],[data-agenda-date]')){
    const day=field.dataset.jump??field.dataset.agendaDate!;
    if(!dates.has(day)||!checkDay(day))continue;
    const button=root.ownerDocument.createElement('button');
    button.type='button';
    button.dataset.dailyNote=day;
    button.title='打开 '+day+' 的笔记';
    button.setAttribute('aria-label',button.title);
    button.innerHTML=pageIcon('document');
    const slots=field.parentElement?.querySelector('.ha-slots');
    if(slots){
      field.dataset.hasNote='';
      field.setAttribute('aria-label',field.getAttribute('aria-label')+'，有笔记');
      slots.prepend(button);
    }else field.after(button);
  }
}

export function chooseDailyNotebook(doc:Document,pluginName:string,books:Notebook[],signal:AbortSignal){
  return new Promise<string|undefined>(resolve=>{
    if(signal.aborted){resolve(undefined);return;}
    const previous=doc.activeElement as HTMLElement|null;
    const host=doc.createElement('div');
    markPluginRoot(host,pluginName);host.className='sac-settings-overlay';
    host.innerHTML=`<section class="sac-settings-dialog" style="width:min(380px,100%);height:auto" role="dialog" aria-modal="true" aria-label="今日笔记">
      <header><h2>今日笔记</h2></header><p>选择日记所在的笔记本。以后可在全局设置中更改。</p>
      <label>笔记本<select><option value="">选择笔记本</option></select></label>
      <footer><button type="button" data-cancel>取消</button><button type="button" data-open class="sac-settings-primary" disabled>打开今日笔记</button></footer>
    </section>`;
    const finish=(id?:string)=>{
      signal.removeEventListener('abort',cancel);
      host.remove();if(previous?.isConnected)previous.focus({preventScroll:true});resolve(id);
    };
    const cancel=()=>finish();
    const list=host.querySelector('select')!,open=host.querySelector<HTMLButtonElement>('[data-open]')!;
    for(const book of books){const option=doc.createElement('option');option.value=book.id;option.textContent=book.name;list.append(option);}
    list.onchange=()=>{open.disabled=!list.value;};
    open.onclick=()=>{if(list.value)finish(list.value);};
    host.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=cancel;
    host.onkeydown=e=>trapDialogKey(e,host,false,cancel);
    signal.addEventListener('abort',cancel,{once:true});
    doc.body.append(host);list.focus();
  });
}
