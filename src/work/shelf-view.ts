import {readingWorkLabel,shelfActionHint,shelfActionLabel,shelfResultLabel} from './destinations.ts';
import {safe} from './calendar-plan-view.ts';
import {pageIcon} from './page-icons.ts';
import type {ShelfBook,ShelfEntry,ShelfState} from './shelf.ts';

type Mode='books'|'recent';
type ShelfPosition={sourceId?:string;workspaceId?:string};
export type ShelfCursor={query:string;page:number;expanded?:string;mode?:Mode};
interface ShelfActions {
  setOnShelf?:(entry:ShelfEntry,onShelf:boolean)=>Promise<void>;
  all():void;
  choose?():void;
  works():void;
  work(id:string):void;
  open(entry:ShelfEntry):Promise<void>;
  more():void;
  refresh():void;
}

const pageSize=18;
const clampPage=(page:number,total:number)=>Math.max(0,Math.min(page,Math.ceil(total/pageSize)-1));
const kindName={pdf:'PDF',epub:'EPUB',document:'文章'};
const identity=(entry:ShelfEntry)=>[entry.sourceId,entry.workspaceId,entry.operationId,entry.workId].join('/');
function icon(kind:ShelfEntry['kind']){
  if(kind==='document')return pageIcon('document');
  const mark=kind==='epub'?'M14 3v10l3-2 3 2V3':'M11 10h8m-8 4h5';
  return `<svg class="sac-page-icon" width="28" height="34" viewBox="0 0 28 34" aria-hidden="true" focusable="false"
    stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" fill="none">
    <path d="M3 28V6q0-3 3-3h18v22H6q-3 0-3 3t3 3h18m-1-6v6M7 3v22"/>
    <path d="${mark}"/></svg>`;
}

export class ShelfView {
  private state:ShelfState={books:[],loading:true,more:false};
  private readonly results:HTMLElement;
  private readonly search:HTMLInputElement|null;
  private mode:Mode;
  private saving?:string;
  private feedback='';
  private page=0;
  private choicePage=0;
  private expanded?:string;
  private opening?:string;
  private failed?:string;
  private disposed=false;

