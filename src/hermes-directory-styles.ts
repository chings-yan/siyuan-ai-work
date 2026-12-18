// Both containers can be mounted independently (including a Dock with no Reader).
export const directoryStyles=(scope:string)=>String.raw`
${scope} .sac-session-directory {display:flex;flex-direction:column;gap:8px;min-width:0;min-height:0;flex:1 1 0;font:inherit;font-size:13px;}
${scope} .sac-session-directory [hidden] {display:none!important;}
${scope} .sac-session-directory .reader-ai-find {flex-shrink:0;}
${scope} .sac-session-directory .reader-ai-results>small {display:block;padding:14px 6px;}
${scope} .sac-session-directory svg {fill:none;stroke:currentColor;}
${scope} .sac-session-directory .reader-ai-find {position:relative;display:flex;align-items:center;}
${scope} .sac-session-directory .reader-ai-find svg {position:absolute;left:10px;pointer-events:none;color:var(--b3-theme-on-surface);}
${scope} .sac-session-directory .reader-ai-find input {box-sizing:border-box;min-width:0;width:100%;padding:8px 10px 8px 32px;background:var(--b3-theme-surface);border:1px solid transparent;border-radius:8px;font:inherit;color:inherit;}
${scope} .sac-session-directory .reader-ai-find input:focus {outline:2px solid var(--b3-theme-primary);outline-offset:-2px;}
${scope} .sac-session-directory .reader-ai-directory-status,${scope} .sac-session-directory small {color:var(--b3-theme-on-surface);font-size:12px;line-height:1.6;overflow-wrap:anywhere;}
${scope} .sac-session-directory .reader-ai-directory-status {display:flex;align-items:center;justify-content:space-between;gap:6px;}
${scope} .sac-session-directory .reader-ai-directory-status button {flex-shrink:0;}
${scope} .sac-session-directory .reader-ai-results {overflow:auto;flex:1;min-height:96px;overscroll-behavior:contain;}
${scope} .sac-session-directory .reader-ai-directory-status:not(:has(span:not(:empty))) {display:none;}
${scope} .sac-session-directory .reader-ai-filters {display:flex;gap:2px;background:var(--b3-theme-surface);border-radius:9px;padding:3px;flex-shrink:0;}
${scope} .sac-session-directory .reader-ai-filters button {flex:1;min-height:27px;padding:3px 5px;color:var(--b3-theme-on-surface);border:0;background:transparent;cursor:pointer;border-radius:6px;font:inherit;font-size:12px;}
${scope} .sac-session-directory .reader-ai-filters button[aria-pressed=true] {color:var(--b3-theme-on-background);background:var(--b3-theme-background);font-weight:600;box-shadow:0 1px 3px color-mix(in srgb,var(--b3-theme-on-background) 14%,transparent);}
${scope} .sac-session-directory .reader-ai-results h4 {font-size:12px;font-weight:500;line-height:1.6;color:var(--b3-theme-on-surface);margin:6px 6px 1px;}
${scope} .sac-session-directory .reader-ai-results h4:not(:first-child) {margin-top:16px;}
${scope} .sac-session-directory .reader-ai-results [data-kind] {display:flex;align-items:center;gap:10px;width:100%;min-width:0;padding:10px 6px;box-sizing:border-box;border:0;background:transparent;cursor:pointer;text-align:left;color:inherit;font:inherit;border-radius:9px;}
${scope} .sac-session-directory .reader-ai-results [data-kind]:hover {background:var(--b3-theme-surface);}
${scope} .sac-session-directory .reader-ai-results [data-kind]:focus-visible {outline:2px solid var(--b3-theme-primary);outline-offset:-2px;}
${scope} .sac-session-directory .reader-ai-results [data-kind]:disabled {cursor:wait;opacity:.65;}
${scope} .sac-session-directory .reader-ai-results .reader-ai-symbol {flex:0 0 32px;height:32px;display:grid;place-items:center;background:var(--reading-soft,var(--b3-theme-primary-lightest));color:var(--reading-tint,var(--b3-theme-primary));border-radius:50%;}
${scope} .sac-session-directory .reader-ai-results [data-kind=group] .reader-ai-symbol {color:color-mix(in srgb,var(--b3-card-success-color) 58%,var(--b3-theme-primary));background:color-mix(in srgb,currentColor 11%,transparent);border-radius:10px;}
${scope} .sac-session-directory .reader-ai-open {color:var(--reading-tint,var(--b3-theme-primary));font-size:12px;line-height:1.5;flex-shrink:0;}
${scope} .sac-session-directory > small {font-size:11px;border-top:1px solid var(--reading-edge,var(--b3-border-color));padding:8px 4px 0;}
${scope} .sac-session-directory .reader-ai-results .sac-session-caption {flex:1 1 98px;min-width:0;overflow-wrap:anywhere;}
${scope} .sac-session-directory .reader-ai-results strong {display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;line-height:1.5;}
${scope} .sac-session-directory .reader-ai-results small {display:block;font-variant-numeric:tabular-nums;}
${scope} .sac-session-directory .reader-ai-results small:empty {display:none;}
${scope} .sac-session-directory .reader-ai-results [data-kind]:focus-within {outline:2px solid var(--b3-theme-primary);outline-offset:-2px;}
${scope} .sac-session-directory .reader-ai-results [data-kind]:has(input:checked) {background:var(--reading-soft,var(--b3-theme-primary-lightest));}
${scope} .sac-session-directory .reader-ai-results [type=radio] {width:15px;height:15px;flex:none;margin:0 3px;accent-color:var(--b3-theme-primary);}
${scope} .sac-session-directory .reader-ai-results .sac-session-caption {white-space:normal;}
${scope} .sac-session-directory .reader-ai-results small {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
${scope} .sac-session-directory .reader-ai-results > button {display:block;margin:6px auto;padding:6px 12px;border:0;border-radius:8px;background:var(--b3-theme-surface);cursor:pointer;color:var(--b3-theme-primary);}
`;
