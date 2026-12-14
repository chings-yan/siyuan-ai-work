import {guideError} from './analysis-connection.ts';
import {preparationLabel,prepareGuide} from './guide-preparation.ts';
import {renderExplanation} from './learning-answer.ts';
import type {AnalysisActivity,AnalysisDocument,ChapterGuide,GuideSnapshot,ReaderDocumentAnalysisService} from './document-analysis-service.ts';
interface Options {
 inline?:boolean;
 openConnection?:(source:HTMLElement)=>void;
 initial?:GuideSnapshot;
 beforeRecheck?:()=>Promise<void>;
 invalidated?:()=>void;
 verified?:(study:GuideSnapshot)=>void;
 existing?:()=>void;
 host:HTMLElement;analysis:ReaderDocumentAnalysisService;document:AnalysisDocument;review?:boolean;page?:number;chapterTitle?:string;chapterId?:string;close:()=>void;combined?:()=>void;openModel?:(source:HTMLElement)=>void;writeNote?:(chapterId:string)=>void}
/** A chapter question and its supported argument are prepared together, then reused as a brief card. */
export class ReaderStudyGuidePanel {
 private readonly root:HTMLElement;private readonly unsubscribe:()=>void;private snapshot?:GuideSnapshot;
 private disposed=false;private revision=0;private selected='';private index=0;private review:boolean;private revealed=false;private answered=0;private submitting=false;
 private progressCount=-1;private timer?:ReturnType<typeof setInterval>;
 constructor(private readonly options:Options){
  this.review=!!options.review;const d=options.host.ownerDocument;this.root=d.createElement('section');this.root.className='reader-study-guide';this.root.dataset.readerStudyGuide='';
  this.root.setAttribute('aria-label',options.inline&&this.review?'本章自测':'章节导读与自测');
  this.root.innerHTML='<header><h3>章节导读与题卡</h3><button type="button" class="reader-button" data-study-close>返回阅读</button></header><p class="reader-source-caption">导读和自测题均来自原文。</p><div class="reader-study-actions"><button type="button" class="reader-button" data-study-prepare>准备导读与题卡</button><button type="button" class="reader-button" data-study-pause hidden>暂停</button><button type="button" class="reader-button" data-study-model>阅读模型</button></div><p class="reader-source-caption" data-study-budget></p><p role="status" aria-live="polite" data-study-status>正在打开导读…</p><label class="reader-study-choice">阅读章节<select class="reader-map-choice" data-study-chapter aria-label="阅读章节"></select></label><div class="reader-study-actions"><button type="button" class="reader-button" data-study-read>看核心问题与论点</button><button type="button" class="reader-button" data-study-review>本章自测</button></div><div class="reader-study-card" data-study-card></div><footer><button type="button" class="reader-button" data-study-combined>结合最新笔记复习</button><p class="reader-source-caption" data-study-notes>结合笔记会用原文和最新笔记重新出题。</p></footer>';
  this.q('card').setAttribute('aria-live','polite');
  if(options.inline){
    this.root.dataset.inlineStudy='';
    this.root.querySelector('h3')!.textContent=this.review?'本章自测':'章节导读';
    this.q('close').textContent='返回笔记';
    this.q('read').textContent='返回导读';
    // Paired reading already has one guide and one set of preparation
    // controls. This space is solely for recalling the selected chapter.
    if(this.review){
      this.root.dataset.quizOnly='';
      this.q('read').parentElement!.hidden=true;
      this.q('prepare').parentElement!.hidden=true;
      this.root.querySelector('footer')!.hidden=true;
      this.root.querySelector<HTMLElement>('.reader-source-caption')!.hidden=true;
      this.q('budget').hidden=true;this.q('status').hidden=true;
    }
    this.root.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();options.close();}
    });
    // In the pair, put reading first. Keep task controls below the card.
    this.root.querySelector('header')!.after(this.root.querySelector('.reader-study-choice')!,this.q('read').parentElement!,this.q('card'));
  }
  const connection=this.button('连接设置','connection',()=>options.openConnection?.(connection));
  this.q('model').after(connection);connection.hidden=true;
  options.host.append(this.root);
  const write=this.button('预览并插入笔记','writeNote',()=>{if(this.selected)options.writeNote?.(this.selected);});write.hidden=!options.writeNote;this.q('read').after(write);
  this.q<HTMLButtonElement>('close').onclick=options.close;
  this.q<HTMLButtonElement>('prepare').onclick=()=>void this.prepare();
  this.q<HTMLButtonElement>('pause').onclick=()=>options.analysis.pause(options.document);
  this.q<HTMLButtonElement>('model').onclick=e=>options.openModel?.(e.currentTarget as HTMLElement);
  this.q('model').hidden=!options.openModel;
  this.q<HTMLSelectElement>('chapter').onchange=()=>{this.selected=this.q<HTMLSelectElement>('chapter').value;
    if(this.selected)this.options.analysis.prioritize?.(this.options.document,{chapterId:this.selected});
    this.resetCard();this.card();};
  this.q<HTMLButtonElement>('read').onclick=()=>{this.review=false;this.resetCard();this.card();};
  this.q<HTMLButtonElement>('review').onclick=()=>{this.review=true;this.resetCard();this.card();};
  this.q<HTMLButtonElement>('combined').onclick=()=>options.combined?.();this.q('combined').hidden=!options.combined;this.q('notes').hidden=!options.combined;
  if(options.existing){
   const existing=this.button('查看整篇题卡','existing',options.existing);
   this.q('combined').before(existing);
  }
  // Reuse only the study results already open beside the notes. They are
  // locally readable, but never authorize generation or a write.
  if(options.initial){
   this.display(options.initial);
   this.root.dataset.studyRechecking='';
   this.q('status').textContent='本页已备题卡 · 正在核对原文更新…';
   this.q<HTMLButtonElement>('prepare').disabled=true;
   this.q<HTMLButtonElement>('write-note').disabled=true;
  }
  this.unsubscribe=options.analysis.subscribe(options.document,a=>this.changed(a));
  if(!this.revision)void this.refresh();
 }
 private q<T extends HTMLElement=HTMLElement>(name:string){return this.root.querySelector<T>('[data-study-'+name+']')!;}
 private element(tag:string,text:string){const el=this.root.ownerDocument.createElement(tag);el.textContent=text;return el;}
 private button(text:string,name:string,action:()=>void){
  const b=this.element('button',text) as HTMLButtonElement;
  b.type='button';b.className='reader-button';b.dataset['study'+name[0].toUpperCase()+name.slice(1)]='';
  b.onclick=()=>{
   const focused=b===b.ownerDocument.activeElement;
   action();
   if(focused&&!b.isConnected&&this.root.isConnected){
    const next=this.q('card').querySelector<HTMLButtonElement>('button:not([hidden]):not(:disabled)');
    (next??this.q('close')).focus({preventScroll:true});
   }
  };
  return b;
 }
 private resetCard(){this.index=0;this.answered=0;this.revealed=false;}
 private currentChapter():ChapterGuide|undefined{return this.snapshot?.chapters.find(c=>c.id===this.selected);}
 private changed(a:AnalysisActivity){
  if(this.disposed)return;clearInterval(this.timer);this.timer=undefined;
  this.q<HTMLButtonElement>('prepare').disabled=a.state==='running'||this.rechecking;
  this.q('connection').hidden=a.state!=='error'||!this.options.openConnection;
  if(a.state==='running')this.q('prepare').hidden=true;this.q('pause').hidden=a.state!=='running';this.q<HTMLButtonElement>('model').disabled=a.state==='running';
  if(this.root.hasAttribute('data-quiz-only'))return;
  const show=()=>{const p=a.progress,seconds=Math.floor((Date.now()-a.startedAt)/1000);this.q('status').textContent=a.state==='running'?(p?(p.priority?p.priority+' · ':'')+'已完成 '+p.completed+'/'+p.total+' 步':'正在核对阅读模型')+' · 后台继续 · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):a.state==='complete'?'分析完成，正在核对已备题卡。':a.error?guideError(a.error):'已暂停，已备章节仍可阅读。';};
  show();if(a.state==='running')this.timer=setInterval(show,1000);
  if(a.state!=='running'||a.progress?.phase==='section'&&this.progressCount!==a.progress.completed){this.progressCount=a.progress?.completed??0;void this.refresh();}
 }
 private get rechecking(){return this.root.hasAttribute('data-study-rechecking');}
 private async refresh(){
  const revision=++this.revision;
  try{
   if(this.rechecking&&this.options.beforeRecheck)await this.options.beforeRecheck();
   if(this.disposed||revision!==this.revision)return;
   const value=await this.options.analysis.study(this.options.document);
   if(this.disposed||revision!==this.revision)return;
   delete this.root.dataset.studyRechecking;delete this.root.dataset.checkFailed;
   this.q('connection').hidden=this.options.analysis.activity(this.options.document)?.state!=='error'||!this.options.openConnection;
   this.options.verified?.(value);
   if(this.root.hasAttribute('data-quiz-only'))this.q('status').hidden=true;
   this.q<HTMLButtonElement>('prepare').disabled=this.submitting||this.options.analysis.activity(this.options.document)?.state==='running';
   this.display(value);
  }catch(e){
   if(this.disposed||revision!==this.revision)return;
   delete this.root.dataset.studyRechecking;
   this.options.invalidated?.();
   this.snapshot=undefined;this.selected='';this.resetCard();
   this.q('card').replaceChildren();this.q('chapter').replaceChildren();this.q('budget').textContent='';
   this.q<HTMLButtonElement>('write-note').disabled=true;
   this.q<HTMLButtonElement>('prepare').disabled=true;
   this.q('status').hidden=false;this.q('status').textContent=guideError(e);
   if(this.root.hasAttribute('data-quiz-only')){
     this.q('close').hidden=false;this.q('chapter').closest('label')!.hidden=true;
     return;
   }
   this.q('connection').hidden=!this.options.openConnection;
   this.q('prepare').hidden=false;
   this.q('prepare').textContent='重新核对原文';
   this.q<HTMLButtonElement>('prepare').disabled=false;
   this.root.dataset.checkFailed='';
   this.q<HTMLButtonElement>('review').disabled=true;
  }
 }
 private display(value:GuideSnapshot){
   const previous=this.currentChapter();
   // Do not destroy an open disclosure, keyboard focus or the reader's
   // progress when rechecking the very same questions.
   const same=previous&&JSON.stringify(previous)===JSON.stringify(value.chapters.find(c=>c.id===previous.id));
   this.snapshot=value;
   const select=this.q<HTMLSelectElement>('chapter');select.replaceChildren();
   for(const c of value.chapters){const opt=this.element('option',c.title+(c.ready?(c.questions.length?' · '+c.questions.length+' 题':' · 无自测题'):' · 待准备')) as HTMLOptionElement;opt.value=c.id;select.append(opt);}
   if(!value.chapters.some(c=>c.id===this.selected)){
     const {chapterId,chapterTitle,page}=this.options;
     const pageRange=page===undefined?undefined:value.chapters.find(c=>{
       const end=/^PDF 第 \d+–(\d+) 页$/.exec(c.title);return end&&c.unit<=page&&page<=Number(end[1]);
     });
     const matches=chapterTitle?value.chapters.filter(c=>c.title===chapterTitle||c.title.endsWith(' › '+chapterTitle)):[];
     const target=chapterId?value.chapters.find(c=>c.id===chapterId):
       chapterTitle?(matches.length===1?matches[0]:undefined):pageRange??value.chapters.find(c=>c.ready&&c.questions.length)??value.chapters[0];
     this.selected=target?.id??'';this.resetCard();
   }else if(previous&&JSON.stringify(previous.questions)!==JSON.stringify(this.currentChapter()?.questions))this.resetCard();
   if(!this.selected&&value.chapters.length){
     const empty=this.element('option','请确认要复习的章节') as HTMLOptionElement;empty.value='';select.prepend(empty);
   }
   select.value=this.selected;select.disabled=!value.chapters.length;
   const upgrade=value.complete&&value.learningVersion==='guided-v3';
   const state=this.options.analysis.activity(this.options.document)?.state;
   const label=preparationLabel(value,state==='error');
   this.q('prepare').textContent=label;this.q('prepare').hidden=!label||state==='running';
   this.q('budget').textContent=value.jobId?'已准备 '+value.chapters.filter(c=>c.ready).length+' / '+value.chapters.length+' 节':'使用当前阅读模型按全文准备，完成的章节先开放。已有旧版分析保留；补充导读需要模型处理。';
   if(upgrade)this.q('budget').textContent+=' 更新导读会重新调用当前阅读模型，旧结果保留。';
   const activity=this.options.analysis.activity(this.options.document);
   if(!activity||activity.state==='complete')this.q('status').textContent=value.jobId?'':activity?.state==='complete'?'原有分析已完成。点击「准备导读与题卡」可补充章节指引。':'还没有章节题卡。阅读前可先准备，过程中也能继续阅读。';
   if(same)this.q<HTMLButtonElement>('write-note').disabled=this.rechecking||!previous.ready||!previous.questions.length;
   else this.card();
 }
 private card(){
  const host=this.q('card'),c=this.currentChapter();host.replaceChildren();
  if(this.options.inline)this.root.querySelector('h3')!.textContent=this.review?'本章自测':'章节导读';
  this.q('read').setAttribute('aria-pressed',String(!this.review));this.q('review').setAttribute('aria-pressed',String(this.review));
  this.q<HTMLButtonElement>('write-note').disabled=this.rechecking||!c?.ready||!c.questions.length;
  this.q<HTMLButtonElement>('review').disabled=!c?.ready||!c.questions.length;
  const hasQuestions=!!c?.ready&&c.questions.length>0;
  const quizOnly=this.root.hasAttribute('data-quiz-only');
  this.q('read').hidden=quizOnly||!hasQuestions||!this.review;
  this.q('read').textContent='返回导读';
  this.q('review').hidden=quizOnly||!hasQuestions||this.review;
  this.q('write-note').hidden=quizOnly||!hasQuestions||!this.options.writeNote;
  const done=this.review&&!!hasQuestions&&this.answered>=Math.min(3,c.questions.length);
  if(quizOnly){
    // Entering from the note already fixes the chapter. A book-level review
    // keeps the picker so the reader can still move between chapters.
    const fixed=!!this.options.chapterId&&hasQuestions;
    this.q('chapter').closest('label')!.hidden=fixed;
    this.root.querySelector('h3')!.textContent=fixed?'本章自测 · '+c.title:'本章自测';
    this.q('close').hidden=done;
  }
  if(!c){host.append(this.element('p',this.snapshot?.chapters.length?'无法唯一匹配当前章节，请在上方选择。':'准备后，每章的核心问题、论点与题卡会出现在这里。'));return;}
  if(!hasQuestions){
   const chapters=this.snapshot!.chapters,index=chapters.indexOf(c);
   const ready=chapters.slice(index+1).concat(chapters.slice(0,index)).find(row=>row.ready&&row.questions.length);
   host.append(this.element('p',!c.ready?'本章尚未准备完成，可以继续读原文。':'这一节没有自测题。'));
   if(ready)host.append(this.button((this.review?'自测':'查看')+'「'+ready.title+'」','ready',()=>{
     this.selected=ready.id;this.q<HTMLSelectElement>('chapter').value=ready.id;this.resetCard();this.card();
   }));
   return;
  }
  if(this.index>=c.questions.length)this.index=0;
  if(done){
   host.append(this.element('h4','本轮完成'),this.element('p','已回顾 '+this.answered+' 个核心问题。试着用自己的话写下最重要的一点。'),this.button('返回阅读','done',this.options.close),this.button('再来一轮','continue',()=>{this.answered=0;this.revealed=false;this.card();}));return;
  }
  const q=c.questions[this.index],question=this.element('h4',q.question);question.dataset.studyQuestion='';
  const answer=this.element('div','');answer.dataset.studyAnswer='';answer.hidden=this.review&&!this.revealed;
  renderExplanation(answer,q.answer);
  if(q.support.length){
    const evidence=this.element(quizOnly?'div':'details','');
    if(!quizOnly)evidence.append(this.element('summary','原文依据'));
    evidence.setAttribute('aria-label','原文依据');
    for(const s of q.support)evidence.append(this.element('blockquote',s.quote));
    answer.append(evidence);
  }
  const next=this.button(this.review&&this.answered+1>=Math.min(3,c.questions.length)?'完成本轮':this.index+1<c.questions.length?'下一题':'返回第一题','next',()=>{this.index=(this.index+1)%c.questions.length;this.answered++;this.revealed=false;this.card();});
  next.hidden=this.review?!this.revealed:c.questions.length===1;
  const reveal=this.button('查看答案','reveal',()=>{this.revealed=true;this.card();});reveal.hidden=!this.review||this.revealed;
  host.append(this.element('small',this.review?'先试着自己回答 · '+(this.answered+1)+' / '+Math.min(3,c.questions.length):'核心问题 · '+(this.index+1)+' / '+c.questions.length),question,answer,reveal,next);
 }
 private async prepare(){if(this.disposed||this.submitting||this.rechecking)return;this.submitting=true;this.q<HTMLButtonElement>('prepare').disabled=true;
  try{
   if(this.root.hasAttribute('data-check-failed')){
     this.root.dataset.studyRechecking='';await this.refresh();return;
   }
   const value=this.snapshot;if(!value)return;
   const focus=this.selected&&value.jobId&&!value.complete?{chapterId:this.selected}:
     {chapterTitle:this.options.chapterTitle,page:this.options.page};
   this.q('status').textContent='正在核对原文和阅读模型…';
   await prepareGuide(this.options.analysis,this.options.document,value,focus,()=>!this.disposed);
  }catch(e){
    if(!this.disposed){
      if(this.options.analysis.activity(this.options.document)?.state==='paused')return;
      this.q('status').textContent=guideError(e);
      this.q('connection').hidden=!this.options.openConnection;
    }
  }
  finally{this.submitting=false;if(!this.disposed)this.q<HTMLButtonElement>('prepare').disabled=this.options.analysis.activity(this.options.document)?.state==='running';}
 }
 dispose(){if(this.disposed)return;this.disposed=true;++this.revision;this.unsubscribe();clearInterval(this.timer);this.root.remove();}
}
