import {categoryName} from '../category.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {showProjectDialog} from './viewport.ts';
import {validColor} from './project-color.ts';
import {palette} from './project-color-dialog.ts';
import {categoryDefault,defaultCategories} from './task-tint.ts';
import {colorModes,type ColorMode,type TaskColors,type TaskPalette} from './task-color.ts';
import {paletteCss} from './task-color-styles.ts';

export const colorButton='<button type="button" data-color-settings title="标签与配色（项目、任务共用）" aria-label="管理标签与配色" aria-haspopup="dialog">'+
  '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" width="16" height="16">'+
  '<path d="M12 3a9 9 0 1 0 0 18c1.8 0 2.5-1.4 1.8-2.8-1-1.9 0-3.2 1.6-3.2H18c5.9 0 3.2-12-6-12Z"/>'+
  '<circle cx="7" cy="12" r=".8"/><circle cx="10" cy="8" r=".8"/><circle cx="15" cy="8" r=".8"/></svg><span>管理标签</span></button>';
const help={
  smart:'优先使用项目色。没有项目时使用标签色。',
  project:'只看项目颜色。未分配项目的任务显示灰色。',
  category:'跨项目使用同一标签色。无标签的任务显示灰色。'
};

type Changed=(from:string,to?:string)=>void;
export function bindColorButton(host:HTMLElement,store?:TaskColors,changed?:Changed){
  const trigger=host.querySelector<HTMLButtonElement>('[data-color-settings]');
  if(!trigger||!store)return;
  trigger.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    const filter=host.querySelector<HTMLSelectElement>('[data-plan-category],[data-category-filter],[data-agenda-category]');
    const names=filter?Array.from(filter.options,o=>o.value).filter(n=>n&&n!=='*'):[];
    openTaskColors(trigger,store,names,filter?.value,changed);
  };
}

