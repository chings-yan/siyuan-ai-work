import type {ReviewGenerationPhase} from './review-types.ts';

type Phase=ReviewGenerationPhase|'pending'|'inspect';
const stages=['核验模型','准备资料','等待结果','核对题卡'];
const stageIndex:Record<Phase,number>={model:0,material:1,request:2,validate:3,pending:2,inspect:2};
const titles:Record<Phase,string>={model:'正在核验阅读模型',material:'正在准备资料',request:'等待模型返回',validate:'正在核对题卡与原文依据',pending:'结果尚未确认',inspect:'正在核对原请求的结果'};

/** A clock for this view, never an invented remote job status or completion percentage. */
export class ReviewGenerationProgress {
  readonly element:HTMLElement;
  private readonly title:HTMLElement;
  private readonly elapsed:HTMLElement;
  private readonly checks:HTMLElement;
  private readonly hint:HTMLElement;
  private readonly steps:HTMLElement[];
  private timer?:ReturnType<typeof setInterval>;
  private since?:number;
  private origin:'generation'|'observation'='observation';
  private phase:Phase='model';
  private count=0;
  private next?:number;
  constructor(doc:Document){
    const el=(tag:string,name:string,text='')=>{const node=doc.createElement(tag);node.dataset['readerReviewGeneration'+name]='';node.textContent=text;return node;};
    this.element=el('section','');this.element.setAttribute('aria-label','出题进度');this.element.hidden=true;
    const header=el('div','Header');this.title=el('strong','Stage');this.title.setAttribute('role','status');
    this.elapsed=el('span','Elapsed');this.elapsed.setAttribute('aria-live','off');header.append(this.title,this.elapsed);
    const list=el('ol','Steps');this.steps=stages.map(text=>el('li','Step',text));list.append(...this.steps);
    this.hint=el('p','Hint');this.checks=el('p','Checks');this.checks.setAttribute('aria-live','off');
    this.element.append(header,list,this.hint,this.checks);
  }
  begin(){this.since=Date.now();this.origin='generation';this.count=0;this.show('model');}
  show(phase:Phase,checks=this.count,next?:number){
    this.since??=Date.now();this.phase=phase;this.count=checks;this.next=next;this.element.hidden=false;
    this.title.textContent=titles[phase];this.element.dataset.phase=phase;
    for(const [i,step] of this.steps.entries()){step.dataset.state=i<stageIndex[phase]?'done':i===stageIndex[phase]?'current':'waiting';if(i===stageIndex[phase])step.setAttribute('aria-current','step');else step.removeAttribute('aria-current');}
    this.hint.textContent=phase==='request'?'请求已发送。服务尚未提供生成百分比，收到结果后会核对题卡。':phase==='pending'?'尚无可用题卡，无法确认服务端是否仍在生成。核对原请求不会重新出题。':phase==='inspect'?'只查询这次请求的结果，不发送新的出题请求。':phase==='material'?'读取本次授权的原文与笔记范围。':phase==='validate'?'检查题目、答案和引用后，再开放复习。':'确认本次使用的接入与模型。';
    this.tick();clearInterval(this.timer);this.timer=setInterval(()=>this.tick(),1000);
  }
  private tick(){
    const seconds=Math.max(0,Math.floor((Date.now()-(this.since??Date.now()))/1000));
    this.elapsed.textContent=(this.origin==='generation'?'本次等待 ':'本次查看 ')+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    this.checks.hidden=this.phase!=='pending'&&this.phase!=='inspect';
    this.checks.textContent='已核对 '+this.count+' 次'+(this.phase==='inspect'?' · 核对中':this.next!==undefined?' · '+Math.max(0,Math.ceil((this.next-Date.now())/1000))+' 秒后自动核对':' · 自动核对已暂停，可手动核对');
  }
  hide(){this.element.hidden=true;clearInterval(this.timer);this.timer=undefined;}
  dispose(){this.hide();this.element.remove();}
}