  constructor(private host:HTMLElement,private home:boolean,private actions:ShelfActions,cursor?:ShelfCursor){
    const editable=!home&&!!actions.setOnShelf;
    this.mode=editable?cursor?.mode??'books':'recent';
    host.dataset.shelfView=home?'home':'full';
    host.innerHTML=`<header class="sac-shelf-head"><h2>${home?'继续阅读':'书架'}</h2>
      ${home?`<button type="button" data-shelf-all>打开书架${pageIcon('next')}</button>`:
        `${editable?`<div class="sac-shelf-modes" role="group" aria-label="书架筛选">
           <button type="button" data-shelf-mode="books">我的书架</button>
           <button type="button" data-shelf-mode="recent">最近阅读</button></div>`:''}
         <label class="sac-work-search">${pageIcon('search')}<input type="search" data-shelf-search
           placeholder="搜索书名、文章或项目" aria-label="搜索书名、文章或项目"></label>
         ${actions.choose?`<button type="button" data-shelf-choose>${readingWorkLabel}</button>`:''}
         <button type="button" data-shelf-refresh title="刷新书架" aria-label="刷新书架">${pageIcon('refresh')}</button>`}
      </header><div data-shelf-results></div>`;
    this.results=host.querySelector('[data-shelf-results]')!;
    this.search=host.querySelector('[data-shelf-search]');
    if(cursor&&this.search){
      this.search.value=cursor.query;
      this.page=cursor.page;
      this.expanded=cursor.expanded;
    }
    this.search?.addEventListener('input',this.filter);
    host.addEventListener('click',this.click);
    host.addEventListener('keydown',this.key);
    this.paint();
  }
  snapshot():ShelfCursor{
    return {query:this.search?.value??'',page:this.page,expanded:this.expanded,mode:this.mode};
  }
  update(state:ShelfState,position?:ShelfPosition){
    if(this.disposed)return;
    this.failed=undefined;
    this.state=state;
    this.paint(position);
  }
  loading(){this.update({...this.state,loading:true});}
  private readonly filter=()=>{
    this.page=0;this.expanded=undefined;this.feedback='';this.paint();
  };
  private row(entry:ShelfEntry,context:boolean,toggle=''){
    const key=identity(entry),error=entry.unavailable||(this.failed===key?'暂时无法打开':'');
    const title=safe(context&&entry.workTitle?entry.workTitle:entry.title);
    const hint=safe([entry.position,context?'':entry.workTitle].filter(Boolean).join(' · ')||kindName[entry.kind]);
    const summary=`${context?'':icon(entry.kind)}<span><strong>${title}</strong><small>${hint}</small></span>`;
    const label=`${title} · ${hint}`;
    const work=entry.workId&&!entry.workMissing&&(!this.home||error)?`<button type="button" data-shelf-work="${safe(entry.workId)}"
      aria-label="返回项目 · ${safe(entry.workTitle)}" title="返回项目 · ${safe(entry.workTitle)}">返回项目</button>`:'';
    if(error)return `<div class="sac-shelf-item" title="${label}">${summary}</div>${toggle}
      <div class="sac-shelf-note"><span role="status">${safe(error)}</span>
        <span><button type="button" data-shelf-retry aria-label="重试 · ${label}">重试</button>${work}</span></div>`;
    const action=context?`data-shelf-context="${safe(entry.workspaceId)}"`:`data-shelf-open="${safe(entry.sourceId)}"`;
    return `<button type="button" class="sac-shelf-item" ${action} aria-label="继续阅读 · ${label}" title="${label}"
      ${this.opening?'aria-disabled="true"':''} ${this.opening===key?'aria-busy="true"':''}>${summary}</button>${toggle}${work}`;
  }
  private pager(start:number,total:number,more=false){
    const previous=start?'<button type="button" data-shelf-prev>上一页</button>':'';
    const next=start+pageSize<total?'<button type="button" data-shelf-next>下一页</button>':
      more?`<button type="button" data-shelf-more ${this.state.loading?'aria-disabled="true"':''}>${this.mode==='books'?'加载更多书籍':'加载更早的记录'}</button>`:'';
    if(!previous&&!next)return '';
    return `<div class="sac-shelf-nav">${previous}
      ${total?`<span>${start+1}–${Math.min(start+pageSize,total)} / ${total}</span>`:''}${next}</div>`;
  }
  private choices(entries:ShelfEntry[],skip:number){
    const count=entries.length-skip;
    if(!count)return '';
    this.choicePage=clampPage(this.choicePage,count);
    const start=this.choicePage*pageSize;
    const options=entries.slice(start+skip,start+skip+pageSize).map(e=>
      `<div data-shelf-entry="${safe(identity(e))}">${this.row(e,true)}</div>`).join('');
    return `<div class="sac-shelf-choices">${options}${this.pager(start,count)}</div>`;
  }
  private book({sourceId,entries,ambiguous:tie,onShelf=false}:ShelfBook){
    const ambiguous=tie&&entries.length>1;
    const first=entries[0],id=safe(sourceId),title=safe(first.title),expanded=sourceId===this.expanded;
    const toggle=`data-shelf-toggle aria-expanded="${expanded}" aria-label="选择阅读位置 · ${title}"`;
    const main=ambiguous?`<button type="button" class="sac-shelf-item" data-shelf-open="${id}" ${toggle} title="${title}">
      ${icon(first.kind)}<span><strong>${title}</strong><small>选择阅读位置 · ${entries.length} 处</small></span>${pageIcon('down')}</button>`:
      this.row(first,false,entries.length>1?`<button type="button" ${toggle} title="其他阅读位置">${entries.length} 处${pageIcon('down')}</button>`:'');
    const markLabel=shelfActionLabel(onShelf);
    const mark=this.home||!this.actions.setOnShelf||this.state.shelfUnavailable?'':`
      <button type="button" data-shelf-mark="${onShelf?'remove':'add'}" aria-label="${markLabel} · ${title}"
        ${!onShelf&&entries.every(e=>e.unavailable)?'disabled':''} ${this.saving||this.state.loading?'aria-disabled="true"':''}
        title="${shelfActionHint(onShelf)}">${this.saving===sourceId?'保存中…':markLabel}</button>`;
    // The latest position already has a button. In a tie every choice is explicit.
    return `<article data-shelf-book="${id}" aria-label="${title}">
      <div data-shelf-entry="${ambiguous?id:safe(identity(first))}">${main}${mark}</div>
      ${expanded?this.choices(entries,ambiguous?0:1):''}</article>`;
  }
  private paint(position?:ShelfPosition){
    const {loading,warning,shelfUnavailable}=this.state;
    const library=this.mode==='books';
    const books=this.state.books.filter(b=>library?b.onShelf:!b.shelfOnly);
    const more=library?!!this.state.moreBooks:this.state.more;
    for(const button of this.host.querySelectorAll<HTMLElement>('[data-shelf-mode]'))
      button.setAttribute('aria-pressed',String(button.dataset.shelfMode===this.mode));
    const query=this.search?.value.trim().toLowerCase();
    // A workspace search must never send the reader to another workspace's position.
    const matches=query?books.map(book=>({...book,entries:book.entries.filter(e=>
      e.title.toLowerCase().includes(query)||e.workTitle.toLowerCase().includes(query))})).filter(b=>b.entries.length):books;
    // Reading can move an entry to the start of the recent list. Restore
    // against the filtered books once, never reset a subsequent user page.
    if(position?.sourceId){
      const index=matches.findIndex(book=>book.sourceId===position.sourceId);
      if(index>=0){
        const book=matches[index];
        if(!this.home)this.page=Math.floor(index/pageSize);
        const offset=book.entries.findIndex(entry=>entry.workspaceId===position.workspaceId);
        const skip=book.ambiguous&&book.entries.length>1?0:1;
        if(offset>=skip){this.expanded=book.sourceId;this.choicePage=Math.floor((offset-skip)/pageSize);}
      }
    }
    if(!loading||matches.length)this.page=clampPage(this.page,matches.length);
    const start=this.page*pageSize,end=this.home?3:start+pageSize;
    const visible=matches.slice(start,end);
    const active=this.host.ownerDocument.activeElement as HTMLElement|null;
    const restore=active&&this.results.contains(active)?active:undefined;
    const problem=shelfUnavailable?'暂时无法读取书架，仍可查看最近阅读。':warning;
    const choose='<button type="button" data-shelf-works>去项目选资料</button>';
    const empty=query?'没有找到匹配的阅读记录。':more?(library?'还有更多书籍。':'还有更早的阅读记录。'):
      !library?'开始阅读后，就能从这里接着读。'+choose:
      this.state.books.some(b=>!b.shelfOnly)||this.state.more?
        '书架只显示你加入的书。<button type="button" data-shelf-pick>从最近阅读选书</button>':
        '阅读时，点资料标题旁的「加入书架」。'+choose;
    const note=loading?(visible.length?'':'正在读取书架…'):problem?safe(problem)+' <button type="button" data-shelf-refresh>重试</button>':
      visible.length?'':empty;
    this.results.innerHTML=`<div class="sac-shelf-list">${visible.map(b=>this.book(b)).join('')}</div>
      ${this.feedback?`<div class="sac-shelf-note" role="status">${safe(this.feedback)}</div>`:''}
      ${note?`<div class="sac-shelf-note" role="status">${note}</div>`:''}
      ${this.home||loading&&!matches.length?'':this.pager(start,matches.length,more)}`;
    if(restore){
      const entry=restore.closest<HTMLElement>('[data-shelf-entry]')?.dataset.shelfEntry;
      const buttons=Array.from(this.results.querySelectorAll('button'));
      const same=buttons.filter(b=>b.closest<HTMLElement>('[data-shelf-entry]')?.dataset.shelfEntry===entry);
      const next='shelfMark' in restore.dataset?same.find(b=>'shelfMark' in b.dataset):
        same.find(b=>Object.keys(restore.dataset).every(k=>b.dataset[k]===restore.dataset[k]));
      (next??same[0]??buttons[0]??this.search)?.focus({preventScroll:true});
    }
  }
  private readonly click=(event:MouseEvent)=>{
    const button=(event.target as Element).closest('button');
    if(!button||!this.host.contains(button))return;
    event.stopPropagation();
    const data=button.dataset;
    if(data.shelfMode||'shelfPick' in data){
      const mode=data.shelfMode==='books'?'books':'recent';
      if(mode===this.mode)return;
      this.mode=mode;
      if(this.search)this.search.value='';
      this.filter();
      if('shelfPick' in data)this.host.querySelector<HTMLButtonElement>('[data-shelf-mode=recent]')?.focus();
      return;
    }
    if('shelfAll' in data)return this.actions.all();
    if('shelfChoose' in data)return this.actions.choose?.();
    if('shelfWorks' in data)return this.actions.works();
    if('shelfRefresh' in data){if(!this.state.loading&&!this.saving)this.actions.refresh();return;}
    if('shelfMore' in data){if(!this.state.loading&&!this.saving)this.actions.more();return;}
    if('shelfNext' in data||'shelfPrev' in data){
      const choices=button.closest('.sac-shelf-choices'),delta='shelfNext' in data?1:-1;
      if(choices)this.choicePage+=delta;
      else {this.page+=delta;this.expanded=undefined;}
      this.paint();
      this.results.querySelector<HTMLButtonElement>(choices?'.sac-shelf-choices button':'button')?.focus();
      return;
    }
    const source=button.closest<HTMLElement>('[data-shelf-book]')?.dataset.shelfBook;
    const book=this.state.books.find(b=>b.sourceId===source);
    if(!book)return;
    if('shelfMark' in data){
      const key=button.closest<HTMLElement>('[data-shelf-entry]')?.dataset.shelfEntry;
      const entry=book.entries.find(e=>identity(e)===key)??book.entries.find(e=>!e.unavailable)??book.entries[0];
      if(this.actions.setOnShelf&&!this.saving&&!this.state.loading&&!this.state.shelfUnavailable)
        void this.mark(entry,!book.onShelf,this.actions.setOnShelf);
      return;
    }
    if('shelfToggle' in data){
      this.choicePage=0;
      this.expanded=this.expanded===source?undefined:source;
      this.paint();return;
    }
    const key=button.closest<HTMLElement>('[data-shelf-entry]')?.dataset.shelfEntry;
    const entry=book.entries.find(e=>identity(e)===key);
    if(!entry||this.opening)return;
    if('shelfWork' in data){
      if(entry.workId&&entry.workId===data.shelfWork)this.actions.work(entry.workId);
      return;
    }
    if(entry.unavailable){if(!this.state.loading&&!this.saving)this.actions.refresh();return;}
    void this.open(entry);
  };
  private readonly key=(event:KeyboardEvent)=>{
    if(event.key!=='Escape'||!this.expanded)return;
    const toggle=(event.target as Element).closest('article')?.querySelector<HTMLButtonElement>('[data-shelf-toggle][aria-expanded=true]');
    if(toggle){event.preventDefault();event.stopPropagation();toggle.focus();toggle.click();}
  };
  private async mark(entry:ShelfEntry,on:boolean,write:NonNullable<ShelfActions['setOnShelf']>){
    this.saving=entry.sourceId;this.feedback='';this.paint();
    try{
      await write(entry,on);
      if(this.disposed)return;
      this.state={...this.state,books:this.state.books.map(b=>b.sourceId===entry.sourceId?{...b,onShelf:on}:b)};
      if(!on&&this.expanded===entry.sourceId)this.expanded=undefined;
      this.feedback=shelfResultLabel(on);
    }catch{this.feedback='未能更新书架，请重试。';}
    finally{this.saving=undefined;if(!this.disposed)this.paint();}
  }
  private async open(entry:ShelfEntry){
    this.opening=identity(entry);this.paint();
    try{await this.actions.open(entry);this.failed=undefined;}
    catch{this.failed=this.opening;}
    finally{this.opening=undefined;if(!this.disposed)this.paint();}
  }
  dispose(){
    this.disposed=true;
    this.host.removeEventListener('click',this.click);
    this.host.removeEventListener('keydown',this.key);
    this.search?.removeEventListener('input',this.filter);
  }
}

