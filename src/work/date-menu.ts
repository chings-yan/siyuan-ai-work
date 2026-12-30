import {canDismiss} from './dismissible-menu.ts';
import {todayKey,dayOffset} from '../todos/date.ts';
import {checkDay} from './calendar-schedule.ts';
import {positionMenu} from './choice-input.ts';

let sequence=0;
// Keep native date editing, validation, and form submission. The calendar
// button opens a small month only while it is in use. Older hosts retain
// their native picker if the top layer isn't available.
export function bindDates(root:HTMLElement){
  for(const field of root.querySelectorAll<HTMLInputElement>('input[type=date]:not([data-date-picker])')){
    if(typeof field.showPopover!=='function')continue;
    field.dataset.datePicker='';
    field.setAttribute('aria-haspopup','dialog');
    field.setAttribute('aria-expanded','false');
    field.setAttribute('aria-keyshortcuts','Alt+ArrowDown');
    field.onkeydown=e=>{
      if(e.isComposing||!(e.key==='ArrowDown'&&e.altKey||e.key==='F4'))return;
      e.preventDefault();e.stopPropagation();open(field);
    };
    field.onclick=e=>{
      const box=field.getBoundingClientRect();
      if(!field.hasAttribute('data-time-date')&&e.clientX<box.right-28)return;
      e.preventDefault();e.stopPropagation();open(field);
    };
  }
}

function open(field:HTMLInputElement){
  if(field.readOnly||field.matches(':disabled')||field.closest('[inert]')||field.getAttribute('aria-expanded')==='true')return;
  const doc=field.ownerDocument,popup=doc.createElement('span');
  const today=todayKey(),lowest=checkDay(field.min)?field.min:'1000-01-01',highest=checkDay(field.max)?field.max:'9999-12-31';
  if(highest<lowest)return;
  const clamp=(d:string)=>d<lowest?lowest:d>highest?highest:d;
  let cursor=clamp(checkDay(field.value)?field.value:today),painting=false;
  popup.className='sac-choice-list sac-date-menu';
  popup.id='sac-date-'+(++sequence);
  popup.setAttribute('role','dialog');
  popup.setAttribute('aria-label','选择日期');
  popup.setAttribute('popover','manual');
  field.after(popup);
  try{popup.showPopover();}catch{popup.remove();return;}
  field.setAttribute('aria-controls',popup.id);
  field.setAttribute('aria-expanded','true');
  const close=(back=false)=>{
    release();
    popup.removeEventListener('focusout',blur);
    popup.remove();
    field.setAttribute('aria-expanded','false');
    field.removeAttribute('aria-controls');
    if(back)field.focus({preventScroll:true});
  };
  const release=positionMenu(field,popup,close,266,320);
  const choose=(value:string)=>{
    close(true);
    if(field.value===value||field.readOnly||field.matches(':disabled')||field.closest('[inert]'))return;
    field.value=value;
    const E=doc.defaultView!.Event;
    field.dispatchEvent(new E('input',{bubbles:true}));
    field.dispatchEvent(new E('change',{bubbles:true}));
  };
  const calendar=(d:string)=>new Date(d+'T12:00');
  const moveMonth=(direction:number)=>{
    const d=calendar(cursor),day=d.getDate();
    d.setMonth(d.getMonth()+direction,1);
    if(d.getFullYear()<1000||d.getFullYear()>9999)return cursor;
    const last=new Date(d);last.setMonth(last.getMonth()+1,0);
    d.setDate(Math.min(day,last.getDate()));
    return clamp(todayKey(d));
  };
  const paint=()=>{
    painting=true;
    const month=cursor.slice(0,7),first=month+'-01',end=calendar(first);
    end.setMonth(end.getMonth()+1,0);
    let rows='';
    for(let n=1;n<=end.getDate();n++){
      const day=month+'-'+String(n).padStart(2,'0');
      rows+='<button type="button" data-day-key="'+day+'" aria-label="'+day+'" aria-pressed="'+(day===field.value)+'"'+
        (day===today?' aria-current="date"':'')+(day!==cursor?' tabindex="-1"':'')+
        (n===1?' style="grid-column:'+((calendar(first).getDay()+6)%7+1)+'"':'')+
        (day!==clamp(day)?' disabled':'')+'>'+n+'</button>';
    }
    popup.innerHTML='<span><button type="button" data-month="-1" aria-label="上个月"'+(month===lowest.slice(0,7)?' disabled':'')+'>‹</button>'+
      '<strong aria-live="polite">'+Number(month.slice(0,4))+'年'+Number(month.slice(5))+'月</strong>'+
      '<button type="button" data-month="1" aria-label="下个月"'+(month===highest.slice(0,7)?' disabled':'')+'>›</button></span>'+
      '<span class="sac-date-grid">'+[...'一二三四五六日'].map(d=>'<span>'+d+'</span>').join('')+rows+'</span>'+
      '<span><button type="button" data-day-key="'+today+'"'+(clamp(today)!==today?' disabled':'')+'>今天</button>'+
      (!field.required&&!field.hasAttribute('data-time-date')?'<button type="button" data-day-key="">清空</button>':'')+'</span>';
    const current=popup.querySelector<HTMLButtonElement>('.sac-date-grid [data-day-key="'+cursor+'"]')!;
    current.focus({preventScroll:true});
    current.scrollIntoView?.({block:'nearest'});
    painting=false;
  };
  function blur(e:FocusEvent){if(!painting&&!popup.contains(e.relatedTarget as Node|null))close();}
  popup.addEventListener('focusout',blur);
  popup.onmousedown=e=>e.preventDefault();
  popup.onclick=e=>{
    e.preventDefault();e.stopPropagation();
    const action=(e.target as HTMLElement).closest('button');
    if(!action||action.disabled)return;
    if(action.dataset.month){cursor=moveMonth(Number(action.dataset.month));paint();}
    else if(action.dataset.dayKey!==undefined)choose(action.dataset.dayKey);
  };
  popup.onkeydown=e=>{
    if(e.key==='Escape'){if(!canDismiss(e))return;e.preventDefault();e.stopPropagation();close(true);return;}
    const steps:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(!Object.hasOwn(steps,e.key)&&e.key!=='PageUp'&&e.key!=='PageDown')return;
    e.preventDefault();e.stopPropagation();
    const next=steps[e.key]?dayOffset(steps[e.key],cursor):moveMonth(e.key==='PageDown'?1:-1);
    if(next.length===10){cursor=clamp(next);paint();}
  };
  paint();
}
