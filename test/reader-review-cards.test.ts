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
      const card: Record<string, unknown> = {...recall, passage: key === 'quote' ? 'P4' : 'P2', [key]: value};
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
  for(const origin of ['摘自 Hermes 阅读问答','摘自模型阅读问答']){
    const notes=origin+'\n这个推断还需更多观察。';
    const card={...explain,takeaway:'还要考虑同期访客变化。',support:{passage:'N1',quote:origin}};
    assert.throws(()=>parseReviewCards(JSON.stringify({version:3,cards:[card]}),source,3,notes),/来源行|出处标签/);
    assert.doesNotThrow(()=>parseReviewCards(JSON.stringify({version:3,cards:[{...card,support:{passage:'N1',quote:'这个推断还需更多观察。'}}]}),source,3,notes));
  }
});

const thresholdChoice = {...distilled, format: 'choice',
  choices: ['超过 12 人才开', '达到 12 人就开', '少于 12 人才开'], correctIndex: 0};
const limitationChoice = {...combined, format: 'choice',
  choices: ['客流始终不变', '没有记录等候时间', '同期客流发生了变化'], correctIndex: 2};
const shortAnswer = {...recall, takeaway: '周末平均等候缩短了 2 分钟。', format: 'brief'};
const noteChoice = {...thresholdChoice, support: personal.support};
const shortPacket = (version: number, cards: unknown[]) => JSON.stringify({version, cards});

test('short review accepts three distinct options and a zero-based key, with at most one brief response', () => {
  for (const cards of [[thresholdChoice], [shortAnswer], [limitationChoice, shortAnswer, thresholdChoice]]) {
    assert.deepEqual(parseReviewCards(shortPacket(4, cards), source, 4), cards);
    assert.ok(isReviewDeck(cards, 4));
  }
  const secondBrief = {...combined, format: 'brief'};
  const fourth = {...thresholdChoice, question: '周末试点如何改变值班台数量？', takeaway: '试点周末多设一个值班台。',
    choices: ['保持一个', '从一个增至两个', '撤掉一个'], correctIndex: 1, answer: '增设一个，原文比较了试点前后值班台的数量。',
    passage: 'P1', quote: '周末值班台从一个增至两个。'};
  for (const cards of [[], [shortAnswer, secondBrief], [shortAnswer, thresholdChoice, limitationChoice, fourth],
    [thresholdChoice, {...limitationChoice, takeaway: distilled.takeaway}]]) {
    assert.equal(isReviewDeck(cards, 4), false);
    assert.throws(() => parseReviewCards(shortPacket(4, cards), source, 4));
  }
  for (const card of [distilled, {...thresholdChoice, format: 'brief'}, {...shortAnswer, choices: []},
    {...shortAnswer, correctIndex: null}, {...thresholdChoice, kind: 'choice'}, {...thresholdChoice, format: 'other'},
    {...shortAnswer, question: '\u3164'}, {...thresholdChoice, answer: '\u3164'}]) {
    assert.equal(isReviewCard(card, 4), false);
  }
  assert.equal(isReviewCard(thresholdChoice, 2), false);
  assert.equal(isReviewCard(noteChoice, 3), false);
  assert.throws(() => parseReviewCards(shortPacket(2, [distilled]), source, 4));
});

test('short review rejects missing, ambiguous, unsafe or unbounded choices and verifies a key before storing it', () => {
  const choices = ['13 人', '12 人', '11 人'];
  const {correctIndex: omittedKey, ...noKey} = thresholdChoice;
  const {choices: omittedOptions, ...noOptions} = thresholdChoice;
  const invalid = [noKey, noOptions, {...thresholdChoice, correct: true}, ...[-1, 3, 0.5, '0', true].map(correctIndex => ({...thresholdChoice, correctIndex})),
    ...[[], choices.slice(0, 2), [...choices, '10 人'], [null, '乙', '丙'], Array(3),
      ['Wait 6 min.', 'ＷＡＩＴ　６　ＭＩＮ！', 'Wait 8 min'], ['···', '乙', '丙'], ['\u3164', '乙', '丙'],
      ['甲', '[乙](/例)', '丙'], ['甲', '乙', 'https://example.org'], ['甲', '乙', '丙'.repeat(97)]].map(choices => ({...thresholdChoice, choices}))];
  for (const card of invalid) {
    assert.equal(isReviewCard(card, 4), false);
    assert.throws(() => parseReviewCards(shortPacket(4, [card]), source, 4));
  }
  assert.ok(isReviewCard({...thresholdChoice, choices: ['-1.5%', '1.5%', '15%'], correctIndex: 1}, 4));
  const raw = shortPacket(4, [thresholdChoice]);
  assert.throws(() => parseReviewCards(raw.replace('"correctIndex":', '"correctIndex":2,"correctIndex":'), source, 4));
  assert.throws(() => parseReviewCards(shortPacket(4, [{...thresholdChoice, quote: '错误的依据'}]), source, 4));
});

