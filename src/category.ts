import {openTaskColors} from './work/task-color-dialog.ts';
import {defaultCategories} from './work/task-tint.ts';
import type {TaskColors} from './work/task-color.ts';
import {choiceInput,bindChoices} from './work/choice-input.ts';
import {inWorkGroup,type WorkGroupScope} from './todos/types.ts';

// Project tags use the same canonical names. Task membership remains
// single-valued in the local journal; native SiYuan tags stay independent.
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export function categoryName(value:unknown):string {
  if(value===undefined)return '';
  if(typeof value!=='string'||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(value))throw Error('标签名称不能包含换行或控制字符。');
  if(/[\ud800-\udfff]/u.test(value))throw Error('标签名称中有不完整的字符，请重新输入。');
  const name=value.replace(/[\u200b\ufeff]/gu,'').trim().replace(/\s+/gu,' ').normalize('NFC');
  if(name.length>24)throw Error('标签名称最多 24 个字符。');
  if(name==='*'||name==='未分类'||name==='全部分类')throw Error('请换一个标签名称，留空即可取消标签。');
  return name;
}
let collator:Intl.Collator|undefined;
export function categoryNames(items:Readonly<Record<string,{category?:string;workId?:string}>>,group?:WorkGroupScope):string[]{
  const names=new Set<string>();
  for(const id in items){
    const name=items[id].category;
    if(name && inWorkGroup(group,items[id].workId))names.add(name);
  }
  return sortedTags(names);
}
export function sortedTags(values:Iterable<string>){
  const names=Array.from(values);
  if(names.length<2)return names;
  collator??=new Intl.Collator('zh-CN',{numeric:true});
  return names.sort(collator.compare);
}
export const categoryInput=(name:string,value?:string)=>choiceInput('任务标签',name,value);
export function bindCategory(field:HTMLInputElement,names:readonly string[],colors?:TaskColors,changed?:(from:string)=>void){
  function remove(name:string,choose:(value:string)=>void){
    if(!colors||!field.isConnected)return;
    openTaskColors(field,colors,[name],name,from=>{
      if(!field.isConnected)return;
      update(names.filter(n=>n!==from));
      if(field.value.trim()===from)choose('');
      changed?.(from);
    },true);
  }
  const current=()=>colors?names.filter(name=>colors.available(name)):names;
  const manage=()=>openTaskColors(field,colors!,names,field.value,(from,to)=>{
    if(!field.isConnected)return;
    if(field.value.trim()===from)field.value=to??'';
    update(names.filter(n=>n!==from));changed?.(from);
  });
  const refresh=bindChoices(field,current(),colors?[]:defaultCategories,colors?()=>colors.suggestions():undefined,
    colors?.canManage?remove:undefined,colors?.canManage?manage:undefined,colors?()=>{
      void colors.directory().then(()=>{if(field.isConnected)refresh(current());}).catch(()=>{
        field.title='共用标签暂时不可用，保存前会重新核对。';
      });
    }:undefined);
  function update(next:readonly string[]){names=next;refresh(current());}
  return update;
}
// A null value means this tag has candidates outside the verified batches.
// No counts are requested in mixed views such as the unscheduled tray.
export type CategoryCounts=ReadonlyMap<string,number|null>;
export type CategoryChoices=(names:string[],counts?:CategoryCounts|null)=>void;
export function categoryOptions(names:readonly string[],selected?:string,counts?:CategoryCounts|null):string {
  const options=new Set(['*','',...names]);
  if(selected)options.add(selected);
  return Array.from(options,v=>{
    const label=v==='*'?(selected===undefined?'任务标签':'清除标签筛选'):v?'#'+escape(v):'无标签';
    const pending=counts===null||counts?.get(v)===null;
    const count=v==='*'?'':pending?' · 待核对':counts&&(v||counts.has(v))?' · '+(counts.get(v)??0)+' 项任务':'';
    return '<option value="'+escape(v)+'"'+((selected??'*')===v?' selected':'')+'>'+label+count+'</option>';
  }).join('');
}
export const categoryFilter=(value:string)=>value==='*'?undefined:value;

// A native filter initially shows the accurate in-scope counts. Load other
// directory names only on intent, and keep the selected value during refresh.
export function fillCategoryFilter(field:HTMLSelectElement,names:readonly string[],selected?:string,
    counts?:CategoryCounts|null,colors?:TaskColors){
  field.innerHTML=categoryOptions(names,selected,counts);
  if(!colors)return;
  const complete=()=>{
    void colors.directory().then(directory=>{
      if(!field.isConnected||field.onfocus!==complete)return;
      const value=categoryFilter(field.value);
      field.innerHTML=categoryOptions([...new Set([...names,...directory])],value,counts);
    }).catch(()=>{/* The in-scope options remain available offline. */});
  };
  field.onpointerenter=field.onfocus=complete;
}

// Keep selectable names on a failed refresh, without carrying over old totals.
export function pendingCategoryFilter(field:HTMLSelectElement,selected?:string,colors?:TaskColors){
  const names=Array.from(field.options,o=>o.value).filter(v=>v&&v!=='*');
  field.hidden=!names.length&&selected===undefined;
  fillCategoryFilter(field,names,selected,null,colors);
}
