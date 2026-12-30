import {surfaceTokens} from './surface.ts';

export const calendarStyles=`
.hwb-calendar {
  ${surfaceTokens}
  --cal-green:var(--b3-card-success-color,#249568);
  --cal-orange:var(--b3-card-warning-color,#c37a25);
  --cal-inset:max(var(--cal-safe-top,0px),env(titlebar-area-height,0px),env(safe-area-inset-top,0px));
  --cal-height:calc(100dvh - var(--cal-inset));
  position:fixed;inset:var(--cal-inset) 0 0;width:min(790px,calc(100vw - 24px));max-width:none;max-height:calc(var(--cal-height) - 32px);
  border:1px solid var(--hwb-line);border-radius:20px;padding:0;margin:auto;box-sizing:border-box;overflow:auto;
  box-shadow:var(--b3-dialog-shadow,0 22px 72px color-mix(in srgb,var(--hwb-ink) 22%,transparent));
  font-variant-numeric:tabular-nums;overscroll-behavior:contain;container-type:inline-size;
}
dialog.hwb-calendar{-webkit-app-region:no-drag}
.hwb-calendar::backdrop{top:var(--cal-inset,0px);touch-action:none;background:var(--b3-mask-background,color-mix(in srgb,var(--hwb-ink) 16%,transparent))}
.hwb-calendar[data-inline]{
  position:relative;isolation:isolate;inset:auto;width:100%;height:100%;min-width:0;min-height:0;max-height:none;
  margin:0;border:0;border-radius:0;box-shadow:none
}
.hwb-calendar[data-inline] header{padding:16px clamp(14px,3cqw,34px);flex-wrap:wrap}
.hwb-calendar[data-inline] header strong{font-size:clamp(20px,2.5cqw,25px)}
.hwb-calendar[data-inline] :is([data-cal-group],[data-summary]){margin-block:0}
.hwb-calendar[data-inline] .cal-title{max-width:min(50cqw,28em)}
.hwb-calendar[data-inline] [data-record]{width:auto;min-height:0}
.hwb-calendar[data-inline] .cal-month,.hwb-calendar[data-inline] .cal-agenda{min-width:0}
.hwb-calendar *, .hwb-calendar button{box-sizing:border-box}
.hwb-calendar [hidden],.hwb-calendar footer:has([role=status]:empty){display:none!important}
.hwb-calendar button{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:30px;min-width:30px;margin:0;padding:3px 7px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.hwb-calendar button:hover{background:var(--hwb-wash)}
.hwb-calendar button:focus-visible{outline:2px solid var(--hwb-accent);outline-offset:-1px}
.hwb-calendar svg{width:16px;height:16px;flex-shrink:0}
.hwb-calendar header,.hwb-calendar footer,.hwb-calendar .cal-head{display:flex;align-items:center;gap:5px}
.hwb-calendar header{padding:12px 17px 12px 23px;border-bottom:1px solid var(--hwb-line)}
.hwb-calendar [data-month-overview]:empty{display:none}
.hwb-calendar .cal-title{display:flex;align-items:center;gap:8px;min-width:0;max-width:min(37cqw,20em)}
.hwb-calendar .cal-title strong{flex:none}
.hwb-calendar [data-cal-group],.hwb-calendar [data-task-group]{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;color:var(--hwb-label);font-size:13px}
.hwb-calendar [data-task-group]{margin-bottom:8px}
.hwb-calendar strong{font-size:17px;line-height:1.35;font-weight:640;letter-spacing:-.025em}
.hwb-calendar .cal-segment{display:inline-flex;align-items:center;gap:2px;background:var(--hwb-wash);border-radius:9px;padding:3px}
.hwb-calendar [data-cal=activity]{margin-left:10px;padding-inline:10px;font-size:13px;white-space:nowrap;color:var(--hwb-label);background:var(--hwb-wash)}
.hwb-calendar [data-cal=activity]:is(:hover,[aria-pressed=true]){color:var(--hwb-link);background:var(--hwb-soft)}
.hwb-calendar .cal-segment button{min-height:25px;padding:2px 12px;border-radius:6px;font-size:13px;color:var(--hwb-label)}
.hwb-calendar .cal-segment button[aria-pressed=true]{box-shadow:var(--hwb-raised);background:var(--hwb-paper);color:var(--hwb-ink);font-weight:600}
.hwb-calendar [data-summary]{flex:1;color:var(--hwb-label);margin-left:10px;font-size:12px}
.hwb-calendar [data-cal=settings]{margin-left:auto}
.hwb-calendar [data-cal=close]{font-size:22px;line-height:1;color:var(--hwb-label)}
.hwb-calendar [data-options],.hwb-calendar footer{padding:12px 24px;font-size:13px;color:var(--hwb-label);border-bottom:1px solid var(--hwb-line)}
.hwb-calendar [data-options] label{font-weight:500;color:var(--hwb-ink)}
.hwb-calendar [data-options] input{vertical-align:middle;margin:0 6px 0 0}
.hwb-calendar [data-options] p{margin:4px 0}
.hwb-calendar [data-cal=clear],.hwb-calendar [data-cal=confirm]{color:var(--b3-theme-error)}
.hwb-calendar footer{border:0;border-top:1px solid var(--hwb-line)}
.hwb-calendar .cal-body{display:grid;grid-template-columns:1fr 1.04fr}
.hwb-calendar .cal-month{padding:22px;background:color-mix(in srgb,var(--hwb-ink) 2%,var(--hwb-paper))}
.hwb-calendar .cal-head strong{margin-right:auto}
.hwb-calendar .cal-head{min-height:32px;font-size:13px}
.hwb-calendar [data-cal=add],.hwb-calendar [data-cal=today],.hwb-calendar [data-cal=retry]{color:var(--hwb-link);font-weight:560}
.hwb-calendar [data-cal=add]{background:var(--hwb-soft);padding:4px 9px}
.hwb-calendar .cal-week,.hwb-calendar .cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));text-align:center}
.hwb-calendar .cal-week{color:var(--hwb-label);font-size:12px;margin:15px 0 5px}
.hwb-calendar .cal-grid{row-gap:2px}
.hwb-calendar [data-date]{flex-direction:column;gap:3px;font-size:14px;min-width:0;padding:1px 0 2px;font-variant-numeric:tabular-nums}
.hwb-calendar [data-date] span{width:31px;height:31px;border-radius:50%;line-height:31px}
.hwb-calendar [data-date][aria-current] span{color:var(--hwb-link);background:var(--hwb-soft);font-weight:650}
.hwb-calendar [data-date][aria-pressed=true] span{background:var(--hwb-accent);color:var(--b3-theme-on-primary);font-weight:640}
.hwb-calendar [data-date]:focus-visible{outline:0}
.hwb-calendar [data-date]:focus-visible span{outline:1px solid var(--hwb-link);outline-offset:1px}
.hwb-calendar [data-date] small{height:5px;display:flex;align-items:center;gap:2px}
.hwb-calendar [data-dot]{background:var(--hwb-accent);width:5px;height:5px;border-radius:50%;flex-shrink:0}
.hwb-calendar [data-dot=document]{background:var(--cal-green)}
.hwb-calendar [data-dot=task]{background:var(--cal-orange)}
.hwb-calendar .cal-legend{display:flex;gap:9px;justify-content:center;border-top:1px solid var(--hwb-line);padding-top:10px;margin-top:15px;font-size:12px}
.hwb-calendar .cal-legend [aria-pressed=false]{color:var(--hwb-label);text-decoration:line-through}
.hwb-calendar .cal-legend [aria-pressed=false] i{background:transparent;border:1px solid currentColor}
.hwb-calendar .cal-legend i,.hwb-calendar h3 i{height:7px;width:7px}
.hwb-calendar .cal-agenda{padding:22px 23px;border-left:1px solid var(--hwb-line);min-width:0}
.hwb-calendar [data-stats]{font-size:13px;color:var(--hwb-label);margin:4px 0 12px}
.hwb-calendar [data-items]{max-height:min(380px,54vh);overflow:auto;overscroll-behavior:contain}
.hwb-calendar h3{font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px;margin:10px 0 3px}
.hwb-calendar [data-item]{text-align:left;padding:7px 8px;gap:10px;width:100%;justify-content:start}
.hwb-calendar [data-item] span{flex:1;display:grid;min-width:0;gap:2px}
.hwb-calendar [data-item] b{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-weight:500}
.hwb-calendar [data-item] small,.hwb-calendar h3 small,.hwb-calendar [data-item] svg{color:var(--hwb-label);font-size:12px}
.hwb-calendar [data-item][data-project-color] svg:first-child{color:var(--hwb-project)}
.hwb-calendar [data-item] svg:last-child{width:14px}
.hwb-calendar .cal-linked{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center}
.hwb-calendar .cal-linked [data-source]{font-size:12px;color:var(--hwb-link)}
.hwb-calendar [data-done] b{text-decoration:line-through;color:var(--hwb-label)}
.hwb-calendar .cal-empty{display:grid;justify-items:center;gap:6px;text-align:center;padding:70px 16px}
.hwb-calendar .cal-empty small{max-width:19em;font-size:13px;color:var(--hwb-label)}
@container (max-width:660px){
  .hwb-calendar .cal-body{grid-template-columns:1fr}
  .hwb-calendar .cal-agenda{border-left:0;border-top:1px solid var(--hwb-line)}
  .hwb-calendar .cal-month,.hwb-calendar .cal-agenda{padding:14px}
  .hwb-calendar .cal-empty{padding:18px 8px}
  .hwb-calendar .cal-grid{row-gap:0}
  .hwb-calendar [data-date]{gap:1px}
  .hwb-calendar header{padding:9px 12px}
  .hwb-calendar strong{font-size:15px}
  .hwb-calendar [data-summary]{margin:0 5px;line-height:1.35}
  .hwb-calendar .cal-legend{padding-top:6px;margin-top:8px}
  .hwb-calendar .cal-head{gap:0}
  .hwb-calendar [data-items]{max-height:none}
}
@container (max-width:530px){
  .hwb-calendar header{display:grid;grid-template-columns:auto 1fr auto auto;gap:0}
  .hwb-calendar [data-cal=activity]{justify-self:start;margin-left:6px}
  .hwb-calendar [data-summary]{grid-column:1/-1;grid-row:2;margin:0}
  .hwb-calendar [data-cal=settings]{grid-area:1/3}
  .hwb-calendar [data-cal=close]{grid-area:1/4}
  .hwb-calendar[data-inline] header{display:flex;padding:8px 12px;gap:5px}
  .hwb-calendar[data-inline] [data-summary]{flex:1 0 100%;order:1}
  .hwb-calendar[data-inline] [data-cal=activity]{margin-left:auto}
  .hwb-calendar[data-inline] .cal-title{max-width:calc(100% - 100px)}
}
@container (max-width:280px){
  .hwb-calendar[data-inline] .cal-head,.hwb-calendar[data-inline] .cal-legend{flex-wrap:wrap;gap:2px}
  .hwb-calendar[data-inline] .cal-month,.hwb-calendar[data-inline] .cal-agenda{padding:7px}
  .hwb-calendar[data-inline] [data-date] span{width:24px;height:24px;line-height:24px;font-size:12px}
  .hwb-calendar[data-inline] .cal-head strong{font-size:13px}
}
`;
