import type {ModelBilling,ModelChatCatalog,ModelChatTarget} from './contracts.ts';

export interface ModelDisplay {
  name:string;
  origin:string;
  group?:string;
  warning?:string;
  unavailable?:boolean;
  key:string;
}
export interface ModelRow extends ModelDisplay {choose():void}
export type ShowModels=(rows:ModelRow[],message?:string,pending?:boolean)=>void;
type Load=(signal:AbortSignal,show:ShowModels)=>void|Promise<void>;

export function modelDisplay(kind:ModelChatTarget['kind']|'hermes',name:string,label:string,billing?:ModelBilling){
  if(kind==='codex')return {name,origin:'ChatGPT 订阅',group:'订阅计划'};
  if(kind==='hermes'||kind==='openclaw'&&!billing)return {name,origin:label,group:'由助手管理'};
  if(billing==='plan')return {name,origin:label+' · 套餐',group:'订阅计划'};
  if(billing==='local')return {name,origin:label+' · 本机',group:'本地运行'};
  if(billing==='metered')return {name,origin:label+' · 按量',group:'按量计费',warning:'按 API 用量单独计费，不消耗订阅额度。'};
  return {name,origin:label+' · API',group:'API 连接',warning:'此 API 可能单独计费，请核对服务商的额度。'};
}
export function chatDisplay(t:ModelChatTarget,billing?:ModelBilling):ModelDisplay{
  return {key:t.identity,...modelDisplay(t.kind,t.model,t.label,billing)};
}

// Read both catalogs only on demand. A slow or unpaired subscription never
// prevents selecting a ready API. Keep full targets out of the DOM.
export async function chatMenu(signal:AbortSignal,show:ShowModels,
  read:(kind:'api'|'codex',signal:AbortSignal)=>Promise<ModelChatCatalog>,
  select:(choice:ModelChatTarget,catalog:ModelChatCatalog)=>void,extra:ModelRow[]=[]){
  const rows=[...extra];
  let pending=2,failed=false;
  if(rows.length)show(rows,'',true);
  await Promise.all((['api','codex'] as const).map(async kind=>{
    try{
      const catalog=await read(kind,signal);
      if(signal.aborted)return;
      for(const t of catalog.choices)rows.push({...chatDisplay(t,catalog.billing?.[t.identity]),choose:()=>select(t,catalog)});
    }catch{failed=true;}
    if(!signal.aborted)show(rows,failed?'部分连接未能读取，请检查连接。':'',--pending>0);
  }));
}

const groups=['订阅计划','按量计费','本地运行','API 连接','由助手管理','其他'];
const css=`
.dx-model{display:block;min-width:0;font-size:13px;flex:1}
.dx-model button.dx-pair,.dx-model button.dx-manage{box-sizing:border-box;width:100%;display:flex;justify-content:flex-start;align-items:center;gap:8px;color:inherit;text-align:left;padding:6px 10px;height:auto;min-height:32px;border:none;border-radius:7px;background:transparent;font:inherit;cursor:pointer}
.dx-model button.dx-trigger{background:var(--b3-theme-surface,#f6f6f8);border:1px solid var(--b3-border-color,#ddd)}
.dx-model .dx-pair>span{flex:1;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.dx-model .dx-pair>small{max-width:58%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--b3-theme-on-surface,#777);font-size:12px}
.dx-model button.dx-trigger::after{content:'⌄';line-height:1}
.dx-model .dx-warning{color:var(--b3-theme-error,#bd5914);font-size:12px;margin:4px 0;white-space:normal}
.dx-model .dx-menu{box-sizing:border-box;position:fixed;inset:auto;margin:0;padding:5px;overflow:auto;overscroll-behavior:contain;background:var(--b3-theme-background,#fff);color:var(--b3-theme-on-background,#333);border:1px solid var(--b3-border-color,#ddd);box-shadow:0 6px 24px #0002;border-radius:10px;z-index:2147483646}
.dx-model .dx-menu button:hover,.dx-model .dx-menu button:focus-visible,.dx-model .dx-menu button[aria-selected=true]{background:var(--b3-list-hover,#8882);color:var(--b3-theme-primary,#d65f49)}
.dx-model .dx-menu .dx-hint{padding:6px 10px;font-size:12px;color:var(--b3-theme-on-surface,#777)}
.dx-model button.dx-manage{position:sticky;bottom:-5px;background:var(--b3-theme-background,#fff);border-top:1px solid var(--b3-border-color,#ddd);border-radius:0;color:var(--b3-theme-primary,#d65f49)}
.dx-model [hidden]{display:none!important}`;

