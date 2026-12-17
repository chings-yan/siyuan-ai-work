import {guideError} from './analysis-connection.ts';
import type {ReaderPdfWhole,WholePdfReady} from './pdf-whole.ts';
import type {AnalysisActivity} from './document-analysis-service.ts';
import type {ReaderPdfDocument} from './pdf-document.ts';
import {ReaderPdfOcrSettings} from './pdf-ocr-settings.ts';
interface Options {prepareGuides?:boolean;element:HTMLElement;service:ReaderPdfWhole;workId:string;sourceId:string;savedPage?:()=>number|undefined;current:()=>boolean;changed:()=>void;openModel?:(source:HTMLElement)=>void}
/** Whole-file UI never exposes the internal OCR or model batch size as the reading boundary. */
export class ReaderPdfWholePanel {
  private document?:ReaderPdfDocument;
  private value?:WholePdfReady;
  private controller?:AbortController;
  private restoring?:AbortController;
  private statusTimer?:ReturnType<typeof setInterval>;
  private ocrSettings?:ReaderPdfOcrSettings;
  private unsubscribe?:()=>void;private unsubscribeAnalysis?:()=>void;private restoredRun?:string;private submitting=false;private analyzing=false;
  private busy=false;
  private disposed=false;private attempted=false;
  constructor(private readonly options:Options){
    options.element.className='reader-pdf-whole';
    options.element.innerHTML='<strong>整份 PDF</strong><p class="reader-source-caption">连续处理全部页面，自动识别扫描页，再合并全文脉络。问答、导图、导读题卡共用结果。分析开始后，切换页面仍会继续。</p>'+
      '<div class="reader-pdf-whole-actions"><button type="button" class="reader-button" data-whole-prepare>准备整份资料</button><button type="button" class="reader-button reader-button--primary" data-whole-analyze disabled>分析全文</button><button type="button" class="reader-button" data-whole-stop hidden>暂停</button></div>'+
      '<p role="status" class="reader-source-caption" data-whole-status>识别在本机进行；分析使用当前工作区的阅读模型。</p>'+
      '<div data-whole-ocr></div>'+
      '<p class="reader-source-caption" data-whole-budget></p><button type="button" class="reader-button" data-whole-model>选择阅读模型</button>'+
      '<details class="reader-pdf-ai-preview" data-whole-preview hidden><summary>查看识别文字与覆盖情况</summary><p data-whole-coverage></p><pre data-whole-text tabindex="0"></pre></details>';
    if(options.service.jobs){const note=options.element.ownerDocument.createElement('p');note.className='reader-source-caption';note.textContent='关闭阅读页后仍会后台准备。可从思源顶部「资料处理」查看或暂停；重开思源后继续已开始的识别。';this.q('ocr').before(note);this.unsubscribe=options.service.jobs.subscribe(()=>this.backgroundChanged());}
    this.q<HTMLButtonElement>('prepare').onclick=()=>{void this.prepare();};
    if(options.prepareGuides){
      this.q('prepare').textContent='1 · 读取 PDF 正文';
      this.q('analyze').textContent='2 · AI 准备导读与题卡';
    }
    this.q<HTMLButtonElement>('analyze').onclick=()=>{void this.analyze();};
    this.q<HTMLButtonElement>('stop').onclick=()=>this.pause();
    this.q<HTMLButtonElement>('model').onclick=e=>options.openModel?.(e.currentTarget as HTMLElement);
    if(options.service.pdf.localOcr)this.ocrSettings=new ReaderPdfOcrSettings(this.q('ocr'),options.service.pdf.localOcr,()=>this.controls(this.busy));
  }
  private q<T extends HTMLElement=HTMLElement>(name:string){return this.options.element.querySelector<T>('[data-whole-'+name+']')!;}
  get ready(){return !this.disposed&&this.options.current()?this.value:undefined;}
  private live(c:AbortController){return !this.disposed&&this.controller===c&&!c.signal.aborted&&this.options.current();}
  private status(s:string,error=false){this.q('status').textContent=s;this.q('status').classList.toggle('reader-error',error);}
  private stopTimer(){if(this.statusTimer!==undefined)clearInterval(this.statusTimer);this.statusTimer=undefined;}
  private timedStatus(c:AbortController,initial:string){
    this.stopTimer();const started=Date.now();let line=initial;
    const show=()=>{if(!this.live(c))return;const seconds=Math.max(0,Math.floor((Date.now()-started)/1000));
      this.status(line+' · 已用时 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));};
    const timer=this.statusTimer=setInterval(()=>{if(this.live(c))show();else stop();},1000);
    const stop=()=>{clearInterval(timer);if(this.statusTimer===timer)this.statusTimer=undefined;};
    show();return {update:(next:string)=>{line=next;show();},stop};
  }
  private controls(busy:boolean){
    this.busy=busy;
    this.ocrSettings?.setBusy(busy||!!this.options.service.jobs?.list().some(j=>j.state==='running'||j.state==='queued'));
    this.q<HTMLButtonElement>('prepare').disabled=busy||!!this.ocrSettings?.changing;this.q<HTMLButtonElement>('analyze').disabled=busy||!!this.ocrSettings?.changing||!this.document;
    this.q<HTMLButtonElement>('model').disabled=busy;this.q('stop').hidden=!busy;this.options.element.setAttribute('aria-busy',String(busy));
  }
  private prepared(doc:ReaderPdfDocument){
    this.document=doc;
    this.unsubscribeAnalysis?.();this.unsubscribeAnalysis=this.options.service.analysis.subscribe(doc,a=>this.analysisChanged(a));
    this.q('budget').textContent='全文 '+doc.pageCount+' 页 · 正在核对分析计划…';
    void this.options.service.analysis.describe(doc,!!this.options.prepareGuides).then(plan=>{if(this.disposed||this.document!==doc)return;this.q('budget').textContent='全文 '+doc.pageCount+' 页 · '+plan.sections+' 批阅读 + '+(plan.total-plan.sections&&'plan' in plan&&plan.plan==='outline-v5'?'约 ':'')+(plan.total-plan.sections)+' 次整合 · 最多 '+plan.concurrency+' 路处理；已完成步骤复用。';}).catch(()=>{if(!this.disposed&&this.document===doc)this.q('budget').textContent='选择阅读模型后可核对分析计划，已完成步骤会复用。';});
    this.q('coverage').textContent='已检查全部 '+doc.pageCount+' 页 · '+doc.characters.toLocaleString()+' 字符 · OCR '+doc.pages.filter(p=>p.method==='ocr').length+' 页 · 无可读文字 '+doc.noTextPages.length+' 页。OCR 的人名、数字和图表请对照原页。';
    this.q('text').textContent=doc.pages.filter(p=>p.text.trim()).slice(0,3).map(p=>'[PDF 第 '+p.page+' 页]\n'+p.text.slice(0,600)).join('\n\n')+'\n…（这里只预览开头，不代表处理范围）';
    this.q('preview').hidden=false;
  }
  async activate(){
    if(this.attempted||this.disposed||!this.options.current())return;this.attempted=true;
    void this.ocrSettings?.load();
    if(this.options.service.jobs){
      try{await this.options.service.jobs.start();if(this.options.service.jobs.get(this.options.workId,this.options.sourceId)){this.backgroundChanged();return;}}
      catch(e){if(!this.disposed)this.status(guideError(e),true);return;}
    }
    await this.restore();
  }
  private async restore(){
    if(this.disposed||!this.options.current())return;
    this.controller?.abort();
    const c=this.controller=new AbortController();this.restoring=c;this.controls(true);this.status('正在核对全文准备记录…');
    try{
      const restored=await this.options.service.restore(this.options.workId,this.options.sourceId,c.signal);if(!this.live(c))return;
      if(restored){
        this.prepared(restored.document);this.value=restored.ready??undefined;
        if(!this.analyzing)this.status(this.options.prepareGuides?'PDF 正文已就绪。点击「AI 准备导读与题卡」继续，已有结果会复用。':
          this.value?'全文分析已恢复，可继续问答或生成导图。':'全部页面已准备，点击「分析全文」继续已有进度。');
      }
      else this.status(this.options.prepareGuides?'先在本机读取正文，扫描页会使用本地 OCR。第二步才会将正文发送给阅读模型。':'点击「准备整份资料」。文字页直接读取，扫描页自动调用本地 OCR。');
    }catch(e){if(this.live(c))this.status(guideError(e),true);}
    finally{
      if(this.restoring===c)this.restoring=undefined;
      if(!this.disposed&&this.controller===c&&!c.signal.aborted){
        if(!this.options.current()){
          // A Work transition can temporarily hide this exact source while its
          // read finishes. Discard that result, then validate again when current;
          // a completed queue row alone must never authorize the stale snapshot.
          this.restoredRun=undefined;this.attempted=!!this.options.service.jobs;
          this.controls(false);this.status('切回这份资料后继续读取已备内容。');
        }else{this.controls(this.document?this.options.service.analysis.activity(this.document)?.state==='running':false);this.options.changed();}
      }
    }
  }
  private backgroundChanged(){
    const jobs=this.options.service.jobs;if(!jobs||this.disposed||!this.attempted||!this.options.current()||this.submitting||this.analyzing)return;
    const job=jobs.get(this.options.workId,this.options.sourceId);if(!job)return;
    if(jobs.suspended){this.controls(true);this.status('思源正在退出，已完成页保留，重开后继续。');return;}
    if(jobs.error){this.status(jobs.error,true);this.controls(false);return;}
    const active=job.state==='running'||job.state==='queued';
    if(active){
      this.controller?.abort();this.controller=undefined;this.document=undefined;this.value=undefined;this.controls(true);this.options.changed();
      const labels={cache:'核对已完成页',text:'读取文字层',render:'准备页面图像',ocr:'本地 OCR 识别',save:'保存识别结果',ready:'本页完成'};
      const seconds=Math.floor(job.elapsedMs/1000);
      this.status((job.state==='queued'?'已加入后台队列':labels[job.stage]+' · 第 '+job.page+' 页')+' · 完成 '+job.completed+'/'+job.info.pageCount+' 页 · 复用 '+job.cached+' 页 · 已用时 '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'));
      this.q('prepare').textContent='后台准备中';return;
    }
    this.q('prepare').textContent=job.state==='completed'?'核对已备资料':'继续准备整份资料';
    if(job.state==='completed'){
      if(this.restoredRun!==job.runId){this.restoredRun=job.runId;void this.restore();}
      return;
    }
    this.controls(false);this.status(job.state==='error'?job.error:'已暂停 · 完成 '+job.completed+'/'+job.info.pageCount+' 页。点击「继续准备整份资料」复用已完成页。',job.state==='error');
  }
  private async prepare(){
    if(this.options.service.jobs){
      if(this.disposed||!this.options.current()||this.submitting)return;
      this.attempted=true;this.submitting=true;this.controller?.abort();this.stopTimer();this.document=undefined;this.value=undefined;this.restoredRun=undefined;this.controls(true);this.options.changed();this.status('正在核对原件并加入后台处理…');
      try{await this.options.service.jobs.enqueue(this.options.workId,this.options.sourceId);}
      catch(e){if(!this.disposed){this.controls(false);this.status(guideError(e),true);this.submitting=false;return;}}
      finally{this.submitting=false;}
      this.backgroundChanged();return;
    }
    if(this.disposed||!this.options.current())return;this.controller?.abort();const c=this.controller=new AbortController();this.value=undefined;this.document=undefined;this.controls(true);this.options.changed();
    const status=this.timedStatus(c,'正在核对原件和已有识别记录');
    const reused=new Set<number>(),recognized=new Set<number>();
    try{
      const run=()=>this.options.service.pdf.prepareDocument(this.options.workId,this.options.sourceId,{signal:c.signal,onProgress:p=>{
        if(p.stage==='ready'&&p.cached)reused.add(p.page);
        if(p.stage==='ocr')recognized.add(p.page);
        const stage=p.stage??'text',labels={cache:'读取已有识别',text:'读取文字层',render:'准备页面图像',ocr:'本地 OCR 识别',save:'保存识别结果',ready:p.cached?'复用完成':'本页完成'};
        if(this.live(c))status.update(labels[stage]+' · 第 '+p.page+' 页 · 完成 '+p.completed+'/'+p.total+' 页 · 复用 '+reused.size+' 页 / 本次 OCR '+recognized.size+' 页');
      }});
      if(!globalThis.navigator?.locks)throw Error('当前宿主缺少全文准备写入锁。');
      const doc=await navigator.locks.request('hermes-pdf-prepare:'+this.options.sourceId,{ifAvailable:true},lock=>{if(!lock)throw Error('其他窗口正在准备这份资料。');return run();});
      if(!this.live(c))return;this.prepared(doc);this.value=await this.options.service.ready(doc)??undefined;if(!this.live(c))return;
      this.status(this.options.prepareGuides?'正文已就绪，可以准备导读与题卡。':this.value?'全文分析已恢复。':'全部页面已准备，可开始全文分析。');
    }catch(e){if(this.live(c))this.status(guideError(e),true);}
    finally{status.stop();if(this.live(c)){this.controls(false);this.options.changed();}}
  }
  private analysisChanged(activity:AnalysisActivity){
    if(this.disposed||!this.document)return;
    this.analyzing=activity.state==='running';this.controls(this.analyzing);this.stopTimer();
    const show=()=>{if(this.disposed)return;const p=activity.progress,seconds=Math.floor((Date.now()-activity.startedAt)/1000);
      this.status(activity.state==='running'?(p?(p.phase==='section'?(p.priority??'连续阅读'):'跨段整合')+' · 完成 '+p.completed+'/'+p.total+(p.active>1?' · '+p.active+' 批并行':''):'正在核对阅读模型')+' · 后台继续 · '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):activity.state==='complete'?'全文分析完成，可使用导读、问答和导图。':activity.error??'已暂停，进度保留。',activity.state==='error');};
    show();if(this.analyzing)this.statusTimer=setInterval(show,1000);
    if(activity.state==='complete'){const doc=this.document;void this.options.service.ready(doc).then(value=>{if(!this.disposed&&this.document===doc){this.value=value??undefined;this.options.changed();}}).catch(e=>{if(!this.disposed)this.status(guideError(e),true);});}
  }
  private async analyze(){
    if(!this.document||this.disposed||!this.options.current()||this.analyzing)return;
    try{await this.options.service.analysis.start(this.document,!!this.options.prepareGuides,{page:this.options.savedPage?.()});}catch(e){if(!this.disposed)this.status(guideError(e),true);}
  }
  pause(){
    if(this.document&&this.options.service.analysis.activity(this.document)?.state==='running'){this.options.service.analysis.pause(this.document);return;}
    const jobs=this.options.service.jobs,job=jobs?.get(this.options.workId,this.options.sourceId);
    if(!this.analyzing&&jobs&&job&&(job.state==='running'||job.state==='queued')){void jobs.pause(this.options.workId,this.options.sourceId).catch(e=>{if(!this.disposed)this.status(guideError(e),true);});return;}
    if(this.restoring&&this.restoring===this.controller){this.restoring=undefined;this.restoredRun=undefined;this.attempted=false;}
    this.controller?.abort();this.controller=undefined;this.stopTimer();if(!this.disposed){this.controls(false);this.status('已暂停，已完成页和分析进度保留。再次点击对应按钮可继续；未决请求会先核对。');this.options.changed();}
  }
  dispose(){this.disposed=true;this.unsubscribe?.();this.unsubscribeAnalysis?.();this.controller?.abort();this.stopTimer();this.ocrSettings?.dispose();}
}
