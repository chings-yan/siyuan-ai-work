import type {ReaderAiService} from './ai-service.ts';
import type {ReaderAiChat,ReaderAiState} from './ai-store.ts';
import {ReaderChatConnections} from './chat-connections.ts';
import type {ReaderExcerpt,ReaderQuestionScope} from './ai-context.ts';
export type ReaderNoteAnswer=Awaited<ReturnType<ReaderAiService['answerForNotes']>>;

interface Options {isCurrentSource?:()=>boolean;adoptAnswer?:(answer:ReaderNoteAnswer,verify:()=>Promise<void>,current:()=>boolean)=>Promise<void>;element:HTMLElement;workId:string;service:ReaderAiService;source:()=>{id:string;title:string};beforeCapture?:()=>Promise<void>;confirm?:(text:string)=>boolean;isVisible?:()=>boolean;openConnectionSettings?:(source:HTMLElement)=>void}
/** A view only: switching materials disposes this DOM, never the Work-owned remote session. */
export class ReaderAiPanel {
 private disposed=false;private generation=0;private selectedId:string|null=null;private renderedId:string|null=null;private loadedId:string|null=null;
 private unsubscribe:()=>void;private timer?:ReturnType<typeof setTimeout>;private dirty=false;private editRevision=0;private saving?:Promise<void>;private actionBusy=false;private localNotice='';private state?:ReaderAiState;
 private excerpt?:ReaderExcerpt;
 private readonly connections:ReaderChatConnections;private viewMode:'active'|'archived'='active';
 constructor(private readonly options:Options){
  const root=options.element;root.classList.add('reader-ai-panel');
  root.innerHTML=`<header class="reader-ai-header"><div><strong>阅读问答</strong><span class="reader-ai-muted">当前 Work 独立会话</span></div><button class="reader-button" data-reader-ai-refresh title="读取原助手的 Bridge 连接">刷新连接</button></header>
   <div class="reader-ai-connect"><label>新会话连接<select data-reader-ai-connection aria-label="新会话连接"><option value="">正在读取连接…</option></select></label><button class="reader-button" data-reader-ai-new disabled>＋新会话</button></div>
   <div class="reader-ai-connection-help" hidden><div data-reader-ai-connection-status role="status" aria-live="polite"></div><button class="reader-button" data-reader-ai-settings hidden>打开 Hermes 连接设置</button></div>
   <div class="reader-ai-session"><select data-reader-ai-chat aria-label="当前聊天会话"><option value="">尚无会话</option></select><button class="reader-button" data-reader-ai-archived>已归档</button><details><summary aria-label="会话操作">···</summary><div><button data-reader-ai-archive>归档会话</button><button data-reader-ai-restore hidden>恢复归档</button><button data-reader-ai-delete>从 Reader 删除</button></div></details></div>
   <p class="reader-ai-binding" data-reader-ai-binding></p><div class="reader-ai-history" data-reader-ai-history tabindex="0" aria-label="聊天消息"></div>
   <div class="reader-ai-notice" data-reader-ai-notice role="status"></div><button class="reader-button reader-ai-recover" data-reader-ai-recover>核对历史 / 恢复</button>
   <div class="reader-ai-composer"><label>本轮资料范围<select data-reader-ai-scope aria-label="本轮资料范围"><option value="document">当前资料全文</option><option value="selection">原文选区</option><option value="none">仅提问</option></select></label><p class="reader-ai-scope" data-reader-ai-source></p><textarea data-reader-ai-draft aria-label="阅读问题" placeholder="针对资料提问…" rows="3" maxlength="12000"></textarea><div class="reader-ai-send-row"><button class="reader-button" data-reader-ai-stop disabled>停止</button><button class="reader-button reader-primary" data-reader-ai-send disabled>发送</button></div></div>
   <details class="reader-ai-capabilities"><summary>可用范围</summary><p>复用原助手的 Bridge 设置。可只发送原文中选定的一段。阅读问答不会取用中栏笔记。仅提问仍沿用本聊天历史。</p><p>聊天使用所选 Bridge 连接，聊天 Agent 切换尚未验证。生成导图时，可在“导图 → AI 导图”选择生成 Agent。PDF 原页可在左栏阅读；问答范围限于思源原文。</p></details>`;
  this.connections=new ReaderChatConnections({root,workId:options.workId,service:options.service,isVisible:options.isVisible,openConnectionSettings:options.openConnectionSettings,changed:()=>this.buttons()});
  this.q<HTMLButtonElement>('[data-reader-ai-new]').onclick=()=>{const choice=this.connections.selected;if(!choice||!this.connections.canCreate)return;void this.action(async()=>{await this.flushDraft();this.selectedId=null;this.loadedId=null;this.viewMode='active';const c=await options.service.create(options.workId,choice.id,choice);this.selectedId=c.id;},true);};
  this.q<HTMLButtonElement>('[data-reader-ai-archived]').onclick=()=>void this.action(async()=>{await this.flushDraft();this.viewMode=this.viewMode==='active'?'archived':'active';this.selectedId=null;this.loadedId=null;});
  this.q<HTMLSelectElement>('[data-reader-ai-chat]').onchange=()=>{const id=this.q<HTMLSelectElement>('[data-reader-ai-chat]').value;void this.action(async()=>{await this.flushDraft();this.selectedId=id;this.loadedId=null;if(this.state?.chats.find(c=>c.id===id)?.lifecycle==='active')await options.service.select(options.workId,id);});};
  this.q<HTMLButtonElement>('[data-reader-ai-archive]').onclick=()=>void this.changeLifecycle('archived');
  this.q<HTMLButtonElement>('[data-reader-ai-restore]').onclick=()=>void this.changeLifecycle('active');
  this.q<HTMLButtonElement>('[data-reader-ai-delete]').onclick=()=>{
   const message='仅从 Reader 本地删除此聊天。Hermes 远端历史和 Work 正式绑定仍然保留；笔记、附件和导图不会删除。继续删除？';
   if((options.confirm??(text=>root.ownerDocument.defaultView!.confirm(text)))(message))void this.changeLifecycle('deleted-local');
  };
  this.q<HTMLButtonElement>('[data-reader-ai-recover]').onclick=()=>void this.action(async()=>{if(this.selectedId)await options.service.recover(options.workId,this.selectedId);},true);
  this.q<HTMLSelectElement>('[data-reader-ai-scope]').onchange=()=>{this.scopeLabel();this.buttons();};
  this.q<HTMLTextAreaElement>('textarea').oninput=()=>{this.dirty=true;this.editRevision++;clearTimeout(this.timer);this.timer=setTimeout(()=>void this.flushDraft().catch(e=>this.notice(e)),300);this.buttons();};
  this.q<HTMLButtonElement>('[data-reader-ai-send]').onclick=()=>void this.send();
  this.q<HTMLButtonElement>('[data-reader-ai-stop]').onclick=()=>{if(this.selectedId)void options.service.stop(options.workId,this.selectedId).catch(e=>this.notice(e));};
  this.unsubscribe=options.service.subscribe(id=>{if(id===options.workId)void this.render().catch(e=>this.notice(e));});
  this.scopeLabel();void this.render().catch(e=>this.notice(e));this.visibilityChanged();
 }
 private q<T extends HTMLElement=HTMLElement>(selector:string):T{return this.options.element.querySelector<T>(selector)!;}
 private notice(e:unknown){if(this.disposed||e instanceof Error&&e.name==='ReaderAiStaleReadError')return;this.localNotice=e instanceof Error?e.message:'请求未完成，请检查原助手的 Bridge 连接';this.q('[data-reader-ai-notice]').textContent=this.localNotice;}
 private async action(run:()=>Promise<void>,recheckConnection=false){if(this.disposed||this.actionBusy)return;this.actionBusy=true;this.localNotice='';this.buttons();try{await run();}catch(e){this.notice(e);if(recheckConnection)void this.connections.refresh();}finally{this.actionBusy=false;if(!this.disposed)await this.render().catch(e=>this.notice(e));}}
 private current():ReaderAiChat|undefined{return this.state?.chats.find(c=>c.id===this.selectedId&&c.lifecycle!=='deleted-local');}
 visibilityChanged(){this.connections.visibilityChanged();}
 useExcerpt(excerpt:ReaderExcerpt){
  if(this.disposed || excerpt.documentId!==this.options.source().id)return;
  this.excerpt={...excerpt};this.q<HTMLSelectElement>('[data-reader-ai-scope]').value='selection';
  this.scopeLabel();this.buttons();
  const draft=this.q<HTMLTextAreaElement>('textarea');
  if(!draft.disabled)draft.focus();else this.q<HTMLSelectElement>('[data-reader-ai-connection]').focus();
 }
 private scopeLabel(){
  const source=this.options.source(),kind=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value;
  const label=this.q('[data-reader-ai-source]');
  if(kind==='selection'){
   label.textContent=this.excerpt?.documentId===source.id?'只发送《'+source.title+'》中的选段 · '+this.excerpt.text:
    '在左栏选中一段原文，再点「就选段提问」。';
  }else label.textContent=kind==='document'?'将发送：'+source.title+' · 原文全文（不含共享笔记）':'本轮不附加文档；保留此聊天之前的讨论。';
 }
 private buttons(){if(this.disposed)return;const c=this.current(),activity=c?this.options.service.view(c.id):undefined,busy=this.actionBusy||!!activity?.busy;
  this.q<HTMLButtonElement>('[data-reader-ai-new]').disabled=this.actionBusy||!this.connections.canCreate;
  const missingExcerpt=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value==='selection' && this.excerpt?.documentId!==this.options.source().id;
  this.q<HTMLButtonElement>('[data-reader-ai-send]').disabled=missingExcerpt||busy||!c||c.lifecycle!=='active'||c.bindingState==='creating'||!!c.run||!this.q<HTMLTextAreaElement>('textarea').value.trim();
  this.q<HTMLTextAreaElement>('textarea').disabled=busy||!c||c.lifecycle!=='active'||!!c.run||c.bindingState==='creating';
  this.q<HTMLButtonElement>('[data-reader-ai-stop]').disabled=!activity?.canStop;
  for(const key of ['archive','restore','delete','recover'])this.q<HTMLButtonElement>('[data-reader-ai-'+key+']').disabled=busy||!c;
  this.q('[data-reader-ai-restore]').hidden=c?.lifecycle!=='archived';this.q('[data-reader-ai-archive]').hidden=c?.lifecycle==='archived';
 }
 async flushDraft(){clearTimeout(this.timer);if(this.saving)await this.saving;if(!this.dirty||!this.renderedId)return;
  const id=this.renderedId,text=this.q<HTMLTextAreaElement>('textarea').value,revision=this.editRevision;
  const saving=this.options.service.draft(this.options.workId,id,text);this.saving=saving;
  try{await saving;if(revision===this.editRevision)this.dirty=false;}finally{if(this.saving===saving)this.saving=undefined;}
 }
 private async send(){
  const id=this.selectedId;if(!id)return;
  const source=this.options.source().id,kind=this.q<HTMLSelectElement>('[data-reader-ai-scope]').value;
  const scope:ReaderQuestionScope|undefined=kind==='selection'?this.excerpt:kind==='document'?'document':kind==='none'?'none':undefined;
  if(!scope || typeof scope==='object' && scope.documentId!==source){this.notice('请在本篇原文重新选择要讨论的文字。');return;}
  const current=()=>!this.disposed && (this.options.isCurrentSource?.()??true) && this.options.source().id===source && this.selectedId===id &&
    this.q<HTMLSelectElement>('[data-reader-ai-scope]').value===kind && (kind!=='selection'||this.excerpt===scope);
  await this.action(async()=>{await this.flushDraft();await this.options.service.send(this.options.workId,id,source,scope,this.options.beforeCapture,current);},true);
 }
 private async adopt(chatId:string,messageId:string,content:string){
  const {workId,service,adoptAnswer}=this.options;if(!adoptAnswer)return;
  const source=this.options.source().id;
  const current=()=>!this.disposed && this.selectedId===chatId && this.options.source().id===source && (this.options.isVisible?.()??true) && (this.options.isCurrentSource?.()??true);
  const read=async()=>{
   if(!current())throw Error('阅读资料或会话已切换，请重新预览。');
   const answer=await service.answerForNotes(workId,chatId,source,messageId);
   if(!current() || answer.content!==content)throw Error('回答或目标已变化，请重新预览。');
   return answer;
  };
  await this.action(async()=>{
   const answer=await read();
   await adoptAnswer(answer,async()=>{
    const fresh=await read();if(fresh.sessionId!==answer.sessionId)throw Error('回答的历史会话已变化。');
   },current);
  });
 }
 private async changeLifecycle(next:'active'|'archived'|'deleted-local'){const id=this.selectedId;if(!id)return;await this.action(async()=>{await this.flushDraft();await this.options.service.lifecycle(this.options.workId,id,next);this.selectedId=next==='active'?id:null;this.viewMode='active';this.renderedId=null;this.loadedId=null;});}
 private async render(){const gen=++this.generation,state=await this.options.service.state(this.options.workId);if(this.disposed||gen!==this.generation)return;this.state=state;
  const visible=state.chats.filter(c=>c.lifecycle===this.viewMode);if(!visible.some(c=>c.id===this.selectedId))this.selectedId=this.viewMode==='active'?state.activeChatId:visible[0]?.id??null;
  this.q('[data-reader-ai-archived]').textContent=this.viewMode==='archived'?'返回会话':`已归档 (${state.chats.filter(c=>c.lifecycle==='archived').length})`;
  const select=this.q<HTMLSelectElement>('[data-reader-ai-chat]');select.replaceChildren();
  for(let i=0;i<visible.length;i++){const c=visible[i],o=select.ownerDocument.createElement('option');o.value=c.id;o.textContent=`${i+1}. ${c.title}${c.lifecycle==='archived'?' · 已归档':''}`;select.append(o);}
  if(this.selectedId)select.value=this.selectedId;else{const empty=select.ownerDocument.createElement('option');empty.value='';empty.textContent=this.viewMode==='archived'?'暂无已归档会话':'选择连接，创建独立会话';select.prepend(empty);select.value='';}
  const c=this.current(),activity=c?this.options.service.view(c.id):undefined,input=this.q<HTMLTextAreaElement>('textarea');
  if(this.renderedId!==this.selectedId||!this.dirty&&!this.saving){input.value=c?.draft??'';this.dirty=false;this.renderedId=this.selectedId;}
  this.q('[data-reader-ai-binding]').textContent=c?c.connection.displayName+' · '+(c.storedSessionId?'已绑定 Hermes 持久会话':'首次发送后建立持久历史'):'会话属于当前 Work；切换资料仍保留本聊天。';
  const history=this.q('[data-reader-ai-history]'),bottom=history.scrollHeight-history.scrollTop-history.clientHeight<48;history.replaceChildren();
  for(const m of activity?.messages??[]){if(m.role==='system')continue;const row=history.ownerDocument.createElement('article');row.className='reader-ai-message reader-ai-message-'+m.role;const label=history.ownerDocument.createElement('strong'),body=history.ownerDocument.createElement('div');label.textContent=m.role==='user'?'你':'Hermes';body.textContent=m.content;row.append(label,body);
   if(m.role==='assistant' && c && this.options.adoptAnswer && activity?.answerSources?.[m.id]===this.options.source().id){
    const save=history.ownerDocument.createElement('button');save.type='button';save.className='reader-button reader-answer-save';
    save.dataset.readerAiAdopt=m.id;save.textContent='存入笔记';save.setAttribute('aria-haspopup','dialog');
    save.disabled=!!c.run||!!activity?.busy||this.actionBusy;
    save.onclick=()=>void this.adopt(c.id,m.id,m.content);row.append(save);
   }
   history.append(row);}
  if(activity?.partial){const p=history.ownerDocument.createElement('article');p.className='reader-ai-message reader-ai-stream';p.textContent=activity.partial;history.append(p);}
  if(!history.childElementCount){const p=history.ownerDocument.createElement('p');p.className='reader-ai-empty';p.textContent=c?'提一个问题，开始讨论当前资料。':'先创建会话，再对左侧资料提问。每个会话的历史独立保留。';history.append(p);}
  if(bottom)history.scrollTop=history.scrollHeight;
  this.q('[data-reader-ai-notice]').textContent=this.localNotice||activity?.notice||(c?.run?'上轮结果尚未确认，请核对历史；不会自动重发。':c?.bindingState==='creating'?'会话创建结果待核对，请恢复原请求。':'');this.scopeLabel();this.buttons();
  if(c&&c.bindingState!=='creating'&&this.loadedId!==c.id){this.loadedId=c.id;void this.options.service.history(this.options.workId,c.id).catch(e=>{if(!this.disposed&&this.selectedId===c.id)this.notice(e);});}
 }
 dispose(){if(this.disposed)return;void this.flushDraft().catch(()=>{});this.disposed=true;this.connections.dispose();clearTimeout(this.timer);this.unsubscribe();this.generation++;}
}
