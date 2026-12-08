import type {ReaderPdfJobs} from './pdf-jobs.ts';

/** SiYuan 3.8.10 shows exitProgress before asking its kernel to close.
 * The SDK has no before-exit hook. Observe that host-owned progress surface;
 * never change it, intercept host requests, or reinterpret a failed identity check.
 * Removing it after a cancelled exit resumes only previously authorized OCR.
 */
export class ReaderPdfHostLifecycle {
  private readonly observer?:MutationObserver;
  private readonly view:Window|null;
  private leaving=false;
  private readonly stop=()=>{this.leaving=true;this.jobs.setHostExiting(true);};
  private readonly check=()=>this.jobs.setHostExiting(this.leaving||!!this.document.getElementById('exitProgress'));
  private readonly shown=()=>{this.leaving=false;this.check();};
  constructor(private readonly jobs:ReaderPdfJobs,private readonly document:Document){
    this.view=document.defaultView;
    const Observer=document.defaultView?.MutationObserver;
    if(Observer){this.observer=new Observer(this.check);this.observer.observe(document,{childList:true,subtree:true});}
    this.view?.addEventListener('beforeunload',this.stop);this.view?.addEventListener('pagehide',this.stop);this.view?.addEventListener('pageshow',this.shown);
    this.check();
  }
  dispose(){this.observer?.disconnect();this.view?.removeEventListener('beforeunload',this.stop);this.view?.removeEventListener('pagehide',this.stop);this.view?.removeEventListener('pageshow',this.shown);}
}
