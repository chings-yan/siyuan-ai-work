import {mountModelDialog} from '../reader/generation-settings-styles.ts';
import {ReaderProviderEditor} from '../reader/provider-editor.ts';
import {ReaderModelApiSettingsSession} from '../reader/model-api-settings-session.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';
import {hermesConnectionLabel,pairActionLabel} from '../work/destinations.ts';

export function openModelChatProviders(opener:HTMLElement,pluginName:string,
 config:()=>{bridgeUrl:string;capabilityToken?:string},onClose:(changed:boolean,openingCodex?:boolean)=>void,pair:()=>void,useCodex?:()=>void){
 const doc=opener.ownerDocument,root=doc.createElement('div');
 root.dataset.modelChatProviders='';
 root.innerHTML=`<section class="reader-generation-dialog" role="dialog" aria-modal="true" aria-label="模型服务商">
  <header><h2>模型服务商</h2><button type="button" data-close>关闭</button></header>
  <div class="reader-generation-body" data-editor></div>
  <footer class="reader-generation-footer"><span>供模型对话和阅读模型使用</span>
   <button type="button" data-pair aria-haspopup="dialog">${config().capabilityToken?hermesConnectionLabel:pairActionLabel}</button></footer></section>`;
 const unmount=mountModelDialog(root,pluginName);
 const session=new ReaderModelApiSettingsSession(config),area=root.querySelector<HTMLElement>('[data-editor]')!;
 const dismiss=root.querySelector<HTMLButtonElement>('[data-close]')!;
 let disposed=false,changed=false,openingCodex=false;
 function close(){
  if(disposed)return;
  disposed=true;session.close();editor.hide();unmount();
  if(opener.isConnected)opener.focus({preventScroll:true});
  onClose(changed,openingCodex);
 }
 const editor=new ReaderProviderEditor(area,session,()=>!disposed&&root.isConnected,()=>{},()=>{changed=true;},close,
   useCodex?()=>{if(!disposed&&opener.isConnected){openingCodex=true;close();useCodex();}}:undefined);
 area.querySelector<HTMLButtonElement>('[data-reader-provider-back]')!.hidden=true;
 area.querySelector<HTMLButtonElement>('[data-reader-provider-add]')!.classList.add('reader-generation-primary');
 dismiss.onclick=close;
 root.querySelector<HTMLButtonElement>('[data-pair]')!.onclick=()=>{if(!disposed){close();pair();}};
 root.addEventListener('keydown',event=>{
  if(!event.isComposing&&!event.defaultPrevented)trapDialogKey(event,root,false,()=>editor.escape());
 });
 editor.open();dismiss.focus({preventScroll:true});void editor.reload();
 return {close};
}
