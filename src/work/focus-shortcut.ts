import {isValidDocumentRootId} from '../core.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import {guardPopup,inOtherModal,menuEscape} from './dismissible-menu.ts';
import {toolbarBottom,watchToolbar} from './viewport.ts';
import {focusDetail,WorkFocusPanel} from './focus-panel.ts';
import {UNASSIGNED_CLOCK,focusWorksInProgress,projectFocus,type FocusPort,type FocusSnapshot} from './focus-timer.ts';

interface FocusWork {id:string;title:string;unavailable?:boolean}
interface ShortcutOptions {
  pluginName:string;
  listWorks():Promise<FocusWork[]>;
  contextWork():string|null;
}

/** The host toolbar opens a timer without navigating or changing the active document/Work. */
export class WorkFocusShortcut {
  private readonly doc:Document;
  private readonly badge:HTMLElement;
  private readonly unsubscribe:()=>void;
  private snapshot?:FocusSnapshot;
  private ticker?:ReturnType<typeof setInterval>;
  private reads=0;
  private disposed=false;
  private popup?:HTMLElement;
  private stopPosition?:()=>void;
  private panel?:WorkFocusPanel;
  private context:string|null=null;
  private selected='';
  private loadVersion=0;

  constructor(private readonly launcher:HTMLElement,private readonly timer:FocusPort,private readonly options:ShortcutOptions){
    this.doc=launcher.ownerDocument;
    markPluginRoot(launcher,options.pluginName);
    launcher.classList.add('sac-focus-launcher');
    launcher.dataset.focusLauncher='';
    launcher.setAttribute('aria-haspopup','dialog');
    launcher.setAttribute('aria-expanded','false');
    launcher.setAttribute('aria-label','番茄钟');
    if(!launcher.matches('button,a[href],input')){
      if(!launcher.hasAttribute('role'))launcher.setAttribute('role','button');
      if(!launcher.hasAttribute('tabindex'))launcher.tabIndex=0;
      launcher.addEventListener('keydown',this.activateLauncher);
    }
    this.badge=this.doc.createElement('span');
    this.badge.dataset.focusBadge='';
    this.badge.setAttribute('aria-hidden','true');
    this.badge.hidden=true;
    launcher.append(this.badge);
    this.unsubscribe=timer.subscribe(this.refreshIndicator);
    this.doc.addEventListener('visibilitychange',this.refreshIndicator);
    this.doc.defaultView?.addEventListener('focus',this.refreshIndicator);
    this.refreshIndicator();
  }

  private readonly activateLauncher=(event:KeyboardEvent):void=>{
    if(event.target!==this.launcher||event.repeat||event.defaultPrevented||!['Enter',' '].includes(event.key))return;
    event.preventDefault();event.stopPropagation();this.launcher.click();
  };

  private readonly refreshIndicator=():void=>{
    const read=++this.reads;
    if(this.disposed||this.doc.hidden){this.stopTicker();return;}
    void this.timer.read().then(snapshot=>{
      if(!this.disposed&&read===this.reads){this.snapshot=snapshot;this.paintIndicator();}
    },()=>{
      if(!this.disposed&&read===this.reads){this.snapshot=undefined;this.paintIndicator();}
    });
  };

  private readonly paintIndicator=():void=>{
    const now=Date.now();
    const id=this.snapshot&&projectFocus(this.snapshot,now).runningWorkId;
    let badge='',label='番茄钟';
    if(id&&this.snapshot){
      const current=projectFocus(this.snapshot,now,id);
      const seconds=Math.ceil(current.remainingMs/1000);
      badge=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
      label='番茄钟 · '+(current.task?current.task.title+' · ':'')+(current.phase==='rest'?'休息':'专注')+'剩余 '+badge;
    }
    if(this.badge.textContent!==badge)this.badge.textContent=badge;
    this.badge.hidden=!badge;
    this.launcher.classList.toggle('sac-focus-counting',!!badge);
    if(this.launcher.getAttribute('aria-label')!==label)this.launcher.setAttribute('aria-label',label);
    if(badge&&!this.doc.hidden){
      this.ticker??=setInterval(this.paintIndicator,1000);
    }else this.stopTicker();
  };
  private stopTicker(){if(this.ticker!==undefined)clearInterval(this.ticker);this.ticker=undefined;}

