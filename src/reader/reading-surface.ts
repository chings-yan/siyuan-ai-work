// Decorative paths are fixed here. Labels and accessible names remain native text.
const toolIcon=(path:string)=>`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='1.75' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='${path}'/%3E%3C/svg%3E") center / contain no-repeat`;
const layoutFrame='M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3Z';

/** Reader chrome only. Keep the host's body font, document layout and selection. */
export const READING_SURFACE_CSS=String.raw`
.hermes-reader[data-reading-sidebar] > .reader-column {flex:1; position:relative;}
.hermes-reader .reader-dock-header {display:flex;align-items:center;flex:none;gap:6px;padding:9px 10px 0;}
.hermes-reader .reader-dock-header button {
  background:transparent;border:none;cursor:pointer;color:var(--b3-theme-on-surface);font:inherit;
  min-height:28px;padding:3px 6px;border-radius:7px;white-space:nowrap;
}
.hermes-reader .reader-dock-header button:hover {background:var(--reading-wash);}
.hermes-reader .reader-dock-header [data-sidebar-work] {
  flex:1;min-width:0;text-align:start;color:inherit;font-weight:600;overflow:hidden;text-overflow:ellipsis;
}
.hermes-reader .reader-dock-header [data-sidebar-work]::after {content:" ⌄";font-weight:400;}
.hermes-reader .reader-dock-header [data-sidebar-return] {font-size:20px;line-height:1;min-width:26px;}
.hermes-reader[data-reading-sidebar] > p {padding:6px 16px;color:var(--b3-theme-on-surface);}
/* Both the reading tab and the detached tools inherit SiYuan's live palette. */
.hermes-reader {
  --reading-tint:var(--b3-theme-primary);
  --reading-secondary:color-mix(in srgb,var(--b3-theme-on-background) 68%,var(--b3-theme-background));
  --reading-font:var(--hwb-font,-apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif);
  --reading-wash:color-mix(in srgb,var(--b3-theme-on-background) 5%,var(--b3-theme-background));
  --reading-edge:color-mix(in srgb,var(--b3-theme-on-background) 11%,transparent);
  --reading-soft:color-mix(in srgb,var(--reading-tint) 9%,var(--b3-theme-background));
  --reading-raised:0 1px 3px var(--reading-edge),0 0 0 .5px var(--reading-edge);
  --reading-shadow:var(--b3-dialog-shadow,0 8px 32px var(--reading-edge),0 2px 8px var(--reading-edge));
}
.hermes-reader :is(.reader-column-header,.reader-source-tools,.reader-notes-toc,.reader-study-guide,.reader-structure-dialog) [hidden],
.hermes-reader .reader-source-tools:has(> [hidden]):not(:has(> :not([hidden]))),
.hermes-reader.reader-guide-open [data-reader-notes-guide] {display:none!important;}
.hermes-reader :is(.reader-toolbar,.reader-column-header,.reader-source-tools,.reader-notes-toc,.reader-tabs,.reader-ai-panel,.reader-dock-header,.reader-picker,.reader-source-dialog) {
  font-family:var(--reading-font);
}
.hermes-reader .reader-toolbar {container:reading-toolbar / inline-size;min-height:44px;gap:6px;padding-block:6px;}
.hermes-reader .reader-toolbar :is(.reader-view-modes,.sac-focus-compact) {font-size:12px;}
.hermes-reader .reader-toolbar [data-focus-clock] {font-variant-numeric:tabular-nums;}
.hermes-reader .reader-toolbar [data-focus-choices] label:has(select) {font-size:0;gap:0;}
.hermes-reader .reader-toolbar .sac-focus-compact select[data-focus-duration] {font-size:12px;}
.hermes-reader .reader-toolbar-more {margin-inline-start:auto;}
.hermes-reader .reader-toolbar > [data-reader-open-work-tasks],
.hermes-reader .reader-dock-header [data-sidebar-todos] {
  flex:none;border:0;background:transparent;color:var(--reading-tint);font-size:12px;
  padding-inline:6px;white-space:nowrap;
}
.hermes-reader .reader-toolbar > .reader-workspace-switch:has(+ [data-reader-open-work-tasks]) {max-width:calc(49cqi - 58px);}
@container reading-toolbar (max-width:960px) {
  .hermes-reader .reader-workspace-switch:has(+ [data-reader-open-work-tasks]) .reader-eyebrow {display:none;}
}
@container reading-toolbar (min-width:841px) {
  .hermes-reader .reader-toolbar > .reader-workspace-switch {max-width:clamp(142px,100cqi - 736px,340px);}
  .hermes-reader .reader-toolbar > .reader-workspace-switch:has(+ [data-reader-open-work-tasks]) {max-width:clamp(100px,100cqi - 778px,340px);}
}
.hermes-reader .reader-toolbar .reader-toolbar-more > summary {
  display:grid;place-items:center;padding:4px;min-width:30px;min-height:30px;
}
.hermes-reader .reader-toolbar-more > summary > svg {display:block;pointer-events:none;}
.hermes-reader .reader-view-modes [data-reader-view]::before {
  content:'';width:16px;height:16px;background:currentColor;flex:none;
}
.hermes-reader .reader-view-modes [data-reader-view=three-column]::before {mask:${toolIcon(layoutFrame+'M9 4v16m6-16v16')};}
.hermes-reader .reader-view-modes [data-reader-view=source-notes]::before {mask:${toolIcon(layoutFrame+'M11 4v16m3-11h5m-5 3h5m-5 3h3')};}
.hermes-reader .reader-view-modes [data-reader-view=source-map]::before {mask:${toolIcon(layoutFrame+'M11 4v16m2-8h3V9h3m-3 3v3h3')};}
.hermes-reader .reader-toolbar :is(.reader-view-modes,.reader-focus-timer) {max-width:100%;}
@container reading-toolbar (max-width:840px) {
  .hermes-reader .reader-view-modes [data-reader-view]::before {content:none;}
  .hermes-reader .reader-view-modes button {padding-inline:6px;}
}
@container reading-toolbar (max-width:350px) {
  .hermes-reader .reader-toolbar .reader-view-modes {flex-wrap:wrap;}
  .hermes-reader .reader-view-modes button {padding-inline:4px;flex:1 1 auto;}
}
.hermes-reader :is(.reader-view-modes,.reader-guide-modes,.reader-resource-switch[data-paired=true]) {
  display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;
  background:var(--reading-wash);max-width:100%;flex:none;
}
.hermes-reader .reader-column {--read-pad:20px;}
.hermes-reader .reader-column .reader-column-header {
  padding:12px var(--read-pad) 8px;gap:6px;min-height:62px;flex-wrap:nowrap;
}
.hermes-reader .reader-column-header .reader-heading-group {flex:1 1 0;}
.hermes-reader .reader-column-header .reader-spacer {display:none;}
.hermes-reader .reader-column-header .reader-eyebrow {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--reading-secondary);}
.hermes-reader .reader-column-header :is(.reader-source-title,.reader-note-title) {font-weight:650;letter-spacing:-.012em;}

.hermes-reader .reader-source-meta {display:flex;align-items:center;gap:6px;min-width:0;}
.hermes-reader .reader-column-header .reader-button[data-reader-shelf-mark] {
  font-size:12px;line-height:1.5;min-height:24px;margin-block:-3px;padding:3px 6px;
}
@container reader-column (max-width:380px) {
  .hermes-reader .reader-column .reader-column-header:has(.reader-source-meta):has([data-reader-resource-switch]:not([hidden])) {flex-wrap:wrap;}
  .hermes-reader .reader-column-header .reader-heading-group:has(.reader-source-meta) {flex-basis:121px;}
  .hermes-reader .reader-column-header:has(.reader-source-meta) .reader-resource-switch {order:1;}
  .hermes-reader .reader-column-header .reader-button[data-reader-shelf-mark] {padding-inline:3px;}
}

/* The material chooser uses a single scrollable list with a compact filter. */
.hermes-reader [data-reader-work-materials] {
  background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 14%,transparent));backdrop-filter:blur(6px);
}
.hermes-reader [data-reader-work-materials] .reader-source-dialog {
  width:580px;gap:12px;padding:clamp(14px,2.5vw,24px);border:1px solid var(--reading-edge);
  border-radius:18px;box-shadow:var(--reading-shadow);
  overflow-y:auto;overscroll-behavior:contain;
}
.hermes-reader [data-reader-work-materials] .reader-source-dialog h2 {
  font-size:20px;line-height:1.45;font-weight:650;letter-spacing:-.015em;
  margin:3px 0 4px;overflow-wrap:anywhere;
}
.hermes-reader [data-reader-work-materials] .reader-source-dialog > label {
  display:flex;align-items:center;gap:10px;flex-wrap:wrap;
}
.hermes-reader [data-reader-work-materials] select[data-reader-work-task] {
  flex:1 1 170px;min-width:0;max-width:100%;margin:0;background:var(--reading-wash);
  font-size:13px;border-color:transparent;text-overflow:ellipsis;
}
.hermes-reader [data-reader-work-materials] [data-reader-material-issues]:empty {display:none;}
.hermes-reader [data-reader-work-materials] .reader-scoped-materials {
  min-height:130px;max-height:min(42vh,410px);padding:4px 4px 6px;flex-shrink:1;
  border-block:1px solid var(--reading-edge);overscroll-behavior:contain;
}
.hermes-reader .reader-source-dialog .reader-scoped-materials h3 {
  margin:8px 0 5px;font-weight:600;font-size:12px;color:var(--reading-secondary);
}
.hermes-reader [data-reader-work-materials] :is([data-reader-internal-list],[data-reader-referenced-list]) {
  gap:2px;color:var(--reading-secondary);font-size:12px;grid-template-columns:minmax(0,1fr);
}
.hermes-reader .reader-scoped-materials button.reader-source-result {
  display:grid;grid-template-columns:22px minmax(0,1fr) 14px;column-gap:11px;row-gap:1px;
  padding:8px 10px;border:none;box-shadow:none;border-radius:9px;color:var(--b3-theme-on-background);
}
.hermes-reader .reader-scoped-materials .reader-source-result::before {
  content:'';align-self:center;grid-row:1/3;height:24px;background:var(--reading-tint);
  mask:${toolIcon('M14 2H6q-2 0-2 2v16q0 2 2 2h12q2 0 2-2V8Zm0 0v6h6M8 12h8m-8 4h6')};
}
.hermes-reader .reader-scoped-materials [data-reader-work-pdf]::before {background:var(--b3-theme-error);}
.hermes-reader .reader-scoped-materials .reader-source-result > strong {
  font-size:14px;font-weight:550;grid-column:2;line-height:1.5;
}
.hermes-reader .reader-scoped-materials .reader-source-result > span {grid-column:2;color:var(--reading-secondary);}
.hermes-reader .reader-scoped-materials .reader-source-result::after {
  content:'';align-self:center;grid-area:1/3/3/4;width:14px;height:16px;background:var(--reading-secondary);
  mask:${toolIcon('M9 5l7 7-7 7')};
}
.hermes-reader .reader-scoped-materials button.reader-source-result[aria-pressed=true] {background:var(--reading-soft);}
.hermes-reader .reader-scoped-materials .reader-source-result[aria-pressed=true]::after {
  mask:${toolIcon('M4 13l5 5L20 6')};background:var(--reading-tint);
}
.hermes-reader [data-reader-work-materials] .reader-reference-entry {
  margin:0;background:var(--reading-soft);border-color:transparent;color:var(--reading-tint);font-weight:500;
}
.hermes-reader [data-reader-work-materials] [data-reader-material-status] {font-size:12px;}
.hermes-reader [data-reader-work-materials] [role=alert] {color:var(--b3-theme-error);}
@container reader-column (min-width:410px) {
  .hermes-reader .reader-column-header::before {
    content:'';width:22px;height:22px;flex:none;margin-inline-end:4px;
    background:var(--reading-tint);mask:${toolIcon('M12 6c-3-2-7-2.5-10-1v14c3-1.5 7-1 10 1 3-2 7-2.5 10-1V5c-3-1.5-7-1-10 1v14')};
  }
  .hermes-reader .reader-note-header::before {
    mask:${toolIcon('M12 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-6M8 16l4-1 9-9-3-3-9 9-1 4Zm8-11 3 3')};
  }
}
.hermes-reader .reader-column-header .reader-button,
.hermes-reader .reader-notes-tools .reader-button,
.hermes-reader .reader-source-tools .reader-button {
  color:var(--reading-tint);font-size:12px;line-height:1.4;font-weight:500;min-height:29px;
  padding:4px 8px;white-space:nowrap;border:0;background:none;flex-shrink:0;border-radius:8px;
}
.hermes-reader .reader-column-header :is([data-reader-note-picker],.reader-source-select) {gap:4px;margin-right:-6px;}
.hermes-reader .reader-column-header .reader-resource-switch {padding:0;flex-wrap:nowrap;}
.hermes-reader .reader-column-header .reader-resource-switch[data-paired=true] {padding:3px;}
.hermes-reader .reader-resource-switch .reader-button {color:var(--b3-theme-on-surface);font-size:12px;min-height:25px;padding:3px 7px;}
.hermes-reader .reader-resource-switch[data-paired=false] .reader-button {background:var(--reading-wash);min-height:28px;}
.hermes-reader .reader-view-modes button[aria-pressed=true],
.hermes-reader .reader-column-header .reader-resource-switch .reader-button[aria-pressed=true],
.hermes-reader .reader-guide-modes button[aria-pressed=true] {
  background:var(--b3-theme-background);box-shadow:var(--reading-raised);color:var(--b3-theme-on-background);font-weight:600;border-radius:7px;
}
.hermes-reader .reader-source-tools,.hermes-reader .reader-notes-toc {
  display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap;min-width:0;
  position:relative;padding:2px var(--read-pad) 10px;border-bottom:1px solid var(--reading-edge);
}
.hermes-reader .reader-notes-toc[hidden] {display:none;}
.hermes-reader .reader-notes-tools {width:100%;min-width:0;flex-wrap:wrap;}
.hermes-reader .reader-notes-tools button[data-reader-section-note] {background:var(--reading-soft);color:var(--reading-tint);font-weight:600;}
.hermes-reader .reader-source-tools [data-reader-document-navigation] {min-width:0;flex:1 1 126px;}
.hermes-reader .reader-column .reader-source-tools .reader-chapter-field {
  min-height:30px;display:flex;padding:0;border:none;gap:4px;flex-wrap:wrap;
}
.hermes-reader .reader-chapter-field > span {display:none;}
.hermes-reader .reader-column .reader-chapter-field .reader-source-outline,
.hermes-reader .reader-notes-tools [data-reader-notes-outline-toggle],
.hermes-reader .reader-notes-guide-choice select,.hermes-reader [data-inline-study] select {
  background:var(--reading-wash);border:none;border-radius:8px;color:var(--b3-theme-on-background);
  min-height:30px;padding:4px 9px;font-size:13px;line-height:1.4;text-overflow:ellipsis;
}
.hermes-reader .reader-notes-tools [data-reader-notes-outline-toggle] {flex:1 1 0;min-width:60px;}
.hermes-reader .reader-chapter-field [data-reader-source-navigation-refresh] {color:var(--b3-theme-on-surface);font-size:16px;padding-inline:5px;}
.hermes-reader .reader-chapter-field :is([data-reader-use-selection],[data-reader-quote]) {max-width:100%;white-space:normal;}
.hermes-reader [data-reader-first-quote] {font-size:12px;color:var(--b3-theme-on-surface);padding:4px 16px;}
.hermes-reader [data-reader-note-task],.hermes-reader [data-reader-quote] {background:var(--reading-soft);font-weight:600;}
.hermes-reader .reader-column .reader-source-actions {padding:0;gap:3px;flex-wrap:nowrap;border:0;margin-left:auto;}
.hermes-reader .reader-source-actions [data-reader-finish-review],
.hermes-reader [data-inline-study] :is([data-study-next],[data-study-reveal],[data-study-done]),
.hermes-reader .reader-structure-dialog [data-reader-structure-apply] {
  background:var(--reading-tint);color:var(--b3-theme-on-primary);padding-inline:12px;font-weight:600;border:0;
}
.hermes-reader .reader-source-actions [data-reader-finish-review]:hover:not(:disabled) {background:var(--reading-tint);filter:brightness(.93);}
.hermes-reader .reader-source-actions details[open] {flex-basis:auto;}
.hermes-reader .reader-source-actions details:not([open]) > .reader-review-options {display:none;}
.hermes-reader.reader-guide-open .reader-analysis-entry {display:none;}
.hermes-reader .reader-toolbar [data-reader-toolbar-model] {border:0;color:var(--reading-tint);background:transparent;font-size:12px;}
.hermes-reader .reader-toolbar .reader-focus-timer {border-inline-start:1px solid var(--reading-edge);padding-inline-start:10px;}
.hermes-reader .reader-focus-timer :is([data-focus-duration],[data-focus-action]) {font-size:12px;border:0;border-radius:8px;background:var(--reading-wash);}
.hermes-reader .reader-focus-timer [data-focus-action]:first-child {color:var(--reading-tint);background:var(--reading-soft);font-weight:600;}
.hermes-reader .reader-focus-timer :has(> [data-focus-controls] > [data-focus-action=start]:only-child) [data-focus-phase] {
  position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap;
}
.hermes-reader .reader-focus-timer [data-focus-action]:hover,.hermes-reader .reader-toolbar [data-reader-toolbar-model]:hover {background:var(--b3-list-hover);}
.hermes-reader .reader-source-actions summary {
  display:grid;place-items:center;width:30px;height:30px;cursor:pointer;list-style:none;
  color:var(--b3-theme-on-surface);border-radius:8px;
}
.hermes-reader .reader-source-actions details[open] summary,.hermes-reader .reader-source-actions summary:hover {background:var(--reading-wash);color:var(--reading-tint);}
.hermes-reader .reader-source-actions summary::-webkit-details-marker,.hermes-reader [data-notes-guide-question]::-webkit-details-marker {display:none;}
.hermes-reader .reader-review-options,.hermes-reader .reader-toc-list {
  border-radius:14px;background:var(--b3-theme-background);box-shadow:var(--reading-shadow);
  border:1px solid var(--reading-edge);z-index:10;overflow:auto;overscroll-behavior:contain;
}
.hermes-reader .reader-review-options {
  position:absolute;top:calc(100% - 4px);right:10px;padding:14px;
  width:min(290px,calc(100% - 20px));max-height:min(40vh,320px);
}
.hermes-reader details[open] > .reader-review-options {display:grid;grid-template-columns:auto 1fr;gap:12px 6px;align-items:center;}
.hermes-reader .reader-review-options label,.hermes-reader .reader-review-options button:last-child {grid-column:1 / -1;}
.hermes-reader .reader-review-options label {display:flex;justify-content:space-between;font-weight:600;}
.hermes-reader .reader-review-options select {padding:5px;background:var(--reading-wash);border:none;border-radius:7px;color:inherit;}
.hermes-reader .reader-review-options small {color:var(--b3-theme-on-surface);font-size:12px;line-height:1.5;}
.hermes-reader .reader-review-options button:last-child {background:var(--reading-soft);}
.hermes-reader .reader-note-filter {display:flex;gap:4px;margin:2px 2px 6px;padding:3px;border-radius:10px;background:var(--reading-wash);}
.hermes-reader .reader-note-filter button.reader-button {flex:1;text-align:center;border-radius:7px;font-size:12px;}
.hermes-reader .reader-note-filter button[aria-pressed=true] {background:var(--b3-theme-background);color:var(--reading-tint);box-shadow:var(--reading-raised);}
.hermes-reader .reader-toc-list [data-depth="1"] {font-weight:650;}
.hermes-reader .reader-toc-list [data-depth="2"] {padding-inline-start:24px;}
.hermes-reader .reader-toc-list [data-depth="3"] {padding-inline-start:40px;}
.hermes-reader :is(.reader-source-actions,.reader-guide-switch,.reader-notes-tools,.reader-notes-guide-body,.reader-guide-footer) :is(summary,button,select):focus-visible {
  outline:2px solid var(--reading-tint);outline-offset:1px;
}

/* One preparation indicator. The guide is scrollable independently of the note. */
.hermes-reader [data-reader-notes-guide] {
  --reader-map-topic:var(--reading-tint);
  background:var(--b3-theme-background);
  border-color:var(--reading-edge);max-height:38%;
}
.hermes-reader .reader-guide-switch {padding:9px var(--read-pad) 7px;gap:6px;}
.hermes-reader .reader-guide-modes button {line-height:1.4;padding:4px 11px;}
.hermes-reader .reader-guide-switch [data-notes-fold] {line-height:1;padding:5px 6px;min-width:26px;}
.hermes-reader .reader-notes-guide-body {padding:2px var(--read-pad) 9px;font-size:13px;}
.hermes-reader .reader-knowledge-root strong {font-size:14px;}
.hermes-reader .reader-knowledge-root strong::before {width:7px;height:7px;}
.hermes-reader .reader-reading-cue,.hermes-reader .reader-guide-reflect {background:transparent;padding:3px 0;margin:4px 0;align-items:baseline;}
.hermes-reader .reader-reading-cue b,.hermes-reader .reader-guide-reflect b {font-size:12px;}
.hermes-reader .reader-notes-guide-choice {color:var(--b3-theme-on-surface);font-size:12px;margin:1px 0 6px;}
.hermes-reader .reader-notes-guide-choice select,.hermes-reader [data-inline-study] select {background:var(--b3-theme-background);box-shadow:var(--reading-raised);}
.hermes-reader [data-notes-guide-status] {font-size:12px;margin-block:7px 2px;}
.hermes-reader [data-notes-guide-questions] {list-style:none;padding:0;}
.hermes-reader [data-notes-guide-questions] > li {padding:0;}
.hermes-reader [data-notes-guide-questions] > li + li {border-top:1px solid var(--reading-edge);}
.hermes-reader [data-notes-guide-answer] summary {
  display:flex;align-items:baseline;gap:12px;list-style:none;margin:0;
  padding:9px 1px;font-size:14px;line-height:1.6;color:var(--b3-theme-on-background);font-weight:600;
}
.hermes-reader [data-notes-guide-answer] summary::after {
  content:'';height:6px;width:6px;flex:none;border:solid var(--b3-theme-on-surface);border-width:0 1.5px 1.5px 0;
  margin:-2px 5px 0 auto;transform:translateY(-3px) rotate(45deg);
}
.hermes-reader [data-notes-guide-answer][open] summary::after {transform:rotate(225deg);}
.hermes-reader [data-notes-guide-answer] summary:hover {color:var(--reading-tint);}
.hermes-reader [data-notes-guide-answer] .reader-explanation {gap:7px 10px;margin:2px 0 10px;font-size:13px;}
.hermes-reader [data-notes-guide-answer] blockquote {margin:8px 0 12px;padding-left:10px;border-color:var(--reading-tint);font-size:13px;}
.hermes-reader .reader-reading-prompt {margin:0;}
.hermes-reader .reader-reading-prompt .reader-button,.hermes-reader [data-notes-guide-more] {border:0;background:transparent;color:var(--reading-tint);padding-inline:0;}
.hermes-reader .reader-guide-footer {border-color:var(--reading-edge);padding:8px var(--read-pad);}
.hermes-reader .reader-guide-footer [data-notes-guide-feedback]:not([data-problem=true]) {font-size:12px;}
.hermes-reader .reader-guide-footer[data-idle=true]:not([hidden]) {display:flex;gap:6px 12px;flex-wrap:wrap;align-items:center;}
.hermes-reader .reader-guide-footer[data-idle=true] [data-notes-guide-feedback] {order:1;margin:0;}
.hermes-reader .reader-guide-footer .reader-notes-guide-actions {gap:5px;}
.hermes-reader .reader-guide-footer [data-notes-guide-review] {background:var(--reading-soft);padding-inline:12px;}
.hermes-reader .reader-guide-footer [data-notes-guide-write]:not([hidden]) ~ [data-notes-guide-open] {margin-left:auto;color:var(--b3-theme-on-surface);background:none;font-weight:400;}
.hermes-reader [data-notes-study] {padding-inline:var(--read-pad);}
.hermes-reader [data-inline-study] header {padding:9px 0;background:inherit;position:static;}
.hermes-reader [data-inline-study] .reader-study-card {padding:12px 14px;margin-bottom:0;border:none;box-shadow:var(--reading-raised);border-radius:12px;}
.hermes-reader [data-inline-study] .reader-study-card h4 {font-size:15px;margin:5px 0 10px;line-height:1.6;}
.hermes-reader [data-inline-study] header h3 {flex:1;min-width:100px;text-wrap:pretty;}
.hermes-reader [data-inline-study] .reader-study-card blockquote {padding-left:10px;border-left:2px solid var(--reading-tint);margin:6px 0 12px;color:var(--b3-theme-on-surface);font-size:13px;}
.hermes-reader [data-inline-study] .reader-study-card small {font-size:12px;color:var(--b3-theme-on-surface);}
.hermes-reader [data-inline-study] [data-study-close] {border:none;color:var(--reading-tint);background:none;}

/* Typography is limited to headings mapped by Reader, never linked documents. */
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [data-type=NodeHeading][custom-hermes-reader-source-heading-id] {
  line-height:1.5!important;color:var(--b3-theme-on-background)!important;
  font-weight:600!important;margin-block:.9em .35em!important;
}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id][data-subtype=h1] {
  font-size:1.3em!important;font-weight:700!important;letter-spacing:-.01em;
}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id][data-subtype=h2] {
  font-size:1.08em!important;
}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id][data-subtype=h3] {
  font-size:1em!important;color:color-mix(in srgb,var(--b3-theme-on-background) 78%,var(--b3-theme-background))!important;
}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id][data-subtype=h2] > [contenteditable=true] {padding-inline-start:14px!important;}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id][data-subtype=h3] > [contenteditable=true] {padding-inline-start:28px!important;}
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id]:is([data-subtype=h1],[data-subtype=h2],[data-subtype=h3])::before,
.hermes-reader [data-reader-managed-notes=true] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id] > [contenteditable=true]::after {content:none!important;}

.hermes-reader .reader-structure-dialog {width:min(540px,94%);max-height:85%;padding:22px;gap:10px;}
.hermes-reader .reader-structure-dialog :is(h3,p) {margin:0;line-height:1.55;}
.hermes-reader .reader-structure-dialog p {color:var(--b3-theme-on-surface);}
.hermes-reader .reader-structure-list {min-height:0;overflow:auto;max-height:44vh;overscroll-behavior:contain;padding:6px 12px;border-radius:12px;background:var(--reading-wash);}
.hermes-reader .reader-structure-list [role=listitem] {display:flex;align-items:baseline;gap:8px;padding:9px 0;line-height:1.5;overflow-wrap:anywhere;}
.hermes-reader .reader-structure-list [role=listitem]+[role=listitem] {border-top:1px solid var(--reading-edge);}
.hermes-reader .reader-structure-list [data-depth="2"] {padding-inline-start:16px;}
.hermes-reader .reader-structure-list [data-depth="3"] {padding-inline-start:32px;}
.hermes-reader .reader-structure-list small {color:var(--reading-tint);font-size:11px;font-weight:600;}
.hermes-reader .reader-structure-list span {margin-left:auto;text-align:right;max-width:44%;font-size:12px;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-structure-list [data-depth="1"] strong {font-size:15px;}
@container reader-column (max-width:500px) {
  .hermes-reader .reader-column :is(.reader-column-header,.reader-source-tools,.reader-notes-toc,[data-reader-notes-guide]) {--read-pad:10px;}
  .hermes-reader .reader-source-tools .reader-button,.hermes-reader .reader-column-header .reader-button,.hermes-reader .reader-notes-tools .reader-button {padding-inline:6px;}
  .hermes-reader .reader-column-header :is(.reader-source-title,.reader-note-title) {font-size:15px;}
  .hermes-reader .reader-column-header .reader-resource-switch[data-paired=true] .reader-button {font-size:11px;padding-inline:4px;}
  .hermes-reader .reader-guide-modes button {padding-inline:7px;}
  .hermes-reader .reader-guide-switch {padding-inline:8px;gap:3px;}
  .hermes-reader .reader-guide-switch [data-notes-guide-progress] {font-size:11px;}
}
@container reader-column (max-width:335px) {
  .hermes-reader .reader-column .reader-column-header:has([data-paired=true]:not([hidden])) {flex-wrap:wrap;}
  .hermes-reader .reader-column-header .reader-resource-switch[data-paired=true] {order:1;}
  .hermes-reader .reader-column .reader-source-tools [data-reader-document-navigation] {flex-basis:100%;}
  .hermes-reader .reader-guide-switch {flex-wrap:wrap;}
}

@container reader-column (max-width:360px) {
  .hermes-reader .reader-column .reader-note-header {flex-wrap:wrap;justify-content:flex-start;}
  .hermes-reader .reader-column .reader-note-header .reader-heading-group {flex-basis:100%;}
}
@container reader-column (max-width:240px) {
  .hermes-reader .reader-column .reader-column-header {flex-wrap:wrap;justify-content:flex-start;gap:4px;}
  .hermes-reader .reader-column .reader-column-header .reader-heading-group {flex-basis:100%;}
  .hermes-reader .reader-column .reader-column-header .reader-resource-switch {max-width:100%;flex-wrap:wrap;}
  .hermes-reader .reader-column .reader-notes-tools {gap:2px;}
  .hermes-reader .reader-column .reader-notes-tools [data-reader-notes-outline-toggle] {flex-basis:64px;}
}
@container reader-column (max-width:180px) {
  .hermes-reader .reader-column .reader-source-actions {max-width:100%;flex-wrap:wrap;justify-content:flex-end;}
  .hermes-reader .reader-column :is(.reader-source-tools,.reader-column-header) .reader-button {padding-inline:3px;}
  .hermes-reader .reader-source-actions .reading-recall::before {content:none;}
  .hermes-reader .reader-column .reader-source-actions summary {width:26px;}
}
/* The divider separates columns. Keep theme fills off the large surfaces. */
.hermes-reader .reader-column {background:var(--b3-theme-background);}
.hermes-reader .reader-divider:not([data-reader-sizing]):not(:hover)::after {background:var(--reading-edge);}
.hermes-reader .reader-divider:hover:not([aria-disabled=true])::after,
.hermes-reader .reader-divider[data-reader-sizing]::after {background:var(--reading-tint);}
.hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs {
  flex:none;margin:14px 14px 8px;min-height:34px;gap:2px;padding:3px;
  background:var(--reading-wash);border-radius:10px;
}
.hermes-reader .reader-tabs [data-reader-tab] {
  min-width:0;border-radius:7px;color:var(--reading-secondary);font-size:13px;
  flex:1 1 auto;white-space:nowrap;
}
.hermes-reader .reader-tabs [data-reader-tab][aria-selected=true],
.hermes-reader .reader-toolbar .reader-view-modes [aria-pressed=true],
.hermes-reader[data-reader-view=three-column] .reader-map-modes [role=tab][aria-selected=true] {
  background:var(--b3-theme-background);box-shadow:var(--reading-raised);
  color:var(--reading-tint);font-weight:600;
}
.hermes-reader .reader-tabs [data-reader-collapse] {
  flex:none;width:25px;font:16px/1 system-ui;padding:0;color:var(--b3-theme-on-surface);
}
.hermes-reader [data-reader-columns] > .reader-column[inert] {visibility:hidden;}
.hermes-reader .reader-right[data-reader-tool-state=rail] .reader-tabs {
  flex-shrink:1;min-height:0;overflow:auto;overscroll-behavior:contain;
}
.hermes-reader [data-reader-sides] {
  display:grid;gap:2px;padding-block-end:5px;border-bottom:1px solid var(--reading-edge);margin-block-end:3px;
}
.hermes-reader [data-reader-sides] button {
  border:none;min-height:36px;font-size:12px;padding:3px 1px;color:var(--reading-secondary);
}
.hermes-reader [data-reader-sides] [aria-pressed=true] {
  color:var(--reading-tint);background:var(--reading-soft);font-weight:600;
}
.hermes-reader [data-reader-companion] .reader-tabs [data-reader-collapse] {
  width:auto;padding-inline:6px;font:500 12px/1.5 var(--reading-font);
  color:var(--reading-tint);white-space:nowrap;
}
.hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs [data-reader-collapse]:hover,
.hermes-reader .reader-dock-header button:hover {background:var(--reading-wash);color:var(--reading-tint);}
.hermes-reader :is(.reader-tabs,.reader-dock-header,.reader-ai-panel) :is(button,summary,select):focus-visible {
  outline:2px solid var(--reading-tint);outline-offset:1px;
}
.hermes-reader .reader-right :is(.reader-analysis-tools,.reader-ai-composer,.reader-ai-panel select) {border-color:var(--reading-edge);}
.hermes-reader .reader-right .reader-analysis-tools {padding:4px 14px 8px;}
.hermes-reader .reader-right .reader-chat-modes {padding:7px 14px 0;gap:14px;}
.hermes-reader .reader-chat-modes button {
  flex:none;min-height:27px;border:0;padding:3px 1px;color:var(--b3-theme-on-surface);background:transparent;
}
.hermes-reader .reader-right .reader-chat-modes button[aria-pressed=true],
.hermes-reader [data-reader-panel=guide] .reader-guide-modes button[aria-pressed=true] {
  color:var(--reading-tint);font-weight:600;background:none;box-shadow:inset 0 -2px var(--reading-tint);border-radius:0;
}
.hermes-reader .reader-right .reader-chat-modes button:hover:not(:disabled),
.hermes-reader .reader-guide-switch button[data-reader-guide-move]:hover {background:var(--reading-wash);color:var(--reading-tint);}
.hermes-reader .reader-right .reader-ai-header {padding-top:5px;}
.hermes-reader .reader-right .reader-ai-message {background:none;}
.hermes-reader .reader-right .reader-ai-message-user {background:var(--reading-soft);border-end-end-radius:5px;}
.hermes-reader[data-reader-view=three-column] .reader-right .reader-map-modes {background:var(--reading-wash);}
.hermes-reader .reader-guide-switch {flex-wrap:wrap;}
.hermes-reader .reader-guide-switch [data-reader-guide-move] {
  font-size:12px;padding:3px 5px;color:var(--b3-theme-on-surface);white-space:nowrap;
}
.hermes-reader .reader-guide-switch [data-notes-guide-progress]:empty {padding:0;}
.hermes-reader .reader-right [data-reader-panel=guide] {
  display:flex;flex-direction:column;padding:0;overflow:hidden;
}
.hermes-reader [data-reader-panel=guide] [data-reader-notes-guide] {
  flex:1 1 0;max-height:none;border:none;--read-pad:16px;
}
.hermes-reader [data-reader-panel=guide] .reader-guide-switch {
  padding:2px var(--read-pad) 9px;gap:5px;min-height:48px;
  border-bottom:1px solid var(--reading-edge);
}
.hermes-reader [data-reader-panel=guide] .reader-guide-modes {gap:14px;background:none;padding:0;}
.hermes-reader [data-reader-panel=guide] .reader-guide-modes button {font-size:13px;min-height:30px;padding:4px 0;}
.hermes-reader [data-reader-panel=guide] .reader-notes-guide-body {padding-block:14px 20px;font-size:14px;line-height:1.75;}
.hermes-reader [data-reader-panel=guide] .reader-knowledge-root {margin-bottom:9px;flex-wrap:wrap;}
.hermes-reader [data-reader-panel=guide] .reader-knowledge-root strong {font-size:16px;}
.hermes-reader [data-reader-panel=guide] .reader-knowledge-root strong span {-webkit-line-clamp:unset;}
.hermes-reader [data-reader-panel=guide] .reader-knowledge-preview {
  font-size:12px;line-height:1.6;margin-top:3px;white-space:normal;
  display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;
}
.hermes-reader [data-reader-panel=guide] [data-knowledge-outline] li {padding-block:6px;line-height:1.65;}
.hermes-reader [data-reader-panel=guide] [data-knowledge-outline] li small {margin-top:1px;}
.hermes-reader [data-reader-panel=guide] .reader-guide-reflect,
.hermes-reader [data-reader-panel=guide] .reader-reading-cue {display:grid;gap:3px;margin-block:9px 15px;}
.hermes-reader [data-reader-panel=guide] .reader-guide-reflect {border-radius:0;border-top:1px solid var(--reading-edge);padding-top:14px;}
.hermes-reader [data-reader-panel=guide] [data-knowledge-next] {margin:0;justify-self:start;padding:0;}
.hermes-reader [data-reader-panel=guide] .reader-reading-prompt dl,
.hermes-reader [data-reader-panel=guide] .reader-explanation {gap:12px 9px;font-size:14px;line-height:1.75;}
.hermes-reader [data-reader-panel=guide] [data-notes-guide-question] {font-size:15px;line-height:1.6;padding-block:13px;}
.hermes-reader [data-reader-panel=guide] [data-notes-guide-answer] blockquote {line-height:1.75;margin-block:12px;}
.hermes-reader [data-reader-panel=guide] .reader-guide-footer {padding:12px var(--read-pad);}
.hermes-reader [data-reader-panel=guide] .reader-guide-footer .reader-button {min-height:30px;font-size:13px;}
.hermes-reader [data-reader-panel=guide] .reader-guide-footer [data-notes-guide-review],
.hermes-reader [data-reader-panel=guide] .reader-guide-footer [data-notes-guide-review][hidden] ~ [data-notes-guide-open] {
  background:var(--reading-tint);color:var(--b3-theme-on-primary);
}
@container reader-column (max-width:350px) {
  .hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs {margin-inline:6px;}
  .hermes-reader [data-reader-panel=guide] [data-reader-notes-guide] {--read-pad:10px;}
  .hermes-reader [data-reader-panel=guide] .reader-guide-modes {gap:10px;}
  .hermes-reader .reader-tabs [data-reader-tab] {font-size:12px;}
}
@container reader-column (max-width:269px) {
  .hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs {flex-wrap:wrap;margin-inline:5px;}
  .hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs [data-reader-tab] {flex:1 1 31px;padding-inline:1px;}
  .hermes-reader .reader-tabs [data-reader-tab=ai] span {display:none;}
  .hermes-reader [data-reader-panel=guide] .reader-guide-switch {min-height:auto;}
  .hermes-reader [data-reader-panel=guide] .reader-guide-modes {flex-wrap:wrap;}
  .hermes-reader .reader-guide-switch [data-notes-guide-progress] {margin-left:0;}
  .hermes-reader .reader-guide-switch [data-reader-guide-move] {margin-left:auto;}
  .hermes-reader [data-reader-panel=guide] .reader-explanation {display:block;}
  .hermes-reader [data-reader-panel=guide] .reader-explanation dt {display:inline-block;margin-top:6px;}
}
@container reader-column (max-width:180px) {
  .hermes-reader .reader-right[data-reader-tool-state=open] .reader-tabs {display:grid;grid-template-columns:repeat(2,minmax(0,1fr)) 22px;}
  .hermes-reader .reader-tabs [data-reader-collapse] {grid-column:3;grid-row:1/3;width:22px;}
  .hermes-reader .reader-ai-panel .reader-ai-header .reader-button {padding-inline:4px;font-size:12px;}
  .hermes-reader .reader-ai-panel :is(.reader-ai-core,.reader-ai-home) {gap:5px;}
  .hermes-reader .reader-ai-composer textarea {height:52px;min-height:48px;}
  .hermes-reader .reader-ai-send-row .reader-button {padding-inline:8px;}
}
`;

