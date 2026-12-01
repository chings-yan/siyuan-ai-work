import {BridgeError,checkedBridgeUrl,createBridgeClient,isValidDocumentRootId,type BridgeConfig,type ReaderMapRunKey} from '../bridge.ts';
import {adoptionDigest as sha256Text} from '../work/answer-adoption.ts';
import {pairedBridgeNamespace} from '../work/reply-sync.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderAiContextPort} from './ai-context.ts';
import type {ReaderWorkspace} from './contracts.ts';
import {isMapQualityIssue,MapQualityError,readQualityTree} from './map-quality.ts';
import {generationAgentMatches,generationReceiptId,hash,isReaderApiFailure,label,operation,readGeneratedTree,readGenerationCatalog,readerApiFailure,readerRunSource,record,validateChoice,validateWorkMapPreview,type GenerationReceipt,type WorkMapArchive,type WorkMapCaptureOptions,type WorkMapChoice,type WorkMapDraft,type WorkMapPort} from './work-map-types.ts';

type Config=Pick<BridgeConfig,'bridgeUrl'|'capabilityToken'>;
type Client=Pick<ReturnType<typeof createBridgeClient>,'mapAgents'|'startMapRun'|'inspectMapRun'>;
interface Options {
  storage:StoragePort;config:()=>Config;context:ReaderAiContextPort;archive:WorkMapArchive;
  checkWork:(workId:string)=>Promise<void>;
  workspace:(workId:string,sourceId:string,workspaceId:string)=>Promise<ReaderWorkspace>;
  client?:(config:BridgeConfig,root:string)=>Client;
  withWriter?:<T>(workId:string,run:()=>Promise<T>)=>Promise<T>;
}
interface Entry extends WorkMapDraft {sourceDigest:string;pairing:string;focusDigest?:string;apiReceipt?:GenerationReceipt}
interface Session {config:Config;pairing:string}
const key=(workId:string)=>'reader-work-map-draft-v1-'+workId;
const publicDraft=({sourceDigest:_,pairing:__,focusDigest:___,apiReceipt:____,...draft}:Entry):WorkMapDraft=>structuredClone(draft);
const owns=(entry:Entry|null,id:string):entry is Entry=>entry!==null&&entry.operationId===id;
const sameAgent=(a:WorkMapChoice,b:WorkMapChoice)=>a.agentId===b.agentId&&a.profile===b.profile&&a.identity===b.identity&&a.connectionId===b.connectionId&&a.installId===b.installId&&a.name===b.name;
const sameRun=(entry:Entry|null,run:Entry):entry is Entry=>owns(entry,run.operationId)&&entry.workId===run.workId&&entry.workspaceId===run.workspaceId&&entry.sourceDocumentId===run.sourceDocumentId&&
  entry.sourceDigest===run.sourceDigest&&entry.pairing===run.pairing&&entry.qualityVersion===run.qualityVersion&&entry.focusDigest===run.focusDigest&&sameAgent(entry.agent,run.agent);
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
  const invalid=()=>Error('此 Work 的导图草稿损坏，已停止写入');
  if(!record(v)||v.schemaVersion!==1||v.workId!==workId||!Object.hasOwn(v,'draft'))throw invalid();
  if(v.draft===null)return null;
  const d=v.draft;
  if(!record(d)||d.workId!==workId||!operation(d.operationId)||!isValidDocumentRootId(d.sourceDocumentId)||!isValidDocumentRootId(d.workspaceId)||
     !label(d.sourceTitle)||!hash(d.sourceDigest)||typeof d.pairing!=='string'||!/^bridge:[a-f0-9]{64}$/.test(d.pairing)||!['pending','preview','rejected'].includes(String(d.state)))throw invalid();
  if(Object.hasOwn(d,'qualityVersion')){
    if(d.qualityVersion!==2||typeof d.focus!=='string'||normalizedFocus(d.focus)!==d.focus||!hash(d.focusDigest)||await sha256Text(d.focus)!==d.focusDigest)throw invalid();
  }else if(Object.hasOwn(d,'focus')||Object.hasOwn(d,'focusDigest')||d.state==='rejected')throw invalid();
  const agent=validateChoice(d.agent);
  if(Object.hasOwn(d,'apiReceipt')){
    const receipt=d.apiReceipt;
    if(agent.connectionId!=='reader-model-api'||d.state!=='pending'||!record(receipt)||Object.keys(receipt).length!==2||
      !generationReceiptId(receipt.contextId)||receipt.taskId!==null&&!generationReceiptId(receipt.taskId))throw invalid();
  }
  if(d.state==='rejected'?!(isMapQualityIssue(d.issue)||agent.connectionId==='reader-model-api'&&isReaderApiFailure(d.issue)):Object.hasOwn(d,'issue'))throw invalid();
  if(Object.hasOwn(d,'savePending')&&(d.savePending!==true||d.state!=='preview'))throw invalid();
  if(d.state==='preview'){
    const p=validateWorkMapPreview(d.preview);
    if(p.operationId!==d.operationId||p.workId!==workId||p.workspaceId!==d.workspaceId||p.sourceDocumentId!==d.sourceDocumentId||
       p.sourceSnapshotDigest!==d.sourceDigest||p.sourceTitle!==d.sourceTitle||p.agentIdentity!==agent.identity||
       !generationAgentMatches(p.generatedBy.agent,agent)||
       p.quality?.version!==d.qualityVersion||p.quality?.focus!==d.focus)throw invalid();
  }else if(Object.hasOwn(d,'preview'))throw invalid();
  return structuredClone(d) as unknown as Entry;
}

