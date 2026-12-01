// The Bridge and the Reader use the same passage addresses for a frozen, unmodified source.
export const readerAnswerAttribution = '摘自 Hermes 阅读问答';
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
export function mapPassages(source) {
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
