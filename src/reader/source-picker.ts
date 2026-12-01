import type {ReaderLibraryPort,ReaderSourceCandidate,ReaderWorkspace} from './contracts.ts';

interface Options {
  element:HTMLElement;
  library:Pick<ReaderLibraryPort,'searchSources'|'source'>;
  current?:ReaderWorkspace;
  initialSourceId?:string;
  create:(sourceId:string,title:string)=>Promise<ReaderWorkspace>;
  open:(workspaceId:string)=>Promise<void>;
  pending?:(sourceId:string)=>Promise<{sourceId:string;title:string;operationId:string}|null>;
  resume?:(sourceId:string,operationId:string)=>Promise<ReaderWorkspace>;
  onClose?:()=>void;
}
const message=(error:unknown)=>error instanceof Error?error.message:String(error);
/** A source is selected explicitly and opened through its own verified Workspace. No rebinding. */
export class ReaderSourcePicker {
  private readonly overlay:HTMLElement;
  private readonly focus:HTMLElement|null;
  private disposed=false;private busy=false;private searchGeneration=0;private selectionGeneration=0;
  private timer?:ReturnType<typeof setTimeout>;
  private selected?:Awaited<ReturnType<ReaderLibraryPort['source']>>;
  private selectedId?:string;
  private recovery?:{sourceId:string;title:string;operationId:string};
  private openOnly?:ReaderWorkspace;
  constructor(private readonly options:Options){
    const doc=options.element.ownerDocument;this.focus=doc.activeElement as HTMLElement;
    this.overlay=doc.createElement('div');this.overlay.className='reader-overlay';
    const queryId='hermes-workbench-source-'+crypto.randomUUID();
    this.overlay.innerHTML=`<section class="reader-dialog reader-source-dialog" role="dialog" aria-modal="true" aria-label="选择资料"><header><span class="reader-eyebrow">读哪一篇</span><h2>选择资料</h2><p class="reader-source-caption">从文档库选择原文，进入它自己的阅读工作区。不同原文的笔记独立，当前工作区与阅读位置保留。</p></header><div data-reader-source-current class="reader-source-current" hidden></div><form data-reader-source-search-form><label for="${queryId}">搜索思源文档</label><div class="reader-search-row"><input id="${queryId}" data-reader-source-query maxlength="160" placeholder="输入文档标题或 ID" autocomplete="off"><button class="reader-button" type="submit">搜索</button></div></form><div class="reader-source-results" data-reader-source-results aria-label="可选思源文档"></div><p class="reader-source-caption" data-reader-source-search-status role="status"></p><div class="reader-source-detail" data-reader-source-detail></div><p class="reader-source-caption">打开文档后，可在阅读左栏绑定一份 PDF，或查看已绑定的原页。</p><p data-reader-source-status role="status"></p><div class="reader-dialog-actions"><button class="reader-button" data-reader-source-cancel>取消</button><button class="reader-button reader-primary" data-reader-source-confirm disabled>打开工作区</button></div></section>`;
    options.element.append(this.overlay);
    const input=this.query<HTMLInputElement>('[data-reader-source-query]');
    input.oninput=()=>{if(this.timer)clearTimeout(this.timer);this.timer=setTimeout(()=>void this.search(),180);};
    this.query<HTMLFormElement>('[data-reader-source-search-form]').onsubmit=event=>{event.preventDefault();if(this.timer)clearTimeout(this.timer);void this.search();};
    this.query<HTMLButtonElement>('[data-reader-source-cancel]').onclick=()=>{if(!this.busy)this.dispose();};
    this.query<HTMLButtonElement>('[data-reader-source-confirm]').onclick=()=>void this.confirm();
    this.overlay.addEventListener('pointerdown',event=>{if(event.target===this.overlay&&!this.busy)this.dispose();});
    this.overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.stopPropagation();if(!this.busy)this.dispose();}
      if(event.key==='Tab'){const items=Array.from(this.overlay.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled)')).filter(x=>!x.closest('[hidden]'));if(event.shiftKey&&doc.activeElement===items[0]){event.preventDefault();items.at(-1)?.focus();}else if(!event.shiftKey&&doc.activeElement===items.at(-1)){event.preventDefault();items[0]?.focus();}}
    });
    if(options.current){const c=options.current;this.query('[data-reader-source-current]').hidden=false;this.query('[data-reader-source-current]').append(this.candidate({documentId:c.sourceDocumentId,title:c.sourceTitle,path:'当前阅读 · '+c.title}));void this.choose(c.sourceDocumentId);}
    if(!options.current&&options.initialSourceId)void this.choose(options.initialSourceId);
    void this.search();input.focus();
  }
  private query<T extends HTMLElement=HTMLElement>(selector:string):T{return this.overlay.querySelector<T>(selector)!;}
  private status(text:string,error=false){if(this.disposed)return;const el=this.query('[data-reader-source-status]');el.textContent=text;el.setAttribute('role',error?'alert':'status');}
  private candidate(item:ReaderSourceCandidate):HTMLButtonElement{
    const doc=this.overlay.ownerDocument,button=doc.createElement('button');button.type='button';button.className='reader-button reader-source-result';button.dataset.readerSourceCandidate=item.documentId;button.setAttribute('aria-pressed',String(item.documentId===this.selectedId));
    const title=doc.createElement('strong'),path=doc.createElement('span');title.textContent=item.title;path.textContent=item.path;button.append(title,path);button.onclick=()=>{if(!this.busy)void this.choose(item.documentId);};return button;
  }
  private async search(){
    if(this.disposed||this.busy)return;const generation=++this.searchGeneration,query=this.query<HTMLInputElement>('[data-reader-source-query]').value;
    this.query('[data-reader-source-search-status]').textContent='正在查找文档…';
    try{const result=await this.options.library.searchSources(query);if(this.disposed||generation!==this.searchGeneration)return;
      const list=this.query('[data-reader-source-results]');list.replaceChildren(...result.items.map(item=>this.candidate(item)));
      this.query('[data-reader-source-search-status]').textContent=result.hasMore?'显示前 25 篇，请继续输入标题缩小范围。':result.items.length?`${result.items.length} 篇可选文档 · 已排除 Reader 笔记与管理文档`:'没有找到文档；可调整关键词或检查笔记本是否已打开。';
    }catch(error){if(!this.disposed&&generation===this.searchGeneration){this.query('[data-reader-source-results]').replaceChildren();this.query('[data-reader-source-search-status]').textContent='搜索未完成：'+message(error);}}
  }
  private async choose(documentId:string){
    if(this.disposed||this.busy)return;const generation=++this.selectionGeneration;this.selectedId=documentId;this.selected=undefined;this.recovery=undefined;this.openOnly=undefined;
    this.query<HTMLButtonElement>('[data-reader-source-confirm]').disabled=true;this.query('[data-reader-source-detail]').textContent='正在核验这篇原文的工作区…';this.status('');
    this.overlay.querySelectorAll<HTMLElement>('[data-reader-source-candidate]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.readerSourceCandidate===documentId)));
    try{
      const [result,pending]=await Promise.all([this.options.library.source(documentId).then(value=>({value}),error=>({error})),this.options.pending?.(documentId)??Promise.resolve(null)]);
      if(this.disposed||generation!==this.selectionGeneration)return;
      if(pending){if(pending.sourceId!==documentId||!this.options.resume)throw Error('未完成请求归属不符');this.recovery=pending;this.renderSelection({sourceDocumentId:documentId,title:pending.title,workspaces:[]});return;}
      if('error' in result)throw result.error;this.renderSelection(result.value!);
    }catch(error){if(!this.disposed&&generation===this.selectionGeneration){this.query('[data-reader-source-detail]').textContent='这篇原文暂不可打开';this.status(message(error),true);}}
  }
  private renderSelection(source:NonNullable<ReaderSourcePicker['selected']>){
    if(source.sourceDocumentId!==this.selectedId||source.workspaces.some(w=>w.sourceDocumentId!==source.sourceDocumentId))throw Error('资料与工作区归属不一致，未打开');
    this.selected=source;const detail=this.query('[data-reader-source-detail]'),doc=this.overlay.ownerDocument;detail.replaceChildren();
    const title=doc.createElement('strong');title.textContent=source.title;detail.append(title);
    if(this.recovery){const help=doc.createElement('p');help.textContent='上次创建尚未完成。点击“恢复并打开”继续，不会重复新建。';detail.append(help);}
    else if(source.workspaces.length){const label=doc.createElement('label');label.textContent='打开这篇原文的工作区';const select=doc.createElement('select');select.dataset.readerSourceWorkspace='';
      for(const w of source.workspaces){const option=doc.createElement('option');option.value=w.workspaceId;option.textContent=w.title+(w.workspaceId===this.options.current?.workspaceId?' · 当前':'');select.append(option);}
      const preferred=this.openOnly?.workspaceId??this.options.current?.workspaceId;if(source.workspaces.some(w=>w.workspaceId===preferred))select.value=preferred!;label.append(select);detail.append(label);
    }else{const label=doc.createElement('label');label.textContent='尚无工作区，创建后开始阅读';const input=doc.createElement('input');input.dataset.readerSourceWorkspaceName='';input.maxLength=120;input.value=source.title+' · 阅读';label.append(input);detail.append(label);}
    const button=this.query<HTMLButtonElement>('[data-reader-source-confirm]');button.textContent=this.recovery?'恢复并打开':this.openOnly?'重试打开':source.workspaces.length?'打开工作区':'创建并打开';button.disabled=false;
  }
  private async confirm(){
    if(this.disposed||this.busy||!this.selected)return;const selected=this.selected,generation=this.selectionGeneration,recovery=this.recovery;
    const workspaceId=this.openOnly?.workspaceId??this.query<HTMLSelectElement>('[data-reader-source-workspace]')?.value;
    const title=this.query<HTMLInputElement>('[data-reader-source-workspace-name]')?.value.trim();
    if(!workspaceId&&!title&&!recovery){this.status('请填写新工作区名称。',true);return;}
    this.busy=true;this.overlay.querySelectorAll<HTMLInputElement>('button,input,select').forEach(el=>el.disabled=true);this.status('正在核验并打开阅读工作区…');
    try{
      let workspace:ReaderWorkspace;
      if(recovery){workspace=await this.options.resume!(selected.sourceDocumentId,recovery.operationId);}
      else{
        const fresh=await this.options.library.source(selected.sourceDocumentId);if(this.disposed||generation!==this.selectionGeneration)return;
        if(fresh.sourceDocumentId!==selected.sourceDocumentId||fresh.workspaces.some(w=>w.sourceDocumentId!==selected.sourceDocumentId))throw Error('原文身份发生变化，未切换');
        if(workspaceId){const found=fresh.workspaces.find(w=>w.workspaceId===workspaceId);if(!found)throw Error('所选工作区归属已变化，请重新选择');workspace=found;}
        else if(fresh.workspaces.length){this.renderSelection(fresh);this.status('已发现这篇原文的工作区，请确认后打开。');return;}
        else workspace=await this.options.create(selected.sourceDocumentId,title!);
      }
      if(this.disposed||generation!==this.selectionGeneration)return;
      if(workspace.sourceDocumentId!==selected.sourceDocumentId)throw Error('返回的工作区不属于所选原文，已停止打开');
      const current=this.options.current;
      if(current&&(workspace.sourceDocumentId===current.sourceDocumentId)!==(workspace.notesDocumentId===current.notesDocumentId))throw Error('资料与共享笔记归属不一致，已停止打开');
      this.openOnly=workspace;this.recovery=undefined;this.renderSelection({...selected,workspaces:[workspace]});
      await this.options.open(workspace.workspaceId);this.dispose();
    }catch(error){if(!this.disposed){
      if(!this.openOnly){try{const pending=await this.options.pending?.(selected.sourceDocumentId);if(!this.disposed&&pending?.sourceId===selected.sourceDocumentId&&this.options.resume){this.recovery=pending;this.renderSelection(selected);}}catch{/* Keep original failure; never authorize a new request from an inventory error. */}}
      this.status((this.openOnly?'工作区已创建，可重试打开。':'操作未完成：')+message(error),true);
    }}finally{this.busy=false;if(!this.disposed)this.overlay.querySelectorAll<HTMLInputElement>('button,input,select').forEach(el=>el.disabled=false);}
  }
  dispose(){if(this.disposed)return;this.disposed=true;++this.searchGeneration;++this.selectionGeneration;if(this.timer)clearTimeout(this.timer);this.overlay.remove();if(this.focus?.isConnected)this.focus.focus();this.options.onClose?.();}
}