export const shelfStyles=`
[data-shelf-view]{min-width:0;font-variant-numeric:tabular-nums}
[data-shelf-view=home]{padding-bottom:12px;margin-bottom:18px;border-bottom:1px solid var(--hwb-line)}
[data-shelf-view] :is(.sac-shelf-head,.sac-shelf-head button,.sac-shelf-note,.sac-shelf-nav,[data-shelf-toggle]){
  display:flex;align-items:center;gap:5px
}
[data-shelf-view] .sac-shelf-head{flex-wrap:wrap;gap:6px 12px;margin-bottom:7px}
[data-shelf-view] .sac-shelf-head h2{margin-inline-end:auto}
[data-shelf-view=full] .sac-shelf-head:has(.sac-shelf-modes) h2{margin-inline-end:0}
[data-shelf-view] .sac-shelf-modes{display:flex;gap:2px;padding:3px;border-radius:9px;background:var(--hwb-wash);margin-inline-end:auto}
[data-shelf-view] .sac-shelf-modes button{padding:3px 11px;min-height:26px;border-radius:6px}
[data-shelf-view] .sac-shelf-modes button[aria-pressed=true]{background:var(--hwb-paper);box-shadow:var(--hwb-raised);color:var(--hwb-ink);font-weight:600}
[data-shelf-view] [data-shelf-entry]:has([data-shelf-mark]){grid-template-columns:minmax(0,1fr) auto auto auto}
[data-shelf-view] [data-shelf-mark]{grid-column:4;grid-row:1;font-size:12px;padding-inline:8px}
[data-shelf-view] [data-shelf-mark=add]{background:var(--hwb-soft);font-weight:550}
[data-shelf-view] [data-shelf-mark=remove]{color:var(--hwb-label)}
@container work-list (max-width:480px){
  [data-shelf-view] [data-shelf-entry]:has([data-shelf-mark])>.sac-shelf-item{grid-column:1/-1}
  [data-shelf-view] [data-shelf-entry]:has([data-shelf-mark])>:is([data-shelf-work],[data-shelf-mark]){grid-row:auto}
  [data-shelf-view] [data-shelf-entry]:has([data-shelf-mark])>[data-shelf-toggle]:not(.sac-shelf-item){grid-column:2}
}
[data-shelf-view] .sac-shelf-head button{padding:5px;color:var(--hwb-label)}
[data-shelf-view]:has([data-shelf-results] [data-shelf-refresh]) .sac-shelf-head [data-shelf-refresh]{display:none}
[data-shelf-view] [data-shelf-all] svg,[data-shelf-view] [data-shelf-toggle] svg:last-child{width:14px;height:14px}
[data-shelf-view] .sac-shelf-list{display:grid;grid-template-columns:minmax(0,1fr);align-items:start}
[data-shelf-view=full] [data-shelf-book]{border-bottom:1px solid var(--hwb-line);padding-block:5px}
[data-shelf-view] [data-shelf-entry]{display:grid;align-items:center;grid-template-columns:minmax(0,1fr) auto auto;min-width:0}
[data-shelf-view] .sac-shelf-item{display:flex;align-items:center;min-width:0;gap:11px;padding:7px 6px;color:var(--hwb-ink);text-align:start}
[data-shelf-view] .sac-shelf-item>svg:first-child{width:28px;height:34px;color:var(--hwb-link)}
[data-shelf-view] .sac-shelf-item>span{min-width:0;flex:1}
[data-shelf-view] .sac-shelf-item :is(strong,small){display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;line-height:1.5}
[data-shelf-view] .sac-shelf-item strong{font-size:15px;font-weight:580}
[data-shelf-view=full] .sac-shelf-item strong{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal}
[data-shelf-view] .sac-shelf-item small{font-size:12px;color:var(--hwb-label);margin:2px 0 0}
[data-shelf-view] [data-shelf-toggle]:not(.sac-shelf-item){padding-inline:5px;color:var(--hwb-label);font-size:12px;gap:2px}
[data-shelf-view] [data-shelf-entry]>[data-shelf-work]{padding:5px 6px;font-size:12px;color:var(--hwb-label);grid-column:3;grid-row:1}
[data-shelf-view] [data-shelf-toggle][aria-expanded=true] svg:last-child{transform:rotate(180deg)}
[data-shelf-view] .sac-shelf-choices{border-inline-start:1px solid var(--hwb-line);margin:3px 0 6px 19px;padding-inline-start:12px}
[data-shelf-view] .sac-shelf-choices .sac-shelf-item{padding-block:5px}
[data-shelf-view] .sac-shelf-choices strong{font-size:13px}
[data-shelf-view] .sac-shelf-note,[data-shelf-view] .sac-shelf-nav{grid-column:1/-1;flex-wrap:wrap;color:var(--hwb-label);font-size:13px;min-height:30px}
[data-shelf-view] [data-shelf-entry] .sac-shelf-note{grid-row:2;font-size:12px;padding-inline:6px;gap:2px}
[data-shelf-view] .sac-shelf-note button{font-size:inherit;padding:3px 6px}
[data-shelf-view] .sac-shelf-nav{justify-content:center;gap:5px 14px;margin-top:12px}
[data-shelf-view] [aria-disabled=true]{cursor:progress}
[data-shelf-view] [aria-busy=true]{opacity:.65}
@container work-list (min-width:680px){
  [data-shelf-view=home] .sac-shelf-list{grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(8px,2cqw,24px)}
}
@container work-list (max-width:679.99px){
  [data-shelf-view=home] .sac-shelf-item{padding-block:4px}
  [data-shelf-view=home] .sac-shelf-item strong{font-size:14px}
}
@container work-list (max-width:280px){
  [data-shelf-view=full] [data-shelf-entry]>.sac-shelf-item{grid-column:1/-1}
  [data-shelf-view=full] [data-shelf-entry]>[data-shelf-work]{grid-row:auto;min-height:26px;padding-block:2px}
  [data-shelf-view=full] [data-shelf-toggle]:not(.sac-shelf-item){grid-column:2;min-height:26px;padding-block:2px}
  [data-shelf-view=full] .sac-shelf-choices{margin-inline-start:10px;padding-inline-start:6px}
  [data-shelf-view] .sac-shelf-nav{gap:4px}
}
`;
