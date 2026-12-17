import type {ReaderHeading,ReaderNotesHeading} from './contracts.ts';
import type {ChapterGuide} from './document-analysis-service.ts';
import {guideBindings} from './reading-route.ts';
import {learningSections,renderReflection} from './learning-answer.ts';

export interface KnowledgeContext {
  noteAnchor?:string;
  title:string;
  pdf:boolean;
  page?:number;
  independent?:boolean;
  headings:readonly ReaderHeading[];
  currentId:string|null;
  notes:readonly ReaderNotesHeading[];
  sourceReady:boolean;
  noteReady:boolean;
}
export interface KnowledgeOptions {
  context:()=>KnowledgeContext;
  navigate:(side:'source'|'notes',id:string,sourceId?:string)=>void;
  navigatePage?:(page:number)=>void;
  excerpt?:(source:string,id:string)=>string|undefined;
  offline?:boolean;
}

// Local prompts are questions, never a substitute for an author's claims.
// They must work before preparation and for front matter with no quiz.
export function readingCue(title:string){
  const name=title.split(' › ').at(-1)!.replace(/^[\d.、\s]+/u,'');
  if(/^(书前资料|封面|扉页|版权[页信]?|目录|出版信息)/u.test(name))return {
    before:'从书名和目录看，你最想从这本书里弄清什么？',
    during:'先挑一个感兴趣的章节，再读序言，看看作者为什么要写这本书。',
    after:'记下一个希望读完能回答的问题。',front:true};
  if(/^(序[言章幕]?|前言|引言|导[读论言]|绪论|推荐序|自序)/u.test(name))return {
    before:'作者希望你重新思考哪个习以为常的看法？',
    during:'留意开篇的例子和作者提出的问题。哪些章节会继续回答它？',
    after:'用一句话写下自己的初步答案，读完再回来对照。'};
  if(/^(结[语论尾]|尾声|后记|总结)/u.test(name))return {
    before:'回想开篇的问题。作者最后给出了怎样的回答？',
    during:'找一条关键论据，再看看结论在什么条件下成立。',
    after:'写下哪一点改变了你的判断，还有哪一点值得保留意见。'};
  return {before:'这一节要解决什么问题？先试着猜一猜作者的答案。',
    during:'找出一个核心概念，再看作者用什么例子或证据支撑它。',
    after:'合上原文，用自己的话解释，再举一个不适用的例子。'};
}

/** The tree is a projection of verified metadata and prepared material.
 * No editor reads, model calls, canvas renderer or separate note store. */
