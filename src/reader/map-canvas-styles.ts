export const MAP_CANVAS_CSS=`
.hermes-reader .reader-canvas-controls {position:absolute;top:10px;left:10px;right:10px;z-index:5;display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;pointer-events:none;}
.hermes-reader .reader-canvas-layout,.hermes-reader .reader-canvas-tools {pointer-events:auto;display:flex;align-items:center;gap:2px;padding:3px;font:12px/1.4 var(--b3-font-family,sans-serif);color:var(--b3-theme-on-surface);background:var(--b3-theme-background);border:1px solid var(--b3-border-color);border-radius:10px;box-shadow:0 3px 12px #0000000b;cursor:default;}
.hermes-reader .reader-canvas-layout {gap:4px;padding:3px 7px;}
.hermes-reader .reader-canvas-layout select {max-width:120px;min-height:28px;color:var(--b3-theme-on-background);background:transparent;border:0;font:inherit;}
.hermes-reader .reader-canvas-tools button {display:grid;place-items:center;box-sizing:border-box;width:29px;height:29px;padding:5px;border:0;border-radius:7px;background:transparent;color:var(--b3-theme-on-surface);cursor:pointer;}
.hermes-reader .reader-canvas-tools svg {width:18px;height:18px;fill:none;stroke:currentColor;}
.hermes-reader .reader-canvas-tools svg path,.hermes-reader .reader-canvas-tools svg rect {fill:none;stroke:currentColor;}
.hermes-reader .reader-canvas-tools button[aria-pressed=true] {color:var(--b3-theme-on-background);background:var(--b3-theme-surface);box-shadow:inset 0 0 0 1px var(--b3-border-color);}
.hermes-reader .reader-canvas-tools button:hover:not(:disabled) {background:var(--b3-theme-surface);}
.hermes-reader .reader-canvas-tools button:disabled {opacity:.3;cursor:default;}
.hermes-reader .reader-canvas-find {
  position:absolute;top:calc(100% + 7px);left:0;display:flex;align-items:center;gap:2px;pointer-events:auto;
  width:min(320px,100%);padding:4px 5px;box-sizing:border-box;border:1px solid var(--b3-border-color);border-radius:12px;
  background:var(--b3-theme-background);box-shadow:var(--elevation,0 4px 16px #0002);color:var(--b3-theme-on-background);
}
.hermes-reader .reader-canvas-find input {min-width:0;flex:1;padding:5px 6px;color:inherit;background:transparent;border:0;font-size:13px;}
.hermes-reader .reader-canvas-find output {white-space:nowrap;font-size:11px;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-canvas-find button {width:25px;height:26px;min-width:0;padding:0;border:0;border-radius:7px;background:transparent;font-size:16px;color:inherit;}
.hermes-reader .reader-canvas-find button:hover:not(:disabled) {background:var(--b3-theme-surface);}
.hermes-reader .reader-canvas-find button:disabled {opacity:.35;}
.hermes-reader .reader-canvas-world .reader-canvas-card[data-find-hit] {outline:3px solid var(--reader-map-topic,var(--b3-theme-primary));outline-offset:4px;}
.hermes-reader .reader-canvas-controls :focus-visible {outline:2px solid var(--b3-theme-primary);outline-offset:2px;}
.hermes-reader .reader-free-canvas[data-reader-canvas-tool=select] {cursor:crosshair;}
.hermes-reader .reader-canvas-marquee {position:absolute;pointer-events:none;border:1px solid var(--b3-theme-primary);background:color-mix(in srgb,var(--b3-theme-primary) 9%,transparent);box-sizing:border-box;}
.hermes-reader .reader-canvas-selection-status {position:absolute;left:10px;bottom:48px;z-index:4;pointer-events:none;font:11px/1.4 var(--b3-font-family,sans-serif);max-width:calc(100% - 30px);padding:5px 8px;border:1px solid var(--b3-border-color);border-radius:7px;background:var(--b3-theme-background);color:var(--b3-theme-on-surface);}
.hermes-reader .reader-canvas-selection-status[hidden] {display:none;}
.hermes-reader .reader-canvas-navigator {position:absolute;bottom:48px;right:10px;z-index:5;width:180px;height:auto;aspect-ratio:180/112;max-width:45%;border:1px solid var(--b3-border-color);border-radius:10px;background:var(--b3-theme-background);box-shadow:0 3px 12px #0001;cursor:crosshair;touch-action:none;}
.hermes-reader .reader-canvas-navigator:focus-visible {outline:2px solid var(--b3-theme-primary);outline-offset:2px;}
.hermes-reader .reader-canvas-nav-card {color:var(--b3-theme-on-surface);fill:currentColor;stroke:currentColor;stroke-width:.8;opacity:.5;}
.hermes-reader .reader-canvas-nav-note {color:var(--reader-map-note);opacity:.8;}
.hermes-reader .reader-canvas-nav-selected {color:var(--b3-theme-primary);opacity:1;}
.hermes-reader .reader-canvas-nav-view {fill:color-mix(in srgb,var(--b3-theme-primary) 7%,transparent);stroke:var(--b3-theme-primary);stroke-width:1;}
.hermes-reader .reader-free-canvas {isolation:isolate;touch-action:none;background-color:color-mix(in srgb,var(--b3-theme-background) 98%,var(--b3-theme-on-background));cursor:grab;outline:none;}
.hermes-reader .reader-free-canvas[data-dragging=true] {cursor:grabbing;user-select:none;}
.hermes-reader .reader-canvas-world {position:absolute;left:0;top:0;width:0;height:0;transform-origin:0 0;}
.hermes-reader .reader-canvas-connections {position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;}
.hermes-reader .reader-canvas-connections path {fill:none;stroke:color-mix(in srgb,var(--b3-theme-on-background) 26%,var(--b3-theme-background));stroke-width:1.5;}
.hermes-reader .reader-canvas-connections .reader-canvas-personal-line {stroke:var(--reader-map-note);stroke-width:1.8;}
.hermes-reader .reader-canvas-connections .reader-canvas-pending-line {stroke:var(--reader-map-note);stroke-width:2;stroke-dasharray:5 4;}
.hermes-reader .reader-canvas-card {position:absolute;width:296px;box-sizing:border-box;margin:0;padding:14px 18px 16px;border:1px solid color-mix(in srgb,var(--b3-theme-on-background) 15%,var(--b3-theme-background));border-radius:14px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);box-shadow:0 3px 10px #00000009;cursor:default;transition:box-shadow .12s,border-color .12s;}
.hermes-reader .reader-canvas-card:hover {border-color:color-mix(in srgb,var(--reader-node-accent) 45%,var(--b3-theme-background));box-shadow:0 5px 16px #00000012;}
.hermes-reader .reader-canvas-card[data-selected=true],.hermes-reader .reader-canvas-card:focus-visible {border-color:var(--reader-node-accent);outline:none;box-shadow:0 0 0 3px color-mix(in srgb,var(--reader-node-accent) 14%,transparent),0 5px 16px #0001;}
.hermes-reader .reader-canvas-card-handle {display:flex;align-items:center;justify-content:space-between;gap:8px;font:600 11px/1.4 var(--b3-font-family,sans-serif);color:var(--reader-node-accent);margin-bottom:9px;cursor:grab;user-select:none;}
.hermes-reader .reader-canvas-card-handle > span:first-child::before {content:'';display:inline-block;width:6px;height:6px;margin-right:6px;border-radius:50%;background:currentColor;vertical-align:1px;}
.hermes-reader .reader-canvas-grip {opacity:.35;color:var(--b3-theme-on-surface);font-size:15px;}
.hermes-reader .reader-canvas-card:hover .reader-canvas-grip,.hermes-reader .reader-canvas-card[data-selected=true] .reader-canvas-grip {opacity:.7;}
.hermes-reader .reader-canvas-card-text {font:400 14px/1.7 var(--b3-font-family,sans-serif);white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;max-height:300px;overflow:auto;overscroll-behavior:contain;}
.hermes-reader .reader-canvas-card[data-reader-map-depth="0"] {border-top:3px solid var(--reader-node-accent);}
.hermes-reader .reader-canvas-card[data-reader-map-depth="0"] .reader-canvas-card-text {font-size:17px;font-weight:600;line-height:1.55;}
.hermes-reader .reader-canvas-card[data-reader-map-personal=true] {background:color-mix(in srgb,var(--reader-map-note) 4%,var(--b3-theme-background));border-color:color-mix(in srgb,var(--reader-map-note) 35%,var(--b3-theme-background));}
.hermes-reader .reader-canvas-port {position:absolute;top:calc(50% - 13px);right:-13px;box-sizing:border-box;width:26px;height:26px;display:flex;align-items:center;justify-content:center;border:1px solid var(--b3-border-color);border-radius:50%;background:var(--b3-theme-background);color:var(--reader-map-note);font:400 20px/1 sans-serif;cursor:crosshair;opacity:0;transition:opacity .12s;box-shadow:0 2px 4px #0001;}
.hermes-reader .reader-canvas-card:hover .reader-canvas-port,.hermes-reader .reader-canvas-card[data-selected=true] .reader-canvas-port,.hermes-reader .reader-canvas-card:focus-within .reader-canvas-port {opacity:1;}
.hermes-reader .reader-canvas-evidence {display:block;font:400 11px/1.4 var(--b3-font-family,sans-serif);margin:10px 0 0;padding:0;border:0;background:transparent;color:var(--b3-theme-on-surface);cursor:pointer;}
.hermes-reader .reader-canvas-evidence:hover {color:var(--reader-node-accent);}
.hermes-reader .reader-canvas-draft {transform:none;}
.hermes-reader .reader-canvas-card button:focus-visible {outline:2px solid var(--reader-node-accent);outline-offset:3px;}
.hermes-reader .reader-map-panel > .reader-map-bar:first-child {padding:6px 10px;gap:6px;}
.hermes-reader .reader-has-canvas-notes [data-reader-map-mode=ai] {display:none;}
.hermes-reader .reader-map-panel [data-reader-ai-map-picker] {font-size:0;gap:0;flex:1;min-width:90px;max-width:240px;padding:0;margin:0;}
.hermes-reader .reader-map-panel [data-reader-ai-map-picker] select {font-size:12px;min-height:30px;background:transparent;border-color:transparent;text-overflow:ellipsis;padding-inline:5px;}
.hermes-reader .reader-map-panel [data-reader-ai-map-picker]:not([hidden]) + .reader-spacer {display:none;}
.hermes-reader .reader-map-actions {display:flex;gap:6px;flex:0 0 auto;max-width:100%;flex-wrap:wrap;justify-content:flex-end;margin-inline-start:auto;}
.hermes-reader .reader-map-actions:not(:has(button:not([hidden]))) {display:none;}
.hermes-reader [data-reader-map-zoom-controls] .reader-button {min-height:28px;border-color:transparent;background:transparent;}
.hermes-reader .reader-map-view-menu {bottom:10px;right:10px;}
.hermes-reader .reader-free-canvas ~ .reader-annotations [data-map-note-status] {max-width:calc(100% - 20px);}
.hermes-reader .reader-free-canvas ~ .reader-annotations {top:54px;}
@container reader-map-canvas (max-width:360px) {
  .hermes-reader .reader-canvas-controls {left:6px;right:6px;gap:4px;}
  .hermes-reader .reader-canvas-tools button {width:26px;height:28px;padding:4px;}
  .hermes-reader .reader-canvas-layout {font-size:0;gap:0;padding:3px 4px;}
  .hermes-reader .reader-canvas-layout select {font-size:12px;max-width:78px;}
}
/* Local surfaces keep the source Protyle and the surrounding theme unchanged. */
.hermes-reader [data-canvas-palette]:has(.reader-free-canvas:not([hidden])) {
  --reader-map-topic:#6154ca;--reader-map-claim:#137558;--reader-map-caveat:#926219;--reader-map-inference:#8f4fb4;--reader-map-branch:#22669d;--reader-map-detail:#566883;--reader-map-note:#a85419;
  --b3-theme-on-background:#22273a;--b3-theme-on-surface:#596175;--b3-border-color:#dadeeb;--b3-theme-background:#fff;--b3-theme-surface:#edf0f7;--b3-theme-primary:#604adc;
  --desk:#f4f5fb;--grid:#d7dbe5;--elevation:0 3px 12px #1824520d,0 1px 2px #1824520a;
  background:var(--desk);color:var(--b3-theme-on-background);color-scheme:light;isolation:isolate;
}
.hermes-reader [data-canvas-palette=ink]:has(.reader-free-canvas:not([hidden])) {
  --reader-map-topic:#c5b2ff;--reader-map-claim:#67d9b7;--reader-map-caveat:#eaca78;--reader-map-inference:#f2a6ef;--reader-map-branch:#86c3ff;--reader-map-detail:#aec1e6;--reader-map-note:#ffb577;
  --b3-theme-on-background:#f0f1f6;--b3-theme-on-surface:#b7bdce;--b3-border-color:#373946;--b3-theme-background:#20222c;--b3-theme-surface:#303342;--b3-theme-primary:#bba6ff;--b3-theme-error:#ffa698;
  --desk:#12131a;--grid:#323440;--elevation:0 4px 18px #03040b38,0 1px 2px #0002;
  color-scheme:dark;
}
.hermes-reader [data-canvas-palette] .reader-free-canvas {
  background-color:var(--desk);
}
.hermes-reader .reader-canvas-grid {
  position:absolute;inset:-48px;pointer-events:none;contain:strict;
  background-image:radial-gradient(circle,var(--grid,var(--b3-border-color)) .9px,transparent 1.1px);
  background-size:24px 24px;
}
.hermes-reader [data-canvas-palette] :is(.reader-canvas-layout,.reader-canvas-tools,.reader-annotation-actions,[data-reader-map-zoom-controls],.reader-map-view-menu) {
  border-radius:13px;box-shadow:var(--elevation);color:var(--b3-theme-on-surface);background:var(--b3-theme-background);
}
.hermes-reader [data-canvas-palette] .reader-canvas-tools button[aria-pressed=true],
.hermes-reader [data-canvas-palette] .reader-canvas-tools button:hover:not(:disabled) {
  color:var(--reader-map-topic);background:color-mix(in srgb,var(--reader-map-topic) 16%,transparent);box-shadow:none;border-radius:9px;
}
.hermes-reader [data-canvas-palette] .reader-canvas-tools button:is([data-reader-canvas-tool=undo],[data-reader-canvas-tool=navigator]) {margin-left:5px;}
.hermes-reader [data-canvas-palette] .reader-canvas-card {
  border-radius:16px;box-shadow:var(--elevation);border-color:color-mix(in srgb,var(--reader-node-accent) 16%,var(--b3-border-color));
  background:linear-gradient(125deg,color-mix(in srgb,var(--reader-node-accent) 6%,var(--b3-theme-background)),var(--b3-theme-background) 60%);
}
.hermes-reader [data-canvas-palette] .reader-canvas-card[data-reader-map-depth="0"] {
  border-width:1px;background:linear-gradient(125deg,color-mix(in srgb,var(--reader-node-accent) 19%,var(--b3-theme-background)),color-mix(in srgb,var(--reader-node-accent) 4%,var(--b3-theme-background)));
}
.hermes-reader [data-canvas-palette] .reader-canvas-card:is([data-selected=true],:focus-visible) {border-color:var(--reader-node-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--reader-node-accent) 16%,transparent),var(--elevation);}
.hermes-reader [data-canvas-palette] .reader-canvas-card:hover {border-color:var(--reader-node-accent);}
.hermes-reader [data-canvas-palette] .reader-canvas-card-handle > span:first-child {
  background:color-mix(in srgb,var(--reader-node-accent) 10%,transparent);border-radius:7px;padding:3px 8px;margin-left:-3px;letter-spacing:.03em;
}
.hermes-reader [data-canvas-palette] .reader-canvas-card[data-reader-map-personal] {background:color-mix(in srgb,var(--reader-map-note) 8%,var(--b3-theme-background));}
.hermes-reader [data-in-review] .reader-canvas-card-handle > span:first-child::after {content:'  ·  已入题卡';font-weight:500;}
.hermes-reader [data-canvas-palette] .reader-canvas-connections path:not(.reader-canvas-pending-line) {stroke:color-mix(in srgb,var(--reader-edge) 60%,var(--desk));stroke-width:1.8;}
.hermes-reader [data-canvas-palette] .reader-canvas-connections path.reader-canvas-personal-line {stroke:var(--reader-map-note);}
.hermes-reader [data-canvas-palette] .reader-canvas-port {border-color:var(--reader-node-accent);color:var(--reader-node-accent);}
.hermes-reader [data-canvas-palette] .reader-annotation-actions {max-width:100%;flex-wrap:wrap;justify-content:center;}
.hermes-reader [data-canvas-palette] .reader-annotation-actions .reader-button {font:500 12px/1.4 var(--b3-font-family,sans-serif);padding:5px 8px;border-color:transparent;background:transparent;color:var(--b3-theme-on-background);border-radius:8px;}
.hermes-reader [data-canvas-palette] .reader-annotation-actions .reader-button:hover {background:var(--b3-theme-surface);}
.hermes-reader [data-canvas-palette] .reader-annotation-actions [data-map-note-mark] {color:var(--reader-map-note);background:color-mix(in srgb,var(--reader-map-note) 10%,transparent);}
.hermes-reader [data-canvas-palette] .reader-annotation-actions:not([hidden]) + [data-map-note-status][data-canvas-hint] {display:none;}
.hermes-reader [data-canvas-palette] [data-map-note-status]:empty {display:none;}
.hermes-reader [data-canvas-palette] [data-map-note-status]:not(.reader-error) {background:none;opacity:.87;margin:auto;}
.hermes-reader [data-canvas-palette] .reader-annotation-editor [data-map-note-save] {background:var(--reader-map-note);color:var(--desk);}
.hermes-reader [data-map-note-deck] {border-radius:9px;color:var(--reader-map-note);background:color-mix(in srgb,var(--reader-map-note) 8%,transparent);border-color:transparent;}
.hermes-reader [data-map-review]:not([hidden]) {
  position:absolute;z-index:9;inset:0;display:flex;padding:clamp(9px,3%,28px);overflow:auto;overscroll-behavior:contain;
  background:color-mix(in srgb,var(--desk,var(--b3-theme-background)) 83%,transparent);backdrop-filter:blur(12px);
}
.hermes-reader [data-map-review] article {margin:auto;width:min(100%,460px);padding:clamp(14px,5%,30px);box-sizing:border-box;background:var(--b3-theme-background);color:var(--b3-theme-on-background);border:1px solid var(--b3-border-color);border-radius:19px;box-shadow:var(--elevation);overflow-wrap:anywhere;}
.hermes-reader [data-map-review] :is(header,footer) {display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;}
.hermes-reader [data-map-review] header {font-weight:600;font-size:13px;color:var(--reader-map-note);margin-bottom:14px;}
.hermes-reader [data-map-review] small {color:var(--b3-theme-on-surface);font-size:12px;}
.hermes-reader [data-map-review] h3 {font-size:18px;line-height:1.55;margin:8px 0 16px;}
.hermes-reader [data-map-review] :is(blockquote,p) {font-size:14px;line-height:1.8;margin:10px 0 20px;white-space:pre-wrap;}
.hermes-reader [data-map-review] blockquote {background:var(--b3-theme-surface);padding:13px 16px;border:0;border-radius:12px;}
.hermes-reader [data-map-review] strong {color:var(--reader-map-note);font-size:12px;}
.hermes-reader [data-map-review] footer {margin-top:22px;}
.hermes-reader [data-canvas-palette] [data-map-review] footer .reader-button:last-child {margin-left:auto;background:var(--reader-map-topic);color:var(--desk,var(--b3-theme-background));padding:8px 15px;border-radius:10px;border:0;font-weight:600;}
.hermes-reader [data-canvas-palette] [data-map-review] footer .reader-button:last-child:hover:not(:disabled) {background:color-mix(in srgb,var(--reader-map-topic) 89%,var(--b3-theme-on-background));}
.hermes-reader [data-canvas-palette] [data-map-review] footer .reader-button:last-child:focus-visible {outline:2px solid var(--reader-map-topic);outline-offset:3px;}
.hermes-reader .reader-map-reading-list {padding:16px 16px 60px;}
.hermes-reader [data-canvas-palette] .reader-map-reading-list :is([data-reader-map-depth],.reader-button) {border-radius:11px;}
.hermes-reader [data-canvas-palette] .reader-map-reading-list [data-branch-review] {border:0;padding:5px 10px;border-radius:8px;background:color-mix(in srgb,var(--reader-map-note) 10%,transparent);}
.hermes-reader [data-canvas-palette] .reader-map-reading-list [data-branch-review]:hover {background:color-mix(in srgb,var(--reader-map-note) 18%,transparent);}
.hermes-reader .reader-map-reading-list .reader-map-reading-title {margin-top:16px;}
.hermes-reader .reader-map-reading-list .reader-branch-label {display:block;padding:10px 13px;font-size:14px;white-space:pre-wrap;line-height:1.68;}
.hermes-reader .reader-map-reading-list summary {display:flex;align-items:baseline;gap:6px;list-style:none;}
.hermes-reader .reader-map-reading-list summary::before {content:'›';color:var(--b3-theme-on-surface);font-size:16px;}
.hermes-reader .reader-map-reading-list details[open] > summary::before {transform:rotate(90deg);}
.hermes-reader .reader-map-reading-list summary .reader-branch-label {flex:1;min-width:0;}
.hermes-reader .reader-map-reading-list .reader-map-reading-evidence {display:inline-block;margin-block:5px;padding:3px 7px;cursor:pointer;border-radius:6px;}
.hermes-reader .reader-map-reading-list [data-branch-review] {color:var(--reader-map-note);}
.hermes-reader .reader-map-reading-list .reader-map-reading-evidence:hover {background:var(--b3-list-hover);}
/* Float controls within the actual tool pane, independent of window width. */
.hermes-reader [data-canvas-palette] {container:reader-surface / inline-size;}
.hermes-reader [data-canvas-palette] [data-reader-map-zoom-controls] {flex-wrap:nowrap;}
.hermes-reader .reader-analysis-entry:not([open]) [data-reader-background-label]:not(:empty) {
  display:inline-block;margin-left:10px;font-size:11px;color:var(--reader-map-topic);font-variant-numeric:tabular-nums;
}
.hermes-reader .reader-analysis-entry[open] [data-reader-background-label] {display:none;}
.hermes-reader .reader-guide-empty :is(.reader-notes-guide-choice,[data-notes-guide-write],[data-notes-guide-review]) {display:none;}
.hermes-reader .reader-notes-guide[open] > summary strong {color:var(--reader-map-topic);}
.hermes-reader .reader-notes-guide[open] [data-notes-guide-count] {margin-left:auto;}
.hermes-reader .reader-notes-guide [data-notes-guide-questions] li::marker {color:var(--reader-map-topic);font-variant-numeric:tabular-nums;font-weight:600;}
.hermes-reader .reader-notes-guide [data-notes-guide-open],.hermes-reader .reader-notes-guide [data-notes-guide-review]:enabled {
  background:color-mix(in srgb,var(--reader-map-topic) 9%,var(--b3-theme-background));color:var(--reader-map-topic);border-color:transparent;border-radius:8px;
}
.hermes-reader .reader-study-guide [data-study-card] {
  background:var(--b3-theme-background);border-radius:15px;padding:15px 16px;margin-top:12px;border:1px solid var(--b3-border-color);box-shadow:0 4px 16px #11133207;
}
.hermes-reader .reader-study-guide [data-study-question] {font-size:17px;line-height:1.6;margin:9px 0 16px;}
.hermes-reader .reader-study-guide [data-study-card] > small {color:var(--reader-map-topic);}
.hermes-reader .reader-study-guide [data-study-card] button {margin-top:10px;border-radius:9px;}
.hermes-reader .reader-study-guide [data-study-reveal] {background:var(--reader-map-topic);color:var(--b3-theme-background);border-color:transparent;}
.hermes-reader .reader-toolbar {min-height:44px;gap:6px;padding-block:6px;}
.hermes-reader .reader-toolbar :is(.reader-view-modes,.sac-focus-compact) {font-size:12px;}
.hermes-reader .reader-toolbar .reader-view-modes [aria-pressed=true] {color:var(--reader-map-topic);font-weight:600;}
.hermes-reader .reader-toolbar [data-focus-clock] {font-variant-numeric:tabular-nums;}
.hermes-reader .reader-toolbar [data-focus-choices] label:has(select) {font-size:0;gap:0;}
.hermes-reader .reader-toolbar .sac-focus-compact select[data-focus-duration] {font-size:12px;}
.hermes-reader .reader-toolbar-more:not([open]) > summary {font-size:0;display:grid;align-items:center;min-width:28px;min-height:28px;padding:3px;}
.hermes-reader .reader-toolbar-more:not([open]) > summary::before {content:'•••';font:12px sans-serif;letter-spacing:1px;}
.hermes-reader .reader-toolbar-more:not([open]) > summary:hover {background:var(--b3-list-hover);border-radius:7px;}
.hermes-reader .reader-map-panel:has(.reader-free-canvas:not([hidden])) > .reader-map-bar:first-child {border-bottom:0;padding:7px 10px;}
.hermes-reader .reader-map-panel:has(.reader-free-canvas:not([hidden])) > .reader-map-bar:first-child .reader-button {border-radius:8px;font-size:12px;}
.hermes-reader .reader-map-panel [data-reader-map-setup] {color:var(--reader-map-topic);border-color:transparent;background:color-mix(in srgb,var(--reader-map-topic) 10%,transparent);}
.hermes-reader .reader-view-modes button,.hermes-reader .reader-tabs [data-reader-tab] {border-radius:8px;}
.hermes-reader .reader-map-view-menu[open] {max-height:calc(100% - 18px);overflow:auto;}
.hermes-reader [data-canvas-palette] .reader-map-view-menu:not([open]) summary {list-style:none;}
.hermes-reader [data-canvas-palette] .reader-map-view-menu:not([open]) summary::before {content:'☷';margin-right:5px;}
/* Keep the two-pane canvas and its header together, without styling Protyle. */
.hermes-reader[data-reader-view=source-map]:not(.reader-guide-open) .reader-right:has([data-canvas-palette=ink] .reader-free-canvas:not([hidden])) {
  --ink-chrome:#181921;--ink-divider:#30313d;--ink-type:#b9bed0;
}
.hermes-reader[data-reader-view=source-map]:not(.reader-guide-open) .reader-right:has([data-canvas-palette=ink] .reader-free-canvas:not([hidden])) :is(.reader-analysis-tools:not(:has(.reader-analysis-entry[open],.reader-book-panel)),.reader-map-panel > .reader-map-bar:first-child) {
  --b3-theme-on-surface:var(--ink-type);--b3-theme-on-background:#f3f2fc;--b3-theme-background:#2b2c38;--b3-theme-surface:#22232e;--b3-border-color:var(--ink-divider);--reader-map-topic:#cabaff;
  color-scheme:dark;background:var(--ink-chrome);color:var(--ink-type);border-color:var(--ink-divider);
}
.hermes-reader[data-reader-view=source-map] .reader-right:has([data-canvas-palette=ink] .reader-free-canvas:not([hidden])) .reader-map-panel > .reader-map-bar:first-child [data-map-note-deck] {color:#ffbe87;background:#392d29;}
.hermes-reader[data-reader-view=source-map] .reader-map-panel > .reader-map-bar:first-child {padding-block:7px;}
.hermes-reader .reader-map-panel [data-map-notes-view][aria-pressed=true] {font-weight:600;}
.hermes-reader .reader-map-panel .reader-map-modes [data-reader-map-mode=outline][aria-selected=false] {color:var(--b3-theme-on-surface);}
/* One compact toolbar. The dropdown is anchored to the canvas, not the window. */
.hermes-reader .reader-map-canvas {container:reader-map-canvas / size;}
.hermes-reader .reader-outline-controls {justify-content:flex-end;}
.hermes-reader .reader-canvas-layout {white-space:nowrap;}
.hermes-reader .reader-layout-select {display:flex;align-items:center;}
.hermes-reader .reader-canvas-layout select {cursor:pointer;}
.hermes-reader [data-reader-map-levels],.hermes-reader .reader-level-menu button {
  appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;cursor:pointer;
  border:0;background:transparent;color:var(--b3-theme-on-background);font:500 12px/1.4 var(--b3-font-family,sans-serif);
  padding:5px 8px;min-height:28px;border-radius:8px;
}
.hermes-reader [data-reader-map-levels] {position:relative;margin-left:5px;}
.hermes-reader [data-reader-map-levels]::before {content:'';position:absolute;left:-5px;height:15px;border-left:1px solid var(--b3-border-color);}
.hermes-reader [data-reader-map-levels] i {
  display:inline-block;width:11px;height:11px;margin:0 2px 4px;
  border:1.4px solid currentColor;transform:scaleY(.56) rotate(45deg);border-radius:1.5px;
  box-shadow:2px 2px 0 var(--b3-theme-background),3.5px 3.5px 0 currentColor,5.5px 5.5px 0 var(--b3-theme-background),7px 7px 0 currentColor;
}
.hermes-reader [data-reader-map-levels]:is(:hover,[aria-expanded=true],:not([data-limit="0"])),
.hermes-reader .reader-level-menu button[aria-pressed=true] {
  color:var(--reader-map-topic);background:color-mix(in srgb,var(--reader-map-topic) 13%,transparent);
}
.hermes-reader .reader-level-menu {
  position:absolute;z-index:8;right:0;top:calc(100% + 7px);width:min(246px,100%);max-height:calc(100cqh - 62px);
  padding:7px;overflow:auto;overscroll-behavior:contain;pointer-events:auto;
  border:1px solid var(--b3-border-color);border-radius:15px;background:var(--b3-theme-background);
  color:var(--b3-theme-on-background);box-shadow:0 10px 34px #07092126,0 2px 6px #0001;
  font:500 12px/1.4 var(--b3-font-family,sans-serif);
}
.hermes-reader .reader-level-menu[hidden] {display:none;}
.hermes-reader .reader-level-menu > div {display:flex;align-items:center;justify-content:space-between;gap:5px;padding:1px;}
.hermes-reader .reader-level-menu .reader-level-header {padding-left:9px;margin-bottom:5px;padding-bottom:5px;border-bottom:1px solid var(--b3-border-color);font-weight:600;}
.hermes-reader .reader-level-menu button:not(:disabled):hover {background:var(--b3-theme-surface);color:var(--reader-map-topic);}
.hermes-reader .reader-level-menu button:disabled {cursor:default;opacity:.45;}
.hermes-reader .reader-level-menu button:focus-visible {outline-offset:-1px;}
.hermes-reader .reader-level-menu button[data-reader-select-level] {color:var(--b3-theme-on-surface);font-size:11px;}
.hermes-reader .reader-level-menu button[data-reader-show-level]:not([data-reader-show-level="0"]) {justify-content:flex-start;flex:1;min-height:33px;}
.hermes-reader .reader-level-menu button[data-reader-show-level="0"] {color:var(--reader-map-topic);}
.hermes-reader .reader-level-menu :is(small,p,kbd) {font:400 11px/1.5 var(--b3-font-family,sans-serif);color:var(--b3-theme-on-surface);}
.hermes-reader .reader-level-menu kbd {margin-left:auto;padding:0 5px;border:1px solid var(--b3-border-color);border-radius:5px;background:transparent;box-shadow:none;}
.hermes-reader .reader-level-menu p {margin:5px 0 0;padding:7px 8px 2px;border-top:1px solid var(--b3-border-color);}
@container reader-map-canvas (max-width:470px){
  .hermes-reader .reader-canvas-controls {left:6px;right:6px;gap:4px;}
  .hermes-reader .reader-canvas-controls .reader-canvas-layout {font-size:0;gap:0;padding-inline:3px;}
  .hermes-reader .reader-canvas-controls .reader-canvas-layout select {font-size:12px;max-width:80px;}
  .hermes-reader [data-reader-map-levels] {padding-inline:6px;gap:4px;}
  .hermes-reader [data-reader-map-levels]::before {left:-3px;}
}
@container reader-map-canvas (max-width:394px){
  .hermes-reader .reader-canvas-controls .reader-canvas-tools {gap:0;padding-inline:2px;}
  .hermes-reader .reader-canvas-controls .reader-canvas-tools button {width:26px;padding-inline:4px;}
  .hermes-reader [data-canvas-palette] .reader-canvas-tools button:is([data-reader-canvas-tool=undo],[data-reader-canvas-tool=navigator]) {margin-left:0;}
  .hermes-reader [data-reader-map-levels] i {display:none;}
}
@container reader-map-canvas (max-width:338px){
  .hermes-reader .reader-canvas-controls .reader-canvas-tools button {width:24px;padding-inline:3px;}
  .hermes-reader .reader-layout-select {position:relative;min-width:43px;height:28px;justify-content:center;gap:5px;font-size:12px;color:var(--b3-theme-on-background);}
  .hermes-reader .reader-layout-select::before {content:'布局';}
  .hermes-reader [data-reader-canvas-mode=free] .reader-layout-select::before {content:'自由';}
  .hermes-reader [data-reader-canvas-mode=tree] .reader-layout-select::before {content:'树状';}
  .hermes-reader [data-reader-canvas-mode=structure] .reader-layout-select::before {content:'横向';}
  .hermes-reader [data-reader-canvas-mode=outline] .reader-layout-select::before {content:'纲要';}
  .hermes-reader .reader-layout-select::after {content:'';width:4px;height:4px;border:solid currentColor;border-width:0 1px 1px 0;transform:translateY(-1px) rotate(45deg);}
  .hermes-reader .reader-layout-select select {position:absolute;inset:0;width:100%;height:100%;opacity:0;}
  .hermes-reader .reader-layout-select:focus-within {outline:2px solid var(--b3-theme-primary);border-radius:8px;}
  .hermes-reader .reader-canvas-controls .reader-canvas-layout select option {font-size:13px;}
}
@container reader-map-canvas (max-width:284px){
  .hermes-reader .reader-canvas-controls .reader-canvas-tools button {width:22px;}
  .hermes-reader .reader-canvas-controls .reader-canvas-layout {padding-inline:1px;}
  .hermes-reader [data-reader-map-levels] {padding-inline:4px;}
}
@container reader-surface (max-width:365px){
  .hermes-reader [data-reader-map-viewport] > [data-reader-map-zoom-controls] {gap:0;padding:2px;left:6px;}
  .hermes-reader [data-reader-map-zoom-controls] .reader-button {font-size:11px;min-width:25px;padding-inline:5px;min-height:27px;}
  .hermes-reader .reader-map-view-menu:not([open]) {right:6px;}
  .hermes-reader .reader-map-view-menu:not([open]) summary {padding:7px;font-size:11px;}
  .hermes-reader [data-canvas-palette] .reader-annotation-actions {gap:0;padding:3px;}
  .hermes-reader [data-canvas-palette] .reader-annotation-actions .reader-button {font-size:11px;padding-inline:6px;}
  .hermes-reader [data-canvas-palette] [data-map-note-status][data-canvas-hint] {display:none;}
  .hermes-reader [data-map-review] article {padding:14px;}
}
@container reader-surface (max-width:275px){
  .hermes-reader .reader-map-view-menu:not([open]) summary {font-size:0;}
  .hermes-reader .reader-map-view-menu:not([open]) summary::before {font-size:13px;margin:0;}

}
@media (prefers-reduced-motion:reduce) {.hermes-reader .reader-canvas-card,.hermes-reader .reader-canvas-port {transition:none;}}
`;
