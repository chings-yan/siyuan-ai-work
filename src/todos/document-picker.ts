import type {Notebook} from '../work/create.ts';
import type {DocumentChoice,TaskDocuments} from './documents.ts';
import type {NativeTodo} from './types.ts';

export const documentField='<div data-task-documents><label>关联文档<input data-document-query type="search" maxlength="100" autocomplete="off" aria-label="搜索文档标题" placeholder="搜索文档标题"></label>'+
  '<div data-document-results aria-live="polite"></div><div data-document-linked></div><small role="status"></small></div>';
export const linkWarning='任务已保存，文档关联未全部确认，请重新打开任务核对。';

// Lives only while a single task is open. Searches never touch the task draft.
export class DocumentPicker{
  private readonly root:HTMLElement;
  private readonly input:HTMLInputElement;
  private readonly results:HTMLElement;
  private readonly linked:HTMLElement;
  private readonly status:HTMLElement;
  private readonly original=new Map<string,DocumentChoice>();
  private readonly pending=new Map<string,DocumentChoice|null>();
  private more=false;
  private offset=0;
  private books?:Promise<Notebook[]>;
  private timer?:ReturnType<typeof setTimeout>;
  private generation=0;
  private disposed=false;
  onOpened?:()=>void;
  constructor(private readonly form:HTMLFormElement,private readonly api:TaskDocuments,private readonly task:NativeTodo){
    this.root=form.querySelector('[data-task-documents]')!;
    this.input=this.root.querySelector('[data-document-query]')!;
    this.results=this.root.querySelector('[data-document-results]')!;
    this.linked=this.root.querySelector('[data-document-linked]')!;
    this.status=this.root.querySelector('small')!;
    // Some hosts commit IME text without a final non-composing input event.
    // Use the same timer for both paths so a commit issues only one query.
    this.input.addEventListener('compositionend',this.queue);
    this.input.oninput=e=>{
      e.stopPropagation();
      if((e as InputEvent).isComposing)this.clear();
      else this.queue();
    };
    this.input.onchange=e=>e.stopPropagation();
    this.root.onkeydown=e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'&&(this.input.value||this.results.childElementCount)){
        e.preventDefault();e.stopPropagation();this.reset();return;
      }
      if(e.target===this.input&&e.key==='Enter'){
        e.preventDefault();e.stopPropagation();void this.search();return;
      }
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      const targets=[this.input,...this.results.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const i=targets.indexOf(e.target as HTMLInputElement);
      if(i<0||targets.length===1)return;
      e.preventDefault();e.stopPropagation();
      targets[(i+(e.key==='ArrowDown'?1:-1)+targets.length)%targets.length].focus();
    };
    void this.load();
  }
  private current=()=>!this.disposed&&this.form.isConnected;
  get dirty(){return !!this.pending.size;}
  private clear(){
    clearTimeout(this.timer);this.generation++;
    this.results.replaceChildren();
  }
  private queue=()=>{
    this.clear();
    if(!this.input.value.trim()||!this.current())return;
    this.hint('正在查找…');
    this.timer=setTimeout(()=>void this.search(),220);
  };
  private reset(){
    this.clear();this.input.value='';this.input.focus();
  }
  private button(host:HTMLElement,text:string,fn:()=>void){
    const b=host.ownerDocument.createElement('button');
    b.type='button';b.textContent=text;b.onclick=fn;host.append(b);return b;
  }
  private hint(message:string){
    const span=this.results.ownerDocument.createElement('small');
    span.textContent=message;this.results.replaceChildren(span);
  }
  private async search(){
    this.clear();
    const term=this.input.value.trim(),generation=this.generation;
    const fresh=()=>generation===this.generation&&this.current();
    if(!term||!fresh())return;
    this.hint('正在查找…');
    try{
      this.books??=this.api.notebooks().catch(error=>{this.books=undefined;throw error;});
      const matches=await this.api.search(this.task,term,fresh,await this.books);
      if(!fresh())return;
      if(!matches.length){this.hint('没有找到匹配的文档');return;}
      this.results.replaceChildren();
      for(const doc of matches){
        const selected=this.pending.has(doc.id)?!!this.pending.get(doc.id):this.original.has(doc.id);
        const b=this.button(this.results,'',()=>{this.stage(doc,true);this.reset();});
        const name=b.ownerDocument.createElement('span'),action=b.ownerDocument.createElement('small');
        name.textContent=doc.title+(doc.book?' · '+doc.book:'');b.title=name.textContent;
        b.dataset.documentAdd=doc.id;b.disabled=selected;
        action.textContent=selected?'已关联':'关联';b.append(name,action);
      }
    }catch{if(fresh())this.hint('暂时无法搜索文档，请按回车重试。');}
  }
  private async load(){
    try{
      const page=await this.api.list(this.task,this.offset,this.current);
      if(!this.current())return;
      for(const doc of page.rows){
        this.original.set(doc.id,doc);
        if(this.pending.get(doc.id))this.pending.delete(doc.id);
      }
      this.more=page.more;this.offset=page.next;this.render();
    }catch{
      if(!this.current())return;
      this.more=true;this.render();this.status.textContent='暂时无法读取关联，可重试。';
    }
  }
  private stage(doc:DocumentChoice,add:boolean){
    if(this.original.has(doc.id)===add)this.pending.delete(doc.id);
    else this.pending.set(doc.id,add?doc:null);
    this.clear();this.render();
  }
  private render(){
    this.linked.replaceChildren();
    const shown=new Map(this.original);
    for(const [id,doc] of this.pending)if(doc)shown.set(id,doc);else shown.delete(id);
    for(const doc of shown.values()){
      const row=this.linked.ownerDocument.createElement('div');
      const open=this.button(row,doc.title,()=>{
        void this.api.open(doc.id,this.current).then(()=>{
          if(this.current()&&!this.dirty&&!this.form.hasAttribute('data-edited'))this.onOpened?.();
        }).catch(()=>{
          if(this.current())this.status.textContent='暂时无法打开这篇文档。';
        });
      });
      open.dataset.documentOpen=doc.id;open.disabled=!!doc.missing;open.title='打开文档 · '+doc.title;
      const remove=this.button(row,'解除关联',()=>{this.stage(doc,false);this.input.focus();});
      remove.dataset.documentRemove=doc.id;remove.setAttribute('aria-label','解除关联 · '+doc.title);
      this.linked.append(row);
    }
    if(this.more){
      const more=this.button(this.linked,'查看更多关联',()=>{more.disabled=true;void this.load();});
    }
    this.status.textContent=this.dirty?'保存后更新关联':'';
  }
  async save(){
    for(const [id,doc] of this.pending){
      await this.api.change(this.task,id,!!doc,this.current);
      if(doc)this.original.set(id,doc);else this.original.delete(id);
      this.pending.delete(id);
    }
    if(this.current())this.render();
  }
  dispose(){this.input.removeEventListener('compositionend',this.queue);this.disposed=true;this.onOpened=undefined;clearTimeout(this.timer);}
}

