// Shared by the native Work tab and the standalone dock. Inherit live theme
// values on the actual surface, not on the document or a Protyle ancestor.
export const surfaceTokens = `
  --hwb-ink:var(--b3-theme-on-background);
  --hwb-paper:var(--b3-theme-background);
  --hwb-accent:var(--b3-theme-primary);
  --hwb-label:color-mix(in srgb,var(--hwb-ink) 68%,var(--hwb-paper));
  --hwb-link:color-mix(in srgb,var(--hwb-accent) 76%,var(--hwb-ink));
  --hwb-line:color-mix(in srgb,var(--hwb-ink) 11%,transparent);
  --hwb-wash:color-mix(in srgb,var(--hwb-ink) 5%,var(--hwb-paper));
  --hwb-soft:color-mix(in srgb,var(--hwb-accent) 11%,var(--hwb-paper));
  --hwb-raised:0 1px 3px var(--hwb-line),0 0 0 .5px var(--hwb-line);
  --hwb-font:-apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif;
  accent-color:var(--hwb-accent);
  font:14px/1.55 var(--hwb-font);
  background:var(--hwb-paper);
  color:var(--hwb-ink);`;

// Keep a real select for form submission, keyboard navigation and native focus.
// A sized list, a multi-select or a control in the user's document is not a menu.
export const dropdown='select:not([size],[multiple],.reader-editor *,.protyle *)';
export const dropdownStyles = `
[data-plan-owner] [data-plan=assign]{display:flex;align-items:center;gap:6px}
[data-plan-owner] [data-plan=assign] span{min-width:0;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-plan-owner] [data-plan=assign]::after{flex:none}
[data-to=assign]::after,[data-plan=assign]::after{
  content:"";display:inline-block;margin:0 4px 3px 9px;width:6px;height:6px;
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)
}
input[data-date-picker]::-webkit-calendar-picker-indicator{pointer-events:none;opacity:.7}
.sac-choice{position:relative;display:inline-flex;vertical-align:middle;max-width:100%;min-width:0}
.sac-choice>input[role=combobox]{min-width:0;box-sizing:border-box;padding-inline-end:26px!important;text-overflow:ellipsis}
.sac-choice::after{
  content:"";position:absolute;inset-inline-end:10px;top:calc(50% - 5px);width:6px;height:6px;
  border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);opacity:.75;pointer-events:none
}
.sac-choice:has([aria-expanded=true])::after{top:calc(50% - 2px);transform:rotate(225deg)}
.sac-choice-list{
  display:block;position:fixed;box-sizing:border-box;inset:auto;z-index:3;margin:0;-webkit-app-region:no-drag;
  padding:4px;overflow:auto;overscroll-behavior:contain;scroll-padding-block:4px;
  background:var(--b3-theme-background);color:var(--b3-theme-on-background);font:inherit;font-size:13px;
  white-space:normal;text-align:start;line-height:1.5;border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:12px;
  box-shadow:0 6px 20px color-mix(in srgb,var(--b3-mask-background) 38%,transparent),0 2px 5px color-mix(in srgb,currentColor 7%,transparent)
}
.sac-choice-list [role=option]{
  display:flex;align-items:center;gap:10px;box-sizing:border-box;min-height:32px;cursor:pointer;
  padding:6px 10px;overflow-wrap:anywhere;border-radius:7px;font-weight:400
}
.sac-choice-list[aria-label=任务标签] [role=option]:not([data-value=""])::before{
  content:"";flex:none;width:9px;height:9px;border-radius:50%;background:var(--hwb-category);box-shadow:inset 0 0 0 1px var(--hwb-line)
}
.sac-choice-list [data-delete-tag]{margin-inline-start:auto;order:2;display:grid;place-content:center;flex:0 0 26px;height:26px;border-radius:6px;color:var(--hwb-label)}
.sac-choice-list [data-delete-tag]::before{content:"−";font-size:18px}
.sac-choice-list [data-delete-tag]:hover{color:var(--b3-theme-error);background:var(--hwb-wash)}
.sac-choice-list [aria-selected=true]{background:color-mix(in srgb,var(--b3-theme-primary) 13%,var(--b3-theme-background));font-weight:550}
.sac-choice-list [aria-selected=true]::after{content:"✓";margin-inline-start:auto;color:var(--b3-theme-primary)}
.sac-choice-list [role=option]:is(:hover,[data-active]){background:color-mix(in srgb,var(--b3-theme-primary) 19%,var(--b3-theme-background))}
.sac-choice-list [data-active]{outline:2px solid var(--b3-theme-primary);outline-offset:-2px}
.sac-choice-list.sac-date-menu{padding:8px;font-variant-numeric:tabular-nums}
.sac-choice-list.sac-date-menu>span{display:flex;align-items:center;justify-content:space-between;gap:2px}
.sac-choice-list.sac-date-menu .sac-date-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));padding:4px 0}
.sac-date-menu .sac-date-grid span{text-align:center;opacity:.7;font-size:12px}
.sac-choice-list.sac-date-menu button[type=button]{
  margin:0;border:0;border-radius:7px;min-height:30px;min-width:0;line-height:1.45;
  padding:0 6px;background:none;color:var(--b3-theme-on-background);font:inherit;cursor:pointer
}
.sac-choice-list.sac-date-menu button[data-month]{min-width:30px;font-size:18px}
.sac-choice-list.sac-date-menu button[aria-current=date]{font-weight:650;color:var(--b3-theme-primary)}
.sac-choice-list.sac-date-menu button[type=button]:enabled:hover{background:color-mix(in srgb,var(--b3-theme-primary) 13%,transparent)}
.sac-choice-list.sac-date-menu button[aria-pressed=true],.sac-choice-list.sac-date-menu button[aria-pressed=true]:enabled:hover{
  background:var(--b3-theme-primary);color:var(--b3-theme-on-primary);font-weight:550
}
.sac-choice-list.sac-date-menu button:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:0}
.sac-choice-list.sac-date-menu button:disabled{opacity:.5;cursor:default}
@media (forced-colors:active){
  .sac-choice-list{border-color:ButtonText}
  .sac-choice-list [role=option]:is(:hover,[data-active]){outline:2px solid Highlight;outline-offset:-2px}
}

@supports (appearance:base-select) and selector(select::picker(select)){
  @media (forced-colors:none){
    ${dropdown},${dropdown}::picker(select){appearance:base-select}
    ${dropdown}{column-gap:8px}
    ${dropdown}::picker-icon{
      content:"";align-self:center;flex:none;width:6px;height:6px;margin:0 4px 3px auto;
      border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg)
    }
    ${dropdown}::picker(select){
      box-sizing:border-box;min-inline-size:min(max(138px,anchor-size(width)),calc(100vi - 16px));
      max-inline-size:min(max(380px,anchor-size(width)),calc(100vi - 16px));max-block-size:min(var(--sac-picker-space,360px),calc(100vb - 16px));
      margin-block:4px;padding:4px;overflow:auto;overscroll-behavior:contain;scroll-padding-block:4px;
      background:var(--b3-theme-background);color:var(--b3-theme-on-background);
      border:1px solid color-mix(in srgb,currentColor 14%,transparent);border-radius:12px;
      box-shadow:0 6px 20px color-mix(in srgb,var(--b3-mask-background) 38%,transparent),0 2px 5px color-mix(in srgb,currentColor 7%,transparent)
    }
    ${dropdown} option{
      box-sizing:border-box;min-block-size:32px;padding:6px 10px;gap:10px;align-items:center;
      border-radius:7px;font:inherit;font-size:13px;font-weight:400;line-height:1.5;
      white-space:normal;overflow-wrap:anywhere;text-align:start;cursor:pointer;
      background:transparent;color:var(--b3-theme-on-background)
    }
    ${dropdown} option::checkmark{order:1;margin-inline-start:auto;color:var(--b3-theme-primary)}
    ${dropdown} option:checked{
      background:color-mix(in srgb,var(--b3-theme-primary) 13%,var(--b3-theme-background));font-weight:550
    }
    ${dropdown} option:enabled:is(:hover,:focus){
      background:color-mix(in srgb,var(--b3-theme-primary) 19%,var(--b3-theme-background));outline:none
    }
    ${dropdown} option:focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:-2px}
    ${dropdown} option:disabled{opacity:.5;cursor:default}
    ${dropdown} optgroup{font:inherit;font-size:12px;font-weight:550;color:var(--b3-theme-on-surface)}
  }
}`;
