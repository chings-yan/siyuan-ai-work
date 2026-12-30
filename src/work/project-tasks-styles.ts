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
[data-project-progress]{
  display:flex;flex:none;align-items:center;justify-content:space-between;gap:8px;
  width:108px;padding-inline-end:6px;color:var(--hwb-ink);font-size:13px;font-weight:550;
  font-variant-numeric:tabular-nums;white-space:nowrap
}
[data-project-progress]::before{
  content:"";width:54px;height:5px;border-radius:4px;
  background:linear-gradient(to right,var(--hwb-project,var(--hwb-accent)) var(--pt-percent,0%),
    var(--hwb-line) var(--pt-percent,0%))
}
/* Recent projects only need the progress column, not the group/status controls. */
.sac-resume-list [data-work-card].sac-project-row{
  grid-template-columns:32px minmax(0,1fr) 108px auto 164px
}
.sac-resume-list .sac-project-row>[data-page-action=detail]{grid-area:1/2;min-width:0}
.sac-resume-list .sac-project-row>[data-page-action=detail] span{max-width:36%}
.sac-resume-list .sac-project-row>[data-project-progress]{grid-area:1/3}
.sac-resume-list .sac-project-row>.sac-project-tasks{grid-area:1/4}
@container work-list (max-width:900px){
  .sac-resume-list [data-work-card].sac-project-row{grid-template-columns:32px minmax(0,1fr) 44px auto 164px}
  [data-project-progress]{width:44px;justify-content:flex-end}
  [data-project-progress]::before{display:none}
}
@container work-list (max-width:495px){
  .sac-project-row .sac-project-entry{display:grid;grid-template-columns:auto minmax(0,1fr)}
  .sac-project-row .sac-project-entry .sac-card-entry{grid-column:2;min-height:30px;padding-block:2px}
  .sac-project-entry [data-project-progress]{grid-column:2;width:auto;justify-content:flex-start;padding-inline-start:8px}
  .sac-project-entry [data-project-progress]::before{display:block;width:clamp(24px,12cqw,50px)}
}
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
.sac-project-row [data-pt=preview]{font-size:13px;font-weight:500;padding:3px 7px;color:var(--hwb-link)}
.sac-pt-empty{display:none}
[data-pt-status]:empty~.sac-pt-empty{
  display:block;color:var(--hwb-label);font-size:13px;padding:4px 6px
}
@container work-list (max-width:755px){
  .sac-page-inner [data-work-card].sac-project-row{grid-template-columns:32px minmax(0,1fr) 164px;gap:4px 6px}
  .sac-resume-list [data-work-card].sac-project-row{grid-template-columns:32px minmax(0,1fr) 114px 44px}
  .sac-resume-list .sac-project-row>[data-page-action=detail]{grid-column:2/4}
  .sac-resume-list .sac-project-row>[data-project-progress]{grid-column:4}
  .sac-resume-list .sac-project-row>.sac-project-files{grid-area:2/3/3/5}
  .sac-resume-list .sac-project-row>.sac-project-tasks{grid-area:2/1/3/3}
  .sac-project-row>.sac-work-row-tools{grid-area:1/3}
  .sac-project-row>.sac-project-tasks{grid-area:2/1/3/3}
  .sac-project-files{grid-area:2/3}
  .sac-project-row>[data-project-summary]{grid-column:1/-1;margin-inline-start:8px;padding-inline-start:5px}
}
@container work-list (max-width:420px){
  .sac-page-inner [data-work-card].sac-project-row{grid-template-columns:30px minmax(0,1fr) 136px;column-gap:3px}
  .sac-resume-list [data-work-card].sac-project-row{grid-template-columns:30px minmax(0,1fr) 89px 44px}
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
[data-pt-status] [data-page-action=review-open]{color:var(--hwb-link);font-size:13px;background:var(--hwb-soft);padding:4px 8px;border-radius:7px;margin-inline-end:6px}
[data-pt-status] [data-pt=undo]{color:var(--hwb-link);margin-inline-start:5px}
.sac-pt-top{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-bottom:8px}
.sac-pt-top span{display:flex}
.sac-pt-top [data-project-progress]{width:auto;font-size:13px}
.sac-pt-top [data-page-action=todos]{margin-inline-start:auto}
.sac-project-row [data-pt=preview]::before{content:'›';display:inline-block;margin-right:6px;line-height:1;font-size:16px}
.sac-project-row [data-pt=preview][aria-expanded=true]::before{transform:rotate(90deg)}
.sac-pt-pages{display:inline-flex;align-items:center;gap:6px;color:var(--hwb-label);font-size:12px}
.sac-add-modes{display:flex;gap:3px;width:fit-content;background:var(--hwb-wash);border-radius:10px;padding:3px;margin:6px 0 14px}
:is(.sac-page-inner,.sac-daily-dialog) .sac-add-modes button{color:var(--hwb-label);background:transparent;line-height:1.4;padding:5px 10px;border-radius:7px;font-size:13px}
:is(.sac-page-inner,.sac-daily-dialog) .sac-add-modes button[aria-pressed=true]{color:var(--hwb-ink);font-weight:600;background:var(--hwb-paper);box-shadow:0 1px 3px var(--hwb-line)}
[data-project-composer] [hidden]{display:none!important}
[data-pt-inbox] p{color:var(--hwb-label);font-size:13px;margin:4px 0}
[data-pt-inbox] footer{display:flex;justify-content:end;padding:8px 0}
[data-pt-inbox] input[type=search]{width:100%;box-sizing:border-box;margin:6px 0}
[data-pt-inbox] [data-pt-options]{max-height:42vh;overflow:auto;overscroll-behavior:contain}
[data-pt-inbox] [data-pt-candidate]{display:flex;align-items:center;gap:8px;width:100%;text-align:start}
[data-pt-candidate] span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--hwb-ink)}
[data-pt-candidate] small{display:block;white-space:normal;overflow-wrap:anywhere;color:var(--hwb-label)}
[data-pt-candidate] b{flex:none;color:var(--hwb-link)}
.sac-pt-top [aria-pressed=true]{color:var(--hwb-ink);font-weight:600;background:var(--hwb-wash)}
.sac-pt-top [aria-pressed=false]{color:var(--hwb-label)}
[data-project-task]{display:flex;align-items:center;gap:3px;min-width:0;
  padding:3px 3px 3px calc(var(--pt-depth)*min(18px,3cqw));border-radius:8px}
