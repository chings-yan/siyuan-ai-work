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
.diary-line{display:flex;gap:6px;flex-wrap:wrap;align-items:center;min-width:0}
[data-diary-links]:not(:empty){color:var(--hwb-label);font-size:13px;border-top:1px solid var(--hwb-line);padding-block:12px}
[data-diary-links] strong{color:var(--hwb-ink);font-size:15px}
[data-diary-links] [data-tag-progress]{margin-right:auto}
[data-diary-links] [data-tag-notice]:empty{display:none}
[data-diary-links] [data-tag-refresh]{min-width:calc(3em + 14px);text-align:center}
[data-diary-links] [data-tag-help]{font-size:12px}
[data-diary-links] .diary-line:not(:empty){margin-block-end:6px}
[data-diary-links] button,[data-diary-jobs] button{font:inherit;border:none;background:transparent;color:inherit;border-radius:6px;cursor:pointer;padding:4px 7px;max-width:100%;overflow-wrap:anywhere;text-align:left}
[data-diary-links] button:enabled:hover,[data-diary-links] [aria-pressed=true],[data-diary-links] [data-tag-run]{background:var(--hwb-soft)}
[data-diary-links] :is(button:enabled:hover,[aria-pressed=true],[data-tag-run],[data-tag-more],[data-tag-retry]){
  color:color-mix(in srgb,var(--hwb-link) 56%,var(--hwb-ink))
}
[data-diary-links] button:disabled{opacity:.5;cursor:default}
[data-diary-links] [hidden]{display:none}
[data-diary-links] [data-jump]{display:block;color:var(--hwb-ink)}
[data-diary-links] :is(button,input):focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
[data-diary-links] [data-tag-more]{margin-inline-start:auto}
[data-diary-links] [data-tag-search]{
  flex:1 1 155px;min-width:0;max-width:100%;height:30px;box-sizing:border-box;margin:0;padding:4px 8px;
  font:inherit;border:1px solid var(--hwb-line);border-radius:6px;background:var(--hwb-paper);color:var(--hwb-ink)
}
[data-diary-links] [data-tag-search]::placeholder{color:var(--hwb-label)}
[data-diary-links] [data-tag-anchors]{max-height:90px;overflow:auto;overflow-wrap:anywhere}
[data-diary-links] [data-tag-list]{max-height:180px;overflow:auto;overflow-wrap:anywhere}
[data-diary-links] [data-tag-tools]:not([hidden])~[data-tag-list]{max-height:clamp(180px,38cqh,360px)}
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
  [data-diary-links] [data-tag-search]{flex-basis:100%}
  [data-diary-links] [data-tag-tools]{justify-content:center}
}
`;
