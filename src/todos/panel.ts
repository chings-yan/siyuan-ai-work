import { isValidDocumentRootId as validId } from '../core.ts';
import { markPluginRoot, scopePluginStyles } from '../plugin-identity.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';
import { parseTodoInput, todayKey } from './date.ts';
import { UnconfirmedAppend } from './inbox-id.ts';
import { TodoService, type TodoView, type TodoState, type TodoFields } from './service.ts';
import { TODO_CSS } from './styles.ts';
import type { NativeTodo, TodoSeed, TodoRef, TodoScope } from './types.ts';

interface UiPort {
  name:string;
  doc:Document;
  works:(id?:string)=>Promise<(TodoRef & {unavailable?:boolean})[]>;
  openBlock:(id:string)=>Promise<void>;
  listen:(onChange:(event:CustomEvent)=>void)=>()=>void;
}
const labels:Record<TodoView,string>={inbox:'收集箱',today:'今天',later:'计划',all:'全部',done:'已完成'};
const empty:Record<TodoView,string>={inbox:'未分配工作区的待办会留在这里',today:'今天没有到期或逾期的待办',later:'安排明天以后的日期，就会显示在这里',all:'暂时没有未完成的待办',done:'完成的待办将显示在这里'};
const esc=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const button=(action:string,title:string,attrs='')=>`<button type="button" data-to="${action}" ${attrs}>${title}</button>`;
const options=(refs:TodoRef[],current='')=>refs.filter(r=>validId(r.id)).map(r=>`<option value="${r.id}" ${current===r.id?'selected':''}>${esc(r.title)}</option>`).join('');
const message=(e:unknown)=>e instanceof Error?e.message:'暂时无法读取待办，请稍后再试。';
function dateText(due:string){
  const day=due.slice(0,10), now=todayKey();
  return (day===now?'今天':day.startsWith(now.slice(0,4))?day.slice(5).replace('-','/') :day)
    +(due.length>10?' '+due.slice(11):'');
}
function scopeId(raw:string){
  const id=raw.trim().match(/^(?:siyuan:\/\/blocks\/)?(\d{14}-[a-z0-9]{7})(?:\?.*)?$/)?.[1];
  if(!validId(id)) throw new Error('请粘贴思源文档链接或块 ID。');
  return id;
}

export class TodoPanel {
  private readonly el:HTMLDialogElement;
  private readonly returnFocus?:HTMLElement;
  private readonly off:()=>void;
  private state?:TodoState;
  private rows:NativeTodo[]=[];
  private works?:TodoRef[];
  private notebooks:TodoRef[]=[];
  private activeWork?:string;
  private workName?:string;
  private view:TodoView;
  private keyword?:string;
  private exitSearch=false;
  private next?:string;
  private stack:(string|undefined)[]=[undefined];
  private parent?:NativeTodo;
  private source?:string;
  private literal=false;
  private sequence=0;
  private closed=false;
  private job?:Promise<void>;
  private writing=false;
  private unconfirmed=false;
  private refreshTimer?:ReturnType<typeof setTimeout>;
  private dirty=false;

