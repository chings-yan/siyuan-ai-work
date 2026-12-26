import {askDecision} from '../decision.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import {journalId} from '../work/local-journal.ts';
import {roomScopeKey} from '../work/room-store.ts';
import type {StoragePort} from '../work/store.ts';
import {botRoomRefKey,type BotRoomChoice} from '../work/hermes-bot-rooms.ts';
import {mountHermesBotRooms,type HermesBotRoomPort} from '../work/hermes-bot-room-panel.ts';
import {caption,dueToday,readingMatcher,revisions,noteText,personalPrompt,ReadingMemory,recordId,sample,
  type ReadingPlace,type ReadingSeed,type ReadingItem,type Discussion} from './reading-memory.ts';

export type DeskEntry=ReadingSeed & {jump?:()=>void};
interface Options {
  host:HTMLElement; storage:StoragePort; work:string; pluginName?:string;
  current:()=>boolean; place:()=>ReadingPlace; allowed:()=>Set<string>;
  local:()=>Iterable<DeskEntry>;
  refreshBooks?:()=>Promise<void>;
  searchMore?:(query:string,live:()=>boolean)=>Promise<DeskEntry[]>;
  selection:()=>DeskEntry|undefined;
  observeStatus?:(redraw:(value:string)=>void)=>()=>void;
  rooms?:(active:()=>boolean,signal:AbortSignal)=>HermesBotRoomPort;
  jump:(item:ReadingSeed)=>void;
  write?:(item:ReadingItem)=>Promise<void>;
  cards?:()=>void;
  error:(error:unknown)=>void;
}
const roomId=(room:BotRoomChoice)=>journalId([botRoomRefKey(room.ref)]);
export const bookRoomScope=(work:string,book:string)=>({scope:roomScopeKey({workId:work}),book});
export function roomSeed(p:ReadingPlace,room:BotRoomChoice,turn:string,by:string,text:string):DeskEntry {
  return {...p,room:roomId(room),turn,kind:'群聊',by:caption(room.name+' · '+by,300),
    topic:caption(text,52),thought:'',quote:sample(text,3200),question:''};
}
function shortDate(n:number){
  return new Date(n).toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
}
export function compareQuestion(a:ReadingItem,b:ReadingItem){
  return a.book===b.book?'两次判断之间，哪条依据让你改变了想法？':'两本书各自的结论依赖什么条件？换个场景，哪种判断更可靠？';
}

/** Mounted once per source, the sheet holds only DOM references while closed.
 * Text and the work index are fetched on demand and released with the sheet. */
