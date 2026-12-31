import {markPluginRoot,scopePluginStyles} from '../plugin-identity.ts';

// Settings can be opened before any Reader tab, or outlive the last tab.
// Keep the small, scoped stylesheet with its dialog in the invoking window.
export function mountModelDialog(root:HTMLElement,pluginName?:string,host:HTMLElement=root.ownerDocument.body){
  markPluginRoot(root,pluginName);
  root.className='reader-generation-overlay';
  const style=root.ownerDocument.createElement('style');
  style.dataset.modelDialogStyle=root.dataset.hermesPlugin;
  style.textContent=scopePluginStyles(READER_GENERATION_SETTINGS_CSS,pluginName);
  root.ownerDocument.head.append(style);
  host.append(root);
  return ()=>{root.remove();style.remove();};
}

export const READER_GENERATION_SETTINGS_CSS = `
.reader-generation-overlay{
  position:fixed;inset:0;z-index:10002;box-sizing:border-box;display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:12px;
  background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 24%,transparent))
}
.reader-generation-overlay[data-embedded]{display:block;position:static;padding:0;background:transparent}
.reader-generation-overlay[data-embedded] .reader-generation-dialog{border:none;width:100%;box-shadow:none;border-radius:0}
.reader-generation-overlay[data-embedded] .reader-generation-body{padding:0;overflow:visible}
.reader-generation-overlay[data-embedded] .reader-generation-dialog>header{padding:0 0 8px;border:0}
.reader-generation-overlay[data-embedded] .reader-generation-dialog h2{font-size:15px}
.reader-generation-overlay[data-embedded] .reader-generation-dialog p:empty{display:none}
.reader-generation-overlay[hidden],.reader-generation-dialog [hidden]{display:none!important}
.reader-generation-dialog,.reader-generation-dialog *{box-sizing:border-box}
.reader-generation-dialog{
  display:flex;flex-direction:column;width:min(100%,490px);min-width:0;min-height:0;max-height:100%;
  background:var(--b3-theme-background);color:var(--b3-theme-on-background);
  border:1px solid var(--b3-border-color);border-radius:var(--b3-border-radius-b,12px);
  box-shadow:var(--b3-dialog-shadow);font:14px/1.5 var(--b3-font-family,sans-serif);overflow:hidden
}
.reader-generation-dialog>header,.reader-generation-footer,.reader-provider-toolbar,.reader-provider-list li,
.reader-generation-actions,.reader-provider-row-actions,.reader-generation-footer>div{
  display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px
}
.reader-generation-dialog>header{padding:14px 18px;border-bottom:1px solid var(--b3-border-color)}
.reader-generation-dialog h2,.reader-generation-dialog p,.reader-generation-dialog ul,.reader-generation-dialog fieldset{margin:0}
.reader-generation-dialog h2{font-size:18px;font-weight:600;line-height:1.35}
.reader-generation-body{
  min-width:0;min-height:0;padding:16px 18px;overflow:auto;overscroll-behavior:contain;overflow-wrap:anywhere
}
.reader-generation-body [data-reader-generation-home],.reader-generation-body [data-reader-generation-choice],
.reader-generation-api,.reader-generation-body [data-reader-provider-manager],.reader-generation-body [data-reader-provider-list],
.reader-generation-body [data-reader-provider-form],.reader-generation-body [data-reader-provider-removal]{display:grid;gap:12px;min-width:0}
.reader-generation-body label,.reader-generation-methods legend{font-size:13px;font-weight:500;color:var(--b3-theme-on-background)}
.reader-generation-body label{display:grid;gap:5px;min-width:0}
.reader-generation-body p{font-size:13px;color:var(--b3-theme-on-surface);line-height:1.5}
.reader-generation-body p:empty{display:none}
.reader-generation-body [data-reader-generation-work-name]{font-weight:600;color:var(--b3-theme-on-background)}
.reader-generation-methods{min-width:0;padding:0;border:0}
.reader-generation-methods legend{padding:0 0 5px}
.reader-generation-methods>div{
  display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:2px;padding:3px;
  border-radius:9px;background:var(--b3-list-hover)
}
.reader-generation-methods label{
  position:relative;display:grid;place-items:center;min-width:0;min-height:30px;
  padding:4px 2px;cursor:pointer;border-radius:6px;color:var(--b3-theme-on-surface)
}
.reader-generation-methods label:has(input:checked){
  background:var(--b3-theme-background);color:var(--b3-theme-on-background);font-weight:600;
  box-shadow:0 1px 3px color-mix(in srgb,var(--b3-theme-on-background) 12%,transparent)
}
.reader-generation-methods label:has(input:focus-visible){outline:2px solid var(--b3-theme-primary);outline-offset:1px}
.reader-generation-methods label:has(input:disabled){opacity:.62;cursor:default}
.reader-generation-methods input[type=radio]{
  position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit
}
@media(forced-colors:active){.reader-generation-methods label:has(input:checked){border:1px solid Highlight}}
.reader-generation-dialog select,.reader-generation-dialog input:not([type=radio],[type=checkbox]),.reader-generation-dialog textarea,
.reader-generation-dialog button{
  min-width:0;max-width:100%;min-height:32px;padding:5px 9px;border:1px solid var(--b3-border-color);
  border-radius:6px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);font:inherit
}
.reader-generation-dialog select,.reader-generation-dialog input:not([type=radio],[type=checkbox]),.reader-generation-dialog textarea{width:100%}
.reader-generation-dialog select{overflow:hidden;text-overflow:ellipsis}
.reader-generation-dialog textarea{resize:vertical}
.reader-generation-dialog button{cursor:pointer;line-height:1.25}
.reader-generation-dialog button:hover:not(:disabled){background:var(--b3-list-hover)}
.reader-generation-dialog button:disabled,.reader-generation-dialog button[aria-disabled=true],.reader-generation-dialog select:disabled{opacity:.56;cursor:default}
.reader-generation-dialog :focus-visible{outline:2px solid var(--b3-theme-primary);outline-offset:2px}
.reader-generation-dialog .reader-generation-primary{
  border-color:var(--b3-theme-primary);background:var(--b3-theme-primary);color:var(--b3-theme-on-primary);font-weight:600;padding-inline:14px
}
.reader-generation-dialog .reader-generation-primary:hover:not(:disabled){background:var(--b3-theme-primary);filter:brightness(.95)}
.reader-generation-provider-label{display:flex;align-items:end;gap:8px}
.reader-generation-provider-label>label{flex:1}
.reader-generation-provider-label>button{flex:none}
.reader-generation-summary{
  display:grid;gap:3px;border-inline-start:2px solid var(--b3-border-color);padding-inline-start:10px
}
.reader-generation-body [data-reader-generation-current]{font-weight:600;color:var(--b3-theme-on-background)}
.reader-generation-body [data-reader-generation-destination]{margin-top:3px}
.reader-generation-body [data-reader-generation-effort-panel]{border:1px solid var(--b3-border-color);border-radius:7px}
.reader-generation-body [data-reader-generation-effort-info]{
  display:flex;width:100%;align-items:center;gap:8px;border:0;font-size:13px;padding:9px 10px;text-align:start
}
.reader-generation-body [data-reader-generation-effort-value]{margin-inline-start:auto;font-weight:500}
.reader-generation-body [data-reader-generation-effort-info]::after{
  content:'';width:6px;height:6px;border:solid currentColor;border-width:0 1px 1px 0;transform:rotate(45deg);margin:0 3px 3px 2px
}
.reader-generation-body [data-reader-generation-effort-info][aria-expanded=true]::after{transform:rotate(225deg);margin-block:3px 0}
.reader-generation-body [data-reader-generation-effort-details]{display:grid;gap:7px;padding:0 10px 10px}
.reader-generation-body [data-reader-generation-effort-api]{justify-self:start;font-size:13px}
.reader-generation-source-actions{display:flex;flex-wrap:wrap;gap:8px}
.reader-generation-help{display:grid;gap:8px;padding-inline-start:10px;border-inline-start:2px solid var(--b3-border-color)}
.reader-generation-footer{padding-top:10px;border-top:1px solid var(--b3-border-color)}
.reader-generation-actions{justify-content:flex-end}
[data-model-chat-providers] .reader-generation-body{display:grid;gap:12px}
[data-model-chat-providers] .reader-generation-footer{flex:none;padding:10px 18px;font-size:13px;color:var(--b3-theme-on-surface)}
[data-model-chat-providers] .reader-generation-footer button{color:var(--b3-theme-primary);border:0;padding-inline:4px}
[data-model-chat-providers] .reader-provider-toolbar{justify-content:flex-end}
[data-model-chat-providers] .reader-provider-toolbar:not(:has(button:not([hidden]))){display:none}
[data-model-chat-providers] [data-reader-provider-status]{order:-1}
[data-model-chat-providers] .reader-generation-body:has(form:not([hidden])) [data-reader-provider-status]{order:1}
[data-model-chat-providers] .reader-generation-dialog:has(form:not([hidden])) .reader-generation-footer{display:none}
[data-model-chat-providers] [data-reader-provider-list]:has(.reader-provider-list:empty){display:contents}
[data-model-chat-providers] .reader-generation-body:has(.reader-provider-list:empty):has([data-reader-provider-list]:not([hidden])){
  grid-template-columns:minmax(0,1fr) auto;align-items:center
}
[data-model-chat-providers] .reader-generation-body:has(.reader-provider-list:empty) [data-reader-provider-add]{grid-column:1/-1}

.reader-provider-list{display:grid;gap:6px;list-style:none;padding:0}
.reader-provider-list:empty{display:none}
.reader-provider-list li{padding:9px 0;border-bottom:1px solid var(--b3-border-color)}
.reader-provider-info{min-width:0;flex:1 1 190px}.reader-provider-info strong{font-weight:600}
.reader-provider-row-actions{justify-content:flex-start}
.reader-generation-body [data-reader-provider-add]{justify-self:start}
.reader-generation-body .reader-provider-draft{display:grid;gap:12px;min-width:0;border:0;padding:0}
.reader-provider-draft>label:has(+p){margin-bottom:-8px}
.reader-provider-directory{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,3fr);align-items:start;gap:6px 10px}
.reader-provider-directory p,.reader-provider-search-actions{grid-column:1/-1}
.reader-provider-directory:has(select[size]){grid-template-columns:minmax(0,1fr)}
.reader-provider-search-actions{display:flex;flex-wrap:wrap;gap:6px}
.reader-provider-directory select[size]{padding:4px;height:auto;overflow:auto;overscroll-behavior:contain}
.reader-provider-directory select[size] option{padding:5px 8px;border-radius:6px;white-space:normal;overflow-wrap:anywhere}
.reader-provider-directory select[size] option:enabled{cursor:pointer}
.reader-provider-directory select[size] option:enabled:hover{background-color:var(--b3-list-hover)}
/* Chromium forces the system foreground and background-color for a focused
   listbox. Keep native listbox navigation and leave forced colors untouched. */
@supports (color:color-mix(in srgb,currentColor,transparent)){
  @media (forced-colors:none){
    .reader-provider-directory select[size] option:checked{
      --reader-selected:color-mix(in srgb,var(--b3-theme-primary) 13%,var(--b3-theme-background));
      background-image:linear-gradient(var(--reader-selected),var(--reader-selected));
      -webkit-text-fill-color:var(--b3-theme-on-background);font-weight:550
    }
  }
}
.reader-provider-guide a{color:var(--b3-theme-primary);text-underline-offset:2px;white-space:nowrap}
.reader-provider-model-picker{display:grid;gap:7px;min-width:0}
.reader-provider-model-picker>button{justify-self:start}
.reader-provider-model-picker fieldset{min-width:0;padding:5px 8px 8px;border:1px solid var(--b3-border-color);border-radius:6px}
.reader-provider-model-picker legend{font-size:13px;padding:0 4px}
.reader-provider-model-picker [data-reader-provider-model-filter-label]{margin-bottom:4px}
.reader-provider-model-list{max-height:10rem;overflow:auto;overscroll-behavior:contain}
.reader-generation-body .reader-provider-model-list label{display:flex;align-items:center;gap:8px;min-height:29px;padding:2px 4px;cursor:pointer;overflow-wrap:anywhere}
.reader-provider-model-list input{flex:none;accent-color:var(--b3-theme-primary)}
.reader-provider-model-list label:focus-within{background:var(--b3-list-hover)}
@media(max-width:430px){.reader-provider-directory{grid-template-columns:minmax(0,1fr)}}
`;
