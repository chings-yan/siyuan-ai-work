import {directoryStyles} from '../hermes-directory-styles.ts';
export const READER_AI_CSS=String.raw`
.hermes-reader .reader-ai-panel { display:flex;flex-direction:column;overflow:hidden;min-height:0;padding:0;gap:8px; }
.hermes-reader .reader-ai-panel[hidden] { display:none; }
.hermes-reader .reader-ai-header { display:flex;align-items:center;justify-content:flex-start;flex-wrap:wrap;padding:14px 14px 0;gap:6px; }
.hermes-reader .reader-ai-header strong { display:block;font-size:14px; }
.hermes-reader .reader-ai-muted,.hermes-reader .reader-ai-binding,.hermes-reader .reader-ai-scope { font-size:11px;color:var(--b3-theme-on-surface); }
.hermes-reader .reader-ai-muted { display:block;margin-top:3px; }
.hermes-reader .reader-ai-connect,.hermes-reader .reader-ai-session { display:flex;align-items:end;gap:8px;padding:0 14px; }
.hermes-reader .reader-ai-connect label { flex:1;min-width:0;font-size:11px;color:var(--b3-theme-on-surface); }
.hermes-reader .reader-ai-panel select { width:100%;min-width:0;border:1px solid var(--b3-border-color);border-radius:7px;padding:6px 8px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);font:inherit; }
.hermes-reader .reader-ai-connection-help { margin:0 14px;font-size:12px;line-height:1.55;color:var(--b3-theme-on-surface);white-space:pre-line; }
.hermes-reader .reader-ai-connection-help button { margin-top:4px; }
.hermes-reader .reader-ai-connection-help[hidden],.hermes-reader .reader-ai-connection-help button[hidden] { display:none; }
.hermes-reader .reader-ai-session>select { flex:1; }
.hermes-reader .reader-ai-session details { position:relative; }
.hermes-reader .reader-ai-session summary { cursor:pointer;padding:5px 10px;list-style:none;border-radius:7px;background:var(--b3-theme-surface); }
.hermes-reader .reader-ai-session details>div[popover] {position:fixed;box-sizing:border-box;min-width:0;overflow:auto;overscroll-behavior:contain;color:inherit;-webkit-app-region:no-drag}
.hermes-reader .reader-ai-session details>div { position:absolute;z-index:10;right:0;width:150px;border:1px solid var(--b3-border-color);background:var(--b3-theme-background);border-radius:8px;padding:6px;box-shadow:0 6px 20px color-mix(in srgb,var(--b3-theme-on-background) 13%,transparent); }
.hermes-reader .reader-ai-session details button { display:block;width:100%;padding:8px;text-align:left;border:0;background:transparent;color:inherit;cursor:pointer; }
.hermes-reader .reader-ai-session details button[hidden] { display:none; }
.hermes-reader .reader-ai-binding { margin:0;padding:0 14px;overflow-wrap:anywhere; }
.hermes-reader .reader-ai-history { flex:1;min-height:110px;overflow:auto;overscroll-behavior:contain;padding:4px 14px 12px; }
.hermes-reader .reader-ai-message { margin:15px 0;padding:2px 3px;border-radius:15px;line-height:1.75;overflow-wrap:anywhere;font-size:14px; }
.hermes-reader .reader-ai-message-user { width:fit-content;max-width:91%;margin-inline-start:auto;padding:10px 14px;background:var(--reading-soft); }
.hermes-reader .reader-ai-message strong { display:block;font-size:12px;font-weight:600;color:var(--reading-secondary);margin-bottom:4px; }
.hermes-reader .reader-ai-message>div,.hermes-reader .reader-ai-stream { white-space:pre-wrap; }
.hermes-reader .reader-ai-stream { border-left:2px solid var(--b3-theme-primary); }
.hermes-reader .reader-ai-empty { line-height:1.8;color:var(--b3-theme-on-surface);padding:18px 3px; }
.hermes-reader .reader-ai-notice { margin:0 14px;max-height:90px;overflow:auto;line-height:1.6;color:var(--b3-theme-on-surface);font-size:12px; }
.hermes-reader .reader-ai-notice:empty { display:none; }
.hermes-reader .reader-ai-recover { align-self:flex-start;margin:0 14px; }
.hermes-reader .reader-ai-composer {
  margin:2px 14px;padding:10px 12px;border:1px solid var(--reading-edge);border-radius:16px;
  background:var(--b3-theme-background);box-shadow:0 2px 6px color-mix(in srgb,var(--b3-theme-on-background) 5%,transparent);
}
.hermes-reader .reader-ai-composer>label { display:flex;align-items:center;gap:10px;font-size:11px;white-space:nowrap;color:var(--b3-theme-on-surface); }
.hermes-reader .reader-ai-composer select { width:auto;flex:1;padding:4px;font-size:12px; }
.hermes-reader .reader-ai-scope { margin:6px 0;line-height:1.5; }
.hermes-reader .reader-ai-composer textarea { display:block;width:100%;resize:vertical;min-height:60px;max-height:180px;border:0;outline:none;font:inherit;font-size:14px;line-height:1.6;background:transparent;color:inherit; }
.hermes-reader .reader-right .reader-ai-composer:focus-within {border-color:var(--reading-tint);box-shadow:0 0 0 3px var(--reading-soft);}
.hermes-reader .reader-ai-send-row {display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;margin-top:6px;}
.hermes-reader .reader-ai-send-row .reader-button {border-radius:16px;padding-inline:13px;min-height:30px;}
.hermes-reader .reader-ai-capabilities { padding:0 14px 12px;font-size:11px;color:var(--b3-theme-on-surface); }
.hermes-reader .reader-ai-capabilities summary { cursor:pointer; }
.hermes-reader .reader-ai-capabilities p { margin:6px 0;line-height:1.6; }
.hermes-reader .reader-answer-save {margin-top:8px;color:var(--b3-theme-primary);font-size:12px;}
.hermes-reader .reader-ai-scope {max-height:5.5em;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;}
.hermes-reader .reader-answer-dialog {display:flex;flex-direction:column;gap:10px;max-height:85%;min-height:0;}
.hermes-reader .reader-answer-dialog h3,.hermes-reader .reader-answer-dialog p {margin:0;}
.hermes-reader .reader-answer-dialog [data-reader-adopt-preview] {min-height:48px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.7;padding:12px;background:var(--b3-theme-surface);border-radius:6px;}
.hermes-reader .reader-answer-dialog [data-reader-adopt-status]:empty {display:none;}
.hermes-reader [data-reader-use-selection][hidden] {display:none;}
.hermes-reader .reader-ai-core,.hermes-reader .reader-ai-home,.hermes-reader .reader-ai-directory {display:flex;flex-direction:column;flex:1 1 auto;min-width:0;min-height:0;gap:8px;}
.hermes-reader .reader-ai-core {overflow-y:auto;}
.hermes-reader .reader-ai-core[aria-busy=true] > * {visibility:hidden;}
.hermes-reader .reader-ai-core[aria-busy=true]::before {content:'正在读取会话…';font-size:12px;color:var(--b3-theme-on-surface);padding:12px 16px;}
.hermes-reader .reader-ai-home {flex:1 1 0;}
.hermes-reader .reader-ai-home > :not(.reader-ai-history) {flex-shrink:0;}
.hermes-reader .reader-ai-earlier {display:block;margin:4px auto;color:var(--reading-tint,var(--b3-theme-primary));}
.hermes-reader .reader-ai-panel [hidden] {display:none!important;}
.hermes-reader .reader-ai-header [data-reader-ai-refresh] {margin-inline-start:auto;color:var(--b3-theme-on-surface);font-size:12px;border-color:transparent;background:transparent;}
.hermes-reader .reader-ai-header :is([data-reader-ai-existing],[data-reader-ai-rooms]),.hermes-reader .reader-ai-results > button,.hermes-reader .reader-ai-meta button {color:var(--reading-tint,var(--b3-theme-primary));background:var(--reading-soft,var(--b3-theme-primary-lightest));border-color:transparent;}
.hermes-reader .reader-ai-meta {display:flex;justify-content:space-between;align-items:center;padding-right:14px;gap:6px;}
.hermes-reader .reader-ai-meta button {flex-shrink:0;}
.hermes-reader .reader-ai-directory {padding:2px 14px 0;flex:1 1 0;min-height:215px;}
.hermes-reader .reader-ai-browsing .reader-ai-header {padding-top:10px;}
.hermes-reader .reader-ai-browsing .reader-ai-header strong {font-size:16px;letter-spacing:.02em;}
.hermes-reader .reader-ai-browsing [data-reader-ai-new] {margin-inline-start:auto;background:var(--reading-soft,var(--b3-theme-primary-lightest));color:var(--reading-tint,var(--b3-theme-primary));font-weight:500;border-color:transparent;}
.hermes-reader .reader-ai-browsing .reader-ai-connect {order:1;align-items:center;gap:4px;padding:0 14px 12px;}
.hermes-reader .reader-ai-browsing .reader-ai-connect :is(button,select) {color:var(--b3-theme-on-surface);background:transparent;border-color:transparent;cursor:pointer;padding:4px;font-size:12px;}
.hermes-reader .reader-ai-browsing .reader-ai-connect :is(button,select):hover {background:var(--b3-theme-surface);}
${directoryStyles('.hermes-reader')}
.hermes-reader .reader-ai-archive-row {display:flex;align-items:center;flex-wrap:wrap;gap:8px;border:0;border-top:1px solid var(--reading-edge,var(--b3-border-color));background:transparent;color:inherit;text-align:left;font:inherit;width:100%;box-sizing:border-box;padding:10px 2px;}
.hermes-reader .reader-ai-archive-row span:first-child {flex:1 1 98px;min-width:0;overflow-wrap:anywhere;}
.hermes-reader .reader-ai-archive-row {cursor:pointer;}
.hermes-reader .reader-ai-archive-row span+span {color:var(--b3-theme-primary);}
.hermes-reader .reader-ai-archive-row:hover {background:var(--b3-theme-surface);}
.hermes-reader .reader-ai-history-issue {margin-block:10px;line-height:1.6;overflow-wrap:anywhere;}
.hermes-reader .reader-ai-history-issue button {margin:6px 0;display:block;}
.hermes-reader .reader-ai-panel>.sac-bot-dock {padding:0 12px 8px;min-width:0;}
`;
