import {reviewStyles} from '../work/schedule-review.ts';

export const boardCss=reviewStyles+`
.hwb-inbox[data-inline] [data-view-count]{order:0}
.hwb-inbox [data-layout-switch]{display:inline-flex;align-items:center;gap:1px;padding:3px;margin-inline-start:8px;background:var(--mist);border-radius:9px}
.hwb-inbox:has([data-main][hidden]) header :is([data-layout-switch],[data-category-filter],[data-board-basis]),
.hwb-inbox[data-board] [data-view-count]{display:none}
.hwb-inbox [data-board-basis]{margin-inline-start:5px;color:var(--hint);font-size:12px;white-space:nowrap}
.hwb-inbox[data-board] header [data-category-filter]{margin-inline-start:0;max-width:145px;font-size:13px}
.hwb-inbox[data-inline] [data-layout]{padding:4px 13px;min-height:26px;line-height:1.4;border-radius:7px}
.hwb-inbox [data-layout][aria-pressed=true]{background:var(--paper);font-weight:600;color:var(--ink);box-shadow:0 1px 4px var(--line)}
.hwb-inbox[data-board] [data-results]{
  display:grid;grid-template-rows:minmax(0,1fr);grid-auto-flow:column;grid-auto-columns:minmax(min(226px,88%),1fr);
  gap:12px;min-height:220px;overscroll-behavior:contain;padding-bottom:8px
}
.hwb-inbox[data-board] [data-lane]{
  display:flex;min-width:0;flex-direction:column;min-height:0;
  border-radius:12px;background:color-mix(in srgb,var(--ink) 3.5%,transparent);padding:0 4px 4px
}
.hwb-inbox [data-lane-title]{display:flex;align-items:center;gap:8px;min-height:43px;padding:5px 10px;color:var(--ink)}
.hwb-inbox [data-lane-title] strong{font-size:14px;font-weight:600}
.hwb-inbox [data-lane-title] small{font-size:12px;color:var(--hint);font-variant-numeric:tabular-nums}
.hwb-inbox [data-lane=today] strong{color:var(--to-accent)}
.hwb-inbox [data-lane-pages]{display:flex;align-items:center;margin-left:auto;font-size:12px;color:var(--hint)}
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
.hwb-inbox [data-lane] .to-task small{margin-top:4px;line-height:1.5}
.hwb-inbox [data-lane] [data-card-actions]{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:2px}
.hwb-inbox[data-board] [data-results] [data-lane] [data-card-actions] time{margin:0 auto 0 3px;white-space:normal;overflow-wrap:anywhere}
.hwb-inbox [data-lane] [data-card-actions] [data-to=source]{width:auto;padding-inline:3px;font-size:12px}
.hwb-inbox[data-board] [data-todo-notice] button{min-height:30px}
.hwb-inbox [data-grip]{color:var(--hint);padding:0;display:grid;place-items:center;width:22px;height:26px;touch-action:none;user-select:none;cursor:grab}
.hwb-inbox [data-lane] article[data-dragging]{opacity:.48}
.hwb-inbox[data-board] [data-lane][data-drop]{background:color-mix(in srgb,var(--to-accent) 9%,transparent);box-shadow:inset 0 0 0 2px var(--to-accent)}
.hwb-inbox[data-board] [data-results]:has([data-edit]){grid-auto-columns:100%}
.hwb-inbox [data-results]:has([data-edit]) [data-lane]:not(:has([data-edit])),
.hwb-inbox [data-lane]:has([data-edit]) :is([data-lane-title],article:not(:has([data-edit])),[data-grip]){display:none}
.hwb-inbox [data-lane] article:has([data-edit]){cursor:auto}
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
