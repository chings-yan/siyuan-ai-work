export const projectTaskStyles=`
/* The task and file columns are independent of the project title and resume record. */
.sac-page-inner [data-work-card].sac-project-row{
  display:grid;grid-template-columns:32px minmax(0,1fr) auto clamp(166px,19cqw,200px) 164px;
  gap:0 10px;align-items:center;padding:8px 0
}
.sac-project-row .sac-project-entry{grid-area:1/1/2/3}
.sac-project-row .sac-project-entry [data-page-action=project-color] svg{display:none}
.sac-project-row .sac-card-entry{min-height:44px;padding-block:6px;gap:0 8px}
.sac-project-row .sac-card-name{overflow:hidden}
.sac-project-row :is(.sac-card-title,.sac-card-goal){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sac-project-row>.sac-work-row-tools{grid-area:1/4;min-width:0;justify-content:flex-end;gap:5px}
.sac-project-row .sac-work-row-tools [data-quick-work-status]{flex:none}
.sac-project-row .sac-work-row-tools [data-page-action=work-group]{position:relative;padding-inline-end:20px}
.sac-project-row .sac-work-row-tools [data-page-action=work-group]::after{position:absolute;top:50%;inset-inline-end:8px}
.sac-project-row>.sac-project-tasks{grid-area:1/3;gap:4px}
.sac-project-row .sac-project-tasks button{font-size:14px;min-height:32px}
.sac-project-row .sac-project-tasks [data-page-action=add-todo]{font-size:13px;background:transparent}
.sac-project-row button[data-page-action=toggle-project-todos]{
  display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:4px 9px;
  color:var(--hwb-link);background:var(--hwb-soft);font-weight:600
}
.sac-project-row [data-page-action=toggle-project-todos] svg{width:16px;height:16px;stroke-width:2}
.sac-project-row [data-page-action=toggle-project-todos][aria-expanded=true] svg:last-child{transform:rotate(90deg)}
.sac-project-row .sac-project-tasks button:enabled:hover{color:var(--hwb-ink);background:color-mix(in srgb,var(--hwb-accent) 19%,transparent)}
.sac-project-files{
  grid-area:1/5;display:flex;align-items:center;gap:3px;min-width:0;
  padding-inline-start:9px;border-inline-start:1px solid var(--hwb-line)
}
.sac-project-files button{white-space:nowrap;padding:4px 6px;color:var(--hwb-label)}
.sac-project-files button[data-page-action=project-docs]{display:inline-flex;align-items:center;gap:5px;color:var(--hwb-ink);font-weight:500}
.sac-project-files svg{width:15px;height:15px}
.sac-project-files .sac-home-entries{padding:0;gap:0}
.sac-project-files .sac-home-entries button{padding-inline:5px}
.sac-project-row>[data-project-summary]{
  grid-column:1/5;min-width:0;margin:4px 0 2px 20px;padding-inline-start:14px;
  border-inline-start:2px solid color-mix(in srgb,var(--hwb-project,var(--hwb-accent)) 38%,transparent)
}
.sac-project-row .sac-pt-more{font-size:13px;font-weight:500;padding:3px 7px;color:var(--hwb-link)}
.sac-pt-empty{display:none}
[data-pt-status]:empty+[data-pt-form]:empty~.sac-pt-empty{
  display:block;color:var(--hwb-label);font-size:13px;padding:4px 6px
}
@container work-list (max-width:755px){
  .sac-page-inner [data-work-card].sac-project-row{grid-template-columns:32px minmax(0,1fr) 164px;gap:4px 6px}
  .sac-resume-list .sac-project-row>[data-page-action=detail]{grid-column:2/-1}
  .sac-project-row>.sac-work-row-tools{grid-area:1/3}
  .sac-project-row>.sac-project-tasks{grid-area:2/1/3/3}
  .sac-project-files{grid-area:2/3}
  .sac-project-row>[data-project-summary]{grid-column:1/-1;margin-inline-start:8px;padding-inline-start:5px}
}
@container work-list (max-width:420px){
  .sac-page-inner [data-work-card].sac-project-row{grid-template-columns:30px minmax(0,1fr) 136px;column-gap:3px}
  .sac-project-row .sac-project-tasks{gap:0}
  .sac-project-row .sac-project-tasks button{padding-inline:6px;gap:3px}
  .sac-project-row .sac-project-tasks [data-page-action=add-todo]{padding-inline:5px}
  .sac-project-row [data-page-action=toggle-project-todos] svg:first-child{display:none}
  .sac-project-files{padding-inline-start:4px;gap:0}
  .sac-project-files :is(button,.sac-home-entries button){padding-inline:3px}
  .sac-project-row>[data-project-summary]{margin-inline-start:0;padding-inline-start:2px}
}
@container work-list (max-width:295px){
  .sac-project-row .sac-project-tasks [data-page-action=add-todo] span{display:none}
}
[data-pt-project]{color:var(--hwb-ink);font-size:14px;min-width:0}
[data-pt-wrap]{min-width:0;flex-basis:100%;container:pt-list / inline-size}
[data-pt-project] [data-pt-status]{font-size:13px;color:var(--hwb-label);overflow-wrap:anywhere}
[data-pt-project] [data-pt-status]:not(:empty){margin-block:6px}
[data-pt-status] [data-pt=undo]{color:var(--hwb-link);margin-inline-start:5px}
.sac-pt-top{display:flex;align-items:center;gap:4px;margin-bottom:8px}
.sac-pt-top span{margin-inline-start:auto}
.sac-pt-top [aria-pressed=true]{color:var(--hwb-ink);font-weight:600;background:var(--hwb-wash)}
.sac-pt-top [aria-pressed=false]{color:var(--hwb-label)}
[data-project-task]{display:flex;align-items:center;gap:3px;min-width:0;
  padding:3px 3px 3px calc(var(--pt-depth)*min(18px,3cqw));border-radius:8px}
[data-project-task]:hover{background:var(--hwb-wash)}
[data-project-task] [data-pt]{padding:3px 5px;font-size:14px;min-height:30px;flex:none;color:var(--hwb-label)}
[data-project-task] [data-pt=drag]{cursor:grab;opacity:.68;user-select:none;width:22px;padding:0;font-size:18px;line-height:1}
.sac-project-row [data-project-task] [data-pt=toggle]:first-child{margin-inline-start:25px}
[data-project-task] [data-pt=fold],[data-project-task]>i{width:20px;padding:0;font-size:17px;flex:none}
[data-project-task] [data-pt=toggle]{display:grid;place-items:center;padding:0;width:28px;font-size:12px;
  color:var(--b3-theme-on-primary);isolation:isolate;position:relative}
[data-project-task] [data-pt=toggle]::before{content:"";width:16px;height:16px;position:absolute;z-index:-1;border-radius:50%;
  border:1.5px solid color-mix(in srgb,var(--hwb-project,var(--hwb-accent)) 76%,var(--hwb-ink))}
[data-project-task] [data-pt=toggle][aria-checked=false]{color:var(--hwb-ink)}
[data-project-task] [data-pt=toggle][aria-checked=true]::before{background:var(--hwb-project,var(--hwb-accent))}
[data-project-task] button[data-pt=edit]{display:block;text-align:start;min-width:0;flex:1;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap;padding:4px;color:var(--hwb-ink);font-size:14px;border:0;min-height:31px}
[data-project-task] [aria-checked=true]+[data-pt=edit]{text-decoration:line-through;color:var(--hwb-label)}
[data-project-task] [data-pt=date]{font-size:12px;font-variant-numeric:tabular-nums}
[data-project-task] [data-pt-late]{color:var(--b3-theme-error)}
[data-project-compose]{display:flex;gap:4px;align-items:center;margin-block:7px;flex-wrap:wrap}
[data-project-compose] input[name=title]{margin:0;flex:1 1 125px;min-width:0}
[data-project-compose] [type=submit],[data-pt=confirm]{padding:5px 12px;color:var(--b3-theme-on-primary);background:var(--hwb-accent)}
[data-project-compose] [data-pt-notebook]:not(:empty){width:100%;font-size:13px}
[data-pt-notebook] select{max-width:60%}
[data-pt-child],[data-pt-root]{display:none}
[data-pt-moving] [data-pt-child],[data-pt-moving=nested] [data-pt-root]{display:block;color:var(--hwb-link);font-size:12px;
  padding:6px;border-radius:6px;background:var(--hwb-soft)}
[data-pt-moving] [data-pt=date]{display:none}
[data-project-task][data-pt-drop=before]{box-shadow:0 -2px var(--hwb-accent)}
[data-project-task][data-pt-drop=after]{box-shadow:0 2px var(--hwb-accent)}
[data-pt-drop=child],[data-pt-drop=root]{outline:2px solid var(--hwb-accent)}
.sac-page-inner .sac-pt-confirm{border:1px solid var(--hwb-line);border-radius:16px;padding:20px;
  background:var(--hwb-paper);color:var(--hwb-ink);box-shadow:var(--hwb-raised);
  width:min(390px,92vw);max-height:85vh;overflow:auto;overflow-wrap:anywhere}
.sac-pt-confirm::backdrop{background:var(--b3-mask-background)}
.sac-pt-confirm footer{display:flex;gap:6px;justify-content:flex-end}
@container pt-list (max-width:395px){
  [data-project-task]{gap:0}
  [data-project-task] [data-pt=date]{max-width:32%;font-size:11px}
  [data-project-task] [data-pt=drag]{width:17px}
  .sac-project-row [data-project-task] [data-pt=toggle]:first-child{margin-inline-start:17px}
}
`;
