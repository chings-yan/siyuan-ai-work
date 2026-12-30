import {markPluginRoot,scopePluginStyles} from '../plugin-identity.ts';
import {journalId} from '../work/local-journal.ts';
import {scopesOf,within} from './projection.ts';
import type {TodoMeta,TodoState} from './service.ts';
import type {TodoKernel} from './types.ts';
import {todayKey} from './date.ts';
import {alarmTime,reminderTarget as target} from './timing.ts';
export {alarmTime};

interface Options {
  key:string;
  name?:string;
  storage:Pick<Storage,'getItem'|'setItem'>;
  api:{read():Promise<TodoState>;kernel:Pick<TodoKernel,'list'>};
  editTask(id:string):Promise<void>;
  now?:()=>Date;
  listen?:(fn:(event:CustomEvent)=>void)=>()=>void;
}
type Receipts=Record<string,{sent:number;snooze?:number;day?:string}>;
interface Alarm {id:string;rootId:string;token:string;day:string;label:string}
interface Card extends Alarm {title:string;node:HTMLElement}
const MAX_VISIBLE=6;
const MINUTE=60_000;
const receiptKey=(id:string,m:TodoMeta)=>journalId([id,m.rootId,m.box,m.occurrence,m.reminder,target(m)]);
const midnight=(ms:number)=>new Date(ms).setHours(0,0,0,0);
function hasRules(state:TodoState){
  for(const id in state.items)if(state.items[id].reminder)return true;
  return false;
}

