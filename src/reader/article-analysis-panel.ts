import {guideError} from './analysis-connection.ts';
import type {ReaderArticleWhole} from './article-whole.ts';
import type {ReaderArticleDocument,AnalysisActivity} from './document-analysis-service.ts';
interface Options {host:HTMLElement;service:ReaderArticleWhole;workId:string;sourceId:string;chapterTitle?:()=>string|undefined;current:()=>boolean;before:()=>Promise<void>;openModel?:(button:HTMLElement)=>void;close:()=>void;changed?:()=>void}
export class ReaderArticleAnalysisPanel {
 private overlay:HTMLElement;private controller=new AbortController();private doc?:ReaderArticleDocument;private disposed=false;private busy=false;private planRevision=0;private timer?:ReturnType<typeof setInterval>;private unsubscribe?:()=>void;
 constructor(private readonly options:Options){
  const d=options.host.ownerDocument;this.overlay=d.createElement('div');this.overlay.className='reader-book-panel';this.overlay.dataset.readerBookAnalysis='';
  this.overlay.innerHTML='<section aria-label="全文分析进度"><header><h3>理解整份资料</h3><button type="button" class="reader-button" data-book-close>收起</button></header><p>按原文章节连续分析，整合观点、依据与反例。问答、AI 导图和复习题卡共用结果；不会读取阅读笔记。</p><p data-book-budget></p><p role="status" data-book-status>正在核对当前原文与已保存进度…</p><div class="reader-book-actions"><button type="button" class="reader-button reader-button--primary" data-book-start disabled>开始 / 继续分析</button><button type="button" class="reader-button" data-book-stop hidden>暂停</button><button type="button" class="reader-button" data-book-model>阅读模型</button></div><p class="reader-source-caption">按当前阅读模型处理并计费。切换、收起或关闭阅读页仍会继续；点击暂停才停止后续分析。退出思源后保留进度，重开后主动继续。</p><details data-book-result hidden><summary>查看分析概要</summary><p data-book-summary></p></details></section>';
  options.host.append(this.overlay);this.q<HTMLButtonElement>('close').onclick=()=>options.close();this.q<HTMLButtonElement>('start').onclick=()=>void this.start();this.q<HTMLButtonElement>('stop').onclick=()=>this.pause();this.q<HTMLButtonElement>('model').onclick=e=>options.openModel?.(e.currentTarget as HTMLElement);
  this.overlay.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();options.close();}});void this.restore();
 }
 private q<T extends HTMLElement=HTMLElement>(name:string){return this.overlay.querySelector<T>('[data-book-'+name+']')!;}
 private live(){return !this.disposed&&this.options.current();}
 private controls(busy:boolean){this.busy=busy;this.q<HTMLButtonElement>('start').disabled=busy||!this.doc;this.q('stop').hidden=!busy;this.q<HTMLButtonElement>('model').disabled=busy;this.overlay.setAttribute('aria-busy',String(busy));}
 private notice(message:string){if(this.live())this.q('status').textContent=message;}
 private async restore(){try{await this.options.before();if(!this.live())return;const value=await this.options.service.restore(this.options.workId,this.options.sourceId,this.controller.signal);if(!this.live())return;
   this.doc=value.document;void this.refreshPlan();
   this.controls(false);if(value.job?.result){this.q('result').hidden=false;this.q('summary').textContent=value.job.result.summary;this.notice('全文分析已完成，可用于问答、导图和复习题卡。');}else this.notice('会覆盖全部原文，已完成步骤自动复用。');
   this.unsubscribe=this.options.service.analysis.subscribe(this.doc,a=>this.jobChanged(a));
  }catch(e){this.notice(guideError(e));}finally{if(this.live())this.controls(this.doc?this.options.service.analysis.activity(this.doc)?.state==='running':false);}}
 generationPreferenceChanged(){if(!this.busy)void this.refreshPlan();}
 private async refreshPlan(){
  if(!this.doc||!this.live())return;const revision=++this.planRevision,doc=this.doc;
  const prefix='全文 '+doc.text.length.toLocaleString()+' 字符';this.q('budget').textContent=prefix+' · 正在核对分析计划…';
  try{const plan=await this.options.service.analysis.describe(doc);if(!this.live()||revision!==this.planRevision)return;
   this.q('budget').textContent=prefix+' · '+plan.sections+' 批阅读 + '+(plan.total-plan.sections&&'plan' in plan&&plan.plan==='outline-v5'?'约 ':'')+(plan.total-plan.sections)+' 次整合 · 最多 '+plan.concurrency+' 路处理。'+(plan.legacy?'沿用已有分析分段，不重发旧请求。':'优先在章节边界分批，覆盖全部原文。');
  }catch{if(this.live()&&revision===this.planRevision)this.q('budget').textContent=prefix+' · 分析计划暂时无法核对，已保存结果仍可使用。';}
 }
 private jobChanged(activity:AnalysisActivity){
  if(!this.live())return;this.controls(activity.state==='running');clearInterval(this.timer);this.timer=undefined;
  const show=()=>{const p=activity.progress;const line=activity.state==='running'?(p?(p.phase==='section'?(p.priority??'逐段分析'):'跨章节整合')+' · 完成 '+p.completed+'/'+p.total+(p.active?' · '+p.active+' 批处理中':''):'正在核对模型及已完成步骤'):activity.state==='complete'?'全文分析完成，可继续问答、导图和复习。':activity.error??'已暂停，进度保留';
   this.notice(line+(activity.state==='running'?' · 后台继续 · 已用时 '+Math.floor((Date.now()-activity.startedAt)/60000)+':'+String(Math.floor((Date.now()-activity.startedAt)/1000)%60).padStart(2,'0'):''));};
  show();if(activity.state==='running')this.timer=setInterval(show,1000);
  if(activity.state==='complete'){this.options.changed?.();void this.options.service.restore(this.options.workId,this.options.sourceId).then(value=>{if(this.live()&&value.job?.result){this.q('result').hidden=false;this.q('summary').textContent=value.job.result.summary;}}).catch(e=>this.notice(String(e)));}
 }
 private async start(){if(!this.live()||this.busy||!this.doc)return;this.controls(true);
  try{await this.options.before();if(!this.live())return;await this.options.service.analysis.start(this.doc,false,{chapterTitle:this.options.chapterTitle?.()});}
  catch(e){this.notice(guideError(e));}
  finally{if(this.live())this.controls(this.options.service.analysis.activity(this.doc)?.state==='running');}
 }
 private pause(){if(this.doc)this.options.service.analysis.pause(this.doc);this.notice('正在暂停；已完成步骤与未决请求保留。');}
 dispose(){this.disposed=true;this.controller.abort();this.unsubscribe?.();clearInterval(this.timer);this.overlay.remove();}

}
