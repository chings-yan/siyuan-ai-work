import {titleChanges} from './note-structure.ts';
import {ReadingRoute,type ReadingStep} from './reading-route.ts';
import type {ReaderHeading,ReaderNotesHeading} from './contracts.ts';

type Status='ready'|'loading'|'error';
type Side='source'|'notes';

/** Keep the native select, including its type-ahead and keyboard behaviour.
 * Large books retain only the active option between visits to the menu. */
export class ReaderChapterMenus {
  private readonly select:HTMLSelectElement;
  private readonly list:HTMLElement;
  private source?:readonly ReaderHeading[];
  private rendered?:readonly ReaderHeading[];
  private notes?:readonly ReaderNotesHeading[];
  private active:string|null=null;
  private compact=false;
  private status?:Status;
  private selectedNote?:string|null;
  private showEmpty?:boolean;
  private readonly shortcut:HTMLButtonElement|null;
  compactNotes(){
    this.showEmpty=false;
    this.notes=undefined;
    this.list.parentElement!.scrollTop=0;
  }
  resetNotes(){
    this.showEmpty=undefined;
    this.notes=undefined;
    this.list.replaceChildren();
    this.shortcut?.setAttribute('aria-expanded','false');
  }
  private noteSource?:readonly ReaderHeading[];
  private route?:ReadingRoute;
  private readonly steps=new Map<ReadingStep,HTMLButtonElement>();
  private readonly progress:HTMLElement;
  constructor(root:HTMLElement,choose:(side:Side,id:string)=>void){
    this.shortcut=root.querySelector('[data-reader-note-compact]');
    const select=this.select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
    this.list=root.querySelector<HTMLElement>('[data-reader-notes-heading-list]')!;
    const nav=root.ownerDocument.createElement('div');nav.className='reader-route';
    nav.setAttribute('role','group');nav.setAttribute('aria-label','按原文顺序阅读');
    select.before(nav);
    const button=(key:ReadingStep,name:string,symbol:string)=>{
      const b=root.ownerDocument.createElement('button');b.type='button';b.className='reader-button';
      b.dataset.readingStep=key;b.setAttribute('aria-label',name);b.textContent=symbol;
      b.onclick=()=>{const h=this.route?.at(this.active).targets[key];if(h&&!b.disabled)choose('source',h.id);};
      this.steps.set(key,b);nav.append(b);
    };
    button('previous-chapter','上一章','«');button('previous','上一节','‹');
    nav.append(select);
    button('next','下一节','›');button('next-chapter','下一章','»');
    this.progress=root.ownerDocument.createElement('small');this.progress.dataset.readingPosition='';
    this.progress.setAttribute('role','status');nav.append(this.progress);
    const expand=()=>{if(this.compact)this.options(false);};
    select.onpointerdown=select.onfocus=select.onkeydown=expand;
    // The native picker can move focus between the select and its options.
    // Compact on departure from the whole control, including a direct option exit.
    select.addEventListener('focusout',event=>{
      if(!select.contains(event.relatedTarget as Node|null))this.options(true);
    });
    select.onchange=()=>{if(select.value)choose('source',select.value);};
    this.list.onclick=e=>{
      const button=(e.target as HTMLElement).closest<HTMLButtonElement>('button[data-reader-notes-heading]');
      if(button&&!button.disabled&&this.list.contains(button))choose('notes',button.dataset.readerNotesHeading!);
    };
  }
  private options(idle:boolean){
    const select=this.select,items=this.source;
    if(!items)return;
    const compact=idle&&items.length>64;
    if(this.rendered!==items||this.compact!==compact||(compact&&select.value!==(this.active??''))){
      const doc=select.ownerDocument,fragment=doc.createDocumentFragment();
      const empty=doc.createElement('option');empty.value='';fragment.append(empty);
      const chosen=compact?items.find(h=>h.id===this.active):undefined;
      for(const heading of compact?(chosen?[chosen]:[]):items){
        const option=doc.createElement('option');option.value=heading.id;
        option.textContent='　'.repeat(Math.min(heading.level-1,5))+heading.text;
        fragment.append(option);
      }
      select.replaceChildren(fragment);this.rendered=items;this.compact=compact;
    }
    const label=select.options[0];
    const text=this.status==='loading'?'正在读取章节…':this.status==='error'?'目录暂不可用':items.length?'跳转本篇章节…':'全文 · 暂无标题章节';
    if(label.textContent!==text)label.textContent=text;
    if(select.value!==(this.active??''))select.value=this.active??'';
  }
  sourceMenu(headings:readonly ReaderHeading[],status:Status,id:string|null){
    if(this.source!==headings)this.route=new ReadingRoute(headings);
    this.source=headings;this.active=id;this.status=status;
    const {pos,item,targets}=this.route!.at(id);
    const nested=this.route!.nested;
    for(const [key,button] of this.steps){
      const target=targets[key],group=key.endsWith('chapter');
      button.hidden=headings.length<2||group&&!nested;
      const label=group?(key==='previous-chapter'?'上一章':'下一章'):
        nested||!headings.some(h=>this.route!.chapter(h.id))?(key==='previous'?'上一节':'下一节'):(key==='previous'?'上一章':'下一章');
      button.setAttribute('aria-label',label);
      button.title=label+(target?' · '+target.text:'');
      button.disabled=status!=='ready'||!target;
    }
    this.progress.hidden=!item||headings.length<2;
    this.progress.textContent=item?(pos+1)+'/'+headings.length:'';
    this.progress.title='原文目录位置 · '+(item?.text??'');
    this.select.title=item?.text??'选择原文章节';
    this.select.disabled=status!=='ready';
    this.options(!this.select.contains(this.select.ownerDocument.activeElement));
  }
  notesMenu(headings:readonly ReaderNotesHeading[],status:Status,id:string|null,collapsed:boolean){
    const list=this.list;
    if(collapsed||status!=='ready'){
      if(collapsed)this.shortcut?.setAttribute('aria-expanded','false');
      if(this.notes||list.childElementCount){list.replaceChildren();this.notes=undefined;}
      return;
    }
    if(this.notes===headings&&this.selectedNote===id&&this.noteSource===this.source)return;
    this.noteSource=this.source;
    const doc=list.ownerDocument,fragment=doc.createDocumentFragment();
    // Compact only the picker. The editor, template destinations and
    // navigation bindings still refer to the full native document.
    const original=new Map(this.source?.map(h=>[h.id,h.text]));
    const legacy=new Set(titleChanges(this.source??[],headings).map(row=>row.id));
    const compact=headings.filter(h=>!h.emptySection||
      h.sourceHeadingId&&original.get(h.sourceHeadingId)!==h.text&&!legacy.has(h.id));
    const all=this.showEmpty??!compact.length;
    this.shortcut?.setAttribute('aria-expanded',String(!all));
    list.dataset.compact=String(!all);
    {
      const modes=doc.createElement('div');modes.className='reader-note-filter';
      for(const full of [false,true]){
        const choice=doc.createElement('button');
        choice.type='button';choice.className='reader-button';
        choice.dataset.noteScope=full?'all':'compact';
        choice.textContent=(full?'全部 · '+headings.length:'精简 · '+compact.length);
        choice.title=full?'显示所有笔记标题':'收起没有正文的原始目录标题，只影响这个列表';
        choice.setAttribute('aria-pressed',String(full===all));
        choice.onclick=()=>{
          if(this.notes!==headings)return;
          this.showEmpty=full;this.notes=undefined;
          this.notesMenu(headings,status,id,false);
          this.list.querySelector<HTMLElement>('[data-note-scope="'+choice.dataset.noteScope+'"]')?.focus();
        };
        modes.append(choice);
      }
      fragment.append(modes);
      if(!all&&headings.length){
        const hint=doc.createElement('p');
        hint.textContent=compact.length?'已收起空目录标题。点一节回到笔记。':'还没有写过的章节。点「全部」查看原目录，或用「新笔记」换一种记法。';
        fragment.append(hint);
      }
    }
    for(const heading of all?headings:compact){
      const button=doc.createElement('button');button.type='button';button.className='reader-button';
      button.dataset.readerNotesHeading=heading.id;button.dataset.depth=String(heading.level??2);button.textContent=heading.text;
      if(!all&&heading.excerpt){
        const excerpt=doc.createElement('small');excerpt.textContent=heading.excerpt;button.append(excerpt);
      }
      button.setAttribute('aria-current',String(heading.id===id));fragment.append(button);
    }
    if(!headings.length)fragment.append('这份笔记没有章节标题。可以直接写正文，添加标题后会显示在这里。');
    list.replaceChildren(fragment);this.notes=headings;this.selectedNote=id;
  }
}
