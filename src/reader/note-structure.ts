import type {ReaderHeading,ReaderNotesHeading} from './contracts.ts';
import {READER_ATTRS} from './types.ts';

export const SOURCE_HEADING='custom-hermes-reader-source-heading-id';
export const ON_DEMAND='custom-hermes-reader-on-demand';
export const NOTE_LEVEL='custom-hermes-reader-note-level';
const leadingIndex=/^[1-9]\d{0,2}(?:[.．]\s+|、\s*)/u;
function kind(text:string){
  const title=text.trim().replace(leadingIndex,'');
  return /^第\s*[零〇一二三四五六七八九十百千两0-9０-９]+\s*(部分|篇|卷|章|节)/u.exec(title)?.[1];
}

/** Flat EPUB tables of contents often encode their only hierarchy in the
 * labels. Never invent a parent for unclassified titles or trailing matter. */
export function flatBookLevels(titles:readonly string[]):number[]|undefined{
  const kinds=titles.map(kind);
  if(!kinds.includes('章')||!kinds.some(k=>k==='部分'||k==='篇'||k==='卷'||k==='节'))return;
  let part=false,chapter=false;
  return kinds.map(k=>{
    if(k==='章'){chapter=true;return part?2:1;}
    if(k==='节'&&chapter)return part?3:2;
    part=k==='部分'||k==='篇'||k==='卷';chapter=false;return 1;
  });
}

/** Navigation for a previously imported flat book. Preserve source IDs and
 * keep native levels untouched for citations, analysis and document writes. */
export function readingHierarchy(headings:ReaderHeading[]):ReaderHeading[]{
  if(headings.some(h=>h.parentId!==null))return headings;
  const levels=flatBookLevels(headings.map(h=>h.text));
  if(!levels)return headings;
  const ancestors:string[]=[];
  return headings.map((heading,i)=>{
    const level=levels[i];
    ancestors.length=level-1;
    const parentId=ancestors.at(-1)??null;
    ancestors.push(heading.id);
    return {...heading,level,parentId};
  });
}

export function noteLevels(headings:readonly ReaderHeading[]){
  const nested=headings.some(h=>h.parentId!==null);
  if(!nested){
    const flat=flatBookLevels(headings.map(h=>h.text));
    if(flat)return flat;
  }
  const byId=new Map<string,number>();
  return headings.map(h=>{
    const level=nested?Math.min(3,(byId.get(h.parentId??'')??0)+1):h.level===1?1:2;
    byId.set(h.id,level);return level;
  });
}

export interface TitleChange {id:string;sourceId:string;before:string;from:number;text:string;level:number}
export interface NoteStructurePlan {noteId:string;digest:string;changes:TitleChange[];skipped:number}

/** Join only through the original block ID. A renamed note, duplicated
 * mapping or a numeric title present in the source is never stripped. */
export function titleChanges(headings:readonly ReaderHeading[],notes:readonly ReaderNotesHeading[]){
  const levels=noteLevels(headings);
  const sources=new Map(headings.map((h,i)=>[h.id,{text:h.text,level:levels[i]}]));
  const seen=new Set<string>(),duplicates=new Set<string>();
  for(const h of notes)if(h.sourceHeadingId){
    if(seen.has(h.sourceHeadingId))duplicates.add(h.sourceHeadingId);
    seen.add(h.sourceHeadingId);
  }
  const changes:TitleChange[]=[];
  for(const h of notes){
    const sourceId=h.sourceHeadingId,from=h.level??2;
    if(h.onDemand||!sourceId||duplicates.has(sourceId)||from!==2)continue;
    const target=sources.get(sourceId);
    if(!target||!target.text.trim()||/[\r\n\x00]/.test(target.text))continue;
    if(h.text===target.text&&from===target.level)continue;
    if(h.text!==target.text&&(!leadingIndex.test(h.text)||
       (h.text.replace(leadingIndex,'')!==target.text&&h.text.replace(leadingIndex,'')!==target.text.replace(leadingIndex,''))))continue;
    changes.push({id:h.id,sourceId,before:h.text,from,...target});
  }
  return changes;
}

export interface NativeHeadingBlock {onDemand?:boolean;id:string;type:string;subType?:string;content:string;sourceHeadingId?:string;readerLevel?:number}

/** Work on a detached native snapshot. Never serialize an editor, an entire
 * document, or anything except the individual, unchanged, plain headings. */
export function prepareTitleUpdates(doc:Document,html:string,blocks:NativeHeadingBlock[],operation:string,source:ReaderHeading[]){
  const template=doc.createElement('template');template.innerHTML=html;
  const nodes=Array.from(template.content.children);
  if(nodes.length!==blocks.length||nodes.some((el,i)=>el.getAttribute('data-node-id')!==blocks[i].id))
    throw Error('笔记正在变化，请稍后重新预览。');
  const byId=new Map(nodes.map(el=>[el.getAttribute('data-node-id'),el]));
  const mapped=blocks.filter(b=>b.type==='h'&&b.sourceHeadingId).map(b=>({
    onDemand:b.onDemand,id:b.id,text:b.content,level:Number(b.subType?.[1]),sourceHeadingId:b.sourceHeadingId!
  }));
  const changes:TitleChange[]=[],updates:{id:string;dataType:'dom';data:string;lockType:true}[]=[];
  let skipped=0;
  const proposals=titleChanges(source,mapped);
  for(const item of proposals){
    const node=byId.get(item.id)!,edit=node.firstElementChild;
    if(node.getAttribute('data-type')!=='NodeHeading'||node.getAttribute('data-subtype')!=='h2'||
       node.getAttribute(READER_ATTRS.operation)!==operation||node.getAttribute(SOURCE_HEADING)!==item.sourceId||
       (node.hasAttribute(NOTE_LEVEL)&&node.getAttribute(NOTE_LEVEL)!=='2')||
       node.getAttribute('fold')==='1'||node.hasAttribute('parent-heading')||
       !edit||edit.getAttribute('contenteditable')!=='true'||edit.childNodes.length!==1||
       edit.firstChild?.nodeType!==3||edit.textContent!==item.before||
       node.children.length!==2||!node.lastElementChild?.classList.contains('protyle-attr')){
      skipped++;continue;
    }
    node.classList.replace('h2','h'+item.level);
    node.setAttribute('data-subtype','h'+item.level);node.setAttribute(NOTE_LEVEL,String(item.level));
    edit.textContent=item.text;
    changes.push(item);updates.push({id:item.id,dataType:'dom',data:node.outerHTML,lockType:true});
  }
  return {changes,updates,skipped};
}
