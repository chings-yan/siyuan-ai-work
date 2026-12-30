import {showProjectDialog} from './viewport.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {automaticColor,validColor,type ProjectColors} from './project-color.ts';

export const palette=[
  ['珊瑚红','#db5555'],['橙色','#de7937'],['金色','#b78a24'],['草绿','#7d9a34'],
  ['翠绿','#369763'],['青色','#208f90'],['天蓝','#358fc3'],['蓝色','#4779df'],
  ['靛蓝','#685cda'],['紫色','#9f5dca'],['玫红','#ca548d'],['石墨灰','#778494']
] as const;

export function chooseProjectColor(trigger:HTMLButtonElement,id:string,title:string,colors:ProjectColors,current:()=>boolean){
  const host=trigger.closest('.sac-page-inner');
  if(!host||host.querySelector('[data-project-palette]'))return;
  const dialog=trigger.ownerDocument.createElement('dialog');
  dialog.className='sac-group-dialog';
  dialog.dataset.projectPalette='';
  dialog.setAttribute('aria-label','项目颜色');
  dialog.innerHTML=`<form novalidate>
    <h3>项目颜色</h3><p></p>
    <fieldset disabled>
      <div class="sac-swatches">${palette.map(([name,hex])=>`<button type="button" data-swatch="${hex}" title="${name}" aria-label="${name}" style="--swatch:${hex}"></button>`).join('')}</div>
      <div class="sac-custom-color"><label>自选颜色<input type="color" aria-label="选取颜色"></label>
        <input data-custom-hex aria-label="自定义色值" placeholder="#4779df" spellcheck="false" autocomplete="off">
        <button type="submit">应用</button></div>
    </fieldset>
    <div role="alert"></div>
    <footer><button type="button" data-color-auto disabled style="--swatch:${automaticColor(id)}">恢复自动</button><button type="button" data-cancel>取消</button></footer>
  </form>`;
  dialog.querySelector('p')!.textContent=title;
  const form=dialog.querySelector('form')!;
  const fieldset=form.querySelector('fieldset')!;
  const error=form.querySelector<HTMLElement>('[role=alert]')!;
  const picker=form.querySelector<HTMLInputElement>('[type=color]')!;
  const hex=form.querySelector<HTMLInputElement>('[data-custom-hex]')!;
  const auto=form.querySelector<HTMLButtonElement>('[data-color-auto]')!;
  const cancel=form.querySelector<HTMLButtonElement>('[data-cancel]')!;
  let original:string|undefined,busy=false;
  const live=()=>dialog.isConnected&&current();
  const close=()=>{
    if(dialog.open)dialog.close?.();
    dialog.remove();
    if(current())trigger.focus({preventScroll:true});
  };
  const save=async(value?:string)=>{
    if(busy||fieldset.disabled||!live())return;
    if(value!==undefined&&!validColor(value)){
      error.textContent='请选择颜色，或输入六位色值，如 #4779df。';
      hex.focus();return;
    }
    if(value===original){close();return;}
    busy=true;form.inert=true;
    try{
      await colors.set(id,value,original,live);
      close();
    }catch{
      busy=false;form.inert=false;
      error.textContent='未能保存项目颜色，请重新打开后再试。';
      cancel.focus();
    }
  };
  form.onsubmit=e=>{e.preventDefault();void save(hex.value.trim().toLowerCase());};
  form.onclick=e=>{
    const value=(e.target as HTMLElement).closest<HTMLElement>('[data-swatch]')?.dataset.swatch;
    if(value)void save(value);
  };
  picker.oninput=()=>{hex.value=picker.value;error.textContent='';};
  hex.oninput=()=>{error.textContent='';if(validColor(hex.value.trim()))picker.value=hex.value.trim();};
  auto.onclick=()=>void save();
  cancel.onclick=()=>{if(!busy)close();};
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
  dialog.onkeydown=e=>{if(!e.isComposing)trapDialogKey(e,dialog,busy,close);};
  host.append(dialog);
  showProjectDialog(dialog);
  cancel.focus();
  void colors.get(id).then(color=>{
    if(!live())return;
    original=color;
    picker.value=hex.value=color??palette[7][1];
    fieldset.disabled=false;auto.disabled=!color;
    for(const el of form.querySelectorAll<HTMLButtonElement>('[data-swatch]'))el.setAttribute('aria-pressed',String(el.dataset.swatch===color));
    if(trigger.ownerDocument.activeElement===cancel)(form.querySelector<HTMLElement>('[aria-pressed=true]')??form.querySelector<HTMLElement>('[data-swatch]'))?.focus();
  },()=>{if(live())error.textContent='暂时无法读取项目颜色，请稍后再试。';});
}
