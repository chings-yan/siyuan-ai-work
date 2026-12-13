import {renderExplanation} from './learning-answer.ts';
import type {GuideSnapshot} from './document-analysis-service.ts';

interface Options {host:HTMLElement;open:(review:boolean,chapterId?:string)=>void;refresh:()=>void;writeNote?:(chapterId:string)=>void}
/** Beside the native note, using verified analysis results. This view has no AI or note-write port. */
export class ReaderNotesGuide {
  private readonly root:HTMLDetailsElement;
  private snapshot?:GuideSnapshot;
  private selected='';
  private currentTitle?:string;
  private disposed=false;
  constructor(private readonly options:Options){
    this.root=options.host.ownerDocument.createElement('details');this.root.className='reader-notes-guide';this.root.dataset.notesGuidePanel='';this.root.open=true;
    this.root.innerHTML='<summary><strong>核心问题带读</strong><span data-notes-guide-count></span></summary><div class="reader-notes-guide-body"><label class="reader-notes-guide-choice">带读章节<select class="reader-map-choice" data-notes-guide-chapter aria-label="带读章节"></select></label><p data-notes-guide-status role="status"></p><ol data-notes-guide-questions></ol><div class="reader-notes-guide-actions"><button type="button" class="reader-button" data-notes-guide-open>准备 / 查看导读</button><button type="button" class="reader-button" data-notes-guide-review>本章自测</button><button type="button" class="reader-button" data-notes-guide-refresh>刷新</button></div></div>';
    options.host.append(this.root);options.host.hidden=false;
    const write=this.el('button','插入导读底稿') as HTMLButtonElement;write.type='button';write.className='reader-button';write.dataset.notesGuideWrite='';write.hidden=!options.writeNote;
    write.onclick=()=>{if(!write.disabled&&this.selected)options.writeNote?.(this.selected);};this.root.querySelector('.reader-notes-guide-actions')!.prepend(write);
    this.q<HTMLSelectElement>('chapter').onchange=()=>{this.selected=this.q<HTMLSelectElement>('chapter').value;this.render();};
    this.q<HTMLButtonElement>('open').onclick=()=>options.open(false,this.selected||undefined);
    this.q<HTMLButtonElement>('review').onclick=()=>{if(!this.q<HTMLButtonElement>('review').disabled)options.open(true,this.selected);};
    this.q<HTMLButtonElement>('refresh').onclick=options.refresh;
    this.clear();
  }
  private q<T extends HTMLElement=HTMLElement>(name:string){return this.root.querySelector<T>('[data-notes-guide-'+name+']')!;}
  private el(tag:string,text:string){const e=this.root.ownerDocument.createElement(tag);e.textContent=text;return e;}
  clear(message='准备后，在这里查看每章的核心问题，边读边记下自己的理解。'){
    if(this.disposed)return;this.snapshot=undefined;this.selected='';this.currentTitle=undefined;
    this.fillChoices();this.render(message);
  }
  update(snapshot:GuideSnapshot|null,title?:string){
    if(this.disposed)return;
    if(!snapshot){this.clear();return;}
    const changed=this.snapshot?.jobId!==snapshot.jobId;
    this.snapshot=snapshot;
    if(changed||title!==this.currentTitle||!snapshot.chapters.some(c=>c.id===this.selected))this.choose(title);
    this.currentTitle=title;this.fillChoices();this.render();
  }
  follow(title?:string){
    if(this.disposed||title===this.currentTitle)return;
    this.currentTitle=title;this.choose(title);this.fillChoices();this.render();
  }
  private choose(title?:string){
    const chapters=this.snapshot?.chapters??[],matches=title?chapters.filter(c=>c.title===title||c.title.endsWith(' › '+title)):[];
    this.selected=(title?(matches.length===1?matches[0]:undefined):chapters.find(c=>c.ready&&c.questions.length)??chapters[0])?.id??'';
  }
  private fillChoices(){
    const select=this.q<HTMLSelectElement>('chapter'),empty=this.el('option','选择带读章节…') as HTMLOptionElement;empty.value='';select.replaceChildren(empty);
    for(const chapter of this.snapshot?.chapters??[]){const option=this.el('option',chapter.title+(chapter.ready?'':' · 准备中')) as HTMLOptionElement;option.value=chapter.id;select.append(option);}
    select.value=this.selected;select.disabled=!this.snapshot?.chapters.length;
  }
  private render(message?:string){
    const chapter=this.snapshot?.chapters.find(c=>c.id===this.selected),list=this.q('questions');list.replaceChildren();
    const ready=this.snapshot?.chapters.filter(c=>c.ready&&c.questions.length).length??0;
    this.root.classList.toggle('reader-guide-empty',!this.snapshot?.chapters.length);
    this.q('count').textContent=ready?'已备 '+ready+' 节':'尚未准备';
    const questions=chapter?.ready?chapter.questions:[];
    this.q<HTMLButtonElement>('review').disabled=!questions.length;
    this.q<HTMLButtonElement>('write').disabled=!questions.length;
    this.q('status').textContent=message??(!this.snapshot?.chapters.length?'准备好导读，边读边核对概念和依据。':!chapter?'请选择当前要读的章节。':!chapter.ready?'本章仍在准备，已备章节可以先读。':!questions.length?'本节没有已备核心问题，可以直接记下你的疑问。':questions.length>3?'先带着这 3 个问题阅读 · 共 '+questions.length+' 个，完整导读中可继续查看。':'先试着用自己的话回答，再展开原文论点核对。');
    for(const question of questions.slice(0,3)){
      const item=this.el('li',''),title=this.el('p',question.question);title.dataset.notesGuideQuestion='';
      const answer=this.el('details','') as HTMLDetailsElement;answer.dataset.notesGuideAnswer='';answer.append(this.el('summary','原文论点与依据'));renderExplanation(answer,question.answer,false);
      for(const support of question.support)answer.append(this.el('blockquote',support.quote));
      item.append(title,answer);list.append(item);
    }
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.root.remove();}
}

