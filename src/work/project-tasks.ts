import {isValidDocumentRootId as validId} from '../core.ts';
import {parseTodoInput} from '../todos/date.ts';
import {UnconfirmedAppend} from '../todos/inbox-id.ts';
import {treePageSize} from '../todos/project-tree.ts';
import type {TodoService,TodoMeta} from '../todos/service.ts';
import {rowTime} from '../todos/timing.ts';
import type {NativeTodo} from '../todos/types.ts';
import {safe} from './calendar-plan-view.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {taskCards,taskTree,taskParent,type TaskPage,type TaskRow} from './project-tasks-data.ts';

export type ProjectTaskService=Pick<TodoService,'kernel'|'read'|'toggle'|'reorder'|'reparent'|'add'>;
type Edit=(workId:string,id:string,day:string)=>void;
type Entry={key:string;row:TaskRow};
type Undo={key:string;task:NativeTodo;expected:TodoMeta};
type Drop={dest?:Entry;target:HTMLElement;kind:'child'|'root'|'before'|'after'};
const btn=(act:string,body:string,attr='')=>'<button type="button" data-pt="'+act+'" '+attr+'>'+body+'</button>';
const name=(task:NativeTodo)=>task.title||'未命名任务';
const shortDate=(value:string,today:string)=>value.slice(0,4)===today.slice(0,4)?value.slice(5).replace('T',' '):value.replace('T',' ');
const errorText=(err:unknown)=>err instanceof Error?err.message:'操作未完成，请刷新后重试。';

// One controller per WorkPage, shared by all project cards or one tree.
// Rows, drag state and listeners are dropped when a page leaves the screen.
export class ProjectTasks{
  private events:AbortController;
  private timer?:ReturnType<typeof setTimeout>;
  private hosts=new Map<string,HTMLElement>();
  private pages=new Map<string,TaskPage>();
  private closed=new Set<string>();
  private offset=0;
  private done?:boolean;
  private loading?:Set<string>;
  private addedWhileLoading=false;
  private busy=false;
  private undo?:Undo;
  private moving?:Entry;
  private drop?:Drop;
  private dialog?:HTMLDialogElement;
  private onConfirm?:()=>void;
  private back?:HTMLElement;
  private info?:{key:string;message:string};
  private composeKey?:string;
  private notebookTicket=0;
  private live=()=>!this.events.signal.aborted&&this.current();