export class ReadingDesk {
  readonly memory:ReadingMemory;
  private panel?:HTMLElement;
  private leave?:()=>void;
  private version=0;
  private disposed=false;
  private readonly trigger:HTMLButtonElement;
  constructor(private readonly o:Options){
    this.memory=new ReadingMemory(o.storage,o.work);
    const doc=o.host.ownerDocument;
    const b=this.trigger=doc.createElement('button');
    b.type='button';b.className='reader-button reading-recall';b.dataset.readingDesk='';
    b.textContent='回顾';b.setAttribute('aria-haspopup','dialog');
    b.title='搜索、继续讨论与到期复习';
    b.onpointerdown=e=>e.preventDefault();
    b.onclick=()=>this.open();
    o.host.querySelector('.reader-source-tools')!.append(b);
  }
  dispose(){this.disposed=true;this.close();this.trigger.remove();}
  private close(){
    this.version++;this.leave?.();this.leave=undefined;
    this.panel?.remove();this.panel=undefined;
  }
  private live=()=>!this.disposed&&this.o.current();
  visit(place:ReadingPlace,room:BotRoomChoice,turn:string){
    if(this.live())void this.memory.visit({...place,room:roomId(room),name:caption(room.name,300),turn}).catch(this.o.error);
  }
  async coach(host:HTMLElement,seed:ReadingSeed){
    if(host.querySelector('[data-personal-prompt]'))return;
    try{
      const entries=await this.memory.list();
      if(!this.live()||!host.isConnected||!entries.some(r=>r.personal))return;
      if(entries.some(r=>r.personal&&r.book!==seed.book))await this.o.refreshBooks?.();
      const allowed=this.o.allowed();
      const result=personalPrompt(entries.filter(r=>allowed.has(r.book)),seed,seed.question);
      if(!result||!this.live()||!host.isConnected||host.querySelector('[data-personal-prompt]')||host.matches('details:not([open])'))return;
      const prompt=host.ownerDocument.createElement('p');
      prompt.dataset.personalPrompt=result.item.id;prompt.textContent=result.prompt;
      host.append(prompt);
    }catch(e){if(this.live())this.o.error(e);}
  }
  open(initial?:DeskEntry,insert?:(text:string)=>void){
    if(!this.live())return;
    this.close();
    const o=this.o,d=o.host.ownerDocument,place=o.place();
    const selected=initial??o.selection();
    const version=this.version;
    const live=()=>version===this.version&&this.live();
    const origin=d.activeElement as HTMLElement|null;
    const el=<K extends keyof HTMLElementTagNameMap>(tag:K,text='',cls='')=>{
      const e=d.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e;
    };
    const panel=this.panel=el('div','','reading-veil');
    const shell=el('section','','reading-sheet');
    shell.setAttribute('role','dialog');shell.setAttribute('aria-modal','true');shell.setAttribute('aria-label','阅读回顾');
    const head=el('header'),body=el('div','','reading-results'),notice=el('p','','reading-notice');
    notice.setAttribute('role','status');
    let busy=false,attempt=0,rows:ReadingItem[]=[],recent:Discussion[]=[];
    let delay:ReturnType<typeof setTimeout>|undefined;
    let roomController:AbortController|undefined,stopStatus:(()=>void)|undefined;
    let edits=0;
    const abandon=(next:()=>void)=>{
      if(busy||!live())return;
      if(!edits){next();return;}
      const ticket=attempt,revision=edits;
      busy=true;
      void askDecision(shell,{title:'放弃修改？',message:'放弃这次还没保存的修改？',accept:'放弃修改',cancel:'继续编辑',danger:true})
        .then(ok=>{if(ok&&live()&&panel.isConnected&&ticket===attempt&&revision===edits)next();})
        .catch(fail).finally(()=>{busy=false;});
    };
    const finish=()=>abandon(()=>{this.close();if(origin?.isConnected)origin.focus({preventScroll:true});});
    this.leave=()=>{clearTimeout(delay);stopStatus?.();roomController?.abort();};
    const fail=(e:unknown)=>{if(live())notice.textContent=e instanceof Error?e.message:'读取失败，请重新打开。';};
    const btn=(text:string,action:()=>void|Promise<void>,cls='')=>{
      const b=el('button',text,cls);b.type='button';
      b.onclick=()=>{
        if(!live()||busy||!panel.contains(b))return;
        try{
          const doc=b.ownerDocument,wasFocused=doc.activeElement===b;
          const result=action();
          if(result){
            busy=true;b.disabled=true;
            void result.catch(fail).finally(()=>{
              busy=false;b.disabled=false;
              // A modal cannot return focus to a button disabled during its async action.
              if(wasFocused&&live()&&panel.contains(b)&&b.isConnected&&doc.activeElement===doc.body)
                b.focus({preventScroll:true});
            });
          }
        }catch(e){fail(e);}
      };return b;
    };
    const close=btn('×',finish,'reading-close');close.setAttribute('aria-label','关闭回顾');
    const search=el('input');search.type='search';search.placeholder='搜索想法、导读、笔记与导图';search.setAttribute('aria-label',search.placeholder);
    const nav=el('nav');nav.setAttribute('aria-label','阅读回顾');
    head.append(search,close);shell.append(head,nav,notice,body);panel.append(shell);o.host.append(panel);
    panel.onpointerdown=e=>{if(e.target===panel&&!editing)finish();};
    panel.onkeydown=e=>{if(!e.isComposing)trapDialogKey(e,panel,busy,finish);};
    const tip=(s:string)=>el('p',s,'reading-muted');
    const actionBar=(...children:HTMLElement[])=>{const bar=el('div','','reading-actions');bar.append(...children);return bar;};
    const title=(s:string)=>el('h3',s);
    const choose=(label:string,meta:string,action:()=>void|Promise<void>,cls='')=>{
      const b=btn('',action,'reading-row '+cls);b.append(el('strong',label),el('small',meta));return b;
    };
    const info=(r:ReadingSeed)=>[r.kind,r.title,r.section,r.by].filter(Boolean).join('  ·  ');
    let editing=false;
    const reset=(tab='')=>{
      attempt++;clearTimeout(delay);stopStatus?.();stopStatus=undefined;edits=0;editing=tab==='编辑';
      search.disabled=editing;
      nav.hidden=editing;
      nav.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===tab)));
      notice.textContent='';body.replaceChildren();body.scrollTop=0;
    };
    const clearCue=(id:string)=>{
      o.host.querySelectorAll('[data-personal-prompt="'+id+'"]').forEach(node=>node.remove());
    };
    const load=async()=>{
      const items=await this.memory.list();
      if(!live())return;
      if(items.some(r=>r.book!==place.book))await o.refreshBooks?.();
      const allowed=o.allowed();
      rows=items.filter(r=>allowed.has(r.book));
      if(live())tabs();
    };
    const update=async(item:ReadingItem,action:Parameters<ReadingMemory['change']>[1])=>{
      const allowed=o.allowed();
      rows=(await this.memory.change(item,action)).filter(r=>allowed.has(r.book));
      if(live()){
        if(action==='remove'||action==='personal')clearCue(item.id);
        tabs();
      }
    };
    const editor=(item:DeskEntry,previous?:ReadingItem)=>{
      reset('编辑');
      const topic=el('input'),thought=el('textarea'),question=el('input');
      const quote=el('textarea');
      const field=(label:string,x:HTMLInputElement|HTMLTextAreaElement,val:string,limit:number)=>{
        const holder=el('label',label,'reading-field');x.value=val;x.maxLength=limit;x.setAttribute('aria-label',label);
        holder.append(x);body.append(holder);
      };
      body.append(actionBar(btn('‹ 返回',()=>abandon(home)),tip(info(item))));
      field('主题',topic,item.topic,160);
      topic.placeholder='例如 决策成本';
      field('回忆问题',question,item.question,640);
      question.placeholder='用什么问题检查自己的理解？';
      if(item.quote){
        field(item.quote.endsWith('…')?'摘录 · 已节选，可调整':'摘录',quote,item.quote,3200);quote.rows=3;
      }
      field('我的判断',thought,'',2000);thought.rows=4;
      thought.placeholder='我原来以为……读到这里，我会……';
      const check=(text:string)=>{
        const label=el('label','','reading-check'),box=el('input');box.type='checkbox';
        label.append(box,d.createTextNode(text));body.append(label);return box;
      };
      const personal=check('用我的判断带读 · 仅在本工作区本地匹配');
      const review=check('加入间隔复习');
      for(const field of [topic,question,quote,thought,personal,review])field.oninput=()=>{edits++;};
      const save=btn('保存',async()=>{
        const own=thought.value.trim();
        if(!topic.value.trim())throw Error('请填写主题。');
        if(personal.checked&&!own)throw Error('请先写下自己的判断。');
        if(!quote.value.trim()&&!own)throw Error('请先写下你的想法。');
        const {jump,...base}=item;
        const seed:ReadingSeed={...base,topic:topic.value.trim(),question:question.value.trim(),quote:quote.value.trim(),thought:own,
          ...(previous?{previous:previous.id}:{})};
        const allowed=o.allowed();
        if(!allowed.has(seed.book))throw Error('这本书已不在当前工作区。');
        rows=(await this.memory.save(seed,personal.checked,review.checked)).filter(r=>allowed.has(r.book));
        if(!live())return;
        const match=rows.find(r=>r.id===recordId(seed));if(!match)throw Error('资料已切换，请重新打开。');
        if(previous)clearCue(previous.id);
        tabs();detail(match);
        notice.textContent='已保存到工作区回顾';
      },'reading-primary');
      body.append(actionBar(save));(topic.value?thought:topic).focus();
    };
    const inRoom=(room:BotRoomChoice,port:HermesBotRoomPort,signal:AbortSignal,draft?:string,start?:string,origin:ReadingPlace=place)=>{
      reset();head.hidden=true;nav.hidden=true;body.classList.add('reading-room');
      const current=()=>live()&&!signal.aborted;
      mountHermesBotRooms(body,{port,current,signal,pluginName:o.pluginName,
        memory:{...bookRoomScope(o.work,place.book),storage:o.storage},
        dock:{reader:true,returnLabel:'返回回顾',title:origin.title,document:false,initialRoom:room,drafts:new Map(),settings:()=>{}},
        reading:{draft,start,visit:(r,turn)=>{
          if(!current())return;
          const next={...origin,room:roomId(r),name:caption(r.name,300),turn};
          recent=[next,...recent.filter(v=>v.chapter!==next.chapter||v.room!==next.room)];
          this.visit(origin,r,turn);
        },
          capture:(r,e,t)=>this.open(roomSeed(origin,r,t,e.author,e.text))},
        onClose:()=>{if(current()){head.hidden=false;body.classList.remove('reading-room');roomController?.abort();home();}}});
    };
    const loadDiscussion=async(item?:ReadingSeed,where?:Pick<Discussion,'room'|'turn'>&ReadingPlace)=>{
      if(!o.rooms)return;
      reset();body.append(tip('正在读取本工作区的群聊…'));
      roomController?.abort();roomController=new AbortController();
      const signal=roomController.signal;
      const port=o.rooms(()=>live()&&!signal.aborted,signal);
      const ticket=attempt;
      let rooms:BotRoomChoice[];
      try{rooms=await port.listLinked();}
      catch(error){if(live()&&!signal.aborted&&ticket===attempt){home();throw error;}return;}
      if(!live()||signal.aborted||ticket!==attempt)return;
      if(where){
        const room=rooms.find(r=>roomId(r)===where.room);
        if(!room){home();throw Error('原群聊已解除关联或身份已变化。');}
        const {book,title:bookTitle,chapter,section}=where;
        inRoom(room,port,signal,undefined,where.turn,{book,title:bookTitle,chapter,section});return;
      }
      reset();
      if(!rooms.length){body.append(tip('先在「阅读问答 → Hermes → 群聊」关联一个读书群。'));return;}
      body.append(title('带到读书群'),tip('先选择群聊。只填入下方草稿，确认发送后群成员才会看到。'));
      const msg=el('textarea');msg.rows=6;msg.setAttribute('aria-label','带到群聊的草稿');
      const intro=item?'《'+item.title+'》 '+item.section+'\n'+(item.question||item.topic)+'\n'+
        (item.quote?'「'+item.quote+'」\n':'')+(item.thought?'我的判断　'+item.thought+'\n':''):'';
      msg.value=intro+'请对照原文，指出最关键的依据和一个可能推翻结论的条件。';
      msg.maxLength=65536;
      body.append(msg);
      const original=item&&item.book===place.book
        ?{book:item.book,title:item.title,chapter:item.chapter,section:item.section}:place;
      for(const room of rooms)body.append(choose(room.name,room.ref.profile+' · 打开草稿',()=>inRoom(room,port,signal,msg.value,undefined,original)));
    };
    const discuss=(...args:Parameters<typeof loadDiscussion>)=>{void loadDiscussion(...args).catch(fail);};
    const show=(item:ReadingSeed)=>{
      body.append(tip(info(item)),title(item.topic));
      if(item.question&&item.topic!==item.question)body.append(el('p',item.question));
      if(item.quote)body.append(el('blockquote',item.quote));
      if(item.thought)body.append(el('p',item.thought));
    };
    const detail=(item:ReadingItem)=>{
      reset();body.append(btn('‹ 回顾',home));show(item);
      body.append(tip(shortDate(item.created)+(item.due?item.due<=Date.now()?' · 待复习':' · 下次复习 '+shortDate(item.due):'')+
        (item.personal?' · 已用于本地带读':'')));
      const actions=actionBar(btn('更新判断',()=>editor({book:item.book,chapter:item.chapter,title:item.title,section:item.section,
        kind:'我的想法',topic:item.topic,quote:'',question:item.question,thought:''},item),'reading-primary'));
      const secondary=actionBar(btn(item.due?'移出复习':'加入复习',async()=>{await update(item,'review');if(live())detail(rows.find(r=>r.id===item.id)!);}));
      if(item.thought)secondary.append(btn(item.personal?'停用带读':'用于带读',async()=>{await update(item,'personal');if(live())detail(rows.find(r=>r.id===item.id)!);}));
      if(item.book===place.book){
        if(!item.room&&(item.chapter||item.anchor))actions.append(btn('定位出处',()=>{finish();o.jump(item);}));
        if(o.write)actions.append(btn('写入笔记…',()=>{finish();void o.write!(item).catch(o.error);}));
        if(item.room&&o.rooms)actions.append(btn('原讨论',()=>discuss(undefined,{...item,room:item.room!,turn:item.turn??''})));
      }else actions.append(btn('打开这本书',()=>{finish();o.jump(item);}));
      if(insert)actions.append(btn('插入导图草稿',()=>{insert(noteText(item));finish();}));
      if(o.rooms&&item.book===place.book)secondary.append(btn('群聊讨论…',()=>discuss(item)));
      secondary.append(btn('对照…',()=>compare(item)));
      const remove=btn('移除',async()=>{
        const ticket=attempt;
        if(!await askDecision(secondary,{title:'从阅读回顾移除？',message:'仅从回顾移除这条记录及其复习计划。原笔记、导图和会话会保留。',accept:'移除',danger:true}))return;
        if(!live()||ticket!==attempt||!panel.contains(secondary)||!o.allowed().has(item.book))return;
        await update(item,'remove');if(live())home();
      });
      secondary.append(remove);secondary.hidden=true;
      const more=btn('更多',()=>{
        secondary.hidden=!secondary.hidden;
        more.setAttribute('aria-expanded',String(!secondary.hidden));
        more.textContent=secondary.hidden?'更多':'收起';
      });
      more.setAttribute('aria-expanded','false');actions.append(more);body.append(actions,secondary);
      if(item.compared){
        const pair=rows.find(r=>r.id===item.compared);
        body.append(title('对照来源'),pair?savedRow(pair):tip('另一条记录已移除或不在本工作区。'));
      }
      const changes=revisions(rows,item.id);
      if(changes.length){body.append(title('判断的变化'));for(const r of changes.slice(0,20))body.append(savedRow(r));}
    };
    const savedRow=(r:ReadingItem)=>choose(r.thought||r.topic,info(r)+'  ·  '+shortDate(r.created),()=>detail(r));
    const fromLocal=(r:DeskEntry)=>{
      reset();body.append(btn('‹ 返回',home));show(r);
      const actions=actionBar(btn('记想法',()=>editor(r),'reading-primary'));
      if(o.rooms)actions.append(btn('群聊讨论…',()=>discuss(r)));
      if(r.jump||r.anchor||r.chapter)actions.append(btn('定位',()=>{finish();r.jump?r.jump():o.jump(r);}));
      if(insert)actions.append(btn('插入导图草稿',()=>{insert(noteText({...r} as ReadingItem));finish();}));
      body.append(actions);
      const cue=personalPrompt(rows,r,r.question||r.topic);if(cue)body.append(tip(cue.prompt));
    };
    const compare=(first?:ReadingItem)=>{
      reset('对照');body.append(title(first?'与哪条判断对照？':'选择第一条判断'));
      if(!rows.length){body.append(tip('先在两本书中记下判断，再来对照。'));return;}
      const others=rows.filter(r=>r!==first).sort((a,b)=>Number(a.book===first?.book)-Number(b.book===first?.book));
      if(!others.length&&first)body.append(tip('再保存一条想法，就能并排对照。'));
      paged(others,r=>choose(r.thought||r.topic,info(r),()=>{
        if(!first){compare(r);return;}
        reset('对照');
        const columns=el('div','','reading-split');
        for(const entry of [first,r]){
          const column=el('article'),source=tip(info(entry));source.title=info(entry);
          column.append(source,title(entry.topic));
          if(entry.quote)column.append(el('blockquote',entry.quote));
          if(entry.thought)column.append(el('p',entry.thought));
          column.append(btn('查看记录',()=>detail(entry)));columns.append(column);
        }
        const q=compareQuestion(first,r);
        body.append(columns,el('p',q),btn('写下新判断',()=>editor({book:first.book,chapter:first.chapter,title:first.title,section:first.section,compared:r.id,
          kind:'我的想法',topic:first.topic,quote:'',
          thought:'',question:q},first),'reading-primary'));
      }));
    };
    const review=(queue=dueToday(rows),index=0)=>{
      reset('复习');
      const r=queue[index];
      if(!r){
        body.append(title(index?'这一组复习完成':'暂时没有到期的题卡'),tip('从导读里抽卡，或在保存想法时勾选「加入间隔复习」。'));
        const next=rows.filter(i=>i.due).sort((a,b)=>a.due-b.due)[0];
        if(next)body.append(tip('下次复习　'+shortDate(next.due)));
        if(dueToday(rows).length)body.append(btn('继续下一组',()=>review()));
        if(o.cards)body.append(btn('查看本书已有题卡',()=>{finish();o.cards!();}));
        return;
      }
      body.append(tip([index+1,queue.length].join(' / ')+'　'+r.title+' · '+r.section),title(r.question||'关于「'+r.topic+'」，你记得什么？'));
      const reveal=btn('翻看答案',()=>{
        reveal.remove();if(r.quote)body.append(el('blockquote',r.quote));if(r.thought)body.append(el('p',r.thought));
        const grade=async(known:boolean)=>{await update(r,known?'known':'again');if(live())review(queue,index+1);};
        body.append(tip('换个场景，这个判断还成立吗？'),actionBar(btn('再想想 · 10 分钟',()=>grade(false)),
          btn('记住了',()=>grade(true),'reading-primary'),btn('查看出处',()=>detail(r))));
      },'reading-primary');
      body.append(reveal);
    };
    function paged<T>(items:T[],render:(item:T)=>HTMLElement){
      let index=0;
      const more=btn('显示更多',()=>append());
      function append(){
        more.remove();
        const end=Math.min(items.length,index+24);
        while(index<end)body.append(render(items[index++]));
        if(index<items.length)body.append(more);
      }
      append();
    }
    const browse=()=>{
      reset('想法');
      if(!rows.length)body.append(tip('从原文、导读或读书群里选一句，写下你自己的判断。'));
      paged(rows,savedRow);
    };
    const home=()=>{
      reset('继续');search.value='';
      const same=rows.filter(r=>r.book===place.book);
      const here=same.find(r=>r.chapter===place.chapter&&r.thought);
      const latest=recent.find(r=>r.chapter===place.chapter)??recent[0];
      body.append(tip(place.title),title(place.section||'从这里继续'));
      const status=tip('');
      const redraw=(value:string)=>{
        if(status.textContent!==value)status.textContent=value;
        status.hidden=!value;
      };
      status.hidden=true;body.append(status);stopStatus=o.observeStatus?.(redraw);
      if(selected)body.append(choose(selected.topic,selected.kind+' · 记下想法或带到群聊',()=>fromLocal(selected),'reading-highlight'));
      const seed:ReadingSeed={...place,kind:'我的想法',topic:'',quote:'',question:'',thought:''};
      const actions=actionBar(btn('记下想法',()=>editor(seed),'reading-primary'));
      if(o.rooms)actions.append(btn('读书群…',()=>discuss(selected)));
      body.append(actions);
      if(latest&&o.rooms)body.append(choose('继续讨论 · '+latest.name,latest.section||latest.title,()=>discuss(undefined,latest)));
      if(here)body.append(savedRow(here));
      const now=dueToday(rows);
      if(now.length)body.append(choose('复习 '+now.length+' 张到期题卡','先回想，再翻看答案',()=>review()));
      const others=same.filter(r=>r!==here).slice(0,3);
      if(others.length){body.append(tip('最近留下的记录'));others.forEach(r=>body.append(savedRow(r)));}
      if(!same.length&&!selected)body.append(tip('选中一段原文后再打开回顾，或从章节导读中记下自己的判断。'));
    };
    const find=async()=>{
      const query=search.value.trim();
      if(!query){home();return;}
      reset();
      const ticket=attempt;
      const current=()=>live()&&attempt===ticket;
      const matches=readingMatcher(query),hits=rows.filter(matches);
      const local:DeskEntry[]=[];
      for(const item of o.local())if(matches(item))local.push(item);
      const render=(extra:DeskEntry[])=>{
        body.replaceChildren();const count=hits.length+local.length+extra.length;
        body.append(tip(count?'找到 '+count+' 条记录':'未找到匹配内容。试试主题、章节或原话。'));
        paged<(ReadingItem|DeskEntry)>([...hits,...local,...extra],r=>'id' in r?savedRow(r):choose(r.topic,info(r),()=>fromLocal(r)));
      };
      render([]);
      if(o.searchMore){
        const more=btn('查找已保存的导图与已载入的问答',()=>{
          more.textContent='查找中…';more.disabled=true;
          void o.searchMore!(query,current).then(data=>{if(current())render(data);}).catch(e=>{
            if(current()){fail(e);more.disabled=false;more.textContent='重新查找';}
          });
        });body.append(more);
      }
    };
    const tabs=()=>{
      nav.replaceChildren();
      const due=dueToday(rows).length;
      for(const [name,go] of [['继续',home],['想法',browse],['对照',()=>compare()],['复习',()=>review()]] as const){
        const b=btn(name+(name==='复习'&&due?' · '+due:''),()=>{search.value='';go();});b.dataset.view=name;nav.append(b);
      }
    };
    search.oninput=e=>{
      if(search.disabled||busy)return;
      clearTimeout(delay);attempt++;
      if(!(e as InputEvent).isComposing)delay=setTimeout(()=>void find().catch(fail),130);
    };
    body.append(tip('正在打开回顾…'));search.focus();
    const opening=attempt;
    void Promise.all([load(),this.memory.discussions(place.book)]).then(([,visits])=>{
      if(!live())return;recent=visits;
      if(opening!==attempt){if(search.value)void find().catch(fail);return;}
      if(initial)fromLocal(initial);else home();
    }).catch(fail);
  }
}
