import {documentCss} from './document-picker.ts';
// Shared by the independent dialog and the in-page task list.
export const TODO_CSS=`
.hwb-inbox{
  --paper:var(--b3-theme-background,Canvas);
  --ink:var(--b3-theme-on-background,CanvasText);
  --hint:color-mix(in srgb,var(--ink) 64%,var(--paper));
  --line:color-mix(in srgb,var(--ink) 12%,transparent);
  --to-accent:var(--b3-theme-primary,var(--hwb-accent,AccentColor));
  --mist:color-mix(in srgb,var(--ink) 5%,transparent);
  --sidebar:color-mix(in srgb,var(--ink) 4%,var(--paper));
  --rail:174px;
  --pad:24px;
  width:min(790px,94vw);height:min(596px,90vh);max-width:calc(100vw - 16px);max-height:calc(100vh - 16px);
  margin:auto;padding:0;position:fixed;inset:0;display:flex;flex-direction:column;overflow:auto;
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:18px;
  box-shadow:var(--b3-dialog-shadow,0 22px 70px color-mix(in srgb,var(--ink) 17%,transparent),0 3px 12px var(--mist));
  font:14px/1.5 var(--hwb-font,-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif);
  accent-color:var(--to-accent);text-align:start
}
.hwb-inbox,.hwb-inbox *{box-sizing:border-box}
dialog.hwb-inbox{top:var(--sac-safe-top,0px);max-height:calc(100dvh - var(--sac-safe-top,0px) - 16px);overscroll-behavior:contain;-webkit-app-region:no-drag}
.hwb-inbox::backdrop{touch-action:none;background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background,CanvasText) 19%,transparent))}
.hwb-inbox [hidden]{display:none!important}
.hwb-inbox form{margin:0}
.hwb-inbox header,.hwb-inbox footer,.to-row,.to-line,.hwb-inbox nav,.to-list-heading{display:flex;align-items:center;gap:6px}
.to-spacer{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.to-line{flex-wrap:wrap}
.hwb-inbox header{flex:none;gap:3px;padding:13px 14px 10px var(--pad)}
.hwb-inbox header strong{min-width:0;max-width:54%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:17px;font-weight:650}
.hwb-inbox :is(button,input,select){font:inherit;color:inherit;min-width:0;background:transparent;border:0;border-radius:8px;padding:6px 9px;line-height:1.45}
.hwb-inbox button{cursor:pointer;color:var(--to-accent);font-size:13px;flex-shrink:0}
.hwb-inbox svg{display:block;flex:none;fill:none;stroke:currentColor;pointer-events:none}
.hwb-inbox header button{display:inline-flex;justify-content:center;align-items:center;gap:5px;color:var(--hint);min-height:30px;font-weight:500}
.hwb-inbox .to-icon{width:30px;height:30px;padding:0;display:inline-grid;place-items:center;border-radius:50%}
.hwb-inbox [data-to=close]{background:var(--mist);margin-left:5px}
.hwb-inbox [data-to=tools],.hwb-inbox header [aria-expanded=true],.hwb-inbox header .to-selected{color:var(--to-accent);background:color-mix(in srgb,var(--to-accent) 9%,transparent)}
.hwb-inbox button:where(:enabled):hover{background-color:color-mix(in srgb,var(--ink) 8%,transparent)}
.hwb-inbox button:disabled{opacity:.45;cursor:default}
.hwb-inbox :is(button,input,select):focus-visible{outline:2px solid var(--to-accent);outline-offset:1px}
.hwb-inbox input:not([type=checkbox],[data-title],[data-query]),.hwb-inbox select{background:var(--mist);max-width:100%}
.hwb-inbox select option{background:var(--paper);color:var(--ink)}
.hwb-inbox label{min-width:0;display:flex;gap:5px;align-items:center}
.hwb-inbox p{font-size:13px;color:var(--hint);margin:0 0 8px}
.hwb-inbox h3{font-size:14px;margin:14px 0 5px}
.hwb-inbox [data-main]{flex:1 1 auto;min-height:0;display:flex}
.hwb-inbox [data-main] nav{flex:0 0 var(--rail);flex-direction:column;align-items:stretch;gap:3px;padding:9px 11px;overflow:auto}
.hwb-inbox [data-tab]{display:flex;align-items:center;gap:10px;text-align:start;color:var(--ink);font-size:14px;padding:7px 10px;border-radius:9px}
.hwb-inbox [data-tab][aria-pressed=true]{font-weight:600;background-color:color-mix(in srgb,var(--to-accent) 12%,transparent)}
.hwb-inbox [data-tab=inbox],.hwb-inbox [data-view=inbox]{--tone:var(--to-accent)}
.hwb-inbox [data-tab=today],.hwb-inbox [data-view=today]{--tone:var(--b3-card-info-color,var(--to-accent))}
.hwb-inbox [data-tab=later],.hwb-inbox [data-view=later]{--tone:var(--b3-card-warning-color,var(--b3-theme-secondary,var(--to-accent)))}
.hwb-inbox [data-tab=unscheduled],.hwb-inbox [data-view=unscheduled],.hwb-inbox [data-tab=all],.hwb-inbox [data-view=all]{--tone:var(--hint)}
.hwb-inbox [data-tab=done],.hwb-inbox [data-view=done]{--tone:var(--b3-card-success-color,var(--to-accent))}
.hwb-inbox .to-symbol{display:grid;place-items:center;width:24px;height:24px;flex:none;border-radius:50%;background:color-mix(in srgb,var(--tone) 13%,transparent);color:color-mix(in srgb,var(--tone) 75%,var(--ink))}
.hwb-inbox [aria-pressed=true] .to-symbol{background:var(--to-accent);color:var(--b3-theme-on-primary,var(--paper))}
.hwb-inbox .to-symbol svg{width:16px;height:16px;stroke-width:1.9}
.hwb-inbox .to-list{min-width:0;flex:1;display:flex;flex-direction:column;gap:12px;padding:0 var(--pad);overflow:auto}
.hwb-inbox .to-list-heading{flex-wrap:wrap;justify-content:space-between;color:color-mix(in srgb,var(--to-accent) 77%,var(--ink));font-size:27px;line-height:1.3;font-weight:500;font-variant-numeric:tabular-nums}
.hwb-inbox [data-no-tag-matches]{color:var(--hint);font-size:13px;padding:6px 0}
.hwb-inbox [data-no-tag-matches] button{color:var(--to-accent)}
.hwb-inbox [data-category-filter]{font:500 13px/1.4 var(--hwb-font,sans-serif);max-width:48%;margin-right:auto;color:var(--hint);padding:4px 7px;text-overflow:ellipsis}
.hwb-inbox [data-item-work]::before{content:"";display:var(--hwb-owner-dot,inline-block);width:.94em;height:.72em;margin-inline-end:.36em;clip-path:polygon(0 0,38% 0,52% 19%,100% 19%,100% 100%,0 100%);background:var(--hwb-project);vertical-align:.04em}
.hwb-inbox [data-category-filter].to-selected{color:var(--to-accent)}
 .hwb-inbox [data-item-category]{color:var(--hint)}
.hwb-inbox header:has([data-color-settings]){flex-wrap:wrap}
.hwb-inbox header [data-color-settings]{gap:4px;white-space:nowrap}
@container task-panel (max-width:790px){.hwb-inbox header :is([data-color-settings],[data-to=fields]) span{display:none}}
.hwb-inbox [data-view-count]{order:-1;color:var(--hint);font-size:14px}
.hwb-inbox [data-view-title]{order:-2;font:inherit;font-weight:700;letter-spacing:-.02em;margin:0;color:inherit}
.hwb-inbox :is([data-add],[data-search])>.to-line{border:1px solid transparent;padding:4px 5px 4px 11px;border-radius:11px;flex-wrap:nowrap;background:var(--mist)}
.hwb-inbox :is([data-add],[data-search])>.to-line:focus-within{border-color:color-mix(in srgb,var(--to-accent) 55%,transparent);box-shadow:0 0 0 2px color-mix(in srgb,var(--to-accent) 12%,transparent);background:var(--paper)}
.hwb-inbox input:is([data-title],[data-query]){flex:1;padding:4px 0;box-shadow:none;outline:0}
.hwb-inbox input::placeholder,.hwb-inbox textarea::placeholder{color:var(--hint)}
.hwb-inbox :is(.to-submit,.to-primary){background:var(--to-accent);color:var(--b3-theme-on-primary,var(--paper));font-weight:550;padding:6px 16px}
.hwb-inbox :is(.to-submit,.to-primary):enabled:hover{background-color:color-mix(in srgb,var(--to-accent) 88%,var(--ink))}
.hwb-inbox .to-submit{display:grid;place-items:center;border-radius:50%;width:27px;height:27px;padding:0}
.hwb-inbox .to-submit svg{stroke-width:2}
.hwb-inbox .to-submit.to-submit-expanded{width:auto;height:auto;padding:5px 13px;border-radius:8px}
.hwb-inbox [data-new-label],.hwb-inbox [data-list-label]{font-size:13px;color:var(--ink);font-weight:600;white-space:nowrap;flex:none}
.hwb-inbox [data-list-label]{font-size:12px;font-weight:500;color:var(--hint)}
.hwb-inbox [data-task-window] [data-new-label],
.hwb-inbox [data-list-label]:not(:has(+[data-category-filter]:not([hidden]))),
.hwb-inbox [data-main] nav:not([hidden])~[data-list-label],
.hwb-inbox:not([data-inline]) [data-list-label]{display:none}
.hwb-inbox[data-inline] .to-list>[data-add]{
  flex:none;box-sizing:border-box;min-width:0;margin:0;border:1px solid var(--line);border-radius:12px;
  padding:0 10px 9px;background:color-mix(in srgb,var(--mist) 50%,var(--paper))
}
.hwb-inbox[data-inline] .to-list>[data-add]>.to-line{
  margin-inline:-10px;border-radius:11px 11px 0 0;border-bottom:1px solid var(--line);background:var(--paper);gap:10px
}
.hwb-inbox[data-inline] .to-list>[data-add]:focus-within{border-color:color-mix(in srgb,var(--to-accent) 58%,var(--line))}
.hwb-inbox[data-inline] .to-list>[data-add]>.to-line:focus-within{border-color:transparent;border-bottom-color:var(--line);box-shadow:none}
.hwb-inbox[data-inline] .to-list>[data-add] [data-location]:not(:has(select,button)){display:none}
.hwb-inbox[data-inline] .to-list-heading [data-list-label]+[data-category-filter]{margin-inline-start:0}
.hwb-inbox[data-inline] .to-list-heading:has([data-list-label]+[data-category-filter]){justify-content:flex-start}
.hwb-inbox[data-inline] .to-list-heading [data-to=select]{margin-inline-start:auto}
.hwb-inbox [data-title-error]{margin-top:6px;color:var(--b3-theme-error,var(--to-accent));font-size:13px}
.hwb-inbox [data-preview],.hwb-inbox [data-assignment]{margin-top:7px;font-size:12px;color:var(--hint)}
.hwb-inbox [data-preview] button{background:var(--mist);margin-right:6px;font-size:12px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.hwb-inbox [data-assignment]{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;overflow-wrap:anywhere}
.hwb-inbox [data-assign-controls]{display:flex;align-items:center;min-width:0;gap:5px;max-width:100%}
.hwb-inbox [data-assign-controls] span{flex:none;max-width:8em;text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.hwb-inbox [data-assign-controls] :is(select,button){flex-shrink:1;max-width:205px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:4px 7px;color:var(--to-accent);background:var(--mist)}
.hwb-inbox [data-add-category]{white-space:nowrap}
.hwb-inbox input[name=category]{color:var(--ink);padding:4px 7px;width:11em}
.hwb-inbox [data-to=schedule]{font-size:12px;padding:4px 7px;background:var(--mist)}
.hwb-inbox :is([data-add],[data-edit]){container:task-add / inline-size}
.hwb-inbox .to-star{flex:none;cursor:pointer;color:var(--hint);font-size:12px;gap:2px;min-height:26px}
.hwb-inbox .to-star input{appearance:none;cursor:pointer;width:24px;height:24px;display:grid;place-items:center;padding:0;margin:0}
.hwb-inbox .to-star input::before{content:"☆";font:21px/1 sans-serif}
.hwb-inbox .to-star input:checked::before{content:"★";font-size:19px}
.hwb-inbox .to-star:has(:checked),.hwb-inbox .to-star:hover{color:var(--to-accent)}
.hwb-inbox:not([data-compose]) .to-star span{display:none}
.hwb-inbox [data-location]{font-size:12px;color:var(--hint);margin-top:8px;overflow-wrap:anywhere}
.hwb-inbox :is([data-add-schedule],[data-edit-schedule]){display:grid;grid-template-columns:repeat(2,minmax(145px,1.35fr)) repeat(2,minmax(108px,1fr));gap:6px 10px;max-width:680px}
.hwb-inbox [data-add-schedule]{margin-top:12px}
.hwb-inbox :is(.to-note,.to-label),.hwb-inbox :is([data-add-schedule],[data-edit-schedule]) label,
.hwb-inbox[data-compose] :is([data-assign-controls],[data-add-category]){
  display:flex;flex-direction:column;align-items:stretch;gap:5px;font-size:13px;color:var(--hint)
}
.hwb-inbox .to-label{margin-bottom:5px}
.hwb-inbox :is([data-add-schedule],[data-edit-schedule]) input,.hwb-inbox .to-note textarea,
.hwb-inbox[data-compose] [data-assignment] :is(input,button,select){
  box-sizing:border-box;min-width:0;width:100%;max-width:100%;font:inherit;font-size:14px;line-height:1.45;
  background:var(--mist);color:var(--ink);border:0;border-radius:8px;padding:6px 8px;text-align:start
}
.hwb-inbox :is([data-add-schedule],[data-edit-schedule]) input{font-variant-numeric:tabular-nums;padding-inline:6px}
.hwb-inbox :is([data-add-schedule],[data-edit-schedule]) :is(.to-dates,[data-midnight]){grid-column:1/-1}
.hwb-inbox .to-dates{display:flex;align-items:center;gap:4px;flex-wrap:wrap}
.hwb-inbox .to-dates button{padding:3px 8px;color:var(--to-accent);background:var(--mist);font-size:12px}
.hwb-inbox .to-dates [data-to=due-clear]{background:none;color:var(--hint)}
.hwb-inbox [data-add-note]{margin-top:12px}
.hwb-inbox .to-note textarea{resize:vertical;min-height:44px;max-height:140px;white-space:pre-wrap;overflow-wrap:anywhere}
.hwb-inbox .to-note textarea:focus{outline:2px solid var(--to-accent);outline-offset:1px}
.hwb-inbox .to-task [data-item-note]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hwb-inbox .to-row .to-task{min-width:0}
@container task-add (max-width:555px){
  .hwb-inbox :is([data-add-schedule],[data-edit-schedule]){grid-template-columns:repeat(2,minmax(0,1fr))}
}
@container task-add (max-width:305px){
  .hwb-inbox :is([data-add-schedule],[data-edit-schedule])>label:has([type=date]){grid-column:1/-1}
}
@container task-add (max-width:250px){
  .hwb-inbox :is([data-add-schedule],[data-edit-schedule]){grid-template-columns:minmax(0,1fr)}
}
.hwb-inbox :is([data-add-schedule],[data-edit]) label{white-space:nowrap}
.hwb-inbox [data-midnight]{color:var(--hint)}
.hwb-inbox [data-location] select{max-width:min(46%,160px);text-overflow:ellipsis;padding:4px 7px;color:var(--ink)}
.hwb-inbox :is([data-results],[data-settings],[data-tools]){overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;flex:1 1 auto;min-height:100px;padding:3px}
.hwb-inbox [data-results]{margin:-3px}
.to-row{min-height:48px;position:relative;padding:3px 0;gap:8px}
.to-row::after{content:"";position:absolute;inset:auto 0 0;height:1px;background:var(--line)}
.hwb-inbox article .to-row::after{left:33px}
.hwb-inbox .to-task{flex:1;color:var(--ink);text-align:start;overflow-wrap:anywhere;font-size:14px;padding:9px 0}
.hwb-inbox .to-task:enabled:hover{background:none;color:var(--to-accent)}
.to-task>span,.to-task small{display:block}
.hwb-inbox .to-task[data-inbox-drag]{cursor:grab}
.hwb-inbox .to-task[data-inbox-drag]>span{width:fit-content;max-width:100%}
.hwb-inbox .to-task[data-dragging]{opacity:.6;cursor:grabbing}
.hwb-inbox .to-row :is([data-to=assign-project],[data-inbox-picker]){
  color:var(--to-accent);font-size:12px;min-height:29px;padding:4px 8px;white-space:nowrap;
  background:color-mix(in srgb,var(--to-accent) 8%,transparent)
}
.hwb-inbox .to-row [data-to=assign-project]:hover{background:color-mix(in srgb,var(--to-accent) 15%,transparent)}
.hwb-inbox .to-row [data-inbox-picker]{width:90px;flex:none}
.to-task b{color:var(--b3-card-warning-color,var(--to-accent))}
.to-row [role=checkbox]{display:grid;place-items:center;width:25px;height:25px;border-radius:50%;border:3px solid transparent;background-clip:padding-box;padding:0;box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--hwb-task,var(--hint)) 80%,var(--ink))}
.to-row [role=checkbox]:enabled:hover{box-shadow:inset 0 0 0 2px var(--to-accent)}
.to-row [role=checkbox][aria-checked=true]{background-color:color-mix(in srgb,var(--hwb-task,var(--to-accent)) 38%,var(--paper));color:var(--ink)}
.to-row [aria-checked=true] svg{width:15px;height:15px;stroke-width:2.3}
.to-row [aria-checked=true]+button span{text-decoration:line-through;color:var(--hint)}
.to-row small,.to-row time,.hwb-inbox footer,.hwb-inbox [role=status]{font-size:12px;color:var(--hint)}
.to-row time{white-space:nowrap;font-variant-numeric:tabular-nums}
.to-row time[data-range]{white-space:normal;overflow-wrap:anywhere;min-width:0}
.to-row .to-late,.hwb-inbox [data-daily-stop]{color:var(--b3-theme-error,var(--b3-card-error-color,var(--ink)))}
.hwb-inbox [data-batch]{padding-block:3px;container:task-batch / inline-size}
.hwb-inbox [data-batch-value]{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;max-width:100%}
.hwb-inbox [data-batch-value] label{color:var(--hint);font-size:12px;white-space:nowrap;gap:2px}
.hwb-inbox [data-batch-value] input[type=time]{color:var(--ink);font-size:14px}
@container task-batch (max-width:650px){
  .hwb-inbox [data-batch-value]{order:1;flex-basis:100%}
  .hwb-inbox [data-to=batch-save]{margin-inline-start:auto}
  .hwb-inbox [data-batch-value] :is(input,select){flex:1;padding-inline:5px}
}
@container task-batch (max-width:330px){
  .hwb-inbox [data-batch]>label,.hwb-inbox [data-operation]{font-size:13px}
  .hwb-inbox [data-to=batch-save]{padding-inline:8px}
}
.hwb-inbox [data-to=select]{margin-left:auto;padding-inline:6px}
.hwb-inbox [data-mark]{width:17px;height:17px;margin:0 4px;cursor:pointer}
.hwb-inbox [data-to=mark]{cursor:pointer}
.hwb-inbox .to-row:has([data-mark]:checked){background:var(--mist);border-radius:8px}
.hwb-inbox .to-quick-focus{color:var(--hint);padding:5px;min-height:28px}
.hwb-inbox .to-quick-focus[data-task-focus=running]{color:var(--to-accent);background:color-mix(in srgb,var(--to-accent) 10%,transparent)}
.hwb-inbox .to-quick-focus[data-task-focus=paused]{color:var(--to-accent)}
.hwb-inbox .to-focus-actions:not(:has(button,small:not([hidden]))){display:none}
.hwb-inbox .to-focus-actions small{color:var(--hint);font-size:12px}
.hwb-inbox .to-focus-actions [data-to=finish-task]{color:var(--hint)}
@media(hover:hover) and (pointer:fine){
  .hwb-inbox .to-row:not(:hover,:focus-within) :is(.to-quick-focus[data-task-focus=idle],:is([data-to=quick-child],[data-to=add-child])){opacity:0}
}

.hwb-inbox .to-quick-echo{min-width:0;flex-shrink:0;overflow:hidden}
.hwb-inbox .to-quick-echo>div{padding:10px 12px;color:var(--hint);background:var(--mist);border-radius:11px;white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.hwb-inbox dialog[data-task-window][data-list-fields]{width:min(390px,calc(100vw - 24px))}
.hwb-inbox [data-list-fields] p{margin:0 0 12px;font-size:13px;color:var(--hint)}
.hwb-inbox .to-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:6px}
.hwb-inbox .to-fields label{display:flex;align-items:center;gap:7px;cursor:pointer;padding:6px 0;color:var(--ink)}
.hwb-inbox .to-fields input[type=checkbox]{margin:0;width:15px;height:15px;accent-color:var(--to-accent)}
.hwb-inbox [data-list-fields] [data-defaults]{margin-inline-end:auto}
.hwb-inbox dialog[data-task-window]{
  position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;width:min(520px,calc(100vw - 24px));height:fit-content;
  max-height:calc(100dvh - var(--sac-safe-top,0px) - 24px);overflow:auto;overscroll-behavior:contain;scroll-padding-block:64px;
  border:1px solid var(--line);border-radius:17px;background:var(--paper);color:var(--ink);
  box-shadow:var(--b3-dialog-shadow,0 12px 48px color-mix(in srgb,var(--ink) 18%,transparent));
  --inset:clamp(12px,4vw,22px);padding:0 var(--inset);font:inherit;cursor:auto;text-align:start;-webkit-app-region:no-drag
}
.hwb-inbox [data-task-window]::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--ink) 18%,transparent));touch-action:none}
.hwb-inbox .to-dialog-heading,.hwb-inbox [data-task-window] footer{
  display:flex;align-items:center;gap:6px;position:sticky;z-index:1;background:var(--paper);padding:12px 0
}
.hwb-inbox .to-dialog-heading strong{color:var(--ink)}
.hwb-inbox .to-dialog-heading{top:0;flex-wrap:wrap;justify-content:space-between;font-size:17px}
.hwb-inbox [data-task-window] footer{bottom:0;justify-content:flex-end;border-top:1px solid var(--line);margin-top:10px}
.hwb-inbox [data-task-window] [data-edit] footer{margin-top:0}
.hwb-inbox [data-task-window] footer [type=submit]{padding:7px 18px}
.hwb-inbox [data-task-window] [data-todo-notice]:empty{display:none}
.hwb-inbox [data-task-window] .to-dialog-heading [data-todo-notice]:not(:empty){flex-basis:100%;font-size:13px;padding:2px 0;min-height:0;max-height:18vh;overflow:auto}
.hwb-inbox :is([data-task-window],header) button.to-dismiss{color:var(--hint);padding:0;margin:0;background:none}
.hwb-inbox .to-dialog-heading .to-dismiss:hover{background:var(--mist)}
.hwb-inbox [data-edit]{display:grid;grid-template-columns:minmax(0,1fr);gap:9px;font-size:13px}
.hwb-inbox .to-edit-title .to-name{display:grid;grid-template-columns:minmax(0,1fr);flex:1;min-width:0;gap:4px;color:var(--hint);font-size:12px;font-weight:400}
.hwb-inbox .to-edit-title .to-name input{font-size:15px;color:var(--ink);padding:8px 10px}
.hwb-inbox .to-edit-title .plan-title small{display:block;font-size:12px;color:var(--hint);font-weight:400}
.hwb-inbox .to-edit-title{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;overflow-wrap:anywhere;font-size:16px;font-weight:550}
.hwb-inbox .to-related button{padding:3px 4px;color:var(--hint);font-size:12px}
.hwb-inbox [data-task-window] [data-assignment]{margin-top:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr));gap:10px}
.hwb-inbox [data-task-window] [data-assignment] :is(input,button,select){max-width:100%;width:100%;padding:7px 9px;font-size:14px}
.hwb-inbox [data-task-window] :is([data-assign-controls],[data-add-category]){display:grid;gap:4px;min-width:0;grid-template-columns:minmax(0,1fr)}
.hwb-inbox [data-task-window] [data-add-category]>span{width:100%}
.hwb-inbox [data-task-window] .to-star span{display:inline}
.hwb-inbox [data-task-window] [data-to=cancel],.hwb-inbox [data-to=dismiss-add]{color:var(--ink)}
.hwb-inbox [data-task-window] .to-line>label{max-width:100%}
.hwb-inbox [data-task-window] .to-line>label>select{min-width:0;max-width:215px;text-overflow:ellipsis}
.hwb-inbox footer{justify-content:center;padding:6px}
.hwb-inbox .to-empty{text-align:center;padding:clamp(22px,8vh,72px) 0;font-size:14px}
.hwb-inbox .to-empty svg{width:42px;height:42px;margin:0 auto 13px;stroke-width:1.15;color:color-mix(in srgb,var(--tone) 72%,var(--hint))}
.hwb-inbox [data-todo-notice]{padding:6px var(--pad) 12px;min-height:36px;overflow-wrap:anywhere}
.hwb-inbox[aria-busy=true] [data-todo-notice]:empty::before{content:'处理中…'}
.hwb-inbox [role=status] button{padding-block:0}
.hwb-inbox [data-filters]{font-size:13px}
.hwb-inbox [data-filters] select{flex:1 1 9em;min-width:0;max-width:100%}
.hwb-inbox [data-filters] label{white-space:nowrap}
.hwb-inbox .to-checks{display:flex;align-items:center;flex-wrap:wrap;gap:7px}
.hwb-inbox [data-filters] :is(select,button){font-size:13px;text-overflow:ellipsis}
.hwb-inbox [data-filters] [data-period]{flex:1 1 7em}
.hwb-inbox [data-filters] [data-saved-filter]{flex:1 1 8em;color:var(--to-accent)}
.hwb-inbox [data-filters] [data-to=reset-filter]{color:var(--hint)}
.hwb-inbox [data-filters] [data-to=reset-filter]:disabled{display:none}
.hwb-inbox [data-filters]:has([data-filter-editor])>:not([data-filter-editor]){display:none}
.hwb-inbox [data-filter-editor]{width:100%}
.hwb-inbox [data-filter-name]{flex:1 1 9em}
.hwb-inbox [data-filter-summary]{padding:3px 8px;text-align:left;max-width:100%;font-size:12px;background:var(--mist);font-weight:500}
.hwb-inbox [data-to=remove-filter]{color:var(--b3-theme-error,var(--hint))}
.hwb-inbox [data-week] strong,.hwb-inbox .to-group{color:var(--hint);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
.hwb-inbox .to-group:first-child{margin-top:0}
.hwb-inbox .to-days{display:grid;grid-template-columns:24px repeat(7,minmax(0,1fr)) 24px;gap:2px}
.hwb-inbox .to-days button{padding:5px 0;color:var(--ink);font-size:15px;font-variant-numeric:tabular-nums}
.hwb-inbox .to-days small{display:block;font-size:11px;color:var(--hint)}
.hwb-inbox .to-days button[aria-pressed=true]{background:var(--to-accent);color:var(--b3-theme-on-primary,var(--paper));font-weight:600}
.hwb-inbox .to-days button[aria-pressed=true] small{color:inherit}
.hwb-inbox [data-to=every-day][aria-pressed=true]{color:var(--hint)}
.hwb-inbox :is([data-tools],[data-settings]){padding:15px var(--pad);border-top:1px solid var(--line)}
.hwb-inbox [data-settings] h3:first-child{margin-top:0}
.hwb-inbox [data-tools] nav{gap:0;padding:3px;background:var(--mist);border-radius:10px;max-width:320px;margin:auto}
.hwb-inbox [data-tools] nav button{flex:1;color:var(--hint);min-height:30px;padding:4px 2px}
.hwb-inbox [data-tools] nav [aria-pressed=true]{background:var(--paper);color:var(--ink);font-weight:600;box-shadow:0 1px 4px var(--line)}
.hwb-inbox [data-tool-body]{padding:20px 2px 2px;max-width:610px;margin:auto}
@media(min-width:700px){
  .hwb-inbox:not([data-compose]):has([data-main]:not([hidden])){background:linear-gradient(to right,var(--sidebar) var(--rail),var(--line) var(--rail) calc(var(--rail) + 1px),transparent 0),var(--paper)}
  .hwb-inbox:not([data-compose]):has([data-main]:not([hidden])) header strong{width:calc(var(--rail) - var(--pad));padding-right:12px;margin-right:12px}
  .hwb-inbox:not([data-compose]):has([data-main]:not([hidden])) [data-todo-notice]{padding-left:calc(var(--rail) + var(--pad))}
}
@media(max-width:699px){
  .hwb-inbox{--pad:16px}
  .hwb-inbox header{padding:10px var(--pad);gap:2px}
  .hwb-inbox [data-main]{flex-direction:column;gap:13px}
  .hwb-inbox [data-main] nav{flex-direction:row;flex:none;padding:3px var(--pad) 9px;border-bottom:1px solid var(--line)}
  .hwb-inbox [data-tab]{flex:1;flex-direction:column;justify-content:center;gap:3px;font-size:12px;padding:6px 0;white-space:nowrap}
  .hwb-inbox .to-list-heading{font-size:22px}
  .hwb-inbox .to-list{gap:10px}
}
@media(max-width:480px){
  .hwb-inbox{--pad:12px;width:97vw;height:94vh}
  .hwb-inbox header strong{font-size:15px}
  .hwb-inbox header button{font-size:12px;padding-inline:5px}
  .hwb-inbox .to-icon{width:26px}
  .hwb-inbox .to-line,.to-row{gap:4px}
  .hwb-inbox .to-list{gap:8px}
  .hwb-inbox .to-row{display:grid;grid-template-columns:25px minmax(0,1fr) auto auto;row-gap:0;padding:6px 0}
  .hwb-inbox [data-settings] .to-row{display:flex}
  .hwb-inbox .to-task{padding:4px 0}
  .hwb-inbox .to-row:has(.to-quick-focus){grid-template-columns:25px minmax(0,1fr) auto auto auto}
  .hwb-inbox .to-row time{grid-area:2/2/3/-1}
  .hwb-inbox article .to-row::after{left:29px}
  .hwb-inbox .to-days{gap:0}
  .hwb-inbox .to-days small{font-size:10px}
  .hwb-inbox [data-to=tools] svg{display:none}
  .hwb-inbox :is([data-add-schedule],[data-edit]) input[type=time]{padding-inline:3px}
}
@media(max-width:395px){
  .hwb-inbox [data-to=work]{order:-1;padding-inline:2px}
  .hwb-inbox [data-to=work] span{display:none}
}
@media(max-width:350px){
  .hwb-inbox header{padding-inline:9px;gap:1px}
  .hwb-inbox header button{padding-inline:4px}
  .hwb-inbox [data-to=close]{margin-left:0}
}
@media(max-width:319px){
  .hwb-inbox header{flex-wrap:wrap}
}
${documentCss('.hwb-inbox [data-edit]')}
.hwb-inbox[data-compose]{width:min(500px,94vw);height:fit-content}
.hwb-inbox[data-compose] header{padding:18px var(--pad) 10px}
.hwb-inbox[data-compose] [data-add-group]{min-width:0;margin-left:6px;font-size:13px;color:var(--hint);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hwb-inbox[data-compose] .to-list{padding:3px var(--pad) 16px;flex:auto}
.hwb-inbox[data-compose] [data-assignment]{margin-top:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(155px,100%),1fr));gap:10px}
.hwb-inbox[data-compose] .to-star{padding-inline:3px}
.hwb-inbox[data-compose] [data-assignment] [data-assign-controls] button{color:var(--to-accent)}
.hwb-inbox[data-compose] [data-location]{margin-top:12px}
.hwb-inbox[data-compose] [data-destination]{max-width:min(100%,220px)}
.hwb-inbox[data-compose] footer{justify-content:flex-end;gap:8px;padding:18px 0 0}
.hwb-inbox[data-compose] [data-to=close]{margin:0;color:var(--ink);padding:7px 16px}
.hwb-inbox[data-compose] .to-submit{width:auto;height:auto;border-radius:8px;padding:7px 18px}
.hwb-inbox[data-compose] [data-todo-notice]:empty{display:none}
.hwb-inbox [data-level]{--indent:clamp(0px,calc(var(--depth)*18px),23%);margin-inline-start:var(--indent)}
.hwb-inbox [data-level]>.to-row{padding-inline-start:23px}
.hwb-inbox [data-level]>.to-row::after{inset-inline-start:51px}
.hwb-inbox [data-to=fold],.hwb-inbox :is([data-to=quick-child],[data-to=add-child]){padding:3px;color:var(--hint);display:grid;place-items:center}
.hwb-inbox [data-to=fold]{position:absolute;inset-inline-start:0;top:50%;transform:translateY(-50%)}
.hwb-inbox [data-to=fold] svg{width:15px;height:15px}
.hwb-inbox [data-to=fold][aria-expanded=true] svg{transform:rotate(90deg)}
.hwb-inbox [data-to=fold]:hover,.hwb-inbox :is([data-to=quick-child],[data-to=add-child]):hover{color:var(--to-accent)}
.hwb-inbox .to-task [data-progress]{display:inline-block;margin-inline-start:8px;font-size:12px;font-variant-numeric:tabular-nums;font-weight:400}
.hwb-inbox [data-inline-child]{margin:2px 2px 10px 23px}
.hwb-inbox [data-tree-root]{position:relative}
.hwb-inbox [data-tree-root]::after{content:"拖到这里移到顶层";position:absolute;inset:0;display:grid;place-items:center;background:var(--paper);color:var(--to-accent);border:1px dashed currentColor;border-radius:8px;font-size:13px}
.hwb-inbox [data-tree-root][data-drop-on]::after{background:color-mix(in srgb,var(--to-accent) 12%,var(--paper))}
.hwb-inbox [data-moving] [data-drop-on]{outline:1px solid var(--to-accent);outline-offset:-1px;background:color-mix(in srgb,var(--to-accent) 11%,var(--paper));border-radius:8px}
.hwb-inbox [data-results]:has([data-level]){container:task-tree / inline-size}
@container task-tree (max-width:540px){
  .hwb-inbox [data-results] article[data-level]>.to-row{display:grid;grid-template-columns:25px minmax(0,1fr);grid-auto-columns:auto;grid-auto-flow:column;padding-inline-start:21px;column-gap:3px;row-gap:0}
  .hwb-inbox [data-level]>.to-row>:not(time,[data-to=fold]){grid-row:1}
  .hwb-inbox [data-level]>.to-row time{grid-area:2/2/3/4;margin-inline-end:0}
  .hwb-inbox [data-level]>.to-row .to-task{padding-block:5px}
  .hwb-inbox [data-level]>.to-row [data-to=source]{padding-inline:2px;width:auto}
  .hwb-inbox [data-level]>.to-row [data-to=fold]{inset-inline-start:0}
  .hwb-inbox [data-level]{--indent:clamp(0px,calc(var(--depth)*14px),16%)}
}
@media(forced-colors:active){
  .hwb-inbox .to-symbol,.to-row [role=checkbox]{border:1px solid ButtonText}
  .hwb-inbox button[aria-pressed=true]{outline:2px solid Highlight}
}
`;

