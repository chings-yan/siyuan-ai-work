import type {ReadingModelCatalog} from './generation-catalog.ts';
import type {GenerationAgentPreference} from './generation-model-service.ts';
import {validateQualitySnapshot,type WorkMapQuality} from './map-quality.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderAiMap, ReaderMapScope, ReaderTreeNode, ReaderWorkspace} from './contracts.ts';
import {checkedMapScope,type WorkMapSourceInput} from './map-scope.ts';
import type {MapNoteChange,MapNoteSnapshot} from './map-annotations.ts';

export type WorkMapAgent = ReaderAiMap['generatedBy']['agent'];
export interface GenerationReceipt {contextId:string;taskId:string|null}
export const generationReceiptId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/.test(value);
export interface WorkMapChoice extends WorkMapAgent {name:string; identity:string}
export interface WorkMapPreview {
  scope?:ReaderMapScope;
  operationId:string; workId:string; workspaceId:string; sourceDocumentId:string;
  sourceTitle:string; sourceSnapshotDigest:string; agentIdentity:string; title:string;
  tree:ReaderTreeNode; generatedBy:ReaderAiMap['generatedBy'];quality?:WorkMapQuality;
}
export interface SavedWorkMap extends ReaderAiMap {quality?:WorkMapQuality;workId:string;sourceTitle:string;operationId:string;agentIdentity:string}
// A local projection and a native saved map share display/annotation identity,
// but a projection has no agent receipt and cannot enter the AI archive.
export type AnnotatableMap=Pick<SavedWorkMap,'workId'|'mapDocumentId'|'sourceDocumentId'|'sourceSnapshotDigest'|'operationId'|'title'|'tree'>;
export interface WorkMapSummary {mapDocumentId:string;title:string;sourceDocumentId:string;sourceTitle:string;workspaceId:string}
export interface WorkMapArchive {
  loadWorkMapNotes?(workId:string,mapId:string):Promise<MapNoteSnapshot>;
  saveWorkMapNote?(workId:string,mapId:string,change:MapNoteChange):Promise<MapNoteSnapshot>;
  workMapSaveStarted?(workId:string,operationId:string):Promise<boolean>;
  listWorkMaps(workId:string):Promise<WorkMapSummary[]>;
  loadWorkMap(workId:string,mapDocumentId:string):Promise<SavedWorkMap>;
  saveWorkMap(workId:string,workspace:ReaderWorkspace,preview:WorkMapPreview,verifyScope?:()=>Promise<void>):Promise<SavedWorkMap>;
}
export interface WorkMapDraft {
  scope?:ReaderMapScope;
  previewUnavailable?:string;
  state:'pending'|'preview'|'rejected';qualityVersion?:2;focus?:string;issue?:string;operationId:string;workId:string;workspaceId:string;sourceDocumentId:string;
  sourceTitle:string;agent:WorkMapChoice;preview?:WorkMapPreview;savePending?:true;
}
export interface WorkMapProgress {stage:'checking'|'source'|'waiting'|'validating'}
export interface WorkMapCaptureOptions {scope?:WorkMapSourceInput;focus?:string;replaceRejectedOperationId?:string;beforeCapture?:()=>Promise<void>;isCurrent?:()=>boolean;onProgress?:(progress:WorkMapProgress)=>void}
export interface WorkMapPort {
  loadNotes?(workId:string,mapId:string):Promise<MapNoteSnapshot>;
  saveNote?(workId:string,mapId:string,change:MapNoteChange):Promise<MapNoteSnapshot>;
  subscribe?(workId:string,listener:()=>void):()=>void;
  agents(workId:string):Promise<WorkMapChoice[]>;
  modelCatalog?(workId:string):Promise<ReadingModelCatalog>;
  preferredAgent?(workId:string):Promise<WorkMapChoice|null>;
  agentPreference?(workId:string):Promise<GenerationAgentPreference>;
  setPreferredAgent?(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean):Promise<void>;
  current(workId:string):Promise<WorkMapDraft|null>;
  generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options?:WorkMapCaptureOptions):Promise<WorkMapDraft>;
  inspect(workId:string):Promise<WorkMapDraft>;
  discard(workId:string,operationId:string):Promise<void>;
  save(workId:string,operationId:string):Promise<SavedWorkMap>;
  list(workId:string):Promise<WorkMapSummary[]>;
  load(workId:string,mapDocumentId:string):Promise<SavedWorkMap>;
}

