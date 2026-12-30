export const timelineStyles=`
.sac-home-main .sac-page-header:has(.sac-time-switch) h2{margin-inline-end:0}
.sac-time-switch{display:flex;align-items:center;gap:2px;padding:3px;background:var(--hwb-wash);border-radius:10px;margin-inline-end:auto}
.sac-time-switch button{padding:3px 12px;min-height:26px;white-space:nowrap}
.sac-time-switch button[aria-pressed=true]{background:var(--hwb-paper);color:var(--hwb-ink);box-shadow:var(--hwb-raised);font-weight:600}
.sac-page-inner [data-time-host]{container:time-line / inline-size;min-width:0;max-width:100%;margin:12px 0;--time-line:color-mix(in srgb,var(--hwb-ink) 7%,transparent)}
.sac-time-toolbar,.sac-time-range,.sac-time-key,.sac-time-pager{display:flex;align-items:center;flex-wrap:wrap;gap:4px}
.sac-time-toolbar{justify-content:space-between;gap:8px;margin-bottom:14px}
.sac-time-range label{position:relative;display:inline-block;font-weight:600;cursor:pointer;padding:3px 6px;border-radius:6px}
.sac-time-range label:focus-within{outline:2px solid var(--hwb-accent)}
.sac-time-range label:hover{background:var(--hwb-wash)}
.sac-time-range [data-time-date]{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;opacity:0;cursor:pointer}
.sac-time-range [data-time-date]::-webkit-calendar-picker-indicator{position:absolute;inset:0;width:100%;height:100%;margin:0;cursor:pointer}
.sac-time-toolbar button,.sac-time-pager button{padding:4px;color:var(--hwb-label)}
.sac-time-range button[data-line=today]{background:var(--hwb-soft);color:var(--hwb-link);padding:3px 10px}
.sac-time-key,.sac-time-pager{gap:14px;font-size:12px;color:var(--hwb-label)}
.sac-time-pager{justify-content:center;gap:6px;padding:6px}
.sac-time-key span{display:inline-flex;align-items:center;gap:6px}
.sac-time-key span:before,.sac-time-point:after{content:"";display:block;border-radius:50%;background:var(--hwb-task,var(--hwb-project,var(--hwb-label)));width:9px;height:9px}
.sac-time-key span:first-child:before{width:20px;border-radius:3px;background:var(--hwb-line);box-shadow:inset 2px 0 var(--hwb-label)}
.sac-time-key [data-range-key][hidden]{display:none}
.sac-time-key [data-range-key]:before{width:20px;box-sizing:border-box;border-radius:3px;background:var(--hwb-wash);border:1px dashed var(--hwb-label)}
.sac-time-key span:last-child:before,.sac-time-point[data-deadline]:after{border-radius:2px;transform:rotate(45deg);background:var(--hwb-paper);border:2px solid var(--hwb-task,var(--hwb-project,var(--hwb-label)));box-sizing:border-box}
.sac-time-window{overflow:auto;overscroll-behavior-inline:contain;border-block:1px solid var(--hwb-line);max-height:min(630px,68cqh)}
.sac-time-window:focus-visible{outline:2px solid var(--hwb-accent)}
.sac-time-grid{min-width:630px;--left:clamp(184px,28%,290px)}
.sac-time-row{display:grid;grid-template-columns:var(--left) minmax(0,1fr);min-height:50px}
[data-time-project]{border-top:1px solid var(--hwb-line)}
.sac-time-axis{position:sticky;top:0;z-index:2;background:var(--hwb-paper);font-size:12px;color:var(--hwb-label)}
.sac-time-axis .sac-time-track>div{padding:8px 0;text-align:center}
.sac-time-axis b{display:block;line-height:24px;width:24px;margin:2px auto 0;border-radius:50%;color:var(--hwb-ink);font-size:13px;font-weight:520}
.sac-time-axis [aria-current=date] b{color:var(--b3-theme-on-primary);background:var(--hwb-accent)}
.sac-time-track{display:grid;grid-template-columns:repeat(14,minmax(0,1fr));align-items:center;position:relative;isolation:isolate;overflow:clip;
 background:linear-gradient(90deg,transparent calc(100% - 1px),var(--time-line) 0) 0 0/calc(100% / 14) 100%}
.sac-time-track:before{content:'';position:absolute;left:calc(100% * var(--now) / 14);top:0;width:calc(100% / 14);height:100%;background:color-mix(in srgb,var(--hwb-accent) 7%,transparent);z-index:-1}
.sac-time-track:after{content:'';position:absolute;left:50%;top:0;width:1px;height:100%;background:var(--hwb-line);z-index:-1}
.sac-time-name{min-width:0;display:flex;align-items:center;position:sticky;left:0;z-index:1;padding:0 7px;border-inline-end:1px solid var(--hwb-line);background:var(--hwb-paper)}
.sac-time-name :is(button,strong){display:flex;align-items:center;justify-content:start;gap:6px;min-width:0;padding:4px;font-weight:600;color:var(--hwb-ink);text-align:start}
.sac-time-name :is(button,strong) span{min-width:0;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.sac-time-name :is([data-line=open],strong):before{content:'';width:9px;height:9px;flex:none;border-radius:50%;background:var(--hwb-project)}
.sac-time-name button[data-line=toggle]{color:var(--hwb-label);flex:none}
.sac-time-name svg{width:14px}
.sac-time-track button{grid-row:1;min-height:24px;padding:0 3px;font-size:12px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.sac-time-track .sac-time-bar{margin:0 3px;border-radius:6px;background:color-mix(in srgb,var(--hwb-project) 23%,var(--hwb-paper));box-shadow:inset 3px 0 var(--hwb-project);color:var(--hwb-ink)}
.sac-time-track .sac-time-bar:enabled:hover{background:color-mix(in srgb,var(--hwb-project) 34%,var(--hwb-paper))}
.sac-time-track .sac-time-bar[data-inferred]{box-shadow:none;border:1px dashed var(--hwb-project);background:color-mix(in srgb,var(--hwb-project) 9%,var(--hwb-paper))}
[data-time-id] .sac-time-track .sac-time-bar{min-height:20px;border-radius:5px;background:color-mix(in srgb,var(--hwb-task,var(--hwb-project)) 31%,var(--hwb-paper));box-shadow:inset 0 -2px var(--hwb-task,var(--hwb-project))}
[data-time-id] .sac-time-track .sac-time-bar:enabled:hover{background:color-mix(in srgb,var(--hwb-task,var(--hwb-project)) 42%,var(--hwb-paper))}
[data-time-id] .sac-time-track .sac-time-bar[data-paired]{min-height:17px;line-height:16px;transform:translateY(-8px)}
.sac-time-track button.sac-time-bar[data-before]{margin-left:0;border-left:0;border-radius:0 5px 5px 0}
.sac-time-track button.sac-time-bar[data-after]{margin-right:0;border-right:0;border-top-right-radius:0;border-bottom-right-radius:0}
.sac-time-track .sac-time-point{justify-self:center;display:grid;place-items:center;width:24px}
.sac-time-track .sac-time-point[data-paired]{min-height:16px;transform:translateY(-8px)}
.sac-time-track .sac-time-point[data-paired][data-deadline]{transform:translateY(8px)}
.sac-time-track button.sac-time-out{grid-column:1/-1;position:sticky;left:calc(var(--left) + 5px);max-width:calc(100cqw - var(--left) - 12px);justify-self:start;color:var(--hwb-label);background:var(--hwb-wash);padding:2px 8px;margin:0 6px}
[data-time-children] small{padding:3px 16px}
[data-time-id]{border-top:1px solid var(--time-line);min-height:40px}
[data-time-id] .sac-time-name{padding-left:24px;gap:4px}
[data-time-id] .sac-time-name button{font-weight:400}
[data-time-id] .sac-time-name i{width:15px;height:15px;flex:none;border:1px solid var(--hwb-label);border-radius:50%;font-style:normal;text-align:center;line-height:13px;font-size:12px}
[data-time-id][data-done] .sac-time-name button{text-decoration:line-through;color:var(--hwb-label)}
[data-time-id][data-done] i{background:var(--hwb-link);color:var(--b3-theme-on-primary);border-color:var(--hwb-link)}
[data-time-id][data-done] .sac-time-track{opacity:.62}
[data-time-host][aria-busy=true] [data-time-drag]{cursor:progress}
.sac-time-toolbar:has(.sac-time-feedback:not(:empty)) .sac-time-key,.sac-time-feedback:empty{display:none}
.sac-time-feedback{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--hwb-label)}
.sac-time-feedback button{background:var(--hwb-soft);color:var(--hwb-link);padding:2px 10px;white-space:nowrap}
.sac-time-linked{position:relative}
.sac-time-linked>svg{position:absolute;inset:0 0 0 var(--left);width:calc(100% - var(--left));height:100%;pointer-events:none;fill:none;stroke:var(--hwb-project);opacity:.55;stroke-width:1.5}
.sac-time-name .sac-time-dep{width:12px;height:12px;flex:none;stroke:var(--hwb-label);fill:none;stroke-width:1.6;stroke-linejoin:round;stroke-linecap:round}
.sac-time-track[data-time-draw]{cursor:crosshair;user-select:none}
@container time-line (min-width:630px){.sac-time-track[data-time-draw]{touch-action:pan-y}}
.sac-time-track[data-dragging]{cursor:ew-resize}
.sac-time-track button[data-time-drag]{cursor:grab;touch-action:pan-y;user-select:none;position:relative}
.sac-time-track button[data-time-drag].sac-time-out{position:sticky}
.sac-time-track button[data-dragging]{opacity:.42;cursor:grabbing}
.sac-time-track [data-time-grip]{position:absolute;top:0;bottom:0;display:grid;place-items:center;width:min(10px,28%);cursor:ew-resize;touch-action:pan-y}
.sac-time-track [data-time-grip=start]{left:0}
.sac-time-track [data-time-grip=end]{right:0}
.sac-time-track [data-time-grip]:after{content:'';width:2px;height:12px;border-radius:1px;background:var(--hwb-task,var(--hwb-project));opacity:.45}
.sac-time-track [data-time-grip=start]:after{margin-inline-start:3px}
.sac-time-track .sac-time-point [data-time-grip]:after{opacity:0;margin:0}
.sac-time-track button:is(:hover,:focus-visible) [data-time-grip]:after{opacity:1;background:var(--hwb-ink)}
.sac-time-track [data-time-hover]{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-time-ghost,.sac-time-preview{pointer-events:none;border-radius:5px;z-index:1}
.sac-time-ghost{grid-row:1;margin-inline:2px;height:26px;border:1px dashed var(--hwb-task,var(--hwb-project));background:color-mix(in srgb,var(--hwb-task,var(--hwb-project)) 15%,transparent)}
.sac-time-preview{position:absolute;bottom:0;padding:2px 6px;overflow:hidden;text-overflow:ellipsis;background:var(--hwb-ink);color:var(--hwb-paper);font-size:11px;font-weight:500;white-space:nowrap;max-width:calc(100cqw - var(--left) - 12px)}
@container time-line (max-width:520px){
 .sac-time-range{gap:0;font-size:12px}
 .sac-time-range button{padding:2px}
 .sac-time-key{gap:10px}
 .sac-time-grid{--left:min(38cqw,150px);min-width:calc(var(--left) + 392px)}
 .sac-time-name{padding-inline:2px}
 [data-time-id] .sac-time-name{padding-left:6px}
 .sac-time-track .sac-time-bar{font-size:0}
 .sac-time-name [data-line=toggle]{padding-inline:2px}
}
@media(forced-colors:active){
 .sac-time-switch [aria-pressed=true],.sac-time-bar,.sac-time-point:after{outline:1px solid Highlight}
}
`;
