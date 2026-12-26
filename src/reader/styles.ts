import {DESK_CSS} from './reading-desk-styles.ts';
import {NOTEBOOK_CSS} from './notebook-styles.ts';
import {READING_SURFACE_CSS,JOURNEY_CSS,RECALL_CSS,GUIDE_GRAPH_CSS} from './reading-surface.ts';
import {MAP_ANNOTATIONS_CSS} from './map-annotations-panel.ts';
import {MAP_CANVAS_CSS} from './map-canvas-styles.ts';
import {READER_AI_CSS} from './ai-styles.ts';
import {READER_WORK_MAP_CSS} from './work-maps-styles.ts';
import {REVIEW_CSS} from './review-styles.ts';
import {READER_NOTE_PICKER_CSS} from './note-picker-styles.ts';
import {READER_TEMPLATE_CSS} from './template-styles.ts';
import {READER_MAP_APPEARANCE_CSS} from './map-appearance.ts';
import {READER_NOTES_GUIDE_CSS} from './notes-guide.ts';
const READER_BASE_CSS = String.raw`
.hermes-reader {
  height: 100%;
  width: 100%;
  min-width: 0;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
  font-size: 13px;
}
/* Native Protyle owns box metrics for editable content, widgets and popovers. */
.hermes-reader :where(*:not(.reader-editor *)) { box-sizing: border-box; }
.hermes-reader .reader-button,
.hermes-reader .reader-source-outline,
.hermes-reader .reader-map-choice,
.hermes-reader .reader-create-form input,
.hermes-reader .reader-dialog input,
.hermes-reader .reader-dialog select {
  min-width: 0;
  font: inherit;
  color: inherit;
}
.hermes-reader .reader-button {
  min-height: 28px;
  padding: 4px 10px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-background);
  line-height: 1.4;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.hermes-reader .reader-button:hover:not(:disabled) {
  background: var(--b3-list-hover);
}
.hermes-reader .reader-button:disabled,
.hermes-reader .reader-dialog input:disabled,
.hermes-reader .reader-dialog select:disabled {
  cursor: not-allowed;
  opacity: .55;
}
.hermes-reader .reader-button:focus-visible,
.hermes-reader .reader-source-outline:focus-visible,
.hermes-reader .reader-map-choice:focus-visible,
.hermes-reader .reader-create-form input:focus-visible,
.hermes-reader .reader-dialog input:focus-visible,
.hermes-reader .reader-dialog select:focus-visible,
.hermes-reader .reader-dialog[tabindex]:focus-visible {
  outline: 2px solid var(--b3-theme-primary);
  outline-offset: 2px;
}
.hermes-reader .reader-toolbar-more > summary:focus-visible,
.hermes-reader .reader-divider:focus-visible {
  outline: 2px solid var(--b3-theme-primary);
  outline-offset: -2px;
}
.hermes-reader .reader-toolbar {
  display: flex;
  position: relative;
  gap: 6px 10px;
  align-items: center;
  min-height: 52px;
  padding: 8px 16px;
  background: color-mix(in srgb,var(--reading-wash) 44%,var(--b3-theme-background));
  border-bottom: 1px solid var(--reading-edge);
  flex-shrink: 0;
}
.hermes-reader .reader-toolbar > .reader-button { flex-shrink: 0; }
.hermes-reader .reader-view-modes { display:flex; gap:2px; padding:3px; border-radius:9px; background:var(--b3-theme-surface); flex:none; }
.hermes-reader .reader-view-modes button {
  display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;
  border:0;border-radius:6px;padding:5px 9px;color:var(--reading-secondary);
  background:transparent;font:inherit;font-size:12px;line-height:1.5;cursor:pointer;white-space:nowrap;
}
.hermes-reader .reader-view-modes button:hover:not([aria-pressed=true]) {color:inherit;background:var(--reading-wash);}
.hermes-reader .reader-view-modes button[aria-pressed=true] { background:var(--b3-theme-background); color:var(--b3-theme-on-background); box-shadow:var(--reading-raised); }
.hermes-reader .reader-view-modes button:focus-visible { outline:2px solid var(--b3-theme-primary); outline-offset:1px; }
.hermes-reader[data-reader-view=source-notes] :is(.reader-right,[data-reader-divider=right]),
.hermes-reader .reader-guide-switch [hidden] {display:none;}
.hermes-reader .reader-divider {touch-action:none;}
.hermes-reader .reader-divider[data-reader-sizing] {z-index:12;overflow:visible;cursor:col-resize;}
.hermes-reader .reader-divider[data-reader-sizing]::before {content:attr(data-reader-sizing);position:absolute;top:12px;left:50%;transform:translateX(-50%);font:600 12px/1.5 system-ui;padding:4px 10px;border-radius:7px;color:var(--b3-theme-on-primary);background:var(--b3-theme-primary);z-index:1;}
.hermes-reader .reader-divider[data-reader-sizing]::after {width:2px;background:var(--b3-theme-primary);}
.hermes-reader[data-reader-view=source-map] .reader-right { min-width:0; }
.hermes-reader[data-reader-view=source-map] .reader-tabs { display:none; }
.hermes-reader[data-reader-view=source-map] .reader-notes,
.hermes-reader[data-reader-view=source-map] [data-reader-divider=reading] { display:none; }
.hermes-reader .reader-toolbar:has(.reader-view-modes) { flex-wrap:wrap; }
.hermes-reader .reader-toolbar:has(> .reader-focus-timer) { flex-wrap: wrap; row-gap: 4px; }
.hermes-reader .reader-focus-timer { min-width: 0; max-width: 100%; }
.hermes-reader .reader-toolbar > .reader-back {
  flex: 0 1 auto; min-width: 0; max-width: 51%; overflow: hidden; text-overflow: ellipsis;
  white-space: nowrap; border: 0; padding-inline: 5px 8px; background: transparent; text-align: start; color:var(--reading-tint);
}
.hermes-reader .reader-back::before {
  content:'';display:inline-block;width:7px;height:7px;vertical-align:1px;
  border:solid currentColor;border-width:0 0 1.8px 1.8px;transform:rotate(45deg);margin-inline:4px 7px;
}
.hermes-reader .reader-home-link { border-color: transparent; font-size: 15px; font-weight: 650; }
.hermes-reader .reader-home-link span { margin-left: 8px; font-size: 12px; font-weight: 400; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-toolbar > .reader-workspace-switch { display: flex; align-items: center; gap: 8px; max-width: 50%; min-width: 0; flex-shrink: 1; padding: 4px 6px; border: 0; background: transparent; }
.hermes-reader .reader-toolbar > .reader-button:hover { background: var(--b3-list-hover); }
.hermes-reader .reader-workspace-switch .reader-eyebrow { flex-shrink: 0; }
.hermes-reader .reader-toolbar-more { flex-shrink: 0; }
.hermes-reader .reader-toolbar-more > summary {
  cursor:pointer;list-style:none;padding:6px 8px;border-radius:8px;display:flex;align-items:center;gap:5px;
  min-height:30px;color:var(--reading-secondary);font-size:12px;white-space:nowrap;
}
.hermes-reader .reader-toolbar-more > summary::-webkit-details-marker {display:none;}
.hermes-reader .reader-toolbar-more[open] > summary,.hermes-reader .reader-toolbar-more > summary:hover {background:var(--reading-wash);color:inherit;}
.hermes-reader .reader-toolbar-menu { position: absolute; right: 12px; top: calc(100% - 4px); z-index: 20; width: min(236px,100% - 24px); max-height: 65vh; overflow: auto; padding: 6px; border: 1px solid var(--b3-border-color); border-radius: 12px; background: var(--b3-theme-background); box-shadow: var(--reading-shadow); }
.hermes-reader .reader-toolbar-menu .reader-button { display: block; width: 100%; border: 0; text-align: start; padding:6px 10px; }
.hermes-reader [data-reader-arrange] { padding: 2px 6px 10px; margin-bottom: 5px; border-bottom: 1px solid var(--reading-edge); }
.hermes-reader [data-reader-arrange] header,.hermes-reader .reader-pane-order {display:flex;align-items:center;justify-content:space-between;gap:3px;}
.hermes-reader [data-reader-arrange] strong {font-weight:600;}
.hermes-reader [data-reader-arrange] small {font-size:12px;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-pane-order {margin:5px 0 7px;font-size:12px;text-align:center;}
.hermes-reader .reader-pane-order span {flex:1;line-height:32px;background:var(--reading-wash);border-radius:7px;}
.hermes-reader [data-reader-arrange] .reader-button {width:auto;text-align:center;padding:3px;color:var(--reading-tint);font-size:12px;}
.hermes-reader .reader-pane-order .reader-button {min-width:28px;font:18px/1 system-ui;}
.hermes-reader .reader-columns > :is(.reader-column,.reader-divider) {grid-row:1;}
.hermes-reader .reader-columns .reader-guide-graph:not([data-full]) {right:var(--guide-right,0px);}
.hermes-reader .reader-workspace-title {
  min-width: 0;
  font-size: 15px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hermes-reader .reader-heading-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.hermes-reader .reader-eyebrow {
  color: var(--b3-theme-on-surface);
  font-size: 11px;
  font-weight: 500;
  line-height: 1.4;
}
.hermes-reader .reader-section-title {
  min-width: 0;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.5;
}
.hermes-reader .reader-status {
  padding: 4px 12px;
  min-height: 25px;
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  flex-shrink: 0;
}
.hermes-reader .reader-status[data-error=true] {
  color: var(--b3-card-error-color);
  background: var(--b3-card-error-background);
}
.hermes-reader .reader-status[data-quiet=true] {
  position: absolute; width: 1px; height: 1px; min-height: 0; margin: -1px; padding: 0;
  border: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.hermes-reader .reader-body-scroll {
  flex: 1;
  min-height: 0;
  overflow-x: auto;
  overflow-y: hidden;
}
.hermes-reader .reader-columns {
  display: grid;
  reading-flow: grid-rows;
  height: 100%;
  min-height: 0;
  width: 100%;
  min-width: 0;
}
.hermes-reader .reader-column {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  container: reader-column / inline-size;
}
.hermes-reader .reader-column-header {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 62px;
  padding: 9px 18px;
  flex-shrink: 0;
}
.hermes-reader .reader-source-title {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.hermes-reader .reader-source-select {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  max-width: 100%;
  min-height: 32px;
  text-align: left;
  flex-shrink: 0;
}
.hermes-reader .reader-column-header .reader-source-title,
.hermes-reader .reader-column-header .reader-section-title { font-size: 17px; font-weight: 600; line-height: 1.4; }
.hermes-reader .reader-column-header .reader-info-pill { padding: 0; border: 0; background: transparent; }
.hermes-reader .reader-column-header .reader-button { min-height: 32px; padding: 4px 7px; border: 0; border-radius: 6px; background: transparent; color: var(--b3-theme-primary); white-space: nowrap; }
.hermes-reader .reader-column-header .reader-button:hover { background: var(--b3-list-hover); }
.hermes-reader .reader-source-outline {
  margin: 4px 8px;
  max-width: calc(100% - 16px);
  min-height: 28px;
  flex-shrink: 0;
  border: 1px solid var(--b3-border-color);
  background: var(--b3-theme-background);
  border-radius: 8px;
  padding: 4px 8px;
}
.hermes-reader .reader-chapter-field {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  padding: 2px 16px 8px;
  border-block-end: 1px solid var(--b3-border-color);
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  flex-shrink: 0;
}
.hermes-reader .reader-chapter-field .reader-source-outline {
  flex: 1;
  width: 0;
  max-width: none;
  margin: 0;
  color: var(--b3-theme-on-background);
  border: 0;
  background: var(--b3-theme-surface);
}
/* Protyle owns editing and vertical scrolling; retain its existing bounds. */
.hermes-reader .reader-editor {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  position: relative;
}
.hermes-reader .reader-editor > .protyle { height: 100%; min-height: 0; }
.hermes-reader .reader-resource-switch {
  display: flex; flex-wrap: wrap; align-items: center; gap: 5px;
  flex-shrink: 0; padding: 3px 12px 6px;
}
.hermes-reader .reader-resource-switch .reader-button {
  min-height: 24px; padding: 2px 8px; font-size: 12px;
}
.hermes-reader .reader-resource-switch [aria-pressed=true] {
  color: var(--b3-theme-primary); border-color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
}
.hermes-reader [data-reader-document-navigation] { flex-shrink: 0; }
.hermes-reader .reader-pdf-view {
  display: flex; flex-direction: column; flex: 1; min-height: 0; min-width: 0;
}
.hermes-reader .reader-pdf-actions,
.hermes-reader [data-reader-pdf-jump],
.hermes-reader [data-reader-pdf-jump] label {
  display: flex; align-items: center; flex-wrap: wrap; gap: 5px;
}
.hermes-reader .reader-pdf-actions {
  flex-shrink: 0; padding: 3px 12px 7px; font-size: 12px;
  border-bottom: 1px solid var(--b3-border-color);
}
.hermes-reader [data-reader-pdf-page] {
  width: 5.5em; max-width: 100%; min-height: 26px; border: 1px solid var(--b3-border-color);
  padding: 2px 5px; border-radius: 5px; font: inherit; color: inherit; background: var(--b3-theme-background);
}
.hermes-reader .reader-pdf-actions .reader-button { min-height: 26px; padding: 2px 7px; }
.hermes-reader [data-reader-pdf-notice] { margin: 10px 12px; }
.hermes-reader .reader-pdf-pages { flex: 1; min-height: 0; min-width: 0; }
.hermes-reader [data-reader-pdf-frame] { display: block; width: 100%; height: 100%; border: 0; }
.hermes-reader [data-reader-pdf-card] { margin-top: 6px; }
.hermes-reader .reader-source-actions {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 5px 10px;
  flex-shrink: 0;
  padding: 6px 12px;
  border-bottom: 1px solid var(--b3-border-color);
}
.hermes-reader .reader-source-actions details { font-size:12px; max-width:100%; }
.hermes-reader .reader-source-actions details[open] { flex-basis:100%; }
.hermes-reader .reader-source-actions small { display:block; overflow-wrap:anywhere; }
.hermes-reader.reader-guide-open .reader-analysis-tools { flex:1 1 0; max-height:none; }
.hermes-reader.reader-guide-open .reader-right-panel,.hermes-reader.reader-guide-open .reader-pdf-ai-range { display:none !important; }
.hermes-reader .reader-study-guide { line-height:1.65; font-size:14px; overflow-wrap:anywhere; }
.hermes-reader .reader-study-guide header,.hermes-reader .reader-study-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.hermes-reader .reader-study-guide header { justify-content:space-between; }
.hermes-reader .reader-study-guide h3 { font-size:16px; margin:14px 0 8px; }
.hermes-reader .reader-study-choice { display:grid; gap:6px; margin-block:16px; }
.hermes-reader .reader-study-card { margin-block:14px; padding:18px; border:1px solid var(--b3-border-color); border-radius:14px; background:var(--b3-theme-background); }
.hermes-reader .reader-study-card h4 { font-size:17px; line-height:1.6; margin:12px 0 20px; }
.hermes-reader .reader-study-card button { margin:8px 8px 0 0; }
.hermes-reader .reader-study-card blockquote { margin:12px 0; padding-left:12px; border-left:3px solid var(--b3-theme-primary-light); color:var(--b3-theme-on-surface); }
.hermes-reader .reader-study-guide [aria-pressed=true] { color:var(--b3-theme-primary); background:var(--b3-theme-primary-lightest); }
.hermes-reader .reader-study-guide [hidden] { display:none; }
.hermes-reader .reader-analysis-tools { flex:0 1 auto; min-height:0; max-height:48%; overflow:auto; padding:8px 12px; border-bottom:1px solid var(--b3-border-color); }
.hermes-reader .reader-analysis-tools[hidden] { display:none; }
.hermes-reader .reader-analysis-bar { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.hermes-reader .reader-book-panel { font-size:12px; line-height:1.65; overflow-wrap:anywhere; }
.hermes-reader .reader-book-panel header { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.hermes-reader .reader-book-panel h3 { font-size:14px; margin:12px 0 4px; }
.hermes-reader .reader-book-panel p { margin:8px 0; }
.hermes-reader [data-reader-managed-notes="true"] .protyle-wysiwyg > [data-type="NodeHeading"][custom-hermes-reader-source-heading-id][data-subtype="h2"] { font-size:1.25em; line-height:1.5; margin-block:1em .5em; }
.hermes-reader [data-reader-managed-notes="true"] .protyle-wysiwyg > [data-type="NodeHeading"][custom-hermes-reader-source-heading-id] > [contenteditable] { padding-inline-start:0!important; }
.hermes-reader [data-reader-managed-notes="true"] .protyle-wysiwyg > [data-type="NodeHeading"][custom-hermes-reader-source-heading-id] > [contenteditable]::before { content:none!important; display:none!important; }
.hermes-reader [data-reader-managed-notes="true"] .protyle-wysiwyg > [custom-hermes-reader-source-heading-id] .protyle-heading-number { display:none!important; }
.hermes-reader .reader-book-dialog { max-height:85%; overflow:auto; }
.hermes-reader .reader-book-dialog header,.hermes-reader .reader-book-actions { display:flex; gap:8px; align-items:center; flex-wrap:wrap; }
.hermes-reader .reader-book-dialog header h2 { flex:1; }
.hermes-reader .reader-book-dialog p { overflow-wrap:anywhere; }
.hermes-reader .reader-source-actions label {
  display: flex; gap: 6px; align-items: center; color: var(--b3-theme-on-surface); font-size: 12px;
}
.hermes-reader .reader-source-actions label { flex-wrap: wrap; max-width: 100%; }
.hermes-reader .reader-source-actions select { min-width: 0; max-width: 100%; }
.hermes-reader [data-reader-finish-review] {
  background: var(--b3-theme-primary);
  color: var(--b3-theme-on-primary);
  border-color: var(--b3-theme-primary);
}
.hermes-reader [data-reader-finish-review]:hover:not(:disabled) { background: var(--b3-theme-primary); filter: brightness(.96); }
.hermes-reader .reader-navigation-status {
  margin: 0;
  padding: 6px 12px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--b3-theme-error);
  overflow-wrap: anywhere;
  flex-shrink: 0;
}
.hermes-reader [data-reader-source-navigation-refresh] { flex-shrink: 0; border: 0; background: transparent; }
.hermes-reader .reader-editor .protyle-content { overscroll-behavior: contain; }
.hermes-reader .reader-editor .protyle-wysiwyg { padding-left: 22px !important; padding-right: 22px !important; }
.hermes-reader .reader-editor .protyle-title { margin-left: 22px !important; margin-right: 22px !important; }
.hermes-reader .reader-shared {
  color: var(--b3-theme-on-surface);
  font-size: 11px;
  white-space: nowrap;
}
.hermes-reader .reader-info-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 6px;
  border: 1px solid var(--b3-border-color);
  border-radius: 6px;
  background: var(--b3-theme-surface);
  color: var(--b3-theme-on-surface);
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-spacer { flex: 1; min-width: 0; }
.hermes-reader .reader-divider {
  position: relative;
  cursor: col-resize;
  touch-action: none;
}
.hermes-reader .reader-divider::after { content: ''; position: absolute; inset: 0 auto 0 50%; width: 1px; background: var(--b3-border-color); }
.hermes-reader .reader-divider:hover:not([aria-disabled=true])::after { width: 2px; background: var(--b3-theme-primary); }
.hermes-reader .reader-notes-toc {
  position: relative;
  flex-shrink: 0;
  min-height: 40px;
  padding: 2px 16px 8px;
  border-bottom: 1px solid var(--b3-border-color);
}
.hermes-reader .reader-note-header { justify-content: space-between; }
.hermes-reader .reader-note-header .reader-note-title { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hermes-reader .reader-note-header [data-reader-note-picker] { flex: none; }
.hermes-reader .reader-notes-tools { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.hermes-reader .reader-notes-tools [data-reader-template] { flex: none; color: var(--b3-theme-on-background); }
.hermes-reader .reader-missing-note { margin: 16px; line-height: 1.6; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-notes-tools [data-reader-notes-outline-toggle] {
  display: block;
  width: 100%;
  min-height: 29px;
  padding: 3px 1px;
  text-align: left;
  border: 0;
  border-radius: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--b3-theme-on-surface);
}
.hermes-reader .reader-notes-tools [data-reader-notes-outline-toggle]::after,
.hermes-reader :is(.reader-workspace-switch,.reader-source-select,[data-reader-note-picker]) > [aria-hidden=true] {
  content:'';display:inline-block;flex:none;vertical-align:3px;margin-inline:5px 3px;
  width:6px;height:6px;box-sizing:border-box;font-size:0;transform:rotate(45deg);border:solid currentColor;border-width:0 1.5px 1.5px 0;
}
.hermes-reader :is(.reader-workspace-switch,.reader-source-select) > [aria-hidden=true] {margin-block-end:3px;}
.hermes-reader .reader-notes-tools [data-reader-notes-outline-toggle][aria-expanded=true]::after {transform:rotate(225deg);vertical-align:0;}
.hermes-reader .reader-toc-list {
  position: absolute;
  top: 100%;
  left: 6px;
  right: 6px;
  max-height: 260px;
  overflow: auto;
  z-index: 8;
  padding: 4px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-background);
  box-shadow: var(--b3-dialog-shadow);
}
.hermes-reader .reader-toc-list .reader-button {
  display: block;
  width: 100%;
  text-align: left;
  border: 0;
  background: transparent;
}
.hermes-reader .reader-toc-list .reader-button[aria-current=true] {
  color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
}
.hermes-reader .reader-tabs {
  display: flex;
  gap: 2px;
  align-items: center;
  padding: 3px 4px;
  margin: 13px 8px 6px;
  border-radius: 8px;
  background: var(--b3-theme-surface);
  flex-shrink: 0;
  min-height: 34px;
}
.hermes-reader .reader-right { background: color-mix(in srgb,var(--b3-theme-surface) 45%,var(--b3-theme-background)); }
.hermes-reader .reader-tabs [data-reader-tab] {
  flex: 1;
  min-width: 0;
  border: 0;
  padding-inline: 3px;
  border-radius: 5px;
  background: transparent;
}
.hermes-reader .reader-tabs [aria-selected=true] {
  color: var(--b3-theme-on-background);
  background: var(--b3-theme-background);
  box-shadow: 0 0 0 1px var(--b3-border-color);
  font-weight: 600;
}
.hermes-reader .reader-tabs [data-reader-collapse] { border: 0; background: transparent; }
.hermes-reader .reader-right-panel {
  flex: 1;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px;
}
.hermes-reader .reader-right-panel[hidden],
.hermes-reader [hidden] { display: none !important; }
.hermes-reader .reader-question-panel { display:flex; flex-direction:column; gap:8px; padding:0; overflow:hidden; }
.hermes-reader .reader-chat-modes { display:flex; align-items:stretch; flex-wrap:wrap; gap:4px; padding:8px 8px 0; }
.hermes-reader .reader-chat-modes button { flex:1 1 auto; min-width:0; }
.hermes-reader .reader-chat-modes button[aria-pressed=true] { color:var(--b3-theme-primary); background:var(--b3-theme-primary-lightest); }
.hermes-reader .reader-chat-modes span { font-size:11px; }
.hermes-reader .reader-chat-content { flex:1; min-width:0; min-height:0; overflow:auto; overscroll-behavior:contain; }
.hermes-reader .reader-material-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
  padding: 12px;
  text-align: left;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-material-card > span {
  color: var(--b3-theme-on-surface);
  font-size: 12px;
}
.hermes-reader .reader-material-card[aria-pressed=true],
.hermes-reader .reader-source-select[aria-pressed=true] {
  border-color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
}
.hermes-reader .reader-unavailable {
  color: var(--b3-theme-on-surface);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-unavailable h3 {
  margin: 8px 0;
  color: var(--b3-theme-on-background);
  font-size: 14px;
  font-weight: 600;
}
.hermes-reader .reader-empty {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--b3-border-color);
  border-radius: 10px;
  background: var(--b3-theme-surface);
  color: var(--b3-theme-on-surface);
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-empty h3 {
  margin: 0 0 8px;
  color: var(--b3-theme-on-background);
  font-size: 14px;
  font-weight: 600;
}
.hermes-reader .reader-empty p { margin: 8px 0 0; }
.hermes-reader .reader-map-panel {
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.hermes-reader .reader-map-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  font-size: 12px;
  flex-shrink: 0;
}
.hermes-reader .reader-map-modes {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  padding: 4px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-surface);
  flex-shrink: 0;
}
.hermes-reader .reader-map-modes [role=tab] {
  flex: 1;
  min-width: 0;
  min-height: 32px;
  white-space: nowrap;
  border-color: transparent;
  background: transparent;
}
.hermes-reader .reader-map-modes [aria-selected=true] {
  border-color: var(--b3-border-color);
  background: var(--b3-theme-background);
  color: var(--b3-theme-primary);
  font-weight: 600;
}
.hermes-reader .reader-map-choice {
  display: block;
  width: 100%;
  min-height: 32px;
  margin: 0;
  padding: 4px 8px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-background);
  flex-shrink: 0;
}
.hermes-reader .reader-map-caption {
  font-size: 12px;
  line-height: 1.6;
  padding: 0 12px 8px;
  color: var(--b3-theme-on-surface);
  overflow-wrap: anywhere;
  flex-shrink: 0;
}
.hermes-reader .reader-map-canvas {
  flex: 1;
  min-height: 140px;
  position: relative;
  overflow: hidden;
}
.hermes-reader .reader-map-canvas svg { max-width: none; }
.hermes-reader .reader-map-canvas .smm-node { cursor: pointer; }
.hermes-reader .reader-right[data-reader-tool-state=folded] .reader-tabs { justify-content: center; margin-inline: 0; padding: 4px 0; background: transparent; }
.hermes-reader .reader-right[data-reader-tool-state=rail] .reader-tabs { flex-direction: column; align-items: stretch; gap: 2px; margin: 4px 0; padding: 5px 2px; background: transparent; }
.hermes-reader .reader-right[data-reader-tool-state=rail] [data-reader-tab] { flex: none; min-height: 40px; padding: 3px 1px; font-size: 12px; }
.hermes-reader[data-reader-layout=compact] .reader-column-header { gap: 4px; padding-inline: 10px; }
.hermes-reader[data-reader-layout=compact] .reader-chapter-field { gap: 4px; padding-inline: 8px; }
.hermes-reader[data-reader-layout=compact] .reader-chapter-field > span { white-space: nowrap; }
.hermes-reader[data-reader-layout=compact] .reader-notes-toc { padding-inline: 10px; }
.hermes-reader[data-reader-layout=compact] .reader-source-actions { padding-inline: 8px; }
.hermes-reader[data-reader-layout=compact] .reader-editor .protyle-wysiwyg { padding-inline: 13px !important; }
.hermes-reader[data-reader-layout=compact] .reader-editor .protyle-title { margin-inline: 13px !important; }
@container reader-column (max-width: 230px) {
  .hermes-reader .reader-notes-tools { flex-wrap: wrap; gap: 0; }
  .hermes-reader .reader-notes-tools [data-reader-template] { margin-bottom: 2px; }
  .hermes-reader .reader-chapter-field { display: grid; grid-template-columns: minmax(0,1fr) auto; }
  .hermes-reader .reader-chapter-field > span,
  .hermes-reader .reader-chapter-field [data-reader-use-selection] { grid-column: 1 / -1; }
  .hermes-reader .reader-chapter-field .reader-source-outline { width: 100%; }
  .hermes-reader .reader-chapter-field [data-reader-use-selection] { justify-self: start; max-width: 100%; padding-inline: 5px; }
  .hermes-reader .reader-map-bar { flex-wrap: wrap; padding-inline: 6px; gap: 4px; }
  .hermes-reader .reader-map-bar .reader-map-modes { min-width: 0; max-width: 100%; flex-wrap: wrap; }
  .hermes-reader .reader-map-modes [role=tab] { flex: 1 1 auto; padding-inline: 4px; }
  .hermes-reader .reader-right-panel.reader-ai-panel,.hermes-reader .reader-chat-content.reader-ai-panel { overflow-y: auto; }
  .hermes-reader .reader-ai-panel .reader-ai-header,
  .hermes-reader .reader-ai-panel .reader-ai-connect,
  .hermes-reader .reader-ai-panel .reader-ai-session { flex-wrap: wrap; padding-inline: 8px; }
  .hermes-reader .reader-ai-panel .reader-ai-connect label,
  .hermes-reader .reader-ai-panel .reader-ai-session > select { flex-basis: 96px; }
  .hermes-reader .reader-ai-panel .reader-ai-session details > div { max-width: calc(100cqi - 12px); }
  .hermes-reader .reader-ai-panel .reader-ai-composer { margin-inline: 6px; padding: 6px; }
  .hermes-reader .reader-ai-panel .reader-ai-composer > label,
  .hermes-reader .reader-ai-panel .reader-ai-send-row { flex-wrap: wrap; gap: 4px; }
  .hermes-reader .reader-ai-panel .reader-ai-composer select { flex-basis: 84px; }
}
@container reader-column (max-width: 185px) {
  .hermes-reader[data-reader-layout=compact] .reader-column-header { flex-wrap: wrap; align-content: center; padding-inline: 6px; }
  .hermes-reader .reader-column-header .reader-heading-group { flex-basis: 100%; }
  .hermes-reader .reader-column-header .reader-spacer { display: none; }
  .hermes-reader .reader-column-header .reader-source-select { gap: 2px; padding-inline: 2px; }
}
.hermes-reader .reader-picker {
  padding: 20px;
  overflow: auto;
  max-width: 840px;
  align-self: center;
  width: 100%;
  line-height: 1.6;
}
.hermes-reader .reader-picker h2 {
  margin: 0 0 12px;
  font-size: 20px;
  font-weight: 600;
}
.hermes-reader .reader-picker h3 {
  margin: 18px 0 8px;
  font-size: 14px;
  font-weight: 600;
}
.hermes-reader .reader-picker-list {
  display: flex;
  gap: 8px;
  flex-direction: column;
  margin-top: 8px;
}
.hermes-reader .reader-picker-list .reader-button {
  padding: 10px 12px;
  text-align: left;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-home { max-width: 1060px; padding: 38px 36px 28px; container:reader-shelf/inline-size; }
.hermes-reader .reader-home-hero { margin-bottom: 28px; }
.hermes-reader .reader-home-hero > .reader-eyebrow { letter-spacing: .12em; }
.hermes-reader .reader-home h1 { margin: 8px 0; font-size: clamp(24px,3.5cqw,32px); font-weight: 700; letter-spacing:-.02em; line-height: 1.35; }
.hermes-reader .reader-home p { margin: 6px 0; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-home h2 { margin: 0; font-size: 17px; }
.hermes-reader .reader-home-start { border-radius: 16px; padding: 20px; background: var(--reading-wash); }
.hermes-reader .reader-home-section-head { display:flex;align-items:center;flex-wrap:wrap;gap:8px 10px; }
.hermes-reader .reader-home-section-head > :first-child {margin-inline-end:auto;}
.hermes-reader .reader-home-section-head .reader-button { flex-shrink: 0; min-height: 36px; }
.hermes-reader .reader-current-card { display: flex; gap: 16px; justify-content: space-between; align-items: center; padding-top: 16px; margin-top: 14px; border-top: 1px solid var(--b3-border-color); }
.hermes-reader .reader-current-card strong { overflow-wrap: anywhere; }
.hermes-reader .reader-current-card > .reader-button { flex-shrink: 0; }
.hermes-reader .reader-home-resume { margin-top: 30px; }
.hermes-reader .reader-workspace-grid { display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,320px),1fr));margin-top:12px;gap:6px 24px; }
.hermes-reader .reader-workspace-card { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; width: 100%; flex-shrink: 0; text-align: left; overflow-wrap: anywhere; }
.hermes-reader .reader-workspace-grid .reader-workspace-card {
  position:relative;min-height:118px;padding:14px 12px 14px 86px;gap:4px;border:none;background:transparent;border-radius:12px;
}
.hermes-reader .reader-workspace-grid .reader-workspace-card strong {font-size:15px;line-height:1.45;font-weight:600;}
.hermes-reader .reader-workspace-grid .reader-workspace-card::before {
  content:'';position:absolute;inset-block-start:16px;inset-inline-start:12px;inline-size:58px;block-size:80px;
  border-radius:3px 7px 7px 3px;
  --book-highlight:color-mix(in srgb,var(--b3-theme-on-primary) 22%,transparent);
  --book-shade:color-mix(in srgb,var(--b3-theme-on-background) 14%,transparent);
  background:
    linear-gradient(to right,var(--book-shade),transparent 4%,var(--book-highlight) 7%,var(--book-shade) 10%,transparent 14%),
    linear-gradient(145deg,var(--book-highlight),transparent 55%,var(--reading-edge)),var(--reading-tint);
  box-shadow:inset 0 -3px 0 var(--book-shade),inset 0 -4px 0 var(--book-highlight),0 3px 6px var(--reading-edge);
}
.hermes-reader .reader-workspace-grid .reader-workspace-card::after {
  content:'';position:absolute;inset-inline-start:50px;inset-block-start:16px;width:10px;height:24px;
  background:var(--b3-theme-on-primary);clip-path:polygon(0 0,100% 0,100% 100%,50% 78%,0 100%);opacity:.92;
}
.hermes-reader .reader-workspace-grid .reader-workspace-card[aria-current=true] {background:var(--reading-soft);}
@container reader-shelf (max-width: 310px) {
  .hermes-reader .reader-workspace-grid .reader-workspace-card {padding-inline:9px;min-height:0;}
  .hermes-reader .reader-workspace-grid .reader-workspace-card::before,.hermes-reader .reader-workspace-grid .reader-workspace-card::after {content:none;}
}
.hermes-reader .reader-workspace-card[aria-current=true] { border-color: var(--b3-theme-primary); background: var(--b3-theme-primary-lightest); }
.hermes-reader .reader-card-caption { color: var(--b3-theme-on-surface); font-size: 12px; font-weight: 400; }
.hermes-reader .reader-card-action { margin-top: auto; padding-top: 5px; color: var(--b3-theme-primary); font-size: 12px; }
.hermes-reader .reader-home-guide { margin-top: 26px; padding-left: 12px; border-left: 2px solid var(--b3-border-color); font-size: 12px; }
.hermes-reader .reader-home-guide strong { color: var(--b3-theme-on-background); font-weight: 500; }
.hermes-reader .reader-home-capabilities { font-size: 12px; line-height: 1.7; }
.hermes-reader .reader-quiet { border-color: transparent; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-workspace-dialog h2 { margin: 2px 0 8px; font-size: 21px; }
.hermes-reader .reader-workspace-dialog h3 { margin: 22px 0 6px; font-size: 13px; }
.hermes-reader .reader-workspace-dialog .reader-picker-list { max-height: 230px; overflow: auto; padding: 2px; }
.hermes-reader [data-reader-new-workspace-form] { display: flex; gap: 10px; align-items: flex-end; margin-top: 12px; }
.hermes-reader [data-reader-new-workspace-form] label { flex: 1; }
.hermes-reader [data-reader-new-workspace-form] .reader-button { min-height: 34px; flex-shrink: 0; }
@media (max-width: 650px) {
  .hermes-reader .reader-home { padding: 24px 16px; }
  .hermes-reader .reader-home-start { padding: 16px; }
  .hermes-reader .reader-current-card, .hermes-reader .reader-home-section-head { flex-wrap: wrap; }
  .hermes-reader .reader-home-link span { display: none; }
  .hermes-reader .reader-toolbar > .reader-workspace-switch { max-width: 70%; }
}
.hermes-reader .reader-advanced {
  margin-top: 18px;
  padding: 10px 12px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
}
.hermes-reader .reader-advanced > summary { cursor: pointer; }
.hermes-reader .reader-advanced > summary:focus-visible {
  outline: 2px solid var(--b3-theme-primary);
  outline-offset: 2px;
}
.hermes-reader .reader-create-form {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 8px;
  align-items: end;
  margin-top: 12px;
}
.hermes-reader .reader-create-form label {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  color: var(--b3-theme-on-surface);
  font-size: 12px;
}
.hermes-reader .reader-create-form input,
.hermes-reader .reader-dialog input {
  width: 100%;
  min-height: 34px;
  padding: 7px 10px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
}
.hermes-reader .reader-create-form label:first-child { grid-column: 1 / -1; }
.hermes-reader .reader-error {
  padding: 12px;
  line-height: 1.7;
  color: var(--b3-card-error-color);
  overflow-wrap: anywhere;
}
.hermes-reader .reader-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  z-index: 20;
  background: var(--b3-mask-background, var(--b3-theme-surface));
}
.hermes-reader .reader-dialog {
  width: 390px;
  max-width: 100%;
  max-height: 100%;
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--b3-border-color);
  border-radius: 12px;
  background: var(--b3-theme-background);
  box-shadow: var(--b3-dialog-shadow);
  line-height: 1.6;
}
.hermes-reader .reader-dialog h3 {
  margin: 0 0 12px;
  font-size: 16px;
  font-weight: 600;
}
.hermes-reader .reader-dialog p {
  margin: 8px 0;
  color: var(--b3-theme-on-surface);
  overflow-wrap: anywhere;
}
.hermes-reader .reader-dialog label {
  display: block;
  min-width: 0;
  color: var(--b3-theme-on-surface);
  font-size: 12px;
}
.hermes-reader .reader-dialog select {
  display: block;
  width: 100%;
  min-height: 32px;
  margin: 8px 0 16px;
  padding: 4px 8px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-background);
}
.hermes-reader .reader-workspace-dialog { width: 560px; padding: 24px; }
.hermes-reader .reader-source-dialog {
  display: flex;
  flex-direction: column;
  width: 560px;
  min-height: 0;
  gap: 12px;
  overflow: hidden;
}
.hermes-reader .reader-source-dialog h2,
.hermes-reader .reader-source-dialog h3,
.hermes-reader .reader-source-dialog p { margin: 0; }
.hermes-reader .reader-source-dialog > :not(.reader-source-results) { flex-shrink: 0; }
.hermes-reader .reader-source-results {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
  max-height: 320px;
  padding: 3px;
  margin: -3px;
  overflow: auto;
  overscroll-behavior: contain;
}
.hermes-reader .reader-source-result {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  min-width: 0;
  padding: 10px 12px;
  text-align: left;
  white-space: normal;
  flex-shrink: 0;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-source-result[aria-pressed=true] {
  border-color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
  box-shadow: inset 3px 0 0 var(--b3-theme-primary);
}
.hermes-reader .reader-source-detail {
  display: block;
  min-width: 0;
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-source-current {
  padding: 10px 12px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-surface);
  color: var(--b3-theme-on-surface);
  font-size: 12px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-dialog-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
  flex-wrap: wrap;
}
.hermes-reader .reader-dialog-actions .reader-button { min-height: 32px; }
.hermes-reader.reader-notice {
  position: fixed;
  bottom: 14px;
  right: 18px;
  display: block;
  width: auto;
  height: auto;
  max-width: min(460px, calc(100vw - 36px));
  padding: 12px;
  z-index: 99999;
  background: var(--b3-card-error-background);
  color: var(--b3-card-error-color);
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
@media (max-width: 420px) {
  .hermes-reader .reader-dialog { padding: 12px; }
  .hermes-reader .reader-create-form { grid-template-columns: minmax(0, 1fr); }
  .hermes-reader .reader-create-form .reader-button { width: 100%; }
}
@media (max-height: 480px) {
  .hermes-reader .reader-source-dialog { overflow-y: auto; }
  .hermes-reader .reader-source-results { flex-shrink: 0; max-height: 40vh; }
}
@media (prefers-reduced-motion: reduce) {
  .hermes-reader .reader-button { transition: none; }
}

.hermes-reader .reader-primary { background: var(--b3-theme-primary); color: var(--b3-theme-on-primary); border-color: var(--b3-theme-primary); }
.hermes-reader .reader-primary:hover:not(:disabled) { background: var(--b3-theme-primary); filter: brightness(.96); }
.hermes-reader .reader-search-row { display: flex; align-items: center; gap: 8px; }
.hermes-reader .reader-search-row input { flex: 1; width: 0; }
.hermes-reader .reader-map-footer { flex-shrink: 0; padding: 10px 12px; border-top: 1px solid var(--b3-border-color); }

.hermes-reader .reader-map-bar[data-reader-ai-map-picker] { display: grid; grid-template-columns: max-content minmax(0, 1fr); }
.hermes-reader .reader-map-bar > .reader-button { flex-shrink: 0; }
.hermes-reader [data-reader-map-status] { min-width: 0; overflow-wrap: anywhere; }
.hermes-reader .reader-scoped-materials { overflow-y: auto; min-height: 100px; max-height: 40vh; padding: 2px 5px 6px 0; }
.hermes-reader .reader-scoped-materials h3 { font-size: 13px; color: var(--b3-theme-on-surface); margin: 14px 0 8px; }
.hermes-reader .reader-scoped-materials [data-reader-internal-list], .hermes-reader .reader-scoped-materials [data-reader-referenced-list] { display: grid; gap: 6px; }
.hermes-reader .reader-reference-entry { align-self: flex-start; margin-top: 8px; }
.hermes-reader [data-reader-reference-area] { border-top: 1px solid var(--b3-border-color); padding-top: 10px; overflow: auto; min-height: 180px; }
.hermes-reader [data-reader-reference-results] { max-height: 22vh; min-height: 0; }
.hermes-reader .reader-task-filter { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hermes-reader .reader-work-material-overview { display: grid; gap: 6px; margin: 12px 0; }
.hermes-reader .reader-work-material-overview h4 { font-size: 12px; color: var(--b3-theme-on-surface); margin: 10px 0 0; }

.hermes-reader .reader-pdf-ai-range { flex: 0 1 auto; min-height: 0; max-height: 45%; overflow-y: auto; margin: 0 12px 6px; padding: 12px 0 10px; border-bottom: 1px solid var(--b3-border-color); }
.hermes-reader .reader-pdf-ai-heading { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; font-size: 13px; }
.hermes-reader .reader-pdf-ai-heading span { font-size: 12px; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-pdf-ai-fields { display: flex; align-items: flex-end; gap: 7px; margin-top: 8px; }
.hermes-reader .reader-pdf-ai-fields label { display: grid; gap: 3px; min-width: 0; flex: 1; font-size: 12px; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-pdf-ai-fields input { width: 100%; min-width: 0; min-height: 30px; padding: 4px 7px; border: 1px solid var(--b3-border-color); border-radius: 8px; background: var(--b3-theme-background); color: var(--b3-theme-on-background); font: inherit; box-sizing: border-box; }
.hermes-reader .reader-pdf-ai-fields input:focus-visible { outline: 2px solid var(--b3-theme-primary); outline-offset: 2px; }
.hermes-reader .reader-pdf-ai-fields button { white-space: nowrap; flex-shrink: 0; min-height: 30px; }
.hermes-reader .reader-pdf-ai-range p { margin: 6px 0 0; font-size: 12px; line-height: 1.45; overflow-wrap: anywhere; }
.hermes-reader .reader-pdf-ocr-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.hermes-reader .reader-pdf-ocr-actions [hidden] { display: none; }
.hermes-reader .reader-pdf-ai-preview { margin-top: 8px; font-size: 12px; }
.hermes-reader .reader-pdf-ai-preview summary { cursor: pointer; color: var(--b3-theme-primary); }
.hermes-reader .reader-pdf-ai-preview pre { max-height: 144px; overflow: auto; margin: 6px 0 0; padding: 8px; border: 1px solid var(--b3-border-color); border-radius: 6px; white-space: pre-wrap; overflow-wrap: anywhere; font: inherit; line-height: 1.5; background: var(--b3-theme-background); }

.hermes-reader .reader-pdf-whole {min-width:0;padding-block:8px;}
.hermes-reader .reader-pdf-whole-actions,.hermes-reader .reader-pdf-whole-modes {display:flex;flex-wrap:wrap;gap:6px;}
.hermes-reader .reader-pdf-whole [data-whole-status] {max-height:6em;overflow:auto;overflow-wrap:anywhere;}
.hermes-reader .reader-pdf-whole [data-whole-budget],.hermes-reader .reader-pdf-whole [data-whole-coverage] {overflow-wrap:anywhere;}
.hermes-reader .reader-pdf-whole-modes [aria-pressed=true] {background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary);}
.hermes-reader .reader-pdf-whole [hidden] {display:none;}
`+READER_AI_CSS+READER_WORK_MAP_CSS+REVIEW_CSS+READER_NOTE_PICKER_CSS+READER_TEMPLATE_CSS+READER_MAP_APPEARANCE_CSS+READER_NOTES_GUIDE_CSS+MAP_ANNOTATIONS_CSS;

