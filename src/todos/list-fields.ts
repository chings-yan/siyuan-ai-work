import {dismissIcon,showTaskWindow} from './task-window.ts';
import type {TaskStatus} from './types.ts';

const labels={note:'备注',work:'所属项目',category:'任务标签',date:'计划与截止',rules:'提醒与重复',tree:'父任务与进度'};
type Field=keyof typeof labels;
const fields=Object.keys(labels) as Field[];

// Keep display preferences separate from task records and search filters.
export class ListFields {
  private hidden=new Set<Field>();
  private readonly key:string;
  private readonly startKey:string;
  private fallback?:TaskStatus;
  constructor(private doc:Document,scope:string){
    this.key=scope+'-task-fields-v1';
    this.startKey=scope+'-task-start-v1';
    try{
      const list=JSON.parse(doc.defaultView?.localStorage.getItem(this.key)??'[]');
      if(Array.isArray(list))this.hidden=new Set(fields.filter(field=>list.includes(field)));
    }catch{/* Storage can be disabled in private windows. */}
  }
  // A missing value means "open". A stored status means "last", even if
  // that status is currently "open". No query or task data goes in this key.
  private lastStatus(){
    try{
      const last=this.doc.defaultView?.localStorage.getItem(this.startKey);
      if(last==='open'||last==='done'||last==='all')return last;
    }catch{return this.fallback;}
  }
  initialStatus():TaskStatus{return this.lastStatus()??'open';}
  private saveStart(last?:TaskStatus){
    this.fallback=last;
    try{
      const storage=this.doc.defaultView?.localStorage;
      if(last)storage?.setItem(this.startKey,last);
      else storage?.removeItem(this.startKey);
    }catch{/* Keep the active view. */}
  }
  rememberStatus(status:TaskStatus){
    // Another window may have turned this preference off since mounting.
    if(this.lastStatus())this.saveStart(status);
  }
  show(field:Field){return !this.hidden.has(field);}
  choose(root:HTMLElement,signal:AbortSignal,redraw:()=>void,status?:TaskStatus){
    if(root.querySelector('[data-list-fields]'))return;
    const dialog=this.doc.createElement('dialog');
    dialog.dataset.taskWindow='';dialog.dataset.listFields='';
    dialog.setAttribute('aria-label','显示内容');
    dialog.innerHTML='<div class="to-dialog-heading"><strong>显示内容</strong><button type="button" class="to-dismiss" data-dismiss aria-label="关闭">'+dismissIcon+'</button></div>'+
      (status?'<label data-task-start>打开任务页时<select aria-label="打开任务页时">'+
        '<option value="open">只看未完成</option><option value="last">沿用上次选择</option></select></label>':'')+
      '<p>任务字段 · 列表、分区与收集箱共用。任务名称始终显示。</p><div class="to-fields">'+
      fields.map(field=>'<label><input type="checkbox" data-field="'+field+'"'+(this.show(field)?' checked':'')+'>'+labels[field]+'</label>').join('')+
      '</div><footer><button type="button" data-defaults>恢复默认</button><button type="button" data-dismiss>取消</button><button type="button" class="to-primary" data-apply>应用</button></footer>';
    root.append(dialog);
    const boxes=dialog.querySelectorAll<HTMLInputElement>('[data-field]');
    const start=dialog.querySelector('select');
    if(start)start.value=this.lastStatus()?'last':'open';
    const close=()=>{signal.removeEventListener('abort',close);release();};
    const release=showTaskWindow(dialog,start??boxes[0],close,()=>false);
    signal.addEventListener('abort',close,{once:true});
    dialog.onchange=e=>e.stopPropagation();
    dialog.onclick=e=>{
      e.stopPropagation();
      const button=(e.target as HTMLElement).closest('button');
      if(!button)return;
      if(button.hasAttribute('data-defaults')){
        if(start)start.value='open';
        for(const field of boxes)field.checked=true;
        return;
      }
      close();
      if(!button.hasAttribute('data-apply'))return;
      this.hidden=new Set(fields.filter((_,i)=>!boxes[i].checked));
      try{this.doc.defaultView?.localStorage.setItem(this.key,JSON.stringify([...this.hidden]));}catch{/* Retain this view's preferences. */}
      if(start&&status)this.saveStart(start.value==='last'?status:undefined);
      redraw();
    };
  }
}
