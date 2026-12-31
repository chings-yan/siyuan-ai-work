import {isValidDocumentRootId} from '../core.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import type {ReaderMapScope} from './contracts.ts';

const proseBlock = '[data-node-id][data-type="NodeParagraph"], [data-node-id][data-type="NodeHeading"]';
const containers = new Set(['NodeList', 'NodeListItem', 'NodeBlockquote', 'NodeSuperBlock', 'NodeCallout']);
const marks = new Set(['text', 'strong', 'em', 's', 'u', 'mark', 'sub', 'sup', 'kbd', 'code', 'tag']);
const ordinaryTags = new Set(['strong', 'em', 'b', 'i', 's', 'del', 'u', 'mark', 'sub', 'sup', 'kbd', 'code', 'br']);
const nonProse = '[contenteditable], [data-node-id], [data-id], [data-href], [href], [src], .protyle-attr, .protyle-action';

function hidden(e: Element): boolean {
  const style = (e as HTMLElement).style;
  return e.matches('[hidden], [aria-hidden="true"]') || style?.display === 'none' ||
    style?.visibility === 'hidden' || style?.visibility === 'collapse' || style?.opacity === '0';
}

function ordinaryInline(e: Element): boolean {
  if (e.matches(nonProse) || hidden(e)) return false;
  if (e.localName === 'span') {
    return (e.getAttribute('data-type') ?? '').split(/\s+/).every(mark => marks.has(mark));
  }
  return !e.hasAttribute('data-type') && ordinaryTags.has(e.localName);
}

interface ProsePart {authored: boolean; text: string}

// Keep a break at every reference, image or non-prose node, even when it has no visible label.
// This prevents joining the words on opposite sides into a quotation that never existed.
function proseParts(root: Element, range?: Range): ProsePart[] {
  const parts: ProsePart[] = [{authored: true, text: ''}];
  const visibleText = (s: string) => s.replace(/[\u200b\ufeff]/g, '');
  const visit = (node: Node) => {
    if (range && !range.intersectsNode(node)) return;
    if (node.nodeType === 3) {
      const value = (node as Text).data;
      const start = node === range?.startContainer ? range.startOffset : 0;
      const end = node === range?.endContainer ? range.endOffset : value.length;
      parts[parts.length - 1].text += visibleText(value.slice(start, end));
      return;
    }
    if (node.nodeType !== 1 || !ordinaryInline(node as Element)) {
      // For a live selection the boundary alone suffices. Ignore text in editor controls and embeds.
      const label = range ? '' : visibleText(node.textContent ?? '');
      parts.push({authored: false, text: label}, {authored: true, text: ''});
      return;
    }
    if ((node as Element).localName === 'br') parts[parts.length - 1].text += '\n';
    else Array.from(node.childNodes).forEach(visit);
  };
  Array.from(root.childNodes).forEach(visit);
  return parts;
}

function editableOf(block: Element): Element | null {
  if (!block.matches(proseBlock) || hidden(block)) return null;
  const contents = block.querySelectorAll(':scope > div[contenteditable="true"]');
  return contents.length === 1 && !hidden(contents[0]) ? contents[0] : null;
}

export function isIndirectExcerpt(text: string): boolean {
  return /\(\(|\{\{|(?:https?|ftp):\/\/|(?:siyuan|file|mailto):|\bassets\s*[\/\\]|!?\[[^\]]*\]\s*(?:\(|\[)|<(?:iframe|embed|object|script|img|a)\b/i.test(text);
}

/** Read the current original editor selection synchronously, before a toolbar click can move focus. */
export function readReaderExcerpt(sourceHost: HTMLElement, sourceId: string): ReaderExcerpt | null {
  return readProse(sourceHost,sourceId,false);
}

/** A note selection can seed a local task, never an original-only AI context. */
export function readNoteSelection(host:HTMLElement,noteId:string):ReaderExcerpt|null{
  return readProse(host,noteId,true);
}

function readProse(sourceHost:HTMLElement,sourceId:string,notes:boolean):ReaderExcerpt|null{
  const selection = sourceHost.ownerDocument.getSelection();
  if (!isValidDocumentRootId(sourceId) || !selection || selection.rangeCount !== 1 || selection.isCollapsed) return null;
  const body = sourceHost.matches('.protyle-wysiwyg') ? sourceHost : sourceHost.querySelector('.protyle-wysiwyg');
  if (!body || !!body.closest('[data-reader-notes-editor]')!==notes) return null;
  const mountedId = body.closest('.protyle')?.querySelector('.protyle-title[data-node-id]')?.getAttribute('data-node-id');
  if (mountedId && mountedId !== sourceId) return null;
  const range = selection.getRangeAt(0);
  const start = range.startContainer.nodeType === 1 ? range.startContainer as Element : range.startContainer.parentElement;
  if (!start || start.closest('.protyle-wysiwyg') !== body) return null;
  const block = start.closest('[data-node-id]'), blockId = block?.getAttribute('data-node-id');
  if (!block || !isValidDocumentRootId(blockId) || blockId === sourceId) return null;
  // Embedded results can look like normal paragraphs under a Protyle content root.
  for (let parent = block.parentElement; parent && parent !== body; parent = parent.parentElement) {
    if (parent.hasAttribute('data-node-id') && !containers.has(parent.getAttribute('data-type') ?? '')) return null;
    if (parent.matches('[contenteditable="false"], .protyle-attr, .protyle-action') || hidden(parent)) return null;
  }
  const editable = editableOf(block);
  if (!editable || !editable.contains(range.startContainer) || !editable.contains(range.endContainer)) return null;
  const parts = proseParts(editable, range);
  if (parts.length !== 1) return null;
  const text = parts[0].text;
  if (!text.trim() || isIndirectExcerpt(text)) return null;
  return Object.freeze({documentId: sourceId, blockId, text});
}

/** Parse SiYuan's native block response in an inert template. Never insert the markup into a live document. */
export function verifyNativeExcerpt(doc: Document, dom: string, excerpt: ReaderExcerpt | Extract<ReaderMapScope,{kind:'selection'}>) {
  const invalid = () => Error('选段与当前原文不符，请在同一段或标题中重新选择文字。');
  const template = doc.createElement('template');
  template.innerHTML = dom;
  const block = template.content.firstElementChild;
  if (!block || template.content.children.length !== 1 || block.getAttribute('data-node-id') !== excerpt.blockId) throw invalid();
  const editable = editableOf(block);
  if (!editable) throw invalid();
  const parts = proseParts(editable);
  const whole = parts.map(p => p.text).join('');
  const text = 'text' in excerpt ? excerpt.text : whole.slice(excerpt.offset,excerpt.offset+excerpt.length);
  const at = whole.indexOf(text);
  if (at < 0) throw invalid();
  if ('offset' in excerpt && (at!==excerpt.offset || text.length!==excerpt.length)) throw invalid();
  if (whole.indexOf(text, at + 1) !== -1) throw Error('选段在同一块内出现多次，请多选几个字以确定原文位置。');
  if (!text.trim() || !parts.some(p => p.authored && p.text.includes(text)) || isIndirectExcerpt(text)) {
    throw Error('选段包含链接、引用、附件或嵌入，请重新选择普通原文文字。');
  }
  return {fingerprint:JSON.stringify(parts),text,offset:at};
}
