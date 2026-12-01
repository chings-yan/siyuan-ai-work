import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readReaderExcerpt} from '../src/reader/source-excerpt.ts';

const sourceId = '20261130000000-source1', blockId = '20261130000000-block01', otherId = '20261130000000-block02';
const paragraph = (id: string, html: string) => '<div data-node-id="' + id + '" data-type="NodeParagraph">' +
  '<div contenteditable="true" spellcheck="false">' + html + '</div><div class="protyle-attr" contenteditable="false">块属性</div></div>';
const editor = (body: string) => '<div class="protyle"><div class="protyle-content"><div class="protyle-wysiwyg">' +
  body + '</div></div></div>';

function editorSelection() {
  const doc = new JSDOM('<main><section data-reader-source-editor>' + editor(
    paragraph(blockId, '记录：海<span data-type="strong em">风增</span>强。<span data-type="a" data-href="https://example.invalid">站点</span>' +
      '<span data-type="img"><img src="assets/test.png"></span>再读。') + paragraph(otherId, '另一个块。') +
    '<div data-type="NodeBlockQueryEmbed" data-node-id="20261130000000-embed01">' +
      paragraph('20261130000000-foreign', '嵌入的资料') + '</div>') + '<button>原文工具栏</button></section>' +
    '<section data-reader-notes-editor>' + editor(paragraph('20261130000000-notes01', '同屏阅读笔记')) + '</section></main>').window.document;
  const source = doc.querySelector<HTMLElement>('[data-reader-source-editor]')!;
  const text = (selector: string) => doc.querySelector(selector)!.firstChild!;
  const select = (start: Node, a: number, end = start, b = start.textContent!.length) => {
    const range = doc.createRange();
    range.setStart(start, a); range.setEnd(end, b);
    const selection = doc.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  };
  return {doc, source, text, select};
}

test('a browser selection spanning native text formatting stays bound to one original paragraph', () => {
  const {source, text, select} = editorSelection();
  const plain = text('[data-reader-source-editor] [contenteditable="true"]');
  const format = text('[data-type="strong em"]');
  select(plain, 3, format.parentNode!.nextSibling!, 1);
  assert.deepEqual(readReaderExcerpt(source, sourceId), {documentId: sourceId, blockId, text: '海风增强'});
});

test('notes, editor chrome, embedded blocks, multi-block ranges and link labels cannot be quoted', () => {
  const {source, text, select} = editorSelection();
  const plain = text('[data-reader-source-editor] [contenteditable="true"]'), link = text('[data-type="a"]');
  for (const selector of ['[data-reader-notes-editor] [contenteditable="true"]', '[data-reader-source-editor] .protyle-attr',
      'button', '[data-type="NodeBlockQueryEmbed"] [contenteditable="true"]', '[data-type="a"]']) {
    const node = text(selector); select(node, 0);
    assert.equal(readReaderExcerpt(source, sourceId), null, selector);
  }
  select(plain, 1, text('[data-node-id="' + otherId + '"] [contenteditable="true"]'), 2);
  assert.equal(readReaderExcerpt(source, sourceId), null);
  select(plain, 2, link, 1);
  assert.equal(readReaderExcerpt(source, sourceId), null);
  const image = source.querySelector('[data-type="img"]')!;
  select(image.parentNode!, 4, image.nextSibling!, 1);
  assert.equal(readReaderExcerpt(source, sourceId), null, 'even a silent inline image interrupts a quotation');
  select(plain, 2, plain, 2);
  assert.equal(readReaderExcerpt(source, sourceId), null);
});

test('a stale Protyle document identity or CSS-hidden inline content cannot supply a source selection', () => {
  const {source, text, select, doc} = editorSelection();
  const format = source.querySelector<HTMLElement>('[data-type="strong em"]')!;
  const markText = text('[data-type="strong em"]');
  select(markText, 0);
  format.style.display = 'none';
  assert.equal(readReaderExcerpt(source, sourceId), null);
  format.style.removeProperty('display');
  const title = doc.createElement('div');
  title.className = 'protyle-title'; title.dataset.nodeId = otherId;
  source.querySelector('.protyle')!.prepend(title);
  assert.equal(readReaderExcerpt(source, sourceId), null);
});
