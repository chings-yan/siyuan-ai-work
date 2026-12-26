export const DESK_CSS=`
.hermes-reader .reader-source-tools .reading-recall{display:inline-flex;gap:6px;align-items:center;color:var(--b3-theme-on-background);padding:5px 9px;font-weight:500;background:transparent;border:0;border-radius:8px}
.hermes-reader .reading-recall::before{content:"";display:block;height:15px;width:15px;background:currentColor;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='none' stroke='currentColor' stroke-width='1.8'%3E%3Ccircle cx='8.5' cy='8.5' r='6.5'/%3E%3Cpath d='M13.5 13.5L18 18' stroke-linecap='round'/%3E%3C/svg%3E") center/contain no-repeat}
.hermes-reader [data-personal-prompt]{color:var(--reading-tint);padding-block:5px}
.hermes-reader .reading-veil{position:absolute;inset:0;z-index:110;display:grid;place-items:start center;padding:clamp(8px,6vh,64px) 10px 12px;background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 18%,transparent));overflow:hidden}
.hermes-reader .reading-sheet{--ink:var(--b3-theme-on-background);--accent:var(--reading-tint);--line:color-mix(in srgb,var(--ink) 11%,transparent);--soft:color-mix(in srgb,var(--ink) 5%,transparent);
 box-sizing:border-box;width:min(600px,100%);min-width:0;min-height:0;max-height:100%;display:flex;flex-direction:column;color:var(--ink);background:var(--b3-theme-background);border:1px solid var(--line);border-radius:19px;box-shadow:0 24px 72px color-mix(in srgb,var(--b3-theme-on-background) 15%,transparent),0 4px 18px color-mix(in srgb,var(--b3-theme-on-background) 9%,transparent);overflow:hidden;font:14px/1.55 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif}
.hermes-reader .reading-sheet [hidden]{display:none!important}
.hermes-reader .reading-sheet>header{display:flex;align-items:center;padding:12px 18px;gap:8px}
.hermes-reader .reading-sheet>header:has(input:disabled){justify-content:flex-end;padding-bottom:0}
.hermes-reader .reading-sheet>header input:disabled{display:none}
.hermes-reader .reading-sheet>header input{border:0;background:transparent;color:var(--ink);font:inherit;font-size:16px;outline:none;box-shadow:none;min-width:0;flex:1;padding:6px 2px}
.hermes-reader .reading-sheet>nav{display:flex;background:var(--soft);border-radius:11px;margin:0 18px 10px;padding:3px}
.hermes-reader .reading-sheet>nav button{flex:1;min-width:0;color:inherit;padding:5px 3px;font-size:13px;background:transparent}
.hermes-reader .reading-sheet>nav [aria-pressed=true]{background:var(--b3-theme-background);box-shadow:0 1px 4px color-mix(in srgb,var(--b3-theme-on-background) 13%,transparent);font-weight:600}
.hermes-reader .reading-sheet button{color:var(--accent);background:var(--soft);cursor:pointer;line-height:1.6;border-radius:9px;padding:6px 12px;font:inherit;font-size:13px;border:none}
.hermes-reader .reading-sheet button:hover{background:color-mix(in srgb,var(--accent) 10%,transparent)}
.hermes-reader .reading-sheet :is(button,textarea,input):focus-visible{outline:2px solid var(--accent);outline-offset:1px}
.hermes-reader .reading-sheet>header input[type=search]:focus-visible{outline:none}
.hermes-reader .reading-sheet>header input[type=search]::placeholder{color:color-mix(in srgb,var(--ink) 56%,transparent)}
.hermes-reader .reading-sheet>header:has(input[type=search]:focus-visible){background:linear-gradient(0deg,color-mix(in srgb,var(--accent) 18%,transparent) 1px,transparent 1px);margin-bottom:7px}
.hermes-reader .reading-sheet button:disabled{opacity:.55;cursor:default}
.hermes-reader .reading-sheet .reading-close{border-radius:50%;color:inherit;width:27px;height:27px;padding:0;line-height:1;font-size:19px}
.hermes-reader .reading-sheet .reading-primary{background:var(--accent);color:var(--b3-theme-on-primary);font-weight:600}
.hermes-reader .reading-sheet .reading-primary:hover{opacity:.86}
.hermes-reader .reading-results{min-height:0;overflow:auto;overscroll-behavior:contain;padding:8px 20px 20px;overflow-wrap:anywhere}
.hermes-reader .reading-results.reading-room{padding:10px 14px;display:flex;height:min(68vh,640px)}
.hermes-reader .reading-results.reading-room .sac-bot-dock{flex:1;min-width:0}
.hermes-reader .reading-sheet h3{margin:3px 0 14px;font-size:19px;line-height:1.45;color:inherit;letter-spacing:0}
.hermes-reader .reading-sheet p{margin:6px 0 12px;white-space:pre-wrap}
.hermes-reader .reading-sheet blockquote{white-space:pre-wrap;border-inline-start:3px solid var(--line);margin:10px 0 16px;padding:0 13px;line-height:1.75}
.hermes-reader .reading-sheet :is(small,.reading-muted){color:color-mix(in srgb,var(--ink) 65%,transparent);font-size:12px;margin:6px 0;font-weight:400}
.hermes-reader .reading-sheet .reading-row{background:transparent;border-radius:10px;color:inherit;display:block;text-align:start;width:100%;padding:10px 10px;margin:2px 0}
.hermes-reader .reading-sheet .reading-row:hover,.hermes-reader .reading-sheet .reading-highlight{background:var(--soft)}
.hermes-reader .reading-sheet .reading-row :is(strong,small){display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;white-space:normal}
.hermes-reader .reading-sheet .reading-row small{margin:4px 0 0;-webkit-line-clamp:1}
.hermes-reader .reading-sheet .reading-row strong{font-weight:500;font-size:14px}
.hermes-reader .reading-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:12px 0}
.hermes-reader .reading-actions p{margin:0;flex:1}
.hermes-reader .reading-sheet .reading-field{display:block;margin:10px 0;font-size:12px}
.hermes-reader .reading-sheet .reading-results :is(input:not([type=checkbox]),textarea){display:block;box-sizing:border-box;width:100%;resize:vertical;color:inherit;background:var(--soft);border:1px solid transparent;border-radius:10px;padding:9px 12px;font:inherit;font-size:14px;margin:5px 0}
.hermes-reader .reading-check{display:flex;align-items:center;gap:7px;margin:8px 0;font-size:13px}
.hermes-reader .reading-sheet .reading-notice{color:var(--ink);font-size:13px;padding:0 20px;margin:3px 0}
.hermes-reader .reading-sheet .reading-notice:empty{display:none}
.hermes-reader .reading-split{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:16px;padding:6px 0 16px}
.hermes-reader .reading-split article{display:flex;flex-direction:column;align-items:stretch;min-width:0;border-top:1px solid var(--line);padding-top:8px}
.hermes-reader .reading-split article>.reading-muted{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hermes-reader .reading-split article>button{margin-top:auto;align-self:flex-start}
.hermes-reader .reading-split article>blockquote{margin-block:0 12px}
.hermes-reader .reading-split h3{font-size:17px}
`;
