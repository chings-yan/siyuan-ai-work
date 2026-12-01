import {trapDialogKey} from '../work/dialog-focus.ts';
import type {ReaderNotesHeading} from './contracts.ts';
import {NOTE_TEMPLATE} from './note-template.ts';

interface TemplateDialogOptions {
  document:Document;
  noteTitle:string;
  headings:ReaderNotesHeading[];
  selected:string|null;
  close:()=>void;
  insert:(headingId:string)=>Promise<void>;
}

export function readerTemplateDialog(options:TemplateDialogOptions):HTMLElement {
  const doc = options.document;
  const overlay = doc.createElement('div');
  overlay.className = 'reader-overlay';
  overlay.dataset.readerTemplateDialog = '';
  overlay.tabIndex = -1;
  overlay.innerHTML = `<section class="reader-dialog reader-template-dialog" role="dialog" aria-modal="true" aria-label="插入写作提示">
    <h3>插入写作提示</h3>
    <div class="reader-template-target">
      <div><span>目标笔记</span><strong data-reader-template-note></strong></div>
      <label>目标章节<select data-reader-template-heading></select></label>
    </div>
    <div class="reader-template-preview">
      <h4>写作提示预览</h4>
      <div data-reader-template-preview></div>
    </div>
    <p class="reader-template-help">只补入所选位置缺少的提示段落。插入后可直接改写或接着写。</p>
    <p data-reader-template-status role="status"></p>
    <div class="reader-dialog-actions">
      <button type="button" class="reader-button" data-reader-template-cancel>取消</button>
      <button type="button" class="reader-button reader-primary" data-reader-template-confirm>插入提示</button>
    </div>
  </section>`;
  overlay.querySelector('[data-reader-template-note]')!.textContent = options.noteTitle;
  const preview = overlay.querySelector('[data-reader-template-preview]')!;
  for (const {label,guide} of NOTE_TEMPLATE) {
    const paragraph = doc.createElement('p');
    const name = doc.createElement('strong');
    name.textContent = label;
    paragraph.append(name,' '+guide);
    preview.append(paragraph);
  }

  const chooser = overlay.querySelector('select')!;
  const confirm = overlay.querySelector<HTMLButtonElement>('[data-reader-template-confirm]')!;
  const cancel = overlay.querySelector<HTMLButtonElement>('[data-reader-template-cancel]')!;
  const status = overlay.querySelector<HTMLElement>('[data-reader-template-status]')!;
  for (const heading of options.headings) {
    const option = doc.createElement('option');
    option.value = heading.id;
    option.textContent = heading.text;
    chooser.append(option);
  }
  if (options.selected !== null) chooser.value = options.selected;
  if (!chooser.value) {
    const placeholder = doc.createElement('option');
    placeholder.value = '';
    placeholder.textContent = options.headings.length ? '选择笔记章节' : '暂无可用位置';
    chooser.prepend(placeholder);
    chooser.value = '';
  }
  let busy = false;
  function updateControls() {
    chooser.disabled = busy || !options.headings.length;
    cancel.disabled = busy;
    confirm.disabled = busy || !chooser.value;
    confirm.setAttribute('aria-busy', String(busy));
  }
  updateControls();
  chooser.onchange = () => {
    status.textContent = '';
    updateControls();
  };
  cancel.onclick = options.close;
  confirm.onclick = async () => {
    const headingId = chooser.value;
    if (busy || !headingId) return;
    busy = true;
    updateControls();
    status.textContent = '正在核对笔记并插入写作提示…';
    overlay.focus();
    try {
      await options.insert(headingId);
    } catch (error) {
      busy = false;
      updateControls();
      status.textContent = error instanceof Error ? error.message : '插入结果待核对，请重试同一位置。';
      if (overlay.isConnected) confirm.focus();
      return;
    }
    options.close();
  };
  overlay.addEventListener('keydown', event => {
    if (event.isComposing) {
      if (event.key === 'Escape') event.stopPropagation();
      return;
    }
    trapDialogKey(event,overlay,busy,options.close);
  });
  return overlay;
}