export function documentCss(root:string){
  const block=root+' [data-task-documents]';
  return `
${block}{min-width:0;display:grid;grid-template-columns:minmax(0,1fr);gap:4px}
${block} label{display:grid;gap:4px;min-width:0}
${block} input[data-document-query]{width:100%;min-width:0;box-sizing:border-box}
${block} :empty:not(input){display:none}
${block} :is([data-document-results],[data-document-linked]){max-height:134px;overflow:auto;overscroll-behavior:contain}
${block} [data-document-results]:not(:empty){border:1px solid var(--hwb-line,var(--line));border-radius:8px;padding:3px}
${block} [data-document-linked]>div,${block} button[data-document-add]{display:flex;align-items:center;gap:6px;width:100%}
${block} button:is([data-document-add],[data-document-open],[data-document-remove]){min-height:28px;border:none;border-radius:6px;background:transparent;text-align:left;padding:4px 6px;font:inherit;justify-content:space-between;min-width:0}
${block} button span,${block} button[data-document-open]{display:block;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--hwb-ink,var(--ink))}
${block} button[data-document-open],${block} button[data-document-add] small{color:var(--hwb-link,var(--to-accent))}
${block} small,${block} button[data-document-remove]{font-size:12px;color:var(--hwb-label,var(--hint));flex:none}
${block} button:enabled:hover{background:var(--hwb-wash,color-mix(in srgb,currentColor 6%,transparent))}
`;
}
