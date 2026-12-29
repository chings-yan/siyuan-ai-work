import {TaskBookmarks} from './task-bookmarks.ts';
import {aiTaskChanged} from './ai-task-labels.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderAiRun} from './ai-store.ts';
import type {AnalysisActivity, AnalysisDocument, GuideSnapshot, ReaderDocumentAnalysis} from './document-analysis-service.ts';
import type {PdfJob, ReaderPdfJobs} from './pdf-jobs.ts';
import type {ReviewRun} from './review-types.ts';
import type {WorkMapDraft} from './work-map-types.ts';

export type ReaderAiTask = Readonly<{
  id:string;
  kind:'guide'|'analysis'|'map'|'review'|'pdf'|'question';
  workId:string;
  sourceId:string;
  workTitle?:string;
  sourceTitle?:string;
  title:string;
  state:'running'|'queued'|'paused'|'pending'|'done'|'error';
  detail:string;
  done?:number;
  total?:number;
  updatedAt:number;
  restored?:true;
  canOpen?:boolean;
  canPause:boolean;
  canResume:boolean;
}>;

export interface ReaderTaskTarget {
  kind:ReaderAiTask['kind'];
  workId:string;
  sourceId:string;
  material:'document'|'pdf';
  chatId?:string;
  mapDocumentId?:string;
  notesDocumentId?:string;
  workspaceId?:string;
  operationId?:string;
  attempt?:number;
  jobId?:string;
  restored?:true;
}
export type TaskLabels=(ids:string[])=>Promise<ReadonlyMap<string,{title?:string}>>;
type Row={task:ReaderAiTask;target:ReaderTaskTarget};
const stale=()=>Error(aiTaskChanged());
const materialOf=(doc:AnalysisDocument)=>'analysisVersion' in doc?'document':'pdf';
const title=(text:string)=>text?.trim().slice(0,160)??'';
const rank={running:0,queued:1,pending:2,error:3,paused:4,done:5};
const names={question:'Hermes 阅读问答',guide:'章节导读',analysis:'全文分析',map:'AI 导图',review:'复习题卡',pdf:'PDF 准备'};
const trimHistory=48;

/** A projection of the real workers, never a second queue. Keep only labels,
 * counters and routing identities. No timers, document captures, callbacks
 * into old tabs, duplicate journals, or reads across unopened workspaces. */
export class ReaderAiTasks {
  private readonly rows=new Map<string,Row>();
  private readonly workNames=new Map<string,string>();
  private readonly listeners=new Set<()=>void>();
  private unsubscribePdf?:()=>void;
  private disposed=false;
  private notifying=false;