export const READER_COMPACT_MAP_CSS=`
.hermes-reader .reader-map-panel > .reader-map-bar:first-child {gap:5px;padding:5px 10px;flex-wrap:wrap;}
.hermes-reader .reader-map-modes {padding:2px;border:0;}
.hermes-reader .reader-map-modes [role=tab] {min-height:28px;}
.hermes-reader .reader-map-panel > [data-reader-ai-map-picker] {padding-block:3px;}
.hermes-reader .reader-map-view-menu {position:absolute;z-index:4;bottom:10px;right:10px;border:1px solid var(--b3-border-color);border-radius:9px;background:var(--b3-theme-background);box-shadow:0 2px 12px color-mix(in srgb,var(--b3-theme-on-background) 7%,transparent);max-width:calc(100% - 20px);}
.hermes-reader .reader-map-view-menu summary {cursor:pointer;font-size:12px;padding:7px 10px;}
.hermes-reader .reader-map-view-menu[open] {width:320px;}
.hermes-reader .reader-map-view-menu .reader-map-reading-controls {padding:6px 10px;}
.hermes-reader .reader-analysis-entry > summary {cursor:pointer;font-size:12px;color:var(--b3-theme-on-surface);padding:3px 0;}
.hermes-reader .reader-analysis-entry > .reader-analysis-bar {padding-top:5px;}
.hermes-reader [data-reader-map-zoom-controls] [data-reader-map-status] {display:none;}
.hermes-reader .reader-map-hint {display:none;}
`;

export const READER_CSS=DESK_CSS+READER_BASE_CSS+READER_COMPACT_MAP_CSS+MAP_CANVAS_CSS+READING_SURFACE_CSS+JOURNEY_CSS+RECALL_CSS+GUIDE_GRAPH_CSS+NOTEBOOK_CSS;
