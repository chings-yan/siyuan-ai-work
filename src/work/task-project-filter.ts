import {isValidDocumentRootId} from '../core.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import type {CatalogWork} from './catalog.ts';
import {positionMenu} from './choice-input.ts';
import {groupOf} from './work-group.ts';

// Search the existing catalog only while the menu is open. Identical titles in
// different groups are distinct destinations and are always selected by ID.
export function openTaskProjectFilter(trigger:HTMLButtonElement,rows:readonly CatalogWork[],scope:WorkGroupScope|undefined,
  hideCompleted:boolean,select:(name?:string,id?:string)=>void,closed:()=>void){
  const doc=trigger.ownerDocument,menu=doc.createElement('div');
  menu.className='sac-choice-list';
  menu.dataset.taskProjectMenu='';
  menu.setAttribute('role','dialog');
  menu.setAttribute('aria-label','按项目筛选任务');
  menu.setAttribute('popover','manual');
  const input=doc.createElement('input'),list=doc.createElement('div');
  input.type='search';input.autocomplete='off';
  input.placeholder='搜索项目或分组';
  input.setAttribute('aria-label',input.placeholder);
  menu.append(input,list);
  let release:(()=>void)|undefined;
  const close=()=>{
    if(!release)return;
    release();release=undefined;closed();
    menu.remove();
    trigger.setAttribute('aria-expanded','false');
  };
  const finish=()=>{
    close();
    if(trigger.isConnected)trigger.focus({preventScroll:true});
  };
  const rowButton=(value:string,label:string,detail:string,selected:boolean)=>{
    const button=doc.createElement('button'),title=doc.createElement('span'),group=doc.createElement('small');
    button.type='button';button.dataset.projectChoice=value;
    button.setAttribute('aria-pressed',String(selected));
    title.textContent=label;group.textContent=detail;
    button.title=label+' · '+detail;
    button.append(title,group);list.append(button);
    return button;
  };
  const render=(start=0)=>{
    const query=input.value.trim().toLowerCase();
    if(!start){
      list.replaceChildren();
      menu.scrollTop=0;
      if(!query){
        rowButton('*','全部项目','含收集箱',!scope);
        if(scope)rowButton('group','本组全部项目',scope.name||'未分组',!scope.workId);
      }
    }
    let count=0;
    for(let i=start;i<rows.length;i++){
      const row=rows[i],work=row.record.value,name=groupOf(row);
      if(!work||name===undefined||!isValidDocumentRootId(row.id)||hideCompleted&&work.status==='completed')continue;
      const group=name||'未分组';
      if(query&&!work.title.toLowerCase().includes(query)&&!group.toLowerCase().includes(query))continue;
      if(++count>30){rowButton('more','更多项目','',false).value=String(i);break;}
      rowButton(row.id,work.title,group,scope?.workId===row.id);
    }
    if(!list.childElementCount)list.textContent='没有匹配的项目';
  };
  input.oninput=()=>render();
  menu.onclick=e=>{
    e.stopPropagation();
    const button=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-project-choice]');
    if(!button)return;
    const key=button.dataset.projectChoice;
    if(key==='more'){
      const last=button.previousElementSibling;
      button.remove();render(Number(button.value));
      (last?.nextElementSibling as HTMLElement)?.focus();
      return;
    }
    finish();
    if(key==='*')select();
    else if(key==='group')select(scope?.name);
    else{
      const row=rows.find(row=>row.id===key);
      if(row)select(groupOf(row),row.id);
    }
  };
  menu.onkeydown=e=>{
    e.stopPropagation();
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();finish();return;}
    if(e.key==='Enter'&&e.target===input){
      e.preventDefault();
      (list.querySelector<HTMLButtonElement>('[aria-pressed=true]')??list.querySelector('button'))?.click();
    }
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    e.preventDefault();
    const items=[input,...list.querySelectorAll('button')],i=items.indexOf(doc.activeElement as HTMLButtonElement);
    items[(i+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();
  };
  menu.addEventListener('focusout',e=>{
    if(e.relatedTarget&&!menu.contains(e.relatedTarget as Node)&&e.relatedTarget!==trigger)close();
  });
  render();
  (trigger.closest('.sac-work-page')??trigger.parentElement!).append(menu);
  trigger.setAttribute('aria-expanded','true');
  menu.showPopover?.();
  release=positionMenu(trigger,menu,close,286,360);
  input.focus({preventScroll:true});
  return close;
}
