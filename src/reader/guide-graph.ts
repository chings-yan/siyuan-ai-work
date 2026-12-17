import type {StoragePort} from '../work/store.ts';
import type {ReaderHeading,ReaderTreeNode,MapReadingRole} from './contracts.ts';
import type {ChapterGuide} from './document-analysis-service.ts';
import {learningSections} from './learning-answer.ts';
import {guideBindings,ReadingRoute} from './reading-route.ts';
import type {AnnotatableMap} from './work-map-types.ts';
import {checkedMapNote,checkedNotes,type MapNoteChange,type MapNoteSnapshot} from './map-annotations.ts';

const node=(id:string,text:string,readingRole?:MapReadingRole):ReaderTreeNode=>({
  id,text,readingRole,children:[],sourceRefs:[]
});

/** One tree for all three scopes. Personal branches keep the same parent IDs
 * as the view widens. Quotes are separate from claims and open questions. */
export function buildGuideGraph(title:string,outline:readonly ReaderHeading[],chapters:readonly ChapterGuide[],pdf:boolean){
  const headings=pdf?[]:outline;
  const route=new ReadingRoute(headings),bindings=guideBindings(headings,chapters);
  const tree=node('book',title,'topic'),sections=new Map<string,ReaderTreeNode>();
  const owners=new Map<string,ReaderHeading>(),sources=new Map<string,ReaderHeading>();
  const byHeading=new Map<string,ReaderTreeNode>(),locations=new Map<string,ChapterGuide>();
  const captions=new Map<string,{label:string;text:string}>();
  function labeled(id:string,label:string,text:string,role?:MapReadingRole){
    captions.set(id,{label,text});
    return node(id,text,role);
  }
  function section(c:ChapterGuide){
    const root=node('section-'+c.unit,c.title.split(' › ').at(-1)!,'topic');
    sections.set(c.id,root);locations.set(root.id,c);
    if(!c.ready||!c.questions.length){
      root.children.push(labeled(root.id+'-state','导读进度',c.ready?'本节没有提炼出问题':'本节导读尚未就绪'));
      return root;
    }
    c.questions.forEach((q,i)=>{
      const topic=labeled(root.id+'-q'+i,'核心问题',q.question,'topic');
      root.children.push(topic);
      const parts=learningSections(q.answer);
      if(!parts.length)topic.children.push(node(topic.id+'-answer',q.answer,'claim'));
      parts.forEach((part,j)=>{
        const caveat=['边界','反例','对照'].includes(part.label);
        topic.children.push(labeled(topic.id+'-a'+j,part.label,part.text,caveat?'caveat':'claim'));
      });
      q.support.forEach((s,j)=>topic.children.push(labeled(topic.id+'-quote'+j,'原文依据',s.quote)));
      if(q.reflection)topic.children.push(labeled(topic.id+'-think','想一想',q.reflection,'inference'));
    });
    return root;
  }
  for(const h of headings){
    const c=bindings.bySource.get(h.id);
    const entry=c?section(c):node('heading-'+h.id,h.text,'topic');
    const parent=h.parentId?byHeading.get(h.parentId):undefined;
    (parent??tree).children.push(entry);byHeading.set(h.id,entry);sources.set(entry.id,h);
    const owner=route.chapter(h.id);if(owner)owners.set(entry.id,owner);
  }
  // The source may contain an untitled prologue, missing titles or repeated
  // names. Keep those units readable, never guess a native jump target.
  for(const c of chapters)if(!sections.has(c.id))tree.children.push(section(c));
  return {tree,sections,owners,sources,locations,byHeading,captions};
}
export type GuideGraph=ReturnType<typeof buildGuideGraph>;

/** Local guide graphs never masquerade as saved AI documents. Persist only
 * the user's additions. The checked analysis remains the source of the tree. */
export class GuideBranches {
  private readonly key:string;
  constructor(private readonly storage:StoragePort,private readonly map:AnnotatableMap){
    this.key='reader-guide-branches-v1-'+map.mapDocumentId;
  }
  async load(workId:string,mapId:string){
    if(workId!==this.map.workId||mapId!==this.map.mapDocumentId)throw Error('导读图已切换，请重新打开。');
    return this.map;
  }
  async loadNotes(workId:string,mapId:string):Promise<MapNoteSnapshot>{
    const {sourceDocumentId,operationId}=await this.load(workId,mapId);
    const value=await this.storage.loadData(this.key) as (MapNoteSnapshot&{schemaVersion:number;operationId:string})|undefined;
    if(value!==undefined&&(!value||value.schemaVersion!==1||value.operationId!==operationId||
      value.workId!==workId||value.sourceDocumentId!==sourceDocumentId||value.mapDocumentId!==mapId||
      Object.keys(value).length!==6||!Array.isArray(value.notes)))throw Error('导读图的个人分支无法核对，已保留原记录。');
    return {workId,mapDocumentId:mapId,sourceDocumentId,notes:checkedNotes(this.map,value?.notes??[])};
  }
  async saveNote(workId:string,mapId:string,change:MapNoteChange){
    const write=async()=>{
      const before=await this.loadNotes(workId,mapId);
      const note=checkedMapNote(change.note),previous=change.previous&&checkedMapNote(change.previous);
      const old=before.notes.find(n=>n.id===note.id)??null;
      if(JSON.stringify(old)===JSON.stringify(note))return before;
      if(JSON.stringify(old)!==JSON.stringify(previous)||note.revision!==(old?.revision??0)+1||
        old&&old.parentId!==note.parentId)throw Error('该分支已变化，请保留草稿并重新打开导图。');
      const notes=checkedNotes(this.map,[...before.notes.filter(n=>n.id!==note.id),note]);
      await this.storage.saveData(this.key,{...before,notes,schemaVersion:1,operationId:this.map.operationId});
      const after=await this.loadNotes(workId,mapId);
      if(JSON.stringify(after.notes)!==JSON.stringify(notes))throw Error('图上笔记尚未完整保存，请保留草稿。');
      return after;
    };
    return globalThis.navigator?.locks?navigator.locks.request(this.key,{mode:'exclusive'},write):write();
  }
}