export const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const hash=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export const operation=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
export const label=(v:unknown,max=512):v is string=>typeof v==='string'&&!!v.trim()&&v.length<=max&&!/[\x00-\x1f\x7f]/.test(v);
const plain=(v:unknown,max=512):v is string=>label(v,max)&&!/<\/?[A-Za-z][^>]*>/.test(v);
function quotation(v:unknown):v is string {
  return typeof v==='string'&&!!v.trim()&&v.length<=1024&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v);
}
const only=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).every(k=>keys.includes(k));
function agent(v:unknown,identity?:string):v is WorkMapAgent&Record<string,unknown> {
  if(!record(v)||!label(v.profile,256)||!label(v.agentId,128))return false;
  if(v.connectionId==='hermes-a2a-local')return v.installId===null;
  if(v.connectionId==='reader-codex'){
    return v.installId===null&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(v.profile)&&
      /^reader-codex-[a-f0-9]{32}$/.test(v.agentId)&&(identity===undefined||v.agentId==='reader-codex-'+identity.slice(0,32));
  }
  if(v.connectionId==='reader-model-api'){
    return v.installId===null&&(v.agentId==='reader-api'||/^reader-api-[a-f0-9]{32}$/.test(v.agentId)&&
      (identity===undefined||v.agentId==='reader-api-'+identity.slice(0,32)));
  }
  if(v.connectionId!=='reader-hermes')return false;
  const route=/^hermes-(studio|serve)-([a-f0-9]{32})$/.exec(v.agentId);
  if(!route||identity!==undefined&&route[2]!==identity.slice(0,32))return false;
  return route[1]==='studio'?v.installId===null:label(v.installId,256);
}
export function validateChoice(v:unknown):WorkMapChoice {
  if(!record(v)||!hash(v.identity)||!agent(v,v.identity)||!label(v.name)||v.connectionId==='reader-codex'&&v.name!=='Codex')throw Error('阅读生成目录缺少可核验的来源身份');
  return {agentId:v.agentId,profile:v.profile,connectionId:v.connectionId,installId:v.installId,name:v.name,identity:v.identity};
}
export function readGenerationCatalog(value:unknown):WorkMapChoice[] {
  // Bound the decoded A2A, Studio, Serve and configured API inventories before validating individual rows.
  if(!Array.isArray(value)||value.length>32+2048*5+32+16*32*5)throw Error('阅读生成目录格式无效');
  const agents=value.map(validateChoice),routes=agents.map(a=>a.connectionId+':'+a.agentId);
  if(new Set(routes).size!==agents.length||new Set(agents.map(a=>a.identity)).size!==agents.length)throw Error('阅读生成目录身份重复');
  return agents;
}
export function generationAgentMatches(value:unknown,choice:WorkMapAgent):boolean {
  return agent(value)&&value.connectionId===choice.connectionId&&value.agentId===choice.agentId&&value.profile===choice.profile&&value.installId===choice.installId;
}
export function usesBridgeReceipt(choice:WorkMapAgent):boolean {
  return choice.connectionId==='reader-model-api'||choice.connectionId==='reader-hermes'||choice.connectionId==='reader-codex';
}
export function readerRunSource(choice:WorkMapChoice):{connectionId?:'reader-model-api'|'reader-hermes'|'reader-codex';codexModel?:string} {
  const {connectionId}=choice;
  if(connectionId==='reader-codex')return {connectionId,codexModel:choice.profile};
  return connectionId==='reader-model-api'||connectionId==='reader-hermes'?{connectionId}:{};
}
const apiFailures=new Map([
  ['reader_api_auth','模型 API 拒绝了凭证或访问权限，请检查 API 设置后重新生成。'],
  ['reader_api_rejected','模型 API 拒绝了此次请求，请检查模型设置后重新生成。'],
  ['reader_api_unverified','模型 API 的响应未通过核验。请核对服务地址、协议和具体的文本模型 ID。'],
]);
const nativeFailures=new Map([
  ['reader_hermes_auth','Hermes 拒绝了阅读生成授权，请检查本机 Hermes 授权后重新生成。'],
  ['reader_hermes_rejected','Hermes 模型拒绝了本次生成，请在阅读模型中核对后重新生成。'],
  ['reader_hermes_unverified','Hermes 的模型响应无法核验，请核对所选模型后重新生成。'],
  ['reader_hermes_unsupported','此 Hermes 版本未提供所选模型的阅读生成接口，请核对版本后重新生成。'],
]);
const codexFailures=new Map([
  ['chat_codex_login','请用 ChatGPT 登录本机 Codex，再刷新阅读模型。'],
  ['chat_codex_unavailable','本机 Codex CLI 不可用，请确认已安装并能运行 codex。'],
  ['chat_codex_unsupported','本机 Codex CLI 版本或配置不兼容，请核对后再试。'],
  ['chat_codex_target','Codex 账号、ChatGPT 工作空间或模型已变化，请重新选择阅读模型。'],
  ['chat_codex_input','本次材料过长或无法发送，请缩小阅读范围。'],
  ['chat_codex_timeout','Codex 等待超时，原请求未自动重发。'],
  ['chat_codex_interrupted','Codex 生成已停止，原请求未自动重发。'],
  ['chat_codex_failed','Codex 未完成生成，请核对登录、网络和订阅额度。'],
  ['chat_codex_incomplete','Codex 返回的阅读结果不完整或无法核验。'],
]);
function failuresFor(choice:WorkMapAgent){
  if(choice.connectionId==='reader-codex')return codexFailures;
  if(choice.connectionId==='reader-model-api')return apiFailures;
  if(choice.connectionId==='reader-hermes')return nativeFailures;
}
export function generationFailure(choice:WorkMapAgent,code:string|undefined){return code&&failuresFor(choice)?.get(code);}
export function isGenerationFailure(choice:WorkMapAgent,issue:unknown){
  const known=failuresFor(choice);
  return typeof issue==='string'&&!!known&&[...known.values()].includes(issue);
}

