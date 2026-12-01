import assert from 'node:assert/strict';
import test from 'node:test';
import {isReviewCard, isReviewDeck, parseReviewCards, type ReviewCard} from '../src/reader/review-cards.ts';

const waitTime = '周末平均等候从 8 分钟降到 6 分钟。';
const limitation = '同期访客变少，不能单独归因于增设值班台。';
const rule = '只有现场人数超过 12 人时才开临时窗口。';
const source = '试点期间，周末值班台从一个增至两个。' + waitTime + '\n\n'
  + waitTime + '\r\n' + limitation + '\n\n' + rule;
const recall: ReviewCard = {kind: 'recall', question: '周末平均等候时间怎样变化？',
  answer: '从 8 分钟降到 6 分钟。', passage: 'P2', quote: waitTime};
const explain: ReviewCard = {kind: 'explain', question: '为什么无法单独判断增设值班台的影响？',
  answer: '同期访客也变少了。', passage: 'P2', quote: limitation};
const apply: ReviewCard = {kind: 'apply', question: '如果现场恰好有 12 人，应怎样安排临时窗口？',
  answer: '不开临时窗口，须超过 12 人才开。', passage: 'P3', quote: rule};
const packet = (cards: unknown[], fields = {}) => JSON.stringify({version: 1, cards, ...fields});

test('parses one to five cards in order and resolves repeated text by its specified passage', () => {
  const deck = [recall, explain, apply];
  assert.deepEqual(parseReviewCards(' \n' + packet(deck) + '\n', source), deck);
  const short = {kind: 'recall', question: '是否开放？', answer: '开。', passage: 'P1', quote: '开。'};
  assert.deepEqual(parseReviewCards(packet([short]), '开。'), [short]);
  const five = Array.from({length: 5}, (_, i) => ({...recall, question: '应用条件 ' + i + ' 是什么？'}));
  assert.deepEqual(parseReviewCards(packet(five), source), five);
  assert.ok(isReviewCard(recall));
  assert.ok(isReviewDeck([recall, explain]));
});

test('recognizes exact CRLF, spacing, Unicode, quotes and ordinary mathematical comparisons', () => {
  const excerpt = '字段 "passage": "P1" 仅作示例。\r\ne\u0301  与 é 有差别。🌱 取 x < 2。';
  const card = {...recall, question: '字段 "quote": 记录的 x 范围是什么？', answer: 'x < 2。', passage: 'P1', quote: excerpt};
  assert.deepEqual(parseReviewCards(packet([card]), excerpt), [card]);
  for (const quote of [excerpt.replace('\r\n', '\n'), excerpt.replace('  ', ' '), excerpt.normalize('NFC')]) {
    assert.throws(() => parseReviewCards(packet([{...card, quote}]), excerpt));
  }
});

test('requires a unique exact quote inside the named passage and rejects the whole affected deck', () => {
  const invalid = [
    {...recall, passage: 'P3'}, {...recall, passage: 'P4'}, {...recall, quote: '无此原句。'},
    {...recall, quote: waitTime + limitation}, {...recall, quote: limitation + '\n\n' + rule},
  ];
  for (const card of invalid) assert.throws(() => parseReviewCards(packet([explain, card]), source));
  assert.throws(() => parseReviewCards(packet([{...recall, passage: 'P1', quote: 'aa'}]), 'aaa'));
  assert.throws(() => parseReviewCards(packet([recall]), ''));
});

test('rejects duplicate questions despite width, case, spacing, or punctuation changes', () => {
  const a = {...recall, question: 'How long was the wait?'};
  const b = {...explain, question: 'ＨＯＷ　long　was the wait？！'};
  assert.equal(isReviewDeck([a, b]), false);
  assert.throws(() => parseReviewCards(packet([a, b]), source));
  assert.deepEqual(parseReviewCards(packet([a, explain]), source), [a, explain]);
  const conditions = ['-1.5%', '1.5%', '1.5', '15'].map(quantity => ({...recall, question: '读数为 ' + quantity + ' 时怎样操作？'}));
  assert.equal(isReviewDeck(conditions), true);
});

