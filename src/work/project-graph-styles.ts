export const graphStyles=`
[data-graph-host]{container:graph/inline-size;min-width:0;--g-color:color-mix(in srgb,var(--hwb-project) 82%,var(--hwb-ink))}
.sac-graph-bar,.sac-graph-pages,.sac-graph-dialog footer{
  display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;color:var(--hwb-label)
}
.sac-graph-bar{justify-content:space-between;min-height:34px;margin:4px 0}
.sac-graph-bar strong{font-size:14px;color:var(--hwb-ink)}
.sac-graph-bar [role=status]{min-width:0;overflow-wrap:anywhere}
.sac-graph-scroll{overflow:auto;max-height:clamp(290px,51vh,580px);border:1px solid var(--hwb-line);border-radius:14px;
  background:radial-gradient(var(--hwb-line) 1px,transparent 1px) center/16px 16px}
.sac-graph-board{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px clamp(110px,20cqw,210px);
  padding:22px clamp(18px,6cqw,90px);position:relative;isolation:isolate}
.sac-graph-board svg{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:hidden;z-index:1}
.sac-graph-board path{fill:none;stroke:var(--g-color);stroke-linejoin:round;stroke-linecap:round;stroke-width:2}
.sac-graph-board .sac-graph-link{stroke:var(--hwb-label);stroke-dasharray:5 5}
.sac-graph-board .sac-graph-guide{stroke:var(--hwb-accent);stroke-dasharray:3 4}
[data-graph-node]{--g-color:color-mix(in srgb,var(--hwb-task,var(--hwb-project)) 82%,var(--hwb-ink));position:relative;min-width:0;display:flex;align-items:center;gap:4px;min-height:72px;
  background:var(--hwb-paper);border:1px solid var(--hwb-line);border-radius:12px;box-shadow:var(--hwb-raised);padding:6px 18px 6px 10px}
[data-graph-node]:nth-of-type(even){padding-inline:18px 10px}
[data-graph-node]:is([data-drop],:has([aria-pressed=true])){outline:2px solid var(--g-color);outline-offset:1px}
[data-graph-node] [data-graph-action=edit]{flex:1;text-align:left;padding:4px;color:var(--hwb-ink);font-size:14px}
[data-graph-node] strong,[data-graph-node] span{display:block;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
[data-graph-node] strong{font-weight:580}
[data-graph-node] span,.sac-graph-dialog span{display:block;color:var(--hwb-label);font-size:12px;margin-top:2px}
[data-graph-node] [role=checkbox],[data-graph-node] [data-graph-pin]{display:grid;place-content:center;flex:none;padding:0;width:30px;height:30px;
  background:none;border-radius:50%;color:var(--b3-theme-on-primary);touch-action:manipulation}
[data-graph-node] [role=checkbox]:not([aria-checked=true])::before,[data-graph-pin]::before{
  content:"";display:block;border-radius:50%;width:15px;height:15px;border:1.5px solid var(--g-color)}
[data-graph-node] [role=checkbox][aria-checked=true]{background:radial-gradient(circle,var(--g-color) 9px,transparent 10px);font-size:12px}
[data-graph-node] [aria-checked=true]+button strong{color:var(--hwb-label);text-decoration:line-through}
[data-graph-node] [data-graph-pin]{position:absolute;right:-16px;top:calc(50% - 15px);cursor:crosshair;touch-action:none;user-select:none;z-index:2}
[data-graph-node]:nth-of-type(even) [data-graph-pin]{left:-16px;right:auto}
[data-graph-pin]::before{width:11px;height:11px;background:var(--hwb-paper);border:2px solid var(--g-color)}
[data-graph-pin]:is(:hover,[aria-pressed=true])::before,[data-drop] [data-graph-pin]::before{background:var(--g-color)}
[data-graph-edges]{margin-top:12px}
[data-graph-from]{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr) auto;gap:8px;align-items:center;
  padding:4px 0;border-top:1px solid var(--hwb-line);font-size:13px}
[data-graph-from]>span:nth-child(2){color:var(--hwb-label);font-size:12px;text-align:center}
[data-graph-from] button{padding:4px 6px}
.sac-page-inner .sac-graph-dialog{width:min(420px,92vw);max-height:85vh;overflow:auto;border:1px solid var(--hwb-line);
  background:var(--hwb-paper);color:var(--hwb-ink);border-radius:16px;padding:20px;box-shadow:0 14px 60px var(--hwb-line);overflow-wrap:anywhere}
.sac-graph-dialog::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--hwb-ink) 22%,transparent))}
.sac-graph-dialog [data-graph-kind]{display:block;width:100%;margin-block:6px;text-align:left;color:var(--hwb-ink);padding:10px;background:var(--hwb-wash)}
.sac-graph-dialog [data-graph-kind]:hover{background:var(--hwb-soft)}
.sac-graph-dialog footer{justify-content:flex-end;margin-top:16px}
.sac-graph-dialog [data-graph-action=confirm]{background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
.sac-graph-date{margin-top:8px;padding-top:6px;border-top:1px solid var(--hwb-line)}
.sac-graph-late{color:var(--b3-theme-error)}
@container graph (max-width:520px){
  .sac-graph-board{grid-template-columns:minmax(0,1fr);padding:16px 62px 16px 10px;row-gap:12px}
  [data-graph-node]:nth-of-type(even){padding-inline:10px 18px}
  [data-graph-node]:nth-of-type(even) [data-graph-pin]{left:auto;right:-16px}
  [data-graph-from]{gap:4px;grid-template-columns:minmax(0,1fr) 32px minmax(0,1fr) auto}
  [data-graph-from] button{padding-inline:3px}
}
`;
