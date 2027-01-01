import {ModelPicker,modelDisplay,type ModelRow} from '../model-chat/model-picker.ts';
import {CodexConnection} from '../model-chat/subscription.ts';
import {choiceDisplay,confirmedChoice,sameChoice,type TodoAssistant,type AiChoice} from './assistant.ts';

export function textModelPicker(host:HTMLElement,label:string,assistant:TodoAssistant,change:(next?:AiChoice)=>void){
  const doc=host.ownerDocument,field=doc.createElement('div'),manage=doc.createElement('div');
  const subscription=doc.createElement('div');
  const guide=doc.createElement('p');
  guide.textContent='管理其他连接请打开「设置 → 模型与连接 → 订阅与连接」。';
  manage.append(guide,subscription);manage.hidden=true;host.append(field,manage);
  const connect=new CodexConnection(subscription,assistant,()=>{manage.hidden=true;picker.open();});
  const display=(choice:AiChoice)=>{
    const meta=choiceDisplay.get(choice);
    const key=choice.kind+':'+choice.key;
    const billing=choice.billing==='unspecified'?undefined:choice.billing;
    const row=modelDisplay(choice.kind,meta?.model??choice.label,meta?.label??'API',billing);
    if(!meta&&!billing&&choice.kind==='api')row.origin='API · 请核对额度';
    return {key,...row};
  };
  let value:AiChoice|undefined,blocked:AiChoice|undefined;
  const unavailable=()=>!!value&&(!confirmedChoice(value)||!!blocked&&sameChoice(value,blocked));
  const redraw=()=>picker.set(value&&{...display(value),...unavailable()&&{
    key:'',warning:'原选择不可用，请核对额度来源并重新选择模型。'
  }});
  function set(choice?:AiChoice){
    manage.hidden=true;connect.hide();picker.close(false);
    value=choice;
    redraw();
  }
  function invalidate(){
    if(!value||unavailable())return;
    blocked=value;
    redraw();
    change(undefined);
  }
  const picker=new ModelPicker(field,label,async(signal,show)=>{
    const rows:ModelRow[]=[];
    let pending=2,failed=false;
    await Promise.all((['api','codex'] as const).map(async kind=>{
      try{
        const list=await assistant.catalog(kind,signal);
        if(signal.aborted)return;
        if(value?.kind===kind){
          const saved=value,live=list.find(c=>sameChoice(c,saved));
          // A catalog refresh is never permission to replace the selection.
          if(!live)invalidate();
          else if(!unavailable())picker.set(display(live));
        }
        for(const item of list)if(item.kind===kind)rows.push({...display(item),choose(){
          blocked=undefined;
          const next:AiChoice=item.billing===undefined?{...item,billing:'unspecified'}:item;
          set(next);change(next);
        }});
      }catch{
        failed=true;
        if(!signal.aborted&&value?.kind===kind)invalidate();
      }
      if(!signal.aborted)show(rows,failed?'部分连接未能读取，请检查连接。':'',--pending>0);
    }));
  },()=>{manage.hidden=false;connect.show();});
  return {set,invalidate,unavailable,selected:()=>unavailable()?undefined:value,dispose:()=>{connect.hide();picker.dispose();host.replaceChildren();}};
}
