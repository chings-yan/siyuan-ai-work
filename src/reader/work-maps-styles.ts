export const READER_WORK_MAP_CSS = `
.hermes-reader .reader-work-map-setup { display: grid; gap: 6px; }
.hermes-reader .reader-map-reading :is([data-reader-work-map-setup],[data-reader-outline-tools],[data-reader-map-caption]) { display: none; }
.hermes-reader .reader-right:has(.reader-map-reading:not([hidden])) .reader-pdf-ai-range { display: none; }
.hermes-reader .reader-map-reading .reader-work-map-tools:not(:has(> :not([hidden]):not([data-reader-work-map-setup]):not(.reader-work-map-actions))):not(:has(> .reader-work-map-actions > :not([hidden]))) { display: none; }
.hermes-reader .reader-map-viewport { position: relative; flex: 1 1 300px; min-height: 180px; min-width: 0; overflow: hidden; }
.hermes-reader .reader-map-viewport > .reader-map-canvas { position: absolute; inset: 0; min-height: 0; }
.hermes-reader [data-reader-map-viewport] > [data-reader-map-zoom-controls] {
  position: absolute; z-index: 2; inset-inline: 8px; bottom: 10px; width: fit-content;
  max-width: calc(100% - 16px); box-sizing: border-box; padding: 5px; gap: 5px;
  border: 1px solid var(--b3-border-color); border-radius: 10px;
  background: var(--b3-theme-background); box-shadow: 0 2px 12px color-mix(in srgb,var(--b3-theme-on-background) 7%,transparent);
}
.hermes-reader .reader-work-map-details {
  position: absolute; z-index: 3; inset-inline-end: 8px; top: 8px; bottom: 8px;
  width: min(420px, calc(100% - 16px)); box-sizing: border-box; overflow: auto;
  padding: 0 14px 14px; border: 1px solid var(--b3-border-color); border-radius: 12px;
  background: var(--b3-theme-background); box-shadow: 0 8px 28px color-mix(in srgb,var(--b3-theme-on-background) 13%,transparent);
}
.hermes-reader .reader-map-inspector-header { display: flex; align-items: center; justify-content: space-between; position: sticky; top: 0; padding-block: 10px; background: var(--b3-theme-background); z-index: 1; }
.hermes-reader .reader-map-reading-controls { flex-wrap: wrap; gap: 6px; }
.hermes-reader .reader-map-view-switch { display: flex; flex: none; gap: 2px; border-radius: 8px; padding: 2px; background: var(--b3-theme-surface); }
.hermes-reader .reader-map-view-switch button { border-color: transparent; background: transparent; }
.hermes-reader .reader-map-view-switch [aria-pressed=true] { background: var(--b3-theme-background); border-color: var(--b3-border-color); font-weight: 600; }
.hermes-reader [data-reader-map-branch] { flex: 1 1 100px; min-width: 0; width: 0; }
.hermes-reader .reader-map-reading-list { position: absolute; inset: 0; overflow: auto; padding: 14px 20px 32px; font-size: 15px; line-height: 1.8; overflow-wrap: anywhere; }
.hermes-reader .reader-map-reading-title { font-size: 17px; font-weight: 600; margin: 0 0 14px; }
.hermes-reader .reader-map-reading-list ul { list-style: none; padding: 0; margin: 0; }
.hermes-reader .reader-map-reading-list ul ul { padding-inline-start: 12px; margin-inline-start: 3px; border-inline-start: 1px solid var(--b3-border-color); }
.hermes-reader .reader-map-reading-list li { padding-block: 5px; }
.hermes-reader .reader-map-reading-list summary { cursor: pointer; font-weight: 600; }
.hermes-reader .reader-map-reading-list small { display: block; color: var(--b3-theme-on-surface); font-size: 11px; }
.hermes-reader .reader-map-reading-evidence { display: block; margin-block: 3px 6px; padding: 0 4px; font-size: 12px; color: var(--b3-theme-primary); background: transparent; border-color: transparent; }
.hermes-reader .reader-map-reading [data-reader-work-map-tools][data-draft-state=preview] { display: flex; flex-wrap: wrap; align-items: center; max-height: 100px; }
.hermes-reader .reader-map-reading [data-draft-state=preview] [data-reader-work-map-draft-status] { flex: 1 1 100px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.hermes-reader .reader-map-reading [data-draft-state=preview] .reader-work-map-actions { flex: 0 0 auto; }
.hermes-reader .reader-map-reading [data-draft-state=preview] :is([data-reader-work-map-notice],[data-reader-work-map-list-status]) { flex-basis: 100%; }
.hermes-reader [data-reader-work-map-source] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hermes-reader [data-reader-map-status] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hermes-reader .reader-map-hint { flex: none; margin: 0; padding: 6px 12px; font-size: 11px; color: var(--b3-theme-on-surface); }

.hermes-reader .reader-map-panel:is(.reader-show-work-maps,.reader-show-saved-evidence) { overflow: hidden; min-height: 0; }
.hermes-reader :is(.reader-show-work-maps,.reader-show-saved-evidence) .reader-map-canvas { min-height: 0; }
.hermes-reader .reader-work-map-tools {
  display: grid; gap: 6px; flex: 0 1 auto; min-height: 0; overflow-y: auto; max-height: 40%; padding: 4px 12px 10px;
  border-bottom: 1px solid var(--b3-border-color);
}
.hermes-reader .reader-work-map-tools p, .hermes-reader .reader-work-map-details p {
  margin: 0; font-size: 12px; line-height: 1.55; color: var(--b3-theme-on-surface); overflow-wrap: anywhere;
}
.hermes-reader .reader-work-map-row { display: flex; align-items: end; flex-wrap: wrap; gap: 6px; }
.hermes-reader .reader-work-map-row label { flex: 1; min-width: 0; font-size: 12px; }
.hermes-reader .reader-work-map-focus { font-size: 12px; }
.hermes-reader [data-reader-work-map-scope] { max-height: 5em; overflow: auto; white-space: pre-wrap; }
.hermes-reader .reader-work-map-tools .reader-map-choice { margin-top: 3px; }
.hermes-reader .reader-work-map-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.hermes-reader .reader-work-map-actions:has(> [hidden]:first-child):not(:has(> :not([hidden]))) { display: none; }
.hermes-reader .reader-work-map-details summary { cursor: pointer; }
.hermes-reader .reader-work-map-details p { white-space: pre-wrap; margin-top: 4px; }
.hermes-reader [data-reader-work-map-quality] { margin-top: 3px; }
.hermes-reader [data-reader-work-map-quote] {
  margin-top: 5px; padding: 0 8px 3px; border-inline-start: 2px solid var(--b3-theme-primary);
}
.hermes-reader [data-reader-work-map-context] { color: var(--b3-theme-on-background); }
.hermes-reader [data-reader-work-map-context] mark {
  color: var(--b3-theme-on-primary); background: var(--b3-theme-primary); border-radius: 2px;
}
`;
