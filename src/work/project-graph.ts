import {toggleReviewed} from '../todos/completion-review.ts';
import {taskStyle} from './task-tint.ts';
import {taskScheduleText} from '../todos/timing.ts';
import {shiftLabel} from '../todos/dependencies.ts';
import type {RelationOp,RelationPreview,TodoMeta,TodoService} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';
import {safe} from './calendar-plan-view.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {graphPageSize,readGraphPage,readGraphTitles,type GraphPage,type GraphEdge} from './project-graph-data.ts';
import {GraphWires} from './project-graph-wires.ts';

export type GraphService=Pick<TodoService,'kernel'|'read'|'toggle'|'previewRelation'|'applyRelation'>;
type End={id:string;title:string};
type Pair={a:End;b:End};
type Undo={relation:RelationPreview}|{task:NativeTodo;expected:TodoMeta|null};
const batch=8;
const action=(name:string,label:string,attrs='')=>'<button type="button" data-graph-action="'+name+'" '+attrs+'>'+label+'</button>';
const paging=(name:string,start:number,total:number,count:number)=>total<=count?'':'<span class="sac-graph-pages">'+
  action(name+'-prev','上一页',start?'':'disabled')+(1+Math.floor(start/count))+' / '+Math.ceil(total/count)+
  action(name+'-next','下一页',start+count<total?'':'disabled')+'</span>';
const nameOf=(row:End)=>row.title||'未命名任务';

function card(t:NativeTodo,page:GraphPage){
  const name=safe(nameOf(t)),meta=page.meta.get(t.id);
  const date=safe(taskScheduleText(meta,t.done)||'待安排');
  return '<div data-graph-node="'+t.id+'"'+taskStyle(meta)+'>'+
    action('toggle',t.done?'✓':'','role="checkbox" aria-checked="'+t.done+'" aria-label="'+name+'"')+
    action('edit','<strong>'+name+'</strong><span>'+(t.done?'已完成 · ':'')+date+(meta?.repeat?' · 重复':'')+'</span>','title="编辑任务 · '+name+' · '+date+'"')+
    action('pin','','data-graph-pin aria-pressed="false" aria-label="连接任务 · '+name+'" title="拖动或点击圆点，选择普通关联或前置依赖"')+'</div>';
}

