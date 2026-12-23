import type {ModelChatScope} from './contracts.ts';

type Mounted={dispose():void};
const same=(a:ModelChatScope|null,b:ModelChatScope|null)=>a?.kind===b?.kind&&a?.id===b?.id;

/** The model composer is owned by the foreground work or document. No hidden Hermes composer is reused. */
export class DockModelChat {
 private readonly area:HTMLElement;
 private view?:{scope:ModelChatScope;panel:Mounted};
 private disposed=false;
 constructor(private shell:HTMLElement,private resolve:()=>ModelChatScope|null,
    private mount:(host:HTMLElement,scope:ModelChatScope,current:()=>boolean)=>Mounted){
  this.area=shell.querySelector<HTMLElement>('[data-dock-model-chat]')!;
 }
 sync(){
  if(this.disposed)return;
  const visible=!this.shell.hidden&&this.shell.dataset.dockView==='model-chat';
  this.area.hidden=!visible;
  for(const button of this.shell.querySelectorAll<HTMLButtonElement>('[data-model-route]')){
   const selected=button.dataset.modelRoute===(visible?'model':'hermes');
   button.setAttribute('aria-pressed',String(selected));
  }
  const scope=visible?this.resolve():null;
  if(this.view&&same(this.view.scope,scope))return;
  if(this.view){this.view.panel.dispose();this.view=undefined;this.area.replaceChildren();}
  if(!scope){
   const hint=visible?'打开一篇思源文档或进入一个工作区，即可开始模型对话。':'';
   if(this.area.textContent!==hint)this.area.textContent=hint;
   return;
  }
  const host=this.area.ownerDocument.createElement('div');this.area.replaceChildren(host);
  const current=()=>!this.disposed&&host.isConnected&&!this.shell.hidden&&this.shell.dataset.dockView==='model-chat'&&same(scope,this.resolve());
  this.view={scope,panel:this.mount(host,scope,current)};
 }
 dispose(){this.disposed=true;this.view?.panel.dispose();this.view=undefined;this.area.replaceChildren();}
}
