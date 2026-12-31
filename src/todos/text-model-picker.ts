import {ModelPicker,modelDisplay,type ModelRow} from '../model-chat/model-picker.ts';
import {CodexConnection} from '../model-chat/subscription.ts';
import {choiceDisplay,type TodoAssistant,type AiChoice} from './assistant.ts';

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
    if(!meta&&choice.kind==='api')return {key,name:choice.label,origin:'API · 请核对额度',group:'API 连接'};
    return {key,...modelDisplay(choice.kind,meta?.model??choice.label,meta?.label??'',meta?.billing)};
  };
  let value:AiChoice|undefined,blocked:AiChoice|undefined;
  const same=(a:AiChoice,b:AiChoice)=>a.kind===b.kind&&a.key===b.key&&a.label===b.label;
  function set(choice?:AiChoice){
    manage.hidden=true;connect.hide();picker.close(false);
    value=choice;
    picker.set(choice&&{...display(choice),unavailable:!!blocked&&same(choice,blocked)});
  }
  function invalidate(){
    if(!value||blocked&&same(value,blocked))return;
    blocked=value;
    picker.set({...display(value),unavailable:true});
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
          const saved=value,live=list.find(c=>same(c,saved));
          const prior=choiceDisplay.get(saved);
          // A catalog refresh is never permission to replace the selection.
          if(!live||prior&&prior.billing!==choiceDisplay.get(live)?.billing)invalidate();
          else if(!blocked||!same(saved,blocked)){value=live;picker.set(display(live));}
        }
        for(const item of list)if(item.kind===kind)rows.push({...display(item),choose(){
          blocked=undefined;set(item);change(item);
        }});
      }catch{
        failed=true;
        if(!signal.aborted&&value?.kind===kind)invalidate();
      }
      if(!signal.aborted)show(rows,failed?'部分连接未能读取，请检查连接。':'',--pending>0);
    }));
  },()=>{manage.hidden=false;connect.show();});
  const unavailable=()=>!!value&&!!blocked&&same(value,blocked);
  return {set,unavailable,selected:()=>unavailable()?undefined:value,dispose:()=>{connect.hide();picker.dispose();host.replaceChildren();}};
}
