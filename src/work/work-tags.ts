import {categoryName} from '../category.ts';

export const tagsAttribute='custom-ai-work-tags';

// Use the same name as a colour key, but never change a task's category
// or the document's native SiYuan tags when editing project metadata.
export function encodeTags(values?:readonly string[]){
  if(values===undefined)return '';
  if(!Array.isArray(values))throw Error('请检查项目标签。');
  const tags=new Set<string>();
  for(const value of values){
    const name=categoryName(value);
    if(!name)throw Error('请填写项目标签。');
    tags.add(name);
  }
  return tags.size?'v1:'+encodeURIComponent(JSON.stringify([...tags])):'';
}
export function readTags(attrs:Record<string,string>):readonly string[]|undefined{
  const raw=attrs[tagsAttribute];
  if(!raw?.startsWith('v1:'))return;
  try{
    const tags=JSON.parse(decodeURIComponent(raw.slice(3)));
    if(encodeTags(tags)===raw)return tags;
  }catch{/* The write guard preserves unknown or malformed attributes. */}
}