export const JOURNEY_CSS=String.raw`
.hermes-reader .reader-route {
  min-width:0;flex:1;display:flex;align-items:center;gap:1px;position:relative;
  background:var(--reading-wash);border-radius:9px;container:reading-route / inline-size;
}
.hermes-reader .reader-column .reader-route .reader-source-outline {
  padding-inline:4px;background:transparent;border-radius:4px;min-width:32px;
}
.hermes-reader .reader-route button.reader-button,.hermes-reader button[data-reading-pin] {
  display:inline-flex;justify-content:center;align-items:center;
  flex:none;background:transparent;color:var(--b3-theme-on-surface);
  border:0;border-radius:7px;padding:0;min-height:27px;width:24px;line-height:1;
}
.hermes-reader .reader-route button.reader-button {font:21px/1 system-ui;color:var(--b3-theme-on-background);}
.hermes-reader .reader-route button[data-reading-step$=chapter] {font-size:17px;}
.hermes-reader .reader-route button:disabled {opacity:.25;}
.hermes-reader .reader-route button.reader-button:hover:not(:disabled),.hermes-reader button[data-reading-pin]:hover {
  background:var(--reading-wash);color:var(--reading-tint);
}
.hermes-reader button[data-reading-pin][aria-pressed=true] {color:var(--reading-tint);background:var(--reading-soft);}
.hermes-reader .reader-notes-tools button[data-reading-pin=notes] {
  width:auto;min-width:5em;white-space:nowrap;padding:4px 6px;font-size:12px;
}
.hermes-reader .reader-guide-switch button[data-reading-pin=guide] {width:auto;gap:4px;padding:4px 7px;font-size:12px;white-space:nowrap;}
.hermes-reader .reader-guide-switch button[data-reading-pin=guide]::before {
  content:'';width:14px;height:14px;background:currentColor;
  mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7L12 19'/%3E%3C/svg%3E") center/contain;
}
.hermes-reader .reader-guide-switch button[data-reading-pin=guide][aria-pressed=true]::before {content:none;}
.hermes-reader .reader-notes-guide-choice {gap:4px;}
.hermes-reader .reader-notes-guide-choice :is([data-reading-range],[data-notes-guide-locate]) {
  background:none;border:0;min-height:27px;padding:0 6px;color:var(--reading-tint);font-size:12px;
}
.hermes-reader .reader-notes-guide-choice [data-reading-range] {font:21px/1 system-ui;}
.hermes-reader .reader-notes-guide-choice [data-reading-range]:disabled {opacity:.25;}
@container (max-width:440px){
  .hermes-reader .reader-notes-guide-choice>span{display:none;}
  .hermes-reader .reader-guide-switch [data-reader-guide-move]{font-size:0;width:24px;display:grid;place-items:center;}
  .hermes-reader .reader-guide-switch [data-reader-guide-move]::before{
    content:'';width:15px;height:13px;border:1.5px solid currentColor;border-radius:3px;
    background:linear-gradient(to right,transparent 58%,currentColor 58%);box-sizing:border-box;
  }
  .hermes-reader [data-reader-panel=guide] .reader-guide-switch [data-reader-guide-move]::before{
    background:linear-gradient(to bottom,currentColor 40%,transparent 40%);
  }
  .hermes-reader .reader-guide-switch {padding-inline:10px;gap:3px;}
  .hermes-reader .reader-guide-switch button[data-reading-pin=guide] {padding-inline:5px;}
}
@container (max-width:360px){
  .hermes-reader [data-reader-panel=guide] .reader-guide-switch {padding-inline:9px;gap:3px;}
  .hermes-reader .reader-guide-switch button[data-reading-pin=guide]::before {content:none;}
}
.hermes-reader .reader-route [data-reading-position] {font-size:11px;font-variant-numeric:tabular-nums;color:var(--b3-theme-on-surface);padding-inline:4px 7px;}
.hermes-reader .reader-route [hidden],.hermes-reader [data-reading-pin][hidden] {display:none!important;}
@container reading-route (max-width:290px){
  .hermes-reader .reader-route [data-reading-position] {display:none;}
  .hermes-reader .reader-route button.reader-button {width:20px;}
}
@container reading-route (max-width:145px){
  .hermes-reader .reader-route button.reader-button {width:17px;}
}
`;

