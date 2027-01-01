import {bridgeSettingsPath} from '../work/destinations.ts';
import {hasVerifiedReadback} from '../work/plugin-storage.ts';
import type {ReaderAiTasks} from './ai-tasks.ts';
import {enqueueReaderWrite} from './write-queue.ts';
import {checkedWholeContext} from '../../scripts/reader-document-analysis.mjs';
import {readReadingModelCatalog} from './generation-catalog.ts';
import {BridgeError,checkedBridgeUrl,createBridgeClient,isValidDocumentRootId,catalogConfig,type CatalogConfig as Config,type BridgeConfig,type ReaderReviewRunInput,type ReaderReviewRunKey} from '../bridge.ts';
import {adoptionDigest as sha256Text} from '../work/answer-adoption.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderAiContextPort} from './ai-context.ts';
import {readerNoteId,type ReaderWorkspace} from './contracts.ts';
import {assertNoteWorkspace} from './note-selection.ts';
import {ReaderGenerationModelService} from './generation-model-service.ts';
import {parseReviewCards} from './review-cards.ts';
import {decodeReview,hermesTaskId,isRating,isStoredReady,matchesShelfReview,reviewAgentMatches,reviewUsesNotes,sameReviewChoice,
  type ReviewBinding,type ReviewCaptureOptions,type ReviewNotesBinding,type ReviewPort,type ReviewRating,type ReviewRun,
  type ReviewSelection,type ReviewVersion,type ShelfReview,type StoredReview} from './review-types.ts';
import {resumeStudy,StudyJournal} from './study-session.ts';
import {hash,label,operation,generationFailure,usesBridgeReceipt,readerRunSource,record,validateChoice,type WorkMapChoice} from './work-map-types.ts';

type Client=Pick<ReturnType<typeof createBridgeClient>,'mapAgents'|'startReviewRun'|'inspectReviewRun'>;
type Current=(()=>boolean)|undefined;
type CatalogRequirement=ReviewVersion|'work-preference';
interface Session {config:Config;pairing:string}
interface ReviewRuntime {controller:AbortController;queues:Map<string,Promise<void>>}
interface SelectedNotes extends ReviewNotesBinding {canonicalNotesDocumentId:string}
export interface ReviewServiceOptions {
  aiTasks?:ReaderAiTasks;
  storage:StoragePort;
  config:()=>Config;
  context:ReaderAiContextPort;
  checkWork:(workId:string)=>Promise<void>;
  workspace:(workId:string,sourceId:string,workspaceId:string,expectedOperationId?:string)=>Promise<ReaderWorkspace>;
  captureMaterial?:(workId:string,sourceId:string,pdf:boolean,query?:string)=>Promise<{title:string;text:string;documentContext?:string}>;
  captureNotes?:(workspace:ReaderWorkspace)=>Promise<string>;
  client?:(config:BridgeConfig,root:string)=>Client;
  withWriter?:<T>(scopeKey:string,run:()=>Promise<T>)=>Promise<T>;
}
const staleOperation=()=>Error('本篇复习任务已变化，请重新打开当前原文的复习');
const wrongNotes=()=>Error('本篇阅读笔记与当前项目、原文或阅读记录的绑定不符，请重新打开');
const versionOf=(run:Pick<StoredReview,'reviewVersion'>):ReviewVersion=>run.reviewVersion??1;
const updateBridge=(version:CatalogRequirement)=>{
  const unsupported=(message:string)=>new BridgeError(message,404,'reader_generation_unsupported');
  if(version==='work-preference')return unsupported('阅读模型需要支持导图版本 2 或题卡版本 4、5 的配套 Bridge，请更新后刷新目录');
  if(version===4)return unsupported('请更新配套 Bridge 以生成单选和简答题（复习版本 4），再刷新 Agent 目录');
  if(version===5)return unsupported('请更新配套 Bridge 以按原文和本篇阅读笔记生成短复习题（复习版本 5），再刷新 Agent 目录');
  return unsupported('请连接支持复习版本 '+version+' 的配套 Bridge，再核对原来的复习任务');
};
function visible({pairing:_,receipt:__,previousReady,...run}:StoredReview):ReviewRun {
  return structuredClone({...run,reviewVersion:versionOf(run),...(previousReady?{canRestore:true as const}:{})});
}
function runKey(run:StoredReview):ReaderReviewRunKey {
  const identity={operationId:run.operationId,sourceId:run.sourceId,sourceDigest:run.sourceDigest,agentId:run.agent.agentId,agentIdentity:run.agent.identity,...readerRunSource(run.agent)};
  if(reviewUsesNotes(run.reviewVersion)){
    if(!hash(run.notesDigest))throw wrongNotes();
    return {...identity,reviewVersion:run.reviewVersion,notesDigest:run.notesDigest};
  }
  return {...identity,reviewVersion:run.reviewVersion??1};
}
function rejectRun(run:StoredReview,issue:string):StoredReview {
  const {receipt:_,...base}=run;
  return {...base,state:'rejected',cards:[],ratings:[],issue};
}
function selectedNotes(workId:string,workspace:ReaderWorkspace):SelectedNotes {
  const {workspaceId,notesDocumentId:canonicalNotesDocumentId,sourceDocumentId:sourceId}=workspace;
  const notesDocumentId=readerNoteId(workspace);
  if(![workspaceId,canonicalNotesDocumentId,notesDocumentId].every(isValidDocumentRootId))throw wrongNotes();
  return {workId,sourceId,workspaceId,notesDocumentId,canonicalNotesDocumentId};
}
function checkBinding({workId,sourceId,workspaceId,operationId,kind}:ReviewBinding){
  if(![workId,sourceId,workspaceId].every(isValidDocumentRootId)||!operation(operationId)||
     !['document','epub','pdf'].includes(kind))throw staleOperation();
}