/** Only this adapter assigns node IDs and creates refs. Quotes identify the frozen document, never an inferred block. */
export function readGeneratedTree(output:string,sourceId:string,digest:string,sourceText:string):Pick<WorkMapPreview,'title'|'tree'> {
  if(!isValidDocumentRootId(sourceId)||!hash(digest)||typeof output!=='string'||output.length>256000)throw Error('导图结果或来源超出支持范围');
  const raw=output.trim(),fenced=/^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(raw);
  let data:unknown;
  try{data=JSON.parse(fenced?fenced[1]:raw);}catch{throw Error('Agent 返回的导图不是单个有效 JSON');}
  if(!record(data)||!only(data,['title','root'])||!plain(data.title,256))throw Error('导图标题或顶层结构无效');
  let count=0;
  const visit=(v:unknown,depth:number):ReaderTreeNode=>{
    if(!record(v)||!only(v,['text','quote','children'])||!plain(v.text,4096)||!Array.isArray(v.children)||depth>12||++count>500)throw Error('导图需要有效的单根纯文本树，最多 500 个节点、13 层');
    const id='n'+count,sourceRefs:ReaderTreeNode['sourceRefs']=[];
    if(Object.hasOwn(v,'quote')){
      if(!quotation(v.quote)||!sourceText.includes(v.quote))throw Error('节点引文无法在本次原文中核实');
      sourceRefs.push({kind:'document',documentId:sourceId,digest,quote:v.quote});
    }
    return {id,text:v.text,sourceRefs,children:v.children.map(c=>visit(c,depth+1))};
  };
  return {title:data.title,tree:visit(data.root,0)};
}

export function validateWorkMapPreview(v:unknown):WorkMapPreview {
  const invalid=()=>Error('AI 导图的项目、来源、执行记录或树结构不完整');
  if(!record(v)||!operation(v.operationId)||![v.workId,v.workspaceId,v.sourceDocumentId].every(isValidDocumentRootId)||
     !label(v.sourceTitle)||!plain(v.title,256)||!hash(v.sourceSnapshotDigest)||!hash(v.agentIdentity))throw invalid();
  const scope=Object.hasOwn(v,'scope')?checkedMapScope(v.scope,v.sourceDocumentId as string):undefined;
  const proof=v.generatedBy;
  if(!record(proof)||!agent(proof.agent,v.agentIdentity)||!label(proof.originChatId)||!label(proof.runId)||!label(proof.generatedAt,64)||!Number.isFinite(Date.parse(proof.generatedAt)))throw invalid();
  const withQuality=Object.hasOwn(v,'quality');
  const seen=new Set<string>();
  const visit=(node:unknown,depth:number)=>{
    if(!record(node)||!only(node,withQuality?['id','text','sourceRefs','children','readingRole','reviewHints']:['id','text','sourceRefs','children'])||!label(node.id,128)||seen.has(node.id)||seen.size>=500||depth>12||
       !plain(node.text,4096)||!Array.isArray(node.children)||!Array.isArray(node.sourceRefs)||node.sourceRefs.length>1)throw invalid();
    seen.add(node.id);
    for(const ref of node.sourceRefs){
      if(!record(ref)||ref.documentId!==v.sourceDocumentId||ref.digest!==v.sourceSnapshotDigest||!quotation(ref.quote))throw invalid();
      if((scope?.kind==='pdf-pages'||scope?.kind==='pdf-document')){
        if(!withQuality||!only(ref,['kind','documentId','digest','quote','passage','attachmentDocumentId','assetPath','fileDigest','totalPages','page'])||ref.kind!=='pdf-page'||
            ref.attachmentDocumentId!==scope.attachmentDocumentId||ref.assetPath!==scope.assetPath||ref.fileDigest!==scope.fileDigest||ref.totalPages!==scope.totalPages||
            typeof ref.page!=='number'||!Number.isSafeInteger(ref.page)||ref.page<scope.fromPage||ref.page>scope.toPage||!record(ref.passage)||
            ref.passage.section!=='PDF 第 '+ref.page+' 页'||ref.passage.sectionIndex!==ref.page-scope.fromPage+1)throw invalid();
      }else if(!only(ref,withQuality?['kind','documentId','digest','quote','passage']:['kind','documentId','digest','quote'])||ref.kind!=='document')throw invalid();
    }
    for(const child of node.children)visit(child,depth+1);
  };
  visit(v.tree,0);
  if(withQuality)validateQualitySnapshot(v.quality,v.tree as ReaderTreeNode);
  return structuredClone(v) as unknown as WorkMapPreview;
}
