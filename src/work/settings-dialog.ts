import {hermesConnectionLabel} from './destinations.ts';
import {pluginIdentity,markPluginRoot} from '../plugin-identity.ts';
import {DesktopBridgeError,PRIVATE_DESKTOP_URL} from './desktop-bridge.ts';
import {renderConnectionChoices} from '../ui.ts';
import {DEFAULT_BRIDGE_URL,type ConnectionView} from '../bridge.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {installLicenseViewer} from './license-viewer.ts';
import {automaticHermes,localHermes,localHelp,oldBridgeGuidance,olderComponent,outdatedLocalBridge,unconfiguredDefaultServe,BridgeInspectionError,connectionAdvice,connectionLabel,STUDIO_PARTIAL_READ_NOTICE,validatedConnections,type BridgeInspection,type BridgeSettingsInput} from './connection-settings.ts';
import {buildConnectionDiagnostic,type ConnectionKind,type ReportContext,type SaveOutcome} from './connection-report.ts';
const esc=(value:string)=>value.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
type Pane='diary'|'shot'|'agents'|'work'|'hermes';
function bridgeCommand(doc:Document,step:'prepare'|'start'):string {
  const windows=/Windows|Win32|Win64/i.test(doc.defaultView?.navigator.userAgent||'');
  if(step==='prepare')return windows?'双击 prepare-bridge.cmd':'运行 node scripts/pair.mjs';
  return windows?'双击 start-bridge.cmd':'运行 node scripts/bridge-supervisor.mjs';
}

async function readPairingFile(file:File):Promise<string>{
  // Only read a file explicitly selected in the native picker. Never render its
  // path or its contents, even when validation fails.
  if(file.size>=64&&file.size<=4101){
    const value=(await file.text()).trim();
    if(/^[a-f0-9]{64,4096}$/.test(value))return value;
  }
  throw Error('invalid pairing file');
}

function optionalService(view:ConnectionView):boolean {
  return unconfiguredDefaultServe(view)||view.profile==='default'&&view.installId===null&&view.state==='auth_missing'&&
    (view.kind==='studio'&&view.id==='studio-default'||
      view.kind==='legacy-api'&&view.id==='legacy-api');
}

function authorizationStep(service:ConnectionView):string {
  if(service.state!=='auth_failed'&&service.state!=='auth_missing')return '';
  if(localHermes(service))return connectionAdvice(service);
  if(service.kind==='studio'){
    if(service.state==='auth_missing')return '在 Hermes Studio 的「应用连接」授权思源助手，再把应用凭证填入 Bridge 配置的 Studio 凭证文件。';
    return '打开 Hermes Studio 的「应用连接」，核对这台电脑上思源助手的授权。如果取得了新凭证，请更新 Bridge 原先使用的 Studio 凭证，再回来重新检查。';
  }
  if(service.kind==='serve')return '请核对本机 Hermes 服务与 Bridge 使用的服务凭证，然后重新检查。';
  return '请核对旧会话服务的访问权限，然后重新检查。';
}
type SettingsActions={
  pluginName?:string;
  mountDiary?(host:HTMLElement):()=>void;
  mountScreenshot?(host:HTMLElement,openInbox:()=>void):()=>void;
  mountAgents?(host:HTMLElement):()=>void;
  mountModels?(host:HTMLElement):()=>void;
  openReadingAI?(source:HTMLElement):void;
  openModelProviders?(source:HTMLElement):void;
  onClose?():void;
  pluginVersion?():string;confirmedKind?():ConnectionKind|null;lastInspection?():BridgeInspection|null;lastSaveOutcome?():SaveOutcome|undefined;
  inspectionMatchesSaved?(inspection:BridgeInspection):boolean|undefined;
  usingPrivate?():boolean;
  componentChoice?():BridgeSettingsInput['component'];
  startingLocal?():boolean;
  connections?():ConnectionView[];currentConnection?():string;selectConnection?(id:string):void;
  bridgeUrl():string;bridgeStatus():string;pairingPresent?():boolean;save(url:string):Promise<void>;
  inspectBridge?(input:BridgeSettingsInput,isCurrent:()=>boolean):Promise<BridgeInspection>;
  connectBridge?(input:BridgeSettingsInput,isCurrent:()=>boolean):Promise<BridgeInspection>;
  autoConnectBridge?(input:BridgeSettingsInput,isCurrent:()=>boolean,progress:(message:string)=>void):Promise<BridgeInspection>;
  checkBridge?(url:string):Promise<string>;detectBridge?():Promise<{url:string;message:string}>;
  dailyNotebookId?():Promise<string>;saveDailyNotebook?(id:string,expected:string):Promise<void>;
  inboxNotebook?():Promise<{book?:string;created:boolean}>;createInbox?(id:string):Promise<string|undefined>;
  defaultNotebookId?():string;listNotebooks?():Promise<{id:string;name:string}[]>;saveDefaultNotebook?(id:string):Promise<void>;
};

