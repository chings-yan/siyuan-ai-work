import {bridgeSettingsPath} from '../work/destinations.ts';
import {hasVerifiedReadback} from '../work/plugin-storage.ts';
import type {ReaderAiTasks} from './ai-tasks.ts';
import {enqueueReaderWrite} from './write-queue.ts';
import type {ReaderPdfWhole} from './pdf-whole.ts';
import {checkedPdfPageSpans,mapPassages} from '../../scripts/reader-map-passages.mjs';
import type {ReaderPdfTextService} from './pdf-text.ts';
import {readReadingModelCatalog} from './generation-catalog.ts';
import {BridgeError,checkedBridgeUrl,createBridgeClient,isValidDocumentRootId,catalogConfig,type CatalogConfig as Config,type BridgeConfig,type ReaderMapRunKey} from '../bridge.ts';
import {adoptionDigest as sha256Text} from '../work/answer-adoption.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderAiContextPort} from './ai-context.ts';
import type {ReaderMapScope,ReaderWorkspace} from './contracts.ts';
import {checkedMapScope,fullMapScope,sameMapScope,type MapSourceSnapshot,type WorkMapSourceInput} from './map-scope.ts';
import {ReaderGenerationModelService,sameGenerationChoice} from './generation-model-service.ts';
import {isMapQualityIssue,MapQualityError,readQualityTree} from './map-quality.ts';
import {generationAgentMatches,generationReceiptId,hash,isGenerationFailure,label,operation,readGeneratedTree,generationFailure,usesBridgeReceipt,readerRunSource,record,validateChoice,validateWorkMapPreview,type GenerationReceipt,type WorkMapArchive,type WorkMapCaptureOptions,type WorkMapChoice,type WorkMapDraft,type WorkMapPort} from './work-map-types.ts';

type Client=Pick<ReturnType<typeof createBridgeClient>,'mapAgents'|'startMapRun'|'inspectMapRun'>&Partial<Pick<ReturnType<typeof createBridgeClient>,'documentAgents'>>;
interface Options {
  aiTasks?:ReaderAiTasks;
  wholePdf?:()=>ReaderPdfWhole|undefined;storage:StoragePort;config:()=>Config;context:ReaderAiContextPort;pdfContext?:Pick<ReaderPdfTextService,'capture'>;archive:WorkMapArchive;
  checkWork:(workId:string)=>Promise<void>;
  workspace:(workId:string,sourceId:string,workspaceId:string)=>Promise<ReaderWorkspace>;
  client?:(config:BridgeConfig,root:string)=>Client;
  withWriter?:<T>(workId:string,run:()=>Promise<T>)=>Promise<T>;
}
interface Entry extends WorkMapDraft {sourceDigest:string;pairing:string;scopeDigest?:string;pdfPagesDigest?:string;focusDigest?:string;apiReceipt?:GenerationReceipt}
interface Session {config:Config;pairing:string}
type RunOutcome=Pick<WorkMapDraft,'state'|'preview'|'issue'>;
const key=(workId:string)=>'reader-work-map-draft-v1-'+workId;
const publicDraft=({sourceDigest,pairing,focusDigest,apiReceipt,scopeDigest,pdfPagesDigest,...draft}:Entry):WorkMapDraft=>structuredClone(draft);
const owns=(entry:Entry|null,id:string):entry is Entry=>entry!==null&&entry.operationId===id;
const sameAgent=(a:WorkMapChoice,b:WorkMapChoice)=>a.agentId===b.agentId&&a.profile===b.profile&&a.identity===b.identity&&a.connectionId===b.connectionId&&a.installId===b.installId&&a.name===b.name;
const sameRun=(entry:Entry|null,run:Entry):entry is Entry=>owns(entry,run.operationId)&&entry.workId===run.workId&&entry.workspaceId===run.workspaceId&&entry.sourceDocumentId===run.sourceDocumentId&&
  entry.sourceDigest===run.sourceDigest&&entry.scopeDigest===run.scopeDigest&&entry.pdfPagesDigest===run.pdfPagesDigest&&entry.pairing===run.pairing&&entry.qualityVersion===run.qualityVersion&&entry.focusDigest===run.focusDigest&&sameAgent(entry.agent,run.agent);
