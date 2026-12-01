export const READER_NOTE_PICKER_CSS = String.raw`
.hermes-reader .reader-note-dialog {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 14px;
  width: 520px;
  max-width: 100%;
  min-width: 0;
  padding: 20px;
}
.hermes-reader .reader-note-dialog h2 {
  margin: 0 0 4px;
  font-size: 18px;
  line-height: 1.4;
}
.hermes-reader .reader-note-dialog p { margin: 0; }
.hermes-reader .reader-note-dialog p:empty,
.hermes-reader .reader-note-dialog small:empty { display: none; }
.hermes-reader .reader-note-label,
.hermes-reader .reader-note-dialog small,
.hermes-reader .reader-note-dialog [data-reader-note-scope],
.hermes-reader .reader-note-dialog [data-reader-note-search-status] {
  color: var(--b3-theme-on-surface);
  font-size: 12px;
}
.hermes-reader .reader-note-dialog strong,
.hermes-reader .reader-note-dialog small,
.hermes-reader .reader-note-label {
  display: block;
  overflow-wrap: anywhere;
}
.hermes-reader .reader-note-current {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 12px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--b3-theme-surface);
}
.hermes-reader .reader-note-current > div { flex: 1 1 160px; min-width: 0; }
.hermes-reader .reader-note-current > p { flex-basis: 100%; }
.hermes-reader .reader-note-search { display: flex; align-items: flex-end; gap: 8px; }
.hermes-reader .reader-note-search label { flex: 1; }
.hermes-reader .reader-note-search input { display: block; margin-top: 4px; }
.hermes-reader .reader-note-search button { min-height: 34px; flex: 0 0 auto; }
.hermes-reader .reader-note-results {
  display: grid;
  gap: 5px;
  max-height: min(30vh, 260px);
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 3px;
  margin: -3px;
}
.hermes-reader .reader-note-result {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 8px 10px;
  text-align: start;
}
.hermes-reader .reader-note-result > span:first-child { min-width: 0; }
.hermes-reader .reader-note-result .reader-note-label { flex-shrink: 0; }
.hermes-reader .reader-note-dialog [aria-pressed=true] {
  border-color: var(--b3-theme-primary);
  background: var(--b3-theme-primary-lightest);
}
.hermes-reader .reader-note-result[aria-pressed=true]::after {
  content: '✓';
  color: var(--b3-theme-primary);
  font-weight: 700;
}
.hermes-reader .reader-note-results:not(:empty) + p:not(:empty) { margin-top: 6px; }
.hermes-reader .reader-note-target {
  padding-inline-start: 10px;
  border-inline-start: 3px solid var(--b3-theme-primary);
}
.hermes-reader .reader-note-dialog [role=alert],
.hermes-reader .reader-note-dialog [data-reader-note-unavailable] { color: var(--b3-card-error-color); }
`;
