import {bindCategory,categoryNames} from '../category.ts';
import type {TaskColors} from '../work/task-color.ts';
import {surfaceTokens} from '../work/surface.ts';
import {createFieldStyles} from './task-create-styles.ts';
import {appendTaskView,createActions,creationDetails,taskCreateFields} from './task-create.ts';
import {touchScheduleInput} from './schedule-inputs.ts';
import {bindTimeFields,refreshTimeFields} from './time-fields.ts';
import {taskLabels,taskReceipt} from './labels.ts';
import type {TodoMeta,TodoService} from './service.ts';
import {UnconfirmedAppend} from './inbox-id.ts';
import {dismissIcon,showTaskWindow} from './task-window.ts';
import type {NativeTodo,WorkGroupScope} from './types.ts';

type ChildOptions={
  host:HTMLElement;
  colors?:TaskColors;
  project?:string;
  view?:(id:string)=>void|Promise<void>;
  group?:WorkGroupScope;
  filter?:string;
  current:()=>boolean;
  verify?:()=>Promise<void>;
  changed:(child:NativeTodo|undefined,dirty:boolean,receipt?:string)=>void;
  removed?:(name:string)=>void;
};

// One short-lived editor, independent of the parent form and its unsaved values.
// Batch the visual refresh until dismissal so Enter can add several siblings.
export function quickChild(trigger:HTMLElement,api:Pick<TodoService,'read'|'add'>,parent:NativeTodo,
    meta:TodoMeta|undefined,options:ChildOptions){
  if(parent.done||!options.current()||options.host.querySelector('[data-quick-child]'))return;
  const doc=trigger.ownerDocument,dialog=doc.createElement('dialog');
  dialog.dataset.quickChild='';
  dialog.setAttribute('aria-label','新建子任务');
  dialog.innerHTML=`<style>
  dialog[data-quick-child]{${surfaceTokens}position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;box-sizing:border-box;width:min(500px,100vw - 24px);
    max-height:calc(100dvh - var(--sac-safe-top,0px) - 24px);overflow:auto;overscroll-behavior:contain;padding:16px 16px 0;border:1px solid var(--hwb-line);border-radius:14px;
    box-shadow:var(--b3-dialog-shadow,0 8px 34px #0002);background:var(--hwb-paper);color:var(--hwb-ink);font:inherit;-webkit-app-region:no-drag}
  [data-quick-child]::backdrop{background:var(--b3-mask-background,#0002)}
  [data-quick-child] .qc-line{display:flex;gap:8px;align-items:center;margin-bottom:10px}
  [data-quick-child] .qc-parent{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;flex:1;font-weight:600}
  [data-quick-child] form .qc-line{margin:0;position:sticky;bottom:0;background:var(--hwb-paper);padding:8px 0 12px}
  [data-quick-child] output{flex:1;min-width:0;font-size:12px;color:var(--hwb-label);overflow-wrap:anywhere;max-height:5em;overflow:auto}
  [data-quick-child] button{cursor:pointer;border:0;border-radius:8px;padding:6px 10px;background:none;color:inherit}
  [data-quick-child] [data-view-task]{color:var(--hwb-link)}
  [data-quick-child] button[type=submit]{background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
  ${createFieldStyles('[data-quick-child] form')}
  </style><div class="qc-line"><span class="qc-parent"></span><button type="button" aria-label="关闭子任务窗口">${dismissIcon}</button></div>
  <form data-task-create aria-label="新建子任务">
    ${taskCreateFields('<div data-create-owner>所属项目<span></span></div>',{category:meta?.category})}
    <div class="qc-line"><output aria-live="polite"></output>${createActions('')}</div></form>`;
  const form=dialog.querySelector('form')!,out=form.querySelector('output')!;
  const input=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  const title=input('title'),tag=input('category');
  const heading=dialog.querySelector<HTMLElement>('.qc-parent')!;
  heading.textContent=heading.title='新建子任务 · '+parent.title;
  const project=meta?.workId?options.project||'父任务所在项目':undefined;
  form.querySelector('[data-create-owner] span')!.textContent=project||taskLabels.unassigned;
  out.textContent='写入父任务下方 · 回车连续添加';
  let busy=false,uncertain=false,dirty=false,last:NativeTodo|undefined,receipt:string|undefined;
  const current=()=>dialog.isConnected&&options.current();
  const known=new Set<string>();
  const suggestions=bindCategory(tag,[],options.colors,name=>{
    known.delete(name);dirty=true;options.removed?.(name);
  });
  void api.read().then(state=>{if(current()){for(const name of categoryNames(state.items,options.group))known.add(name);suggestions([...known]);}}).catch(()=>{});
  const close=()=>{
    if(busy)return;
    release();
    if(options.current())options.changed(last,dirty,receipt);
  };
  dialog.querySelector('button')!.onclick=close;
  form.querySelector<HTMLButtonElement>('[data-task-cancel]')!.onclick=close;
  form.oninput=e=>touchScheduleInput(e.target as HTMLInputElement);
  for(const type of ['click','input','change'])dialog.addEventListener(type,e=>e.stopPropagation());
  form.onsubmit=async e=>{
    e.preventDefault();e.stopPropagation();
    if(busy||uncertain||!current()||!title.value.trim())return;
    try{
      const fields={...creationDetails(form),workId:meta?.workId};
      const {category}=fields;
      busy=true;form.inert=true;out.textContent='正在添加…';
      await options.verify?.();
      if(!current())return;
      const result=await api.add({title:title.value.trim(),parent,fields,parentCurrent:current});
      if(!current())return;
      last=result.task;dirty=true;
      form.reset();tag.value=category??'';
      input('endDay').min='';form.querySelector<HTMLElement>('[data-midnight]')!.hidden=true;
      refreshTimeFields(form);
      const hidden=options.filter!==undefined&&options.filter!==(category??'');
      receipt=result.warning||taskReceipt(project,category)+(hidden?' · 当前筛选未显示':'');
      out.textContent=result.warning||last.title+' · '+receipt;
      if(result.warning)uncertain=true;
      else if(category&&!known.has(category)){known.add(category);suggestions([...known]);}
      if(options.view)appendTaskView(out,last.id,async id=>{
        await options.view!(id);
        if(current()&&last?.id===id&&!title.value)close();
      });
    }catch(err){
      if(err instanceof UnconfirmedAppend)uncertain=dirty=true;
      out.textContent=err instanceof Error?err.message:'添加失败，请重试。';
    }finally{
      const submitted=busy;
      busy=false;form.inert=false;
      form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled=uncertain;
      if(current()&&submitted)(uncertain?dialog.querySelector('button')!:title).focus({preventScroll:true});
    }
  };
  options.host.append(dialog);
  bindTimeFields(form);
  const release=showTaskWindow(dialog,title,close,()=>busy,trigger);
  return release;
}
