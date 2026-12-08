import type {AnalysisActivity,AnalysisDocument,ChapterGuide,GuideSnapshot,ReaderDocumentAnalysisService} from './document-analysis-service.ts';
interface Options {host:HTMLElement;analysis:ReaderDocumentAnalysisService;document:AnalysisDocument;review?:boolean;chapterTitle?:string;chapterId?:string;close:()=>void;combined?:()=>void;openModel?:(source:HTMLElement)=>void}
/** A chapter question and its supported argument are prepared together, then reused as a brief card. */
export class ReaderStudyGuidePanel {
 private readonly root:HTMLElement;private readonly unsubscribe:()=>void;private snapshot?:GuideSnapshot;
 private disposed=false;private revision=0;private selected='';private index=0;private review:boolean;private revealed=false;private answered=0;private submitting=false;
 private progressCount=-1;private timer?:ReturnType<typeof setInterval>;
 constructor(private readonly options:Options){
  this.review=!!options.review;const d=options.host.ownerDocument;this.root=d.createElement('section');this.root.className='reader-study-guide';this.root.dataset.readerStudyGuide='';
  this.root.setAttribute('aria-label','章节导读与自测');
  this.root.innerHTML='<header><h3>章节导读与题卡</h3><button type="button" class="reader-button" data-study-close>返回阅读</button></header><p class="reader-source-caption">先带着核心问题读，再用题卡检查理解。题卡和论点来自同一次分析；这里不读取笔记。</p><div class="reader-study-actions"><button type="button" class="reader-button" data-study-prepare>准备导读与题卡</button><button type="button" class="reader-button" data-study-pause hidden>暂停</button><button type="button" class="reader-button" data-study-model>阅读模型</button></div><p class="reader-source-caption" data-study-budget></p><p role="status" aria-live="polite" data-study-status>正在核对已有导读…</p><label class="reader-study-choice">阅读章节<select class="reader-map-choice" data-study-chapter aria-label="阅读章节"></select></label><div class="reader-study-actions"><button type="button" class="reader-button" data-study-read>看核心问题与论点</button><button type="button" class="reader-button" data-study-review>本章自测</button></div><div class="reader-study-card" data-study-card></div><footer><button type="button" class="reader-button" data-study-combined>结合最新笔记复习</button><p class="reader-source-caption" data-study-notes>已准备的是原文题卡。结合最新笔记会使用原有复习入口，按需另行出题。</p></footer>';
  options.host.append(this.root);
  this.q<HTMLButtonElement>('close').onclick=options.close;
  this.q<HTMLButtonElement>('prepare').onclick=()=>void this.prepare();
  this.q<HTMLButtonElement>('pause').onclick=()=>options.analysis.pause(options.document);
  this.q<HTMLButtonElement>('model').onclick=e=>options.openModel?.(e.currentTarget as HTMLElement);
  this.q('model').hidden=!options.openModel;
  this.q<HTMLSelectElement>('chapter').onchange=()=>{this.selected=this.q<HTMLSelectElement>('chapter').value;this.resetCard();this.card();};
  this.q<HTMLButtonElement>('read').onclick=()=>{this.review=false;this.resetCard();this.card();};
  this.q<HTMLButtonElement>('review').onclick=()=>{this.review=true;this.resetCard();this.card();};
  this.q<HTMLButtonElement>('combined').onclick=()=>options.combined?.();this.q('combined').hidden=!options.combined;this.q('notes').hidden=!options.combined;
  this.unsubscribe=options.analysis.subscribe(options.document,a=>this.changed(a));
  void this.refresh();
 }
 private q<T extends HTMLElement=HTMLElement>(name:string){return this.root.querySelector<T>('[data-study-'+name+']')!;}
 private element(tag:string,text:string){const el=this.root.ownerDocument.createElement(tag);el.textContent=text;return el;}
 private button(text:string,name:string,action:()=>void){const b=this.element('button',text) as HTMLButtonElement;b.type='button';b.className='reader-button';b.dataset['study'+name[0].toUpperCase()+name.slice(1)]='';b.onclick=action;return b;}
 private resetCard(){this.index=0;this.answered=0;this.revealed=false;}
 private currentChapter():ChapterGuide|undefined{return this.snapshot?.chapters.find(c=>c.id===this.selected);}
 private changed(a:AnalysisActivity){
  if(this.disposed)return;clearInterval(this.timer);this.timer=undefined;
  this.q<HTMLButtonElement>('prepare').disabled=a.state==='running';this.q('pause').hidden=a.state!=='running';this.q<HTMLButtonElement>('model').disabled=a.state==='running';
  const show=()=>{const p=a.progress,seconds=Math.floor((Date.now()-a.startedAt)/1000);this.q('status').textContent=a.state==='running'?(p?'已完成 '+p.completed+'/'+p.total+' 步':'正在核对阅读模型')+' · 后台继续 · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):a.state==='complete'?'分析完成，正在核对已备题卡。':a.error??'已暂停，已备章节仍可阅读。';};
  show();if(a.state==='running')this.timer=setInterval(show,1000);
  if(this.progressCount!==a.progress?.completed||a.state!=='running'){this.progressCount=a.progress?.completed??0;void this.refresh();}
 }
 private async refresh(){const revision=++this.revision;
  try{const value=await this.options.analysis.study(this.options.document);if(this.disposed||revision!==this.revision)return;this.snapshot=value;
   const select=this.q<HTMLSelectElement>('chapter');select.replaceChildren();
   for(const c of value.chapters){const opt=this.element('option',c.title+(c.ready?(c.questions.length?' · '+c.questions.length+' 题':' · 无自测题'):' · 准备中')) as HTMLOptionElement;opt.value=c.id;select.append(opt);}
   if(!value.chapters.some(c=>c.id===this.selected)){const matches=this.options.chapterTitle?value.chapters.filter(c=>c.title===this.options.chapterTitle||c.title.endsWith(' › '+this.options.chapterTitle)):[];this.selected=(this.options.chapterId?value.chapters.find(c=>c.id===this.options.chapterId):matches.length===1?matches[0]:value.chapters.find(c=>c.ready&&c.questions.length)??value.chapters[0])?.id??'';this.resetCard();}
   select.value=this.selected;select.disabled=!value.chapters.length;
   this.q('prepare').textContent=value.jobId?'继续准备':'准备导读与题卡';this.q('prepare').hidden=!!value.jobId&&value.readyBatches===value.totalBatches;
   this.q('budget').textContent=value.jobId?'已备 '+value.chapters.filter(c=>c.ready).length+'/'+value.chapters.length+' 个章节 / 页段 · 已准备题卡无需再次调用 AI。':'使用当前阅读模型按全文准备，完成的章节先开放。已有旧版分析保留；补充导读需要模型处理。';
   const activity=this.options.analysis.activity(this.options.document);
   if(!activity||activity.state==='complete')this.q('status').textContent=value.jobId?'已恢复已备章节，可直接自测。':activity?.state==='complete'?'原有分析已完成。点击「准备导读与题卡」可补充章节指引。':'还没有章节题卡。阅读前可先准备，过程中也能继续阅读。';
   this.card();
  }catch(e){if(!this.disposed&&revision===this.revision){this.snapshot=undefined;this.q('card').replaceChildren();this.q('chapter').replaceChildren();this.q('status').textContent=e instanceof Error?e.message:String(e);}}
 }
 private card(){
  const host=this.q('card'),c=this.currentChapter();host.replaceChildren();
  this.q('read').setAttribute('aria-pressed',String(!this.review));this.q('review').setAttribute('aria-pressed',String(this.review));
  if(!c){host.append(this.element('p','准备后，每章的核心问题、论点与题卡会出现在这里。'));return;}
  if(!c.ready){host.append(this.element('p','本章尚未准备完成，可以先读已备章节。'));return;}
  if(!c.questions.length){host.append(this.element('p','本节未提炼出适合自测的论点，可直接继续阅读。'));return;}
  if(this.index>=c.questions.length)this.index=0;
  if(this.review&&this.answered>=Math.min(3,c.questions.length)){
   host.append(this.element('h4','本轮完成'),this.element('p','已回顾 '+this.answered+' 个核心问题。回到原文核对不确定之处，或自主开始下一轮。'),this.button('返回阅读','done',this.options.close),this.button('再来一轮','continue',()=>{this.answered=0;this.revealed=false;this.card();}));return;
  }
  const q=c.questions[this.index],question=this.element('h4',q.question);question.dataset.studyQuestion='';
  const answer=this.element('div','');answer.dataset.studyAnswer='';answer.hidden=this.review&&!this.revealed;
  answer.append(this.element('strong','核心论点'),this.element('p',q.answer));
  const evidence=this.element('details',''),summary=this.element('summary','原文依据');evidence.append(summary);
  for(const s of q.support)evidence.append(this.element('blockquote',s.quote));answer.append(evidence);
  const next=this.button(this.index+1<c.questions.length?'下一题':this.review?'完成本章':'返回第一题','next',()=>{this.index=(this.index+1)%c.questions.length;this.answered++;this.revealed=false;this.card();});
  next.hidden=this.review&&!this.revealed;
  const reveal=this.button('查看论点与依据','reveal',()=>{this.revealed=true;this.card();});reveal.hidden=!this.review||this.revealed;
  host.append(this.element('small',(this.review?'先自己回答 · 每轮最多 3 题':'核心问题')+' · '+(this.index+1)+' / '+c.questions.length),question,answer,reveal,next);
 }
 private async prepare(){if(this.disposed||this.submitting)return;this.submitting=true;this.q<HTMLButtonElement>('prepare').disabled=true;
  try{const plan=await this.options.analysis.describe(this.options.document,true);if(this.disposed)return;
   this.q('budget').textContent=plan.sections+' 批阅读 + '+(plan.total-plan.sections)+' 次整合 · 使用当前阅读模型，题卡同步准备。';
   await this.options.analysis.start(this.options.document,true);
  }catch(e){if(!this.disposed)this.q('status').textContent=e instanceof Error?e.message:String(e);}
  finally{this.submitting=false;if(!this.disposed)this.q<HTMLButtonElement>('prepare').disabled=this.options.analysis.activity(this.options.document)?.state==='running';}
 }
 dispose(){if(this.disposed)return;this.disposed=true;++this.revision;this.unsubscribe();clearInterval(this.timer);this.root.remove();}
}
