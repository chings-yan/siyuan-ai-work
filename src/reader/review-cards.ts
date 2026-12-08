import {isReviewVersion, isShortReview, mapPassages, modelAnswerAttribution, readerAnswerAttribution, reviewUsesNotes, shortReviewTextLimits, type ReviewVersion} from '../../scripts/reader-map-passages.mjs';

interface ReviewCitation {
  passage: string;
  quote: string;
}

interface ReviewContent extends ReviewCitation {
  kind: 'recall' | 'explain' | 'apply';
  question: string;
  answer: string;
  takeaway?: string;
  support?: ReviewCitation;
}

export type ReviewCard = ReviewContent & (
  | {format?: undefined}
  | {format: 'brief'; takeaway: string}
  | {format: 'choice'; takeaway: string; choices: [string, string, string]; correctIndex: 0 | 1 | 2}
);

const cardFields = ['kind', 'question', 'answer', 'passage', 'quote'];
const distilledFields = [...cardFields, 'takeaway'];
const briefFields = [...distilledFields, 'format'];
const choiceFields = [...briefFields, 'choices', 'correctIndex'];
const citationFields = ['passage', 'quote'];
const deckFields = ['version', 'cards'];
const legacyTextLimits = {question: 320, answer: 800, takeaway: 320};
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

function distinctChoices(value: unknown): boolean {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const seen = new Set<string>();
  for (const choice of value) {
    if (!plain(choice, shortReviewTextLimits.choice)) return false;
    const key = comparisonKey(choice);
    if (!key || seen.has(key)) return false;
    seen.add(key);
  }
  return true;
}

/** Offline validation inspects stored card fields without opening the source document. */
export function isReviewCard(value: unknown, version: ReviewVersion = 1): value is ReviewCard {
  const short = isShortReview(version), limits = short ? shortReviewTextLimits : legacyTextLimits;
  if (short) {
    if (exactFields(value, choiceFields, 'support')) {
      if (value.format !== 'choice' || !distinctChoices(value.choices)
        || (value.correctIndex !== 0 && value.correctIndex !== 1 && value.correctIndex !== 2)) return false;
    } else if (!exactFields(value, briefFields, 'support') || value.format !== 'brief') return false;
  } else if (version === 2 || version === 3) {
    if (!exactFields(value, distilledFields, 'support')) return false;
  } else if (version !== 1 || !exactFields(value, cardFields)) return false;
  if ((value.kind !== 'recall' && value.kind !== 'explain' && value.kind !== 'apply')
    || !plain(value.question, limits.question) || !plain(value.answer, limits.answer) || !validCitation(value.passage, value.quote)) return false;
  if (version === 1) return true;
  if (!plain(value.takeaway, limits.takeaway)) return false;
  const point = comparisonKey(value.takeaway), question = comparisonKey(value.question);
  if (!point || point === question || short && (!question || !comparisonKey(value.answer))) return false;
  if (!Object.hasOwn(value, 'support')) return true;
  const support = value.support;
  return exactFields(support, citationFields) && support.passage !== value.passage
    && validCitation(support.passage, support.quote, reviewUsesNotes(version));
}

function comparisonKey(text: string): string {
  const compact = text.normalize('NFKC').toLowerCase().replace(/[\s\p{Default_Ignorable_Code_Point}]/gu, '');
  // Keep numeric conditions distinct, including -1.5, 15, and 15%.
  return compact.replace(/([-+]?\d+(?:[.,:/-]\d+)*[%‰]?)|\p{P}/gu, (_token, quantity?: string) => quantity ?? '');
}

