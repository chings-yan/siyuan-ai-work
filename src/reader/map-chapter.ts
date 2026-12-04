import {isValidDocumentRootId} from '../core.ts';
import type {ReaderMapScope} from './contracts.ts';
import type {ReaderKernelPort} from './kernel.ts';
import type {ReaderNativeDocument} from './types.ts';

const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);

/** SiYuan supplies the ordered section boundary, including subheadings up to the next peer. */
export async function nativeMapChapter(kernel:ReaderKernelPort,source:ReaderNativeDocument,scope:Extract<ReaderMapScope,{kind:'chapter'}>) {
  const {headingId,headingTitle}=scope;
  const children=await kernel.call('/api/block/getHeadingChildrenIDs',{id:headingId});
  const invalid=()=>Error('原文章节的归属、标题或正文已变化，请重新选择章节。');
  if(children!==null&&!Array.isArray(children))throw invalid();
  const ids=[headingId,...(children??[])];
  if(!ids.every(isValidDocumentRootId)||ids.includes(source.id)||new Set(ids).size!==ids.length)throw invalid();
  await kernel.call('/api/sqlite/flushTransaction');
  // Keep each identity query below SiYuan's result limit. Read every block or reject the section.
  for(let start=0;start<ids.length;start+=32){
    const batch=ids.slice(start,start+32);
    const rows=await kernel.call('/api/query/sql',{stmt:`select id,root_id,box,path,type,case when id='${headingId}' then content end as content from blocks where id in (${batch.map(id=>"'"+id+"'").join(',')}) limit 33`});
    if(!Array.isArray(rows)||rows.length!==batch.length)throw invalid();
    const found=new Set<string>();
    for(const row of rows){
      if(!record(row)||typeof row.id!=='string'||!batch.includes(row.id)||found.has(row.id)||row.root_id!==source.id||
          row.box!==source.notebookId||row.path!==source.path||row.id===headingId&&(row.type!=='h'||row.content!==headingTitle))throw invalid();
      found.add(row.id);
    }
  }
  const bytes=await kernel.call('/api/block/getBlockKramdowns',{ids,notebook:source.notebookId});
  if(!record(bytes)||Object.keys(bytes).length!==ids.length||!ids.every(id=>typeof bytes[id]==='string'&&Object.hasOwn(bytes,id)))throw invalid();
  const blocks=ids.map(id=>bytes[id] as string);
  return {blocks,fingerprint:JSON.stringify([ids,blocks])};
}
