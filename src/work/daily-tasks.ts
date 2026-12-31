import {appendTaskView} from '../todos/task-create.ts';
import {toggleReviewed} from '../todos/completion-review.ts';
import {prepareNameChange,nameWarning} from '../todos/task-name.ts';
import {linkWarning} from '../todos/document-picker.ts';
import {reviewSchedule} from './schedule-review.ts';
import {categoryNames} from '../category.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import {scheduleNotice} from '../todos/dependencies.ts';
import {UnconfirmedAppend} from '../todos/inbox-id.ts';
import {repeatReceipt,taskLabels,taskReceipt} from '../todos/labels.ts';
import {projectTodos} from '../todos/projection.ts';
import type {TodoFields,TodoMeta} from '../todos/service.ts';
import {deadlineOf,taskScheduleText} from '../todos/timing.ts';
import type {NativeTodo} from '../todos/types.ts';
import {PlanEditor} from './calendar-plan-editor.ts';
import {safe} from './calendar-plan-view.ts';
import {fieldsFor,fromMeta,moveDeadline,type ScheduleRow,type ScheduleService} from './calendar-schedule.ts';
import {collected,DailyLinks,dailyPageSize,type DailyRef} from './daily-tasks-links.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {taskStyle} from './task-tint.ts';
import type {StoragePort} from './store.ts';

export {dailyTaskStyles} from './daily-tasks-styles.ts';
type Owner={id:string;title:string;unavailable?:boolean};
export type DailyTaskOptions={
  service:ScheduleService;
  taskColors?:import('./task-color.ts').TaskColors;
  storage:StoragePort;
  day:string;
  document:()=>string|undefined;
  ensureDocument:()=>Promise<string|undefined>;
  current:()=>boolean;
  projects?:(id?:string)=>Promise<readonly Owner[]>|readonly Owner[];
  projectNames?:()=>ReadonlyMap<string,string>|undefined;
  changed?:()=>void;
  openBlock?:(id:string)=>Promise<void>;
};
type Page=Awaited<ReturnType<DailyLinks['page']>>;
type Undo={doc:string;row:ScheduleRow}|{doc:string;ref:DailyRef};
const button=(a:string,text:string,attrs='')=>'<button type="button" data-daily-action="'+a+'" '+attrs+'>'+text+'</button>';
const message=(err:unknown)=>err instanceof Error?err.message:'任务操作未完成，请重试。';
const name=(task:NativeTodo)=>safe(task.title||'未命名任务');
const empty=():Page=>({offset:0,total:0,refs:[],rows:new Map()});

// Match the shared task editor. Inherited deadlines stay inherited until a
// change of date. A title, plan or task body never lives in the diary link.
function planFor(m:TodoMeta|undefined,v:NonNullable<ReturnType<PlanEditor['value']>>):TodoFields{
  const plan:TodoFields={...fieldsFor(v.unscheduled?undefined:v.slot),category:v.category,important:v.important,
    note:v.note,reminder:v.reminder,repeat:v.repeat,dependsOn:v.dependsOn};
  if(m?.workId!==v.workId)plan.workId=v.workId;
  if(m?.endDay&&!plan.endDay)plan.endDay=undefined;
  if((deadlineOf(m)??'')!==v.deadline)plan.deadline=v.deadline;
  else if(m?.due!==plan.due||m?.endDay!==plan.endDay||m?.endTime!==plan.endTime)Object.assign(plan,moveDeadline(m));
  return plan;
}

export class DailyTasks{
  private readonly links:DailyLinks;
  private visible?:Page;
  private owner?:string;
  private version=0;
  private disposed=false;
  private writing=false;
  private dirty=false;
  private undo?:Undo;
  private retryLink?:{doc:string;ref:DailyRef;receipt:string};
  private editor?:PlanEditor;
  private added?:DailyRef;
  private dialog?:HTMLDialogElement;
  private invoker?:HTMLElement;
  private candidates=new Map<string,NativeTodo>();
  private delay?:ReturnType<typeof setTimeout>;
  private searchTicket=0;
  private cursors:(string|undefined)[]=[undefined];
  private next?:string;
  private done=false;
  get busy(){return this.writing;}
  get canRelink(){return !!this.retryLink;}
  get editing(){return !!this.dialog;}

