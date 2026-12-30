import {projectStyle} from './project-color.ts';

export const defaultCategories=['工作','学习','生活','健康'] as const;
const defaults=new Map([['工作','#4779df'],['学习','#9f5dca'],['生活','#de7937'],['健康','#369763']]);

// Names are user input. Never embed them as selectors or property names.
// The reversible key also keeps e.g. "Aa" and "BB" distinct on a hash collision.
export const categoryKey=(name:string)=>Array.from(name,c=>c.codePointAt(0)!.toString(36)).join('-');
export function categoryDefault(name:string){
  const known=defaults.get(name);
  if(known)return known;
  let hash=0;
  for(let i=0;i<name.length;i++)hash=Math.imul(hash,31)+name.charCodeAt(i)|0;
  const hue=(Math.imul(hash,0x9e3779b1)>>>0)*6/4294967296;
  const channel=(offset:number)=>{
    const k=(offset+hue)%6;
    return Math.round(130-69*Math.max(-1,Math.min(k-1,4-k,1))).toString(16).padStart(2,'0');
  };
  return '#'+channel(0)+channel(4)+channel(2);
}

export const categoryTint=(name:string)=>'var(--hwb-tag-'+categoryKey(name)+','+categoryDefault(name)+')';
export function taskStyle(meta?:{workId?:string;category?:string},layout=''){
  const tag=meta?.category;
  return ' data-task-color'+projectStyle(meta?.workId,(tag?'--hwb-category:'+categoryTint(tag)+';':'')+layout);
}