export class ReaderKnowledgeOutline {
  readonly element:HTMLElement;
  private offset=0;
  private pageSize=4;
  setSideColumn(side:boolean){
    const size=side?10:4;
    if(size===this.pageSize)return;
    const current=this.element.querySelector('[data-knowledge-heading][aria-current]');
    const index=current?Array.from(this.element.querySelectorAll('li [data-knowledge-heading]')).indexOf(current):0;
    this.offset=Math.floor((this.offset+Math.max(0,index))/size)*size;
    this.pageSize=size;
    if(this.state)this.draw();
  }
  private state?:KnowledgeContext;
  private chapter?:ChapterGuide;
  private chapters?:readonly ChapterGuide[];
  private aligned=false;
  private readonly doc:Document;
  constructor(host:HTMLElement,private readonly options:KnowledgeOptions){
    this.doc=host.ownerDocument;
    this.element=this.el('section');this.element.dataset.knowledgeOutline='';
    this.element.setAttribute('aria-label','本篇知识纲要');
    host.append(this.element);
  }
  private el<K extends keyof HTMLElementTagNameMap>(tag:K,text?:string){
    const node=this.doc.createElement(tag);
    if(text)node.textContent=text;
    return node;
  }
  private button(text:string,click:()=>void){
    const button=this.el('button',text);button.type='button';
    button.onclick=()=>{if(button.isConnected)click();};
    return button;
  }
  private source(h:ReaderHeading){
    const button=this.button(h.text,()=>this.options.navigate('source',h.id));
    button.title=(this.state?.independent?'浏览导读 · ':'定位原文 · ')+h.text;
    button.dataset.knowledgeHeading=h.id;
    if(h.id===this.state?.currentId)button.setAttribute('aria-current','true');
    return button;
  }
  private row(list:HTMLElement,tag:string,kind:string){
    const row=this.el('li');row.dataset.kind=kind;
    if(tag)row.append(this.el('small',tag));
    list.append(row);return row;
  }
  private explain(list:HTMLElement,chapter:ChapterGuide){
    for(const q of chapter.questions.slice(0,3)){
      // This is a glanceable concept tree. Question disclosure and active
      // recall have their own single home in the guide and its quiz.
      const parts=learningSections(q.answer);
      const question=this.row(list,'','topic');
      question.append(this.el('strong',q.question));
      for(const p of parts.length?parts:[{label:'观点',text:q.answer.replace(/^观点｜/u,'')}]){
        this.row(list,p.label,p.label).append(this.el('span',p.text));
      }
      for(const source of q.support)this.row(list,'依据','依据').append(this.el('span',source.quote));
    }
  }
  private cue(text:string,next?:ReaderHeading){
    const block=this.el('div');block.className='reader-reading-cue';
    block.append(this.el('b','读前想一想'),this.el('span',text));
    if(next){
      const link=this.button((this.state?.independent?'看导读 ':'去读 ')+next.text+' →',()=>this.options.navigate('source',next.id));
      link.title=(this.state?.independent?'只看导读 · ':'跳到原文 · ')+next.text;link.dataset.knowledgeNext=next.id;block.append(link);
    }
    return block;
  }
  private structure(list:HTMLElement,c:KnowledgeContext,current?:ReaderHeading){
    const headings=c.headings;
    let group=headings.filter(h=>h.parentId===(current?.id??null));
    const siblings=current&&!group.length;
    if(siblings)group=headings.filter(h=>h.parentId===current.parentId);
    if(!group.length)group=headings.slice();
    const size=this.pageSize;
    const start=Math.min(this.offset,Math.max(0,group.length-1));
    const guides=guideBindings(headings,this.chapters??[]).bySource;
    for(const h of group.slice(start,start+size)){
      const row=this.row(list,'','heading'),link=this.source(h);
      const match=guides.get(h.id);
      if(match?.ready&&match.questions.length){
        const question=this.el('span',match.questions[0].question);
        question.className='reader-knowledge-preview';question.title=question.textContent!;
        link.append(question);
      }
      row.append(link);
    }
    if(group.length>size){
      const nav=this.el('div');nav.className='reader-knowledge-paging';
      const page=(step:number)=>{this.offset=start+step*size;this.draw();};
      const prev=this.button('上一组',()=>page(-1)),next=this.button('下一组',()=>page(1));
      prev.disabled=start===0;next.disabled=start+size>=group.length;
      nav.append(prev,this.el('span',String(start+1)+'–'+Math.min(start+size,group.length)+' / '+group.length),next);
      this.element.append(nav);
    }
  }
  update(chapter?:ChapterGuide,aligned=false,chapters?:readonly ChapterGuide[]){
    const c=this.options.context(),last=this.state;
    if(last&&last.headings===c.headings&&last.notes===c.notes&&last.currentId===c.currentId&&last.title===c.title&&
      last.independent===c.independent&&last.sourceReady===c.sourceReady&&last.noteReady===c.noteReady&&last.noteAnchor===c.noteAnchor&&last.pdf===c.pdf&&aligned===this.aligned&&(
        chapter===this.chapter&&chapters===this.chapters||
        chapter?.ready&&chapter.questions.length&&this.chapter?.id===chapter.id&&JSON.stringify(chapter)===JSON.stringify(this.chapter))){
      this.chapters=chapters;
      return;
    }
    this.chapters=chapters;
    this.state={...c};this.chapter=chapter;this.aligned=aligned;
    this.offset=0;
    if(c.currentId&&!c.pdf){
      const h=c.headings.find(r=>r.id===c.currentId);
      if(h&&!c.headings.some(r=>r.parentId===h.id)){
        const i=c.headings.filter(r=>r.parentId===h.parentId).indexOf(h);
        this.offset=Math.floor(i/this.pageSize)*this.pageSize;
      }
    }
    this.draw();
  }
  private draw(){
    const c=this.state!,chapter=this.chapter;
    const root=this.element;root.replaceChildren();
    const head=this.el('div');head.className='reader-knowledge-root';
    const list=this.el('ul');root.append(head,list);
    const current=!c.pdf&&c.sourceReady?c.headings.find(h=>h.id===c.currentId):undefined;
    const prepared=chapter?.ready&&chapter.questions.length?chapter:undefined;
    const title=prepared?.title||current?.text||chapter?.title||c.title;
    // The active leaf is already highlighted among its siblings.
    const leaf=!prepared&&current&&!c.headings.some(h=>h.parentId===current.id);
    const labelText=leaf?(c.headings.find(h=>h.id===current!.parentId)?.text||c.title):title;
    const label=this.el('strong');label.append(this.el('span',labelText));label.title=labelText;
    head.append(label);
    // Manual guide choice may differ from the reading position. Never infer
    // a note binding from a title, or jump to the article behind a PDF.
    if(current&&(!chapter||this.aligned)&&current.parentId){
      const parent=c.headings.find(h=>h.id===current.parentId);
      if(parent){
        const up=this.source(parent);up.textContent='↑ 上一级';up.setAttribute('aria-label','返回 '+parent.text);
        head.append(up);
      }
    }
    if(current&&c.noteReady&&(!chapter||this.aligned)){
      const matches=c.notes.filter(h=>h.sourceHeadingId===(c.noteAnchor??current.id));
      if(matches.length===1){
        const link=this.button(c.noteAnchor&&c.noteAnchor!==current.id?'定位本章笔记':'定位本节笔记',()=>this.options.navigate('notes',matches[0].id,current.id));
        link.dataset.knowledgeNote='';head.append(link);
      }
    }
    if(prepared){
      if(!c.pdf&&!c.independent&&c.sourceReady&&(!current||!this.aligned)){
        const target=guideBindings(c.headings,this.chapters??[prepared]).byGuide.get(prepared.id);
        if(target){
          const locate=this.button('定位本章原文',()=>this.options.navigate('source',target.id));
          locate.dataset.knowledgeSource=target.id;
          head.append(locate);
        }
      }
      this.explain(list,prepared);
      const prompt=prepared.questions.find(q=>q.reflection)?.reflection;
      if(prompt)renderReflection(root,prompt);
      else{
      const reflection=this.el('div');reflection.className='reader-guide-reflect';
      const parts=learningSections(prepared.questions[0].answer);
      reflection.append(this.el('b','写进笔记'),this.el('span',parts.some(p=>p.label==='边界'||p.label==='反例')?
        '这个判断在什么情形下会失效？试着举一个自己的例子。':'用自己的话解释这个观点，再选一句最有说服力的原文。'));
      root.append(reflection);
      }
      return;
    }
    if(!c.pdf&&!c.sourceReady){this.row(list,'','prompt').append(this.el('span','章节目录就绪后可在这里跳转。'));return;}
    if(c.pdf||!c.headings.length){
      this.row(list,'思考','prompt').append(this.el('span','这段内容要回答什么问题？'));
      this.row(list,'记录','prompt').append(this.el('span',c.pdf?'用一句话写下主张，再记下证据所在页码。':'用一句话写下主张，再补一条原文依据。'));
      return;
    }
    const cue=readingCue(current?.text??title);
    const next=current&&cue.front?c.headings.slice(c.headings.indexOf(current)+1).find(h=>!readingCue(h.text).front):undefined;
    head.after(this.cue(cue.before,next));
    this.structure(list,c,current);
  }
}

