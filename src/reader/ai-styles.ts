export const READER_AI_CSS=String.raw`
.hermes-reader .reader-ai-panel { display:flex;flex-direction:column;overflow:hidden;min-height:0;padding:0;gap:8px; }
.hermes-reader .reader-ai-panel[hidden] { display:none; }
.hermes-reader .reader-ai-header { display:flex;align-items:center;justify-content:space-between;padding:14px 14px 0;gap:8px; }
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
.hermes-reader .reader-ai-session details>div { position:absolute;z-index:10;right:0;width:150px;border:1px solid var(--b3-border-color);background:var(--b3-theme-background);border-radius:8px;padding:6px;box-shadow:0 6px 20px #0002; }
.hermes-reader .reader-ai-session details button { display:block;width:100%;padding:8px;text-align:left;border:0;background:transparent;color:inherit;cursor:pointer; }
.hermes-reader .reader-ai-session details button[hidden] { display:none; }
.hermes-reader .reader-ai-binding { margin:0;padding:0 14px;overflow-wrap:anywhere; }
.hermes-reader .reader-ai-history { flex:1;min-height:110px;overflow:auto;overscroll-behavior:contain;padding:4px 14px 12px; }
.hermes-reader .reader-ai-message { margin:10px 0;padding:10px 12px;border-radius:10px;background:var(--b3-theme-surface);line-height:1.7;overflow-wrap:anywhere; }
.hermes-reader .reader-ai-message-user { margin-left:14px;background:var(--b3-theme-primary-lightest); }
.hermes-reader .reader-ai-message strong { display:block;font-size:11px;color:var(--b3-theme-on-surface);margin-bottom:4px; }
.hermes-reader .reader-ai-message>div,.hermes-reader .reader-ai-stream { white-space:pre-wrap; }
.hermes-reader .reader-ai-stream { border-left:2px solid var(--b3-theme-primary); }
.hermes-reader .reader-ai-empty { line-height:1.8;color:var(--b3-theme-on-surface);padding:18px 3px; }
.hermes-reader .reader-ai-notice { margin:0 14px;max-height:90px;overflow:auto;line-height:1.6;color:var(--b3-theme-on-surface);font-size:12px; }
.hermes-reader .reader-ai-notice:empty { display:none; }
.hermes-reader .reader-ai-recover { align-self:flex-start;margin:0 14px; }
.hermes-reader .reader-ai-composer { margin:0 14px;padding:10px;border:1px solid var(--b3-border-color);border-radius:10px;background:var(--b3-theme-background); }
.hermes-reader .reader-ai-composer>label { display:flex;align-items:center;gap:10px;font-size:11px;white-space:nowrap;color:var(--b3-theme-on-surface); }
.hermes-reader .reader-ai-composer select { width:auto;flex:1;padding:4px;font-size:12px; }
.hermes-reader .reader-ai-scope { margin:6px 0;line-height:1.5; }
.hermes-reader .reader-ai-composer textarea { display:block;width:100%;resize:vertical;min-height:60px;max-height:180px;border:0;outline:none;line-height:1.6;font:inherit;background:transparent;color:inherit; }
.hermes-reader .reader-ai-composer:focus-within { border-color:var(--b3-theme-primary); }
.hermes-reader .reader-ai-send-row { display:flex;justify-content:flex-end;gap:8px;margin-top:6px; }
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
`;