test('validates exactly the five bounded card fields both offline and at ingestion', () => {
  const {quote: _quote, ...missingQuote} = recall;
  const invalid = [null, [], missingQuote, Object.assign(Object.create({quote: waitTime}), missingQuote),
    {...recall, noteId: 'private'}, {...recall, kind: 'quiz'}, {...recall, question: 42}, {...recall, answer: ' '},
    {...recall, quote: ''}, {...recall, question: '?!'}, {...recall, passage: ' P1'}, {...recall, passage: 'P01'},
    {...recall, passage: 'P0'}, {...recall, passage: 'P401'}, {...recall, passage: 'P2\n'},
    {...recall, question: 'q'.repeat(321)}, {...recall, answer: 'a'.repeat(801)}, {...recall, quote: 'x'.repeat(1025)},
    {...recall, question: '操\u0000作？'}, {...recall, answer: '伪\u202e装。'}, {...recall, quote: '\udc00'},
  ];
  for (const card of invalid) {
    assert.equal(isReviewCard(card), false);
    assert.equal(isReviewDeck([card]), false);
    assert.throws(() => parseReviewCards(packet([card]), source));
  }
  const bounded = {...recall, question: 'q'.repeat(320), answer: 'a'.repeat(800), quote: 'x'.repeat(1024), passage: 'P400'};
  assert.equal(isReviewCard(bounded), true);
  assert.equal(isReviewDeck(Array(1)), false);
  for (const cards of [[], Array(6).fill(recall)]) {
    assert.equal(isReviewDeck(cards), false);
    assert.throws(() => parseReviewCards(packet(cards), source));
  }
});

test('rejects markup and links even if a literal match occurs in the source', () => {
  for (const value of ['<img src=x>', '<!--hidden-->', '[点击](/path)', 'javascript:alert(1)',
    'https://example.org/a', 'www.example.org', 'siyuan://blocks/local', 'data:text/html,hello', '```js\n42\n```']) {
    for (const key of ['question', 'answer', 'quote']) {
      const card = {...recall, passage: key === 'quote' ? 'P4' : 'P2', [key]: value};
      assert.equal(isReviewCard(card), false);
      assert.throws(() => parseReviewCards(packet([card]), source + '\n\n' + value));
    }
  }
});

test('accepts a single unambiguous JSON contract and rejects wrappers, duplicate members and extra data', () => {
  const raw = packet([recall]);
  for (const invalid of ['[]', '{}', '', raw + raw, '```json\n' + raw + '\n```', '说明\n' + raw,
    raw.replace('"version":1', '"version":0,"version":1'), raw.replace('"kind"', '"k\\u0069nd":"apply","kind"'),
    packet([recall], {version: '1'}), packet([recall], {more: true}), ' '.repeat(131073) + raw]) {
    assert.throws(() => parseReviewCards(invalid, source));
  }
});

const distilled = {...apply, takeaway: '临时窗口只在现场人数超过 12 人时开放。'};
const combined = {...explain, takeaway: '等候时间缩短与增设值班台同期发生，客流变化使单独归因缺乏依据。',
  passage: 'P1', quote: waitTime, support: {passage: 'P2', quote: limitation}};
const distilledPacket = (cards: unknown[]) => JSON.stringify({version: 2, cards});

test('v2 keeps the model’s ordered takeaways and optional second original passage', () => {
  const cards = [combined, distilled];
  assert.deepEqual(parseReviewCards(distilledPacket(cards), source, 2), cards);
  assert.ok(isReviewCard(combined, 2));
  assert.ok(isReviewDeck(cards, 2));
  const short = {...distilled, passage: 'P1', quote: '周二休馆。', question: '图书馆哪天休馆？',
    answer: '周二休馆。', takeaway: '周二休馆。'};
  assert.deepEqual(parseReviewCards(distilledPacket([short]), short.quote, 2), [short]);
});

test('enforces the requested version for generation and offline readback, including mixed decks', () => {
  assert.deepEqual(parseReviewCards(packet([recall]), source, 1), [recall]);
  assert.throws(() => parseReviewCards(packet([recall]), source, 2));
  assert.throws(() => parseReviewCards(distilledPacket([combined]), source));
  assert.throws(() => parseReviewCards(packet([distilled]), source, 1));
  assert.throws(() => parseReviewCards(distilledPacket([distilled, recall]), source, 2));
  assert.equal(isReviewCard(recall, 2), false);
  assert.equal(isReviewDeck([distilled, recall], 2), false);
  assert.equal(isReviewDeck([combined]), false);
  assert.equal(isReviewDeck([recall], 4 as 2), false);
  assert.throws(() => parseReviewCards(packet([recall]), source, 4 as 2));
});

