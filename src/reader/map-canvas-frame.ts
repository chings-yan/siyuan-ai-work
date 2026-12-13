/** Keep only the last pending draw. The caller integrates wheel deltas into
 * its camera immediately, and pointer gestures use absolute starting points. */
export class CanvasFrame {
  private handle?:number;
  private work?:()=>void;
  constructor(private readonly win:Window|null){}
  schedule(work:()=>void){
    if(!this.win?.requestAnimationFrame){work();return;}
    this.work=work;
    if(this.handle===undefined)this.handle=this.win.requestAnimationFrame(this.run);
  }
  private run=()=>{
    const work=this.work;
    this.work=undefined;this.handle=undefined;work?.();
  };
  cancel(){
    if(this.handle!==undefined)this.win?.cancelAnimationFrame(this.handle);
    this.handle=undefined;this.work=undefined;
  }
  flush(){const work=this.work;this.cancel();work?.();}
}
