import {setChoices} from '../select-options.ts';
import {hermesConnectionLabel} from '../work/destinations.ts';
import {ReadingThread,lensLabel} from './guide-thread.ts';
import {RecallDeck,recallScope} from './chapter-recall.ts';
import type {KnowledgeContext} from './knowledge-outline.ts';
import {GuideRevisionDialog} from './guide-revision-dialog.ts';
import type {GuideChange} from './guide-revisions.ts';
import {guideError} from './analysis-connection.ts';
import {preparationLabel,prepareGuide} from './guide-preparation.ts';
import {renderExplanation,renderReflection} from './learning-answer.ts';
import type {AnalysisActivity,AnalysisDocument,ChapterGuide,GuideSnapshot,ReaderDocumentAnalysisService} from './document-analysis-service.ts';
interface Options {
 rated?:(card:import('./chapter-recall.ts').RecallCard,known:boolean)=>void;
 inline?:boolean;
 recall?:{context:()=>KnowledgeContext;excerpt:(source:string,id:string)=>string|undefined;related:(id:string)=>void};
 openConnection?:(source:HTMLElement)=>void;
 initial?:GuideSnapshot;
 beforeRecheck?:()=>Promise<void>;
 invalidated?:()=>void;
 verified?:(study:GuideSnapshot)=>void;
 existing?:()=>void;
 host:HTMLElement;analysis:ReaderDocumentAnalysisService;document:AnalysisDocument;review?:boolean;page?:number;chapterTitle?:string;chapterId?:string;close:()=>void;combined?:()=>void;openModel?:(source:HTMLElement)=>void;writeNote?:(chapterId:string)=>void}
