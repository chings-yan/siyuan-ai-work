import type { ContextInput, ContextBlock } from './core.ts';
import { parseKramdownResponse } from './core.ts';

type EditorContextOptions = { document: Document; activeProtyle?: Element | null; rootID?: string; recentBlockIds?: string[] };
export type KramdownFetcher = (blockId: string) => Promise<unknown>;
export type EditorLike = { protyle?: { element?: Element | null; block?: { rootID?: string } } };

type EditorSelectionOptions = { document: Document; editors: readonly EditorLike[] };

function editorElement(editor: EditorLike): Element | null {
  const element = editor.protyle?.element;
  return element && element.nodeType === 1 ? element : null;
}

function isVisible(element: Element): boolean {
  for (let node: HTMLElement | null = element as HTMLElement; node; node = node.parentElement) {
    if (node.hidden || node.classList.contains('fn__none') || node.getAttribute('aria-hidden') === 'true'
      || node.style.display === 'none' || node.style.visibility === 'hidden') return false;
  }
  return true;
}

export function foregroundNativeTabPanel(document: Document): HTMLElement | undefined {
  const activeWindow = document.querySelector('.layout__wnd--active');
  const headers = (activeWindow || document).querySelectorAll<HTMLElement>('.layout-tab-bar .item--focus[data-id]');
  if (headers.length !== 1) return undefined;
  const head = headers[0], wnd = head.closest('[data-type="wnd"]');
  const panels = wnd?.querySelectorAll<HTMLElement>('.layout-tab-container > [data-id]') ?? [];
  const matches = [...panels].filter(panel => panel.dataset.id === head.dataset.id && isVisible(panel));
  return matches.length === 1 ? matches[0] : undefined;
}

export function foregroundNativeEditorPanel(document: Document): HTMLElement | undefined {
  const panel=foregroundNativeTabPanel(document);
  return panel?.matches('.protyle') && !panel.closest('.hermes-reader') ? panel : undefined;
}

function editorAtTarget(editors: readonly EditorLike[], target: Node | null): EditorLike | undefined {
  if (!target) return undefined;
  return editors.find(editor => {
    const element = editorElement(editor);
    return Boolean(element && element.matches('.protyle') && element.ownerDocument.documentElement.contains(element) && element.contains(target));
  });
}

export function selectActiveEditor({ document, editors }: EditorSelectionOptions): EditorLike | undefined {
  const recognizable = editors.filter(editor => {
    const element = editorElement(editor);
    // SiYuan includes both Reader panes in getAllEditor. Neither pane owns the Work Dock's document scope.
    return Boolean(element && element.matches('.protyle') && !element.closest('.hermes-reader') && document.documentElement.contains(element));
  });
  if (!recognizable.length) return undefined;

  // The selected native panel may already exist while getAllEditor still contains only the old editor.
  const panel = foregroundNativeEditorPanel(document);
  if (panel) return recognizable.find(editor => editorElement(editor) === panel);

  const visible = recognizable.filter(editor => isVisible(editorElement(editor)!));
  // Custom tabs can keep the original ordinary editor as their document context.
  const candidates = visible.length ? visible : recognizable;
  const selection = document.defaultView?.getSelection?.();
  const selected = editorAtTarget(candidates, selection?.anchorNode || null) || editorAtTarget(candidates, selection?.focusNode || null);
  if (selected) return selected;

  const focused = editorAtTarget(candidates, document.activeElement);
  if (focused) return focused;

  const active = candidates.find(editor => editorElement(editor)!.classList.contains('protyle--active'));
  if (active) return active;

  return visible[0] || (recognizable.length === 1 ? recognizable[0] : undefined);
}

function textOf(block: Element): string { const editable = block.querySelector('[contenteditable="true"]'); return (editable?.textContent || block.textContent || '').trim(); }

export function readEditorDocumentTitle(activeProtyle?:Element|null):string {
  const title=activeProtyle?.querySelector('.protyle-title__input');
  const value=(title as HTMLInputElement|null)?.value;
  return (typeof value==='string'?value:title?.textContent||'').trim();
}

// Keep document order (including nested lists) without materialising the
// editor's complete node list for every focus/context check.
function aroundBlock(content: Element, focus: Element | null): HTMLElement[] {
  if (!focus || focus === content || !content.contains(focus)) return [];
  const walker = content.ownerDocument.createTreeWalker(content, 1 /* SHOW_ELEMENT */, {
    acceptNode: node => (node as Element).hasAttribute('data-node-id') ? 1 : 3, // ACCEPT or SKIP
  });
  const blocks = [focus as HTMLElement];
  walker.currentNode = focus;
  for (let i = 0; i < 2; i++) {
    const previous = walker.previousNode();
    if (!previous || previous === content) break;
    blocks.unshift(previous as HTMLElement);
  }
  walker.currentNode = focus;
  for (let i = 0; i < 2; i++) {
    const next = walker.nextNode();
    if (!next) break;
    blocks.push(next as HTMLElement);
  }
  return blocks;
}

