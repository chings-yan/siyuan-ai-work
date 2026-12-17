import type {ReaderHeading} from './contracts.ts';
import type {ChapterGuide} from './document-analysis-service.ts';

export type ReadingStep='previous'|'next'|'previous-chapter'|'next-chapter';
const chapterName=/^(?:\d{1,4}[.、．]\s*)?(?:第\s*[零〇一二三四五六七八九十百千两0-9０-９]+\s*章|chapter\s+[\divxlcdm]+\b)/iu;

/** One index per verified source outline. In particular, neither the note order nor
 * a batch's unit number is an index into this list. */
export class ReadingRoute {
  readonly index=new Map<string,number>();
  private readonly parents=new Map<string,ReaderHeading>();
  private readonly chapters:ReaderHeading[];
  private readonly chapterIds:Set<string>;
  constructor(readonly headings:readonly ReaderHeading[]){
    headings.forEach((h,i)=>this.index.set(h.id,i));
    const roots=headings.filter(h=>!h.parentId);
    const top=roots.length===1&&headings.length>1?headings.filter(h=>h.parentId===roots[0].id):roots;
    const named=headings.filter(h=>chapterName.test(h.text.trim()));
    this.chapters=named.length?named:top;
    this.chapterIds=new Set(this.chapters.map(h=>h.id));
    for(const h of headings){
      const parent=h.parentId&&this.parents.get(h.parentId);
      if(this.chapterIds.has(h.id))this.parents.set(h.id,h);
      else if(parent)this.parents.set(h.id,parent);
    }
  }
  chapter(id:string){return this.parents.get(id);}
  get nested(){return this.chapters.length>0&&this.headings.some(h=>this.chapter(h.id)?.id!==h.id&&!!this.chapter(h.id));}
  at(id:string|null){
    const pos=id?this.index.get(id)??-1:0;
    const item=this.headings[pos],owner=item&&this.chapter(item.id);
    const pivot=owner?this.index.get(owner.id)!:pos;
    let left:ReaderHeading|undefined,right:ReaderHeading|undefined;
    for(const c of this.chapters){
      const i=this.index.get(c.id)!;
      if(i<pivot)left=c;
      if(i>pivot){right=c;break;}
    }
    return {pos,item,owner,targets:{previous:this.headings[pos-1],next:this.headings[pos+1],
      'previous-chapter':left,'next-chapter':right}};
  }
}

// A guide may contain a preamble, page groups or repeated leaf titles. Match a
// complete path first, otherwise require uniqueness on both sides.
export function guideBindings(headings:readonly ReaderHeading[],chapters:readonly ChapterGuide[]){
  const paths=new Map<string,string>(),byTitle=new Map<string,ReaderHeading|null>(),byPath=new Map<string,ReaderHeading|null>();
  for(const h of headings){
    const parent=h.parentId&&paths.get(h.parentId),path=parent?parent+' › '+h.text:h.text;
    paths.set(h.id,path);
    byPath.set(path,byPath.has(path)?null:h);
    byTitle.set(h.text,byTitle.has(h.text)?null:h);
  }
  const candidates=new Map<string,ReaderHeading>(),counts=new Map<string,number>();
  for(const c of chapters){
    const leaf=c.title.split(' › ').at(-1)!;
    const candidate=byTitle.get(leaf);
    const h=c.title===leaf?candidate:byPath.get(c.title)??(candidate&&
      (paths.get(candidate.id)?.endsWith(' › '+c.title)||c.title.endsWith(' › '+paths.get(candidate.id)))?candidate:null);
    if(!h)continue;
    candidates.set(c.id,h);
    counts.set(h.id,(counts.get(h.id)??0)+1);
  }
  const bySource=new Map<string,ChapterGuide>();
  for(const c of chapters){
    const h=candidates.get(c.id);
    if(h&&counts.get(h.id)===1)bySource.set(h.id,c);
    else candidates.delete(c.id);
  }
  return {bySource,byGuide:candidates};
}

export function readingPin(place:HTMLElement,side:'notes'|'guide',change:(pinned:boolean)=>void){
  const pin=place.ownerDocument.createElement('button');
  pin.type='button';pin.className='reader-button';pin.dataset.readingPin=side;
  pin.innerHTML='<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="m14 3 7 7-3 1-4 5v3l-9-9h3l5-4zM10 14l-7 7"/></svg>';

  const set=(pinned:boolean)=>{
    pin.setAttribute('aria-pressed',String(pinned));
    if(side==='guide'){
      pin.textContent=pinned?'独立翻阅':'原文联动';
      pin.title=pinned?'导读与原文各自翻阅，点击让导读回到原文位置':'原文与导读一起翻，点击独立浏览导读';
    }else pin.title=pinned?'已固定笔记，点击恢复跟随原文':'固定笔记，翻节时保留当前位置';
    pin.setAttribute('aria-label',pin.title);
  };
  set(false);
  pin.onclick=()=>{const value=pin.getAttribute('aria-pressed')!=='true';set(value);change(value);};
  place.before(pin);
  return pin;
}
