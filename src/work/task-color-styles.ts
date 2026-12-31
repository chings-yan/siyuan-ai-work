import {surfaceTokens} from './surface.ts';

// Only mounted while the modal is open. Use the same safe inset as the project picker.
export const paletteCss=`
dialog[data-task-palette]{
  ${surfaceTokens}
  --tc-error:color-mix(in srgb,var(--b3-theme-error,var(--hwb-link)) 52%,var(--hwb-ink));
  --tc-height:calc(100dvh - var(--sac-safe-top,0px));
  box-sizing:border-box;position:fixed;inset:var(--sac-safe-top,0px) 0 0;margin:auto;
  width:min(410px,calc(100vw - 20px));max-width:none;height:fit-content;max-height:calc(var(--tc-height) - 16px);
  padding:18px 20px 16px;border:1px solid var(--hwb-line);border-radius:16px;
  box-shadow:var(--b3-dialog-shadow,0 14px 48px var(--hwb-line));overflow:auto;overscroll-behavior:contain;-webkit-app-region:no-drag
}
dialog[data-task-palette]::backdrop{background:color-mix(in srgb,var(--b3-mask-background,var(--hwb-ink)) 30%,transparent)}
dialog[data-task-palette] :is(fieldset,button,input){font:inherit;box-sizing:border-box;border:none;margin:0;min-width:0}
dialog[data-task-palette] fieldset{padding:0}
dialog[data-task-palette] [hidden]{display:none!important}
dialog[data-task-palette] [data-tag-review] p{line-height:1.65;color:var(--hwb-label);font-size:14px}
dialog[data-task-palette] [data-tag-review] input{width:100%;margin-bottom:12px}
dialog[data-task-palette] [data-delete]{color:var(--tc-error)!important}
dialog[data-task-palette] [data-tag-fields] .tc-top{flex-wrap:wrap;gap:4px}
dialog[data-task-palette] [data-tag-title]{flex:1 1 70px;overflow-wrap:anywhere}
dialog[data-task-palette] :is(button,input){background:var(--hwb-wash);color:var(--hwb-ink);font-size:13px;padding:5px 9px;line-height:20px;border-radius:8px;min-height:30px}
dialog[data-task-palette] button{cursor:pointer;background:transparent;white-space:nowrap;flex-shrink:1}
dialog[data-task-palette] :is(.tc-top,.tc-tags,.tc-footer) button{color:var(--hwb-ink)}
dialog[data-task-palette] button:disabled{opacity:.45;cursor:default}
dialog[data-task-palette] button:enabled:hover{background:var(--hwb-soft);color:var(--hwb-link)}
dialog[data-task-palette] :is(button,input):focus-visible{outline:2px solid var(--hwb-accent);outline-offset:1px}
dialog[data-task-palette] :is(.tc-top,.tc-custom,.tc-footer,.tc-tags,.tc-modes,.tc-custom label){display:flex;align-items:center;gap:8px}
dialog[data-task-palette] .tc-top{justify-content:space-between}
dialog[data-task-palette] .tc-top strong{font-size:17px}
dialog[data-task-palette] .tc-top b{font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
dialog[data-task-palette] .tc-top [data-dismiss]{font-size:22px;color:var(--hwb-label)}
dialog[data-task-palette] .tc-modes{border-radius:10px;background:var(--hwb-wash);margin-top:12px;padding:3px;gap:2px}
dialog[data-task-palette] .tc-modes button{flex:1;padding-inline:2px;color:var(--hwb-label)}
dialog[data-task-palette] .tc-modes button[aria-pressed=true]{background:var(--hwb-paper);box-shadow:var(--hwb-raised);color:var(--hwb-ink);font-weight:600}
dialog[data-task-palette] .tc-hint{font-size:12px;color:var(--hwb-label);margin:8px 0 14px;border-bottom:1px solid var(--hwb-line);padding-bottom:14px}
dialog[data-task-palette] [data-find-tag]{width:54%;max-width:155px}
dialog[data-task-palette] .tc-tags{flex-wrap:wrap;gap:5px;max-height:106px;overflow:auto;padding:3px;margin:6px -3px 12px}
dialog[data-task-palette] .tc-tags button{background:var(--hwb-wash);max-width:100%;overflow:hidden;text-overflow:ellipsis}
dialog[data-task-palette] :is([data-tag],[data-tag-title])::before{
  content:'';display:inline-block;width:10px;height:10px;margin-inline-end:6px;vertical-align:0;border-radius:50%;background:var(--tc-color);box-shadow:inset 0 0 0 1px var(--hwb-line)}
dialog[data-task-palette] .tc-tags button[aria-pressed=true]{background:color-mix(in srgb,var(--tc-color) 12%,var(--hwb-paper));box-shadow:inset 0 0 0 1px var(--tc-color)}
dialog[data-task-palette] .tc-swatches{display:grid;grid-template-columns:repeat(auto-fit,minmax(27px,1fr));gap:3px;margin:5px 0 10px}
dialog[data-task-palette] button[data-tint]{padding:0;display:grid;place-items:center}
dialog[data-task-palette] [data-tint]::after{content:'';width:20px;height:20px;border-radius:50%;background:var(--tc-color)}
dialog[data-task-palette] [data-tint][aria-pressed=true]::after{outline:2px solid var(--tc-color);outline-offset:2px}
dialog[data-task-palette] .tc-custom label{margin:0;white-space:nowrap;color:var(--hwb-label);font-size:13px}
dialog[data-task-palette] input[type=color]{width:42px;height:30px;padding:2px 5px;cursor:pointer}
dialog[data-task-palette] [data-hex]{width:8em;letter-spacing:.04em}
dialog[data-task-palette] [role=alert]:not(:empty){font-size:12px;margin-top:8px;color:var(--tc-error)}
dialog[data-task-palette] .tc-footer{justify-content:flex-end;margin-top:16px;border-top:1px solid var(--hwb-line);padding-top:12px}
dialog[data-task-palette] .tc-footer button:is([data-save],[data-confirm]){
  background:color-mix(in srgb,var(--hwb-accent) 52%,var(--hwb-ink));color:var(--hwb-paper);padding-inline:16px
}
dialog[data-task-palette] .tc-footer button:is([data-save],[data-confirm]):enabled:hover{
  background:color-mix(in srgb,var(--hwb-accent) 42%,var(--hwb-ink))
}
@media(max-width:410px){dialog[data-task-palette]{padding:14px}dialog[data-task-palette] .tc-swatches{grid-template-columns:repeat(6,1fr)}}
`;
