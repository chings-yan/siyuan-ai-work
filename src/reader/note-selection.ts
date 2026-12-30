import {notebookLabels,type NotebookKind} from './notebook.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderSourceCandidate,ReaderWorkspace} from './contracts.ts';
import type {ReaderKernelPort} from './kernel.ts';
import {PRIMARY_PDF_SOURCE_ATTR, READER_ATTRS as A, type ReaderNativeDocument} from './types.ts';

export const LINKED_NOTES_ATTR = 'custom-hermes-reader-linked-notes-id';
export const NOTES_INIT_ATTR = 'custom-hermes-reader-notes-init-state';
export type NoteBinding = Pick<ReaderWorkspace,'sourceDocumentId'|'notesDocumentId'|'linkedNotesDocumentId'>;
export const noteBindingChanged = () => Error('当前资料的笔记已变化，请重新打开或选择。');

export function assertCanonicalNote(owner:NoteBinding, attrs:Record<string,string>):void {
  if (attrs.id!==owner.notesDocumentId || attrs.type!=='doc' || attrs[A.role]!=='reader-notes' ||
      attrs[A.schema]!=='1' || attrs[A.source]!==owner.sourceDocumentId || !attrs[A.operation]?.trim() ||
      Object.hasOwn(attrs,A.workspace) || Object.hasOwn(attrs,A.work) || attrs[NOTES_INIT_ATTR]!=='ready') {
    throw Error('共享笔记的原生归属或初始化状态无法核验。');
  }
}

export function assertNoteWorkspace(expected:ReaderWorkspace, actual:ReaderWorkspace):void {
  if (actual.workspaceId!==expected.workspaceId || actual.sourceDocumentId!==expected.sourceDocumentId ||
      actual.containerId!==expected.containerId || actual.notesDocumentId!==expected.notesDocumentId ||
      actual.outlineMapDocumentId!==expected.outlineMapDocumentId || actual.linkedNotesDocumentId!==expected.linkedNotesDocumentId) {
    throw noteBindingChanged();
  }
}

export function isReaderNoteHeading(block:{type:string;subType?:string;readerLevel?:number}, linked:boolean):boolean {
  return block.type==='h' && (linked ? /^h[1-6]$/.test(block.subType ?? '') : block.subType==='h'+(block.readerLevel??2));
}

const ordinaryOnly = () => Error('请选择普通思源笔记。原文、项目主文档、任务和 Reader 管理文档不能作为关联笔记。');
const readerAttribute = (key:string) => key.startsWith('custom-hermes-reader-');
const controlPrefixes = ['custom-hermes-reader-','custom-ai-work-','custom-task-','custom-tasknote-'];
const taskBindings = ['custom-bind-reminders','custom-bind-milestones'];
const controlAttribute = (key:string) => controlPrefixes.some(prefix=>key.startsWith(prefix)) || taskBindings.includes(key);

/** Apply the same root-attribute exclusions to the indexed picker, before its page limit. */
export function noteSearchFilter(owner:NoteBinding):string {
  if (!isValidDocumentRootId(owner.sourceDocumentId) || !isValidDocumentRootId(owner.notesDocumentId)) throw noteBindingChanged();
  const controls = [...controlPrefixes.map(prefix=>"a.name glob '"+prefix+"*'"),...taskBindings.map(key=>"a.name='"+key+"'")];
  return `and b.id not in ('${owner.sourceDocumentId}','${owner.notesDocumentId}') and length(trim(b.content))>0
    and not exists (select 1 from attributes a where a.block_id=b.id and trim(a.value)!='' and (${controls.join(' or ')}))`;
}

function isDocument(doc:ReaderNativeDocument|null, id:string):doc is ReaderNativeDocument {
  return !!doc && doc.id===id && doc.attrs.id===id && doc.attrs.type==='doc' && isValidDocumentRootId(doc.notebookId) &&
    doc.path.startsWith('/') && doc.path.endsWith('/'+id+'.sy') && doc.path.slice(1,-3).split('/').every(isValidDocumentRootId);
}

