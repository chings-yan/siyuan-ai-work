export const READER_WORK_MAP_CSS = `
.hermes-reader .reader-map-panel:is(.reader-show-work-maps,.reader-show-saved-evidence) { overflow-y: auto; }
.hermes-reader :is(.reader-show-work-maps,.reader-show-saved-evidence) .reader-map-canvas { flex: 1 0 190px; }
.hermes-reader .reader-work-map-tools {
  display: grid; gap: 6px; flex: none; padding: 4px 12px 10px;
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
  max-height: min(25vh, 200px); overflow-y: auto;
}
.hermes-reader [data-reader-work-map-context] { color: var(--b3-theme-on-background); }
.hermes-reader [data-reader-work-map-context] mark {
  color: var(--b3-theme-on-primary); background: var(--b3-theme-primary); border-radius: 2px;
}
`;
