export const NOTEBOOK_CSS=String.raw`
.hermes-reader .reader-note-header [data-reader-note-compact] {background:var(--reading-wash);}
.hermes-reader .reader-note-header [data-reader-note-compact][aria-expanded=true],
.hermes-reader .reader-note-header [data-reader-notebook-new] {background:var(--reading-soft);font-weight:600;}
.hermes-reader .reader-note-header button.reader-button:hover {background:color-mix(in srgb,var(--reading-tint) 14%,transparent);}
.hermes-reader .reader-note-header {gap:4px;container-type:inline-size;}
@container (max-width:340px) {
  .hermes-reader .reader-note-header button.reader-button {font-size:12px;padding-inline:4px;}
  .hermes-reader .reader-note-header .reader-section-title {font-size:14px;}
}
.hermes-reader .reader-toc-list:has([data-compact=true]) {max-height:min(50vh,440px);box-shadow:var(--reading-shadow);padding:8px;}
.hermes-reader .reader-toc-list [data-compact=true] p {color:var(--b3-theme-on-surface);margin:8px;font-size:12px;}
.hermes-reader .reader-toc-list [data-reader-notes-heading] small {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal;line-height:1.55;color:var(--b3-theme-on-surface);font-weight:400;margin-top:2px;}
.hermes-reader .reader-toc-list [data-compact=true] [data-reader-notes-heading] {font-weight:600;overflow-wrap:anywhere;white-space:normal;padding:7px 9px;}
.hermes-reader .reader-note-dialog [data-notebooks][hidden],
.hermes-reader .reader-notebook [hidden],.hermes-reader .reader-notebook p:empty {display:none!important;}
.hermes-reader .reader-note-dialog [data-notebook-list] {max-height:min(34vh,236px);margin-top:5px;}
.hermes-reader .reader-note-dialog [data-reader-note-other] summary {font-size:13px;cursor:pointer;color:var(--reading-tint);}
.hermes-reader .reader-note-dialog [data-reader-note-other] summary[hidden] {display:none;}
.hermes-reader .reader-note-dialog [data-reader-note-other][open] summary,
.hermes-reader .reader-note-dialog [data-reader-note-other] form {margin-bottom:8px;}
.hermes-reader .reader-note-dialog [data-notebook-list] button[aria-pressed=true] {background:var(--reading-soft);border-color:var(--reading-tint);}
.hermes-reader .reader-dialog.reader-notebook {
  width:536px;max-width:100%;font-size:13px;padding:20px 22px;border-radius:18px;box-shadow:var(--reading-shadow);
  border-color:var(--reading-edge);box-sizing:border-box;overscroll-behavior:contain;
}
.hermes-reader .reader-notebook h2 {margin:0;font-size:19px;color:var(--b3-theme-on-background);font-weight:650;letter-spacing:-.02em;}
.hermes-reader .reader-notebook p {margin:5px 0 0;line-height:1.55;font-size:12px;}
.hermes-reader .reader-notebook [data-nb-original] {text-overflow:ellipsis;white-space:nowrap;overflow:hidden;}
.hermes-reader .reader-notebook fieldset {margin:16px 0 0;padding:0;min-width:0;border:0;display:grid;gap:11px;grid-template-columns:minmax(0,1fr);}
.hermes-reader .reader-notebook .nb-modes {display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;}
.hermes-reader .reader-notebook .nb-modes button,.hermes-reader .reader-notebook .nb-depth button {
  border:none;background:var(--reading-wash);color:var(--b3-theme-on-background);border-radius:10px;min-width:0;
  display:flex;align-items:center;flex-direction:column;gap:5px;font-size:13px;cursor:pointer;padding:10px 2px;line-height:1.5;
}
.hermes-reader .reader-notebook .nb-modes button:hover {background:var(--reading-soft);}
.hermes-reader .reader-notebook .nb-modes svg {fill:none;stroke:currentColor;stroke-width:1.65;stroke-linecap:round;stroke-linejoin:round;width:22px;height:22px;}
.hermes-reader .reader-notebook .nb-modes button[aria-pressed=true] {background:var(--reading-soft);color:var(--reading-tint);box-shadow:inset 0 0 0 1.5px currentColor;font-weight:600;}
.hermes-reader .reader-notebook [data-nb-hint] {margin:0;}
.hermes-reader .reader-notebook .nb-row,.hermes-reader .reader-notebook footer {display:flex;align-items:center;gap:10px;justify-content:space-between;}
.hermes-reader .reader-notebook :is(input,select,textarea) {
  flex:1;min-width:0;border:1px solid var(--reading-edge);background:var(--b3-theme-background);color:var(--b3-theme-on-background);
  font:inherit;padding:6px 9px;line-height:1.5;margin:0;border-radius:8px;box-sizing:border-box;
}
.hermes-reader .reader-notebook label.nb-row input {font-size:13px;}
.hermes-reader .reader-notebook textarea {width:100%;resize:vertical;margin:8px 0 0;display:block;min-height:65px;}
.hermes-reader .reader-notebook [data-nb-save-row] {margin-top:6px;}
.hermes-reader .reader-notebook .nb-depth {display:flex;align-items:center;gap:2px;border-radius:9px;background:var(--reading-wash);padding:3px;}
.hermes-reader .reader-notebook [data-nb-source] {min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.hermes-reader .reader-notebook [data-nb-maps] .nb-depth {flex:none;}
.hermes-reader .reader-notebook .nb-depth button {padding:5px 9px;font-size:12px;background:transparent;border-radius:6px;}
.hermes-reader .reader-notebook .nb-depth button[aria-pressed=true] {background:var(--b3-theme-background);box-shadow:var(--reading-raised);font-weight:600;}
.hermes-reader .reader-notebook button:focus-visible,.hermes-reader .reader-notebook textarea:focus-visible {outline:2px solid var(--reading-tint);outline-offset:2px;}
.hermes-reader .reader-notebook .nb-sheet {background:var(--reading-wash);border-radius:11px;padding:12px 14px;min-width:0;}
.hermes-reader .reader-notebook .nb-sheet .nb-row {font-size:12px;color:var(--b3-theme-on-surface);margin-bottom:6px;}
.hermes-reader .reader-notebook [data-nb-preview] {max-height:min(19vh,160px);min-height:64px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere;line-height:1.7;color:var(--b3-theme-on-surface);}
.hermes-reader .reader-notebook [data-level] {padding:4px 0;color:var(--b3-theme-on-background);font-size:14px;font-weight:600;}
.hermes-reader .reader-notebook [data-level="2"] {margin-inline-start:6px;padding:3px 0 3px 13px;border-left:1px solid var(--reading-edge);font-weight:400;font-size:13px;}
.hermes-reader .reader-notebook footer {justify-content:flex-end;margin-top:17px;}
.hermes-reader .reader-notebook .reader-button {background:var(--reading-wash);padding:6px 13px;border:0;color:var(--reading-tint);border-radius:9px;flex:none;font-size:13px;line-height:1.6;}
.hermes-reader .reader-notebook .nb-sheet [data-nb-retry] {background:none;font-size:12px;padding:2px 4px;}
.hermes-reader .reader-notebook .nb-sheet:has([data-nb-retry]:not([hidden])) [data-nb-preview] {min-height:0;padding-bottom:4px;color:var(--b3-theme-on-background);}
.hermes-reader .reader-notebook footer .reader-primary {background:var(--reading-tint);color:var(--b3-theme-on-primary);font-weight:600;}
.hermes-reader .reader-notebook button:disabled {opacity:.5;cursor:default;}
.hermes-reader .reader-notebook [data-nb-status]:not(:empty) {color:var(--b3-theme-on-background);margin-top:10px;}
`;