// An alternate notebook is a direct child of this material's canonical
// note. It has no role or source attributes of its own. An arbitrary
// ordinary document under a managed tree is still ineligible for linking.
export const NOTEBOOK_ATTR='custom-hermes-reader-notebook';
export function notebookKind(owner:NoteBinding,doc:ReaderNativeDocument):NotebookKind|undefined{
  const mark=doc.attrs[NOTEBOOK_ATTR],kind=mark?.split('/').at(-1);
  if(kind&&Object.hasOwn(notebookLabels,kind)&&mark===owner.notesDocumentId+'/'+doc.id+'/'+kind)return kind as NotebookKind;
}
export function ownedNotebook(owner:NoteBinding,canonical:ReaderNativeDocument,doc:ReaderNativeDocument){
  const kind=notebookKind(owner,doc);
  return kind&&isDocument(doc,doc.id)&&canonical.id===owner.notesDocumentId&&canonical.notebookId===doc.notebookId&&
    doc.path===canonical.path.slice(0,-3)+'/'+doc.id+'.sy'&&doc.attrs[A.operation]===canonical.attrs[A.operation]&&
    !Object.entries(doc.attrs).some(([k,v])=>k!==NOTEBOOK_ATTR&&k!==A.operation&&controlAttribute(k)&&v.trim())?kind:undefined;
}

/** Resolve just the explicit destination. It can live in another notebook or be moved/renamed. */
export async function readLinkedNote(kernel:ReaderKernelPort, owner:NoteBinding, id:string):Promise<ReaderNativeDocument> {
  if (!isValidDocumentRootId(id) || id===owner.sourceDocumentId || id===owner.notesDocumentId) throw ordinaryOnly();
  const doc = await kernel.read.readDocument(id);
  if (!doc) throw Error('关联笔记不存在，或所在笔记本尚未打开。');
  if (!isDocument(doc,id) || !doc.attrs.title?.trim() || doc.attrs.title.length>512 || /[\r\n\u0000]/.test(doc.attrs.title)) throw ordinaryOnly();
  if(doc.attrs[NOTEBOOK_ATTR]){
    const canonical=await kernel.read.readDocument(owner.notesDocumentId);
    if(!isDocument(canonical,owner.notesDocumentId)||!ownedNotebook(owner,canonical,doc))throw ordinaryOnly();
    assertCanonicalNote(owner,canonical.attrs);
    // The parent contains Reader metadata by design. Check the child itself.
    await assertNoPayload(kernel,id,[id]);
    return doc;
  }
  if (Object.entries(doc.attrs).some(([key,value])=>value.trim() && controlAttribute(key))) {
    throw ordinaryOnly();
  }
  const pathIds = doc.path.slice(1,-3).split('/');
  for (let i=0;i<pathIds.length-1;i++) {
    const parent = await kernel.read.readDocument(pathIds[i]);
    if (!isDocument(parent,pathIds[i]) || parent.notebookId!==doc.notebookId || parent.path!=='/'+pathIds.slice(0,i+1).join('/')+'.sy' ||
        Object.entries(parent.attrs).some(([key,value])=>readerAttribute(key) && value.trim())) throw ordinaryOnly();
  }
  await assertNoPayload(kernel,id,pathIds);
  return doc;
}

async function assertNoPayload(kernel:ReaderKernelPort,id:string,pathIds:string[]){
  // Partially created Reader and Work roots can have a marked body before the root gets its role.
  const roots = pathIds.map(part=>"'"+part+"'").join(',');
  await kernel.call('/api/sqlite/flushTransaction');
  const markers = await kernel.call('/api/query/sql',{stmt:`select b.id from attributes a join blocks b on b.id=a.block_id
    where b.root_id in (${roots}) and a.value!='' and (a.name in ('custom-hermes-reader-payload','${PRIMARY_PDF_SOURCE_ATTR}')
    or (b.root_id='${id}' and a.name='custom-ai-work-create-op')) limit 1`});
  if (!Array.isArray(markers) || markers.length!==0) throw ordinaryOnly();
}

// A human-readable path in SiYuan is relative to a notebook. Detect
// collisions only in the displayed results, without opening any documents.
export function duplicateNoteLocations(items:readonly ReaderSourceCandidate[]){
  const seen=new Map<string,string>(),duplicates=new Set<string>();
  for(const item of items){
    const key=JSON.stringify([item.title,item.path]);
    const prior=seen.get(key);
    if(prior){duplicates.add(prior);duplicates.add(item.documentId);}
    else seen.set(key,item.documentId);
  }
  return duplicates;
}
