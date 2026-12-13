/** Time and cross-window signals are hints only. The locked ledger owns job state. */
export class PdfJobWatch {
  private timer?:ReturnType<typeof setTimeout>;
  private channel?:BroadcastChannel;
  private closed=false;
  private busy=false;
  private due?:number;
  constructor(private readonly namespace:string,private readonly wake:()=>Promise<void>) {}

  start(active:boolean){
    if(this.closed)return;
    try{
      if(typeof window!=='undefined'&&typeof window.BroadcastChannel==='function'){
        const bus=new window.BroadcastChannel('hermes-pdf-jobs:'+this.namespace);
        this.channel=bus;
        bus.onmessage=event=>{if(event.data==='changed')this.schedule(80);};
      }
    }catch{/* Host policy can disable channels. The watchdog still reads the ledger. */}
    this.reschedule(active);
  }
  reschedule(active:boolean){
    this.busy=active;
    this.schedule(active?2000:30000);
  }
  published(active:boolean){
    this.reschedule(active);
    try{this.channel?.postMessage('changed');}catch{/* An unloading peer needs no payload. */}
  }
  private schedule(delay:number){
    if(this.closed)return;
    const due=Date.now()+delay;
    if(this.timer!==undefined&&this.due!==undefined&&this.due<=due)return;
    clearTimeout(this.timer);
    this.due=due;
    this.timer=setTimeout(async()=>{
      this.timer=undefined;this.due=undefined;
      if(this.closed)return;
      try{await this.wake();}finally{this.reschedule(this.busy);}
    },delay);
    this.timer.unref?.();
  }
  dispose(){
    this.closed=true;clearTimeout(this.timer);
    if(this.channel){this.channel.onmessage=null;this.channel.close();this.channel=undefined;}
  }
}