test('v2 requires bounded plain takeaways and exactly one optional citation in a different passage', () => {
  assert.ok(isReviewCard({...combined, takeaway: '🌱'.repeat(160)}, 2));
  const malformed = [
    {...combined, takeaway: '🌱'.repeat(161)}, {...combined, takeaway: null}, {...combined, takeaway: '　 '},
    {...combined, takeaway: '…'}, {...combined, takeaway: '[链接](/x)'}, {...combined, details: '备注'},
    {...combined, support: null}, {...combined, support: undefined}, {...combined, support: [combined.support]},
    {...combined, support: {passage: 'P2'}}, {...combined, support: {quote: limitation}},
    {...combined, support: {passage: 'P1', quote: waitTime}}, {...combined, support: {passage: 'P01', quote: limitation}},
    {...combined, support: {...combined.support, noteId: 'hidden'}}, {...combined, support: {passage: 'P2', quote: 'a'.repeat(1025)}},
    {...combined, support: {passage: 'P2', quote: '<img src=x>'}},
  ];
  for (const card of malformed) {
    assert.equal(isReviewCard(card, 2), false);
    assert.equal(isReviewDeck([card], 2), false);
    // An absent optional key has its normal JSON representation after stringify.
    if (card.support !== undefined) assert.throws(() => parseReviewCards(distilledPacket([card]), source, 2));
  }
});

test('v2 grounds both evidence spans exactly, rejects overlap ambiguity, and never returns partial cards', () => {
  const snapshot = '首段含 A12。\n\n规则：e\u0301  单位。\r\n界限 aaa。';
  const card = {...combined, passage: 'P1', quote: 'A12', support: {passage: 'P2', quote: 'e\u0301  单位。\r\n界限 aaa。'}};
  assert.deepEqual(parseReviewCards(distilledPacket([card]), snapshot, 2), [card]);
  const altered = [
    {...card, passage: 'P3'}, {...card, quote: 'A13'},
    {...card, support: {...card.support, quote: 'aa'}}, {...card, support: {...card.support, passage: 'P3'}},
    {...card, support: {...card.support, quote: card.support.quote.normalize('NFC')}},
    {...card, support: {...card.support, quote: card.support.quote.replace('\r\n', '\n')}},
  ];
  for (const invalid of altered) assert.throws(() => parseReviewCards(distilledPacket([invalid]), snapshot, 2));
  assert.throws(() => parseReviewCards(distilledPacket([distilled, {...combined, support: {passage: 'P2', quote: '伪造'}}]), source, 2));
});

test('v2 independently deduplicates questions and takeaways while retaining distinct numeric conditions', () => {
  const a = {...distilled, takeaway: 'Open at 12.'};
  const repeatedPoint = {...combined, takeaway: 'ＯＰＥＮ  at　１２！'};
  const repeatedQuestion = {...combined, question: distilled.question.replace('？', '？！')};
  for (const b of [repeatedPoint, repeatedQuestion]) {
    assert.equal(isReviewDeck([a, b], 2), false);
    assert.throws(() => parseReviewCards(distilledPacket([a, b]), source, 2));
  }
  const quantities = ['-1.5%', '1.5%', '1.5', '15'];
  assert.ok(isReviewDeck(quantities.map(q => ({...a, question: '读数为 ' + q + ' 时怎样操作？', takeaway: '界限为 ' + q})), 2));
});

test('v2 requires a takeaway with content beyond the card’s own question, and allows a concise answer as the takeaway', () => {
  const card = {...distilled, question: '图书馆周几休馆？'};
  for (const takeaway of ['图书馆　周几休馆。', '图书馆周几休馆？', '\u3164']) {
    const invalid = {...card, takeaway};
    assert.equal(isReviewCard(invalid, 2), false);
    assert.equal(isReviewDeck([invalid], 2), false);
    assert.throws(() => parseReviewCards(distilledPacket([invalid]), source, 2));
  }
  const fact = {...card, answer: '周二。', takeaway: '周二。', passage: 'P1', quote: '周二。'};
  assert.deepEqual(parseReviewCards(distilledPacket([fact]), '周二。', 2), [fact]);
});

test('v2 rejects repeated JSON members even in optional evidence and tolerates key-like quoted text', () => {
  const card = {...combined, takeaway: '字段 "support": 的含义须结合正文辨明。'};
  const valid = distilledPacket([card]);
  assert.deepEqual(parseReviewCards(valid, source, 2), [card]);
  for (const duplicate of [
    valid.replace('"takeaway":', '"takeaway":"假","takeaway":'),
    valid.replace('"support":{', '"support":{},"support":{'),
    valid.replace('"support":{', '"support":{"q\\u0075ote":"假",'),
  ]) assert.throws(() => parseReviewCards(duplicate, source, 2));
});

const noteQuestion = '我想知道恰好 12 人时是否也需要开临时窗口。';
const notes = noteQuestion + '\n\n这是我的猜想。\r\n' + noteQuestion;
const personal = {...distilled, support: {passage: 'N2', quote: noteQuestion}};
const mixedPacket = (cards: unknown[]) => JSON.stringify({version: 3, cards});

