import {taskScheduleText} from '../todos/timing.ts';
import {projectTodos} from '../todos/projection.ts';
import type {TodoService,TodoState} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';
import {safe} from './calendar-plan-view.ts';

// A project is the single owner of a task. Offer only unassigned inbox tasks
// here. Moving between projects has its own review for dependencies and links.
export function mountInboxPicker(dialog:HTMLElement,service:Pick<TodoService,'kernel'|'read'>,
    project:string,today:string,live:()=>boolean,select:(task:NativeTodo,state:TodoState)=>void){
  dialog.innerHTML='<p>从收集箱选择一项未分配的任务，归入'+
    (project?'「'+safe(project)+'」':'当前项目')+'。原文和排期保留。</p>'+
    '<input type="search" aria-label="搜索收集箱任务" placeholder="搜索收集箱任务" maxlength="128" autocomplete="off">'+
    '<div data-pt-options role="status"></div><footer><button type="button" data-pt="cancel">取消</button></footer>';
  const input=dialog.querySelector('input')!,list=dialog.querySelector<HTMLElement>('[data-pt-options]')!;
  const cursors:(string|undefined)[]=[undefined];
  let timer:ReturnType<typeof setTimeout>|undefined,version=0;
  function search(wait=false){
    clearTimeout(timer);
    const ticket=++version;
    const current=()=>live()&&ticket===version;
    list.onclick=null;list.textContent='正在读取任务…';
    const fetch=async()=>{
      try{
        const state=await service.read();
        if(!current())return;
        const {rows,next}=await projectTodos(service.kernel,state,{
          view:'inbox',cursor:cursors.at(-1),search:input.value.trim()||undefined,limit:8
        },current);
        if(!current())return;
        list.innerHTML=(rows.map((task,i)=>{
          const date=taskScheduleText(state.items[task.id],task.done,today);
          return '<button type="button" data-pt-candidate="'+i+'"><span>'+safe(task.title||'未命名任务')+
            (date?'<small>'+safe(date)+'</small>':'')+ '</span><b>移入项目</b></button>';
        }).join('')||(next?'本页没有匹配的任务。':input.value.trim()?'没有找到匹配的任务。':'暂无未分配的任务。'))+
          (cursors.length>1?'<button type="button" data-pt-prev>上一页</button>':'')+
          (next?'<button type="button" data-pt-next>下一页</button>':'');
        list.onclick=e=>{
          const b=(e.target as Element).closest('button');
          if(!b||!current()||!list.contains(b))return;
          const task=rows[Number(b.dataset.ptCandidate)];
          if(task){select(task,state);return;}
          if(b.hasAttribute('data-pt-next')&&next)cursors.push(next);
          else if(b.hasAttribute('data-pt-prev')&&cursors.length>1)cursors.pop();
          else return;
          search();
          input.focus();
        };
      }catch{
        if(!current())return;
        list.innerHTML='暂时无法读取收集箱。<button type="button">重新读取</button>';
        list.onclick=e=>{if(current()&&(e.target as Element).closest('button'))search();};
      }
    };
    if(wait)timer=setTimeout(fetch,180);else void fetch();
  }
  const filter=()=>{cursors.length=1;search(true);};
  input.addEventListener('compositionend',filter);
  input.oninput=e=>{if(!(e as InputEvent).isComposing)filter();};
  input.onkeydown=e=>{
    if(e.key==='Enter'&&!e.isComposing){e.preventDefault();cursors.length=1;search();}
    if(e.key==='Escape'&&e.isComposing)e.stopPropagation();
  };
  search();
  return ()=>{input.removeEventListener('compositionend',filter);version++;clearTimeout(timer);list.onclick=null;};
}
