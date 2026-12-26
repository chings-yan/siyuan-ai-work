export const actionCenterStyles=`
.hwb-actions{
  --act:var(--b3-theme-primary,var(--hwb-accent,Highlight));
  --paper:var(--b3-theme-background,Canvas);
  --ink:var(--b3-theme-on-background,CanvasText);
  --panel:color-mix(in srgb,var(--paper) 97%,var(--ink));
  --sub:color-mix(in srgb,var(--ink) 68%,var(--paper));
  --hairline:color-mix(in srgb,var(--ink) 12%,transparent);
  --hover:color-mix(in srgb,var(--ink) 6%,transparent);
  --wash:color-mix(in srgb,var(--act) 13%,transparent);
  --link:color-mix(in srgb,var(--act) 62%,var(--ink));
  --danger:var(--b3-card-error-color,var(--b3-theme-error,var(--ink)));
  position:fixed;inset:min(13vh,116px) 0 auto;margin:0 auto;width:min(566px,calc(100vw - 24px));max-width:none;max-height:80vh;
  box-sizing:border-box;overflow:hidden;padding:0;border-radius:22px;
  background:var(--panel);color:var(--ink);border:1px solid var(--hairline);
  box-shadow:var(--b3-dialog-shadow,0 18px 54px -8px color-mix(in srgb,var(--ink) 24%,transparent));
  overscroll-behavior:contain;font:14px/1.45 var(--hwb-font,-apple-system,BlinkMacSystemFont,"Segoe UI Variable","Segoe UI","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif);
}
.hwb-actions[open]{display:flex;flex-direction:column}
.hwb-actions::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background,CanvasText) 16%,transparent))}
@supports (backdrop-filter:blur(1px)){
  .hwb-actions{background:color-mix(in srgb,var(--panel) 88%,transparent);backdrop-filter:blur(32px) saturate(150%)}
}
.hwb-actions :is(button,input,select){box-sizing:border-box;border:0;background:none;box-shadow:none;color:inherit;font:inherit;padding:0;margin:0;min-width:0}
.hwb-actions button{cursor:pointer;border-radius:8px;padding:5px 10px}
.hwb-actions :is(button,select):focus-visible{outline:2px solid var(--act);outline-offset:-2px}
.hwb-actions button:not(:disabled):hover{background:var(--hover)}
.hwb-actions button:disabled{cursor:default}
.hwb-actions svg{display:block;flex:none;width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}
.hwb-actions header{padding:0 16px 12px;border-bottom:1px solid var(--hairline);flex:none}
.hwb-actions .hwb-search{display:flex;align-items:center;gap:12px;padding:0 4px;height:66px;color:var(--sub)}
.hwb-actions .hwb-search>svg{width:24px;height:24px}
.hwb-actions .hwb-search:focus-within>svg{color:var(--link)}
.hwb-actions input{flex:1;padding:4px 0;outline:none;font-size:21px;font-weight:400;color:var(--ink);line-height:1.45;caret-color:var(--act)}
.hwb-actions input::placeholder{color:var(--sub);opacity:1}
.hwb-actions [data-close]{display:grid;place-items:center;width:26px;height:26px;flex:none;border-radius:50%;background:var(--hover);padding:0}
.hwb-actions [data-close]:not(:disabled):hover{background:var(--hairline);color:var(--ink)}
.hwb-actions [data-close] svg{width:15px;height:15px;stroke-width:2.2}
.hwb-actions .hwb-tools{display:flex;align-items:center;gap:8px;justify-content:space-between;flex-wrap:wrap;font-size:13px}
.hwb-actions .hwb-switch{display:inline-flex;gap:2px;padding:3px;border-radius:10px;background:var(--hover)}
.hwb-actions [data-tab]{color:var(--sub);min-height:27px;padding:3px 13px;font-weight:500;border-radius:7px;white-space:nowrap;font-variant-numeric:tabular-nums}
.hwb-actions [data-tab][aria-pressed=true],.hwb-actions [data-tab][aria-pressed=true]:hover{background:var(--paper);box-shadow:var(--b3-point-shadow,0 1px 3px var(--hairline));color:var(--ink);font-weight:600}
.hwb-actions .hwb-tools select{cursor:pointer;max-width:100%;padding:5px 7px;border-radius:8px;background:var(--hover);font-size:13px}
.hwb-actions .hwb-tools option{color:var(--ink);background:var(--paper)}
.hwb-actions .hwb-prefixes{display:flex;gap:2px;align-items:center;color:var(--sub);font-size:12px;flex-wrap:wrap}
.hwb-actions .hwb-prefixes button{display:flex;align-items:center;gap:4px;white-space:nowrap;padding:4px 5px}
.hwb-actions .hwb-prefixes [aria-pressed=true]{background:var(--wash);color:var(--link)}
.hwb-actions .hwb-prefixes [aria-pressed=true] kbd{background:var(--act);color:var(--b3-theme-on-primary,var(--paper))}
.hwb-actions .hwb-tools [hidden]{display:none}
.hwb-actions kbd{display:inline-grid;place-items:center;min-width:18px;padding:0 3px;height:19px;box-sizing:border-box;border:1px solid var(--hairline);border-radius:5px;background:var(--paper);color:var(--sub);font:inherit;font-weight:500;line-height:1}
.hwb-actions .hwb-choices{box-sizing:content-box;margin-block:8px;padding-inline:8px;max-height:min(50vh,360px);overflow:auto;min-height:0;overscroll-behavior:contain;scrollbar-width:thin}
/* Only built-in shortcuts have predictable heights. Give multi-line tasks, drafts and work names the full scroll area. */
.hwb-actions .hwb-choices[data-shortcuts]{max-height:clamp(45px,round(down,min(50vh,80vh - 202px),45px),360px)}
.hwb-choices article{display:flex;align-items:center;gap:4px;border-radius:11px}
.hwb-choices article:hover{background:var(--hover)}
.hwb-choices article[data-current]{background:var(--wash)}
.hwb-choices button[data-main]{display:flex;align-items:center;gap:11px;flex:1;padding:8px 12px;background:none;text-align:start;border-radius:11px}
.hwb-choices button[data-main]:not(:disabled):hover{background:none}
.hwb-choices .hwb-symbol{display:grid;place-items:center;flex:none;width:29px;height:29px;border-radius:8px;color:var(--link);background:color-mix(in srgb,currentColor 11%,transparent)}
.hwb-choices .hwb-symbol[data-tint="success"]{color:color-mix(in srgb,var(--b3-card-success-color,var(--link)) 80%,var(--act))}
.hwb-choices .hwb-symbol[data-tint="schedule"]{color:color-mix(in srgb,var(--b3-theme-secondary,var(--act)) 60%,var(--b3-card-warning-color,var(--ink)))}
.hwb-choices .hwb-symbol[data-tint="info"]{color:color-mix(in srgb,var(--b3-card-info-color,var(--link)) 68%,var(--act))}
.hwb-choices .hwb-symbol[data-tint="muted"]{color:var(--sub)}
.hwb-choices [data-current]:not([data-job]) .hwb-symbol{color:var(--b3-theme-on-primary,var(--paper));background:var(--act)}
.hwb-choices .hwb-choice-label{overflow-wrap:anywhere;font-weight:500}
.hwb-choices [data-current] .hwb-choice-label{font-weight:600}
.hwb-choices small,.hwb-actions footer{font-size:12px;color:var(--sub);line-height:1.55}
.hwb-choices small{margin-inline-start:auto;text-align:end;overflow-wrap:anywhere}
.hwb-choices article[data-job]{padding-inline-end:8px}
.hwb-choices article[data-job]+article{margin-top:3px}
.hwb-choices article[data-job] button[data-main]{display:grid;gap:2px 11px;grid-template-columns:auto minmax(0,1fr) auto;padding-block:11px}
.hwb-choices [data-job] .hwb-symbol{grid-area:1/1/4/2}
.hwb-choices [data-job] :is(.hwb-choice-label,small,progress){grid-column:2}
.hwb-choices [data-job] small{margin:0;text-align:start}
.hwb-choices [data-job] .hwb-open{grid-area:1/3/4/4;color:var(--link);font-size:13px;white-space:nowrap}
.hwb-choices article:is([data-state=pending],[data-state=error]) .hwb-symbol{color:var(--danger)}
.hwb-choices [data-control]{flex:none;font-size:13px;font-weight:500;color:var(--link);background:var(--wash)}
.hwb-choices [data-control=停止],.hwb-choices [data-control=移除]{color:var(--danger);background:color-mix(in srgb,var(--danger) 9%,transparent)}
.hwb-choices [data-control]:disabled{opacity:.5}
.hwb-choices progress{appearance:none;width:100%;height:4px;margin-top:4px;overflow:hidden;border:none;border-radius:6px;background:var(--hairline);accent-color:var(--act)}
.hwb-choices progress::-webkit-progress-bar{background:transparent}
.hwb-choices progress::-webkit-progress-value{background:var(--act);border-radius:6px}
.hwb-choices article[data-state=paused] progress::-webkit-progress-value{background:var(--sub)}
.hwb-choices p{margin:24px 18px;text-align:center;color:var(--sub);line-height:1.65;overflow-wrap:anywhere}
.hwb-actions footer{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px 16px;flex:none;padding:10px 16px;border-top:1px solid var(--hairline);overflow-wrap:anywhere}
.hwb-actions footer span{display:flex;gap:4px;align-items:center}
.hwb-actions footer[data-error]{color:var(--danger);max-height:18vh;overflow:auto}
@media(max-width:480px){
  .hwb-actions header{padding:0 12px 9px}
  .hwb-actions .hwb-search{height:54px;gap:9px}
  .hwb-actions input{font-size:17px}
  .hwb-actions [data-tab]{padding-inline:8px}
  .hwb-actions .hwb-prefixes{padding-inline:4px}
  .hwb-choices article[data-job]{flex-wrap:wrap;justify-content:flex-end;padding-bottom:6px}
  .hwb-choices article[data-job] button[data-main]{flex-basis:100%;padding:8px 6px 4px 8px;column-gap:7px}
  .hwb-choices article:not([data-job]) button[data-main]{padding-inline:8px;gap:8px}
  .hwb-actions footer{padding-inline:6px;column-gap:10px}
}
@media(max-height:400px){
  .hwb-actions{inset-block-start:6px;max-height:calc(100vh - 12px);overflow:auto}
  .hwb-actions .hwb-search{height:42px}
  .hwb-actions .hwb-choices[data-shortcuts]{max-height:max(45px,round(down,50vh,45px))}
  .hwb-actions .hwb-choices{min-height:52px}
  .hwb-actions .hwb-prefixes{display:none}
}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){
  .hwb-actions{background:var(--paper);backdrop-filter:none}
}
@media(forced-colors:active){
  .hwb-actions [aria-pressed=true],.hwb-choices article[data-current]{outline:2px solid Highlight;outline-offset:-2px}
  .hwb-actions input:focus-visible{outline:2px solid Highlight}
}
`;
