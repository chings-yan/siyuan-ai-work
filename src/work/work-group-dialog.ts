import {showProjectDialog} from './viewport.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {groupName,groupSuggestions} from './work-group.ts';

export function chooseWorkGroup(trigger:HTMLButtonElement,title:string,value:string|undefined,names:readonly string[],
    save:(next:string)=>Promise<HTMLElement|null|undefined>){
  const doc=trigger.ownerDocument;
  const dialog=doc.createElement('dialog');
  dialog.className='sac-group-dialog';
  dialog.setAttribute('aria-label','项目分组');
  dialog.innerHTML=`<form>
    <h3>项目分组</h3><p></p>
    <input data-work-group-input aria-label="分组名称" placeholder="输入新分组，或从下方选择" maxlength="24" autocomplete="off">
    <div class="sac-group-choices" role="group" aria-label="可选分组"></div>
    <div role="alert"></div>
    <footer><button type="button" data-remove>移出分组</button><button type="button" data-cancel>取消</button><button type="submit">保存</button></footer>
  </form>`;
  const form=dialog.querySelector('form')!;
  const field=dialog.querySelector('input')!;
  const choices=dialog.querySelector<HTMLElement>('.sac-group-choices')!;
  const error=dialog.querySelector<HTMLElement>('[role=alert]')!;
  const clear=dialog.querySelector<HTMLButtonElement>('[data-remove]')!;
  dialog.querySelector('p')!.textContent=title;
  field.value=value??'';
  clear.hidden=!value;
  let busy=false;
  const close=()=>{
    if(dialog.open)dialog.close?.();
    dialog.remove();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  const paint=()=>{
    const text=field.value.trim();
    const rows=new Set([...names,...groupSuggestions]);
    const fragment=doc.createDocumentFragment();
    // Only mount a short list, even if every work was given its own group.
    for(const name of rows){
      if(text&&text!==value&&!name.toLocaleLowerCase().includes(text.toLocaleLowerCase()))continue;
      const option=doc.createElement('button');
      option.type='button';option.textContent=name;option.setAttribute('aria-pressed',String(text===name));
      fragment.append(option);
      if(fragment.childElementCount===24)break;
    }
    choices.replaceChildren(fragment);
  };
  const commit=async (raw:string)=>{
    if(busy)return;
    try{
      const next=groupName(raw);
      if(next===(value??'')){close();return;}
      busy=true;form.inert=true;
      const focus=await save(next);
      close();
      if(focus?.isConnected)focus.focus({preventScroll:true});
    }catch(e){
      error.textContent=e instanceof Error?e.message:'分组保存失败，请重试。';
      form.inert=false;busy=false;field.focus();
    }
  };
  field.oninput=()=>{error.textContent='';paint();};
  field.onkeydown=choices.onkeydown=e=>{
    if(e.isComposing||busy||e.altKey||e.ctrlKey||e.metaKey)return;
    const fromField=e.target===field;
    if(fromField&&!['ArrowDown','ArrowUp'].includes(e.key))return;
    const forward=e.key==='ArrowDown'||e.key==='ArrowRight';
    if(!forward&&e.key!=='ArrowUp'&&e.key!=='ArrowLeft')return;
    const items=choices.querySelectorAll('button');
    if(!items.length)return;
    e.stopPropagation();e.preventDefault();
    const index=fromField?(forward?0:items.length-1):Array.from(items).indexOf(e.target as HTMLButtonElement)+(forward?1:-1);
    (items[index]??field).focus();
  };
  choices.addEventListener('click',e=>{
    if(busy)return;
    const option=(e.target as Element).closest('button');
    if(option)void commit(option.textContent??'');
  });
  form.onsubmit=e=>{e.preventDefault();void commit(field.value);};
  clear.onclick=()=>void commit('');
  dialog.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick=()=>{if(!busy)close();};
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
  dialog.onkeydown=e=>{if(!e.isComposing)trapDialogKey(e,dialog,busy,close);};
  paint();
  trigger.closest('.sac-page-inner')!.append(dialog);
  showProjectDialog(dialog);
  field.focus();field.select();
}
