import {categoryName} from '../category.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {categoryTint} from './task-tint.ts';
import {showProjectDialog} from './viewport.ts';

export function editWorkTags(trigger:HTMLButtonElement,title:string,current:readonly string[],suggestions:Iterable<string>|undefined,
    save:(next:string[])=>Promise<HTMLElement|null|undefined>,manage?:()=>void){
  const doc=trigger.ownerDocument,dialog=doc.createElement('dialog');
  dialog.className='sac-group-dialog sac-tags-dialog';
  dialog.setAttribute('aria-label','项目标签');
  dialog.innerHTML=`<form>
    <h3>项目标签</h3><p></p>
    <div data-chosen class="sac-group-choices" role="group" aria-label="已选标签"></div>
    <input data-tag-search maxlength="24" autocomplete="off" aria-label="搜索或新建标签" placeholder="搜索或新建标签，回车添加">
    <div data-suggest class="sac-group-choices" role="group" aria-label="可选标签"></div>
    <div role="alert"></div>
    <footer>${manage?'<button type="button" data-manage-tags>管理标签</button>':''}<button type="button" data-cancel>取消</button><button type="submit">保存</button></footer>
  </form>`;
  const form=dialog.querySelector('form')!;
  form.querySelector('p')!.textContent=suggestions?title:title+' · 暂时无法读取建议，可直接输入标签。';
  const field=form.querySelector('input')!,error=form.querySelector<HTMLElement>('[role=alert]')!;
  const chosen=form.querySelector<HTMLElement>('[data-chosen]')!,options=form.querySelector<HTMLElement>('[data-suggest]')!;
  const selected=new Set(current),names=new Set(suggestions);
  let busy=false;
  const close=(focus:HTMLElement|null=trigger)=>{
    if(dialog.open)dialog.close?.();
    dialog.remove();
    if(focus?.isConnected)focus.focus({preventScroll:true});
  };
  function chip(name:string,remove=false){
    const b=doc.createElement('button');
    b.type='button';b.dataset.projectTag=name;
    b.style.setProperty('--hwb-category',categoryTint(name));
    b.textContent=remove?name+' ×':(names.has(name)?'':'+ ')+name;
    b.setAttribute('aria-label',(remove?'仅移除本项目的标签 ':'添加标签 ')+name);
    return b;
  }
  function suggest(){
    error.textContent='';
    const fragment=doc.createDocumentFragment();
    try{
      const query=categoryName(field.value),lower=query.toLocaleLowerCase();
      if(query&&!selected.has(query))fragment.append(chip(query));
      for(const name of names){
        if(fragment.childElementCount>=24)break;
        if(!selected.has(name)&&name!==query&&name.toLocaleLowerCase().includes(lower))fragment.append(chip(name));
      }
    }catch{error.textContent='请换一个标签名称。';}
    options.replaceChildren(fragment);
  }
  function change(name:string,remove=false){
    if(remove)selected.delete(name);
    else if(name){names.add(name);selected.add(name);}
    chosen.replaceChildren(...Array.from(selected,text=>chip(text,true)));
    field.value='';suggest();field.focus();
  }
  function accept(){
    try{
      const name=categoryName(field.value);
      if(name)change(name);
      return true;
    }catch{error.textContent='请换一个标签名称。';return false;}
  }
  form.onclick=e=>{
    e.stopPropagation();
    const b=(e.target as Element).closest('button');
    if(!b||busy)return;
    if(b.dataset.projectTag)change(b.dataset.projectTag,chosen.contains(b));
    else if(b.hasAttribute('data-manage-tags')&&manage){
      if(field.value.trim()||selected.size!==current.length||current.some(n=>!selected.has(n))){
        error.textContent='请先保存或取消本项目的标签修改。';return;
      }
      close();manage();
    }
    else if(b.hasAttribute('data-cancel'))close();
  };
  field.oninput=suggest;
  field.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing&&!busy){e.preventDefault();accept();}
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(busy||!accept())return;
    const next=[...selected];
    if(next.length===current.length&&next.every((tag,i)=>tag===current[i])){close();return;}
    busy=true;form.inert=true;
    try{close(await save(next)??null);}
    catch(err){
      error.textContent=err instanceof Error?err.message:'项目标签保存失败，请重试。';
      form.inert=false;busy=false;field.focus();
    }
  };
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
  dialog.onkeydown=e=>{e.stopPropagation();if(!e.isComposing)trapDialogKey(e,dialog,busy,close);};
  trigger.closest('.sac-page-inner')!.append(dialog);
  showProjectDialog(dialog);change('');
}
