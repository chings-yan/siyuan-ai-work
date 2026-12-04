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

export function extractEditorContext(options: EditorContextOptions): ContextInput & { degraded: boolean } {
  const { document, activeProtyle, rootID = '', recentBlockIds = [] } = options;
  if (!activeProtyle) return { documentId:'', title:'', focusBlockId:'', selection:'', nearby:[], recent:[], degraded:true };
  const selection = document.defaultView?.getSelection?.();
  const anchor = selection?.anchorNode;
  const inside = Boolean(anchor && activeProtyle.contains(anchor));
  const ElementCtor = activeProtyle.ownerDocument.defaultView?.Element;
  const focus = inside ? (ElementCtor && anchor instanceof ElementCtor ? anchor : anchor?.parentElement)?.closest('[data-node-id]') : null;
  const content = activeProtyle.querySelector('.protyle-wysiwyg') || activeProtyle;
  const blocks = [...content.querySelectorAll<HTMLElement>('[data-node-id]')];
  const index = focus ? blocks.indexOf(focus as HTMLElement) : -1;
  const nearbyBlocks = index >= 0 ? blocks.slice(Math.max(0,index-2), index+3) : [];
  const nearby: ContextBlock[] = nearbyBlocks.map(block => ({ blockId:block.dataset.nodeId || '', text:textOf(block) }));
  const title = readEditorDocumentTitle(activeProtyle);
  const recent = recentBlockIds.map(id => nearby.find(block => block.blockId === id)).filter((block): block is ContextBlock => Boolean(block));
  return { documentId:rootID || activeProtyle.getAttribute('data-id') || '', title, focusBlockId:focus?.getAttribute('data-node-id') || '', selection:inside ? (selection?.toString() || '') : '', nearby, recent, degraded:recent.length === 0 };
}

export async function enrichEditorContext(input: ContextInput, fetchKramdown: KramdownFetcher): Promise<ContextInput> {
  const enrich = async (block: ContextBlock): Promise<ContextBlock> => {
    const sourceMarkdown = parseKramdownResponse(await fetchKramdown(block.blockId));
    return { ...block, sourceMarkdown, expectedOriginal: sourceMarkdown };
  };
  return { ...input, nearby: await Promise.all(input.nearby.slice(0,5).map(enrich)), recent: await Promise.all(input.recent.filter(x => input.nearby.some(y => y.blockId === x.blockId)).slice(0,5).map(enrich)) };
}