// The host already owns the workbench navigation and page size. The task
// filters become a single segmented row even on a wide desktop.
export const INLINE_TODO_CSS=`
.hwb-inbox[data-inline]{
  container:task-panel / inline-size;
  --pad:clamp(14px,3.6cqw,46px);
  position:relative;inset:auto;min-width:0;min-height:0;width:100%;height:100%;max-width:1150px;max-height:none;
  margin:0 auto;border:none;border-radius:0;box-shadow:none;overflow:auto;overscroll-behavior:contain
}
.hwb-inbox[data-inline]:not([data-compose]):has([data-main]:not([hidden])){background:var(--paper)}
.hwb-inbox[data-inline] header{padding:25px var(--pad) 16px;gap:5px;flex-wrap:wrap}
.hwb-inbox[data-inline] header [data-heading],
.hwb-inbox[data-inline]:not([data-compose]):has([data-main]:not([hidden])) header strong{
  width:auto;max-width:100%;padding:0;margin:0;line-height:1.4;font-size:clamp(21px,3.4cqw,27px);letter-spacing:-.025em
}
.hwb-inbox[data-inline] [data-view-count]{font-variant-numeric:tabular-nums;font-size:14px;color:var(--hint);margin-inline-start:5px}
.hwb-inbox[data-inline] [data-main]{flex-direction:column;gap:0}
.hwb-inbox[data-inline] .to-list{gap:13px;padding:3px var(--pad) 10px;scrollbar-width:thin}
.hwb-inbox[data-inline] .to-list-heading{gap:8px;flex-wrap:wrap}
.hwb-inbox[data-inline] .to-list-heading:not(:has(nav:not([hidden]),select:not([hidden]),[data-task-project-filter]:not([hidden]),[data-filter-summary]:not([hidden]),[data-to=select]:not([hidden]))){display:none}
.hwb-inbox[data-inline] [data-main] nav{
  flex:none;max-width:100%;flex-direction:row;gap:1px;background:var(--mist);border-radius:9px;border:0;
  padding:3px;overflow:visible
}
.hwb-inbox[data-inline] [data-tab]{
  border-radius:7px;flex:none;color:var(--hint);white-space:nowrap;font-size:13px;
  padding:4px clamp(8px,1.4cqw,18px);line-height:1.55
}
.hwb-inbox[data-inline] [data-tab][aria-pressed=true]{
  background:var(--paper);color:var(--ink);box-shadow:0 1px 4px var(--line)
}
.hwb-inbox[data-inline] .to-symbol{display:none}
.hwb-inbox[data-inline] [data-category-filter]{margin:0 0 0 auto}
.hwb-inbox[data-inline] [data-task-project-filter]{
  position:relative;margin-inline-start:auto;max-width:min(158px,46%);padding:4px 24px 4px 9px;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 13px/1.4 var(--hwb-font,sans-serif);
  color:var(--hint);background:var(--mist);border-radius:8px
}
.hwb-inbox[data-inline] [data-task-project-filter]::after{
  content:"";position:absolute;right:10px;top:calc(50% - 5px);width:6px;height:6px;
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)
}
.hwb-inbox[data-inline] [data-task-project-filter]:is(.to-selected,:hover,[aria-expanded=true]){color:var(--to-accent)}
.hwb-inbox[data-inline] [data-task-project-filter]:not([hidden])+[data-category-filter]{margin-inline-start:0}
.hwb-inbox[data-inline] [data-add]>.to-line{padding-block:6px}
.hwb-inbox[data-inline] [data-assignment]{margin-top:9px}
.hwb-inbox[data-inline] [data-todo-notice],
.hwb-inbox[data-inline]:not([data-compose]):has([data-main]:not([hidden])) [data-todo-notice]{
  padding:8px var(--pad) 12px;flex:none
}
.hwb-inbox[data-inline]:not([aria-busy=true]) [data-todo-notice]:empty{display:none}
.hwb-inbox[data-inline] > [data-todo-notice][data-confirmation]:not(:empty){
  position:absolute;inset:auto 0 18px;z-index:1;width:fit-content;max-width:90%;margin:auto;
  background:var(--ink);color:var(--paper);padding:7px 14px!important;border-radius:9px;min-height:0;
  pointer-events:none;animation:to-confirmed 2.4s forwards
}
@keyframes to-confirmed{0%,85%{opacity:1}100%{opacity:0;visibility:hidden}}
.hwb-inbox[data-inline] [data-results]{min-height:125px}
.hwb-inbox[data-inline] [data-results] .to-empty{padding:clamp(22px,8vh,72px) 0}
.hwb-inbox[data-inline] .to-row{min-height:51px}
.hwb-inbox[data-inline] .to-row .to-task{font-size:15px}
@container task-panel (max-width: 640px){
  .hwb-inbox[data-inline] [data-filters]{gap:5px}
  .hwb-inbox[data-inline] [data-filters] select{flex:1 1 27%;padding:5px;font-size:12px}
  .hwb-inbox[data-inline] [data-filters] :is(button,label){gap:3px;font-size:12px}
  .hwb-inbox[data-inline] [data-filters] button:not(.to-primary){padding-inline:5px}
  .hwb-inbox[data-inline] [data-filters] .to-checks{margin-inline-end:auto}
  .hwb-inbox[data-inline] header{padding-block:14px 10px;gap:2px}
  .hwb-inbox[data-inline] header button{padding-inline:6px;font-size:12px}
  .hwb-inbox[data-inline] header .to-icon{width:28px;padding:0}
  .hwb-inbox[data-inline] .to-list{gap:10px}
  .hwb-inbox[data-inline] [data-assign-controls] :is(select,button){max-width:min(155px,60cqw)}
  .hwb-inbox[data-inline] [data-category-filter]{max-width:min(150px,100%);margin-inline-start:0}
  .hwb-inbox[data-inline] .to-row{gap:4px}
  .hwb-inbox[data-inline] article .to-row{display:grid;grid-template-columns:25px minmax(0,1fr) auto auto;row-gap:0;padding:6px 0}
  .hwb-inbox[data-inline] article .to-row:has(.to-quick-focus){grid-template-columns:25px minmax(0,1fr) auto auto auto}
  .hwb-inbox[data-inline] .to-row time{grid-area:2/2/3/-1;margin-inline-end:0}
  .hwb-inbox[data-inline] article .to-row::after{left:29px}
  .hwb-inbox[data-inline] .to-task{padding:4px 0}
  .hwb-inbox[data-inline] [data-tools] svg{display:none}
  .hwb-inbox[data-inline] .to-days{gap:0}
  .hwb-inbox[data-inline] .to-days small{font-size:10px}
}
@container task-panel (max-width: 470px){
  .hwb-inbox[data-inline] header .to-spacer{flex:1 0 100%;height:0}
  .hwb-inbox[data-inline] header [data-heading]{max-width:calc(100% - 50px)}
  .hwb-inbox[data-inline] [data-to=tools] svg{display:none}
  .hwb-inbox[data-inline] [data-to=reload]{margin-left:auto}
  .hwb-inbox[data-inline] [data-tab]{padding:4px 8px}
  .hwb-inbox[data-inline] [data-main] nav{flex-wrap:wrap}
}
`;
