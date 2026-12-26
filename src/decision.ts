import {trapDialogKey} from './work/dialog-focus.ts';

export type Decision={
 title:string;message:string;accept:string;cancel?:string;danger?:boolean;
};

const active=new WeakMap<Document,()=>void>();
export function cancelDecision(doc:Document){active.get(doc)?.();}
const css=`
dialog[data-decision]{
 --ink:var(--b3-theme-on-background,#242428);--paper:var(--b3-theme-background,#fff);
 --accent:var(--b3-theme-primary,#2866df);
 --wash:color-mix(in srgb,var(--ink) 7%,var(--paper));
 color:var(--ink);background:var(--paper);position:fixed;inset:0;margin:auto;box-sizing:border-box;
 padding:21px 22px 17px;border:1px solid color-mix(in srgb,var(--ink) 10%,transparent);border-radius:16px;
 box-shadow:0 18px 64px #0002,0 2px 12px #0001;width:min(390px,calc(100vw - 28px));max-height:calc(100vh - 28px);
 overflow:auto;font:inherit;text-align:start;overscroll-behavior:contain;
}
dialog[data-decision]::backdrop{background:color-mix(in srgb,var(--b3-mask-background,#12141a66) 64%,transparent)}
dialog[data-decision] h2{font:inherit;font-size:17px;font-weight:650;line-height:1.4;margin:0;letter-spacing:0;color:inherit}
dialog[data-decision] p{font-size:14px;line-height:1.65;margin:8px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;color:color-mix(in srgb,var(--ink) 80%,var(--paper))}
dialog[data-decision] footer{display:flex;flex-wrap:wrap;gap:9px;justify-content:flex-end;margin-top:19px}
dialog[data-decision] button{appearance:none;cursor:pointer;min-height:33px;min-width:74px;font:inherit;font-size:14px;line-height:1.4;border-radius:9px;border:0;padding:6px 15px;background:var(--wash);color:inherit;box-shadow:none}
dialog[data-decision] button:hover{filter:brightness(.94)}
dialog[data-decision] [data-decision-accept]{background:var(--accent);color:var(--b3-theme-on-primary,white);font-weight:550}
dialog[data-decision][data-danger] [data-decision-accept]{background:var(--b3-theme-error,#c63532);color:var(--b3-theme-on-error,white)}
dialog[data-decision] :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
dialog[data-decision] textarea{display:block;width:100%;box-sizing:border-box;margin:14px 0 0;padding:10px 12px;min-height:90px;height:min(26vh,180px);resize:vertical;color:inherit;background:var(--wash);border:0;border-radius:8px;font:inherit;line-height:1.6}
`;
let seq=0;
// true/false are the two explicit choices. A disappearing owner, Escape,
// unload, or an already open decision cancels the entire operation.
function present(anchor:HTMLElement,options:Decision,initial?:string):Promise<string|false|null>{
 const doc=anchor.ownerDocument;
 const valid=()=>anchor.isConnected&&!anchor.closest('[hidden],[aria-hidden=true],.fn__none,dialog:not([open])');
 if(active.has(doc)||!valid())return Promise.resolve(null);
 const dialog=doc.createElement('dialog');
 const id='sac-decision-'+(++seq);
 dialog.setAttribute('data-decision','');
 dialog.toggleAttribute('data-danger',!!options.danger);
 dialog.setAttribute('aria-labelledby',id);
 dialog.setAttribute('aria-describedby',id+'-details');
 dialog.innerHTML='<style></style><h2></h2><p data-decision-message></p><footer><button type="button" data-decision-cancel></button><button type="button" data-decision-accept></button></footer>';
 dialog.querySelector('style')!.textContent=css;
 const title=dialog.querySelector('h2')!,message=dialog.querySelector('p')!;
 title.id=id;title.textContent=options.title;
 message.id=id+'-details';message.textContent=options.message;
 const cancel=dialog.querySelector<HTMLButtonElement>('[data-decision-cancel]')!;
 const accept=dialog.querySelector<HTMLButtonElement>('[data-decision-accept]')!;
 cancel.textContent=options.cancel??'取消';accept.textContent=options.accept;
 const field=initial===undefined?undefined:doc.createElement('textarea');
 if(field){
  field.setAttribute('data-decision-input','');field.setAttribute('aria-labelledby',id);
  field.value=initial!;message.after(field);
 }
 const prior=doc.activeElement as HTMLElement|null;
 return new Promise(resolve=>{
  const observer=new doc.defaultView!.MutationObserver(()=>{
   if(!valid()||!dialog.isConnected||!dialog.open)abort();
  });
  function finish(value:string|false|null){
   if(active.get(doc)!==abort)return;
   active.delete(doc);observer.disconnect();
   const current=valid()&&dialog.isConnected&&dialog.open;
   dialog.onkeydown=dialog.onclose=dialog.oncancel=null;
   accept.onclick=cancel.onclick=null;
   if(dialog.open)dialog.close?.();
   dialog.remove();
   if(current&&prior?.isConnected&&prior!==doc.body)prior.focus?.({preventScroll:true});
   resolve(current?value:null);
  }
  function abort(){finish(null);}
  active.set(doc,abort);
  cancel.onclick=()=>finish(false);
  accept.onclick=()=>finish(field?.value??'');
  dialog.oncancel=e=>{e.preventDefault();abort();};
  dialog.onclose=abort;
  dialog.onkeydown=e=>{
   e.stopPropagation();
   if(!e.isComposing&&e.keyCode!==229)trapDialogKey(e,dialog,false,abort);
  };
  doc.body.append(dialog);
  // Observe only the owning ancestor chain, never editor subtrees.
  for(let node:HTMLElement|null=anchor;node;node=node.parentElement)
   observer.observe(node,{childList:true,attributes:true,attributeFilter:['hidden','aria-hidden','open','class']});
  observer.observe(dialog,{attributes:true,attributeFilter:['open']});
  try{
   if(dialog.showModal)dialog.showModal();else dialog.open=true;
   (field??cancel).focus({preventScroll:true});
  }catch{abort();}
 });
}
export async function chooseDecision(anchor:HTMLElement,options:Decision){
 const choice=await present(anchor,options);
 return choice===null?null:choice!==false;
}
export async function askDecision(anchor:HTMLElement,options:Decision){
 return (await chooseDecision(anchor,options))===true;
}
export async function editDecision(anchor:HTMLElement,options:Decision,value:string){
 const result=await present(anchor,options,value);
 return result===false?'':result;
}