// The task journal holds the rule. Local dispatch receipts are keyed by a
// single occurrence and its chosen anchor, never a title or a second task list.
export class TodoAlarms {
  private win?:Window;
  private timer?:ReturnType<typeof setTimeout>;
  private wakeAt=Infinity;
  private scheduledAt=Infinity;
  private generation=0;
  private disposed=false;
  private failures=0;
  private checking?:Promise<void>;
  private offNative?:()=>void;
  private enabled?:boolean;
  private root?:HTMLElement;
  private readonly visible=new Map<string,Card>();
  constructor(private readonly o:Options){}
  private now(){return this.o.now?.().getTime()??Date.now();}
  start(win:Window){
    if(this.win||this.disposed)return;
    this.win=win;
    win.addEventListener('storage',this.storageChanged);
    win.addEventListener('focus',this.wake);
    win.addEventListener('pageshow',this.wake);
    win.document.addEventListener('visibilitychange',this.wake);
    this.schedule(this.now()+1500);
  }
  private readonly storageChanged=(event:StorageEvent)=>{
    if(event.key===this.o.key+'-change'||event.key===null)this.refresh();
  };
  private readonly wake=()=>{
    if(!this.win)return;
    if(this.win.document.hidden){
      // Do not retain a pending wake or claim an alarm after leaving the
      // visible window. Keep only its time for the next visibility change.
      const next=this.checking||this.visible.size?this.now():this.wakeAt;
      this.unwatch();
      this.invalidate();
      this.schedule(next);
      return;
    }
    if(this.visible.size)this.watch();
    if(this.now()>=this.wakeAt)void this.check();
    else if(this.timer===undefined&&Number.isFinite(this.wakeAt))this.schedule(this.wakeAt);
  };
  private invalidate(){
    ++this.generation;
    this.checking=undefined;
  }
  private refresh(native=false){
    this.invalidate();
    this.failures=0;
    // Wait for typing to settle without delaying an imminent alarm.
    this.schedule(Math.min(this.scheduledAt,this.now()+(native?350:120)),native);
  }
  private watch(){
    this.offNative??=this.o.listen?.(this.nativeChanged);
  }
  private unwatch(){
    this.offNative?.();this.offNative=undefined;
  }
  private readonly nativeChanged=(event:CustomEvent)=>{
    if(!this.win||event.detail?.cmd!=='transactions'||!this.visible.size)return;
    const roots=event.detail.context?.rootIDs;
    if(Array.isArray(roots)){
      for(const card of this.visible.values())if(roots.includes(card.rootId))return this.refresh(true);
    }
    const txs=event.detail.data;
    if(!Array.isArray(txs))return;
    for(const tx of txs)if(Array.isArray(tx?.doOperations)){
      for(const op of tx.doOperations)if(this.visible.has(op?.id))return this.refresh(true);
    }
  };
  completed(id:string,old:TodoMeta){
    if(!this.win||!old.reminder)return;
    const token=receiptKey(id,old);
    const card=this.visible.get(id);
    if(card?.token===token)this.remove(card);
    // A quick Undo must not restore a previously postponed alert. Cancel
    // just this occurrence, and never mark an unseen future alert delivered.
    void this.locked(()=>{
      if(!this.win)return;
      const receipts=this.read(),r=receipts[token];
      if(!r?.snooze)return;
      delete r.snooze;
      this.write(receipts);
    }).catch(()=>{/* A failed receipt write cannot undo a completed task. */});
  }
  changed(state?:TodoState){
    if(!this.win)return;
    // The service already decoded the write. A user with no rules should
    // not pay a second read (or wake other windows) for every task edit.
    if(state&&this.enabled===false&&!hasRules(state))return;
    if(state&&this.visible.size){
      const scopes=scopesOf(state);
      for(const card of this.visible.values()){
        const m=state.items[card.id];
        if(!m?.reminder||(!m.manual&&!within(scopes,m))||receiptKey(card.id,m)!==card.token)this.remove(card);
      }
    }
    this.enabled=undefined;
    this.refresh();
    try{this.o.storage.setItem(this.o.key+'-change',Date.now()+'-'+Math.random());}catch{/* Local checks still verify each receipt. */}
  }
  private schedule(at:number,native=false){
    if(!native)this.scheduledAt=at;
    if(this.timer!==undefined&&this.wakeAt===at&&!this.win?.document.hidden)return;
    clearTimeout(this.timer);
    this.timer=undefined;
    this.wakeAt=at;
    if(!this.win||!Number.isFinite(at)||this.win.document.hidden)return;
    this.timer=setTimeout(()=>void this.check(),Math.min(2_147_000_000,Math.max(0,at-this.now())));
  }
  // Only synchronous local storage operations run under this lock. SiYuan
  // reads never block the other windows' writes or their own notifications.
  private async locked(fn:()=>void){
    const locks=globalThis.navigator?.locks;
    return locks?locks.request(this.o.key,fn):fn();
  }
  private read():Receipts{
    const raw=this.o.storage.getItem(this.o.key);
    if(raw===null)return {};
    const data=JSON.parse(raw);
    if(data?.schema!==1||!data.receipts||typeof data.receipts!=='object'||Array.isArray(data.receipts))throw Error('提醒记录不可用');
    const result:Receipts=data.receipts;
    for(const key in result){
      const r=result[key];
      if(!/^[a-f0-9]{64}$/.test(key)||!Number.isSafeInteger(r?.sent)||
        (r.snooze!==undefined&&!Number.isSafeInteger(r.snooze))||
        (r.day!==undefined&&(typeof r.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.day))))throw Error('提醒记录不可用');
    }
    return result;
  }
  private write(receipts:Receipts){
    const today=midnight(this.now()),day=todayKey(new Date(today));
    const previous=new Date(today);previous.setDate(previous.getDate()-1);
    for(const token in receipts){
      const r=receipts[token];
      // An early alert sent yesterday still covers today's task. Legacy
      // receipts lack the task day, so keep them for one extra local day.
      if((r.snooze??r.sent)<today&&(r.day?r.day<day:r.sent<previous.getTime()))delete receipts[token];
    }
    const raw=JSON.stringify({schema:1,receipts});
    this.o.storage.setItem(this.o.key,raw);
    if(this.o.storage.getItem(this.o.key)!==raw)throw Error('提醒记录未保存');
  }
  check():Promise<void>{
    if(this.checking)return this.checking;
    if(!this.win)return Promise.resolve();
    const check=this.scan(this.win).finally(()=>{if(this.checking===check)this.checking=undefined;});
    return this.checking=check;
  }
  private async scan(win:Window){
    const gen=++this.generation;
    const live=()=>gen===this.generation;
    this.schedule(Infinity);
    if(win.document.hidden){this.wakeAt=this.now();return;}
    try{
      const state=await this.o.api.read();
      if(!live())return;
      this.enabled=hasRules(state);
      if(!this.enabled){
        for(const card of this.visible.values())this.remove(card);
        return;
      }
      const now=this.now(),today=midnight(now);
      const scopes=scopesOf(state);
      const receipts=this.read();
      const day=todayKey(new Date(now));
      const postponed=new Set<string>();
      for(const token in receipts){
        const r=receipts[token];
        if(r.snooze&&r.snooze>=today)postponed.add(r.day??'');
      }
      const candidates=new Map<string,Alarm>();
      let next=Infinity,more=false;
      for(const id in state.items){
        const m=state.items[id];
        if(!m.reminder)continue;
        const value=target(m);
        if(!value)continue;
        const anchor=value.slice(0,10);
        // Use the task's local day, not the date of the advance warning.
        // A snooze should not force hashing the entire reminder history.
        if(anchor<day&&!this.visible.has(id)&&!postponed.has(anchor)&&!postponed.has(''))continue;
        const at=alarmTime(m);
        if(at===undefined||(!m.manual&&!within(scopes,m)))continue;
        if(at>now){next=Math.min(next,at);continue;}
        if(candidates.size>=MAX_VISIBLE&&!this.visible.has(id)){more=true;continue;}
        const token=receiptKey(id,m);
        const active=this.visible.get(id)?.token===token;
        const r=receipts[token];
        if(r?.snooze&&r.snooze>now){next=Math.min(next,r.snooze);continue;}
        if(!active&&((r&&!r.snooze)||(anchor<day&&(r?.snooze??at)<today)))continue;
        if(!active&&candidates.size>=MAX_VISIBLE){more=true;continue;}
        const label=(m.reminder.startsWith('plan')?'计划 ':'截止 ')+
          (anchor.slice(0,4)===day.slice(0,4)?anchor.slice(5).replace('-','/'):anchor)+
          (value.length===10?' 全天':' '+value.slice(11));
        candidates.set(id,{id,rootId:m.rootId,token,day:anchor,label});
      }
      for(const [id,c] of this.visible)if(c.token!==candidates.get(id)?.token)this.remove(c);
      if(candidates.size){
        const rows=await this.o.api.kernel.list({ids:[...candidates.keys()],limit:candidates.size,done:false});
        if(!live())return;
        const latest=await this.o.api.read();
        if(!live())return;
        if(win.document.hidden){this.wakeAt=this.now();return;}
        const current=scopesOf(latest);
        await this.locked(()=>{
          if(!live())return;
          if(win.document.hidden){next=this.now();return;}
          const claims=this.read();
          const show:Card[]=[];
          let dirty=false;
          for(const a of candidates.values()){
            const {id,token}=a,m=latest.items[id];
            const row=rows.find(t=>t.id===id);
            if(!m||(!m.manual&&!within(current,m))||receiptKey(id,m)!==token){
              const stale=this.visible.get(id);
              if(stale)this.remove(stale);
              next=this.now()+120;
              continue;
            }
            const valid=row&&!row.done&&row.box===m.box&&row.rootId===m.rootId;
            const existing=this.visible.get(id);
            if(existing){
              if(!valid)this.remove(existing);
              else if(existing.title!==row.title){
                existing.title=row.title;
                existing.node.querySelector('button[data-alarm-open]')!.textContent=row.title;
              }
              continue;
            }
            const r=claims[token];
            if(r&&(!r.snooze||r.snooze>now))continue;
            if(this.visible.size+show.length>=MAX_VISIBLE){more=true;continue;}
            claims[token]={sent:now,day:a.day};dirty=true;
            if(valid)show.push({...a,title:row.title,node:win.document.createElement('article')});
          }
          if(dirty)this.write(claims);
          for(const card of show)this.display(card,win.document);
        });
        if(!live())return;
      }
      if(more&&this.visible.size<MAX_VISIBLE)next=Math.min(next,this.now()+500);
      this.failures=0;
      this.schedule(next);
    }catch{
      // A transient boot/SQL failure must neither duplicate a reminder nor
      // leave a recurring poll if the journal is missing or corrupted.
      if(live()&&++this.failures<=2)this.schedule(this.now()+MINUTE*this.failures);
    }
  }
  private remove(card:Card){
    if(this.visible.get(card.id)!==card)return;
    this.visible.delete(card.id);
    card.node.remove();
    if(!this.visible.size){
      this.root?.remove();this.root=undefined;
      this.unwatch();
    }
  }
  private display(card:Card,doc:Document){
    if(!this.root){
      this.root=doc.createElement('section');
      this.root.className='hwb-todo-alarms';
      markPluginRoot(this.root,this.o.name);
      this.root.setAttribute('aria-label','任务提醒');
      this.root.setAttribute('role','status');
      this.root.setAttribute('aria-live','polite');
      const style=doc.createElement('style');
      style.textContent=scopePluginStyles(CSS,this.o.name);
      this.root.append(style);
      doc.body.append(this.root);
    }
    const node=card.node;
    node.dataset.todoAlarm='';
    const label=doc.createElement('small');
    label.textContent='任务提醒 · '+card.label;
    node.append(label);
    const button=(text:string,key:string,click:()=>void,parent:HTMLElement=node)=>{
      const b=doc.createElement('button');
      b.type='button';b.textContent=text;
      b.setAttribute('data-alarm-'+key,'');
      b.onclick=click;
      parent.append(b);
      return b;
    };
    const dismiss=()=>{
      if(this.visible.get(card.id)!==card)return;
      this.remove(card);this.refresh();
    };
    button('关闭','dismiss',dismiss);
    const open=button(card.title,'open',()=>{
      if(this.visible.get(card.id)!==card||open.disabled)return;
      open.disabled=true;
      void this.o.editTask(card.id).then(dismiss,()=>{
        open.disabled=false;label.textContent='无法打开任务，请在思源中核对。';
      });
    });
    open.title='编辑任务';open.setAttribute('aria-haspopup','dialog');
    const later=(delay:number)=>()=>{
      void this.snooze(card,delay).catch(()=>{label.textContent='无法保存稍后提醒，请重试。';});
    };
    button('10 分钟后提醒','snooze',later(10));
    const extra=doc.createElement('details'),more=doc.createElement('summary');
    more.dataset.alarmMore='';more.textContent='其他时间';
    extra.append(more);
    for(const minutes of [30,60]){
      const b=button(minutes===30?'30 分钟后':'1 小时后','delay',later(minutes),extra);
      b.dataset.alarmDelay=String(minutes);
    }
    node.append(extra);
    this.visible.set(card.id,card);
    this.root.append(node);
    this.watch();
  }
  private async snooze(card:Card,delay:number){
    await this.locked(()=>{
      if(this.visible.get(card.id)!==card)return;
      const receipts=this.read();
      const now=this.now();
      receipts[card.token]={sent:now,snooze:now+delay*MINUTE,day:card.day};
      this.write(receipts);
      this.remove(card);
      this.changed();
    });
  }
  dispose(){
    this.disposed=true;
    this.invalidate();
    this.unwatch();
    this.win?.removeEventListener('storage',this.storageChanged);
    this.win?.removeEventListener('focus',this.wake);
    this.win?.removeEventListener('pageshow',this.wake);
    this.win?.document.removeEventListener('visibilitychange',this.wake);
    this.win=undefined;
    this.schedule(Infinity);
    this.visible.clear();
    this.root?.remove();this.root=undefined;
  }
}

