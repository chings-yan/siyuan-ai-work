import {BridgeError,checkedBridgeUrl,createBridgeClient,isValidDocumentRootId,type BridgeConfig,type ReaderReviewRunInput,type ReaderReviewRunKey} from '../bridge.ts';
import {adoptionDigest as sha256Text} from '../work/answer-adoption.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderAiContextPort} from './ai-context.ts';
import {readerNoteId,type ReaderWorkspace} from './contracts.ts';
import {parseReviewCards} from './review-cards.ts';
import {decodeReview,hermesTaskId,isRating,isStoredReady,parseReviewAgentPreference,reviewAgentMatches,reviewPairing,sameReviewChoice,type ReviewAgentPreference,type ReviewAgentSettingsPort,type ReviewCaptureOptions,type ReviewNotesBinding,type ReviewPort,type ReviewRating,type ReviewRun,type ReviewSelection,type ReviewVersion,type StoredReview} from './review-types.ts';
import {hash,label,operation,readGenerationCatalog,readerApiFailure,readerRunSource,record,validateChoice,type WorkMapChoice} from './work-map-types.ts';

type Config=Pick<BridgeConfig,'bridgeUrl'|'capabilityToken'>;
type Client=Pick<ReturnType<typeof createBridgeClient>,'mapAgents'|'startReviewRun'|'inspectReviewRun'>;
type Current=(()=>boolean)|undefined;
type CatalogRequirement=ReviewVersion|'work-preference';
type VerifiedCatalogs=Map<string,{pairing:string;agents:WorkMapChoice[]}>;
interface Session {config:Config;pairing:string}
interface ReviewRuntime {controller:AbortController;queues:Map<string,Promise<unknown>>}
interface SelectedNotes extends ReviewNotesBinding {canonicalNotesDocumentId:string}
export interface ReviewServiceOptions {
  storage:StoragePort;
  config:()=>Config;
  context:ReaderAiContextPort;
  checkWork:(workId:string)=>Promise<void>;
  workspace:(workId:string,sourceId:string,workspaceId:string)=>Promise<ReaderWorkspace>;
  captureNotes?:(workspace:ReaderWorkspace)=>Promise<string>;
  client?:(config:BridgeConfig,root:string)=>Client;
  withWriter?:<T>(scopeKey:string,run:()=>Promise<T>)=>Promise<T>;
}
const staleOperation=()=>Error('本篇复习任务已变化，请重新打开当前原文的复习');
const wrongNotes=()=>Error('本篇阅读笔记与当前 Work、原文或阅读工作区的绑定不符，请重新打开');
const preferenceKey=(workId:string)=>'reader-review-agent-v1-'+workId;
const versionOf=(run:Pick<StoredReview,'reviewVersion'>):ReviewVersion=>run.reviewVersion??1;
const updateBridge=(version:CatalogRequirement)=>{
  if(version==='work-preference')return Error('设置题卡默认 Agent 需要支持复习版本 2 或 3 的 Bridge，请更新后刷新目录');
  if(version===3)return Error('请更新配套 Bridge 以使用本篇阅读笔记生成复习卡，再刷新 Agent 目录');
  return Error(version===2?'请更新配套 Bridge 以提炼复习要点，再刷新 Agent 目录':'当前 Bridge 不支持这次旧版复习任务，请连接支持复习版本 1 的配套 Bridge 后再核对');
};
function visible({pairing:_,receipt:__,previousReady,...run}:StoredReview):ReviewRun {
  return structuredClone({...run,reviewVersion:versionOf(run),...(previousReady?{canRestore:true as const}:{})});
}
function runKey(run:StoredReview):ReaderReviewRunKey {
  const identity={operationId:run.operationId,sourceId:run.sourceId,sourceDigest:run.sourceDigest,agentId:run.agent.agentId,agentIdentity:run.agent.identity,...readerRunSource(run.agent)};
  if(run.reviewVersion===3){
    if(!hash(run.notesDigest))throw wrongNotes();
    return {...identity,reviewVersion:3,notesDigest:run.notesDigest};
  }
  return {...identity,reviewVersion:run.reviewVersion??1};
}
function rejectRun(run:StoredReview,issue:string):StoredReview {
  const {receipt:_,...base}=run;
  return {...base,state:'rejected',cards:[],ratings:[],issue};
}

