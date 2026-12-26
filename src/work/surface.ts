// Shared by the native Work tab and the standalone dock. Inherit live theme
// values on the actual surface, not on the document or a Protyle ancestor.
export const surfaceTokens = `
  --hwb-ink:var(--b3-theme-on-background);
  --hwb-paper:var(--b3-theme-background);
  --hwb-accent:var(--b3-theme-primary);
  --hwb-label:color-mix(in srgb,var(--hwb-ink) 68%,var(--hwb-paper));
  --hwb-link:color-mix(in srgb,var(--hwb-accent) 76%,var(--hwb-ink));
  --hwb-line:color-mix(in srgb,var(--hwb-ink) 11%,transparent);
  --hwb-wash:color-mix(in srgb,var(--hwb-ink) 5%,var(--hwb-paper));
  --hwb-soft:color-mix(in srgb,var(--hwb-accent) 11%,var(--hwb-paper));
  --hwb-raised:0 1px 3px var(--hwb-line),0 0 0 .5px var(--hwb-line);
  --hwb-font:-apple-system,BlinkMacSystemFont,"Segoe UI Variable Text","PingFang SC","Microsoft YaHei UI",system-ui,sans-serif;
  accent-color:var(--hwb-accent);
  font:14px/1.55 var(--hwb-font);
  background:var(--hwb-paper);
  color:var(--hwb-ink);`;
