import {inWorkGroup,type WorkGroupScope} from './todos/types.ts';

// Categories are just optional metadata on native todos. Suggestions are built
// from the journal already in hand, without a separate registry or content scan.
const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
export function categoryName(value:unknown):string {
  if(value===undefined)return '';
  if(typeof value!=='string'||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(value))throw Error('分类名称不能包含换行或控制字符。');
  if(/[\ud800-\udfff]/u.test(value))throw Error('分类名称中有不完整的字符，请重新输入。');
  const name=value.replace(/[\u200b\ufeff]/gu,'').trim().replace(/\s+/gu,' ').normalize('NFC');
  if(name.length>24)throw Error('分类名称最多 24 个字符。');
  if(name==='*'||name==='未分类'||name==='全部分类')throw Error('请换一个分类名称，留空即可取消分类。');
  return name;
}
let collator:Intl.Collator|undefined;
export function categoryNames(items:Readonly<Record<string,{category?:string;workId?:string}>>,group?:WorkGroupScope):string[]{
  const names=new Set<string>();
  for(const id in items){
    const name=items[id].category;
    if(name && inWorkGroup(group,items[id].workId))names.add(name);
  }
  if(names.size<2)return [...names];
  collator??=new Intl.Collator('zh-CN',{numeric:true});
  return [...names].sort(collator.compare);
}
let sequence=0;
export function categorySuggestions(names:readonly string[]):string {
  const suggestions=new Set([...names.slice(0,96),'工作','学习','生活']);
  return Array.from(suggestions,s=>'<option value="'+escape(s)+'"></option>').join('');
}
export function categoryInput(name:string,value:string|undefined,names:readonly string[]):string {
  const id='sac-todo-category-'+(++sequence);
  return '<input type="text" autocomplete="off" name="'+escape(name)+'" aria-label="分类" list="'+id+
    '" placeholder="选择或输入分类" maxlength="24" value="'+escape(value??'')+'">'+
    '<datalist id="'+id+'">'+categorySuggestions(names)+'</datalist>';
}
export function categoryOptions(names:readonly string[],selected?:string):string {
  const options=new Set(['*','',...names]);
  if(selected)options.add(selected);
  return Array.from(options,v=>'<option value="'+escape(v)+'"'+((selected??'*')===v?' selected':'')+'>'+
    (v==='*'?'全部分类':v?escape(v):'未分类')+'</option>').join('');
}
export const categoryFilter=(value:string)=>value==='*'?undefined:value;
