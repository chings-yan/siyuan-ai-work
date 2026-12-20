import type {ReaderLibraryPort, ReaderWorkspace} from './contracts.ts';

type PendingCreation = {sourceId:string; title:string; operationId:string};
interface Options {
  element:HTMLElement;
  current:ReaderWorkspace;
  library:Pick<ReaderLibraryPort, 'source'|'recent'|'loadWorkspace'>;
  create:(sourceId:string,title:string)=>Promise<ReaderWorkspace>;
  pending:(sourceId:string)=>Promise<PendingCreation|null>;
  resume:(sourceId:string,operationId:string)=>Promise<ReaderWorkspace>;
  open:(workspaceId:string)=>Promise<void>;
  onClose?:()=>void;
}
const message=(error:unknown)=>error instanceof Error?error.message:String(error);

/** Navigation opens immutable Workspace identities. It never rebinds the current editors. */
export class ReaderWorkspacePicker {
  private readonly overlay:HTMLElement;
  private readonly focus:HTMLElement|null;
  private disposed=false;
  private busy=false;
  private creationReady=false;
  private pending:PendingCreation|null=null;
  private openOnly?:ReaderWorkspace;

  constructor(private readonly options:Options) {
    const doc=options.element.ownerDocument;
    this.focus=doc.activeElement as HTMLElement;
    this.overlay=doc.createElement('div');
    this.overlay.className='reader-overlay';
    this.overlay.innerHTML=`<section class="reader-dialog reader-workspace-dialog" role="dialog" aria-modal="true" aria-label="切换工作区" tabindex="-1">
      <header><span class="reader-eyebrow">继续一次阅读</span><h2>切换工作区</h2><p>工作区保留各自的阅读位置。同一篇资料的工作区共享阅读笔记。</p></header>
      <section><h3>本篇资料的工作区</h3><p data-reader-workspace-source></p><div class="reader-picker-list" data-reader-workspaces-current>正在读取…</div></section>
      <details class="reader-advanced" data-reader-workspace-create><summary>为本篇另建工作区</summary><p>继续使用本篇共享笔记，单独记录阅读位置。</p><form data-reader-new-workspace-form><label>工作区名称<input data-reader-new-workspace-name maxlength="120" required value="新阅读工作区"></label><button class="reader-button reader-primary" data-reader-new-workspace type="submit" disabled>创建并打开</button></form></details>
      <section><h3>其他资料的工作区</h3><div class="reader-picker-list" data-reader-workspaces-other>正在读取…</div></section>
      <p data-reader-workspace-status role="status"></p><div class="reader-dialog-actions"><button class="reader-button" data-reader-workspace-cancel>取消</button></div>
    </section>`;
    this.query('[data-reader-workspace-source]').textContent=options.current.sourceTitle;
    this.query('[data-reader-workspace-cancel]').onclick=()=>{if(!this.busy)this.dispose();};
    this.query<HTMLFormElement>('[data-reader-new-workspace-form]').onsubmit=event=>{event.preventDefault();void this.create();};
    this.overlay.addEventListener('pointerdown',event=>{if(event.target===this.overlay&&!this.busy)this.dispose();});
    this.overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.stopPropagation();if(!this.busy)this.dispose();}
      if(event.key==='Tab'){
        const items=Array.from(this.overlay.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),summary')).filter(el=>!el.closest('details:not([open])')||el.tagName==='SUMMARY');
        if(!items.length){event.preventDefault();return;}
        if(event.shiftKey&&(doc.activeElement===items[0]||doc.activeElement===this.query('[role=dialog]'))){event.preventDefault();items.at(-1)?.focus();}
        else if(!event.shiftKey&&doc.activeElement===items.at(-1)){event.preventDefault();items[0]?.focus();}
      }
    });
    options.element.append(this.overlay);
    this.query('[role=dialog]').focus();
    void this.load();
  }

  private query<T extends HTMLElement=HTMLElement>(selector:string):T{return this.overlay.querySelector<T>(selector)!;}
  private status(text:string,error=false){if(this.disposed)return;const el=this.query('[data-reader-workspace-status]');el.textContent=text;el.setAttribute('role',error?'alert':'status');}
  private controls(){
    if(this.disposed)return;
    const active=this.overlay.ownerDocument.activeElement;
    if(this.busy&&active&&this.overlay.contains(active))this.query('[role=dialog]').focus();
    this.overlay.querySelectorAll<HTMLInputElement>('button,input').forEach(el=>el.disabled=this.busy);
    this.query<HTMLButtonElement>('[data-reader-new-workspace]').disabled=this.busy||!this.creationReady;
    this.query<HTMLInputElement>('[data-reader-new-workspace-name]').disabled=this.busy||!!this.pending||!!this.openOnly;
  }
  private setPending(pending:PendingCreation|null){
    if(pending&&pending.sourceId!==this.options.current.sourceDocumentId)throw Error('创建请求归属不一致');
    this.pending=pending;
    if(pending){this.query<HTMLInputElement>('[data-reader-new-workspace-name]').value=pending.title;this.query<HTMLDetailsElement>('[data-reader-workspace-create]').open=true;}
    this.query('[data-reader-new-workspace]').textContent=this.openOnly?'重试打开':pending?'恢复并打开':'创建并打开';
  }
  private async load(){
    const sourceId=this.options.current.sourceDocumentId;
    const [source,recent,pending]=await Promise.allSettled([this.options.library.source(sourceId),this.options.library.recent(),this.options.pending(sourceId)]);
    if(this.disposed)return;
    const errors:string[]=[];
    let validSource=false;
    try{
      if(source.status==='rejected')throw source.reason;
      if(source.value.sourceDocumentId!==sourceId||source.value.workspaces.some(w=>w.sourceDocumentId!==sourceId))throw Error('资料与工作区归属不一致');
      this.list('[data-reader-workspaces-current]',source.value.workspaces,'本篇暂无可恢复的工作区。');validSource=true;
    }catch(error){this.query('[data-reader-workspaces-current]').textContent='本篇工作区暂不可读取。';errors.push(message(error));}
    if(recent.status==='fulfilled')this.list('[data-reader-workspaces-other]',recent.value.filter(w=>w.sourceDocumentId!==sourceId),'还没有其他资料的工作区。选择新资料请使用原文栏的“选择资料”。');
    else{this.query('[data-reader-workspaces-other]').textContent='其他工作区暂不可读取。';errors.push(message(recent.reason));}
    try{
      if(pending.status==='rejected')throw pending.reason;
      this.setPending(pending.value);this.creationReady=validSource||!!pending.value;
    }catch(error){errors.push('创建记录未能读取，暂不能新建：'+message(error));}
    if(errors.length)this.status(errors.join('；'),true);
    this.controls();
  }
  private list(selector:string,workspaces:ReaderWorkspace[],empty:string){
    const el=this.query(selector),doc=el.ownerDocument;el.replaceChildren();const seen=new Set<string>();
    for(const workspace of workspaces){
      if(seen.has(workspace.workspaceId))continue;seen.add(workspace.workspaceId);
      const button=doc.createElement('button');button.className='reader-button reader-workspace-card';button.dataset.readerWorkspaceChoice=workspace.workspaceId;
      const name=doc.createElement('strong'),source=doc.createElement('span'),action=doc.createElement('span');
      name.textContent=workspace.title;source.textContent='资料 · '+workspace.sourceTitle;source.className='reader-card-caption';
      action.className='reader-card-action';action.textContent=workspace.workspaceId===this.options.current.workspaceId?'当前工作区':'切换到此工作区 →';
      if(workspace.workspaceId===this.options.current.workspaceId)button.setAttribute('aria-current','true');
      button.append(name,source,action);button.onclick=()=>void this.open(workspace);el.append(button);
    }
    if(!seen.size)el.textContent=empty;
  }
  private check(workspace:ReaderWorkspace,expected:ReaderWorkspace){
    if(workspace.workspaceId!==expected.workspaceId||workspace.sourceDocumentId!==expected.sourceDocumentId||workspace.notesDocumentId!==expected.notesDocumentId)throw Error('工作区归属已变化，请关闭后重新选择');
    if((workspace.sourceDocumentId===this.options.current.sourceDocumentId)!==(workspace.notesDocumentId===this.options.current.notesDocumentId))throw Error('共享笔记归属不一致，未切换');
  }
  private async open(expected:ReaderWorkspace){
    if(this.disposed||this.busy)return;this.busy=true;this.controls();this.status('正在打开工作区…');
    try{const fresh=await this.options.library.loadWorkspace(expected.workspaceId);if(this.disposed)return;this.check(fresh,expected);await this.options.open(fresh.workspaceId);this.dispose();}
    catch(error){this.status(message(error),true);}finally{this.busy=false;this.controls();}
  }
  private async create(){
    if(this.disposed||this.busy||!this.creationReady)return;
    if(this.openOnly){await this.open(this.openOnly);return;}
    const title=this.query<HTMLInputElement>('[data-reader-new-workspace-name]').value.trim();if(!title){this.status('请填写工作区名称。',true);return;}
    this.busy=true;this.controls();this.status(this.pending?'正在恢复上次创建…':'正在为本篇创建工作区…');
    try{
      // A displayed recovery is pinned to its operation. resume() rejects completed/replaced receipts.
      if(!this.pending){
        const pending=await this.options.pending(this.options.current.sourceDocumentId);if(this.disposed)return;
        if(pending){this.setPending(pending);this.status('发现另一页签未完成的创建，请确认名称后点击“恢复并打开”。');return;}
        const current=this.options.current,source=await this.options.library.source(current.sourceDocumentId);if(this.disposed)return;
        const mounted=source.workspaces.find(w=>w.workspaceId===current.workspaceId);
        if(source.sourceDocumentId!==current.sourceDocumentId||!mounted||source.workspaces.some(w=>w.sourceDocumentId!==current.sourceDocumentId||w.notesDocumentId!==current.notesDocumentId))throw Error('当前资料或共享笔记归属已变化，请关闭后重新打开工作区；未新建');
        this.check(mounted,current);
      }
      const workspace=this.pending?await this.options.resume(this.pending.sourceId,this.pending.operationId):await this.options.create(this.options.current.sourceDocumentId,title);
      if(this.disposed)return;
      if(workspace.sourceDocumentId!==this.options.current.sourceDocumentId||workspace.notesDocumentId!==this.options.current.notesDocumentId)throw Error('新工作区与本篇资料或共享笔记归属不一致，未打开');
      this.openOnly=workspace;this.setPending(null);await this.options.open(workspace.workspaceId);this.dispose();
    }catch(error){this.status('操作未完成，可重试：'+message(error),true);}finally{this.busy=false;this.controls();}
  }
  dispose(){if(this.disposed)return;this.disposed=true;this.overlay.remove();if(this.focus?.isConnected)this.focus.focus();this.options.onClose?.();}
}