/** The local Work/article reservation is written before the only POST that may start a Hermes task. */
class ScopedReviews implements ReviewPort {
  private readonly catalogs:VerifiedCatalogs=new Map();
  constructor(private readonly options:ReviewServiceOptions,private readonly runtime:ReviewRuntime,private readonly notes?:SelectedNotes){}
  protected close(){this.runtime.controller.abort();this.catalogs.clear();}
  private get newVersion():2|3 {return this.notes?3:2;}
  private get linkedNotes(){return !!this.notes&&this.notes.notesDocumentId!==this.notes.canonicalNotesDocumentId;}
  private key(workId:string,sourceId:string){
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId))throw Error('Work 或原文标识无效');
    if(this.notes&&(workId!==this.notes.workId||sourceId!==this.notes.sourceId))throw wrongNotes();
    if(this.notes&&this.linkedNotes)return 'reader-work-linked-note-review-v1-'+workId+'-'+sourceId+'-'+this.notes.notesDocumentId;
    return (this.notes?'reader-work-note-review-v1-':'reader-work-review-v1-')+workId+'-'+sourceId;
  }

  private current(isCurrent?:Current){
    if(this.runtime.controller.signal.aborted||isCurrent&&!isCurrent())throw Error('阅读资料或页面已切换，请重新打开本篇复习');
  }
  private async work(workId:string,isCurrent?:Current){
    this.current(isCurrent);
    if(!isValidDocumentRootId(workId))throw Error('Work 标识无效');
    if(this.notes&&workId!==this.notes.workId)throw wrongNotes();
    await this.options.checkWork(workId);this.current(isCurrent);
  }
  private async scope(workId:string,sourceId:string,workspaceId?:string,isCurrent?:Current){
    if(!isValidDocumentRootId(sourceId))throw Error('原文标识无效');
    if(this.notes&&(sourceId!==this.notes.sourceId||workspaceId!==undefined&&workspaceId!==this.notes.workspaceId))throw wrongNotes();
    const id=workspaceId??this.notes?.workspaceId;
    if(id!==undefined&&!isValidDocumentRootId(id))throw Error('阅读工作区标识无效');
    await this.work(workId,isCurrent);
    // For combined review, make the active native note binding the final asynchronous scope check.
    if(this.notes){await this.options.context.revalidate(workId,sourceId);this.current(isCurrent);}
    let workspace:ReaderWorkspace|undefined;
    if(id!==undefined){
      workspace=await this.options.workspace(workId,sourceId,id);this.current(isCurrent);
      if(workspace.workspaceId!==id||workspace.sourceDocumentId!==sourceId||workspace.state!=='ready')throw Error('原生阅读记录与当前 Work 或原文不符');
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
    const {workspaceId,notesDocumentId:canonicalNotesDocumentId,sourceDocumentId:sourceId}=workspace;
    const notesDocumentId=readerNoteId(workspace);
    if(![workspaceId,canonicalNotesDocumentId,notesDocumentId].every(isValidDocumentRootId))throw wrongNotes();
    const mixed=new ScopedReviews(this.options,this.runtime,{workId,sourceId,workspaceId,notesDocumentId,canonicalNotesDocumentId});
    const native=await mixed.scope(workId,sourceId,workspaceId,isCurrent);
    const saved=await mixed.entry(workId,sourceId);this.current(isCurrent);
    // Existing mixed cards and pending receipts can open without reading the notes body again.
    if(saved)return {service:mixed,includesNotes:true,saved:visible(saved)};
    const text=await mixed.notesText(native,isCurrent);
    await mixed.scope(workId,sourceId,workspaceId,isCurrent);
    const latest=await mixed.entry(workId,sourceId);this.current(isCurrent);
    if(text||latest)return {service:mixed,includesNotes:true,saved:latest?visible(latest):null};
    const article=await this.entry(workId,sourceId);this.current(isCurrent);
    if(article&&article.workspaceId!==workspaceId)throw staleOperation();
    return {service:this,includesNotes:false,saved:article?visible(article):null};
  }
  private async session():Promise<Session>{
    this.current();const raw=this.options.config(),config={bridgeUrl:checkedBridgeUrl(raw.bridgeUrl),capabilityToken:raw.capabilityToken};
    if(!config.capabilityToken)throw Error('请先在 Hermes 助手连接设置中配对 Bridge');
    return {config,pairing:await pairedBridgeNamespace(config.bridgeUrl,config.capabilityToken)};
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
        if(error.code==='reader_map_unconfigured')throw Error('请在阅读 AI 设置中配置 Hermes A2A 或模型 API');
      }
      throw error;
    }
  }
  private async catalog(workId:string,s:Session,version:CatalogRequirement){
    const data=await this.request(workId,s,version,20000,c=>c.mapAgents());
    const versions=data.reviewVersions;
    if(!Array.isArray(versions)||versions.length>32)throw updateBridge(version);
    const supported=version==='work-preference'?versions.includes(2)||versions.includes(3):versions.includes(version);
    if(!supported)throw updateBridge(version);
    return readGenerationCatalog(data.agents);
  }
  private async confirmAgent(workId:string,s:Session,agent:WorkMapChoice,version:CatalogRequirement){
    if(!(await this.catalog(workId,s,version)).some(a=>sameReviewChoice(a,agent)))throw Error('所选 Agent 身份已变化，请刷新目录后重新选择');
  }
  private async listAgents(workId:string,version:CatalogRequirement,catalogs:VerifiedCatalogs){
    await this.work(workId);const s=await this.session(),agents=await this.catalog(workId,s,version);this.assertSession(s);
    catalogs.set(workId,{pairing:s.pairing,agents:structuredClone(agents)});return agents;
  }
  agents(workId:string){return this.listAgents(workId,this.newVersion,this.catalogs);}
  private async readPreference(workId:string,version:CatalogRequirement):Promise<ReviewAgentPreference>{
    await this.work(workId);
    const own=await this.options.storage.loadData(preferenceKey(workId)),inherited=own===undefined;
    let preference:{pairing:string;agent:WorkMapChoice};
    if(inherited){
      const legacy=await this.options.storage.loadData('reader-map-agent-v1-'+workId);
      if(legacy===undefined||legacy==='')return {agent:null,inherited:false};
      if(!record(legacy)||legacy.schemaVersion!==1||legacy.workId!==workId||!reviewPairing(legacy.pairing))throw Error('旧版导图默认 Agent 记录无效');
      preference={pairing:legacy.pairing,agent:validateChoice(legacy.agent)};
    }else preference=parseReviewAgentPreference(own,workId);
    const s=await this.session();this.assertSession(s);
    if(s.pairing!==preference.pairing)throw Error('题卡默认 Agent 来自其他配对，请从当前目录重新选择');
    await this.confirmAgent(workId,s,preference.agent,version);
    this.assertSession(s);return {agent:preference.agent,inherited};
  }
  agentPreference(workId:string){return this.readPreference(workId,this.newVersion);}
  async preferredAgent(workId:string):Promise<WorkMapChoice|null>{
    return (await this.agentPreference(workId)).agent;
  }
  private async savePreference(workId:string,agent:WorkMapChoice,isCurrent:Current,version:CatalogRequirement,catalogs:VerifiedCatalogs):Promise<void>{
    const choice=validateChoice(agent);
    await this.work(workId,isCurrent);
    const s=await this.session(),offered=catalogs.get(workId);
    if(!offered||offered.pairing!==s.pairing||!offered.agents.some(item=>sameReviewChoice(item,choice)))
      throw Error('请先刷新当前题卡的 Agent 目录并重新选择');
    const key=preferenceKey(workId);
    await this.changeKey(key,async()=>{
      this.assertSession(s,isCurrent);
      const previous=await this.options.storage.loadData(key);
      if(previous!==undefined)parseReviewAgentPreference(previous,workId);
      await this.confirmAgent(workId,s,choice,version);
      await this.work(workId,isCurrent);this.assertSession(s,isCurrent);
      await this.options.storage.saveData(key,{schemaVersion:1,workId,pairing:s.pairing,agent:choice});
      // A legacy map preference can equal this choice even when the independent write was lost.
      const saved=await this.options.storage.loadData(key);
      if(saved===undefined)throw Error('题卡默认 Agent 写后核验失败，请重新打开设置核对');
      const checked=parseReviewAgentPreference(saved,workId);
      if(checked.pairing!==s.pairing||!sameReviewChoice(checked.agent,choice))throw Error('题卡默认 Agent 写后核验失败，请重新打开设置核对');
      this.assertSession(s);
    });
  }
  setPreferredAgent(workId:string,agent:WorkMapChoice,isCurrent?:Current){
    return this.savePreference(workId,agent,isCurrent,this.newVersion,this.catalogs);
  }
  protected workPreferences():ReviewAgentSettingsPort{
    // A settings catalog may cover either current card format. Generation requires its own exact-format catalog.
    const catalogs:VerifiedCatalogs=new Map();
    const agentPreference=(workId:string)=>this.readPreference(workId,'work-preference');
    return {
      agents:workId=>this.listAgents(workId,'work-preference',catalogs),
      agentPreference,
      preferredAgent:async workId=>(await agentPreference(workId)).agent,
      setPreferredAgent:(workId,agent,isCurrent)=>this.savePreference(workId,agent,isCurrent,'work-preference',catalogs),
    };
  }

  private async entry(workId:string,sourceId:string){
    return decodeReview(await this.options.storage.loadData(this.key(workId,sourceId)),workId,sourceId,this.notes);
  }
  private async expected(workId:string,sourceId:string,id:string){
    if(!operation(id))throw staleOperation();
    const run=await this.entry(workId,sourceId);if(!run||run.operationId!==id)throw staleOperation();return run;
  }
  async read(workId:string,sourceId:string){
    const run=await this.entry(workId,sourceId);
    await this.scope(workId,sourceId,run?.workspaceId);
    return run?visible(run):null;
  }
  private async write(workId:string,sourceId:string,run:StoredReview|null){
    const key=this.key(workId,sourceId),value={schemaVersion:1,workId,sourceId,run};
    const checked=decodeReview(value,workId,sourceId,this.notes);
    await this.options.storage.saveData(key,value);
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
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId))return Promise.reject(Error('Work 或原文标识无效'));
    return this.changeKey(this.key(workId,sourceId),run);
  }
  private changeKey<T>(key:string,run:()=>Promise<T>):Promise<T>{
    const queues=this.runtime.queues;
    const next=(queues.get(key)??Promise.resolve()).then(()=>this.lock(key,run));
    const tail=next.catch(()=>{});queues.set(key,tail);
    void tail.finally(()=>{if(queues.get(key)===tail)queues.delete(key);});return next;
  }
  private async update(previous:StoredReview,updated:StoredReview,check:()=>void){
    check();await this.write(previous.workId,previous.sourceId,updated);
    try{check();}catch(error){await this.write(previous.workId,previous.sourceId,previous);throw error;}
    return visible(updated);
  }
  private async snapshot(workId:string,sourceId:string){
    const source=await this.options.context.capture(workId,sourceId,'document');
    if(source.kind!=='document'||source.documentId!==sourceId||!label(source.title)||!hash(source.digest)||typeof source.text!=='string'||
      !source.text.trim()||source.text.length>60000||await sha256Text(source.text)!==source.digest)throw Error('当前原文没有可核验的全文快照');
    return {...source,digest:source.digest};
  }

  async generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options:ReviewCaptureOptions={}){
    const {workspaceId,sourceDocumentId:sourceId}=workspace,{isCurrent,replaceOperationId}=options;
    if(this.notes&&(workspaceId!==this.notes.workspaceId||workspace.notesDocumentId!==this.notes.canonicalNotesDocumentId||
        readerNoteId(workspace)!==this.notes.notesDocumentId||sourceId!==this.notes.sourceId))throw wrongNotes();
    await this.work(workId,isCurrent);
    const s=await this.session(),prior=this.catalogs.get(workId),choice=validateChoice(agent);
    const check=()=>this.assertSession(s,isCurrent);check();
    if(!prior||prior.pairing!==s.pairing||!prior.agents.some(a=>sameReviewChoice(a,choice)))throw Error('请刷新并从已核验的阅读 Agent 目录选择');
    const submission=await this.change(workId,sourceId,async()=>{
      check();const previous=await this.entry(workId,sourceId);
      if(replaceOperationId===undefined){
        if(previous)throw Error('本篇已有复习记录，请继续复习、核对任务或明确重新生成');
      }else if(!operation(replaceOperationId)||!previous||previous.operationId!==replaceOperationId||previous.workspaceId!==workspaceId)throw staleOperation();
      let native=await this.scope(workId,sourceId,workspaceId,isCurrent);check();
      await options.beforeCapture?.();check();const source=await this.snapshot(workId,sourceId);check();
      let notesText:string|undefined;
      let notesFields:Pick<StoredReview,'notesDocumentId'|'notesDigest'>={};
      if(this.notes){
        notesText=await this.notesText(native,isCurrent);
        if(!notesText)throw Error('本篇阅读笔记已清空，请返回后选择仅原文，或写下笔记再生成');
        notesFields={notesDocumentId:this.notes.notesDocumentId,notesDigest:await sha256Text(notesText)};
        // Recheck the actual Work binding after the snapshots and immediately before reserving.
        native=await this.scope(workId,sourceId,workspaceId,isCurrent);check();
      }
      const previousReady=previous&&isStoredReady(previous)?previous:previous?.previousReady;
      const run:StoredReview={workId,sourceId,workspaceId,sourceTitle:source.title,sourceDigest:source.digest,operationId:crypto.randomUUID(),reviewVersion:this.newVersion,...notesFields,
        agent:choice,pairing:s.pairing,state:'pending',cards:[],ratings:[],...(previousReady?{previousReady}:{})};
      await this.write(workId,sourceId,run);
      try{
        check();await this.confirmAgent(workId,s,choice,this.newVersion);check();
        const key=runKey(run),article={sourceTitle:source.title,text:source.text};
        let input:ReaderReviewRunInput;
        if(key.reviewVersion===3){
          // The directory lookup and reservation may outlive the selected note.
          if(this.linkedNotes)native=await this.scope(workId,sourceId,workspaceId,isCurrent);
          else await this.options.context.revalidate(workId,sourceId);
          check();
          if(notesText===undefined||await this.notesText(native,isCurrent)!==notesText)throw Error('本篇阅读笔记已变化，请重新确认后生成');
          const articleNow=await this.snapshot(workId,sourceId);check();
          if(articleNow.digest!==run.sourceDigest)throw Error('读取本篇阅读笔记期间原文已变化，请重新确认后生成');
          input={...key,...article,notesText};
        }else input={...key,...article};
        await this.scope(workId,sourceId,workspaceId,isCurrent);
        check();const response=this.request(workId,s,this.newVersion,210000,c=>c.startReviewRun(input));
        // Keep the reservation after dispatch, even if the HTTP acknowledgement is lost.
        void response.catch(()=>{});return {run,response};
      }catch(error){await this.write(workId,sourceId,previous);throw error;}
    });
    return this.receive(submission.run,s,submission.response,isCurrent);
  }
  async inspect(workId:string,sourceId:string,id:string,isCurrent?:Current){
    this.current(isCurrent);const run=await this.expected(workId,sourceId,id);
    await this.scope(workId,sourceId,run.workspaceId,isCurrent);
    if(run.state!=='pending')return visible(run);
    const s=await this.session();if(s.pairing!==run.pairing)throw Error('请恢复发起复习时的 Bridge 配对后再核对任务');
    const version=versionOf(run);
    if(run.agent.connectionId!=='reader-model-api')await this.confirmAgent(workId,s,run.agent,version);
    if(this.notes)await this.scope(workId,sourceId,run.workspaceId,isCurrent);
    this.assertSession(s,isCurrent);
    return this.receive(run,s,this.request(workId,s,version,30000,c=>c.inspectReviewRun(runKey(run))),isCurrent,true);
  }
  private async receive(run:StoredReview,s:Session,response:Promise<Record<string,unknown>>,isCurrent:Current,inspecting=false){
    let outcome:Record<string,unknown>|string;
    try{outcome=await response;}
    catch(error){
      if(!(error instanceof BridgeError))throw error;
      if(run.agent.connectionId==='reader-model-api'){
        const issue=readerApiFailure(error.code);if(!issue)throw error;
        outcome=issue;
      }else if(error.code==='reader_map_task_failed')outcome='Hermes 未完成这次复习任务，可以重新生成。';
      else if(inspecting&&error.code==='reader_map_not_found')outcome='Bridge 未找到此次复习任务，可以重新生成。';
      else throw error;
    }
    const check=()=>this.assertSession(s,isCurrent);check();
    return this.change(run.workId,run.sourceId,async()=>{
      check();const latest=await this.expected(run.workId,run.sourceId,run.operationId);
      if(versionOf(latest)!==versionOf(run)||latest.workspaceId!==run.workspaceId||latest.sourceDigest!==run.sourceDigest||
        latest.notesDocumentId!==run.notesDocumentId||latest.notesDigest!==run.notesDigest||latest.pairing!==s.pairing||!sameReviewChoice(latest.agent,run.agent))throw staleOperation();
      // The paired Bridge verifies an API result against its original request and destination.
      // Hermes inspection still verifies the live directory and authoritative A2A task.
      if(latest.state==='pending'&&latest.agent.connectionId!=='reader-model-api'){await this.confirmAgent(run.workId,s,run.agent,versionOf(run));check();}
      const native=await this.scope(run.workId,run.sourceId,run.workspaceId,isCurrent);check();
      if(latest.state!=='pending')return visible(latest);
      const next=typeof outcome==='string'?rejectRun(latest,outcome):await this.checkedResult(latest,outcome,native,isCurrent);
      // A completed reply rereads both documents, including when a changed digest rejects the deck.
      if(run.reviewVersion===3&&typeof outcome!=='string'&&outcome.state==='complete')await this.scope(run.workId,run.sourceId,run.workspaceId,isCurrent);
      check();return next===latest?visible(latest):this.update(latest,next,check);
    });
  }
  private async checkedResult(run:StoredReview,r:Record<string,unknown>,native:ReaderWorkspace|undefined,isCurrent:Current):Promise<StoredReview>{
    if((run.reviewVersion===3?r.notesDigest!==run.notesDigest:Object.hasOwn(r,'notesDigest'))||Object.hasOwn(r,'notesText')||Object.hasOwn(r,'notesDocumentId'))throw Error('返回的复习任务与此次授权的笔记范围或摘要不符');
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
    if(run.reviewVersion===3){
      notesText=await this.notesText(native,isCurrent);
      if(!notesText||await sha256Text(notesText)!==run.notesDigest)return rejectRun(run,'生成期间本篇阅读笔记已变化，请根据当前笔记重新生成。');
    }
    const source=await this.snapshot(run.workId,run.sourceId);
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
      return this.update(latest,latest.previousReady,()=>this.current(isCurrent));
    });
  }
}

export class ReviewService extends ScopedReviews {
  private readonly settings=this.workPreferences();
  constructor(options:ReviewServiceOptions){super(options,{controller:new AbortController(),queues:new Map()});}
  generationSettings(){return this.settings;}
  forReading(workId:string,workspace:ReaderWorkspace,isCurrent?:Current){return this.selectReading(workId,workspace,isCurrent);}
  dispose(){this.close();}
}