  constructor(private root:HTMLElement,private service:ProjectTaskService,private project:string|undefined,
    private today:string,private current:()=>boolean,private edit:Edit,private drafts=new Map<string,string>(),
    private changed?:()=>void){
    const win=root.ownerDocument.defaultView;
    this.events=new (win?.AbortController??AbortController)();
    const {signal}=this.events;
    if(project){
      const host=root.querySelector<HTMLElement>('[data-project-todos]');
      if(host&&validId(project))this.hosts.set(project,host);
    }else{
      for(const el of root.querySelectorAll<HTMLElement>('div[data-project-summary]:not([hidden])')){
        const id=el.dataset.workId;
        if(id&&validId(id)&&el.closest<HTMLElement>('[data-work-card]')?.dataset.workCard===id)this.hosts.set(id,el);
      }
    }
    if(!this.hosts.size)return;
    for(const [key,host] of this.hosts){
      host.dataset.ptProject=key;
      if(!this.composeKey&&drafts.has(key))this.composeKey=key;
    }
    root.addEventListener('click',this.click,{signal});
    root.addEventListener('keydown',this.key,{signal});
    root.addEventListener('submit',this.submit,{signal});
    root.addEventListener('input',this.input,{signal});
    for(const ev of ['dragstart','dragover','dragend','drop'] as const)
      root.addEventListener(ev,this.drag,{signal});
    if(project)void this.load();
    else this.timer=setTimeout(()=>{this.timer=undefined;void this.load();},60);
  }
  // Share the page controller. Expanding a second project never repaints the
  // first one (its focused input, selection and undo button stay intact).
  setExpanded(key:string,host:HTMLElement,expanded:boolean){
    if(this.project||this.busy||!this.live()||!validId(key)||host.dataset.workId!==key||
      host.closest<HTMLElement>('[data-work-card]')?.dataset.workCard!==key||!this.root.contains(host))return false;
    if(expanded){
      this.hosts.set(key,host);
      host.dataset.ptProject=key;
      if(!this.composeKey&&this.drafts.has(key))this.composeKey=key;
      if(this.loading)this.addedWhileLoading=true;
      else if(!this.timer)void this.load(key);
    }else{
      if(this.composeKey===key)this.composeKey=undefined;
      this.loading?.delete(key);this.hosts.delete(key);this.pages.delete(key);
      host.replaceChildren();delete host.dataset.ptProject;
    }
    return true;
  }
  dispose(){
    if(this.events.signal.aborted)return;
    this.events.abort();
    if(this.timer)clearTimeout(this.timer);
    this.clearMove();
    this.close();
    for(const [key,host] of this.hosts)if(host.dataset.ptProject===key){
      host.replaceChildren();delete host.dataset.ptProject;
    }
    this.hosts.clear();this.pages.clear();this.closed.clear();
    this.undo=undefined;
  }
  private owns(key:string){
    const host=this.hosts.get(key);
    return !!host&&this.live()&&this.root.contains(host);
  }
  private async load(key?:string,reveal?:string){
    if(!this.live()||this.loading)return;
    const keys=new Set(key?[key]:[...this.hosts.keys()].filter(id=>!this.pages.has(id)));
    if(!keys.size)return;
    this.loading=keys;
    try{
      if(this.project){
        const page=await taskTree(this.service,this.project,this.live,this.closed,this.done,this.offset,reveal);
        if(!this.live())return;
        this.done??=page.rows[0]?.task.done??false;
        this.offset=page.offset;this.pages.set(this.project,page);
      }else{
        const current=()=>this.live()&&keys.size>0;
        const res=await taskCards(this.service,keys,current,reveal);
        if(!current())return;
        for(const [k,p] of res)if(keys.has(k))this.pages.set(k,p);
      }
      for(const [id,host] of this.hosts){
        if(!keys.has(id)||!this.owns(id))continue;
        const page=this.pages.get(id);
        if(!page)continue;
        host.innerHTML=this.render(id,page);
        this.status(id);
        if(this.composeKey===id)void this.form(id,host);
        if(reveal)host.querySelector<HTMLElement>('[data-project-task="'+reveal+'"] [data-pt=edit]')?.focus();
      }
    }catch{
      if(!this.live())return;
      for(const [id,host] of this.hosts)if(keys.has(id)){
        this.pages.delete(id);
        host.innerHTML='无法读取本项目任务。'+btn('retry','重新读取');
      }
    }finally{
      this.loading=undefined;
      if(this.addedWhileLoading){this.addedWhileLoading=false;void this.load();}
    }
  }

