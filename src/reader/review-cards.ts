import {mapPassages,readerAnswerAttribution} from '../../scripts/reader-map-passages.mjs';

type ReviewVersion = 1 | 2 | 3;
interface ReviewCitation {
  passage: string;
  quote: string;
}

export interface ReviewCard extends ReviewCitation {
  kind: 'recall' | 'explain' | 'apply';
  question: string;
  answer: string;
  takeaway?: string;
  support?: ReviewCitation;
}

const cardFields = ['kind', 'question', 'answer', 'passage', 'quote'];
const distilledFields = [...cardFields, 'takeaway'];
const citationFields = ['passage', 'quote'];
const deckFields = ['version', 'cards'];
const hiddenControl = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\p{Cs}]/u;
const markup = /<!--|<!doctype\b|<\?|<\/?[a-z][\w:-]*(?=[\s/>])[^>]*>|`{3}|~{3}|\[[^\]\r\n]*\]\s*[([]|\[\[[^\]]+\]\]|\(\(\d{14}-[a-z0-9]{7}/i;
const url = /[a-z][a-z\d+.-]*:\/\/|\b(?:javascript|vbscript|mailto):|\b(?:file|siyuan|https?|ftp):[^\s]|\bdata:[^,\s]*,|(?:^|[\s("'=])\/\/[\w[]|\bwww\.[\p{L}\p{N}]/iu;

function exactFields(value: unknown, fields: string[], optional?: string): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
  const size = fields.length + (optional && Object.hasOwn(value, optional) ? 1 : 0);
  return Object.keys(value).length === size && fields.every(key => Object.hasOwn(value, key));
}

function plain(value: unknown, max: number, multiline = false): value is string {
  return typeof value === 'string' && value.length <= max && /[\p{L}\p{N}\p{S}]/u.test(value)
    && !hiddenControl.test(value) && (multiline || !/[\r\n\t\u2028\u2029]/.test(value))
    && !markup.test(value) && !url.test(value);
}

function validCitation(passage: unknown, quote: unknown, allowNotes = false): boolean {
  return typeof passage === 'string' && /^[PN][1-9]\d{0,2}$/.test(passage)
    && (allowNotes || passage.startsWith('P')) && Number(passage.slice(1)) <= 400 && plain(quote, 1024, true);
}

/** Offline validation inspects stored card fields without opening the source document. */
export function isReviewCard(value: unknown, version: ReviewVersion = 1): value is ReviewCard {
  if (version === 2 || version === 3) {
    if (!exactFields(value, distilledFields, 'support')) return false;
  } else if (version !== 1 || !exactFields(value, cardFields)) return false;
  if ((value.kind !== 'recall' && value.kind !== 'explain' && value.kind !== 'apply')
    || !plain(value.question, 320) || !plain(value.answer, 800) || !validCitation(value.passage, value.quote)) return false;
  if (version === 1) return true;
  if (!plain(value.takeaway, 320)) return false;
  const point = comparisonKey(value.takeaway);
  if (!point || point === comparisonKey(value.question)) return false;
  if (!Object.hasOwn(value, 'support')) return true;
  const support = value.support;
  return exactFields(support, citationFields) && support.passage !== value.passage
    && validCitation(support.passage, support.quote, version === 3);
}

function comparisonKey(text: string): string {
  const compact = text.normalize('NFKC').toLowerCase().replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '');
  // Keep numeric conditions distinct, including -1.5, 15, and 15%.
  return compact.replace(/([-+]?\d+(?:[.,:/-]\d+)*[%‰]?)|\p{P}/gu, (_token, quantity?: string) => quantity ?? '');
}

export function isReviewDeck(value: unknown, version: ReviewVersion = 1): value is ReviewCard[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 5) return false;
  const questions = new Set<string>();
  const takeaways = new Set<string>();
  let hasNoteEvidence = false;
  for (const card of value) {
    if (!isReviewCard(card, version)) return false;
    const key = comparisonKey(card.question);
    if (questions.has(key)) return false;
    questions.add(key);
    if (version !== 1 && card.takeaway !== undefined) {
      const point = comparisonKey(card.takeaway);
      if (takeaways.has(point)) return false;
      takeaways.add(point);
    }
    if (version === 3 && Object.hasOwn(card, 'support') && card.support?.passage.startsWith('N')) hasNoteEvidence = true;
  }
  return version !== 3 || hasNoteEvidence;
}

function locate(citation: ReviewCitation, passages: ReadonlyMap<string, string>): void {
  const passage = passages.get(citation.passage) ?? '';
  const first = passage.indexOf(citation.quote);
  if (first < 0 || passage.indexOf(citation.quote, first + 1) !== -1) {
    if (citation.passage.startsWith('N')) throw Error('复习卡的笔记引文无法在指定的阅读笔记片段中唯一定位。');
    throw Error('复习卡引文无法在指定的原文片段中唯一定位。');
  }
  if (citation.passage.startsWith('N')) {
    let offset=0;
    for(const line of passage.split('\n')){
      if(line.trimEnd()===readerAnswerAttribution && first<offset+line.length && first+citation.quote.length>offset){
        throw Error('笔记来源行不能充当引文，请引用笔记中实际讨论的内容。');
      }
      offset+=line.length+1;
    }
  }
}

export function parseReviewCards(raw: string, sourceText: string, expectedVersion: ReviewVersion = 1, notesText?: string): ReviewCard[] {
  const formatError = () => Error('复习卡回复必须是单个有效 JSON，并使用约定的字段。');
  if ((expectedVersion !== 1 && expectedVersion !== 2 && expectedVersion !== 3) || typeof raw !== 'string' || raw.length > 131072) throw formatError();
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw formatError(); }
  if (!exactFields(data, deckFields) || data.version !== expectedVersion) throw formatError();
  if (!isReviewDeck(data.cards, expectedVersion)) {
    if (expectedVersion === 3) throw Error('复习卡需要 1 至 5 个有原文依据的不同要点，并至少有一张卡引用本篇阅读笔记。');
    throw Error(expectedVersion === 2
      ? '复习卡需要 1 至 5 个不同的提炼要点，各有不同的问题、答案和有效引文。'
      : '复习卡需要 1 至 5 个不同的问题，每张须包含有效的题型、题目、答案和引文。');
  }

  // JSON.parse keeps the last value of repeated keys. Count original members against
  // the validated structure, including the two fields in each supporting citation.
  let members = 0;
  for (const token of raw.matchAll(/"(?:[^"\\]|\\.)*"\s*(:)?/g)) if (token[1]) members++;
  const expectedMembers = data.cards.reduce((count, card) =>
    count + Object.keys(card).length + (Object.hasOwn(card, 'support') ? citationFields.length : 0), deckFields.length);
  if (members !== expectedMembers) throw formatError();

  if (typeof sourceText !== 'string') throw Error('缺少本次生成使用的原文。');
  const passages = new Map(mapPassages(sourceText).map(passage => [passage.id, passage.text]));
  if (expectedVersion === 3) {
    if (typeof notesText !== 'string' || !notesText.trim()) throw Error('缺少本次生成使用的阅读笔记。');
    for (const note of mapPassages(notesText)) passages.set('N' + note.id.slice(1), note.text);
  }
  for (const card of data.cards) {
    locate(card, passages);
    if (Object.hasOwn(card, 'support') && card.support) locate(card.support, passages);
  }
  return data.cards;
}
