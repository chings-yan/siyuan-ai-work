import {categoryInput,categoryName} from '../category.ts';
import {isValidDocumentRootId as validId} from '../core.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import {taskLabels} from './labels.ts';
import {readSchedule,scheduleInputs} from './schedule-inputs.ts';
import {focusTimeError,timeFields,timeFieldValues} from './time-fields.ts';
import {timingError} from './timing.ts';

// The list reuses its existing quick-entry row and mounts the longer fields
// only when expanded. Calendar supplies its all-day and midnight controls.
export const createNote=()=>'<label class="to-note">备注<textarea name="note" maxlength="500" rows="2" placeholder="选填，仅显示在工作台"></textarea></label>';
export const createSchedule=(extra='')=>scheduleInputs({},true)+extra+timeFields();

export function taskCreateFields(owner:string,parts:{
  title?:string;category?:string;schedule?:string;more?:string;defer?:boolean;
}={}){
  const title=parts.title??'<div class="plan-pair"><label>'+taskLabels.name+
    '<input name="title" maxlength="500" placeholder="要做什么？" autocomplete="off" required></label>'+
    '<label class="plan-check plan-star"><input name="important" type="checkbox">重要</label></div>';
  return title+
    '<div data-assignment class="plan-pair">'+owner+
    '<label data-add-category>任务标签'+categoryInput('category',parts.category)+'</label>'+(parts.more??'')+'</div>'+
    (parts.defer?'<div data-add-schedule hidden></div><div data-add-note hidden></div>':
      '<div data-add-schedule>'+(parts.schedule??createSchedule())+'</div><div data-add-note>'+createNote()+'</div>');
}

export const createActions=(cancel:string,submit='')=>
  '<button type="button" data-task-cancel '+cancel+'>取消</button><button type="submit" data-task-submit '+submit+'>添加</button>';

// Project and child editors share validation with the task list. An empty
// deadline is explicit so a plan can never turn into a legacy deadline.
export function creationDetails(form:HTMLFormElement){
  const field=(name:string)=>form.elements.namedItem(name) as HTMLInputElement;
  const schedule=readSchedule(form);
  const category=categoryName(field('category').value);
  const note=field('note').value.trim();
  try{
    const timing=timeFieldValues(form);
    const error=timingError({...schedule,...timing});
    if(error)throw Error(error);
    return {...schedule,...timing,category:category||undefined,important:field('important').checked,note:note||undefined};
  }catch(error){
    focusTimeError(form);
    throw error;
  }
}

export function appendTaskView(host:HTMLElement,id:string,open:(id:string)=>void|Promise<void>){
  if(!validId(id))return;
  const button=host.ownerDocument.createElement('button');
  button.type='button';button.dataset.viewTask=id;button.textContent='查看任务';
  button.onclick=async e=>{
    e.stopPropagation();
    if(button.ariaBusy==='true'||!button.isConnected)return;
    // Keep keyboard focus while suppressing further activations.
    button.ariaBusy='true';button.ariaDisabled='true';button.textContent='查看中…';
    try{await open(id);button.textContent='查看任务';}
    catch{button.textContent='暂时无法查看，请重试';}
    finally{button.removeAttribute('aria-busy');button.removeAttribute('aria-disabled');}
  };
  host.append(button);
  return button;
}

// Quick composers close immediately. Leave just one short-lived receipt per
// installation, without holding the editor DOM or subscribing to task events.
const active=new WeakMap<Document,Map<string,()=>void>>();
export function clearTaskReceipt(doc:Document,name:string){active.get(doc)?.get(name)?.();}
export function showTaskReceipt(doc:Document,name:string,text:string,id:string,open:(id:string)=>Promise<void>){
  clearTaskReceipt(doc,name);
  const win=doc.defaultView;
  if(!win)return;
  const receipts=active.get(doc)??new Map<string,()=>void>();
  active.set(doc,receipts);
  const host=doc.createElement('div'),message=doc.createElement('span'),dismiss=doc.createElement('button');
  markPluginRoot(host,name);
  host.dataset.createReceipt='';host.setAttribute('role','status');
  host.style.cssText='position:fixed;inset:auto 12px 20px;z-index:2147483646;box-sizing:border-box;width:fit-content;max-width:calc(100vw - 24px);margin:auto;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:12px;background:var(--b3-theme-background,Canvas);color:var(--b3-theme-on-background,CanvasText);box-shadow:var(--b3-dialog-shadow,0 4px 24px #0003);font-size:14px;-webkit-app-region:no-drag';
  message.textContent=text;
  message.style.cssText='min-width:0;overflow-wrap:anywhere;max-height:25vh;overflow:auto';
  host.append(message);
  let timer:number|undefined,started=0,remaining=10000;
  let hover=false,focused=false,viewing=false;
  function close(){
    if(receipts.get(name)!==close)return;
    win!.clearTimeout(timer);
    receipts.delete(name);
    host.remove();
  }
  const schedule=()=>{
    if(receipts.get(name)!==close)return;
    if(hover||focused||viewing){
      if(timer===undefined)return;
      win.clearTimeout(timer);timer=undefined;
      remaining=Math.max(0,remaining-Math.max(0,Date.now()-started));
    }else if(timer===undefined){
      started=Date.now();timer=win.setTimeout(close,remaining);
    }
  };
  host.onmouseenter=()=>{hover=true;schedule();};
  host.onmouseleave=()=>{hover=false;schedule();};
  host.addEventListener('focusin',()=>{focused=true;schedule();});
  host.addEventListener('focusout',()=>{focused=false;schedule();});
  host.onkeydown=e=>{
    if(e.key!=='Escape'||e.isComposing)return;
    e.preventDefault();e.stopPropagation();close();
  };
  appendTaskView(host,id,async key=>{
    // On failure leave the same receipt available for retry until dismissed.
    viewing=true;schedule();
    await open(key);close();
  });
  dismiss.type='button';dismiss.ariaLabel='关闭提示';dismiss.textContent='×';dismiss.onclick=close;
  host.append(dismiss);
  for(const button of host.querySelectorAll('button'))
    button.style.cssText='flex:0 1 auto;overflow-wrap:anywhere;border:0;padding:5px 6px;cursor:pointer;background:none;color:var(--b3-theme-primary,AccentColor);font:inherit';
  receipts.set(name,close);
  (doc.activeElement?.closest('dialog[open]')??doc.body).append(host);
  schedule();
}