const scopeDigest=(sourceId:string,digest:string,scope:ReaderMapScope)=>sha256Text(JSON.stringify([sourceId,digest,checkedMapScope(scope,sourceId)]));
function envelope(v:unknown):Record<string,unknown>{
  if(!record(v)||!record(v.data))throw Error('配套 Bridge 的 AI 导图响应无效，请核对版本');
  return v.data;
}
function checkedReceipt(previous:GenerationReceipt|undefined,next:GenerationReceipt):GenerationReceipt {
  if(previous&&(previous.contextId!==next.contextId||previous.taskId&&next.taskId&&previous.taskId!==next.taskId))
    throw Error('导图结果的回执与原请求不符，请核对原任务');
  return {contextId:next.contextId,taskId:next.taskId??previous?.taskId??null};
}
function normalizedFocus(value:unknown):string|null {
  if(typeof value!=='string'||/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cs}]/u.test(value))return null;
  const focus=value.trim();
  return focus.length<=400?focus:null;
}
async function decode(v:unknown,workId:string):Promise<Entry|null>{
  if(v===undefined||v==='')return null;
  const invalid=()=>Error('此项目的导图草稿损坏，已停止写入');
  if(!record(v)||v.schemaVersion!==1||v.workId!==workId||!Object.hasOwn(v,'draft'))throw invalid();
  if(v.draft===null)return null;
  const d=v.draft;
  if(!record(d)||Object.hasOwn(d,'previewUnavailable')||d.workId!==workId||!operation(d.operationId)||!isValidDocumentRootId(d.sourceDocumentId)||!isValidDocumentRootId(d.workspaceId)||
     !label(d.sourceTitle)||!hash(d.sourceDigest)||typeof d.pairing!=='string'||!/^bridge:[a-f0-9]{64}$/.test(d.pairing)||!['pending','preview','rejected'].includes(String(d.state)))throw invalid();
  const scope=Object.hasOwn(d,'scope')?checkedMapScope(d.scope,d.sourceDocumentId):undefined;
  if(scope?(d.qualityVersion!==2||!hash(d.scopeDigest)||await scopeDigest(d.sourceDocumentId,d.sourceDigest,scope)!==d.scopeDigest):Object.hasOwn(d,'scopeDigest'))throw invalid();
  if((scope?.kind==='pdf-pages'||scope?.kind==='pdf-document')?!hash(d.pdfPagesDigest):Object.hasOwn(d,'pdfPagesDigest'))throw invalid();
  if(Object.hasOwn(d,'qualityVersion')){
    if(d.qualityVersion!==2||typeof d.focus!=='string'||normalizedFocus(d.focus)!==d.focus||!hash(d.focusDigest)||await sha256Text(d.focus)!==d.focusDigest)throw invalid();
  }else if(Object.hasOwn(d,'focus')||Object.hasOwn(d,'focusDigest')||d.state==='rejected')throw invalid();
  const agent=validateChoice(d.agent);
  if(Object.hasOwn(d,'apiReceipt')){
    const receipt=d.apiReceipt;
    if(!usesBridgeReceipt(agent)||d.state!=='pending'||!record(receipt)||Object.keys(receipt).length!==2||
      !generationReceiptId(receipt.contextId)||receipt.taskId!==null&&!generationReceiptId(receipt.taskId))throw invalid();
  }
  if(d.state==='rejected'?!(isMapQualityIssue(d.issue)||isGenerationFailure(agent,d.issue)):Object.hasOwn(d,'issue'))throw invalid();
  if(Object.hasOwn(d,'savePending')&&(d.savePending!==true||d.state!=='preview'))throw invalid();
  if(d.state==='preview'){
    const p=validateWorkMapPreview(d.preview);
    if(p.operationId!==d.operationId||p.workId!==workId||p.workspaceId!==d.workspaceId||p.sourceDocumentId!==d.sourceDocumentId||
       p.sourceSnapshotDigest!==d.sourceDigest||p.sourceTitle!==d.sourceTitle||p.agentIdentity!==agent.identity||!sameMapScope(scope,p.scope)||
       !generationAgentMatches(p.generatedBy.agent,agent)||
       p.quality?.version!==d.qualityVersion||p.quality?.focus!==d.focus)throw invalid();
  }else if(Object.hasOwn(d,'preview'))throw invalid();
  return structuredClone(d) as unknown as Entry;
}

