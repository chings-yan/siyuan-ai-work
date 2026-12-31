import {documentCss} from '../todos/document-picker.ts';
import {dependencyCss} from '../todos/dependency-picker.ts';
import {timeFieldCss} from '../todos/time-fields.ts';

export const dailyTaskStyles=`
.sac-daily-tasks{min-width:0;margin-top:16px;border-top:1px solid var(--hwb-line);padding-top:12px;color:var(--hwb-ink)}
.sac-daily-bar,.sac-daily-pages,[data-daily-item],[data-daily-match]{display:flex;align-items:center;min-width:0;gap:6px}
.sac-daily-bar,.sac-daily-pages{flex-wrap:wrap}
.sac-daily-tasks .sac-daily-bar h3{margin:0 auto 0 0;font-size:16px;color:var(--hwb-ink);font-weight:620}
.sac-daily-tasks button{cursor:pointer;min-height:30px;max-width:100%;box-sizing:border-box;background:transparent;color:var(--hwb-link);
 border:none;border-radius:8px;font:inherit;font-size:13px;line-height:1.5;padding:5px 8px}
.sac-daily-tasks button:disabled{opacity:.5;cursor:default}
.sac-daily-tasks button:enabled:hover{background:var(--hwb-wash);color:var(--hwb-ink)}
.sac-daily-tasks :is(button,input,select,textarea):focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
.sac-daily-tasks :is([data-daily-action=add],[data-daily-action=relink]),.sac-daily-bar [aria-pressed=true]{background:var(--hwb-soft);color:var(--hwb-link);font-weight:550}
.sac-daily-tasks [data-daily-hint],.sac-daily-tasks [data-daily-count],.sac-daily-pages,[data-daily-result]{font-size:12px;font-weight:400;color:var(--hwb-label)}
.sac-daily-tasks [data-daily-result]{overflow-wrap:anywhere}
.sac-daily-tasks [data-daily-hint]{display:block;margin:8px 0}
.sac-daily-pages{justify-content:center}
[data-daily-item],[data-daily-match]{border-bottom:1px solid var(--hwb-line);padding-block:5px}
.sac-daily-tasks [role=checkbox]{display:grid;place-content:center;flex:none;padding:0;min-width:30px;width:30px;border-radius:50%}
.sac-daily-tasks [role=checkbox]:not([aria-checked=true])::before{content:"";border-radius:50%;width:15px;height:15px;border:1.5px solid var(--hwb-label)}
.sac-daily-tasks [role=checkbox][aria-checked=true]{background:radial-gradient(circle,var(--hwb-accent) 9px,transparent 10px);color:var(--b3-theme-on-primary);font-size:12px}
.sac-daily-tasks [aria-checked=true]+button>span:first-child{color:var(--hwb-label);text-decoration:line-through}
.sac-daily-tasks :is([data-daily-action=edit],[data-daily-action=link]){text-align:left;min-width:0;flex:1;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px 14px;color:var(--hwb-ink);font-size:14px;overflow-wrap:anywhere}
.sac-daily-info,.sac-daily-tasks [data-daily-action=unlink]{font-size:12px;color:var(--hwb-label)}
.sac-daily-tasks [data-daily-action=unlink]{flex:none;margin-inline-start:auto}
.sac-daily-info i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--hwb-task,var(--hwb-label));margin-inline-end:5px}
.sac-daily-tasks .sac-daily-dialog{box-sizing:border-box;width:min(450px,94vw);max-height:86vh;overflow:auto;padding:18px;
 background:var(--hwb-paper);color:var(--hwb-ink);border:1px solid var(--hwb-line);border-radius:15px;box-shadow:var(--b3-dialog-shadow,var(--hwb-raised));font:inherit}
.sac-daily-dialog::backdrop{background:var(--b3-mask-background)}
.sac-daily-dialog [hidden]{display:none!important}
.sac-daily-dialog [data-daily-picker] p{margin:0 0 8px;color:var(--hwb-label);font-size:13px}
.sac-daily-dialog [data-daily-options]{max-height:44vh;overflow:auto;font-size:13px}
.sac-daily-dialog [data-daily-match] button[data-daily-action=link]{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 10px}
.sac-daily-dialog [data-daily-match] button>span:first-child,.sac-daily-dialog [data-daily-match] .sac-daily-info{grid-column:1}
.sac-daily-dialog [data-daily-match] button>span:last-child{grid-area:1/2/3/3;font-size:13px;color:var(--hwb-link)}
.sac-daily-dialog .plan-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}
.sac-daily-dialog [data-plan=dismiss]{display:inline-grid;place-items:center;width:32px;height:32px;color:var(--hwb-label)}
.sac-daily-dialog .plan-editor{display:flex;flex-direction:column;gap:10px;font-size:14px;min-width:0}
.sac-daily-dialog .plan-pair,.sac-daily-dialog .plan-submit,.sac-daily-dialog .plan-extras{display:flex;align-items:flex-end;gap:8px;flex-wrap:wrap}
.sac-daily-dialog .plan-editor label{display:grid;min-width:0;flex:1;grid-template-columns:minmax(0,1fr);gap:4px;color:var(--hwb-label);font-size:13px}
.sac-daily-dialog .plan-editor .plan-dates label:not(.plan-check){flex-basis:145px}
.sac-daily-dialog .plan-editor .plan-check{display:flex;flex:none;min-height:34px;align-items:center}
.sac-daily-dialog .plan-editor .plan-title,.sac-daily-dialog .plan-owner{flex:1;min-width:0;overflow-wrap:anywhere}
.sac-daily-dialog .plan-title small{display:block;margin-block-end:4px}
.sac-daily-dialog .plan-editor [data-plan=assign]{white-space:nowrap;overflow:hidden;font-size:13px}
.sac-daily-dialog :is(.plan-book,.plan-owner,small){font-size:12px;color:var(--hwb-label)}
.sac-daily-dialog :is(input:not([type=checkbox]),select,textarea,[data-plan=assign]){
 width:100%;min-width:0;min-height:34px;box-sizing:border-box;background:var(--hwb-wash);color:var(--hwb-ink);padding:5px 8px;
 border:none;border-radius:8px;font:inherit;font-size:14px;text-overflow:ellipsis;text-align:start;margin:0}
.sac-daily-dialog input[type=checkbox]{width:auto;min-height:0;margin:0}
.sac-daily-dialog input[data-daily-search]:not([type=checkbox]){margin:0 0 10px}
.sac-daily-dialog [data-daily-picker]>[data-daily-action=cancel]{display:block;margin:8px 0 0 auto}
.sac-daily-dialog [data-task-create] [data-add-schedule]{display:grid;gap:9px;grid-template-columns:minmax(0,1fr)}
.sac-daily-dialog [data-task-create] [data-assignment]>label{flex-basis:145px}
.sac-daily-dialog .plan-editor textarea{resize:vertical;max-height:120px}
.sac-daily-dialog .plan-submit{position:sticky;bottom:-18px;justify-content:flex-end;background:var(--hwb-paper);padding:8px 0}
.sac-daily-dialog .plan-error,.sac-daily-dialog [data-daily-error]{flex:1 0 100%;color:var(--b3-theme-error);font-size:13px}
.sac-daily-dialog .plan-error:empty{display:none}
.sac-daily-dialog button[data-plan=save]{background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
${timeFieldCss('.sac-daily-dialog .plan-editor')}
${dependencyCss('.sac-daily-dialog .plan-editor')}
${documentCss('.sac-daily-dialog .plan-editor')}
`;
