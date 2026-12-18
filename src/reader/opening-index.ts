import {isValidDocumentRootId as valid} from '../core.ts';
import {indexedDocument} from './host.ts';
import type {ReaderKernelPort} from './kernel.ts';
import {READER_ATTRS as A,type ReaderNativeDocument} from './types.ts';

const changed=()=>Error('阅读资料的归属或索引已变化，请重新打开。');
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const fields=(v:unknown,key:string)=>{
  if(!object(v)||v.id!==key||Object.values(v).some(x=>typeof x!=='string'))throw changed();
  return v as Record<string,string>;
};

/** A bounded, read-only projection. Never authorizes creation, edits, or model
 * requests. The Work view reads it again after mounting the native editors.
 * Keep the normal paginated inventory for very large sets of Reader roles. */
export async function openingIndex(kernel:ReaderKernelPort,source:string,workspace:string,anchors:string[]=[]){
  if(!valid(source)||!valid(workspace)||anchors.length>2||!anchors.every(valid))throw changed();
  // Each scalar projection is bounded by a validated block ID. It gives
  // only the current owner, never the saved paragraph or note content.
  const owners=anchors.map((id,i)=>", (select root_id from blocks where id='"+id+"') as anchor"+i).join('');
  await kernel.call('/api/sqlite/flushTransaction');
  const rows=await kernel.call('/api/query/sql',{stmt:`select d.id,d.root_id,d.type,d.box,d.path,
    p.id as proof,p.root_id as owner,p.parent_id as parent,p.type as kind,p.path as location,p.box as notebook,p.markdown as body${owners}
    from blocks d
    left join attributes a on a.block_id=d.id and a.name='${A.payloadBlock}' and
      (d.id='${workspace}' or exists(select 1 from attributes r where r.block_id=d.id and r.name='${A.role}' and r.value='reader-container'))
    left join blocks p on p.id=a.value and p.root_id=d.id and p.type='c'
    where d.type='d' and (d.id='${source}' or d.id in
    (select block_id from attributes where name='${A.source}' and value='${source}')) order by d.id limit 49`});
  if(!Array.isArray(rows)||!rows.length)throw changed();
  if(rows.length>=49)return;
  const roots=rows.map(indexedDocument);
  const ids=roots.map(r=>r.id);
  for(const row of rows)if(row.proof){if(!valid(row.proof))throw changed();ids.push(row.proof);}
  if(new Set(ids).size!==ids.length)throw changed();
  const attrs=await kernel.call('/api/attr/batchGetBlockAttrs',{ids});
  if(!object(attrs))throw changed();
  const docs=new Map<string,ReaderNativeDocument>(),payloads=new Map<string,string>();
  for(const [i,root] of roots.entries()){
    const {id,box,path}=root,row=rows[i],a=fields(attrs[id],id);
    if(a.type!=='doc')throw changed();
    docs.set(id,{id,notebookId:box,path,attrs:a});
    if(id!==workspace&&a[A.role]!=='reader-container')continue;
    const marker=id===workspace?'reader-workspace-v1':'reader-source-v1';
    if(!row.proof||row.proof!==a[A.payloadBlock]||row.owner!==id||row.parent!==id||row.kind!=='c'||
      row.notebook!==box||row.location!==path||typeof row.body!=='string'||
      fields(attrs[row.proof],row.proof)['custom-hermes-reader-payload']!==marker)throw changed();
    payloads.set(id,row.body);
  }
  const inventory={
    version:()=>kernel.read.version(),
    readDocument:async(id:string)=>docs.get(id)??null,
    findRoleDocuments:async()=>[...docs.values()].filter(d=>d.id!==source)
  };
  const anchorRoots=new Map<string,string>();
  anchors.forEach((id,i)=>{
    const owner=rows[0]['anchor'+i];
    if(valid(owner))anchorRoots.set(id,owner);
  });
  return {inventory,payloads,docs,anchorRoots};
}

export async function checkAnchor(kernel:ReaderKernelPort,root:string,anchor:string){
  if(!valid(root)||!valid(anchor))throw changed();
  await kernel.call('/api/sqlite/flushTransaction');
  const rows=await kernel.call('/api/query/sql',{stmt:`select id,root_id from blocks where id='${anchor}' limit 2`});
  if(!Array.isArray(rows)||rows.length!==1||rows[0]?.id!==anchor||rows[0]?.root_id!==root)throw changed();
}