/** The last occurrence wins. Stop once older records can no longer change the result. */
export function recentEditorBlocks(records: readonly Pick<MutationRecord, 'target'>[], previous: string[]): string[] {
  let ids: Set<string> | undefined;
  let last: Node | undefined;
  for (let i = records.length - 1; i >= 0; i--) {
    const target = records[i].target;
    if (target === last || target.nodeType !== 1) continue;
    last = target;
    const block = (target as Element).closest('[data-node-id]');
    if (!block || block.closest('.hermes-reader')) continue;
    const id = block.getAttribute('data-node-id');
    if (!id) continue;
    (ids ??= new Set()).add(id);
    if (ids.size === 20) break;
  }
  if (!ids) return previous;
  for (const id of previous) {
    if (ids.size === 20) break;
    ids.add(id);
  }
  return [...ids];
}

export function extractEditorContext(options: EditorContextOptions): ContextInput & { degraded: boolean } {
  const { document, activeProtyle, rootID = '', recentBlockIds = [] } = options;
  if (!activeProtyle) return { documentId:'', title:'', focusBlockId:'', selection:'', nearby:[], recent:[], degraded:true };
  const selection = document.defaultView?.getSelection?.();
  const anchor = selection?.anchorNode;
  const inside = Boolean(anchor && activeProtyle.contains(anchor));
  const ElementCtor = activeProtyle.ownerDocument.defaultView?.Element;
  const focus = inside ? (ElementCtor && anchor instanceof ElementCtor ? anchor : anchor?.parentElement)?.closest('[data-node-id]') : null;
  const content = activeProtyle.querySelector('.protyle-wysiwyg') || activeProtyle;
  const nearbyBlocks = aroundBlock(content, focus ?? null);
  const nearby: ContextBlock[] = nearbyBlocks.map(block => ({ blockId:block.dataset.nodeId || '', text:textOf(block) }));
  const title = readEditorDocumentTitle(activeProtyle);
  const recent = recentBlockIds.map(id => nearby.find(block => block.blockId === id)).filter((block): block is ContextBlock => Boolean(block));
  return { documentId:rootID || activeProtyle.getAttribute('data-id') || '', title, focusBlockId:focus?.getAttribute('data-node-id') || '', selection:inside ? (selection?.toString() || '') : '', nearby, recent, degraded:recent.length === 0 };
}

export async function enrichEditorContext(input: ContextInput, fetchKramdown: KramdownFetcher): Promise<ContextInput> {
  // Nearby and recent overlap. Use one version of each block per snapshot,
  // without retaining any source text across calls or document changes.
  const markdown = new Map<string, Promise<string>>();
  const enrich = async (block: ContextBlock): Promise<ContextBlock> => {
    let read = markdown.get(block.blockId);
    if (!read) {
      read = fetchKramdown(block.blockId).then(parseKramdownResponse);
      markdown.set(block.blockId, read);
    }
    const sourceMarkdown = await read;
    return { ...block, sourceMarkdown, expectedOriginal: sourceMarkdown };
  };
  return { ...input, nearby: await Promise.all(input.nearby.slice(0,5).map(enrich)), recent: await Promise.all(input.recent.filter(x => input.nearby.some(y => y.blockId === x.blockId)).slice(0,5).map(enrich)) };
}

// Share one ordered mutation queue across native document splits. Changes to
// Reader, the dock, and other plugins must never enter this queue.
export class RecentEditorObserver {
  private readonly targets=new Set<WeakRef<Element>>();
  private readonly observer:MutationObserver;
  private closed=false;
  constructor(private collect:(records:MutationRecord[])=>void,doc:Document){
    const Observer=doc.defaultView?.MutationObserver??MutationObserver;
    this.observer=new Observer(records=>{if(!this.closed)this.collect(records);});
    doc.querySelectorAll('.protyle').forEach(el=>this.watch(el));
  }
  watch(el?:Element|null){
    if(this.closed||!el||!el.matches('.protyle')||el.closest('.hermes-reader'))return;
    for(const ref of this.targets){
      const target=ref.deref();
      if(target===el)return;
      if(!target)this.targets.delete(ref);
    }
    this.targets.add(new WeakRef(el));
    this.observer.observe(el,{subtree:true,childList:true});
  }
  release(el?:Element){
    if(this.closed||!el)return;
    let found=false;
    for(const ref of this.targets){
      const target=ref.deref();
      if(target===el)found=true;
      if(!target||target===el)this.targets.delete(ref);
    }
    if(!found)return;
    // There is no unobserve(target) on MutationObserver. Preserve queued
    // edits from other windows before disconnecting and rebinding.
    const pending=this.observer.takeRecords().filter(r=>!el.contains(r.target));
    this.observer.disconnect();
    for(const ref of this.targets){
      const target=ref.deref();
      if(target)this.observer.observe(target,{subtree:true,childList:true});
    }
    if(pending.length)this.collect(pending);
  }
  disconnect(){
    this.closed=true;this.observer.disconnect();this.targets.clear();
  }
}