// This controller is scoped to the visible project tab. Only the selected
// endpoint and one undo receipt may survive paging, never another graph.
export type GraphCursor={workId:string;offset:number;edgeOffset:number;top:number;left:number};
export class ProjectGraph{
  private page?:GraphPage;
  private offset=0;
  private edgeOffset=0;
  private edgeTicket=0;
  private ticket=0;
  private disposed=false;
  private busy=false;
  private dirty=false;
  private first?:End;
  private pair?:Pair;
  private preview?:RelationPreview;
  private changeOffset=0;
  private dialog?:HTMLDialogElement;
  private invoker?:HTMLElement;
  private undo?:Undo;
  private wires?:GraphWires;
  private notice='';
  constructor(private host:HTMLElement,private service:GraphService,private workId:string,
    private current:()=>boolean,private edit:(id:string,day?:string)=>void,private initial?:GraphCursor){
    if(initial?.workId===workId){this.offset=initial.offset;this.edgeOffset=initial.edgeOffset;}
    else this.initial=undefined;
    host.onclick=e=>{
      const el=(e.target as Element).closest<HTMLButtonElement>('button[data-graph-action],button[data-graph-kind]');
      if(el&&!el.disabled&&host.contains(el)&&(!this.dialog||this.dialog.contains(el)))void this.click(el);
    };
    host.onkeydown=e=>{
      if(this.dialog)trapDialogKey(e,this.dialog,this.busy,()=>this.close());
      else if(e.key==='Escape'){
        this.wires?.cancel();
        if(this.first){e.stopPropagation();this.select();}
      }
    };
    this.refresh();
  }
  cursor():GraphCursor {
    const scroller=this.host.querySelector<HTMLElement>('.sac-graph-scroll');
    return {workId:this.workId,offset:this.offset,edgeOffset:this.edgeOffset,
      top:scroller?.scrollTop??this.initial?.top??0,left:scroller?.scrollLeft??this.initial?.left??0};
  }
  private live=()=>!this.disposed&&this.current();
  dispose(){
    this.disposed=true;
    this.close();
    this.wires?.dispose();
    this.host.onclick=this.host.onkeydown=null;
    this.host.replaceChildren();
    this.page=this.undo=this.first=this.wires=undefined;
  }
  refresh(){
    if(this.dialog||this.busy){this.dirty=true;return;}
    this.first=undefined;
    void this.load();
  }
  private async load(focus?:string,reset=false){
    if(!this.live())return;
    this.dirty=false;
    this.edgeTicket++;
    const token=++this.ticket,current=()=>this.live()&&this.ticket===token;
    const scroll=this.cursor();
    this.host.setAttribute('aria-busy','true');
    if(!this.page)this.host.textContent='正在读取项目任务…';
    try{
      const page=await readGraphPage(this.service,this.workId,this.offset,current,focus);
      if(!current())return;
      this.wires?.dispose();this.wires=undefined;
      this.offset=page.offset;
      this.page=page;
      if(reset||this.edgeOffset>=page.edges.length)this.edgeOffset=0;
      this.host.innerHTML='<div class="sac-graph-bar"><div role="status"></div>'+
        paging('page',page.offset,page.total,graphPageSize)+'</div>'+
        (page.tasks.length?'<div class="sac-graph-scroll"><div class="sac-graph-board">'+
        '<svg aria-hidden="true"></svg>'+page.tasks.map(t=>card(t,page)).join('')+'</div></div>'+
        '<section data-graph-edges aria-label="任务关系"></section>':
        '<p>还没有任务。点上方「新建任务」，添加两项后就能连线。</p>');
      this.status();
      const board=this.host.querySelector<HTMLElement>('.sac-graph-board');
      if(!board)return;
      this.wires=new GraphWires(board,page.edges,(a,b)=>{
        const from=this.task(a),to=this.task(b);
        if(from&&to&&this.ready())this.choose(from,to);
      });
      this.initial=undefined;
      if(!reset){board.parentElement!.scrollTop=scroll.top;board.parentElement!.scrollLeft=scroll.left;}
      if(focus)board.querySelector<HTMLElement>('[data-graph-node="'+focus+'"] [data-graph-pin]')?.focus();
      void this.edges();
    }catch{
      if(!current())return;
      this.wires?.dispose();this.wires=undefined;
      this.first=this.page=undefined;
      this.host.innerHTML='<div role="status"></div>暂时无法读取项目任务。'+action('reload','重新读取');
      this.status();
    }finally{if(current())this.host.removeAttribute('aria-busy');}
  }
  private ready(){return this.live()&&!this.busy&&!this.host.hasAttribute('aria-busy');}
  private task(id?:string){return this.page?.tasks.find(t=>t.id===id);}
  private status(){
    const status=this.host.querySelector<HTMLElement>('[role=status]');
    if(!status)return;
    const label=this.undo&&('relation' in this.undo?
      this.undo.relation.op.remove?'撤销上次连接':'撤销上次解除':'撤销任务状态变更');
    status.innerHTML=this.first?'已选「'+safe(nameOf(this.first))+'」，请点另一项任务的圆点。'+action('cancel','取消'):
      this.notice?safe(this.notice)+(label?action('undo',label):''):
      this.page?.tasks.length?'拖动圆点或依次点两个圆点，再选择普通关联或前置依赖。':'';
    for(const pin of this.host.querySelectorAll<HTMLElement>('[data-graph-pin]'))
      pin.setAttribute('aria-pressed',String(!!this.first&&pin.parentElement!.dataset.graphNode===this.first.id));
  }
  private select(t?:End){
    this.first=t?{id:t.id,title:nameOf(t)}:undefined;
    this.status();
  }
  private async names(ids:string[],current:()=>boolean){
    const names=new Map<string,string>(),missing=new Set<string>();
    for(const id of ids){
      const t=this.task(id);
      if(t)names.set(id,nameOf(t));else missing.add(id);
    }
    if(missing.size){
      const rest=await readGraphTitles(this.service,this.workId,[...missing],current);
      for(const [id,title] of rest)names.set(id,title||'未命名任务');
    }
    return names;
  }
  private async edges(){
    const page=this.page,offset=this.edgeOffset,host=this.host.querySelector<HTMLElement>('[data-graph-edges]');
    if(!host||!page)return;
    const token=++this.edgeTicket;
    const current=()=>this.live()&&this.page===page&&token===this.edgeTicket;
    const shown=page.edges.slice(offset,offset+batch);
    host.innerHTML='<div class="sac-graph-bar"><strong>任务关系 · '+page.edges.length+'</strong>'+
      '<span>→ 前置依赖　┄ 普通关联</span>'+paging('edges',offset,page.edges.length,batch)+'</div>';
    try{
      const names=await this.names(shown.flatMap(e=>[e.from,e.to]),current);
      if(!current())return;
      const endpoint=(id:string)=>{
        const title=safe(names.get(id)??'任务已变化');
        return this.task(id)?'<span>'+title+'</span>':action('locate',title+' ↗','data-id="'+id+'" title="定位到任务所在页"');
      };
      host.insertAdjacentHTML('beforeend',shown.map((edge,i)=>
        '<div data-graph-from="'+edge.from+'" data-graph-to="'+edge.to+'">'+endpoint(edge.from)+
        (edge.kind==='link'?'<span>关联</span>':'<span>先做 → 再做</span>')+endpoint(edge.to)+
        action('disconnect','解除','data-index="'+(offset+i)+'" aria-label="解除'+(edge.kind==='link'?'关联':'依赖')+'"')+'</div>').join(''));
    }catch{if(current())host.insertAdjacentHTML('beforeend','无法读取关联任务。'+action('reload','重新读取'));}
  }
  private open(){
    this.invoker=this.host.ownerDocument.activeElement as HTMLElement;
    const dialog=this.dialog=this.host.ownerDocument.createElement('dialog');
    dialog.className='sac-graph-dialog';
    dialog.setAttribute('aria-label','任务关系');
    dialog.oncancel=e=>{e.preventDefault();if(!this.busy)this.close();};
    this.host.append(dialog);
    if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
  }
  private close(){
    const el=this.dialog;
    this.dialog=this.preview=this.pair=undefined;
    el?.close?.();el?.remove();
    if(this.live())this.invoker?.focus({preventScroll:true});
    this.invoker=undefined;
    if(this.dirty&&this.live()&&!this.busy)this.refresh();
  }
  private choose(a:End,b:End){
    this.select();
    this.pair={a,b};
    this.open();
    this.dialog!.innerHTML='<h3>连接任务</h3><p>'+safe(nameOf(a))+' → '+safe(nameOf(b))+'</p>'+
      '<button type="button" data-graph-kind="link"><strong>普通关联</strong><span>仅记录联系，保留原排期</span></button>'+
      '<button type="button" data-graph-kind="dependency"><strong>前置依赖</strong><span>先做第一项，再做第二项。下一步查看排期变化</span></button>'+
      '<footer>'+action('cancel','取消')+'</footer>';
    this.dialog!.querySelector('button')?.focus();
  }
  private async previewPage(){
    const p=this.preview!,dialog=this.dialog!,start=this.changeOffset,changes=p.changes;
    const current=()=>this.live()&&this.preview===p&&this.changeOffset===start;
    const rows=changes.slice(start,start+batch),{from,to,remove}=p.op;
    const names=await this.names([from,to,...rows.map(c=>c.id)],current);
    if(!current())return;
    const title=(id:string)=>{
      if(!names.has(id))throw Error('任务已变化，请刷新后重新连接。');
      return safe(names.get(id)!);
    };
    dialog.innerHTML='<h3>'+(remove?'解除前置依赖':'确认前置依赖')+'</h3><p>'+title(from)+' → '+title(to)+'</p>'+
      (changes.length?'<strong>以下 '+changes.length+' 项任务将顺延</strong>'+
      (p.late?'<p class="sac-graph-late">其中 '+p.late+' 项将超过截止时间</p>':'')+
      rows.map(c=>'<div class="sac-graph-date">'+title(c.id)+'<span>'+safe(shiftLabel(c.before,c.beforeEnd))+' → '+safe(shiftLabel(c.after,c.afterEnd))+
        (c.late?' · 超过截止时间':'')+'</span></div>').join('')+paging('changes',start,changes.length,batch):
      '<p>'+(remove?'保留两项任务和当前排期。':'两项任务将按此顺序安排，当前日期无需调整。')+'</p>')+
      '<footer>'+action('cancel','取消')+action('confirm',remove?'确认解除':changes.length?'确认并顺延':'确认连接')+'</footer>';
    dialog.querySelector<HTMLButtonElement>('[data-graph-action=cancel]')?.focus({preventScroll:true});
  }
  private async apply(p:RelationPreview,reverse=false){
    const result=await this.service.applyRelation(p,this.live);
    if(!this.live())return;
    this.close();
    this.undo=result.undo?{relation:result.undo}:undefined;
    this.notice=reverse?'已撤销上一步。':p.op.remove?'已解除关系，两项任务均已保留。':
      p.op.kind==='link'?'已关联，原排期未变。':'已设置前置依赖。'+(p.changes.length?'已顺延 '+p.changes.length+' 项任务。':'');
    this.dirty=true;
  }
  private async relation(edge:GraphEdge,remove:boolean){
    const op:RelationOp={...edge,workId:this.workId,remove};
    const p=await this.service.previewRelation(op,this.live);
    if(!this.live())return;
    if(edge.kind==='link')return this.apply(p);
    if(!this.dialog)this.open();
    this.preview=p;
    this.changeOffset=0;
    await this.previewPage();
  }
  private async toggle(task:NativeTodo,restore?:TodoMeta|null){
    const scope={name:'',works:new Map([[this.workId,'']])};
    const reverse=restore!==undefined;
    const expected=reverse?restore:this.page?.meta.get(task.id)??null;
    const result=reverse?{saved:await this.service.toggle(task,scope,expected)}:
      await toggleReviewed(this.host,this.service,task,expected,()=>this.live(),scope);
    if(!result||!this.live())return;
    const saved=result.saved;
    if(!saved){this.undo=undefined;this.notice=result.message;this.dirty=true;return;}
    this.undo=reverse?undefined:{task:saved,expected:saved.undoRepeat?.after??expected};
    this.notice=reverse?'已撤销上一步。':saved.advancedTo?'已完成本次，下一次 '+saved.advancedTo.replace('T',' '):
      saved.done?'任务已完成。':'已重新打开任务。';
    this.dirty=true;
  }
  private async click(el:HTMLButtonElement){
    if(!this.ready())return;
    const {graphAction:act,graphKind:kind}=el.dataset;
    const row=this.task(el.closest<HTMLElement>('[data-graph-node]')?.dataset.graphNode);
    const step=act?.endsWith('-prev')?-1:1;
    if(act==='cancel'){if(this.dialog)this.close();else this.select();return;}
    if(act==='reload'){this.refresh();return;}
    if(act==='edit'&&row){this.edit(row.id,this.page?.dates.get(row.id));return;}
    if(act==='pin'&&row){
      if(!this.first||this.first.id===row.id)this.select(this.first?undefined:row);
      else this.choose(this.first,row);
      return;
    }
    if(act==='locate'){void this.load(el.dataset.id,true);return;}
    if(act?.startsWith('page-')){this.offset+=step*graphPageSize;void this.load(undefined,true);return;}
    if(act?.startsWith('edges-')){this.edgeOffset+=step*batch;void this.edges();return;}
    this.busy=true;
    try{
      if((kind==='link'||kind==='dependency')&&this.pair)
        await this.relation({from:this.pair.a.id,to:this.pair.b.id,kind},false);
      else if(act==='disconnect'){
        const edge=this.page?.edges[Number(el.dataset.index)];
        if(edge)await this.relation(edge,true);
      }else if(act?.startsWith('changes-')&&this.preview){this.changeOffset+=step*batch;await this.previewPage();}
      else if(act==='confirm'&&this.preview)await this.apply(this.preview);
      else if(act==='toggle'&&row){this.select();await this.toggle(row);}
      else if(act==='undo'&&this.undo){
        const undo=this.undo;
        this.undo=undefined;
        if('relation' in undo)await this.apply(undo.relation,true);
        else await this.toggle(undo.task,undo.expected);
      }
    }catch(err){
      if(!this.live())return;
      this.close();
      this.notice=err instanceof Error?err.message:'操作没有完成，请刷新后重试。';
      this.dirty=true;
    }finally{
      this.busy=false;
      if(this.dirty&&this.live()&&!this.dialog)this.refresh();
    }
  }
}
