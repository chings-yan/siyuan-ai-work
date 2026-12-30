import {dismissIcon,showTaskWindow} from './task-window.ts';

const labels={note:'备注',work:'所属项目',category:'任务标签',date:'计划与截止',rules:'提醒与重复',tree:'父任务与进度'};
type Field=keyof typeof labels;
const fields=Object.keys(labels) as Field[];

// Keep display preferences separate from task records and search filters.
export class ListFields {
  private hidden=new Set<Field>();
  private readonly key:string;
  constructor(private doc:Document,scope:string){
    this.key=scope+'-task-fields-v1';
    try{
      const list=JSON.parse(doc.defaultView?.localStorage.getItem(this.key)??'[]');
      if(Array.isArray(list))this.hidden=new Set(fields.filter(field=>list.includes(field)));
    }catch{/* Storage can be disabled in private windows. */}
  }
  show(field:Field){return !this.hidden.has(field);}
  choose(root:HTMLElement,signal:AbortSignal,redraw:()=>void){
    if(root.querySelector('[data-list-fields]'))return;
    const dialog=this.doc.createElement('dialog');
    dialog.dataset.taskWindow='';dialog.dataset.listFields='';
    dialog.setAttribute('aria-label','显示内容');
    dialog.innerHTML='<div class="to-dialog-heading"><strong>显示内容</strong><button type="button" class="to-dismiss" data-dismiss aria-label="关闭">'+dismissIcon+'</button></div>'+
      '<p>任务列表、分区与收集箱共用。任务名称始终显示。</p><div class="to-fields">'+
      fields.map(field=>'<label><input type="checkbox" data-field="'+field+'"'+(this.show(field)?' checked':'')+'>'+labels[field]+'</label>').join('')+
      '</div><footer><button type="button" data-defaults>恢复默认</button><button type="button" data-dismiss>取消</button><button type="button" class="to-primary" data-apply>应用</button></footer>';
    root.append(dialog);
    const boxes=dialog.querySelectorAll<HTMLInputElement>('[data-field]');
    const close=()=>{signal.removeEventListener('abort',close);release();};
    const release=showTaskWindow(dialog,boxes[0],close,()=>false);
    signal.addEventListener('abort',close,{once:true});
    dialog.onchange=e=>e.stopPropagation();
    dialog.onclick=e=>{
      e.stopPropagation();
      const button=(e.target as HTMLElement).closest('button');
      if(!button)return;
      if(button.hasAttribute('data-defaults')){for(const field of boxes)field.checked=true;return;}
      close();
      if(!button.hasAttribute('data-apply'))return;
      this.hidden=new Set(fields.filter((_,i)=>!boxes[i].checked));
      try{this.doc.defaultView?.localStorage.setItem(this.key,JSON.stringify([...this.hidden]));}catch{/* Retain this view's preferences. */}
      redraw();
    };
  }
}
