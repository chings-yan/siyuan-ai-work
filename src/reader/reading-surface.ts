/** Reader chrome only. Keep the host's body font, document layout and selection. */
export const READING_SURFACE_CSS=String.raw`
.hermes-reader {
  --reading-tint:#0866cc;
  --reading-wash:color-mix(in srgb,var(--b3-theme-on-background) 5%,var(--b3-theme-background));
  --reading-edge:color-mix(in srgb,var(--b3-theme-on-background) 11%,transparent);
  --reading-soft:color-mix(in srgb,var(--reading-tint) 9%,var(--b3-theme-background));
  --reading-raised:0 1px 3px #14192816,0 0 0 1px #1419280a;
  --reading-shadow:0 8px 32px #1118271a,0 2px 8px #1118270d;
}
.hermes-reader:is([data-theme-mode="dark"] *,[data-theme-mode="1"] *) {--reading-tint:#75baff;}
.hermes-reader :is(.reader-column-header,.reader-source-tools,.reader-notes-toc,.reader-study-guide,.reader-structure-dialog) [hidden],
.hermes-reader .reader-source-tools:has(> [hidden]):not(:has(> :not([hidden]))),
.hermes-reader.reader-guide-open [data-reader-notes-guide] {display:none!important;}
.hermes-reader .reader-toolbar {background:var(--b3-theme-background);border-color:var(--reading-edge);}
.hermes-reader :is(.reader-view-modes,.reader-guide-modes,.reader-resource-switch[data-paired=true]) {
  display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:10px;
  background:var(--reading-wash);max-width:100%;flex:none;
}
.hermes-reader .reader-column {--read-pad:18px;}
.hermes-reader .reader-column .reader-column-header {
  padding:10px var(--read-pad) 6px;gap:6px;min-height:58px;flex-wrap:nowrap;
}
.hermes-reader .reader-column-header .reader-heading-group {flex:1 1 0;}
.hermes-reader .reader-column-header .reader-spacer {display:none;}
.hermes-reader .reader-column-header .reader-eyebrow {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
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
.hermes-reader .reader-notes-tools {width:100%;min-width:0;flex-wrap:nowrap;}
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
.hermes-reader .reader-chapter-field [data-reader-use-selection] {max-width:100%;white-space:normal;}
.hermes-reader .reader-column .reader-source-actions {padding:0;gap:3px;flex-wrap:nowrap;border:0;margin-left:auto;}
.hermes-reader .reader-source-actions [data-reader-finish-review],
.hermes-reader [data-inline-study] :is([data-study-next],[data-study-reveal],[data-study-done]),
.hermes-reader .reader-structure-dialog [data-reader-structure-apply] {
  background:var(--reading-tint);color:var(--b3-theme-background);padding-inline:12px;font-weight:600;border:0;
}
.hermes-reader .reader-source-actions [data-reader-finish-review]:hover:not(:disabled) {background:var(--reading-tint);filter:brightness(.93);}
.hermes-reader .reader-source-actions details[open] {flex-basis:auto;}
.hermes-reader .reader-source-actions details:not([open]) > .reader-review-options {display:none;}
.hermes-reader.reader-guide-open .reader-analysis-entry {display:none;}
.hermes-reader .reader-toolbar [data-reader-toolbar-model] {border:0;color:var(--reading-tint);background:var(--reading-wash);font-size:12px;}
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
.hermes-reader .reader-toc-list [data-depth="1"] {font-weight:650;}
.hermes-reader .reader-toc-list [data-depth="2"] {padding-inline-start:24px;}
.hermes-reader .reader-toc-list [data-depth="3"] {padding-inline-start:40px;}
.hermes-reader :is(.reader-source-actions,.reader-guide-switch,.reader-notes-tools,.reader-notes-guide-body,.reader-guide-footer) :is(summary,button,select):focus-visible {
  outline:2px solid var(--reading-tint);outline-offset:1px;
}

/* One preparation indicator. The guide is scrollable independently of the note. */
.hermes-reader [data-reader-notes-guide] {
  --reader-map-topic:var(--reading-tint);
  background:color-mix(in srgb,var(--reading-tint) 2.3%,var(--b3-theme-background));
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
  .hermes-reader .reader-notes-tools {flex-wrap:wrap;}
  .hermes-reader .reader-guide-switch {flex-wrap:wrap;}
}
`;
