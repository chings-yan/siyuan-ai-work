import {connectionFailureMessage} from '../status.ts';
import {interruptedRead} from '../transport.ts';
import {BridgeError} from '../bridge.ts';
import {connectionAdvice,connectionLabel} from '../work/connection-settings.ts';
import type {ReaderAiConnectionCatalog,ReaderAiConnectionChoice,ReaderAiService} from './ai-service.ts';

interface Options {
 root:HTMLElement;
 workId:string;
 service:ReaderAiService;
 changed:(reloadSessions?:boolean)=>void;
 isVisible?:()=>boolean;
 openConnectionSettings?:(source:HTMLElement)=>void;
}

function sameTarget(a:ReaderAiConnectionChoice,b:ReaderAiConnectionChoice) {
 return a.id===b.id&&a.kind===b.kind&&a.installId===b.installId&&a.profile===b.profile&&a.pairingNamespace===b.pairingNamespace;
}
function serviceAdvice(row:ReaderAiConnectionCatalog['unavailable'][number]):string {
 if(row.kind==='legacy-api')return '旧会话服务只支持关联已有聊天。新建聊天需要 Hermes 服务或 Studio。';
 if(row.kind==='studio'&&row.state==='auth_failed')return 'Hermes Studio 拒绝了思源助手的应用授权。请在 Studio 的「应用连接」核对原授权。';
 if(!['offline','auth_missing','auth_failed','configured','connected','incompatible','install_changed','install_mismatch'].includes(row.state))
  return connectionLabel(row)+'的状态尚未核实。';
 return connectionLabel(row)+' · '+connectionAdvice(row);
}
function readError(error:unknown) {
 if(error instanceof BridgeError){
  if(error.code==='origin_denied')return 'Bridge 拒绝了当前思源来源。请在「全局设置 → Hermes 连接」中核对。';
  if(error.status===401||error.status===403)return 'Bridge 配对凭证未通过。请在「全局设置 → Hermes 连接」中核对现有配对。';
 }
 if(interruptedRead(error))return connectionFailureMessage(error);
 if(error instanceof TypeError)return '未能连接本机 Bridge。请检查原 Bridge 是否正在运行。';
 return error instanceof Error?error.message:'未能读取本机 Bridge 连接列表。';
}

/** Rechecks only the authenticated catalog. Signing grants and retrying chat writes are separate operations. */
export class ReaderChatConnections {
 private readonly select:HTMLSelectElement;
 private readonly refreshButton:HTMLButtonElement;
 private readonly status:HTMLElement;
 private readonly settings:HTMLButtonElement;
 private readonly win:Window;
 private choices:ReaderAiConnectionChoice[]=[];
 private preferred?:ReaderAiConnectionChoice;
 private explicit=false;
 private timer?:number;
 private retries=0;
 private wasVisible=false;
 private disposed=false;
 private checking=false;
 private recheck=false;

