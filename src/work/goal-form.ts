import {askDecision} from '../decision.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import type { WorkCreator } from './create.ts';

const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const errorText=(error:unknown)=>error instanceof Error?error.message:String(error);
type Draft={workId:string;title:string;goal:string;pending:boolean;attempted:boolean;busy:boolean;done:boolean;error:string;notice:string};

/** A later Goal is an explicit write; pending attempts are reconciled without another native write. */
export class WorkGoalForm {
  private element?:HTMLElement;
  private draft?:Draft;
  constructor(private readonly creator:Pick<WorkCreator,'goalPending'|'addGoal'>,private readonly onComplete:()=>Promise<void>,private readonly pluginName?:string,private readonly openDocument?:(id:string)=>Promise<void>){}
  async open(workId:string,title:string,currentGoal=''):Promise<void>{
    if(this.element){this.element.querySelector<HTMLElement>('button')?.focus();return;}
    const draft:Draft={workId,title,goal:currentGoal,pending:false,attempted:false,busy:true,done:false,error:'',notice:''};
    this.draft=draft;this.element=document.createElement('div');markPluginRoot(this.element,this.pluginName);this.element.className='sac-create-overlay';
    this.element.addEventListener('click',event=>{void this.click(event);});
    this.element.addEventListener('input',event=>{const target=event.target as HTMLTextAreaElement;if(this.draft===draft&&target.name==='goal'&&!draft.pending)draft.goal=target.value;});
    document.body.appendChild(this.element);this.render();
    try{
      const pending=await this.creator.goalPending(workId);
      if(this.draft!==draft)return;
      if(pending){
        const value=JSON.parse(pending.details) as {version?:number;goal?:unknown;attempted?:unknown};
        if(value.version!==1||typeof value.goal!=='string'||typeof value.attempted!=='boolean')throw new Error('上次的目标记录无法识别，请打开主文档核对');
        draft.pending=true;draft.goal=value.goal;draft.attempted=value.attempted;
        draft.notice=value.attempted?'上次添加目标的结果还未确认。核对时只读取主文档，不会重复添加。':'上次添加目标未完成。核对时只读取主文档，不会重复添加。';
      }else if(currentGoal){draft.done=true;draft.notice='如需修改，请在工作区主文档中编辑「目标」。';}
    }catch(error){if(this.draft===draft)draft.error=`目标记录读取失败：${errorText(error)}`;}
    if(this.draft===draft){draft.busy=false;this.render();}
  }
  dispose():void{this.element?.remove();this.element=undefined;this.draft=undefined;}
  private async click(event:Event):Promise<void>{
    const button=(event.target as Element).closest<HTMLButtonElement>('[data-goal-action]'),draft=this.draft;
    if(!button||!draft||draft.busy||!this.element?.contains(button))return;
    if(button.dataset.goalAction==='close'){this.dispose();return;}
    if(button.dataset.goalAction==='edit'&&draft.done&&draft.goal&&this.openDocument){
      draft.busy=true;draft.error='';this.render();
      try{
        await this.openDocument(draft.workId);
        if(this.draft===draft)this.dispose();
      }catch(error){
        if(this.draft===draft){draft.busy=false;draft.error='无法打开主文档：'+errorText(error);this.render();}
      }
      return;
    }
    if(button.dataset.goalAction!=='submit'||draft.done||draft.error.startsWith('目标记录读取失败'))return;
    const goal=draft.goal.trim();if(!goal){draft.error='请填写要添加的目标';this.render();return;}
    if(!draft.pending){
      draft.busy=true;
      try{
        const accepted=await askDecision(button,{title:'添加工作目标',accept:'添加目标',
          message:`将以下目标添加到「${draft.title}」的主文档顶部？原有内容和关联都会保留。\n\n${goal}`});
        if(!accepted||this.draft!==draft||!button.isConnected||draft.goal.trim()!==goal)return;
      }finally{draft.busy=false;}
    }
    draft.busy=true;draft.error='';draft.notice='';this.render();
    try{
      const result=await this.creator.addGoal(draft.workId,goal,true);
      if(this.draft!==draft)return;
      draft.notice=result.message;
      if(result.kind==='complete'){draft.done=true;await this.onComplete();}
      else{
        const pending=await this.creator.goalPending(draft.workId);
        if(this.draft!==draft)return;
        if(pending){const value=JSON.parse(pending.details) as {attempted?:boolean};draft.pending=true;draft.attempted=value.attempted===true;}
      }
    }catch(error){if(this.draft===draft)draft.error=errorText(error);}
    finally{if(this.draft===draft){draft.busy=false;this.render();}}
  }
  private render():void{
    const d=this.draft,e=this.element;if(!d||!e)return;
    e.innerHTML=`<section class="sac-create-form" role="dialog" aria-modal="true" aria-label="工作目标">
      <header><h2>工作目标</h2><button type="button" data-goal-action="close" ${d.busy?'disabled':''}>关闭</button></header>
      <p>${esc(d.title)}</p>
      ${d.notice?`<p role="status">${esc(d.notice)}</p>`:''}${d.error?`<p role="alert">${esc(d.error)}</p>`:''}
      ${d.done&&d.goal?`<p>当前目标：${esc(d.goal)}</p>`:''}
      ${d.done&&d.goal&&this.openDocument?`<button type="button" data-goal-action="edit" ${d.busy?'disabled':''}>${d.busy?'正在打开…':'在主文档中编辑'}</button>`:''}
      ${!d.done?`<label>目标内容<textarea name="goal" rows="3" ${d.pending?'readonly':''} ${d.busy?'disabled':''}>${esc(d.goal)}</textarea></label><button type="button" data-goal-action="submit" ${d.busy||d.error.startsWith('目标记录读取失败')?'disabled':''}>${d.attempted||d.pending?'核对上次结果':'添加目标'}</button>`:''}
      <details><summary>查看主文档 ID</summary><code>${esc(d.workId)}</code></details>
    </section>`;
  }
}
