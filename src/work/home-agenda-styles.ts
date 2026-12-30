import {barStyles,eventStyles} from './calendar-bars.ts';
import {taskLabels} from '../todos/labels.ts';
import {dragLabelStyles} from './calendar-drag.ts';
import {overviewStyles} from './calendar-overview.ts';
export const agendaStyles=`
${overviewStyles('[data-home-calendar]')}
${dragLabelStyles('[data-home-calendar]')}
[data-home-calendar] [data-month-overview]{margin-top:10px}
@container work-list (max-width:420px){
  [data-home-calendar] [data-month-overview] i{display:none}
}
[data-home-calendar] .hc-head [data-color-settings]{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;font-size:12px;color:var(--hwb-label);padding:5px}
@container work-list (max-width:840px){[data-home-calendar] [data-color-settings] span{display:none}}
@container work-list (max-width:640px){[data-home-calendar] [data-color-settings]{order:1}}
[data-home-calendar] .hc-actions{display:flex;align-items:center;gap:6px}
[data-home-calendar] .hc-actions button{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
[data-home-calendar] .hc-actions [data-agenda-action=new]{padding-inline:11px;background:var(--hwb-accent);color:var(--b3-theme-on-primary);font-weight:550;min-height:31px}
[data-home-calendar] .hc-actions [data-agenda-action=new]:enabled:hover{background:color-mix(in srgb,var(--hwb-accent) 90%,var(--hwb-ink));color:var(--b3-theme-on-primary)}
[data-home-calendar] .hc-actions [data-trend-action=expand]{min-width:30px;min-height:30px;justify-content:center}
[data-home-calendar] .hc-switcher{display:flex;align-items:center;flex-wrap:wrap;gap:7px;min-width:0}
[data-home-calendar] .hc-switcher [data-calendar-mode=heat]{
  display:inline-flex;align-items:center;gap:6px;min-height:31px;padding-inline:10px;white-space:nowrap;border-radius:9px;font-weight:550;
  background:var(--hwb-soft);color:color-mix(in srgb,var(--hwb-link) 56%,var(--hwb-ink))}
[data-home-calendar] .hc-switcher [data-calendar-mode=heat] svg{color:var(--hwb-link)}
[data-home-calendar] .hc-switcher [data-calendar-mode=heat]:hover{background:color-mix(in srgb,var(--hwb-accent) 20%,var(--hwb-paper))}
[data-home-calendar] .hc-head .hc-date{white-space:nowrap}
[data-home-calendar][data-folded] .hc-actions{margin-inline-start:auto}

[data-home-calendar] [data-agenda-category]{max-width:min(132px,29cqw);font-size:12px;color:var(--hwb-label);text-overflow:ellipsis;padding:4px 6px}
[data-home-calendar] [data-agenda-category][data-filtered]{background:var(--hwb-soft);color:var(--hwb-link)}
[data-home-calendar] [data-event] small{color:var(--hwb-label);font-size:11px;line-height:1.4;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0}
[data-home-calendar] .ha-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));margin-top:14px}
[data-home-calendar] .ha-days [data-month-day]{position:relative;min-width:0;display:flex;flex-direction:column;padding:0 5px}
[data-home-calendar] .ha-days [data-month-day]+[data-month-day]{border-inline-start:1px solid var(--hwb-line)}
[data-home-calendar] [data-agenda-date]{display:flex;align-items:center;justify-content:center;gap:7px;padding:4px;min-height:32px;font-size:12px;color:var(--hwb-label)}
[data-home-calendar] [data-agenda-date] b{display:grid;place-items:center;min-width:26px;height:26px;border-radius:50%;font-size:15px;font-weight:580;color:var(--hwb-ink)}
[data-home-calendar] [data-selected] [data-agenda-date]{color:var(--hwb-link);font-weight:600;background:var(--hwb-soft)}
[data-home-calendar] [data-selected] [data-agenda-date] b{color:inherit}
[data-home-calendar] [data-today] [data-agenda-date] b{background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
[data-home-calendar] .ha-slots{display:flex;flex:1;flex-direction:column;gap:4px;min-height:53px;padding-top:6px;cursor:cell}
[data-home-calendar] .ha-slots button{width:100%;padding:2px 6px;border-radius:6px;font-size:12px;min-height:24px}
[data-home-calendar] .ha-days:not(.ha-month) .ha-slots [data-event]:not([data-timed])+[data-timed]{margin-block-start:6px}
[data-home-calendar] .ha-slots [data-event]{
  --marker:var(--hwb-link);position:relative;display:grid;gap:1px;justify-items:start;padding:4px 7px 5px 9px;text-align:start;
  color:var(--hwb-ink);background:color-mix(in srgb,var(--marker) 8%,var(--hwb-paper));cursor:grab;touch-action:none;user-select:none;
}
[data-home-calendar] [data-event]:before{content:'';position:absolute;inset:6px auto 6px 3px;width:2px;border-radius:2px;background:color-mix(in srgb,var(--marker) 86%,var(--hwb-ink))}
[data-home-calendar] .ha-slots [data-important]{--marker:color-mix(in srgb,var(--b3-card-warning-color,var(--hwb-label)) 88%,var(--hwb-ink))}
[data-home-calendar] .ha-slots [data-finished]{--marker:var(--hwb-label);background:var(--hwb-wash);color:var(--hwb-label)}
[data-home-calendar] .ha-slots [data-task-color]{--marker:var(--hwb-task,var(--hwb-project,var(--hwb-label)))}
[data-home-calendar] .ha-slots [data-task-color]:not([data-finished]){background:color-mix(in srgb,var(--marker) 13%,var(--hwb-paper))}
[data-home-calendar] [data-important] b::before{content:"★ ";font-size:.85em}
[data-home-calendar] [data-finished] b{text-decoration:line-through}
[data-home-calendar] [data-event] :is(b,time){min-width:0;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-home-calendar] [data-event] b{font-size:13px;font-weight:550}
[data-home-calendar] [data-event] time{font-size:11px;font-weight:500;color:color-mix(in srgb,var(--marker) 40%,var(--hwb-ink))}
[data-home-calendar] .ha-slots [data-event]:hover{background:color-mix(in srgb,var(--marker) 16%,var(--hwb-paper))}
[data-home-calendar] [data-agenda-action=add]{opacity:0;font-size:17px;line-height:1.25;flex:1}
[data-home-calendar] [data-month-day]:hover [data-agenda-action=add],[data-home-calendar] [data-agenda-action=add]:focus-visible{opacity:1}
.sac-home-main [data-dragging]{opacity:.38;cursor:grabbing}
.sac-home-main:has([data-agenda-body]) [data-agenda-source]{cursor:grab;touch-action:none}
[data-home-calendar] .ha-note{display:flex;align-items:center;justify-content:center;gap:6px;color:var(--hwb-label);font-size:12px}
[data-home-calendar] .ha-note:not(:has(span:empty)){padding-top:6px}
[data-home-calendar] .ha-note button{min-height:24px;padding-block:1px}
[data-home-calendar] .hc-head .hc-views button{min-width:36px;padding-inline:10px}
[data-home-calendar] [data-agenda-body] .hc-weekdays{margin:13px 0 6px;gap:0}
[data-home-calendar] .ha-month{margin:0}
[data-home-calendar] .plan-gap{display:none}
[data-home-calendar] .ha-month>[data-month-day]{border-top:1px solid var(--hwb-line);min-height:65px;padding:3px 4px 4px;gap:2px}
[data-home-calendar] .ha-month>[data-month-day]:first-child{grid-column-start:var(--first)}
[data-home-calendar] .ha-month>[data-month-day]+[data-month-day]{border-inline-start:none}
[data-home-calendar] .ha-month [data-agenda-date]{min-height:26px;padding:0}
[data-home-calendar] .ha-month [data-agenda-date] b{font-size:13px;min-width:24px;height:24px}
[data-home-calendar] .ha-month .ha-slots{padding:0;gap:2px;min-height:25px}
@container work-list (min-width:745.01px){
  ${barStyles('[data-home-calendar] .ha-month .ha-slots','8px')}
  [data-home-calendar] .ha-month .ha-slots .plan-gap{display:block;height:24px}
  [data-home-calendar] .ha-month .ha-slots [data-event]{grid-template-columns:auto minmax(0,1fr);gap:4px;align-items:center;padding:2px 4px 2px 8px}
  [data-home-calendar] .ha-month [data-event] b{font-size:12px}
  [data-home-calendar] .ha-month .ha-slots:has([data-span],[data-tail]) [data-event]{height:24px}
  [data-home-calendar] .ha-month [data-event] :is(small,time span,time[data-range]){display:none}
  [data-home-calendar] .ha-month [data-event] time[data-range]+b{grid-column:1/-1}
  [data-home-calendar] .ha-month .ha-slots [data-agenda-action=add]{position:absolute;top:4px;inset-inline-end:4px;width:24px;padding:0;font-size:17px;color:var(--hwb-link)}
  [data-home-calendar] .ha-month [data-agenda-action=day]{width:fit-content;max-width:100%;overflow-wrap:anywhere;font-size:11px;color:var(--hwb-link)}
}
@container work-list (max-width:915px){
  [data-home-calendar] .hc-head{gap:6px}
  [data-home-calendar] .hc-head .hc-actions{margin-inline-start:auto}
  [data-home-calendar] .hc-head .hc-date{order:2;width:100%;justify-content:center}
  [data-home-calendar] .ha-days{margin-top:6px}
}
@container work-list (max-width:745px){
  [data-home-calendar] .ha-days [data-month-day]{display:contents}
  [data-home-calendar] [data-event] :is([data-trim-start],[data-trim-end]){display:none}
  [data-home-calendar] .ha-days [data-agenda-date]{position:relative;flex-direction:column;grid-row:1;gap:0;padding:3px 0 9px;margin:1px;font-size:11px}
  [data-home-calendar] [data-agenda-date][data-occupied]:after{content:'';position:absolute;bottom:4px;width:4px;height:4px;background:var(--hwb-link);border-radius:50%}
  [data-home-calendar] .ha-slots{grid-row:2;grid-column:1/-1;min-height:38px}
  [data-home-calendar] [data-month-day]:not([data-selected]) .ha-slots{display:none}
  [data-home-calendar] .ha-days{position:relative}
  [data-home-calendar] .ha-days .plan-ghost{top:100%!important;height:0!important}
  [data-home-calendar] .ha-days .plan-ghost span{inset:auto auto 0 0}
  [data-home-calendar] [data-drop] [data-agenda-date]{background:var(--hwb-soft);outline:2px solid var(--hwb-link)}
  [data-home-calendar] .ha-slots [data-event]{grid-template-columns:85px minmax(0,1fr);align-items:center;gap:6px;padding:7px 6px 7px 12px}
  [data-home-calendar] .ha-slots [data-event]:has(small){grid-template-columns:85px minmax(0,1fr) fit-content(26%)}
  [data-home-calendar] .ha-slots [data-agenda-action=add]{opacity:1;background:var(--hwb-wash)}
  [data-home-calendar] [data-agenda-action=add]:after{content:" ${taskLabels.create}"}
}
@container work-list (max-width:745px){
  [data-home-calendar] .ha-month [data-month-day] [data-agenda-date]{grid-row:auto;padding-block:2px 9px}
  [data-home-calendar] .ha-month>[data-month-day]:first-child [data-agenda-date]{grid-column-start:var(--first)}
  [data-home-calendar] .ha-month [data-month-day] .ha-slots{grid-row:7;min-height:38px;padding-top:6px;gap:4px}
}
@container work-list (max-width:640px){
  [data-home-calendar] .hc-head [data-agenda-category]{order:1}
  [data-home-calendar] .hc-head:has([data-agenda-category]:not([hidden])) .hc-date{width:auto;flex:1 0 max-content;max-width:100%;flex-wrap:wrap}
}
@container work-list (max-width:455px){
  [data-home-calendar] .hc-head [data-agenda-category]{max-width:min(110px,32cqw)}
}
@container work-list (max-width:325px){
  [data-home-calendar] .hc-head [data-agenda-category]{order:3;margin-inline:auto;max-width:80%}
  [data-home-calendar] .hc-head:has([data-agenda-category]:not([hidden])) .hc-date{width:100%;flex:auto}
}
@container work-list (max-width:550px){
  [data-home-calendar] .hc-head .hc-actions{gap:2px}
  [data-home-calendar] .hc-switcher{gap:5px}
  [data-home-calendar] .hc-switcher [data-calendar-mode=heat]{font-size:13px;padding-inline:7px;gap:4px}
  [data-home-calendar] .hc-head button{padding-inline:6px}
  [data-home-calendar] .hc-head .hc-tabs button{padding-inline:8px}
  [data-home-calendar] .ha-note{text-align:center}
}
@container work-list (max-width:430px){
  [data-home-calendar] .hc-actions [data-agenda-action=new]{font-size:0;gap:0;padding-inline:7px}
}
@container work-list (max-width:366px){
  [data-home-calendar] .hc-head h2{font-size:21px}
  [data-home-calendar] .hc-switcher [data-calendar-mode=heat]{padding-inline:5px}
  [data-home-calendar] .hc-head .hc-tabs button{padding-inline:6px;min-width:28px}
  [data-home-calendar] .hc-head .hc-date b{font-size:12px}
}
[data-home-calendar] .ha-day{grid-template-columns:minmax(0,1fr);margin-top:9px}
[data-home-calendar] .ha-day [data-month-day] [data-agenda-date]{flex-direction:row;justify-content:start;min-height:24px;padding:2px;background:none;color:var(--hwb-label);font-weight:500}
[data-home-calendar] .ha-day [data-agenda-date]::after{display:none}
[data-home-calendar] .ha-day .ha-slots [data-event]{grid-template-columns:78px minmax(0,1fr);align-items:center;gap:6px;padding:7px 10px 7px 12px}
[data-home-calendar] .ha-day .ha-slots [data-event]:has(small){grid-template-columns:78px minmax(0,1fr) fit-content(30%)}
[data-home-calendar] .ha-day .ha-slots [data-agenda-action=add]{opacity:1;background:var(--hwb-wash)}
[data-home-calendar] .ha-day [data-agenda-action=add]:after{content:" ${taskLabels.create}"}
[data-home-calendar] .ha-slots button[data-daily-note]{display:flex;align-items:center;justify-content:center;gap:4px;padding:1px 3px;color:var(--hwb-link)}
[data-home-calendar] [data-daily-note] svg{width:15px;height:15px}
@container work-list (min-width:745.01px){
  [data-home-calendar] .ha-slots button[data-daily-note]{position:absolute;inset-block-start:4px;inset-inline-start:4px;width:24px}
  [data-home-calendar] .ha-month .ha-slots button[data-daily-note]{inset-inline-start:calc(50% - 40px)}
  [data-home-calendar] .ha-day [data-month-day]:has([data-daily-note]) [data-agenda-date]{padding-inline-start:30px}
}
@container work-list (max-width:745px){
  [data-home-calendar] [data-agenda-date][data-has-note]::before{content:'';position:absolute;top:3px;right:2px;width:6px;height:8px;border:1px solid var(--hwb-link);border-radius:2px}
  [data-home-calendar] .ha-slots button[data-daily-note]::after{content:'打开当天笔记'}
}
@media(hover:none){
  [data-home-calendar] .ha-slots [data-agenda-action=add]{opacity:1}
}
@media(forced-colors:active){
  [data-home-calendar] [data-event]{border:1px solid ButtonText}
}
${eventStyles('[data-home-calendar]')}
[data-home-calendar] [data-event]{font:inherit;font-size:12px;min-height:23px;min-width:0}
@container work-list (min-width:745.01px){
  [data-home-calendar] .ha-month [data-event]:not([data-timed]) time{display:none}
  [data-home-calendar] .ha-month [data-event]:not([data-timed]) b{grid-column:1/-1}
}
`;
