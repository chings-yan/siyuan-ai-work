import {modelAnswerAttribution,readerAnswerAttribution} from '../../scripts/reader-map-passages.mjs';
import {isValidDocumentRootId} from '../core.ts';
import {escapeMessage} from '../message-renderer.ts';
import {adoptionDigest} from '../work/answer-adoption.ts';
import {readerNoteId,type ReaderChapterAnswer,type ReaderReviewResponse,type ReaderWorkspace} from './contracts.ts';
import {isReaderNoteHeading} from './note-selection.ts';

export const READER_ANSWER_ATTR = 'custom-hermes-reader-answer';
export const READER_MODEL_ANSWER_ATTR = 'custom-hermes-reader-model-answer';
export const READER_ANSWER_AFTER = 'custom-hermes-reader-answer-after';
export const READER_REVIEW_ANSWER_ATTR = 'custom-hermes-reader-review-answer';
export const READER_GUIDE_NOTE_ATTR = 'custom-hermes-reader-guide-note';
const hash = (x:unknown):x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const chat = (x:unknown):x is string => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const message = (x:unknown):x is string => typeof x === 'string' && /^[1-9]\d*$/.test(x) && Number.isSafeInteger(Number(x));
const doc = isValidDocumentRootId;

interface AnswerIdentity {
  workId:string; chatId:string; sessionDigest:string; messageId:string;
  workspaceId:string; sourceDocumentId:string; notesDocumentId:string; headingId:string;
  origin?:'model';
}
export interface ReaderAnswerSave extends AnswerIdentity {
  schemaVersion:1; blockId:string; contentDigest:string; state:'pending'|'ready'|'cancelled';
}
interface ReviewAnswerIdentity {
  workId:string; operationId:string; cardIndex:number; workspaceId:string;
  sourceDocumentId:string; notesDocumentId:string; headingId:string;
}
export interface ReaderReviewAnswerSave extends ReviewAnswerIdentity {
  schemaVersion:1; blockId:string; contentDigest:string; state:'pending'|'ready'|'cancelled';
}
function destinationKey(a:AnswerIdentity):Promise<string> {
  const fields=[a.workId,a.chatId,a.sessionDigest,a.messageId,a.notesDocumentId,a.headingId];
  if(a.origin==='model')fields.unshift('model-chat-answer-v1');
  return adoptionDigest(JSON.stringify(fields));
}

/** The dialog previews exactly the editable paragraph that the native note receives. */
export function attributedReaderAnswer(content:string,origin?:'model'):string {
  return (origin==='model'?modelAnswerAttribution:readerAnswerAttribution)+'\n'+content.replace(/\r\n?/g,'\n');
}

function validMessage(id:unknown,origin:unknown):boolean {
  if(origin===undefined)return message(id);
  return origin==='model' && typeof id==='string' && id.endsWith('-assistant') && chat(id.slice(0,-10));
}

export async function prepareAnswerSave(w:ReaderWorkspace, headingId:string, a:ReaderChapterAnswer) {
  if (!doc(a.workId) || !doc(headingId) || !chat(a.chatId) || !validMessage(a.messageId,a.origin) ||
      a.origin==='model' && a.sessionId!==a.chatId || typeof a.sessionId !== 'string' ||
      !a.sessionId.trim() || a.sessionId.length > 512 || /[\u0000\r\n]/.test(a.sessionId)) throw Error('回答或目标章节的身份无效。');
  if (typeof a.content !== 'string' || !a.content.trim() || /[\u0000\uD800-\uDFFF]/u.test(a.content)) throw Error('回答正文为空或包含无法完整写入的字符。');
  const {workspaceId,sourceDocumentId} = w, notesDocumentId=readerNoteId(w);
  const identity:AnswerIdentity = {workId:a.workId,chatId:a.chatId,sessionDigest:await adoptionDigest(a.sessionId),messageId:a.messageId,
    workspaceId,sourceDocumentId,notesDocumentId,headingId,...(a.origin==='model'?{origin:a.origin}:{})};
  const keyDigest = await destinationKey(identity), contentDigest = await adoptionDigest(a.content);
  return {identity,keyDigest,contentDigest,text:attributedReaderAnswer(a.content,a.origin)};
}

/** Shared by live recovery and the offline private-data inheritance validator. */
export async function parseReaderAnswerSave(value:unknown, keyDigest:string, origin?:'model'):Promise<ReaderAnswerSave|null> {
  if (value === undefined || value === '') return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('回答保存记录损坏。');
  const v = value as Record<string,unknown>;
  const fields = ['schemaVersion','workId','chatId','sessionDigest','messageId','workspaceId','sourceDocumentId','notesDocumentId','headingId','blockId','contentDigest','state'];
  if(origin==='model')fields.push('origin');
  if (Object.keys(v).length !== fields.length || !fields.every(k=>Object.hasOwn(v,k)) || v.schemaVersion!==1 ||
      ![v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.headingId,v.blockId,v.workId].every(doc) ||
      new Set([v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.blockId]).size !== 4 ||
      [v.workspaceId,v.sourceDocumentId,v.blockId].includes(v.headingId) ||
      !chat(v.chatId) || !hash(v.sessionDigest) || v.origin!==origin || !validMessage(v.messageId,origin) || !hash(v.contentDigest) ||
      (v.state !== 'pending' && v.state !== 'ready' && v.state !== 'cancelled')) throw Error('回答保存记录身份或格式损坏。');
  const entry = v as unknown as ReaderAnswerSave;
  if (await destinationKey(entry) !== keyDigest) throw Error('回答保存记录与本次聊天或章节不符。');
  return entry;
}