/** A chapter question and its supported argument are prepared together, then reused as a brief card. */
export class ReaderStudyGuidePanel {
 private deck?:RecallDeck;
 private readonly regenerate?:GuideRevisionDialog;
 private readonly thread:ReadingThread;
 private readonly root:HTMLElement;private readonly unsubscribe:()=>void;private snapshot?:GuideSnapshot;
 private disposed=false;private revision=0;private selected='';private index=0;private review:boolean;private submitting=false;
 private progressCount=-1;private timer?:ReturnType<typeof setInterval>;
 constructor(private readonly options:Options){
  this.review=!!options.review;const d=options.host.ownerDocument;this.root=d.createElement('section');this.root.className='reader-study-guide';this.root.dataset.readerStudyGuide='';
  this.root.setAttribute('aria-label',options.inline&&this.review?'抽卡回顾':'章节导读与自测');
  this.root.innerHTML='<header><h3>章节导读与题卡</h3><button type="button" class="reader-button" data-study-close>返回阅读</button></header><p class="reader-source-caption">导读和自测题均来自原文。</p><div class="reader-study-actions"><button type="button" class="reader-button" data-study-prepare>准备导读与题卡</button><button type="button" class="reader-button" data-study-pause hidden>暂停</button><button type="button" class="reader-button" data-study-model>阅读模型</button></div><p class="reader-source-caption" data-study-budget></p><p role="status" aria-live="polite" data-study-status>正在打开导读…</p><label class="reader-study-choice">阅读章节<select class="reader-map-choice" data-study-chapter aria-label="阅读章节"></select></label><div class="reader-study-actions"><button type="button" class="reader-button" data-study-read>看核心问题与论点</button><button type="button" class="reader-button" data-study-review>抽卡回顾</button></div><div class="reader-study-card" data-study-card></div><footer><button type="button" class="reader-button" data-study-combined>结合最新笔记复习</button><p class="reader-source-caption" data-study-notes>结合笔记会用原文和最新笔记重新出题。</p></footer>';
  this.q('card').setAttribute('aria-live','polite');
  this.thread=new ReadingThread(this.q('card'),row=>{
    this.selected=row.id;this.q<HTMLSelectElement>('chapter').value=row.id;this.resetCard();this.card();
  });
  if(options.inline){
    this.root.dataset.inlineStudy='';
    this.root.querySelector('h3')!.textContent=this.review?'抽卡回顾':'章节导读';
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
  const connection=this.button(hermesConnectionLabel,'connection',()=>options.openConnection?.(connection));
  this.q('model').after(connection);connection.hidden=true;
  options.host.append(this.root);
  if(!this.root.hasAttribute('data-quiz-only')){
    this.regenerate=new GuideRevisionDialog({host:this.root,
      choice:()=>({snapshot:this.snapshot,selected:this.selected,pdf:'documentVersion' in options.document}),
      apply:change=>void this.prepare(change)});
    this.q('prepare').after(this.regenerate.button);
  }
  const write=this.button('预览并插入笔记','writeNote',()=>{
    const id=this.deck?.card?.section??this.selected;
    if(id)options.writeNote?.(id);
  });write.hidden=!options.writeNote;this.q('read').after(write);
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
   this.root.dataset.studyRechecking='';this.regenerate?.update(true,false);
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
    const next=this.q('card').querySelector<HTMLButtonElement>('.reader-recall-actions button')??
      this.q('card').querySelector<HTMLButtonElement>('button:not([hidden]):not(:disabled)');
    (next??this.q('close')).focus({preventScroll:true});
   }
  };
  return b;
 }
 private resetCard(){this.deck=undefined;this.index=0;}
 private currentChapter():ChapterGuide|undefined{return this.snapshot?.chapters.find(c=>c.id===this.selected);}
 private suspended=false;
 private deferred?:AnalysisActivity;
 setSuspended(hidden:boolean){
  if(this.disposed||this.suspended===hidden)return;
  this.suspended=hidden;
  if(hidden){
    if(this.timer!==undefined)this.deferred=this.options.analysis.activity(this.options.document);
    clearInterval(this.timer);this.timer=undefined;
  }else if(this.deferred){
    const latest=this.deferred;this.deferred=undefined;
    this.changed(latest);
  }
 }
 private changed(a:AnalysisActivity){
  if(this.disposed)return;
  if(this.suspended){this.deferred=a;return;}
  clearInterval(this.timer);this.timer=undefined;
  this.q<HTMLButtonElement>('prepare').disabled=a.state==='running'||this.rechecking;
  this.regenerate?.update(this.submitting||this.rechecking,a.state==='running');
  this.q('connection').hidden=a.state!=='error'||!this.options.openConnection;
  if(a.state==='running')this.q('prepare').hidden=true;this.q('pause').hidden=a.state!=='running'||a.guideChange==='restore'||a.guideChange==='discard';this.q<HTMLButtonElement>('model').disabled=a.state==='running';
  if(this.root.hasAttribute('data-quiz-only'))return;
  const show=()=>{const p=a.progress,seconds=Math.floor((Date.now()-a.startedAt)/1000);this.q('status').textContent=a.state==='running'?(a.guideChange?'正在更新导读 · ':'')+(p?(p.priority?p.priority+' · ':'')+'已完成 '+p.completed+'/'+p.total+' 步'+(p.active>1?' · '+p.active+' 批并行':''):'正在核对阅读模型')+' · 后台继续 · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):a.state==='complete'?'分析完成，正在核对已备题卡。':a.error?guideError(a.error):'已暂停，已备章节仍可阅读。';};
  show();if(a.state==='running')this.timer=setInterval(show,1000);
  if(a.state!=='running'||!a.guideChange&&a.progress?.phase==='section'&&this.progressCount!==a.progress.completed){
    this.progressCount=a.progress?.completed??0;
    void this.refresh(a.state==='running'&&this.progressCount>0&&!this.rechecking);
  }
 }
 private get rechecking(){return this.root.hasAttribute('data-study-rechecking');}
 private async refresh(preview=false){
  const revision=++this.revision;
  try{
   if(this.rechecking&&this.options.beforeRecheck)await this.options.beforeRecheck();
   if(this.disposed||revision!==this.revision)return;
   const value=preview&&this.options.analysis.previewStudy
     ?await this.options.analysis.previewStudy(this.options.document,this.snapshot)
     :await this.options.analysis.study(this.options.document);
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
   this.snapshot=undefined;this.selected='';this.resetCard();this.regenerate?.update(true,false);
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
   const match=previous&&value.chapters.find(c=>c.id===previous.id);
   const same=match&&value.jobId===this.snapshot?.jobId&&JSON.stringify(previous)===JSON.stringify(match)&&
     (!this.deck||JSON.stringify(this.deck.scope)===JSON.stringify(recallScope(this.options.recall?.context(),value.chapters,match)));
   if(previous&&value.complete&&value.jobId===this.snapshot?.jobId&&!same){
     this.selected=value.chapters.find(c=>c.unit===previous.unit)?.id??'';
   }
   this.snapshot=value;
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
   const select=this.q<HTMLSelectElement>('chapter');
   const choices=value.chapters.map(c=>({value:c.id,label:c.title+(c.ready?(c.questions.length?' · '+c.questions.length+' 题':' · 无自测题'):' · 待准备')}));
   if(!this.selected&&choices.length)choices.unshift({value:'',label:'请确认要复习的章节'});
   setChoices(select,choices,this.selected);select.disabled=!value.chapters.length;
   const upgrade=value.complete&&value.learningVersion==='guided-v3';
   const state=this.options.analysis.activity(this.options.document)?.state;
   this.regenerate?.update(this.submitting||this.rechecking,state==='running');
   const label=preparationLabel(value,state==='error');
   this.q('prepare').textContent=label;this.q('prepare').hidden=!label||state==='running';
   this.q('budget').textContent=value.jobId?'已准备 '+value.chapters.filter(c=>c.ready).length+' / '+value.chapters.length+' 节':'使用当前阅读模型按全文准备，完成的章节先开放。已有旧版分析保留；补充导读需要模型处理。';
   if(value.revisions?.pending)this.q('budget').textContent+=' · 上次生成尚未完成，仍可阅读当前版本。';
   else if(upgrade)this.q('budget').textContent+=' 更新导读会重新调用当前阅读模型，旧结果保留。';
   const activity=this.options.analysis.activity(this.options.document);
   if(!activity||activity.state==='complete')this.q('status').textContent=value.jobId?'':activity?.state==='complete'?'原有分析已完成。点击「准备导读与题卡」可补充章节指引。':'还没有章节题卡。阅读前可先准备，过程中也能继续阅读。';
   if(same)this.q<HTMLButtonElement>('write-note').disabled=this.rechecking||!previous.ready||!previous.questions.length;
   else{this.deck=undefined;this.card();}
 }
 private card(){
  const host=this.q('card'),c=this.currentChapter();host.replaceChildren();
  if(this.options.inline)this.root.querySelector('h3')!.textContent=this.review?'抽卡回顾':'章节导读';
  this.q('read').setAttribute('aria-pressed',String(!this.review));this.q('review').setAttribute('aria-pressed',String(this.review));
  this.q<HTMLButtonElement>('write-note').disabled=this.rechecking||!c?.ready||!c.questions.length;
  this.q<HTMLButtonElement>('review').disabled=!c?.ready||!c.questions.length;
  const hasQuestions=!!c?.ready&&c.questions.length>0;
  const quizOnly=this.root.hasAttribute('data-quiz-only');
  this.q('read').hidden=quizOnly||!hasQuestions||!this.review;
  this.q('read').textContent='返回导读';
  this.q('review').hidden=quizOnly||!hasQuestions||this.review;
  this.q('write-note').hidden=quizOnly||!hasQuestions||!this.options.writeNote;
  this.thread.update(this.review||quizOnly?undefined:this.snapshot,this.selected);
  this.root.toggleAttribute('data-recalling',this.review);
  if(this.review&&c){
    this.deck??=new RecallDeck(recallScope(this.options.recall?.context(),this.snapshot!.chapters,c));
    if(quizOnly)this.q('chapter').closest('label')!.hidden=!!this.options.chapterId&&this.deck.count>0;
    if(this.deck.count){
      this.recallCard(host,this.deck);
      return;
    }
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
  const q=c.questions[this.index],question=this.element('h4',q.question);question.dataset.studyQuestion='';
  const answer=this.element('div','');answer.dataset.studyAnswer='';
  renderExplanation(answer,q.answer);
  if(q.support.length){
    const evidence=this.element('details','');
    evidence.append(this.element('summary','原文依据'));
    evidence.setAttribute('aria-label','原文依据');
    for(const s of q.support)evidence.append(this.element('blockquote',s.quote));
    answer.append(evidence);
  }
  renderReflection(answer,q.reflection);
  host.append(this.element('small',lensLabel(q.lens)+' · '+(this.index+1)+' / '+c.questions.length),question,answer);
  if(c.questions.length>1)host.append(this.button(this.index+1<c.questions.length?'下一题':'返回第一题','next',()=>{
    this.index=(this.index+1)%c.questions.length;this.card();
  }));
 }
 private recallCard(host:HTMLElement,deck:RecallDeck){
  const current=deck.card;
  const progress=this.element('div','');progress.className='reader-recall-progress';
  const heading=this.element('span',deck.scope.title);
  const meter=this.element('span','');meter.setAttribute('aria-hidden','true');
  for(let i=0;i<deck.count;i++){
    const step=this.element('i','');
    step.dataset.state=i<deck.completed?'done':i===deck.completed?'current':'future';meter.append(step);
  }
  progress.append(heading,meter,this.element('small',Math.min(deck.completed+1,deck.count)+' / '+deck.count));
  const actions=this.element('div','');actions.className='reader-recall-actions';
  const action=(label:string,key:string,run:()=>void)=>{
    const button=this.button(label,key,()=>{
      if(this.disposed||this.deck!==deck||!host.contains(button))return;
      run();this.card();
      this.options.host.scrollTop=0;
    });
    actions.append(button);return button;
  };
  host.append(progress);
  if(!current){
    host.append(this.element('h4','本轮完成'),this.element('p','记住了 '+(deck.count-deck.retryCount)+' 张 · 待巩固 '+deck.retryCount+' 张'));
    if(deck.retryCount)action('再练 '+deck.retryCount+' 张','retry',()=>deck.draw(true));
    action(deck.remaining?'继续抽卡 · 余 '+deck.remaining+' 张':'再抽一轮','continue',()=>deck.draw());
    host.append(actions);
    const next=deck.scope.related;
    if(next&&this.options.recall&&this.options.inline){
      const related=this.button(next.label+' →','related',()=>{
        if(this.disposed)return;
        this.options.close();this.options.recall?.related(next.id);
      });
      related.dataset.knowledgeRelated='';host.append(related);
    }
    return;
  }
  if(current.title!==deck.scope.title)host.append(this.element('small',current.title.split(' › ').at(-1)!));
  const q=current.question,front=this.element('h4',q.question);front.dataset.studyQuestion='';
  const back=this.element('div','');back.dataset.studyAnswer='';back.hidden=!deck.revealed;
  host.append(front,back,actions);
  if(!deck.revealed){
    host.insertBefore(this.element('p','先用自己的话回答，再翻面核对。'),actions);
    action('翻看答案','reveal',()=>deck.reveal());
    return;
  }
  renderExplanation(back,q.answer,false);
  for(const ref of q.support){
    const quote=this.element('blockquote',ref.quote);quote.setAttribute('aria-label','原文依据');back.append(quote);
  }
  const source=current.sourceId,context=this.options.recall?.context();
  if(source&&context?.noteReady&&context.currentId===source){
    const matches=context.notes.filter(n=>n.sourceHeadingId===source);
    if(matches.length===1){
      const text=this.element('p','');
      const compare=this.button('对照我的笔记','compare',()=>{
        const excerpt=this.options.recall?.excerpt(source,matches[0].id);
        text.textContent=excerpt?'你写道「'+excerpt+'」':'请先定位本节笔记，写下一句自己的理解。';
      });
      compare.dataset.knowledgeCompare='';compare.title='只查看本节已打开的笔记首段，不会发送给模型';
      back.append(compare,text);
    }
  }
  const grade=(known:boolean)=>{this.options.rated?.(current,known);deck.rate(known);};
  action('还没记住','miss',()=>grade(false));
  action('记住了','known',()=>grade(true));
 }
 private async prepare(change?:GuideChange){if(this.disposed||this.submitting||this.rechecking)return;this.submitting=true;this.regenerate?.update(true,false);this.q<HTMLButtonElement>('prepare').disabled=true;
  try{
   if(this.root.hasAttribute('data-check-failed')){
     this.root.dataset.studyRechecking='';await this.refresh();return;
   }
   const value=this.snapshot;if(!value)return;
   const focus=this.selected&&value.jobId&&!value.complete?{chapterId:this.selected}:
     {chapterTitle:this.options.chapterTitle,page:this.options.page};
   this.q('status').textContent='正在核对原文和阅读模型…';
   const updated=await prepareGuide(this.options.analysis,this.options.document,value,focus,()=>!this.disposed,this.q('prepare'),change);
   if(updated===false&&!this.disposed)this.q('status').textContent='已保留原有导读和题卡。';
  }catch(e){
    if(!this.disposed){
      if(this.options.analysis.activity(this.options.document)?.state==='paused')return;
      this.q('status').textContent=guideError(e);
      this.q('connection').hidden=!this.options.openConnection;
    }
  }
  finally{this.submitting=false;if(!this.disposed){
    const running=this.options.analysis.activity(this.options.document)?.state==='running';
    this.regenerate?.update(this.rechecking,running);
    this.q<HTMLButtonElement>('prepare').disabled=running;
  }}
 }
 dispose(){if(this.disposed)return;this.disposed=true;this.regenerate?.close();++this.revision;this.unsubscribe();clearInterval(this.timer);this.root.remove();}
}
