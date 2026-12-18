import type {ChapterGuide,GuideSnapshot} from './document-analysis-service.ts';

export function lensLabel(lens?:'explain'|'challenge'){
  return lens==='explain'?'作者的思路':lens==='challenge'?'换个角度看':'核心问题';
}

/** The route is a local index into already checked questions. Navigation
 * stays with the host so independent reading and the PDF page lock still work. */
export class ReadingThread {
  readonly element:HTMLDetailsElement;
  private signature='';
  constructor(before:HTMLElement,private readonly select:(chapter:ChapterGuide)=>void){
    this.element=before.ownerDocument.createElement('details');
    this.element.className='reader-guide-thread';
    this.element.hidden=true;
    before.before(this.element);
  }
  update(snapshot?:GuideSnapshot,active?:string){
    const {element}=this,thread=snapshot?.thread;
    if(!thread||!snapshot){
      element.replaceChildren();element.hidden=true;element.open=false;this.signature='';return;
    }
    const stops=thread.stops.flatMap(stop=>{
      const row=snapshot.chapters.find(c=>c.unit===stop.unit);
      return row?[{row,question:stop.question}]:[];
    });
    element.hidden=!stops.length;
    const key=JSON.stringify([thread,stops.map(s=>s.row.id)]);
    if(key!==this.signature){
      this.signature=key;
      const d=element.ownerDocument,summary=d.createElement('summary');
      summary.textContent=thread.summary?'全文主线':'串读关键章节';
      element.replaceChildren(summary);
      if(thread.summary){
        const intro=d.createElement('p');intro.textContent=thread.summary;element.append(intro);
      }
      for(const {row,question} of stops){
        const b=d.createElement('button'),label=d.createElement('small'),text=d.createElement('span');
        b.type='button';b.dataset.threadChapter=row.id;
        label.textContent=row.title;label.title=row.title;text.textContent=question;
        b.append(label,text);element.append(b);
        b.onclick=()=>{element.open=false;this.select(row);};
      }
    }
    for(const b of element.querySelectorAll('button')){
      if(b.dataset.threadChapter===active)b.setAttribute('aria-current','location');
      else b.removeAttribute('aria-current');
    }
  }
}

export const THREAD_CSS=`
.hermes-reader details.reader-guide-thread {margin:3px 0 7px;color:inherit;font-size:13px;line-height:1.65;min-width:0;}
.hermes-reader details.reader-guide-thread>summary {cursor:pointer;font-size:12px;font-weight:600;color:var(--reading-tint);padding:3px 0;}
.hermes-reader details.reader-guide-thread>p {white-space:pre-line;margin:5px 0 10px;font-size:13px;color:inherit;line-height:1.75;overflow-wrap:anywhere;}
.hermes-reader details.reader-guide-thread>button {display:grid;gap:2px;text-align:left;font:inherit;background:none;color:inherit;width:100%;border:0;border-inline-start:2px solid var(--reading-edge);border-radius:0 8px 8px 0;padding:6px 10px;cursor:pointer;overflow-wrap:anywhere;}
.hermes-reader details.reader-guide-thread small {overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:11px;color:var(--b3-theme-on-surface);}
.hermes-reader details.reader-guide-thread>button:is(:hover,:focus-visible,[aria-current]) {background:var(--reading-wash);border-color:var(--reading-tint);}
.hermes-reader [data-notes-guide-question] .reader-guide-lens {display:block;font-size:11px;color:var(--reading-tint);font-weight:600;margin-bottom:2px;}
`;