  constructor(private host:HTMLElement,private options:DailyTaskOptions){
    this.links=new DailyLinks(options.storage,options.service);
    host.classList.add('sac-daily-tasks');
    host.innerHTML='<div class="sac-daily-bar"><h3>已关联任务 <span data-daily-count></span></h3>'+
      button('add','＋ 添加任务','aria-haspopup="dialog"')+'</div>'+
      '<div role="status" data-daily-result></div><div data-daily-list></div><small data-daily-hint></small>';
    host.onclick=e=>{
      const target=(e.target as Element).closest<HTMLButtonElement>('button[data-daily-action],button[data-plan]');
      if(!target||target.disabled||!this.live()||this.writing||!host.contains(target)||
        this.dialog&&!this.dialog.contains(target))return;
      e.stopPropagation();
      this.click(target);
    };
    this.refresh();
  }
  private live=()=>!this.disposed&&this.options.current();
  private here=(doc:string)=>this.live()&&doc===this.options.document();
  private slot(sel:string){return this.host.querySelector<HTMLElement>(sel)!;}
  private status(text:string){
    const result=this.slot('[data-daily-result]');
    result.textContent=text;
    const added=this.added,doc=this.owner;
    if(added&&doc)appendTaskView(result,added.id,async id=>{
      const current=()=>!this.writing&&!this.dialog&&this.here(doc)&&this.added===added;
      if(!current())return;
      if(this.options.openBlock)return this.options.openBlock(id);
      const row=this.visible?.rows.get(id);
      if(row)return this.edit(row);
      // A newly linked task may be on a different page. Recheck the link
      // before fetching that block, without moving the diary's page.
      const state=await this.links.verify(doc,added,current);
      const task=await this.options.service.kernel.get(id);
      if(!current())return;
      if(!task||task.id!==id||task.box!==added.box||task.rootId!==added.rootId)throw Error('暂时无法查看任务。');
      await this.edit({task,meta:state.items[id]});
    });
    if(this.undo)result.insertAdjacentHTML('beforeend',button('undo','撤销'));
    if(this.retryLink)result.insertAdjacentHTML('beforeend',button('relink','重新关联'));
  }
  refresh(){
    if(this.writing||this.dialog){this.dirty=true;return;}
    void this.load(this.visible?.offset??0);
  }
  private async load(start:number){
    if(!this.live())return;
    this.dirty=false;
    const version=++this.version,doc=this.options.document(),current=()=>this.live()&&this.version===version&&this.options.document()===doc;
    if(this.owner!==doc){
      this.owner=doc;this.added=undefined;
      this.undo=this.visible=this.retryLink=undefined;
      this.status('');
      this.slot('[data-daily-list]').replaceChildren();
      this.slot('[data-daily-count]').textContent='';
    }
    this.host.setAttribute('aria-busy','true');
    try{
      const page=doc?await this.links.page(doc,start,current):empty();
      if(!current())return;
      this.visible=page;
      const retry=this.retryLink?.ref,linked=retry&&page.rows.get(retry.id)?.task;
      if(this.retryLink&&retry&&linked&&linked.rootId===retry.rootId&&linked.box===retry.box){
        const {receipt}=this.retryLink;
        this.retryLink=undefined;
        this.status(receipt+' · 已关联任务。');
      }
      this.slot('[data-daily-count]').textContent=String(page.total);
      const names=page.refs.some(r=>page.rows.get(r.id)?.meta?.workId)?this.options.projectNames?.():undefined;
      this.slot('[data-daily-list]').innerHTML=page.refs.map(r=>this.line(r,page.rows.get(r.id),names)).join('')+
        (page.total>dailyPageSize?'<div class="sac-daily-pages">'+button('prev','上一页',page.offset?'':'disabled')+
          (1+Math.floor(page.offset/dailyPageSize))+' / '+Math.ceil(page.total/dailyPageSize)+
          button('next','下一页',page.offset+dailyPageSize>=page.total?'disabled':'')+'</div>':'');
      this.slot('[data-daily-hint]').textContent=doc?'编辑日记或解除关联，原任务都会保留。':'首次关联任务时会创建当天的日记。';
    }catch{
      if(!current())return;
      this.visible=undefined;this.undo=undefined;
      this.slot('[data-daily-count]').textContent='';
      this.slot('[data-daily-list]').innerHTML='暂时无法读取关联任务。'+button('refresh','重新读取');
    }finally{if(current())this.host.removeAttribute('aria-busy');}
  }
  private detail(meta:TodoMeta|undefined,names:ReadonlyMap<string,string>|undefined,done:boolean){
    const date=taskScheduleText(meta,done);
    const project=meta?.workId?names?.get(meta.workId)||'项目暂不可用':'';
    const tag=meta?.category;
    const info=[project,tag&&tag!==project?'#'+tag:'',date].filter(Boolean).join(' · ');
    return info?'<span class="sac-daily-info"><i'+taskStyle(meta)+'></i>'+safe(info)+'</span>':'';
  }
  private line(ref:DailyRef,row?:ScheduleRow,names?:ReadonlyMap<string,string>){
    const task=row?.task;
    return '<div data-daily-item="'+ref.id+'">'+
      (task?button('toggle',task.done?'✓':'','role="checkbox" aria-checked="'+task.done+'" aria-label="'+name(task)+'"')+
        button('edit','<span>'+name(task)+'</span>'+this.detail(row.meta,names,task.done),'title="编辑任务 · '+name(task)+'"'):
        '<span>此任务已移出收集范围或暂不可用</span>')+
      button('unlink','解除关联','title="保留原任务"')+'</div>';
  }
  private modal(label:string){
    this.invoker=this.host.ownerDocument.activeElement as HTMLElement;
    const dialog=this.dialog=this.host.ownerDocument.createElement('dialog');
    dialog.className='sac-daily-dialog';
    dialog.setAttribute('aria-label',label);
    dialog.onkeydown=e=>{if(!e.isComposing)trapDialogKey(e,dialog,this.writing,()=>this.close());};
    dialog.oncancel=e=>{e.preventDefault();if(!this.writing)this.close();};
    this.host.append(dialog);
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
    return dialog;
  }
  private close(){
    const dialog=this.dialog;
    this.editor?.dispose();
    this.editor=this.dialog=undefined;
    this.searchTicket++;
    clearTimeout(this.delay);
    this.candidates.clear();this.cursors=[undefined];this.next=undefined;
    dialog?.close?.();dialog?.remove();
    if(this.live())this.invoker?.focus({preventScroll:true});
    this.invoker=undefined;
    if(this.dirty&&this.live()&&!this.writing)this.refresh();
  }
  private works=async (only?:string)=>(await this.options.projects?.(only)??[]).filter(w=>!only||only===w.id);
  private async edit(row?:ScheduleRow){
    const dialog=this.modal(row?taskLabels.edit:taskLabels.create);
    dialog.textContent='正在读取任务…';
    const active=()=>this.live()&&this.dialog===dialog;
    try{
      const names=row?categoryNames((await this.links.verify(this.owner!,row.task,active)).items):[];
      if(!active())return;
      dialog.replaceChildren();
      const slot=row?.meta?.due?fromMeta(row.meta):{day:this.options.day};
      const editor=this.editor=new PlanEditor(dialog,this.options.service,slot,row,undefined,names,undefined,
        this.options.projects?this.works:undefined,false,undefined,false,true,this.options.taskColors,()=>{this.dirty=true;},row?async()=>{await this.links.verify(this.owner!,row.task,active);}:undefined,this.options.openBlock);
      const form=editor.form;
      if(!row){
        const heading=form.querySelector('.plan-heading')!;
        form.before(heading);
        form.insertAdjacentHTML('beforebegin','<div class="sac-add-modes" role="group" aria-label="添加方式">'+
          button('compose-new','新建任务','aria-pressed="true"')+button('attach','关联已有任务','aria-pressed="false"')+
          '</div><div data-daily-picker hidden></div>');
      }
      if(editor.documents)editor.documents.onOpened=()=>{if(!this.writing)this.close();};
      if(!row||row.meta?.due){
        const day=form.querySelector<HTMLInputElement>('[name=date]')!;
        day.value=slot.day;
        day.dispatchEvent(new form.ownerDocument.defaultView!.Event('change',{bubbles:true}));
        delete form.dataset.edited;
      }
      if(!this.options.openBlock)form.querySelector('[data-plan=original]')?.remove();
      // Clearing the optional date and saving uses the same service. Avoid
      // two different ways to clear it in this small surface.
      form.querySelector('[data-plan=unschedule]')?.remove();
      form.onsubmit=e=>{e.preventDefault();e.stopPropagation();this.submit(editor);};
    }catch(err){
      if(!active())return;
      this.close();this.undo=undefined;this.status(message(err));this.refresh();
    }
  }
  private async document(){
    const doc=this.owner??await this.options.ensureDocument();
    if(!doc||!validId(doc)||!this.here(doc))throw Error('暂时无法打开笔记，请核对保存位置后重试。');
    if(!this.owner)this.owner=doc;
    return doc;
  }
  private submit(editor:PlanEditor){
    if(editor.form.hidden||this.writing||!this.live()||editor!==this.editor)return;
    const v=editor.value();if(!v)return;
    this.write(async()=>{
      const doc=await this.document(),api=this.options.service,row=editor.row;
      if(row){
        await this.links.verify(doc,row.task,()=>this.here(doc));
        const review=reviewSchedule(this.host,api.kernel,()=>this.here(doc));
        if(editor.reassigned)await editor.prepareMove(review);
        const rename=await prepareNameChange(editor.form,api.kernel,row.task);
        if(!this.here(doc))throw Error('日记已切换。');
        const saved=await api.reschedule(row.task,row.meta,planFor(row.meta,v),undefined,undefined,undefined,review);
        if(editor.documents?.dirty)try{await editor.documents.save();}catch{return linkWarning+(rename?' 名称未修改。':'');}
        if(rename)try{await rename();}catch{return nameWarning;}
        return '任务已更新'+scheduleNotice(saved);
      }
      const project=v.workId?(await this.works(v.workId)).find(p=>!p.unavailable):undefined;
      if(v.workId&&!project)throw Error('项目已变化，请重新选择。');
      if(!this.here(doc))throw Error('日记已切换。');
      const before=await api.read();
      if(before.inbox?.id===doc||before.pendingInbox?.id===doc)throw Error('任务收集箱不能设为当前日记。');
      if(!this.here(doc))throw Error('日记已切换。');
      const result=await api.add({title:v.title!,notebook:v.notebook,fields:{
        ...fieldsFor(v.unscheduled?undefined:v.slot),workId:v.workId||undefined,deadline:v.deadline,
        reminder:v.reminder,repeat:v.repeat,category:v.category,important:v.important,note:v.note}});
      const {id,box,rootId}=result.task;
      return this.attachCreated(doc,{id,box,rootId},result.warning||taskReceipt(project?.title,v.category));
    });
  }
  private async attachCreated(doc:string,ref:DailyRef,receipt:string,retry=false){
    const current=()=>this.here(doc);
    if(!current())return '';
    if(retry)this.status('正在核对关联…');
    this.added=ref;
    const outcome=await this.links.attachCreated(doc,ref,current);
    if(!current())return '';
    if(outcome==='linked')return receipt+' · '+(retry?'已关联原任务。':'已新建并关联任务。');
    if(outcome==='missing'){
      this.retryLink={doc,ref,receipt};
      return receipt+' · 任务已创建，尚未关联到这篇笔记。';
    }
    return receipt+' · 任务已创建，暂时无法核对关联。请用「关联已有任务」选择原任务，无需新建。';
  }
  private picker(existing:boolean){
    const dialog=this.dialog,form=this.editor?.form;
    const box=dialog?.querySelector<HTMLElement>('[data-daily-picker]');
    if(!dialog||!box||!form||existing===!box.hidden)return;
    form.hidden=existing;box.hidden=!existing;
    for(const el of dialog.querySelectorAll<HTMLElement>('.sac-add-modes button'))
      el.setAttribute('aria-pressed',String((el.dataset.dailyAction==='attach')===existing));
    if(!existing){
      clearTimeout(this.delay);this.searchTicket++;
      this.candidates.clear();this.cursors=[undefined];this.next=undefined;
      box.replaceChildren();
      form.querySelector<HTMLInputElement>('[name=title]')?.focus();
      return;
    }
    this.done=false;
    box.innerHTML='<p>仅在笔记中引用，任务归属和排期不变。</p>'+
      '<input type="search" data-daily-search aria-label="搜索已收集的任务" placeholder="搜索已收集的任务" maxlength="128" autocomplete="off">'+
      '<div class="sac-daily-bar">'+button('open','未完成')+button('done','已完成')+'</div>'+
      '<div data-daily-error role="alert"></div><div data-daily-options></div>'+button('cancel','取消');
    const input=box.querySelector('input')!;
    input.addEventListener('compositionend',()=>this.search(true,true));
    input.focus();
    input.oninput=e=>{
      if(!(e as InputEvent).isComposing)this.search(true,true);
    };
    input.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();this.search(true);}
    };
    this.search(true);
  }
  private search(reset=false,wait=false){
    clearTimeout(this.delay);
    const dialog=this.dialog!,ticket=++this.searchTicket;
    const current=()=>this.live()&&this.dialog===dialog&&ticket===this.searchTicket;
    if(reset)this.cursors=[undefined];
    const list=this.slot('[data-daily-options]');
    this.slot('[data-daily-error]').textContent='';
    for(const kind of ['open','done'])
      this.slot('[data-daily-action='+kind+']').setAttribute('aria-pressed',String(this.done===(kind==='done')));
    this.candidates.clear();list.textContent='正在读取任务…';
    const run=async()=>{
      if(!current())return;
      const search=dialog.querySelector<HTMLInputElement>('[data-daily-search]')!.value.trim(),doc=this.owner;
      try{
        const [state,refs]=await Promise.all([this.options.service.read(),doc?this.links.read(doc):[]]);
        if(!current())return;
        const page=await projectTodos(this.options.service.kernel,state,{view:this.done?'done':'all',limit:dailyPageSize,
          cursor:this.cursors.at(-1),search:search||undefined},current);
        if(!current())return;
        const used=new Set(refs.map(r=>r.id)),allowed=collected(doc??'',state);
        this.next=page.next;
        const rows=page.rows.filter(allowed);
        const names=rows.some(r=>state.items[r.id]?.workId)?this.options.projectNames?.():undefined;
        const html=rows.map(task=>{
          const linked=used.has(task.id);
          if(!linked)this.candidates.set(task.id,task);
          return '<div data-daily-match="'+task.id+'">'+button('link','<span>'+name(task)+'</span>'+
            this.detail(state.items[task.id],names,task.done)+'<span>'+(linked?'已关联':'关联')+'</span>',linked?'disabled':'')+'</div>';
        }).join('');
        list.innerHTML=(html||'<small>没有符合条件的任务。</small>')+
          (this.next||this.cursors.length>1?'<div class="sac-daily-pages">'+
          button('before','上一页',this.cursors.length===1?'disabled':'')+
          button('after','下一页',this.next?'':'disabled')+'</div>':'');
      }catch{if(current())list.innerHTML='读取失败。'+button('search','重新读取');}
    };
    if(wait)this.delay=setTimeout(()=>void run(),180);
    else void run();
  }
  private toggle(doc:string,row:ScheduleRow,undo=false,skip=false){
    this.write(async()=>{
      const verify=async()=>{await this.links.verify(doc,row.task,()=>this.here(doc));};
      if(undo||skip)await verify();
      const result=undo||skip?{saved:await this.options.service.toggle(row.task,undefined,row.meta??null,skip)}:
        await toggleReviewed(this.host,this.options.service,row.task,row.meta??null,()=>this.here(doc),undefined,verify);
      if(!result?.saved)return result?.message;
      const saved=result.saved;
      if(undo)return '已撤销。';
      this.undo={doc,row:{task:saved,meta:saved.undoRepeat?.after??row.meta}};
      return saved.advancedTo?repeatReceipt(saved.advancedTo,skip):saved.done?'任务已完成。':'已恢复为未完成。';
    });
  }
  private async write(action:()=>Promise<string|undefined>,first=false){
    if(this.writing||!this.live())return;
    this.writing=true;this.added=undefined;this.undo=this.retryLink=undefined;
    const picking=this.editor?.form.hidden;
    if(picking&&this.dialog)this.dialog.inert=true;
    else this.editor?.setSaving(true);
    try{
      const info=await action();
      if(!this.live())return;
      if(info===undefined){this.editor?.setSaving(false);return;}
      this.close();
      this.status(info);
      this.options.changed?.();
      await this.load(first?0:this.visible?.offset??0);
    }catch(err){
      if(!this.live())return;
      this.undo=undefined;
      if(this.editor&&!picking){
        const uncertain=err instanceof UnconfirmedAppend;
        const prefix=!this.editor.row&&!uncertain?'任务未创建。':'';
        this.editor.error(prefix+message(err),uncertain);
      }
      else if(this.dialog)this.slot('[data-daily-error]').textContent=message(err);
      else {this.status(message(err));this.dirty=true;}
    }finally{
      this.writing=false;
      if(this.dialog&&picking)this.dialog.inert=false;
      if(this.live()&&this.dirty&&!this.dialog)this.refresh();
    }
  }
  private click(el:HTMLButtonElement){
    const act=el.dataset.dailyAction,plan=el.dataset.plan;
    if(act==='cancel'||plan==='cancel'||plan==='dismiss'){this.close();return;}
    if(this.host.hasAttribute('aria-busy'))return;
    const doc=this.owner,page=this.visible;
    if(act==='refresh'){this.refresh();return;}
    if(act==='relink'&&doc&&this.here(doc)&&this.retryLink?.doc===doc){
      const {ref,receipt}=this.retryLink;
      this.write(()=>this.attachCreated(doc,ref,receipt,true));
      return;
    }
    if(!page)return;
    if(act==='add'){void this.edit();return;}
    if(act==='attach'||act==='compose-new'){this.picker(act==='attach');return;}
    if(act==='open'||act==='done'){this.done=act==='done';this.search(true);return;}
    if(act==='after'&&this.next){this.cursors.push(this.next);this.search();return;}
    if(act==='before'&&this.cursors.length>1){this.cursors.pop();this.search();return;}
    if(act==='search'){this.search(true);return;}
    if(act==='link'){
      const task=this.candidates.get(el.closest<HTMLElement>('[data-daily-match]')!.dataset.dailyMatch!);
      if(task)this.write(async()=>{
        const target=await this.document();
        await this.links.change(target,task,true,()=>this.here(target));
        return '已关联任务。';
      },true);
      return;
    }
    if(plan==='assign'){void this.editor?.chooseWork();return;}
    if(!doc||!this.here(doc))return;
    if(act==='prev'||act==='next'){void this.load(page.offset+(act==='prev'?-1:1)*dailyPageSize);return;}
    if(act==='undo'&&this.undo?.doc===doc){
      const receipt=this.undo;
      if('row' in receipt)this.toggle(doc,receipt.row,true);
      else this.write(async()=>{
        await this.links.change(doc,receipt.ref,true,()=>this.here(doc));
        return '已恢复关联。';
      },true);
      return;
    }
    const id=el.closest<HTMLElement>('[data-daily-item]')?.dataset.dailyItem;
    const ref=page.refs.find(r=>r.id===id);
    if(act==='unlink'&&ref){
      this.write(async()=>{
        await this.links.change(doc,ref,false,()=>this.here(doc));
        this.undo={doc,ref};return '已解除关联，原任务仍保留。';
      });
      return;
    }
    const row=this.editor?.row??(id?page.rows.get(id):undefined);
    if(!row)return;
    if(act==='edit'){void this.edit(row);return;}
    if(plan&&this.editor?.edited&&plan!=='save'){
      this.editor.error('请先保存修改或取消编辑。');return;
    }
    if(act==='toggle'||plan==='toggle'||plan==='skip-repeat')this.toggle(doc,row,false,plan==='skip-repeat');
    if(plan==='original'&&this.options.openBlock)this.write(async()=>{
      await this.links.verify(doc,row.task,()=>this.here(doc));
      await this.options.openBlock!(row.task.id);return '';
    });
  }
  dispose(){
    this.disposed=true;this.close();
    this.visible=this.undo=this.retryLink=undefined;
    this.host.onclick=null;
    this.host.replaceChildren();
  }
}
