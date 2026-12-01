export const REFERENCE_PREVIEW_CSS = `
.hwb-chat .sac-reference-chips{display:flex;flex:0 1 auto;flex-direction:column;align-items:stretch;gap:4px;min-height:26px;max-height:min(240px,32cqh);overflow-x:hidden;overflow-y:auto;white-space:normal}
.hwb-chat .sac-reference-chips[hidden]{display:none}
.hwb-chat .sac-reference-count{position:sticky;top:0;left:auto;padding:3px 4px;overflow-wrap:anywhere}
.hwb-chat .sac-reference-chip{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:5px;box-sizing:border-box;width:100%;min-width:0;max-width:100%;padding:4px 5px}
.hwb-chat .sac-reference-preview{min-width:0;max-width:100%}
.hwb-chat .sac-reference-preview>summary{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:1px 6px;min-width:0;list-style:none;cursor:pointer;font-size:12px;line-height:17px}
.hwb-chat .sac-reference-preview>summary::-webkit-details-marker{display:none}
.hwb-chat .sac-reference-preview .sac-reference-source{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hwb-chat .sac-reference-preview-hint{color:var(--b3-theme-on-surface);white-space:nowrap;font-size:11px}
.hwb-chat .sac-reference-preview-hint::after{content:' ▸'}
.hwb-chat .sac-reference-preview[open] .sac-reference-preview-hint::after{content:' ▾'}
.hwb-chat .sac-reference-preview .sac-reference-text{grid-column:1/-1;min-width:0;white-space:nowrap}
.hwb-chat .sac-reference-preview-content{min-width:0;overflow-wrap:anywhere;font-size:12px}
.hwb-chat .sac-reference-preview dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 8px;margin:6px 0;line-height:1.4}
.hwb-chat .sac-reference-preview dt{color:var(--b3-theme-on-surface)}
.hwb-chat .sac-reference-preview dd{min-width:0;margin:0;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
.hwb-chat .sac-reference-preview pre{max-width:100%;max-height:min(150px,20cqh);margin:5px 0 0;padding:5px;border:1px solid var(--b3-border-color);border-radius:4px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;font:12px/1.5 var(--b3-font-family-code,monospace)}
.hwb-chat .sac-reference-preview pre code{font:inherit;white-space:inherit;overflow-wrap:inherit}
.hwb-chat .sac-reference-preview>summary:focus-visible,.hwb-chat .sac-reference-preview pre:focus-visible,.hwb-chat .sac-reference-chip>button:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:-2px}
@container (max-height:340px){
 .hwb-chat .sac-reference-count{position:static}
}
`;
