import {isValidDocumentRootId} from '../core.ts';
import {FOCUS_MINUTES, REST_MINUTES, UNASSIGNED_CLOCK, focusDurations, projectFocus, type FocusAction, type FocusPort, type FocusSnapshot} from './focus-timer.ts';

// Both the original standalone work page and the shared navigation host use this timer.
export function workspaceScreenSelector(withNavigation:boolean){
  return '.sac-work-page > '+(withNavigation?'.sac-desk > ':'')+'.sac-page-inner > main[data-workspace-screen]';
}

const feedback = '<span data-focus-feedback role="status"></span><button type="button" data-focus-retry hidden>重试读取计时</button>';
export const focusSummary = `<div class="sac-focus-summary"><span>所有工作区累计专注时长</span><strong data-focus-total tabindex="-1">读取中…</strong>${feedback}</div>`;

export function focusDetail(workId: string, {compact = false}: {compact?: boolean} = {}): string {
  if (!isValidDocumentRootId(workId) && !(compact && workId === UNASSIGNED_CLOCK)) return '';
  const total = `<span class="sac-focus-cumulative">本工作区累计专注时长 <span data-focus-work-total="${workId}">读取中…</span></span>`;
  return `<section data-focus-work="${workId}" class="sac-work-focus${compact ? ' sac-focus-compact' : ''}" aria-label="工作区番茄钟">
    <div class="sac-focus-face">${compact ? '' : '<h3>番茄钟</h3>'}<strong data-focus-clock role="timer" aria-label="本轮时间，分和秒">--:--</strong><span data-focus-phase role="status">读取中…</span></div>
    <span data-focus-task hidden><span data-focus-task-name></span><span data-focus-task-total></span></span>
    <div data-focus-choices class="sac-focus-choices"></div>
    <div data-focus-controls class="sac-focus-controls"></div>
    ${compact ? '' : total}${feedback}</section>`;
}

type Period = 'focus' | 'rest';
const periods = {
  focus: {label: '专注', presets: [15, 25, 45, 60], max: FOCUS_MINUTES.max},
  rest: {label: '休息', presets: [5, 10, 15], max: REST_MINUTES.max},
};
interface DurationDraft {applied: number; selected: string; custom: string}

function durationChoice(period: Period): string {
  const {label, presets, max} = periods[period];
  const options = presets.map(minutes => `<option value="${minutes}">${minutes} 分钟</option>`).join('');
  return `<div class="sac-focus-choice"><label>${label}时长<select data-focus-duration="${period}">${options}<option value="custom">自定义</option></select></label>
    <label hidden><input data-focus-custom="${period}" type="number" min="1" max="${max}" step="1" required aria-label="自定义${label}时长，1 至 ${max} 分钟">分钟</label></div>`;
}

function readMinutes(value: string, period: Period): number | undefined {
  const minutes = Number(value);
  return Number.isInteger(minutes) && minutes >= 1 && minutes <= periods[period].max ? minutes : undefined;
}

type FocusView = ReturnType<typeof projectFocus>;
type Phase = FocusView['phase'];
const phases: Record<Phase, {label: string; actions: FocusAction[]}> = {
  idle: {label: '准备专注', actions: ['start']},
  focus: {label: '专注中', actions: ['pause', 'finish']},
  'focus-paused': {label: '专注已暂停', actions: ['resume', 'finish']},
  'rest-ready': {label: '专注完成，可休息', actions: ['rest', 'start']},
  rest: {label: '休息中', actions: ['pause', 'finish']},
  'rest-paused': {label: '休息已暂停', actions: ['resume', 'finish']},
};

function actionLabel(action: FocusAction, phase: Phase, other: string): string {
  const interval = phase === 'rest' || phase === 'rest-paused' ? '休息' : '专注';
  const switchHint = other ? '并暂停' + other : '';
  switch (action) {
    case 'start': return (phase === 'rest-ready' ? '开始下一轮专注' : '开始专注') + switchHint;
    case 'pause': return '暂停' + interval;
    case 'resume': return '继续' + interval + switchHint;
    case 'finish': return '结束' + interval;
    case 'rest': return '开始休息' + switchHint;
  }
}

