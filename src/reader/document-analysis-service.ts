import {hasVerifiedReadback} from '../work/plugin-storage.ts';
import type {ReaderAiTasks} from './ai-tasks.ts';
import {aiTaskChanged} from './ai-task-labels.ts';
import {beginRevision,guideBatch,guidePasses,guideHistoryKey,guideSources,guideUnits,guideVersions,readGuideHistory,switchRevision,type GuideChange,type GuideHistory,type GuideVersions} from './guide-revisions.ts';
import {analysisWorkers,batchSourceChecks,mergeGroups,planSize} from './analysis-schedule.ts';
import {catalogInterrupted,guideError,interruptedRead,receiptInterrupted,retryAnalysisRead} from './analysis-connection.ts';
import {analysisIndex,immutablePdf} from './analysis-index.ts';
import {analysisPlans,checkedAnalysisInput,guidedPlan,checkedAnalysisResult,checkedSectionGuides,mergeAnalysisInput,type AnalysisResult,type DocumentPassage,type SectionInput,type MergeInput,type AnalysisPlan,type ReadingQuestion,type ReadingGuide} from '../../scripts/reader-document-analysis.mjs';
import {BridgeError,checkedBridgeUrl,createBridgeClient,catalogConfig,type CatalogConfig as Config,type BridgeConfig,type ReaderDocumentRunKey} from '../bridge.ts';
import {adoptionDigest as hashText} from '../work/answer-adoption.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderPdfDocument} from './pdf-document.ts';
import type {ReaderPdfTextService} from './pdf-text.ts';
import {generationFailure,generationAgentMatches,generationReceiptId,hash,operation,readerRunSource,record,validateChoice,type WorkMapChoice} from './work-map-types.ts';
import {readReadingModelCatalog} from './generation-catalog.ts';

type Client=Pick<ReturnType<typeof createBridgeClient>,'documentAgents'|'startDocumentRun'|'inspectDocumentRun'>;
export interface ReadingFocus {chapterTitle?:string;page?:number;chapterId?:string}
export interface DocumentAnalysisProgress {priority?:string;phase:'section'|'merge';completed:number;total:number;cached:boolean;model:string;active:number;plan?:AnalysisPlan}
export interface ReaderDocumentAnalysis {schema:1;plan?:AnalysisPlan;jobId:string;workId:string;sourceId:string;fileDigest:string;documentDigest:string;agent:WorkMapChoice;pairing:string;state:'working'|'complete';result?:AnalysisResult}
export interface ReaderArticleDocument {analysisVersion:2;workId:string;sourceDocumentId:string;sha256:string;digest:string;fileName:string;text:string}
export type AnalysisDocument=ReaderPdfDocument|ReaderArticleDocument;
export interface ChapterGuide {id:string;unit:number;title:string;ready:boolean;questions:(ReadingQuestion&{id:string;lens?:'explain'|'challenge'})[]}
export interface GuideThread {summary?:string;stops:{unit:number;question:string}[]}
export interface GuideSnapshot {thread?:GuideThread;revisions?:GuideVersions;jobId?:string;learningVersion?:AnalysisPlan;complete:boolean;readyBatches:number;totalBatches:number;chapters:ChapterGuide[]}
export interface AnalysisActivity {guideChange?:GuideChange['kind'];state:'running'|'complete'|'paused'|'error';startedAt:number;progress?:DocumentAnalysisProgress;error?:string}
// The existing synthesis selects evidence in reading order. Resolve those
// exact passage IDs back to the current chapter questions, never by title.
function readingThread(rows:ChapterGuide[],result?:AnalysisResult):GuideThread|undefined{
  const ready=rows.filter(c=>c.ready&&c.questions.length);
  if(ready.length<2)return;
  const refs=new Set(result?.claims.flatMap(c=>c.support.map(s=>s.id)));
  const stops=ready.map(c=>{
    const question=c.questions.find(q=>q.support.some(s=>refs.has(s.id)));
    return {unit:c.unit,question:(question??c.questions[0]).question,cited:!!question};
  });
  const selected=new Set<number>();
  const width=Math.min(4,stops.length);
  for(let i=0;i<width;i++){
    const start=Math.floor(i*stops.length/width),end=Math.floor((i+1)*stops.length/width);
    const cited=stops.slice(start,end).find(row=>row.cited);
    selected.add((cited??stops[i===width-1?end-1:start]).unit);
  }
  return {...(result?{summary:result.summary}:{}),stops:stops.filter(s=>selected.has(s.unit)).map(({unit,question})=>({unit,question}))};
}

interface ArticlePort {readPreparedDocument(workId:string,sourceId:string,options?:{signal?:AbortSignal}):Promise<ReaderArticleDocument|null>;checkDocumentBinding(doc:ReaderArticleDocument,options?:{signal?:AbortSignal}):Promise<void>}
const native=(doc:AnalysisDocument):doc is ReaderArticleDocument=>'analysisVersion' in doc&&doc.analysisVersion===2;
const version=(doc:AnalysisDocument):1|2=>native(doc)?2:1;
// Only a live progress view may reuse its own verified question rows. A fresh
// read, a new worker (even the same job ID) and a different source get no hit.
type SectionRows=Map<string,ReadingGuide[]|null>;
interface RunningPreview {
  doc:AnalysisDocument;
  jobId?:string;
  completed:Set<string>;
  rows:WeakMap<GuideSnapshot,SectionRows>;
}
type ProgressObserver=(activity:AnalysisActivity,preview?:AnalysisDocument,published?:GuideSnapshot)=>void;
// Store input digests separately from the immutable passage index. They are
// scoped by snapshot, digest and negotiated plan, never by document ID.
const studyHashes=new WeakMap<ReturnType<typeof analysisIndex>,{digest:string;plan:AnalysisPlan;hashes:string[]}>();
const count=(doc:AnalysisDocument,passages:DocumentPassage[])=>native(doc)?(passages.at(-1) as {sectionIndex:number}).sectionIndex:doc.pageCount;
const analysisPrefix=(pdf:boolean)=>pdf?'reader-pdf-analysis-':'reader-article-analysis-';
function sectionInput(doc:AnalysisDocument,unitCount:number,plan:AnalysisPlan|undefined,
    batch:ReturnType<typeof guideBatch>,discussion?:SectionInput['discussion']):SectionInput{
  return {kind:'section',...(plan?{plan}:{}),documentDigest:doc.digest,
    ...(native(doc)?{version:2 as const,totalSections:unitCount}:{version:1 as const,totalPages:doc.pageCount}),
    ...batch,...(discussion?{plan:'outline-v5' as const,discussion}:{})};
}
const prefix=(doc:AnalysisDocument)=>analysisPrefix(!native(doc));
interface Options {
  aiTasks?:ReaderAiTasks;
  storage:StoragePort;config:()=>Config;
  pdf?:Pick<ReaderPdfTextService,'readPreparedDocument'|'checkDocumentBinding'>;article?:ArticlePort;
  preferredAgent:(workId:string)=>Promise<WorkMapChoice|null>;
  client?:(config:BridgeConfig,workId:string)=>Client;
  withWriter?:<T>(name:string,run:()=>Promise<T>)=>Promise<T>;
}
type Step={schema:1;jobId:string;inputDigest:string;stage:'section'|'merge';operationId:string;state:'pending'|'complete'|'rejected';result?:AnalysisResult;receipt?:{contextId:string;taskId:string|null}};
const invalid=()=>Error('全文分析记录损坏或归属不符，已保留原记录。');
const stopped=()=>Error('全文分析已暂停，已完成片段已保留；继续时会先核对未决请求。');
const activePointer=(doc:AnalysisDocument)=>prefix(doc)+'active-v1-'+doc.workId+'-'+doc.sourceDocumentId;
const pointer=(doc:AnalysisDocument)=>prefix(doc)+'current-v1-'+doc.workId+'-'+doc.sourceDocumentId;
const jobKey=(id:string,doc:AnalysisDocument)=>prefix(doc)+'job-v1-'+id;
const exact=(v:Record<string,unknown>,fields:string[])=>Object.keys(v).length===fields.length&&fields.every(k=>Object.hasOwn(v,k));

