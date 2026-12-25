import {isValidDocumentRootId} from '../core.ts';
import type {ReaderTreeNode} from './contracts.ts';
import type {ReaderKernelPort} from './kernel.ts';
import type {SavedWorkMap,AnnotatableMap} from './work-map-types.ts';

export const MAP_NOTE_PREFIX='custom-hermes-reader-map-note-';
export interface MapNote {id:string;parentId:string;text:string;revision:number}
export interface MapNoteSnapshot {mapDocumentId:string;workId:string;sourceDocumentId:string;notes:MapNote[]}
export interface MapNoteChange {note:MapNote;previous:MapNote|null}
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const noteId=(x:unknown):x is string=>typeof x==='string'&&/^note-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const only=(x:Record<string,unknown>,keys:string[])=>Object.keys(x).length===keys.length&&Object.keys(x).every(k=>keys.includes(k));
const bad=()=>Error('这张导图的笔记格式或归属不一致，已停止覆盖。');
export function checkedMapNote(value:unknown):MapNote {
  if(!record(value)||!only(value,['id','parentId','text','revision'])||!noteId(value.id)||typeof value.parentId!=='string'||!value.parentId||value.parentId.length>128||
    typeof value.text!=='string'||!value.text.trim()||value.text.length>4000||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value.text)||
    !Number.isSafeInteger(value.revision)||(value.revision as number)<1)throw bad();
  return {id:value.id,parentId:value.parentId,text:value.text,revision:value.revision as number};
}
export function mapNodeIndex(tree:ReaderTreeNode):Map<string,ReaderTreeNode>{
  const index=new Map<string,ReaderTreeNode>();
  const visit=(n:ReaderTreeNode)=>{if(index.has(n.id))throw bad();index.set(n.id,n);n.children.forEach(visit);};visit(tree);return index;
}
function checkedNodeIndex(map:AnnotatableMap,notes:MapNote[]){
  if(notes.length>500||new TextEncoder().encode(JSON.stringify(notes)).length>256000)throw Error('本图笔记较多，请缩短单条笔记后再保存。');
  const base=mapNodeIndex(map.tree),index=new Map<string,MapNote>();
  for(const note of notes){checkedMapNote(note);if(base.has(note.id)||index.has(note.id))throw bad();index.set(note.id,note);}
  for(const note of notes){let parent=note.parentId;const seen=new Set([note.id]);
    while(!base.has(parent)){if(seen.has(parent)||seen.size>20)throw bad();seen.add(parent);const p=index.get(parent);if(!p)throw bad();parent=p.parentId;}
  }
  return base;
}
export function checkedNotes(map:AnnotatableMap,notes:MapNote[]):MapNote[]{
  checkedNodeIndex(map,notes);
  return notes;
}
/** Native per-node attributes preserve the immutable AI payload and unrelated user attributes. */
export class NativeMapAnnotations {
  constructor(private readonly kernel:ReaderKernelPort,private readonly loadMap:(workId:string,mapId:string)=>Promise<SavedWorkMap>){}
  private async read(map:SavedWorkMap):Promise<MapNoteSnapshot>{
    const attrs=await this.kernel.call('/api/attr/getBlockAttrs',{id:map.mapDocumentId});
    if(!record(attrs))throw bad();
    const notes:MapNote[]=[];
    for(const [key,text] of Object.entries(attrs))if(key.startsWith(MAP_NOTE_PREFIX)){
      if(typeof text!=='string'||text.length>18000)throw bad();let value:unknown;try{value=JSON.parse(text);}catch{throw bad();}
      if(!record(value)||!only(value,['schemaVersion','workId','mapDocumentId','sourceDocumentId','operationId','note'])||value.schemaVersion!==1||
        value.workId!==map.workId||value.mapDocumentId!==map.mapDocumentId||value.sourceDocumentId!==map.sourceDocumentId||value.operationId!==map.operationId)throw bad();
      const note=checkedMapNote(value.note);if(key!==MAP_NOTE_PREFIX+note.id)throw bad();notes.push(note);
    }
    return {workId:map.workId,mapDocumentId:map.mapDocumentId,sourceDocumentId:map.sourceDocumentId,notes:checkedNotes(map,notes)};
  }
  async load(workId:string,mapId:string):Promise<MapNoteSnapshot>{
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(mapId))throw bad();return this.read(await this.loadMap(workId,mapId));
  }
  /** The library writer serializes same-origin clients. Cross-device atomic editing is not promised. */
  async save(workId:string,mapId:string,change:MapNoteChange):Promise<MapNoteSnapshot>{
    const note=checkedMapNote(change.note),previous=change.previous===null?null:checkedMapNote(change.previous);
    if(previous?(previous.id!==note.id||previous.parentId!==note.parentId||note.revision!==previous.revision+1):note.revision!==1)throw bad();
    const map=await this.loadMap(workId,mapId),before=await this.read(map),current=before.notes.find(n=>n.id===note.id);
    if(JSON.stringify(current)===JSON.stringify(note))return before; // Lost receipt: read the same node, never append it again.
    if(JSON.stringify(current??null)!==JSON.stringify(previous))throw Error('这条笔记已在其他窗口修改，请刷新后继续；当前文字仍保留。');
    checkedNotes(map,[...before.notes.filter(n=>n.id!==note.id),note]);
    const payload={schemaVersion:1,workId,mapDocumentId:mapId,sourceDocumentId:map.sourceDocumentId,operationId:map.operationId,note};
    let writeError:unknown;
    try{await this.kernel.call('/api/attr/setBlockAttrs',{id:mapId,attrs:{[MAP_NOTE_PREFIX+note.id]:JSON.stringify(payload)}});}catch(error){writeError=error;}
    const after=await this.read(await this.loadMap(workId,mapId));
    if(JSON.stringify(after.notes.find(n=>n.id===note.id))!==JSON.stringify(note))throw writeError??Error('笔记尚未读回，请保留当前文字并重试保存。');
    return after;
  }
}

/** Internal, read-only projection. Copy only the path to an annotation and
 * reuse the validated index. Evidence and untouched subtrees stay immutable. */
export function annotationProjection(map:AnnotatableMap,notes:MapNote[]){
  const nodes=checkedNodeIndex(map,notes);
  if(!notes.length)return {tree:map.tree,nodes};
  const extra=new Map<string,ReaderTreeNode[]>();
  for(const note of notes){
    const node:ReaderTreeNode={id:note.id,text:note.text,sourceRefs:[],children:[]};
    nodes.set(node.id,node);
    const siblings=extra.get(note.parentId);
    if(siblings)siblings.push(node);else extra.set(note.parentId,[node]);
  }
  // Children can arrive before their parent in the native attributes.
  for(const note of notes){
    const children=extra.get(note.id);
    if(children)nodes.get(note.id)!.children=children;
  }
  const visit=(node:ReaderTreeNode):ReaderTreeNode=>{
    let children:ReaderTreeNode[]|undefined;
    for(let i=0;i<node.children.length;i++){
      const child=visit(node.children[i]);
      if(child!==node.children[i])(children??=node.children.slice())[i]=child;
    }
    const added=extra.get(node.id);
    if(added)(children??=node.children.slice()).push(...added);
    if(!children)return node;
    const projected={...node,children};
    nodes.set(node.id,projected);
    return projected;
  };
  return {tree:visit(map.tree),nodes};
}

/** Callers exporting an editable tree still get their own copy. */
export function annotatedMap(map:AnnotatableMap,notes:MapNote[]):ReaderTreeNode {
  return structuredClone(annotationProjection(map,notes).tree);
}
