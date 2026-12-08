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
}

const publicString = (value:unknown, limit:number): value is string =>
  typeof value==='string' && value.length>0 && value.length<=limit && value===value.trim() && !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value);

export function isModelChatTarget(value:unknown):value is ModelChatTarget {
  if(!value || typeof value!=='object' || Array.isArray(value))return false;
  const item=value as Record<string,unknown>;
  return Object.keys(item).length===5 && ['kind','id','model','label','identity'].every(k=>Object.hasOwn(item,k)) &&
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