export function focusDurationText(ms: number): string {
  if (ms > 0 && ms < 1000) return '不足 1 秒';
  const seconds = Math.floor(ms / 1000), minutes = Math.floor(seconds / 60), hours = Math.floor(minutes / 60);
  if (hours) return `${hours} 小时 ${minutes % 60} 分 ${seconds % 60} 秒`;
  return minutes ? `${minutes} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
}

function countdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
}

function setText(element: Element | null, text: string): void {
  if (element && element.textContent !== text) element.textContent = text;
}

export class WorkFocusPanel {
  private snapshot?: FocusSnapshot;
  private error = '';
  private notice?: {workId: string; text: string};
  private writing = false;
  private reading?: Promise<void>;
  private invalidated = false;
  private draftWorkId?: string;
  private drafts: Partial<Record<Period, DurationDraft>> = {};
  private ticking?: ReturnType<typeof setInterval>;
  private disposed = false;
  private readonly unsubscribe: () => void;
  readonly cardDescriptionPrefix = 'sac-focus-' + crypto.randomUUID();

  constructor(private readonly root: HTMLElement, private readonly timer: FocusPort,
    private readonly visible: () => boolean, private readonly workTitle: (id: string) => string | undefined,
    private readonly boundWorkId?: () => string | undefined) {
    this.unsubscribe = timer.subscribe(() => { void this.refresh(true); });
    root.addEventListener('click', this.click);
    root.addEventListener('input', this.durationEdited);
    root.addEventListener('change', this.durationEdited);
    root.ownerDocument.addEventListener('visibilitychange', this.visibilityChanged);
    root.ownerDocument.defaultView?.addEventListener('focus', this.visibilityChanged);
  }

  private readonly visibilityChanged = (): void => {
    if (this.visible()) void this.refresh(true);
    else this.stopTicking();
  };

  refresh(changed = false): Promise<void> {
    if (this.disposed || !this.visible()) return Promise.resolve();
    if (this.reading) {
      if (changed) this.invalidated = true;
      return this.reading;
    }
    this.reading = Promise.resolve().then(async () => {
      if (this.disposed) return;
      do {
        this.invalidated = false;
        try {
          const snapshot = await this.timer.read();
          if (!this.disposed && !this.invalidated) {
            this.snapshot = snapshot;
            this.error = '';
          }
        } catch (error) {
          if (!this.disposed && !this.invalidated) {
            this.snapshot = undefined;
            this.error = '专注计时暂不可读取。' + (error instanceof Error ? error.message : String(error));
          }
        }
      } while (this.invalidated && !this.disposed);
      this.reading = undefined;
      this.paint();
    });
    return this.reading;
  }

  private surface(): {detail: HTMLElement | null; workId?: string} {
    // Reader and the toolbar supply a dedicated host and a Work ID from their route or chooser.
    const screen = this.boundWorkId ? this.root : this.root.querySelector<HTMLElement>(
      ':scope > '+workspaceScreenSelector(!!this.root.firstElementChild?.hasAttribute('data-scene')));
    const workId = this.boundWorkId ? this.boundWorkId() : screen?.dataset.workspaceScreen;
    const detail = screen?.querySelector<HTMLElement>(':scope > section.sac-work-focus[data-focus-work]') ?? null;
    return {detail, workId: (isValidDocumentRootId(workId) || (this.boundWorkId && workId === UNASSIGNED_CLOCK)) && detail?.dataset.focusWork === workId ? workId : undefined};
  }

  paint(): void {
    if (this.disposed) return;
    const {detail, workId} = this.surface();
    if (this.draftWorkId !== workId) { this.draftWorkId = workId; this.drafts = {}; }
    if (this.notice?.workId !== workId) this.notice = undefined;
    const summary = this.boundWorkId ? null : this.root.querySelector<HTMLElement>('.sac-focus-summary > [data-focus-total]');
    const totals = this.boundWorkId ? [] : this.root.querySelectorAll<HTMLElement>('[data-focus-work-total]');
    if (!summary && !detail && !totals.length) { this.stopTicking(); return; }
    const active = this.root.ownerDocument.activeElement;
    const focusedControl = detail?.contains(active) && active?.matches('[data-focus-action], [data-focus-duration], [data-focus-custom]');
    const now = Date.now();
    const snapshot = this.snapshot, state = snapshot && projectFocus(snapshot, now, workId);
    const unavailable = this.error ? '暂不可用' : '读取中…';
    setText(summary, state ? focusDurationText(state.totalMs) : unavailable);
    for (const total of totals) {
      const id = total.dataset.focusWorkTotal;
      const view = id === workId ? state : snapshot && projectFocus(snapshot, now, id);
      setText(total, view ? focusDurationText(view.workMs) : unavailable);
      // Keep the accessible description and the detail timer, without repeating zero on every card.
      const label=total.parentElement;
      if(!detail && label && label.hasAttribute('data-zero-focus')!==(view?.workMs===0)){
        label.toggleAttribute('data-zero-focus',view?.workMs===0);
      }
    }
    if (detail) {
      const view = workId ? state : undefined;
      const label = detail.querySelector<HTMLElement>('[data-focus-task]');
      if (label) {
        const task = view?.task;
        if (label.hidden === !!task) label.hidden = !task;
        if (label.title !== (task?.title ?? '')) label.title = task?.title ?? '';
        setText(label.querySelector('[data-focus-task-name]'),task?.title ?? '');
        setText(label.querySelector('[data-focus-task-total]'),task ? ' · 已专注 ' + focusDurationText(task.totalMs) : '');
      }
      const preview = this.paintChoices(detail.querySelector('[data-focus-choices]')!, view, workId);
      setText(detail.querySelector('[data-focus-clock]'), view ? countdown(preview ?? view.remainingMs) : '--:--');
      setText(detail.querySelector('[data-focus-phase]'), view ? workId === UNASSIGNED_CLOCK && view.phase === 'idle' ? '本轮已结束' : phases[view.phase].label : unavailable);
      this.paintActions(detail.querySelector('[data-focus-controls]')!, view, workId);
      if (view && focusedControl && !detail.contains(this.root.ownerDocument.activeElement)) {
        detail.querySelector<HTMLElement>('[data-focus-action]')?.focus({preventScroll: true});
      }
    }
    const feedbackHost = detail ?? summary?.parentElement;
    setText(feedbackHost?.querySelector('[data-focus-feedback]') ?? null, [this.notice?.text, this.error].filter(Boolean).join(' '));
    const retry = feedbackHost?.querySelector<HTMLButtonElement>('[data-focus-retry]');
    if (retry) {
      if (retry.hidden === Boolean(this.error)) retry.hidden = !this.error;
      if (!retry.hidden && focusedControl && !snapshot) retry.focus({preventScroll: true});
      if (retry.hidden && active === retry) (detail?.querySelector<HTMLElement>('[data-focus-action]') ?? summary)?.focus({preventScroll: true});
    }
    if (state?.runningWorkId && this.visible()) {
      if (this.ticking === undefined) this.ticking = setInterval(this.tick, 1000);
    } else this.stopTicking();
  }

  private otherLabel(id: string): string {
    if (id === UNASSIGNED_CLOCK) return '未分配任务';
    const title = this.workTitle(id);
    return title ? '「' + title + '」' : '另一工作区';
  }

  private paintChoices(choices: HTMLElement, state: FocusView | undefined, workId?: string): number | undefined {
    const available: Period[] = state?.phase === 'idle' ? ['focus'] : state?.phase === 'rest-ready' ? ['rest', 'focus'] : [];
    if (workId === UNASSIGNED_CLOCK && available.at(-1) === 'focus') available.pop();
    const key = available.join(' ');
    if (choices.dataset.periods !== key) {
      choices.dataset.periods = key;
      choices.innerHTML = available.map(durationChoice).join('');
    }
    if (!this.snapshot || !workId || !state) return;
    if (!available.length) { this.drafts = {}; return; }
    const applied = focusDurations(this.snapshot, workId);
    let preview: number | undefined;
    for (const period of available) {
      const minutes = period === 'focus' ? applied.focusMinutes : applied.restMinutes;
      if (this.drafts[period]?.applied !== minutes) delete this.drafts[period];
      const draft = this.drafts[period];
      const selected = draft?.selected ?? (periods[period].presets.includes(minutes) ? String(minutes) : 'custom');
      const custom = draft?.custom ?? String(minutes);
      const picker = choices.querySelector<HTMLSelectElement>(`[data-focus-duration="${period}"]`)!;
      const input = choices.querySelector<HTMLInputElement>(`[data-focus-custom="${period}"]`)!;
      if (picker.value !== selected) picker.value = selected;
      if (input.value !== custom) input.value = custom;
      const customLabel = input.parentElement!;
      if (customLabel.hidden !== (selected !== 'custom')) customLabel.hidden = selected !== 'custom';
      if (period === available[0]) {
        const next = readMinutes(selected === 'custom' ? custom : selected, period);
        if (next) preview = next * 60_000;
      }
    }
    return preview;
  }

  private paintActions(controls: HTMLElement, state: FocusView | undefined, workId?: string): void {
    const available = state ? phases[state.phase].actions : [];
    const actions = workId === UNASSIGNED_CLOCK ? available.filter(a => a !== 'start') : available;
    const document = this.root.ownerDocument;
    const active = document.activeElement as HTMLElement | null;
    const focusedAction = active && controls.contains(active) ? active.dataset.focusAction : undefined;
    if (controls.dataset.actions !== actions.join(' ')) {
      controls.dataset.actions = actions.join(' ');
      controls.replaceChildren(...actions.map(action => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.focusAction = action;
        return button;
      }));
    }
    if (state) {
      const other = state.runningWorkId && state.runningWorkId !== workId ? this.otherLabel(state.runningWorkId) : '';
      for (const button of controls.querySelectorAll<HTMLButtonElement>('button')) {
        setText(button, actionLabel(button.dataset.focusAction as FocusAction, state.phase, other));
        // Keep the active button keyboard-focused while the native write settles.
        if (this.writing && !button.hasAttribute('aria-disabled')) button.setAttribute('aria-disabled', 'true');
        else if (!this.writing && button.hasAttribute('aria-disabled')) button.removeAttribute('aria-disabled');
      }
    }
    if (focusedAction && !controls.contains(active)) {
      const current = [...controls.querySelectorAll<HTMLButtonElement>('button')];
      (current.find(button => button.dataset.focusAction === focusedAction) ?? current[0])?.focus({preventScroll: true});
    }
  }

  private readonly tick = (): void => {
    if (this.visible()) this.paint();
    else this.stopTicking();
  };

  private stopTicking(): void {
    if (this.ticking !== undefined) clearInterval(this.ticking);
    this.ticking = undefined;
  }

  private readonly durationEdited = (event: Event): void => {
    const field = event.target as HTMLInputElement | HTMLSelectElement;
    const period = field.dataset?.focusDuration ?? field.dataset?.focusCustom;
    if (period !== 'focus' && period !== 'rest') return;
    const {detail, workId} = this.surface();
    if (!workId || !this.snapshot || !this.visible()) return;
    const choices = detail!.querySelector<HTMLElement>(':scope > [data-focus-choices]')!;
    const picker = choices.querySelector<HTMLSelectElement>(`[data-focus-duration="${period}"]`);
    const input = choices.querySelector<HTMLInputElement>(`[data-focus-custom="${period}"]`);
    if (!picker || !input || (field !== picker && field !== input)) return;
    const applied = focusDurations(this.snapshot, workId);
    this.drafts[period] = {applied: period === 'focus' ? applied.focusMinutes : applied.restMinutes,
      selected: picker.value, custom: picker.value === 'custom' ? input.value : picker.value};
    this.notice = undefined;
    this.paint();
  };

  private readonly click = (event: Event): void => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-focus-retry], button[data-focus-action]');
    if (!button || button.hidden || !this.root.contains(button) || !this.visible()) return;
    const {detail, workId} = this.surface();
    if (button.hasAttribute('data-focus-retry')) {
      const summary = this.boundWorkId ? null : this.root.querySelector('.sac-focus-summary');
      if (button.parentElement === (detail ?? summary)) void this.refresh();
      return;
    }
    const action = button.dataset.focusAction as FocusAction, snapshot = this.snapshot;
    if (this.writing || !snapshot || !detail || !workId || button.parentElement !== detail.querySelector(':scope > [data-focus-controls]')) return;
    const state = projectFocus(snapshot, Date.now(), workId);
    if (!phases[state.phase].actions.includes(action)) { this.paint(); return; }
    const period = action === 'start' ? 'focus' : action === 'rest' ? 'rest' : undefined;
    let minutes: number | undefined;
    if (period) {
      const picker = detail.querySelector<HTMLSelectElement>(`[data-focus-duration="${period}"]`)!;
      const input = detail.querySelector<HTMLInputElement>(`[data-focus-custom="${period}"]`)!;
      minutes = readMinutes(picker.value === 'custom' ? input.value : picker.value, period);
      if (minutes === undefined) {
        this.notice = {workId, text: `请输入 1 至 ${periods[period].max} 之间的整数作为${periods[period].label}分钟数。`};
        this.paint();
        input.focus({preventScroll: true});
        input.reportValidity();
        return;
      }
    }
    void this.act(workId, action, snapshot, state.runningWorkId, minutes);
  };

  private async act(workId: string, action: FocusAction, snapshot: FocusSnapshot, runningId: string | null, minutes?: number): Promise<void> {
    this.writing = true;
    this.notice = undefined;
    this.paint();
    try {
      const next = await this.timer.act(workId, action, snapshot.revision, minutes);
      if (this.disposed) return;
      if (!this.snapshot || this.snapshot.revision <= next.revision) this.snapshot = next;
      if (this.reading) this.invalidated = true;
      if (runningId && runningId !== workId && (action === 'start' || action === 'resume' || action === 'rest')) {
        const prior = projectFocus(next, Date.now(), runningId);
        if (prior.phase === 'focus-paused' || prior.phase === 'rest-paused') {
          this.notice = {workId, text: '已暂停' + this.otherLabel(runningId) + '的计时，剩余时间已保留。'};
        }
      }
    } catch (error) {
      if (this.disposed) return;
      const reason = error instanceof Error ? error.message : String(error);
      this.notice = {workId, text: reason + ' 请核对当前状态后重试。'};
      await this.refresh(true);
    } finally {
      this.writing = false;
      this.paint();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stopTicking();
    this.unsubscribe();
    this.snapshot = undefined;
    this.root.removeEventListener('click', this.click);
    this.root.removeEventListener('input', this.durationEdited);
    this.root.removeEventListener('change', this.durationEdited);
    this.root.ownerDocument.removeEventListener('visibilitychange', this.visibilityChanged);
    this.root.ownerDocument.defaultView?.removeEventListener('focus', this.visibilityChanged);
  }
}

export const FOCUS_PANEL_CSS = `
.sac-work-focus [data-focus-task]{display:inline-flex;min-width:0;max-width:min(32em,100%);white-space:nowrap;overflow:hidden;color:var(--b3-theme-on-surface);font-size:12px}
.sac-work-focus [data-focus-task-name]{overflow:hidden;text-overflow:ellipsis}
.sac-work-focus [data-focus-task-total]{flex:none;white-space:pre;font-variant-numeric:tabular-nums}
.sac-focus-popover [data-focus-task]{order:-1;flex-basis:100%}
.sac-work-focus .sac-focus-choices,.sac-work-focus .sac-focus-choice,.sac-focus-choice label{
  display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0;max-width:100%;
}
.sac-work-focus .sac-focus-choices{gap:4px 12px}
.sac-focus-choice label{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-work-focus select[data-focus-duration],.sac-work-focus input[data-focus-custom],.sac-focus-compact button{
  box-sizing:border-box;min-width:0;max-width:100%;min-height:28px;margin:0;padding:3px 7px;
  border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-background);
  color:var(--b3-theme-on-background);font:inherit;font-size:13px;line-height:1.4;
}
.sac-work-focus input[data-focus-custom]{width:5em;font-variant-numeric:tabular-nums}
.sac-work-focus select[data-focus-duration],.sac-focus-compact button{cursor:pointer}
.sac-focus-compact{display:flex;align-items:center;flex-wrap:wrap;gap:4px 8px;min-width:0;max-width:100%;color:var(--b3-theme-on-background)}
.sac-focus-compact .sac-focus-face,.sac-focus-compact .sac-focus-controls{display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px 6px;min-width:0;max-width:100%}
.sac-focus-compact .sac-focus-face [data-focus-clock]{font-size:15px;font-weight:600;line-height:1.4;letter-spacing:0;font-variant-numeric:tabular-nums}
.sac-focus-compact [data-focus-phase],.sac-focus-compact [data-focus-feedback]{font-size:12px;color:var(--b3-theme-on-surface)}
.sac-focus-compact [data-focus-feedback],.sac-focus-compact button{overflow-wrap:anywhere}
.sac-focus-compact [data-focus-action]:first-child{border-color:var(--b3-theme-primary);color:var(--b3-theme-primary)}
.sac-focus-compact button:hover{background:var(--b3-list-hover)}
.sac-work-focus :is(button,input,select):focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:2px}
.sac-work-focus [aria-disabled=true]{opacity:.65;cursor:progress}
.sac-work-focus [hidden],.sac-work-focus [data-focus-choices]:empty,.sac-focus-compact [data-focus-controls]:empty,.sac-focus-compact [data-focus-feedback]:empty{display:none}
`;