  private readonly previous=new Map<string,Row>();
  private readonly bookmarks?:TaskBookmarks;
  private restoring?:Promise<void>;
  constructor(private readonly pdf?:ReaderPdfJobs,storage?:StoragePort){
    if(storage)this.bookmarks=new TaskBookmarks(storage);
  }
  restore(labels:TaskLabels){
    if(this.disposed||!this.bookmarks)return Promise.resolve();
    return this.restoring??=this.loadPrevious(this.bookmarks,labels).finally(()=>{this.restoring=undefined;});
  }
  private async loadPrevious(bookmarks:TaskBookmarks,labels:TaskLabels){
    const marks=await bookmarks.read();
    if(this.disposed)return;
    const ids=new Set<string>();
    for(const [slot,{route}] of marks){
      if(this.rows.has(slot))continue;
      ids.add(route.workId);ids.add(route.sourceId);
    }
    const visible=ids.size?await labels([...ids]):new Map<string,{title?:string}>();
    if(this.disposed)return;
    this.previous.clear();
    for(const [slot,{route,at}] of marks){
      const {workId,sourceId}=route;
      if(this.rows.has(slot)||!visible.has(workId)||!visible.has(sourceId))continue;
      const target:ReaderTaskTarget={...route,restored:true};
      const task=this.snapshot(target,'previous:'+crypto.randomUUID(),visible.get(sourceId)?.title??'',{
        state:'pending',detail:'上次任务，打开原资料核对',updatedAt:at,canPause:false,canResume:false});
      this.previous.set(slot,{target,task:Object.freeze({...task,restored:true as const,workTitle:title(visible.get(workId)?.title??'')})});
    }
    this.changed();
  }
  dismiss(id:string){
    for(const [slot,{task,target}] of this.previous){
      if(task.id!==id)continue;
      this.previous.delete(slot);
      this.bookmarks?.update(target,Date.now(),true);
      this.changed();
      return;
    }
    throw stale();
  }
  dispose(){
    this.disposed=true;
    this.unsubscribePdf?.();this.unsubscribePdf=undefined;
    this.rows.clear();this.previous.clear();this.workNames.clear();this.listeners.clear();
  }
  work(workId:string,name:string){
    if(this.disposed||this.workNames.get(workId)===name)return;
    const workTitle=title(name);
    this.workNames.delete(workId);this.workNames.set(workId,workTitle);
    for(const row of this.rows.values()){
      if(row.target.workId!==workId||row.task.workTitle===workTitle)continue;
      row.task=Object.freeze({...row.task,workTitle});
      this.changed();
    }
    if(this.workNames.size>64)this.workNames.delete(this.workNames.keys().next().value!);
  }
  observe(listener:()=>void){
    if(this.disposed)return ()=>{};
    this.listeners.add(listener);
    if(!this.unsubscribePdf&&this.pdf)this.unsubscribePdf=this.pdf.observeChanges(()=>this.changed());
    return ()=>{
      this.listeners.delete(listener);
      if(!this.listeners.size){this.unsubscribePdf?.();this.unsubscribePdf=undefined;}
    };
  }
  private changed(){
    if(!this.listeners.size||this.notifying||this.disposed)return;
    this.notifying=true;
    queueMicrotask(()=>{
      this.notifying=false;
      for(const fn of this.listeners)try{fn();}catch{/* UI failure cannot interrupt a receipt write. */}
    });
  }
  list():readonly ReaderAiTask[]{
    if(this.disposed)return [];
    const rows=Array.from(this.rows.values(),r=>r.task);
    for(const row of this.previous.values())rows.push(row.task);
    for(const job of this.pdf?.list(12)??[])rows.push(this.pdfRow(job).task);
    return Object.freeze(rows.sort((a,b)=>rank[a.state]-rank[b.state]||b.updatedAt-a.updatedAt));
  }
  target(id:string,action:'open'|'pause'|'resume'='open'):ReaderTaskTarget{
    if(this.disposed)throw stale();
    let row:Row|undefined;
    if(id.startsWith('pdf:')){
      const [,workId,sourceId]=id.split(':');
      const job=this.pdf?.get(workId,sourceId);
      if(job&&pdfId(job)===id)row=this.pdfRow(job);
    }else{
      const from=id.startsWith('previous:')?this.previous:this.rows;
      for(const candidate of from.values())if(candidate.task.id===id){row=candidate;break;}
    }
    if(!row||action==='open'&&row.task.canOpen===false||action==='pause'&&!row.task.canPause||action==='resume'&&!row.task.canResume)throw stale();
    return {...row.target};
  }
  private pdfRow(job:PdfJob):Row{
    const {workId,sourceDocumentId:sourceId,fileName,pageCount}=job.info;
    const target:ReaderTaskTarget={kind:'pdf',workId,sourceId,material:'pdf',operationId:job.runId};
    const blocked=!!(this.pdf?.error||this.pdf?.suspended);
    const state=job.state==='completed'?'done':job.state;
    const detail=state==='done'?'正文已就绪':blocked?'请在 PDF 后台准备中核对':state==='running'?
      (job.stage==='ocr'?'识别文字':'提取正文'):state==='queued'?'等待处理':state==='error'?'处理未完成':'已保留完成的页面';
    return {target,task:this.snapshot(target,pdfId(job),fileName,{state,detail,updatedAt:job.updatedAt,
      done:job.completed,total:pageCount,canPause:!blocked&&(state==='queued'||state==='running'),
      canResume:!blocked&&(state==='paused'||state==='error')})};
  }
  private snapshot(target:ReaderTaskTarget,id:string,source:string,
    values:Pick<ReaderAiTask,'state'|'detail'|'done'|'total'|'canPause'|'canResume'|'updatedAt'>):ReaderAiTask{
    const {kind,workId,sourceId}=target,sourceTitle=title(source);
    const caption=kind==='review'&&target.notesDocumentId?'原文与笔记题卡':names[kind];
    return Object.freeze({id,kind,workId,sourceId,sourceTitle,workTitle:this.workNames.get(workId),
      canOpen:kind!=='question'||!!sourceId,title:caption+(sourceTitle?' · '+sourceTitle:''),...values});
  }
  private put(key:string,target:ReaderTaskTarget,source:string,state:ReaderAiTask['state'],detail:string,
    progress?:{done?:number;total?:number;canPause?:boolean;canResume?:boolean}){
    if(this.disposed)return;
    const old=this.rows.get(key);
    const same=old&&old.target.operationId===target.operationId&&old.target.attempt===target.attempt&&
      (target.attempt!==undefined||old.target.jobId===target.jobId);
    if(same&&old.target.jobId===target.jobId&&old.task.state===state&&old.task.detail===detail&&old.task.done===progress?.done&&old.task.total===progress?.total)return;
    const task=this.snapshot(target,same?old.task.id:'reader:'+crypto.randomUUID(),source,{
      state,detail,updatedAt:Date.now(),canPause:false,canResume:false,...progress});
    this.previous.delete(key);
    this.rows.delete(key);this.rows.set(key,{task,target});
    if(!same||old.target.jobId!==target.jobId||old.task.state!==state||old.target.mapDocumentId!==target.mapDocumentId){
      const keep=state==='running'||state==='pending'||state==='paused'||target.kind==='map'&&state==='done'&&!target.mapDocumentId;
      this.bookmarks?.update(target,task.updatedAt,!keep);
    }
    if(this.rows.size>trimHistory){
      let removable:string|undefined;
      for(const [id,row] of this.rows){
        if(row.task.state==='done'){removable=id;break;}
        if(row.task.state!=='running')removable??=id;
      }
      if(removable)this.rows.delete(removable);
    }
    this.changed();
  }
  private analysisKey(doc:AnalysisDocument){
    return ['analysis',doc.workId,doc.sourceDocumentId,materialOf(doc)].join(':');
  }
  analysis(doc:AnalysisDocument,guide:boolean,attempt:number,a:AnalysisActivity,jobId?:string){
    const key=this.analysisKey(doc),old=this.rows.get(key);
    if(old?.target.attempt!==undefined&&old.target.attempt>attempt)return;
    const target:ReaderTaskTarget={kind:guide?'guide':'analysis',material:materialOf(doc),
      workId:doc.workId,sourceId:doc.sourceDocumentId,attempt,jobId};
    const state=a.state==='complete'?'done':a.state,p=a.progress;
    const detail=state==='done'?'已完成':state==='paused'?'已暂停，已完成的步骤会保留':
      state==='error'?'打开原资料核对进度':a.guideChange?'更新导读':!p?'核对原文与模型':
      p.phase==='merge'?'整合章节':'提炼章节要点';
    this.put(key,target,doc.fileName,state,detail,{canPause:state==='running',
      canResume:state==='paused'&&!!jobId&&!a.guideChange,...(p?{done:p.completed,total:p.total}:{})});
  }
  /** On reopening a source use only its verified active journal. No automatic
   * dispatch, especially for interrupted revisions or another window's job. */
  recovered(doc:AnalysisDocument,job:ReaderDocumentAnalysis,study?:GuideSnapshot){
    const key=this.analysisKey(doc);
    const last=this.rows.get(key);
    if(last?.target.attempt!==undefined)return;
    const pending=job.state==='working'||!!study?.revisions?.pending;
    if(!pending&&!last&&!this.previous.has(key))return;
    const target:ReaderTaskTarget={kind:study?'guide':'analysis',material:materialOf(doc),
      workId:doc.workId,sourceId:doc.sourceDocumentId,jobId:job.jobId};
    if(!pending){this.put(key,target,doc.fileName,'done','已完成');return;}
    this.put(key,target,doc.fileName,'pending',study?.revisions?.pending?'打开原导读核对更新':'有未完成的分析，打开核对进度',
      study&&!study.complete?{done:study.readyBatches,total:study.totalBatches}:undefined);
  }
  map(draft:WorkMapDraft,phase?:'waiting'|'validating'|'received'|'saved',mapDocumentId?:string){
    const {workId,sourceDocumentId:sourceId,sourceTitle,workspaceId,operationId,scope}=draft;
    const key='map:'+workId,old=this.rows.get(key);
    if((phase==='received'||phase==='validating')&&
      (old?.target.operationId!==operationId||old.task.state!=='running'))return;
    if(!phase&&old?.target.operationId===operationId&&old.task.state==='running'&&draft.state==='pending')return;
    const target:ReaderTaskTarget={workId,sourceId,workspaceId,operationId,mapDocumentId,kind:'map',
      material:scope?.kind==='pdf-document'||scope?.kind==='pdf-pages'?'pdf':'document'};
    const active=phase==='waiting'||phase==='validating';
    const state=active?'running':draft.state==='preview'?'done':draft.state==='rejected'?'error':'pending';
    this.put(key,target,sourceTitle,state,phase==='saved'?'已保存到项目':phase==='waiting'?'正在生成导图':
      phase==='validating'?'核对导图依据':state==='done'?'预览已就绪，打开后可保存':state==='error'?'导图未通过核对':'等待确认原请求');
  }
  discardMap(workId:string,operationId:string){
    const key='map:'+workId;
    const row=this.rows.get(key)??this.previous.get(key);
    if(row?.target.operationId===operationId){
      this.bookmarks?.update(row.target,Date.now(),true);
      this.rows.delete(key);this.previous.delete(key);this.changed();
    }
  }
  question(workId:string,chatId:string,run:ReaderAiRun,phase:'running'|'waiting'|'pending'|'done'|'error'){
    const key='question:'+workId+':'+chatId,old=this.rows.get(key);
    if(phase==='waiting'&&(old?.target.operationId!==run.attemptId||old.task.state!=='running'))return;
    if(phase!=='running'&&old&&old.target.operationId!==run.attemptId)return;
    const {kind,documentId}=run.scope;
    const target:ReaderTaskTarget={workId,sourceId:documentId??'',chatId,operationId:run.attemptId,
      kind:'question',material:kind==='pdf-pages'||kind==='pdf-document'?'pdf':'document'};
    const state=phase==='waiting'?'pending':phase;
    const detail=state==='done'?'已核对回复':state==='running'?'等待 Hermes 回复':
      state==='error'?'本轮未完成':'等待核对原会话，未重发';
    this.put(key,target,documentId?run.scope.title:'仅提问',state,detail);
  }
  forgetQuestion(workId:string,chatId:string){
    const key='question:'+workId+':'+chatId,row=this.rows.get(key)??this.previous.get(key);
    if(row){
      this.bookmarks?.update(row.target,Date.now(),true);
      this.rows.delete(key);this.previous.delete(key);this.changed();
    }
  }
  review(run:ReviewRun,pdf:boolean,phase?:'request'|'validate'|'received'){
    const {workId,sourceId,sourceTitle,workspaceId,notesDocumentId,operationId}=run;
    const material=pdf?'pdf':'document';
    const key=['review',workId,sourceId,material,notesDocumentId].join(':'),old=this.rows.get(key);
    if((phase==='received'||phase==='validate')&&
      (old?.target.operationId!==operationId||old.task.state!=='running'))return;
    if(!phase&&old?.target.operationId===operationId&&old.task.state==='running'&&run.state==='pending')return;
    const target:ReaderTaskTarget={workId,sourceId,workspaceId,operationId,kind:'review',material,notesDocumentId};
    const state=phase==='request'||phase==='validate'?'running':run.state==='ready'?'done':run.state==='rejected'?'error':'pending';
    this.put(key,target,sourceTitle,state,phase==='request'?'正在生成题卡':phase==='validate'?'核对题卡依据':
      state==='done'?run.cards.length+' 张题卡已就绪':state==='error'?'题卡未通过核对':'等待确认原请求');
  }
}
const pdfId=(j:PdfJob)=>['pdf',j.info.workId,j.info.sourceDocumentId,j.runId].join(':');
