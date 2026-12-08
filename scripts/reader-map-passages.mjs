// The Bridge and the Reader use the same passage addresses for a frozen, unmodified source.
export const readerAnswerAttribution = '摘自 Hermes 阅读问答';
export const modelAnswerAttribution = '摘自模型阅读问答';
// Versions 3 and 5 address the selected note with N passages, alongside the article's P passages.
export const reviewVersions = Object.freeze([1, 2, 3, 4, 5, 6, 7]);
export const isReviewVersion = value => reviewVersions.includes(value);
export const reviewUsesNotes = version => version === 3 || version === 5 || version === 7;
export const isShortReview = version => version === 4 || version === 5 || version === 6 || version === 7;
export const shortReviewTextLimits = Object.freeze({question: 160, choice: 96, answer: 280, takeaway: 160});
const WINDOW = 1200;
const MAX_PASSAGES = 400;
function codepointEnd(text, end) {
  return end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]) ? end - 1 : end;
}
function appendRange(out, source, start, end, section, sectionIndex) {
  while (start < end) {
    let cut = Math.min(start + WINDOW, end);
    if (cut < end) {
      const tail = source.slice(start + WINDOW / 2, cut);
      const breaks = [...tail.matchAll(/[\n。！？.!?；;]/g)];
      if (breaks.length) cut = start + WINDOW / 2 + breaks.at(-1).index + 1;
      cut = codepointEnd(source, cut);
    }
    const part = source.slice(start, cut), text = part.trim();
    if (text) out.push({id:'P' + (out.length + 1),text,start:start + part.length - part.trimStart().length,section,sectionIndex});
    start = cut;
  }
}

/** Section index zero denotes unheaded text. Offsets are UTF-16 positions in the source snapshot. */
export function checkedPdfMapScope(value, sourceId) {
  const invalid = () => Error('PDF 页码范围或文件身份无效，请重新选择。');
  const fields = ['kind','attachmentDocumentId','assetPath','fileDigest','totalPages','fromPage','toPage',...(value?.kind==='pdf-document'?['analysisDigest']:[])];
  if(value?.kind==='pdf-document'&&(!/^[a-f0-9]{64}$/.test(value.analysisDigest??'')||value.fromPage!==1||value.toPage!==value.totalPages))throw invalid();
  const docId = v => typeof v === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(v);
  const positive = v => Number.isSafeInteger(v) && v > 0;
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== fields.length ||
      !fields.every(k => Object.hasOwn(value,k)) || !['pdf-pages','pdf-document'].includes(value.kind) || !docId(sourceId) || !docId(value.attachmentDocumentId) ||
      value.attachmentDocumentId === sourceId || typeof value.fileDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.fileDigest) ||
      !positive(value.totalPages) || !positive(value.fromPage) || !positive(value.toPage) || value.fromPage > value.toPage || value.toPage > value.totalPages) throw invalid();
  const path = value.assetPath;
  if (typeof path !== 'string' || path.length > 4096 || !path.isWellFormed() || !path.startsWith('assets/') || !/\.pdf$/i.test(path) ||
      /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\\?#:]/.test(path) || /%[\da-f]{2}/i.test(path) ||
      path.split('/').some(s => !s.trim() || ['.','..'].includes(s.trimEnd()))) throw invalid();
  return Object.fromEntries(fields.map(k => [k,value[k]]));
}

/** The page markers and separators are transport metadata; they can never supply quotation evidence. */
export function checkedPdfPageSpans(source, pages, scope) {
  const invalid = () => Error('PDF 物理页与文本片段不符，请重新读取所选页。');
  if (typeof source !== 'string' || source.length > 60000 || !source.isWellFormed() || !Array.isArray(pages) || !pages.length || pages.length > 100000) throw invalid();
  let cursor = 0;
  const checked = pages.map((p,index) => {
    if (!p || typeof p !== 'object' || Array.isArray(p) || Object.keys(p).length !== 3 || !['page','start','end'].every(k => Object.hasOwn(p,k)) ||
        !Number.isSafeInteger(p.page) || p.page < 1 || index && p.page !== pages[index-1].page+1 ||
        !Number.isSafeInteger(p.start) || !Number.isSafeInteger(p.end) || p.start < 0 || p.end < p.start || p.end > source.length) throw invalid();
    const marker = (index ? '\n\n' : '') + '[PDF 第 ' + p.page + ' 页]\n';
    if (source.slice(cursor,p.start) !== marker || !source.slice(p.start,p.end).isWellFormed()) throw invalid();
    cursor = p.end;
    return {page:p.page,start:p.start,end:p.end};
  });
  if (cursor !== source.length || scope && (checked[0].page !== scope.fromPage || checked.at(-1).page !== scope.toPage || checked.length !== scope.toPage-scope.fromPage+1)) throw invalid();
  return checked;
}

function pdfPassages(source,pages) {
  const out = [];
  for (const [index,page] of checkedPdfPageSpans(source,pages).entries()) {
    const start = out.length;
    appendRange(out,source,page.start,page.end,'PDF 第 ' + page.page + ' 页',index+1);
    for (const p of out.slice(start)) { p.page = page.page; p.pageStart = page.start; p.pageEnd = page.end; }
  }
  if (!out.length || out.length > MAX_PASSAGES) throw Error('PDF 所选页没有可核验文本或片段过多，请缩小页码范围。');
  return out;
}

export function mapPassages(source, pdfPages) {
  if (pdfPages !== undefined) return pdfPassages(source,pdfPages);
  const out = [], headings = [];
  let start = -1, end = 0, body = false, section = '正文', sectionIndex = 0, fence = null;
  function flush() {
    if (start >= 0) appendRange(out, source, start, end, section, sectionIndex);
    start = -1; body = false;
  }
  for (const match of source.matchAll(/[^\r\n]*(?:\r\n|\r|\n|$)/g)) {
    if (!match[0]) break;
    const line = match[0].replace(/[\r\n]+$/, '');
    const heading = !fence && /^ {0,3}(#{1,6})[\t ]+(.+?)\s*$/.exec(line);
    if (heading) {
      flush();
      const level = heading[1].length, name = heading[2].replace(/\s+#+\s*$/, '').replace(/[\x00-\x1f\x7f-\x9f\p{Cs}]/gu, ' ').trim();
      headings.length = level - 1;
      headings.push(name || '无标题');
      const path = headings.filter(Boolean).join(' › ');
      section = path.slice(0, codepointEnd(path, Math.min(200, path.length))); sectionIndex++;
    } else if (!line.trim() && !fence) {
      if (body) flush(); continue;
    } else body = true;
    if (start < 0) start = match.index;
    end = match.index + line.length;
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
    }
  }
  flush();
  if (out.length <= MAX_PASSAGES) return out;
  // Thousands of tiny paragraphs would spend most of the model's context on addresses.
  // Retain all source text in contiguous windows and omit unreliable section coverage.
  const windows = [];
  appendRange(windows, source, 0, source.length, '正文', 0);
  return windows;
}
