import type { ReaderNotesHeading } from './contracts.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';

interface Options {
  document:Document; title:string; noteTitle?:string; headings:ReaderNotesHeading[]; selected:string|null;
  content:string; save:(headingId:string)=>Promise<void>; close:()=>void;
  purpose?:'guide'|'memory'|'excerpt';
}
export function readerAnswerDialog(options:Options):HTMLElement {
  const doc=options.document,overlay=doc.createElement('div');
  overlay.className='reader-overlay';overlay.dataset.readerAdoptDialog='';
  overlay.innerHTML=`<section class="reader-dialog reader-answer-dialog" role="dialog" aria-modal="true" aria-label="把回答存入共享笔记">
   <h3>把回答存入笔记</h3><p class="reader-answer-target"></p><label>笔记章节<select data-reader-adopt-heading></select></label>
   <div data-reader-adopt-preview tabindex="0" aria-label="将保存的回答"></div><p data-reader-adopt-status role="status"></p>
   <div class="reader-dialog-actions"><button type="button" class="reader-button" data-reader-adopt-cancel>取消</button>
   <button type="button" class="reader-button reader-primary" data-reader-adopt-confirm>存入此章节</button></div></section>`;
  if(options.purpose==='memory'){
    overlay.querySelector('section')!.setAttribute('aria-label','写入阅读笔记');
    overlay.querySelector('h3')!.textContent='写入阅读笔记';
    overlay.querySelector('[data-reader-adopt-preview]')!.setAttribute('aria-label','将追加的回顾记录');
  }
  if(options.purpose==='excerpt'){
    overlay.querySelector('section')!.setAttribute('aria-label','摘录到笔记');
    overlay.querySelector('h3')!.textContent='摘录到笔记';
    overlay.querySelector('[data-reader-adopt-preview]')!.setAttribute('aria-label','将追加的原文');
    overlay.querySelector('[data-reader-adopt-confirm]')!.textContent='确认摘录';
  }
  if(options.purpose==='guide'){
    overlay.querySelector('section')!.setAttribute('aria-label','插入导读底稿');overlay.querySelector('h3')!.textContent='插入导读底稿';
    overlay.querySelector('[data-reader-adopt-preview]')!.setAttribute('aria-label','将追加的导读与写作空间');
    overlay.querySelector('[data-reader-adopt-confirm]')!.textContent='追加到此章节';
  }
  overlay.querySelector('.reader-answer-target')!.textContent=options.noteTitle
    ? '写入笔记《'+options.noteTitle+'》' : '《'+options.title+'》的共享阅读笔记';
  overlay.querySelector('[data-reader-adopt-preview]')!.textContent=options.content;
  const chooser=overlay.querySelector('select')!, confirm=overlay.querySelector<HTMLButtonElement>('[data-reader-adopt-confirm]')!;
  const cancel=overlay.querySelector<HTMLButtonElement>('[data-reader-adopt-cancel]')!, status=overlay.querySelector('[data-reader-adopt-status]')!;
  const empty=doc.createElement('option');empty.value='';empty.textContent='选择要写入的章节';chooser.append(empty);
  for(const h of options.headings){const o=doc.createElement('option');o.value=h.id;o.textContent=h.text;chooser.append(o);}
  chooser.value=options.headings.some(h=>h.id===options.selected)?options.selected!:'';
  let busy=false;
  const controls=()=>{chooser.disabled=busy;confirm.disabled=busy||!chooser.value;cancel.disabled=busy;};
  controls();chooser.onchange=controls;cancel.onclick=options.close;
  confirm.onclick=async()=>{
    if(busy || !chooser.value)return;
    const id=chooser.value;busy=true;controls();status.textContent=options.purpose==='excerpt'?'正在核对原文和目标笔记…':options.purpose==='guide'?'正在核对导读与目标笔记…':'正在核对回答和目标章节…';
    try{await options.save(id);}catch(e){status.textContent=e instanceof Error?e.message:'保存结果待核对，请重试同一条回答。';}
    finally{busy=false;controls();}
  };
  overlay.addEventListener('keydown',e=>{if(!e.isComposing)trapDialogKey(e,overlay,busy,options.close);});
  return overlay;
}
