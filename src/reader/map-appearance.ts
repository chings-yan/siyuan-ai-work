export const readerMapRoleLabels={topic:'主题',claim:'原文主张',caveat:'条件与局限',inference:'AI 推论'} as const;
const colors={topic:'#425bb2',claim:'#23785b',caveat:'#905b12',inference:'#8a55ac',branch:'#397e8e',detail:'#6b778c'};

/** Display-only accents. Old nodes are colored by depth, never assigned an inferred argument role. */
export function mapNodeAppearance(element:HTMLElement,role:unknown,depth:number){
  const known=typeof role==='string'&&Object.hasOwn(readerMapRoleLabels,role)?role as keyof typeof readerMapRoleLabels:undefined;
  const level=Number.isSafeInteger(depth)&&depth>=0?depth:0,key=known??(level===0?'topic':level===1?'branch':'detail');
  element.dataset.readerMapDepth=String(level);
  if(known)element.dataset.readerMapNodeRole=known;
  element.style.setProperty('--reader-node-accent','var(--reader-map-'+key+', '+colors[key]+')');
  element.style.borderInlineStart='3px solid var(--reader-node-accent)';
  element.style.borderRadius='5px';
  element.style.backgroundColor='color-mix(in srgb, var(--reader-node-accent) '+(level===0?'14':'7')+'%, var(--b3-theme-background, #fff))';
  if(level<2)element.style.fontWeight='600';
  if(known){
    const badge=element.ownerDocument.createElement('small');badge.textContent=readerMapRoleLabels[known];
    // Inline styles also apply to SimpleMindMap's temporary measuring clone.
    badge.style.cssText='display:block;font-size:11px;font-weight:600;line-height:1.4;color:var(--reader-node-accent);margin-bottom:2px;';
    element.prepend(badge);
  }
}

export const READER_MAP_APPEARANCE_CSS=`
.hermes-reader { --reader-map-topic:#425bb2; --reader-map-claim:#23785b; --reader-map-caveat:#905b12; --reader-map-inference:#8a55ac; --reader-map-branch:#397e8e; --reader-map-detail:#6b778c; }
/* Keep the host-theme ancestor inside :is so plugin scoping still targets the Reader root. */
.hermes-reader:is([data-theme-mode="dark"] *,[data-theme-mode="1"] *) { --reader-map-topic:#9ab4ff; --reader-map-claim:#78c9a4; --reader-map-caveat:#e8bb73; --reader-map-inference:#cdabed; --reader-map-branch:#82c4d4; --reader-map-detail:#adbacd; }
.hermes-reader .reader-map-reading-list [data-reader-map-depth] { display:block; padding:7px 10px; color:var(--b3-theme-on-background); }
.hermes-reader .reader-map-legend { display:flex; flex-wrap:wrap; gap:4px 12px; padding:4px 12px; font-size:11px; color:var(--b3-theme-on-surface); }
.hermes-reader .reader-map-legend span::before { content:''; display:inline-block; width:7px; height:7px; border-radius:50%; margin-inline-end:4px; background:var(--reader-node-accent); }
.hermes-reader .reader-map-legend[hidden] { display:none; }
`;