export class ModelPicker {
  readonly trigger:HTMLButtonElement;
  private readonly warning:HTMLElement;
  private current?:ModelDisplay;
  private menu?:HTMLElement;
  private owner?:AbortController;
  private readonly doc:Document;
  constructor(private host:HTMLElement,private label:string,private load:Load,private manage?:()=>void){
    this.doc=host.ownerDocument;
    host.classList.add('dx-model');
    host.innerHTML='<style>'+css+'</style><button type="button" class="dx-pair dx-trigger" aria-haspopup="listbox" aria-expanded="false"></button><div class="dx-warning" role="status" hidden></div>';
    this.trigger=host.querySelector('button')!;
    this.warning=host.querySelector('.dx-warning')!;
    this.trigger.onclick=()=>this.menu?this.close():this.open();
    this.trigger.onkeydown=e=>{if(e.key==='ArrowDown'&&!this.menu){e.preventDefault();this.open();}};
    this.set();
  }
  private pair(b:HTMLButtonElement,row?:ModelDisplay){
    const name=this.doc.createElement('span'),origin=this.doc.createElement('small');
    name.textContent=row?.name||'选择模型';origin.textContent=row?.origin||'';
    b.replaceChildren(name,origin);
    b.title=[name.textContent,origin.textContent].filter(Boolean).join(' · ');
  }
  set(row?:ModelDisplay,disabled=false){
    this.current=row;
    if(disabled)this.close(false);
    this.pair(this.trigger,row);
    this.trigger.setAttribute('aria-label',this.label+'，'+this.trigger.title);
    this.trigger.disabled=disabled;
    this.warning.textContent=row?.unavailable?'原连接不可用，请重新选择模型。':row?.warning||'';
    this.warning.hidden=!this.warning.textContent;
  }
  private place=()=>{
    if(!this.menu)return;
    if(!this.host.isConnected){this.close(false);return;}
    const v=this.doc.defaultView!,r=this.trigger.getBoundingClientRect(),width=Math.min(Math.max(326,r.width),v.innerWidth-16);
    const below=v.innerHeight-r.bottom-10,up=below<370&&r.top>below;
    Object.assign(this.menu.style,{width:width+'px',left:Math.max(8,Math.min(v.innerWidth-width-8,r.left))+'px',
      top:up?'auto':(r.bottom+4)+'px',bottom:up?(v.innerHeight-r.top+4)+'px':'auto',maxHeight:Math.min(370,up?r.top-10:below)+'px'});
  };
  private outside=(e:Event)=>{if(!this.host.contains(e.target as Node))this.close(false);};
  private key=(e:KeyboardEvent)=>{
    if(e.isComposing||!this.menu)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();return;}
    if(e.key==='Tab'){this.close(false);return;}
    if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
    const choices=Array.from(this.menu.querySelectorAll('button'));
    if(!choices.length)return;
    e.preventDefault();e.stopPropagation();
    const i=choices.indexOf(this.doc.activeElement as HTMLButtonElement);
    choices[(i+(e.key==='ArrowDown'?1:i<0?0:-1)+choices.length)%choices.length].focus();
  };
  open(){
    if(this.menu||this.trigger.disabled||!this.host.isConnected)return;
    const request=this.owner=new AbortController(),menu=this.menu=this.doc.createElement('div');
    menu.className='dx-menu';
    if(typeof menu.showPopover==='function')menu.setAttribute('popover','manual');
    this.host.append(menu);this.place();menu.showPopover?.();
    this.trigger.setAttribute('aria-expanded','true');
    this.doc.addEventListener('pointerdown',this.outside,true);
    this.doc.addEventListener('focusin',this.outside,true);
    this.doc.addEventListener('keydown',this.key,true);
    this.doc.defaultView?.addEventListener('resize',this.place);
    this.doc.addEventListener('scroll',this.place,true);
    const show:ShowModels=(rows,message='',pending=false)=>{
      if(request.signal.aborted)return;
      const focus=menu.contains(this.doc.activeElement)?this.doc.activeElement?.getAttribute('data-dx-key'):null;
      const list=this.doc.createElement('div');
      list.setAttribute('role','listbox');list.setAttribute('aria-label',this.label);
      const hint=(text:string)=>{
        const h=this.doc.createElement('div');h.className='dx-hint';h.textContent=text;list.append(h);
      };
      let refocus:HTMLButtonElement|undefined;
      for(const group of groups){
        const matches=rows.filter(row=>(row.group||'其他')===group);
        if(!matches.length)continue;
        hint(group);
        for(const row of matches){
          const b=this.doc.createElement('button');b.type='button';b.className='dx-pair';b.setAttribute('role','option');
          b.setAttribute('aria-selected',String(row.key===this.current?.key));this.pair(b,row);
          b.dataset.dxKey=row.key;
          if(focus===row.key)refocus=b;
          b.onclick=()=>{if(!request.signal.aborted){this.close();row.choose();}};list.append(b);
        }
      }
      if(pending)hint('正在读取模型…');
      else if(!rows.length)hint('暂无可用模型');
      if(message)hint(message);
      menu.replaceChildren(list);
      if(this.manage){
        const b=this.doc.createElement('button');b.type='button';b.className='dx-manage';b.dataset.modelManage='';
        b.textContent=rows.length||pending?'订阅与连接':'添加连接';
        b.onclick=()=>{this.close();this.manage?.();};menu.append(b);
        if(focus==='')refocus=b;b.dataset.dxKey='';
      }
      refocus?.focus({preventScroll:true});
    };
    show([],'',true);
    try{void Promise.resolve(this.load(request.signal,show)).catch(()=>show([],'读取失败，请检查连接。'));}
    catch{show([],'读取失败，请检查连接。');}
  }
  close(focus=true){
    if(!this.menu)return;
    this.doc.removeEventListener('pointerdown',this.outside,true);
    this.doc.removeEventListener('focusin',this.outside,true);
    this.doc.removeEventListener('keydown',this.key,true);
    this.doc.defaultView?.removeEventListener('resize',this.place);
    this.doc.removeEventListener('scroll',this.place,true);
    this.owner?.abort();this.owner=undefined;this.menu.remove();this.menu=undefined;
    this.trigger.setAttribute('aria-expanded','false');
    if(focus&&this.trigger.isConnected)this.trigger.focus({preventScroll:true});
  }
  dispose(){this.close(false);this.host.replaceChildren();}
}
