export const sceneStyles=`
.sac-work-page[data-scene]{container-type:size;isolation:isolate}
.sac-desk{
  display:grid;grid-template-columns:clamp(176px,16cqw,218px) minmax(0,1fr);
  align-items:start;min-height:100%;min-width:0
}
.sac-desk[data-full]{height:100%;grid-template-rows:minmax(0,1fr)}
.sac-desk>.sac-page-inner{width:100%;min-width:0;margin-block:0}
.sac-desk>.sac-page-inner[data-work-page=home]{align-items:start}
.sac-desk .sac-home-main{padding-top:clamp(16px,2.2cqw,28px);min-width:0}
.sac-desk>[data-scene-host]{width:100%;height:100%;min-width:0;min-height:0;overflow:hidden;outline:none}
.sac-work-nav{
  display:flex;flex-direction:column;align-items:stretch;gap:16px;
  position:sticky;top:0;height:100cqh;z-index:2;min-width:0;overflow:auto;overscroll-behavior:contain;
  padding:20px 12px 14px;background:color-mix(in srgb,var(--hwb-ink) 3%,var(--hwb-paper));border-inline-end:1px solid var(--hwb-line)
}
.sac-nav-pages,.sac-nav-actions{display:flex;flex-direction:column;gap:3px;min-width:0}
.sac-nav-actions{margin-top:auto}
@container work-page (min-width:911px){
  .sac-work-nav button[data-keytip]::after{content:attr(data-keytip);margin-inline-start:auto;
    font-size:11px;font-weight:400;color:var(--hwb-label);overflow:hidden;text-overflow:ellipsis}
}
.sac-work-nav button{
  min-width:0;min-height:35px;display:flex;align-items:center;justify-content:flex-start;gap:10px;
  padding:5px 11px;font:inherit;font-size:14px;line-height:1.45;white-space:nowrap;text-overflow:ellipsis;
  color:inherit;background:transparent;border:none;border-radius:8px;cursor:pointer
}
.sac-work-nav .sac-page-icon{color:var(--hwb-link)}
.sac-work-nav button:hover{background:var(--hwb-wash)}
.sac-work-nav button[aria-current]{background:color-mix(in srgb,var(--hwb-accent) 14%,transparent);font-weight:600}
.sac-nav-groups{display:flex;flex-direction:column;gap:2px;flex:0 1 auto;min-height:84px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
.sac-nav-caption{font-size:12px;color:var(--hwb-label);padding:3px 11px 6px}
.sac-work-nav .sac-nav-groups button{justify-content:space-between;flex:none;font-size:13px;min-height:32px;color:var(--hwb-label)}
.sac-nav-groups button span{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.sac-nav-groups small{font-size:12px;font-variant-numeric:tabular-nums}
.sac-work-nav .sac-nav-groups [aria-pressed=true]{color:var(--hwb-link);background:var(--hwb-soft);font-weight:550}
.sac-work-nav .sac-nav-actions button{color:var(--hwb-label);font-size:13px}
.sac-work-nav :focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
.sac-work-nav [hidden]{display:none}
.sac-work-nav [data-inbox-projects]{
  min-width:0;min-height:112px;display:flex;flex-direction:column;gap:2px;overflow:auto;
  overscroll-behavior:contain;scrollbar-width:thin;border-top:1px solid var(--hwb-line);padding-top:9px
}
.sac-work-nav [data-inbox-projects] .sac-nav-caption{display:flex;align-items:center;justify-content:space-between}
.sac-work-nav [data-inbox-projects] small{font-size:11px}
.sac-work-nav [data-inbox-projects] button{font-size:13px;min-height:32px;flex:none;gap:9px}
.sac-work-nav [data-inbox-project] i{flex:none;width:9px;height:9px;background:var(--hwb-project);border-radius:50%}
.sac-work-nav [data-inbox-project] span{overflow:hidden;text-overflow:ellipsis}
.sac-work-nav [data-page-action=inbox-next]{color:var(--hwb-link)}
.sac-desk[data-drag-inbox] [data-inbox-project]{background:color-mix(in srgb,var(--hwb-project) 7%,transparent)}
.sac-desk[data-drag-inbox] [data-inbox-project][data-inbox-over]{
  background:color-mix(in srgb,var(--hwb-project) 18%,var(--hwb-paper));outline:2px solid var(--hwb-project);outline-offset:-2px
}
@container work-page (min-width:911px){
  .sac-work-nav:has([data-inbox-projects]) .sac-nav-groups{max-height:26cqh}
  .sac-work-nav [data-inbox-projects] .sac-nav-caption{position:sticky;top:-10px;background:color-mix(in srgb,var(--hwb-ink) 3%,var(--hwb-paper))}
}
@container work-page (min-width:911px) and (max-height:760px){
  .sac-work-nav:has([data-inbox-projects]){gap:9px;padding-block:10px}
  .sac-work-nav:has([data-inbox-projects]) button{min-height:28px;padding-block:4px}
  .sac-work-nav [data-inbox-projects]{padding-top:6px}
}
.sac-desk .sac-home-statuses{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:3px;padding:10px 0}
.sac-desk .sac-home-statuses button{display:inline-flex;align-items:center;gap:5px;color:var(--hwb-label);padding:5px 9px;font-size:13px;white-space:nowrap}
.sac-desk .sac-home-statuses svg{display:none}
.sac-desk .sac-home-statuses button[aria-pressed=true]{background:var(--hwb-soft);color:var(--hwb-link);font-weight:600}
.sac-desk .sac-resume-list [data-work-card]{display:flex;flex-wrap:wrap;align-items:center;padding:6px 0;gap:0 12px}
.sac-desk .sac-resume-list [data-work-card]>button{
  flex:1 1 14em;display:flex;align-items:center;gap:10px;min-height:40px;padding-inline:5px;
  text-align:start;color:var(--hwb-ink)
}
.sac-resume-list [data-work-card]>button strong{font-size:14px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sac-resume-list [data-work-card]>button span{font-size:12px;color:var(--hwb-label);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sac-resume-list [data-work-card]>button svg:first-child{color:var(--hwb-project,var(--hwb-link))}
.sac-resume-list [data-work-card]>button svg:last-child{margin-inline-start:auto;width:14px;color:var(--hwb-label)}
.sac-desk .sac-resume-list [data-work-card]>[data-page-action=project-color]{
  flex:none;padding:6px;min-height:30px;margin-inline-end:-8px
}
.sac-resume-list [data-work-card]>[data-page-action=project-color] svg:last-child{
  width:18px;margin:auto;color:var(--hwb-project)
}
.sac-resume-list .sac-home-entries{max-width:100%;padding:0;gap:2px}
.sac-resume-list .sac-home-entries button{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:min(100%,28em)}
.sac-desk .sac-page-header [data-area=works]{display:inline-flex;align-items:center;gap:4px}
.sac-desk .sac-page-header [data-area=works] svg{width:13px}
.sac-work-page[data-scene=home] .sac-page-actions [data-page-action=create]{background:var(--hwb-soft);color:var(--hwb-link);font-weight:550}
@container work-page (max-width:910px){
  .sac-desk{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}
  .sac-desk[data-full]{grid-template-rows:auto minmax(0,1fr)}
  .sac-work-nav{height:auto;flex-direction:row;flex-wrap:wrap;align-items:center;gap:5px 10px;padding:7px 12px;border-inline-end:0;border-bottom:1px solid var(--hwb-line)}
  .sac-nav-pages,.sac-nav-actions{flex-direction:row}
  .sac-nav-pages{gap:2px}
  .sac-work-nav:has(.sac-nav-groups:not([hidden])) .sac-nav-pages{flex-basis:100%}
  .sac-nav-actions{order:2;flex-shrink:0;margin:0 0 0 auto}
  .sac-work-nav button{gap:5px;min-height:32px;padding:4px 8px;font-size:13px;justify-content:center}
  .sac-nav-groups{flex:1 1 0%;min-width:0;order:1;min-height:0;flex-direction:row;align-items:center;max-width:100%;overflow-y:hidden}
  .sac-nav-caption{display:none}
  .sac-work-nav [data-inbox-projects]{order:3;flex:1 0 100%;flex-direction:row;min-height:0;padding-top:4px;overflow-y:hidden}
  .sac-work-nav [data-inbox-projects] button{min-height:28px;max-width:65%;padding:4px 8px;font-size:12px;gap:6px}
  .sac-work-nav [data-inbox-projects] .sac-nav-caption{flex:none;padding:4px 6px}
  .sac-work-nav [data-inbox-projects] small{display:none}
  .sac-work-nav .sac-nav-groups button{min-height:27px;max-width:65%;font-size:12px;padding:3px 9px}
  .sac-work-nav .sac-nav-groups small{font-size:11px}
  .sac-work-nav .sac-nav-actions button:not([data-page-action=open-sidebar]) span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .sac-work-nav .sac-page-icon{width:16px;height:16px}
}
@container work-page (max-width:622px){
  .sac-work-nav .sac-nav-pages svg{display:none}
  .sac-work-nav{padding:6px 10px;gap:4px 6px}
  .sac-nav-pages{flex-wrap:wrap}
  .sac-work-nav button{padding:4px 7px}
  .sac-desk .sac-page-header .sac-page-actions{gap:3px}
  .sac-desk .sac-page-header .sac-page-actions button{padding-inline:5px}
}
@container work-page (max-width:472px){
  .sac-work-nav .sac-nav-pages{width:100%;display:grid;grid-auto-flow:column;grid-auto-columns:auto;justify-content:space-between}
  .sac-work-nav .sac-nav-pages button{padding-inline:clamp(0px,calc(5cqw - 16px),7px)}
  .sac-work-nav .sac-nav-actions button{padding-inline:5px}
  .sac-desk .sac-page-header [data-area=works] svg{display:none}
}
@container work-page (max-width:304px){
  .sac-work-nav .sac-nav-pages{grid-auto-flow:row;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px 3px}
  .sac-work-nav .sac-nav-pages button{min-height:29px}
}
@media(forced-colors:active){.sac-work-nav [aria-current],.sac-nav-groups [aria-pressed=true],.sac-desk .sac-home-statuses [aria-pressed=true]{outline:1px solid Highlight}}
`;
