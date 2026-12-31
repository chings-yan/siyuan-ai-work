import {reviewStyles} from '../work/schedule-review.ts';

export const boardCss=reviewStyles+`
.hwb-inbox[data-inline] [data-view-count]{order:0}
.hwb-inbox [data-layout-switch]{display:inline-flex;align-items:center;gap:1px;padding:3px;margin-inline-start:8px;background:var(--mist);border-radius:9px}
.hwb-inbox:has([data-main][hidden]) header :is([data-layout-switch],[data-to=new-task],[data-to=more],[data-color-settings]){display:none}
.hwb-inbox[data-board] [data-results]:has([data-no-results]){display:block}
.hwb-inbox[data-browse] [data-no-results]{color:var(--hint)}
.hwb-inbox[data-browse] [data-task-scope]{display:flex;flex-wrap:wrap;align-items:center;gap:8px;flex:none}
.hwb-inbox[data-browse] [data-task-scope] [data-list-label]{display:inline;color:var(--hint);font-size:13px;margin-inline-end:3px}
.hwb-inbox[data-browse] [data-task-scope] [data-view-count]{margin-inline-start:auto;font-size:12px}
.hwb-inbox[data-browse] [data-task-scope] [data-to=select]{margin-inline-start:0}
.hwb-inbox[data-browse] [data-task-scope] :is([data-tag-filter],[data-task-project-filter]){
  position:relative;max-width:min(240px,42%);padding:5px 25px 5px 29px;line-height:1.5;white-space:nowrap;overflow:hidden;
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:9px;text-overflow:ellipsis
}
.hwb-inbox [data-task-scope] :is([data-tag-filter],[data-task-project-filter])::after{
  content:"";position:absolute;right:10px;top:calc(50% - 5px);width:6px;height:6px;
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)
}
.hwb-inbox [data-task-scope] :is([data-tag-filter],[data-task-project-filter])::before{
  content:"";position:absolute;left:10px;top:50%;transform:translateY(-50%);width:13px;height:10px;
  background:currentColor;opacity:.72;clip-path:polygon(0 0,38% 0,52% 19%,100% 19%,100% 100%,0 100%)
}
.hwb-inbox [data-task-scope] [data-tag-filter]::before{
  width:11px;height:13px;clip-path:polygon(0 0,100% 0,100% 100%,50% 72%,0 100%)
}
.hwb-inbox[data-browse] [data-task-scope] :is([data-tag-filter],[data-task-project-filter]):is(.to-selected,:hover,[aria-expanded=true]){
  color:var(--to-accent);background:color-mix(in srgb,var(--to-accent) 9%,var(--paper));border-color:color-mix(in srgb,var(--to-accent) 34%,transparent)
}
.hwb-inbox[data-browse] [data-task-scope] [data-to=clear-scope]{color:var(--hint);font-size:12px;padding-inline:5px}
.hwb-inbox[data-browse] [data-to=new-task]{gap:4px;padding:6px 12px}
.hwb-inbox[data-browse] [data-to=new-task][data-draft]::after{content:"";background:currentColor;border-radius:50%;width:5px;height:5px}
.hwb-inbox[data-browse] [data-task-more]{
  position:fixed;z-index:1;display:grid;border:1px solid var(--line);border-radius:12px;padding:5px;
  background:var(--paper);color:var(--ink);box-shadow:var(--b3-dialog-shadow,0 6px 18px var(--line))
}
.hwb-inbox[data-browse] [data-task-more] [data-color-settings] span{display:inline}
.hwb-inbox[data-browse] [data-task-more] button{display:flex;width:100%;justify-content:flex-start;padding:6px 10px;color:var(--ink);border-radius:7px;gap:6px}
.hwb-inbox[data-browse] [data-task-more] [data-to=reload]::after{content:"刷新任务"}
.hwb-inbox[data-browse] [data-add-target]{margin-inline-end:auto;font-size:12px;overflow-wrap:anywhere;text-align:start}
.hwb-inbox[data-browse] [data-add-target][data-outside]{color:var(--to-accent)}
.hwb-inbox[data-browse] [data-task-window] .to-submit{width:auto;height:auto;border-radius:8px;padding:7px 18px}
.hwb-inbox[data-browse] [data-task-window] [data-add] footer{flex-wrap:nowrap}
.hwb-inbox[data-browse] [data-card-text]{min-width:0;flex:1;display:flex;flex-direction:column;align-items:stretch;padding:5px 0;overflow-wrap:anywhere}
.hwb-inbox[data-browse] [data-card-text] .to-task{padding:1px 0}
.hwb-inbox[data-browse] [data-card-text] small{display:block;line-height:1.55}
.hwb-inbox[data-browse] [data-card-text] [data-item-note]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hwb-inbox[data-browse] [data-card-text] small button{
  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:bottom;
  font:inherit;color:var(--hint);padding:0 2px;border-radius:4px
}
.hwb-inbox[data-browse] [data-card-text] small button:hover{color:var(--to-accent);text-decoration:underline}
.hwb-inbox[data-browse] [aria-checked=true]+[data-card-text] .to-task{color:var(--hint);text-decoration:line-through}
.hwb-inbox[data-browse] article[data-revealed]{box-shadow:inset 0 0 0 1px var(--to-accent);border-radius:8px}
.hwb-inbox [data-task-status]{
  display:inline-flex;align-items:stretch;gap:1px;margin-inline-start:auto;max-width:100%;padding:3px;
  border-radius:9px;background:var(--mist);font-variant-numeric:tabular-nums
}
.hwb-inbox [data-task-status] button{
  display:flex;align-items:baseline;justify-content:center;gap:6px;min-height:26px;
  padding:4px 12px;border-radius:7px;line-height:1.4;white-space:nowrap;color:var(--hint)
}
.hwb-inbox [data-task-status] small{font-size:12px;font-weight:500}
.hwb-inbox [data-task-status] [aria-pressed=true]{
  color:color-mix(in srgb,var(--to-accent) 78%,var(--ink));font-weight:600;background:var(--paper);box-shadow:0 1px 4px var(--line)
}
.hwb-inbox [data-task-start]{justify-content:space-between;flex-wrap:wrap;padding-bottom:14px;margin-bottom:12px;border-bottom:1px solid var(--line)}
.hwb-inbox [data-list-title]{
  display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:6px;min-height:38px;
  position:sticky;top:-3px;z-index:1;background:var(--paper);border-bottom:1px solid var(--line)
}
.hwb-inbox [data-list-title] h3{margin:0;font-weight:600}
.hwb-inbox [data-list-title] footer{font-variant-numeric:tabular-nums}
.hwb-inbox[data-history] article .to-row{min-height:40px;padding-block:3px}
.hwb-inbox[data-history] [data-card-text]{padding-block:3px}
.hwb-inbox[data-history] .to-row .to-task{font-size:14px}
.hwb-inbox[data-history] article time{color:var(--hint);max-width:38%;white-space:normal;overflow-wrap:anywhere}
.hwb-inbox[data-browse] [data-results]{scroll-padding-top:40px}
.hwb-inbox[data-browse] [data-no-results] div{margin-top:6px}
.hwb-inbox[data-browse] > [data-todo-notice]:empty{display:none}
@container task-panel (max-width:850px){
  .hwb-inbox [data-task-status] button{padding-inline:8px}
}
@container task-panel (max-width:640px){
  .hwb-inbox [data-task-status]{flex:1 0 100%;order:1}
  .hwb-inbox [data-task-status] button{flex:1;gap:4px;font-size:12px;padding:5px 2px;flex-wrap:wrap}
  .hwb-inbox [data-task-status] small{font-size:11px}
  .hwb-inbox[data-browse] [data-task-scope] [data-to=select]{margin-inline-start:auto}
  .hwb-inbox[data-history] article time{max-width:none}
  .hwb-inbox[data-browse] [data-task-scope]{gap:5px}
  .hwb-inbox[data-browse] [data-task-scope] [data-list-label]{display:none}
  .hwb-inbox[data-browse] header [data-to=fields] span{display:none}
  .hwb-inbox[data-browse] [data-task-scope] :is([data-tag-filter],[data-task-project-filter]){max-width:47%;padding-left:8px}
  .hwb-inbox[data-browse] [data-task-scope] :is([data-tag-filter],[data-task-project-filter])::before{display:none}
}
.hwb-inbox[data-inline] [data-layout]{padding:4px 13px;min-height:26px;line-height:1.4;border-radius:7px}
.hwb-inbox [data-layout][aria-pressed=true]{background:var(--paper);font-weight:600;color:var(--ink);box-shadow:0 1px 4px var(--line)}
.hwb-inbox[data-board] [data-results]{
  display:grid;grid-auto-rows:minmax(0,1fr);grid-template-columns:repeat(3,minmax(0,1fr));
  gap:12px;min-height:220px;overscroll-behavior:contain;padding-bottom:8px
}
.hwb-inbox[data-board] [data-results]:has([data-lane=done]){grid-template-columns:repeat(4,minmax(0,1fr))}
.hwb-inbox[data-board] [data-lane]{
  display:flex;min-width:0;flex-direction:column;min-height:0;
  border-radius:12px;background:color-mix(in srgb,var(--ink) 3.5%,transparent);padding:0 4px 4px
}
.hwb-inbox [data-lane-title]{display:flex;align-items:center;gap:8px;min-height:43px;padding:5px 10px;color:var(--ink)}
.hwb-inbox [data-lane-title] strong{font-size:14px;font-weight:600}
.hwb-inbox [data-lane-title] small{font-size:12px;color:var(--hint);font-variant-numeric:tabular-nums}
.hwb-inbox [data-lane=today] [data-lane-title] strong{color:var(--to-accent)}
.hwb-inbox [data-lane-pages]{display:flex;align-items:center;margin-left:auto;font-size:12px;color:var(--hint);white-space:nowrap;font-variant-numeric:tabular-nums}
.hwb-inbox [data-lane-pages] button{padding:0;width:26px;height:28px;font:19px/1 system-ui;color:var(--hint)}
.hwb-inbox [data-cards]{flex:1 1 auto;min-height:0;padding:2px 3px;overflow:auto;overscroll-behavior-y:contain;scrollbar-width:thin}
.hwb-inbox [data-cards]>p{margin:0;padding:18px 6px;text-align:center;font-size:12px;line-height:1.6;border-radius:9px;border:1px dashed var(--line)}
.hwb-inbox [data-lane] article{border-radius:10px;border:1px solid var(--line);background:var(--paper);margin-bottom:8px;padding:9px 7px 5px;cursor:grab}
.hwb-inbox [data-lane] article:focus-within{border-color:var(--to-accent)}
.hwb-inbox[data-board] [data-lane] article .to-row,
.hwb-inbox[data-board] [data-lane] article .to-row:has(.to-quick-focus){
  display:grid;align-items:start;grid-template-columns:25px minmax(0,1fr) 22px;gap:2px 5px;min-height:0;padding:0
}
.hwb-inbox [data-lane] .to-row::after{display:none}
.hwb-inbox[data-board] [data-lane] .to-row .to-task{padding:2px 0;line-height:1.5;font-size:14px;min-width:0}
.hwb-inbox [data-lane] .to-task>span{font-weight:500}
.hwb-inbox[data-board] [data-card-text]{padding:0}
.hwb-inbox [data-lane] .to-task small{margin-top:4px;line-height:1.5}
.hwb-inbox [data-lane] [data-card-actions]{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:2px}
.hwb-inbox[data-board] [data-results] [data-lane] [data-card-actions] time{margin:0 auto 0 3px;white-space:normal;overflow-wrap:anywhere}
.hwb-inbox [data-lane] [data-card-actions] [data-to=source]{width:auto;padding-inline:3px;font-size:12px}
.hwb-inbox[data-board] [data-todo-notice] button{min-height:30px}
.hwb-inbox [data-grip]{color:var(--hint);padding:0;display:grid;place-items:center;width:22px;height:26px;touch-action:none;user-select:none;cursor:grab}
.hwb-inbox [data-lane] article[data-dragging]{opacity:.48}
.hwb-inbox[data-board] [data-lane][data-drop]{background:color-mix(in srgb,var(--to-accent) 9%,transparent);box-shadow:inset 0 0 0 2px var(--to-accent)}
@container task-panel (max-width:900px){
  .hwb-inbox[data-board] [data-results]{gap:7px}
  .hwb-inbox[data-board] [data-results]:has([data-lane=done]){grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:minmax(190px,1fr)}
  .hwb-inbox [data-lane-title]{gap:4px;padding-inline:5px;flex-wrap:wrap}
  .hwb-inbox [data-lane-title] strong{font-size:13px}
  .hwb-inbox [data-lane-pages] button{width:24px}
  .hwb-inbox[data-board] [data-lane] .to-row .to-task{font-size:13.5px}
}
@container task-panel (max-width:640px){
  .hwb-inbox[data-board] [data-results],.hwb-inbox[data-board] [data-results]:has([data-lane=done]){
    grid-template-columns:minmax(0,1fr);grid-auto-rows:max-content;align-content:start
  }
  .hwb-inbox[data-board] [data-lane]{max-height:min(460px,70dvh)}
  .hwb-inbox [data-cards]{overscroll-behavior-y:auto}
  .hwb-inbox[data-inline] [data-layout]{padding-inline:8px;font-size:12px}
  .hwb-inbox[data-inline] [data-layout-switch]{margin-inline-start:auto}
  .hwb-inbox[data-browse] header [data-to=more]{padding-inline:3px;letter-spacing:-1px}
  .hwb-inbox[data-browse] header [data-to=new-task]{padding-inline:8px;margin-inline-start:auto}
}
@media(pointer:coarse){
  .hwb-inbox[data-browse] :is([data-task-status],[data-lane-pages],[data-layout-switch],[data-task-scope],[data-list-title]) button{min-height:44px}
  .hwb-inbox [data-lane-pages] button{min-width:36px}
}
.hwb-inbox :is(dialog[data-board-dialog],dialog[data-schedule-review]){
  background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:15px;box-shadow:var(--b3-dialog-shadow,0 10px 32px var(--line));
  font:inherit;margin:auto;padding:20px;max-width:calc(100vw - 24px)
}
.hwb-inbox [data-board-dialog]{width:340px}
.hwb-inbox [data-board-dialog]::backdrop{background:var(--b3-mask-background,var(--line))}
.hwb-inbox [data-board-dialog] strong{display:block;margin-bottom:16px;max-height:5em;overflow:auto;overflow-wrap:anywhere}
.hwb-inbox [data-board-dialog] label{justify-content:space-between}
.hwb-inbox [data-move-actions]{margin-top:18px;display:flex;justify-content:flex-end;gap:6px}
.hwb-inbox [data-move-options]{display:flex;gap:6px;flex-wrap:wrap}
.hwb-inbox [data-move-options] button{background:var(--mist);color:var(--ink);flex:1}
.hwb-inbox [data-choice=cancel]{color:var(--hint)}
.hwb-inbox [data-choice=save]{background:var(--to-accent);color:var(--b3-theme-on-primary,var(--paper))}
`;
