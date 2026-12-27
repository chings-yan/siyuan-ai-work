import {openGroupLabel} from './work/destinations.ts';
import type {ConnectionView} from './bridge.ts';
import type {Summary} from './hermes-session-list.ts';
import type {HermesBotRoomPort} from './work/hermes-bot-room-panel.ts';
import {botRoomRefKey,type BotRoomListing} from './work/hermes-bot-rooms.ts';

export type DirectoryChat=Summary & {linked:boolean;archived?:boolean;unavailable?:boolean};
export type DirectoryItem=({kind:'chat'} & DirectoryChat) |
 (Summary & {kind:'group';room:BotRoomListing;linked:boolean});
type Filter='all'|DirectoryItem['kind'];
export type DirectoryPosition={query:string;filter:Filter;limit:number;top:number};
type Feed={
 connection:ConnectionView;
 chats:(live:()=>boolean)=>Promise<{rows:DirectoryChat[];partial?:boolean;linksUnavailable?:boolean}>;
 rooms?:(live:()=>boolean,signal:AbortSignal)=>HermesBotRoomPort;
};
type Options={
 host:HTMLElement;
 current:()=>boolean;
 back?:()=>void;
 linkedHeading:string;
} & ({
 mode:'open';
 busy:(busy:boolean)=>void;
 open:(item:DirectoryItem,live:()=>boolean)=>Promise<void>;
}|{
 mode:'choose';
 name:string;
 choose:(item:DirectoryItem|undefined)=>void;
});

const batch=30;
const directoryIcon=(group:boolean)=>`<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
 stroke-linecap="round" stroke-linejoin="round" stroke-width="1.7" aria-hidden="true">${group?
 '<circle cx="9" cy="8" r="3.5"/><path d="M2 20v-1c0-6.5 14-6.5 14 0v1M16 5a3.5 3.5 0 0 1 0 6.7M18 14.5c2.5.7 4 2.2 4 4.5v1"/>':
 '<path d="M6 18a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-7L6 21zM8 9h8M8 13h4"/>'}</svg>`;

// Both surfaces read the same metadata. A group reference (including accessId)
// stays in memory and is never copied to DOM attributes, search text or logs.
export class HermesSessionDirectory {
 private readonly search:HTMLInputElement;
 private readonly filters:HTMLElement;
 private readonly status:HTMLElement;
 private readonly list:HTMLElement;
 private readonly retry:HTMLButtonElement;
 private controller?:AbortController;
 private filter:Filter='all';
 private picked?:DirectoryItem;
 private busy=false;
 private limit=batch;
 private lastTop=0;
 private pendingTop?:number;
 private edited=false;
 private chats:DirectoryItem[]=[];
 private rooms:DirectoryItem[]=[];
 private loadingChats=false;
 private loadingRooms=false;
 private issues={chat:'',group:''};
 private partial=false;
 private feed?:Feed;

