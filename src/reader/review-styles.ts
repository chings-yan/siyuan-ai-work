export const REVIEW_CSS = `
.hermes-reader .reader-review-dialog {
  display: flex; flex-direction: column; width: min(100%, 36rem); min-height: 0;
  padding: 0; overflow: hidden; line-height: 1.55;
}
.hermes-reader .reader-review-dialog > header {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 16px;
  padding: 16px 20px; border-bottom: 1px solid var(--b3-border-color);
}
.hermes-reader .reader-review-dialog > header > div { min-width: 0; }
.hermes-reader [data-reader-review-header-actions] {
  display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 5px; flex: 0 1 auto;
}
.hermes-reader [data-reader-review-header-actions] button { white-space: nowrap; }
.hermes-reader [data-reader-review-close] { flex-shrink: 0; }
.hermes-reader [data-reader-review-title] {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden;
  margin: 2px 0 0; font-size: 18px; line-height: 1.4; overflow-wrap: anywhere;
}
.hermes-reader .reader-review-dialog [data-reader-review-status] {
  flex: none; margin: 0; padding: 12px 20px; max-height: 28%; overflow-y: auto;
  background: var(--b3-theme-surface); color: var(--b3-theme-on-surface);
}
.hermes-reader [data-reader-review-body] {
  display: grid; gap: 14px; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  padding: 18px 20px; overflow-wrap: anywhere;
}
.hermes-reader [data-reader-review-status]:empty, .hermes-reader [data-reader-review-body]:empty { display: none; }
.hermes-reader [data-reader-review-progress] { color: var(--b3-theme-on-surface); font-size: 12px; }
.hermes-reader [data-reader-review-meter] {
  display: block; appearance: none; width: 100%; height: 4px; margin-top: 6px; border: 0;
  border-radius: 4px; overflow: hidden; background: var(--b3-theme-surface);
  accent-color: var(--b3-theme-primary); color: var(--b3-theme-primary);
}
.hermes-reader [data-reader-review-meter]::-webkit-progress-bar { background: var(--b3-theme-surface); }
.hermes-reader [data-reader-review-meter]::-webkit-progress-value { background: var(--b3-theme-primary); }
.hermes-reader .reader-review-dialog h3 { margin: 0; font-size: 19px; line-height: 1.55; }
.hermes-reader .reader-review-dialog textarea {
  display: block; box-sizing: border-box; width: 100%; margin-top: 5px; padding: 8px 10px;
  min-height: 3.6em; max-height: 28vh; resize: vertical; font: inherit; font-size: 14px; line-height: 1.5;
  color: var(--b3-theme-on-background); background: var(--b3-theme-background);
  border: 1px solid var(--b3-border-color); border-radius: 6px;
}
.hermes-reader .reader-review-dialog textarea:focus-visible { outline: 2px solid var(--b3-theme-primary); outline-offset: 2px; }
.hermes-reader .reader-review-dialog [data-reader-review-details] { display: grid; gap: 5px; }
.hermes-reader .reader-review-dialog h4 { margin: 0; font-size: 12px; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-review-dialog [data-reader-review-answer],
.hermes-reader .reader-review-dialog [data-reader-review-takeaway] {
  margin: 0 0 6px; color: var(--b3-theme-on-background); font-size: 14px; white-space: pre-wrap;
}
.hermes-reader .reader-review-dialog blockquote {
  margin: 0; padding: 6px 10px; white-space: pre-wrap; overflow-wrap: anywhere;
  border-inline-start: 2px solid var(--b3-theme-primary); background: var(--b3-theme-surface);
}
.hermes-reader [data-reader-review-actions] { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.hermes-reader .reader-review-dialog .reader-button { min-height: 32px; }
.hermes-reader [data-reader-review-footer] { border-top: 1px solid var(--b3-border-color); padding-top: 8px; }
.hermes-reader [data-reader-review-footer] .reader-button { border-color: transparent; color: var(--b3-theme-on-surface); }
.hermes-reader [data-reader-review-result] p { margin-bottom: 0; }
@media (max-width: 540px), (max-height: 560px) {
  .hermes-reader .reader-review-dialog > header { padding: 10px 12px; }
  .hermes-reader [data-reader-review-body] { padding: 12px; gap: 10px; }
  .hermes-reader .reader-review-dialog [data-reader-review-status] { padding: 8px 12px; }
}
`;
