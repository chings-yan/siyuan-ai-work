import {hermesConnectionLabel} from '../work/destinations.ts';
import {recallScope} from './chapter-recall.ts';
import {ReadingThread,lensLabel,THREAD_CSS} from './guide-thread.ts';
import {GuideRevisionDialog,GUIDE_REVISION_CSS} from './guide-revision-dialog.ts';
import type {GuideChange} from './guide-revisions.ts';
import type {GuideSelection} from './guide-graph-panel.ts';
import {readingPin,guideBindings} from './reading-route.ts';
import {ReaderKnowledgeOutline,readingCue,KNOWLEDGE_CSS,type KnowledgeOptions} from './knowledge-outline.ts';
import {renderExplanation,renderReflection} from './learning-answer.ts';
import {guideError} from './analysis-connection.ts';
import {preparationLabel} from './guide-preparation.ts';
import type {AnalysisActivity,ChapterGuide,GuideSnapshot} from './document-analysis-service.ts';

interface Options {
  reflect?:(host:HTMLElement,chapter:ChapterGuide,q:ChapterGuide['questions'][number])=>void;
  move?:()=>void;
  graph?:(value:GuideSelection|undefined,open:boolean)=>void;
  deep?:()=>void;
  prepare?:(chapterId?:string,jobId?:string,change?:GuideChange)=>Promise<void>;
  pause?:(startedAt:number)=>void;
  settings?:(source:HTMLElement)=>void;
  connect?:(source:HTMLElement)=>void;
  knowledge?:KnowledgeOptions;host:HTMLElement;open:(review:boolean,chapterId?:string)=>void;refresh:()=>void;writeNote?:(chapterId:string)=>void}
