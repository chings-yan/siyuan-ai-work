/** Reader-only projection. 0 always means "all", including branches added later.
 * The panel owns this short-lived preference, never the document or map payload. */
export interface LevelPreference { limit:number }
export interface LevelActions {
  show:(limit:number)=>void;
  select?:(level:number)=>void;
  beforeOpen?:()=>void;
  minimum?:number;
}

export class MapLevels {
  private readonly button:HTMLButtonElement;
  private readonly label:HTMLElement;
  private readonly menu:HTMLElement;
  private readonly counts:number[]=[];
  private readonly steps=new Map<number,HTMLButtonElement>();
  private disposed=false;
  private current=0;
  get limit(){return this.current;}
  get maximum(){return this.counts.length;}
  constructor(private readonly host:HTMLElement,container:HTMLElement,depths:Iterable<number>,private readonly actions:LevelActions){
    for(const depth of depths)this.counts[depth]=(this.counts[depth]??0)+1;
    const doc=container.ownerDocument;
    const button=this.button=doc.createElement('button');
    button.type='button';button.dataset.readerMapLevels='';
    button.setAttribute('aria-expanded','false');
    button.innerHTML='<i aria-hidden="true"></i><span></span>';
    this.label=button.querySelector('span')!;
    const menu=this.menu=doc.createElement('div');
    menu.className='reader-level-menu';menu.hidden=true;
    menu.setAttribute('role','group');menu.setAttribute('aria-label','快速选择层级');
    if(this.maximum<2)return;
    container.append(button,menu);this.update(0);
    button.onclick=()=>menu.hidden?this.open():this.close(true);
    menu.onkeydown=e=>{
      if(e.isComposing||this.shortcut(e))return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close(true);return;}
      if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
      e.preventDefault();e.stopPropagation();
      const buttons=[...menu.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const i=buttons.indexOf(doc.activeElement as HTMLButtonElement);
      buttons[(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();
    };
  }
  private build(){
    const doc=this.menu.ownerDocument;
    const header=doc.createElement('div');header.className='reader-level-header';
    header.textContent='展开到';this.menu.append(header);
    const show=(level:number,text:string)=>{
      const b=doc.createElement('button');b.type='button';b.dataset.readerShowLevel=String(level);b.textContent=text;
      b.disabled=level>0&&level<(this.actions.minimum??1);
      b.title=b.disabled?'先收起或保存正在编辑的笔记':level?'显示第 1 至 '+level+' 层':'显示全部层级';
      b.onclick=()=>{this.close();this.host.focus({preventScroll:true});this.choose(level);};
      this.steps.set(level,b);return b;
    };
    header.append(show(0,'全部展开'));
    for(let i=0;i<this.counts.length;i++){
      const level=i+1,row=doc.createElement('div'),step=show(level,'第 '+level+' 层');
      const count=doc.createElement('small');count.textContent=i===0?'中心主题':this.counts[i]+' 项';
      step.append(count);
      if(level<=9){const key=doc.createElement('kbd');key.textContent=String(level);step.append(key);}
      row.append(step);
      if(this.actions.select){
        const select=doc.createElement('button');select.type='button';select.dataset.readerSelectLevel=String(level);
        select.textContent='选中';select.title='选中第 '+level+' 层的卡片';select.setAttribute('aria-label',select.title);
        select.onclick=()=>{this.close();this.host.focus({preventScroll:true});this.actions.select?.(level);};
        row.append(select);
      }
      this.menu.append(row);
    }
    const hint=doc.createElement('p');
    hint.textContent=(this.actions.minimum??1)>1?'编辑中的笔记保持展开':'数字键切换层级 · 0 全部展开';
    this.menu.append(hint);
  }
  private outside=(e:Event)=>{
    const t=e.target as Node;
    if(!this.menu.contains(t)&&!this.button.contains(t))this.close();
  };
  private open(){
    if(this.disposed)return;
    this.actions.beforeOpen?.();
    if(!this.steps.size)this.build();
    this.update(this.current);
    this.menu.hidden=false;this.button.setAttribute('aria-expanded','true');
    this.button.ownerDocument.addEventListener('pointerdown',this.outside,true);
    this.button.ownerDocument.addEventListener('focusin',this.outside,true);
    this.steps.get(this.current)?.focus({preventScroll:true});
  }
  close(focus=false){
    if(this.menu.hidden)return;
    this.menu.hidden=true;this.button.setAttribute('aria-expanded','false');
    this.button.ownerDocument.removeEventListener('pointerdown',this.outside,true);
    this.button.ownerDocument.removeEventListener('focusin',this.outside,true);
    if(focus)this.button.focus({preventScroll:true});
  }
  private update(limit:number){
    this.current=limit;
    this.label.textContent=limit?limit+' 层':'层级';
    const name='快速选择层级 · '+(limit?'显示到第 '+limit+' 层':'全部展开');
    this.button.title=name;this.button.setAttribute('aria-label',name);
    this.button.dataset.limit=String(limit);
    for(const [value,button] of this.steps)button.setAttribute('aria-pressed',String(value===limit));
  }
  choose(level:number){
    if(this.disposed||level<0||level>this.maximum||!Number.isInteger(level))return;
    if(level>0&&level<(this.actions.minimum??1))return;
    const limit=level===this.maximum?0:level;
    if(this.current===limit)return;
    this.update(limit);this.actions.show(limit);
  }
  shortcut(event:KeyboardEvent){
    const inMenu=!this.menu.hidden&&this.menu.contains(event.target as Node);
    if(event.isComposing||event.ctrlKey||event.metaKey||event.altKey||event.shiftKey||!/^[0-9]$/.test(event.key)||
      (!inMenu&&(event.target as Element).closest('button,input,textarea,select,[contenteditable=true],.reader-annotation-editor')))return false;
    const level=Number(event.key);
    if(this.maximum<2||level>this.maximum)return false;
    event.preventDefault();event.stopPropagation();this.close();
    if(inMenu)this.host.focus({preventScroll:true});
    this.choose(level);return true;
  }
  dispose(){this.disposed=true;this.close();this.button.onclick=null;this.button.remove();this.menu.remove();}
}
