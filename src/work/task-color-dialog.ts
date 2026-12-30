import {categoryName} from '../category.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {showProjectDialog} from './viewport.ts';
import {validColor} from './project-color.ts';
import {palette} from './project-color-dialog.ts';
import {categoryDefault,defaultCategories} from './task-tint.ts';
import {colorModes,type ColorMode,type TaskColors,type TaskPalette} from './task-color.ts';
import {paletteCss} from './task-color-styles.ts';

export const colorButton='<button type="button" data-color-settings title="任务配色与分类颜色" aria-label="任务配色" aria-haspopup="dialog">'+
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" width="16" height="16">'+
  '<path d="M12 3a9 9 0 1 0 0 18c1.8 0 2.5-1.4 1.8-2.8-1-1.9 0-3.2 1.6-3.2H18c5.9 0 3.2-12-6-12Z"/>'+
  '<circle cx="7" cy="12" r=".8"/><circle cx="10" cy="8" r=".8"/><circle cx="15" cy="8" r=".8"/></svg><span>配色</span></button>';
const help={
  smart:'优先使用项目色。没有项目时使用分类色。',
  project:'只看项目颜色。未分配项目的任务显示灰色。',
  category:'跨项目使用同一分类色。未分类的任务显示灰色。'
};

// Use the already-populated filter as the source of suggestions. No extra
// journal access, even for a calendar containing thousands of appointments.
export function bindColorButton(host:HTMLElement,store?:TaskColors){
  const trigger=host.querySelector<HTMLButtonElement>('[data-color-settings]');
  if(!trigger||!store)return;
  trigger.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    const filter=host.querySelector<HTMLSelectElement>('[data-plan-category],[data-category-filter],[data-agenda-category]');
    const names=filter?Array.from(filter.options,o=>o.value).filter(n=>n&&n!=='*'):[];
    openTaskColors(trigger,store,names,filter?.value);
  };
}