  constructor(private readonly api:TodoService, private readonly ui:UiPort,private readonly seed:TodoSeed, private readonly onClose:()=>void) {
    this.activeWork=!seed.text && !seed.bind && validId(seed.workId)?seed.workId:undefined;
    this.view=this.activeWork?'all':'inbox';
    this.source=seed.text && !seed.bind ? seed.blockId || seed.documentId : undefined;
    const doc=ui.doc;
    this.returnFocus=doc.activeElement as HTMLElement|undefined;
    this.el=doc.createElement('dialog');
    this.el.className='hwb-inbox';
    markPluginRoot(this.el,ui.name);
    this.el.setAttribute('aria-label','待办收集箱');
    this.el.innerHTML=`<style>${scopePluginStyles(TODO_CSS,ui.name)}</style>
      <header><strong data-heading>待办</strong>${button('work','返回工作区','hidden')}<span class="to-spacer"></span>
      ${button('search','<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.7"/><path d="m10 10 4 4"/></svg>','aria-label="搜索待办" aria-expanded="false" title="搜索待办" class="to-icon"')}
      ${button('settings','收集范围','aria-expanded="false"')}
      ${button('reload','↻','aria-label="刷新待办" title="刷新待办" class="to-icon"')}
      ${button('close','×','aria-label="关闭" class="to-icon"')}</header>
      <div data-settings hidden></div>
      <div data-main>
        <nav aria-label="待办筛选"></nav>
        <form data-search hidden role="search"><div class="to-line">
          <input maxlength="120" autocomplete="off" data-query role="searchbox" aria-label="搜索待办标题" placeholder="按标题搜索当前列表">
          <button type="submit">搜索</button>${button('end-search','取消','aria-label="退出搜索"')}
        </div></form>
        <form data-add><div class="to-line">
          <input maxlength="500" autocomplete="off" data-title aria-label="新待办" placeholder="添加待办，例如「明天下午3点联系供应商」">
          <button aria-label="添加待办" type="submit" class="to-submit">↑</button>
        </div><div data-preview hidden></div><div data-location hidden></div>
        <div data-uncertain hidden>写入结果未确认，请先核对原文。 ${button('checked','我已核对，允许再次添加')}</div></form>
        <div data-results></div>
      </div><div role="status" aria-live="polite"></div>`;
    this.el.addEventListener('cancel',event=>{event.preventDefault();if(!this.writing) this.escape();});
    this.el.addEventListener('keydown',event=>{
      if(event.isComposing && (event.key==='Enter' || event.key==='Escape')) {event.preventDefault();return;}
      if(!event.isComposing && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
         event.key.toLowerCase()==='f' && !this.get('[data-main]').hidden){
        event.preventDefault();
        event.stopPropagation();
        this.run(()=>this.searchMode(true));
        return;
      }
      trapDialogKey(event,this.el,this.writing,()=>this.escape());
    });
    this.el.addEventListener('click',event=>this.click(event));
    this.el.addEventListener('submit',event=>{
      event.preventDefault();
      const form=event.target as HTMLFormElement;
      if(form.hasAttribute('data-search')) this.run(async()=>{
        if(this.keyword===undefined) return;
        this.guardSearch();
        this.keyword=this.query.value.trim();
        this.query.value=this.keyword;
        await this.load();
      });
      else if(form.hasAttribute('data-add') && this.keyword===undefined) this.run(()=>this.add(),true);
      else if(form.hasAttribute('data-edit')) this.run(()=>this.save(form),true);
      else if(form.hasAttribute('data-doc')) this.run(()=>this.collectDocument(scopeId(this.get<HTMLInputElement>('[data-link]').value)),true);
    });
    this.title.value=seed.bind?'':seed.text?.slice(0,500) || '';
    this.literal=!!seed.text;
    this.title.oninput=()=>{this.literal=false;this.preview();};
    doc.body.append(this.el);
    if(this.el.showModal) this.el.showModal(); else this.el.setAttribute('open','');
    this.off=ui.listen(event=>this.changed(event));
    this.title.focus();
    this.run(async()=>{
      if(seed.bind && validId(seed.blockId)){
        const {task}=await api.bind(seed.blockId);
        this.view=task.done?'done':'all';
        this.activeWork=undefined;
        this.notice('已收集原生待办，原文保持不变。');
      }
      await this.load();
    },!!seed.bind);
  }
  private get<T extends HTMLElement=HTMLElement>(selector:string) {return this.el.querySelector<T>(selector)!;}
  private get title(){return this.get<HTMLInputElement>('[data-title]');}
  private get query(){return this.get<HTMLInputElement>('[data-query]');}
  private guardSearch(){
    if(this.el.querySelector('[data-edit]')) throw Error('请先保存或取消正在编辑的待办。');
  }
  private async searchMode(open:boolean){
    this.guardSearch();
    if(open && this.keyword!==undefined){this.query.focus();this.query.select();return;}
    const filtered=!!this.keyword;
    this.keyword=open?'':undefined;
    this.query.value='';
    this.get('[data-add]').hidden=open;
    this.get('[data-search]').hidden=!open;
    this.get('[data-to=search]').setAttribute('aria-expanded',String(open));
    this.focus();
    if(filtered) await this.load();
  }
  private notice(text=''){this.get('[role=status]').textContent=text;}
  private run(fn:()=>Promise<void>,write=false){
    if(this.job || this.closed) return;
    this.notice();
    this.el.setAttribute('aria-busy','true');
    this.writing=write;
    this.title.readOnly=write;
    this.query.readOnly=true;
    this.job=Promise.resolve().then(fn).catch(e=>{if(!this.closed)this.notice(message(e));}).finally(()=>{
      this.job=undefined;
      this.writing=false;
      if(this.closed) return;
      this.el.removeAttribute('aria-busy');
      this.title.readOnly=false;
      this.query.readOnly=false;
      // Removing the focused scope/row leaves Electron's focus on body.
      // Return it to a visible control so Escape still reaches the dialog.
      if(this.ui.doc.activeElement===this.ui.doc.body) this.focus();
      if(this.exitSearch){
        this.exitSearch=false;
        if(this.keyword!==undefined) this.run(()=>this.searchMode(false));
      }
      if(this.dirty) this.requestRefresh();
    });
  }
  private changed(event:CustomEvent) {
    if(!this.state || this.closed || event.detail?.cmd!=='transactions') return;
    const data=event.detail?.data;
    if(!Array.isArray(data)) return;
    const {scopes,inbox}=this.state;
    const roots:unknown=event.detail.context?.rootIDs;
    const notebook=scopes.some(s=>s.kind==='notebook');
    const tracksRoot=(id:string)=>inbox?.id===id || scopes.some(s=>s.kind==='document' && s.id===id)
      || this.rows.some(r=>r.rootId===id);
    // Title edits normally report the paragraph ID, not its list item.
    if(Array.isArray(roots) && roots.some(tracksRoot)) return this.requestRefresh();
    if(!this.rows.length && !inbox && !scopes.length) return;
    const relevant=data.some(tx=>Array.isArray(tx?.doOperations) && tx.doOperations.some((op:{id?:string;data?:unknown})=>
      this.rows.some(r=>r.id===op.id) || (typeof op.data==='string' && op.data.includes('NodeListItem')
        && op.data.includes('subtype="t"') && (notebook || this.rows.some(r=>String(op.data).includes(r.id))))));
    if(relevant) this.requestRefresh();
  }
  private requestRefresh(){
    this.dirty=true;
    clearTimeout(this.refreshTimer);
    if(this.job || this.get('[data-main]').hidden || this.el.querySelector('[data-edit]')) return;
    this.refreshTimer=setTimeout(()=>{
      if(this.closed || this.job || this.el.querySelector('[data-edit]') || this.get('[data-main]').hidden) return;
      this.dirty=false;
      this.run(()=>this.load(false));
    },450);
  }
  private escape(){
    // Escape during a search read must not close the dialog and lose the add draft.
    if(this.job && this.keyword!==undefined && this.get('[data-settings]').hidden) this.exitSearch=true;
    else if(this.job) void this.dispose();
    else if(!this.get('[data-settings]').hidden) this.run(()=>this.backFromSettings());
    else if(this.el.querySelector('[data-edit]')) this.cancelEdit();
    else if(this.keyword!==undefined) this.run(()=>this.searchMode(false));
    else if(this.parent) this.resetInput();
    else void this.dispose();
  }
  async dispose(){
    if(this.closed) return;
    this.closed=true;
    ++this.sequence;
    clearTimeout(this.refreshTimer);
    this.off();
    this.el.remove();
    this.onClose();
    if(this.returnFocus?.isConnected) this.returnFocus.focus({preventScroll:true});
    await this.job;
  }
  focus(){
    const input=this.keyword===undefined ? this.title : this.query;
    const target=this.get('[data-main]').hidden ? this.get('[data-to=settings]') : input;
    target.focus({preventScroll:true});
  }
  private async load(first=true){
    if(this.closed) return;
    const seq=++this.sequence;
    clearTimeout(this.refreshTimer);
    this.dirty=false;
    // Invalidate action targets if a view change or a failed read leaves old rows behind.
    this.rows=[];
    this.next=undefined;
    this.get('[data-results]').replaceChildren();
    const state=await this.api.read();
    if(this.closed || seq!==this.sequence) return;
    this.state=state;
    if(first) this.stack=[undefined];
    if(!state.inbox && !this.notebooks.length) this.notebooks=await this.api.kernel.notebooks();
    if(this.closed) return;
    const work=this.activeWork;
    if(work){
      this.workName??=(await this.ui.works(work))[0]?.title || '工作区待办';
      this.get('[data-heading]').textContent=this.workName;
    }else this.get('[data-heading]').textContent='待办';
    if(this.closed) return;
    this.tabs();
    this.preview();
    if(!this.get('[data-settings]').hidden) this.renderSettings();
    const page=await this.api.page(state,this.view,work,this.stack.at(-1),this.keyword);
    if(this.closed || seq!==this.sequence) return;
    this.rows=page.rows;
    this.next=page.next;
    this.renderRows();
  }
  private tabs(){
    this.get('[data-to=work]').hidden=!!this.activeWork || !this.seed.workId;
    this.get('nav').innerHTML=(Object.keys(labels) as TodoView[]).map(k=>
      button('tab',this.activeWork && k==='inbox'?'‹ 收集箱':labels[k],`data-tab="${k}" aria-pressed="${k===this.view}"`)).join('');
  }
  private preview(){
    const raw=this.title.value;
    const parsed=parseTodoInput(raw);
    const preview=this.get('[data-preview]');
    const hints:string[]=[];
    if(this.parent) hints.push(button('cancel-child',esc('子任务 · '+this.parent.title.slice(0,30))+' ×'));
    if(this.source) hints.push(button('clear-source','关联原文 ×'));
    if(parsed.due || parsed.important){
      const text=[parsed.due && dateText(parsed.due),parsed.important && '重要'].filter(Boolean).join(' · ');
      hints.push(button('literal',this.literal?'识别为 '+text:text+' ×','title="切换原样保存与自动识别"'));
    }
    preview.innerHTML=hints.join('');
    preview.hidden=!hints.length;
    const location=this.get('[data-location]');
    location.hidden=!!this.state?.inbox || !this.state || !!this.parent || !raw.trim();
    if(!location.hidden && this.state?.pendingInbox){
      const selected=this.notebooks.find(n=>n.id===this.state?.pendingInbox?.box);
      location.textContent=selected ? '继续在「'+selected.title+'」核对上次创建的收集箱。':'请先打开上次选择的笔记本，再刷新待办。';
    } else if(!location.hidden && !location.childElementCount){
      location.innerHTML=this.notebooks.length ? `首次添加将在 <select aria-label="存放收集箱的笔记本" data-destination>${this.notebooks.length>1?'<option value="">选择笔记本</option>':''}${options(this.notebooks)}</select> 创建「待办收集箱」`:'请先打开一个笔记本，再刷新待办。';
    }
  }
  private resetInput(){
    this.parent=undefined;
    this.source=undefined;
    this.title.value='';
    this.literal=false;
    this.title.placeholder='添加待办，例如「明天下午3点联系供应商」';
    this.preview();
  }
  private async add(){
    const raw=this.title.value.trim();
    if(!raw) {this.title.focus();return;}
    if(!this.state) throw Error('请先刷新待办。');
    const parsed=this.literal?{title:raw}:parseTodoInput(raw);
    const workId=this.parent?this.state.items[this.parent.id]?.workId:this.activeWork;
    if(this.unconfirmed) return;
    let warning:string|undefined;
    try {
      ({warning}=await this.api.add({title:parsed.title,notebook:this.el.querySelector<HTMLSelectElement>('[data-destination]')?.value,
        source:this.source,parent:this.parent,fields:{due:parsed.due,important:parsed.important,workId}}));
    }catch(error){
      if(error instanceof UnconfirmedAppend) {
        this.unconfirmed=true;
        this.get('[data-uncertain]').hidden=false;
        this.get<HTMLButtonElement>('.to-submit').disabled=true;
        return;
      }
      throw error;
    }
    this.resetInput();
    if(this.view==='done' || this.view==='later' || this.view==='today') this.view=this.activeWork?'all':'inbox';
    if(this.view==='inbox' && workId) this.view='all';
    try{await this.load();}
    catch{this.notice(warning || '已写入思源，列表刷新失败。请刷新查看，无需再次添加。');return;}
    this.notice(warning || '已添加到思源');
    this.title.focus();
  }

