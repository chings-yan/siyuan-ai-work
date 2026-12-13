import type {ReaderTreeNode} from './contracts.ts';

/** The browser cannot find cards outside the DOM. Search the current tree only
 * while the popover is open. Keep the result independent from edit selection. */
export class CanvasFind {
  private panel?:HTMLElement;
  current?:string;
  constructor(private readonly trigger:HTMLButtonElement,
    private readonly cards:()=>Iterable<{node:ReaderTreeNode}>,
    private readonly reveal:(id?:string)=>void){
    trigger.setAttribute('aria-expanded','false');
  }
  toggle(){
    if(this.panel)this.close();
    else this.open();
  }
  open(){
    if(this.panel){this.panel.querySelector('input')!.select();return;}
    const doc=this.trigger.ownerDocument,host=this.trigger.closest<HTMLElement>('[data-reader-canvas-tools]');
    if(!host)return;
    const panel=this.panel=doc.createElement('div');
    panel.className='reader-canvas-find';panel.setAttribute('role','search');panel.setAttribute('aria-label','导图内查找');
    const input=doc.createElement('input');input.type='search';input.dataset.readerCanvasFind='';
    input.placeholder='查找观点或笔记';input.setAttribute('aria-label',input.placeholder);input.autocomplete='off';
    const status=doc.createElement('output');status.setAttribute('aria-live','polite');
    panel.append(input,status);
    const button=(label:string,icon:string,run:()=>void)=>{
      const b=doc.createElement('button');b.type='button';b.title=label;b.setAttribute('aria-label',label);
      b.textContent=icon;b.onclick=run;panel.append(b);return b;
    };
    const ids:string[]=[];let index=0;
    const show=(delta:number)=>{
      if(!this.panel)return;
      next.disabled=previous.disabled=ids.length<2;
      index=ids.length?(index+delta+ids.length)%ids.length:0;
      status.textContent=ids.length?(index+1)+' / '+ids.length:input.value.trim()?'无匹配':'';
      if(this.current!==ids[index]||delta)this.reveal(this.current=ids[index]);
    };
    const previous=button('上一个（Shift + Enter）','↑',()=>show(-1));
    const next=button('下一个（Enter）','↓',()=>show(1));
    button('关闭查找（Esc）','×',()=>this.close());
    input.oninput=()=>{
      ids.length=0;index=0;
      const query=input.value.trim().toLowerCase();
      if(query)for(const {node} of this.cards())if(node.text.toLowerCase().includes(query))ids.push(node.id);
      show(0);
    };
    panel.onkeydown=e=>{
      e.stopPropagation();
      if(e.isComposing)return;
      if(e.key==='Escape'){e.preventDefault();this.close();}
      else if(e.key==='Enter'&&e.target===input){e.preventDefault();show(e.shiftKey?-1:1);}
    };
    this.trigger.setAttribute('aria-expanded','true');host.append(panel);show(0);input.focus({preventScroll:true});
  }
  close(restoreFocus=true){
    if(!this.panel)return;
    this.panel.remove();this.panel=undefined;this.current=undefined;
    this.trigger.setAttribute('aria-expanded','false');
    if(restoreFocus){
      this.reveal();
      this.trigger.closest<HTMLElement>('.reader-free-canvas')?.focus({preventScroll:true});
    }
  }
}
