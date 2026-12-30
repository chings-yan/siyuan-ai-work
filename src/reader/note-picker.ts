import {duplicateNoteLocations} from './note-selection.ts';
import {notebookLabels,type NotebookSummary} from './notebook.ts';
import type { ReaderLibraryPort, ReaderNoteSelection, ReaderSourceCandidate } from './contracts.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';

interface NotePickerOptions {
  document: Document;
  sourceId: string;
  defaultId: string;
  selection: ReaderNoteSelection;
  listNotebooks?:()=>Promise<NotebookSummary[]>;
  search: ReaderLibraryPort['searchSources'];
  change: (targetId: string | null) => Promise<void>;
  close: () => void;
}

export function readerNotePicker(options: NotePickerOptions): HTMLElement {
  const { document: doc, selection } = options;
  const overlay = doc.createElement('div');
  overlay.className = 'reader-overlay';
  overlay.dataset.readerNoteDialog = '';
  overlay.innerHTML = `<section class="reader-dialog reader-note-dialog" role="dialog" aria-modal="true" aria-label="选择阅读笔记" tabindex="-1">
    <header><h2>选择阅读笔记</h2><p>同一篇资料在各项目的阅读位置各自保留。</p></header>
    <div class="reader-note-current" data-reader-note-current>
      <div><span class="reader-note-label" data-reader-note-current-label></span><strong data-reader-note-current-title></strong><small data-reader-note-current-path></small></div>
      <button type="button" class="reader-button" data-reader-note-default aria-pressed="false">恢复默认笔记</button>
      <p data-reader-note-unavailable hidden></p>
    </div>
    <div data-notebooks hidden><span class="reader-note-label">本篇笔记</span>
      <div class="reader-note-results" data-notebook-list role="group" aria-label="本篇笔记"></div>
    </div>
    <details data-reader-note-other open><summary>关联其他思源文档</summary>
    <form class="reader-note-search">
      <label>搜索思源文档<input type="search" data-reader-note-search maxlength="160" placeholder="输入文档标题或 ID" autocomplete="off"></label>
      <button type="submit" class="reader-button">搜索</button>
    </form>
    <div><div class="reader-note-results" data-reader-note-results role="group" aria-label="可选笔记"></div>
      <p data-reader-note-search-status role="status"></p></div></details>
    <div data-reader-note-target class="reader-note-target" role="status" hidden>
      <span class="reader-note-label" data-reader-note-target-label></span><strong data-reader-note-target-title></strong><small data-reader-note-target-path></small>
    </div>
    <p data-reader-note-scope>打开同一篇资料的各项目共用笔记。其他项目也会切换，原笔记保留。打开或切换不发送内容，仅在主动开始「原文＋笔记」复习时向 AI 提供已写的正文。</p>
    <p data-reader-note-status role="status"></p>
    <div class="reader-dialog-actions">
      <button type="button" class="reader-button" data-reader-note-cancel>取消</button>
      <button type="button" class="reader-button reader-primary" data-reader-note-confirm disabled>使用所选笔记</button>
    </div>
  </section>`;
  const get = <T extends HTMLElement = HTMLElement>(selector: string) => overlay.querySelector<T>(selector)!;
  const dialog = get('[role="dialog"]');
  const form = get<HTMLFormElement>('form');
  const other=get<HTMLDetailsElement>('[data-reader-note-other]');
  const input = get<HTMLInputElement>('[data-reader-note-search]');
  const searchButton = get<HTMLButtonElement>('[type="submit"]');
  const results = get('[data-reader-note-results]');
  const searchStatus = get('[data-reader-note-search-status]');
  const targetDetail = get('[data-reader-note-target]');
  const status = get('[data-reader-note-status]');
  const restore = get<HTMLButtonElement>('[data-reader-note-default]');
  const cancel = get<HTMLButtonElement>('[data-reader-note-cancel]');
  const confirm = get<HTMLButtonElement>('[data-reader-note-confirm]');
  const currentTitle = get('[data-reader-note-current-title]');
  const currentPath = get('[data-reader-note-current-path]');
  get('[data-reader-note-current-label]').textContent = selection.notebookKind?'当前笔记':selection.linked ? '当前关联笔记' : '当前默认笔记';
  currentTitle.textContent = selection.title;
  restore.hidden = !selection.linked;
  if (selection.unavailable) {
    const warning = get('[data-reader-note-unavailable]');
    warning.hidden = false;
    warning.textContent = (selection.linked ? '当前笔记暂不可用。' : '默认笔记暂不可用。') + selection.unavailable;
    currentPath.textContent = selection.documentId;
  }

  type Target = { documentId: string | null; title: string; path: string };
  let target: Target | undefined;
  let closed = false;
  let busy = false;
  let generation = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function updateControls() {
    input.disabled = searchButton.disabled = cancel.disabled = restore.disabled = busy;
    confirm.disabled = busy || !target;
    restore.setAttribute('aria-pressed', String(target?.documentId === null));
    for (const row of dialog.querySelectorAll<HTMLButtonElement>('[data-reader-note-result]')) {
      const id = row.dataset.readerNoteResult;
      row.disabled = busy || id === selection.documentId;
      row.setAttribute('aria-pressed', String(id === target?.documentId));
    }
  }

  function choose(next?: Target) {
    target = next;
    status.textContent = '';
    status.setAttribute('role', 'status');
    targetDetail.hidden = !next;
    const restoring = next?.documentId === null;
    confirm.textContent = restoring ? '确认恢复默认笔记' : '使用所选笔记';
    get('[data-reader-note-target-label]').textContent = restoring ? '将恢复默认笔记' : '将切换到';
    get('[data-reader-note-target-title]').textContent = next?.title ?? '';
    get('[data-reader-note-target-path]').textContent = next?.path ?? '';
    updateControls();
  }

  function resultButtons(items: ReaderSourceCandidate[]) {
    const duplicates=duplicateNoteLocations(items);
    return items.map(item=>resultButton(item,duplicates.has(item.documentId)));
  }

  function resultButton(item: ReaderSourceCandidate, duplicate: boolean): HTMLButtonElement {
    const button = doc.createElement('button');
    button.type = 'button';
    button.className = 'reader-button reader-note-result';
    button.dataset.readerNoteResult = item.documentId;
    const text = doc.createElement('span');
    const title = doc.createElement('strong');
    const path = doc.createElement('small');
    const location = item.path ? item.path+(duplicate?' · 文档编号 '+item.documentId:'') : item.documentId;
    title.textContent = item.title;
    path.textContent = location;
    text.append(title, path);
    button.append(text);
    if (item.documentId === selection.documentId) {
      currentTitle.textContent = item.title;
      currentPath.textContent = location;
      const current = doc.createElement('span');
      current.className = 'reader-note-label';
      current.textContent = '使用中';
      button.append(current);
    } else {
      button.onclick = () => {
        if (!closed && !busy && dialog.contains(button)) choose({ ...item, path: location });
      };
    }
    return button;
  }

  async function search(query: string, request: number) {
    try {
      const found = await options.search(query);
      if (closed || request !== generation) return;
      const items = found.items.filter(item => item.documentId !== options.sourceId && item.documentId !== options.defaultId);
      results.replaceChildren(...resultButtons(items));
      updateControls();
      if (found.hasMore) searchStatus.textContent = '仅显示部分文档，可继续输入标题缩小范围。';
      else searchStatus.textContent = items.length ? '' : '没有找到可选笔记。可尝试其他标题或文档 ID。';
    } catch (error) {
      if (closed || request !== generation) return;
      searchStatus.textContent = error instanceof Error ? '搜索失败。' + error.message : '搜索失败，请重试。';
    }
  }

  function startSearch(immediate: boolean, composing = false) {
    if (closed || busy) return;
    clearTimeout(timer);
    const request = ++generation;
    const query = input.value.trim();
    results.replaceChildren();
    choose();
    searchStatus.textContent = composing ? '' : '正在搜索…';
    if (composing) return;
    if (immediate) void search(query, request);
    else timer = setTimeout(() => { if (overlay.isConnected) void search(query, request); }, 180);
  }

  function close() {
    if (closed || busy) return;
    closed = true;
    clearTimeout(timer);
    options.close();
  }

  input.oninput = event => startSearch(false, (event as InputEvent).isComposing);
  input.addEventListener('compositionend', () => startSearch(false));
  form.onsubmit = event => { event.preventDefault(); startSearch(true); };
  restore.onclick = () => {
    if (!closed && !busy && selection.linked) choose({ documentId: null, title: selection.defaultTitle, path: '' });
  };
  cancel.onclick = close;
  confirm.onclick = async () => {
    if (!target || busy || closed) return;
    const id = target.documentId;
    busy = true;
    updateControls();
    dialog.focus();
    status.textContent = '正在切换笔记…';
    try {
      await options.change(id);
    } catch (error) {
      busy = false;
      updateControls();
      status.setAttribute('role', 'alert');
      status.textContent = error instanceof Error ? error.message : '切换失败，可重新选择笔记。';
      if (overlay.isConnected) confirm.focus();
    }
  };
  overlay.addEventListener('keydown', event => {
    if (!event.isComposing) trapDialogKey(event, dialog, busy, close);
  });
  overlay.addEventListener('pointerdown', event => { if (event.target === overlay) close(); });
  if(options.listNotebooks){
    const group=get('[data-notebooks]'),list=get('[data-notebook-list]');
    other.open=false;
    const openSearch=()=>{
      if(!closed&&other.open&&!generation){startSearch(true);input.focus();}
    };
    other.ontoggle=openSearch;
    group.hidden=false;list.textContent='正在读取本篇笔记…';
    void options.listNotebooks().then(items=>{
      if(closed)return;
      if(!items.length){
        group.hidden=true;other.open=true;openSearch();return;
      }
      list.replaceChildren(...resultButtons(items.map(item=>({...item,path:notebookLabels[item.kind]}))));
      updateControls();
      if(dialog===doc.activeElement)list.querySelector<HTMLButtonElement>('button:enabled')?.focus();
    }).catch(()=>{if(!closed){list.textContent='本篇笔记暂时无法读取，请重新打开。';}});
  }else{
    get('summary').hidden=true;
    startSearch(true);
  }
  return overlay;
}