export function openTaskColors(trigger:HTMLElement,store:TaskColors,names:readonly string[],initial?:string){
  const host=trigger.closest<HTMLElement>('[data-hermes-plugin]');
  if(!host||host.querySelector('[data-task-palette]'))return;
  const doc=host.ownerDocument,dialog=doc.createElement('dialog');
  dialog.setAttribute('aria-label','任务配色');
  dialog.dataset.taskPalette='';
  dialog.innerHTML=`<style>${paletteCss}</style>
    <div class="tc-top"><strong>任务配色</strong><button type="button" data-dismiss aria-label="关闭任务配色">×</button></div>
    <fieldset disabled>
      <div class="tc-modes" role="group" aria-label="配色方式">${Object.entries(colorModes).map(([id,name])=>
        '<button type="button" data-color-mode="'+id+'">'+name+'</button>').join('')}</div>
      <div class="tc-hint" aria-live="polite"></div>
      <div class="tc-top"><b>分类颜色</b><input data-find-tag type="search" placeholder="查找或新建分类" maxlength="24" aria-label="查找或新建分类"></div>
      <div class="tc-tags" role="group" aria-label="选择分类"></div>
      <div class="tc-top"><b data-tag-title></b><button type="button" data-auto>恢复默认</button></div>
      <div class="tc-swatches">${palette.map(([label,value])=>'<button type="button" title="'+label+'" aria-label="'+label+'" data-tint="'+value+'" style="--tc-color:'+value+'"></button>').join('')}</div>
      <div class="tc-custom"><label>自选颜色<input type="color" aria-label="选择分类颜色"></label>
        <input data-hex maxlength="7" aria-label="分类色值" placeholder="#4779df" spellcheck="false" autocomplete="off"></div>
    </fieldset>
    <div role="alert"></div>
    <div class="tc-footer"><button type="button" data-dismiss>取消</button><button type="button" data-save disabled>保存</button></div>`;
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!;
  const group=get<HTMLFieldSetElement>('fieldset'),tags=get('.tc-tags'),error=get('[role=alert]');
  const find=get<HTMLInputElement>('[data-find-tag]'),hex=get<HTMLInputElement>('[data-hex]'),picker=get<HTMLInputElement>('[type=color]');
  const save=get<HTMLButtonElement>('[data-save]'),auto=get<HTMLButtonElement>('[data-auto]');
  let original:TaskPalette,mode:ColorMode,selected='',busy=false;
  const edits=new Map<string,string|undefined>();
  const all=new Set<string>();
  const live=()=>dialog.isConnected;
  const close=()=>{
    if(busy)return;
    dialog.close?.();dialog.remove();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  const value=(name:string)=>edits.has(name)?edits.get(name):original.colors.get(name);
  const color=(name:string)=>value(name)??categoryDefault(name);
  function showMode(next:ColorMode){
    mode=next;
    get('.tc-hint').textContent=help[mode];
    for(const el of dialog.querySelectorAll<HTMLElement>('[data-color-mode]'))
      el.setAttribute('aria-pressed',String(el.dataset.colorMode===mode));
  }
  function showTags(){
    const query=categoryName(find.value);
    const lower=query.toLocaleLowerCase();
    const fragment=doc.createDocumentFragment();
    function add(name:string){
      const b=doc.createElement('button');
      b.type='button';b.dataset.tag=name;b.title=name;
      b.textContent=(all.has(name)?'':'+ ')+name;
      b.setAttribute('aria-pressed',String(selected===name));
      b.style.setProperty('--tc-color',color(name));fragment.append(b);
    }
    if(!query)add(selected);
    for(const name of all){
      if(fragment.childElementCount>=24)break;
      if(query?name.toLocaleLowerCase().includes(lower):name!==selected)add(name);
    }
    if(query&&!all.has(query))add(query);
    tags.replaceChildren(fragment);
  }
  function display(){
    const tint=color(selected);
    get('[data-tag-title]').textContent=selected;
    get('[data-tag-title]').style.setProperty('--tc-color',tint);
    auto.disabled=!value(selected);
    picker.value=tint;
    if(doc.activeElement!==hex)hex.value=tint;
    for(const el of dialog.querySelectorAll<HTMLElement>('[data-tint]'))
      el.setAttribute('aria-pressed',String(el.dataset.tint===tint));
    for(const el of tags.querySelectorAll<HTMLElement>('[data-tag]'))
      el.style.setProperty('--tc-color',color(el.dataset.tag!));
  }
  function change(next?:string){
    if(next===original.colors.get(selected))edits.delete(selected);
    else edits.set(selected,next);
    display();error.textContent='';
  }
  function select(name:string){
    selected=name;find.value='';
    if(!all.has(name)){all.add(name);edits.set(name,categoryDefault(name));}
    showTags();display();error.textContent='';
    tags.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
    tags.scrollTop=0;
  }
  function validHex(){
    if(validColor(hex.value.trim()))return true;
    error.textContent='请输入六位色值，如 #4779df。';hex.focus();return false;
  }
  async function submit(){
    if(busy||save.disabled||!validHex())return;
    if(!edits.size&&mode===original.mode){close();return;}
    busy=true;group.disabled=save.disabled=true;
    try{
      await store.save(original,mode,edits,live);
      busy=false;close();
    }catch{
      busy=false;group.disabled=save.disabled=false;
      error.textContent='配色未保存，请重新打开后再试。';
    }
  }
  find.oninput=()=>{
    try{showTags();error.textContent='';}catch{tags.replaceChildren();error.textContent='请换一个分类名称。';}
  };
  picker.oninput=()=>change(picker.value);
  hex.oninput=()=>{const v=hex.value.trim().toLowerCase();if(validColor(v))change(v);};
  dialog.onclick=e=>{
    e.stopPropagation();
    const b=(e.target as Element).closest<HTMLButtonElement>('button');
    if(!b||busy)return;
    const d=b.dataset;
    if('dismiss' in d)close();
    else if(d.colorMode)showMode(d.colorMode as ColorMode);
    else if(d.tag&&validHex())select(d.tag);
    else if(d.tint)change(d.tint);
    else if('auto' in d)change();
    else if('save' in d)void submit();
  };
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing)return;
    if(e.key==='Enter'&&e.target===find){
      e.preventDefault();
      const matches=[...tags.querySelectorAll<HTMLButtonElement>('[data-tag]')];
      (matches.find(b=>b.dataset.tag===find.value.trim())??matches[0])?.click();
    }else if(e.key==='Enter'&&e.target===hex){e.preventDefault();void submit();}
    else trapDialogKey(e,dialog,busy,close);
  };
  dialog.oncancel=e=>{e.preventDefault();e.stopPropagation();close();};
  host.append(dialog);showProjectDialog(dialog);
  get('[data-dismiss]').focus();
  void store.read().then(prefs=>{
    if(!live()){close();return;}
    original=prefs;
    for(const source of [names,prefs.colors.keys(),defaultCategories])for(const name of source)all.add(name);
    selected=initial&&all.has(initial)?initial:all.values().next().value!;
    showMode(prefs.mode);showTags();display();group.disabled=save.disabled=false;
    get('.tc-modes [aria-pressed=true]').focus();
  }).catch(()=>{error.textContent='无法读取任务配色，请稍后重试。';});
}
