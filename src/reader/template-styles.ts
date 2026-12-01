export const READER_TEMPLATE_CSS = String.raw`
.hermes-reader .reader-template-dialog {
  width: 470px;
  padding: clamp(14px, 3vw, 24px);
}
.hermes-reader .reader-template-target {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 170px), 1fr));
  gap: 12px;
  align-items: start;
}
.hermes-reader .reader-template-target > div { min-width: 0; }
.hermes-reader .reader-template-target span {
  display: block;
  font-size: 12px;
  color: var(--b3-theme-on-surface);
}
.hermes-reader .reader-template-target strong {
  display: block;
  margin-top: 5px;
  overflow-wrap: anywhere;
  font-size: 14px;
}
.hermes-reader .reader-template-target select { margin: 4px 0 0; }
.hermes-reader .reader-template-preview {
  margin-top: 16px;
  padding: 12px 14px;
  border: 1px solid var(--b3-border-color);
  border-radius: 8px;
  background: var(--b3-theme-surface);
}
.hermes-reader .reader-template-preview h4 {
  margin: 0 0 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--b3-theme-on-surface);
}
.hermes-reader .reader-template-preview p {
  margin: 0;
  line-height: 1.6;
  color: var(--b3-theme-on-background);
}
.hermes-reader .reader-template-preview p + p {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--b3-border-color);
}
.hermes-reader .reader-template-dialog .reader-template-help { margin: 10px 0 16px; font-size: 12px; }
.hermes-reader .reader-template-dialog [data-reader-template-status]:empty { margin: 0; }
`;
