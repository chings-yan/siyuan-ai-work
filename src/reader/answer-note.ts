import {readerAnswerAttribution} from '../../scripts/reader-map-passages.mjs';
import {isValidDocumentRootId} from '../core.ts';
import {escapeMessage} from '../message-renderer.ts';
import {adoptionDigest} from '../work/answer-adoption.ts';
import {readerNoteId,type ReaderChapterAnswer,type ReaderWorkspace} from './contracts.ts';
import {isReaderNoteHeading} from './note-selection.ts';

export const READER_ANSWER_ATTR = 'custom-hermes-reader-answer';
export const READER_ANSWER_AFTER = 'custom-hermes-reader-answer-after';
const hash = (x:unknown):x is string => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const chat = (x:unknown):x is string => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x);
const message = (x:unknown):x is string => typeof x === 'string' && /^[1-9]\d*$/.test(x) && Number.isSafeInteger(Number(x));
const doc = isValidDocumentRootId;

interface AnswerIdentity {
  workId:string; chatId:string; sessionDigest:string; messageId:string;
  workspaceId:string; sourceDocumentId:string; notesDocumentId:string; headingId:string;
}
export interface ReaderAnswerSave extends AnswerIdentity {
  schemaVersion:1; blockId:string; contentDigest:string; state:'pending'|'ready'|'cancelled';
}
function destinationKey(a:AnswerIdentity):Promise<string> {
  return adoptionDigest(JSON.stringify([a.workId,a.chatId,a.sessionDigest,a.messageId,a.notesDocumentId,a.headingId]));
}

/** The dialog previews exactly the editable paragraph that the native note receives. */
export function attributedReaderAnswer(content:string):string {
  return (readerAnswerAttribution+'\n') + content.replace(/\r\n?/g,'\n');
}

export async function prepareAnswerSave(w:ReaderWorkspace, headingId:string, a:ReaderChapterAnswer) {
  if (!doc(a.workId) || !doc(headingId) || !chat(a.chatId) || !message(a.messageId) || typeof a.sessionId !== 'string' ||
      !a.sessionId.trim() || a.sessionId.length > 512 || /[\u0000\r\n]/.test(a.sessionId)) throw Error('回答或目标章节的身份无效。');
  if (typeof a.content !== 'string' || !a.content.trim() || /[\u0000\uD800-\uDFFF]/u.test(a.content)) throw Error('回答正文为空或包含无法完整写入的字符。');
  const {workspaceId,sourceDocumentId} = w, notesDocumentId=readerNoteId(w);
  const identity:AnswerIdentity = {workId:a.workId,chatId:a.chatId,sessionDigest:await adoptionDigest(a.sessionId),messageId:a.messageId,
    workspaceId,sourceDocumentId,notesDocumentId,headingId};
  const keyDigest = await destinationKey(identity), contentDigest = await adoptionDigest(a.content);
  return {identity,keyDigest,contentDigest,text:attributedReaderAnswer(a.content)};
}

/** Shared by live recovery and the offline private-data inheritance validator. */
export async function parseReaderAnswerSave(value:unknown, keyDigest:string):Promise<ReaderAnswerSave|null> {
  if (value === undefined || value === '') return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('回答保存记录损坏。');
  const v = value as Record<string,unknown>;
  const fields = ['schemaVersion','workId','chatId','sessionDigest','messageId','workspaceId','sourceDocumentId','notesDocumentId','headingId','blockId','contentDigest','state'];
  if (Object.keys(v).length !== fields.length || !fields.every(k=>Object.hasOwn(v,k)) || v.schemaVersion!==1 ||
      ![v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.headingId,v.blockId,v.workId].every(doc) ||
      new Set([v.workspaceId,v.sourceDocumentId,v.notesDocumentId,v.headingId,v.blockId]).size !== 5 ||
      !chat(v.chatId) || !hash(v.sessionDigest) || !message(v.messageId) || !hash(v.contentDigest) ||
      (v.state !== 'pending' && v.state !== 'ready' && v.state !== 'cancelled')) throw Error('回答保存记录身份或格式损坏。');
  const entry = v as unknown as ReaderAnswerSave;
  if (await destinationKey(entry) !== keyDigest) throw Error('回答保存记录与本次聊天或章节不符。');
  return entry;
}

export function answerBlockDom(blockId:string, keyDigest:string, after:string, text:string, children:readonly unknown[]):string {
  if (children.length >= 5000) throw Error('笔记已达到 5000 个直接子块的完整读回上限。');
  const data = `<div data-type="NodeParagraph" data-node-id="${blockId}" class="p" ${READER_ANSWER_ATTR}="${keyDigest}" ${READER_ANSWER_AFTER}="${after}"><div contenteditable="true" spellcheck="false">${escapeMessage(text)}</div><div class="protyle-attr" contenteditable="false"></div></div>`;
  // The native receipt includes the DOM, and getChildBlocks includes both plain text and Markdown for each sibling.
  const child = {id:blockId,type:'p',content:text,markdown:text};
  const size = (v:unknown) => new TextEncoder().encode(JSON.stringify(v).replace(/[<>&\u2028\u2029]/gu,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))).length;
  if (Math.max(size(data),size([...children,child])) > 2*1024*1024 - 4096) throw Error('回答和现有笔记超过思源正文完整读回的大小限制。');
  return data;
}

export function answerChapter<T extends {id:string;type:string;subType?:string}>(children:T[], headingId:string, linked=false) {
  if (children.some(b=>b.type==='h' && !/^h[1-6]$/.test(b.subType ?? ''))) throw Error('笔记标题层级不完整。');
  const start = children.findIndex(b=>b.id===headingId && isReaderNoteHeading(b,linked));
  if (start < 0) throw Error('目标笔记章节已移动、删除或变更层级。');
  const level = Number(children[start].subType![1]);
  const end = children.findIndex((b,i)=>i>start && b.type==='h' && Number(b.subType![1])<=level);
  const section = children.slice(start,end < 0 ? undefined : end);
  return {section, nextId:children[end]?.id ?? null, tailId:section[section.length-1].id};
}