test('short note review grounds each answer in P and binds at least one reader concern to an exact N quotation', () => {
  const cards = [limitationChoice, noteChoice, shortAnswer];
  assert.deepEqual(parseReviewCards(shortPacket(5, cards), source, 5, notes), cards);
  assert.deepEqual(parseReviewCards(shortPacket(5, [noteChoice]), source, 5, notes), [noteChoice]);
  for (const bad of [[limitationChoice], [{...noteChoice, passage: 'N2'}],
    [{...noteChoice, support: {passage: 'N1', quote: rule}}], [{...noteChoice, support: {passage: 'N2', quote: '摘自 Hermes 阅读问答'}}]]) {
    assert.throws(() => parseReviewCards(shortPacket(5, bad), source, 5, notes + '\n摘自 Hermes 阅读问答'));
  }
  assert.throws(() => parseReviewCards(shortPacket(5, cards), source, 5));
  assert.throws(() => parseReviewCards(shortPacket(4, cards), source, 4, notes));
  assert.throws(() => parseReviewCards(shortPacket(3, [personal]), source, 5, notes));
});

test('short deck ingestion verifies evidence only in well-formed snapshots within the negotiated limits', () => {
  const article = source.padEnd(60000, '文'), selectedNote = notes.padEnd(30000, '记');
  const raw = shortPacket(5, [noteChoice]);
  assert.deepEqual(parseReviewCards(raw, article, 5, selectedNote), [noteChoice]);
  for (const [p, n] of [[article + '文', selectedNote], [article, selectedNote + '记'],
    [source + '\ud800', selectedNote], [article, notes + '\udc00']]) {
    assert.throws(() => parseReviewCards(raw, p, 5, n));
  }
});

for (const version of [4, 5] as const) {
  test('v' + version + ' bounds visible text in UTF-16 units while retaining both complete 1024-unit quotations', () => {
    const quote = '原文'.repeat(511) + '🌱', supportQuote = '依据'.repeat(511) + '🌿';
    const article = quote + '\n\n' + supportQuote;
    const support = {passage: version === 5 ? 'N1' : 'P2', quote: supportQuote};
    const visible = {question: '问'.repeat(158) + '🌱', answer: '答'.repeat(278) + '🌱', takeaway: '记'.repeat(158) + '🌱'};
    const choice = {...thresholdChoice, ...visible, choices: ['甲'.repeat(94) + '🌱', '乙', '丙'], passage: 'P1', quote, support};
    const brief = {...shortAnswer, ...visible, passage: 'P1', quote, support};
    for (const card of [choice, brief]) {
      assert.deepEqual(parseReviewCards(shortPacket(version, [card]), article, version, supportQuote), [card]);
      for (const field of ['question', 'answer', 'takeaway'] as const) {
        const over = {...card, [field]: card[field] + '文'};
        assert.equal(isReviewCard(over, version), false, field);
        assert.throws(() => parseReviewCards(shortPacket(version, [over]), article, version, supportQuote));
      }
    }
    for (const index of [0, 1, 2]) {
      const options = ['甲', '乙', '丙'];
      options[index] = '选'.repeat(95) + '🌱';
      assert.equal(isReviewCard({...choice, choices: options}, version), false);
    }
  });
}

test('v1–3 decks still read at their original question, answer and takeaway limits', () => {
  const long = {...recall, question: '问'.repeat(320), answer: '答'.repeat(800)};
  for (const version of [1, 2, 3] as const) {
    const card = version === 1 ? long : {...long, takeaway: '记'.repeat(320), ...(version === 3 ? {support: personal.support} : {})};
    assert.ok(isReviewDeck([card], version));
    assert.deepEqual(parseReviewCards(shortPacket(version, [card]), source, version, notes), [card]);
  }
});
