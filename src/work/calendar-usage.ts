import {isValidDocumentRootId as validId} from '../core.ts';
import {foregroundNativeTabPanel,readEditorDocumentTitle,type EditorLike} from '../editor-context.ts';
import {todayKey} from '../todos/date.ts';
import type {CalendarActivity,CalendarHistory} from './calendar-history.ts';

type Reading=Extract<CalendarActivity,{kind:'reading'}>;
type Native=NonNullable<EditorLike['protyle']>;
type Options={
  doc:Document;
  history:Pick<CalendarHistory,'record'>;
  editor:()=>EditorLike|undefined;
  now?:()=>number;
  preferences?:{storage:Storage;key:string};
};
const idleMs=90_000, checkpoint=60_000;
const listened=['input','compositionstart','compositionend','focusin','pointerdown','wheel','visibilitychange'];
const readerSelector='.hermes-reader[data-reader-workspace]';
const same=(a:CalendarActivity,b:CalendarActivity)=>a.sourceId===b.sourceId && a.kind===b.kind &&
  (a.kind!=='reading'||b.kind!=='reading'||a.workspaceId===b.workspaceId && a.material===b.material);

// One foreground clock per plugin. Keep no strong references to editors and
// never read a block, selection, clipboard or composition draft.
export class CalendarUsage {
  private readonly roots=new WeakMap<Element,Reading>();
  private readonly doc:Document;
  private readonly now:()=>number;
  private live?:{entry:CalendarActivity;root:WeakRef<Element>;start:number;last:number;count:number;midnight:number};
  private alarm?:ReturnType<typeof setTimeout>;
  private paused=false;
  private disposed=false;
  private blurred=false;
  private composing?:WeakRef<Element>;
  private committed?:EventTarget|null;
  private lastWheel=0;
  constructor(private readonly options:Options){
    this.doc=options.doc;
    this.now=options.now??Date.now;
    const p=options.preferences;
    if(p)try{this.paused=p.storage.getItem(p.key)==='paused';}catch{}
    for(const type of listened){
      this.doc.addEventListener(type,this.event,{capture:true,passive:true});
    }
    const win=this.doc.defaultView;
    win?.addEventListener('blur',this.blur);
    win?.addEventListener('focus',this.focus);
    win?.addEventListener('pagehide',this.blur);
    win?.addEventListener('storage',this.storage);
  }
  get enabled(){return !this.paused;}
  setEnabled(value:boolean){
    const p=this.options.preferences;
    if(p)p.storage.setItem(p.key,value?'enabled':'paused');
    this.change(value);
  }
  private storage=(e:StorageEvent)=>{
    if(e.key===this.options.preferences?.key)this.change(e.newValue!=='paused');
  };
  private change(value:boolean){
    if(!value)this.stop();
    this.paused=!value;
  }
  private blur=()=>{this.blurred=true;this.stop();};
  private focus=()=>{this.blurred=false;};
  release(root?:Element){
    if(root&&this.live?.root.deref()===root)this.stop();
  }
  private visible(node:Element){
    return !this.disposed&&!this.paused&&!this.blurred&&!this.doc.hidden&&node.isConnected&&
      node.ownerDocument===this.doc&&!node.closest('[hidden],[aria-hidden="true"],.fn__none');
  }
  reading(entry:Reading,root:Element){
    this.roots.set(root,entry);
    if(this.visible(root)){
      const panel=foregroundNativeTabPanel(this.doc);
      if(!panel||panel.contains(root))this.start(root,entry);
    }
  }
  switched(native?:Native){
    const root=native?.element;
    if(!root||root.closest('.hermes-reader')||!this.visible(root))return;
    const panel=foregroundNativeTabPanel(this.doc);
    if(panel&&panel!==root&&!panel.contains(root))return;
    this.document(root,native);
  }
  private document(root:Element,native?:Native){
    if(!root.matches('.protyle')||root.closest('dialog,.block__popover,.search__preview,.b3-dialog'))return;
    let current=native;
    if(!current?.block?.rootID){
      try{current=this.options.editor()?.protyle;}catch{return;}
    }
    const id=current?.block?.rootID;
    if(current?.element!==root||!id||!validId(id))return;
    const title=readEditorDocumentTitle(root)||'未命名文档';
    this.start(root,{kind:'document',sourceId:id,title});
  }
  activity(target:EventTarget|null,chars=0){
    if(this.disposed||this.paused||this.blurred||this.doc.hidden)return;
    const el=target as Element|null;
    if(!el?.closest)return;
    const root=el.closest(readerSelector)??el.closest('.protyle');
    if(!root||!this.visible(root)){this.stop();return;}
    if(this.live&&this.live.root.deref()!==root)this.stop();
    if(this.live?.root.deref()===root && this.now()-this.live.last<idleMs){
      this.touch();
    }else{
      const reading=this.roots.get(root);
      if(reading)this.start(root,reading);
      else if(!root.closest('.hermes-reader'))this.document(root);
    }
    if(chars&&this.live?.root.deref()===root)this.live.count+=chars;
  }
  private event=(event:Event)=>{
    if(event.type==='visibilitychange'){if(this.doc.hidden)this.stop();return;}
    if(this.paused||this.disposed)return;
    const target=event.target as Element|null;
    if(!target?.closest)return;
    if(event.type==='wheel'){
      const now=this.now();if(now-this.lastWheel<1000)return;
      this.lastWheel=now;
    }
    let chars=0;
    if(event.type==='input'||event.type.startsWith('composition')){
      if(!target.closest('.protyle-wysiwyg,.protyle-title__input')||target.closest('input,textarea,select,[contenteditable="false"]'))return;
      if(event.type==='compositionstart'){this.composing=new WeakRef(target);this.committed=undefined;return;}
      if(event.type==='compositionend'){
        this.composing=undefined;
      }else{
        const e=event as InputEvent;
        if(e.isComposing||this.composing?.deref()===target||this.committed===target||
          !['insertText','insertReplacementText'].includes(e.inputType))return;
      }
      for(const ch of (event as InputEvent).data??'')if(!/\s/u.test(ch))chars++;
    }
    this.activity(target,chars);
    if(event.type==='compositionend'){
      this.committed=target;
      queueMicrotask(()=>{this.committed=undefined;});
    }
  };
  private touch(){
    const s=this.live;if(!s)return;
    const now=this.now();
    if(now>=s.midnight||now<s.last){
      if(s.count)this.save();
      if(now<s.last)s.start=now;
      s.midnight=new Date(now).setHours(24,0,0,0);
    }
    s.last=now;
  }
  private start(root:Element,entry:CalendarActivity){
    const now=this.now();
    if(this.live && same(this.live.entry,entry)&&this.live.root.deref()===root&&now-this.live.last<idleMs){
      this.touch();this.live.entry=entry;return;
    }
    this.stop();
    this.live={entry,root:new WeakRef(root),start:now,last:now,count:0,midnight:new Date(now).setHours(24,0,0,0)};
    this.options.history.record(entry);
    this.schedule();
  }
  private schedule(){
    if(!this.live)return;
    const delay=Math.max(1,Math.min(checkpoint,this.live.last+idleMs-this.now()));
    this.alarm=setTimeout(()=>{
      this.alarm=undefined;
      const root=this.live?.root.deref();
      if(!root||!this.live||!this.visible(root)||this.now()-this.live.last>=idleMs){this.stop();return;}
      this.save();this.schedule();
    },delay);
    (this.alarm as any).unref?.();
  }
  private save(){
    const s=this.live;if(!s)return;
    const end=Math.min(this.now(),s.last+idleMs);
    const root=s.root.deref();
    if(s.entry.kind==='document'&&root?.isConnected){
      const title=root.querySelector<HTMLElement>('.protyle-title');
      if(title?.dataset.nodeId===s.entry.sourceId){
        const value=readEditorDocumentTitle(root);
        if(value)s.entry={...s.entry,title:value};
      }
    }
    // Split elapsed time at local midnight, including days affected by DST.
    for(let from=s.start;from<end;){
      const date=new Date(from),day=todayKey(date);
      const to=Math.min(end,new Date(date.getFullYear(),date.getMonth(),date.getDate()+1).valueOf());
      if(to<=from)break;
      this.options.history.record(s.entry,{day,activeMs:to-from,inputChars:0});
      from=to;
    }
    if(s.count)this.options.history.record(s.entry,{day:todayKey(new Date(s.last)),activeMs:0,inputChars:s.count});
    s.start=end;s.count=0;
  }
  stop(){
    if(this.alarm!==undefined)clearTimeout(this.alarm);
    this.alarm=undefined;
    this.save();this.live=undefined;this.composing=undefined;this.committed=undefined;
  }
  dispose(){
    this.disposed=true;this.stop();
    for(const type of listened){
      this.doc.removeEventListener(type,this.event,true);
    }
    const win=this.doc.defaultView;
    win?.removeEventListener('blur',this.blur);
    win?.removeEventListener('focus',this.focus);
    win?.removeEventListener('pagehide',this.blur);
    win?.removeEventListener('storage',this.storage);
  }
}
