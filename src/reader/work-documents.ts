import {bookSourceAttribute} from '../work/service.ts';
import {isValidDocumentRootId} from '../core.ts';
import {ReaderKernel,type ReaderKernelPort} from './kernel.ts';
import {PRIMARY_PDF_SOURCE_ATTR,READER_ATTRS} from './types.ts';

const reservedRootAttrs = Object.values(READER_ATTRS).filter(name => name !== READER_ATTRS.role);
const readerMetadata = `((a.name = '${READER_ATTRS.role}' and a.value != '')
 or a.name in (${reservedRootAttrs.map(name => "'"+name+"'").join(',')}))`;
const batchSize = 100;
export const WORK_SOURCE_LIMIT = 500;

// A partially created root can already contain a native payload block before its root attributes are written.
const ordinaryRoot = `not exists (
 with recursive ancestors(id, remaining) as (
  select b.id, substr(b.path, 2)
  union all
  select substr(remaining, 1, instr(remaining, '/') - 1), substr(remaining, instr(remaining, '/') + 1)
  from ancestors where instr(remaining, '/') > 0
 )
 select 1 from ancestors where
  exists (select 1 from attributes a where a.block_id = ancestors.id and ${readerMetadata})
  or exists (select 1 from blocks p join attributes a on a.block_id = p.id where p.root_id = ancestors.id
   and a.name = 'custom-hermes-reader-payload')
  or not exists (select 1 from blocks r where r.id = ancestors.id and r.root_id = r.id and r.type = 'd'
   and r.box = b.box and (r.id = b.id or instr(b.path, substr(r.path, 1, length(r.path) - 3) || '/') = 1))
 )`;

/** Reader-generated children must not exhaust Work's original document inventory. */
export class ReaderWorkDocuments {
 constructor(private readonly kernel:ReaderKernelPort=new ReaderKernel()){}
 sourcesWithReaderRecords(ids: string[]): Promise<Set<string>> {return this.sourcesWithRoles(ids,false);}
 sourcesWithPdfAttachments(ids: string[]): Promise<Set<string>> {return this.sourcesWithRoles(ids,true);}
 private async sourcesWithRoles(ids:string[],pdfOnly:boolean):Promise<Set<string>> {
  const candidates = [...new Set(ids.filter(isValidDocumentRootId))], sources = new Set<string>();
  if (!candidates.length) return sources;
  await this.kernel.call('/api/sqlite/flushTransaction');
  for (let start = 0; start < candidates.length; start += batchSize) {
   const batch = candidates.slice(start, start + batchSize);
   const requested=batch.map(id=>"'"+id+"'").join(',');
   const role=pdfOnly?`and exists (select 1 from attributes r where r.block_id=d.id and r.name='${READER_ATTRS.role}' and r.value='reader-attachment')`:'';
   const rows = await this.kernel.call('/api/query/sql', {stmt: `select distinct a.value as source_id from attributes a
    join blocks d on d.id = a.block_id and d.type = 'd' and d.root_id = d.id
    where a.name = '${READER_ATTRS.source}' and a.value in (${requested}) ${role}
    union select a.block_id as source_id from attributes a join blocks d on d.id=a.block_id and d.type='d' and d.root_id=d.id
    where a.name='${PRIMARY_PDF_SOURCE_ATTR}' and a.block_id in (${requested}) and a.value=a.block_id limit ${batch.length+1}`});
   if (!Array.isArray(rows) || rows.length > batch.length) throw Error('Reader 资料来源索引无法核验');
   for (const row of rows) {
    if (!row || !batch.includes(row.source_id) || sources.has(row.source_id)) throw Error('Reader 资料来源索引无法核验');
    sources.add(row.source_id);
   }
  }
  return sources;
 }
 async readableDocuments(ids: string[],readIndex:ReaderKernelPort['call']=this.kernel.call.bind(this.kernel)): Promise<Set<string>> {
  return new Set((await this.readablePaths(ids,readIndex,false)).keys());
 }
 async readablePaths(ids:string[],readIndex:ReaderKernelPort['call']=this.kernel.call.bind(this.kernel),includeTitles:boolean|'shelf'=true){
  const candidates = [...new Set(ids.filter(isValidDocumentRootId))];
  const readable = new Map<string,{path:string;box:string;title?:string;bookSourceId?:string}>();
  if (!candidates.length) return readable;
  await readIndex('/api/sqlite/flushTransaction');
  const primary=includeTitles==='shelf'?`, (select value from attributes where block_id=b.id and name='${bookSourceAttribute}' limit 1) as book_source_id`:'';
  for (let start = 0; start < candidates.length; start += batchSize) {
   const batch = candidates.slice(start, start + batchSize), requested = new Set(batch);
   // Read the document and its ancestor IDs from /parent/child.sy, using indexed ID lookups.
   const rows = await readIndex('/api/query/sql', {stmt: `select b.id, b.box, b.path${includeTitles?', b.content':''}${primary} from blocks b
    where b.id in (${batch.map(id => `'${id}'`).join(',')}) and b.type = 'd' and b.root_id = b.id
    and ${ordinaryRoot} limit ${batch.length + 1}`});
   if (!Array.isArray(rows) || rows.length > batch.length) throw Error('资料的 Reader 身份无法核验');
   for (const row of rows) {
    if (!row || !requested.has(row.id) || readable.has(row.id) || !isValidDocumentRootId(row.box) ||
        typeof row.path !== 'string' || !row.path.startsWith('/') || !row.path.endsWith(`/${row.id}.sy`) ||
        !row.path.slice(1, -3).split('/').every(isValidDocumentRootId)) throw Error('资料的 Reader 身份无法核验');
    if (includeTitles && typeof row.content !== 'string') throw Error('资料名称暂不可读取，请刷新核对');
    readable.set(row.id,{path:row.path,box:row.box,...(includeTitles?{title:row.content}:{}),
      ...primary&&isValidDocumentRootId(row.book_source_id)&&{bookSourceId:row.book_source_id}});
   }
  }
  return readable;
 }
 async list(workId:string):Promise<string[]>{
  if(!isValidDocumentRootId(workId))throw Error('项目标识无效');
  const root=await this.kernel.read.readDocument(workId);
  if(!root||root.id!==workId||root.attrs[READER_ATTRS.role])throw Error('项目主文档不可核验');
  const prefix=root.path.slice(0,-3)+'/',quote=(v:string)=>"'"+v.replace(/'/g,"''")+"'";
  await this.kernel.call('/api/sqlite/flushTransaction');
  const rows=await this.kernel.call('/api/query/sql',{stmt:`select b.id, b.path from blocks b where b.type = 'd' and b.root_id = b.id and b.box = ${quote(root.notebookId)}
   and instr(b.path, ${quote(prefix)}) = 1 and ${ordinaryRoot} order by b.path limit ${WORK_SOURCE_LIMIT+1}`});
  if(!Array.isArray(rows)||rows.some(r=>!r||!isValidDocumentRootId(r.id)||typeof r.path!=='string'||!r.path.startsWith(prefix)||!r.path.endsWith('/'+r.id+'.sy'))||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('项目资料目录无法完整核验');
  if(rows.length>WORK_SOURCE_LIMIT)throw Error(`项目资料过多（超过 ${WORK_SOURCE_LIMIT} 篇），未显示不完整列表`);
  return rows.map(r=>r.id);
 }
}
