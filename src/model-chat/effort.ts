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
  private readonly reset:HTMLButtonElement;
  private target?:ModelChatTarget;
  private loading?:AbortController;
  private previous='';
  private valid=true;
  constructor(private host:HTMLElement,private read:ReadEffort|undefined,private changed:()=>void){
    host.innerHTML='<label hidden>思考强度<select aria-label="思考强度"></select></label><button type="button" hidden>读取思考强度</button><small role="status"></small><button type="button" data-effort-reset hidden>改用服务默认</button>';
    this.select=host.querySelector('select')!;
    this.button=host.querySelector('button')!;
    this.info=host.querySelector('small')!;
    this.reset=host.querySelector('[data-effort-reset]')!;
    this.reset.onclick=()=>{
      if(this.loading||this.reset.hidden)return;
      this.previous='';this.paint(undefined,'将使用服务默认设置。');
    };
    this.button.onclick=()=>void this.refresh();
    this.select.onchange=()=>{this.previous=this.select.value;this.valid=true;this.info.textContent='';this.changed();};
  }
  selectionFor(identity:string){return this.target?.identity===identity?this.previous:undefined;}
  get ready(){return this.valid&&(!this.loading||!this.previous);}
  get value(){return this.valid?this.previous:'';}
  set(target?:ModelChatTarget,options?:ReasoningOptions,effort='',explicit=false){
    this.cancel();this.target=target;this.previous=effort;
    const api=target?.kind==='api'&&!!this.read&&!options;
    this.button.hidden=!api;this.button.disabled=false;
    // A previously verified preference can be displayed without contacting a
    // provider on mount. The Bridge rechecks it before dispatch.
    if(api&&effort&&!explicit){this.paint(undefined,'上次选择「'+effortLabel(effort)+'」，发送前会核对。',true);return;}
    this.paint(options,!api&&target&&this.read===undefined?'当前模型没有可调整的思考强度。':'');
    if(api&&explicit)void this.refresh();
  }
  private paint(options?:ReasoningOptions,message='',saved=false){
    const values=options?.efforts??[],preferred=options?.defaultEffort;
    this.reset.hidden=!!values.length||!this.previous;
    if(!values.length){
      this.valid=!this.previous||saved;
      this.select.replaceChildren();this.select.parentElement!.hidden=true;
      this.info.textContent=this.valid?message:'上次选择的思考强度不可用，请重新读取或改用服务默认。';
      this.host.hidden=this.button.hidden&&!this.info.textContent&&this.reset.hidden;
      this.changed();return;
    }
    const choices=[{value:'',label:preferred?'服务默认（'+effortLabel(preferred)+'）':'服务默认'},...values.map(value=>({value,label:effortLabel(value)}))];
    const unknown=!!this.previous&&!values.includes(this.previous);
    this.valid=!unknown;
    if(unknown)choices.unshift({value:'?',label:'请重新选择'});
    setChoices(this.select,choices,unknown?'?':this.previous);
    if(unknown)this.select.options[0].disabled=true;
    this.select.parentElement!.hidden=false;
    this.info.textContent=unknown?'之前的思考强度暂不可用，请重新读取或选择服务默认。':'';
    this.host.hidden=false;
    this.changed();
  }
  private async refresh(){
    const target=this.target;
    if(!target||!this.read||this.loading)return;
    const request=this.loading=new AbortController();
    this.button.disabled=true;this.select.disabled=true;this.reset.disabled=true;
    this.paint(undefined,'正在读取思考强度…',true);
    try{
      const result=await this.read(target,request.signal);
      if(request.signal.aborted)return;
      this.paint(result,result?.efforts.length?'':'服务未声明可选档位，将使用服务默认设置。');
    }catch{
      if(!request.signal.aborted)this.paint(undefined,'读取失败，可重试或使用服务默认设置。');
    }finally{
      if(this.loading===request){this.loading=undefined;this.button.disabled=false;this.select.disabled=false;this.reset.disabled=false;this.changed();}
    }
  }
  cancel(){this.loading?.abort();this.loading=undefined;this.select.disabled=false;this.reset.disabled=false;}
}