[data-project-task]:hover{background:var(--hwb-wash)}
[data-project-task][data-pt-nested]::before{content:"";flex:none;box-sizing:border-box;width:10px;height:11px;
  margin-inline-start:-13px;margin-block-end:8px;border-inline-start:1px solid var(--hwb-label);
  border-bottom:1px solid var(--hwb-label);border-end-start-radius:4px;opacity:.6}
[data-project-task] [data-pt]{padding:3px 5px;font-size:14px;min-height:30px;flex:none;color:var(--hwb-label)}
[data-project-task] [data-pt=drag]{cursor:grab;opacity:.68;user-select:none;width:22px;padding:0;font-size:18px;line-height:1}
.sac-project-row [data-project-task] [data-pt=toggle]:first-child{margin-inline-start:25px}
[data-project-task] [data-pt=fold],[data-project-task]>i{width:20px;padding:0;font-size:17px;flex:none}
[data-project-task] [data-pt=toggle]{display:grid;place-items:center;padding:0;width:28px;font-size:12px;
  color:var(--hwb-ink);isolation:isolate;position:relative}
[data-project-task] [data-pt=toggle]::before{content:"";width:16px;height:16px;position:absolute;z-index:-1;border-radius:50%;
  border:1.5px solid color-mix(in srgb,var(--hwb-task,var(--hwb-project,var(--hwb-accent))) 76%,var(--hwb-ink))}
[data-project-task] [data-pt=toggle][aria-checked=false]{color:var(--hwb-ink)}
[data-project-task] [data-pt=toggle][aria-checked=true]::before{background:color-mix(in srgb,var(--hwb-task,var(--hwb-project,var(--hwb-accent))) 38%,var(--hwb-paper))}
[data-project-task] button[data-pt=edit]{display:block;text-align:start;min-width:0;flex:1;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap;padding:4px;color:var(--hwb-ink);font-size:14px;border:0;min-height:31px}
[data-project-task] [aria-checked=true]+[data-pt=edit]{text-decoration:line-through;color:var(--hwb-label)}
[data-project-task] [data-pt-tag]{max-width:16%;white-space:nowrap;text-overflow:ellipsis;overflow:hidden;color:var(--hwb-label);font-size:12px}
[data-project-task] [data-pt=quick-child]{font-size:12px;color:var(--hwb-link);white-space:nowrap}
@media(hover:hover) and (pointer:fine){
  [data-project-task]:not(:hover,:focus-within) [data-pt=quick-child]:not([data-has-children]){opacity:0}
}
@container pt-list (max-width:680px){
  [data-project-task] [data-pt-tag]{display:none}
  [data-project-task] [data-pt=quick-child]{font-size:0}
  [data-project-task] [data-pt=quick-child]::before{content:'＋';font-size:16px}
}
[data-project-task] [data-pt=children][aria-expanded]::before{content:'›';display:inline-block;margin-inline-end:5px}
[data-project-task] [data-pt=children][aria-expanded=true]::before{transform:rotate(90deg)}
[data-project-task] [data-pt=children]{color:var(--hwb-link);font-size:12px;white-space:nowrap;min-height:25px;background:var(--hwb-wash);border-radius:7px}
[data-project-task] [data-pt=date]{max-width:48%;white-space:normal;overflow-wrap:anywhere;font-size:12px;font-variant-numeric:tabular-nums}
[data-project-task] [data-pt-late]{color:var(--b3-theme-error)}
[data-project-task] select[data-pt-state]{
  flex:none;box-sizing:border-box;min-height:28px;min-width:74px;max-width:96px;padding:2px 6px;
  border:0;border-radius:7px;background:var(--hwb-wash);color:var(--hwb-ink);font:inherit;font-size:12px;cursor:pointer}