export function openTaskColors(trigger:HTMLElement,store:TaskColors,names:readonly string[],initial?:string,changed?:Changed,removeOnly=false,newName?:string,closed?:()=>void){
  const host=trigger.closest<HTMLElement>('[data-hermes-plugin]')??trigger.closest<HTMLElement>('dialog');
  if(!host||host.querySelector('[data-task-palette]')){closed?.();return;}
  const doc=host.ownerDocument,dialog=doc.createElement('dialog');
  dialog.setAttribute('aria-label',removeOnly?'全局删除标签':'标签与配色');
  dialog.dataset.taskPalette='';
  dialog.innerHTML=`<style>${paletteCss}</style>
    <div class="tc-top"><strong>${newName===undefined?'管理标签与配色':'新建标签'}</strong><button type="button" data-dismiss aria-label="关闭任务配色">×</button></div>
    <fieldset disabled>
      <div class="tc-modes" role="group" aria-label="配色方式">${Object.entries(colorModes).map(([id,name])=>
        '<button type="button" data-color-mode="'+id+'">'+name+'</button>').join('')}</div>
      <div class="tc-hint" aria-live="polite"></div>
      <div class="tc-top"><input data-find-tag type="search" placeholder="输入名称，回车新建" maxlength="24" aria-label="查找或新建标签">
        <button type="button" data-new-label>＋ 新建标签</button></div>
      <div class="tc-tags" role="group" aria-label="选择标签"></div>
      <div data-tag-fields>
      <div data-hidden-tag hidden>此名称已隐藏，现有关联保留。<button type="button" data-restore>恢复到共用目录</button></div>
      <div class="tc-top"><b data-tag-title></b>${store.canManage?'<button type="button" data-rename>改名</button><button type="button" data-delete>全局删除</button>':''}<button type="button" data-auto>恢复默认色</button></div>
      <div class="tc-swatches">${palette.map(([label,value])=>'<button type="button" title="'+label+'" aria-label="'+label+'" data-tint="'+value+'" style="--tc-color:'+value+'"></button>').join('')}</div>
      <div class="tc-custom"><label>自选颜色<input type="color" aria-label="选择标签颜色"></label>
        <input data-hex maxlength="7" aria-label="标签色值" placeholder="#4779df" spellcheck="false" autocomplete="off"></div>
      </div>
    </fieldset>
    <section data-tag-review hidden>
      <strong></strong><p></p>
      <input data-next-name maxlength="24" aria-label="新标签名称" placeholder="新标签名称">
      <div class="tc-footer"><button type="button" data-back>取消</button><button type="button" data-confirm></button></div>
    </section>
    <div role="alert"></div>
    <div class="tc-footer"><button type="button" data-dismiss>取消</button><button type="button" data-save disabled>保存</button></div>`;
  const get=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!;
  const group=get<HTMLFieldSetElement>('fieldset'),tags=get('.tc-tags'),error=get('[role=alert]');
  const find=get<HTMLInputElement>('[data-find-tag]'),hex=get<HTMLInputElement>('[data-hex]'),picker=get<HTMLInputElement>('[type=color]');
  const save=get<HTMLButtonElement>('[data-save]'),auto=get<HTMLButtonElement>('[data-auto]');
  let original:TaskPalette,mode:ColorMode,selected='',busy=false;
  const review=get('[data-tag-review]'),nextName=get<HTMLInputElement>('[data-next-name]');
  const confirm=get<HTMLButtonElement>('[data-confirm]');
  let members:ReadonlySet<string>|undefined;
  const edits=new Map<string,string|undefined>();
  const all=new Set<string>();
  const live=()=>dialog.isConnected;
  const close=()=>{
    if(busy)return;
    dialog.close?.();dialog.remove();closed?.();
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
      b.textContent=original.hidden?.has(name)?name+' · 已隐藏':all.has(name)?name:'＋ 新建「'+name+'」';
      b.setAttribute('aria-pressed',String(selected===name));
      b.style.setProperty('--tc-color',color(name));fragment.append(b);
    }
    if(query||selected)add(query||selected);
    for(const name of all){
      if(fragment.childElementCount>=24)break;
      if(name!==(query||selected)&&(!query||name.toLocaleLowerCase().includes(lower)))add(name);
    }
    tags.replaceChildren(fragment);
  }
  function display(){
    get('[data-tag-fields]').hidden=!selected;
    if(!selected)return;
    const retired=!!original.hidden?.has(selected)&&!edits.get(selected);
    get('[data-hidden-tag]').hidden=!retired;
    for(const el of dialog.querySelectorAll<HTMLInputElement>('[data-tint],[data-hex],[type=color],[data-rename]'))el.disabled=retired;
    const tint=color(selected);
    get('[data-tag-title]').textContent=selected;
    get('[data-tag-title]').style.setProperty('--tc-color',tint);
    auto.disabled=retired||!value(selected)||tint===resetColor();
    picker.value=tint;
    if(doc.activeElement!==hex)hex.value=tint;
    for(const el of dialog.querySelectorAll<HTMLElement>('[data-tint]'))
      el.setAttribute('aria-pressed',String(el.dataset.tint===tint));
    for(const el of tags.querySelectorAll<HTMLElement>('[data-tag]'))
      el.style.setProperty('--tc-color',color(el.dataset.tag!));
  }
  // A custom entry in the managed palette is also a saved tag, even if
  // nothing uses it yet. Only explicit deletion may drop that entry.
  function resetColor(){
    return store.canManage&&!defaultCategories.some(n=>n===selected)?categoryDefault(selected):undefined;
  }
  function change(next?:string){
    if(next===original.colors.get(selected)&&!original.hidden?.has(selected))edits.delete(selected);
    else edits.set(selected,next);
    display();error.textContent='';
  }
  function select(name:string){
    selected=name;find.value='';
    if(!all.has(name)){all.add(name);if(!original.hidden?.has(name))edits.set(name,categoryDefault(name));}
    showTags();display();error.textContent='';
    tags.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus({preventScroll:true});
    tags.scrollTop=0;
  }
  function validHex(){
    if(!selected||validColor(hex.value.trim()))return true;
    error.textContent='请输入六位色值，如 #4779df。';hex.focus();return false;
  }
  function back(){
    members=undefined;review.hidden=true;group.hidden=save.parentElement!.hidden=false;
    error.textContent='';
    tags.querySelector<HTMLButtonElement>('[aria-pressed=true]')?.focus();
  }
  async function inspect(rename:boolean){
    if(!selected||!removeOnly&&!validHex())return;
    if(edits.size||mode!==original.mode){error.textContent='请先保存或取消当前配色修改。';return;}
    review.hidden=false;group.hidden=save.parentElement!.hidden=true;
    confirm.disabled=true;members=undefined;error.textContent='';
    nextName.hidden=!rename;nextName.value=selected;
    confirm.textContent=rename?'确认改名':'确认删除';
    get('[data-tag-review] strong').textContent=(rename?'改名':'删除')+'共用标签「'+selected+'」';
    const info=get('[data-tag-review] p');
    info.textContent='正在核对项目和任务…';
    const request=++ticket;
    try{
      const ids=await store.members(selected);
      if(!live()||review.hidden||request!==ticket)return;
      members=ids;
      info.textContent='影响 '+ids.projects.size+' 个项目、'+ids.size+' 项任务。'+
        (rename?'将同步修改项目标签和任务标签，保留颜色。':'将移除项目标签和任务标签中的此名称及配色，保留项目、任务和排期。')+
        '同名关联会一起变更，请核对含义。项目分组和思源文档标签不变。';
      confirm.disabled=false;
      if(rename){nextName.focus();nextName.select();}
      else get('[data-back]').focus();
    }catch{if(request===ticket)info.textContent='读取失败，请取消后重试。';}
  }
  let ticket=0;
  async function apply(){
    if(busy||!members||review.hidden)return;
    busy=true;confirm.disabled=nextName.disabled=true;
    try{
      const to=nextName.hidden?undefined:categoryName(nextName.value);
      if(!nextName.hidden&&(!to||all.has(to)))throw Error('请输入尚未使用的标签名称。');
      await store.replace(original,selected,to,members,live);
      busy=false;close();changed?.(selected,to);
    }catch(err){
      busy=false;confirm.disabled=nextName.disabled=false;
      error.textContent=err instanceof Error?err.message:'标签未修改，请重新核对。';
    }
  }
  async function submit(){
    if(busy||save.disabled||!validHex())return;
    if(newName!==undefined&&find.value.trim()){
      try{
        const name=categoryName(find.value);
        if(name)select(name);
      }catch{error.textContent='请换一个标签名称。';find.focus();return;}
    }
    if(newName!==undefined&&!selected){error.textContent='请输入标签名称。';find.focus();return;}
    if(original.hidden?.has(selected)&&!edits.get(selected)){
      error.textContent='请先确认恢复到共用目录，或取消。';return;
    }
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
    try{showTags();error.textContent='';}catch{tags.replaceChildren();error.textContent='请换一个标签名称。';}
  };
  picker.oninput=()=>change(picker.value);
  hex.oninput=()=>{const v=hex.value.trim().toLowerCase();if(validColor(v))change(v);};
  dialog.onclick=e=>{
    e.stopPropagation();
    const b=(e.target as Element).closest<HTMLButtonElement>('button');
    if(!b||busy)return;
    const d=b.dataset;
    if('dismiss' in d)close();
    else if('newLabel' in d){
      if(!validHex())return;
      try{
        const name=categoryName(find.value);
        if(name)select(name);
        else{find.focus();error.textContent='输入名称后按回车，再点保存。';}
      }catch{error.textContent='请换一个标签名称。';find.focus();}
    }
    else if('restore' in d)change(original.colors.get(selected)??categoryDefault(selected));
    else if('rename' in d||'delete' in d)void inspect('rename' in d);
    else if('back' in d)removeOnly?close():back();
    else if('confirm' in d)void apply();
    else if(d.colorMode)showMode(d.colorMode as ColorMode);
    else if(d.tag&&validHex())select(d.tag);
    else if(d.tint)change(d.tint);
    else if('auto' in d)change(resetColor());
    else if('save' in d)void submit();
  };
  dialog.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing)return;
    if(e.key==='Enter'&&e.target===nextName){e.preventDefault();void apply();return;}
    if(e.key==='Enter'&&e.target===find){
      e.preventDefault();
      const matches=[...tags.querySelectorAll<HTMLButtonElement>('[data-tag]')];
      (matches.find(b=>b.dataset.tag===find.value.trim())??matches[0])?.click();
    }else if(e.key==='Enter'&&e.target===hex){e.preventDefault();void submit();}
    else trapDialogKey(e,dialog,busy,close);
  };
  dialog.oncancel=e=>{e.preventDefault();e.stopPropagation();close();};
  if(removeOnly){
    get('.tc-top strong').textContent='全局删除标签';
    get('[data-dismiss]').setAttribute('aria-label','关闭删除确认');
    group.hidden=save.parentElement!.hidden=true;
  }
  host.append(dialog);showProjectDialog(dialog);
  get('[data-dismiss]').focus();
  void store.directory().then(async directory=>{
    const prefs=await store.read();
    if(!live()){close();return;}
    original=prefs;
    if(removeOnly&&initial){
      selected=initial;mode=prefs.mode;
      await inspect(false);
      return;
    }
    for(const source of [names,directory])for(const name of source)if(!prefs.hidden?.has(name))all.add(name);
    selected=newName!==undefined?'':initial&&all.has(initial)?initial:all.values().next().value??'';
    showMode(prefs.mode);showTags();display();group.disabled=save.disabled=false;
    if(newName!==undefined){
      find.value=newName;
      try{showTags();}catch{error.textContent='请换一个标签名称。';}
      find.focus();find.select();
    }else get('.tc-modes [aria-pressed=true]').focus();
  }).catch(()=>{error.textContent='无法完整读取项目和任务标签，请刷新后重试。';});
}