  toggle():void{
    if(this.disposed)return;
    if(this.popup){this.close(true);return;}
    this.context=this.options.contextWork();
    const popup=this.doc.createElement('section');
    this.popup=popup;
    popup.className='sac-focus-popover';
    popup.dataset.focusPopover='';
    popup.setAttribute('role','dialog');
    popup.setAttribute('aria-label','番茄钟');
    markPluginRoot(popup,this.options.pluginName);
    popup.innerHTML='<header><strong>番茄钟</strong><button type="button" data-focus-close aria-label="关闭番茄钟">关闭</button></header>'+
      '<label class="sac-focus-choose"><span>计入项目</span><select data-focus-choose-work disabled></select></label>'+
      '<p data-focus-picker-status role="status">正在读取项目…</p><button type="button" data-focus-picker-retry hidden>重新读取</button><div data-focus-shortcut-body></div>';
    this.doc.body.append(popup);
    // Use the native non-modal top layer where available. The timer still
    // dismisses on outside interaction, without locking the editor.
    if(typeof popup.showPopover==='function'){
      popup.setAttribute('popover','manual');
      try{popup.showPopover();}catch{popup.removeAttribute('popover');}
    }
    this.launcher.setAttribute('aria-expanded','true');
    const unwatch=watchToolbar(this.doc,this.position);
    const unguard=guardPopup(this.launcher,popup,()=>this.close(false));
    this.stopPosition=()=>{unguard();unwatch();};
    popup.querySelector<HTMLButtonElement>('[data-focus-close]')!.addEventListener('click',()=>this.close(true));
    popup.querySelector<HTMLButtonElement>('[data-focus-picker-retry]')!.addEventListener('click',()=>void this.load(popup));
    popup.querySelector<HTMLButtonElement>('[data-focus-close]')!.focus({preventScroll:true});
    this.doc.addEventListener('click',this.outside,true);
    this.doc.addEventListener('focusin',this.outside,true);
    this.doc.addEventListener('keydown',this.keydown,true);
    void this.load(popup);
  }