// One confirmed response per card and selected note. Moving the original or
// selecting a different heading on retry must never silently create another copy.
function reviewAnswerKey(a:ReviewAnswerIdentity):Promise<string> {
  return adoptionDigest(JSON.stringify(['review-response-v1',a.workId,a.workspaceId,a.sourceDocumentId,a.operationId,a.cardIndex,a.notesDocumentId]));
}
const cardIndex = (x:unknown):x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x < 5;
export async function prepareReviewAnswerSave(w:ReaderWorkspace, headingId:string, response:ReaderReviewResponse) {
  const notesDocumentId=readerNoteId(w);
  if (![response.workId,w.workspaceId,w.sourceDocumentId,notesDocumentId,headingId].every(doc) ||
      !chat(response.operationId) || !cardIndex(response.cardIndex)) throw Error('题卡或目标章节的身份无效。');
  const content=response.content;
  if (typeof content!=='string' || !content.trim() || content.length>4000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\p{Cs}]/u.test(content)) {
    throw Error('请写下 1 至 4000 字符的有效回答。');
  }
  const text=content.replace(/\r\n?/g,'\n');
  const identity:ReviewAnswerIdentity={workId:response.workId,operationId:response.operationId,cardIndex:response.cardIndex,
    workspaceId:w.workspaceId,sourceDocumentId:w.sourceDocumentId,notesDocumentId,headingId};
  return {identity,keyDigest:await reviewAnswerKey(identity),contentDigest:await adoptionDigest(text),text};
}
export async function parseReviewAnswerSave(value:unknown,keyDigest:string):Promise<ReaderReviewAnswerSave|null> {
  if (value===undefined || value==='') return null;
  const v=value as Partial<ReaderReviewAnswerSave>|null;
  const fields=['schemaVersion','workId','operationId','cardIndex','workspaceId','sourceDocumentId','notesDocumentId','headingId','blockId','contentDigest','state'];
  if (!v || typeof v!=='object' || Array.isArray(v) || v.schemaVersion!==1 ||
      Object.keys(v).length!==fields.length || !fields.every(k=>Object.hasOwn(v,k)) ||
      ![v.workId,v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.headingId,v.blockId].every(doc) ||
      new Set([v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.blockId]).size!==4 ||
      [v.workspaceId,v.sourceDocumentId,v.blockId].includes(v.headingId) || !chat(v.operationId) ||
      !cardIndex(v.cardIndex) || !hash(v.contentDigest) || !['pending','ready','cancelled'].includes(v.state??'')) {
    throw Error('复习回答写入记录损坏，请核对笔记。');
  }
  const entry=v as ReaderReviewAnswerSave;
  if (await reviewAnswerKey(entry)!==keyDigest) throw Error('复习回答写入记录与当前题卡或笔记不符。');
  return entry;
}

export function answerBlockDom(blockId:string, keyDigest:string, after:string, text:string, children:readonly unknown[], marker:typeof READER_ANSWER_ATTR|typeof READER_MODEL_ANSWER_ATTR|typeof READER_REVIEW_ANSWER_ATTR|typeof READER_GUIDE_NOTE_ATTR = READER_ANSWER_ATTR):string {
  if (children.length >= 5000) throw Error('笔记已达到 5000 个直接子块的完整读回上限。');
  const data = `<div data-type="NodeParagraph" data-node-id="${blockId}" class="p" ${marker}="${keyDigest}" ${READER_ANSWER_AFTER}="${after}"><div contenteditable="true" spellcheck="false">${escapeMessage(text)}</div><div class="protyle-attr" contenteditable="false"></div></div>`;
  // The native receipt includes the DOM, and getChildBlocks includes both plain text and Markdown for each sibling.
  const child = {id:blockId,type:'p',content:text,markdown:text};
  const size = (v:unknown) => new TextEncoder().encode(JSON.stringify(v).replace(/[<>&\u2028\u2029]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))).length;
  if (Math.max(size(data),size([...children,child])) > 2*1024*1024 - 4096) throw Error('回答和现有笔记超过思源正文完整读回的大小限制。');
  return data;
}

export function answerChapter<T extends {id:string;type:string;subType?:string;readerLevel?:number}>(children:T[], headingId:string, linked=false) {
  if (children.some(b=>b.type==='h' && !/^h[1-6]$/.test(b.subType ?? ''))) throw Error('笔记标题层级不完整。');
  const start = children.findIndex(b=>b.id===headingId && isReaderNoteHeading(b,linked));
  if (start < 0) throw Error('目标笔记章节已移动、删除或变更层级。');
  const level = Number(children[start].subType![1]);
  const end = children.findIndex((b,i)=>i>start && b.type==='h' && ((!linked&&(!!b.readerLevel||b.subType==='h2'))||Number(b.subType![1])<=level));
  if(!linked&&end>=0&&children[end].readerLevel&&!isReaderNoteHeading(children[end],false))
    throw Error('下一章节的标题层级已变化，请核对后再写入。');
  const section = children.slice(start,end < 0 ? undefined : end);
  return {section, nextId:children[end]?.id ?? null, tailId:section[section.length-1].id};
}
