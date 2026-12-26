import type {IEventBusMap, Plugin} from 'siyuan';
import {isValidDocumentRootId as validId} from '../core.ts';
import {pluginIdentity} from '../plugin-identity.ts';
import type {TodoSeed} from './types.ts';

type BlockMenu = IEventBusMap['click-blockicon'];
type ContentMenu = IEventBusMap['open-menu-content'];
// SiYuan 3.8.10 passes the pre-command selection to callback. Older SDKs omit the argument.
type CommandContext = {range?:Range; protyle?:BlockMenu['protyle']; focus?:string};

const taskItem = '[data-type="NodeListItem"][data-subtype="t"]';
const prose = '[data-type="NodeParagraph"], [data-type="NodeHeading"]';
const ignored = '[hidden], .fn__none, [aria-hidden="true"], .protyle-attr, .protyle-action, [data-type="NodeBlockQueryEmbed"], button, input, textarea, select';
const messageOrMap = [
  '.sac-message-body', '.mc-turn .sac-markdown', '.mc-turn .sac-markdown-fallback', '.mc-turn .mc-plain',
  '.reader-ai-message > div', '.reader-canvas-card-text', '.reader-map-reading-list [data-reader-map-depth]',
].join(',');

const elementOf = (node:Node) => node.nodeType === 1 ? node as Element : node.parentElement;
const firstNode = (range:Range) => range.startContainer.childNodes[range.startOffset] ?? range.startContainer;
const owner = (element:Element) => element.closest<HTMLElement>('[data-hermes-plugin]');

// Read only after an explicit action. Even Select All must not materialize the whole document.
function readTitle(range:Range) {
  const doc = range.startContainer.ownerDocument!;
  const walker = doc.createTreeWalker(range.commonAncestorContainer, 5 /* elements and text */);
  walker.currentNode = firstNode(range);
  const root = owner(elementOf(walker.currentNode)!);
  let value = '', last:Element|null = null, clipped = false;
  for (let i = 0; i < 1024; i++) {
    const node = walker.currentNode;
    if (!range.intersectsNode(node)) break;
    if (node.nodeName === 'BR') value += ' ';
    if (node.nodeType === 3 && node.parentElement && owner(node.parentElement) === root && !node.parentElement.closest(ignored)) {
      const block = node.parentElement.closest('[data-node-id], p, li, pre');
      if (last && block !== last) value += ' ';
      last = block;
      const from = node === range.startContainer ? range.startOffset : 0;
      const raw = node.nodeValue ?? '';
      const to = node === range.endContainer ? range.endOffset : raw.length;
      const limit = Math.min(to, from + 8001);
      value += raw.slice(from, limit).replace(/[\u200b\ufeff]/g, '');
      if (limit < to || value.length > 8000) { clipped = true; break; }
    }
    if (!walker.nextNode()) break;
    if (i === 1023) clipped = true;
  }
  const text = value.replace(/\s+/g, ' ').trim();
  if(!text)return;
  const excerpt=(size:number)=>text.slice(0,size-1).replace(/[\ud800-\udbff]$/, '')+'…';
  return clipped || text.length>500 ? {text:excerpt(500),aiText:clipped?excerpt(8000):text} : {text};
}

function workOf(root:HTMLElement|null):TodoSeed {
  const workId = root?.dataset.readerWorkId;
  return validId(workId) ? {workId} : {};
}

function nativeSource(block:HTMLElement, protyle:CommandContext['protyle'], key:string):TodoSeed|undefined {
  const body = block.closest('.protyle-wysiwyg'), root = owner(block);
  if (!body || !block.isConnected || block.closest(ignored) || (root && root.dataset.hermesPlugin !== key)) return;
  const blockId = block.dataset.nodeId, documentId = protyle?.block?.rootID;
  if (!validId(blockId) || blockId === documentId) return;
  if (protyle) {
    if (!validId(documentId) || !protyle.element?.contains(body)) return;
    if (protyle.wysiwyg?.element && protyle.wysiwyg.element !== body) return;
    return {...workOf(root), documentId, blockId};
  }
  if (body.closest('.protyle')) return {...workOf(root), blockId};
}

