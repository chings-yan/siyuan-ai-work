import {isArticleQuestionMaterial,type ArticleQuestionMaterial} from '../reader/article-whole.ts';
export interface ModelChatScope {
  kind: 'work' | 'reader' | 'document';
  id: string;
}

/** Public identity of one catalog choice. Provider credentials live with the connection. */
export interface ModelChatTarget {
  kind: 'api' | 'codex' | 'openclaw';
  id: string;
  model: string;
  label: string;
  identity: string;
  /** Absent for a service-managed default. The live catalog isn't persisted with chat history. */
  reasoningEffort?: string;
}
export interface ModelChatReasoning {efforts:string[];defaultEffort?:string}
export type ModelBilling='plan'|'metered'|'local';
export interface ModelChatCatalog {
  billing?:Record<string,ModelBilling>;
  choices:ModelChatTarget[];
  notice?:string;
  issue?:string;
  managed?:boolean;
  reasoning?:Record<string, ModelChatReasoning>;
}
export function isModelChatEffort(value:unknown):value is string {
  return typeof value==='string' && /^[a-z][a-z0-9_-]{0,31}$/.test(value);
}
export function isModelChatReasoning(value:unknown):value is ModelChatReasoning {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const {efforts,defaultEffort}=value as Record<string,unknown>;
  return Object.keys(value).every(key=>key==='efforts'||key==='defaultEffort') &&
    Array.isArray(efforts)&&efforts.length>0&&efforts.length<=32&&efforts.every(isModelChatEffort)&&
    new Set(efforts).size===efforts.length && (defaultEffort===undefined||isModelChatEffort(defaultEffort)&&efforts.includes(defaultEffort));
}

const publicString = (value:unknown, limit:number): value is string =>
  typeof value==='string' && value.length>0 && value.length<=limit && value===value.trim() && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value);

export function isModelChatTarget(value:unknown):value is ModelChatTarget {
  if(!value || typeof value!=='object' || Array.isArray(value))return false;
  const item=value as Record<string,unknown>;
  const custom=Object.hasOwn(item,'reasoningEffort');
  return Object.keys(item).length===(custom?6:5) &&
    (!custom || (item.kind!=='openclaw' && isModelChatEffort(item.reasoningEffort))) && ['kind','id','model','label','identity'].every(k=>Object.hasOwn(item,k)) &&
    (item.kind==='api' || item.kind==='codex' || item.kind==='openclaw') &&
    publicString(item.id,160) && publicString(item.model,128) && publicString(item.label,160) &&
    typeof item.identity==='string' && /^[a-f0-9]{64}$/.test(item.identity);
}

export interface ModelChatMaterialTools {
  search(query:string):Promise<{id:string;title:string}[]>;
  read(id:string):Promise<{id:string;title:string;text:string}>;
}

export interface ModelChatContext {
  title:string;
  text:string;
  sourceDocumentId:string|null;
  revalidate?:()=>Promise<void>;
  tools?:ModelChatMaterialTools;
  pdf?:ReaderPdfQuestionMaterial;article?:ArticleQuestionMaterial;
}

export interface ModelChatShare {id:string;label:string;available?:()=>boolean}
export interface ModelChatMountContext {
  scope:ModelChatScope;
  shares:readonly ModelChatShare[];
  initialShare?:string;
  prepare:(shareId:string,question?:string)=>Promise<ModelChatContext>;
  current:()=>boolean;
  sourceDocumentId?:()=>string|null;
  adopt?:(chatId:string,messageId:string,content:string,current:()=>boolean)=>Promise<void>;
  openPdfPage?:(evidence:ReaderPdfQuestionEvidence,page:number,isCurrent?:()=>boolean)=>Promise<void>;
}
export interface ModelChatPanelHandle {
  dispose():void;
  flushDraft?():Promise<void>;
  visibilityChanged?():void;
  updateShares():void;
  selectShare(id:string):void;
}
import type {ReaderPdfQuestionEvidence,ReaderPdfQuestionMaterial} from '../reader/pdf-question.ts';