  private renderRows(){
    const state=this.state!;
    const today=todayKey();
    const byId=new Map(this.rows.map(t=>[t.id,t]));
    const list=this.rows.map(t=>{
      const m=state.items[t.id];
      const due=m?.due;
      const parent=t.parentId && byId.get(t.parentId);
      const titles=[parent?'子任务 · '+esc(parent.title.slice(0,34)):t.parentId && '子任务',m?.workId && !this.activeWork && '已分配'].filter(Boolean);
      return `<article data-id="${t.id}">
        <div class="to-row">
          ${button('toggle',t.done?'✓':'',`role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.title)}"`)}
          <button class="to-task" type="button" data-to="edit" aria-expanded="false">
            <span>${m?.important?'<b aria-label="重要">★</b> ':''}${esc(t.title)}</span>
            ${titles.length?' <small>'+titles.join(' · ')+'</small>':''}
          </button>
          ${due?`<time datetime="${due}" class="${!t.done && due.slice(0,10)<today?'to-late':''}">${dateText(due)}</time>`:''}
          ${m?.source?button('source','来源','aria-label="查看来源" title="查看来源"'):''}
          ${button('open','<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>','aria-label="在思源中打开待办" title="在思源中打开待办"')}
        </div></article>`;
    }).join('');
    const pagination=(this.stack.length>1 || this.next) ? `<footer>
      ${button('prev','上一页',this.stack.length===1?'disabled':'')}
      第 ${this.stack.length} 页 ${button('next','下一页',this.next?'':'disabled')}</footer>`:'';
    const hint=this.next?'本页没有符合条件的待办，可继续翻页。':this.stack.length>1?'已到最后一页。'
      :this.keyword?'当前列表没有匹配的待办。':empty[this.view];
    this.get('[data-results]').innerHTML=(list || `<p class="to-empty">${hint}</p>`)+pagination;
    this.get('[data-results]').scrollTop=0;
  }
  private cancelEdit(){
    this.el.querySelector('[data-edit]')?.remove();
    this.el.querySelector('[data-to="edit"][aria-expanded="true"]')?.setAttribute('aria-expanded','false');
    if(this.dirty) this.requestRefresh();
  }
  private async edit(task:NativeTodo,btn:HTMLButtonElement){
    const open=btn.getAttribute('aria-expanded')==='true';
    this.cancelEdit();
    if(open) return;
    const m=this.state!.items[task.id];
    const day=m?.due?.slice(0,10) || '';
    const clock=m?.due?.slice(11) || '';
    const row=btn.closest('article')!;
    btn.setAttribute('aria-expanded','true');
    row.insertAdjacentHTML('beforeend',`<form data-edit>
      <div class="to-line">
        <label>到期 <input type="date" name="day" value="${day}"></label>
        <input type="time" aria-label="时间" name="clock" value="${clock}">
        <label><input type="checkbox" name="important" ${m?.important?'checked':''}> 重要</label>
      </div>
      <div class="to-line"><label hidden>工作区 <select name="work"><option value="">未分配</option>
        ${m?.workId?`<option value="${m.workId}" selected>保留原工作区</option>`:''}</select></label>
        ${button('works',m?.workId?'更改工作区':'分配到工作区')}</div>
      <div class="to-line">
        ${button('child','＋ 子任务')}
        ${m?.manual?button('unlink','停止单独收集','title="只取消单独关联，保留思源原文"'):''}
        <span class="to-spacer"></span>
        ${button('cancel','取消')}
        <button type="submit" class="to-primary">保存</button>
      </div>
    </form>`);
    if(this.works) await this.loadWorks(row,m?.workId);
  }
  private async loadWorks(row:Element,selected?:string){
    const dropdown=row.querySelector<HTMLSelectElement>('select[name=work]')!;
    const btn=row.querySelector<HTMLButtonElement>('[data-to=works]')!;
    const current=selected || dropdown.value;
    this.works??=(await this.ui.works()).filter(w=>!w.unavailable && validId(w.id));
    if(!dropdown.isConnected) return;
    if(!this.works.length && !current){btn.textContent='暂无可选工作区';return;}
    dropdown.closest('label')!.hidden=false;
    dropdown.innerHTML='<option value="">未分配</option>'+options(this.works,current)
      +(current && !this.works.some(w=>w.id===current)?`<option value="${current}" selected>原工作区暂不可用</option>`:'');
    btn.hidden=true;
    if(!selected) dropdown.focus();
  }
  private taskOf(el:Element) {
    const id=el.closest('article')?.dataset.id;
    const task=this.rows.find(t=>t.id===id);
    if(!task) throw Error('待办已变化，请刷新。');
    return task;
  }
  private async save(form:HTMLFormElement){
    const task=this.taskOf(form);
    const value=(name:string)=>(form.elements.namedItem(name) as HTMLInputElement).value;
    const day=value('day'),clock=value('clock');
    if(clock && !day) throw Error('设置时间前，请先选择日期。');
    const fields:TodoFields={due:day ? day+(clock?'T'+clock:'') : undefined,
      important:(form.elements.namedItem('important') as HTMLInputElement).checked,workId:value('work') || undefined};
    await this.api.update(task,fields);
    await this.load();
    this.notice(fields.workId?'已保存，可在对应工作区查看。':'已保存。');
  }
  private async backFromSettings(){
    this.showSettings(false);
    await this.load();
  }
  private showSettings(on:boolean){
    this.get('[data-settings]').hidden=!on;
    this.get('[data-main]').hidden=on;
    const btn=this.get('[data-to=settings]');
    btn.setAttribute('aria-expanded',String(on));
    btn.textContent=on?'返回待办':'收集范围';
    this.get('[data-to=reload]').hidden=on;
    this.get('[data-to=search]').hidden=on;
    this.get('[data-to=work]').hidden=on || !!this.activeWork || !this.seed.workId;
    this.notice();
    if(!on && this.dirty) this.requestRefresh();
  }
  private renderSettings(){
    const {scopes,inbox}=this.state!;
    const boxes=this.notebooks.filter(n=>!scopes.some(s=>s.kind==='notebook' && s.id===n.id));
    this.get('[data-settings]').innerHTML=`
      <h3>收集范围</h3>
      <p>默认只收集新建和手动选中的待办。移除范围会保留思源原文。</p>
      ${inbox ? button('inbox-doc','打开收集箱文档 ↗'):''}
      ${scopes.map((s,i)=>`<div class="to-row"><small>${s.kind==='document'?'文档':'笔记本'}</small><span class="to-spacer">${esc(s.title)}</span>${button('remove','移除',`data-index="${i}"`)}</div>`).join('')}
      <h3>添加文档</h3>
      ${this.seed.documentId?button('current','收集当前文档的待办'):''}
      <form data-doc class="to-line"><input class="to-spacer" data-link placeholder="粘贴思源文档链接或块 ID" aria-label="思源文档链接或块 ID" required> <button type="submit">添加</button></form>
      <h3>添加笔记本</h3>
      <div class="to-line"><select data-box class="to-spacer" aria-label="笔记本">
        <option value="">选择笔记本…</option>${options(boxes)}</select>
        ${button('collect','收集该笔记本')}</div>`;
  }
  private async collectDocument(id:string){
    const ref=await this.api.kernel.document(id);
    if(!ref) throw Error('找不到这篇文档，请检查链接和笔记本。');
    await this.scope({...ref,kind:'document'},true);
  }
  private async scope(scope:TodoScope,enable:boolean){
    this.state=await this.api.setScope(scope,enable);
    if(!enable) {
      this.rows=[];
      this.get('[data-results]').replaceChildren();
      if(this.parent){
        this.parent=undefined;
        this.title.placeholder='添加待办';
        this.preview();
      }
    }
    this.renderSettings();
    this.dirty=true;
    this.notice(enable?'已加入收集范围。':'已移除范围，思源原文保留。');
  }
  private async jump(id:string){
    await this.ui.openBlock(id);
    if(!this.closed) void this.dispose();
  }
  private click(event:Event){
    const btn=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-to]');
    if(!btn || this.closed || btn.disabled) return;
    const action=btn.dataset.to;
    if(action==='close'){if(!this.writing)void this.dispose();return;}
    if(this.job){
      if(action==='end-search' && !this.writing) this.exitSearch=true;
      return;
    }
    this.run(async()=>{
      switch(action){
        case 'search': return this.searchMode(this.keyword===undefined);
        case 'end-search': return this.searchMode(false);
        case 'tab':
          this.view=btn.dataset.tab as TodoView;
          if(this.view==='inbox') this.activeWork=undefined;
          return this.load();
        case 'work':
          this.activeWork=this.seed.workId;
          this.view='all';
          return this.load();
        case 'reload':
          this.notebooks=[];
          this.workName=undefined;
          this.works=undefined;
          this.get('[data-location]').replaceChildren();
          return this.load();
        case 'prev': if(this.stack.length>1)this.stack.pop();return this.load(false);
        case 'next': if(this.next)this.stack.push(this.next);return this.load(false);
        case 'settings':
          if(!this.get('[data-settings]').hidden) return this.backFromSettings();
          this.state=await this.api.read();
          this.notebooks=await this.api.kernel.notebooks();
          this.renderSettings();
          this.showSettings(true);
          return;
        case 'inbox-doc': return this.jump(this.state!.inbox!.id);
        case 'current': return this.collectDocument(this.seed.documentId!);
        case 'collect': {
          const box=this.notebooks.find(n=>n.id===this.get<HTMLSelectElement>('[data-box]').value);
          if(!box) throw Error('请先选择要收集的笔记本。');
          return this.scope({...box,kind:'notebook'},true);
        }
        case 'remove': return this.scope(this.state!.scopes[Number(btn.dataset.index)],false);
        case 'checked':
          this.unconfirmed=false;
          this.get('[data-uncertain]').hidden=true;
          this.get<HTMLButtonElement>('.to-submit').disabled=false;
          return;
        case 'cancel': return this.cancelEdit();
        case 'clear-source': this.source=undefined;this.preview();return;
        case 'literal': this.literal=!this.literal;this.preview();return;
        case 'cancel-child': return this.resetInput();
      }
      const task=this.taskOf(btn);
      const m=this.state!.items[task.id];
      switch(action){
        case 'open': return this.jump(task.id);
        case 'source': return this.jump(m.source!);
        case 'toggle':
          await this.api.toggle(task);
          await this.load(false);
          if(!this.rows.length && this.stack.length>1){this.stack.pop();await this.load(false);}
          return;
        case 'unlink':
          await this.api.update(task,m,{manual:false});
          await this.load();
          this.notice('已停止单独收集。属于所选范围的待办仍会显示。');
          return;
        case 'works': return this.loadWorks(btn.closest('article')!);
        case 'edit': return this.edit(task,btn);
        case 'child':
          if(this.title.value.trim()) throw Error('请先保存上方正在输入的待办。');
          this.cancelEdit();
          if(this.keyword!==undefined) await this.searchMode(false);
          if(this.closed) return;
          this.parent=task;
          this.title.placeholder='添加子任务';
          this.title.focus();
          this.preview();
      }
    },['toggle','unlink','collect','remove','current'].includes(action || ''));
  }
}