function selectedBlock(range:Range) {
  const start = elementOf(firstNode(range)), end = elementOf(range.endContainer);
  if (!start || !end || range.collapsed || start.closest(ignored) || owner(start) !== owner(end)) return;
  if (start.closest('.protyle-wysiwyg') !== end.closest('.protyle-wysiwyg')) return;
  return start.closest<HTMLElement>('[data-node-id]');
}

// The task ID belongs to the item, not its text paragraph or a nested child task.
function taskOf(block:HTMLElement) {
  if (block.matches(taskItem)) return block;
  if (block.matches(prose) && block.parentElement?.matches(taskItem)) return block.parentElement;
}

export function selectedTodoSeed(key:string,ctx?:CommandContext):TodoSeed {
    const live = !ctx && globalThis.document?.getSelection();
    const range = ctx?.range ?? (live && live.rangeCount === 1 ? live.getRangeAt(0) : undefined);
    if (!range || range.collapsed) return {};
    const start = elementOf(firstNode(range));
    if (!start?.isConnected || start.closest(ignored)) return {};
    const root = owner(start);
    const block = selectedBlock(range);
    let source:TodoSeed|undefined;
    if (root?.dataset.hermesPlugin === key && start.closest(messageOrMap)?.contains(range.endContainer)) source = workOf(root);
    else if (block && ctx?.focus !== 'dock' && ctx?.focus !== 'fileTree') source = nativeSource(block, ctx?.protyle, key);
    const text = source && readTitle(range);
    return text ? {...source, ...text} : {};
}

export function bindTodoCapture(plugin:Plugin, open:(seed:TodoSeed)=>void):()=>void {
  const {key} = pluginIdentity(plugin.name);
  let active = true;
  function add({menu, protyle}:Pick<BlockMenu,'menu'|'protyle'>, block:HTMLElement, range?:Range) {
    const source = nativeSource(block, protyle, key);
    if (!source) return;
    const bind = !range && block.matches(taskItem);
    const snapshot = range?.cloneRange();
    menu.addItem({
      id:key+'-capture-todo', icon:'iconCheck', label:bind ? '收集此待办' : '添加到收集箱…',
      click:() => {
        if (!active) return;
        const current = nativeSource(block, protyle, key);
        if (!current || current.blockId !== source.blockId || current.documentId !== source.documentId || current.workId !== source.workId) return;
        if (bind) {
          if (block.matches(taskItem)) open({...source, bind:true});
          return;
        }
        if (snapshot && !block.contains(selectedBlock(snapshot) ?? null)) return;
        const text = snapshot && readTitle(snapshot);
        open(text ? {...source, ...text} : source);
      },
    });
  }
  function onBlock({detail}:CustomEvent<BlockMenu>) {
    if (detail.blockElements.length !== 1) return;
    const block = detail.blockElements[0];
    const task = taskOf(block);
    if (task) return add(detail, task);
    const first = block.firstElementChild;
    const line = block.dataset.type === 'NodeListItem' ? (first?.matches('.protyle-action') ? first.nextElementSibling : first) : block;
    if (!line?.matches(prose)) return;
    const range = block.ownerDocument.createRange();
    range.selectNodeContents(line);
    add(detail, block, range);
  }
  function onContent({detail}:CustomEvent<ContentMenu>) {
    if (detail.range?.collapsed) {
      const target = detail.element?.closest<HTMLElement>('[data-node-id]');
      const task = target?.contains(detail.range.startContainer) && taskOf(target);
      if (task) add(detail, task);
      return;
    }
    const block = detail.range && selectedBlock(detail.range);
    if (block) add(detail, block, detail.range);
  }
  function capture(ctx?:CommandContext) {
    if (!active) return;
    open(selectedTodoSeed(key,ctx));
  }
  plugin.addCommand?.({langKey:key+'-capture-todo', langText:'添加待办到收集箱', callback:capture});
  plugin.eventBus.on('click-blockicon', onBlock);
  plugin.eventBus.on('open-menu-content', onContent);
  return () => {
    active = false;
    plugin.eventBus.off('click-blockicon', onBlock);
    plugin.eventBus.off('open-menu-content', onContent);
  };
}