  private async load(popup:HTMLElement){
    const version=++this.loadVersion;
    const select=popup.querySelector<HTMLSelectElement>('[data-focus-choose-work]')!;
    const status=popup.querySelector<HTMLElement>('[data-focus-picker-status]')!;
    const retry=popup.querySelector<HTMLButtonElement>('[data-focus-picker-retry]')!;
    select.disabled=true;retry.hidden=true;status.hidden=false;status.textContent='正在读取项目…';
    try{
      const [rows,snapshot]=await Promise.all([this.options.listWorks(),this.timer.read()]);
      if(this.popup!==popup||this.loadVersion!==version)return;
      const works=new Map(rows.filter(row=>isValidDocumentRootId(row.id)).map(row=>[row.id,row]));
      const current=this.snapshot&&this.snapshot.revision>snapshot.revision?this.snapshot:snapshot;
      const now=Date.now();
      const ids=focusWorksInProgress(current,now);
      if(ids.includes(UNASSIGNED_CLOCK))works.set(UNASSIGNED_CLOCK,{id:UNASSIGNED_CLOCK,title:'未分配任务'});
      const progress=ids.filter(id=>works.has(id)&&!works.get(id)!.unavailable);
      const running=projectFocus(current,now).runningWorkId;
      const candidate=[running,this.context,progress.length===1?progress[0]:null].find(id=>id&&works.has(id)&&!works.get(id)!.unavailable);
      const option=(id:string,title:string,disabled=false)=>{
        const row=this.doc.createElement('option');row.value=id;row.textContent=title;row.disabled=disabled;return row;
      };
      select.replaceChildren(option('','选择项目'),...[...works.values()].map(row=>option(row.id,row.title,row.unavailable)));
      select.disabled=![...works.values()].some(row=>!row.unavailable);
      select.value=candidate??'';
      const render=()=>{
        this.panel?.dispose();this.panel=undefined;
        const body=popup.querySelector<HTMLElement>('[data-focus-shortcut-body]')!;
        const id=select.value,work=works.get(id);
        this.selected=work&&!work.unavailable?id:'';
        body.replaceChildren();
        status.hidden=!!this.selected;
        if(!works.size)status.textContent='暂无项目。可以先在工作台创建一个项目。';
        else if(select.disabled)status.textContent='暂时无法读取已登记的项目。';
        else status.textContent='选择要计入专注时长的项目。';
        retry.hidden=!(select.disabled&&works.size);
        if(!this.selected)return;
        body.innerHTML=focusDetail(id,{compact:true});
        const bound=()=>this.popup===popup&&this.selected===id?id:undefined;
        this.panel=new WorkFocusPanel(body,this.timer,()=>!!bound()&&popup.isConnected&&!this.doc.hidden,
          key=>works.get(key)?.title,bound);
        void this.panel.refresh();
      };
      select.onchange=render;
      render();
      if(!select.disabled&&this.doc.activeElement===popup.querySelector('[data-focus-close]'))select.focus({preventScroll:true});
      this.position();
    }catch{
      if(this.popup!==popup||this.loadVersion!==version)return;
      status.hidden=false;status.textContent='暂时无法读取项目或计时记录。';retry.hidden=false;
    }
  }
  private readonly position=(toolbar=toolbarBottom(this.doc)):void=>{
    if(!this.popup)return;
    const rect=this.launcher.getBoundingClientRect();
    const view=this.doc.defaultView;
    const width=this.popup.getBoundingClientRect().width||Math.min(352,(view?.innerWidth??368)-16);
    this.popup.style.left=Math.max(8,Math.min(rect.right-width,(view?.innerWidth??width+16)-width-8))+'px';
    const top=Math.max(8,toolbar+6,Math.ceil(rect.bottom)+6);
    this.popup.style.top=top+'px';
    if(view)this.popup.style.maxHeight=Math.max(0,view.innerHeight-top-8)+'px';
  };
  private readonly outside=(event:Event):void=>{
    const target=event.target as Node|null;
    if(this.popup&&target&&!this.popup.contains(target)&&!this.launcher.contains(target)&&!inOtherModal(event,this.popup))this.close(false);
  };
  private readonly keydown=(event:KeyboardEvent):void=>{
    if(this.popup&&menuEscape(event,this.popup))this.close(true);
  };
  private close(restoreFocus:boolean){
    const popup=this.popup;if(!popup)return;
    this.popup=undefined;this.selected='';this.context=null;
    this.panel?.dispose();this.panel=undefined;
    this.doc.removeEventListener('click',this.outside,true);
    this.doc.removeEventListener('focusin',this.outside,true);
    this.doc.removeEventListener('keydown',this.keydown,true);
    this.stopPosition?.();this.stopPosition=undefined;
    popup.remove();
    this.launcher.setAttribute('aria-expanded','false');
    if(restoreFocus&&this.launcher.isConnected)this.launcher.focus({preventScroll:true});
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;
    this.close(false);this.stopTicker();this.unsubscribe();this.snapshot=undefined;
    this.doc.removeEventListener('visibilitychange',this.refreshIndicator);
    this.doc.defaultView?.removeEventListener('focus',this.refreshIndicator);
    this.launcher.removeEventListener('keydown',this.activateLauncher);
    this.badge.remove();
  }
}

export const FOCUS_SHORTCUT_CSS=`
.sac-focus-launcher.sac-focus-counting{display:inline-flex;align-items:center;gap:4px;width:auto;padding-inline:5px}
.sac-focus-launcher [data-focus-badge]{font:600 11px/1.2 var(--b3-font-family);font-variant-numeric:tabular-nums;white-space:nowrap}
.sac-focus-launcher [data-focus-badge][hidden],.sac-focus-popover [hidden]{display:none}
.sac-focus-popover{position:fixed;inset:auto;margin:0;z-index:var(--b3-dialog-z-index,1200);box-sizing:border-box;width:min(352px,calc(100vw - 16px));overflow:auto;overscroll-behavior:contain;padding:14px;border:1px solid var(--b3-border-color);border-radius:10px;box-shadow:var(--b3-dialog-shadow,0 8px 28px color-mix(in srgb,currentColor 13%,transparent));background:var(--b3-theme-surface);color:var(--b3-theme-on-background)}
.sac-focus-popover header,.sac-focus-choose{display:flex;gap:12px;align-items:center;justify-content:space-between}
.sac-focus-popover header{margin-bottom:12px}.sac-focus-popover header strong{font-size:15px}.sac-focus-choose{font-size:13px}
.sac-focus-choose select{flex:1;min-width:0}.sac-focus-popover select,.sac-focus-popover button{font:inherit;color:inherit;background:var(--b3-theme-background);border:1px solid var(--b3-border-color);border-radius:5px;padding:4px 7px}
.sac-focus-popover [data-focus-shortcut-body]:not(:empty){margin-top:12px}.sac-focus-popover [data-focus-picker-status]{font-size:13px;color:var(--b3-theme-on-surface);margin:10px 0 0}
`;