export class SettingsDialog {
  private overlay?:HTMLElement;
  private unmountPane?:(()=>void)&{resume?():void};
  private busy=false;
  private busyOwner?:symbol;
  private notebooksReady=false;
  private locations?:{id:string;name:string}[];
  private returnFocus?:HTMLElement;
  private pane:Pane='work';
  private requestVersion=0;
  private inspection:BridgeInspection|null=null;
  private readFailed=false;
  private freshness:ReportContext['freshness']='unconfirmed';
  private saveOutcome:SaveOutcome='unknown';
  private saveUncertain=false;
  private changingConnection=false;
  private inspectionMatchesSaved=true;
  private bridgeOnlyCandidate=false;
  get isBusy():boolean{return this.busy;}
  get canResumeDesktop():boolean{
    if(!this.overlay)return true;
    const draft=this.candidate(this.overlay,false);
    return !this.busy&&!this.changingConnection&&!this.saveUncertain&&!draft.token&&draft.url===DEFAULT_BRIDGE_URL;
  }
  constructor(private readonly doc:Document,private readonly actions:SettingsActions){}
  open(_source:HTMLElement,pane:Pane='work'):void {
    if(this.overlay){this.overlay.querySelector<HTMLElement>('[data-settings-action="close"]')?.focus();return;}
    // A temporarily disabled connection button loses focus to body in Chromium.
    const active=this.doc.activeElement;
    this.returnFocus=_source.matches('button')||active===this.doc.body||!(active instanceof this.doc.defaultView!.HTMLElement)?_source:active;
    this.notebooksReady=false;this.changingConnection=false;this.pane='work';
    this.readFailed=false;this.inspection=this.actions.lastInspection?.()||null;this.freshness=this.inspection?'previous':'unconfirmed';this.saveOutcome=this.actions.lastSaveOutcome?.()||this.inspection?.saveOutcome||'unknown';this.saveUncertain=this.actions.lastSaveOutcome?.()==='unknown';
    this.inspectionMatchesSaved=!this.inspection||(this.actions.inspectionMatchesSaved?.(this.inspection)??this.inspection.url===this.actions.bridgeUrl());
    const connections=this.inspection?.connections||(this.saveUncertain?[]:this.actions.connections?.());
    const title=esc(pluginIdentity(this.actions.pluginName).displayName+' 设置');
    const overlay=this.doc.createElement('div');markPluginRoot(overlay,this.actions.pluginName);overlay.className='sac-settings-overlay';overlay.tabIndex=-1;
    overlay.innerHTML=`<section class="sac-settings-dialog" role="dialog" aria-modal="true" aria-label="${title}"><header><h2>${title}</h2><button type="button" data-settings-action="close" aria-label="关闭设置">×</button></header><div class="sac-settings-layout"><nav aria-label="设置分类"><button type="button" data-settings-action="work" aria-current="page">默认保存位置</button>${this.actions.mountScreenshot?'<button type="button" data-settings-action="shot">快捷截图</button>':''}${this.actions.mountModels?'<button type="button" data-settings-action="agents">模型与连接</button>':`${this.actions.mountAgents?'<button type="button" data-settings-action="agents">Agent 连接</button>':''}<button type="button" data-settings-action="hermes">${hermesConnectionLabel}</button>${this.actions.openModelProviders?'<button type="button" data-settings-action="model-providers" aria-haspopup="dialog">模型服务商</button>':''}${this.actions.openReadingAI?'<button type="button" data-settings-action="reading-ai" aria-haspopup="dialog" title="为导读、导图和题卡选择阅读模型">阅读模型</button>':''}`}${this.actions.mountDiary?'<button type="button" data-settings-action="diary">今日笔记</button>':''}</nav><main><p role="alert" data-settings-error hidden></p>
      <section data-settings-pane="work"><h3>新建项目时保存到哪里</h3><label>默认笔记本<select data-setting="defaultNotebook" disabled><option value="">跟随打开首页前的文档</option></select></label><p>新建的主文档会放在这个笔记本的根目录。每次创建时都可以另选笔记本。已有文档不会移动。</p><button type="button" data-settings-action="save-location" disabled>保存默认位置</button><p data-location-info>正在读取笔记本…</p>
        ${this.actions.dailyNotebookId?`<div class="sac-save-location"><label>今日笔记<select data-setting="dailyNotebook" disabled></select></label>
          <p>按该笔记本的日记路径和模板创建。切换后，日历显示新笔记本中的日记，原笔记保留。</p>
          <button type="button" data-settings-action="save-daily" disabled>保存笔记位置</button><span data-daily-info role="status"></span></div>`:''}
        ${this.actions.inboxNotebook?`<div class="sac-save-location"><label>任务收集箱<select data-setting="taskNotebook" disabled></select></label>
          <p>新任务单独保存在「收集箱」文档中。修改日记不会改变任务。</p>
          <button type="button" data-settings-action="create-inbox" disabled hidden>创建任务收集箱</button><span data-inbox-info role="status"></span></div>`:''}
        <details class="sac-settings-help" data-legal><summary>许可与隐私</summary></details>
      </section>
      ${this.actions.mountScreenshot?'<section data-settings-pane="shot" hidden></section>':''}
      ${this.actions.mountDiary?'<section data-settings-pane="diary" hidden></section>':''}
      <section data-settings-pane="agents" hidden></section>
      <section data-settings-pane="hermes" hidden>${this.actions.mountModels?'<button type="button" data-settings-action="agents">‹ 返回模型与连接</button>':''}<h3>${hermesConnectionLabel}</h3>
        <div class="sac-connection-card" data-connection-card aria-label="当前 Hermes 连接">
          <p class="sac-settings-status" data-bridge-status role="status"></p><p data-current-service></p><p data-connection-next hidden></p><p class="sac-settings-secondary" data-session-notice hidden></p>
          ${this.actions.autoConnectBridge?'<p class="sac-settings-secondary" data-auto-help>打开 Hermes，点一次「自动连接」即可。</p><button type="button" class="sac-settings-primary" data-settings-action="auto-connect">自动连接</button><p data-auto-connect-status role="status" aria-live="polite" hidden></p>':''}
          <details data-connection-step="pairing"><summary>配对本机 Bridge</summary>
            <p data-pairing-instruction></p>
            <label>Bridge 配对凭证<input data-setting="bridgeToken" aria-label="Bridge 配对凭证" type="password" autocomplete="new-password" maxlength="4096" placeholder="粘贴本机 Bridge 配对凭证"></label>
          </details>
          <div data-connection-candidate hidden>
            ${this.actions.connections?`<label>选择 Hermes 服务<select data-setting="hermesConnection">${renderConnectionChoices(connections||[],this.inspection?.selectedConnectionId||this.actions.currentConnection?.())}</select></label>`:''}
            <p class="sac-settings-secondary" data-candidate-status></p><button type="button" class="sac-settings-primary" data-settings-action="confirm-bridge" hidden>使用此连接</button>
          </div>
          <div class="sac-connection-actions"><button class="sac-settings-primary" type="button" data-settings-action="detect-bridge">检查本机 Hermes</button><button type="button" data-settings-action="change-bridge" aria-expanded="false">更换连接</button></div>
        </div>
        <details class="sac-settings-help" data-settings-help="maintenance"><summary>地址与配对</summary>
          <label>本机 Bridge 地址<input data-setting="baseUrl" aria-label="Bridge 地址" type="url" value="${esc(this.actions.bridgeUrl())}" placeholder="http://127.0.0.1:8782"></label><p class="sac-settings-secondary">默认地址 127.0.0.1:8782 指向这台电脑上的 Bridge。</p>
          ${this.actions.autoConnectBridge?'<button type="button" data-settings-action="choose-pairing" hidden>选择配对文件…</button><input type="file" data-bridge-pairing-file hidden aria-label="选择原 Bridge 的配对文件">':''}
          <button type="button" data-settings-action="switch-component" hidden></button>
          <button type="button" data-settings-action="check-bridge">测试此地址</button><button type="button" data-settings-action="edit-pairing">更换配对凭证</button><button type="button" data-settings-action="prepare-bridge">选择 Hermes 服务</button>
        </details>
        <details class="sac-settings-help" data-settings-help="diagnostics"><summary>诊断详情</summary><p class="sac-settings-secondary" data-last-check data-hermes-results-label></p><ul data-hermes-results hidden aria-label="Hermes 检测结果"></ul><p data-companion-info></p><button type="button" data-settings-action="view-diagnostic">查看诊断摘要</button><div data-diagnostic-panel hidden><pre data-diagnostic-preview tabindex="0" aria-label="诊断摘要预览"></pre><button type="button" data-settings-action="copy-diagnostic">复制诊断摘要</button><p data-diagnostic-status role="status"></p></div></details>
      </section>
      </main></div></section>`;
    overlay.addEventListener('input',this.candidateChanged);overlay.addEventListener('change',this.candidateChanged);overlay.addEventListener('click',this.click);overlay.addEventListener('keydown',this.keydown);
    this.doc.body.appendChild(overlay);this.overlay=overlay;overlay.querySelector<HTMLElement>('[data-settings-action="work"]')?.focus();
    installLicenseViewer(overlay.querySelector<HTMLDetailsElement>('[data-legal]')!,pluginIdentity(this.actions.pluginName).name);
    this.showInspection(overlay,true);
    if(pane!=='work')this.switchPane(pane);
    void this.loadNotebooks(overlay);
  }
  private async loadNotebooks(overlay:HTMLElement):Promise<void>{
    const info=overlay.querySelector<HTMLElement>('[data-location-info]')!;
    try{
      if(!this.actions.listNotebooks||!this.actions.saveDefaultNotebook){info.textContent='默认保存位置暂不可配置';return;}
      const notebooks=await this.actions.listNotebooks();if(this.overlay!==overlay)return;
      const selected=this.actions.defaultNotebookId?.()||'',select=overlay.querySelector<HTMLSelectElement>('[data-setting="defaultNotebook"]')!;
      select.innerHTML=`<option value="">跟随打开首页前的文档；无文档时手动选择</option>${notebooks.map(n=>`<option value="${esc(n.id)}">${esc(n.name)} · 根目录</option>`).join('')}${selected&&!notebooks.some(n=>n.id===selected)?`<option value="${esc(selected)}">原默认笔记本暂不可用 · ${esc(selected)}</option>`:''}`;
      select.value=selected;this.notebooksReady=true;this.syncControls(overlay);
      this.locations=notebooks;
      if(this.pane==='work')this.loadPersonalLocations(overlay);
      info.textContent=selected&&!notebooks.some(n=>n.id===selected)?'请重新选择一个已打开的笔记本。':'';
    }catch(error){if(this.overlay===overlay){info.textContent=`笔记本读取失败：${error instanceof Error?error.message:String(error)}`;info.setAttribute('role','alert');}}
  }
  private loadPersonalLocations(overlay:HTMLElement){
    const options=this.locations;
    if(!options)return;
    this.locations=undefined;
    const set=(field:HTMLSelectElement,label:string,id='')=>{
      const missing=id&&!options.some(n=>n.id===id);
      field.innerHTML=`<option value="">${label}</option>${options.map(n=>`<option value="${esc(n.id)}">${esc(n.name)}</option>`).join('')}${missing?`<option value="${esc(id)}">原笔记本暂不可用</option>`:''}`;
      field.value=id;
      field.dataset.original=id;
    };
    void this.actions.dailyNotebookId?.().then(id=>{
      if(this.overlay!==overlay)return;
      const field=overlay.querySelector<HTMLSelectElement>('[data-setting="dailyNotebook"]')!;
      set(field,'跟随思源日记，未指定时首次打开再选',id);
      this.syncControls(overlay);
    },()=>{if(this.overlay===overlay)overlay.querySelector('[data-daily-info]')!.textContent='笔记位置暂时不可用。';});
    void this.actions.inboxNotebook?.().then(({book,created})=>{
      if(this.overlay!==overlay)return;
      const field=overlay.querySelector<HTMLSelectElement>('[data-setting="taskNotebook"]')!;
      set(field,created?'收集箱已创建':'选择存放任务的笔记本',book);
      const create=overlay.querySelector<HTMLButtonElement>('[data-settings-action=create-inbox]')!;
      create.hidden=created;
      if(created)overlay.querySelector('[data-inbox-info]')!.textContent='已使用现有收集箱。';
      else if(book)create.textContent='继续创建任务收集箱';
      this.syncControls(overlay);
      if(this.doc.activeElement===field.parentElement&&!field.disabled)field.focus();
    },()=>{if(this.overlay===overlay)overlay.querySelector('[data-inbox-info]')!.textContent='收集箱位置暂时不可用。';});
  }
  close():void {
    if(this.busy||!this.overlay)return;
    this.unmountPane?.();this.unmountPane=undefined;
    this.locations=undefined;
    this.requestVersion++;this.overlay?.removeEventListener('input',this.candidateChanged);this.overlay?.removeEventListener('change',this.candidateChanged);this.overlay?.removeEventListener('click',this.click);this.overlay?.removeEventListener('keydown',this.keydown);this.overlay?.remove();this.overlay=undefined;this.returnFocus?.isConnected&&this.returnFocus.focus({preventScroll:true});this.returnFocus=undefined;
    this.actions.onClose?.();
  }
  dispose():void{this.busyOwner=undefined;this.busy=false;this.close();}
  private candidateChanged=(event:Event)=>{
    if((event.target as Element).matches('[data-setting="dailyNotebook"],[data-setting="taskNotebook"]')&&this.overlay){
      this.syncControls(this.overlay);
      this.overlay.querySelector('[data-'+((event.target as HTMLSelectElement).dataset.setting==='dailyNotebook'?'daily':'inbox')+'-info]')!.textContent='';
      return;
    }
    if((event.target as Element).matches('[data-setting="baseUrl"],[data-setting="bridgeToken"],[data-setting="hermesConnection"]')){this.requestVersion++;if(this.overlay){this.freshness=this.inspection?'previous':'unconfirmed';this.showInspection(this.overlay);}}};
  private candidate(overlay:HTMLElement,detect:boolean):BridgeSettingsInput{return {url:overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!.value,token:overlay.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value,detect,connectionId:overlay.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')?.value||undefined,...(this.bridgeOnlyCandidate?{bridgeOnly:true}:{})};}
  private keydown=(event:KeyboardEvent)=>{if(this.overlay)trapDialogKey(event,this.overlay,this.busy,()=>this.close());};
  private switchPane(pane:Pane):void {
    if(pane==='work')this.loadPersonalLocations(this.overlay!);
    if(this.pane!==pane){
      const keepModels=this.actions.mountModels&&['agents','hermes'].includes(this.pane)&&['agents','hermes'].includes(pane);
      if(keepModels&&pane==='agents')this.unmountPane?.resume?.();
      if(!keepModels){this.unmountPane?.();this.unmountPane=undefined;}
      this.overlay!.querySelector('main')!.scrollTop=0;
      if(pane==='diary')this.unmountPane=this.actions.mountDiary?.(this.overlay!.querySelector('[data-settings-pane="diary"]')!);
      if(pane==='shot')this.unmountPane=this.actions.mountScreenshot?.(this.overlay!.querySelector('[data-settings-pane="shot"]')!,()=>{
        if(!this.overlay||this.pane!=='shot'||this.busy)return;
        this.switchPane('work');
        const field=this.overlay.querySelector<HTMLSelectElement>('[data-setting=taskNotebook]');
        if(!field)return;
        if(field.disabled){field.parentElement!.tabIndex=-1;field.parentElement!.focus();}
        else field.focus();
      });
      if(pane==='agents'&&!this.unmountPane)this.unmountPane=(this.actions.mountModels??this.actions.mountAgents)?.(this.overlay!.querySelector('[data-settings-pane="agents"]')!);
    }
    this.pane=pane;this.requestVersion++;this.freshness=this.inspection?'previous':'unconfirmed';this.showInspection(this.overlay!);
    for(const section of this.overlay!.querySelectorAll<HTMLElement>('[data-settings-pane]'))section.hidden=section.dataset.settingsPane!==pane;
    for(const button of this.overlay!.querySelectorAll<HTMLElement>('nav button'))if(button.dataset.settingsAction===(pane==='hermes'&&this.actions.mountModels?'agents':pane))button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
    this.overlay!.querySelector<HTMLElement>('[data-settings-error]')!.hidden=true;
    // Primary connections are already refreshed by the runtime. An extra
    // probe here could disable the first click and overwrite its live result.
    if(pane==='hermes'&&(this.actions.usingPrivate?.()??this.actions.bridgeUrl()===PRIVATE_DESKTOP_URL)&&this.actions.inspectBridge&&
       this.actions.autoConnectBridge&&!this.busy&&!this.changingConnection&&!this.saveUncertain&&!this.actions.startingLocal?.()){
      const draft=this.candidate(this.overlay!,false);
      if(!draft.token&&draft.url===this.actions.bridgeUrl())void this.perform(this.overlay!.querySelector<HTMLButtonElement>('[data-settings-action="check-bridge"]')!);
    }
  }
  private click=(event:Event)=>{
    if(event.target===this.overlay){if(!this.busy)this.close();return;}
    const button=(event.target as Element).closest<HTMLButtonElement>('[data-settings-action]');if(!button||button.disabled||this.busy)return;
    const action=button.dataset.settingsAction;
    if(action==='model-providers'&&this.actions.openModelProviders){
      const source=this.returnFocus??this.doc.body;this.close();this.actions.openModelProviders(source);return;
    }
    if(action==='reading-ai'&&this.actions.openReadingAI){
      const source=this.returnFocus??this.doc.body;
      this.close();
      this.actions.openReadingAI(source);
      return;
    }
    if(action==='view-diagnostic'){this.previewDiagnostic(this.overlay!);return;}
    if(action==='copy-diagnostic'){void this.copyDiagnostic(this.overlay!);return;}
    if(action==='close'){this.close();return;}
    if(action==='diary'||action==='shot'||action==='agents'||action==='work'||action==='hermes'){
      this.switchPane(action);
      return;
    }
    if(action==='prepare-bridge'||action==='change-bridge'){
      const overlay=this.overlay!;this.changingConnection=true;this.showInspection(overlay);
      if(action==='prepare-bridge')button.closest('details')!.open=false;
      const confirm=overlay.querySelector<HTMLButtonElement>('[data-settings-action="confirm-bridge"]')!;
      const select=overlay.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]');
      if(action==='prepare-bridge'&&!confirm.hidden)confirm.focus();
      else if(select&&select.options.length>1&&!select.closest('[hidden]'))select.focus();
      else overlay.querySelector<HTMLElement>('[data-settings-action="detect-bridge"]')?.focus();
      return;
    }
    if(action==='choose-pairing'){
      const overlay=this.overlay!,version=this.requestVersion;
      const input=overlay.querySelector<HTMLInputElement>('[data-bridge-pairing-file]')!;
      input.onchange=()=>{
        const file=input.files?.[0];
        input.value='';input.onchange=null;
        if(!file||this.overlay!==overlay||this.requestVersion!==version||button.hidden||this.busy)return;
        void this.perform(overlay.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]')!,file);
      };
      input.click();
      return;
    }
    if(action==='edit-pairing'){const pairing=this.overlay!.querySelector<HTMLDetailsElement>('[data-connection-step="pairing"]')!;pairing.hidden=false;pairing.open=true;pairing.querySelector<HTMLInputElement>('input')?.focus();return;}
    void this.perform(button);
  };
  private syncControls(overlay:HTMLElement):void{
    for(const control of overlay.querySelectorAll<HTMLInputElement|HTMLButtonElement|HTMLSelectElement>('input,button,select'))if(!control.closest('[data-settings-pane="agents"],[data-settings-pane="diary"],[data-settings-pane="shot"]'))control.disabled=this.busy;
    overlay.querySelector<HTMLSelectElement>('[data-setting="defaultNotebook"]')!.disabled=this.busy||!this.notebooksReady;
    overlay.querySelector<HTMLButtonElement>('[data-settings-action="save-location"]')!.disabled=this.busy||!this.notebooksReady;
    const daily=overlay.querySelector<HTMLSelectElement>('[data-setting=dailyNotebook]');
    if(daily){
      daily.disabled=this.busy||daily.dataset.original===undefined;
      overlay.querySelector<HTMLButtonElement>('[data-settings-action=save-daily]')!.disabled=daily.disabled||daily.value===daily.dataset.original;
    }
    const inbox=overlay.querySelector<HTMLSelectElement>('[data-setting=taskNotebook]');
    if(inbox){
      const create=overlay.querySelector<HTMLButtonElement>('[data-settings-action=create-inbox]')!;
      inbox.disabled=this.busy||create.hidden||inbox.dataset.original!=='';
      create.disabled=this.busy||create.hidden||!inbox.value;
    }
  }
  private diagnostic(){
    const selected=this.overlay?.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]')?.value;
    const candidate=this.inspection?.connections?.find(view=>view.id===selected);
    return buildConnectionDiagnostic(this.inspection,{pluginVersion:this.actions.pluginVersion?.()||'',freshness:this.freshness,candidateKind:candidate?.kind||null,confirmedKind:this.actions.confirmedKind?.()||null,saveOutcome:this.saveOutcome});
  }
  private previewDiagnostic(overlay:HTMLElement):void{
    overlay.querySelector<HTMLElement>('[data-diagnostic-preview]')!.textContent=JSON.stringify(this.diagnostic(),null,2);
    overlay.querySelector<HTMLElement>('[data-diagnostic-panel]')!.hidden=false;
    overlay.querySelector<HTMLElement>('[data-diagnostic-status]')!.textContent='仅含白名单字段；复制不上传，也不额外读取服务。';
  }
  private async copyDiagnostic(overlay:HTMLElement):Promise<void>{
    if(overlay.querySelector<HTMLElement>('[data-diagnostic-panel]')!.hidden)return;
    const preview=overlay.querySelector<HTMLElement>('[data-diagnostic-preview]')!,text=preview.textContent||'',status=overlay.querySelector<HTMLElement>('[data-diagnostic-status]')!;
    try{if(!this.doc.defaultView?.navigator.clipboard)throw Error();await this.doc.defaultView.navigator.clipboard.writeText(text);if(this.overlay===overlay&&preview.textContent===text)status.textContent='诊断摘要已复制';}
    catch{if(this.overlay===overlay&&preview.textContent===text){status.textContent='复制失败，请手动选择上方摘要并复制。';preview.focus();}}
  }
  private showHermesResults(overlay:HTMLElement,views:ConnectionView[],report:ReturnType<typeof buildConnectionDiagnostic>,
    local:ConnectionView|undefined,saved:ConnectionView|undefined,candidate:ConnectionView|undefined,oldBridge:boolean,offerUpgrade:boolean):void{
    const list=overlay.querySelector<HTMLElement>('[data-hermes-results]')!;
    const rows:HTMLElement[]=[],optional:string[]=[];
    const add=(text:string)=>{const li=this.doc.createElement('li');li.textContent=text;rows.push(li);};
    const first=saved||candidate||local;
    for(const view of first?[first,...views.filter(v=>v!==first)]:views){
      // Default adapters are advertised even when the desktop owner needs none
      // of them. Only group untouched options. Keep the full report unchanged.
      if(local&&view!==saved&&view!==candidate&&optionalService(view)){
        optional.push(connectionLabel(view));continue;
      }
      const detail=view===local&&oldBridge?
        oldBridgeGuidance[0]+'。'+(saved?.state==='ready'?'当前服务不受影响。':offerUpgrade?'可在上方修复连接。':oldBridgeGuidance[1]):connectionAdvice(view);
      add(connectionLabel(view)+'：'+detail);
    }
    if(optional.length)add('可选服务（'+optional.join('、')+'）未提供授权。使用本机 Hermes 无需填写这些凭证。');
    list.replaceChildren(...rows);
    list.hidden=!rows.length;
    const label=report.checkedAt?`${this.freshness==='current'?'本次检测':'上次检测'} · ${report.checkedAt}`:list.hidden?'尚未检测或时间未知':'上次读取状态，检测时间未知';
    const action=overlay.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!;
    const refresh=action.hidden?'':`，点「${report.completed?action.textContent:'检查连接'}」更新`;
    overlay.querySelector<HTMLElement>('[data-hermes-results-label]')!.textContent=`${label} · ${list.hidden?'服务列表未知或未找到已配置服务':'仅检查授权和会话读取'}。非实时状态${refresh}。`;
  }
  startupChanged(report?:BridgeInspection):void{
    if(!this.overlay||this.busy||this.changingConnection)return;
    if(report&&this.actions.bridgeUrl()===report.url&&
       (report.saveOutcome==='saved'||report.saveOutcome==='bridge-only')&&this.actions.inspectionMatchesSaved?.(report)){
      const draft=this.candidate(this.overlay,false);
      if(!draft.token&&draft.url===DEFAULT_BRIDGE_URL&&!this.saveUncertain){
        this.overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!.value=report.url;
        this.saveOutcome=report.saveOutcome;
      }
    }
    if(report&&this.observeRuntime(report))return;
    this.showInspection(this.overlay);
  }
  observeRuntime(report:BridgeInspection):boolean{
    const overlay=this.overlay;
    if(!overlay)return true;
    if(this.busy||this.changingConnection||this.saveUncertain||!this.actions.inspectionMatchesSaved?.(report))return false;
    const draft=this.candidate(overlay,false);
    if(draft.token||draft.url!==report.url||draft.connectionId&&draft.connectionId!==this.actions.currentConnection?.())return false;
    this.readFailed=false;this.inspection=report;this.inspectionMatchesSaved=true;this.freshness='current';
    this.showInspection(overlay);
    return true;
  }
  private showInspection(overlay:HTMLElement,collapse=false):void{
    let report=this.diagnostic();if(!report.checkedAt){this.freshness='unconfirmed';report=this.diagnostic();}
    overlay.querySelector<HTMLElement>('[data-diagnostic-panel]')!.hidden=true;
    const companion=report.companion;
    overlay.querySelector<HTMLElement>('[data-companion-info]')!.textContent=companion?`插件 ${report.pluginVersion||'版本未知'} · Bridge ${companion.bridgeVersion||'版本未知'}（组件自报）`:'配套未提供可识别的能力信息；原有认证与读取核验独立判断。';
    if(report.bridgeAuthenticated&&!companion?.capabilities.includes('hermes-shared-session-v1'))overlay.querySelector<HTMLElement>('[data-companion-info]')!.textContent+=' 多文档共享需要更新本机配套；现有单入口按原能力使用。';
    const messages:Record<string,string>={
      invalid_address:'Bridge 地址无效。请在「地址与配对」中填写本机 Bridge 地址。',
      health_unreachable:this.actions.autoConnectBridge?'本机连接组件尚未启动。点击「自动连接」，将为你准备并启动。':`本机连接组件未响应。请启动原有 Bridge。使用配套包时，在配套目录${bridgeCommand(this.doc,'start')}并保持窗口打开。`,
      health_invalid:'此地址未找到思源连接组件。请在「地址与配对」中核对地址。',
      pairing_required:this.actions.autoConnectBridge?'已找到本机组件，点击「自动连接」完成配对。':'已找到本机 Bridge。请在下方粘贴配对凭证。',
      pairing_rejected:this.actions.autoConnectBridge?'配对不匹配，点击「自动连接」核对这台电脑的本机配对。':'Bridge 配对凭据被拒绝。请重新粘贴这台电脑的 Bridge 配对凭证。',
      pairing_conflict:'暂时无法连接这台电脑上的 Hermes',
      recovery_unavailable:'内置连接暂不可用',
      recovery_offline:'内置连接已就绪，等待 Hermes',
      origin_denied:'Bridge 未允许当前思源窗口访问。原配对已保留。',
      connections_http_error:'本机 Bridge 未能读取服务。请核对 Bridge 的运行状态后重新检查。',
      connections_invalid:'本机 Bridge 返回的服务列表无法读取。请核对 Bridge 地址后重新检查。',
      read_incomplete:'本次未能读完服务列表，请重新检查。'
    };
    const currentId=this.actions.currentConnection?.()||'';
    const tokenField=overlay.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!;
    const editing=Boolean(tokenField.value);
    const conflicting=Boolean(this.actions.autoConnectBridge)&&!this.saveUncertain&&
      (report.code==='pairing_conflict'||(report.code==='pairing_rejected'||report.code==='pairing_required')&&report.saveOutcome==='failed');
    const blocked=report.code==='origin_denied'&&!this.saveUncertain;
    const offerLocal=Boolean(this.inspection?.offeredLocal&&report.code==='recovery_offline'&&!editing&&!this.saveUncertain&&
      this.candidate(overlay,false).url===DEFAULT_BRIDGE_URL);
    const recovering=!this.saveUncertain&&(report.code==='recovery_unavailable'||report.code==='recovery_offline');
    let views:ConnectionView[]=[];
    try{views=validatedConnections(this.inspection?report.bridgeAuthenticated===true?this.inspection.connections:[]:this.saveUncertain||this.readFailed?[]:this.actions.connections?.()||[]);}catch{/* No usable reading evidence. */}
    const saved=views.find(view=>view.id===currentId),kind=this.actions.confirmedKind?.()||saved?.kind;
    const serviceLine=overlay.querySelector<HTMLElement>('[data-current-service]')!;
    serviceLine.hidden=!currentId;
    serviceLine.textContent=currentId?`当前连接：${kind?connectionLabel({kind,id:currentId}):'已保存的 Hermes 服务'}`:'';
    const historical=this.freshness!=='current'||!report.checkedAt;
    const sameScope=!this.inspection||(this.actions.inspectionMatchesSaved?.(this.inspection)??this.inspectionMatchesSaved);
    const select=overlay.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]');
    const candidate=views.find(view=>view.id===select?.value);
    const local=views.find(localHermes);
    const privateFailure=recovering&&report.code==='recovery_offline'&&!offerLocal;
    const oldBridge=(report.completed||privateFailure)&&outdatedLocalBridge(views,companion?.bridgeVersion,
      report.pluginVersion||'',privateFailure?report.localIssue:undefined);
    if(privateFailure&&oldBridge)overlay.querySelector<HTMLElement>('[data-companion-info]')!.textContent+='。'+oldBridgeGuidance.join('。');
    const modern=views.filter(view=>view.kind!=='legacy-api');
    const ready=modern.filter(view=>view.state==='ready');
    const selectable=(view:ConnectionView)=>view.kind==='legacy-api'?['ready','configured'].includes(view.state):view.state==='ready';
    const hasSelectable=views.some(selectable);
    // Show an explicit refusal rather than a generic onboarding prompt.
    const refused=modern.filter(view=>view.state==='auth_failed'&&!localHermes(view));
    const unselectedIssue=!currentId&&!ready.length?(refused.length===1?refused[0]:modern.length===1?modern[0]:undefined):undefined;
    const relevant=this.changingConnection||!sameScope?candidate:saved||candidate||unselectedIssue;
    const next=overlay.querySelector<HTMLElement>('[data-connection-next]')!;
    const instruction=report.completed&&!this.saveUncertain&&relevant?authorizationStep(relevant):'';
    next.textContent=instruction;next.hidden=!instruction;
    let status:string;
    if(this.inspection&&!sameScope&&currentId)status='已保存的连接尚未核对；下方是候选配置（候选地址或配对）的检测结果。';
    else if(report.code&&report.code!=='ok')status=messages[report.code];
    else if(!currentId){
      if(!report.completed)status=this.actions.autoConnectBridge?'连接这台电脑上的 Hermes':'尚未连接，尚未检测。请检查本机 Hermes。';
      else if(!ready.length&&relevant)status=`${historical?'上次结果 · ':''}${connectionLabel(relevant)} · ${instruction?(relevant.state==='auth_failed'?'授权被拒绝':'缺少服务授权凭证'):connectionAdvice(relevant)}`;
      else if(!views.length)status='Bridge 已配对，尚未找到 Hermes 服务。请启动要使用的服务后重新检查。';
      else if(!modern.length&&hasSelectable)status='当前只有旧会话服务，可以选择它来关联已有会话。';
      else if(!ready.length)status='Bridge 已配对。请核对要使用的 Hermes 服务是否已启动并授权，再重新检查。';
      else status=candidate?.state==='ready'&&candidate.kind!=='legacy-api'?'已找到可用服务，尚未连接。点「使用此连接」确认。':'尚未连接。请在下方选择一个可用服务。';
    }
    else if(saved?.state==='ready'&&saved.kind!=='legacy-api')status=`${historical?'上次结果 · ':'已连接 · '}会话读取正常${historical?'（非实时）':''}`;
    else if(saved&&instruction&&relevant===saved)status=`${historical?'上次结果 · ':''}${saved.state==='auth_failed'?'原服务拒绝了授权':'缺少服务授权凭证'}。`;
    else if(saved)status=`${historical?'上次结果 · ':''}${connectionAdvice(saved)}`;
    else status=this.inspection?'当前连接未找到；请检查或更换连接。':'尚未检测，请检查连接。';
    if(this.saveUncertain)status='保存结果未知，请先核对已保存设置，不要重复提交。';
    else if(report.saveOutcome==='failed')status+=' 尚未保存，请核对后重试。';
    else if(report.saveOutcome==='stale')status+=' 页面或候选已变化，请重新检测。';
    else if(report.saveOutcome==='bridge-only'&&!this.actions.autoConnectBridge)status+=' 仅保存 Bridge 地址与配对；保留原目标，未确认新的服务目标。';
    if(this.actions.autoConnectBridge&&report.completed&&!this.saveUncertain&&sameScope&&!currentId&&!ready.length&&!instruction){
      status=views.length?'本机连接已就绪。请打开 Hermes，再点击「重新检查」。如 Hermes 提示应用授权，请先在其中完成授权。':'本机连接已就绪，尚未找到 Hermes。请打开 Hermes 后重新检查。';
    }
    const paired=report.completed&&sameScope&&!this.saveUncertain;
    const automaticTarget=automaticHermes(views,currentId);
    const help=overlay.querySelector<HTMLElement>('[data-auto-help]');
    if(help)help.hidden=paired||Boolean(this.actions.pairingPresent?.());
    if(paired&&!this.changingConnection&&!['failed','stale'].includes(report.saveOutcome||'')){
      const prefix=historical?'上次结果 · ':'';
      const defaultServe=oldBridge&&unconfiguredDefaultServe(saved);
      const localFirst=!ready.length&&(defaultServe||!currentId&&(!instruction||relevant===local));
      if(automaticTarget||saved&&localHermes(saved)&&saved.state==='ready'){
        status=prefix+'本机 Hermes 已连接 · 新对话可用';
        serviceLine.hidden=false;
        serviceLine.textContent=saved?.kind==='studio'?'原有 Studio 对话保留在原服务，恢复后可继续。':'已自动接入这台电脑上的 Hermes Agent。';
        next.hidden=true;
      }else if(local&&(saved===local||localFirst)){
        if(defaultServe)serviceLine.textContent='原 Hermes 服务缺少服务授权凭证，已保留原选择。';
        status=prefix+(oldBridge?oldBridgeGuidance[0]:connectionAdvice(local));
        next.textContent=oldBridge?oldBridgeGuidance[1]:'';
        next.hidden=!oldBridge;
      }else if(saved?.kind==='studio'&&saved.state==='offline'){
        status=prefix+connectionAdvice(saved);
        serviceLine.textContent='本机 Bridge 已配对。网页版 Hermes 与 Studio 分开连接，无需更改 Bridge 地址。';
        next.textContent=oldBridge?oldBridgeGuidance[1]:local?connectionAdvice(local):'未检测到本机 Hermes。请确认使用配套的新版 Bridge，且 Hermes Agent 安装在当前系统账号下。';
        next.hidden=false;
      }
    }
    if(paired&&sameScope&&(this.actions.usingPrivate?.()??this.actions.bridgeUrl()===PRIVATE_DESKTOP_URL)&&saved?.state==='ready'&&!serviceLine.hidden){
      serviceLine.textContent='内置连接 · '+connectionLabel(saved);
    }
    if(conflicting||blocked||recovering){
      serviceLine.hidden=true;
      if(recovering){
        status=messages[report.code!];
        if(offerLocal){
          status='已找到可用的本机 Hermes';
          next.textContent='原服务暂不可用。切换后，新对话使用本机 Hermes，原对话仍保留在原服务。';
        }else if(report.code==='recovery_offline'){
          [status,next.textContent]=oldBridge?oldBridgeGuidance:localHelp(report.localIssue);
        }else{
          const issue=this.inspection?.desktopIssue;
          next.textContent=issue?new DesktopBridgeError(issue).message:'原连接和会话已保留。点「重新连接」核对这台电脑上的配对。';
        }
      }else if(blocked){
        status=messages.origin_denied;
        next.textContent='请从思源桌面端打开项目。若单独运行了 Bridge，请先结束它，再从当前窗口重新连接。';
      }else{
        status=report.code==='pairing_required'?'已找到 Bridge，尚未取得它的配对文件。':
          report.code==='pairing_conflict'?messages.pairing_conflict:'所选配对未通过验证。原连接已保留。';
        next.textContent=editing?'将先验证输入的配对。验证通过后才会保存。':'请打开 Hermes，点「重新连接」。原连接和会话会保留。';
      }
      next.hidden=false;
      if(help)help.hidden=true;
    }
    const starting=this.actions.startingLocal?.()&&(!this.inspection||recovering||conflicting)&&!editing&&!this.saveUncertain&&!this.changingConnection;
    if(starting){status='正在自动连接本机 Hermes…';next.hidden=true;if(help)help.hidden=true;}
    overlay.querySelector<HTMLElement>('[data-bridge-status]')!.textContent=status;
    const candidatePanel=overlay.querySelector<HTMLElement>('[data-connection-candidate]')!;
    const needsTarget=!sameScope||!saved;
    const offerTarget=report.completed&&needsTarget&&!(automaticTarget&&sameScope)&&(ready.length>0||!modern.length&&hasSelectable);
    const draftPairing=Boolean(overlay.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value)||!sameScope;
    this.bridgeOnlyCandidate=report.completed&&!hasSelectable;
    candidatePanel.hidden=!(this.changingConnection||offerTarget||this.bridgeOnlyCandidate&&draftPairing);
    if(select){
      select.closest('label')!.hidden=report.completed&&!hasSelectable;
      select.options[0].textContent=report.completed?'请选择服务':'请先检查连接';
    }
    overlay.querySelector<HTMLElement>('[data-settings-action="prepare-bridge"]')!.textContent=this.bridgeOnlyCandidate?'设置本机配对':'选择 Hermes 服务';
    const change=overlay.querySelector<HTMLButtonElement>('[data-settings-action="change-bridge"]')!;
    change.hidden=conflicting||blocked||recovering||!currentId||!candidatePanel.hidden||report.completed&&!hasSelectable;
    change.setAttribute('aria-expanded',String(!candidatePanel.hidden));
    const eligible=report.completed&&Boolean(candidate&&selectable(candidate));
    const confirm=overlay.querySelector<HTMLButtonElement>('[data-settings-action="confirm-bridge"]')!;
    confirm.hidden=candidatePanel.hidden||!(eligible||this.bridgeOnlyCandidate);
    confirm.textContent=this.bridgeOnlyCandidate?'仅保存 Bridge 配对':'使用此连接';
    const confirmPrimary=!confirm.hidden&&Boolean(eligible)&&!this.saveUncertain;
    confirm.classList.toggle('sac-settings-primary',confirmPrimary);
    const candidateStatus=overlay.querySelector<HTMLElement>('[data-candidate-status]')!;
    let detail='';
    if(!report.completed)detail='请先检查连接，再选择服务。';
    else if(this.bridgeOnlyCandidate)detail='可以先保存本机配对，保留原服务目标。';
    else if(candidate?.readWarning==='studio_sessions_unresolved')detail=STUDIO_PARTIAL_READ_NOTICE;
    else if(candidate&&(!eligible||candidate.kind==='legacy-api'))detail=connectionAdvice(candidate);
    candidateStatus.textContent=detail;
    candidateStatus.hidden=!candidateStatus.textContent;
    const notice=overlay.querySelector<HTMLElement>('[data-session-notice]')!;
    notice.hidden=!(sameScope&&saved?.readWarning==='studio_sessions_unresolved');notice.textContent='部分会话归属未核验，不可关联；已核验的会话可继续使用。';
    const detect=overlay.querySelector<HTMLButtonElement>('[data-settings-action="detect-bridge"]')!;
    const retry=!automaticTarget&&Boolean(report.code&&report.code!=='ok'||report.completed&&(!ready.length||relevant&&relevant.state!=='ready'));
    detect.textContent=retry?'重新检查':currentId||report.completed?'检查连接':'检查本机 Hermes';
    detect.classList.toggle('sac-settings-primary',!confirmPrimary);
    const automatic=overlay.querySelector<HTMLButtonElement>('[data-settings-action="auto-connect"]');
    const firstUse=!this.inspection&&!this.actions.pairingPresent?.()&&!currentId;
    detect.hidden=!!starting||Boolean(automatic&&(conflicting||blocked||recovering||firstUse&&!editing));
    if(automatic){
      automatic.hidden=!!starting||report.bridgeAuthenticated===true&&sameScope;
      automatic.textContent=offerLocal?'使用本机 Hermes':editing?'验证并保存':conflicting||blocked||recovering?'重新连接':'自动连接';
      detect.classList.toggle('sac-settings-primary',automatic.hidden&&!confirmPrimary);
      const choose=overlay.querySelector<HTMLButtonElement>('[data-settings-action="choose-pairing"]')!;
      choose.hidden=!!starting||report.code==='recovery_offline'||(!conflicting&&!recovering)||editing||this.candidate(overlay,false).url!==this.actions.bridgeUrl();
    }
    const switcher=overlay.querySelector<HTMLButtonElement>('[data-settings-action="switch-component"]')!;
    const choice=automatic&&!editing&&!starting&&!this.changingConnection&&!this.saveUncertain&&
      this.candidate(overlay,false).url===this.actions.bridgeUrl()?this.actions.componentChoice?.():undefined;
    const upgrade=choice==='bundled'&&paired&&olderComponent(companion?.bridgeVersion,report.pluginVersion||'');
    const prominent=upgrade&&oldBridge&&!ready.length&&(!currentId||saved===local||unconfiguredDefaultServe(saved));
    switcher.hidden=!upgrade&&choice!=='original';
    switcher.textContent=choice==='original'?'切回原连接':prominent?'修复连接':'使用内置连接';
    switcher.classList.toggle('sac-settings-primary',prominent);
    const maintenance=overlay.querySelector<HTMLElement>('[data-settings-help="maintenance"]')!;
    const parent=prominent?detect.parentElement!:maintenance;
    if(switcher.parentElement!==parent)parent.insertBefore(switcher,prominent?detect:maintenance.querySelector('[data-settings-action="check-bridge"]'));
    if(prominent){
      detect.classList.remove('sac-settings-primary');detect.hidden=true;
      overlay.querySelector<HTMLElement>('[data-bridge-status]')!.textContent='旧版连接找不到 Hermes';
      serviceLine.hidden=true;
      next.textContent='使用新版连接重新查找。原会话和设置会保留，随时可以切回。';
      next.hidden=false;
    }else if(upgrade){
      switcher.title='原会话和模型配置保留在原连接，可在这里切回。';
    }else if(paired&&this.actions.usingPrivate&&local&&!ready.length&&(!currentId||saved===local||unconfiguredDefaultServe(saved))&&
      !this.changingConnection&&['launcher_missing','gateway_offline','package_alias_missing'].includes(local.localIssue??'')){
      const missing=local.localIssue!=='gateway_offline';
      overlay.querySelector<HTMLElement>('[data-bridge-status]')!.textContent=missing?'还没找到 Hermes':'等待 Hermes 打开';
      serviceLine.hidden=true;
      next.textContent=(local.localIssue==='package_alias_missing'
        ?'在 Windows 设置中搜索「应用执行别名」，打开 Hermes 的开关，再回到思源。'
        :missing?'请打开电脑上的 Hermes，再回到思源。若已打开，请确认安装的是完整版 Hermes Agent。'
        :'请打开 Hermes，回到思源后会自动连接。')+'只用 Codex 可以直接在「阅读模型」里登录。';
      next.hidden=false;
      detect.textContent='再次检查';
    }
    this.showHermesResults(overlay,views,report,local,saved,candidate,oldBridge,upgrade);
    const pairing=overlay.querySelector<HTMLDetailsElement>('[data-connection-step="pairing"]')!;
    const firstPairing=firstUse;
    const needsPairing=report.code==='pairing_required'||report.code==='pairing_rejected'||firstPairing;
    const prepare=bridgeCommand(this.doc,'prepare');
    overlay.querySelector<HTMLElement>('[data-pairing-instruction]')!.textContent=firstPairing?
      `首次使用请安装 Node.js 24。在 Bridge 配套目录${prepare}，复制它提示的文件中的凭证。再${bridgeCommand(this.doc,'start')}，保持窗口打开。`:
      `在原 Bridge 配套目录${prepare}可查看配对文件的位置。打开该文件，将凭证粘贴到下方。`;
    // Credential preparation opens only on first use or a pairing failure; service authorization is separate.
    if(editing&&!report.completed){pairing.hidden=false;pairing.open=true;}
    else if(collapse||needsPairing&&!pairing.open){pairing.open=needsPairing&&!this.actions.autoConnectBridge;pairing.hidden=!needsPairing||Boolean(this.actions.autoConnectBridge);}
  }

  private async perform(button:HTMLButtonElement,pairingFile?:File):Promise<void>{
    if(this.busy||!this.overlay)return;
    const switching=button.dataset.settingsAction==='switch-component';
    if(switching&&button.hidden)return;
    const overlay=this.overlay,action=switching?'auto-connect':button.dataset.settingsAction,version=++this.requestVersion;
    const snapshot=this.candidate(overlay,action==='detect-bridge'),owner=Symbol();let restoreCheckFocus=false;
    const current=()=>this.overlay===overlay&&version===this.requestVersion&&JSON.stringify(this.candidate(overlay,snapshot.detect))===JSON.stringify(snapshot);
    const errorLine=overlay.querySelector<HTMLElement>('[data-settings-error]')!;errorLine.hidden=true;errorLine.textContent='';
    if(action==='confirm-bridge'||action==='detect-bridge'||action==='check-bridge'){this.freshness=this.inspection?'previous':'unconfirmed';this.showInspection(overlay);}
    const idleLabel=button.textContent;
    const pendingLabel=action==='auto-connect'?'正在自动连接…':action==='confirm-bridge'?'正在核对并保存…':action==='detect-bridge'||action==='check-bridge'?'正在检查…':null;
    if(pendingLabel)button.textContent=pendingLabel;
    this.busyOwner=owner;this.busy=true;this.syncControls(overlay);overlay.setAttribute('aria-busy','true');
    try{
      if((action==='auto-connect'||action==='confirm-bridge'||action==='detect-bridge'||action==='check-bridge')&&(this.actions.autoConnectBridge||this.actions.inspectBridge||this.actions.connectBridge)){
        const confirming=action==='confirm-bridge'||action==='auto-connect';
        const run=action==='auto-connect'?this.actions.autoConnectBridge:confirming?this.actions.connectBridge:this.actions.inspectBridge;
        if(!run)throw Error(confirming?'连接确认暂不可用':'只读连接检测暂不可用');
        let request=snapshot;
        if(switching){
          const component=this.actions.componentChoice?.();
          if(!component||snapshot.token||snapshot.url!==this.actions.bridgeUrl())return;
          request={...snapshot,component};
        }else if(action==='auto-connect'&&!pairingFile&&!snapshot.token&&this.inspection?.offeredLocal&&snapshot.url===DEFAULT_BRIDGE_URL){
          request={...snapshot,useLocal:true};
        }
        if(pairingFile){
          try{request={...snapshot,token:await readPairingFile(pairingFile)};}
          catch{
            if(current()){errorLine.textContent='无法使用这个文件。请选择原 Bridge 的配对文件（bridge-token）。原连接已保留。';errorLine.hidden=false;}
            return;
          }
          if(!current())return;
        }
        const result=await run(request,current,message=>{if(current()){const progress=overlay.querySelector<HTMLElement>('[data-auto-connect-status]');if(progress){progress.hidden=false;progress.textContent=message;}}});
        if(current()){
          overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!.value=result.url;
          this.readFailed=false;this.inspection=result;this.inspectionMatchesSaved=this.actions.inspectionMatchesSaved?.(result)??(!snapshot.token&&result.url===this.actions.bridgeUrl());
          const resolved=confirming&&(result.saveOutcome==='saved'||result.saveOutcome==='bridge-only');
          this.saveOutcome=(this.saveUncertain||this.actions.lastSaveOutcome?.()==='unknown')&&!resolved?'unknown':result.saveOutcome||'not-requested';this.saveUncertain=this.saveOutcome==='unknown';this.freshness='current';
          if(resolved){this.changingConnection=false;restoreCheckFocus=switching||Boolean(this.doc.activeElement?.closest('[data-connection-candidate]'));}
          if(confirming&&(result.saveOutcome==='saved'||result.saveOutcome==='bridge-only'))overlay.querySelector<HTMLInputElement>('[data-setting="bridgeToken"]')!.value='';
          const select=overlay.querySelector<HTMLSelectElement>('[data-setting="hermesConnection"]');
          if(result.bridgeAuthenticated&&result.connections){
            if(select)select.innerHTML=renderConnectionChoices(result.connections,result.selectedConnectionId||select.value);
          }
          this.showInspection(overlay,true);
        }
      }else if(action==='confirm-bridge'){
        throw Error('连接确认暂不可用，请先完成只读检测');
      }else if(action==='save-daily'){
        const field=overlay.querySelector<HTMLSelectElement>('[data-setting=dailyNotebook]')!;
        const chosen=field.value;
        await this.actions.saveDailyNotebook!(chosen,field.dataset.original!);
        if(current()){field.dataset.original=chosen;overlay.querySelector('[data-daily-info]')!.textContent='已保存';}
      }else if(action==='create-inbox'){
        const field=overlay.querySelector<HTMLSelectElement>('[data-setting=taskNotebook]')!;
        const book=await this.actions.createInbox!(field.value);
        if(current()){
          field.value=book??'';button.hidden=true;
          overlay.querySelector('[data-inbox-info]')!.textContent='已使用现有收集箱。';
        }
      }else if(action==='save-location'){
        if(!this.actions.saveDefaultNotebook)throw Error('默认保存位置暂不可配置');
        await this.actions.saveDefaultNotebook(overlay.querySelector<HTMLSelectElement>('[data-setting="defaultNotebook"]')!.value);
        if(current()){const info=overlay.querySelector<HTMLElement>('[data-location-info]')!;info.textContent='默认保存位置已保存';info.setAttribute('role','status');}
      }else if(action==='detect-bridge'){
        if(!this.actions.detectBridge)throw Error('本机连接检测暂不可用');const result=await this.actions.detectBridge();
        if(current()){overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!.value=result.url;overlay.querySelector<HTMLElement>('[data-bridge-status]')!.textContent=result.message;}
      }else if(action==='check-bridge'){
        if(!this.actions.checkBridge)throw Error('连接检测暂不可用');const message=await this.actions.checkBridge(overlay.querySelector<HTMLInputElement>('[data-setting="baseUrl"]')!.value);
        if(current())overlay.querySelector<HTMLElement>('[data-bridge-status]')!.textContent=message;
      }
    }catch(error){if(current()){
      if(['auto-connect','confirm-bridge','detect-bridge','check-bridge'].includes(action||'')){
        const outcome=this.saveUncertain||this.actions.lastSaveOutcome?.()==='unknown'?'unknown':(error as {saveOutcome?:SaveOutcome})?.saveOutcome;
        this.inspection=error instanceof BridgeInspectionError?{url:'',message:'',hermesReady:false,bridgeAuthenticated:false,evidence:error.evidence,saveOutcome:outcome||'not-requested'}:null;
        this.readFailed=true;
        this.saveOutcome=outcome||(error instanceof BridgeInspectionError?'not-requested':action==='auto-connect'?'failed':'unknown');this.saveUncertain=this.saveOutcome==='unknown'&&(this.saveUncertain||this.actions.lastSaveOutcome?.()==='unknown'||action==='confirm-bridge'||action==='auto-connect');
        this.freshness=error instanceof BridgeInspectionError?'current':'unconfirmed';this.inspectionMatchesSaved=!snapshot.token&&snapshot.url===this.actions.bridgeUrl();
        overlay.querySelector('[data-hermes-results]')!.replaceChildren();this.showInspection(overlay);
      }
      errorLine.textContent=this.saveOutcome==='unknown'&&(action==='confirm-bridge')?'设置保存结果未确认；请先核对已保存设置，不要重复提交。':action==='save-location'?'默认位置未能保存，请核对后重试。':'连接操作未完成，请核对连接或已保存设置后重试。';errorLine.hidden=false;
      if(action==='save-daily')errorLine.textContent='未确认保存结果，请重新打开设置核对笔记位置。';
      if(action==='create-inbox')errorLine.textContent='请重新打开设置核对收集箱位置，确认笔记本可用后再试。';
      if(action==='auto-connect')errorLine.textContent=error instanceof DesktopBridgeError?error.message:this.saveUncertain?'连接设置保存结果未确认，请先检查已保存设置。':'本机组件准备后未能完成服务连接，请检查下方状态后重试。';
    }}
    finally{if(this.overlay===overlay&&this.busyOwner===owner){
      const progress=overlay.querySelector<HTMLElement>('[data-auto-connect-status]');
      if(progress&&action==='auto-connect'){progress.hidden=true;progress.textContent='';}
      if(pendingLabel&&button.textContent===pendingLabel)button.textContent=idleLabel;
      this.busyOwner=undefined;this.busy=false;overlay.removeAttribute('aria-busy');this.syncControls(overlay);
      if(restoreCheckFocus)overlay.querySelector<HTMLElement>('[data-connection-card] button.sac-settings-primary:not([hidden])')?.focus();
    }}
  }
}
