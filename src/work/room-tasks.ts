const phases = {
  sending:'正在发送群消息',
  waiting:'等待群成员回复',
  pending:'发送结果待核对，请回到群聊查看',
  refresh:'回复状态待更新，请回到群聊刷新',
};
export type RoomTaskPhase = keyof typeof phases;
export type RoomTask = Readonly<{
  id:string; title:string; detail:string; state:'running'|'pending';
}>;
type Source = {current:()=>boolean; row?:RoomTask};

// One instance per plugin. The panel owns its source. A task snapshot never
// receives a transcript, room ref, message ID or a reference to the panel.
export class HermesRoomTasks {
  private serial=0;
  private active=new Map<string,WeakRef<Source>>();
  private listeners=new Set<()=>void>();
  private disposed=false;

  list():readonly RoomTask[]{
    const result:RoomTask[]=[];
    for(const [id,ref] of this.active){
      const source=ref.deref();
      try{
        if(source?.row&&source.current()){result.push(source.row);continue;}
      }catch{/* A host may already have been disposed. */}
      this.active.delete(id);
    }
    return result;
  }

  observe(fn:()=>void):()=>void {
    if(!this.disposed)this.listeners.add(fn);
    return ()=>{this.listeners.delete(fn);};
  }

  track(current:()=>boolean){
    const id='hermes-room-'+(++this.serial), source:Source={current};
    return (title?:string,phase?:RoomTaskPhase)=>{
      if(this.disposed)return;
      if(phase&&title){
        const detail=phases[phase];
        if(source.row?.detail===detail&&source.row.title===title&&this.active.has(id))return;
        source.row=Object.freeze({id,title,detail,state:phase==='pending'||phase==='refresh'?'pending':'running'});
        if(!this.active.has(id))this.active.set(id,new WeakRef(source));
      }else{
        source.row=undefined;
        if(!this.active.delete(id))return;
      }
      for(const listener of [...this.listeners]){
        try{listener();}catch{/* A task view must never interrupt sending. */}
      }
    };
  }

  dispose(){
    this.disposed=true;
    this.active.clear();this.listeners.clear();
  }
}
