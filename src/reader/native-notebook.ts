import type {ReaderKernelPort} from './kernel.ts';
import type {ReaderNativeDocument} from './types.ts';
import {READER_ATTRS as A} from './types.ts';
import type {ReaderWorkspace} from './contracts.ts';
import {NOTEBOOK_ATTR,ownedNotebook} from './note-selection.ts';
import {NOTE_LEVEL,SOURCE_HEADING} from './note-structure.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {NotebookPlan,NotebookSummary} from './notebook.ts';

// Used only for the compact filter. A renamed heading is a user contribution,
// even when the following paragraph is still empty.
export const INITIAL_TITLE='custom-hermes-reader-initial-title';
export async function titleDigest(text:string){
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text.trim()));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
}

export function notebookEntry(workspace:ReaderWorkspace,canonical:ReaderNativeDocument,doc:ReaderNativeDocument):NotebookSummary|undefined{
  const kind=ownedNotebook(workspace,canonical,doc);
  if(kind&&doc.attrs.title?.trim())return {documentId:doc.id,title:doc.attrs.title,kind};
}

// Create a new native child in one operation. No default note or existing
// destination is a fallback for a failed write.
export async function writeNotebook(options:{
  kernel:ReaderKernelPort;canonical:ReaderNativeDocument;workspace:ReaderWorkspace;
  plan:NotebookPlan;nextId:()=>string;escapeHeading:(s:string)=>string;
  authorize:()=>Promise<void>;
}):Promise<NotebookSummary>{
  const {kernel,canonical,workspace,plan}=options;
  const reserved=new Set<string>();
  function allocate(){
    const id=options.nextId();
    if(!isValidDocumentRootId(id)||reserved.has(id))throw Error('未能分配笔记位置。');
    reserved.add(id);return id;
  }
  const documentId=allocate(),title=plan.title.trim(),operation=canonical.attrs[A.operation];
  if(!/^[a-f\d-]{36}$/i.test(operation))throw Error('请重新打开资料，核对默认笔记。');
  const mark=[canonical.id,documentId,plan.kind].join('/');
  const blocks:{id:string;type:string;level?:number;sourceId?:string}[]=[];
  const lines:string[]=[];
  function writingLine(){
    const id=allocate();blocks.push({id,type:'p'});
    lines.push('\u200b\n{: id="'+id+'" '+A.operation+'="'+operation+'"}\n');
  }
  if(plan.kind==='blank')writingLine();
  const initial=await Promise.all(plan.lines.map(l=>l.sourceId?null:titleDigest(l.text)));
  for(const [index,line] of plan.lines.entries()){
    const id=allocate();
    blocks.push({id,type:'h',level:line.level,sourceId:line.sourceId});
    const text=options.escapeHeading(line.text).replace(/[()$~^=]/g,'\\$&');
    lines.push('#'.repeat(line.level)+' '+text+'\n{: id="'+id+'" '+A.operation+'="'+operation+
      '" '+(initial[index]?INITIAL_TITLE+'="'+initial[index]+'" ':'')+SOURCE_HEADING+'="'+(line.sourceId??'')+'" '+NOTE_LEVEL+'="'+line.level+'"}\n');
    writingLine();
  }
  const markdown=lines.join('\n');
  if(await kernel.call('/api/block/checkBlockExist',{id:documentId})!==false)throw Error('笔记位置已被使用，请重试。');
  await options.authorize();
  let failure:unknown;
  try{
    await kernel.call('/api/filetree/createDocByParent',{notebook:canonical.notebookId,parentID:canonical.id,
      id:documentId,title:{format:'plain',text:title},markdown});
  }catch(e){failure=e;}
  // Lost acknowledgement: require this exact parent, allocated IDs and proof.
  const doc=await kernel.read.readDocument(documentId);
  if(!doc)throw failure??Error('尚未确认创建结果。请先检查笔记列表。');
  const invalid=()=>Error('新笔记的标题或位置尚未确认。原笔记已保留，请检查思源文档。');
  if(doc.id!==documentId||doc.attrs.id!==documentId||doc.attrs.type!=='doc'||doc.notebookId!==canonical.notebookId||
    doc.path!==canonical.path.slice(0,-3)+'/'+documentId+'.sy'||doc.attrs.title!==title||
    doc.attrs[A.operation]||doc.attrs[NOTEBOOK_ATTR]||doc.attrs[A.role])throw invalid();
  const children=await kernel.call('/api/block/getChildBlocks',{id:documentId});
  if(!Array.isArray(children)||children.length!==blocks.length||blocks.some((b,i)=>
    b.id!==children[i]?.id||b.type!==children[i]?.type||b.level&&children[i]?.subType!=='h'+b.level))throw invalid();
  const proof=blocks.filter((b,i)=>i===0||b.level);
  for(let i=0;i<proof.length;i+=100){
    const batch=proof.slice(i,i+100);
    const attrs=await kernel.call('/api/attr/batchGetBlockAttrs',{ids:batch.map(b=>b.id)}) as Record<string,Record<string,string>>;
    for(const b of batch){
      const a=attrs?.[b.id];
      if(!a||a[A.operation]!==operation||b.level&&(a[NOTE_LEVEL]!==String(b.level)||(a[SOURCE_HEADING]||'')!==(b.sourceId??'')))throw invalid();
    }
  }
  // Finish labeling the child even if the tab closed during creation.
  // Switching the active note has a separate binding and navigation check.
  try{
    await kernel.call('/api/attr/setBlockAttrs',{id:documentId,attrs:{[NOTEBOOK_ATTR]:mark,[A.operation]:operation,'custom-sy-heading-number':'false'}});
  }catch(e){failure=e;}
  const saved=await kernel.read.readDocument(documentId);
  const entry=saved&&notebookEntry(workspace,canonical,saved);
  if(!entry||entry.kind!==plan.kind)throw failure??invalid();
  return entry;
}
