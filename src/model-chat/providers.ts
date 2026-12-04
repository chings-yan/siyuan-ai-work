import {markPluginRoot} from '../plugin-identity.ts';
import {ReaderProviderEditor} from '../reader/provider-editor.ts';
import {ReaderModelApiSettingsSession} from '../reader/model-api-settings-session.ts';
import {trapDialogKey} from '../work/dialog-focus.ts';

export function openModelChatProviders(opener:HTMLElement,pluginName:string,
 config:()=>{bridgeUrl:string;capabilityToken?:string},onClose:(changed:boolean)=>void,pair:()=>void){
 const doc=opener.ownerDocument,root=doc.createElement('div');
 markPluginRoot(root,pluginName);root.className='reader-generation-overlay';root.dataset.modelChatProviders='';
 root.innerHTML=`<section class="reader-generation-dialog" role="dialog" aria-modal="true" aria-label="模型服务商">
  <header><h2>模型服务商</h2><button type="button" data-close>关闭</button></header>
  <div class="reader-generation-body" data-editor></div><footer class="reader-generation-footer"><button type="button" data-pair>本机 Bridge 配对</button></footer></section>`;
 doc.body.append(root);
 const session=new ReaderModelApiSettingsSession(config), area=root.querySelector<HTMLElement>('[data-editor]')!;
 let disposed=false,changed=false;
 function close(){if(disposed)return;disposed=true;session.close();editor.hide();root.remove();if(opener.isConnected)opener.focus();onClose(changed);}
 const editor=new ReaderProviderEditor(area,session,()=>!disposed&&root.isConnected,()=>{},()=>{changed=true;},close);
 area.querySelector<HTMLButtonElement>('[data-reader-provider-back]')!.hidden=true;
 root.querySelector<HTMLButtonElement>('[data-close]')!.onclick=close;
 root.querySelector<HTMLButtonElement>('[data-pair]')!.onclick=()=>{close();pair();};
 root.addEventListener('keydown',event=>{if(!event.isComposing)trapDialogKey(event,root,false,close);});
 editor.open();void editor.reload();return {close};
}