function readStep(previous:unknown,id:string,inputDigest:string,stage:Step['stage']):Step{
  if(!record(previous)||!exact(previous,['schema','jobId','inputDigest','stage','operationId','state',...(Object.hasOwn(previous,'result')?['result']:[]),...(Object.hasOwn(previous,'receipt')?['receipt']:[])])||previous.schema!==1||
    previous.jobId!==id||previous.inputDigest!==inputDigest||previous.stage!==stage||!operation(previous.operationId)||!['pending','complete','rejected'].includes(String(previous.state)))throw invalid();
  if(previous.receipt!==undefined&&(!record(previous.receipt)||!exact(previous.receipt,['contextId','taskId'])||!generationReceiptId(previous.receipt.contextId)||previous.receipt.taskId!==null&&!generationReceiptId(previous.receipt.taskId)))throw invalid();
  if(previous.state!=='complete'&&Object.hasOwn(previous,'result')||previous.state==='complete'&&!Object.hasOwn(previous,'result'))throw invalid();
  return structuredClone(previous) as unknown as Step;
}

// Reorder dispatch only. Original indices still own the journal entries and merges.
export function preferredBatches(batches:{passages:DocumentPassage[]}[],job:string,focus?:ReadingFocus){
  const indices=new Set<number>(),neighbors=new Set<number>();let label='',chapter=0;
  if(!focus)return {indices,neighbors,label};
  const titles=new Set<number>();
  if(focus.chapterTitle)for(const batch of batches)for(const p of batch.passages){
    if('sectionIndex' in p&&(p.section===focus.chapterTitle||p.section.endsWith(' › '+focus.chapterTitle)))titles.add(p.sectionIndex);
  }
  for(const [i,b] of batches.entries()){
    const first=b.passages[0];
    for(const p of b.passages){
      const unit='page' in first?first.page:'sectionIndex'in p?p.sectionIndex:0;
      const matched=focus.chapterId?focus.chapterId===job+'-'+unit:
        'page'in p?p.page===focus.page:titles.size===1&&titles.has(p.sectionIndex);
      if(matched){indices.add(i);if('sectionIndex' in p)chapter=unit;label='page'in p?'优先阅读第 '+(focus.chapterId?unit:focus.page)+' 页所在段':'优先阅读当前章';break;}
    }
  }
  if(chapter){
    for(const [i,b] of batches.entries())if(!indices.has(i)&&b.passages.some(p=>'sectionIndex'in p&&Math.abs(p.sectionIndex-chapter)===1))neighbors.add(i);
  }else for(const i of indices)for(const j of [i-1,i+1])if(batches[j]&&!indices.has(j))neighbors.add(j);
  return {indices,neighbors,label};
}

