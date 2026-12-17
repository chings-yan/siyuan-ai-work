import type {ReaderAiMap,ReaderLibraryPort,ReaderWorkspace} from './contracts.ts';
import type {SavedWorkMap,WorkMapPort,WorkMapPreview} from './work-map-types.ts';
import type {NotebookMap} from './notebook.ts';

type Origin={workspace:ReaderWorkspace;workId?:string;pdf:boolean};
function sameArticle({workspace}:Origin,entry:Pick<ReaderAiMap,'workspaceId'|'sourceDocumentId'>){
  return entry.workspaceId===workspace.workspaceId&&entry.sourceDocumentId===workspace.sourceDocumentId;
}

// Only the verified AI payload can supply headings. Neither the chapter outline
// nor the locally assembled guide (including personal annotations) is an AI map.
export function aiNotebookSource(origin:Origin,map:ReaderAiMap|SavedWorkMap|WorkMapPreview):NotebookMap|undefined{
  if(!sameArticle(origin,map)||!map.generatedBy?.agent||
    (origin.workId&&(!('workId' in map)||map.workId!==origin.workId))||
    Boolean(map.scope?.kind.startsWith('pdf-'))!==origin.pdf)return;
  const {tree}=map;
  if('mapDocumentId' in map){
    if(map.kind!=='ai'||map.mapDocumentId===origin.workspace.outlineMapDocumentId)return;
    return {id:map.mapDocumentId,label:'已保存 · '+map.title,read:async()=>tree};
  }
  if(!origin.workId||!map.operationId)return;
  return {id:'preview',label:'AI 预览 · '+map.title,read:async()=>tree};
}

export class IncompatibleNotebookMap extends Error {
  constructor(){super('这张 AI 导图与当前资料不匹配，请选择其他导图。');}
}

export async function notebookMaps(options:Origin&{
  library:ReaderLibraryPort;maps?:WorkMapPort;selectedId?:string|null;
}):Promise<{items:NotebookMap[];warning:string;pending?:boolean}>{
  const {library,workspace,workId,maps,pdf,selectedId}=options;
  const items:NotebookMap[]=[];
  let warning='',pending=false;

  // Summary rows do not include the PDF/document scope. Keep listing cheap,
  // then verify the selected archive entry again before exposing its text.
  function saved(id:string,title:string,load:()=>Promise<ReaderAiMap>){
    if(id===workspace.outlineMapDocumentId)return;
    items.push({id,label:'已保存 · '+title,read:async()=>{
      const source=aiNotebookSource(options,await load());
      if(!source||source.id!==id)throw new IncompatibleNotebookMap();
      return source.read();
    }});
  }
  if(maps&&workId){
    const [draft,list]=await Promise.allSettled([maps.current(workId),maps.list(workId)]);
    if(draft.status==='fulfilled'){
      const value=draft.value;
      if(value&&value.workId===workId&&sameArticle(options,value)){
        pending=value.state==='pending'&&Boolean(value.scope?.kind.startsWith('pdf-'))===pdf;
        if(value.previewUnavailable)warning='这张 AI 导图预览的原文范围暂时无法核验。';
        else if(value.state==='preview'&&value.preview&&value.preview.operationId===value.operationId){
          const preview=aiNotebookSource(options,value.preview);
          if(preview?.id==='preview')items.push(preview);
        }
      }
    }else warning='AI 导图预览暂时无法读取。';
    if(list.status==='fulfilled'){
      for(const entry of list.value){
        if(!sameArticle(options,entry))continue;
        const id=entry.mapDocumentId;
        saved(id,entry.title,()=>maps.load(workId,id));
      }
    }else warning='已保存的 AI 导图暂时无法读取。';
  }else if(!workId&&!pdf){
    try{
      for(const entry of await library.listAiMaps(workspace)){
        const id=entry.mapDocumentId;
        saved(id,entry.title,()=>library.loadAiMap(workspace,id));
      }
    }catch{warning='已保存的 AI 导图暂时无法读取。';}
  }else warning='当前阅读方式无法读取 AI 导图。请在工作区打开这份资料。';
  const index=items.findIndex(item=>item.id===selectedId);
  if(index>0)items.unshift(...items.splice(index,1));
  return {items,warning,pending};
}
