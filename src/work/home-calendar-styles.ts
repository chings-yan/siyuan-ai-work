import {agendaStyles} from "./home-agenda-styles.ts";
export const homeCalendarStyles=`
[data-home-calendar]{
  --hc-book:var(--hwb-link);
  --hc-doc:color-mix(in srgb,var(--b3-card-success-color,var(--hwb-ink)) 72%,var(--hwb-accent));
  --hc-input:color-mix(in srgb,var(--b3-font-color9,var(--b3-theme-secondary,var(--hwb-ink))) 54%,var(--hwb-accent));
  --hc-heat:var(--hc-book);
  min-width:0;max-width:100%;padding-bottom:14px;margin-bottom:20px;border-bottom:1px solid var(--hwb-line);
  font-variant-numeric:tabular-nums;
}
[data-home-calendar][data-selected-metric=documentMs]{--hc-heat:var(--hc-doc)}
[data-home-calendar][data-selected-metric=inputChars]{--hc-heat:var(--hc-input)}
[data-home-calendar] :is(.hc-head,.hc-tabs,.hc-date,.hc-legend,.hc-scale){display:flex;align-items:center;gap:5px}
[data-home-calendar] .hc-head{gap:6px 15px;flex-wrap:wrap}
[data-home-calendar] .hc-head h2{margin:0}
[data-home-calendar] .hc-head button{color:var(--hwb-label);padding:3px 7px;min-height:27px}
[data-home-calendar] .hc-head button:hover{background:var(--hwb-wash);color:var(--hwb-ink)}
[data-home-calendar] .hc-date{margin-inline-start:auto;gap:2px}
[data-home-calendar] .hc-date b{font-weight:550;font-size:14px;text-align:center}
[data-home-calendar] .hc-head svg{width:16px;height:16px}
[data-home-calendar] .hc-head .hc-tabs{border-radius:9px;background:var(--hwb-wash);padding:3px;gap:2px}
[data-home-calendar] .hc-tabs button{padding:2px 14px;min-height:25px;border-radius:6px}
[data-home-calendar] .hc-tabs button[aria-pressed=true]{background:var(--hwb-paper);box-shadow:var(--hwb-raised);color:var(--hwb-ink);font-weight:600}
[data-home-calendar] .hc-head [data-trend-action=today]{color:var(--hwb-link);background:var(--hwb-soft);margin-left:3px}
[data-home-calendar]:not([data-folded]) [data-trend-action=fold] svg{transform:rotate(180deg)}
[data-home-calendar] .hc-main{display:grid;gap:14px;align-items:center;grid-template-columns:minmax(0,1fr);margin-top:14px}
[data-home-calendar] .hc-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;min-width:0}
[data-home-calendar] [data-metric]{text-align:start;padding:8px 10px;color:var(--hwb-ink);border-radius:10px}
[data-home-calendar] [data-metric] span{display:flex;align-items:center;gap:6px;color:var(--hwb-label);font-size:12px}
[data-home-calendar] [data-metric] span:before{content:"";width:7px;height:7px;border-radius:50%;background:var(--hc-book)}
[data-home-calendar] [data-metric=documentMs] span:before{background:var(--hc-doc)}
[data-home-calendar] [data-metric=inputChars] span:before{background:var(--hc-input)}
[data-home-calendar] [data-metric] strong{display:block;font-size:clamp(14px,1.7cqw,17px);line-height:1.5;letter-spacing:-.02em;font-weight:600;margin-top:3px}
[data-home-calendar] [data-metric][aria-pressed=true]{background:color-mix(in srgb,var(--hc-heat) 9%,var(--hwb-paper));color:color-mix(in srgb,var(--hc-heat) 74%,var(--hwb-ink))}
[data-home-calendar] [data-metric][aria-pressed=true] span{color:inherit}
[data-home-calendar] [data-trend-body]{min-width:0}
[data-home-calendar] .hc-matrix{position:relative;padding:3px}
[data-home-calendar] :is(.hc-days,.hc-weekdays,.hc-months){display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:5px}
[data-home-calendar] :is(.hc-weekdays,.hc-months){font-size:12px;color:var(--hwb-label);text-align:center;margin-bottom:5px}
[data-home-calendar] [data-level]{--tint:var(--hwb-wash);background:var(--tint)}
[data-home-calendar] [data-level="1"]{--tint:color-mix(in srgb,var(--hc-heat) 14%,var(--hwb-paper))}
[data-home-calendar] [data-level="2"]{--tint:color-mix(in srgb,var(--hc-heat) 25%,var(--hwb-paper))}
[data-home-calendar] [data-level="3"]{--tint:color-mix(in srgb,var(--hc-heat) 39%,var(--hwb-paper))}
[data-home-calendar] [data-level="4"]{--tint:color-mix(in srgb,var(--hc-heat) 54%,var(--hwb-paper))}
[data-home-calendar] [data-level="5"]{--tint:color-mix(in srgb,var(--hc-heat) 72%,var(--hwb-paper))}
[data-home-calendar] [data-level=missing]{--tint:repeating-linear-gradient(-45deg,var(--hwb-line) 0 2px,var(--hwb-wash) 2px 5px)}
[data-home-calendar] [data-trend-day]{position:relative;display:flex;align-items:center;justify-content:center;min-height:31px;gap:5px;padding:3px 1px 8px;font-size:14px;font-weight:550;color:var(--hwb-ink)}
[data-home-calendar] [data-trend-day][data-future][data-level="0"]{background:color-mix(in srgb,var(--hwb-ink) 2.5%,var(--hwb-paper));color:var(--hwb-label)}
[data-home-calendar] [data-trend-day][aria-current=date]{box-shadow:inset 0 0 0 1.5px var(--hc-heat);font-weight:700}
[data-home-calendar] [data-trend-day]:is(:enabled:hover,:focus-visible){background:var(--tint);outline:2px solid var(--hc-heat);outline-offset:0;color:var(--hwb-ink)}
[data-home-calendar] [data-trend-day]>i{position:absolute;bottom:4px;display:flex;gap:2px}
[data-home-calendar] [data-activity]{display:block;background:var(--hc-book);width:4px;height:4px;border-radius:50%;box-shadow:0 0 0 .5px var(--hwb-paper)}
[data-home-calendar] [data-activity=document]{background:var(--hc-doc)}
[data-home-calendar] [data-activity=task]{background:var(--b3-card-warning-color,var(--hwb-label))}
[data-home-calendar][data-view=week] [data-trend-day]{min-height:58px;line-height:1.2;flex-direction:column;gap:2px;font-size:17px}
[data-home-calendar][data-view=week] [data-trend-day] span{font-size:11px;font-weight:500}
[data-home-calendar] :is(.hc-half,.hc-slice){display:contents}
[data-home-calendar] .hc-half-labels{display:none}
[data-home-calendar][data-view=year] :is(.hc-months,.hc-days){grid-template-columns:repeat(var(--weeks),minmax(0,1fr));gap:3px}
[data-home-calendar][data-view=year] .hc-months{text-align:start;white-space:nowrap;margin-bottom:6px}
[data-home-calendar][data-view=year] .hc-days{grid-template-rows:repeat(7,1fr);grid-auto-flow:column}
[data-home-calendar][data-view=year] [data-trend-day]{min-height:0;aspect-ratio:1;width:100%;border-radius:3px;padding:0}
[data-home-calendar][data-view=year] [data-level="5"]{--tint:var(--hc-heat)}
[data-home-calendar] :is(.hc-loading,.hc-legend,.hc-status,.hc-paused){color:var(--hwb-label);font-size:12px}
[data-home-calendar] .hc-legend{margin:6px 3px 0;min-height:19px;gap:8px;justify-content:space-between}
[data-home-calendar] .hc-legend .hc-scale{margin-inline-start:auto;gap:3px;white-space:nowrap}
[data-home-calendar] .hc-scale i{display:block;width:10px;height:10px;border-radius:2.5px}
[data-home-calendar] .hc-loading{display:grid;place-items:center;min-height:89px}
[data-home-calendar] .hc-status:empty{display:none}
[data-home-calendar]:not([data-view=year]) [data-level="3"]{--tint:color-mix(in srgb,var(--hc-heat) 32%,var(--hwb-paper))}
[data-home-calendar]:not([data-view=year]) [data-level="4"]{--tint:color-mix(in srgb,var(--hc-heat) 40%,var(--hwb-paper))}
[data-home-calendar]:not([data-view=year]) [data-level="5"]{--tint:color-mix(in srgb,var(--hc-heat) 48%,var(--hwb-paper))}
@container work-list (min-width:780px){
  [data-home-calendar][data-view=week] .hc-main{grid-template-columns:minmax(340px,40%) minmax(0,1fr);gap:24px;align-items:start}
  [data-home-calendar][data-view=week] .hc-metrics{margin-top:3px}
}
@container work-list (min-width:600px){
  [data-home-calendar][data-view=month] .hc-main{grid-template-columns:minmax(150px,23%) minmax(0,1fr);gap:32px}
  [data-home-calendar][data-view=month] .hc-metrics{grid-template-columns:1fr;gap:10px}
}
@container work-list (min-width:860px){
  [data-home-calendar][data-view=year] .hc-main{grid-template-columns:165px minmax(0,1fr);gap:22px}
  [data-home-calendar][data-view=year] .hc-metrics{grid-template-columns:1fr;gap:5px}
  [data-home-calendar][data-view=year] [data-metric]{padding-block:5px}
}
@container work-list (max-width:670px){
  [data-home-calendar][data-view=year] .hc-months{display:none}
  [data-home-calendar][data-view=year] .hc-days{display:block}
  [data-home-calendar] .hc-half{display:block}
  [data-home-calendar] .hc-half+.hc-half{margin-top:10px}
  [data-home-calendar] .hc-half-labels{display:grid;grid-template-columns:repeat(6,1fr);font-size:12px;color:var(--hwb-label);margin-bottom:5px}
  [data-home-calendar] .hc-slice{display:grid;grid-auto-flow:column;grid-template-columns:repeat(var(--columns),1fr);grid-template-rows:repeat(7,1fr);gap:clamp(1px,.5cqw,3px)}
  [data-home-calendar] .hc-slice button:first-child{grid-row-start:var(--row)}
  [data-home-calendar][data-view=year] [data-trend-day]{aspect-ratio:auto;height:clamp(8px,3cqw,14px);border-radius:2px}
}
@container work-list (max-width:550px){
  [data-home-calendar] .hc-head{gap:6px}
  [data-home-calendar] .hc-tabs button{padding-inline:11px}
  [data-home-calendar] .hc-date{order:1;width:100%;justify-content:center}
  [data-home-calendar] .hc-metrics{gap:2px;align-items:start}
  [data-home-calendar] [data-metric]{padding:6px}
  [data-home-calendar] .hc-main{margin-top:6px;gap:8px}
  [data-home-calendar] .hc-days{gap:3px}
  [data-home-calendar] .hc-legend:has([data-preview][data-detail]) .hc-scale{display:none}
}
@container work-list (max-width:370px){
  [data-home-calendar] [data-metric] strong{font-size:12px;letter-spacing:-.03em;word-spacing:-2px;word-break:keep-all}
  [data-home-calendar] [data-metric]{padding-inline:4px}
  [data-home-calendar] .hc-date{flex-wrap:wrap}
}
@media(forced-colors:active){
  [data-home-calendar] button:is([aria-pressed=true],[aria-current=date]){outline:2px solid Highlight}
}
${agendaStyles}
`;
