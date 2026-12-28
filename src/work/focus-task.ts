import {scopesOf,within} from '../todos/projection.ts';
import type {TodoService} from '../todos/service.ts';
import type {NativeTodo} from '../todos/types.ts';
import {UNASSIGNED_CLOCK,type WorkFocusTimer} from './focus-timer.ts';

// Resolve the current block and ownership inside the timer's writer lock.
// The task itself stays in SiYuan. Stopping a timer never ticks its checkbox.
export function focusNativeTask(timer:WorkFocusTimer,todos:TodoService,task:NativeTodo,workId?:string,expectedRevision?:number){
  return timer.startTask(workId ?? UNASSIGNED_CLOCK, async()=>{
    const [state,current]=await Promise.all([todos.read(),todos.kernel.get(task.id)]);
    const meta=state.items[task.id];
    if(!current || current.id!==task.id || current.box!==task.box || current.rootId!==task.rootId ||
        current.title!==task.title || task.done || current.done || meta?.workId!==workId ||
        (meta && (meta.rootId!==current.rootId || meta.box!==current.box)) ||
        (!meta?.manual && !within(scopesOf(state),current)))
      throw Error('任务或归属已变化，请刷新后重试。');
    const title=current.title.length>128 ? current.title.slice(0,126).replace(/[\ud800-\udbff]$/,'')+'…' : current.title;
    return {id:current.id,title};
  },expectedRevision);
}

type Sessions=ReturnType<WorkFocusTimer['taskSessions']>;
export type TaskFocusPort=Pick<TaskFocusController,'getState'|'subscribe'|'press'|'finish'>;
const changed=()=>Error('专注计时状态已变化，请刷新后再操作');

// All visible task surfaces share a single subscription. No per-row watches,
// polling, or retained task history. The toolbar owns the live countdown.
export class TaskFocusController {
  private readonly listeners=new Set<()=>void>();
  private unsubscribe?:()=>void;
  private sessions?:Sessions;
  private wake?:ReturnType<typeof setTimeout>;
  private reading?:Promise<Sessions|undefined>;
  private pending?:{id:string;workId?:string;finish:boolean;result:Promise<string>};
  private disposed=false;
  constructor(private readonly timer:WorkFocusTimer,private readonly todos:TodoService,
      private readonly doc:Document|undefined=globalThis.document){}

  getState(id:string){return this.sessions?.items.get(id)?.state;}

  subscribe(listener:()=>void){
    if(this.disposed)return ()=>{};
    this.listeners.add(listener);
    if(!this.unsubscribe){
      this.unsubscribe=this.timer.subscribe(this.refresh);
      this.doc?.addEventListener('visibilitychange',this.refresh);
      this.doc?.defaultView?.addEventListener('focus',this.refresh);
      this.refresh();
    }
    return ()=>{
      if(this.listeners.delete(listener)&&!this.listeners.size)this.detach();
    };
  }
  private readonly refresh=()=>{
    if(!this.unsubscribe)return;
    clearTimeout(this.wake);
    this.reading=undefined;
    if(this.doc?.hidden)return;
    const publish=(next?:Sessions)=>{
      if(this.reading!==reading)return;
      this.reading=undefined;
      const prior=this.sessions;
      this.sessions=next;
      if(next?.remainingMs){
        this.wake=setTimeout(this.refresh,next.remainingMs);
        this.wake.unref?.();
      }
      // An unrelated Work may have advanced the revision. Only repaint
      // while task controls actually changed.
      if(prior?.items.size===next?.items.size){
        let changed=false;
        if(next)for(const [id,entry] of next.items){
          if(prior?.items.get(id)?.state!==entry.state){changed=true;break;}
        }
        if(!changed)return next;
      }
      for(const listener of this.listeners){
        try{listener();}catch(error){console.error('任务专注视图更新失败',error);}
      }
      return next;
    };
    const reading:Promise<Sessions|undefined>=this.timer.read().then(snapshot=>
      this.reading===reading?publish(this.timer.taskSessions(snapshot)):undefined,()=>publish());
    this.reading=reading;
  };
  private detach(){
    this.unsubscribe?.();
    this.unsubscribe=this.reading=this.sessions=undefined;
    clearTimeout(this.wake);
    this.doc?.removeEventListener('visibilitychange',this.refresh);
    this.doc?.defaultView?.removeEventListener('focus',this.refresh);
  }
  dispose(){
    this.disposed=true;
    this.listeners.clear();
    this.detach();
  }

  // Capture before a task write. Never resolve a different task or interval
  // from the current Work when that write completes.
  captureCompletion(id:string):(()=>Promise<void>)|undefined {
    const seen=this.sessions;
    const current=seen?.items.get(id);
    if(seen&&current){
      const {revision}=seen;
      return ()=>this.finishCaptured(id,current.workId,revision);
    }
    // While mounting, capture only the read that had already started. A
    // later read may describe a newer interval on the same native block.
    const pending=this.reading;
    if(!seen&&pending)return async()=>{
      const initial=await pending;
      const active=initial?.items.get(id);
      if(initial&&active)await this.finishCaptured(id,active.workId,initial.revision);
    };
  }
  private async finishCaptured(id:string,workId:string,revision:number){
    if(this.disposed)throw changed();
    try{await this.timer.stopTask(workId,id,'finish',revision);}
    catch(error){this.refresh();throw error;}
    await this.reading;
  }
  press(task:NativeTodo,workId?:string){return this.run(task,workId,false);}
  finish(task:NativeTodo,workId?:string){return this.run(task,workId,true);}
  private run(task:NativeTodo,workId:string|undefined,finish:boolean):Promise<string>{
    const active=this.pending;
    if(active)return active.id===task.id&&active.workId===workId&&active.finish===finish?active.result:
      Promise.reject(Error('正在更新专注计时，请稍后再试。'));
    const result=this.apply(task,workId,finish).catch(error=>{
      this.refresh();throw error;
    }).finally(async()=>{await this.reading;this.pending=undefined;});
    this.pending={id:task.id,workId,finish,result};
    return result;
  }
  private async apply(task:NativeTodo,workId:string|undefined,finish:boolean){
    if(this.disposed)throw changed();
    const firstPress=!!this.unsubscribe&&!this.sessions;
    const snapshot=this.sessions??(this.reading?await this.reading:this.timer.taskSessions(await this.timer.read()));
    if(this.disposed||!snapshot)throw changed();
    const current=snapshot.items.get(task.id);
    // A just-mounted button still says "start". Never turn that intent
    // into pause when the first read discovers a pre-existing task.
    if(firstPress&&current)throw changed();
    if(current&&current.workId!==(workId??UNASSIGNED_CLOCK))throw Error('任务归属已变化，请先在番茄钟结束原来的专注。');
    if(finish||current?.state==='running'){
      if(!current)throw changed();
      await this.timer.stopTask(current.workId,task.id,finish?'finish':'pause',snapshot.revision);
      return finish?'已结束本轮专注。':'专注已暂停。';
    }
    return focusNativeTask(this.timer,this.todos,task,workId,snapshot.revision);
  }
}