 constructor(private readonly options:Options){
  const {host,mode}=options;
  host.classList.add('sac-session-directory');
  host.innerHTML=`<label class="reader-ai-find">
   <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="8" cy="8" r="5.7"/><path d="m12 12 5.5 5.5" stroke-linecap="round"/></svg>
   <input type="search" aria-label="搜索会话或群聊名称、ID" placeholder="搜索会话或群聊" autocomplete="off">
   </label><div class="reader-ai-filters" role="group" aria-label="筛选会话">
    <button type="button" data-session-filter="all">全部</button>
    <button type="button" data-session-filter="chat">私聊</button>
    <button type="button" data-session-filter="group">群聊</button>
   </div><div class="reader-ai-directory-status"><span role="status"></span><button type="button" class="reader-button" data-reader-ai-retry-list hidden>重试</button></div>
   <div class="reader-ai-results" role="list" aria-label="Hermes 会话"></div>`;
  this.search=host.querySelector('input')!;
  this.filters=host.querySelector('.reader-ai-filters')!;
  this.status=host.querySelector('[role=status]')!;
  this.list=host.querySelector('.reader-ai-results')!;
  this.retry=host.querySelector('[data-reader-ai-retry-list]')!;
  if(mode==='choose'){
   this.search.dataset.studioSearch='';
   this.list.dataset.studioOptions='';
   this.list.setAttribute('role','radiogroup');
  }else{
   this.search.dataset.readerAiSearch='';
   const note=host.ownerDocument.createElement('small');
   note.textContent='首次打开会关联到当前工作区，不会发送原文或笔记。';
   host.append(note);
  }
  this.retry.onclick=()=>this.retryFailed();
  // A hidden list no longer has a layout box. Capture its offset while visible.
  if(mode==='open')this.list.onscroll=()=>{
   const top=this.list.scrollTop;
   if(!top&&!this.list.clientHeight)return;
   if(top!==this.lastTop)this.pendingTop=undefined;
   this.lastTop=top;
  };
  const changed=()=>{this.edited=true;this.resetPosition();this.draw();};
  this.search.oninput=changed;
  this.search.onkeydown=e=>{
   if(e.key!=='Escape'||e.isComposing||this.busy)return;
   e.preventDefault();e.stopPropagation();
   if(this.search.value){this.search.value='';changed();}
   else options.back?.();
  };
  for(const button of this.filters.querySelectorAll('button')){
   if(mode==='open')button.dataset.readerAiFilter=button.dataset.sessionFilter;
   button.onclick=()=>{
    if(this.busy)return;
    this.filter=button.dataset.sessionFilter as Filter;
    changed();
   };
  }
 }
 focus(){this.search.focus({preventScroll:true});}
 dispose(){this.controller?.abort();this.options.host.replaceChildren();}
 position():DirectoryPosition|undefined{
  if(this.search.value.length>512)return;
  const top=this.pendingTop??(this.list.scrollTop||(this.list.clientHeight?0:this.lastTop));
  return {query:this.search.value,filter:this.filter,limit:Math.min(this.limit,10*batch),top};
 }
 private resetPosition(){
  this.pendingTop=undefined;this.lastTop=0;this.limit=batch;this.list.scrollTop=0;
 }
 private reset(){
  this.controller?.abort();
  this.controller=undefined;
  this.feed=undefined;
  this.chats=[];this.rooms=[];this.partial=false;this.issues={chat:'',group:''};
  this.resetPosition();
  if(this.busy)this.setBusy(false);
 }
 wait(checking:boolean){
  if(this.feed){this.search.value='';this.filter='all';}
  this.reset();
  this.filters.hidden=!checking;
  this.search.disabled=!checking;
  this.loadingChats=checking;this.loadingRooms=false;
  this.draw();
 }
 async load(feed:Feed,position?:DirectoryPosition){
  if(this.feed&&this.feed.connection!==feed.connection){this.filter='all';this.search.value='';}
  this.reset();this.feed=feed;
  // Typing during account verification takes precedence over the suspended search.
  if(position&&!this.edited){
   this.search.value=position.query;this.filter=position.filter;
   this.limit=position.limit;this.pendingTop=position.top;
  }
  const controller=this.controller=new AbortController();
  const groups=feed.connection.kind==='serve'&&!!feed.rooms;
  this.filters.hidden=!groups;
  if(!groups)this.filter='all';
  this.search.disabled=false;
  this.search.placeholder=groups?'搜索会话或群聊':'搜索会话名称或 ID';
  this.loadingChats=true;this.loadingRooms=groups;this.draw();
  const live=()=>!controller.signal.aborted&&this.options.current();
  if(groups)void this.loadRooms(feed,live,controller.signal);
  await this.loadChats(feed,live);
 }
 private retryFailed(){
  const feed=this.feed,signal=this.controller?.signal;
  if(this.busy||!feed||!signal||signal.aborted||!this.options.current())return;
  const {group,chat}=this.issues;
  if(!group&&!chat){void this.load(feed);return;}
  // A failing source never replaces the usable list or restarts the other request.
  const live=()=>!signal.aborted&&this.options.current();
  this.issues={chat:'',group:''};
  if(group){this.loadingRooms=true;void this.loadRooms(feed,live,signal);}
  if(chat){this.loadingChats=true;void this.loadChats(feed,live);}
  this.draw();
 }
 private async loadChats(feed:Feed,live:()=>boolean){
  try{
   const result=await feed.chats(live);
   if(!live())return;
   if(result.linksUnavailable)this.issues.chat='本地关联记录暂不可读，私聊仅可浏览。';
   this.chats=result.rows.map(row=>({...row,kind:'chat',unavailable:result.linksUnavailable}));
   this.partial=!!result.partial;
  }catch{
   if(live()){this.chats=[];this.issues.chat='私聊暂不可用。';}
  }finally{if(live()){this.loadingChats=false;this.draw();}}
 }
 private async loadRooms(feed:Feed,live:()=>boolean,signal:AbortSignal){
  try{
   const port=feed.rooms!(live,signal);
   const [available,linked]=await Promise.all([port.discover(),port.listLinked()]);
   if(!live())return;
   const keys=new Set(linked.map(item=>botRoomRefKey(item.ref)));
   const c=feed.connection;
   this.rooms=available.filter(({ref})=>ref.connectionId===c.id&&ref.installId===c.installId&&ref.profile===c.profile)
    .map(room=>({kind:'group',id:room.ref.roomId,title:room.name,linked:keys.has(botRoomRefKey(room.ref)),count:room.memberCount,room}));
  }catch{if(live())this.issues.group='群聊暂不可用。';}
  finally{if(live()){this.loadingRooms=false;this.draw();}}
 }
 private draw(){
  if(this.busy)return;
  const query=this.search.value.trim().toLocaleLowerCase();
  const filtered=[...this.rooms,...this.chats].filter(item=>
   (this.filter==='all'||this.filter===item.kind)&&
   (!query||[item.title,item.id,item.kind==='chat'?item.preview:''].some(s=>s?.toLocaleLowerCase().includes(query))));
  const rows=[...filtered.filter(row=>row.linked),...filtered.filter(row=>!row.linked)];
  const visible=rows.slice(0,this.limit);
  const opts=this.options;
  if(this.picked&&!visible.includes(this.picked)){
   this.picked=undefined;
   if(opts.mode==='choose')opts.choose(undefined);
  }
  for(const button of this.filters.querySelectorAll('button'))
   button.setAttribute('aria-pressed',String(this.filter===button.dataset.sessionFilter));
  const chat=this.filter!=='group',group=this.filter!=='chat';
  const errors=[chat&&this.issues.chat,group&&this.issues.group].filter(Boolean);
  const waitingChat=chat&&this.loadingChats,waitingGroup=group&&this.loadingRooms;
  const waiting=waitingChat||waitingGroup;
  const empty=query?'没有匹配的会话。':this.filter==='group'?'此连接还没有可用群聊。':this.filter==='chat'?'此连接还没有私聊。':'此连接还没有可用会话。';
  const doc=this.list.ownerDocument,fragment=doc.createDocumentFragment();
  const loading=waitingChat&&waitingGroup?'正在读取会话…':waitingGroup?'正在读取群聊…':'正在读取私聊…';
  this.status.textContent=[...errors,this.partial?'部分 Studio 会话尚未确认归属。':'',
   !this.feed?'':waiting&&rows.length?loading:!waiting&&!rows.length&&!errors.length&&!this.partial?empty:''].filter(Boolean).join(' ');
  this.retry.hidden=!errors.length;
  this.list.setAttribute('aria-busy',String(waiting||!this.feed&&this.loadingChats));
  if(!rows.length&&(waiting||!this.feed&&this.loadingChats)){
   const notice=doc.createElement('small');notice.setAttribute('role','status');
   if(opts.mode==='choose')notice.dataset.studioLoading='';
   notice.textContent=this.feed?loading:'正在连接 Hermes…';fragment.append(notice);
  }
  const previous=this.list.scrollTop;
  const names=new Set<string>(),duplicates=new Set<string>();
  for(const item of rows){
   const name=item.kind+item.title;
   if(names.has(name))duplicates.add(name);names.add(name);
  }
  let section:boolean|undefined;
  for(const item of visible){
   if(item.linked!==section){
    section=item.linked;
    const heading=doc.createElement('h4');
    heading.textContent=section?opts.linkedHeading:'来自 Hermes';fragment.append(heading);
   }
   fragment.append(this.row(item,duplicates.has(item.kind+item.title)||item.title==='未命名会话'));
  }
  if(rows.length>this.limit){
   const more=doc.createElement('button');more.type='button';more.className='reader-button';more.textContent='显示更多';
   more.onclick=()=>{this.limit+=batch;this.draw();};fragment.append(more);
  }
  this.list.replaceChildren(fragment);
  // Rooms and chats finish independently. A short first batch may clamp the offset.
  this.list.scrollTop=rows.length?(this.pendingTop??previous):0;
  if(this.pendingTop!==undefined){
   this.lastTop=this.list.scrollTop;
   if(!waiting)this.pendingTop=undefined;
  }
 }
 private setBusy(value:boolean){
  this.busy=value;
  if(this.options.mode==='open')this.options.busy(value);
  this.search.disabled=value;
  for(const b of this.options.host.querySelectorAll('button'))b.disabled=value;
 }
 private async open(item:DirectoryItem){
  const options=this.options,signal=this.controller?.signal;
  const live=()=>!!signal&&!signal.aborted&&options.current();
  if(options.mode!=='open'||this.busy||!live())return;
  this.setBusy(true);this.retry.hidden=true;
  this.status.textContent=item.kind==='group'?'正在打开群聊…':'正在打开私聊…';
  try{await options.open(item,live);}
  catch(error){
   if(live()){
    this.setBusy(false);this.draw();
    this.status.textContent=error instanceof TypeError?'无法连接 Hermes，请检查连接后重试。':
     error instanceof Error?error.message:'未能读取会话，请重试。';
    this.retry.hidden=false;
   }
  }finally{if(live()&&this.busy)this.setBusy(false);}
 }
 private row(item:DirectoryItem,showId:boolean){
  const doc=this.list.ownerDocument,group=item.kind==='group',opts=this.options;
  const row=doc.createElement('div');
  const control=doc.createElement(opts.mode==='open'?'button':'label');
  control.dataset.kind=item.kind;
  const icon=doc.createElement('span');icon.className='reader-ai-symbol';icon.innerHTML=directoryIcon(group);
  const info=doc.createElement('span'),title=doc.createElement('strong'),detail=doc.createElement('small');
  info.className='sac-session-caption';
  title.textContent=item.title;title.title=item.title;
  const meta=[group?'群聊':'私聊'];
  if(item.count!==undefined)meta.push(item.count+(group?' 位成员':' 条消息'));
  if(item.kind==='chat'&&item.archived)meta.push('已归档');
  if(showId){
   meta.push(item.id.length>18?item.id.slice(0,6)+'…'+item.id.slice(-8):item.id);
   detail.title=item.id;
  }
  detail.textContent=meta.join(' · ');info.append(title,detail);
  control.append(icon,info);
  const unavailable=item.kind==='chat'&&!!item.unavailable;
  if(opts.mode==='choose'){
   const radio=doc.createElement('input');radio.type='radio';radio.name=opts.name;radio.value=item.id;
   radio.checked=this.picked===item;radio.disabled=unavailable;
   radio.onchange=()=>{
    if(unavailable||!this.list.contains(radio)||!opts.current())return;
    this.picked=item;radio.checked=true;opts.choose(item);
   };
   control.append(radio);
  }else{
   row.setAttribute('role','listitem');control.setAttribute('type','button');
   if(group)control.dataset.readerAiEnterRoom='';else control.dataset.readerAiBind='';
   const action=doc.createElement('span');action.className='reader-ai-open';
   action.textContent=unavailable?'仅浏览':!item.linked?'关联并打开':group?openGroupLabel:item.archived?'查看记录':'打开';
   control.append(action);
   if(unavailable)control.setAttribute('disabled','');
   else control.onclick=()=>{if(this.list.contains(control))void this.open(item);};
  }
  row.append(control);return row;
 }
}