  private render(key:string,page:TaskPage){
    const {rows,open,done,more,offset}=page;
    const header=this.project?
      '<div class="sac-pt-top">'+btn('open','未完成 '+open,'aria-pressed="'+!this.done+'"')+
      (done||this.done?btn('done','已完成 '+done,'aria-pressed="'+this.done+'"'):'')+
      (offset||more?'<span>'+btn('prev','上一页',offset?'':'disabled')+btn('next','下一页',more?'':'disabled')+'</span>':'')+'</div>':'';
    const footer=!this.project&&more?
      '<button type="button" data-page-action="detail" data-work-id="'+key+'" class="sac-pt-more">'+
      '查看全部 '+(open+done)+' 项任务 ›</button>':'';
    const empty=!this.project&&!rows.length&&!more?'<span class="sac-pt-empty">暂无任务</span>':
      this.project&&!rows.length?'<p>'+(this.done?'暂无已完成任务。':done?'本项目的任务都已完成。':'还没有任务，点上方「添加任务」即可开始。')+'</p>':'';
    return header+'<div data-pt-wrap><div data-pt-status role="status"></div><div data-pt-form></div>'+
      '<div data-pt-root>移到项目顶层</div>'+rows.map(row=>this.line(row)).join('')+empty+'</div>'+footer;
  }
  private line({task,meta,children,level}:TaskRow){
    const title=safe(name(task)),done=task.done;
    const when=rowTime(meta,'all',this.today);
    const prefix=done?(when?.limited?'截止 ':'计划 '):when?.prefix;
    const date=when?prefix+shortDate(when.value,this.today)+when.end:'安排日期';
    const drag=done?'':btn('drag','⠿','draggable="true" aria-label="移动任务 · '+title+'" title="拖动排序，或按 Alt 和方向键调整顺序与层级"');
    const expand=this.project&&!done&&(children||level)?(children?
      btn('fold',this.closed.has(task.id)?'›':'⌄','aria-expanded="'+!this.closed.has(task.id)+'" aria-label="展开或收起子任务"'):'<i></i>'):'';
    return '<div data-project-task="'+task.id+'" style="--pt-depth:'+Math.min(level,6)+'">'+
      drag+expand+btn('toggle',done?'✓':task.marker==='/'?'–':'','role="checkbox" aria-label="'+
        (done?'重新打开':meta.repeat?'完成本次':'完成')+' · '+title+'" aria-checked="'+done+'"')+
      btn('edit',(meta.important?'★ ':'')+title,'data-open-todo="'+task.id+'" aria-haspopup="dialog" title="'+title+'"')+
      btn('date',safe(date),'title="修改日期和时间"'+(when?.late&&!done?' data-pt-late':'')+' aria-haspopup="dialog"')+
      (!done?'<span data-pt-child>设为子任务</span>':'')+'</div>';
  }
  private status(key:string){
    const el=this.hosts.get(key)?.querySelector<HTMLElement>('[data-pt-status]');
    if(!el)return;
    el.innerHTML=(this.info?.key===key?safe(this.info.message):'')+
      (this.undo?.key===key?btn('undo','撤销','title="撤销任务状态变更"'):'');
  }
  private message(key:string,message:string){
    const prev=this.info?.key;
    this.info={key,message};
    if(prev&&prev!==key)this.status(prev);
    this.status(key);
  }
  compose(key:string){
    const host=this.hosts.get(key);
    if(!host||!this.owns(key))return false;
    if(this.busy)return true;
    if(this.composeKey&&this.composeKey!==key)
      this.hosts.get(this.composeKey)?.querySelector('[data-pt-form]')?.replaceChildren();
    this.composeKey=key;
    if(this.timer){clearTimeout(this.timer);this.timer=undefined;void this.load();}
    else if(this.pages.has(key))void this.form(key,host);
    else if(!this.loading)void this.load(key);
    return true;
  }
  private async form(key:string,host:HTMLElement){
    const overlay=host.querySelector<HTMLElement>('[data-pt-form]');
    if(!overlay)return;
    const existing=overlay.querySelector<HTMLInputElement>('[name=title]');
    if(existing){existing.focus();return;}
    const version=++this.notebookTicket;
    const current=()=>this.owns(key)&&this.composeKey===key&&version===this.notebookTicket&&host.contains(overlay);
    overlay.innerHTML='<form data-project-compose><input name="title" required maxlength="500" placeholder="任务名称，例如 明天下午3点回访" aria-label="任务名称" autocomplete="off">'+
      '<button type="submit" disabled>添加</button>'+btn('cancel','取消')+'<div data-pt-notebook></div></form>';
    const input=overlay.querySelector<HTMLInputElement>('input')!;
    input.value=this.drafts.get(key)??'';
    input.focus();
    try{
      const state=await this.service.read();
      if(!current())return;
      if(!state.inbox&&!state.pendingInbox){
        const books=await this.service.kernel.notebooks();
        if(!current())return;
        overlay.querySelector('[data-pt-notebook]')!.innerHTML='<label>任务收集箱保存到 <select required name="notebook"><option value="">选择笔记本</option>'+
          books.filter(b=>validId(b.id)).map(b=>'<option value="'+b.id+'">'+safe(b.title)+'</option>').join('')+'</select></label>';
      }
      overlay.querySelector<HTMLButtonElement>('[type=submit]')!.disabled=false;
    }catch{if(current())this.message(key,'无法读取收集箱，请刷新后重试。');}
  }
  private clearDraft(key:string){
    this.composeKey=undefined;
    this.drafts.delete(key);
    this.hosts.get(key)?.querySelector('[data-pt-form]')?.replaceChildren();
  }
  private input=(event:Event)=>{
    const input=event.target as HTMLInputElement;
    if(!input.matches('[data-project-compose] input[name=title]'))return;
    const key=input.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(key&&this.composeKey===key&&this.owns(key)){
      if(input.value)this.drafts.set(key,input.value);else this.drafts.delete(key);
    }
  };
  private submit=(event:SubmitEvent)=>{
    const form=event.target as HTMLFormElement;
    if(!form.matches('[data-project-compose]'))return;
    event.preventDefault();
    const key=form.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(!key||this.composeKey!==key||!this.owns(key)||this.busy||this.loading||
       form.querySelector<HTMLButtonElement>('[type=submit]')?.disabled)return;
    const input=form.querySelector<HTMLInputElement>('[name=title]')!;
    const raw=input.value;
    const {title,...fields}=parseTodoInput(raw,new Date(this.today+'T12:00'));
    if(!title.trim()){this.message(key,'请填写任务名称。');input.focus();return;}
    const notebook=form.querySelector<HTMLSelectElement>('select')?.value;
    input.readOnly=true;
    void this.run(key,async()=>{
      try{
        const result=await this.service.add({title,fields:{...fields,workId:key},notebook});
        if(this.drafts.get(key)===raw)this.drafts.delete(key);
        if(!this.owns(key))return;
        this.clearDraft(key);
        this.done=false;
        this.message(key,result.warning||'已添加任务。');
        return result.task.id;
      }catch(e){
        if(e instanceof UnconfirmedAppend){
          if(this.owns(key))this.clearDraft(key);
          else if(this.drafts.get(key)===raw)this.drafts.delete(key);
        }
        throw e;
      }finally{input.readOnly=false;}
    });
  };