/** Only explicit actions can request preparation or preview a write. Reading the outline is local. */
export class ReaderNotesGuide {
  private readonly root:HTMLDetailsElement;
  private outline?:ReaderKnowledgeOutline;
  private switcher?:HTMLElement;
  private showTree=true;
  private snapshot?:GuideSnapshot;
  private readonly thread:ReadingThread;
  private selected='';
  private pinned=false;
  private pinnedSource?:string|null;
  private pin?:HTMLButtonElement;
  private currentId?:string|null;
  private originalContext(){
    const c=this.options.knowledge!.context();
    if(!this.pinned)return c;
    return {...c,currentId:this.pinnedSource??null,independent:true,
      noteReady:c.noteReady&&c.currentId===this.pinnedSource};
  }
  private page?:{chapter:string;job?:string;limit:number;rendered?:string};
  private notice?:string;
  private choices?:GuideSnapshot;
  private currentTitle?:string;
  private disposed=false;
  private activity?:AnalysisActivity;
  private footer?:HTMLElement;
  private regenerate?:GuideRevisionDialog;
  private busy=false;
  private problem='';
  private actionRevision=0;
  private tray?:HTMLElement;
  private refocus?:HTMLElement;
  private guideScroll=0;
  private foldedAboveNotes=false;
  constructor(private readonly options:Options){
    this.root=options.host.ownerDocument.createElement('details');this.root.className='reader-notes-guide';this.root.dataset.notesGuidePanel='';this.root.open=true;
    this.root.innerHTML='<summary><strong>核心问题带读</strong><span data-notes-guide-count></span></summary><div class="reader-notes-guide-body"><div class="reader-notes-guide-choice"><span>带读章节</span><select class="reader-map-choice" data-notes-guide-chapter aria-label="带读章节"></select></div><p data-notes-guide-status role="status"></p><ol data-notes-guide-questions></ol><div class="reader-notes-guide-actions"><button type="button" class="reader-button" data-notes-guide-open>查看完整导读</button><button type="button" class="reader-button" data-notes-guide-review data-knowledge-recap>本章抽卡</button><button type="button" class="reader-button" data-notes-guide-refresh>同步进度</button></div></div>';
    options.host.append(this.root);options.host.hidden=false;
    this.thread=new ReadingThread(this.q('status'),row=>{
      this.showQuestions();this.browseGuide(row);
      this.root.querySelector('.reader-notes-guide-body')!.scrollTop=0;
    });
    const write=this.el('button','预览并插入笔记') as HTMLButtonElement;write.type='button';write.className='reader-button';write.dataset.notesGuideWrite='';write.hidden=!options.writeNote;
    write.onclick=()=>{if(!write.disabled&&this.selected)options.writeNote?.(this.selected);};this.root.querySelector('.reader-notes-guide-actions')!.prepend(write);
    const menu=this.q<HTMLSelectElement>('chapter');
    menu.onchange=()=>this.browseGuide(this.snapshot?.chapters.find(c=>c.id===menu.value));
    if(options.knowledge){
      for(const direction of ['previous','next']){
        const previous=direction==='previous';
        const button=this.el('button',previous?'‹':'›') as HTMLButtonElement;
        button.type='button';button.className='reader-button';button.hidden=true;
        button.dataset.readingRange=direction;
        button.onclick=()=>{
          const rows=this.snapshot?.chapters??[],index=rows.findIndex(c=>c.id===this.selected);
          const row=rows[index+(previous?-1:1)];
          if(row)this.browseGuide(row);
        };
        if(previous)menu.before(button);else menu.after(button);
      }
      const locate=this.el('button','定位原文') as HTMLButtonElement;
      locate.type='button';locate.className='reader-button';locate.dataset.notesGuideLocate='';locate.hidden=true;
      locate.onclick=()=>this.locate();
      menu.parentElement!.append(locate);
    }
    const open=this.q<HTMLButtonElement>('open');
    open.onclick=()=>{if(options.prepare)void this.prepare();else options.open(false,this.selected||undefined);};
    write.title='预览本章问题、论点和依据，确认后追加到你选择的笔记章节';
    this.q('review').title='从已备题卡随机抽取，每轮最多 3 张，答完可只练没记住的题';
    this.q('refresh').title='重新读取原文和已保存的准备进度，不调用模型';
    this.q<HTMLButtonElement>('review').onclick=()=>{if(!this.q<HTMLButtonElement>('review').disabled)options.open(true,this.selected);};
    this.q<HTMLButtonElement>('refresh').onclick=()=>{this.problem='';this.task();options.refresh();};
    if(options.knowledge){
      const bar=this.switcher=this.el('div','');
      bar.className='reader-guide-switch';
      bar.innerHTML='<div class="reader-guide-modes"><button type="button" data-notes-tree title="浏览章节结构、核心观点与依据">知识纲要</button><button type="button" data-notes-questions title="带着问题阅读，按需展开答案">本章导读</button></div><span role="status" data-notes-guide-progress></span><button type="button" data-notes-fold></button>';
      this.root.before(bar);
      const body=this.root.querySelector<HTMLElement>('.reader-notes-guide-body')!;
      this.outline=new ReaderKnowledgeOutline(body,{...options.knowledge,context:()=>this.originalContext(),
        navigate:(side,id,sourceId)=>{
          if(this.pinned&&side==='source')this.browseHeading(id);
          else options.knowledge!.navigate(side,id,sourceId);
        }});
      this.q('questions').before(this.outline.element);
      const tree=bar.querySelector<HTMLButtonElement>('[data-notes-tree]')!;
      const guide=bar.querySelector<HTMLButtonElement>('[data-notes-questions]')!;
      const fold=bar.querySelector<HTMLButtonElement>('[data-notes-fold]')!;
      this.pin=readingPin(fold,'guide',value=>{
        const c=options.knowledge!.context();
        this.pinned=value;
        if(value){
          const row=this.snapshot?.chapters.find(r=>r.id===this.selected);
          this.pinnedSource=c.pdf?null:row?this.headingFor(row)?.id??null:c.currentId;
          this.currentId=this.pinnedSource;
          this.currentTitle=c.headings.find(h=>h.id===this.currentId)?.text;
        }else{
          this.currentTitle=c.pdf?undefined:c.headings.find(h=>h.id===c.currentId)?.text;
          this.currentId=c.currentId;this.choose(this.currentTitle);
        }
        this.render();
      });
      if(options.move){
        const move=this.el('button','移到工具栏') as HTMLButtonElement;
        move.type='button';move.dataset.readerGuideMove='';move.onclick=options.move;
        move.title='把导读移到工具栏，留出整栏写笔记';move.setAttribute('aria-label','移到工具栏');
        fold.before(move);
      }
      if(options.prepare&&!options.knowledge.offline){
        const footer=this.footer=this.el('div','');footer.className='reader-guide-footer';
        footer.innerHTML='<div data-notes-guide-feedback role="status" aria-live="polite"></div>';
        const actions=this.root.querySelector<HTMLElement>('.reader-notes-guide-actions')!;
        const extra=(text:string,key:string,act:(source:HTMLElement)=>void)=>{
          const btn=this.el('button',text) as HTMLButtonElement;
          btn.type='button';btn.className='reader-button';btn.setAttribute('data-notes-guide-'+key,'');
          btn.onclick=()=>act(btn);actions.append(btn);return btn;
        };
        const model=extra('阅读模型','model',b=>options.settings?.(b));
        const connect=extra(hermesConnectionLabel,'connect',b=>options.connect?.(b));
        actions.replaceChildren(this.q('review'),write,open,connect,model,this.q('refresh'));
        if(options.graph){
          const map=extra('生成导图','map',()=>{const view=this.graphSelection();
            if(view)options.graph?.(view,true);else options.deep?.();});
          actions.prepend(map);
        }
        this.regenerate=new GuideRevisionDialog({host:options.host,
          choice:()=>({snapshot:this.snapshot,selected:this.selected,pdf:!!this.options.knowledge?.context().pdf}),
          apply:change=>void this.prepare(change)});
        actions.append(this.regenerate.button);
        write.textContent='写入笔记…';
        footer.append(actions);this.root.after(footer);
      }
      const set=(open:boolean,outline:boolean)=>{
        this.showTree=outline;this.root.open=open;if(this.footer)this.footer.hidden=!open;
        tree.setAttribute('aria-pressed',String(open&&outline));
        guide.setAttribute('aria-pressed',String(open&&!outline));
        fold.setAttribute('aria-expanded',String(open));
        fold.textContent=open?'⌃':'⌄';
        fold.title=open?'收起纲要和带读':'展开纲要和带读';fold.setAttribute('aria-label',fold.title);
        if(open){this.render();this.root.scrollTop=0;}
      };
      if(options.knowledge.offline){
        guide.hidden=true;
        this.root.querySelector<HTMLElement>('.reader-notes-guide-actions')!.hidden=true;
      }
      tree.onclick=()=>set(true,true);guide.onclick=()=>set(true,false);fold.onclick=()=>set(!this.root.open,this.showTree);
      set(true,true);
    }
    this.clear();
  }
  private q<T extends HTMLElement=HTMLElement>(name:string){return this.options.host.querySelector<T>('[data-notes-guide-'+name+']')!;}
  private el(tag:string,text:string){const e=this.root.ownerDocument.createElement(tag);e.textContent=text;return e;}
  setSideColumn(side:boolean){
    const fold=this.switcher?.querySelector<HTMLButtonElement>('[data-notes-fold]');
    if(!fold||side===fold.hidden)return;
    if(side)this.foldedAboveNotes=!this.root.open;
    const shouldOpen=side||!this.foldedAboveNotes;
    if(this.root.open!==shouldOpen)fold.click();
    const move=this.switcher?.querySelector<HTMLButtonElement>('[data-reader-guide-move]');
    if(move){
      move.textContent=side?'移到笔记上方':'移到工具栏';
      move.setAttribute('aria-label',move.textContent);
      move.title=side?'把导读放在笔记上方，同时查看其他工具':'把导读移到工具栏，留出整栏写笔记';
    }
    fold.hidden=side;
    this.outline?.setSideColumn(side);
  }
  showQuestions(){
    const button=this.switcher?.querySelector<HTMLButtonElement>('[data-notes-questions]');
    if(button&&!button.hidden){button.click();button.focus({preventScroll:true});}
  }
  openInline(label='抽卡回顾'){
    this.closeInline();
    this.guideScroll=this.root.scrollTop;
    const active=this.options.host.ownerDocument.activeElement;
    if(active&&this.options.host.contains(active))this.refocus=active as HTMLElement;
    this.tray=this.el('div','');
    this.tray.dataset.notesStudy='';this.tray.setAttribute('role','region');
    this.tray.setAttribute('aria-label',label);
    this.options.host.dataset.studyOpen='';this.options.host.append(this.tray);
    return this.tray;
  }
  closeInline(restore=false){
    if(!this.tray)return;
    this.tray.remove();this.tray=undefined;delete this.options.host.dataset.studyOpen;
    if(restore){
      this.root.scrollTop=this.guideScroll;
      const focus=this.refocus?.isConnected&&!this.refocus.hidden?this.refocus:this.switcher?.querySelector('button');
      focus?.focus({preventScroll:true});
    }
    this.refocus=undefined;
  }
  failed(error:unknown){this.problem=guideError(error);this.task();}
  resetTask(){
    ++this.actionRevision;this.busy=false;this.problem='';this.activity=undefined;this.task();
  }
  progress(value?:AnalysisActivity){
    this.activity=value;
    if(value)this.problem='';
    this.task();
  }
  private paused(){return this.activity?.state==='paused';}
  private async prepare(change?:GuideChange){
    if(this.activity?.state==='running'){if(!change)this.options.pause?.(this.activity.startedAt);return;}
    if(this.disposed||this.busy||!this.options.prepare)return;
    const revision=++this.actionRevision;
    this.busy=true;this.problem='';this.task();
    try{
      if(change)await this.options.prepare(this.selected||undefined,this.snapshot?.jobId,change);
      else await this.options.prepare(this.selected||undefined,this.snapshot?.jobId);
    }
    catch(e){if(!this.disposed&&revision===this.actionRevision&&!this.paused())this.failed(e);}
    finally{if(!this.disposed&&revision===this.actionRevision){this.busy=false;this.task();}}
  }
  get prepared(){return this.snapshot;}
  private graphSelection():GuideSelection|undefined{
    const snapshot=this.snapshot;
    if(!this.options.knowledge||!snapshot?.jobId||!snapshot.chapters.some(c=>c.ready&&c.questions.length))return;
    return {context:this.originalContext(),snapshot,selected:snapshot.chapters.find(c=>c.id===this.selected)};
  }
  private task(){
    if(!this.footer)return;
    const snapshot=this.snapshot,rows=snapshot?.chapters??[],all=rows.length;
    const questions=!!rows.find(c=>c.id===this.selected&&c.ready&&c.questions.length);
    const count=rows.filter(c=>c.ready).length;
    const map=this.q<HTMLButtonElement>('map');
    if(map){
      const available=!!this.graphSelection();
      map.hidden=!available&&!this.options.deep;
      map.textContent=available?'生成导图':'AI 生成导图…';
      map.title=available?'用已备导读生成本节、本章或全书导图，不调用模型':'打开 AI 导图设置，确认原文范围后再生成';
    }
    const activity=this.activity,running=activity?.state==='running',p=activity?.progress;
    const error=this.problem||(activity?.state==='error'?guideError(activity.error||'准备中断，请核对后继续。'):'');
    const progress=this.q('progress'),feedback=this.q('feedback');
    const pdf=this.options.knowledge?.context().pdf;
    const noun=pdf?'页段':'节';
    const detail=all?count+'/'+all+' '+noun:'';
    this.regenerate?.update(this.busy,running);
    const local=activity?.guideChange==='restore'||activity?.guideChange==='discard';
    const updating=running&&!!activity.guideChange;
    const current=snapshot?.revisions;
    const edition=current&&current.versions.length>1?'版本 '+(current.versions.findIndex(v=>v.id===current.current)+1):'';
    const state=updating?(local?'切换中':'重新生成中'):running?p?.phase==='merge'?'整合中':'准备中':error?'已中断':activity?.state==='paused'?'已暂停':'';
    progress.textContent=[state,updating?(p?p.completed+'/'+p.total+' 批':''):all?(state?'':'已备 ')+detail:'',running&&p&&p.active>1?p.active+' 批并行':!running?edition:''].filter(Boolean).join(' · ');
    progress.dataset.active=String(running);
    progress.style.setProperty('--reader-ready',updating?(p?100*p.completed/p.total:0)+'%':all?100*count/all+'%':'0%');
    progress.title=all?'已准备 '+count+' 个章节或页段，其中 '+rows.filter(c=>c.ready&&c.questions.length).length+' 个有题卡':'';
    const prepare=this.q<HTMLButtonElement>('open'),label=preparationLabel(snapshot,!!error);
    prepare.hidden=running?local:!label||!!this.notice&&!error;
    prepare.disabled=this.busy&&!running;
    prepare.textContent=running?(updating?'暂停生成':'暂停准备'):this.busy?'核对中…':pdf&&!snapshot&&!error?'准备 PDF 导读':label;
    prepare.title=running?'暂停后保留已完成章节':snapshot?.complete?'用当前模型重新生成，保留旧结果':'优先当前章节，按原文准备全篇导读与题卡，不读取笔记';
    this.q('model').hidden=!this.options.settings||running||!error;
    this.q('connect').hidden=!error||!this.options.connect;
    this.q('write').hidden=!questions||!this.options.writeNote;
    this.q('review').hidden=!this.canReview;
    this.q('refresh').hidden=running||!!error||!this.notice;
    this.q('refresh').textContent='刷新导读';
    const working=p?(p.priority||(p.phase==='merge'?'跨章整合':'提炼问题和论点'))+' · '+p.completed+'/'+p.total+' 步':'正在核对原文与模型';
    if(running)progress.title=working+' · '+progress.title;
    feedback.dataset.problem=String(!!error);
    feedback.textContent=error||(running||this.notice?'':this.busy?'正在核对已有进度…':
      current?.pending?'上次生成尚未完成。可继续阅读当前版本。':
      activity?.state==='paused'?'已暂停，继续时先核对原请求。':
      pdf&&!snapshot?'先核对 PDF 正文，再用阅读模型准备导读和自测题，不含笔记。':
      !snapshot?.jobId?'优先当前章。AI 只读原文，不读取笔记。':
      snapshot.complete&&snapshot.learningVersion==='guided-v3'?'更新会再次调用模型，保留旧结果。':
      '');
    feedback.hidden=!feedback.textContent;
    this.footer.dataset.idle=String(!running&&!error&&!snapshot?.jobId&&!this.notice);
    this.footer.hidden=!this.root.open||feedback.hidden&&!this.footer.querySelector('button:not([hidden])');
  }
  clear(message?:string){
    if(this.disposed)return;this.snapshot=undefined;this.selected='';this.currentTitle=undefined;
    if(this.pinned)this.pin?.click();
    this.notice=message;this.fillChoices();this.render();
  }
  private headingFor(row:ChapterGuide){
    const c=this.options.knowledge?.context();
    if(c&&!c.pdf&&c.sourceReady)return guideBindings(c.headings,this.snapshot?.chapters??[]).byGuide.get(row.id);
  }
  private browseHeading(id:string){
    const c=this.options.knowledge!.context();
    const h=c.sourceReady&&!c.pdf&&c.headings.find(h=>h.id===id);
    if(!h)return;
    this.pinnedSource=this.currentId=id;this.currentTitle=h.text;
    this.choose(h.text);this.render();
  }
  private browseGuide(row?:ChapterGuide){
    this.selected=row?.id??'';
    if(this.pinned){
      const h=row&&this.headingFor(row);
      this.pinnedSource=this.currentId=h?.id??null;this.currentTitle=h?.text;
    }else if(row)this.locate();
    this.render();
  }
  // Only an explicit “定位原文” can move the book while browsing independently.
  private locate(){
    const k=this.options.knowledge,row=this.snapshot?.chapters.find(r=>r.id===this.selected);
    if(!k||!row)return;
    if(k.context().pdf)k.navigatePage?.(row.unit);
    else{
      const h=this.headingFor(row);
      if(h)k.navigate('source',h.id);
    }
  }
  private originalSourceId(){return this.options.knowledge&&this.originalContext().currentId;}
  update(snapshot:GuideSnapshot|null,title?:string){
    if(this.disposed)return;
    if(!snapshot){
      if(!this.pinned){this.clear();this.currentTitle=title;return;}
      this.snapshot=undefined;this.selected='';this.notice=undefined;this.fillChoices();this.render();return;
    }
    const current=this.originalSourceId();
    const changed=this.snapshot?.jobId!==snapshot.jobId||this.currentId!==current;
    const previous=this.snapshot?.chapters.find(c=>c.id===this.selected);
    this.currentId=current;
    if(this.pinned)title=this.currentTitle;
    this.snapshot=snapshot;this.notice=undefined;
    if(!changed&&title===this.currentTitle&&previous&&(snapshot.complete||this.pinned)){
      const replacement=snapshot.chapters.find(c=>c.unit===previous.unit);
      if(replacement)this.selected=replacement.id;else this.choose(title);
    }else if(changed||title!==this.currentTitle||!snapshot.chapters.some(c=>c.id===this.selected))this.choose(title);
    this.currentTitle=title;this.render();
  }
  follow(title?:string){
    if(this.disposed)return;
    if(this.pinned){this.refreshOutline();return;}
    const id=this.options.knowledge?.context().currentId;
    if(title===this.currentTitle&&id===this.currentId){this.refreshOutline();return;}
    this.currentId=id;
    this.currentTitle=title;this.choose(title);
    this.q<HTMLSelectElement>('chapter').value=this.selected;this.render();
  }
  refreshOutline(){
    if(this.disposed||!this.root.open||!this.showTree)return;
    const chapter=this.snapshot?.chapters.find(c=>c.id===this.selected);
    const aligned=!!this.currentTitle&&!!chapter&&this.match(this.currentTitle)?.id===chapter.id;
    this.outline?.update(chapter,aligned,this.snapshot?.chapters);
  }
  private match(title:string){
    const c=this.options.knowledge&&this.originalContext();
    if(c?.currentId&&!c.pdf&&c.headings.some(h=>h.id===c.currentId&&h.text===title)){
      return guideBindings(c.headings,this.snapshot?.chapters??[]).bySource.get(c.currentId);
    }
    const matches=this.snapshot?.chapters.filter(c=>c.title===title||c.title.endsWith(' › '+title));
    return matches?.length===1?matches[0]:undefined;
  }
  private pageRange(page:number){
    return this.snapshot?.chapters.find(c=>{
      const end=/[–-](\d+) 页$/u.exec(c.title);
      return page>=c.unit&&page<=(end?Number(end[1]):c.unit);
    });
  }
  followPage(page:number){
    if(this.disposed||this.pinned||!this.options.knowledge?.context().pdf)return;
    const range=this.pageRange(page);
    if(range&&this.selected!==range.id){this.selected=range.id;this.render();}
  }
  private choose(title?:string){
    const chapters=this.snapshot?.chapters??[];
    const ctx=this.options.knowledge?.context();
    const page=ctx?.pdf&&this.pageRange(ctx.page??1);
    this.selected=page?page.id:(title?this.match(title):chapters.find(c=>c.ready&&c.questions.length)??chapters[0])?.id??'';
  }
  private fillChoices(){
    const select=this.q<HTMLSelectElement>('chapter');
    const pdf=this.options.knowledge?.context().pdf;
    const rows=this.snapshot?.chapters??[],index=rows.findIndex(c=>c.id===this.selected);
    for(const b of this.root.querySelectorAll<HTMLButtonElement>('[data-reading-range]')){
      b.hidden=rows.length<2;
      const prev=b.dataset.readingRange==='previous',to=rows[index+(prev?-1:1)];
      b.disabled=!to;b.title=(prev?'上一':'下一')+(pdf?'页段':'节')+(to?' · '+to.title:'');b.setAttribute('aria-label',b.title);
    }
    const locate=this.q<HTMLButtonElement>('locate');
    if(locate){
      locate.hidden=!this.pinned||index<0||!(pdf?this.options.knowledge?.navigatePage:this.headingFor(rows[index]));
      locate.title='把原文移到这节，仍保持独立翻阅';
    }
    if(this.choices===this.snapshot&&select.options.length){select.value=this.selected;return;}
    this.choices=this.snapshot;
    const empty=this.el('option','选择带读章节…') as HTMLOptionElement;empty.value='';select.replaceChildren(empty);
    for(const chapter of this.snapshot?.chapters??[]){const option=this.el('option',chapter.title+(chapter.ready?(chapter.questions.length?' · '+chapter.questions.length+' 题':' · 无题卡'):' · 待准备')) as HTMLOptionElement;option.value=chapter.id;select.append(option);}
    select.value=this.selected;select.disabled=!this.snapshot?.chapters.length;
  }
  private canReview=false;
  readonly recall={
    context:()=>this.options.knowledge!.context(),
    excerpt:(source:string,id:string)=>this.options.knowledge?.excerpt?.(source,id),
    related:(id:string)=>{
      const row=this.snapshot?.chapters.find(r=>r.id===id);
      if(row)this.browseGuide(row);
    }
  };
  private render(){
    const row=this.snapshot?.chapters.find(r=>r.id===this.selected);
    const context=this.options.knowledge?.context();
    this.canReview=!!row&&(!!(row.ready&&row.questions.length)||
      !!recallScope(context,this.snapshot!.chapters,row).cards.length);
    const review=this.q<HTMLButtonElement>('review');
    review.disabled=!this.canReview;
    review.textContent=context?.pdf?'页段抽卡':'本章抽卡';
    this.task();
    this.options.graph?.(this.graphSelection(),false);
    this.thread.update(this.snapshot,this.selected);
    const chapter=row,list=this.q('questions');
    const changed=this.page?.chapter!==chapter?.id||this.page?.job!==this.snapshot?.jobId||!chapter;
    if(changed)this.page=chapter?{chapter:chapter.id,job:this.snapshot?.jobId,limit:3}:undefined;
    if(changed){this.root.scrollTop=0;list.replaceChildren();}
    const ready=this.snapshot?.chapters.filter(c=>c.ready&&c.questions.length).length??0;
    this.root.classList.toggle('reader-guide-empty',!this.snapshot?.chapters.length);
    this.q('count').textContent=ready?'已备 '+ready+' 节':'尚未准备';
    const questions=chapter?.ready?chapter.questions:[];
    this.q<HTMLButtonElement>('write').disabled=!questions.length;
    this.q('status').textContent=this.notice??(!this.snapshot?.chapters.length?'可以先按下面的读法开始。准备后，这里会显示来自原文的问题和依据。':!chapter?'请选择当前要读的章节。':!chapter.ready?'本章尚未准备好，已备章节可以先读。':!questions.length?'本节没有自测题。可参考下方建议，或选择有题卡的章节。':questions.length>3?'先带着这 3 个问题阅读 · 共 '+questions.length+' 个。':'点开问题查看讲解和原文依据。');
    if(this.outline){
      if(!this.notice)this.q('status').textContent=questions.length?'点开问题，查看作者的观点和原文依据。':chapter&&!chapter.ready&&this.activity?.state==='running'?'本章还在准备，可以先读下面的建议。':'';
      this.outline.element.hidden=!this.showTree;
      list.hidden=this.showTree;
      this.q('status').hidden=!this.notice&&(this.showTree||!this.q('status').textContent);
      const choice=this.root.querySelector<HTMLElement>('.reader-notes-guide-choice')!;
      choice.hidden=!this.snapshot?.chapters.length||this.showTree&&!this.pinned&&!this.options.knowledge?.context().pdf;
      if(!this.root.open)return;
      if(!choice.hidden)this.fillChoices();
      if(this.showTree){this.refreshOutline();return;}
      if(!questions.length){
        list.replaceChildren();if(this.page)this.page.rendered=undefined;
        const title=chapter?.title||this.currentTitle||this.options.knowledge?.context().title||'本篇';
        const prompt=this.el('li','');prompt.className='reader-reading-prompt';
        const cue=readingCue(title);
        const steps=this.el('dl','');steps.className='reader-explanation';
        for(const [name,text] of [['读前',cue.before],['读中',cue.during],['读后',cue.after]]){
          steps.append(this.el('dt',name),this.el('dd',text));
        }
        prompt.append(this.el('strong',choice.hidden?'阅读建议 · '+title:'阅读建议'),steps);
        const rows=this.snapshot?.chapters??[],index=chapter?rows.indexOf(chapter):-1;
        const readyChapter=rows.slice(index+1).concat(rows.slice(0,index+1)).find(c=>c.ready&&c.questions.length);
        if(readyChapter){
          const link=this.el('button','读「'+readyChapter.title+'」的导读 →') as HTMLButtonElement;
          link.type='button';link.className='reader-button';link.title='只切换导读章节，保留原文位置';
          link.onclick=()=>{if(this.pinned)this.browseGuide(readyChapter);else{this.selected=readyChapter.id;this.render();}};
          prompt.append(link);
        }
        list.append(prompt);
      }
    }else this.fillChoices();
    if(!questions.length){if(!this.outline)list.replaceChildren();return;}
    const limit=this.page?.limit??3;
    // A completed background batch may affect another chapter only. Leave
    // this disclosure and the user's focus alone during that refresh.
    const signature=JSON.stringify([limit,questions]);
    if(this.page?.rendered===signature)return;
    const expanded=new Set(Array.from(list.querySelectorAll<HTMLDetailsElement>('details[open]'),n=>n.dataset.notesGuideAnswer));
    if(this.page)this.page.rendered=signature;
    list.replaceChildren();
    for(const question of questions.slice(0,limit)){
      const item=this.el('li',''),title=this.el('summary',question.question);title.dataset.notesGuideQuestion='';
      if(question.lens){
        // Keep the lens and question on the same side of the disclosure
        // arrow, even in a narrow three-column layout.
        const text=this.el('span',''),label=this.el('span',lensLabel(question.lens));
        label.className='reader-guide-lens';text.append(label,question.question);title.replaceChildren(text);
      }
      const answer=this.el('details','') as HTMLDetailsElement;answer.dataset.notesGuideAnswer=question.id;answer.open=expanded.has(question.id);answer.append(title);renderExplanation(answer,question.answer,false);
      renderReflection(answer,question.reflection);
      for(const support of question.support){
        const quote=this.el('blockquote',support.quote);
        quote.setAttribute('aria-label','原文依据');answer.append(quote);
      }
      if(chapter)this.options.reflect?.(answer,chapter,question);
      item.append(answer);list.append(item);
    }
    if(this.outline&&this.page&&questions.length>limit){
      const row=this.el('li',''),more=this.el('button','再看 '+Math.min(3,questions.length-limit)+' 个问题') as HTMLButtonElement;
      row.style.listStyle='none';more.type='button';more.dataset.notesGuideMore='';more.className='reader-button';
      more.onclick=()=>{
        if(!this.page||this.page.chapter!==chapter?.id)return;
        this.page.limit+=3;this.render();
        list.querySelectorAll<HTMLElement>('[data-notes-guide-question]')[limit]?.focus();
      };
      row.append(more);list.append(row);
    }
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.regenerate?.close();this.closeInline();this.footer?.remove();this.switcher?.remove();this.root.remove();}
}

