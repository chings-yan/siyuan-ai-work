/** Included in the owning plugin's scopePluginStyles sheet for the dock and Reader. */
export const modelChatStyles=`
.model-chat-panel [data-mc-effort]{grid-column:1/-1}
.model-chat-panel :is([data-mc-effort],[data-mc-current-level]) label{display:flex;gap:6px;align-items:center}
.model-chat-panel :is([data-mc-effort],[data-mc-current-level]) select{flex:1}
.model-chat-panel :is([data-mc-effort],[data-mc-current-level]) small{display:block;color:var(--b3-theme-on-surface);line-height:1.5}
.hermes-reader .reader-session-model{container-type:inline-size;flex:none;min-width:0;font-size:12px;margin:2px 8px}
.hermes-reader .reader-session-model summary{cursor:pointer;padding-block:4px;color:var(--b3-theme-on-surface)}
.hermes-reader .reader-session-model .sac-model-settings{padding:3px;max-width:100%;box-sizing:border-box}
.model-chat-panel .mc-current-controls{display:flex;align-items:center;gap:6px;min-width:0}
.model-chat-panel [data-mc-current-level]{min-width:0;flex:1}

.model-chat-panel {position:relative;display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0;max-width:100%;height:100%;box-sizing:border-box;padding:10px 12px;overflow:auto;overscroll-behavior:contain;color:var(--b3-theme-on-background);background:var(--b3-theme-background);font:inherit;}
.model-chat-panel [hidden],.model-chat-panel[hidden]{display:none!important;}
.model-chat-panel button,.model-chat-panel summary {font:inherit;font-size:12px;color:inherit;cursor:pointer;}
.model-chat-panel button {box-sizing:border-box;min-height:30px;padding:4px 9px;border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-background);}
.model-chat-panel button:hover:not(:disabled),.model-chat-panel summary:hover {background:var(--b3-theme-surface);}
.model-chat-panel button:disabled,.model-chat-panel select:disabled {opacity:.65;cursor:default;}
.model-chat-panel :focus-visible {outline:2px solid var(--b3-theme-primary);outline-offset:1px;}
.model-chat-panel select {box-sizing:border-box;min-width:0;max-width:100%;min-height:30px;padding:4px 5px;border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-background);color:inherit;font:inherit;}
.model-chat-panel .mc-toolbar,.model-chat-panel .mc-actions,.model-chat-panel .mc-routes {display:flex;align-items:center;flex-wrap:wrap;gap:6px;}
.model-chat-panel .mc-toolbar {container:chat-list / inline-size;}
.model-chat-panel .mc-toolbar>select {flex:1 1 7rem;width:0;font-weight:600;}
@container chat-list (max-width:370px) {
  .model-chat-panel .mc-toolbar>select {flex-basis:100%;}
  .model-chat-panel .mc-toolbar details {margin-inline-start:auto;}
}
.model-chat-panel .mc-toolbar details {position:relative;}
.model-chat-panel summary {padding:5px 3px;}
.model-chat-panel .mc-menu[popover] {position:fixed;box-sizing:border-box;min-width:0;overflow:auto;overscroll-behavior:contain;color:inherit;-webkit-app-region:no-drag}
.model-chat-panel .mc-menu {position:absolute;right:0;top:100%;z-index:4;display:grid;min-width:100px;padding:4px;border:1px solid var(--b3-border-color);border-radius:8px;background:var(--b3-theme-background);box-shadow:var(--b3-dialog-shadow,0 3px 14px color-mix(in srgb,currentColor 13%,transparent));}
.model-chat-panel .mc-menu button {border:0;text-align:start;}
.model-chat-panel .mc-picker,.model-chat-panel .mc-confirm {display:grid;gap:9px;padding:10px;border:1px solid var(--b3-border-color);border-radius:8px;}
.model-chat-panel .mc-routes button[aria-pressed="true"] {color:var(--b3-theme-primary);border-color:var(--b3-theme-primary);}
.model-chat-panel .mc-fields {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13rem),1fr));gap:6px;}
.model-chat-panel label {display:grid;gap:3px;min-width:0;font-size:12px;color:var(--b3-theme-on-surface);}
.model-chat-panel .mc-fields select {width:100%;color:var(--b3-theme-on-background);}
.model-chat-panel p {margin:0;}
.model-chat-panel .mc-binding,.model-chat-panel .mc-note,.model-chat-panel .mc-notice,.model-chat-panel .mc-plans p,.model-chat-panel .mc-sources {color:var(--b3-theme-on-surface);font-size:12px;line-height:1.55;overflow-wrap:anywhere;}
.model-chat-panel .mc-notice:empty,.model-chat-panel .mc-binding:empty,.model-chat-panel .mc-recovery:not(:has(button:not([hidden]))) {display:none;}
.model-chat-panel .mc-primary,.model-chat-panel .mc-primary:hover:not(:disabled) {border-color:var(--b3-theme-primary);background:var(--b3-theme-primary);color:var(--b3-theme-on-primary);}
.model-chat-panel .mc-log {flex:1 1 9rem;min-width:0;min-height:5rem;padding:2px;overflow:auto;overscroll-behavior:contain;}
.model-chat-panel .mc-turn {margin:0 0 10px;border-radius:8px;padding:8px 10px;background:var(--b3-theme-surface);overflow-wrap:anywhere;line-height:1.6;}
.model-chat-panel .mc-user {margin-inline-start:12px;background:var(--b3-theme-primary-lightest,color-mix(in srgb,var(--b3-theme-primary) 11%,var(--b3-theme-background)));}
.model-chat-panel .mc-turn>strong {display:block;margin-bottom:3px;font-size:12px;color:var(--b3-theme-on-surface);}
.model-chat-panel .mc-turn .sac-markdown-fallback,.model-chat-panel .mc-plain {white-space:pre-wrap;}
.model-chat-panel .mc-turn pre {max-width:100%;overflow:auto;}
.model-chat-panel .mc-turn .mc-actions {margin-top:4px;}
.model-chat-panel .mc-turn button {min-height:26px;font-size:11px;}
.model-chat-panel .mc-empty {font-size:12px;color:var(--b3-theme-on-surface);}
.model-chat-panel .sac-message-latest {position:absolute;z-index:2;}
.model-chat-panel .mc-composer {display:grid;gap:6px;min-width:0;padding:8px;border:1px solid var(--b3-border-color);border-radius:8px;}
.model-chat-panel .mc-composer:focus-within {border-color:var(--b3-theme-primary);}
.model-chat-panel .mc-share {display:flex;align-items:center;flex-wrap:wrap;gap:6px;}
.model-chat-panel .mc-share select {flex:1 1 6rem;color:var(--b3-theme-on-background);}
.model-chat-panel textarea {box-sizing:border-box;display:block;width:100%;min-height:50px;max-height:160px;resize:vertical;padding:3px;border:0;background:transparent;color:inherit;font:inherit;line-height:1.5;}
.model-chat-panel .mc-composer .mc-actions {justify-content:flex-end;}
`;