const CSS=`
.hwb-todo-alarms{position:fixed;right:16px;bottom:24px;z-index:var(--b3-dialog-z-index,1200);padding:5px;width:min(330px,calc(100vw - 42px));max-height:44vh;overflow:auto;overscroll-behavior:contain;box-sizing:border-box;background:var(--b3-theme-background,Canvas);color:var(--b3-theme-on-background,CanvasText);box-shadow:var(--b3-dialog-shadow,0 5px 28px #0002);border:1px solid var(--b3-border-color);border-radius:14px;font-size:14px}
.hwb-todo-alarms article{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;padding:5px 9px;gap:2px}
.hwb-todo-alarms article+article{border-top:1px solid var(--b3-border-color)}
.hwb-todo-alarms small{color:var(--b3-theme-on-surface);padding-inline:5px}
.hwb-todo-alarms button{border:0;border-radius:6px;padding:5px;color:var(--b3-theme-primary,AccentColor);background:transparent;text-align:start;cursor:pointer;font:inherit;font-size:13px;justify-self:start}
.hwb-todo-alarms button:hover{background:var(--b3-list-hover)}
.hwb-todo-alarms [data-alarm-open]{color:inherit;font-weight:600;font-size:14px;overflow-wrap:anywhere}
.hwb-todo-alarms [data-alarm-open]{grid-column:1/-1}
.hwb-todo-alarms details{align-self:start;font-size:13px;color:var(--b3-theme-on-surface)}
.hwb-todo-alarms summary{cursor:pointer;padding:5px}
.hwb-todo-alarms [data-alarm-delay]{display:block}
.hwb-todo-alarms :is(summary,button):focus-visible{outline:2px solid var(--b3-theme-primary,AccentColor);outline-offset:-2px}
`;
