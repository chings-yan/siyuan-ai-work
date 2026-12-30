import {isValidDocumentRootId} from '../core.ts';
import type {WorkGroupScope} from '../todos/types.ts';
import type {CatalogWork} from './catalog.ts';

export const groupAttribute='custom-ai-work-group';
export const groupSuggestions=['阅读','项目','个人'];
export function groupName(raw:unknown):string {
  if(raw===undefined)return '';
  if(typeof raw!=='string'||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/u.test(raw))throw Error('分组名称不能包含换行或控制字符。');
  if(/[\ud800-\udfff]/u.test(raw))throw Error('分组名称中有不完整的字符，请重新输入。');
  const name=raw.replace(/[\u200b\ufeff]/gu,'').trim().replace(/\s+/gu,' ').normalize('NFC');
  if(name.length>24)throw Error('分组名称最多 24 个字符。');
  if(name==='*'||name==='未分组'||name==='全部分组')throw Error('请换一个分组名称，留空即可移出分组。');
  return name;
}
// Encode once at the SiYuan attribute boundary so IAL markup stays inert.
export const encodeGroup=(name:string)=>name?'v1:'+encodeURIComponent(groupName(name)):'';
export function readGroup(attrs:Record<string,string>):string|undefined {
  const raw=attrs[groupAttribute];
  if(!raw?.startsWith('v1:'))return;
  try{return groupName(decodeURIComponent(raw.slice(3)))||undefined;}catch{return;}
}
export type GroupChoices={names:readonly string[];selected?:string};
let collator:Intl.Collator|undefined;
export function groupsOf(rows:readonly CatalogWork[]):string[]{
  const groups=new Set<string>();
  for(const {id,record} of rows)if(record.value?.id===id&&record.value.group)groups.add(record.value.group);
  return sortedGroups(groups);
}
export function sortedGroups(groups:ReadonlySet<string>){
  if(groups.size<2)return [...groups];
  collator??=new Intl.Collator('zh-CN',{numeric:true});
  return [...groups].sort(collator.compare);
}
export function groupOf(row:CatalogWork){
  return row.record.value?.id===row.id?row.record.value.group??'':undefined;
}
// A group's membership comes from the verified catalog, never the rendered
// cards (which may be folded, paginated or narrowed by status or text).
export function groupScope(rows:readonly CatalogWork[],name:string|undefined,previous?:WorkGroupScope,hideCompleted=false,workId?:string):WorkGroupScope|undefined {
  if(name===undefined)return;
  const works=new Map<string,string>();
  const choices=hideCompleted?new Map<string,string>():undefined;
  for(const row of rows){
    if(workId&&row.id!==workId||groupOf(row)!==name||!isValidDocumentRootId(row.id))continue;
    const work=row.record.value!;
    works.set(row.id,work.title);
    if(work.status!=='completed')choices?.set(row.id,work.title);
  }
  if(previous?.name===name && previous.workId===workId && previous.works.size===works.size && previous.choices?.size===choices?.size){
    let same=true;
    for(const [id,title] of works)if(previous.works.get(id)!==title||previous.choices?.has(id)!==choices?.has(id)){same=false;break;}
    if(same)return previous;
  }
  return {name,works,...workId&&{workId},...choices&&{choices}};
}
// Keep the order of recent work inside each group. Unreadable records have
// no verified group and should never be presented as ungrouped work.
export function byGroup(rows:CatalogWork[],selected:string|undefined,first?:string):CatalogWork[]{
  if(selected!==undefined)return rows.filter(row=>groupOf(row)===selected);
  const names=groupsOf(rows);
  if(!names.length)return rows;
  const buckets=new Map<string|undefined,CatalogWork[]>();
  for(const row of rows){
    const key=groupOf(row);
    const list=buckets.get(key);
    if(list)list.push(row);else buckets.set(key,[row]);
  }
  const order:(string|undefined)[]=[...names,'',undefined];
  if(first&&rows[0]?.id===first){
    const key=groupOf(rows[0]);
    order.unshift(...order.splice(order.indexOf(key),1));
  }
  return order.flatMap(key=>buckets.get(key)??[]);
}
