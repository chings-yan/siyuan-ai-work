import {maxPredecessors} from './dependencies.ts';
import {planLabel} from './timing.ts';
import {projectTodos,scopesOf,within} from './projection.ts';
import type {TodoMeta,TodoService} from './service.ts';
import type {NativeTodo} from './types.ts';

const pageSize=24;
const draft=new WeakMap<HTMLFormElement,Set<string>>();

// Omit unchanged edges so a concurrent edit in another view can be merged.
// An empty list explicitly removes the last predecessor.
export function dependencyChanges(form:HTMLFormElement,meta?:TodoMeta):{dependsOn?:string[]}{
  const picked=draft.get(form);
  const work=form.elements.namedItem('work') as HTMLSelectElement|null;
  if(!picked||work&&work.value!==meta?.workId)return {};
  const before=meta?.dependsOn??[];
  return before.length===picked.size&&before.every(id=>picked.has(id))?{}:{dependsOn:[...picked]};
}

type Source=Pick<TodoService,'kernel'|'read'>;

// Both calendar and project forms own this disclosure. A collapsed picker
// retains the IDs in its own draft, no project roster or native title cache.
export function bindDependencies(form:HTMLFormElement,api:Source,task:NativeTodo,meta?:TodoMeta){
  const workId=meta?.workId;
  if(!workId||task.done&&!meta.dependsOn?.length)return;
  const doc=form.ownerDocument;
  const details=doc.createElement('details');
  details.className='to-dependencies';
  const summary=doc.createElement('summary');
  const body=doc.createElement('div');
  details.append(summary,body);
  form.querySelector('.to-time-options')!.after(details);
  const repeat=form.elements.namedItem('repeat') as HTMLSelectElement;
  const picked=new Set(meta.dependsOn);
  draft.set(form,picked);
  // Calendar editors replace the trigger with a select on first use.
  const moved=()=>{
    const work=form.elements.namedItem('work') as HTMLSelectElement|null;
    return work&&work.value!==workId;
  };
  const cursors:(string|undefined)[]=[undefined];
  let version=0,search='',next:string|undefined;
  const count=()=>{summary.textContent='前置任务'+(picked.size?' · '+picked.size+' 项':'');};
  const sync=()=>{
    count();
    if(moved()||repeat.value&&!picked.size){
      details.open=false;
      details.hidden=true;
    }else details.hidden=false;
  };
  const render=async()=>{
    const ticket=++version;
    const current=()=>version===ticket&&details.isConnected&&details.open&&!details.hidden;
    if(!current())return;
    const list=body.querySelector<HTMLElement>('[data-dependency-list]')!;
    const status=body.querySelector<HTMLElement>('[data-dependency-status]')!;
    const prev=body.querySelector<HTMLButtonElement>('[data-dependency-prev]')!;
    const more=body.querySelector<HTMLButtonElement>('[data-dependency-next]')!;
    const controls=body.querySelector<HTMLElement>('[data-dependency-controls]')!;
    const addRow=(id:string,row?:NativeTodo,m?:TodoMeta)=>{
      const label=doc.createElement('label'),check=doc.createElement('input'),name=doc.createElement('span');
      check.type='checkbox';check.dataset.predecessor=id;check.checked=picked.has(id);
      name.textContent=row?.title??'任务暂不可用，取消勾选以移除';
      label.title=name.textContent;
      label.append(check,name);
      if(row){
        const when=doc.createElement('small');
        when.textContent=row.done?'已完成':m?.endDay?planLabel(m):m?.due?.slice(0,10)??'待安排';
        label.append(when);
      }
      list.append(label);
    };
    list.replaceChildren();
    prev.disabled=more.disabled=true;
    status.textContent='正在读取本项目任务…';
    try{
      const state=await api.read();
      if(!current())return;
      const base=state.items[task.id];
      if(base?.workId!==workId||base.box!==task.box||base.rootId!==task.rootId)
        throw Error();
      const scopes=scopesOf(state);
      const ids=[...picked].filter(id=>{
        const m=state.items[id];
        return m?.workId===workId&&(m.manual||within(scopes,m));
      });
      const [saved,page]=await Promise.all([
        ids.length?api.kernel.list({ids,limit:ids.length}):[],
        task.done||repeat.value?{rows:[],next:undefined}:projectTodos(api.kernel,state,{
          view:'all',workId,cursor:cursors.at(-1),limit:pageSize,search:search||undefined
        },current),
      ]);
      if(!current())return;
      for(const id of picked){
        const m=state.items[id];
        const row=ids.includes(id)?saved.find(t=>t.id===id&&t.box===m.box&&t.rootId===m.rootId):undefined;
        addRow(id,row,m);
      }
      for(const row of page.rows){
        const m=state.items[row.id];
        if(row.id===task.id||picked.has(row.id)||m.repeat||m.dependsOn?.includes(task.id)||
           base.related?.includes(row.id)||m.related?.includes(task.id))continue;
        addRow(row.id,row,m);
      }
      next=page.next;
      controls.hidden=!search&&!next&&cursors.length===1;
      prev.disabled=cursors.length===1;more.disabled=!next;
      status.textContent=repeat.value?'设置重复前，请先移除前置任务。':task.done?'已完成任务仅可移除依赖。':
        !list.childElementCount?next?'本页没有可选任务，可继续翻页。':search?'未找到匹配的任务。':'暂无其他可选的未完成任务。':
        '排期冲突时，后续任务顺延到前置任务结束的次日，截止日不变。';
    }catch{
      if(!current())return;
      list.replaceChildren();
      for(const id of picked)addRow(id);
      status.textContent='读取失败，请收起后重试。';
    }
  };
  form.addEventListener('change',event=>{if((event.target as HTMLElement).getAttribute('name')==='work')sync();});
  repeat.addEventListener('change',()=>{sync();if(details.open)void render();});
  details.ontoggle=()=>{
    ++version;body.replaceChildren();
    cursors.length=1;next=undefined;search='';
    if(!details.open||details.hidden||!details.isConnected)return;
    body.innerHTML='<div data-dependency-controls hidden><input type="search" maxlength="120" autocomplete="off" aria-label="查找前置任务" placeholder="搜索本项目任务">'+
      '<button type="button" data-dependency-search>搜索</button><button type="button" data-dependency-prev>上一页</button><button type="button" data-dependency-next>下一页</button></div>'+
      '<small aria-live="polite" data-dependency-status></small><div data-dependency-list></div>';
    const input=body.querySelector('input')!;
    const find=()=>{search=input.value.trim();cursors.length=1;void render();};
    input.oninput=input.onchange=e=>e.stopPropagation();
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();find();}};
    body.querySelector<HTMLButtonElement>('[data-dependency-search]')!.onclick=find;
    body.querySelector<HTMLButtonElement>('[data-dependency-prev]')!.onclick=()=>{cursors.pop();void render();};
    body.querySelector<HTMLButtonElement>('[data-dependency-next]')!.onclick=()=>{if(next){cursors.push(next);void render();}};
    void render();
  };
  body.onchange=event=>{
    const check=event.target as HTMLInputElement,id=check.dataset.predecessor;
    if(!id)return;
    if(check.checked){
      if(picked.size>=maxPredecessors){
        check.checked=false;
        body.querySelector('[data-dependency-status]')!.textContent='最多选择 '+maxPredecessors+' 项前置任务。';
        return;
      }
      picked.add(id);
    }else picked.delete(id);
    sync();
  };
  sync();
}

export const dependencyCss=(root:string)=>`
${root} .to-dependencies{grid-column:1/-1;min-width:0;font-size:13px;margin:3px 0}
${root} .to-dependencies summary{cursor:pointer;color:var(--b3-theme-primary,AccentColor);padding:3px 0}
${root} .to-dependencies [hidden],${root} .to-dependencies[hidden]{display:none!important}
${root} [data-dependency-list]{max-height:156px;overflow:auto;overscroll-behavior:contain}
${root} .to-dependencies [data-dependency-list] label{display:flex;align-items:center;gap:8px;min-height:30px;font-size:13px;cursor:pointer;color:inherit}
${root} .to-dependencies input[type=checkbox]{margin:0;flex:none;accent-color:var(--b3-theme-primary,AccentColor)}
${root} .to-dependencies label span{flex:auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
${root} .to-dependencies small{display:block;flex:none;opacity:.78;font-size:12px;line-height:1.5;margin:3px 0}
${root} [data-dependency-controls]{display:flex;align-items:center;flex-wrap:wrap;gap:3px}
${root} .to-dependencies input[type=search]{flex:1 1 7em;min-width:0}
${root} .to-dependencies [data-dependency-controls] button{padding:4px 6px;font-size:12px}
`;
