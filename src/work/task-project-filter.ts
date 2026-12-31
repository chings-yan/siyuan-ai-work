import {isValidDocumentRootId} from '../core.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import type {CatalogWork} from './catalog.ts';
import {positionMenu} from './choice-input.ts';
import {groupOf,sortedGroups} from './work-group.ts';

interface Option {key:string;name:string;active:boolean;detail:string;group?:string;child?:boolean}
const total=(counts:ReadonlyMap<string,number>)=>{
  let sum=0;
  for(const n of counts.values())sum+=n;
  return sum;
};
const label=(count:number)=>count+' 项任务';

export function openTagFilter(trigger:HTMLButtonElement,names:readonly string[],selected:string|undefined,
    counts:ReadonlyMap<string,number>,select:(name?:string)=>void,closed:()=>void,manage?:(newName?:string)=>void){
  const options:Option[]=[{key:'*',name:'全部标签',active:selected===undefined,detail:label(total(counts))}];
  const tags=new Set(['',...names]);
  if(selected)tags.add(selected);
  for(const tag of tags)options.push({key:tag,name:tag?'#'+tag:'无标签',active:selected===tag,detail:label(counts.get(tag)??0)});
  return choiceMenu(trigger,'tag',options,key=>select(key==='*'?undefined:key),closed,manage);
}

// Names can coincide across groups and tags. Resolve project choices only by ID.
export function openTaskProjectFilter(trigger:HTMLButtonElement,rows:readonly CatalogWork[],scope:WorkGroupScope|undefined,
  hideCompleted:boolean,select:(name?:string,id?:string,unassigned?:boolean)=>void,closed:()=>void,
  counts?:ReadonlyMap<string,number>,unassigned=false){
  const options:Option[]=[
    {key:'*',name:'全部项目',active:!scope&&!unassigned,detail:counts?label(total(counts)):'含收集箱'},
    {key:'inbox',name:'收集箱（未分配）',active:unassigned,detail:counts?label(counts.get('')??0):''}
  ];
  const groups=new Map<string,{children:Option[];count:number}>();
  for(const row of rows){
    const work=row.record.value,name=groupOf(row);
    if(!work||name===undefined||!isValidDocumentRootId(row.id))continue;
    const group=groups.get(name)??{children:[],count:0};
    groups.set(name,group);
    const count=counts?.get(row.id)??0;
    group.count+=count;
    if(hideCompleted&&work.status==='completed')continue;
    group.children.push({key:row.id,name:work.title,active:scope?.workId===row.id,group:name,child:true,
      detail:counts?label(count):name||'未分组'});
  }
  const keys=new Set(groups.keys());keys.delete('');
  for(const name of [...sortedGroups(keys),'']){
    const group=groups.get(name);
    if(!group?.children.length)continue;
    options.push({key:'group:'+name,name:name||'未分组',active:scope?.name===name&&!scope.workId,group:name,
      detail:counts?label(group.count):group.children.length+' 个项目'});
    for(const row of group.children)options.push(row);
  }
  return choiceMenu(trigger,'project',options,(key,option)=>{
    if(key==='*')select();
    else if(key==='inbox')select(undefined,undefined,true);
    else if(option.child)select(option.group,key);
    else select(option.group);
  },closed);
}

function choiceMenu(trigger:HTMLButtonElement,kind:'tag'|'project',options:Option[],
  select:(key:string,option:Option)=>void,closed:()=>void,manage?:(newName?:string)=>void){
  const doc=trigger.ownerDocument,menu=doc.createElement('div'),project=kind==='project';
  menu.className='sac-choice-list';
  menu.dataset.taskProjectMenu=kind;
  menu.setAttribute('role','dialog');
  menu.setAttribute('aria-label',project?'按项目筛选任务':'按标签筛选任务');
  menu.setAttribute('popover','manual');
  const input=doc.createElement('input'),list=doc.createElement('div');
  input.type='search';input.autocomplete='off';
  input.placeholder=project?'搜索项目或分组':'搜索标签';
  input.setAttribute('aria-label',input.placeholder);
  menu.append(input,list);
  if(manage){
    const actions=doc.createElement('div');
    actions.dataset.tagActions='';
    actions.innerHTML='<button type="button" data-tag-action="add">＋ 新建标签</button><button type="button" data-tag-action="manage">管理标签</button>';
    menu.append(actions);
  }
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
  const render=(start=0)=>{
    const query=input.value.trim().toLowerCase();
    if(!start){list.replaceChildren();menu.scrollTop=0;}
    let count=0;
    for(let i=start;i<options.length;i++){
      const item=options[i],group=item.group===undefined?'':item.group||'未分组';
      if(query&&!item.name.toLowerCase().includes(query)&&!group.toLowerCase().includes(query))continue;
      const button=doc.createElement('button');
      button.type='button';button.value=String(i);
      const more=++count>30;
      button.dataset[project?'projectChoice':'tagChoice']=more?'more':item.key;
      list.append(button);
      if(more){
        button.dataset.more='';
        button.textContent=project?'更多项目':'更多标签';
        break;
      }
      button.setAttribute('aria-pressed',String(item.active));
      if(item.child)button.dataset.child='';
      const title=doc.createElement('span'),detail=doc.createElement('small');
      title.textContent=(project&&item.group!==undefined&&!item.child?'分组 · ':'')+item.name;
      detail.textContent=item.detail;
      if(query&&item.child&&!group.toLowerCase().includes(query))title.textContent=group+' / '+item.name;
      button.title=[item.child&&group,item.name,item.detail].filter(Boolean).join(' · ');
      button.append(title,detail);
    }
    if(!list.childElementCount)list.textContent=project?'没有匹配的项目':'没有匹配的标签';
  };
  input.oninput=()=>render();
  menu.onclick=e=>{
    e.stopPropagation();
    const button=(e.target as HTMLElement).closest<HTMLButtonElement>('button');
    if(!button)return;
    if(button.dataset.tagAction){
      finish();manage?.(button.dataset.tagAction==='add'?input.value.trim():undefined);return;
    }
    const i=Number(button.value);
    if(button.hasAttribute('data-more')){
      const last=button.previousElementSibling;
      button.remove();render(i);
      (last?.nextElementSibling as HTMLElement)?.focus();
      return;
    }
    finish();select(options[i].key,options[i]);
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
    const items=[input,...menu.querySelectorAll('button')],i=items.indexOf(doc.activeElement as HTMLButtonElement);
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
