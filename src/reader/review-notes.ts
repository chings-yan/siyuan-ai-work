import {isValidDocumentRootId} from '../core.ts';
import {readerNoteId,type ReaderWorkspace} from './contracts.ts';
import type {ReaderKernelPort} from './kernel.ts';
import {authoredTemplateText, NOTE_TEMPLATE_ATTR} from './note-template.ts';
import {assertCanonicalNote} from './note-selection.ts';
import {READER_ATTRS as A,type ReaderNativeDocument} from './types.ts';

const sourceHeading = 'custom-hermes-reader-source-heading-id';
const containers = new Set(['NodeList', 'NodeListItem', 'NodeBlockquote', 'NodeSuperBlock']);
const textMarks = new Set(['strong', 'em', 's', 'mark', 'u', 'sup', 'sub', 'text', 'code', 'kbd', 'tag']);
const oldTemplateLabels = new Set(['核心观点', '我的理解', '摘录']);
const invalid = () => Error('所选笔记正文未能完整核验，请稍后重试或选择仅原文。');
function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Read a whole prose unit or omit it. Removing a reference from the middle of a sentence
// could turn the reader's claim into a different one. Never resolve links or embed content.
function prose(element: Element): string | null {
  const pieces: string[] = [];
  const visit = (node: Node): boolean => {
    if (node.nodeType === 3) { pieces.push(node.textContent ?? ''); return true; }
    if (node.nodeType !== 1) return false;
    const e = node as Element;
    if (e.tagName === 'BR') { pieces.push('\n'); return true; }
    if (e.tagName !== 'SPAN' || !e.hasAttribute('data-type') || e.hasAttribute('data-href') ||
        e.hasAttribute('data-id') || e.hasAttribute('contenteditable') ||
        !e.getAttribute('data-type')!.split(/\s+/).every(mark => textMarks.has(mark))) return false;
    return Array.from(e.childNodes).every(visit);
  };
  return Array.from(element.childNodes).every(visit) ? pieces.join('').replace(/[\u200b\ufeff]/g, '').trim() : null;
}

interface NoteSnapshot {text:string; blocks:string}

function authoredNotes(dom: string, ids: string[], doc: Document): NoteSnapshot | null {
  // A template fragment is inert. It is never attached to a document or used to render a preview.
  const template = doc.createElement('template');
  template.innerHTML = dom;
  const top = Array.from(template.content.children);
  if (top.length !== ids.length || top.some((e, i) => e.getAttribute('data-node-id') !== ids[i])) return null;
  const lines: string[] = [];
  const seen = new Set<string>();
  const blocks: string[] = [];
  const visit = (block: Element) => {
    const type = block.getAttribute('data-type'), id = block.getAttribute('data-node-id');
    if (!type || !isValidDocumentRootId(id) || seen.has(id)) throw invalid();
    seen.add(id);
    blocks.push(id + ':' + type);
    if (containers.has(type)) {
      Array.from(block.children).filter(e => e.hasAttribute('data-node-id')).forEach(visit);
      return;
    }
    if (type === 'NodeTable') {
      const table = block.querySelector(':scope > div > table[contenteditable="true"]');
      if (!table) throw invalid();
      const rows: string[] = [];
      for (const row of Array.from((table as HTMLTableElement).rows)) {
        const cells = Array.from(row.cells, prose);
        if (cells.some(s => s === null)) return;
        if (cells.some(Boolean)) rows.push(cells.join(' | '));
      }
      if (rows.length) lines.push(rows.join('\n'));
      return;
    }
    if (type !== 'NodeHeading' && type !== 'NodeParagraph') return;
    if (type === 'NodeHeading' && (block.hasAttribute(sourceHeading) ||
        (block.getAttribute('data-subtype') === 'h2' && block.hasAttribute(A.operation)))) return;
    const editable = block.querySelector(':scope > div[contenteditable="true"]');
    if (!editable) throw invalid();
    const text = prose(editable);
    if (!text || (type === 'NodeHeading' && oldTemplateLabels.has(text))) return;
    const authored = authoredTemplateText(block.getAttribute(NOTE_TEMPLATE_ATTR) ?? undefined, text);
    if (authored) lines.push(authored);
  };
  top.forEach(visit);
  const text = lines.join('\n\n');
  if (text.length > 30000) throw Error('本篇可用于复习的笔记正文超过 30000 字符。可选择仅原文复习。');
  return {text, blocks:blocks.join('\n')};
}

/** Only a user-initiated combined review uses this reader. Chat and mind maps retain article-only access. */
export async function captureReviewNotes(kernel: ReaderKernelPort, workspace: ReaderWorkspace, doc: Document,
    verifySelected?:()=>Promise<ReaderNativeDocument>): Promise<string> {
  const {sourceDocumentId}=workspace, notesDocumentId=readerNoteId(workspace);
  const linked=notesDocumentId!==workspace.notesDocumentId;
  if (!isValidDocumentRootId(sourceDocumentId) || !isValidDocumentRootId(notesDocumentId) || sourceDocumentId === notesDocumentId || (linked&&!verifySelected)) throw invalid();
  const verify = async () => {
    const note = verifySelected ? await verifySelected() : await kernel.read.readDocument(notesDocumentId);
    if (!note || note.id !== notesDocumentId || note.attrs.id !== notesDocumentId || note.attrs.type !== 'doc') {
      throw Error('所选阅读笔记的原生归属已变化，请重新打开当前资料。');
    }
    if (!linked) assertCanonicalNote(workspace,note.attrs);
  };
  const read = async (): Promise<NoteSnapshot | null> => {
    const value = await kernel.call('/api/block/getBlockDOM', {id:notesDocumentId});
    if (!record(value) || value.id !== notesDocumentId || typeof value.dom !== 'string') throw invalid();
    const blocks = await kernel.call('/api/block/getChildBlocks', {id:notesDocumentId});
    if (!Array.isArray(blocks) || blocks.length > 5000 || !blocks.every(b => record(b) && isValidDocumentRootId(b.id))) throw invalid();
    return authoredNotes(value.dom, blocks.map(b => b.id), doc);
  };
  await verify();
  let previous = await read();
  // SiYuan can serialize the same block with HTML attributes in a different order.
  // Compare the data used for review and the native blocks that supplied it.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) {
      await new Promise(resolve => setTimeout(resolve, 100));
      await verify();
    }
    const current = await read();
    if (current && previous && current.text === previous.text && current.blocks === previous.blocks) {
      await verify();
      return current.text;
    }
    previous = current;
  }
  throw Error('阅读笔记正在保存或已变化，请稍后再复习。');
}
