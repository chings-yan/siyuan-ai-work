import {categoryTint} from './task-tint.ts';
import {guardPopup} from './dismissible-menu.ts';
import {watchToolbar} from './viewport.ts';

// Editable categories and project groups use the same field. Keep the text
// input as the only form control. Native datalists cannot inherit the theme.
type Kind='任务标签'|'分组';
let serial=0;
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export function choiceInput(kind:Kind,name:string,value?:string){
  return '<span class="sac-choice"><input type="text" autocomplete="off" name="'+escape(name)+
    '" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-label="'+kind+
    '" placeholder="选择或输入'+(kind==='任务标签'?'标签':kind)+'" maxlength="24" value="'+escape(value??'')+'"></span>';
}

// Native popovers stay in the owning dialog. CSS anchor flipping alone
// considers the draggable title bar usable, so choose the side explicitly.
export function positionMenu(field:HTMLElement,list:HTMLElement,close:()=>void,minimum=154,height=270){
  const doc=field.ownerDocument,win=doc.defaultView!;
  list.style.inset='auto';
  list.style.margin='0';
  let inset=0;
  const place=(scroller?:Element)=>{
    const box=field.getBoundingClientRect();
    const clip=scroller?.getBoundingClientRect();
    if(clip?.height&&(box.bottom<=Math.max(inset,clip.top)||box.top>=Math.min(win.innerHeight,clip.bottom))){
      close();return;
    }
    const width=Math.max(0,Math.min(Math.max(box.width,minimum),win.innerWidth-16));
    const top=inset+8,bottom=win.innerHeight-8;
    const start=Math.max(top,box.bottom+4),end=Math.min(bottom,box.top-4);
    const above=end-top,below=bottom-start;
    const up=below<height&&above>below;
    // In very short windows even a single row may need to overlap the field.
    const overlap=Math.max(above,below)<32;
    list.style.width=width+'px';
    list.style.left=Math.max(8,Math.min(box.left,win.innerWidth-width-8))+'px';
    list.style.maxHeight=Math.max(0,Math.min(height,overlap?bottom-top:up?above:below))+'px';
    list.style.top=overlap?top+'px':up?'auto':start+'px';
    list.style.bottom=up&&!overlap?win.innerHeight-end+'px':'auto';
  };
  const unguard=guardPopup(field,list,close);
  const release=watchToolbar(doc,top=>{inset=top;place();});
  const scroll=(event:Event)=>{
    const target=event.target;
    if(target===doc)place();
    else if(target instanceof win.Element&&target.contains(field))place(target);
  };
  doc.addEventListener('scroll',scroll,true);
  // Replacing a form doesn't reliably fire blur. Watch only the direct
  // children along its parent chain, not the entire editor subtree.
  const removed=new win.MutationObserver(()=>{
    if(!field.isConnected||!list.isConnected||field.closest('[hidden],[inert]'))close();
  });
  for(let node:HTMLElement|null=field;node;node=node.parentElement)
    removed.observe(node,{childList:node!==field,attributes:true,attributeFilter:['hidden','inert']});
  return ()=>{removed.disconnect();unguard();release();doc.removeEventListener('scroll',scroll,true);};
}

