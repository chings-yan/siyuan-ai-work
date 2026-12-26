export const readerMapRoleLabels={topic:'主题',claim:'原文主张',caveat:'条件与局限',inference:'AI 推论'} as const;

/** Display-only accents. Old nodes are colored by depth, never assigned an inferred argument role. */
export function mapNodeAppearance(element:HTMLElement,role:unknown,depth:number){
  const known=typeof role==='string'&&Object.hasOwn(readerMapRoleLabels,role)?role as keyof typeof readerMapRoleLabels:undefined;
  const level=Number.isSafeInteger(depth)&&depth>=0?depth:0,key=known??(level===0?'topic':level===1?'branch':'detail');
  element.dataset.readerMapDepth=String(level);
  if(known)element.dataset.readerMapNodeRole=known;
  element.style.setProperty('--reader-node-accent','var(--reader-map-'+key+', var(--b3-theme-primary))');
  element.style.borderInlineStart='3px solid var(--reader-node-accent)';
  element.style.borderRadius='5px';
  element.style.backgroundColor='color-mix(in srgb, var(--reader-node-accent) '+(level===0?'14':'7')+'%, var(--b3-theme-background))';
  if(level<2)element.style.fontWeight='600';
  if(known){
    const badge=element.ownerDocument.createElement('small');badge.textContent=readerMapRoleLabels[known];
    // Inline styles also apply to SimpleMindMap's temporary measuring clone.
    badge.style.cssText='display:block;font-size:11px;font-weight:600;line-height:1.4;color:var(--reader-node-accent);margin-bottom:2px;';
    element.prepend(badge);
  }
}

export const READER_MAP_APPEARANCE_CSS=`
/* Resolve against the installed theme. Role labels still distinguish equal accents. */
.hermes-reader {
  --reader-map-topic:var(--b3-theme-primary);
  --reader-map-claim:color-mix(in srgb,var(--b3-card-success-color,var(--b3-theme-primary)) 82%,var(--b3-theme-on-background));
  --reader-map-caveat:color-mix(in srgb,var(--b3-card-warning-color,var(--b3-theme-error)) 82%,var(--b3-theme-on-background));
  --reader-map-inference:color-mix(in srgb,var(--b3-theme-secondary,var(--b3-theme-primary)) 76%,var(--b3-theme-on-background));
  --reader-map-branch:color-mix(in srgb,var(--b3-card-info-color,var(--b3-theme-primary)) 68%,var(--b3-theme-on-background));
  --reader-map-detail:var(--b3-theme-on-surface);
  --reader-map-note:color-mix(in srgb,var(--b3-theme-error) 52%,var(--reader-map-caveat));
}
.hermes-reader .reader-map-reading-list [data-reader-map-depth] { display:block; padding:7px 10px; color:var(--b3-theme-on-background); }
.hermes-reader .reader-map-legend { display:flex; flex-wrap:wrap; gap:4px 12px; padding:4px 12px; font-size:11px; color:var(--b3-theme-on-surface); }
.hermes-reader .reader-map-legend span::before { content:''; display:inline-block; width:7px; height:7px; border-radius:50%; margin-inline-end:4px; background:var(--reader-node-accent); }
.hermes-reader .reader-map-legend[hidden] { display:none; }
`;
