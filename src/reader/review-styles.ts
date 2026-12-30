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
.hermes-reader .reader-review-dialog [data-reader-review-destination] {
  margin: 3px 0 0; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere;
}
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
.hermes-reader [data-reader-review-generation] { flex: none; padding: 14px 20px; border-bottom: 1px solid var(--b3-border-color); background: var(--b3-theme-background); }
.hermes-reader [data-reader-review-generation][hidden] { display: none; }
.hermes-reader [data-reader-review-generation-header] { display: flex; justify-content: space-between; align-items: baseline; flex-wrap: wrap; gap: 6px; }
.hermes-reader [data-reader-review-generation-elapsed] { font-size: 12px; font-variant-numeric: tabular-nums; color: var(--b3-theme-on-surface); }
.hermes-reader [data-reader-review-generation-steps] { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); list-style: none; padding: 0; margin: 12px 0 8px; gap: 6px; font-size: 12px; }
.hermes-reader [data-reader-review-generation-step] { padding-top: 6px; border-top: 3px solid var(--b3-border-color); color: var(--b3-theme-on-surface); }
.hermes-reader [data-reader-review-generation-step][data-state=done] { border-color: var(--b3-theme-primary); }
.hermes-reader [data-reader-review-generation-step][data-state=current] { border-color: var(--b3-theme-primary); color: var(--b3-theme-primary); font-weight: 600; }
.hermes-reader [data-reader-review-generation] p { margin: 5px 0 0; font-size: 12px; color: var(--b3-theme-on-surface); line-height: 1.5; }
.hermes-reader [data-reader-review-progress] {
  display: flex; align-items: baseline; flex-wrap: wrap; gap: 3px 8px;
  color: var(--b3-theme-on-surface); font-size: 12px;
}
.hermes-reader [data-reader-review-position] { font-weight: 600; color: var(--b3-theme-primary); }
.hermes-reader [data-reader-review-estimate] { margin-inline-start: auto; white-space: nowrap; }
.hermes-reader [data-reader-review-meter] {
  display: block; appearance: none; width: 100%; height: 4px; margin-top: 6px; border: 0;
  border-radius: 4px; overflow: hidden; background: var(--b3-theme-surface);
  accent-color: var(--b3-theme-primary); color: var(--b3-theme-primary);
}
.hermes-reader [data-reader-review-meter]::-webkit-progress-bar { background: var(--b3-theme-surface); }
.hermes-reader [data-reader-review-meter]::-webkit-progress-value { background: var(--b3-theme-primary); }
.hermes-reader .reader-review-dialog h3 { margin: 0; font-size: clamp(18px, 2.5vw, 22px); line-height: 1.5; }
.hermes-reader [data-reader-review-choices] { display: grid; grid-template-columns: minmax(0,1fr); gap: 8px; }
.hermes-reader .reader-review-dialog [data-reader-review-choice] {
  width: 100%; min-height: 44px; padding: 10px 14px; text-align: start; white-space: normal;
  overflow-wrap: anywhere; font-size: 15px; line-height: 1.5;
}
.hermes-reader [data-reader-review-choice-feedback] {
  padding: 10px 13px; border-inline-start: 3px solid var(--b3-theme-primary);
  background: var(--b3-theme-surface); border-radius: 0 6px 6px 0;
}
.hermes-reader .reader-review-dialog [data-reader-review-choice-feedback] p { margin: 3px 0 0; }
.hermes-reader [data-reader-review-judgement], .hermes-reader [data-reader-review-correct] { color: var(--b3-theme-on-background); }
.hermes-reader .reader-review-dialog summary {
  width: fit-content; max-width: 100%; padding-block: 7px; color: var(--b3-theme-on-surface); cursor: pointer;
}
.hermes-reader .reader-review-dialog summary:focus-visible { outline: 2px solid var(--b3-theme-primary); outline-offset: 1px; }
.hermes-reader .reader-review-dialog textarea {
  display: block; box-sizing: border-box; width: 100%; margin-top: 5px; padding: 8px 10px;
  min-height: 3.6em; max-height: 28vh; resize: vertical; font: inherit; font-size: 14px; line-height: 1.5;
  color: var(--b3-theme-on-background); background: var(--b3-theme-background);
  border: 1px solid var(--b3-border-color); border-radius: 6px;
}
.hermes-reader .reader-review-dialog textarea:focus-visible { outline: 2px solid var(--b3-theme-primary); outline-offset: 2px; }
.hermes-reader .reader-review-dialog [data-reader-review-details] { display: grid; gap: 4px; }
.hermes-reader [data-reader-review-evidence][open] {
  padding: 0 11px 9px; border: 1px solid var(--b3-border-color); border-radius: 8px;
}
.hermes-reader [data-reader-review-evidence] h4 { margin-block: 8px 3px; }
.hermes-reader [data-reader-review-evidence] [data-reader-review-locate] {
  margin-top: 4px; border-color: transparent; color: var(--b3-theme-primary);
}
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
.hermes-reader .reader-review-dialog [data-reader-review-choices] button,
.hermes-reader .reader-review-dialog [data-reader-review-actions] button { min-height: 44px; }
.hermes-reader [data-reader-review-footer] {
  display: flex; align-items: flex-start; flex-wrap: wrap; gap: 4px 12px;
  border-top: 1px solid var(--b3-border-color); padding-top: 6px;
}
.hermes-reader [data-reader-review-footer] [data-reader-review-regenerate] { margin-inline-start: auto; }
.hermes-reader [data-reader-review-footer] .reader-button { border-color: transparent; color: var(--b3-theme-on-surface); }
.hermes-reader .reader-review-dialog [data-reader-review-note-content] {
  margin: 0; padding: 10px 12px; color: var(--b3-theme-on-background); white-space: pre-wrap;
  border-inline-start: 2px solid var(--b3-theme-primary); background: var(--b3-theme-surface);
}
.hermes-reader .reader-review-dialog [data-reader-review-note-heading] { margin-block: 4px 0; }
.hermes-reader [data-reader-review-result] p { margin-bottom: 0; }
@media (max-width: 540px), (max-height: 560px) {
  .hermes-reader .reader-review-dialog > header { padding: 10px 12px; }
  .hermes-reader [data-reader-review-body] { padding: 12px; gap: 10px; }
  .hermes-reader .reader-review-dialog [data-reader-review-status] { padding: 8px 12px; }
}
@media (max-width: 410px) {
  .hermes-reader .reader-review-dialog > header { flex-wrap: wrap; gap: 6px; }
  .hermes-reader [data-reader-review-header-actions] { margin-inline-start: auto; }
  .hermes-reader [data-reader-review-actions] .reader-button { flex: 1 1 auto; }
  .hermes-reader .reader-review-dialog textarea, .hermes-reader .reader-review-dialog select { font-size: 16px; }
}
`;
