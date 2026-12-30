import {dropdown} from './surface.ts';
import {toolbarBottom} from './viewport.ts';

// Chromium can flip a base-select picker upwards under the native caption.
// It focuses an option on open, including when opened via showPicker().
// Measure just that control, leaving the host's own selects and editors alone.
export function bindPickerBounds(doc:Document,pluginKey:string){
  const win=doc.defaultView;
  if(!win)return ()=>{};
  const measure=(el:Element|null)=>{
    if(el?.tagName!=='SELECT'&&el?.tagName!=='OPTION')return;
    const field=el.closest<HTMLSelectElement>('select');
    if(!field||field.closest<HTMLElement>('[data-hermes-plugin]')?.dataset.hermesPlugin!==pluginKey||!field.matches(dropdown))return;
    const box=field.getBoundingClientRect();
    const room=Math.max(box.top-toolbarBottom(doc),win.innerHeight-box.bottom);
    const height=Math.max(32,Math.min(360,Math.floor(room)-12))+'px';
    if(field.style.getPropertyValue('--sac-picker-space')!==height)field.style.setProperty('--sac-picker-space',height);
  };
  const focus=(event:FocusEvent)=>measure(event.target as Element|null);
  const resize=()=>measure(doc.activeElement);
  doc.addEventListener('focusin',focus,true);
  win.addEventListener('resize',resize);
  return ()=>{
    doc.removeEventListener('focusin',focus,true);
    win.removeEventListener('resize',resize);
  };
}
