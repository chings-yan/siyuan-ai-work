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
  constructor(root:HTMLElement,choose:(side:Side,id:string)=>void){
    const select=this.select=root.querySelector<HTMLSelectElement>('[data-reader-source-outline]')!;
    this.list=root.querySelector<HTMLElement>('[data-reader-notes-heading-list]')!;
    const expand=()=>{if(this.compact)this.options(false);};
    select.onpointerdown=select.onfocus=select.onkeydown=expand;
    select.onblur=()=>this.options(true);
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
    this.source=headings;this.active=id;this.status=status;
    this.select.disabled=status!=='ready';
    this.options(this.select.ownerDocument.activeElement!==this.select);
  }
  notesMenu(headings:readonly ReaderNotesHeading[],status:Status,id:string|null,collapsed:boolean){
    const list=this.list;
    if(collapsed||status!=='ready'){
      if(this.notes){list.replaceChildren();this.notes=undefined;}
      return;
    }
    if(this.notes===headings&&this.selectedNote===id)return;
    const doc=list.ownerDocument,fragment=doc.createDocumentFragment();
    for(const heading of headings){
      const button=doc.createElement('button');button.type='button';button.className='reader-button';
      button.dataset.readerNotesHeading=heading.id;button.dataset.depth=String(heading.level??2);button.textContent=heading.text;
      button.setAttribute('aria-current',String(heading.id===id));fragment.append(button);
    }
    if(!headings.length)fragment.append('暂无笔记章节，可在笔记中添加标题后刷新。');
    list.replaceChildren(fragment);this.notes=headings;this.selectedNote=id;
  }
}