test('v3 accepts one P+N card for short material and a deck that also contains article-only evidence', () => {
  assert.deepEqual(parseReviewCards(mixedPacket([personal]), source, 3, notes), [personal]);
  const original = {...recall, takeaway: '试点周末平均等候从 8 分钟降到 6 分钟。'};
  const cards = [combined, personal, original];
  assert.ok(isReviewCard(combined, 3));
  assert.ok(isReviewCard(personal, 3));
  assert.ok(isReviewDeck(cards, 3));
  assert.deepEqual(parseReviewCards(mixedPacket(cards), source, 3, notes), cards);
  assert.deepEqual(parseReviewCards(distilledPacket([combined]), source, 2, notes), [combined]);
});

test('v3 requires an article primary on every card and a note support somewhere in the deck', () => {
  assert.ok(isReviewDeck([personal], 3));
  assert.equal(isReviewDeck([combined, distilled], 3), false);
  const inherited = Object.assign(Object.create({support: personal.support}), distilled);
  assert.equal(isReviewDeck([inherited], 3), false);
  assert.throws(() => parseReviewCards(mixedPacket([combined]), source, 3, notes));
  for (const card of [
    {...personal, passage: 'N1', quote: noteQuestion}, {...personal, passage: 'N1', support: {passage: 'P3', quote: rule}},
    {...personal, support: {...personal.support, passage: 'N01'}}, {...personal, support: {...personal.support, passage: 'N401'}},
    {...personal, support: {...personal.support, documentId: 'native-id'}}, {...personal, support: {source: 'notes', quote: noteQuestion}},
  ]) {
    assert.equal(isReviewCard(card, 3), false);
    assert.throws(() => parseReviewCards(mixedPacket([card]), source, 3, notes));
  }
  assert.equal(isReviewCard(personal, 2), false);
  assert.throws(() => parseReviewCards(distilledPacket([personal]), source, 2, notes));
  assert.throws(() => parseReviewCards(mixedPacket([personal]), source, 2, notes));
  assert.throws(() => parseReviewCards(distilledPacket([combined]), source, 3, notes));
});

test('v3 resolves P and N evidence only in their named source, preserving exact spacing and overlap checks', () => {
  const noteText = '草稿中的重复 aa 不能唯一定位。aaa\n\n我试了  e\u0301。\r\n能用这条规则吗？';
  const quote = '我试了  e\u0301。\r\n能用这条规则吗？';
  const card = {...personal, support: {passage: 'N2', quote}};
  assert.deepEqual(parseReviewCards(mixedPacket([card]), source, 3, noteText), [card]);
  for (const invalid of [
    {...card, quote}, {...card, support: {passage: 'N1', quote: rule}},
    {...card, support: {passage: 'N1', quote: 'aa'}}, {...card, support: {passage: 'N3', quote}},
    {...card, support: {passage: 'N2', quote: quote.normalize('NFC')}},
    {...card, support: {passage: 'N2', quote: quote.replace('\r\n', '\n')}},
  ]) assert.throws(() => parseReviewCards(mixedPacket([invalid]), source, 3, noteText));
  for (const missing of [undefined, '', '新笔记']) assert.throws(() => parseReviewCards(mixedPacket([card]), source, 3, missing));
  assert.throws(() => parseReviewCards(mixedPacket([card]), '新原文', 3, noteText));
});

test('v3 applies takeaway, duplicate-member and deck bounds to mixed-origin cards', () => {
  assert.ok(isReviewDeck([combined, personal], 3));
  for (const cards of [
    [{...personal, takeaway: personal.question}], [personal, {...combined, takeaway: personal.takeaway}],
    [personal, {...combined, question: personal.question}], Array(6).fill(personal), [],
  ]) {
    assert.equal(isReviewDeck(cards, 3), false);
    assert.throws(() => parseReviewCards(mixedPacket(cards), source, 3, notes));
  }
  const repeated = mixedPacket([personal]).replace('"passage":"N2"', '"passage":"P2","passage":"N2"');
  assert.throws(() => parseReviewCards(repeated, source, 3, notes));
});

test('an adopted answer attribution line cannot provide evidence of a reader concern',()=>{
  const notes='摘自 Hermes 阅读问答\n这个推断还需更多观察。';
  const card={...explain,takeaway:'还要考虑同期访客变化。',support:{passage:'N1',quote:'摘自 Hermes 阅读问答'}};
  assert.throws(()=>parseReviewCards(JSON.stringify({version:3,cards:[card]}),source,3,notes),/来源行|出处标签/);
  assert.doesNotThrow(()=>parseReviewCards(JSON.stringify({version:3,cards:[{...card,support:{passage:'N1',quote:'这个推断还需更多观察。'}}]}),source,3,notes));
});