/** The local Work/article reservation is written before the only POST that may start a Hermes task. */
class ScopedReviews implements ReviewPort {
  private readonly models:ReaderGenerationModelService<Session>;
  constructor(private readonly options:ReviewServiceOptions,private readonly runtime:ReviewRuntime,private readonly notes?:SelectedNotes,private readonly pdf=false,private readonly saved?:ShelfReview){
    this.models=this.modelSettings(this.newVersion);
  }
  forMaterial(pdf:boolean):ReviewPort{return new ScopedReviews(this.options,this.runtime,this.notes,pdf);}
  forReading(workId:string,workspace:ReaderWorkspace,isCurrent?:Current){return this.selectReading(workId,workspace,isCurrent);}
  protected close(){this.runtime.controller.abort();}
  private get newVersion():4|5 {return this.notes?5:4;}
  private get linkedNotes(){return !!this.notes&&this.notes.notesDocumentId!==this.notes.canonicalNotesDocumentId;}
  private key(workId:string,sourceId:string){
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId))throw Error('项目或原文标识无效');
    if(this.notes&&(workId!==this.notes.workId||sourceId!==this.notes.sourceId))throw wrongNotes();
    if(this.notes&&this.linkedNotes)return (this.pdf?'reader-work-pdf-linked-note-review-v1-':'reader-work-linked-note-review-v1-')+workId+'-'+sourceId+'-'+this.notes.notesDocumentId;
    return (this.pdf?(this.notes?'reader-work-pdf-note-review-v1-':'reader-work-pdf-review-v1-'):(this.notes?'reader-work-note-review-v1-':'reader-work-review-v1-'))+workId+'-'+sourceId;
  }

  private current(isCurrent?:Current){
    if(this.runtime.controller.signal.aborted||isCurrent&&!isCurrent())throw Error('阅读资料或页面已切换，请重新打开本篇复习');
  }
  private async work(workId:string,isCurrent?:Current){
    this.current(isCurrent);
    if(!isValidDocumentRootId(workId))throw Error('项目标识无效');
    if(this.notes&&workId!==this.notes.workId)throw wrongNotes();
    await this.options.checkWork(workId);this.current(isCurrent);
  }
  private async scope(workId:string,sourceId:string,workspaceId?:string,isCurrent?:Current){
    if(!isValidDocumentRootId(sourceId))throw Error('原文标识无效');
    if(this.notes&&(sourceId!==this.notes.sourceId||workspaceId!==undefined&&workspaceId!==this.notes.workspaceId))throw wrongNotes();
    const id=workspaceId??this.notes?.workspaceId;
    if(id!==undefined&&!isValidDocumentRootId(id))throw Error('阅读记录标识无效');
    await this.work(workId,isCurrent);
    // For combined review, make the active native note binding the final asynchronous scope check.
    if(this.notes){await this.options.context.revalidate(workId,sourceId);this.current(isCurrent);}
    let workspace:ReaderWorkspace|undefined;
    if(id!==undefined){
      workspace=await this.options.workspace(workId,sourceId,id,this.saved?.operationId);this.current(isCurrent);
      if(workspace.workspaceId!==id||workspace.sourceDocumentId!==sourceId||workspace.state!=='ready')throw Error('原生阅读记录与当前项目或原文不符');
      if(this.saved&&readerNoteId(workspace)!==(this.saved.notesDocumentId??this.saved.studyNotesDocumentId))throw wrongNotes();
      if(this.notes){
        const selected=readerNoteId(workspace),reserved=[workId,sourceId,id,workspace.containerId,workspace.outlineMapDocumentId];
        if(workspace.notesDocumentId!==this.notes.canonicalNotesDocumentId||selected!==this.notes.notesDocumentId||
            reserved.includes(selected)||reserved.includes(workspace.notesDocumentId))throw wrongNotes();
      }
    }
    if(!this.notes){await this.options.context.revalidate(workId,sourceId);this.current(isCurrent);}
    return workspace;
  }

  private async notesText(workspace:ReaderWorkspace|undefined,isCurrent?:Current){
    this.current(isCurrent);
    if(!workspace||!this.notes||readerNoteId(workspace)!==this.notes.notesDocumentId||workspace.notesDocumentId!==this.notes.canonicalNotesDocumentId)throw wrongNotes();
    if(!this.options.captureNotes)throw Error('当前宿主无法读取本篇阅读笔记，请重新打开或选择仅原文');
    const text=await this.options.captureNotes(workspace);this.current(isCurrent);
    if(typeof text!=='string')throw Error('本篇阅读笔记正文格式无法核验');
    if(text.length>30000)throw Error('本篇阅读笔记超出 30000 字符上限');
    if(/[\p{Cs}\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(text))throw Error('本篇阅读笔记正文格式无法核验');
    return text.trim()?text:'';
  }
  protected async selectReading(workId:string,workspace:ReaderWorkspace,isCurrent?:Current):Promise<ReviewSelection>{
    this.current(isCurrent);
    const {workspaceId,sourceDocumentId:sourceId}=workspace;
    const mixed=new ScopedReviews(this.options,this.runtime,selectedNotes(workId,workspace),this.pdf);
    const native=await mixed.scope(workId,sourceId,workspaceId,isCurrent);
    const saved=await mixed.entry(workId,sourceId);this.current(isCurrent);
    // Existing mixed cards and pending receipts can open without reading the notes body again.
    if(saved){this.options.aiTasks?.review(saved,this.pdf);return {service:mixed,includesNotes:true,saved:visible(saved)};}
    const text=await mixed.notesText(native,isCurrent);
    await mixed.scope(workId,sourceId,workspaceId,isCurrent);
    const latest=await mixed.entry(workId,sourceId);this.current(isCurrent);
    if(text||latest)return {service:mixed,includesNotes:true,saved:latest?visible(latest):null};
    const article=await this.entry(workId,sourceId);this.current(isCurrent);
    if(article&&article.workspaceId!==workspaceId)throw staleOperation();
    return {service:this,includesNotes:false,saved:article?visible(article):null};
  }
  private async session():Promise<Session>{
    this.current();const config=catalogConfig(this.options.config());
    if(!config.capabilityToken)throw new BridgeError('请先在「'+bridgeSettingsPath+'」中配对 Bridge',401,'reader_bridge_unpaired');
    return {config,pairing:await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken)};
  }
  private assertSession(s:Session,isCurrent?:Current){
    this.current(isCurrent);const now=this.options.config();
    if(checkedBridgeUrl(now.bridgeUrl)!==s.config.bridgeUrl||now.capabilityToken!==s.config.capabilityToken)throw Error('Bridge 配对已变化，请恢复原连接后核对本篇复习任务');
  }
  private async request(workId:string,s:Session,version:CatalogRequirement,timeout:number,run:(client:Client)=>Promise<unknown>){
    this.assertSession(s);
    try{
      const signal=AbortSignal.any([this.runtime.controller.signal,AbortSignal.timeout(timeout)]);
      const client=(this.options.client??createBridgeClient)({...s.config,signal},workId);
      const envelope=await run(client);this.assertSession(s);
      if(!record(envelope)||!record(envelope.data))throw Error('复习任务的 Bridge 响应格式无效');
      return envelope.data;
    }catch(error){
      this.assertSession(s);
      if(error instanceof BridgeError){
        if(error.code==='not_found'||error.status===404&&!error.code)throw updateBridge(version);
        if(error.code==='reader_map_unconfigured')throw new BridgeError('请在「阅读模型」中选择可用的模型',error.status,error.code);
      }
      throw error;
    }
  }
  private async catalog(workId:string,s:Session,version:CatalogRequirement,details=false,codex=false,signal?:AbortSignal){
    const data=await this.request(workId,s,version,20000,c=>c.mapAgents(details,codex,signal));
    const versions=data.reviewVersions;
    const reviews=Array.isArray(versions)&&versions.length<=32?versions:[];
    const supported=version==='work-preference'?
      reviews.includes(4)||reviews.includes(5)||Array.isArray(data.qualityVersions)&&data.qualityVersions.includes(2):
      reviews.includes(version);
    if(!supported)throw updateBridge(version);
    return readReadingModelCatalog(data);
  }
  private async confirmAgent(workId:string,s:Session,agent:WorkMapChoice,version:CatalogRequirement){
    const live=(await this.catalog(workId,s,version,false,agent.connectionId==='reader-codex')).agents.find(a=>sameReviewChoice(a,agent));
    if(!live)throw Error('所选阅读模型当前不可用，请刷新目录后重新选择');
    return live;
  }
  protected modelSettings(version:CatalogRequirement){
    return new ReaderGenerationModelService<Session>({
      storage:this.options.storage,work:id=>this.work(id),session:()=>this.session(),assertSession:s=>this.assertSession(s),
      catalog:(id,s,details,codex,signal)=>this.catalog(id,s,version,details,codex,signal),withWriter:this.options.withWriter,
    });
  }
  agents(workId:string){return this.models.agents(workId);}
  modelCatalog(workId:string){return this.models.modelCatalog(workId);}
  agentPreference(workId:string){return this.models.agentPreference(workId);}
  preferredAgent(workId:string){return this.models.preferredAgent(workId);}
  setPreferredAgent(workId:string,agent:WorkMapChoice,isCurrent?:Current){return this.models.setPreferredAgent(workId,agent,isCurrent);}

  private async entry(workId:string,sourceId:string){
    const run=decodeReview(await this.options.storage.loadData(this.key(workId,sourceId)),workId,sourceId,this.notes);
    if(this.saved&&(!run||!matchesShelfReview(this.saved,run)))throw staleOperation();
    return run;
  }
  private async expected(workId:string,sourceId:string,id:string){
    if(!operation(id))throw staleOperation();
    const run=await this.entry(workId,sourceId);if(!run||run.operationId!==id)throw staleOperation();return run;
  }
  async read(workId:string,sourceId:string){
    const run=await this.entry(workId,sourceId);
    await this.scope(workId,sourceId,run?.workspaceId);
    if(run&&!this.saved)this.options.aiTasks?.review(run,this.pdf);
    return run?visible(run):null;
  }

  private async savedWorkspace(binding:ReviewBinding,isCurrent?:Current) {
    this.current(isCurrent);checkBinding(binding);
    const {workId,sourceId,workspaceId,operationId}=binding;
    const workspace=await this.options.workspace(workId,sourceId,workspaceId,operationId);
    this.current(isCurrent);
    if(workspace.workspaceId!==workspaceId||workspace.sourceDocumentId!==sourceId||workspace.state!=='ready')throw staleOperation();
    return workspace;
  }
  private async summary(binding:ReviewBinding,workspace:ReaderWorkspace,isCurrent?:Current):Promise<ShelfReview|null> {
    const {workId,sourceId,workspaceId,operationId,kind}=binding;
    const run=await this.entry(workId,sourceId);this.current(isCurrent);
    if(!run||!isStoredReady(run))return null;
    if(run.workspaceId!==workspaceId)throw staleOperation();
    const saved=await new StudyJournal(this.options.storage,workId,workspace,run).load();
    const study=saved&&resumeStudy(saved,run);
    const total=run.cards.length,known=run.ratings.filter(r=>r==='known').length,again=run.ratings.filter(r=>r==='again').length;
    const answered=known+again;
    // A repeat preserves the old grades until the reader confirms each new one.
    const pending=study&&study.mode!=='new'?study.indices.length-study.position:total-answered;
    const hasDraft=!!(study?.draft||study?.revealed);
    return {workId,sourceId,workspaceId,operationId,kind,reviewOperationId:run.operationId,reviewVersion:versionOf(run),
      ...(run.notesDocumentId?{notesDocumentId:run.notesDocumentId}:{studyNotesDocumentId:readerNoteId(workspace)}),
      generatedAt:run.generatedBy.generatedAt,total,known,again,answered,pending,hasDraft,
      status:pending===0?'completed':answered||hasDraft?'in-progress':'unstarted'};
  }
  /** A shelf read never resolves model preferences, registers an AI task or opens either body. */
  async savedReviews(binding:ReviewBinding,isCurrent?:Current):Promise<{reviews:ShelfReview[];unavailable:boolean}> {
    const reviews:ShelfReview[]=[];
    let workspace:ReaderWorkspace;
    try{workspace=await this.savedWorkspace(binding,isCurrent);}
    catch{this.current(isCurrent);return {reviews,unavailable:true};}
    const results=await Promise.allSettled([false,true].map(async combined=>{
      const notes=combined?selectedNotes(binding.workId,workspace):undefined;
      return new ScopedReviews(this.options,this.runtime,notes,binding.kind==='pdf').summary(binding,workspace,isCurrent);
    }));
    this.current(isCurrent);
    for(const result of results)if(result.status==='fulfilled'&&result.value)reviews.push(result.value);
    return {reviews,unavailable:results.some(result=>result.status==='rejected')};
  }
  private savedScope(review:ShelfReview,workspace:ReaderWorkspace) {
    checkBinding(review);
    if(workspace.workspaceId!==review.workspaceId||workspace.sourceDocumentId!==review.sourceId||
       reviewUsesNotes(review.reviewVersion)!==(review.notesDocumentId!==undefined))throw staleOperation();
    if(readerNoteId(workspace)!==(review.notesDocumentId??review.studyNotesDocumentId))throw wrongNotes();
    const notes=review.notesDocumentId?selectedNotes(review.workId,workspace):undefined;
    return new ScopedReviews(this.options,this.runtime,notes,review.kind==='pdf',{...review});
  }
  async validateSaved(review:ShelfReview,isCurrent?:Current):Promise<void> {
    const workspace=await this.savedWorkspace(review,isCurrent);
    await this.savedScope(review,workspace).expected(review.workId,review.sourceId,review.reviewOperationId);
    this.current(isCurrent);
  }
  /** Only the explicit open verifies the material against the stored digests. No generation or receipt lookup. */
  async resumeSaved(review:ShelfReview,workspace:ReaderWorkspace,isCurrent?:Current):Promise<ReviewSelection> {
    this.current(isCurrent);
    const service=this.savedScope(review,workspace);
    const {workId,sourceId,workspaceId,reviewOperationId}=review;
    const original=await service.expected(workId,sourceId,reviewOperationId);
    const native=await service.scope(workId,sourceId,workspaceId,isCurrent);
    assertNoteWorkspace(workspace,native!);
    const notes=service.notes?await service.notesText(native,isCurrent):undefined;
    if(notes!==undefined&&await sha256Text(notes)!==original.notesDigest)throw Error('阅读笔记已变化，请从当前原文核对复习范围。');
    this.current(isCurrent);
    const source=await service.snapshot(workId,sourceId,versionOf(original),notes);
    if(source.digest!==original.sourceDigest)throw Error('原文已变化，请从当前资料核对复习范围。');
    assertNoteWorkspace(workspace,(await service.scope(workId,sourceId,workspaceId,isCurrent))!);
    const latest=await service.expected(workId,sourceId,reviewOperationId);this.current(isCurrent);
    if(latest.sourceDigest!==original.sourceDigest||latest.notesDigest!==original.notesDigest)throw staleOperation();
    return {service,includesNotes:!!service.notes,saved:visible(latest)};
  }

  private async write(workId:string,sourceId:string,run:StoredReview|null){
    const key=this.key(workId,sourceId),value={schemaVersion:1,workId,sourceId,run};
    const checked=decodeReview(value,workId,sourceId,this.notes);
    await this.options.storage.saveData(key,value);
    if(hasVerifiedReadback(this.options.storage))return;
    const stored=await this.options.storage.loadData(key);
    if(!record(stored)||JSON.stringify(decodeReview(stored,workId,sourceId,this.notes))!==JSON.stringify(checked))throw Error('本篇复习记录写后核验失败，请重新打开核对');
  }
  private async lock<T>(key:string,run:()=>Promise<T>):Promise<T>{
    if(this.options.withWriter)return this.options.withWriter(key,run);
    if(!globalThis.navigator?.locks)throw Error('当前宿主缺少复习进度写入锁');
    return navigator.locks.request('hermes-'+key,{ifAvailable:true},async lock=>{
      if(!lock)throw Error('另一窗口正在更改本篇复习，请稍后再试');return run();
    });
  }
  private change<T>(workId:string,sourceId:string,run:()=>Promise<T>):Promise<T>{
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId))return Promise.reject(Error('项目或原文标识无效'));
    return this.changeKey(this.key(workId,sourceId),run);
  }
  private changeKey<T>(key:string,run:()=>Promise<T>):Promise<T>{
    return enqueueReaderWrite(this.runtime.queues,key,()=>this.lock(key,run));
  }
  private async update(previous:StoredReview,updated:StoredReview,check:()=>void){
    check();await this.write(previous.workId,previous.sourceId,updated);
    try{check();}catch(error){await this.write(previous.workId,previous.sourceId,previous);throw error;}
    return visible(updated);
  }
  private async snapshot(workId:string,sourceId:string,version?:ReviewVersion,query?:string){
    if(this.options.captureMaterial&&(version===undefined||version===6||version===7)){
      const material=await this.options.captureMaterial(workId,sourceId,this.pdf,query);
      if(!label(material.title)||!material.text.trim()||material.text.length>60000)throw Error('复习材料未完整准备');
      if(material.documentContext!==undefined)checkedWholeContext(material.documentContext);
      if((version===6||version===7)&&material.documentContext===undefined)throw Error('原全文分析已变化，请重新准备资料');
      return {...material,digest:await sha256Text(material.documentContext===undefined?material.text:JSON.stringify([material.text,material.documentContext]))};
    }
    const source=await this.options.context.capture(workId,sourceId,'document');
    if(source.kind!=='document'||source.documentId!==sourceId||!label(source.title)||!hash(source.digest)||typeof source.text!=='string'||
      !source.text.trim()||source.text.length>60000||await sha256Text(source.text)!==source.digest)throw Error('当前原文没有可核验的全文快照');
    return {...source,digest:source.digest,documentContext:undefined as string|undefined};
  }

  async generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options:ReviewCaptureOptions={}){
    const {workspaceId,sourceDocumentId:sourceId}=workspace,{isCurrent,replaceOperationId}=options;
    const progress=(phase:Parameters<NonNullable<ReviewCaptureOptions['onProgress']>>[0])=>{try{options.onProgress?.(phase);}catch{/* A view cannot interrupt an accepted operation. */}};
    progress('model');
    if(this.notes&&(workspaceId!==this.notes.workspaceId||workspace.notesDocumentId!==this.notes.canonicalNotesDocumentId||
        readerNoteId(workspace)!==this.notes.notesDocumentId||sourceId!==this.notes.sourceId))throw wrongNotes();
    await this.work(workId,isCurrent);
    const s=await this.session(),offered=validateChoice(agent);
    const check=()=>this.assertSession(s,isCurrent);check();
    await this.models.checkGeneration(workId,s,agent);check();
    const choice=await this.confirmAgent(workId,s,offered,this.newVersion);check();
    const submission=await this.change(workId,sourceId,async()=>{
      check();const previous=await this.entry(workId,sourceId);
      if(replaceOperationId===undefined){
        if(previous)throw Error('本篇已有复习记录，请继续复习、核对任务或明确重新生成');
      }else if(!operation(replaceOperationId)||!previous||previous.operationId!==replaceOperationId||previous.workspaceId!==workspaceId)throw staleOperation();
      let native=await this.scope(workId,sourceId,workspaceId,isCurrent);check();
      progress('material');await options.beforeCapture?.();check();let source=await this.snapshot(workId,sourceId);check();
      let notesText:string|undefined;
      let notesFields:Pick<StoredReview,'notesDocumentId'|'notesDigest'>={};
      if(this.notes){
        notesText=await this.notesText(native,isCurrent);
        if(!notesText)throw Error('本篇阅读笔记已清空，请返回后选择仅原文，或写下笔记再生成');
        notesFields={notesDocumentId:this.notes.notesDocumentId,notesDigest:await sha256Text(notesText)};
        source=await this.snapshot(workId,sourceId,undefined,notesText);check();
        // Recheck the actual Work binding after the snapshots and immediately before reserving.
        native=await this.scope(workId,sourceId,workspaceId,isCurrent);check();
      }
      const generationVersion:ReviewVersion=source.documentContext?(this.notes?7:6):this.newVersion;
      await this.confirmAgent(workId,s,choice,generationVersion);check();
      const previousReady=previous&&isStoredReady(previous)?previous:previous?.previousReady;
      const run:StoredReview={workId,sourceId,workspaceId,sourceTitle:source.title,sourceDigest:source.digest,operationId:crypto.randomUUID(),reviewVersion:generationVersion,...notesFields,
        agent:choice,pairing:s.pairing,state:'pending',cards:[],ratings:[],...(previousReady?{previousReady}:{})};
      await this.write(workId,sourceId,run);
      try{
        check();await this.confirmAgent(workId,s,choice,generationVersion);check();
        const key=runKey(run),article={sourceTitle:source.title,text:source.text,...(source.documentContext?{documentContext:source.documentContext}:{})};
        let input:ReaderReviewRunInput;
        if(key.notesDigest!==undefined){
          // The directory lookup and reservation may outlive the selected note.
          if(this.linkedNotes)native=await this.scope(workId,sourceId,workspaceId,isCurrent);
          else await this.options.context.revalidate(workId,sourceId);
          check();
          if(notesText===undefined||await this.notesText(native,isCurrent)!==notesText)throw Error('本篇阅读笔记已变化，请重新确认后生成');
          const articleNow=await this.snapshot(workId,sourceId,generationVersion,notesText);check();
          if(articleNow.digest!==run.sourceDigest)throw Error('读取本篇阅读笔记期间原文已变化，请重新确认后生成');
          input={...key,...article,notesText};
        }else input={...key,...article};
        return await this.models.dispatch(workId,s,agent,async()=>{
          await this.scope(workId,sourceId,workspaceId,isCurrent);
          check();const response=this.request(workId,s,generationVersion,210000,c=>c.startReviewRun(input));progress('request');
          // Keep the reservation after dispatch, even if the HTTP acknowledgement is lost.
          void response.catch(()=>{});return {run,response};
        });
      }catch(error){await this.write(workId,sourceId,previous);throw error;}
    });
    const {run,response}=submission,tasks=this.options.aiTasks;
    tasks?.review(run,this.pdf,'request');
    try{
      const result=await this.receive(run,s,response,isCurrent,false,()=>{
        tasks?.review(run,this.pdf,'validate');progress('validate');
      });
      tasks?.review(result,this.pdf,'received');return result;
    }catch(error){tasks?.review(run,this.pdf,'received');throw error;}
  }
  async inspect(workId:string,sourceId:string,id:string,isCurrent?:Current){
    this.current(isCurrent);const run=await this.expected(workId,sourceId,id);
    await this.scope(workId,sourceId,run.workspaceId,isCurrent);
    if(run.state!=='pending')return visible(run);
    const s=await this.session();if(s.pairing!==run.pairing)throw Error('请恢复发起复习时的 Bridge 配对后再核对任务');
    const version=versionOf(run);
    if(!usesBridgeReceipt(run.agent))await this.confirmAgent(workId,s,run.agent,version);
    if(this.notes)await this.scope(workId,sourceId,run.workspaceId,isCurrent);
    this.assertSession(s,isCurrent);
    const response=this.request(workId,s,version,30000,c=>c.inspectReviewRun(runKey(run))).catch(async error=>{
      // API inspection normally needs only the original receipt. Older Bridges reject an unknown version before looking it up.
      if(run.agent.connectionId==='reader-model-api'&&(version===4||version===5)&&error instanceof BridgeError&&error.code==='reader_map_invalid'){
        await this.catalog(workId,s,version);
      }
      throw error;
    });
    const result=await this.receive(run,s,response,isCurrent,true);
    this.options.aiTasks?.review(result,this.pdf);return result;
  }
  private async receive(run:StoredReview,s:Session,response:Promise<Record<string,unknown>>,isCurrent:Current,inspecting=false,validating?:()=>void){
    let outcome:Record<string,unknown>|string;
    try{outcome=await response;}
    catch(error){
      if(!(error instanceof BridgeError))throw error;
      if(usesBridgeReceipt(run.agent)){
        const issue=generationFailure(run.agent,error.code);if(!issue)throw error;
        outcome=issue;
      }else if(error.code==='reader_map_task_failed')outcome='Hermes 未完成这次复习任务，可以重新生成。';
      else if(inspecting&&error.code==='reader_map_not_found')outcome='Bridge 未找到此次复习任务，可以重新生成。';
      else throw error;
    }
    const check=()=>this.assertSession(s,isCurrent);check();
    if(typeof outcome!=='string'&&outcome.state==='complete')validating?.();
    return this.change(run.workId,run.sourceId,async()=>{
      check();const latest=await this.expected(run.workId,run.sourceId,run.operationId);
      if(versionOf(latest)!==versionOf(run)||latest.workspaceId!==run.workspaceId||latest.sourceDigest!==run.sourceDigest||
        latest.notesDocumentId!==run.notesDocumentId||latest.notesDigest!==run.notesDigest||latest.pairing!==s.pairing||!sameReviewChoice(latest.agent,run.agent))throw staleOperation();
      // Stateless model runs use the paired Bridge receipt. A2A runs also require the original live Agent.
      if(latest.state==='pending'&&!usesBridgeReceipt(latest.agent)){await this.confirmAgent(run.workId,s,run.agent,versionOf(run));check();}
      const native=await this.scope(run.workId,run.sourceId,run.workspaceId,isCurrent);check();
      if(latest.state!=='pending')return visible(latest);
      const next=typeof outcome==='string'?rejectRun(latest,outcome):await this.checkedResult(latest,outcome,native,isCurrent);
      // A completed reply rereads both documents, including when a changed digest rejects the deck.
      if(reviewUsesNotes(run.reviewVersion)&&typeof outcome!=='string'&&outcome.state==='complete')await this.scope(run.workId,run.sourceId,run.workspaceId,isCurrent);
      check();return next===latest?visible(latest):this.update(latest,next,check);
    });
  }
  private async checkedResult(run:StoredReview,r:Record<string,unknown>,native:ReaderWorkspace|undefined,isCurrent:Current):Promise<StoredReview>{
    if((reviewUsesNotes(run.reviewVersion)?r.notesDigest!==run.notesDigest:Object.hasOwn(r,'notesDigest'))||Object.hasOwn(r,'notesText')||Object.hasOwn(r,'notesDocumentId'))throw Error('返回的复习任务与此次授权的笔记范围或摘要不符');
    if(r.reviewVersion!==versionOf(run)||r.operationId!==run.operationId||r.workId!==run.workId||r.sourceId!==run.sourceId||r.sourceDigest!==run.sourceDigest||
      r.agentIdentity!==run.agent.identity||!reviewAgentMatches(r.agent,run.agent)||Object.hasOwn(r,'connectionId')&&r.connectionId!==run.agent.connectionId||!hermesTaskId(r.contextId)||r.taskId!==null&&!hermesTaskId(r.taskId)||
      run.receipt&&(r.contextId!==run.receipt.contextId||r.taskId&&run.receipt.taskId&&r.taskId!==run.receipt.taskId))throw Error('返回的复习任务与原请求、生成来源或回执身份不符');
    if(r.state==='pending'){
      const taskId=run.receipt?.taskId??r.taskId;
      if(run.receipt?.taskId===taskId)return run;
      return {...run,receipt:{contextId:r.contextId,taskId}};
    }
    if(r.state!=='complete'||!hermesTaskId(r.taskId)||!label(r.generatedAt,64)||!Number.isFinite(Date.parse(r.generatedAt))||typeof r.output!=='string')throw Error('复习任务的完成记录或输出无法核验');
    let notesText:string|undefined;
    if(reviewUsesNotes(run.reviewVersion)){
      notesText=await this.notesText(native,isCurrent);
      if(!notesText||await sha256Text(notesText)!==run.notesDigest)return rejectRun(run,'生成期间本篇阅读笔记已变化，请根据当前笔记重新生成。');
    }
    const source=await this.snapshot(run.workId,run.sourceId,versionOf(run),notesText);
    if(source.digest!==run.sourceDigest)return rejectRun(run,'生成期间原文已变化，请根据当前正文重新生成。');
    let cards;
    try{cards=parseReviewCards(r.output,source.text,versionOf(run),notesText);}
    catch(error){return rejectRun(run,error instanceof Error&&label(error.message,512)?error.message:'复习卡内容未通过原文核验，请重新生成。');}
    const {receipt:_,previousReady:__,...base}=run,{agentId,profile,connectionId,installId}=run.agent;
    return {...base,state:'ready',cards,ratings:cards.map(()=>null),generatedBy:{agent:{agentId,profile,connectionId,installId},
      runId:r.taskId,originChatId:r.contextId,generatedAt:r.generatedAt}};
  }
  async rate(workId:string,sourceId:string,id:string,index:number,rating:ReviewRating,isCurrent?:Current,expectedRating?:ReviewRating|null){
    this.current(isCurrent);
    if(!Number.isSafeInteger(index)||index<0||!isRating(rating)||expectedRating!==undefined&&expectedRating!==null&&!isRating(expectedRating))throw Error('复习卡位置或自评无效');
    return this.change(workId,sourceId,async()=>{
      this.current(isCurrent);const latest=await this.expected(workId,sourceId,id);
      await this.scope(workId,sourceId,latest.workspaceId,isCurrent);
      if(latest.state!=='ready'||index>=latest.cards.length)throw Error('该任务没有这张可复习的卡片');
      const before=latest.ratings[index];
      if(before===rating||expectedRating!==undefined&&before!==expectedRating||before==='known'&&expectedRating!=='known')return visible(latest);
      const ratings=latest.ratings.slice();ratings[index]=rating;
      return this.update(latest,{...latest,ratings},()=>this.current(isCurrent));
    });
  }
  async restore(workId:string,sourceId:string,id:string,isCurrent?:Current){
    return this.change(workId,sourceId,async()=>{
      this.current(isCurrent);const latest=await this.expected(workId,sourceId,id);
      await this.scope(workId,sourceId,latest.workspaceId,isCurrent);
      if(latest.state==='ready'||!latest.previousReady)throw Error('本篇复习没有可恢复的上一套卡片');
      const result=await this.update(latest,latest.previousReady,()=>this.current(isCurrent));
      this.options.aiTasks?.review(result,this.pdf);return result;
    });
  }
}

export class ReviewService extends ScopedReviews {
  private readonly settings=this.modelSettings('work-preference');
  constructor(options:ReviewServiceOptions){super(options,{controller:new AbortController(),queues:new Map()});}
  generationSettings(){return this.settings;}
  forReading(workId:string,workspace:ReaderWorkspace,isCurrent?:Current){return this.selectReading(workId,workspace,isCurrent);}
  dispose(){this.close();}
}
