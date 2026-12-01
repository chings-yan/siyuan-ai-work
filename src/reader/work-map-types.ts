import {validateQualitySnapshot,type WorkMapQuality} from './map-quality.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {ReaderAiMap, ReaderTreeNode, ReaderWorkspace} from './contracts.ts';

export type WorkMapAgent = ReaderAiMap['generatedBy']['agent'];
export interface GenerationReceipt {contextId:string;taskId:string|null}
export const generationReceiptId=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/.test(value);
export interface WorkMapChoice extends WorkMapAgent {name:string; installId:null; identity:string}
export interface WorkMapPreview {
  operationId:string; workId:string; workspaceId:string; sourceDocumentId:string;
  sourceTitle:string; sourceSnapshotDigest:string; agentIdentity:string; title:string;
  tree:ReaderTreeNode; generatedBy:ReaderAiMap['generatedBy'];quality?:WorkMapQuality;
}
export interface SavedWorkMap extends ReaderAiMap {quality?:WorkMapQuality;workId:string;sourceTitle:string;operationId:string;agentIdentity:string}
export interface WorkMapSummary {mapDocumentId:string;title:string;sourceDocumentId:string;sourceTitle:string;workspaceId:string}
export interface WorkMapArchive {
  workMapSaveStarted?(workId:string,operationId:string):Promise<boolean>;
  listWorkMaps(workId:string):Promise<WorkMapSummary[]>;
  loadWorkMap(workId:string,mapDocumentId:string):Promise<SavedWorkMap>;
  saveWorkMap(workId:string,workspace:ReaderWorkspace,preview:WorkMapPreview):Promise<SavedWorkMap>;
}
export interface WorkMapDraft {
  state:'pending'|'preview'|'rejected';qualityVersion?:2;focus?:string;issue?:string;operationId:string;workId:string;workspaceId:string;sourceDocumentId:string;
  sourceTitle:string;agent:WorkMapChoice;preview?:WorkMapPreview;savePending?:true;
}
export interface WorkMapCaptureOptions {focus?:string;replaceRejectedOperationId?:string;beforeCapture?:()=>Promise<void>;isCurrent?:()=>boolean}
export interface WorkMapPort {
  agents(workId:string):Promise<WorkMapChoice[]>;
  preferredAgent?(workId:string):Promise<WorkMapChoice|null>;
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
function agent(v:unknown):v is WorkMapAgent&Record<string,unknown> {
  return record(v)&&v.installId===null&&label(v.profile,256)&&
    ((v.connectionId==='hermes-a2a-local'&&label(v.agentId,128))||(v.connectionId==='reader-model-api'&&v.agentId==='reader-api'));
}
export function validateChoice(v:unknown):WorkMapChoice {
  if(!record(v)||!agent(v)||!label(v.name)||!hash(v.identity))throw Error('阅读生成目录缺少可核验的来源身份');
  return {agentId:v.agentId,profile:v.profile,connectionId:v.connectionId,installId:null,name:v.name,identity:v.identity};
}
export function readGenerationCatalog(value:unknown):WorkMapChoice[] {
  if(!Array.isArray(value)||value.length>128)throw Error('阅读生成目录格式无效');
  const agents=value.map(validateChoice),routes=agents.map(a=>a.connectionId+':'+a.agentId);
  if(new Set(routes).size!==agents.length||new Set(agents.map(a=>a.identity)).size!==agents.length)throw Error('阅读生成目录身份重复');
  return agents;
}
export function generationAgentMatches(value:unknown,choice:WorkMapAgent):boolean {
  return agent(value)&&value.connectionId===choice.connectionId&&value.agentId===choice.agentId&&value.profile===choice.profile&&value.installId===choice.installId;
}
export function readerRunSource(choice:WorkMapChoice):{connectionId?:'reader-model-api'} {
  return choice.connectionId==='reader-model-api'?{connectionId:'reader-model-api'}:{};
}
const apiFailures=new Map([
  ['reader_api_auth','模型 API 拒绝了凭证或访问权限，请检查 API 设置后重新生成。'],
  ['reader_api_rejected','模型 API 拒绝了此次请求，请检查模型设置后重新生成。'],
  ['reader_api_unverified','模型 API 的响应未通过核验，请检查配置后重新生成。'],
]);
export function readerApiFailure(code:string|undefined){return code&&apiFailures.get(code);}
export function isReaderApiFailure(issue:unknown){return typeof issue==='string'&&[...apiFailures.values()].includes(issue);}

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
  const invalid=()=>Error('AI 导图的工作区、来源、执行记录或树结构不完整');
  if(!record(v)||!operation(v.operationId)||![v.workId,v.workspaceId,v.sourceDocumentId].every(isValidDocumentRootId)||
     !label(v.sourceTitle)||!plain(v.title,256)||!hash(v.sourceSnapshotDigest)||!hash(v.agentIdentity))throw invalid();
  const proof=v.generatedBy;
  if(!record(proof)||!agent(proof.agent)||!label(proof.originChatId)||!label(proof.runId)||!label(proof.generatedAt,64)||!Number.isFinite(Date.parse(proof.generatedAt)))throw invalid();
  const withQuality=Object.hasOwn(v,'quality');
  const seen=new Set<string>();
  const visit=(node:unknown,depth:number)=>{
    if(!record(node)||!only(node,withQuality?['id','text','sourceRefs','children','readingRole','reviewHints']:['id','text','sourceRefs','children'])||!label(node.id,128)||seen.has(node.id)||seen.size>=500||depth>12||
       !plain(node.text,4096)||!Array.isArray(node.children)||!Array.isArray(node.sourceRefs)||node.sourceRefs.length>1)throw invalid();
    seen.add(node.id);
    for(const ref of node.sourceRefs)if(!record(ref)||!only(ref,withQuality?['kind','documentId','digest','quote','passage']:['kind','documentId','digest','quote'])||ref.kind!=='document'||ref.documentId!==v.sourceDocumentId||ref.digest!==v.sourceSnapshotDigest||!quotation(ref.quote))throw invalid();
    for(const child of node.children)visit(child,depth+1);
  };
  visit(v.tree,0);
  if(withQuality)validateQualitySnapshot(v.quality,v.tree as ReaderTreeNode);
  return structuredClone(v) as unknown as WorkMapPreview;
}
