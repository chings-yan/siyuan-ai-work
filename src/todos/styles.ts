// Only attached while the panel is open. Colours follow the active SiYuan theme.
export const TODO_CSS=`
.hwb-inbox{--ink:var(--b3-theme-on-background,#222);--hint:var(--b3-theme-on-surface,#6d6d72);--line:var(--b3-border-color,#ddd);--blue:var(--b3-theme-primary,#076bef);--mist:color-mix(in srgb,var(--ink) 5%,transparent);box-sizing:border-box;width:min(560px,94vw);max-height:min(690px,86vh);padding:20px 22px 14px;margin:auto;position:fixed;inset:0;background:var(--b3-theme-background,#fff);color:var(--ink);border:1px solid var(--line);border-radius:20px;box-shadow:0 24px 80px #0002;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;display:flex;flex-direction:column;gap:12px;overflow:auto}
.hwb-inbox::backdrop{background:rgba(20,25,36,.24)}
.hwb-inbox [hidden]{display:none!important}
.hwb-inbox header,.hwb-inbox footer,.to-row,.to-line,.hwb-inbox nav{display:flex;align-items:center;gap:6px}
.hwb-inbox header strong{font-size:19px;font-weight:650;min-width:0;max-width:58%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hwb-inbox button,.hwb-inbox input,.hwb-inbox select{font:inherit;box-sizing:border-box;color:inherit;min-width:0;background:transparent;border:0;border-radius:9px;padding:6px 8px;line-height:1.45}
.hwb-inbox button{font-size:13px;cursor:pointer;color:var(--blue);flex-shrink:0}
.hwb-inbox .to-icon{font:21px/1 sans-serif;width:30px;height:30px;padding:0;color:var(--hint)}
.hwb-inbox :is([data-to=search],[data-to=open]) svg{fill:none;display:block;margin:auto}
.hwb-inbox [data-to=search][aria-expanded=true]{color:var(--blue);background:color-mix(in srgb,var(--blue) 9%,transparent)}
.hwb-inbox button:hover,.hwb-inbox select,.hwb-inbox input:not([data-title]){background:var(--mist)}
.hwb-inbox button:disabled{opacity:.4;cursor:default}
.hwb-inbox button:focus-visible,.hwb-inbox input:focus-visible,.hwb-inbox select:focus-visible{outline:2px solid var(--blue);outline-offset:1px}
.hwb-inbox [data-main]{display:flex;flex-direction:column;min-height:0;gap:14px}
.hwb-inbox nav{border-radius:11px;padding:3px;background:var(--mist);gap:0}
.hwb-inbox nav button{flex:1 1 auto;color:var(--hint);min-height:30px;padding:4px 2px}
.hwb-inbox nav [aria-pressed=true]{color:var(--ink);background:var(--b3-theme-background,#fff);font-weight:600;box-shadow:0 1px 4px #0001}
.hwb-inbox :is([data-add],[data-search])>.to-line{border:1px solid var(--line);padding:4px 6px;border-radius:13px;flex-wrap:nowrap}
.hwb-inbox :is([data-add],[data-search])>.to-line:focus-within{border-color:var(--blue);box-shadow:0 0 0 3px color-mix(in srgb,var(--blue) 9%,transparent)}
.hwb-inbox input:is([data-title],[data-query]){background:transparent;flex:1;outline:0;box-shadow:none;font-size:15px}
.hwb-inbox .to-submit,.hwb-inbox .to-primary{background:var(--blue);color:var(--b3-theme-on-primary,#fff);padding:5px 14px}
.hwb-inbox .to-submit{border-radius:50%;width:28px;height:28px;padding:0;font:20px/1 sans-serif}
.hwb-inbox [data-results],.hwb-inbox [data-settings]{overflow:auto;overscroll-behavior:contain;min-height:130px;scrollbar-width:thin}
.hwb-inbox [data-preview],.hwb-inbox [data-location]{margin-top:6px;font-size:12px;color:var(--hint)}
.hwb-inbox [data-preview] button{background:var(--mist);margin-right:6px;font-size:12px;max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.hwb-inbox [data-location] select{max-width:46%}
.to-spacer{flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.to-row{min-height:48px;border-bottom:1px solid var(--line);padding:3px 2px}
.hwb-inbox .to-task{flex:1;color:var(--ink);text-align:left;overflow-wrap:anywhere;font-size:14px;padding:9px 5px}
.to-task span,.to-task small{display:block}
.to-task b{color:#ca7900}
.to-row [role=checkbox]{width:19px;height:19px;border-radius:50%;border:1.5px solid var(--hint);padding:0;font-size:12px}
.to-row [aria-checked=true]{background:var(--blue);border-color:var(--blue);color:var(--b3-theme-on-primary,#fff)}
.to-row [aria-checked=true]+button span{text-decoration:line-through;color:var(--hint)}
.to-row small,.to-row time,.hwb-inbox footer,.hwb-inbox [role=status]{font-size:12px;color:var(--hint)}
.to-row time{white-space:nowrap}
.to-row .to-late{color:var(--b3-theme-error,#ba3301)}
.hwb-inbox [data-to=open]{font-size:17px;color:var(--hint)}
.to-line{flex-wrap:wrap}
.hwb-inbox [data-edit]{padding:10px 0;display:grid;gap:8px;font-size:13px}
.hwb-inbox label{min-width:0;display:flex;gap:4px;align-items:center}
.hwb-inbox select{max-width:100%}
.hwb-inbox select option{background:var(--b3-theme-background,#fff);color:var(--ink)}
.hwb-inbox footer{justify-content:center;padding:6px}
.hwb-inbox h3{font-size:14px;margin:12px 0 4px}
.hwb-inbox p{font-size:13px;color:var(--hint);margin:0 0 8px}
.hwb-inbox .to-empty{text-align:center;padding:42px 0}
.hwb-inbox [role=status]{min-height:18px}
.hwb-inbox[aria-busy=true] [role=status]:empty::before{content:'处理中…'}
@media(max-width:480px){.hwb-inbox{padding:14px}.hwb-inbox header{gap:2px}.hwb-inbox header button{padding-inline:3px}.hwb-inbox nav button{font-size:12px}.hwb-inbox .to-line{gap:3px}}
`;