export const RECALL_CSS=String.raw`
.hermes-reader [data-recalling] .reader-study-card {
  margin:8px 2px 14px;padding:clamp(13px,4cqw,22px);line-height:1.6;border-radius:16px;
  border:1px solid var(--reading-edge);background:var(--b3-theme-background);
  box-shadow:0 2px 6px color-mix(in srgb,var(--b3-theme-on-background) 2%,transparent),0 6px 0 -2px var(--reading-wash),0 7px 0 -2px var(--reading-edge);
}
.hermes-reader [data-recalling] .reader-study-card h4 {font-size:clamp(15px,4.3cqw,19px);line-height:1.5;margin:9px 0 14px;overflow-wrap:anywhere;}
.hermes-reader [data-recalling] .reader-study-card small,.hermes-reader .reader-recall-progress {font-size:12px;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-recall-progress {display:flex;gap:8px;align-items:center;margin-bottom:8px;font-variant-numeric:tabular-nums;}
.hermes-reader .reader-recall-progress span:first-child {flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.hermes-reader .reader-recall-progress i {display:inline-block;width:15px;height:4px;border-radius:3px;margin-left:3px;background:var(--reading-edge);}
.hermes-reader .reader-recall-progress [data-state=done] {background:var(--reader-map-claim);}
.hermes-reader .reader-recall-progress [data-state=current] {background:var(--reading-tint);}
.hermes-reader [data-recalling] .reader-recall-actions {display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;}
.hermes-reader [data-recalling] .reader-recall-actions button.reader-button {
  flex:auto;margin:0;min-height:34px;border-radius:10px;background:var(--reading-wash);border:0;font-size:13px;
}
.hermes-reader [data-recalling] .reader-recall-actions button:is([data-study-reveal],[data-study-known],[data-study-retry],:only-child) {
  background:var(--reading-tint);color:var(--b3-theme-on-primary);font-weight:600;
}
.hermes-reader [data-recalling] [data-study-related] {margin-top:14px;text-align:start;white-space:normal;overflow-wrap:anywhere;}
.hermes-reader [data-recalling] [data-study-compare]+p:empty {display:none;}
.hermes-reader [data-recalling] [data-study-answer] blockquote {margin:10px 0;padding-inline-start:10px;border-left:2px solid var(--reading-tint);color:var(--b3-theme-on-surface);}

`;