export const KNOWLEDGE_CSS=`
.hermes-reader .reader-guide-switch {display:flex;gap:6px;align-items:center;padding:7px 13px;font-size:12px;}
.hermes-reader .reader-guide-switch button,.hermes-reader [data-knowledge-outline] button {
  appearance:none;color:inherit;font:inherit;background:none;border:0;cursor:pointer;border-radius:6px;min-height:24px;
}
.hermes-reader .reader-guide-switch button {padding:4px 8px;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-guide-switch button[aria-pressed=true],
.hermes-reader [data-knowledge-outline] button[aria-current] {color:var(--reader-map-topic);font-weight:600;background:color-mix(in srgb,currentColor 9%,transparent);}
.hermes-reader .reader-guide-switch button:hover,.hermes-reader [data-knowledge-outline] button:hover {background:var(--b3-list-hover);}
.hermes-reader .reader-guide-switch [data-notes-fold] {margin-left:auto;font-size:16px;line-height:1;}
.hermes-reader .reader-guide-switch + details > summary {display:none;}
.hermes-reader .reader-guide-switch + details:not([open]) {display:none;}
.hermes-reader .reader-guide-switch + details [hidden] {display:none;}
.hermes-reader [data-knowledge-outline] {--wire:color-mix(in srgb,var(--reader-map-topic) 32%,var(--b3-border-color));padding-top:3px;}
.hermes-reader [data-knowledge-outline] li[data-kind=topic] strong {font-size:13px;line-height:1.65;}
.hermes-reader .reader-knowledge-root {display:flex;align-items:center;gap:6px;min-width:0;}
.hermes-reader .reader-knowledge-root strong {display:flex;align-items:center;gap:7px;min-width:0;font-size:13px;line-height:1.5;overflow-wrap:anywhere;}
.hermes-reader .reader-knowledge-root strong span {display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;}
.hermes-reader .reader-knowledge-root button {flex:none;font-size:11px;}
.hermes-reader .reader-knowledge-root strong::before {content:'';width:8px;height:8px;flex:none;background:var(--reader-map-topic);border-radius:50%;}
.hermes-reader [data-knowledge-outline] [data-knowledge-note] {margin-left:auto;flex:none;color:var(--reader-map-topic);font-size:11px;}
.hermes-reader [data-knowledge-outline] ul {list-style:none;padding:0 0 0 19px;margin:0 0 0 3px;}
.hermes-reader [data-knowledge-outline] li {position:relative;padding:5px 0 1px;display:flex;align-items:flex-start;gap:7px;line-height:1.55;}
.hermes-reader [data-knowledge-outline] li::before {position:absolute;content:'';top:0;left:-19px;bottom:0;border-left:1px solid var(--wire);}
.hermes-reader [data-knowledge-outline] li:last-child::before {bottom:auto;height:15px;}
.hermes-reader [data-knowledge-outline] li::after {position:absolute;content:'';left:-19px;top:9px;width:13px;height:7px;border:solid var(--wire);border-width:0 0 1px 1px;border-bottom-left-radius:6px;}
.hermes-reader [data-knowledge-outline] li small {flex:none;font-size:11px;line-height:1.65;font-weight:500;color:var(--reader-map-topic);padding:1px 5px;border-radius:5px;background:color-mix(in srgb,currentColor 8%,transparent);}
.hermes-reader [data-knowledge-outline] li:is([data-kind=依据],[data-kind=论证],[data-kind=路径]) small {color:var(--reader-map-claim);}
.hermes-reader [data-knowledge-outline] li:is([data-kind=反例],[data-kind=边界],[data-kind=对照]) small {color:var(--reader-map-caveat);}
.hermes-reader [data-knowledge-outline] li button {text-align:left;line-height:1.55;padding:2px 6px;max-width:100%;overflow-wrap:anywhere;}
.hermes-reader .reader-knowledge-paging {display:flex;align-items:center;gap:7px;margin:5px 0 0 19px;color:var(--b3-theme-on-surface);font-size:11px;}
.hermes-reader .reader-knowledge-paging button:disabled {opacity:.45;cursor:default;}
.hermes-reader [data-reader-notes-guide] {max-height:36%;display:flex;flex-direction:column;}
.hermes-reader [data-reader-notes-guide] .reader-notes-guide[open] {overflow:auto;overscroll-behavior:contain;}
.hermes-reader [data-reader-notes-guide] .reader-notes-guide-body {max-height:none;overflow:visible;}
`;