/** Each stage has its own existing Bridge receipt semantics. No unknown paid request is recreated. */
export class ReaderDocumentAnalysisService {
  private readonly lifetime=new AbortController();
  private sequence=0;
  private readonly tasks=new Map<string,{attempt:number;work:string;source:string;article:boolean;preview:RunningPreview;guideChange?:GuideChange;focus?:ReadingFocus;controller:AbortController;activity:AnalysisActivity;promise:Promise<ReaderDocumentAnalysis>}>();
  // Status is available after a tab is reopened. Never keep settled promises
  // (which own the complete response or a rejection with its cause) alive.
  private readonly settled=new Map<string,AnalysisActivity>();
  private readonly observers=new Map<string,Set<(activity:AnalysisActivity)=>void>>();
  private readonly sourceObservers=new Map<string,Set<ProgressObserver>>();
  constructor(private readonly options:Options){}
  dispose(){this.lifetime.abort();this.tasks.clear();this.settled.clear();this.observers.clear();this.sourceObservers.clear();}
  subscribeSource(workId:string,sourceId:string,fn:ProgressObserver){const key=workId+':'+sourceId,set=this.sourceObservers.get(key)??new Set();set.add(fn);this.sourceObservers.set(key,set);return ()=>{set.delete(fn);if(!set.size)this.sourceObservers.delete(key);};}
  private taskKey(doc:AnalysisDocument){return JSON.stringify([version(doc),doc.workId,doc.sourceDocumentId,doc.sha256,doc.digest]);}
  activity(doc:AnalysisDocument){const key=this.taskKey(doc),a=this.tasks.get(key)?.activity??this.settled.get(key);return a?structuredClone(a):undefined;}
  subscribe(doc:AnalysisDocument,fn:(activity:AnalysisActivity)=>void){
    const key=this.taskKey(doc),set=this.observers.get(key)??new Set();set.add(fn);this.observers.set(key,set);
    const value=this.activity(doc);if(value)fn(value);
    return ()=>{set.delete(fn);if(!set.size)this.observers.delete(key);};
  }
  private notify(doc:AnalysisDocument,published?:GuideSnapshot){
    const value=this.activity(doc);if(!value)return;
    for(const fn of [...(this.observers.get(this.taskKey(doc))??[])]){
      try{fn(value);}catch{/* A view never controls the job. */}
    }
    const viewers=this.sourceObservers.get(doc.workId+':'+doc.sourceDocumentId);if(!viewers?.size)return;
    // Only transient progress can paint from the worker's checked snapshot.
    // On completion or explicit opening, the view re-reads the whole source.
    const preview=value.state==='running'&&!value.guideChange&&value.progress?.phase==='section'&&value.progress.completed>0&&
      (native(doc)?Object.isFrozen(doc):immutablePdf(doc))?doc:undefined;
    // A committed guide can be painted by readers of the same original job.
    // Do not retain the full snapshot in the task or use it to authorize writes.
    for(const fn of [...viewers]){try{fn(value,preview,published);}catch{/* An observer can close during notification. */}}
  }
  // An open article can reprioritize its remaining work without starting a new request.
  prioritizeSource(workId:string,sourceId:string,chapterTitle:string){
    for(const task of this.tasks.values())if(task.article&&task.work===workId&&task.source===sourceId&&task.activity.state==='running')task.focus={chapterTitle};
  }
  prioritize(doc:AnalysisDocument,focus:ReadingFocus){
    const task=this.tasks.get(this.taskKey(doc));if(task?.activity.state==='running')task.focus={...focus};
  }
  start(doc:AnalysisDocument,prepareGuides=false,focus?:ReadingFocus,continueJobId?:string):Promise<ReaderDocumentAnalysis>{
    return this.launch(doc,{prepareGuides,focus,continueJobId});
  }
  changeGuide(doc:AnalysisDocument,change:GuideChange){
    return this.launch(doc,{prepareGuides:true,guideChange:{...change}});
  }
  private launch(doc:AnalysisDocument,{prepareGuides,focus,continueJobId,guideChange,retryRejected=true}:{retryRejected?:boolean;prepareGuides:boolean;focus?:ReadingFocus;continueJobId?:string;guideChange?:GuideChange}){
    const key=this.taskKey(doc),old=this.tasks.get(key);
    if(old?.activity.state==='running'){
      if(guideChange||old.activity.guideChange){
        if(guideChange&&JSON.stringify(guideChange)===JSON.stringify(old.guideChange))return old.promise;
        return Promise.reject(Error('这份资料正在处理中，请稍后再试。'));
      }
      if(focus)this.prioritize(doc,focus);return old.promise;
    }
    const controller=new AbortController(),activity:AnalysisActivity={state:'running',startedAt:Date.now(),...(guideChange?{guideChange:guideChange.kind}:{})};
    const preview:RunningPreview={doc,completed:new Set(),rows:new WeakMap()};
    const task={attempt:++this.sequence,preview,work:doc.workId,source:doc.sourceDocumentId,article:native(doc),controller,activity,guideChange,focus,promise:undefined as unknown as Promise<ReaderDocumentAnalysis>};
    this.settled.delete(key);this.tasks.set(key,task);
    let published:GuideSnapshot|undefined,jobId:string|undefined;
    const publishActivity=()=>this.options.aiTasks?.analysis(doc,prepareGuides,task.attempt,activity,jobId);
    task.promise=Promise.resolve().then(()=>this.analyze(doc,{signal:controller.signal,retryRejected,prepareGuides,continueJobId,guideChange,onReserved:id=>{jobId=id;publishActivity();},onPublish:study=>{published=study;},focus:()=>task.focus,onProgress:(progress,section)=>{
      if(section&&!guideChange){preview.jobId=section.jobId;preview.completed.add(section.key);}
      activity.progress=progress;publishActivity();this.notify(doc);
    }}))
      .then(result=>{activity.state='complete';return result;},error=>{activity.state=controller.signal.aborted||this.lifetime.signal.aborted?'paused':'error';activity.error=activity.state==='paused'?stopped().message:guideError(error);throw error;})
      .finally(()=>{
        if(this.tasks.get(key)!==task)return;
        this.tasks.delete(key);this.settled.set(key,activity);
        if(this.settled.size>64)this.settled.delete(this.settled.keys().next().value!);
        publishActivity();
        this.notify(doc,activity.state==='complete'?published:undefined);
      });
    void task.promise.catch(()=>{});publishActivity();this.notify(doc);return task.promise;
  }
  pauseTracked(workId:string,sourceId:string,attempt:number){
    for(const task of this.tasks.values()){
      if(task.work===workId&&task.source===sourceId&&task.attempt===attempt&&task.activity.state==='running'){
        task.controller.abort();return;
      }
    }
    throw Error(aiTaskChanged('分析任务'));
  }
  /** Resume the exact reservation. Never re-create a missing job, switch
   * models, or silently authorize a rejected step from the task list. */
  async resumeTracked(workId:string,sourceId:string,jobId:string,guide:boolean,current:()=>boolean){
    const source=this.options.article??this.options.pdf;
    const doc=await source?.readPreparedDocument(workId,sourceId,{signal:this.lifetime.signal});
    if(!doc||doc.workId!==workId||doc.sourceDocumentId!==sourceId||!current())throw invalid();
    await this.binding(doc);
    const job=await this.activeJob(doc);
    if(!job||job.jobId!==jobId||job.state!=='working'||!current()||this.tasks.has(this.taskKey(doc)))
      throw Error('原任务或资料已变化，请打开原文核对。');
    void this.launch(doc,{prepareGuides:guide,continueJobId:jobId,retryRejected:false});
  }
  pauseSource(workId:string,sourceId:string,startedAt:number){
    for(const task of this.tasks.values()){
      if(task.work===workId&&task.source===sourceId&&task.activity.startedAt===startedAt&&task.activity.state==='running')task.controller.abort();
    }
  }
  pause(doc:AnalysisDocument){this.tasks.get(this.taskKey(doc))?.controller.abort();}
  private binding(doc:AnalysisDocument,options?:{signal?:AbortSignal}){return native(doc)?this.options.article!.checkDocumentBinding(doc,options):this.options.pdf!.checkDocumentBinding(doc,options);}
  private fresh(doc:AnalysisDocument,options?:{signal?:AbortSignal}){return native(doc)?this.options.article!.readPreparedDocument(doc.workId,doc.sourceDocumentId,options):this.options.pdf!.readPreparedDocument(doc.workId,doc.sourceDocumentId,options);}
  private async readJob(id:string,doc:AnalysisDocument):Promise<ReaderDocumentAnalysis|null>{
    if(!hash(id))throw invalid();const v=await this.options.storage.loadData(jobKey(id,doc));if(v===undefined)return null;
    if(!record(v)||!exact(v,['schema',...(Object.hasOwn(v,'plan')?['plan']:[]),'jobId','workId','sourceId','fileDigest','documentDigest','agent','pairing','state',...(Object.hasOwn(v,'result')?['result']:[])])||v.schema!==1||v.jobId!==id||
      v.workId!==doc.workId||v.sourceId!==doc.sourceDocumentId||v.fileDigest!==doc.sha256||v.documentDigest!==doc.digest||
      typeof v.pairing!=='string'||!/^bridge:[a-f0-9]{64}$/.test(v.pairing)||!['working','complete'].includes(String(v.state)))throw invalid();
    if(Object.hasOwn(v,'plan')&&!analysisPlans.includes(v.plan as AnalysisPlan))throw invalid();
    const agent=validateChoice(v.agent);
    if(await this.jobId(doc,agent,v.pairing,v.plan as AnalysisPlan|undefined)!==id)throw invalid();
    if(v.state==='complete')checkedAnalysisResult(v.result,analysisIndex(doc).passages);else if(Object.hasOwn(v,'result'))throw invalid();
    return structuredClone(v) as unknown as ReaderDocumentAnalysis;
  }
  private jobId(doc:AnalysisDocument,agent:WorkMapChoice,pairing:string,plan?:AnalysisPlan){return hashText(JSON.stringify([version(doc),doc.workId,doc.sourceDocumentId,doc.sha256,doc.digest,agent,pairing,...(plan?[plan]:[])]));}
  private async write(name:string,value:unknown){
    await this.options.storage.saveData(name,value);
    if(hasVerifiedReadback(this.options.storage))return;
    if(JSON.stringify(await this.options.storage.loadData(name))!==JSON.stringify(value))throw Error('全文分析记录写后核对失败，未继续提交。');
  }
  private async publish(doc:AnalysisDocument,id:string,active=false){
    const key=active?activePointer(doc):pointer(doc),v=await this.options.storage.loadData(key);
    if(v!==undefined&&(!record(v)||!exact(v,['schema','jobId','fileDigest','documentDigest'])||v.schema!==1||!hash(v.jobId)||!hash(v.fileDigest)||!hash(v.documentDigest)))throw invalid();
    await this.write(key,{schema:1,jobId:id,fileDigest:doc.sha256,documentDigest:doc.digest});
  }
  async current(doc:AnalysisDocument):Promise<ReaderDocumentAnalysis|null>{
    await this.binding(doc);
    const v=await this.options.storage.loadData(pointer(doc));if(v===undefined)return null;
    if(!record(v)||!exact(v,['schema','jobId','fileDigest','documentDigest'])||v.schema!==1||!hash(v.jobId)||!hash(v.fileDigest)||!hash(v.documentDigest))throw invalid();
    if(v.fileDigest!==doc.sha256||v.documentDigest!==doc.digest)return null;
    const job=await this.readJob(v.jobId,doc);if(!job||job.state!=='complete')throw invalid();return job;
  }
  /** A negative local hint avoids loading a whole book just to display an
   * empty guide. A hit never authorizes a read or substitutes for study(). */
  async mayHaveGuide(workId:string,sourceId:string,pdf:boolean):Promise<boolean>{
    const stem=analysisPrefix(pdf),suffix=workId+'-'+sourceId;
    return (await this.options.storage.loadData(stem+'active-v1-'+suffix)??await this.options.storage.loadData(stem+'current-v1-'+suffix))!==undefined;
  }
  /** Reject bookmarks for a replaced job without loading the entire book.
   * The panel still verifies the document hashes before it reveals results. */
  async matchesTask(workId:string,sourceId:string,jobId:string){
    const stem=analysisPrefix(!this.options.article),suffix=workId+'-'+sourceId;
    const v=await this.options.storage.loadData(stem+'active-v1-'+suffix)??await this.options.storage.loadData(stem+'current-v1-'+suffix);
    return record(v)&&v.schema===1&&hash(v.jobId)&&v.jobId===jobId&&hash(v.fileDigest)&&hash(v.documentDigest);
  }
  private async activeJob(doc:AnalysisDocument){
    const value=await this.options.storage.loadData(activePointer(doc))??await this.options.storage.loadData(pointer(doc));
    if(value===undefined)return null;
    if(!record(value)||!exact(value,['schema','jobId','fileDigest','documentDigest'])||value.schema!==1||!hash(value.jobId)||!hash(value.fileDigest)||!hash(value.documentDigest))throw invalid();
    if(value.fileDigest!==doc.sha256||value.documentDigest!==doc.digest)return null;
    const job=await this.readJob(value.jobId,doc);if(!job)throw invalid();
    return job;
  }
  private async history(job:ReaderDocumentAnalysis){
    return readGuideHistory(job.jobId,job.state==='complete'?await this.options.storage.loadData(guideHistoryKey(job.jobId)):undefined);
  }
  /** Ready chapters come from verified per-batch results, not the lossy final synthesis. */
  async openArticleStudy(workId:string,sourceId:string){
    const document=await this.options.article!.readPreparedDocument(workId,sourceId);
    if(!document||document.workId!==workId||document.sourceDocumentId!==sourceId)throw invalid();
    // readPreparedDocument has just verified the source. readStudy will
    // verify it again after all section receipts have been checked.
    return {document,study:await this.studyAfterBinding(document)};
  }
  async study(doc:AnalysisDocument):Promise<GuideSnapshot>{
    await this.binding(doc);
    return this.studyAfterBinding(doc);
  }
  /** Progress only. The first paint includes all recovered receipts. Later
   * paints load newly committed sections, even when completions coalesce or
   * arrive out of order. Keep both binding checks and re-read the active job. */
  async previewStudy(doc:AnalysisDocument,prior?:GuideSnapshot):Promise<GuideSnapshot>{
    const key=this.taskKey(doc),task=this.tasks.get(key);
    if(!task||task.preview.doc!==doc||!task.preview.jobId||task.activity.state!=='running'||
      task.guideChange||!(native(doc)?Object.isFrozen(doc):immutablePdf(doc)))return this.study(doc);
    await this.binding(doc);
    const job=await this.activeJob(doc);
    if(!job||job.jobId!==task.preview.jobId||job.state!=='working'||!guidedPlan(job.plan)||
        this.tasks.get(key)!==task)return this.studyAfterBinding(doc);
    const old=prior&&task.preview.rows.get(prior),rows:SectionRows=new Map();
    const study=await this.readStudy(doc,job,await this.history(job),{old,rows,completed:task.preview.completed});
    if(this.tasks.get(key)!==task)return this.study(doc);
    task.preview.rows.set(study,rows);
    return study;
  }
  private async studyAfterBinding(doc:AnalysisDocument):Promise<GuideSnapshot>{
    const job=await this.activeJob(doc);
    if(!job||!guidedPlan(job.plan)){
      if(job)this.options.aiTasks?.recovered(doc,job);
      return {complete:false,readyBatches:0,totalBatches:0,chapters:[]};
    }
    const study=await this.readStudy(doc,job,await this.history(job));
    this.options.aiTasks?.recovered(doc,job,study);return study;
  }
  private async readStudy(doc:AnalysisDocument,job:ReaderDocumentAnalysis,history:GuideHistory,progress?:{old?:SectionRows;rows:SectionRows;completed:Set<string>}):Promise<GuideSnapshot>{
    const plan=job.plan;if(!guidedPlan(plan))throw invalid();
    const index=analysisIndex(doc),passages=index.passages,batches=index.batches(plan),chapters=new Map<number,ChapterGuide>();
    const unitCount=count(doc,passages),owner=guideSources(history),ready=new Set<number>();
    let source=studyHashes.get(index);
    if(!source||source.digest!==doc.digest||source.plan!==plan){
      source={digest:doc.digest,plan,hashes:[]};studyHashes.set(index,source);
    }
    const hashes=source.hashes;
    // Each original batch can have overrides for a subset of its sections.
    // Read a shared result only once, validate against the precise sent text.
    const reads=batches.flatMap((batch,index)=>{
      const units=guideUnits(batch);
      for(const unit of units){
        if(chapters.has(unit))continue;
        const title=native(doc)?(batch.passages.find(p=>'sectionIndex' in p&&p.sectionIndex===unit) as {section:string}).section:'PDF 第 '+unit+'–'+(batch.passages.at(-1) as {page:number}).page+' 页';
        // Article headings can be V8 slices of a multi-megabyte original.
        // A hidden reader can keep its guide after releasing that document.
        chapters.set(unit,{id:job.jobId+'-'+unit+(owner(unit).id===job.jobId?'':'-'+owner(unit).id),unit,title:native(doc)?structuredClone(title):title,ready:true,questions:[]});
      }
      return [...new Set(units.map(owner))].flatMap(run=>guidePasses(index,run.discussion)
        .map(pass=>({index,run,units:units.filter(u=>owner(u)===run),...pass})));
    });
    const readBatch=async({index,run,units,key,discussion}:typeof reads[number])=>{
      const cached=progress?.old?.get(key);
      if(cached!==undefined&&(cached||!progress!.completed.has(key)))return {index,id:run.id,units,guides:cached,key,lens:discussion?.lens};
      const previous=await this.options.storage.loadData(prefix(doc)+'v1-'+run.id+'-'+key);
      // A chapter still waiting to start has nothing to verify. Do not
      // serialize the rest of the book to paint the first completed rows.
      if(previous===undefined){
        if(job.state==='complete')throw invalid();
        return {index,id:run.id,units,guides:null,key,lens:discussion?.lens};
      }
      const batch=guideBatch(batches[index],run.unit,!!discussion);
      const input=sectionInput(doc,unitCount,plan,batch,discussion);
      const digest=run.unit===null?(hashes[index]??=await hashText(JSON.stringify(input))):await hashText(JSON.stringify(input));
      const entry=readStep(previous,run.id,digest,'section');
      const result=entry.state==='complete'?checkedSectionGuides(checkedAnalysisResult(entry.result,batch.passages),input):null;
      if(!result&&job.state==='complete')throw invalid();
      return {index,id:run.id,units,guides:result?.guides??null,key,lens:discussion?.lens};
    };
    for(let offset=0;offset<reads.length;offset+=6){
      const group=await Promise.all(reads.slice(offset,offset+6).map(readBatch));
      for(const {index,id,units,guides,key,lens} of group){
        progress?.rows.set(key,guides);
        if(guides)ready.add(index);
        for(const unit of units){
          const row=chapters.get(unit)!;
          row.ready&&=!!guides;
          const guide=guides?.find(g=>g.unit===unit);
          for(const [i,q] of (guide?.questions??[]).entries()){
            if(lens&&row.questions.some(old=>old.question.trim()===q.question.trim()))continue;
            row.questions.push({...q,...(progress?{support:q.support.map(s=>({...s}))}:{}),id:id+'-'+key+'-'+unit+'-q'+i,...(lens?{lens}:{})});
          }
        }
      }
    }
    await this.binding(doc);
    const revisions=guideVersions(history),rows=[...chapters.values()];
    // A chapter revision does not rewrite the book analysis. Hide the old
    // synthesis rather than implying it has absorbed a new argument.
    const thread=readingThread(rows,history.current===history.base?job.result:undefined);
    return {jobId:job.jobId,learningVersion:job.plan,complete:job.state==='complete',readyBatches:ready.size,totalBatches:batches.length,chapters:rows,...(thread?{thread}:{}),...(revisions?{revisions}:{})};
  }
  estimate(doc:AnalysisDocument,plan?:AnalysisPlan){return planSize(analysisIndex(doc).batches(plan).length,plan).total;}
  private async selection(doc:AnalysisDocument,agent:WorkMapChoice,pairing:string,catalog:Record<string,unknown>,prepareGuides=false){
    const plans=Array.isArray(catalog.analysisPlans)?catalog.analysisPlans:[];
    const candidates=await Promise.all([undefined,...analysisPlans].map(async plan=>{const id=await this.jobId(doc,agent,pairing,plan);return {id,plan,job:await this.readJob(id,doc)};}));
    // Never re-partition pending/paid work when a new protocol becomes available.
    const pending=candidates.find(c=>c.job?.state==='working');
    const preferredPlan=plans.includes('outline-v5')?'outline-v5':plans.includes('learning-v4')?'learning-v4':'guided-v3';
    const existing=pending??candidates.find(c=>c.plan===preferredPlan&&c.job)??candidates.find(c=>c.plan==='learning-v4'&&c.job)??candidates.find(c=>c.plan==='guided-v3'&&c.job)??candidates.find(c=>c.job);
    if(existing&&(existing.job?.state==='working'||!prepareGuides||existing.plan===preferredPlan||existing.plan==='learning-v4'&&preferredPlan==='outline-v5')){
      if(existing.plan&&!plans.includes(existing.plan))throw Error('此分析使用新版分段策略，请恢复配套 Bridge 后继续，未重新提交。');
      return {id:existing.id,plan:existing.plan,legacy:!guidedPlan(existing.plan)};
    }
    if(prepareGuides&&!plans.includes(preferredPlan))throw Error('当前 Bridge 尚不支持同步准备章节导读与题卡，请更新配套 Bridge。原分析仍可使用。');
    const plan:AnalysisPlan|undefined=plans.includes(preferredPlan)?preferredPlan:plans.includes('balanced-v2')?'balanced-v2':undefined;
    return {id:await this.jobId(doc,agent,pairing,plan),plan,legacy:false};
  }
  async describe(doc:AnalysisDocument,prepareGuides=false){
    const config=catalogConfig(this.options.config());
    const preferred=await this.options.preferredAgent(doc.workId);
    if(!config.capabilityToken||!preferred)return {...planSize(analysisIndex(doc).batches().length),concurrency:1,legacy:false};
    const agent=validateChoice(preferred);
    const reply=await retryAnalysisRead(()=>(this.options.client??createBridgeClient)({...config,signal:AbortSignal.any([this.lifetime.signal,AbortSignal.timeout(15000)])},doc.workId).documentAgents(agent.connectionId==='reader-codex'),this.lifetime.signal,catalogInterrupted);
    if(!record(reply)||!record(reply.data))throw invalid();
    const catalog=readReadingModelCatalog(reply.data);
    if(!catalog.agents.some(a=>JSON.stringify(a)===JSON.stringify(agent)))throw Error('阅读模型已变化，请重新选择。');
    const selected=await this.selection(doc,agent,await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken),reply.data,prepareGuides);
    return {...selected,...planSize(analysisIndex(doc).batches(selected.plan).length,selected.plan),concurrency:analysisWorkers(agent,catalog,Array.isArray(reply.data.analysisPlans)?reply.data.analysisPlans:[])};
  }
  async analyze(doc:AnalysisDocument,options:{onReserved?:(jobId:string)=>void;guideChange?:GuideChange;onPublish?:(study:GuideSnapshot)=>void;signal?:AbortSignal;retryRejected?:boolean;prepareGuides?:boolean;continueJobId?:string;focus?:()=>ReadingFocus|undefined;onProgress?:(p:DocumentAnalysisProgress,section?:{jobId:string;key:string})=>void}={}):Promise<ReaderDocumentAnalysis>{
    const signal=AbortSignal.any([this.lifetime.signal,...(options.signal?[options.signal]:[])]);
    const check=()=>{if(signal.aborted)throw stopped();};check();
    const fresh=await this.fresh(doc,{signal});check();
    if(!fresh||fresh.sha256!==doc.sha256||fresh.digest!==doc.digest)throw Error('原文或准备结果已变化，请重新准备全文。');
    const change=options.guideChange;
    const guideContext=async()=>{
      await this.binding(doc,{signal});check();
      const original=await this.activeJob(doc);
      if(!change||!original||original.state!=='complete'||!guidedPlan(original.plan))throw Error('原文或导读已变化，请重新核对。');
      const history=await this.history(original);
      if(change.current!==history.current)throw Error('其他窗口已切换导读版本，请重新核对。');
      return {original,history};
    };
    if(change&&(change.kind==='restore'||change.kind==='discard')){
      return this.withWriter(doc,async()=>{
        const {original,history}=await guideContext();
        const next=switchRevision(history,change);
        const published=await this.readStudy(doc,original,next);check();
        await this.write(guideHistoryKey(original.jobId),next);
        options.onPublish?.(published);
        return original;
      });
    }
    const config=catalogConfig(this.options.config());
    if(!config.capabilityToken)throw Error('请先连接本机 Bridge，再选择阅读模型。');
    const pairing=await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken);check();
    const preferred=await this.options.preferredAgent(doc.workId);check();if(!preferred)throw Error('请先选择项目的阅读模型。');
    const agent=validateChoice(preferred);check();
    const checkConnection=()=>{check();const live=this.options.config();if(checkedBridgeUrl(live.bridgeUrl)!==config.bridgeUrl||live.capabilityToken!==config.capabilityToken)throw Error('Bridge 配对已变化，已保留全文分析进度。');};
    const readSource=()=>this.binding(doc,{signal});
    let verifySource=readSource;
    const verify=async()=>{checkConnection();await verifySource();checkConnection();};
    const client=()=> (this.options.client??createBridgeClient)({...config,signal:AbortSignal.any([signal,AbortSignal.timeout(210000)])},doc.workId);
    const response=(v:unknown)=>{if(!record(v)||!record(v.data))throw Error('全文分析响应格式无效，请核对配套 Bridge。');return v.data;};
    const run=async()=>{
      await verify();
      const catalog=response(await retryAnalysisRead(()=>client().documentAgents(agent.connectionId==='reader-codex'),signal,catalogInterrupted));check();
      if(!Array.isArray(catalog.documentVersions)||!catalog.documentVersions.includes(version(doc)))throw Error('请更新配套 Bridge，当前连接尚不支持此资料的分批分析。');
      const models=readReadingModelCatalog(catalog);
      if(!models.agents.some(a=>JSON.stringify(a)===JSON.stringify(agent)))throw Error('阅读模型已变化，请重新选择。');
      const concurrency=analysisWorkers(agent,models,Array.isArray(catalog.analysisPlans)?catalog.analysisPlans:[]);
      const revision=change?await guideContext():undefined;
      const selected=revision?{id:revision.original.jobId,plan:revision.original.plan}:await this.selection(doc,agent,pairing,catalog,options.prepareGuides);
      const plan=selected.plan;
      if(revision&&(!plan||!Array.isArray(catalog.analysisPlans)||!catalog.analysisPlans.includes(plan)))throw Error('当前连接不支持这版导读，请核对阅读模型和配套 Bridge。原导读仍可使用。');
      const attempt=revision&&change?await beginRevision(revision.history,change,await hashText(JSON.stringify([agent,pairing]))):undefined;
      const id=attempt?.id??selected.id;
      if(options.continueJobId&&options.continueJobId!==id)throw Error('阅读模型或配对已变更。请切回原模型继续，未重新发送。');
      let job=revision?.original??await this.readJob(id,doc);check();
      if(options.continueJobId&&!job)throw invalid();
      const resuming=revision?!!revision.history.pending:job?.state==='working';
      const index=analysisIndex(doc),passages=index.passages,batches=index.batches(plan),unitCount=count(doc,passages);
      const deep=attempt?.discussion!==undefined;
      if(deep&&(catalog.guideDiscussion!==1||!Array.isArray(catalog.analysisPlans)||!catalog.analysisPlans.includes('outline-v5')))
        throw Error('当前 Bridge 暂不支持双视角深读，请更新配套 Bridge。普通导读仍可用。');
      const targets=batches.flatMap((batch,i)=>{
        if(attempt&&attempt.unit!==null&&!guideUnits(batch).includes(attempt.unit))return [];
        const selected=attempt?guideBatch(batch,attempt.unit,deep):batch;
        return guidePasses(i,attempt?.discussion).map(pass=>({batch:selected,...pass}));
      });
      if(deep)for(const {batch,discussion} of targets){
        checkedAnalysisInput(JSON.stringify(sectionInput(doc,unitCount,plan,batch,discussion)),'section');
      }
      if(!targets.length)throw Error('当前章节已变化，请重新选择。');
      if(revision&&attempt){
        // Reserve the attempt before sending any source. Readers continue to
        // see the selected version until all replacement batches are valid.
        await verify();
        if(!resuming)await this.write(guideHistoryKey(revision.original.jobId),{...revision.history,pending:attempt});
        // Revisit the guide owning the revision, never launch the attempt from a bookmark.
        options.onReserved?.(revision.original.jobId);
      }else{
        if(!job){job={schema:1,...(plan?{plan}:{}),jobId:id,workId:doc.workId,sourceId:doc.sourceDocumentId,fileDigest:doc.sha256,documentDigest:doc.digest,agent,pairing,state:'working'};await this.write(jobKey(id,doc),job);}
        await this.publish(doc,id,true);options.onReserved?.(id);
        if(job.state==='complete'){await verify();await this.publish(doc,id);return job;}
      }
      if(concurrency>1&&native(doc))verifySource=batchSourceChecks(readSource);
      let completed=0,active=0,total=attempt?targets.length:planSize(batches.length,plan).total;
      const step=async(name:string,input:SectionInput|MergeInput,priority?:string):Promise<AnalysisResult>=>{
        // Hashing and journal lookup are entirely local. Check ownership on
        // each cache hit and immediately before any network operation.
        checkConnection();const text=JSON.stringify(input),inputDigest=await hashText(text),storageKey=prefix(doc)+'v1-'+id+'-'+name;
        const committed=(cached:boolean)=>options.onProgress?.({
          phase:input.kind,completed:++completed,total,cached,model:agent.name,active:Math.max(0,active-1),plan
        },input.kind==='section'?{jobId:id,key:name}:undefined);
        const validate=(value:unknown)=>{
          const result=checkedAnalysisResult(value,input.kind==='section'?input.passages:passages,input);
          if(input.kind==='section')checkedSectionGuides(result,input);
          else if(result.guides)throw invalid();
          const allowed:DocumentPassage[]=input.kind==='section'?input.passages:input.children.flatMap(c=>c.claims.flatMap(c=>c.support.map(s=>({id:s.id,page:1,text:s.quote}))));
          for(const c of result.claims)for(const s of c.support)if(!allowed.some(p=>p.id===s.id&&p.text.includes(s.quote)))throw invalid();
          return result;
        };
        const previous=await this.options.storage.loadData(storageKey);check();
        let entry:Step;
        if(previous!==undefined){
          entry=readStep(previous,id,inputDigest,input.kind);
          if(entry.state==='complete'){
            await verify();const result=validate(entry.result);check();committed(true);return result;
          }
          if(entry.state==='rejected'){
            if(!options.retryRejected)throw Error('有一段分析未通过核验，点击重试此步骤可保留其他进度。');
            // Preserve the rejected attempt; never overwrite an unknown pending receipt.
            await this.write(storageKey+'-'+entry.operationId,entry);
            entry={schema:1,jobId:id,inputDigest,stage:input.kind,operationId:crypto.randomUUID(),state:'pending'};
            await this.write(storageKey,entry);
          }
        }else{entry={schema:1,jobId:id,inputDigest,stage:input.kind,operationId:crypto.randomUUID(),state:'pending'};await this.write(storageKey,entry);}
        await verify();options.onProgress?.({phase:input.kind,completed,total,cached:false,model:agent.name,active,plan,...(priority?{priority}:{})});
        const key:ReaderDocumentRunKey={operationId:entry.operationId,sourceId:doc.sourceDocumentId,sourceDigest:inputDigest,agentId:agent.agentId,agentIdentity:agent.identity,...readerRunSource(agent),documentVersion:version(doc),documentStage:input.kind,documentDigest:doc.digest};
        let reply:Record<string,unknown>;
        const checking=()=>options.onProgress?.({phase:input.kind,completed,total,cached:false,model:agent.name,active,plan,priority:'正在核对原请求'});
        const inspect=()=>retryAnalysisRead(async()=>{
          await verify();
          return response(await client().inspectDocumentRun(key));
        },signal,receiptInterrupted,checking);
        const missing=(e:unknown)=>e instanceof BridgeError&&e.code==='reader_map_not_found';
        const submit=async()=>{
          try{return response(await client().startDocumentRun({...key,sourceTitle:doc.fileName,text}));}
          catch(error){
            if(!interruptedRead(error))throw error;
            // The service may already be processing a paid request. Inspect
            // only, even if a receipt hasn't become visible on the Bridge yet.
            check();checking();
            try{return await inspect();}
            catch(e){if(missing(e))throw Error(receiptInterrupted);throw e;}
          }
        };
        try{
          if(record(previous)&&previous.state==='pending'){
            try{reply=await inspect();}
            catch(error){
              if(!missing(error))throw error;
              if(entry.receipt)throw Error('原请求已有回执，当前连接暂时查不到结果。请核对原连接，未重新发送。');
              await verify();reply=await submit();
            }
          }else reply=await submit();
        }catch(error){
          check();
          if(error instanceof BridgeError&&(generationFailure(agent,error.code)||error.code==='reader_map_task_failed')){
            entry.state='rejected';await this.write(storageKey,entry);
          }
          throw error;
        }
        await verify();
        const accept=async(r:Record<string,unknown>)=>{
          if(r.workId!==doc.workId||r.operationId!==key.operationId||r.sourceId!==key.sourceId||r.sourceDigest!==inputDigest||r.documentVersion!==version(doc)||r.documentStage!==input.kind||r.documentDigest!==doc.digest||r.agentIdentity!==agent.identity||
            !generationAgentMatches(r.agent,agent)||!generationReceiptId(r.contextId)||r.taskId!==null&&!generationReceiptId(r.taskId)||!['pending','complete'].includes(String(r.state)))throw Error('全文分析回执与原操作不符。');
          if(entry.receipt&&(entry.receipt.contextId!==r.contextId||entry.receipt.taskId&&r.taskId&&entry.receipt.taskId!==r.taskId))throw invalid();
          // Keep the confirmed task ID when a poll omits it. Identical pending
          // replies need no second plugin write/readback cycle.
          const taskId=(r.taskId as string|null)??entry.receipt?.taskId??null;
          if(entry.receipt?.contextId===r.contextId&&entry.receipt.taskId===taskId)return;
          entry.receipt={contextId:r.contextId,taskId};await this.write(storageKey,entry);
        };
        await accept(reply);check();
        for(let poll=0;reply.state==='pending'&&poll<90;poll++){
          await new Promise<void>((resolve,reject)=>{const done=()=>{signal.removeEventListener('abort',abort);resolve();};const timer=setTimeout(done,2000);const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(stopped());};signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();});
          reply=await inspect();await accept(reply);check();
        }
        if(reply.state!=='complete')throw Error('当前片段仍在处理或结果待核对，已保留进度；点击继续分析会核对同一个请求。');
        let result:AnalysisResult;
        try{
          result=validate(reply.output);
        }catch(error){entry.state='rejected';await this.write(storageKey,entry);throw error;}
        await verify();entry.state='complete';entry.result=result;await this.write(storageKey,entry);check();
        committed(false);return result;
      };
      const scheduled=attempt?targets.map(t=>t.batch):batches;
      const ordered=async<T>(items:T[],work:(item:T,index:number,priority?:string)=>Promise<AnalysisResult>,stage='s'):Promise<AnalysisResult[]>=>{
        const sections=stage==='s',output:AnalysisResult[]=attempt?[]:new Array(items.length);let failure:unknown,failed=false;
        const remaining=new Set(items.keys());
        const collect=(i:number,result:AnalysisResult)=>{
          // Every guide has already been validated and committed in its own
          // journal. Revisions read those journals directly. Merges only use
          // evidence, while a single batch still publishes its full result.
          if(attempt)return;
          if(sections&&items.length>1&&result.guides){
            const {guides,...evidence}=result;
            output[i]=evidence;
          }else output[i]=result;
        };
        if((sections||plan==='outline-v5')&&resuming){
          // Resolve outstanding journal entries before dispatching any new paid step.
          for(let i=0;i<items.length;i+=8){
            check();
            const entries=await Promise.all(items.slice(i,i+8).map((_,k)=>this.options.storage.loadData(prefix(doc)+'v1-'+id+'-'+(sections?targets[i+k].key:stage+(i+k)))));
            for(const [k,entry] of entries.entries())if(record(entry)&&entry.state==='pending'){
              check();active++;try{collect(i+k,await work(items[i+k],i+k));remaining.delete(i+k);}finally{active--;}
            }
          }
        }
        let focus:ReadingFocus|undefined,preferred=preferredBatches([],id);
        const worker=async()=>{while(!failed&&remaining.size){
          const next=sections?options.focus?.():undefined;
          if(next!==focus){
            focus=next;preferred=preferredBatches(scheduled,id,focus);
            for(const group of [preferred.indices,preferred.neighbors])for(const i of group)if(!remaining.has(i))group.delete(i);
          }
          const index=preferred.indices.values().next().value??preferred.neighbors.values().next().value??remaining.values().next().value!;
          const priority=preferred.indices.delete(index)?preferred.label:preferred.neighbors.delete(index)?(native(doc)?'衔接相邻章节':'衔接相邻页段'):undefined;
          remaining.delete(index);active++;
          try{check();collect(index,await work(items[index],index,priority));}catch(e){if(!failed){failure=e;failed=true;}}finally{active--;}
        }};
        // Drain already launched work before releasing the writer lock. Never detach a paid request.
        await Promise.all(Array.from({length:Math.min(concurrency,items.length)},worker));
        if(failed)throw failure;check();return output;
      };
      let results=await ordered(targets,({batch,key,discussion},_i,priority)=>step(key,
        sectionInput(doc,unitCount,plan,batch,discussion),
        discussion?(discussion.lens==='explain'?'还原作者论证':'检验适用边界'):priority));
      // Guide-only runs never re-merge the book or alter the shared analysis.
      if(revision&&attempt){
        await verify();
        const {history,original}=revision;
        const next={...history,versions:[...history.versions,attempt],current:attempt.id,pending:null};
        const published=await this.readStudy(doc,original,next);check();
        const latest=await this.fresh(doc,{signal});check();
        if(!latest||latest.sha256!==doc.sha256||latest.digest!==doc.digest)throw Error('原文已变化，未切换导读。');
        const live=await guideContext();checkConnection();
        if(live.history.pending?.id!==attempt.id)throw Error('导读进度已变化，未切换版本。');
        await this.write(guideHistoryKey(original.jobId),next);
        options.onPublish?.(published);
        return original;
      }
      if(!job)throw invalid();
      for(let level=0;results.length>1;level++){
        const groups=mergeGroups(results,plan);
        if(plan==='outline-v5'){
          const next=groups.filter(group=>group.length>1).length;
          total=completed+next+planSize(groups.length,plan).total-groups.length;
        }
        results=await ordered(groups,(group,i)=>plan&&group.length===1?Promise.resolve(group[0]):step('m'+level+'-'+i,mergeAnalysisInput(doc.digest,unitCount,group,version(doc),plan)),'m'+level+'-');
      }
      await verify();const finalSource=await this.fresh(doc,{signal});check();
      if(!finalSource||finalSource.sha256!==doc.sha256||finalSource.digest!==doc.digest)throw Error('原件在分析期间发生变化，已保留分析记录，请重新准备。');
      job={...job,state:'complete',result:results[0]};await this.write(jobKey(id,doc),job);check();
      await this.publish(doc,id);check();return job;
    };
    return this.withWriter(doc,run);
  }
  private withWriter(doc:AnalysisDocument,run:()=>Promise<ReaderDocumentAnalysis>){
    if(this.options.withWriter)return this.options.withWriter(doc.workId+':'+doc.sourceDocumentId,run);
    if(!globalThis.navigator?.locks)throw Error('当前宿主缺少全文分析写入锁。');
    return navigator.locks.request((native(doc)?'hermes-article-analysis:':'hermes-pdf-analysis:')+doc.workId+':'+doc.sourceDocumentId,{ifAvailable:true},async lock=>{if(!lock)throw Error('另一个阅读窗口正在分析这份资料。');return run();});
  }
}
