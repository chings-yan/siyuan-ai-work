import {taskDestination,taskLabels} from './labels.ts';
import { isValidDocumentRootId as validId } from '../core.ts';
import { categoryFilter, categoryInput, categoryName, categoryNames, categoryOptions, categorySuggestions } from '../category.ts';
import { markPluginRoot, scopePluginStyles } from '../plugin-identity.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';
import { scopesOf, sourceKey, within } from './projection.ts';
import { dayOffset, parseTodoInput, todayKey } from './date.ts';
import { UnconfirmedAppend } from './inbox-id.ts';
import { TodoService, type TodoView, type TodoState, type TodoFields, type TodoSchedule } from './service.ts';
import { TODO_CSS, INLINE_TODO_CSS } from './styles.ts';
import type { NativeTodo, TodoFilters, TodoSeed, TodoRef, TodoScope, WorkGroupScope } from './types.ts';

import {DailyPanel,DAILY_CSS} from './daily-panel.ts';
import {ExtractPanel,EXTRACT_CSS} from './extract-panel.ts';
import type {TodoDaily} from './daily.ts';
import type {TodoAssistant} from './assistant.ts';
import type {TodoHermes} from './hermes.ts';

interface UiPort {
  host?:HTMLElement;
  onSection?:(section:'tasks'|'inbox')=>void;
  tools?:{daily:TodoDaily;hermes:TodoHermes;assistant:(rootId?:string)=>TodoAssistant};
  name:string;
  doc:Document;
  works:(id?:string)=>Promise<(TodoRef & {unavailable?:boolean})[]>;
  verifyGroupWork?(id:string,group:WorkGroupScope):Promise<boolean>;
  openBlock:(id:string)=>Promise<void>;
  listen:(onChange:(event:CustomEvent)=>void)=>()=>void;
}
const unavailableFilter='unavailable';
const labels:Record<TodoView,string>={inbox:taskLabels.inbox,today:taskLabels.today,later:taskLabels.later,all:taskLabels.open,done:taskLabels.done};
const empty:Record<TodoView,string>={inbox:'未分配工作区的任务会留在这里',today:'今天没有到期或逾期的任务',later:'明天及以后到期的任务会显示在这里',all:'暂时没有未完成的任务',done:'完成的任务将显示在这里'};
const esc=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const button=(action:string,title:string,attrs='')=>`<button type="button" data-to="${action}" ${attrs}>${title}</button>`;
// The icons are decorative. Keep the view name and the button labels as text.
const glyph=(path:string)=>`<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const viewIcons:Record<TodoView,string>={
  inbox:glyph('M2 11 5 4h10l3 7v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z M2 11h5l1 2h4l1-2h5'),
  today:glyph('M5 4h10q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z M6 2v4m8-4v4M3 8h14 M8 11h4v3H8z'),
  later:glyph('M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M10 5v5l3.5 2'),
  all:glyph('M3 5h1m3 0h10M3 10h1m3 0h10M3 15h1m3 0h10'),
  done:glyph('m3.5 10 4.5 4.5L16.5 6'),
};
const assistantIcon=glyph('M8 3c.7 5.2 1.8 6.3 7 7-5.2.7-6.3 1.8-7 7-.7-5.2-1.8-6.3-7-7 5.2-.7 6.3-1.8 7-7ZM16 1.5v5m-2.5-2.5h5');
const options=(refs:TodoRef[],current='')=>refs.filter(r=>validId(r.id)).map(r=>`<option value="${r.id}" ${current===r.id?'selected':''}>${esc(r.title)}</option>`).join('');
const message=(e:unknown)=>e instanceof Error?e.message:'暂时无法读取任务，请稍后再试。';
function dateText(due:string){
  const day=due.slice(0,10), now=todayKey();
  return (day===now?'今天':day.startsWith(now.slice(0,4))?day.slice(5).replace('-','/') :day)
    +(due.length>10?' '+due.slice(11):'');
}
function scheduleInputs({due,endTime}:TodoSchedule){
  // A native time input cannot display 24:00. Map the end's midnight to
  // the exclusive day boundary and label it when present.
  const end=endTime==='24:00'?'00:00':endTime;
  return `<label>日期 <input type="date" name="day" value="${due?.slice(0,10) || ''}"></label>
    <label>开始 <input type="time" name="clock" value="${due?.slice(11) || ''}"></label>
    <label>结束 <input type="time" name="endTime" title="可选，00:00 表示当天结束" value="${end || ''}"></label>
    <small data-midnight ${end==='00:00'?'':'hidden'}>至当天 24:00</small>`;
}
function noteInput(note=''){
  return `<label class="to-note">备注<textarea name="note" maxlength="500" rows="2" placeholder="选填，仅显示在工作台">${esc(note)}</textarea></label>`;
}
const dateChoices=()=>button('due-today','今天')+button('due-tomorrow','明天')+button('due-clear','清除日期');
const addSchedule=()=>scheduleInputs({})+'<div class="to-dates">'+dateChoices()+'</div>';
function readSchedule(form:HTMLFormElement):TodoSchedule{
  const value=(name:string)=>(form.elements.namedItem(name) as HTMLInputElement).value;
  const day=value('day'),clock=value('clock'),end=value('endTime');
  if((clock || end) && !day)throw Error('设置时间前，请先选择日期。');
  return {due:day ? day+(clock?'T'+clock:'') : undefined,endTime:end==='00:00'?'24:00':end || undefined};
}
function scopeId(raw:string){
  const id=raw.trim().match(/^(?:siyuan:\/\/blocks\/)?(\d{14}-[a-z0-9]{7})(?:\?.*)?$/)?.[1];
  if(!validId(id)) throw new Error('请粘贴思源文档链接或块 ID。');
  return id;
}

export class TodoPanel {
  private readonly el:HTMLElement;
  private readonly events:AbortController;
  private section:'tasks'|'inbox';
  private readonly returnFocus?:HTMLElement;
  private readonly off:()=>void;
  private state?:TodoState;
  private rows:NativeTodo[]=[];
  // Keep an in-progress draft attached to its original scope across tab changes.
  private assignment?:string;
  private draftGroup?:WorkGroupScope;
  private otherCategory?:string;
  private works?:ReadonlyMap<string,string>;
  private added=false;
  private notebooks:TodoRef[]=[];
  private activeWork?:string;
  private workName?:string;
  private view:TodoView;
  private keyword?:string;
  private filterOpen=false;
  private scopeFilter='';
  private category?:string;
  private categories:string[]=[];
  private categoryTouched=false;
  private flagged=false;
  private planDay?:string;
  private week=0;
  private undo?:NativeTodo;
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
  private toolsLifetime?:AbortController;
  private toolsBusy=false;
  private toolsSaved=0;
  private toolDraft?:string;
  private unconfirmed=false;
  private refreshTimer?:ReturnType<typeof setTimeout>;
  private dirty=false;

  constructor(private readonly api:TodoService, private readonly ui:UiPort,private readonly seed:TodoSeed, private readonly onClose:(added?:boolean)=>void) {
    this.activeWork=!seed.text && !seed.bind && validId(seed.workId)?seed.workId:undefined;
    this.view=this.activeWork?'all':seed.view??(ui.host||seed.group?'all':'inbox');
    this.section=this.view==='inbox'?'inbox':'tasks';
    this.draftGroup=this.group;
    this.assignment=this.activeWork??this.onlyWork(this.draftGroup);
    this.category=seed.category;
    this.works=seed.workNames?.size && (!this.assignment || seed.workNames.has(this.assignment)) ? seed.workNames : undefined;
    this.source=seed.text && !seed.bind ? seed.blockId || seed.documentId : undefined;
    const doc=ui.doc;
    this.events=new (doc.defaultView?.AbortController??AbortController)();
    const {signal}=this.events;
    const dialog=ui.host?undefined:doc.createElement('dialog');
    this.el=dialog??doc.createElement('section');
    this.el.className='hwb-inbox';
    markPluginRoot(this.el,ui.name);
    const title=seed.compose?taskLabels.create:this.listTitle();
    this.el.setAttribute('aria-label',title);
    if(seed.compose)this.el.dataset.compose='';
    if(ui.host)this.el.dataset.inline='';
    this.el.innerHTML=`<style>${scopePluginStyles(ui.host?TODO_CSS+INLINE_TODO_CSS:TODO_CSS,ui.name)}</style>
      ${seed.compose?'<header><strong>'+taskLabels.create+'</strong>'+(seed.group?'<span data-add-group>'+esc(seed.group.name||'未分组')+'</span>':'')+'</header><div data-main><div class="to-list">':`
      <header><strong data-heading>${esc(title)}</strong>${button('work',glyph('M12 4 6 10l6 6')+'<span>返回工作区</span>','hidden aria-label="返回工作区" title="返回工作区"')}<span class="to-spacer"></span>
      ${button('filter','<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M1 4h3m4 0h7M1 12h7m4 0h3"/><circle cx="6" cy="4" r="2"/><circle cx="10" cy="12" r="2"/></svg>','aria-label="筛选来源与重要事项" title="筛选来源与重要事项" aria-expanded="false" class="to-icon"')}
      ${ui.tools?button('tools',assistantIcon+'AI 与提醒','title="AI 写入任务与每日提醒" aria-expanded="false"'):''}
      ${button('search','<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.7"/><path d="m10 10 4 4"/></svg>','aria-label="搜索任务" aria-expanded="false" title="搜索任务" class="to-icon"')}
      ${button('settings','收集范围','aria-expanded="false"')}
      ${button('reload',glyph('M16.5 8a6.8 6.8 0 1 0-.6 5.5 M16.5 3.5V8H12'),'aria-label="刷新任务" title="刷新任务" class="to-icon"')}
      ${button('close',glyph('M5 5l10 10M5 15 15 5'),'aria-label="关闭" title="关闭" class="to-icon"')}</header>
      <div data-tools hidden><nav aria-label="任务助手">
        ${button('extract','AI 写入')}${button('daily','每日提醒')}</nav>
        <div data-tool-body></div>
      </div>
      <div data-settings hidden></div>
      <div data-main>
        <nav aria-label="任务筛选">${(Object.keys(labels) as TodoView[]).map(k=>
          button('tab','<span class="to-symbol">'+viewIcons[k]+'</span><span>'+labels[k]+'</span>','data-tab="'+k+'"')).join('')}</nav>
        <div class="to-list">
          <div class="to-list-heading"><h2 data-view-title></h2>
            <select data-category-filter aria-label="筛选任务分类" hidden></select><span data-view-count></span></div>
          <div data-filters class="to-line" hidden>
            <select data-origin aria-label="只查看指定来源" class="to-spacer"></select>
            <label><input type="checkbox" data-flag>仅重要</label>${button('reset-filter','清除')}
          </div>
          <div data-week hidden></div>
          <form data-search hidden role="search"><div class="to-line">
            <input maxlength="120" autocomplete="off" data-query role="searchbox" aria-label="搜索任务名称" placeholder="按任务名称搜索">
            <button type="submit">搜索</button>${button('end-search','取消','aria-label="退出搜索"')}
          </div></form>`}
          <form data-add>
          ${seed.compose?'<span class="to-label">'+taskLabels.name+'</span>':''}
          <div class="to-line">
            <input maxlength="500" autocomplete="off" data-title aria-label="${taskLabels.name}" placeholder="${seed.compose?'例如：明天下午3点联系供应商':'任务名称，例如「明天下午3点联系供应商」'}">
            <label class="to-star" title="标为重要"><input type="checkbox" name="important" aria-label="标为重要"><span>重要</span></label>
            ${seed.compose?'':`<button aria-label="${taskLabels.create}" type="submit" class="to-submit" title="${taskLabels.create}">${glyph('M4 10h12M10 4v12')}</button>`}
          </div><div data-preview hidden></div>
          ${seed.compose?'<div data-add-schedule>'+addSchedule()+'</div>':''}
          <div data-assignment>
            <span data-parent-work hidden></span>
            <div data-assign-controls>
              <span>归属</span>
              ${button('assign','选择工作区','aria-label="选择新任务归属"')}
              <select data-add-work aria-label="新任务归属" hidden></select>
            </div>
            <label data-add-category>分类 ${categoryInput('category',this.category,[])}</label>
            ${seed.compose?'':button('schedule','时间与备注','aria-expanded="false"')}
          </div>
          ${seed.compose?'':'<div data-add-schedule hidden></div>'}
          <div data-add-note ${seed.compose?'':'hidden'}>${seed.compose?noteInput():''}</div>
          <div data-location hidden></div>
          <div data-uncertain hidden>写入结果未确认，请先核对原文。 ${button('checked','我已核对，允许再次添加')}</div>
          ${seed.compose?`<footer>${button('close','取消')}<button type="submit" class="to-primary to-submit">添加</button></footer>`:''}
          </form>
          ${seed.compose?'':'<div data-results></div>'}
        </div>
      </div><div data-todo-notice role="status" aria-live="polite"></div>`;
    if(ui.host&&!seed.compose){
      this.get('[data-to=close]').hidden=true;
      const heading=this.get('[data-heading]');
      heading.setAttribute('role','heading');heading.setAttribute('aria-level','2');
      heading.after(this.get('[data-view-count]'));
      const nav=this.get('[data-main] nav');
      this.get('.to-list-heading').prepend(nav);
      this.get('[data-view-title]').hidden=true;
      nav.prepend(this.get('[data-tab=all]'));
      // The workbench already provides a permanent, independent inbox entry.
      if(ui.onSection)this.get('[data-tab=inbox]').hidden=true;
      if(seed.filters)this.restoreFilters(seed.filters);
      if(typeof seed.keyword==='string'){
        this.keyword=this.query.value=seed.keyword.slice(0,120);
        this.get('[data-add]').hidden=true;
        this.get('[data-search]').hidden=false;
        this.get('[data-to=search]').setAttribute('aria-expanded','true');
      }
      this.tabs();
    }
    if(dialog)dialog.addEventListener('cancel',event=>{event.preventDefault();if(!this.writing)this.escape();},{signal});
    this.el.addEventListener('keydown',event=>{
      if(this.toolsLifetime){
        if(event.key==='Escape' && !event.isComposing){event.preventDefault();event.stopPropagation();this.escape();}
        return;
      }
      if(event.isComposing && (event.key==='Enter' || event.key==='Escape')) {event.preventDefault();return;}
      if(!seed.compose && !event.isComposing && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
         event.key.toLowerCase()==='f' && !this.get('[data-main]').hidden){
        event.preventDefault();
        event.stopPropagation();
        this.run(()=>this.searchMode(true));
        return;
      }
      if(dialog)trapDialogKey(event,this.el,this.writing,()=>this.escape());
      else if(event.key==='Escape'&&!this.writing&&!this.job&&
        (this.keyword!==undefined||this.parent||this.el.querySelector('[data-edit],[data-settings]:not([hidden])'))){
        event.preventDefault();event.stopPropagation();this.escape();
      }
    },{signal});
    this.el.addEventListener('click',event=>this.click(event),{signal});
    this.el.addEventListener('input',event=>{
      const target=event.target as HTMLInputElement;
      if(target.name==='category'&&target.form?.hasAttribute('data-add'))this.categoryTouched=true;
      if(target.name==='important'&&target.form?.hasAttribute('data-add')){
        target.dataset.touched='';
        this.preview();
      }
      if(target.name==='endTime' && target.form){
        target.dataset.touched='';
        const hint=target.form.querySelector<HTMLElement>('[data-midnight]');
        if(hint)hint.hidden=target.value!=='00:00';
      }else if(target.name==='day' || target.name==='clock')target.dataset.touched='';
    },{signal});
    this.el.addEventListener('change',event=>{
      const target=event.target as HTMLInputElement;
      if(target.matches('[data-add-work]')){
        if(!this.writing && !this.parent && (!target.value || (this.draftGroup?.works??this.works)?.has(target.value))){
          this.assignment=target.value || undefined;
          this.assignmentControls();
          this.preview();
        }else target.value=this.assignment || '';
        return;
      }
      if(!target.matches('[data-flag],[data-origin],[data-category-filter]'))return;
      if(this.job || this.el.querySelector('[data-edit]')){
        this.filters();
        if(!this.job)this.notice('请先保存或取消正在编辑的任务。');
        return;
      }
      if(target.matches('[data-flag]'))this.flagged=target.checked;
      else if(target.matches('[data-category-filter]'))this.selectCategory(categoryFilter(target.value));
      else this.scopeFilter=target.value;
      this.run(()=>this.load());
    },{signal});
    this.el.addEventListener('submit',event=>{
      if(this.toolsLifetime)return;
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
      else if(form.hasAttribute('data-edit')) this.run(()=>this.save(form),true,form);
      else if(form.hasAttribute('data-doc')) this.run(()=>this.collectDocument(scopeId(this.get<HTMLInputElement>('[data-link]').value)),true);
    },{signal});
    this.assignmentControls();
    this.title.value=seed.bind?'':seed.text?.slice(0,500) || seed.draft?.slice(0,500) || '';
    this.literal=!!seed.text;
    this.title.oninput=()=>{
      this.toolDraft=undefined;this.literal=false;
      if(!this.title.value.trim()&&!this.parent)this.setDraftGroup(this.group);
      this.preview();
    };
    if(dialog){
      this.returnFocus=doc.activeElement as HTMLElement|undefined;
      doc.body.append(dialog);
      if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
      this.title.focus();
    }else ui.host!.append(this.el);
    this.off=seed.compose?()=>{}:ui.listen(event=>this.changed(event));
    this.run(async()=>{
      if(seed.bind && validId(seed.blockId)){
        const {task}=await api.bind(seed.blockId);
        this.view=task.done?'done':'all';
        this.activeWork=undefined;
        this.notice('已收集这项任务，原文保持不变。');
      }
      await this.load();
    },!!seed.bind);
  }
  private get<T extends HTMLElement=HTMLElement>(selector:string) {return this.el.querySelector<T>(selector)!;}
  // Explicitly opening the inbox temporarily leaves the work group. No
  // other tab, search or list filter can widen the inherited group scope.
  private get group(){return this.view==='inbox'?undefined:this.seed.group;}
  private onlyWork(group?:WorkGroupScope):string|undefined {
    return group?.works.size===1?group.works.keys().next().value:undefined;
  }
  private changeView(view:TodoView){
    const prior=this.group;
    this.view=view;
    if(view==='inbox')this.activeWork=undefined;
    if(prior===this.group)return;
    [this.category,this.otherCategory]=[this.otherCategory,this.category];
    this.undo=undefined;
    this.el.querySelector('[data-category-filter]')?.replaceChildren();
    // Changing the list must not reassign a draft already in progress.
    if(!this.title.value.trim()&&!this.parent&&!this.unconfirmed&&!this.draftNote?.value.trim()&&!this.draftStar.checked){
      this.setDraftGroup(this.group);
      if(!this.categoryTouched)this.draftCategory.value=this.category??'';
    }
  }
  private setDraftGroup(group?:WorkGroupScope){
    if(group===this.draftGroup)return;
    this.draftGroup=group;
    this.assignment=this.onlyWork(group);
    this.get('[data-add-work]').replaceChildren();
    this.assignmentControls();
  }
  private async verifyGroupWork(id:string|undefined,group:WorkGroupScope){
    if(!validId(id)||!group.works.has(id))throw Error('请选择本组的工作区。');
    const valid=this.ui.verifyGroupWork?await this.ui.verifyGroupWork(id,group):
      (await this.ui.works(id)).some(row=>row.id===id&&!row.unavailable);
    if(!valid)throw Error('工作区已移出本组或暂不可用，请重新打开后选择。');
  }
  private get title(){return this.get<HTMLInputElement>('[data-title]');}
  private get draftStar(){return this.get<HTMLInputElement>('[data-add] [name=important]');}
  private get draftNote(){return this.el.querySelector<HTMLTextAreaElement>('[data-add] [name=note]');}
  private get draftCategory(){return this.get<HTMLInputElement>('[data-add] [name=category]');}
  private selectCategory(category?:string){
    if(this.category && !this.categories.includes(this.category))this.get('[data-category-filter]').replaceChildren();
    this.category=category;
    // An explicit draft choice survives switching tabs and list filters.
    if(!this.categoryTouched)this.draftCategory.value=category??'';
  }
  private refreshCategories(state:TodoState){
    const names=categoryNames(state.items,this.group);
    if(names.length===this.categories.length&&names.every((name,i)=>name===this.categories[i]))return;
    this.categories=names;
    // Update suggestions without replacing the focused input or a pending IME draft.
    this.get('[data-add-category] datalist').innerHTML=categorySuggestions(names);
    if(!this.seed.compose)this.get('[data-category-filter]').replaceChildren();
  }
  private get query(){return this.get<HTMLInputElement>('[data-query]');}
  private guardSearch(){
    if(this.el.querySelector('[data-edit]')) throw Error('请先保存或取消正在编辑的任务。');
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
  private notice(text=''){this.get('[data-todo-notice]').textContent=text;}
  private run(fn:()=>Promise<void>,write=false,edit?:HTMLFormElement){
    if(this.job || this.closed) return;
    this.notice();
    this.el.setAttribute('aria-busy','true');
    this.writing=write;
    if(edit)edit.inert=true;
    this.title.readOnly=write;
    this.draftCategory.readOnly=write;
    const schedule=write?this.el.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('[data-add-schedule] input,[data-add] [name=important],[data-add] [name=note]'):[];
    for(const input of schedule)input.disabled=true;
    if(!this.seed.compose)this.query.readOnly=true;
    else{
      const submit=this.get<HTMLButtonElement>('.to-submit');
      submit.disabled=true;
      if(write)submit.textContent='添加中…';
    }
    this.get<HTMLSelectElement>('[data-add-work]').disabled=write;
    const destination=this.get<HTMLSelectElement>('[data-destination]');
    if(destination)destination.disabled=write;
    this.job=Promise.resolve().then(fn).catch(e=>{if(!this.closed)this.notice(message(e));}).finally(()=>{
      this.job=undefined;
      this.writing=false;
      if(edit)edit.inert=false;
      this.el.removeAttribute('aria-busy');
      if(this.closed) return;
      this.title.readOnly=false;
      this.draftCategory.readOnly=false;
      for(const input of schedule)input.disabled=false;
      if(!this.seed.compose)this.query.readOnly=false;
      else{
        const submit=this.get<HTMLButtonElement>('.to-submit');
        submit.disabled=this.unconfirmed || !this.title.value.trim();
        submit.textContent='添加';
      }
      this.get<HTMLSelectElement>('[data-add-work]').disabled=false;
      if(destination)destination.disabled=false;
      // Removing the focused scope/row leaves Electron's focus on body.
      // Return it to a visible control so Escape still reaches the dialog.
      if(!this.ui.host&&this.ui.doc.activeElement===this.ui.doc.body) this.focus();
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
    const items=this.state.items;
    if(!this.rows.length && !inbox && !scopes.length && !data.length)return;
    if(this.undo && Array.isArray(roots) && roots.includes(this.undo.rootId))return this.requestRefresh();
    const relevant=data.some(tx=>Array.isArray(tx?.doOperations) && tx.doOperations.some((op:{id?:string;data?:unknown})=>
      (typeof op.id==='string' && Object.hasOwn(items,op.id)) || this.rows.some(r=>r.id===op.id) || (typeof op.data==='string' && op.data.includes('NodeListItem')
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
  private showTools(tab?:'extract'|'daily'){
    const tools=this.ui.tools;
    if(!tools || this.toolsBusy)return;
    const draft=this.el.querySelector<HTMLTextAreaElement>('[data-tool-body] textarea');
    if(draft && !this.toolsSaved)this.toolDraft=draft.value;
    this.toolsLifetime?.abort();
    this.toolsLifetime=undefined;
    const box=this.get('[data-tools]'),root=this.get('[data-tool-body]');
    box.hidden=!tab;
    root.replaceChildren();
    this.get('[data-main]').hidden=!!tab;
    const control=this.get('[data-to=tools]');
    control.innerHTML=tab?this.backLabel:assistantIcon+'AI 与提醒';
    control.setAttribute('aria-expanded',String(!!tab));
    for(const key of ['settings','work','search','filter','reload'])this.get('[data-to='+key+']').hidden=!!tab;
    if(!tab){
      box.querySelector('style')?.remove();
      this.get('[data-to=work]').hidden=!!this.activeWork || !this.seed.workId;
      if(this.toolsSaved){
        this.toolsSaved=0;
        this.activeWork=undefined;
        this.changeView((this.ui.host&&this.view==='inbox')||this.seed.group&&!this.draftGroup?'inbox':'all');
        this.scopeFilter='';this.flagged=false;
        this.resetInput();
        this.toolDraft=undefined;
        if(this.keyword!==undefined){
          this.keyword=undefined;this.query.value='';
          this.get('[data-add]').hidden=false;this.get('[data-search]').hidden=true;
          this.get('[data-to=search]').setAttribute('aria-expanded','false');
        }
      }
      this.focus();return;
    }
    const lifetime=this.toolsLifetime=new AbortController();
    const signal=lifetime.signal;
    const busy=(value:boolean)=>{
      if(signal.aborted)return;
      this.toolsBusy=value;
      for(const action of ['close','tools','daily','extract'])this.get<HTMLButtonElement>('[data-to='+action+']').disabled=value;
    };
    for(const action of ['daily','extract'])this.get('[data-to='+action+']').setAttribute('aria-pressed',String(action===tab));
    const styles=this.ui.doc.createElement('style');
    styles.textContent=scopePluginStyles(tab==='daily'?DAILY_CSS:EXTRACT_CSS,this.ui.name);
    box.querySelector('style')?.remove();box.append(styles);
    const doc=this.seed.documentId || this.state?.inbox?.id || this.state?.scopes.find(s=>s.kind==='document')?.id;
    const ai=tools.assistant(doc);
    if(tab==='daily')new DailyPanel(root,tools.daily,ai,tools.hermes,signal);
    else if(!doc){
      root.innerHTML='<p>首次提取需要一个思源文档。可打开原文后再来，也可在下方创建独立收集箱。此操作不会调用模型。</p>'+
        '<div class="to-line"><select class="to-spacer" aria-label="新建收集箱的位置" data-ai-book><option value="">选择笔记本</option>'+options(this.notebooks)+'</select>'+
        button('create-inbox','创建收集箱')+'</div>';
    }
    else new ExtractPanel(root,this.api,ai,{signal,
      draft:this.toolDraft??(this.title.value===this.seed.text && this.seed.aiText || this.title.value),
      source:this.source,workId:this.assignment,workTitle:this.assignment?this.workLabel(this.assignment):undefined,
      category:this.draftCategory.value,group:this.draftGroup,
      verifyWork:async(id,group)=>{
        if(group)return this.verifyGroupWork(id,group);
        const works=await this.ui.works(id);
        if(!works.some(w=>w.id===id&&!w.unavailable))throw Error('所选工作区暂不可用。请取消关联或返回任务列表重新选择。');
      },
      onBusy:busy,onSaved:(count,category)=>{
        if(!count||signal.aborted)return;
        this.toolsSaved+=count;this.added=true;this.toolDraft='';this.dirty=true;
        if(!this.group||this.category!==(category??''))this.category=undefined;
      }});
    if(!root.contains(this.ui.doc.activeElement))this.get('[data-to='+tab+']').focus();
  }
  private escape(){
    if(this.seed.compose){void this.dispose();return;}
    if(this.toolsLifetime){
      if(!this.toolsBusy)this.run(async()=>{this.showTools();await this.load();});
      return;
    }
    // Escape during a search read must not close the dialog and lose the add draft.
    if(this.job && this.keyword!==undefined && this.get('[data-settings]').hidden) this.exitSearch=true;
    else if(this.job) void this.dispose();
    else if(!this.get('[data-settings]').hidden) this.run(()=>this.backFromSettings());
    else if(this.el.querySelector('[data-edit]')) this.cancelEdit();
    else if(this.keyword!==undefined) this.run(()=>this.searchMode(false));
    else if(this.parent) this.resetInput();
    else void this.dispose();
  }
  private restoreFilters({source,important,day}:TodoFilters){
    const validSource=source===undefined||source==='manual'||
      typeof source==='string'&&/^(document|notebook):/.test(source)&&validId(source.split(':')[1])&&source.split(':').length===2;
    const validDay=day===undefined||(this.view==='later'&&typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&
      todayKey(new Date(day+'T12:00'))===day&&day>todayKey());
    if(!validSource||!validDay||(important!==undefined&&typeof important!=='boolean')){
      // Never turn invalid or expired filters into "show everything".
      this.scopeFilter=unavailableFilter;
    }else{
      this.scopeFilter=source??'';
      this.flagged=!!important;
      this.planDay=day;
      if(day)this.week=Math.floor((Date.parse(day)-Date.parse(dayOffset(1)))/604800000);
    }
    this.filterOpen=!!this.scopeFilter||this.flagged;
  }
  snapshot():{view:TodoView;category?:string;keyword?:string;filters?:TodoFilters}{
    const day=this.view==='later'&&this.planDay;
    const filters:TodoFilters={...this.scopeFilter&&{source:this.scopeFilter},
      ...this.flagged&&{important:true},...day&&{day}};
    return {view:this.view,...this.category!==undefined&&{category:this.category},
      ...this.keyword!==undefined&&{keyword:this.keyword},...Object.keys(filters).length&&{filters}};
  }
  canLeave(silent=false){
    if(this.closed)return true;
    const block=(message:string,discard=false)=>{
      if(!silent){
        this.notice(message);
        if(discard)this.get('[data-todo-notice]').insertAdjacentHTML('beforeend',button('discard-draft','放弃草稿'));
      }
      return false;
    };
    if(this.writing||this.toolsBusy)return block('正在保存，请稍后再切换。');
    if(this.el.querySelector('[data-edit]'))return block('请先保存或取消正在编辑的任务。');
    if(this.unconfirmed)return block('任务写入结果尚未确认，请先核对原文。');
    if(this.el.querySelector('[data-daily-changed]'))return block('请保存提醒，或点「'+this.backLabel+'」取消设置。');
    const text=this.el.querySelector<HTMLTextAreaElement>('.to-extract textarea')?.value??this.toolDraft;
    if(!this.toolsSaved&&text?.trim())return block('有待处理的 AI 输入，请先提取并添加，或放弃草稿。',true);
    if(this.el.querySelector<HTMLInputElement>('[data-settings]:not([hidden]) [data-link]')?.value.trim())
      return block('请先添加文档或清空链接。');
    if(this.title.value.trim()||this.parent||this.categoryTouched||this.draftNote?.value.trim()||this.draftStar.checked||
      this.el.querySelector('[data-add-schedule] [data-touched]')){
      return block(this.get('[data-main]').hidden?'请先'+this.backLabel+'处理草稿。':
        this.keyword!==undefined?'请先退出搜索，添加任务或放弃草稿。':'请先添加任务或放弃草稿。',true);
    }
    return true;
  }
  async dispose(){
    if(this.closed) return;
    this.closed=true;
    this.events.abort();
    this.title.oninput=null;
    this.toolsLifetime?.abort();
    ++this.sequence;
    clearTimeout(this.refreshTimer);
    this.off();
    this.el.remove();
    if(this.added)this.onClose(true);else this.onClose();
    if(this.returnFocus?.isConnected) this.returnFocus.focus({preventScroll:true});
    await this.job;
  }
  focus(){
    if(this.toolsLifetime){this.get('[data-to=tools]').focus();return;}
    const input=this.keyword===undefined ? this.title : this.query;
    const target=this.get('[data-main]').hidden ? this.get('[data-to=settings]') : input;
    target.focus({preventScroll:true});
  }
  private async load(first=true){
    if(this.closed) return;
    if(this.ui.host&&!this.seed.compose){
      const section=this.view==='inbox'?'inbox':'tasks';
      this.tabs();
      if(section!==this.section){
        this.section=section;
        this.ui.onSection?.(section);
        if(this.closed)return;
      }
    }
    const seq=++this.sequence;
    clearTimeout(this.refreshTimer);
    this.dirty=false;
    // Invalidate action targets if a view change or a failed read leaves old rows behind.
    this.rows=[];
    this.next=undefined;
    if(!this.seed.compose){
      this.get('[data-view-count]').textContent='';
      this.get('[data-results]').replaceChildren();
    }
    const state=await this.api.read();
    if(this.closed || seq!==this.sequence) return;
    this.state=state;
    this.refreshCategories(state);
    if(first) this.stack=[undefined];
    if(!state.inbox && !this.notebooks.length) this.notebooks=await this.api.kernel.notebooks();
    if(this.closed) return;
    const work=this.activeWork;
    if(work && !this.workName){
      this.workName=this.works?.get(work) ||
        (await this.ui.works(work).catch(()=>[])).find(w=>w.id===work&&!w.unavailable)?.title ||
        '工作区暂不可用';
    }
    if(this.closed) return;
    this.assignmentControls();
    this.preview();
    if(this.seed.compose)return;
    this.tabs();
    this.calendar();
    this.filters();
    if(!this.get('[data-settings]').hidden) this.renderSettings();
    const page=await this.api.page(state,this.view,work,this.stack.at(-1),this.keyword,
      {important:this.flagged,source:this.scopeFilter,category:this.category,group:this.group,day:this.view==='later'?this.planDay:undefined},
      ()=>!this.closed&&seq===this.sequence);
    if(this.closed || seq!==this.sequence) return;
    this.rows=page.rows;
    this.next=page.next;
    this.renderRows();
  }
  private listTitle(){
    if(this.view==='inbox')return taskLabels.inbox;
    const scope=this.activeWork?(this.workName||this.works?.get(this.activeWork)):this.group&&(this.group.name||'未分组');
    return scope?scope+' · '+taskLabels.tasks:this.activeWork?taskLabels.work:taskLabels.tasks;
  }
  private get backLabel(){return '返回'+(this.view==='inbox'?taskLabels.inbox:taskLabels.tasks);}
  private tabs(){
    const heading=this.get('[data-heading]'),title=this.listTitle();
    heading.textContent=heading.title=title;
    this.el.setAttribute('aria-label',title);
    if(this.ui.host)this.get('[data-main] nav').hidden=this.view==='inbox'&&!!this.ui.onSection;
    this.get('[data-to=work]').hidden=!!this.activeWork || !this.seed.workId;
    this.get('[data-main]').dataset.view=this.view;
    this.get('[data-view-title]').textContent=labels[this.view];
    // Keep focus on the selected view, including across background refreshes.
    for(const tab of this.el.querySelectorAll<HTMLElement>('[data-tab]')){
      tab.setAttribute('aria-pressed',String(tab.dataset.tab===this.view));
    }
    this.get('[data-tab=inbox] span:last-child').textContent=this.activeWork?'‹ 收集箱':labels.inbox;
  }
  private filters(){
    const box=this.get('[data-filters]'),btn=this.get('[data-to=filter]');
    const picker=this.get<HTMLSelectElement>('[data-category-filter]');
    picker.hidden=!this.categories.length && this.category===undefined;
    if(!picker.hidden){
      if(!picker.childElementCount)picker.innerHTML=categoryOptions(this.categories,this.category);
      picker.value=this.category??'*';
      picker.title=picker.selectedOptions[0].textContent || '';
      picker.classList.toggle('to-selected',this.category!==undefined);
    }else picker.replaceChildren();
    const active=!!(this.scopeFilter || this.flagged || this.category!==undefined);
    btn.setAttribute('aria-expanded',String(this.filterOpen));
    btn.setAttribute('aria-label',active?'已筛选，点此调整':'筛选来源与重要事项');
    btn.classList.toggle('to-selected',active);
    box.hidden=!this.filterOpen;
    if(box.hidden || !this.state)return;
    const sources=scopesOf(this.state);
    const choices=[['','全部来源'],['manual','单独收集'],...sources.map(s=>[sourceKey(s),(s.kind==='document'?'文档 · ':'笔记本 · ')+s.title])];
    if(!choices.some(([key])=>key===this.scopeFilter))choices.push([this.scopeFilter,this.scopeFilter===unavailableFilter?'筛选已过期':'原来源已移除']);
    this.get('[data-origin]').innerHTML=choices.map(([key,label])=>
      '<option value="'+esc(key)+'" '+(this.scopeFilter===key?'selected':'')+'>'+esc(label)+'</option>').join('');
    this.get<HTMLInputElement>('[data-flag]').checked=this.flagged;
    this.get<HTMLButtonElement>('[data-to=reset-filter]').disabled=!active;
  }
  private calendar(){
    const box=this.get('[data-week]');
    box.hidden=this.view!=='later';
    if(box.hidden){box.replaceChildren();return;}
    const today=todayKey();
    if(this.planDay && this.planDay<=today){
      this.planDay=undefined;
      if(this.ui.host){this.filterOpen=true;this.scopeFilter=unavailableFilter;}
    }
    const start=dayOffset(1+this.week*7,today);
    const days=Array.from({length:7},(_,i)=>dayOffset(i,start));
    const label=(day:string)=>day.slice(5).replace('-','/');
    const selected=this.planDay;
    const focused=this.ui.doc.activeElement;
    const buttonIndex=box.contains(focused)?[...box.querySelectorAll('button')].findIndex(b=>b===focused):-1;
    box.innerHTML='<div class="to-line"><strong class="to-spacer">'+(selected?selected+' 到期':label(start)+' – '+label(days[6]))+'</strong>'+
      button('every-day','全部日期','aria-pressed="'+(!selected)+'"')+'</div><div class="to-days">'+
      button('week-prev','‹','aria-label="前七天" '+(!this.week?'disabled':''))+
      days.map(day=>button('day','<small>'+(day===dayOffset(1,today)?'明天':'周'+'日一二三四五六'[new Date(day+'T12:00').getDay()])+'</small>'+Number(day.slice(8)),
        'data-date="'+day+'" aria-label="'+day+'" aria-pressed="'+(day===selected)+'"')).join('')+
      button('week-next','›','aria-label="后七天"')+'</div>';
    if(buttonIndex!==-1){
      const next=box.querySelectorAll('button')[buttonIndex];
      (next.disabled?this.get('[data-to=day]'):next).focus({preventScroll:true});
    }
  }
  private defaultDay(){
    const day=this.seed.dueDay;
    if(this.seed.compose && day && /^\d{4}-\d{2}-\d{2}$/.test(day) && todayKey(new Date(day+'T12:00'))===day)return day;
    return this.view==='today'?todayKey():this.view==='later'?this.planDay:undefined;
  }
  private workLabel(id:string){
    return this.group?.works.get(id) || this.works?.get(id) || (id===this.seed.workId && this.workName) || (this.works?'工作区暂不可用':'已分配');
  }
  private workOptions(current:string,works=this.works){
    let html='';
    if(!works)return html;
    for(const [id,title] of works){
      if(validId(id))html+='<option value="'+id+'">'+esc(title)+'</option>';
    }
    if(validId(current) && !works.has(current))html+='<option disabled value="'+current+'">原工作区暂不可用</option>';
    return html;
  }
  private assignmentControls(){
    const select=this.get<HTMLSelectElement>('[data-add-work]');
    const trigger=this.get<HTMLButtonElement>('[data-to=assign]');
    const id=this.assignment;
    const works=this.draftGroup?.works??this.works;
    trigger.hidden=!!works;
    select.hidden=!works;
    if(!works){
      trigger.textContent=(id?this.workLabel(id):taskLabels.unassigned)+' ▾';
      trigger.setAttribute('aria-label','新任务归属，'+trigger.textContent);
      return;
    }
    if(!select.childElementCount){
      const prompt=this.draftGroup?(works.size?'请选择工作区':'本组暂无工作区'):taskLabels.unassigned;
      select.innerHTML='<option value=""'+(this.draftGroup?' disabled':'')+'>'+prompt+'</option>'+this.workOptions(id||'',works);
    }
    select.value=id||'';
    select.title=select.selectedOptions[0]?.textContent || '';
  }
  private async readWorks(){
    if(!this.works){
      const rows=await this.ui.works();
      if(this.closed)return;
      this.works=new Map(rows.filter(w=>!w.unavailable && validId(w.id)).map(w=>[w.id,w.title]));
      this.assignmentControls();
      for(const label of this.el.querySelectorAll<HTMLElement>('[data-item-work]')){
        label.textContent=this.workLabel(label.dataset.itemWork!);
      }
    }
  }
  private async chooseAssignment(){
    try{await this.readWorks();}
    catch{
      if(this.closed)return;
      this.notice('暂时无法读取工作区，请稍后重试。');
      if(this.assignment)this.get('[data-todo-notice]').insertAdjacentHTML('beforeend',button('unassign','改为未分配'));
      return;
    }
    if(this.closed)return;
    const field=this.get<HTMLSelectElement>('[data-add-work]');
    if(!this.works?.size)this.notice('没有可用的工作区。可先添加到收集箱。');
    field.focus();
    // Native pickers require a recent user activation, which may expire on slow hosts.
    try{field.showPicker?.();}catch{/* The focused select stays usable. */}
  }
  private arrange(open:boolean){
    const box=this.get('[data-add-schedule]'),trigger=this.get('[data-to=schedule]');
    const notes=this.get('[data-add-note]');
    trigger.textContent=open?'取消安排':'时间与备注';
    trigger.setAttribute('aria-expanded',String(open));
    box.hidden=!open;
    if(open){
      box.innerHTML=addSchedule();
      if(!this.draftNote)notes.innerHTML=noteInput();
    }else box.replaceChildren();
    // Cancelling a time must never discard a typed note.
    notes.hidden=!open&&!this.draftNote?.value;
    if(notes.hidden)notes.replaceChildren();
    this.preview();
    if(open)this.get('[data-add-schedule] [name=day]').focus();
  }
  private chooseDate(form:HTMLFormElement,action:'due-today'|'due-tomorrow'|'due-clear'){
    const day=form.querySelector<HTMLInputElement>('[name=day]')!;
    day.value=action==='due-clear'?'':dayOffset(action==='due-today'?0:1);
    day.dataset.touched='';
    if(action==='due-clear'){
      for(const field of form.querySelectorAll<HTMLInputElement>('[name=clock],[name=endTime]')){
        field.value='';field.dataset.touched='';
      }
      form.querySelector<HTMLElement>('[data-midnight]')!.hidden=true;
    }
  }
  private preview(){
    const raw=this.title.value;
    if(this.seed.compose && !this.job)this.get<HTMLButtonElement>('.to-submit').disabled=this.unconfirmed || !raw.trim();
    const parsed=parseTodoInput(raw);
    const star=this.draftStar;
    if(!star.hasAttribute('data-touched'))star.checked=!this.literal&&!!parsed.important;
    star.parentElement!.title=star.checked?'取消重要标记':'标为重要';
    const preview=this.get('[data-preview]');
    const hints:string[]=[];
    if(this.parent) hints.push(button('cancel-child',esc('子任务 · '+this.parent.title.slice(0,30))+' ×'));
    if(this.source) hints.push(button('clear-source','关联原文 ×'));
    const schedule=this.get('[data-add-schedule]');
    if(!schedule.hidden){
      const due=this.literal?'':parsed.due||this.defaultDay()||'';
      for(const input of schedule.querySelectorAll<HTMLInputElement>('[name=day],[name=clock]')){
        if(input.hasAttribute('data-touched') || input.value!==input.defaultValue)continue;
        input.value=input.defaultValue=input.name==='day'?due.slice(0,10):due.slice(11);
      }
    }
    if(schedule.hidden && this.defaultDay() && !parsed.due && !this.literal)hints.push(button('literal','到期 · '+dateText(this.defaultDay()!)+' ×'));
    if(parsed.due || parsed.important){
      // The visible fields can be manually overridden. Don't repeat stale
      // date or priority hints when showing the parsed title.
      const text=[parsed.due && schedule.hidden && dateText(parsed.due),parsed.important && star.checked && '重要'].filter(Boolean).join(' · ');
      const label=this.literal?'识别日期与重要标记':(text||'名称「'+esc(parsed.title)+'」')+' ×';
      hints.push(button('literal',label,'title="切换原样保存与自动识别"'));
    }
    preview.innerHTML=hints.join('');
    preview.hidden=!hints.length;
    const location=this.get('[data-location]');
    const parent=this.get('[data-parent-work]');
    this.get('[data-assign-controls]').hidden=!!this.parent;
    if(this.seed.group){
      this.get('[data-assign-controls] span').textContent=this.draftGroup!==this.group?
        (this.draftGroup?.name??'收集箱')||'未分组':'归属';
    }
    parent.hidden=!this.parent;
    location.hidden=!this.state || !!this.parent || (!this.seed.compose && !this.state.inbox && !raw.trim());
    if(this.parent){
      const owner=this.state?.items[this.parent.id]?.workId;
      parent.textContent='写入父任务下方 · '+(owner?this.workLabel(owner):'未分配工作区');
    }else if(this.state?.inbox){
      const destination=taskDestination(this.state.inbox.title);
      if(location.textContent!==destination)location.textContent=destination;
    }else if(!location.hidden && this.state?.pendingInbox){
      const selected=this.notebooks.find(n=>n.id===this.state?.pendingInbox?.box);
      location.textContent=selected ? '继续在「'+selected.title+'」核对上次创建的收集箱。':'请先打开上次选择的笔记本，再刷新任务。';
    } else if(!location.hidden && !location.childElementCount){
      location.innerHTML=this.notebooks.length ? `首次创建思源文档「${taskLabels.inbox}」 <select aria-label="存放收集箱的笔记本" data-destination>${this.notebooks.length>1?'<option value="">选择存放的笔记本</option>':''}${options(this.notebooks)}</select>`:'请先打开一个笔记本，再刷新任务。';
    }
  }
  private resetInput(){
    this.parent=undefined;
    this.source=undefined;
    this.categoryTouched=false;
    this.draftCategory.value=this.category??'';
    this.title.value='';
    this.setDraftGroup(this.group);
    this.literal=false;
    this.draftStar.checked=false;
    delete this.draftStar.dataset.touched;
    if(this.draftNote)this.draftNote.value='';
    if(this.seed.compose){
      this.get('[data-add-schedule]').innerHTML=addSchedule();
      this.preview();
    }else{
      this.title.placeholder='任务名称，例如「明天下午3点联系供应商」';
      this.arrange(false);
    }
  }
  private async add(){
    const raw=this.title.value.trim();
    if(!raw) {this.title.focus();return;}
    if(!this.state) throw Error('请先刷新任务。');
    const parsed=this.literal?{title:raw}:parseTodoInput(raw);
    const {due,endTime}=this.get('[data-add-schedule]').hidden
      ? {due:parsed.due || (!this.literal ? this.defaultDay() : undefined),endTime:undefined}
      : readSchedule(this.get<HTMLFormElement>('[data-add]'));
    const category=categoryName(this.draftCategory.value);
    const important=this.draftStar.checked;
    const note=this.draftNote?.value.trim();
    const workId=this.parent?this.state.items[this.parent.id]?.workId:this.assignment;
    if(this.unconfirmed) return;
    const notebook=this.el.querySelector<HTMLSelectElement>('[data-destination]')?.value;
    if(!this.parent && !this.state.inbox && !this.state.pendingInbox && !notebook)throw Error('请先选择存放收集箱的笔记本。');
    const group=this.parent?(workId?this.seed.group:undefined):this.draftGroup;
    if(group){
      await this.verifyGroupWork(workId,group);
      if(this.closed)return;
    }else if(workId && !this.parent){
      const valid=(await this.ui.works(workId)).some(w=>w.id===workId&&!w.unavailable);
      if(this.closed)return;
      if(!valid){
        this.clearWorks();
        this.assignmentControls();
        throw Error('所选工作区暂不可用，未添加任务。请重新选择归属。');
      }
    }
    let result:Awaited<ReturnType<TodoService['add']>>;
    try {
      result=await this.api.add({title:parsed.title,notebook,
        source:this.source,parent:this.parent,fields:{due,endTime,important,note,workId,category:category||undefined}});
    }catch(error){
      if(error instanceof UnconfirmedAppend) {
        this.unconfirmed=true;
        this.get('[data-uncertain]').hidden=false;
        this.get<HTMLButtonElement>('.to-submit').disabled=true;
        return;
      }
      throw error;
    }
    const {task,warning}=result;
    this.added=true;
    if(this.closed)return;
    if(this.seed.compose && !warning){void this.dispose();return;}
    // Keep the new task in view without changing the next draft's assignment.
    const owner=warning?undefined:workId;
    if(this.activeWork && this.activeWork!==owner){
      this.activeWork=undefined;
      this.view=owner?'all':'inbox';
    }
    if(this.seed.group&&!warning){
      const toGroup=owner&&this.seed.group.works.has(owner);
      if(!!toGroup!==!!this.group)this.changeView(toGroup?'all':'inbox');
    }
    if(this.flagged && (!important || warning))this.flagged=false;
    if(this.category!==undefined&&this.category!==(warning?'':category))this.category=undefined;
    if(this.scopeFilter){
      const manual=this.parent && this.state.items[this.parent.id]?.manual;
      const filtered=scopesOf(this.state).filter(s=>sourceKey(s)===this.scopeFilter);
      if(this.scopeFilter==='manual'?!manual:!within(filtered,task))this.scopeFilter='';
    }
    this.resetInput();
    const date=warning?undefined:due?.slice(0,10);
    if(this.view==='done' || (this.view==='later' && (!date || date<=todayKey() || this.planDay && date!==this.planDay))
      || (this.view==='today' && (!date || date>todayKey())))this.view=this.activeWork||this.group?'all':'inbox';
    if(this.view==='inbox' && owner && !this.seed.group && !this.ui.host)this.view='all';
    let failure=warning;
    try{await this.load();}
    catch{failure??='已写入思源，列表刷新失败。请刷新查看，无需再次添加。';}
    if(this.closed)return;
    const row=validId(task.id) && this.el.querySelector<HTMLElement>('article[data-id="'+task.id+'"]');
    if(row)row.scrollIntoView?.({block:'nearest'});
    const elsewhere=owner&&(this.view==='inbox'||this.seed.group&&!this.seed.group.works.has(owner));
    this.notice(failure || (elsewhere?'已添加到「'+this.workLabel(owner!)+'」'+(this.view==='inbox'?'，可在任务中查看。':'，不在当前分组中。'):
      row?'已添加到思源':'已添加「'+task.title.slice(0,40)+'」'));
    if(validId(task.id) && (!row || warning))this.get('[data-todo-notice]').insertAdjacentHTML('beforeend',
      button('open-added','打开原文','data-id="'+task.id+'"'));
    this.title.focus({preventScroll:true});
  }

  private renderRows(){
    const state=this.state!;
    // A cursor page contains no total. Only count a complete projection.
    this.get('[data-view-count]').textContent=this.next || this.stack.length>1?'':String(this.rows.length);
    const today=todayKey();
    const byId=new Map(this.rows.map(t=>[t.id,t]));
    let group='';
    const list=this.rows.map(t=>{
      const m=state.items[t.id];
      const due=m?.due;
      const parent=t.parentId && byId.get(t.parentId);
      const titles=[parent?'子任务 · '+esc(parent.title.slice(0,34)):t.parentId && '子任务',m?.workId && !this.activeWork && `<span data-item-work="${m.workId}">${esc(this.workLabel(m.workId))}</span>`].filter(Boolean);
      if(m?.category)titles.push('<span data-item-category>'+esc(m.category)+'</span>');
      const day=due?.slice(0,10);
      const label=day && (this.view==='today'||this.view==='later' && !this.planDay)
        ?day<today?'已逾期':day===today?'今天':day===dayOffset(1,today)?'明天':dateText(day):'';
      const heading=label && label!==group?'<h3 class="to-group">'+label+'</h3>':'';
      group=label;
      return heading+`<article data-id="${t.id}">
        <div class="to-row">
          ${button('toggle',t.done?viewIcons.done:'',`role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.title)}"`)}
          <button class="to-task" type="button" data-to="edit" aria-expanded="false">
            <span>${m?.important?'<b aria-label="重要">★</b> ':''}${esc(t.title)}</span>
            ${m?.note?'<small data-item-note>'+esc(m.note.slice(0,100))+(m.note.length>100?'…':'')+'</small>':''}
            ${titles.length?' <small>'+titles.join(' · ')+'</small>':''}
          </button>
          ${due?`<time datetime="${due}" class="${!t.done && due.slice(0,10)<today?'to-late':''}">${dateText(due)}${m.endTime?'–'+m.endTime:''}</time>`:''}
          ${m?.source?button('source','来源','aria-label="查看来源" title="查看来源"'):''}
          ${button('open','<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13 13 3M4 3h9v9"/></svg>','aria-label="在思源中打开任务" title="在思源中打开任务"')}
        </div></article>`;
    }).join('');
    const pagination=(this.stack.length>1 || this.next) ? `<footer>
      ${button('prev','上一页',this.stack.length===1?'disabled':'')}
      第 ${this.stack.length} 页 ${button('next','下一页',this.next?'':'disabled')}</footer>`:'';
    const hint=this.scopeFilter===unavailableFilter?'筛选已过期。请清除筛选后重新选择。':this.next?'本页没有符合条件的任务，可继续翻页。':this.stack.length>1?'已到最后一页。'
       :this.keyword || this.flagged || this.scopeFilter || this.category!==undefined?'当前列表没有匹配的任务。':
        this.view==='later' && this.planDay?'这一天没有安排，直接输入即可添加。':empty[this.view];
    this.get('[data-results]').innerHTML=(list || `<p class="to-empty">${viewIcons[this.view]}${hint}</p>`)+pagination;
    this.get('[data-results]').scrollTop=0;
    if(this.undo && !this.get('[data-todo-notice]').textContent){
      this.get('[data-todo-notice]').innerHTML='已完成「'+esc(this.undo.title.slice(0,24))+'」 '+button('undo','撤销');
    }
  }
  private cancelEdit(){
    const form=this.el.querySelector('[data-edit]');
    const trigger=this.el.querySelector<HTMLButtonElement>('[data-to="edit"][aria-expanded="true"]');
    if(form?.contains(this.ui.doc.activeElement))trigger?.focus({preventScroll:true});
    form?.remove();
    trigger?.setAttribute('aria-expanded','false');
    if(this.dirty) this.requestRefresh();
  }
  private async edit(task:NativeTodo,btn:HTMLButtonElement){
    const open=btn.getAttribute('aria-expanded')==='true';
    this.cancelEdit();
    if(open) return;
    const m=this.state!.items[task.id];
    const row=btn.closest('article')!;
    btn.setAttribute('aria-expanded','true');
    row.insertAdjacentHTML('beforeend',`<form data-edit>
      <div class="to-line">
        ${scheduleInputs(m??{})}
        <label><input type="checkbox" name="important" ${m?.important?'checked':''}> 重要</label>
      </div>
      <div class="to-line">${dateChoices()}
        ${button('link',m?.source?'更改来源':'关联笔记','aria-expanded="false"')}</div>
      <div class="to-line" data-link-field hidden><input name="origin" class="to-spacer" aria-label="关联笔记或块" placeholder="粘贴思源文档链接或块 ID" value="${m?.source||''}">
        ${button('clear-origin','取消关联')}</div>
      <div class="to-line"><label hidden>工作区 <select name="work"><option value="">未分配</option>
        ${m?.workId?`<option value="${m.workId}" selected>保留原工作区</option>`:''}</select></label>
        ${button('works',m?.workId?'更改工作区':'分配到工作区')}
        <label>分类 ${categoryInput('category',m?.category,this.categories)}</label></div>
      ${noteInput(m?.note)}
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
    await this.readWorks();
    if(!dropdown.isConnected || !this.works) return;
    if(!this.works.size && !current){btn.textContent='暂无可选工作区';return;}
    dropdown.closest('label')!.hidden=false;
    dropdown.innerHTML='<option value="">未分配</option>'+this.workOptions(current);
    dropdown.value=current;
    btn.hidden=true;
    if(!selected) dropdown.focus();
  }
  private clearWorks(){
    this.workName=undefined;
    this.works=undefined;
    this.get('[data-add-work]').replaceChildren();
  }
  private taskOf(el:Element) {
    const id=el.closest('article')?.dataset.id;
    const task=this.rows.find(t=>t.id===id);
    if(!task) throw Error('任务已变化，请刷新。');
    return task;
  }
  private async save(form:HTMLFormElement){
    const task=this.taskOf(form);
    const value=(name:string)=>(form.elements.namedItem(name) as HTMLInputElement).value;
    const fields:TodoFields={...readSchedule(form),note:value('note'),category:categoryName(value('category'))||undefined,
      important:(form.elements.namedItem('important') as HTMLInputElement).checked,workId:value('work') || undefined};
    const origin=value('origin').trim();
    const group=this.group;
    const owner=this.state!.items[task.id]?.workId;
    if(group&&owner!==fields.workId){
      await this.verifyGroupWork(owner,group);
      if(this.closed)return;
    }
    if(fields.workId && (group || owner!==fields.workId)){
      if(group && group.works.has(fields.workId))await this.verifyGroupWork(fields.workId,group);
      else if(!(await this.ui.works(fields.workId)).some(w=>w.id===fields.workId&&!w.unavailable))
        throw Error('所选工作区暂不可用，请重新选择。');
      if(this.closed)return;
    }
    await this.api.saveDraft(task,this.state!.items[task.id],fields,origin?scopeId(origin):undefined,group);
    await this.load();
    if(group && (!fields.workId||!group.works.has(fields.workId))){
      this.notice(fields.workId?'已保存。此任务已移出当前分组。':'已移至收集箱。');
      return;
    }
    this.notice(this.category!==undefined&&this.category!==(fields.category??'')?'已保存。此任务已移出当前分类。':
      fields.workId?'已保存，可在对应工作区查看。':'已保存。');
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
    btn.textContent=on?this.backLabel:'收集范围';
    this.get('[data-to=reload]').hidden=on;
    this.get('[data-to=search]').hidden=on;
    this.get('[data-to=filter]').hidden=on;
    if(this.ui.tools)this.get('[data-to=tools]').hidden=on;
    this.get('[data-to=work]').hidden=on || !!this.activeWork || !this.seed.workId;
    this.notice();
    if(!on && this.dirty) this.requestRefresh();
  }
  private renderSettings(){
    const {scopes,inbox}=this.state!;
    const boxes=this.notebooks.filter(n=>!scopes.some(s=>s.kind==='notebook' && s.id===n.id));
    this.get('[data-settings]').innerHTML=`
      <h3>收集范围</h3>
      <p>默认只收集新建和手动选中的任务。移除范围会保留思源原文。</p>
      ${inbox ? button('inbox-doc','打开收集箱文档 ↗'):''}
      ${scopes.map((s,i)=>`<div class="to-row"><small>${s.kind==='document'?'文档':'笔记本'}</small><span class="to-spacer">${esc(s.title)}</span>${button('remove','移除',`data-index="${i}"`)}</div>`).join('')}
      <h3>添加文档</h3>
      ${this.seed.documentId?button('current','收集当前文档的任务'):''}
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
      this.undo=undefined;
      this.rows=[];
      this.get('[data-results]').replaceChildren();
      if(this.parent){
        this.parent=undefined;
        this.title.placeholder=taskLabels.name;
        this.preview();
      }
    }
    this.renderSettings();
    this.dirty=true;
    this.notice(enable?'已加入收集范围。':'已移除范围，思源原文保留。');
  }
  private async jump(id:string){
    await this.ui.openBlock(id);
    if(!this.closed&&!this.ui.host)void this.dispose();
  }
  private click(event:Event){
    const btn=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-to]');
    if(!btn || this.closed || btn.disabled || this.toolsBusy) return;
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
        case 'create-inbox':{
          const box=this.get<HTMLSelectElement>('[data-ai-book]').value;
          if(!box)throw Error('请先选择存放收集箱的笔记本。');
          await this.api.inbox(box);this.state=await this.api.read();
          if(!this.closed)this.showTools('extract');return;
        }
        case 'tools':
          if(this.toolsLifetime){this.showTools();return this.load();}
          this.guardSearch();
          if(this.parent || this.unconfirmed)throw Error('请先完成或取消当前任务。');
          return this.showTools('extract');
        case 'extract':case 'daily':
          if(btn.getAttribute('aria-pressed')!=='true')this.showTools(action);
          return;
        case 'filter': this.filterOpen=!this.filterOpen;this.filters();return;
        case 'reset-filter':
          this.guardSearch();this.flagged=false;this.scopeFilter='';this.selectCategory();return this.load();
        case 'week-next':
        case 'week-prev':
          this.guardSearch();this.week=Math.max(0,this.week+(action==='week-next'?1:-1));
          if(this.planDay){this.planDay=undefined;return this.load();}
          this.calendar();return;
        case 'every-day':
        case 'day':
          this.guardSearch();
          this.planDay=action==='day' && this.planDay!==btn.dataset.date?btn.dataset.date:undefined;
          if(action==='every-day')this.week=0;
          return this.load();
        case 'undo':{
          this.guardSearch();
          if(!this.undo)return;
          const last=this.undo;
          this.undo=undefined;
          if(this.group)await this.verifyGroupWork(this.state?.items[last.id]?.workId,this.group);
          if(this.closed)return;
          await this.api.toggle(last,this.group);
          await this.load();this.notice('已恢复任务。');return;
        }
        case 'tab':
          this.guardSearch();
          this.changeView(btn.dataset.tab as TodoView);
          return this.load();
        case 'work':
          this.activeWork=this.seed.workId;
          this.changeView('all');
          return this.load();
        case 'due-today':case 'due-tomorrow':case 'due-clear':
          return this.chooseDate(btn.form!,action);
        case 'schedule': return this.arrange(this.get('[data-add-schedule]').hidden);
        case 'assign': return this.chooseAssignment();
        case 'unassign':
          this.assignment=undefined;
          this.assignmentControls();this.preview();this.title.focus();return;
        case 'open-added': if(validId(btn.dataset.id))return this.jump(btn.dataset.id);return;
        case 'reload':
          this.notebooks=[];
          this.clearWorks();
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
        case 'discard-draft':{
          if(this.toolsLifetime){
            this.showTools();
            await this.load();
          }
          this.toolDraft=undefined;
          this.resetInput();
          this.focus();
          return;
        }
        case 'cancel-child': return this.resetInput();
      }
      const task=this.taskOf(btn);
      const m=this.state!.items[task.id];
      switch(action){
        case 'open': return this.jump(task.id);
        case 'source': return this.jump(m.source!);
        case 'link':
          this.get('[data-link-field]').hidden=false;
          btn.setAttribute('aria-expanded','true');
          this.get<HTMLInputElement>('[name=origin]').select();return;
        case 'clear-origin':this.get<HTMLInputElement>('[name=origin]').value='';return;
        case 'toggle':{
          this.guardSearch();
          const canUndo=!task.done && (!task.marker || task.marker===' ');
          this.undo=undefined;
          if(this.group)await this.verifyGroupWork(m?.workId,this.group);
          if(this.closed)return;
          const saved=await this.api.toggle(task,this.group);
          if(canUndo && saved.done)this.undo={...saved};
          await this.load(false);
          if(!this.rows.length && this.stack.length>1){this.stack.pop();await this.load(false);}
          return;
        }
        case 'unlink':
          await this.api.update(task,m,{manual:false});
          await this.load();
          this.notice('已停止单独收集。属于所选范围的任务仍会显示。');
          return;
        case 'works': return this.loadWorks(btn.closest('article')!);
        case 'edit': return this.edit(task,btn);
        case 'child':
          if(this.title.value.trim()) throw Error('请先保存上方正在输入的任务。');
          this.cancelEdit();
          if(this.keyword!==undefined) await this.searchMode(false);
          if(this.closed) return;
          this.parent=task;
          if(!this.categoryTouched)this.draftCategory.value=this.category??m?.category??'';
          this.title.placeholder='添加子任务';
          this.title.focus();
          this.preview();
      }
    },['create-inbox','toggle','undo','unlink','collect','remove','current'].includes(action || ''));
  }
}
