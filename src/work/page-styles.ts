import {reviewStyles} from './schedule-review.ts';
import {dailyStyles} from './daily-styles.ts';
import {dailyTaskStyles} from './daily-tasks.ts';
import {projectTaskStyles} from './project-tasks-styles.ts';
import {graphStyles} from './project-graph-styles.ts';
import {timelineStyles} from './project-timeline-styles.ts';
import {shelfStyles} from './shelf-view.ts';
import {periodStyles} from './work-period-fields.ts';
import {sceneStyles} from "./work-scenes-styles.ts";
import {homeCalendarStyles} from "./home-calendar-styles.ts";
import { surfaceTokens } from './surface.ts';

export const WORK_PAGE_CSS = `
${reviewStyles}
.sac-work-page{
  ${surfaceTokens}
  --feedback-height:44px;
  container:work-page / inline-size;height:100%;overflow:auto;overscroll-behavior:contain;
}
.sac-work-page *{box-sizing:border-box}
.sac-page-inner{
  --work-pad:clamp(16px,3.6cqw,48px);
  max-width:1200px;margin:auto;padding:14px var(--work-pad) 36px;overflow-wrap:anywhere;
}
.sac-page-inner :is(h2,h3,h4){color:inherit;margin:0;line-height:1.4;font-weight:630}
.sac-page-inner h2{font-size:clamp(21px,3.4cqw,27px);letter-spacing:-.025em}
.sac-page-inner h3{font-size:16px}
.sac-page-inner small{display:block;color:var(--hwb-label);margin:6px 0;font-size:12px}
.sac-page-inner :is(button,select,input){
  max-width:100%;min-width:0;min-height:30px;border:0;border-radius:8px;
  padding:5px 10px;font:inherit;font-size:13px;line-height:1.5;background:var(--hwb-wash);color:inherit;
}
.sac-page-inner select option{background:var(--hwb-paper);color:var(--hwb-ink)}
.sac-page-inner input{width:100%;margin-top:6px;min-height:34px;caret-color:var(--hwb-accent)}
.sac-page-inner input::placeholder{color:var(--hwb-label)}
.sac-page-inner :is(button,select,summary){cursor:pointer}
.sac-page-inner button{color:var(--hwb-link);background:transparent;overflow-wrap:anywhere}
.sac-page-inner button:where(:enabled):hover{background:var(--hwb-wash);color:var(--hwb-ink)}
.sac-page-inner :is(button,select):disabled{opacity:.5;cursor:default}
.sac-page-inner :is(button,input,select,summary):focus-visible,.sac-session-group:focus{
  outline:2px solid var(--hwb-accent);outline-offset:1px;
}
.sac-page-inner [data-page-action=create],.sac-material-tools [data-page-action=open-reader]{
  background:var(--hwb-accent);color:var(--b3-theme-on-primary);padding-inline:12px;font-weight:550;
}
.sac-page-inner :is([data-page-action=create],.sac-material-tools [data-page-action=open-reader]):enabled:hover{
  background:color-mix(in srgb,var(--hwb-accent) 89%,var(--hwb-ink));color:var(--b3-theme-on-primary);
}
.sac-page-icon{display:block;flex:none;fill:none;stroke:currentColor;pointer-events:none}
.sac-page-actions,.sac-page-header,.sac-breadcrumb,.sac-section-heading,.sac-workspace-title,.sac-more-results{
  display:flex;align-items:center;min-width:0;flex-wrap:wrap;gap:5px;
}
.sac-tool-action,.sac-more-results button{display:inline-flex;align-items:center;justify-content:center;gap:5px}
.sac-page-header,.sac-section-heading,.sac-workspace-title,.sac-more-results{justify-content:space-between;gap:10px}
.sac-page-header{padding-bottom:12px;border-bottom:1px solid var(--hwb-line)}
.sac-page-header button,.sac-breadcrumb{color:var(--hwb-label);font-size:13px}
.sac-breadcrumb{gap:1px}
.sac-breadcrumb>.sac-page-icon,.sac-more-results svg{width:14px}
.sac-breadcrumb [aria-current]{color:var(--hwb-ink);font-weight:600;padding-inline:5px}
.sac-page-header [data-page-action=refresh]{padding:6px}
.sac-page-header [data-page-action=refresh] span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
.sac-section-heading,.sac-workspace-title{margin:22px 0 14px}
.sac-workspace-title p{margin:4px 0;color:var(--hwb-label)}
.sac-section-heading h3{margin:0}
.sac-page-inner article{min-width:0;overflow-wrap:anywhere}

/* Navigation is rendered once. The real tab width drives both layouts. */
.sac-page-inner[data-work-page=home]{max-width:none;padding:0;min-height:100%;display:grid;grid-template-columns:minmax(0,1fr)}
.sac-home-layout{display:grid;grid-template-columns:clamp(200px,18cqw,232px) minmax(0,1fr)}
.sac-home-main,.sac-home-aside{min-width:0;padding:30px var(--work-pad);container:work-list / inline-size}
.sac-home-main{width:100%;max-width:1150px;justify-self:center}
.sac-home-main .sac-page-header{gap:6px 12px;padding-bottom:16px}
.sac-home-main h2{margin-inline-end:auto}
.sac-home-main .sac-focus-summary{flex-basis:100%;margin-top:0}
.sac-work-search{display:flex;align-items:center;position:relative;width:clamp(195px,34cqw,310px);max-width:100%;min-width:0}
.sac-work-filters{display:flex;gap:8px;align-items:center;max-width:100%;min-width:0}
.sac-page-inner .sac-work-filters select{min-width:0;max-width:min(40%,150px);height:32px;margin:0;white-space:nowrap;text-overflow:ellipsis;font-size:13px}
.sac-page-inner .sac-work-filters select[data-selected]{color:var(--hwb-link);background-color:var(--hwb-soft)}
@container work-list (max-width:805px){
  .sac-work-filters{order:1;width:100%}
  .sac-work-filters .sac-work-search{flex:1;order:0;width:auto;margin:0}
}
.sac-work-search svg{position:absolute;inset-inline-start:10px;color:var(--hwb-label);width:16px}
.sac-page-inner .sac-work-search input{margin:0;padding-inline:32px;min-height:32px}
.sac-work-search input::-webkit-search-cancel-button{display:none}
.sac-work-search svg{pointer-events:none}
.sac-page-inner .sac-work-search [data-search-clear]{position:absolute;inset-inline-end:3px;padding:0;width:26px;height:26px;min-height:0;border-radius:50%;font-size:18px;line-height:1;color:var(--hwb-label)}
.sac-work-search input:placeholder-shown ~ [data-search-clear],
.sac-work-search input:disabled ~ [data-search-clear],
.sac-work-search input[readonly] ~ [data-search-clear]{display:none}
.sac-home-main .sac-page-header .sac-page-actions{gap:6px}
.sac-home-rail{
  grid-row:1/3;min-width:0;padding:22px 12px;display:flex;flex-direction:column;
  background:color-mix(in srgb,var(--hwb-ink) 3.6%,var(--hwb-paper));border-inline-end:1px solid var(--hwb-line);
}
.sac-home-rail strong{display:flex;align-items:center;gap:8px;padding:7px 3px;margin-bottom:26px;font-weight:650;font-size:13px;letter-spacing:-.02em}
.sac-home-rail strong svg{width:22px;height:22px}
.sac-home-brand{font-size:16px;line-height:1.35;letter-spacing:.025em}
.sac-home-brand small{display:block;color:var(--hwb-label);font-size:12px;font-weight:450;letter-spacing:0}
.sac-home-eyebrow{display:block;font-size:12px;color:var(--hwb-label);font-weight:550}
.sac-home-rail .sac-home-eyebrow{margin:0 10px 6px}
.sac-home-statuses,.sac-rail-tools{display:flex;flex-direction:column;gap:3px}
.sac-rail-controls{display:contents}
.sac-home-rail:has(.sac-rail-links) strong{margin-bottom:12px}
.sac-rail-links{display:flex;gap:4px;align-items:center;margin-bottom:12px}
.sac-home-rail .sac-rail-links button{flex:1;justify-content:center;gap:5px;font-size:13px;font-weight:550;padding-inline:6px;background:var(--hwb-wash)}
.sac-home-rail .sac-rail-links button:enabled:hover{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-home-main .sac-page-header{scroll-margin-top:14px}
.sac-rail-tools{margin-top:24px;order:1}
.sac-home-rail button{
  display:flex;gap:9px;align-items:center;justify-content:start;padding:7px 10px;min-height:35px;
  color:inherit;white-space:nowrap;font-size:14px;flex-shrink:0;
}
.sac-home-rail button:hover:enabled{background:color-mix(in srgb,var(--hwb-ink) 6%,transparent)}
.sac-home-rail .sac-page-icon{color:var(--hwb-link)}
.sac-home-rail button[aria-pressed=true]{background:color-mix(in srgb,var(--hwb-accent) 14%,transparent);font-weight:600}
.sac-project-display{margin-inline-start:auto;font-size:13px;color:var(--hwb-label)}
.sac-project-display summary{display:inline-flex;align-items:center;cursor:pointer;gap:6px;padding:5px}
.sac-project-display summary::after{content:"";border:solid currentColor;border-width:0 1px 1px 0;transform:rotate(45deg) translateY(-2px);width:5px;height:5px}
.sac-project-display[open] summary::after{transform:rotate(225deg)}
.sac-project-display[open] summary{color:var(--hwb-link)}
.sac-home-statuses [data-page-action=toggle-summaries]:not([hidden])+.sac-project-display{margin-inline-start:0}
.sac-home-statuses button[role=checkbox]{margin-inline-start:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;white-space:nowrap}
.sac-home-statuses [role=checkbox]::before{content:"";width:13px;height:13px;display:grid;place-items:center;box-sizing:border-box;border:1px solid var(--hwb-label);border-radius:4px}
.sac-home-statuses [role=checkbox][aria-checked=true]::before{content:"✓";background:var(--hwb-link);color:var(--hwb-paper);border-color:transparent;font:700 11px/1 sans-serif}
.sac-home-statuses button span{font-variant-numeric:tabular-nums;font-weight:500;margin-inline-start:auto;font-size:12px;color:var(--hwb-label)}
.sac-home-statuses [aria-pressed=true] span{color:inherit}
.sac-page-grid{container:work-rows / inline-size}
.sac-page-inner [data-work-card]{
  display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;
  gap:0 12px;border-block-end:1px solid var(--hwb-line);padding:4px 6px 4px 0;
}
.sac-card-entry,.sac-card-summary{
  grid-column:1/-1;display:grid;align-items:center;grid-template-columns:32px minmax(0,1fr) auto auto;
  width:100%;text-align:start;gap:5px 14px;
}
.sac-page-inner .sac-card-entry,.sac-card-summary{padding:11px 10px;min-height:67px;color:inherit}
.sac-editable-work .sac-card-entry{grid-column:1}
.sac-project-entry{display:flex;align-items:center;min-width:0;grid-column:1/-1}
.sac-editable-work .sac-project-entry{grid-column:1}
.sac-page-inner [data-page-action=project-color]{
  display:inline-grid;place-items:center;vertical-align:middle;flex:none;width:30px;height:30px;padding:0
}
.sac-project-entry [data-page-action=project-color]{width:42px;height:40px}
.sac-project-entry [data-page-action=project-color],.sac-workspace-title [data-page-action=project-color]{position:relative}
.sac-project-entry [data-page-action=project-color] svg,.sac-workspace-title [data-page-action=project-color] svg{
  position:absolute;bottom:1px;inset-inline-end:0;width:14px;height:14px;stroke-width:2.5;
  background:var(--hwb-paper);color:var(--hwb-label);border-radius:50%
}
.sac-project-summary{grid-column:1/-1;display:flex;align-items:center;min-width:0;gap:8px;padding:0 0 3px 49px}
.sac-project-summary button{padding:2px 7px;min-height:25px;font-size:12px;color:var(--hwb-label)}
.sac-project-summary [data-project-summary]{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-align:start}
.sac-project-summary [data-page-action=project-docs]{display:inline-flex;align-items:center;gap:4px;flex-shrink:0}
.sac-project-summary svg{width:14px;height:14px}
.sac-page-inner [data-project-todos]{color:var(--hwb-label);font-size:13px}
.sac-overview-count{margin:0 6px 8px;font-variant-numeric:tabular-nums}
.sac-page-inner [data-open-todo]{
  display:flex;align-items:center;gap:9px;width:100%;text-align:start;color:var(--hwb-ink);font-size:14px;
  padding:10px 6px;padding-inline-start:calc(6px + var(--level)*min(18px,3cqw));border-bottom:1px solid var(--hwb-line);border-radius:0
}
[data-open-todo] i{display:grid;place-items:center;line-height:1;font-style:normal;flex:none;color:var(--hwb-project);border:1.5px solid currentColor;width:14px;height:14px;border-radius:50%}
[data-open-todo] time{color:var(--hwb-label);font-size:12px;margin-inline-start:auto;flex-shrink:0}
[data-open-todo] time[data-late]{color:var(--b3-theme-error,var(--hwb-link))}
@container work-page (max-width:390px){
  .sac-page-inner [data-open-todo]{display:grid;grid-template-columns:14px 1fr;row-gap:4px}
  [data-open-todo] time{grid-column:2;margin:0}
}
.sac-project-entry .sac-card-entry{padding-inline-start:0;grid-template-columns:0 minmax(0,1fr) auto auto}
.sac-project-entry .sac-card-entry::before{content:none}
.sac-card-entry::before,.sac-card-summary::before,.sac-project-entry [data-page-action=project-color]::before{
  content:"";display:block;width:31px;height:26px;grid-column:1;grid-row:1;
  background:linear-gradient(175deg,transparent 32%,color-mix(in srgb,var(--b3-theme-on-primary) 26%,transparent) 34%,transparent),var(--hwb-project,var(--hwb-accent));
  clip-path:polygon(0 12%,5% 4%,36% 4%,48% 18%,94% 18%,100% 25%,100% 90%,94% 97%,6% 97%,0 90%);
}
.sac-workspace-title [data-page-action=project-color]::before{
  content:"";width:15px;height:15px;border-radius:50%;background:var(--hwb-project);box-shadow:inset 0 0 0 1px var(--hwb-line)
}
.sac-page-inner [data-page-action=project-color][data-reading-project]::before{display:none}
.sac-page-inner [data-page-action=project-color][data-reading-project] svg{position:static;width:24px;height:24px;stroke-width:1.65;color:var(--hwb-project,var(--hwb-link));background:none}
.sac-page-inner [data-book-summary]{display:flex;align-items:center;gap:9px;padding:8px 12px;margin:10px 0;background:var(--hwb-wash);border-radius:9px;font-weight:550}
.sac-page-inner [data-book-summary] svg{color:var(--hwb-project,var(--hwb-link))}
.sac-page-inner [data-book-summary] small{color:var(--hwb-label);font-weight:400}
.sac-page-inner [data-book-summary] button{margin-inline-start:auto;background:var(--hwb-soft);color:var(--hwb-link);white-space:nowrap}
.sac-card-name{display:grid;gap:3px;min-width:0;grid-column:2}
.sac-card-title{font-size:15px;font-weight:600;line-height:1.45}
.sac-card-goal,.sac-card-meta{color:var(--hwb-label);font-size:13px}
.sac-card-goal{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.sac-card-meta{grid-column:3;display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:4px 12px;max-width:30cqw;text-align:end;font-size:12px;font-variant-numeric:tabular-nums}
.sac-card-enter{grid-column:4;justify-self:end;display:flex;align-items:center;font-size:13px;color:var(--hwb-label)}
.sac-card-enter .sac-page-icon{width:15px}
.sac-page-inner select[data-quick-work-status]{background:var(--hwb-wash);font-size:13px;min-height:31px;padding:4px 7px}
.sac-page-inner [data-quick-work-status][data-current-status=active]{background:var(--hwb-soft);color:var(--hwb-link);font-weight:550}
.sac-page-inner [data-quick-work-status]:disabled{cursor:progress}
.sac-page-inner [data-work-card]>:is([data-page-action=link],.sac-page-error,small){grid-column:1/-1;justify-self:start;margin:0 8px 8px}
.sac-work-row-tools{display:flex;align-items:center;gap:8px}
.sac-work-row-tools button{font-weight:500;padding-inline:8px}
.sac-work-row-tools svg{width:16px;height:16px}
.sac-project-tasks{display:inline-flex;align-items:center;white-space:nowrap;gap:2px}
.sac-project-tasks [data-page-action=add-todo]{display:inline-flex;gap:3px;align-items:center;justify-content:center;min-width:28px;min-height:28px;padding:4px 7px;color:var(--hwb-link);background:var(--hwb-soft);font-weight:550}
.sac-project-tasks [data-page-action=add-todo] svg{width:15px;height:15px}
.sac-card-meta [data-zero-focus]{display:none}

.sac-page-inner [data-work-group-filter]{
  width:100%;text-overflow:ellipsis;color:var(--hwb-ink);font-weight:550;
  min-height:33px;margin:0 0 20px;
}
.sac-page-inner [data-work-group-filter][data-selected]{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-work-row-tools [data-page-action=work-group]{
  max-width:min(22cqw,106px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--hwb-label);font-size:12px
}
.sac-work-row-tools [data-page-action=work-group]:after{content:"";display:inline-block;width:5px;height:5px;transform:translateY(-3px) rotate(45deg);border:solid currentColor;border-width:0 1.25px 1.25px 0;margin-inline-start:8px}
.sac-page-inner [data-work-group-heading]{color:var(--hwb-label);font-size:13px;margin:9px 0 1px}
.sac-page-inner [data-page-action=toggle-group]{display:flex;align-items:center;gap:6px;color:inherit;font-weight:600;padding:4px 7px}
.sac-page-inner [data-page-action=toggle-group] svg{width:14px;height:14px}
.sac-page-inner [data-page-action=toggle-group] span{font-weight:400;font-size:12px}
.sac-group-dialog{
  position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;box-sizing:border-box;-webkit-app-region:no-drag;
  width:min(356px,92vw);max-height:min(85vh,calc(100dvh - var(--sac-safe-top,0px) - 16px));overflow:auto;overscroll-behavior:contain;padding:21px;border:1px solid var(--hwb-line);border-radius:16px;
  box-shadow:0 10px 40px var(--hwb-line);background:var(--hwb-paper);color:var(--hwb-ink);font:inherit
}
.sac-group-dialog.sac-book-dialog{width:min(470px,94vw)}
.sac-book-dialog :is(header,.sac-book-find,[data-book-result]){display:flex;gap:8px;align-items:center;justify-content:space-between}
.sac-book-dialog header{margin-block-end:14px}
.sac-book-dialog header button{font-size:20px;color:var(--hwb-label)}
.sac-book-dialog .sac-book-find{flex-wrap:wrap}
.sac-book-dialog [type=search]{min-width:0;flex:1 1 160px}
.sac-book-dialog [data-book-file]{background:var(--hwb-soft);color:var(--hwb-link);white-space:nowrap}
.sac-book-dialog [data-book-results]{max-height:min(32vh,235px);overflow-y:auto;overscroll-behavior:contain}
.sac-book-dialog [data-book-result]{width:100%;padding:7px;text-align:start}
.sac-book-dialog :is([data-book-result] span,small){text-overflow:ellipsis;overflow:hidden;white-space:nowrap}
.sac-book-dialog small,.sac-book-dialog [role=status]{color:var(--hwb-label);font-size:12px}
.sac-book-dialog [data-book-selection]{border-top:1px solid var(--hwb-line);margin-top:16px;padding-top:14px;overflow-wrap:anywhere}
.sac-book-dialog [data-book-selection] label:not([hidden]){display:grid;grid-template-columns:5em minmax(0,1fr);align-items:center;margin:12px 0}
.sac-book-dialog [hidden]{display:none!important}
.sac-book-dialog select{width:100%;min-width:0}
.sac-group-dialog::backdrop{touch-action:none;background:color-mix(in srgb,var(--hwb-ink) 12%,transparent)}
.sac-group-dialog p{margin:4px 0 7px;color:var(--hwb-label);font-size:13px}
.sac-group-dialog .sac-group-choices{display:flex;gap:6px;flex-wrap:wrap;max-height:26vh;overflow:auto;margin-block:10px}
.sac-group-dialog .sac-group-choices button{background:var(--hwb-wash);color:var(--hwb-ink)}
.sac-group-dialog .sac-group-choices [aria-pressed=true]{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-group-dialog footer{display:flex;gap:4px;justify-content:end;margin-top:18px;flex-wrap:wrap}
.sac-group-dialog [type=submit]{color:var(--b3-theme-on-primary);background:var(--hwb-accent);padding-inline:17px}
.sac-group-dialog [data-remove]{color:var(--hwb-label);margin-inline-end:auto}
.sac-group-dialog [role=alert]{color:var(--b3-theme-error,var(--hwb-ink));font-size:12px}
.sac-group-dialog fieldset{border:0;min-width:0;padding:0;margin:0}
.sac-swatches{display:grid;grid-template-columns:repeat(6,1fr);gap:5px;margin:12px 0}
.sac-swatches [data-swatch]{display:grid;place-items:center;padding:5px}
.sac-swatches [data-swatch]::before,[data-color-auto]::before{
  content:"";width:26px;height:26px;border-radius:50%;background:var(--swatch);box-shadow:inset 0 0 0 1px var(--hwb-line)
}
.sac-swatches [aria-pressed=true]::before{outline:2px solid var(--swatch);outline-offset:2px}
.sac-group-dialog [data-color-auto]{display:inline-flex;align-items:center;gap:6px;margin-inline-end:auto}
[data-color-auto]::before{width:14px;height:14px}
.sac-custom-color{display:flex;align-items:center;gap:8px;font-size:13px}
.sac-custom-color label{display:flex;align-items:center;gap:6px;white-space:nowrap}
.sac-custom-color input{margin:0}
.sac-custom-color input[type=color]{width:32px;padding:2px;cursor:pointer}
.sac-custom-color [data-custom-hex]{flex:1;font-variant-numeric:tabular-nums}
.sac-custom-color button{flex:none}
.sac-page-inner [data-page-action=clear-todo-category]{background:var(--hwb-soft);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:13em}
.sac-page-inner .sac-todo-category{margin-inline-start:9px;color:var(--hwb-label);font-size:12px;font-weight:400}
.sac-home-entries{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px;padding:0 0 5px 49px}
.sac-home-entries:not(:has(button:not([hidden]))){display:none}
.sac-home-entries button{text-align:start;padding:3px 7px}
.sac-more-results{margin:8px 0}
.sac-home-document{display:grid;grid-template-columns:32px minmax(0,1fr) auto;align-items:center;gap:10px 14px;padding:18px 10px;margin-top:15px}
.sac-home-document>.sac-page-icon{width:26px;height:26px;justify-self:center;color:var(--hwb-label)}
.sac-home-document h3{font-size:15px;margin:3px 0 0}
.sac-first-use,.sac-page-empty{text-align:center;padding:clamp(24px,8cqw,96px) 12px;color:var(--hwb-label)}
.sac-first-use p{margin:0 auto 10px;max-width:28em}
.sac-first-use button,.sac-home-document [data-page-action=start-document]{background:var(--hwb-soft)}
.sac-home-aside{grid-column:2;padding-block:0 24px}
.sac-task-panel{border-top:1px solid var(--hwb-line)}

/* Workspace detail, materials and document association */
.sac-page-tabs{gap:2px;margin:20px 0 14px;padding:3px;background:var(--hwb-wash);border-radius:10px;max-width:100%;width:fit-content}
.sac-page-tabs button{color:var(--hwb-label);min-width:min(90px,24cqw)}
.sac-page-tabs [aria-current=page],.sac-page-tabs button[aria-current=page]:hover{background:var(--hwb-paper);color:var(--hwb-ink);box-shadow:var(--hwb-raised);font-weight:600}
.sac-material-tools{margin:12px 0 18px;gap:6px}
.sac-material-tools :is([data-page-action=add-pdf],[data-page-action=add-epub]){background:var(--hwb-wash);color:inherit}
.sac-material-tools [data-page-action=open-reader]{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.sac-page-inner .sac-material-tools small{margin:0;color:inherit}
.sac-work-page [data-material-index]{border-block:1px solid var(--hwb-line);padding:7px 0;gap:2px}
.sac-page-inner [data-material-target]:disabled{color:var(--hwb-label)}
.sac-material-row{padding:11px 8px;border-bottom:1px solid var(--hwb-line)}
.sac-material-row strong{font-size:14px;font-weight:550}
.sac-material-row .sac-page-actions{max-width:100%;gap:4px}
.sac-material-row select[data-material-class]{width:100px;color:var(--hwb-ink)}
.sac-material-row [data-page-action=document]{min-width:98px}
@container work-page (min-width:660px){
  [data-work-materials]:has([data-material-class]) .sac-material-row:not(:has([data-material-class])) .sac-page-actions{
    margin-inline-end:104px
  }
}
@container work-page (max-width:659px){
  .sac-material-row .sac-page-actions{flex-basis:100%}
  .sac-material-row .sac-page-actions button{padding-inline:5px;min-width:0}
  .sac-material-row select[data-material-class]{margin-inline-start:auto;width:92px;padding-inline:7px}
}
.sac-page-inner :is([data-material-id],[data-linked-task-id])[aria-current=true]{background:var(--hwb-soft);border-radius:9px}
.sac-work-page .sac-focus-summary{gap:3px 8px;margin-top:5px;color:var(--hwb-label);font-size:12px}
.sac-work-page .sac-work-focus{gap:8px 14px;padding:10px 0;margin:8px 0;border-block:1px solid var(--hwb-line)}
.sac-work-page [data-focus-action]:first-child{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-material-tools [data-page-action=add-pdf]:disabled{opacity:.6;cursor:progress}
.sac-workspace-tasks>[data-linked-tasks]{margin-bottom:12px}
.sac-workspace-tasks .sac-section-heading small{margin:2px 0 0}
.sac-workspace-tasks article{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;padding:14px 4px;margin:0;border:0;border-bottom:1px solid var(--hwb-line,var(--b3-border-color));border-radius:0;background:transparent}
.sac-task-heading,.sac-task-document{display:flex;align-items:center;flex-wrap:wrap;gap:7px 12px;min-width:0}
.sac-task-heading strong{font-size:16px}
.sac-page-inner .sac-task-heading small,.sac-page-inner .sac-task-document>small{margin:0}
.sac-workspace-tasks [data-page-action=edit-task]{margin-inline-start:auto;padding:3px 4px;border:0;background:none;color:var(--hwb-label);font-size:12px}
.sac-task-document-actions{display:flex;flex-wrap:wrap;gap:6px;min-inline-size:0;max-width:100%;padding:0;margin:0;border:0}
.sac-task-document-actions:disabled button{opacity:.55;cursor:progress}
.sac-task-document-actions button{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:2px;max-width:100%;min-height:38px;padding:5px 10px;border-radius:6px;text-align:left}
.sac-task-document-actions strong{color:inherit;font-size:13px;font-weight:500;line-height:1.4}
.sac-page-inner .sac-task-document-actions small{margin:0;font-size:12px}
.sac-material-row{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap}
.sac-material-category{margin:18px 0 24px}
.sac-material-category:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:3px}
.sac-material-category h4{font-size:13px;margin:8px 0;color:var(--hwb-label)}
.sac-material-map{width:min(860px,94vw);max-height:90vh;overflow:auto;padding:18px;border:1px solid var(--hwb-line,var(--b3-border-color));border-radius:10px;color:var(--b3-theme-on-background);background:var(--b3-theme-background)}
.sac-material-map header{display:flex;align-items:start;justify-content:space-between;gap:12px;margin-bottom:12px}
.sac-material-map [data-material-map-canvas]{height:clamp(220px,55vh,580px);width:100%;margin:10px 0;border:1px solid var(--hwb-line,var(--b3-border-color));overflow:hidden}
.sac-material-map summary{cursor:pointer}
.sac-material-row>div:first-child{min-width:0;flex:1 1 180px;overflow-wrap:anywhere}
.sac-page-inner .sac-material-row small{margin:2px 0 0}
.sac-relation-links{display:flex;align-items:baseline;flex-wrap:wrap;gap:3px 9px;min-width:0}
.sac-page-inner .sac-relation-links small{margin:0;color:var(--hwb-label)}
.sac-page-inner button.sac-relation-link{padding:2px 3px;border:0;background:transparent;color:var(--b3-theme-primary);font:inherit;font-size:13px;text-align:left;overflow-wrap:anywhere;max-width:100%;text-decoration:underline;text-underline-offset:3px}
.sac-page-inner button.sac-relation-link:hover{background:var(--b3-list-hover,var(--b3-theme-surface))}
.sac-page-inner [data-linked-task-id][aria-current=true],.sac-page-inner [data-material-id][aria-current=true]{border-color:var(--b3-theme-primary);box-shadow:inset 3px 0 var(--b3-theme-primary)}
.sac-page-inner [data-material-id]:focus-visible,.sac-page-inner [data-work-materials]:focus-visible,.sac-page-inner [data-linked-task-id]:focus-visible,.sac-page-inner [data-linked-tasks]:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:1px}
.sac-reading-conversation{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 16px;margin:16px 0;padding:14px 0;border-block:1px solid var(--hwb-line,var(--b3-border-color))}
.sac-reading-conversation h3,.sac-reading-conversation p{margin:0}
.sac-reading-conversation p{margin-top:4px;color:var(--hwb-label)}
.sac-page-tag{font-size:12px;white-space:nowrap;padding:1px 6px;border-radius:4px;color:var(--b3-theme-primary);background:var(--b3-theme-background)}
.sac-page-tag[data-status=paused],.sac-page-tag[data-status=completed],.sac-page-tag[data-status=closed]{color:var(--hwb-label)}
.sac-work-goal{margin:0;color:var(--hwb-label)}
.sac-page-filters{display:flex;gap:8px;margin:16px 0}
.sac-page-filters .sac-work-search{flex:1}
.sac-page-error{color:var(--b3-theme-error);padding:4px 0;font-size:12px;overflow-wrap:anywhere;margin:0}
.sac-page-error button{padding:3px 6px;font-size:12px}
.sac-page-notice{padding:8px 12px;border-radius:8px;background:var(--b3-theme-surface)}
/* Keep the last row stationary and clickable when feedback appears or expires. */
.sac-work-page .sac-home-main,.sac-work-page .sac-page-inner:not([data-work-page=home]){
  padding-bottom:calc(var(--feedback-height) + 12px);
}
.sac-status-feedback{
  position:sticky;bottom:8px;z-index:1;display:flex;align-items:center;gap:8px;width:fit-content;max-width:100%;
  flex-shrink:0;height:var(--feedback-height);pointer-events:none;
  margin:0 auto calc(-1 * var(--feedback-height));padding:4px 10px 4px 13px;border:1px solid var(--hwb-line);border-radius:12px;
  background:var(--hwb-paper);color:var(--hwb-ink);box-shadow:var(--hwb-raised);font-size:13px;
}
.sac-status-feedback button{pointer-events:auto}
.sac-status-feedback span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sac-status-feedback b,.sac-page-inner .sac-status-feedback button{flex:none;font-weight:550}
.sac-focus-summary,.sac-work-focus,.sac-focus-face,.sac-focus-controls{display:flex;align-items:center;flex-wrap:wrap}
.sac-focus-summary strong,.sac-focus-face strong{color:var(--b3-theme-on-background);font-variant-numeric:tabular-nums}
.sac-focus-face{gap:6px 10px}
.sac-work-page .sac-focus-face h3{font-size:14px;margin:0}
.sac-focus-face [data-focus-clock]{font-size:21px;line-height:1.2;letter-spacing:.02em}
.sac-focus-controls{gap:6px}
.sac-work-focus [data-focus-phase],.sac-focus-cumulative,.sac-work-page [data-focus-feedback]{font-size:12px;color:var(--hwb-label)}
.sac-focus-cumulative{margin-inline-start:auto;font-variant-numeric:tabular-nums}
.sac-work-page [data-focus-action],.sac-work-page [data-focus-retry]{padding:3px 8px;font-size:13px}
.sac-work-page [data-focus-action][aria-disabled=true]{opacity:.65;cursor:progress}
.sac-work-page [data-focus-feedback]:empty,.sac-work-page [data-focus-controls]:empty{display:none}
.sac-task-panel>h3{margin:8px 0 4px}
.sac-task-source{font-size:12px;color:var(--hwb-label);line-height:1.6;margin:0 0 12px}
.sac-task-panel label{display:block;font-size:12px;color:var(--hwb-label)}
.sac-task-panel [data-page-task-results]{margin-top:12px;max-height:min(50vh,430px);overflow:auto;padding:0 4px 4px}
.sac-task-panel article{border:0;border-radius:0;border-bottom:1px solid var(--hwb-line,var(--b3-border-color));background:transparent;padding:8px 0;margin:0;display:grid;gap:4px}
.sac-task-title{display:flex;align-items:baseline;gap:8px;min-width:0}
.sac-task-title>span{color:var(--hwb-label);font-size:14px;flex-shrink:0}
.sac-task-panel article strong{font-weight:500;line-height:1.5;min-width:0}
.sac-task-panel article small{margin:0;padding-left:22px}
.sac-task-panel article button{justify-self:start;font-size:12px;padding:4px 6px;margin-left:22px;background:transparent;border-color:transparent;color:var(--b3-theme-primary)}
.sac-task-panel .sac-task-document{display:grid;grid-template-columns:minmax(0,1fr);gap:2px}
.sac-task-panel .sac-task-document-actions{margin-inline-start:18px}
.sac-task-panel .sac-task-document-actions button{min-height:28px;margin:0;padding:3px 4px;border:0;color:var(--b3-theme-primary)}
.sac-task-panel .sac-task-document-actions button:hover{background:var(--b3-list-hover)}
.sac-task-panel .sac-task-document-actions small{display:none}
.sac-task-panel [data-page-task-results]>p,.sac-task-unavailable p{font-size:12px;color:var(--hwb-label)}
${periodStyles}
.sac-page-inner .sac-period-dialog{width:min(410px,92vw)}
.sac-page-inner .sac-period-dialog input{margin:0}
.sac-page-inner .sac-period-dialog p{margin:6px 0 15px}
.sac-workspace-title{align-items:flex-start}
.sac-workspace-title>div{min-width:0;max-width:100%}
.sac-workspace-title [data-page-action=add-todo]{background:var(--hwb-soft);font-weight:550}
.sac-work-period{display:flex;gap:5px;align-items:center;color:var(--hwb-label);font-size:12px;font-variant-numeric:tabular-nums}
.sac-work-period svg{width:14px;height:14px}
.sac-work-line,[data-work-meta]{display:flex;align-items:center;flex-wrap:wrap;gap:5px 12px;min-width:0;max-width:100%}
.sac-work-line h2{min-width:0;max-width:100%;overflow-wrap:anywhere}
[data-work-meta]{gap:4px}
[data-work-meta] button{display:inline-flex;align-items:center;gap:5px;background:var(--hwb-wash);color:var(--hwb-ink);
  padding:4px 8px;min-width:0;max-width:100%;font-size:13px;font-weight:400;font-variant-numeric:tabular-nums}
[data-work-meta] button:enabled:hover{background:var(--hwb-soft)}
[data-work-meta] button svg{flex:none;width:15px;height:15px;color:var(--hwb-label)}
@container work-page (max-width:460px){
  [data-work-meta] button{font-size:12px;padding-inline:5px;gap:4px}
}
[data-work-meta] button span{min-width:0;max-width:10em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-tag-label]::before,[data-project-tag]::before{content:"";display:inline-block;background:var(--hwb-category);
  width:7px;height:7px;border-radius:50%;margin-inline-end:4px;vertical-align:.1em;box-shadow:inset 0 0 0 1px var(--hwb-line)}
.sac-tags-dialog [data-tag-search]{width:100%;box-sizing:border-box}
.sac-tags-dialog [data-chosen]:empty{display:none}
.sac-tags-dialog [data-chosen] button{background:color-mix(in srgb,var(--hwb-category) 13%,var(--hwb-paper))}
.sac-tags-dialog [data-project-tag]{max-width:100%;overflow-wrap:anywhere}
.sac-plan-row{padding:15px 2px;display:grid;grid-template-columns:7em minmax(0,1fr) auto;gap:6px 16px;align-items:center;border-bottom:1px solid var(--hwb-line)}
.sac-page-inner .sac-plan-row h3{font-size:14px;font-weight:550;color:var(--hwb-label)}
.sac-plan-row .sac-page-actions{justify-content:end}
@container work-page (max-width:610px){
  .sac-plan-row{grid-template-columns:1fr auto;padding:12px 0}
  .sac-plan-row>div:first-of-type{grid-row:2;grid-column:1/-1}
  .sac-page-inner .sac-page-tabs{gap:1px;max-width:100%;flex-wrap:wrap}
  .sac-page-inner .sac-page-tabs button{padding-inline:clamp(4px,2.5cqw,12px);min-width:0;white-space:nowrap}
}

.sac-session-group{margin:20px 0;padding:12px 0;border-top:1px solid var(--hwb-line,var(--b3-border-color))}
.sac-session-group .sac-section-heading{margin:0}
.sac-session-group h3 span{font-size:12px;font-weight:400;margin-left:6px;color:var(--hwb-label)}
.sac-session-group>p{font-size:12px;color:var(--hwb-label)}
.sac-session-group .sac-session-row{display:flex;align-items:center;justify-content:space-between;gap:12px;border:0;border-radius:0;border-top:1px solid var(--hwb-line,var(--b3-border-color));padding:12px 0 0;margin:12px 0 0;background:transparent}
.sac-session-row>div{min-width:0}
.sac-session-row>button{flex-shrink:0}
.sac-work-page [hidden]{display:none}
.sac-material-map::backdrop{background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 23%,transparent))}
/* One task preview, above and independent of workspace filters. */
.sac-page-inner [data-home-todos]{margin-top:22px}
.sac-todo-bar,.sac-todo-views,.sac-todo-owner,.sac-todo-owner button{display:flex;align-items:center;min-width:0;gap:6px}
.sac-todo-bar{flex-wrap:wrap;gap:10px 20px;margin-bottom:10px}
.sac-todo-bar h2{margin:0}
.sac-todo-bar .sac-page-actions{margin-inline-start:auto}
.sac-todo-bar [data-page-action=todo-add]{background:var(--hwb-soft);font-weight:550;padding-inline:12px}
.sac-todo-views{background:var(--hwb-wash);border-radius:9px;padding:3px;gap:2px}
.sac-todo-views button{padding:2px 13px;min-height:25px;color:var(--hwb-label);border-radius:6px;white-space:nowrap}
.sac-todo-views button[aria-pressed=true]{background:var(--hwb-paper);box-shadow:var(--hwb-raised);color:var(--hwb-ink);font-weight:600}
.sac-page-inner [data-home-todo-results]{font-size:13px;color:var(--hwb-label)}
.sac-todo-empty,.sac-todo-status{padding:5px 2px}
.sac-todo-status{display:flex;gap:8px;align-items:center}
.sac-todo-status button{flex:none}
.sac-page-inner [data-home-todo]{display:grid;grid-template-columns:30px minmax(0,1fr) auto minmax(80px,24%);align-items:center;gap:0 5px;padding:2px 0;min-height:36px}
.sac-page-inner [data-home-todo] button{text-align:start}
.sac-page-inner [data-home-todo]:has([data-task-focus]){grid-template-columns:30px minmax(0,1fr) auto auto minmax(80px,24%)}
.sac-page-inner [data-home-todo] .to-quick-focus{padding:5px;display:grid;place-items:center;min-width:28px;color:var(--hwb-label)}
.sac-page-inner [data-home-todo] .to-quick-focus:not([data-task-focus=idle]){color:var(--hwb-link)}
.sac-page-inner [data-task-focus=running]{background:var(--hwb-soft)}
@media(hover:hover) and (pointer:fine){
  .sac-page-inner [data-home-todo]:not(:hover,:focus-within) [data-task-focus=idle]{opacity:0}
}
.sac-page-inner [data-page-action=todo-toggle]{padding:6px;display:grid;place-items:center;color:color-mix(in srgb,var(--hwb-task,var(--hwb-label)) 80%,var(--hwb-ink))}
.sac-page-inner [data-page-action=todo-toggle] span{display:block;width:17px;height:17px;border-radius:50%;border:1.5px solid currentColor}
.sac-page-inner [data-page-action=todo-toggle]:enabled:hover{color:var(--hwb-link)}
.sac-page-inner [data-page-action=todo-toggle]:enabled:hover span{background:var(--hwb-soft)}
.sac-page-inner [data-page-action=todo-source]{color:var(--hwb-ink);font-size:14px;padding-inline:3px}
.sac-page-inner [data-page-action=todo-source] span{color:var(--hwb-link)}
.sac-page-inner [data-home-todo] time{font-size:12px;font-variant-numeric:tabular-nums}
.sac-page-inner [data-home-todo] [data-overdue]{color:color-mix(in srgb,var(--b3-theme-error) 75%,var(--hwb-ink))}
.sac-todo-owner{grid-column:-2;justify-content:end}
.sac-todo-owner>span{padding-inline:8px;font-size:12px}
.sac-todo-owner button{padding:4px 8px}
.sac-todo-owner svg{display:var(--hwb-owner-dot,inline-block);height:15px;width:15px;color:var(--hwb-project,currentColor)}
.sac-todo-owner span,.sac-page-inner [data-page-action=todo-source]{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
@container work-list (max-width:550px){
  .sac-todo-bar{gap:8px}
  .sac-todo-bar button{padding-inline:8px}
  .sac-todo-bar .sac-todo-views{order:1;width:100%}
  .sac-todo-views button{flex:1}
  .sac-page-inner [data-home-todo]{grid-template-columns:27px minmax(0,1fr) auto;gap:0 3px}
  .sac-page-inner [data-home-todo]:has([data-task-focus]){grid-template-columns:27px minmax(0,1fr) minmax(30px,auto)}
  .sac-page-inner [data-home-todo]:has([data-task-focus]) [data-page-action=todo-source]{grid-area:1/2}
  .sac-page-inner [data-home-todo] .to-quick-focus{grid-area:1/3;justify-self:end}
  .sac-page-inner [data-home-todo] time{grid-area:2/2;font-size:12px;padding-inline-start:3px}
  .sac-todo-owner{grid-area:2/3;max-width:42cqw}
  .sac-page-inner [data-home-todo] [data-page-action=todo-source]{grid-column:2/-1}
  .sac-page-inner .sac-todo-owner button{min-height:25px;padding-block:1px;font-size:12px}
}
@container work-page (max-width:760px){
  .sac-home-layout:has([data-home-todos]){container:work-list / inline-size;display:flex;flex-direction:column;align-items:stretch;padding:12px var(--work-pad) calc(var(--feedback-height) + 12px)}
  .sac-home-layout:has([data-home-todos]) :is(.sac-home-rail,.sac-home-main){display:contents;container:none}
  .sac-home-layout:has([data-home-todos]) .sac-rail-tools{flex:none;align-self:end;margin-bottom:4px}
  .sac-home-layout:has([data-home-todos]) .sac-home-statuses{order:1;margin-top:5px;flex:none}
  .sac-home-layout:has([data-home-todos]) .sac-home-main>:is([data-home-work-results],.sac-home-document,[role=status],.sac-page-error,[data-home-todos]){order:2}
}

@container work-page (min-width:1170px){
  .sac-home-layout:has(.sac-home-aside){grid-template-columns:clamp(200px,17cqw,220px) minmax(0,1fr) min(26cqw,340px)}
  .sac-home-aside{grid-column:3;padding:20px 18px;border-inline-start:1px solid var(--hwb-line)}
  .sac-task-panel{border:0}
}
@container work-rows (max-width:680px){
  .sac-page-inner [data-work-card]{column-gap:3px;padding-inline-end:0}
  .sac-card-entry,.sac-card-summary{grid-template-columns:28px minmax(0,1fr) auto;gap:5px 10px}
  .sac-project-entry .sac-card-entry{grid-template-columns:0 minmax(0,1fr) auto}
  .sac-project-entry [data-page-action=project-color]{width:33px}
  .sac-project-entry [data-page-action=project-color]::before{width:25px;height:21px}
  .sac-card-entry::before,.sac-card-summary::before{grid-row:1/3;width:25px;height:21px}
  .sac-page-inner .sac-card-entry,.sac-card-summary{padding:10px 5px}
  .sac-card-meta{grid-area:2/2;justify-content:start;max-width:none;text-align:start}
  .sac-card-enter{grid-area:1/3/3/4}
  .sac-home-entries,.sac-project-summary{padding-inline-start:36px}
}
@container work-rows (max-width:490px){
  .sac-work-row-tools{flex-direction:column-reverse;gap:2px}
  .sac-work-row-tools:has([data-page-action=work-group]){display:grid;grid-template-columns:auto auto;gap:0;justify-items:end}
  .sac-work-row-tools [data-quick-work-status]{grid-area:1/1/2/3}
  .sac-work-row-tools [data-page-action=work-group]{max-width:70px;padding-inline:5px}
  .sac-work-row-tools button{font-size:12px}
}
@container work-rows (max-width:450px){
  .sac-card-entry,.sac-card-summary{grid-template-columns:minmax(0,1fr) auto;column-gap:6px}
  .sac-card-entry::before,.sac-card-summary::before{content:none}
  [data-project-color] .sac-card-title::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;margin-inline-end:6px;vertical-align:.08em;background:var(--hwb-project)}
  .sac-project-entry .sac-card-title::before{content:none}
  .sac-project-entry .sac-card-entry{grid-template-columns:minmax(0,1fr) auto}
  .sac-project-entry [data-page-action=project-color]{width:24px}
  .sac-project-entry [data-page-action=project-color]::before{width:12px;height:12px;border-radius:50%;clip-path:none}
  .sac-card-meta,.sac-card-name{grid-column:1}
  .sac-card-enter{grid-column:2}
  .sac-home-entries,.sac-project-summary{padding-inline-start:0}
  .sac-page-grid .sac-card-enter:not([aria-hidden]){grid-area:auto/1;justify-self:start;color:var(--hwb-link)}
}
@container work-list (max-width:600px){
  .sac-work-search{order:1;width:100%;margin-top:5px}
  .sac-home-document{grid-template-columns:28px minmax(0,1fr);padding-inline:0}
  .sac-home-document .sac-page-actions{grid-column:1/-1}
}
@container work-page (max-width:760px){
  .sac-home-layout{display:block}
  .sac-rail-controls{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:4px;width:100%;min-width:0}
  .sac-rail-controls:has(.sac-rail-links,[data-work-group-filter]:not([hidden])){margin-bottom:6px}
  .sac-rail-links{margin:0;flex:none}
  .sac-rail-controls:has(.sac-rail-links) .sac-rail-tools{gap:2px}
  .sac-rail-controls:has(.sac-rail-links) .sac-rail-tools .sac-tool-action span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .sac-page-inner .sac-rail-controls [data-work-group-filter]{width:clamp(96px,38cqw,180px);margin:0}
  .sac-home-layout .sac-rail-controls .sac-rail-tools{flex:0 1 auto;margin:0 0 0 auto;align-self:center}
  .sac-home-rail{display:flex;flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px;padding:9px var(--work-pad);border:0;border-bottom:1px solid var(--hwb-line)}
  .sac-home-rail strong{display:none}
  .sac-home-rail .sac-home-eyebrow{display:none}
  .sac-home-statuses,.sac-rail-tools{flex-direction:row;max-width:100%;padding:3px;overflow:auto;scrollbar-width:thin;scroll-padding-inline:6px}
  .sac-home-statuses{flex:1 0 100%;scroll-snap-type:x proximity}
  .sac-home-statuses button{scroll-snap-align:start}
  .sac-rail-tools{margin:0;gap:8px}
  .sac-home-rail button{padding:4px 8px;gap:6px;font-size:13px;min-height:30px}
  .sac-home-statuses .sac-page-icon{display:none}
  .sac-home-main{padding-block:20px}
  .sac-page-inner .sac-home-main .sac-page-header{padding-bottom:14px}
  .sac-workspace-title p{font-size:13px}
  .sac-page-filters{flex-wrap:wrap}
  .sac-page-filters .sac-work-search{min-width:100%;order:0}
  .sac-session-group .sac-session-row{flex-wrap:wrap}
}
@container work-page (max-width:540px){
  .sac-page-inner{--work-pad:12px}
  .sac-home-rail button{padding-inline:6px}
  .sac-home-document .sac-page-actions{width:100%}
  .sac-home-main [data-page-action=create]{margin-inline-start:auto}
  .sac-rail-tools{flex:1;justify-content:space-between}
  .sac-page-header .sac-page-actions{gap:2px}
  .sac-page-header button,.sac-material-tools button{padding-inline:6px}
  .sac-page-inner>.sac-page-header .sac-tool-action span{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
  .sac-page-inner>.sac-page-header{gap:4px}
  .sac-page-inner>.sac-page-header .sac-breadcrumb button{padding-inline:4px}
}
@container work-page (max-width:455px){
  .sac-home-statuses{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px}
  .sac-rail-links svg{display:none}
  .sac-rail-controls:has(.sac-rail-links) .sac-rail-tools button{padding-inline:4px}
  .sac-page-inner .sac-rail-controls:has(.sac-rail-links) [data-work-group-filter]{flex:1 1 76px;width:76px}
  .sac-home-statuses button{gap:4px;justify-content:center;white-space:normal}
  .sac-home-statuses button span{margin-inline-start:0}
  .sac-rail-tools{gap:2px}
  .sac-material-tools [data-page-action=open-reader]{justify-content:center;flex-basis:100%}
  .sac-material-tools [data-page-action=link]{flex-basis:100%;text-align:start}
  .sac-page-inner [data-material-target]{padding-inline:6px}
}
${homeCalendarStyles}
${sceneStyles}
${shelfStyles}
${timelineStyles}
${graphStyles}
${dailyStyles}
${dailyTaskStyles}
${projectTaskStyles}
@media(forced-colors:active){
  .sac-home-rail [aria-pressed=true],.sac-page-tabs [aria-current]{outline:1px solid Highlight}
  .sac-card-entry::before,.sac-card-summary::before{background:CanvasText}
}
`;