export const READER_NOTES_GUIDE_CSS=`
.hermes-reader .reader-explanation {display:grid;grid-template-columns:max-content 1fr;gap:12px;align-items:start;margin:14px 0;font-size:14px;line-height:1.7;}
.hermes-reader .reader-explanation dt {font-weight:600;font-size:11px;line-height:1.7;padding:2px 7px;border-radius:7px;color:var(--reader-map-topic);background:color-mix(in srgb,currentColor 8%,transparent);}
.hermes-reader .reader-explanation [data-kind="论证"] {color:var(--reader-map-claim);}
.hermes-reader .reader-explanation :is([data-kind="边界"],[data-kind="反例"]) {color:var(--reader-map-caveat);}
.hermes-reader .reader-explanation dd {margin:0;overflow-wrap:anywhere;}

.hermes-reader [data-reader-notes-guide] { flex:none; min-width:0; border-bottom:1px solid var(--b3-border-color); background:var(--b3-theme-background); }
.hermes-reader .reader-notes-guide > summary { display:flex; align-items:center; flex-wrap:wrap; gap:5px 10px; cursor:pointer; padding:9px 16px; font-size:12px; }
.hermes-reader .reader-notes-guide > summary::before { content:'›'; font-size:16px; transition:transform 120ms; }
.hermes-reader .reader-notes-guide[open] > summary::before { transform:rotate(90deg); }
.hermes-reader [data-notes-guide-count] { margin-inline-start:auto; color:var(--b3-theme-on-surface); font-size:11px; }
.hermes-reader .reader-notes-guide-body { max-height:min(30vh,240px); overflow:auto; overscroll-behavior:contain; padding:0 16px 12px; font-size:12px; line-height:1.6; overflow-wrap:anywhere; }
.hermes-reader .reader-notes-guide-choice { display:flex; align-items:center; gap:8px; }
.hermes-reader .reader-notes-guide-choice select { flex:1; width:0; min-width:0; }
.hermes-reader [data-notes-guide-status] { margin:6px 0; color:var(--b3-theme-on-surface); font-size:11px; }
.hermes-reader [data-notes-guide-questions] { margin:0; padding-inline-start:20px; }
.hermes-reader [data-notes-guide-questions] > li { padding-block:4px 7px; }
.hermes-reader [data-notes-guide-question] { margin:0; font-weight:600; font-size:13px; }
.hermes-reader [data-notes-guide-answer] summary { cursor:pointer; color:var(--b3-theme-on-surface); font-size:11px; margin-top:3px; }
.hermes-reader [data-notes-guide-answer] p { margin-block:5px; }
.hermes-reader [data-notes-guide-answer] blockquote { margin:5px 0; padding-inline-start:9px; border-inline-start:2px solid var(--b3-border-color); color:var(--b3-theme-on-surface); }
.hermes-reader .reader-notes-guide-actions { display:flex; flex-wrap:wrap; gap:5px; margin-top:8px; }
.hermes-reader .reader-notes-guide summary:focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:-2px; }
`;
