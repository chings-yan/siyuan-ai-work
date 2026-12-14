import {trapDialogKey} from '../work/dialog-focus.ts';
import type {NoteStructurePlan} from './note-structure.ts';

export function noteStructureDialog(doc:Document,preview:()=>Promise<NoteStructurePlan>,
  apply:(plan:NoteStructurePlan)=>Promise<void>,close:()=>void){
  const root=doc.createElement('div');
  root.className='reader-overlay';root.dataset.readerStructureDialog='';root.tabIndex=-1;
  root.innerHTML=`<section role="dialog" aria-modal="true" aria-label="整理笔记标题" class="reader-dialog reader-structure-dialog">
    <h3>整理笔记标题</h3><p>只调整这篇共享笔记中与原文对应的标题。原文、笔记正文和章节顺序保持不变。</p>
    <div class="reader-structure-list" role="list" tabindex="0" aria-label="标题变更预览" hidden></div>
    <p role="status">正在检查原文章节和笔记…</p>
    <div class="reader-dialog-actions"><button class="reader-button" type="button" data-reader-structure-cancel>取消</button>
    <button class="reader-button reader-primary" type="button" data-reader-structure-apply disabled>应用更改</button></div></section>`;
  const cancel=root.querySelector<HTMLButtonElement>('[data-reader-structure-cancel]')!;
  const confirm=root.querySelector<HTMLButtonElement>('[data-reader-structure-apply]')!;
  const status=root.querySelector<HTMLElement>('[role=status]')!;
  const list=root.querySelector<HTMLElement>('[role=list]')!;
  let busy=false;
  cancel.onclick=close;
  root.onkeydown=e=>trapDialogKey(e,root,busy,close);
  const fail=(e:unknown)=>{
    busy=false;confirm.disabled=true;cancel.disabled=false;cancel.textContent='关闭';
    status.textContent=e instanceof Error?e.message:'请关闭后再试。';
  };
  void preview().then(plan=>{
    if(!root.isConnected)return;
    if(!plan.changes.length){status.textContent='没有可以安全调整的标题。已编辑或带格式的标题保持原样。';cancel.textContent='完成';confirm.hidden=true;return;}
    const count=plan.changes.filter(c=>c.text!==c.before).length;
    status.textContent='将调整 '+plan.changes.length+' 个标题'+(count?'，其中 '+count+' 个将按原文校正编号':'')+'。'+(plan.skipped?'已跳过 '+plan.skipped+' 个带格式或无法核对的标题。':'');
    for(const c of plan.changes){
      const row=doc.createElement('div');row.setAttribute('role','listitem');row.dataset.depth=String(c.level);
      const badge=doc.createElement('small'),title=doc.createElement('strong');
      badge.textContent='H'+c.level;title.textContent=c.text;
      row.append(badge,title);
      const before=doc.createElement('span');before.textContent='原 H'+c.from+(c.before!==c.text?' · '+c.before:'');row.append(before);
      list.append(row);
    }
    list.hidden=false;confirm.disabled=false;
    confirm.onclick=async()=>{
      if(busy)return;
      busy=confirm.disabled=cancel.disabled=true;
      status.textContent='正在更新标题…';
      try{await apply(plan);close();}catch(e){fail(e);}
    };
  }).catch(fail);
  return root;
}