export function isReviewDeck(value: unknown, version: ReviewVersion = 1): value is ReviewCard[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > (isShortReview(version) ? 3 : 5)) return false;
  const questions = new Set<string>();
  const takeaways = new Set<string>();
  let hasNoteEvidence = false;
  let briefCount = 0;
  for (const card of value) {
    if (!isReviewCard(card, version)) return false;
    if (isShortReview(version) && card.format === 'brief' && ++briefCount > 1) return false;
    const key = comparisonKey(card.question);
    if (questions.has(key)) return false;
    questions.add(key);
    if (version !== 1 && card.takeaway !== undefined) {
      const point = comparisonKey(card.takeaway);
      if (takeaways.has(point)) return false;
      takeaways.add(point);
    }
    if (Object.hasOwn(card, 'support') && card.support?.passage.startsWith('N')) hasNoteEvidence = true;
  }
  return !reviewUsesNotes(version) || hasNoteEvidence;
}

function locate(citation: ReviewCitation, passages: ReadonlyMap<string, string>, whole = false): void {
  const passage = passages.get(citation.passage) ?? '';
  const first = passage.indexOf(citation.quote);
  if (first < 0 || passage.indexOf(citation.quote, first + 1) !== -1) {
    if (citation.passage.startsWith('N')) throw Error('复习卡的笔记引文无法在指定的阅读笔记片段中唯一定位。');
    throw Error('复习卡引文无法在指定的原文片段中唯一定位。');
  }
  if (whole && citation.passage.startsWith('P')) {
    let offset=0;
    for(const line of passage.split('\n')){
      if(/^#{1,6}\s/.test(line) && first<offset+line.length && first+citation.quote.length>offset){
        throw Error('章节和页码标记不能充当引文，请引用原文正文。');
      }
      offset+=line.length+1;
    }
  }
  if (citation.passage.startsWith('N')) {
    let offset=0;
    for(const line of passage.split('\n')){
      if([readerAnswerAttribution,modelAnswerAttribution].includes(line.trimEnd()) && first<offset+line.length && first+citation.quote.length>offset){
        throw Error('笔记来源行不能充当引文，请引用笔记中实际讨论的内容。');
      }
      offset+=line.length+1;
    }
  }
}

export function parseReviewCards(raw: string, sourceText: string, expectedVersion: ReviewVersion = 1, notesText?: string): ReviewCard[] {
  const formatError = () => Error('复习卡回复必须是单个有效 JSON，并使用约定的字段。');
  if (!isReviewVersion(expectedVersion) || typeof raw !== 'string' || raw.length > 131072) throw formatError();
  let data: unknown;
  try { data = JSON.parse(raw); } catch { throw formatError(); }
  if (!exactFields(data, deckFields) || data.version !== expectedVersion) throw formatError();
  if (!isReviewDeck(data.cards, expectedVersion)) {
    if (isShortReview(expectedVersion)) {
      const note = reviewUsesNotes(expectedVersion) ? '至少一题须引用本篇笔记中的关注点。' : '';
      throw Error('每组需要 1 至 3 道有原文依据的不同题，简答最多一道。单选须有三个不同选项和一个有效答案序号。' + note);
    }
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
  if (isShortReview(expectedVersion) && (sourceText.length > 60000 || /\p{Cs}/u.test(sourceText))) throw Error('原文需为最多 60000 字符的有效文本。');
  const passages = new Map(mapPassages(sourceText).map(passage => [passage.id, passage.text]));
  if (reviewUsesNotes(expectedVersion)) {
    if (typeof notesText !== 'string' || !notesText.trim()) throw Error('缺少本次生成使用的阅读笔记。');
    if (isShortReview(expectedVersion) && (notesText.length > 30000 || /\p{Cs}/u.test(notesText))) throw Error('阅读笔记需为最多 30000 字符的有效文本。');
    for (const note of mapPassages(notesText)) passages.set('N' + note.id.slice(1), note.text);
  }
  for (const card of data.cards) {
    locate(card, passages, expectedVersion === 6 || expectedVersion === 7);
    if (Object.hasOwn(card, 'support') && card.support) locate(card.support, passages, expectedVersion === 6 || expectedVersion === 7);
  }
  return data.cards;
}
