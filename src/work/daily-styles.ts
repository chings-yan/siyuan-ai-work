export const dailyStyles=`
.sac-desk>[data-diary-page]{
  min-width:0;width:100%;max-width:960px;margin:0 auto;align-self:start;
  padding:clamp(16px,3cqw,32px) clamp(16px,5cqw,64px) 48px;container:diary / inline-size
}
.sac-diary-header,.sac-diary-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
[data-diary-page] [data-diary]{
  display:inline-flex;align-items:center;gap:6px;min-height:30px;padding:4px 7px;margin-inline:-6px;
  border:0;border-radius:8px;color:var(--hwb-label);background:transparent;cursor:pointer;font:inherit;font-size:13px
}
[data-diary-page] [data-diary]:disabled{opacity:.6;cursor:default}
[data-diary-page] [data-diary]:enabled:hover{background:var(--hwb-wash);color:var(--hwb-ink)}
[data-diary-page] [data-diary]:focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
.sac-diary-heading{padding:16px 0;border-bottom:1px solid var(--hwb-line)}
.sac-diary-heading h2{margin:0;font-size:clamp(20px,3cqw,26px);font-weight:650;line-height:1.4}
.sac-diary-heading span{margin-inline-end:auto;font-size:13px;color:var(--hwb-label)}
[data-diary-page] [data-diary] svg{height:16px;width:16px}
[data-diary-status]:not(:empty){font-size:13px;color:var(--hwb-label);margin-top:16px}
[data-diary-sheet]{height:clamp(225px,43cqh,660px);min-width:0;position:relative;overflow:hidden}
[data-diary-sheet]>[data-reader-native]{width:100%;height:100%;min-height:0}
[data-diary-sheet] .protyle-content>.protyle-wysiwyg{padding-inline:24px 10px!important;padding-top:20px!important}
[data-diary-page] button[data-diary=write]{display:flex;align-items:start;width:100%;height:100%;padding:24px 0;margin:0;text-align:start;font-size:16px}
[data-diary-page] button[data-diary=write]:hover{color:var(--hwb-ink);background:transparent}
.sac-page-inner[data-work-page=detail] .sac-page-header{min-height:34px}
.sac-page-inner[data-work-page=detail] .sac-workspace-title{margin:16px 0 12px}
.sac-page-inner[data-work-page=detail] .sac-page-tabs{margin:12px 0 16px}
.sac-work-page .sac-work-focus[hidden],.sac-home-main:has([data-time-host]) .sac-home-document{display:none}
.sac-page-inner .sac-project-summary:has(div[data-project-summary]){display:block;min-width:0}
.sac-page-inner .sac-project-summary div[data-project-summary]{white-space:normal;overflow:visible}
.sac-work-page[data-scene=works] .sac-project-tasks [data-page-action=add-todo]{white-space:nowrap}
@container diary (max-width:390px){
  .sac-diary-heading{gap:6px;padding:10px 0}
  .sac-diary-heading span{display:none}
  [data-diary-page] [data-diary]{font-size:12px;gap:3px}
  [data-diary-sheet]{height:clamp(200px,36cqh,405px)}
}
`;
