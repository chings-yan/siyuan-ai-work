import type {StoragePort} from '../work/store.ts';

const paletteKey='reader-canvas-color-v1';
export class CanvasPalette {
  private changed=false;
  private write=Promise.resolve();
  constructor(private readonly viewport:HTMLElement,private readonly storage?:StoragePort){
    this.paint(true);
    if(storage)void this.restore(storage);
  }
  private async restore(storage:StoragePort){
    try{
      const value=await storage.loadData(paletteKey);
      if(!this.changed&&valid(value))this.paint(value.dark);
    }catch{/* A color preference must never block reading. */}
  }
  mount(canvas:HTMLElement){
    const tools=canvas.querySelector('.reader-canvas-tools');if(!tools)return;
    const b=canvas.ownerDocument.createElement('button');b.type='button';b.dataset.readerCanvasTool='palette';
    b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" stroke-width="1.6"><circle cx="12" cy="12" r="8.5" fill="none"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17Z" style="fill:currentColor"/></svg>';
    b.onclick=()=>{
      const dark=this.viewport.dataset.canvasPalette!=='ink';
      this.changed=true;this.paint(dark);
      const store=this.storage;if(!store)return;
      this.write=this.write.then(async()=>{
        const old=await store.loadData(paletteKey);
        if(old!==undefined&&!valid(old))throw Error('unknown');
        await store.saveData(paletteKey,{version:1,dark});
      }).catch(()=>{b.title='配色仅在当前页签生效';});
    };
    tools.append(b);this.paint(this.viewport.dataset.canvasPalette==='ink');
  }
  private paint(dark:boolean){
    this.viewport.dataset.canvasPalette=dark?'ink':'paper';
    const b=this.viewport.querySelector<HTMLButtonElement>('[data-reader-canvas-tool=palette]');
    if(b){b.title=dark?'切换到素纸画布':'切换到主题色画布';b.setAttribute('aria-label',b.title);b.setAttribute('aria-pressed',String(dark));}
  }
}
function valid(v:unknown):v is {version:1;dark:boolean}{
  return !!v&&typeof v==='object'&&Object.keys(v).length===2&&'version'in v&&v.version===1&&'dark'in v&&typeof v.dark==='boolean';
}
