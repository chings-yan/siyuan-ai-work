import {setChoices} from '../select-options.ts';
import type {ModelChatTarget} from './contracts.ts';

export type ReasoningOptions=import('./contracts.ts').ModelChatReasoning;
export type ReadEffort=(target:ModelChatTarget,signal:AbortSignal)=>Promise<ReasoningOptions|undefined>;
const labels:Record<string,string>={none:'关闭',minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'极高',max:'最高',ultra:'超高',persistent:'持续'};
export const effortLabel=(id:string)=>Object.hasOwn(labels,id)?labels[id]:id;

// Shared by global settings, the creation form and the current conversation.
// The API route may make an external request and is opt-in, never a side
// effect of mounting the sidebar. A Codex list already includes its options.
export class EffortField {
  private readonly select:HTMLSelectElement;
  private readonly info:HTMLElement;
  private readonly button:HTMLButtonElement;
  private target?:ModelChatTarget;
  private loading?:AbortController;
  private previous='';
  private valid=true;
  constructor(private host:HTMLElement,private read:ReadEffort|undefined,private changed:()=>void){
    host.innerHTML='<label hidden>思考强度<select aria-label="思考强度"></select></label><button type="button" hidden>读取思考强度</button><small role="status"></small>';
    this.select=host.querySelector('select')!;
    this.button=host.querySelector('button')!;
    this.info=host.querySelector('small')!;
    this.button.onclick=()=>void this.refresh();
    this.select.onchange=()=>{this.previous=this.select.value;this.valid=true;this.info.textContent='';this.changed();};
  }
  selectionFor(identity:string){return this.target?.identity===identity?this.previous:undefined;}
  get ready(){return this.valid&&(!this.loading||!this.previous);}
  get value(){return this.valid?this.select.value:'';}
  set(target?:ModelChatTarget,options?:ReasoningOptions,effort='',explicit=false){
    this.cancel();this.target=target;this.previous=effort;
    const api=target?.kind==='api'&&!!this.read&&!options;
    this.button.hidden=!api;this.button.disabled=false;
    // A previously verified preference can be displayed without contacting a
    // provider on mount. The Bridge rechecks it before dispatch.
    if(api&&effort&&!explicit){this.paint({efforts:[effort]},'上次选择，发送前会核对。');return;}
    this.paint(options,api?'':target?.kind==='openclaw'?'模型和思考强度由 OpenClaw 管理。':target?'当前连接未提供可选的思考强度。':'');
    if(api&&explicit)void this.refresh();
  }
  private paint(options?:ReasoningOptions,message=''){
    const values=options?.efforts??[],preferred=options?.defaultEffort;
    const choices=[{value:'',label:preferred?'服务默认（'+effortLabel(preferred)+'）':'服务默认'},...values.map(value=>({value,label:effortLabel(value)}))];
    const unknown=!!this.previous&&!values.includes(this.previous);
    this.valid=!unknown;
    if(unknown)choices.unshift({value:'?',label:'请重新选择'});
    setChoices(this.select,choices,unknown?'?':this.previous);
    if(unknown)this.select.options[0].disabled=true;
    this.select.parentElement!.hidden=!values.length&&!unknown;
    this.info.textContent=unknown?'之前的思考强度暂不可用，请重新读取或选择服务默认。':message;
    this.host.hidden=this.select.parentElement!.hidden&&this.button.hidden&&!this.info.textContent;
    this.changed();
  }
  private async refresh(){
    const target=this.target;
    if(!target||!this.read||this.loading)return;
    const request=this.loading=new AbortController();
    this.button.disabled=true;this.select.disabled=true;this.info.textContent='正在读取思考强度…';this.changed();
    try{
      const result=await this.read(target,request.signal);
      if(request.signal.aborted)return;
      this.paint(result,result?.efforts.length?'':'服务未声明可选档位，将使用服务默认设置。');
    }catch{
      if(!request.signal.aborted)this.info.textContent='读取失败，可重试或使用服务默认设置。';
    }finally{
      if(this.loading===request){this.loading=undefined;this.button.disabled=false;this.select.disabled=false;this.changed();}
    }
  }
  cancel(){this.loading?.abort();this.loading=undefined;this.select.disabled=false;}
}
