import {showProjectDialog} from './viewport.ts';
import {bindDates} from './date-menu.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {normalizePeriod,type WorkPeriod} from './work-period.ts';

// Creation and changes use the same inclusive local dates. A blank side
// means no boundary, never an implicit "today" or an implicit deadline.
export const periodFields=`<div class="sac-period-fields">
  <label>开始日期<input type="date" name="periodStart"></label>
  <label>截止日期<input type="date" name="periodEnd"></label>
</div>`;
const field=(root:HTMLElement,side:'Start'|'End')=>root.querySelector<HTMLInputElement>('[name=period'+side+']')!;
export function fillPeriod(root:HTMLElement,period?:WorkPeriod){
  bindDates(root);
  field(root,'Start').value=period?.start??'';
  field(root,'End').value=period?.end??'';
}
export function readPeriodFields(root:HTMLElement){
  const start=field(root,'Start'),end=field(root,'End');
  const invalid=[start,end].find(input=>input.validity.badInput);
  if(invalid){invalid.focus();throw Error('请填写完整日期，或将日期留空。');}
  try{return normalizePeriod({start:start.value,end:end.value});}
  catch(error){end.focus();throw error;}
}
export function editPeriod(trigger:HTMLButtonElement,title:string,period:WorkPeriod|undefined,
    save:(next:WorkPeriod|undefined)=>Promise<HTMLElement|null|undefined>){
  const dialog=trigger.ownerDocument.createElement('dialog');
  dialog.className='sac-group-dialog sac-period-dialog';
  dialog.setAttribute('aria-label','项目计划周期');
  dialog.innerHTML=`<form novalidate>
    <h3>计划周期</h3><p></p>${periodFields}
    <small>日期可留空。修改周期不会更改任务时间。</small>
    <div role="alert"></div>
    <footer><button type="button" data-remove>清空日期</button><button type="button" data-cancel>取消</button>
      <button type="submit" data-page-action="save-period">保存</button></footer>
  </form>`;
  const form=dialog.querySelector('form')!;
  dialog.querySelector('p')!.textContent=title;
  const error=dialog.querySelector<HTMLElement>('[role=alert]')!;
  fillPeriod(form,period);
  let busy=false;
  const close=(target?:HTMLElement|null)=>{
    if(dialog.open)dialog.close?.();
    dialog.remove();
    (target??trigger).focus({preventScroll:true});
  };
  form.onclick=event=>event.stopPropagation();
  form.oninput=()=>{error.textContent='';};
  form.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=()=>{if(!busy)close();};
  form.querySelector<HTMLButtonElement>('[data-remove]')!.onclick=()=>{
    if(!busy){fillPeriod(form);error.textContent='';field(form,'Start').focus();}
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy)return;
    try{
      const next=readPeriodFields(form);
      if(next?.start===period?.start&&next?.end===period?.end){close();return;}
      busy=true;form.inert=true;
      const target=await save(next);
      close(target);
    }catch(err){
      error.textContent=err instanceof Error?err.message:'周期保存失败，请刷新后核对。';
      form.inert=false;busy=false;
    }
  };
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
  dialog.onkeydown=e=>{if(!e.isComposing)trapDialogKey(e,dialog,busy,close);};
  trigger.closest('.sac-page-inner')!.append(dialog);
  showProjectDialog(dialog);
  field(form,'Start').focus();
}

export const periodStyles=`
.sac-period-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(138px,100%),1fr));gap:10px}
.sac-period-fields label{display:grid;gap:5px;font-size:13px;color:var(--hwb-label);min-width:0}
.sac-period-fields input{min-width:0;width:100%;box-sizing:border-box;font-variant-numeric:tabular-nums}
`;
