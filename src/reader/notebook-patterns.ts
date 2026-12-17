import {patterns,patternLines,validatePlan,type NotePattern} from './notebook.ts';
import type {StoragePort} from '../work/store.ts';

const key='reader-notebook-patterns-v1';
function checked(item:NotePattern){
  if(typeof item?.name!=='string'||typeof item.body!=='string'||!item.name.trim()||item.name.length>36)
    throw Error('请填写 36 字以内的模板名。');
  validatePlan({title:item.name,kind:'template',lines:patternLines(item.body)});
  return {name:item.name.trim(),body:item.body.trim()};
}
export async function storedPatterns(storage:StoragePort):Promise<NotePattern[]>{
  const data=await storage.loadData(key);
  if(data==null||data==='')return [];
  if(typeof data!=='object'||!('version' in data)||data.version!==1||!('items' in data)||!Array.isArray(data.items))throw Error('暂时无法读取自选模板。');
  return data.items.map(checked);
}
let writing:Promise<unknown>=Promise.resolve();
export function savePattern(storage:StoragePort,input:NotePattern){
  const item=checked(input);
  const save=writing.then(async()=>{
    const all=await storedPatterns(storage);
    if([...patterns,...all].some(t=>t.name===item.name))throw Error('已有同名模板，请换一个名字。');
    await storage.saveData(key,{version:1,items:[...all,item]});
    const next=await storedPatterns(storage);
    if(!next.some(t=>t.name===item.name&&t.body===item.body))throw Error('未能确认模板已保存，请重试。');
    return next;
  });
  writing=save.catch(()=>{});
  return save;
}