 constructor(private readonly options:Options) {
  const {root}=options;
  this.win=root.ownerDocument.defaultView!;
  this.select=root.querySelector('[data-reader-ai-connection]')!;
  this.refreshButton=root.querySelector('[data-reader-ai-refresh]')!;
  this.status=root.querySelector('[data-reader-ai-connection-status]')!;
  this.settings=root.querySelector('[data-reader-ai-settings]')!;
  this.refreshButton.onclick=()=>void this.refresh(true);
  this.settings.onclick=()=>options.openConnectionSettings?.(this.settings);
  this.select.onchange=()=>{
   const choice=this.selected;
   if(choice){this.explicit=true;this.preferred=choice;this.clearTimer();this.retries=0;this.notice('');}
   options.changed();
  };
  this.win.addEventListener('focus',this.onFocus);
  root.ownerDocument.addEventListener('visibilitychange',this.visibilityChanged);
 }
 get selected(){return this.choices.find(c=>c.id===this.select.value);}
 get isChecking(){return this.checking;}
 get canCreate(){return !this.checking&&!!this.selected;}
 private visible(){const {root,isVisible}=this.options;return !this.disposed&&root.isConnected&&!root.ownerDocument.hidden&&!root.hidden&&(isVisible?.()??true);}
 private onFocus=()=>{if(this.visible())void this.refresh();};
 visibilityChanged=()=>{
  const visible=this.visible();
  if(visible===this.wasVisible)return;
  this.wasVisible=visible;this.clearTimer();
  if(visible){
   this.retries=0;
   // A hidden panel can return with a different pairing before this read
   // settles. Coalesce such returns into one fresh check, without ever
   // enabling the previous connection or overlapping catalog requests.
   if(this.checking)this.recheck=true;
   else void this.refresh();
  }
 };
 private clearTimer(){this.win.clearTimeout(this.timer);this.timer=undefined;}
 private notice(message:string){
  if(this.status.textContent!==message)this.status.textContent=message;
  this.status.parentElement!.hidden=!message;
  this.settings.hidden=!message||!this.options.openConnectionSettings;
 }
 private apply(catalog:ReaderAiConnectionCatalog){
  // Keep the selected identity stable during focus checks. An in-progress
  // directory read must not be restarted just because focus returned.
  this.choices=catalog.choices.map(c=>this.choices.find(old=>sameTarget(old,c)&&old.displayName===c.displayName)??c);
  const previous=this.preferred;
  const local=this.choices.find(c=>c.id==='hermes-local'&&c.kind==='serve'&&c.profile==='default'&&c.installId);
  const lostStudio=!this.explicit&&previous?.kind==='studio'&&previous.pairingNamespace===local?.pairingNamespace&&
    catalog.unavailable.some(row=>row.id===previous.id&&row.kind==='studio'&&row.state==='offline');
  // The initial route follows the Workbench only when the complete identity
  // matches. An explicit selection or a changed pairing keeps its own guard.
  const dock=this.options.service.preferredConnection?.(this.choices);
  const shared=dock&&this.choices.find(c=>c.id===dock.id&&c.kind===dock.kind&&c.profile===dock.profile&&c.installId===dock.installId);
  const choice=previous?this.choices.find(c=>sameTarget(c,previous))??(lostStudio?local:undefined):shared??local??this.choices[0];
  const doc=this.select.ownerDocument;
  const items=this.choices.map(c=>{const o=doc.createElement('option');o.value=c.id;o.textContent=c.displayName+' · '+c.profile;return o;});
  if(!choice){
   const prompt=doc.createElement('option');prompt.value='';prompt.disabled=true;
   prompt.textContent=items.length?'请选择 Hermes 连接':'暂无已就绪连接';items.unshift(prompt);
  }
  this.select.replaceChildren(...items);this.select.value=choice?.id??'';
  if(choice){this.preferred=choice;this.notice('');return;}
  const matching=previous?catalog.unavailable.filter(row=>row.id===previous.id):[];
  const supported=catalog.unavailable.filter(row=>row.kind!=='legacy-api');
  if(previous&&!matching.length){this.notice('未找到原连接的身份或配对，请核对后选择新会话连接。');return;}
  const rows=matching.length?matching:supported.length?supported:catalog.unavailable;
  this.notice(rows.map(serviceAdvice).join('\n')||'Bridge 已响应，尚未列出可新建聊天的 Hermes 服务。');
 }
 private refreshLabel='刷新连接';
 showDirectory(show:boolean){
  this.refreshLabel=show?'刷新列表':'刷新连接';
  this.refreshButton.title=show?'重新读取连接和已有会话':'检查 Hermes 连接';
  if(!this.checking)this.refreshButton.textContent=this.refreshLabel;
 }
 async refresh(reloadSessions=false){
  if(this.checking||!this.visible())return;
  if(reloadSessions)this.retries=0;
  this.clearTimer();this.checking=true;this.refreshButton.textContent='检查中…';this.refreshButton.disabled=true;this.select.disabled=true;
  this.options.changed();
  let retryable=true;
  try{
   const catalog=await this.options.service.connectionCatalog(this.options.workId);
   if(this.disposed||this.recheck)return;
   this.apply(catalog);
   const pending=this.preferred?catalog.unavailable.filter(c=>c.id===this.preferred!.id):catalog.unavailable;
   retryable=pending.some(c=>c.kind!=='legacy-api'&&c.state==='offline'&&
    !['authorization','profile_mismatch','protocol','gateway_elevated','gateway_other_session'].includes(c.localIssue??''));
  }catch(error){
   if(this.disposed||this.recheck)return;
   // An empty startup pairing may become available when desktop setup
   // finishes. A rejected pairing needs an explicit or foreground check.
   retryable=!(error instanceof BridgeError)||[408,429,502,503,504].includes(error.status);
   this.choices=[];
   const option=this.select.ownerDocument.createElement('option');option.value='';option.textContent='连接列表暂不可用';this.select.replaceChildren(option);
   this.notice(readError(error));
  }finally{
   this.checking=false;
   if(this.recheck){
    this.recheck=false;
    if(this.visible()){void this.refresh(reloadSessions);return;}
   }
   if(!this.disposed){
    this.refreshButton.textContent=this.refreshLabel;this.refreshButton.disabled=false;this.select.disabled=!this.choices.length;
    this.options.changed(reloadSessions);
    if(this.selected)this.retries=0;
    else if(retryable&&this.visible()&&this.retries<5){
     this.timer=this.win.setTimeout(()=>void this.refresh(),2000*2**this.retries++);
    }
   }
  }
 }
 dispose(){
  this.disposed=true;this.clearTimer();
  this.win.removeEventListener('focus',this.onFocus);
  this.options.root.ownerDocument.removeEventListener('visibilitychange',this.visibilityChanged);
  this.refreshButton.onclick=null;this.settings.onclick=null;this.select.onchange=null;
 }
}
