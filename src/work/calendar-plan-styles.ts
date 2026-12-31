import {documentCss} from '../todos/document-picker.ts';
import {barStyles,eventStyles} from './calendar-bars.ts';
import {reviewStyles} from './schedule-review.ts';
import {dependencyCss} from '../todos/dependency-picker.ts';
import {timeFieldCss} from '../todos/time-fields.ts';
import {dragLabelStyles} from './calendar-drag.ts';
import {overviewStyles} from './calendar-overview.ts';

export const planStyles=`
${reviewStyles}
${overviewStyles('.hwb-calendar')}
.hwb-calendar [data-month-overview]{margin-inline:12px auto}
@container (max-width:660px){
 .hwb-calendar[data-planning] header{flex-wrap:wrap}
 .hwb-calendar [data-month-overview]{order:1;flex:1 0 100%;grid-column:1/-1;grid-row:2;margin:4px 0 0;gap:6px}
 .hwb-calendar [data-month-overview] i{display:none}
}
${timeFieldCss('.hwb-calendar .plan-editor')}
${dependencyCss('.hwb-calendar .plan-editor')}
.hwb-calendar[data-planning]{
  width:min(1080px,calc(100vw - 24px));height:min(824px,calc(var(--cal-height) - 34px));overflow:hidden;
  --plan-hour:64px;--plan-gutter:56px;--plan-rule:1px solid var(--hwb-line)
}
.hwb-calendar[data-planning][open]{display:flex;flex-direction:column}
.hwb-calendar[data-inline][data-planning]{display:flex;flex-direction:column;width:100%;height:100%}
.hwb-calendar[data-inline][data-planning] header{padding-block:14px}
.hwb-calendar[data-inline][data-planning] [data-cal=activity]{margin-inline-start:auto}
.hwb-calendar[data-inline] .plan-surface{overflow:auto}
.hwb-calendar[data-inline] .plan-surface>.plan-board{min-height:132px}
.hwb-calendar[data-inline] .plan-nav{min-width:0}
.hwb-calendar[data-inline] .plan-nav strong{min-width:0;text-align:center;overflow-wrap:anywhere}
.hwb-calendar[data-inline] .plan-nav button{flex:none}
.hwb-calendar[data-inline] .plan-editor input[type=checkbox]{min-height:0;width:auto;margin:0}
.hwb-calendar[data-planning] header{padding-block:10px}
.hwb-calendar[data-planning] [data-cal=close]{margin-left:auto}
.hwb-calendar [data-schedule],.hwb-calendar .plan-surface{display:flex;flex-direction:column;min-height:0;flex:1}
.hwb-calendar [data-schedule]{font-size:13px}
.hwb-calendar .plan-tools,.hwb-calendar .plan-nav,.hwb-calendar .plan-bottom,.hwb-calendar .plan-tray{display:flex;align-items:center;gap:8px}
.hwb-calendar .plan-tools{padding:12px 20px;flex-wrap:wrap;border-bottom:var(--plan-rule)}
.hwb-calendar .plan-tools .cal-segment{margin-right:auto}
.hwb-calendar .plan-nav{margin-right:auto;gap:3px}
.hwb-calendar .plan-nav strong{font-size:16px;letter-spacing:0}
.hwb-calendar [data-schedule] [data-plan=today],.hwb-calendar [data-schedule] [data-plan=undo],.hwb-calendar [data-plan=backlog][aria-pressed=true]{background:var(--hwb-soft);color:var(--hwb-link)}
.hwb-calendar [data-plan=backlog]{white-space:nowrap}
.hwb-calendar [data-color-settings]{display:inline-flex;align-items:center;gap:4px;white-space:nowrap;color:var(--hwb-label)}
@container (max-width:740px){.hwb-calendar [data-color-settings] span{display:none}}
.hwb-calendar [data-plan-category]{min-width:0;max-width:min(12em,30%);min-height:30px;border:0;border-radius:8px;padding:3px 7px;
  background:var(--hwb-wash);color:var(--hwb-ink);font:inherit;text-overflow:ellipsis;cursor:pointer}
.hwb-calendar [data-plan-category]:focus-visible{outline:2px solid var(--hwb-accent)}
.hwb-calendar [data-plan-category][data-filtered]{color:var(--hwb-link);background:var(--hwb-soft)}
.hwb-calendar [data-event] b small{font-weight:400;font-size:11px}
.hwb-calendar [data-items] small{overflow-wrap:anywhere}
.hwb-calendar [data-schedule] :is([data-plan=new],[data-plan=save]){background:var(--hwb-accent);color:var(--b3-theme-on-primary);padding:5px 12px;font-weight:550}
.hwb-calendar [data-schedule] button:disabled{opacity:.5;cursor:default}
.hwb-calendar .plan-bottom{border-top:var(--plan-rule);padding:7px 16px;color:var(--hwb-label);font-size:12px}
.hwb-calendar .plan-bottom>span{margin-right:auto;overflow-wrap:anywhere}
.hwb-calendar .plan-bottom button{flex:none}
.hwb-calendar .plan-board{position:relative;flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;user-select:none;outline:0}
.hwb-calendar .plan-board:empty{background:var(--hwb-paper)}
.hwb-calendar .plan-tray{padding:9px 18px;overflow:auto;white-space:nowrap;border-bottom:var(--plan-rule);background:var(--hwb-wash);flex:none}
.hwb-calendar .plan-tray span{color:var(--hwb-label);font-size:12px}
.hwb-calendar .plan-tray button{flex:none}
.hwb-calendar .plan-clock{width:100%;min-width:calc(var(--plan-gutter) + var(--days) * 94px)}
.hwb-calendar .plan-line{display:grid;grid-template-columns:var(--plan-gutter) repeat(var(--days),minmax(0,1fr));text-align:center}
.hwb-calendar .plan-sticky{position:sticky;top:0;z-index:5;background:var(--hwb-paper);border-bottom:var(--plan-rule)}
.hwb-calendar .plan-sticky .plan-line:first-child{padding:5px 0}
.hwb-calendar .plan-sticky .plan-line:last-child{background:color-mix(in srgb,var(--hwb-ink) 1.8%,var(--hwb-paper));border-top:var(--plan-rule)}
.hwb-calendar .plan-sticky .plan-line>span{color:var(--hwb-label);font-size:12px;align-self:center}
.hwb-calendar [data-jump]{color:var(--hwb-label);gap:6px;font-size:12px}
.hwb-calendar [data-jump] b{font-size:15px;color:var(--hwb-ink)}
.hwb-calendar [data-today]>[data-jump],.hwb-calendar [data-today]>[data-jump] b{background:var(--hwb-soft);color:var(--hwb-link);font-weight:600}
.hwb-calendar [data-allday],.hwb-calendar [data-month-day]{position:relative;cursor:cell;min-height:34px;padding:4px;border-left:var(--plan-rule)}
.hwb-calendar [data-quick]{padding:0;min-width:21px;min-height:21px;line-height:1;font-size:17px;color:var(--hwb-link);opacity:0}
.hwb-calendar [data-allday] [data-quick]{position:absolute;top:5px;left:calc(50% - 11px)}
.hwb-calendar [data-allday]:has([data-event]) [data-quick]{display:none}
.hwb-calendar [data-quick]:focus-visible,.hwb-calendar :is([data-month-day],[data-allday]):hover [data-quick]{opacity:1}
.hwb-calendar .plan-month [data-month-day]{display:grid;grid-template-columns:minmax(0,1fr) auto auto;align-content:start;align-items:center;justify-items:start}
.hwb-calendar .plan-month [data-quick]{grid-column:3}
.hwb-calendar .plan-month :is([data-list],[data-event]){grid-column:1/-1}
.hwb-calendar .plan-month [data-list]{min-width:0;max-width:100%;overflow-wrap:anywhere;line-height:1.3}
.hwb-calendar .plan-month [data-jump]{min-width:0;max-width:100%;overflow-wrap:anywhere;line-height:1.2}
@media(hover:none){
  .hwb-calendar .plan-month [data-quick]{opacity:1}
}
.hwb-calendar [data-schedule] button[data-daily-note]{min-height:22px;width:22px;min-width:0;vertical-align:middle;display:inline-flex;align-items:center;justify-content:center;padding:1px;color:var(--hwb-link)}
.hwb-calendar [data-daily-note] svg{width:15px;height:15px}
@container (max-width:520px){
  .hwb-calendar .plan-month [data-month-day]{grid-template-columns:minmax(0,1fr) 0 auto}
  .hwb-calendar .plan-month [data-month-day] [data-jump]{padding-inline:1px;font-size:12px}
  .hwb-calendar .plan-month [data-jump]:has(+[data-daily-note]){grid-column:1/-1}
  .hwb-calendar [data-schedule] .plan-month button[data-daily-note]{width:100%;max-width:22px}
  .hwb-calendar .plan-month [data-quick]{min-width:16px;font-size:15px}
  .hwb-calendar .plan-month [data-list]{padding-inline:0;font-size:10px}
}
.hwb-calendar [data-list]{min-height:20px;padding:1px 4px;font-size:11px;color:var(--hwb-link)}
.hwb-calendar .plan-hours{height:calc(24 * var(--plan-hour))}
.hwb-calendar .plan-axis{position:sticky;left:0;z-index:3;background:var(--hwb-paper);color:var(--hwb-label);font-size:11px;pointer-events:none}
.hwb-calendar .plan-axis span{position:absolute;right:8px;transform:translateY(-50%)}
.hwb-calendar .plan-axis span:first-child{transform:none}
.hwb-calendar [data-slot]{position:relative;cursor:crosshair;touch-action:none;border-left:var(--plan-rule);
  background:repeating-linear-gradient(to bottom,var(--hwb-line) 0 1px,transparent 1px 32px,color-mix(in srgb,var(--hwb-line) 42%,transparent) 32px 33px,transparent 33px 64px)}
.hwb-calendar [data-slot][data-today]{background-color:color-mix(in srgb,var(--hwb-accent) 3%,transparent)}
.hwb-calendar [data-slot]:hover,.hwb-calendar [data-month-day]:hover,.hwb-calendar [data-allday]:hover{background-color:color-mix(in srgb,var(--hwb-accent) 4%,transparent)}
.hwb-calendar [data-schedule] [data-event]{
  --event-color:var(--hwb-accent);display:flex;align-items:center;justify-content:flex-start;
  width:100%;max-width:100%;min-width:0;min-height:0;gap:4px;padding:3px 5px;line-height:1.35;overflow:hidden;
  border-radius:5px;border-inline-start:3px solid color-mix(in srgb,var(--event-color) 86%,var(--hwb-ink));cursor:grab;touch-action:none;user-select:none;
  background:color-mix(in srgb,var(--event-color) 13%,var(--hwb-paper));text-align:left;
  font-size:12px;color:color-mix(in srgb,var(--event-color) 52%,var(--hwb-ink))}
.hwb-calendar [data-schedule] [data-event]:hover{background:color-mix(in srgb,var(--event-color) 21%,var(--hwb-paper))}
.hwb-calendar [data-schedule] [data-event][data-important]{--event-color:var(--cal-orange)}
.hwb-calendar [data-schedule] [data-event][data-finished]{--event-color:var(--hwb-label)}
.hwb-calendar [data-schedule] [data-event][data-task-color]{
  --event-color:var(--hwb-task,var(--hwb-project,var(--hwb-label)));color:color-mix(in srgb,var(--event-color) 36%,var(--hwb-ink))}
.hwb-calendar [data-schedule] [data-event][data-task-color][data-finished]:not(:hover){
  background:color-mix(in srgb,var(--event-color) 6%,var(--hwb-paper));color:var(--hwb-label)}
.hwb-calendar [data-event][data-important] b::before{content:"★ ";font-size:.85em}
.hwb-calendar [data-finished] b{text-decoration:line-through}
.hwb-calendar [data-event] b,.hwb-calendar [data-event] time{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;font-weight:560}
.hwb-calendar [data-event] time{font-size:11px;font-weight:450;flex:none}
.hwb-calendar [data-slot] [data-event]{position:absolute;align-items:flex-start;flex-direction:column;gap:1px;padding:3px 5px;z-index:1}
.hwb-calendar [data-slot] [data-event] b{flex:none}
.hwb-calendar [data-event] i{position:absolute;height:5px;inset:auto 0 0;cursor:ns-resize}
.hwb-calendar [data-event] [data-resize-start]{inset:0 0 auto}
.hwb-calendar [data-event]:hover i:after{content:"";display:block;margin:1px auto;height:2px;width:min(24px,60%);border-radius:2px;background:currentColor;opacity:.5}
.hwb-calendar .plan-tray [data-event]{width:auto;max-width:204px;min-height:26px}
.hwb-calendar [data-month-day] [data-event],.hwb-calendar [data-allday] [data-event]{margin-top:2px}
${barStyles('.hwb-calendar [data-schedule] :is(.plan-month,.plan-line) :is([data-month-day],[data-allday])','var(--plan-gap,9px)')}
.hwb-calendar :is([data-allday],[data-month-day]):has([data-span],[data-tail]) :is([data-event],.plan-gap){height:23px;grid-column:1/-1}
.hwb-calendar .plan-gap{display:block;margin-top:2px}
.hwb-calendar .plan-month [data-month-day]:has([data-span],[data-tail]){grid-template-rows:24px}
@container (max-width:520px){
  .hwb-calendar .plan-month:has([data-daily-note]) [data-month-day]:has([data-span],[data-tail]){grid-template-rows:24px 22px}
  .hwb-calendar .plan-month:has([data-daily-note]) [data-month-day]:has([data-span],[data-tail]) [data-jump]{grid-column:1/-1}
}
.hwb-calendar .plan-month{display:grid;min-height:100%;grid-template-columns:repeat(7,minmax(0,1fr));grid-template-rows:30px;grid-auto-rows:minmax(62px,auto);align-content:stretch}
.hwb-calendar .plan-month>span{display:grid;place-items:center;position:sticky;top:0;background:var(--hwb-paper);z-index:2;font-size:12px;color:var(--hwb-label)}
.hwb-calendar [data-month-day]{border-top:var(--plan-rule)}
.hwb-calendar [data-month-day][data-other]{background:var(--hwb-wash);color:var(--hwb-label)}
.hwb-calendar [data-month-day] [data-jump]{min-height:22px;min-width:22px;padding:2px 4px;font-size:13px}
.hwb-calendar [data-month-day][data-selected] [data-jump]{box-shadow:inset 0 0 0 1px var(--hwb-accent);color:var(--hwb-link)}
.hwb-calendar [data-dragging]{opacity:.6}
${dragLabelStyles('.hwb-calendar')}
.hwb-calendar .plan-overlay{position:absolute;inset:0;z-index:10;display:grid;grid-template-rows:minmax(0,1fr);grid-template-columns:minmax(0,1fr);place-items:center;background:color-mix(in srgb,var(--hwb-ink) 14%,transparent)}
.hwb-calendar .plan-editor{width:min(474px,calc(100% - 24px));max-height:calc(100% - 20px);overflow:auto;overscroll-behavior:contain;border-radius:16px;background:var(--hwb-paper);box-shadow:var(--b3-dialog-shadow,0 8px 54px #0002);padding:21px 23px;display:flex;flex-direction:column;gap:11px}
.hwb-calendar[data-planning][data-quick-plan]{width:min(500px,calc(100vw - 24px));height:fit-content;overflow:auto}
@media(min-width:800px){
 .hwb-calendar[data-planning][data-quick-plan][data-project-edit]{
   inset:calc(var(--cal-inset) + 12px) 12px 12px auto;margin:0;height:calc(var(--cal-height) - 24px);max-height:none;border-radius:16px
 }
}
.hwb-calendar[data-quick-plan] .plan-editor{width:100%;max-height:none;box-shadow:none}
.hwb-calendar[data-quick-plan] .plan-bottom{padding:16px;border:0;font-size:13px}
.hwb-calendar .plan-editor>*{flex:none;min-width:0}
.hwb-calendar .plan-heading{display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap}
.hwb-calendar .plan-heading strong{margin-right:auto}
.hwb-calendar .plan-heading [data-plan=dismiss]{display:grid;place-items:center;width:30px;min-height:30px;padding:0;color:var(--hwb-label)}
.hwb-calendar .plan-heading [data-task-focus]{color:var(--hwb-link);background:var(--hwb-soft)}
.hwb-calendar .plan-heading [data-task-focus]:hover{background:var(--hwb-wash)}
.hwb-calendar [data-plan-focus-status]{flex:1 0 100%;font-size:12px;overflow-wrap:anywhere;color:var(--hwb-label)}
.hwb-calendar [data-plan-focus-status]:empty{display:none}
.hwb-calendar .plan-owner{max-width:100%;color:var(--hwb-label);overflow-wrap:anywhere;font-size:13px}
.hwb-calendar .plan-editor label{overflow-wrap:anywhere;display:grid;grid-template-columns:minmax(0,1fr);gap:5px;min-width:0;flex:1;color:var(--hwb-label)}
.hwb-calendar .plan-editor .plan-check{flex:none;display:flex;align-items:center;min-height:34px;color:var(--hwb-ink)}
.hwb-calendar .plan-editor :is(input:not([type=checkbox]),select,textarea,[data-plan=assign]){width:100%;min-width:0;min-height:35px;background:var(--hwb-wash);color:var(--hwb-ink);padding:5px 9px;border:none;border-radius:8px;font:inherit;font-size:14px;text-overflow:ellipsis}
.hwb-calendar [data-task-create] [data-add-schedule]{display:grid;gap:9px;grid-template-columns:minmax(0,1fr)}
.hwb-calendar [data-task-create] [data-assignment]>label{flex-basis:145px}
.hwb-calendar .plan-editor textarea{resize:vertical;min-height:44px;max-height:140px;white-space:pre-wrap;overflow-wrap:anywhere}
.hwb-calendar .plan-editor [data-plan=assign]{justify-content:flex-start;color:var(--hwb-ink);text-align:start}
.hwb-calendar .plan-star input{appearance:none;cursor:pointer;width:24px;height:24px;display:grid;place-items:center;padding:0;margin:0}
.hwb-calendar .plan-star input::before{content:"☆";font:21px/1 sans-serif}
.hwb-calendar .plan-star input:checked::before{content:"★";font-size:19px}
.hwb-calendar .plan-editor .plan-star{cursor:pointer;gap:2px;color:var(--hwb-label)}
.hwb-calendar .plan-star input{color:inherit}
.hwb-calendar .plan-editor .plan-star:has(:checked),.hwb-calendar .plan-editor .plan-star:hover{color:var(--hwb-link)}
.hwb-calendar .plan-editor .plan-title{flex:1;min-width:0;font-size:15px}
.hwb-calendar .plan-title small{display:block;font-size:13px;color:var(--hwb-label)}
.hwb-calendar .plan-editor .plan-owner{flex:1;min-width:0;align-self:center}
.hwb-calendar .plan-book{font-size:12px;overflow-wrap:anywhere}
.hwb-calendar .plan-editor :is(input,select,textarea):focus-visible{outline:2px solid var(--hwb-accent)}
.hwb-calendar .plan-pair,.hwb-calendar .plan-submit,.hwb-calendar .plan-extras{display:flex;align-items:flex-end;gap:10px;flex-wrap:wrap}
.hwb-calendar .plan-times>.plan-check{min-height:22px;margin-top:8px;font-size:12px;color:var(--hwb-label)}
.hwb-calendar .plan-extras{border-top:var(--plan-rule);padding-top:10px;gap:3px;justify-content:space-between;color:var(--hwb-link)}
.hwb-calendar form.plan-editor{padding-bottom:0;scroll-padding-block-end:58px}
.hwb-calendar .plan-submit{justify-content:flex-end;position:sticky;bottom:0;background:var(--hwb-paper);padding-block:7px 14px}
.hwb-calendar .plan-title,.hwb-calendar .plan-error{overflow-wrap:anywhere}
.hwb-calendar .plan-book{color:var(--hwb-label)}
.hwb-calendar .plan-error{color:var(--b3-theme-error);flex:1 0 100%;max-height:20vh;overflow:auto}
.hwb-calendar .plan-error:empty{display:none}
.hwb-calendar .plan-list [data-event]:not(:has([data-timed]))+[data-event]:has([data-timed]){margin-block-start:6px}
.hwb-calendar .plan-list{display:grid;gap:4px;max-height:45vh;overflow:auto;grid-template-columns:minmax(0,1fr)}
@container (min-width:980px){
 .hwb-calendar[data-inline] .plan-surface:has(.plan-tray:not([hidden])){
   display:grid;grid-template-columns:minmax(0,1fr) clamp(202px,20cqw,276px);grid-template-rows:auto minmax(132px,1fr) auto
 }
 .hwb-calendar[data-inline] :is(.plan-tools,.plan-bottom){grid-column:1/-1}
 .hwb-calendar[data-inline] .plan-board{grid-area:2/1}
 .hwb-calendar[data-inline] .plan-tray{
   grid-area:2/2;min-height:0;align-items:stretch;flex-direction:column;gap:6px;padding:12px;
   border-bottom:0;border-inline-start:var(--plan-rule);background:var(--hwb-paper);overscroll-behavior:contain
 }
 .hwb-calendar[data-inline] .plan-tray [data-event]{width:100%;max-width:none;min-height:32px;padding:6px 8px}
 .hwb-calendar[data-inline] .plan-tray [data-event]:not(:hover){background:var(--hwb-wash);color:var(--hwb-ink)}
 .hwb-calendar[data-inline] .plan-tray>span{font-weight:600;font-size:13px;margin-bottom:3px}
}
@container (max-width:750px){
 .hwb-calendar .plan-tools{gap:5px;padding:8px 12px}
 .hwb-calendar .plan-nav{flex-basis:100%;justify-content:center}
 .hwb-calendar .plan-nav strong{font-size:14px}
 .hwb-calendar .plan-month [data-event] time{display:none}
 .hwb-calendar .plan-month [data-month-day]{padding:2px;--plan-gap:5px}
 .hwb-calendar .plan-bottom{padding:5px 10px}
 .hwb-calendar .plan-month [data-event]{padding:3px 2px}
}
@container (max-width:510px){
 .hwb-calendar[data-inline] .plan-month [data-event]{font-size:11px;line-height:1.3;padding:3px 1px;border-inline-start-width:2px}
 .hwb-calendar[data-inline] .plan-month [data-event] b{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;white-space:normal;overflow-wrap:anywhere}
 .hwb-calendar[data-inline] .plan-month [data-event] small{display:none}
}
@container (max-width:340px){
 .hwb-calendar .plan-tools:has([data-plan-category]:not([hidden])) [data-plan=new] svg{display:none}
 .hwb-calendar .plan-tools .cal-segment button{min-width:25px}
 .hwb-calendar [data-plan-category]{padding-inline:3px}
}
@container (max-width:390px){
 .hwb-calendar .plan-tools{padding:6px 8px;gap:4px}
 .hwb-calendar .plan-tools button{padding-inline:5px}
 .hwb-calendar [data-schedule] [data-plan=new]{padding-inline:7px}
 .hwb-calendar .plan-nav strong{font-size:13px}
 .hwb-calendar .plan-editor{padding:14px;gap:7px}
 .hwb-calendar .plan-pair:has([name=category]):not(:has(.plan-owner))>*{flex-basis:100%}
 .hwb-calendar .plan-tools [data-plan=backlog] svg{display:none}
 .hwb-calendar[data-inline][data-planning] header{padding-block:8px}
 .hwb-calendar[data-inline] .plan-month [data-month-day]{min-width:0}
 .hwb-calendar[data-inline] .plan-month :is([data-jump],[data-list]){padding-inline:1px;min-width:0;max-width:100%;overflow:hidden}
 .hwb-calendar[data-inline] .plan-bottom{flex-wrap:wrap;gap:3px}
 .hwb-calendar[data-inline] .plan-bottom>span{flex:1 1 120px}
}
.hwb-calendar .plan-editor .plan-dates label:not(.plan-check){flex-basis:145px}
${eventStyles('.hwb-calendar')}
${documentCss('.hwb-calendar .plan-editor')}
`;