[data-project-task] select[data-pt-state=active]{background:color-mix(in srgb,var(--hwb-task,var(--hwb-project,var(--hwb-accent))) 15%,var(--hwb-paper));font-weight:600}
[data-project-task] select[data-pt-state=done]{color:var(--hwb-label)}
[data-work-card][data-pt-drop=project]{outline:2px solid var(--hwb-project,var(--hwb-accent));outline-offset:-2px;
  border-radius:9px;background:color-mix(in srgb,var(--hwb-project,var(--hwb-accent)) 6%,transparent)}
@container pt-list (max-width:435px){
  [data-project-task]:has([data-pt-state]){flex-wrap:wrap}
  [data-project-task]:has([data-pt-state]) [data-pt=date]{order:1;flex-basis:100%;max-width:100%;min-height:22px;
    text-align:start;padding-inline-start:min(52px,12cqw);display:block}
}
/* A folded project stays folded until its first new task has been saved. */
.sac-page-inner [data-project-summary][data-pt-peek]{display:contents}
[data-pt-peek] [data-pt-wrap],[data-pt-peek] [data-pt-form]{display:contents}
[data-pt-peek]>:not([data-pt-wrap]),[data-pt-peek] [data-pt-wrap]>:not([data-pt-form]){display:none}
.sac-page-inner dialog[data-project-composer]{
  position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;width:min(510px,calc(100vw - 24px));height:fit-content;
  box-sizing:border-box;max-height:calc(100dvh - var(--sac-safe-top,0px) - 24px);overflow:auto;overscroll-behavior:contain;
  padding:0 clamp(12px,4vw,22px);background:var(--hwb-paper);color:var(--hwb-ink);font:inherit;text-align:start;
  border:1px solid var(--hwb-line);border-radius:17px;box-shadow:var(--hwb-raised);-webkit-app-region:no-drag;container:pt-list / inline-size
}
[data-project-composer]::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--hwb-ink) 18%,transparent))}
.sac-compose-head{display:flex;gap:10px;align-items:center;padding:12px 0;position:sticky;top:0;background:var(--hwb-paper);z-index:1}
.sac-compose-head strong{font-size:17px;flex:none}
.sac-compose-head span{color:var(--hwb-label);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
.sac-compose-head [data-pt=dismiss-add]{margin-left:auto;flex:none;color:var(--hwb-label);display:grid;place-items:center;height:30px;width:30px;padding:0}
[data-project-compose]{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end;gap:10px;margin:0;min-width:0}
[data-project-compose] .sac-pt-title,[data-project-compose] .sac-pt-actions,[data-compose-status]{grid-column:1/-1}
[data-compose-status]{font-size:13px;color:var(--hwb-label);order:1}
[data-compose-status]:empty{display:none}
[data-project-compose]>label{display:grid;min-width:0;gap:4px;color:var(--hwb-label);font-size:12px}
[data-project-compose]>label>input{margin:0;min-width:0;color:var(--hwb-ink);font-variant-numeric:tabular-nums}
[data-project-compose]>label>input:not([name=title]){padding-inline:6px}
[data-project-compose] .sac-pt-actions{display:flex;align-items:center;justify-content:flex-end;gap:6px;min-height:34px;padding:12px 0;border-top:1px solid var(--hwb-line);order:2}
[data-project-compose] :is([data-pt-notebook],[data-midnight]){grid-column:1/-1;order:1;font-size:13px}
[data-project-compose] [data-pt-notebook]:empty{display:none}
[data-project-compose] [type=submit],[data-pt=confirm]{padding:5px 12px;color:var(--b3-theme-on-primary);background:var(--hwb-accent)}
[data-pt-notebook] select{max-width:60%}
@container pt-list (max-width:305px){
  [data-project-compose]>label:has([type=date]){grid-column:1/-1}
}
@container pt-list (max-width:250px){
  [data-project-compose]{grid-template-columns:minmax(0,1fr)}
}
[data-pt-child],[data-pt-root]{display:none}
[data-pt-moving] [data-pt-child],[data-pt-moving=nested] [data-pt-root]{display:block;color:var(--hwb-link);font-size:12px;
  padding:6px;border-radius:6px;background:var(--hwb-soft)}
[data-pt-moving] :is([data-pt=date],[data-pt-state]){display:none}
[data-project-task]:is([data-pt-drop=before],[data-pt-drop=after]) [data-pt=drag]{
  position:relative
}
[data-project-task]:is([data-pt-drop=before],[data-pt-drop=after]) [data-pt=drag]::after{
  content:"同级排序";pointer-events:none;position:absolute;inset-inline-start:0;top:-14px;
  padding:2px 5px;background:var(--hwb-ink);color:var(--hwb-paper);font-size:11px;white-space:nowrap;border-radius:4px
}
[data-project-task][data-pt-drop=after] [data-pt=drag]::after{top:auto;bottom:-14px}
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
  [data-project-task] [data-pt=date]{max-width:43%;font-size:11px;overflow-wrap:anywhere}
  [data-project-task] [data-pt=drag]{width:17px}
  .sac-project-row [data-project-task] [data-pt=toggle]:first-child{margin-inline-start:17px}
}
`;