/** One local preview per Work. Each accepted save creates an independent immutable native map. */
export class WorkMapService implements WorkMapPort {
  private readonly catalogs=new Map<string,{pairing:string;agents:WorkMapChoice[]}>();
  private readonly queues=new Map<string,Promise<unknown>>();
  private readonly lifetime=new AbortController();
  constructor(private readonly options:Options){}
  dispose(){this.lifetime.abort();this.catalogs.clear();}
  private async work(id:string){if(this.lifetime.signal.aborted)throw Error('Reader 导图已关闭');if(!isValidDocumentRootId(id))throw Error('Work 标识无效');await this.options.checkWork(id);}
  private async session():Promise<Session>{
    const raw=this.options.config(),config={bridgeUrl:checkedBridgeUrl(raw.bridgeUrl),capabilityToken:raw.capabilityToken};
    if(!config.capabilityToken)throw Error('请先在 Hermes 助手连接设置中配对 Bridge');
    return {config,pairing:await pairedBridgeNamespace(config.bridgeUrl,config.capabilityToken)};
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
        if(e.status===404&&!e.code||e.code==='not_found')throw Error('当前 Bridge 未提供此 AI 导图接口，请更新配套 Bridge');
        if(e.code==='reader_map_unconfigured')throw Error('请在阅读 AI 设置中配置 Hermes A2A 或模型 API');
      }
      throw e;
    }
  }
  private async catalog(workId:string,s:Session):Promise<WorkMapChoice[]>{
    const v=await this.request(workId,s,20000,b=>b.mapAgents());
    if(!Array.isArray(v.qualityVersions)||!v.qualityVersions.includes(2))throw Error('请更新配套 Bridge 以生成带原文依据的 AI 导图，然后刷新 Agent 目录');
    return readGenerationCatalog(v.agents);
  }
  async agents(workId:string){
    await this.work(workId);const s=await this.session(),agents=await this.catalog(workId,s);
    this.catalogs.set(workId,{pairing:s.pairing,agents:structuredClone(agents)});return agents;
  }
  async preferredAgent(workId:string):Promise<WorkMapChoice|null>{
    await this.work(workId);const v=await this.options.storage.loadData('reader-map-agent-v1-'+workId);
    if(v===undefined||v==='')return null;
    if(!record(v)||v.schemaVersion!==1||v.workId!==workId||!label(v.pairing)||!/^bridge:[a-f0-9]{64}$/.test(v.pairing))throw Error('导图默认 Agent 记录不完整');
    if(v.pairing!==(await this.session()).pairing)throw Error('导图默认 Agent 来自其他配对，请重新选择');
    return validateChoice(v.agent);
  }
  async setPreferredAgent(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean){
    await this.work(workId);const s=await this.session(),catalog=this.catalogs.get(workId);
    if(!catalog||catalog.pairing!==s.pairing||!catalog.agents.some(a=>sameAgent(a,agent)))throw Error('请从已核验的当前目录重新选择 Agent');
    await this.change(workId,async()=>{
      if(!(await this.catalog(workId,s)).some(a=>sameAgent(a,agent)))throw Error('请从已核验的当前目录重新选择 Agent');
      await this.work(workId);
      this.assertSession(s);
      if(isCurrent&&!isCurrent())throw Error('导图设置已关闭或页面已切换，请重新选择');
      await this.options.storage.saveData('reader-map-agent-v1-'+workId,{schemaVersion:1,workId,pairing:s.pairing,agent:validateChoice(agent)});
      const result=await this.preferredAgent(workId);if(!result||!sameAgent(result,agent))throw Error('设定导图默认 Agent 的写后核验失败');
    });
  }
  private async entry(workId:string){return decode(await this.options.storage.loadData(key(workId)),workId);}
  async current(workId:string){await this.work(workId);const e=await this.entry(workId);return e?publicDraft(e):null;}
  private async write(workId:string,entry:Entry|null){
    const value={schemaVersion:1,workId,draft:entry};await decode(value,workId);
    await this.options.storage.saveData(key(workId),value);
    const readback=await this.options.storage.loadData(key(workId));
    if(!record(readback)||JSON.stringify(await decode(readback,workId))!==JSON.stringify(entry))throw Error('导图草稿写后核验失败，请重新打开并检查此 Work');
  }
  private async lock<T>(workId:string,run:()=>Promise<T>):Promise<T>{
    if(this.options.withWriter)return this.options.withWriter(workId,run);
    if(!globalThis.navigator?.locks)throw Error('当前环境缺少导图草稿写入锁');
    return navigator.locks.request('hermes-reader-map-draft:'+workId,{ifAvailable:true},async l=>{
      if(!l)throw Error('另一个窗口正在更改此 Work 的导图草稿');return run();
    });
  }
  private change<T>(workId:string,run:()=>Promise<T>):Promise<T>{
    const next=(this.queues.get(workId)??Promise.resolve()).then(()=>this.lock(workId,run));
    const tail=next.catch(()=>{});this.queues.set(workId,tail);
    void tail.finally(()=>{if(this.queues.get(workId)===tail)this.queues.delete(workId);});return next;
  }
  private runKey(e:Entry):ReaderMapRunKey {
    return {operationId:e.operationId,sourceId:e.sourceDocumentId,sourceDigest:e.sourceDigest,agentId:e.agent.agentId,agentIdentity:e.agent.identity,...readerRunSource(e.agent),
      ...(e.qualityVersion===2?{qualityVersion:2,focusDigest:e.focusDigest}:{})};
  }
  private async snapshot(workId:string,sourceId:string){
    const s=await this.options.context.capture(workId,sourceId,'document');
    if(s.kind!=='document'||s.documentId!==sourceId||!hash(s.digest)||!label(s.title)||!s.text.trim()||s.text.length>60000)throw Error('当前原文没有可核验的全文内容');
    return {...s,digest:s.digest};
  }
  async generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options:WorkMapCaptureOptions={}){
    await this.work(workId);
    const {sourceDocumentId:sourceId,workspaceId}=workspace;
    const focus=normalizedFocus(options.focus===undefined?'':options.focus);
    if(focus===null)throw Error('阅读重点须为单行纯文本，最多 400 个字符');
    const replaceId=options.replaceRejectedOperationId;
    const assertCanStart=(current:Entry|null)=>{
      if(replaceId===undefined){
        if(current)throw Error('此 Work 已有导图生成记录，请先核对、保存、放弃或重做');
      }else if(!owns(current,replaceId)||current.state!=='rejected'||current.sourceDocumentId!==sourceId||current.workspaceId!==workspaceId){
        throw Error('待重做的生成记录与当前 Work、原文或阅读工作区不符，请刷新');
      }
    };
    const isCurrent=()=>{if(options.isCurrent&&!options.isCurrent())throw Error('阅读资料已切换，请在当前原文重新生成');};
    isCurrent();const s=await this.session(),prior=this.catalogs.get(workId);
    if(!prior||prior.pairing!==s.pairing||!prior.agents.some(a=>sameAgent(a,agent)))throw Error('请刷新目录并选择本机可用的 Agent');
    assertCanStart(await this.entry(workId));
    const live=(await this.catalog(workId,s)).find(a=>sameAgent(a,agent));if(!live)throw Error('所选 Agent 身份已变化，请刷新目录');
    await this.options.workspace(workId,sourceId,workspaceId);await options.beforeCapture?.();isCurrent();
    const snap=await this.snapshot(workId,sourceId);isCurrent();
    const e:Entry={workId,workspaceId,sourceDocumentId:sourceId,sourceTitle:snap.title,sourceDigest:snap.digest,
      qualityVersion:2,focus,focusDigest:await sha256Text(focus),state:'pending',operationId:crypto.randomUUID(),agent:live,pairing:s.pairing};
    const submission=await this.change(workId,async()=>{
      const previous=await this.entry(workId);
      assertCanStart(previous);isCurrent();this.assertSession(s);
      try{
        await this.write(workId,e);
        await this.options.context.revalidate(workId,sourceId);isCurrent();
        // Submit while owning the reservation; release the writer while Hermes processes it.
        const response=this.request(workId,s,210000,b=>b.startMapRun({...this.runKey(e),sourceTitle:snap.title,text:snap.text,focus}));
        void response.catch(()=>{}); // A transport failure can precede the writer's release.
        return {response};
      }catch(err){
        if(owns(await this.entry(workId),e.operationId))await this.write(workId,previous);
        throw err;
      }
    });
    return this.receive(e,s,submission.response);
  }
  async inspect(workId:string){
    await this.work(workId);const e=await this.entry(workId);
    if(!e)throw Error('当前 Work 没有待核对的生成任务');if(e.state!=='pending')return publicDraft(e);
    const s=await this.session();if(s.pairing!==e.pairing)throw Error('请恢复发起生成时的 Bridge 配对');
    return this.receive(e,s,this.request(workId,s,30000,b=>b.inspectMapRun(this.runKey(e))));
  }
  private async receive(e:Entry,s:Session,response:Promise<Record<string,unknown>>){
    let data:Record<string,unknown>;
    try{data=await response;}
    catch(error){
      const issue=e.agent.connectionId==='reader-model-api'&&error instanceof BridgeError&&readerApiFailure(error.code);
      if(!issue)throw error;
      await this.work(e.workId);
      return this.finish(e,s,{state:'rejected',issue});
    }
    return this.publish(e,s,data);
  }
  private async publish(e:Entry,s:Session,r:Record<string,unknown>){
    if(r.operationId!==e.operationId||r.workId!==e.workId||r.sourceId!==e.sourceDocumentId||r.sourceDigest!==e.sourceDigest||r.agentIdentity!==e.agent.identity||
      !generationAgentMatches(r.agent,e.agent)||Object.hasOwn(r,'connectionId')&&r.connectionId!==e.agent.connectionId)throw Error('返回的任务与发起生成的 Work、原文或 Agent 不符');
    if(r.qualityVersion!==e.qualityVersion||r.focusDigest!==e.focusDigest)throw Error('返回的导图版本或阅读重点与原请求不符，请核对原任务');
    let apiReceipt:GenerationReceipt|undefined;
    if(e.agent.connectionId==='reader-model-api'){
      if(!generationReceiptId(r.contextId)||r.taskId!==null&&!generationReceiptId(r.taskId))throw Error('模型 API 导图回执格式无效');
      apiReceipt=checkedReceipt(e.apiReceipt,{contextId:r.contextId,taskId:r.taskId});
    }
    if(r.state==='pending'){
      if(apiReceipt)return this.finish(e,s,{state:'pending'},apiReceipt);
      const latest=await this.entry(e.workId);if(!sameRun(latest,e))throw Error('此生成请求已变更');return publicDraft(latest);
    }
    if(r.state!=='complete'||!label(r.taskId)||!label(r.contextId)||!label(r.generatedAt,64)||!Number.isFinite(Date.parse(r.generatedAt))||typeof r.output!=='string')throw Error('执行来源或任务结果无法核验');
    await this.work(e.workId);await this.options.context.revalidate(e.workId,e.sourceDocumentId);
    const source=await this.snapshot(e.workId,e.sourceDocumentId);
    if(source.digest!==e.sourceDigest)throw Error('原文已变化，无法用当前正文核验旧任务的引文；可放弃此次生成');
    const {agentId,profile,connectionId,installId}=e.agent;
    let outcome:Pick<WorkMapDraft,'state'|'preview'|'issue'>;
    try{
      const generated=e.qualityVersion===2?readQualityTree(r.output,e.sourceDocumentId,e.sourceDigest,source.text,e.focus!):
        readGeneratedTree(r.output,e.sourceDocumentId,e.sourceDigest,source.text);
      const preview=validateWorkMapPreview({workId:e.workId,operationId:e.operationId,workspaceId:e.workspaceId,sourceDocumentId:e.sourceDocumentId,
        sourceTitle:e.sourceTitle,sourceSnapshotDigest:e.sourceDigest,agentIdentity:e.agent.identity,...generated,
        generatedBy:{agent:{agentId,profile,connectionId,installId},runId:r.taskId,originChatId:r.contextId,generatedAt:r.generatedAt}});
      outcome={state:'preview',preview};
    }catch(err){
      if(e.qualityVersion!==2||!(err instanceof MapQualityError))throw err;
      outcome={state:'rejected',issue:err.message};
    }
    return this.finish(e,s,outcome,apiReceipt);
  }
  private finish(e:Entry,s:Session,outcome:Pick<WorkMapDraft,'state'|'preview'|'issue'>,reply?:GenerationReceipt){
    return this.change(e.workId,async()=>{
      this.assertSession(s);const current=await this.entry(e.workId);if(!sameRun(current,e))throw Error('该生成请求已放弃或替换');
      if(current.state!=='pending')return publicDraft(current);
      const {apiReceipt:previous,...draft}=current;
      const receipt=reply&&checkedReceipt(previous,reply);
      if(outcome.state==='pending'&&receipt&&previous?.contextId===receipt.contextId&&previous.taskId===receipt.taskId)return publicDraft(current);
      const updated:Entry={...draft,...outcome};
      if(outcome.state==='pending'&&receipt)updated.apiReceipt=receipt;
      await this.write(e.workId,updated);return publicDraft(updated);
    });
  }
  async discard(workId:string,id:string){
    await this.work(workId);await this.change(workId,async()=>{
      const e=await this.entry(workId);
      if(!owns(e,id))throw Error('待放弃的导图草稿已变化');
      if(e.savePending&&await this.options.archive.workMapSaveStarted?.(workId,id)!==false)
        throw Error('原生保存已经开始，请继续保存并核对同一份成果');
      await this.write(workId,null);
    });
  }
  async save(workId:string,id:string){
    await this.work(workId);return this.change(workId,async()=>{
      const e=await this.entry(workId);if(!owns(e,id)||!e.preview||e.state!=='preview')throw Error('此 Work 没有该任务的有效预览');
      const workspace=await this.options.workspace(workId,e.sourceDocumentId,e.workspaceId);
      // Only an existing native reservation may finish after a material leaves the Work.
      const reserved=e.savePending&&await this.options.archive.workMapSaveStarted?.(workId,id)===true;
      if(!reserved)await this.options.context.revalidate(workId,e.sourceDocumentId);
      if(!e.savePending)await this.write(workId,{...e,savePending:true});
      const map=await this.options.archive.saveWorkMap(workId,workspace,e.preview);
      if(map.operationId!==id||map.workId!==workId||map.workspaceId!==e.workspaceId||map.sourceDocumentId!==e.sourceDocumentId||!isValidDocumentRootId(map.mapDocumentId)||
        map.agentIdentity!==e.agent.identity||!generationAgentMatches(map.generatedBy?.agent,e.agent)||map.sourceSnapshotDigest!==e.sourceDigest||
        map.generatedBy.runId!==e.preview.generatedBy.runId||map.generatedBy.originChatId!==e.preview.generatedBy.originChatId)throw Error('保存结果与当前预览归属不符');
      await this.write(workId,null);return map;
    });
  }
  async list(workId:string){await this.work(workId);return this.options.archive.listWorkMaps(workId);}
  async load(workId:string,id:string){await this.work(workId);return this.options.archive.loadWorkMap(workId,id);}
}

export { decode as parseWorkMapDraft };
