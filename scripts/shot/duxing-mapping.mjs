import {TaskError} from './core.mjs';
// Adapter for the verified v0.4.87 TodoService input contract. Does not perform
// any write, create a notebook, set a source document, or implement persistence.
export function toTodoInput(row,{notebook,source}={}){
 if(!row||typeof row.title!=='string'||!row.title.trim())throw new TaskError('TITLE_REQUIRED');
 if(row.note&&row.note.length>500)throw new TaskError('NOTE_INVALID');
 const due=row.plannedDate?(row.plannedTime?row.plannedDate+'T'+row.plannedTime:row.plannedDate):undefined;
 const deadline=row.dueDate?(row.dueTime?row.dueDate+'T'+row.dueTime:row.dueDate):undefined;
 return {title:row.title,...(notebook?{notebook}:{}),...(source?{source}:{}),fields:{...(row.projectId?{workId:row.projectId}:{}),...(due?{due}:{}),...(deadline?{deadline}:{}),...(row.note?{note:row.note}:{})}};
}