export const READER_NOTES_GUIDE_CSS=KNOWLEDGE_CSS+THREAD_CSS+GUIDE_REVISION_CSS+`
.hermes-reader .reader-explanation {display:grid;grid-template-columns:max-content 1fr;gap:12px;align-items:start;margin:14px 0;font-size:14px;line-height:1.7;}
.hermes-reader .reader-explanation dt {font-weight:600;font-size:11px;line-height:1.7;padding:2px 7px;border-radius:7px;color:var(--reader-map-topic);background:color-mix(in srgb,currentColor 8%,transparent);}
.hermes-reader .reader-explanation :is([data-kind="论证"],[data-kind="路径"]) {color:var(--reader-map-claim);}
.hermes-reader .reader-explanation :is([data-kind="边界"],[data-kind="反例"],[data-kind="对照"]) {color:var(--reader-map-caveat);}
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

.hermes-reader [data-reader-notes-guide] {container-type:inline-size;min-height:0;overflow:auto;overscroll-behavior:contain;}
.hermes-reader [data-reader-notes-guide] [hidden],.hermes-reader [data-reader-notes-guide][data-study-open] > :not([data-notes-study]) {display:none!important;}
.hermes-reader .reader-guide-switch {gap:4px;padding:7px 14px 6px;flex:none;}
.hermes-reader [data-notes-guide-progress] {margin-left:auto;font-size:11px;color:var(--b3-theme-on-surface);font-variant-numeric:tabular-nums;}
.hermes-reader [data-notes-guide-progress][data-active=true]:not(:empty) {padding-block:3px 5px;background:linear-gradient(var(--reader-map-topic),var(--reader-map-topic)) left bottom / var(--reader-ready) 2px no-repeat,linear-gradient(var(--b3-border-color),var(--b3-border-color)) left bottom / 100% 2px no-repeat;}
.hermes-reader [data-notes-guide-progress][data-active=true] {color:var(--reader-map-topic);}
.hermes-reader .reader-guide-switch [data-notes-fold] {margin-left:2px;}
.hermes-reader .reader-notes-guide {flex:1 1 auto;min-height:60px;}
.hermes-reader .reader-notes-guide-body {padding:1px 16px 8px;line-height:1.65;}
.hermes-reader .reader-reading-cue,.hermes-reader .reader-guide-reflect {
 display:flex;align-items:baseline;gap:4px 9px;flex-wrap:wrap;padding:9px 11px;margin:7px 0;border-radius:9px;
 color:var(--b3-theme-on-background);background:color-mix(in srgb,var(--reader-map-topic) 6%,var(--b3-theme-background));
}
.hermes-reader .reader-reading-cue b,.hermes-reader .reader-guide-reflect b {color:var(--reader-map-topic);font-weight:600;font-size:11px;}
.hermes-reader .reader-reading-cue span,.hermes-reader .reader-guide-reflect span {flex:1 1 156px;}
.hermes-reader [data-knowledge-next] {margin-inline-start:auto;font-weight:500;color:var(--reader-map-topic)!important;max-width:100%;padding-inline:5px;overflow-wrap:anywhere;}
.hermes-reader .reader-guide-lead {font-size:11px;color:var(--b3-theme-on-surface);margin:3px 0 2px;}
.hermes-reader .reader-reading-prompt {list-style:none;margin-left:-18px;}
.hermes-reader .reader-reading-prompt button {max-width:100%;overflow-wrap:anywhere;white-space:normal;text-align:left;}
.hermes-reader .reader-knowledge-preview {display:block;color:var(--b3-theme-on-surface);font-size:11px;line-height:1.5;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}
.hermes-reader [data-knowledge-outline] [data-knowledge-heading] {min-width:0;}
.hermes-reader [data-notes-study] > header {display:flex;align-items:center;gap:8px;justify-content:space-between;padding-top:7px;}
.hermes-reader [data-notes-study] .reader-pdf-whole {font-size:12px;}
.hermes-reader [data-notes-study] button {font-size:12px;}
.hermes-reader .reader-reading-prompt dl {margin:6px 0;gap:6px 10px;font-size:12px;}
.hermes-reader .reader-guide-footer {flex:none;padding:6px 14px 8px;border-top:1px solid color-mix(in srgb,var(--b3-border-color) 56%,transparent);font-size:12px;}
.hermes-reader [data-notes-guide-feedback] {font-size:11px;line-height:1.6;margin-bottom:4px;color:var(--b3-theme-on-surface);overflow-wrap:anywhere;}
.hermes-reader [data-notes-guide-feedback][data-problem=true] {color:var(--b3-theme-error);}
.hermes-reader .reader-guide-footer .reader-notes-guide-actions {align-items:center;gap:3px 5px;margin:0;}
.hermes-reader .reader-guide-footer button.reader-button {font-size:12px;min-height:26px;border:0;border-radius:7px;padding:4px 7px;color:var(--b3-theme-on-background);background:transparent;}
.hermes-reader .reader-guide-footer button:is([data-notes-guide-open],[data-notes-guide-review]) {
  color:var(--reader-map-topic);background:color-mix(in srgb,currentColor 10%,transparent);font-weight:600;
}
.hermes-reader .reader-guide-footer [data-notes-guide-refresh] {margin-inline-start:auto;color:var(--b3-theme-on-surface);}
.hermes-reader [data-reader-notes-guide][data-study-open] {max-height:46%;}
.hermes-reader [data-notes-study] {overflow:auto;padding:0 16px 12px;min-height:0;font-size:12px;}
.hermes-reader [data-inline-study] {font-size:12px;}
.hermes-reader [data-inline-study] header {position:sticky;top:0;z-index:1;padding:6px 0;background:var(--b3-theme-background);}
.hermes-reader [data-inline-study] h3 {font-size:14px;margin:0;}
.hermes-reader [data-inline-study] .reader-study-choice {display:flex;align-items:center;margin:0 0 6px;}
.hermes-reader [data-inline-study] select {min-width:0;flex:1;}
.hermes-reader [data-inline-study] .reader-study-card {margin:6px 0;padding:10px 12px;border-radius:9px;}
.hermes-reader [data-inline-study] h4 {font-size:14px;margin:3px 0;}
.hermes-reader [data-inline-study] .reader-explanation {font-size:13px;gap:5px 8px;margin:6px 0;}
.hermes-reader [data-inline-study] p {margin:6px 0;}
.hermes-reader [data-inline-study] [data-study-reveal] {margin-top:3px;}
@container (max-width:390px){
 .hermes-reader .reader-guide-switch {padding-inline:6px;flex-wrap:wrap;}
 .hermes-reader .reader-guide-switch button {padding-inline:5px;}
 .hermes-reader .reader-guide-footer {padding-inline:8px;}
 .hermes-reader .reader-guide-footer button.reader-button {padding-inline:5px;font-size:11px;}
}
`;
