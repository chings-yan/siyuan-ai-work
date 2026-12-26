import {markPluginRoot} from '../plugin-identity.ts';
import type {ReaderPdfJobs,PdfJob} from './pdf-jobs.ts';

/** A view of local preparation, not a new task system or an AI generation queue. */
export class ReaderPdfJobsPanel {
  private readonly dialog:HTMLDialogElement;private readonly status:HTMLElement;private readonly list:HTMLElement;
  private readonly detach:()=>void;private disposed=false;private signature='';
  constructor(private readonly jobs:ReaderPdfJobs,doc:Document,pluginName:string,private readonly open:(workId:string,sourceId:string)=>Promise<unknown>,private readonly onClose?:()=>void){
    this.dialog=doc.createElement('dialog');markPluginRoot(this.dialog,pluginName);this.dialog.className='hermes-reader reader-pdf-jobs';
    this.dialog.setAttribute('aria-labelledby','reader-pdf-jobs-title');
    this.dialog.innerHTML='<header><h2 id="reader-pdf-jobs-title">资料处理</h2><button type="button" class="reader-button" data-jobs-close>关闭</button></header>'+
      '<p class="reader-source-caption">已开始的整份 PDF 在本机后台准备，可继续阅读和记笔记。关闭思源后停止，重开后继续；AI 分析仍由你主动开始。</p>'+
      '<p role="status" data-jobs-status></p><div data-jobs-list></div>';
    this.list=this.dialog.querySelector('[data-jobs-list]')!;this.status=this.dialog.querySelector('[data-jobs-status]')!;
    this.dialog.querySelector<HTMLButtonElement>('[data-jobs-close]')!.onclick=()=>this.dispose();
    this.dialog.addEventListener('close',()=>this.dispose());doc.body.append(this.dialog);this.dialog.showModal?.();
    this.detach=jobs.subscribe(rows=>this.render(rows));void jobs.start().catch(e=>{if(!this.disposed)this.status.textContent=e instanceof Error?e.message:String(e);});
  }
  get closed(){return this.disposed;}
  focus(){this.dialog.querySelector<HTMLButtonElement>('[data-jobs-close]')?.focus();}
  private render(jobs:readonly PdfJob[]){
    if(this.disposed)return;
    this.status.textContent=this.jobs.suspended?'思源正在退出，已完成页保留，重开后继续。':this.jobs.error??(jobs.length?'整份资料按队列逐份处理；已完成页不会重新识别。':'还没有后台处理。打开 PDF 后选择「准备整份资料」。');
    const signature=JSON.stringify(jobs.map(j=>[j.runId,j.state]));
    if(signature!==this.signature){
      this.signature=signature;this.list.replaceChildren();
      for(const job of jobs){
        const doc=this.dialog.ownerDocument,row=doc.createElement('section');row.dataset.pdfJob=job.runId;
        const title=doc.createElement('strong');title.textContent=job.info.fileName;const progress=doc.createElement('p');progress.dataset.jobProgress='';progress.className='reader-source-caption';
        const actions=doc.createElement('div');actions.className='reader-pdf-whole-actions';
        const button=(label:string,fn:()=>Promise<unknown>)=>{const b=doc.createElement('button');b.type='button';b.className='reader-button';b.textContent=label;b.onclick=()=>{b.disabled=true;void fn().catch(e=>{if(!this.disposed)this.status.textContent=e instanceof Error?e.message:String(e);}).finally(()=>{b.disabled=false;});};actions.append(b);};
        button('打开阅读',async()=>{await this.open(job.info.workId,job.info.sourceDocumentId);this.dispose();});
        if(job.state==='queued'||job.state==='running')button('暂停准备',()=>this.jobs.pause(job.info.workId,job.info.sourceDocumentId));
        else if(job.state!=='completed')button('继续准备',()=>this.jobs.enqueue(job.info.workId,job.info.sourceDocumentId));
        row.append(title,progress,actions);this.list.append(row);
      }
    }
    const states={queued:'等待准备',running:'正在准备',paused:'已暂停',error:'需要处理',completed:'全部页面已准备'};
    for(const job of jobs){const p=this.list.querySelector<HTMLElement>('[data-pdf-job="'+job.runId+'"] [data-job-progress]');if(p){const seconds=Math.floor(job.elapsedMs/1000);p.textContent=states[job.state]+' · '+job.completed+'/'+job.info.pageCount+' 页 · 已用时 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(job.error?' · '+job.error:'');p.classList.toggle('reader-error',job.state==='error');}}
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.detach?.();this.dialog.close?.();this.dialog.remove();this.onClose?.();}
}
export const PDF_JOBS_CSS=`.reader-pdf-jobs{box-sizing:border-box;height:fit-content;width:min(640px,90vw);max-height:80vh;overflow:auto;color:var(--b3-theme-on-background);background:var(--b3-theme-background);border:1px solid var(--b3-border-color);border-radius:14px;padding:24px;box-shadow:0 16px 48px color-mix(in srgb,var(--b3-theme-on-background) 20%,transparent)}.reader-pdf-jobs::backdrop{background:color-mix(in srgb,var(--b3-theme-on-background) 27%,transparent)}.reader-pdf-jobs header{display:flex;align-items:center;justify-content:space-between;gap:16px}.reader-pdf-jobs h2{margin:0}.reader-pdf-jobs section{padding:16px 0;border-top:1px solid var(--b3-border-color)}.reader-pdf-jobs strong{display:block;overflow-wrap:anywhere}.reader-pdf-jobs p{overflow-wrap:anywhere}`;