/** One local preview per Work. Each accepted save creates an independent immutable native map. */
export class WorkMapService implements WorkMapPort {
  private readonly models:ReaderGenerationModelService<Session>;
  private readonly queues=new Map<string,Promise<void>>();
  private readonly lifetime=new AbortController();
  private readonly observers=new Map<string,Set<()=>void>>();
  private readonly watchers=new Map<string,{operationId:string;timer?:ReturnType<typeof setTimeout>;attempts:number}>();
  constructor(private readonly options:Options){
    this.models=new ReaderGenerationModelService<Session>({
      storage:options.storage,work:id=>this.work(id),session:()=>this.session(),assertSession:s=>this.assertSession(s),
      catalog:(id,s,details,codex,signal)=>this.catalog(id,s,undefined,codex,details,signal),withWriter:options.withWriter,
    });
  }
  dispose(){this.lifetime.abort();for(const w of this.watchers.values())clearTimeout(w.timer);this.watchers.clear();this.observers.clear();}
  subscribe(workId:string,fn:()=>void){const set=this.observers.get(workId)??new Set();set.add(fn);this.observers.set(workId,set);return ()=>{set.delete(fn);if(!set.size)this.observers.delete(workId);};}
  private watch(e:Entry){
    if(this.lifetime.signal.aborted||this.watchers.get(e.workId)?.operationId===e.operationId)return;
    const old=this.watchers.get(e.workId);if(old)clearTimeout(old.timer);
    const watcher={operationId:e.operationId,attempts:0,timer:undefined as ReturnType<typeof setTimeout>|undefined};
    this.watchers.set(e.workId,watcher);
    const finish=()=>{if(this.watchers.get(e.workId)===watcher)this.watchers.delete(e.workId);};
    const schedule=()=>{if(this.watchers.get(e.workId)!==watcher)return;if(this.lifetime.signal.aborted){finish();return;}
      // Retain the exhausted operation marker: reopening a view must not restart its polling budget.
      if(watcher.attempts>=40){watcher.timer=undefined;return;}
      watcher.timer=setTimeout(()=>void check(),15000);watcher.timer.unref?.();};
    const check=async()=>{
      ++watcher.attempts;
      try{const current=await this.entry(e.workId);if(!sameRun(current,e)||current.state!=='pending'){finish();return;}
        const result=await this.inspect(e.workId);if(result.state!=='pending'){finish();return;}
      }catch{/* Keep the original pending receipt; never resubmit after an uncertain reply. */}
      if(this.watchers.get(e.workId)===watcher)schedule();
    };schedule();
  }
  private async work(id:string){if(this.lifetime.signal.aborted)throw Error('Reader 导图已关闭');if(!isValidDocumentRootId(id))throw Error('项目标识无效');await this.options.checkWork(id);}
  private async session():Promise<Session>{
    const config=catalogConfig(this.options.config());
    if(!config.capabilityToken)throw new BridgeError('请先在「'+bridgeSettingsPath+'」中配对 Bridge',401,'reader_bridge_unpaired');
    return {config,pairing:await pairedBridgeNamespace(config.pairingOrigin??config.bridgeUrl,config.capabilityToken)};
  }
  private assertSession(s:Session){
    if(this.lifetime.signal.aborted)throw Error('Reader 导图已关闭');
    const now=this.options.config();
    if(checkedBridgeUrl(now.bridgeUrl)!==s.config.bridgeUrl||now.capabilityToken!==s.config.capabilityToken)throw Error('Bridge 配对已变化，请恢复原连接后核对');
  }
  private request(workId:string,s:Session,milliseconds:number,run:(client:Client)=>Promise<unknown>){
    this.assertSession(s);
    const client=(this.options.client??createBridgeClient)({...s.config,signal:AbortSignal.any([this.lifetime.signal,AbortSignal.timeout(milliseconds)])},workId);
    return this.readResponse(s,()=>run(client));
  }
  private async readResponse(s:Session,run:()=>Promise<unknown>){
    try{const data=await run();this.assertSession(s);return envelope(data);}
    catch(e){
      if(e instanceof BridgeError){
        if(e.status===404&&!e.code||e.code==='not_found')throw new BridgeError('当前 Bridge 未提供此 AI 导图接口，请更新配套 Bridge',404,'reader_generation_unsupported');
        if(e.code==='reader_map_unconfigured')throw new BridgeError('请在「阅读模型」中选择可用的模型',e.status,e.code);
      }
      throw e;
    }
  }
  private async catalog(workId:string,s:Session,kind:ReaderMapScope['kind']='full-document',codex=false,details=false,signal?:AbortSignal){
    const v=await this.request(workId,s,20000,b=>(kind==='pdf-document'||kind==='article-document')?b.documentAgents?b.documentAgents(codex):Promise.reject(Error('请更新配套 Bridge。')):b.mapAgents(details,codex,signal));
    if(!Array.isArray(v.qualityVersions)||!v.qualityVersions.includes(2))throw new BridgeError('请更新配套 Bridge 以生成带原文依据的 AI 导图，然后刷新 Agent 目录',404,'reader_generation_unsupported');
    if(kind!=='full-document'&&(!Array.isArray(v.mapSourceKinds)||!v.mapSourceKinds.includes(kind)))throw new BridgeError('请更新配套 Bridge 以生成所选范围导图，然后刷新生成来源。',404,'reader_generation_unsupported');
    return readReadingModelCatalog(v);
  }
  agents(workId:string){return this.models.agents(workId);}
  modelCatalog(workId:string){return this.models.modelCatalog(workId);}
  agentPreference(workId:string){return this.models.agentPreference(workId);}
  preferredAgent(workId:string){return this.models.preferredAgent(workId);}
  setPreferredAgent(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean){return this.models.setPreferredAgent(workId,agent,isCurrent);}
  private async entry(workId:string){return decode(await this.options.storage.loadData(key(workId)),workId);}
  /** Read the original draft without starting a receipt watcher. */
  async matchesTask(workId:string,sourceId:string,workspaceId:string,operationId:string,pdf:boolean){
    const e=await this.entry(workId);
    return !!e&&e.sourceDocumentId===sourceId&&e.workspaceId===workspaceId&&e.operationId===operationId&&
      (e.scope?.kind==='pdf-pages'||e.scope?.kind==='pdf-document')===pdf;
  }
  private async visibleDraft(e:Entry):Promise<WorkMapDraft>{
    const draft=publicDraft(e);
    if(!draft.preview)return draft;
    try{
      if(!e.savePending||!await this.options.archive.workMapSaveStarted?.(e.workId,e.operationId))await this.boundSource(e);
    }catch(error){
      delete draft.preview;
      draft.previewUnavailable=error instanceof Error?error.message:'本次导图的原文范围暂时无法核验。';
    }
    return draft;
  }
  async current(workId:string){await this.work(workId);const e=await this.entry(workId);if(e?.state==='pending')this.watch(e);if(e)this.options.aiTasks?.map(e);return e?this.visibleDraft(e):null;}
  private async write(workId:string,entry:Entry|null){
    const value={schemaVersion:1,workId,draft:entry};await decode(value,workId);
    await this.options.storage.saveData(key(workId),value);
    if(!hasVerifiedReadback(this.options.storage)){
      const readback=await this.options.storage.loadData(key(workId));
      if(!record(readback)||JSON.stringify(await decode(readback,workId))!==JSON.stringify(entry))throw Error('导图草稿写后核验失败，请重新打开并检查此项目');
    }
    for(const fn of this.observers.get(workId)??[]){try{fn();}catch{/* A view does not own the request. */}}
  }
  private async lock<T>(workId:string,run:()=>Promise<T>):Promise<T>{
    if(this.options.withWriter)return this.options.withWriter(workId,run);
    if(!globalThis.navigator?.locks)throw Error('当前环境缺少导图草稿写入锁');
    return navigator.locks.request('hermes-reader-map-draft:'+workId,{ifAvailable:true},async l=>{
      if(!l)throw Error('另一个窗口正在更改此项目的导图草稿');return run();
    });
  }
  private change<T>(workId:string,run:()=>Promise<T>):Promise<T>{
    return enqueueReaderWrite(this.queues,workId,()=>this.lock(workId,run));
  }
  private runKey(e:Entry):ReaderMapRunKey {
    return {operationId:e.operationId,sourceId:e.sourceDocumentId,sourceDigest:e.sourceDigest,agentId:e.agent.agentId,agentIdentity:e.agent.identity,...readerRunSource(e.agent),
      ...(e.scope&&e.scope.kind!=='full-document'?{sourceKind:e.scope.kind,scopeDigest:e.scopeDigest}:{}),
      ...((e.scope?.kind==='pdf-pages'||e.scope?.kind==='pdf-document')?{pdfPagesDigest:e.pdfPagesDigest}:{}),
      ...(e.qualityVersion===2?{qualityVersion:2,focusDigest:e.focusDigest}:{})};
  }
  private async snapshot(workId:string,sourceId:string,request:WorkMapSourceInput|ReaderMapScope,legacy=false):Promise<MapSourceSnapshot>{
    const invalid=()=>Error('当前原文没有可核验的所选范围内容，请重新选择。');
    let source:MapSourceSnapshot;
    if(request.kind==='full-document'||request.kind==='article-document'){
      checkedMapScope(request,sourceId);
      const s=legacy&&request.kind==='full-document'&&this.options.context.captureRawDocument?await this.options.context.captureRawDocument(workId,sourceId):await this.options.context.capture(workId,sourceId,'document');
      if((s.kind!=='document'&&s.kind!=='article-document')||s.documentId!==sourceId||!hash(s.digest))throw invalid();
      source={scope:s.kind==='article-document'?{kind:s.kind,sourceDigest:s.sourceDigest,analysisDigest:s.analysisDigest}:fullMapScope,documentId:s.documentId,title:s.title,digest:s.digest,text:s.text,...(s.documentContext?{documentContext:s.documentContext}:{})};
      if(request.kind==='article-document'&&!sameMapScope(source.scope,request))throw invalid();
    }else if(request.kind==='pdf-document'){
      const scope=checkedMapScope(request,sourceId);
      if(scope.kind!=='pdf-document'||!this.options.wholePdf?.())throw Error('请先完成全文分析。');
      source=await this.options.wholePdf()!.captureMap(workId,sourceId,scope);
    }else if(request.kind==='pdf-pages'){
      const scope=checkedMapScope(request,sourceId);
      if(scope.kind!=='pdf-pages'||!this.options.pdfContext)throw Error('当前宿主尚未提供可核验的 PDF 页码文本，请更新并重新打开资料。');
      const s=await this.options.pdfContext.capture(workId,sourceId,{fromPage:scope.fromPage,toPage:scope.toPage});
      if(s.workId!==workId||s.sourceDocumentId!==sourceId||s.attachmentDocumentId!==scope.attachmentDocumentId||s.assetPath!==scope.assetPath||
          s.sha256!==scope.fileDigest||s.pageCount!==scope.totalPages||s.fromPage!==scope.fromPage||s.toPage!==scope.toPage||!Array.isArray(s.pages))throw invalid();
      const pdfPages=checkedPdfPageSpans(s.text,s.pages.map(({page,start,end})=>({page,start,end})),scope);
      mapPassages(s.text,pdfPages);
      if(s.pages.some(p=>s.text.slice(p.start,p.end)!==p.text)||!s.pages.some(p=>p.text.trim()))throw invalid();
      source={scope,documentId:sourceId,title:s.fileName,digest:s.textDigest,text:s.text,pdfPages};
    }else{
      if(!this.options.context.captureMapScope)throw Error('当前宿主无法核验所选原文章节或选段。');
      source=await this.options.context.captureMapScope(workId,sourceId,request);
      const scope=checkedMapScope(source.scope,sourceId);
      if('excerpt' in request){
        if(scope.kind!=='selection'||request.excerpt.documentId!==sourceId||scope.blockId!==request.excerpt.blockId||source.text!==request.excerpt.text||scope.length!==source.text.length)throw invalid();
      }else if(!sameMapScope(scope,request))throw invalid();
    }
    if(source.documentId!==sourceId||!label(source.title)||typeof source.text!=='string'||!source.text.trim()||source.text.length>60000||source.digest!==await sha256Text(source.text))throw invalid();
    return source;
  }
  private async boundSource(e:Entry){
    const workspace=await this.options.workspace(e.workId,e.sourceDocumentId,e.workspaceId);
    if(workspace.workspaceId!==e.workspaceId||workspace.sourceDocumentId!==e.sourceDocumentId)throw Error('导图与此项目的原文阅读记录不符。');
    await this.options.context.revalidate(e.workId,e.sourceDocumentId);
    const source=await this.snapshot(e.workId,e.sourceDocumentId,e.scope??fullMapScope,true);
    if(source.digest!==e.sourceDigest||source.title!==e.sourceTitle||
      ((source.scope.kind==='pdf-pages'||source.scope.kind==='pdf-document')?await sha256Text(JSON.stringify(source.pdfPages))!==e.pdfPagesDigest:e.pdfPagesDigest!==undefined))throw Error('原文已变化，无法用当前正文核验本次导图，请重新选择。');
    return source;
  }
  async generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options:WorkMapCaptureOptions={}){
    const progress=(stage:'checking'|'source'|'waiting'|'validating')=>{try{options.onProgress?.({stage});}catch{/* view observers never change dispatch semantics */}};
    progress('checking');
    const {sourceDocumentId:sourceId,workspaceId}=workspace;
    const request=structuredClone(options.scope===undefined?fullMapScope:options.scope);
    if(!record(request)||request.kind==='selection'&&(!record(request.excerpt)||request.excerpt.documentId!==sourceId))throw Error('请重新选择当前原文中的导图范围。');
    if(request.kind!=='selection')checkedMapScope(request,sourceId);
    await this.work(workId);
    const focus=normalizedFocus(options.focus===undefined?'':options.focus);
    if(focus===null)throw Error('阅读重点须为单行纯文本，最多 400 个字符');
    const replaceId=options.replaceRejectedOperationId;
    const assertCanStart=(current:Entry|null)=>{
      if(replaceId===undefined){
        if(current)throw Error('此项目已有导图生成记录，请先核对、保存、放弃或重做');
      }else if(!owns(current,replaceId)||current.state!=='rejected'||current.sourceDocumentId!==sourceId||current.workspaceId!==workspaceId){
        throw Error('待重做的生成记录与当前项目、原文或阅读记录不符，请刷新');
      }
    };
    const isCurrent=()=>{if(options.isCurrent&&!options.isCurrent())throw Error('阅读资料已切换，请在当前原文重新生成');};
    isCurrent();const s=await this.session();
    await this.models.checkGeneration(workId,s,agent);
    assertCanStart(await this.entry(workId));
    const live=(await this.catalog(workId,s,request.kind,agent.connectionId==='reader-codex')).agents.find(a=>sameGenerationChoice(a,agent));if(!live)throw Error('所选 Agent 身份已变化，请刷新目录');
    progress('source');await this.options.workspace(workId,sourceId,workspaceId);await options.beforeCapture?.();isCurrent();
    const snap=await this.snapshot(workId,sourceId,request);isCurrent();
    const e:Entry={workId,workspaceId,sourceDocumentId:sourceId,sourceTitle:snap.title,sourceDigest:snap.digest,
      scope:snap.scope,scopeDigest:await scopeDigest(sourceId,snap.digest,snap.scope),
      ...((snap.scope.kind==='pdf-pages'||snap.scope.kind==='pdf-document')?{pdfPagesDigest:await sha256Text(JSON.stringify(snap.pdfPages))}:{}),
      qualityVersion:2,focus,focusDigest:await sha256Text(focus),state:'pending',operationId:crypto.randomUUID(),agent:live,pairing:s.pairing};
    const submission=await this.change(workId,async()=>{
      const previous=await this.entry(workId);
      assertCanStart(previous);isCurrent();this.assertSession(s);
      try{
        await this.write(workId,e);
        return await this.models.dispatch(workId,s,agent,async()=>{
          if(!(await this.catalog(workId,s,snap.scope.kind,live.connectionId==='reader-codex')).agents.some(a=>sameGenerationChoice(a,live)))throw Error('所选阅读模型已变化，请刷新目录。');
          await this.boundSource(e);isCurrent();
          progress('waiting');
          const response=this.request(workId,s,210000,b=>b.startMapRun({...this.runKey(e),sourceTitle:snap.title,text:snap.text,focus,
            ...(snap.scope.kind==='article-document'?{articleScope:snap.scope,documentContext:snap.documentContext}:{}),
            ...((snap.scope.kind==='pdf-pages'||snap.scope.kind==='pdf-document')?{pdfScope:snap.scope,pdfPages:snap.pdfPages,...(snap.scope.kind==='pdf-document'?{documentContext:snap.documentContext}:{})}:{})}));
          void response.catch(()=>{});
          return {response};
        });
      }catch(err){
        if(owns(await this.entry(workId),e.operationId))await this.write(workId,previous);
        throw err;
      }
    });
    const tasks=this.options.aiTasks;
    tasks?.map(e,'waiting');
    try{
      const result=await this.receive(e,s,submission.response,()=>{tasks?.map(e,'validating');progress('validating');});
      tasks?.map(result,'received');return result;
    }catch(error){tasks?.map(e,'received');throw error;}
    finally{this.watch(e);}
  }
  async inspect(workId:string){
    await this.work(workId);const e=await this.entry(workId);
    if(!e)throw Error('当前项目没有待核对的生成任务');if(e.state!=='pending')return this.visibleDraft(e);
    const s=await this.session();if(s.pairing!==e.pairing)throw Error('请恢复发起生成时的 Bridge 配对');
    return this.receive(e,s,this.request(workId,s,30000,b=>b.inspectMapRun(this.runKey(e))));
  }
  private async receive(e:Entry,s:Session,response:Promise<Record<string,unknown>>,validating?:()=>void){
    let data:Record<string,unknown>;
    try{data=await response;}
    catch(error){
      const issue=error instanceof BridgeError&&generationFailure(e.agent,error.code);
      if(!issue)throw error;
      await this.work(e.workId);
      return this.finish(e,s,{state:'rejected',issue});
    }
    if(data.state==='complete')validating?.();return this.publish(e,s,data);
  }
  private async publish(e:Entry,s:Session,r:Record<string,unknown>){
    if(r.operationId!==e.operationId||r.workId!==e.workId||r.sourceId!==e.sourceDocumentId||r.sourceDigest!==e.sourceDigest||r.agentIdentity!==e.agent.identity||
      !generationAgentMatches(r.agent,e.agent)||Object.hasOwn(r,'connectionId')&&r.connectionId!==e.agent.connectionId)throw Error('返回的任务与发起生成的项目、原文或 Agent 不符');
    if(r.qualityVersion!==e.qualityVersion||r.focusDigest!==e.focusDigest)throw Error('返回的导图版本或阅读重点与原请求不符，请核对原任务');
    const key=this.runKey(e);
    if(r.sourceKind!==key.sourceKind||r.scopeDigest!==key.scopeDigest||r.pdfPagesDigest!==key.pdfPagesDigest)throw Error('返回的导图原文范围与本次请求不符，请核对原任务。');
    let apiReceipt:GenerationReceipt|undefined;
    if(usesBridgeReceipt(e.agent)){
      if(!generationReceiptId(r.contextId)||r.taskId!==null&&!generationReceiptId(r.taskId))throw Error('阅读模型返回的导图回执格式无效');
      apiReceipt=checkedReceipt(e.apiReceipt,{contextId:r.contextId,taskId:r.taskId});
    }
    if(r.state==='pending'){
      if(apiReceipt)return this.finish(e,s,{state:'pending'},apiReceipt);
      const latest=await this.entry(e.workId);if(!sameRun(latest,e))throw Error('此生成请求已变更');return this.visibleDraft(latest);
    }
    if(r.state!=='complete'||!label(r.taskId)||!label(r.contextId)||!label(r.generatedAt,64)||!Number.isFinite(Date.parse(r.generatedAt))||typeof r.output!=='string')throw Error('执行来源或任务结果无法核验');
    const output=r.output,proof={runId:r.taskId,originChatId:r.contextId,generatedAt:r.generatedAt};
    return this.finish(e,s,()=>this.previewResult(e,output,proof),apiReceipt);
  }
  private async previewResult(e:Entry,output:string,proof:{runId:string;originChatId:string;generatedAt:string}):Promise<RunOutcome>{
    await this.work(e.workId);
    const source=await this.boundSource(e);
    const {agentId,profile,connectionId,installId}=e.agent;
    try{
      const generated=e.qualityVersion===2?readQualityTree(output,e.sourceDocumentId,e.sourceDigest,source.text,e.focus!,
        (source.scope.kind==='pdf-pages'||source.scope.kind==='pdf-document')?{scope:source.scope,pdfPages:source.pdfPages!}:undefined):
        readGeneratedTree(output,e.sourceDocumentId,e.sourceDigest,source.text);
      const preview=validateWorkMapPreview({workId:e.workId,operationId:e.operationId,workspaceId:e.workspaceId,sourceDocumentId:e.sourceDocumentId,
        sourceTitle:e.sourceTitle,sourceSnapshotDigest:e.sourceDigest,...(e.scope?{scope:e.scope}:{}),agentIdentity:e.agent.identity,...generated,
        generatedBy:{agent:{agentId,profile,connectionId,installId},...proof}});
      return {state:'preview',preview};
    }catch(err){
      if(e.qualityVersion!==2||!(err instanceof MapQualityError))throw err;
      return {state:'rejected',issue:err.message};
    }
  }
  private finish(e:Entry,s:Session,result:RunOutcome|(()=>Promise<RunOutcome>),reply?:GenerationReceipt){
    return this.change(e.workId,async()=>{
      this.assertSession(s);const current=await this.entry(e.workId);if(!sameRun(current,e))throw Error('该生成请求已放弃或替换');
      if(current.state!=='pending')return this.visibleDraft(current);
      const {apiReceipt:previous,...draft}=current;
      const receipt=reply&&checkedReceipt(previous,reply);
      const outcome=typeof result==='function'?await result():result;
      this.assertSession(s);
      if(outcome.state==='pending'&&receipt&&previous?.contextId===receipt.contextId&&previous.taskId===receipt.taskId)return publicDraft(current);
      const updated:Entry={...draft,...outcome};
      if(outcome.state==='pending'&&receipt)updated.apiReceipt=receipt;
      await this.write(e.workId,updated);this.options.aiTasks?.map(updated);return publicDraft(updated);
    });
  }
  async discard(workId:string,id:string){
    await this.work(workId);await this.change(workId,async()=>{
      const e=await this.entry(workId);
      if(!owns(e,id))throw Error('待放弃的导图草稿已变化');
      if(e.savePending&&await this.options.archive.workMapSaveStarted?.(workId,id)!==false)
        throw Error('原生保存已经开始，请继续保存并核对同一份成果');
      await this.write(workId,null);this.options.aiTasks?.discardMap(workId,id);
    });
  }
  async save(workId:string,id:string){
    await this.work(workId);return this.change(workId,async()=>{
      const e=await this.entry(workId);if(!owns(e,id)||!e.preview||e.state!=='preview')throw Error('此项目没有该任务的有效预览');
      const workspace=await this.options.workspace(workId,e.sourceDocumentId,e.workspaceId);
      // Only an existing native reservation may finish after a material leaves the Work.
      const reserved=e.savePending&&await this.options.archive.workMapSaveStarted?.(workId,id)===true;
      const verifyScope=async()=>{await this.boundSource(e);};
      if(!reserved)await verifyScope();
      if(!e.savePending)await this.write(workId,{...e,savePending:true});
      const map=await this.options.archive.saveWorkMap(workId,workspace,e.preview,verifyScope);
      if(map.operationId!==id||map.workId!==workId||map.workspaceId!==e.workspaceId||map.sourceDocumentId!==e.sourceDocumentId||!isValidDocumentRootId(map.mapDocumentId)||
        map.agentIdentity!==e.agent.identity||!generationAgentMatches(map.generatedBy?.agent,e.agent)||map.sourceSnapshotDigest!==e.sourceDigest||!sameMapScope(e.scope,map.scope)||
        map.generatedBy.runId!==e.preview.generatedBy.runId||map.generatedBy.originChatId!==e.preview.generatedBy.originChatId)throw Error('保存结果与当前预览归属不符');
      await this.write(workId,null);this.options.aiTasks?.map(e,'saved',map.mapDocumentId);return map;
    });
  }
  async list(workId:string){await this.work(workId);return this.options.archive.listWorkMaps(workId);}
  async load(workId:string,id:string){await this.work(workId);return this.options.archive.loadWorkMap(workId,id);}
  async loadNotes(workId:string,id:string){
    await this.work(workId);const read=this.options.archive.loadWorkMapNotes;
    if(!read)throw Error('当前版本尚不支持导图笔记。');return read.call(this.options.archive,workId,id);
  }
  async saveNote(workId:string,id:string,change:import('./map-annotations.ts').MapNoteChange){
    await this.work(workId);const save=this.options.archive.saveWorkMapNote;
    if(!save)throw Error('当前版本尚不支持导图笔记。');return save.call(this.options.archive,workId,id,change);
  }
}

export { decode as parseWorkMapDraft };