export const GUIDE_GRAPH_CSS=String.raw`
.hermes-reader .reader-columns {position:relative;}
.hermes-reader .reader-guide-graph {
  position:absolute;z-index:15;inset:0 0 0 var(--guide-left,38%);min-height:0;
  background:var(--b3-theme-background);box-shadow:-1px 0 var(--reading-edge);
  container:guide-graph / inline-size;
}
.hermes-reader .reader-guide-graph[data-full] {inset:0;}
.hermes-reader .reader-guide-graph [data-map-note-status][data-canvas-hint] {display:none;}
.hermes-reader .reader-guide-graph [hidden] {display:none!important;}
.hermes-reader .reader-guide-graph > .reader-map-bar:first-child {flex-wrap:wrap;padding:9px 14px 4px;gap:8px;}
.hermes-reader .reader-guide-graph :is(.reader-map-modes,.reader-annotation-modes) {
  background:var(--reading-wash);padding:3px;border:0;border-radius:9px;gap:1px;
}
.hermes-reader .reader-guide-graph :is(.reader-map-modes,.reader-annotation-modes) button[aria-pressed=true] {
  color:var(--reading-tint);background:var(--b3-theme-background);box-shadow:var(--reading-raised);
}
.hermes-reader .reader-guide-graph > .reader-map-bar button {border:0;min-height:27px;font-size:12px;padding:4px 8px;background:transparent;}
.hermes-reader .reader-guide-graph [data-graph-close],.hermes-reader .reader-guide-footer button[data-notes-guide-map] {
  color:var(--reading-tint);font-weight:600;background:var(--reading-soft);
}
.hermes-reader .reader-graph-heading {display:flex;gap:8px;align-items:baseline;justify-content:space-between;padding:6px 16px 12px;border-bottom:1px solid var(--reading-edge);}
.hermes-reader .reader-graph-heading strong {overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:15px;}
.hermes-reader .reader-graph-heading span {font-size:11px;color:var(--b3-theme-on-surface);flex:none;max-width:55%;}
@container guide-graph (max-width:535px){
  .hermes-reader .reader-guide-graph > .reader-map-bar:first-child {gap:4px;padding:6px;}
  .hermes-reader .reader-guide-graph > .reader-map-bar button {padding-inline:5px;}
  .hermes-reader .reader-graph-heading {padding:5px 10px;}
}
`;