  private async run(key:string,op:()=>Promise<string|undefined|void>){
    if(this.busy||this.loading||!this.owns(key))return;
    this.busy=true;
    const old=this.undo?.key;
    this.undo=undefined;
    if(old)this.status(old);
    try{
      const reveal=await op();
      if(this.live())this.changed?.();
      if(this.owns(key))await this.load(key,reveal||undefined);
    }catch(e){
      if(this.owns(key)){
        this.message(key,errorText(e));
        if(!this.composeKey)await this.load(key);
      }
    }finally{this.busy=false;}
  }
  private toggle(key:string,task:NativeTodo,expected:TodoMeta,reverse=false){
    void this.run(key,async()=>{
      const result=await this.service.toggle(task,{name:'',works:new Map([[key,'']])},expected);
      if(!this.owns(key))return;
      if(!reverse)this.undo={key,task:result,expected:result.undoRepeat?.after??expected};
      this.message(key,reverse?'已撤销任务状态变更。':result.advancedTo?'已完成本次，下次 '+result.advancedTo.replace('T',' '):
        result.done?'任务已完成。':'任务已重新打开。');
      if(!result.done&&!this.done)return result.id;
    });
  }

  private confirm(title:string,body:string,accept:string,action:()=>void){
    const el=this.dialog=this.root.ownerDocument.createElement('dialog');
    this.onConfirm=action;
    this.back=this.root.ownerDocument.activeElement as HTMLElement;
    el.className='sac-pt-confirm';
    el.setAttribute('aria-label',title);
    el.innerHTML='<h3>'+safe(title)+'</h3><p>'+safe(body)+'</p><footer>'+btn('dismiss','取消')+btn('confirm',safe(accept))+'</footer>';
    el.oncancel=e=>{e.preventDefault();this.close();};
    this.root.querySelector('.sac-page-inner')?.append(el);
    if(!el.parentNode)this.root.append(el);
    if(el.showModal)el.showModal();else el.setAttribute('open','');
    el.querySelector('button')?.focus();
  }
  private close(){
    this.dialog?.close?.();this.dialog?.remove();
    this.dialog=this.onConfirm=undefined;
    if(this.live())this.back?.focus({preventScroll:true});
    this.back=undefined;
  }
  private entry(target:Element):Entry|undefined{
    const key=target.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    const id=target.closest<HTMLElement>('[data-project-task]')?.dataset.projectTask;
    if(key&&id&&this.hosts.get(key)?.contains(target)){
      const row=this.pages.get(key)?.rows.find(r=>r.task.id===id);
      if(row)return {key,row};
    }
  }
  private click=(event:MouseEvent)=>{
    const el=(event.target as Element).closest<HTMLButtonElement>('button[data-pt]');
    if(!el||!this.live()||el.disabled||this.busy||this.loading)return;
    const act=el.dataset.pt;
    if(this.dialog){
      if(this.dialog.contains(el)){
        const fn=this.onConfirm;
        this.close();if(act==='confirm')fn?.();
      }
      return;
    }
    const key=el.closest<HTMLElement>('[data-pt-project]')?.dataset.ptProject;
    if(!key||!this.owns(key))return;
    if(act==='cancel'){this.clearDraft(key);return;}
    if(act==='retry'){void this.load(key);return;}
    if(act==='undo'&&this.undo?.key===key){this.toggle(key,this.undo.task,this.undo.expected,true);return;}
    if(act==='open'||act==='done'){this.offset=0;this.done=act==='done';void this.load(key);return;}
    if(act==='prev'||act==='next'){this.offset+=(act==='prev'?-1:1)*treePageSize;void this.load(key);return;}
    const row=this.entry(el)?.row;
    if(!row)return;
    const {task,meta}=row;
    if(act==='edit'||act==='date')this.edit(key,task.id,(meta.due||meta.deadline)?.slice(0,10)??this.today);
    if(act==='fold'){
      if(this.closed.has(task.id))this.closed.delete(task.id);else this.closed.add(task.id);
      void this.load(key,task.id);
    }
    if(act==='toggle'){
      const toggle=()=>this.toggle(key,task,meta);
      if(row.children&&!task.done)this.confirm('仍有子任务未完成','只完成「'+name(task)+'」，未完成的子任务会继续保留。','只完成本项',toggle);
      else toggle();
    }
  };
  private reorder(entry:Entry,dest:Entry,after:boolean){
    const {key,row}=entry;
    if(key!==dest.key||row.task.id===dest.row.task.id)return;
    void this.run(key,async()=>{
      await this.service.reorder(key,row.task,dest.row.task,after,()=>this.owns(key));
      if(!this.owns(key))return;
      this.message(key,'已调整项目中的任务顺序。');
      return this.project?row.task.id:undefined;
    });
  }
  private parent(entry:Entry,dest?:Entry){
    const {key,row:{task}}=entry;
    const target=dest?.row.task??null;
    if(target&&(dest?.key!==key||target.done||target.rootId!==task.rootId||target.box!==task.box)){
      this.message(key,'请在本项目同一篇文档中选择未完成的父任务。');return;
    }
    if(target?.id===task.parentId||target?.id===task.id||target?.parentId===task.id){
      this.message(key,'请选择另一个父任务，不能移到自己的子任务下面。');return;
    }
    const place=target?'「'+name(target)+'」下':'项目顶层';
    this.confirm(target?'设为子任务':'移到项目顶层','将「'+name(task)+'」及其下方内容一起移到'+place+'，思源原文中的层级也会同步变化。','确认移动',()=>{
      void this.run(key,async()=>{
        await this.service.reparent(task,target,key);
        if(!this.owns(key))return;
        if(target)this.closed.delete(target.id);
        this.message(key,'已调整任务层级。');
        return task.id;
      });
    });
  }
  private async changeLevel(entry:Entry,promote:boolean){
    const {key,row}=entry;
    this.busy=true;
    try{
      const dest=await taskParent(this.service,key,row.task.id,promote,()=>this.owns(key));
      if(this.owns(key))this.parent(entry,dest?{key,row:dest}:undefined);
    }catch(e){if(this.owns(key))this.message(key,errorText(e));}
    finally{this.busy=false;}
  }
  private key=(event:KeyboardEvent)=>{
    if(this.dialog){trapDialogKey(event,this.dialog,false,()=>this.close());return;}
    if(event.isComposing||this.busy||this.loading||!this.live())return;
    const el=event.target as HTMLElement;
    if(event.key==='Escape'){
      if(this.moving){event.stopPropagation();this.clearMove();}
      else if(this.composeKey&&el.closest('[data-project-compose]')){
        event.stopPropagation();event.preventDefault();this.clearDraft(this.composeKey);
      }
      return;
    }
    if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat||!el.matches('[data-pt=drag]')||
      !['ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(event.key))return;
    const entry=this.entry(el);
    if(!entry)return;
    event.preventDefault();event.stopPropagation();
    const {key,row}=entry,host=this.hosts.get(key)!;
    if(event.key==='ArrowLeft'||event.key==='ArrowRight'){
      void this.changeLevel(entry,event.key==='ArrowLeft');
      return;
    }
    const rows=this.pages.get(key)!.rows.filter(r=>r.task.parentId===row.task.parentId);
    const down=event.key==='ArrowDown';
    const dest=rows[rows.indexOf(row)+(down?1:-1)];
    if(!dest){this.message(key,'当前页的这个方向已没有同级任务。');return;}
    if(!host.contains(el))return;
    this.reorder(entry,{key,row:dest},down);
  };
  private clearMove(){
    if(this.moving)this.hosts.get(this.moving.key)?.removeAttribute('data-pt-moving');
    this.drop?.target.removeAttribute('data-pt-drop');
    this.drop=this.moving=undefined;
  }
  private destination(el:HTMLElement,y:number,source:Entry):Drop|undefined{
    const host=this.hosts.get(source.key);
    if(!host?.contains(el))return;
    if(el.matches('[data-pt-root]')&&source.row.task.parentId)return {kind:'root',target:el};
    const dest=this.entry(el),target=el.closest<HTMLElement>('[data-project-task]');
    if(!dest||!target||dest.row.task.id===source.row.task.id||dest.row.task.done)return;
    if(el.matches('[data-pt-child]'))return {kind:'child',target,dest};
    if(dest.row.level!==source.row.level||dest.row.task.parentId!==source.row.task.parentId)return;
    const rect=target.getBoundingClientRect();
    return {dest,target,kind:y<rect.top+rect.height/2?'before':'after'};
  }
  private drag=(event:DragEvent)=>{
    if(event.type==='dragend'){this.clearMove();return;}
    if(!this.live()||this.dialog||this.busy||this.loading)return;
    const el=event.target as HTMLElement;
    if(event.type==='dragstart'){
      this.clearMove();
      if(!el.closest('[data-pt=drag]'))return;
      const source=this.entry(el);
      if(!source||source.row.task.done)return;
      this.moving=source;
      this.hosts.get(source.key)!.dataset.ptMoving=source.row.task.parentId?'nested':'root';
      if(event.dataTransfer){
        event.dataTransfer.effectAllowed='move';
        event.dataTransfer.setData('application/x-hwb-project-sort','sort');
      }
      return;
    }
    const source=this.moving;
    if(!source)return;
    event.preventDefault();event.stopPropagation();
    const drop=this.destination(el,event.clientY,source);
    if(event.type==='dragover'){
      if(event.dataTransfer)event.dataTransfer.dropEffect=drop?'move':'none';
      if(this.drop?.target!==drop?.target||this.drop?.kind!==drop?.kind){
        this.drop?.target.removeAttribute('data-pt-drop');
        this.drop=drop;
        if(drop)drop.target.dataset.ptDrop=drop.kind;
      }
      return;
    }
    this.clearMove();
    if(!drop){this.message(source.key,'请拖到同级任务上方或下方，或拖到「设为子任务」。');return;}
    if(drop.kind==='root'||drop.kind==='child')this.parent(source,drop.dest);
    else this.reorder(source,drop.dest!,drop.kind==='after');
  };
}
