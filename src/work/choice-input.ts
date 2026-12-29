// Editable categories and project groups use the same field. Keep the text
// input as the only form control. Native datalists cannot inherit the theme.
type Kind='分类'|'分组';
let serial=0;
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export function choiceInput(kind:Kind,name:string,value?:string){
  return '<span class="sac-choice"><input type="text" autocomplete="off" name="'+escape(name)+
    '" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-label="'+kind+
    '" placeholder="选择或输入'+kind+'" maxlength="24" value="'+escape(value??'')+'"></span>';
}

export function positionMenu(field:HTMLInputElement,list:HTMLElement,minimum=154,height=270){
  const win=field.ownerDocument.defaultView!,box=field.getBoundingClientRect();
  const above=box.top,below=win.innerHeight-box.bottom;
  const width=Math.min(Math.max(box.width,minimum),win.innerWidth-16);
  list.style.width=width+'px';
  list.style.maxHeight=Math.max(32,Math.min(height,Math.max(above,below)-12))+'px';
  // A native top-layer popover stays inside its parent dialog and escapes
  // the scrolling task list. CSS anchors follow the field during scroll.
  if((box.left+width<=win.innerWidth-4||box.right>=width+4)&&win.CSS?.supports?.('position-anchor','--sac-field')&&win.CSS.supports('position-try-fallbacks','flip-block')){
    const anchor='--'+list.id;
    field.style.setProperty('anchor-name',anchor);
    list.style.setProperty('position-anchor',anchor);
    return;
  }
  list.style.inset='auto';
  list.style.margin='0';
  list.style.left=Math.max(8,Math.min(box.left,win.innerWidth-width-8))+'px';
  if(below>=Math.min(height+12,above))list.style.top=box.bottom+4+'px';
  else list.style.bottom=win.innerHeight-box.top+4+'px';
}

// Bound to the field itself, never to the document. Removing the form also
// releases the menu and its callbacks, including during an async rerender.
export function bindChoices(field:HTMLInputElement,names:readonly string[],defaults:readonly string[]){
  const doc=field.ownerDocument,kind=field.getAttribute('aria-label')!;
  let list:HTMLElement|undefined,active=-1,filtering=false,selecting=false;
  function close(){
    list?.remove();list=undefined;
    field.style.removeProperty('anchor-name');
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
        if(option&&!field.readOnly&&!field.matches(':disabled')&&!field.closest('[inert]'))choose(option.dataset.value!);
      };
      field.after(list);
      if(typeof list.showPopover==='function'){
        list.setAttribute('popover','manual');
        try{list.showPopover();}catch{list.removeAttribute('popover');}
      }
      field.setAttribute('aria-controls',list.id);
      field.setAttribute('aria-expanded','true');
      positionMenu(field,list);
    }
    const text=field.value.trim(),query=filter?text.toLocaleLowerCase():'';
    const options=new Set<string>();
    if(text)options.add(text);
    // Bound the rendered list, not the search. A name beyond page one can
    // always be found by typing, even when suggestions arrive asynchronously.
    for(const source of [names,defaults]){
      for(const name of source){
        if(options.size>=24)break;
        if(name&&(!query||name.toLocaleLowerCase().includes(query)))options.add(name);
      }
    }
    if(text)options.add('');
    const custom=text&&!names.includes(text)&&!defaults.includes(text);
    const fragment=doc.createDocumentFragment();
    for(const name of options){
      const item=doc.createElement('span');
      item.id=list.id+'-'+fragment.childElementCount;
      item.setAttribute('role','option');
      item.setAttribute('aria-selected',String(name===text));
      item.dataset.value=name;
      item.textContent=!name?'清除'+kind:custom&&name===text?'使用「'+text+'」':name;
      fragment.append(item);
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
    }else if(list&&(e.key==='Enter'||e.key==='Escape')){
      e.preventDefault();e.stopPropagation();
      if(e.key==='Enter'&&active>=0)choose((list.children[active] as HTMLElement).dataset.value!);
      else close();
    }
  };
  return (next:readonly string[])=>{names=next;if(list)show(filtering);};
}
