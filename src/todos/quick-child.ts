import {bindCategory,categoryInput,categoryName,categoryNames} from '../category.ts';
import type {TaskColors} from '../work/task-color.ts';
import {surfaceTokens} from '../work/surface.ts';
import {bindDates} from '../work/date-menu.ts';
import type {TodoMeta,TodoService} from './service.ts';
import {UnconfirmedAppend} from './inbox-id.ts';
import {dismissIcon,showTaskWindow} from './task-window.ts';
import type {NativeTodo,WorkGroupScope} from './types.ts';

type ChildOptions={
  host:HTMLElement;
  colors?:TaskColors;
  project?:string;
  group?:WorkGroupScope;
  filter?:string;
  current:()=>boolean;
  verify?:()=>Promise<void>;
  changed:(child:NativeTodo|undefined,dirty:boolean)=>void;
  removed?:(name:string)=>void;
};

// One short-lived editor, independent of the parent form and its unsaved values.
// Batch the visual refresh until dismissal so Enter can add several siblings.
export function quickChild(trigger:HTMLElement,api:Pick<TodoService,'read'|'add'>,parent:NativeTodo,
    meta:TodoMeta|undefined,options:ChildOptions){
  if(parent.done||!options.current()||options.host.querySelector('[data-quick-child]'))return;
  const doc=trigger.ownerDocument,win=doc.defaultView!,dialog=doc.createElement('dialog');
  dialog.dataset.quickChild='';
  dialog.setAttribute('aria-label','添加子任务');
  dialog.innerHTML=`<style>
  dialog[data-quick-child]{${surfaceTokens}position:fixed;inset:auto;margin:0;box-sizing:border-box;width:min(440px,100vw - 24px);
    max-height:calc(100vh - var(--sac-safe-top,0px) - 24px);overflow:auto;padding:16px;border:1px solid var(--hwb-line);border-radius:14px;
    box-shadow:0 8px 34px #0002;background:var(--b3-theme-background);color:var(--b3-theme-on-background);font:inherit}
  [data-quick-child]::backdrop{background:#0001}
  [data-quick-child] .qc-line{display:flex;gap:10px;align-items:center}
  [data-quick-child] .qc-parent{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;font-weight:600}
  [data-quick-child] form{display:grid;gap:12px;margin-top:10px}
  [data-quick-child] label,[data-quick-child] output{flex:1;min-width:0;font-size:12px;color:var(--hwb-label);overflow-wrap:anywhere}
  [data-quick-child] input{box-sizing:border-box;width:100%;min-width:0;border-radius:8px;background:var(--hwb-wash);padding:8px;color:inherit;font:inherit;border:0}
  [data-quick-child] .sac-choice{display:flex;width:100%}
  [data-quick-child] form input:focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
  [data-quick-child] form output{max-height:4.5em;overflow:auto}
  [data-quick-child] form .qc-line>label{display:flex;flex-flow:column;align-items:stretch;gap:0}
  [data-quick-child] form .qc-line>label input{width:100%;max-width:none;min-height:34px;margin-top:5px;color:var(--hwb-ink)}
  [data-quick-child] button{cursor:pointer;border:0;border-radius:8px;padding:6px 10px;background:none;color:inherit}
  [data-quick-child] button[type=submit]{background:var(--b3-theme-primary);color:var(--b3-theme-on-primary)}
  </style><div class="qc-line"><span class="qc-parent"></span><button type="button" aria-label="关闭子任务窗口">${dismissIcon}</button></div>
  <form><input name="title" required autocomplete="off" maxlength="500" aria-label="子任务名称" placeholder="子任务名称">
    <div class="qc-line"><label>任务标签${categoryInput('category',meta?.category)}</label><label>计划日期（可选）<input type="date" name="day"></label></div>
    <div class="qc-line"><output aria-live="polite"></output><button type="submit">添加</button></div></form>`;
  const form=dialog.querySelector('form')!,out=form.querySelector('output')!;
  const input=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  const title=input('title'),day=input('day'),tag=input('category');
  const heading=dialog.querySelector<HTMLElement>('.qc-parent')!;
  heading.textContent=heading.title='添加子任务 · '+parent.title;
  const owner=meta?.workId?options.project||'父任务所在项目':'收集箱';
  out.textContent=owner+' · 回车连续添加';
  let busy=false,uncertain=false,dirty=false,last:NativeTodo|undefined;
  const current=()=>dialog.isConnected&&options.current();
  const known=new Set<string>();
  const suggestions=bindCategory(tag,[],options.colors,name=>{
    known.delete(name);dirty=true;options.removed?.(name);
  });
  void api.read().then(state=>{if(current()){for(const name of categoryNames(state.items,options.group))known.add(name);suggestions([...known]);}}).catch(()=>{});
  const close=()=>{
    if(busy)return;
    release();
    if(options.current())options.changed(last,dirty);
  };
  dialog.querySelector('button')!.onclick=close;
  for(const type of ['click','input','change'])dialog.addEventListener(type,e=>e.stopPropagation());
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    if(busy||uncertain||!current()||!title.value.trim())return;
    busy=true;form.inert=true;out.textContent='正在添加…';
    try{
      const category=categoryName(tag.value)||undefined;
      const fields={workId:meta?.workId,category,due:day.value||undefined,deadline:''};
      await options.verify?.();
      if(!current())return;
      const result=await api.add({title:title.value.trim(),parent,fields,parentCurrent:current});
      if(!current())return;
      last=result.task;dirty=true;
      title.value=day.value='';
      if(result.warning){uncertain=true;out.textContent=result.warning;}
      else{
        const hidden=options.filter!==undefined&&options.filter!==(category??'');
        out.textContent='已添加「'+last.title+'」'+(hidden?' · 不符合当前标签筛选':'');
        if(category&&!known.has(category)){known.add(category);suggestions([...known]);}
      }
    }catch(err){
      if(err instanceof UnconfirmedAppend)uncertain=dirty=true;
      out.textContent=err instanceof Error?err.message:'添加失败，请重试。';
    }finally{
      busy=false;form.inert=uncertain;
      if(current())(uncertain?dialog.querySelector('button')!:title).focus({preventScroll:true});
    }
  };
  options.host.append(dialog);
  bindDates(form);
  const release=showTaskWindow(dialog,title,close,()=>busy,trigger);
  const box=trigger.getBoundingClientRect(),height=dialog.offsetHeight;
  const y=box.bottom+height+20<=win.innerHeight?box.bottom+6:box.top-height-6;
  dialog.style.top='max(calc(var(--sac-safe-top,0px) + 12px), min('+y+'px, 100vh - '+(height+12)+'px))';
  dialog.style.left='clamp(12px,'+Math.round(box.left-40)+'px, 100vw - '+(dialog.offsetWidth+12)+'px)';
  return release;
}