export function bindChoices(field:HTMLInputElement,names:readonly string[],defaults:readonly string[],extra?:()=>Iterable<string>,remove?:(name:string,choose:(value:string)=>void)=>void,manage?:()=>void,onOpen?:()=>void){
  const doc=field.ownerDocument,kind=field.getAttribute('aria-label')!;
  let list:HTMLElement|undefined,active=-1,filtering=false,selecting=false;
  let release:(()=>void)|undefined;
  function close(){
    release?.();release=undefined;
    list?.remove();list=undefined;
    field.setAttribute('aria-expanded','false');
    field.removeAttribute('aria-controls');
    field.removeAttribute('aria-activedescendant');
    active=-1;
  }
  function choose(value:string){
    close();
    field.focus({preventScroll:true});
    if(field.value===value)return;
    field.value=value;
    selecting=true;
    try{
      const E=doc.defaultView!.Event;
      field.dispatchEvent(new E('input',{bubbles:true}));
      field.dispatchEvent(new E('change',{bubbles:true}));
    }finally{selecting=false;}
  }
  function mark(index:number){
    if(!list)return;
    list.children[active]?.removeAttribute('data-active');
    const option=list.children[index] as HTMLElement|undefined;
    active=index;
    if(!option){field.removeAttribute('aria-activedescendant');return;}
    option.setAttribute('data-active','');
    field.setAttribute('aria-activedescendant',option.id);
    option.scrollIntoView?.({block:'nearest'});
  }
  function show(filter:boolean){
    if(!field.isConnected||field.readOnly||field.matches(':disabled')||field.closest('[inert]')){close();return;}
    filtering=filter;
    if(!list){
      list=doc.createElement('span');
      list.id='sac-choice-'+(++serial);
      list.className='sac-choice-list';
      list.setAttribute('role','listbox');
      list.setAttribute('aria-label',kind);
      // Keep focus on the input while choosing or scrolling a suggestion.
      list.onmousedown=e=>e.preventDefault();
      list.onclick=e=>{
        e.preventDefault();e.stopPropagation();
        const option=(e.target as Element).closest<HTMLElement>('[role=option]');
        if(!option||field.readOnly||field.matches(':disabled')||field.closest('[inert]'))return;
        if(option.hasAttribute('data-manage-tags')){close();manage?.();}
        else if((e.target as Element).closest('[data-delete-tag]')){close();remove?.(option.dataset.value!,choose);}
        else choose(option.dataset.value!);
      };
      field.after(list);
      if(typeof list.showPopover==='function'){
        list.setAttribute('popover','manual');
        try{list.showPopover();}catch{list.removeAttribute('popover');}
      }
      field.setAttribute('aria-controls',list.id);
      field.setAttribute('aria-expanded','true');
      release=positionMenu(field,list,close,remove?204:154);
      onOpen?.();
    }
    const text=field.value.trim(),query=filter?text.toLocaleLowerCase():'';
    const options=new Set<string>();
    if(text)options.add(text);
    // Bound the rendered list, not the search. A name beyond page one can
    // always be found by typing, even when suggestions arrive asynchronously.
    let custom=!!text;
    for(const source of [names,defaults,extra?.()??[]]){
      for(const name of source){
        if(name===text)custom=false;
        if(options.size>=(manage&&text?23:24)){
          if(!custom)break;
          continue; // An exact match can still occur beyond the visible page.
        }
        if(name&&(!query||name.toLocaleLowerCase().includes(query)))options.add(name);
      }
    }
    if(text)options.add('');
    const fragment=doc.createDocumentFragment();
    for(const name of options){
      const item=doc.createElement('span');
      item.id=list.id+'-'+fragment.childElementCount;
      item.setAttribute('role','option');
      item.setAttribute('aria-selected',String(name===text));
      item.dataset.value=name;
      if(kind==='任务标签'&&name)item.style.setProperty('--hwb-category',categoryTint(name));
      item.textContent=!name?(remove?'仅移除此任务的标签':'清除'+kind):custom&&name===text?(remove?'＋ 新建「':'使用「')+text+'」':name;
      if(remove&&name&&!(custom&&text===name)){
        const del=doc.createElement('span');
        del.dataset.deleteTag='';
        del.setAttribute('role','button');
        del.setAttribute('aria-label','删除标签「'+name+'」');
        del.title='删除标签「'+name+'」…';
        item.setAttribute('aria-keyshortcuts','Delete');
        item.append(del);
      }
      fragment.append(item);
    }
    if(manage){
      const action=doc.createElement('span');
      action.id=list.id+'-manage';
      action.setAttribute('role','option');action.dataset.manageTags='';
      action.textContent='管理标签…';
      fragment.append(action);
    }
    list.replaceChildren(fragment);
    list.scrollTop=0;
    mark(-1);
  }
  // Chromium may only emit composing input events before compositionend.
  field.addEventListener('compositionstart',close);
  field.addEventListener('compositionend',()=>{if(doc.activeElement===field)show(true);});
  field.onblur=close;
  field.onclick=()=>list?close():show(false);
  field.oninput=e=>{if(!selecting&&!(e as InputEvent).isComposing&&doc.activeElement===field)show(true);};
  field.onkeydown=e=>{
    if(e.isComposing||e.keyCode===229){
      if(e.key==='Enter'||e.key==='Escape')e.stopPropagation();
      return;
    }
    if(e.key==='Tab'){close();return;}
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();e.stopPropagation();
      if(!list)show(false);
      if(!list)return;
      const n=list.childElementCount;
      mark(e.key==='ArrowDown'?(active+1)%n:(active<=0?n:active)-1);
    }else if(list&&e.key==='Delete'&&active>=0&&remove){
      const item=list.children[active] as HTMLElement;
      if(!item?.querySelector('[data-delete-tag]'))return;
      e.preventDefault();e.stopPropagation();close();remove(item.dataset.value!,choose);
    }else if(list&&(e.key==='Enter'||e.key==='Escape')){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter'&&active>=0){
        const item=list.children[active] as HTMLElement;
        if(item.hasAttribute('data-manage-tags')){close();manage?.();}
        else choose(item.dataset.value!);
      }
      else close();
    }
  };
  return (next:readonly string[])=>{names=next;if(list)show(filtering);};
}
