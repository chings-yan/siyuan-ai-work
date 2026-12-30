import {pageIcon} from './page-icons.ts';
import {dockDestinations} from './work-scenes.ts';

type Destination=typeof dockDestinations[number][0];

// SiYuan manages the children and drag order of .dock__items. Keep our
// shortcuts in a sibling group, outside the host's dock model and hit tests.
export function mountQuickRail(doc:Document,scope:string,open:(key:Destination)=>void,hint:(key:string)=>string){
  const anchor=doc.querySelector('#dockLeft .dock__items')??doc.querySelector('#dockRight .dock__items');
  if(!anchor)return;
  const nav=doc.createElement('nav');
  nav.dataset.workRail=scope;
  nav.setAttribute('aria-label','读行快捷入口');
  nav.innerHTML=`<style>
    [data-work-rail]{display:flex;flex-direction:column;align-items:center;gap:2px;margin:5px 0;flex:none}
    [data-work-rail]:before{content:"";height:1px;width:60%;margin:0 0 4px;background:var(--b3-border-color,currentColor);opacity:.58}
    [data-work-rail] button{display:grid;place-items:center;background:transparent;border:0;color:var(--b3-theme-on-surface);
      border-radius:var(--b3-border-radius,5px);padding:0;cursor:pointer;inline-size:min(30px,100%);height:30px;-webkit-app-region:no-drag}
    [data-work-rail] button:is(:hover,:focus-visible){color:var(--b3-theme-primary);background:var(--b3-list-hover)}
    [data-work-rail] svg{width:16px;height:16px;stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    @media(max-height:610px){[data-work-rail] button{height:24px}}
  </style>`;
  for(const [key,icon,label] of dockDestinations){
    if(key==='inbox'||key==='daily-note')continue;
    const button=doc.createElement('button');
    const shortcut=hint(key);
    button.type='button';button.dataset.railPage=key;button.innerHTML=pageIcon(icon);
    button.title=label+(shortcut?' · '+shortcut:'');
    button.setAttribute('aria-label',button.title);
    button.onclick=e=>{e.stopPropagation();open(key);};
    nav.append(button);
  }
  nav.onmousedown=e=>e.stopPropagation();
  anchor.after(nav);
  return ()=>nav.remove();
}
