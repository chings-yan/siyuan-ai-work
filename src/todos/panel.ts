import {TaskIndex,taskSources,readVisible,matchesDraft,type BrowseFilter} from './task-results.ts';
import {positionMenu} from '../work/choice-input.ts';
import {openTagFilter} from '../work/task-project-filter.ts';
import {toggleReviewed} from './completion-review.ts';
import {PendingProjectMove} from './schedule-review.ts';
import {taskStyle} from '../work/task-tint.ts';
import {bindColorButton,colorButton,openTaskColors} from '../work/task-color-dialog.ts';
import type {TaskColors} from '../work/task-color.ts';
import {taskNameField,prepareNameChange,nameWarning} from './task-name.ts';
import {ListFields} from './list-fields.ts';
import {appendTaskView,createActions,createNote,createSchedule,showTaskReceipt,taskCreateFields} from './task-create.ts';
import {dismissIcon,showTaskWindow} from './task-window.ts';
import {DocumentPicker,documentField,linkWarning} from './document-picker.ts';
import {watchDialog} from '../work/viewport.ts';
import {canDismiss} from '../work/dismissible-menu.ts';
import {scheduleInputs,readSchedule,syncScheduleInputs,touchScheduleInput} from './schedule-inputs.ts';
import {bindInboxDrag} from './inbox-drag.ts';
import {bindBoardDrag} from './board-drag.ts';
import {boardGrip,boardSwitch,isLane,statusLabels,statusSwitch,TaskBoard} from './board.ts';
import {boardCss} from './board-styles.ts';
import {chooseMove,movePlan,undoPlan,type BoardUndo} from './board-move.ts';
import type {Lane} from './lanes.ts';
import {bindDates} from '../work/date-menu.ts';
import {bindDependencies,dependencyChanges,dependencyCss} from './dependency-picker.ts';
import {scheduleNotice} from './dependencies.ts';
import {confirmProjectMove,projectMoveImpact,moveWarningCss} from './project-move-warning.ts';
import {readProjectTree,readTreeRows,treePageSize,type ProjectTree} from './project-tree.ts';
import {bindBranchMoves,branchPage,branchTarget,type BranchPage} from './tree-view.ts';
import {projectStyle} from '../work/project-color.ts';
import {FilterShortcuts} from './filter-shortcuts.ts';
import {filterStatus,type SavedFilters,type FilterSnapshot} from './saved-filters.ts';
import {isTodoPeriod,periodLabels,periodDate,periodWindow,type TodoPeriod} from './period.ts';
import {bindTimeFields,refreshTimeFields,focusTimeError,timeFieldCss,timeFieldValues,timeFields} from './time-fields.ts';
import {rowTime,rowTimeText,sameOccurrence,secondaryTime,shiftEndDay,timingError} from './timing.ts';
import {taskFocusButton,updateTaskFocusButton,taskFocusError,type TaskFocusPort} from '../work/task-focus-controls.ts';
import {focusDurationText} from '../work/focus-panel.ts';
import type {BatchEdit} from './service.ts';
import {repeatReceipt,scheduleRules,taskDestination,taskLabels,taskReceipt} from './labels.ts';
import { isValidDocumentRootId as validId } from '../core.ts';
import {quickChild} from './quick-child.ts';
import { categoryFilter, categoryInput, categoryName, sortedTags, fillCategoryFilter, bindCategory } from '../category.ts';
import { markPluginRoot, scopePluginStyles } from '../plugin-identity.ts';
import { trapDialogKey } from '../work/dialog-focus.ts';
import { scopesOf, sourceKey, within } from './projection.ts';
import { dayOffset, parseTodoInput, todayKey } from './date.ts';
import { UnconfirmedAppend } from './inbox-id.ts';
import { TodoService, type TodoView, type TodoState, type TodoMeta, type TodoSchedule, type TodoFields } from './service.ts';
import { TODO_CSS, INLINE_TODO_CSS } from './styles.ts';
import type { NativeTodo, TaskStatus, TodoFilters, TodoSeed, TodoRef, TodoScope, WorkGroupScope } from './types.ts';

import {DailyPanel,DAILY_CSS} from './daily-panel.ts';
import {ExtractPanel,EXTRACT_CSS} from './extract-panel.ts';
import type {TodoDaily} from './daily.ts';
import type {TodoAssistant} from './assistant.ts';
import type {TodoHermes} from './hermes.ts';

interface UiPort {
  host?:HTMLElement;
  taskColors?:TaskColors;
  taskFocus?:TaskFocusPort;
  savedFilters?:SavedFilters;
  taskFocusMs?:(id:string)=>Promise<number>;
  onSection?:(section:'tasks'|'inbox')=>void;
  tools?:{daily:TodoDaily;hermes:TodoHermes;assistant:(rootId?:string)=>TodoAssistant};
  name:string;
  doc:Document;
  works:(id?:string)=>Promise<(TodoRef & {unavailable?:boolean;completed?:boolean})[]>;
  verifyGroupWork?(id:string,group:WorkGroupScope):Promise<boolean>;
  openBlock:(id:string)=>Promise<void>;
  viewTask?:(id:string,changed:()=>void)=>void;
  listen:(onChange:(event:CustomEvent)=>void)=>()=>void;
}
const unavailableFilter='unavailable';
const labels:Record<TodoView,string>={inbox:taskLabels.inbox,today:taskLabels.today,later:taskLabels.later,unscheduled:taskLabels.unscheduled,all:taskLabels.open,done:taskLabels.done};
const empty:Record<TodoView,string>={inbox:'未分配项目的任务会留在这里',today:taskLabels.emptyToday,later:taskLabels.laterHint+'会显示在这里',unscheduled:'所有任务都已安排',all:'暂时没有未完成的任务',done:'完成的任务将显示在这里'};
const esc=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const button=(action:string,title:string,attrs='')=>`<button type="button" data-to="${action}" ${attrs}>${title}</button>`;
// The icons are decorative. Keep the view name and the button labels as text.
const glyph=(path:string)=>`<svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const viewIcons:Record<TodoView,string>={
  inbox:glyph('M2 11 5 4h10l3 7v4a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z M2 11h5l1 2h4l1-2h5'),
  today:glyph('M5 4h10q2 0 2 2v9q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Z M6 2v4m8-4v4M3 8h14 M8 11h4v3H8z'),
  unscheduled:glyph('M3 5h14v12H3z M6 3v4m8-4v4M3 9h14 M7 13h6'),
  later:glyph('M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z M10 5v5l3.5 2'),
  all:glyph('M3 5h1m3 0h10M3 10h1m3 0h10M3 15h1m3 0h10'),
  done:glyph('m3.5 10 4.5 4.5L16.5 6'),
};
const assistantIcon=glyph('M8 3c.7 5.2 1.8 6.3 7 7-5.2.7-6.3 1.8-7 7-.7-5.2-1.8-6.3-7-7 5.2-.7 6.3-1.8 7-7ZM16 1.5v5m-2.5-2.5h5');
const plusIcon=glyph('M4 10h12M10 4v12');
const closeIcon=(action:string)=>button(action,dismissIcon,'class="to-icon to-dismiss" title="关闭" aria-label="关闭"');
const options=(refs:TodoRef[],current='')=>refs.filter(r=>validId(r.id)).map(r=>`<option value="${r.id}" ${current===r.id?'selected':''}>${esc(r.title)}</option>`).join('');
const message=(e:unknown)=>e instanceof Error?e.message:'暂时无法读取任务，请稍后再试。';
function dateText(due:string,now=todayKey()){
  const day=due.slice(0,10);
  return (day===now?'今天':day.startsWith(now.slice(0,4))?day.slice(5).replace('-','/') :day)
    +(due.length>10?' '+due.slice(11):'');
}
function noteInput(note=''){
  return `<label class="to-note">备注<textarea name="note" maxlength="500" rows="2" placeholder="选填，仅显示在工作台">${esc(note)}</textarea></label>`;
}
const dateChoices=()=>button('due-today','今天')+button('due-tomorrow','明天')+button('due-clear','清除日期');
const batchSchedule='<input type="date" aria-label="开始日期" title="统一开始日期，保留各自时长" required>'+
  '<label title="留空保留原时段。填写后统一开始时间，保留各自时长。">开始（选填）<input type="time" aria-label="统一开始时间，留空保留原时段"></label>';
const addSchedule=()=>createSchedule('<div class="to-dates">'+dateChoices()+'</div>');
function scopeId(raw:string){
  const id=raw.trim().match(/^(?:siyuan:\/\/blocks\/)?(\d{14}-[a-z0-9]{7})(?:\?.*)?$/)?.[1];
  if(!validId(id)) throw new Error('请粘贴思源文档链接或块 ID。');
  return id;
}

export class TodoPanel {
  private releaseChild?:()=>void;
  private taskWindow?:{dialog:HTMLDialogElement;close:(cancel:boolean)=>void};
  private documentPicker?:DocumentPicker;
  private readonly el:HTMLElement;
  private readonly events:AbortController;
  private readonly fields:ListFields;
  private section:'tasks'|'inbox';
  private readonly returnFocus?:HTMLElement;
  private readonly off:()=>void;
  private state?:TodoState;
  private rows:NativeTodo[]=[];
  // Keep an in-progress draft attached to its original scope across tab changes.
  private assignment?:string;
  private taskScope?:WorkGroupScope;
  private draftGroup?:WorkGroupScope;
  private otherCategory?:string;
  private works?:ReadonlyMap<string,string>;
  private hiddenWorks?:ReadonlySet<string>;
  private added=false;
  private notebooks:TodoRef[]=[];
  private activeWork?:string;
  private workName?:string;
  private view:TodoView;
  private keyword?:string;
  private filterOpen=false;
  private shortcuts?:FilterShortcuts;
  private period?:TodoPeriod;
  private scopeFilter='';
  private category?:string;
  private categories:string[]=[];
  private suggestions:string[]=[];
  private readonly updateSuggestions:(names:readonly string[])=>void;
  private categoryTouched=false;
  private flagged=false;
  private hasReminder=false;
  private repeating=false;
  private planDay?:string;
  private week=0;
  private undo?:{task:NativeTodo;expected:TodoMeta|null};
  private assignmentUndo?:{id:string;workId:string};
  private layout?:TodoSeed['layout'];
  private get workspace(){return !!this.ui.host&&!this.seed.compose&&!this.seed.workId;}
  private status:TaskStatus='open';
  private counts={open:0,done:0,all:0};
  private unassigned=false;
  private index?:TaskIndex;
  private total=0;
  private projectTotals=new Map<string,number>();
  get projectCounts(){return this.projectTotals;}
  private closeTags?:()=>void;
  private listPage=0;
  private board?:TaskBoard;
  private boardUndo?:{undo:BoardUndo;message:string};
  private get inBoard(){return this.layout==='board'&&this.status!=='done'&&this.view!=='inbox'&&!this.activeWork;}
  private selecting=false;
  private unwatchFocus?:()=>void;
  private durationRequest=0;
  private exitSearch=false;
  private next?:string;
  private stack:(string|undefined)[]=[undefined];
  private parent?:NativeTodo;
  private tree?:ProjectTree;
  private branches?:BranchPage;
  private expanded=new Set<string>();
  private clearDrag?:()=>void;
  private clearInboxDrag?:()=>void;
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
    if(ui.host&&!seed.compose&&!seed.workId)this.layout=seed.layout;
    this.activeWork=!seed.text && !seed.bind && validId(seed.workId)?seed.workId:undefined;
    this.view=this.activeWork?'all':seed.view??(ui.host||seed.group?'all':'inbox');
    this.section=this.view==='inbox'?'inbox':'tasks';
    this.taskScope=seed.group;
    this.unassigned=!!seed.unassigned&&!seed.group;
    this.draftGroup=this.workspace?undefined:this.group;
    this.assignment=this.activeWork;
    this.category=seed.category;
    this.hiddenWorks=seed.hiddenWorks;
    this.works=seed.workNames?.size && (!this.assignment || seed.workNames.has(this.assignment)) ? seed.workNames : undefined;
    this.source=seed.text && !seed.bind ? seed.blockId || seed.documentId :
      seed.compose&&seed.draft&&this.activeWork&&validId(seed.blockId)?seed.blockId:undefined;
    const doc=ui.doc;
    this.fields=new ListFields(doc,ui.name);
    if(this.workspace&&this.view!=='inbox'){
      this.status=seed.status||seed.includeDone||this.view==='done'?filterStatus(seed):this.fields.initialStatus();
      if(this.view==='done')this.view='all';
    }
    this.events=new (doc.defaultView?.AbortController??AbortController)();
    const {signal}=this.events;
    const dialog=ui.host?undefined:doc.createElement('dialog');
    this.el=dialog??doc.createElement('section');
    this.el.className='hwb-inbox';
    markPluginRoot(this.el,ui.name);
    const title=seed.compose?taskLabels.create:this.listTitle();
    const returnToWorkTasks='返回'+taskLabels.work;
    this.el.setAttribute('aria-label',title);
    if(seed.compose)this.el.dataset.compose='';
    if(ui.host)this.el.dataset.inline='';
    if(this.workspace)this.el.dataset.browse='';
    this.el.innerHTML=`<style>${scopePluginStyles(TODO_CSS+moveWarningCss+timeFieldCss('.hwb-inbox')+dependencyCss('.hwb-inbox')+(ui.host?INLINE_TODO_CSS:'')+(this.workspace?boardCss:''),ui.name)}</style>
      ${seed.compose?'<header><strong>'+taskLabels.create+'</strong>'+(seed.group?'<span data-add-group>'+esc(seed.group.name||'未分组')+'</span>':'')+'<span class="to-spacer"></span>'+closeIcon('close')+'</header><div data-main><div class="to-list">':`
      <header><strong data-heading>${esc(title)}</strong>${button('work',glyph('M12 4 6 10l6 6')+'<span>'+returnToWorkTasks+'</span>','hidden aria-label="'+returnToWorkTasks+'" title="'+returnToWorkTasks+'"')}<span class="to-spacer"></span>
      ${ui.taskColors&&!this.workspace?colorButton:''}
      ${button('fields',glyph('M1 10Q10-3 19 10Q10 23 1 10ZM13 10a3 3 0 1 1-6 0a3 3 0 1 1 6 0')+'<span>显示内容</span>','title="显示内容" aria-label="显示内容" aria-haspopup="dialog"')}
      ${button('filter','<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M1 4h3m4 0h7M1 12h7m4 0h3"/><circle cx="6" cy="4" r="2"/><circle cx="10" cy="12" r="2"/></svg>','aria-label="筛选任务" title="筛选任务" aria-expanded="false" class="to-icon"')}
      ${ui.tools?button('tools',assistantIcon+'AI 与提醒','title="AI 写入任务与每日提醒" aria-expanded="false"'):''}
      ${button('search','<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="6.5" cy="6.5" r="4.7"/><path d="m10 10 4 4"/></svg>','aria-label="搜索任务" aria-expanded="false" title="搜索任务" class="to-icon"')}
      ${button('settings','收集范围','aria-expanded="false" title="选择从哪些文档或笔记本收集任务"')}
      ${button('reload',glyph('M16.5 8a6.8 6.8 0 1 0-.6 5.5 M16.5 3.5V8H12'),'aria-label="刷新任务" title="刷新任务" class="to-icon"')}
      ${this.workspace?button('new-task',plusIcon+taskLabels.create,'aria-haspopup="dialog" class="to-primary"'):''}
      ${button('close',glyph('M5 5l10 10M5 15 15 5'),'aria-label="关闭" title="关闭" class="to-icon"')}</header>
      <div data-tools hidden><nav aria-label="任务助手">
        ${button('extract','AI 写入')}${button('daily','每日提醒')}</nav>
        <div data-tool-body></div>
      </div>
      <div data-settings hidden></div>
      <div data-main>
        <nav aria-label="任务筛选">${(Object.keys(labels) as TodoView[]).map(k=>
          button('tab','<span class="to-symbol">'+viewIcons[k]+'</span><span>'+labels[k]+'</span>','data-tab="'+k+'"'+(k==='today'?' title="'+taskLabels.todayHint+'"':''))).join('')}</nav>
        <div class="to-list">
          <div class="to-list-heading"><h2 data-view-title></h2>
            ${this.workspace?'':'<span data-list-label>筛选列表</span><select data-category-filter aria-label="筛选任务标签" hidden></select>'}<span data-view-count></span>
            <button type="button" data-to="expand-filter" data-filter-summary hidden></button>
            ${button('select','选择','hidden aria-label="批量选择任务" aria-pressed="false"')}</div>
          <div data-no-tag-matches hidden><span></span> ${button('clear-tag','清除标签筛选')}</div>
          <div data-batch class="to-line" hidden></div>
          <div data-filters class="to-line" hidden>
            <select data-origin aria-label="只查看指定来源" class="to-spacer"></select>
            <select data-period aria-label="筛选任务日期"></select>
            <span class="to-checks"><label><input type="checkbox" data-flag>仅重要</label>
            <label><input type="checkbox" data-has-reminder>有提醒</label>
            <label><input type="checkbox" data-repeating>重复任务</label></span>${button('reset-filter','清除')}
          </div>
          <div data-week hidden></div>
          <form data-search hidden role="search"><div class="to-line">
            <input maxlength="120" autocomplete="off" data-query role="searchbox" aria-label="搜索任务名称" placeholder="按任务名称搜索">
            ${button('clear-search','×','data-search-clear aria-label="清空搜索" title="清空搜索"')}
            <button type="submit">搜索</button>${button('end-search','取消','aria-label="退出搜索"')}
          </div></form>`}
          <form data-add data-task-create aria-label="新建任务" ${this.workspace?'hidden':''}>
          ${taskCreateFields(`<span data-parent-work hidden></span>
            <div data-assign-controls>
              <span>所属项目</span>
              ${button('assign','选择项目','aria-label="选择新任务归属"')}
              <select data-add-work aria-label="新任务归属" hidden></select>
            </div>`,{
            title:`<span class="to-label" ${seed.compose||this.workspace?'':'hidden'}>${taskLabels.name}</span>
          <div class="to-line">
            ${seed.compose||this.workspace?'':'<span data-new-label>新建任务</span>'}
            <input maxlength="500" autocomplete="off" data-title name="title" aria-label="${taskLabels.name}" placeholder="${seed.compose?'例如：明天下午3点联系供应商':'任务名称，例如「明天下午3点联系供应商」'}">
            <label class="to-star" title="标为重要"><input type="checkbox" name="important" aria-label="标为重要"><span>重要</span></label>
            ${seed.compose||this.workspace?'':`<button aria-label="${taskLabels.create}" type="submit" class="to-submit" aria-haspopup="dialog" title="${taskLabels.create}">${plusIcon}</button>`}
          </div><div data-title-error role="alert" hidden>请填写任务名称。</div><div data-preview hidden></div>`,
            more:seed.compose||this.workspace?'':button('schedule','时间与备注','aria-haspopup="dialog"'),
            defer:!seed.compose,schedule:seed.compose?addSchedule():undefined
          })}
          <div data-location hidden></div>
          <div data-uncertain hidden>写入结果未确认，请先核对原文。 ${button('checked','我已核对，允许再次添加')}</div>
          <footer ${seed.compose||this.workspace?'':'hidden'}>${this.workspace?'<span data-add-target role="status"></span>':''}${seed.compose||this.workspace?
            createActions('data-to="'+(seed.compose?'close':'dismiss-add')+'"','class="to-primary to-submit"'):button('dismiss-add','取消','data-task-cancel')}</footer>
          </form>
          ${seed.compose?'':'<div data-results></div>'}
        </div>
      </div><div data-todo-notice role="status" aria-live="polite"></div>`;
    if(!this.workspace)bindColorButton(this.el,ui.taskColors);
    const stopTags=ui.taskColors?.observe((from,to)=>{if(from)this.tagsChanged(from,to);});
    if(stopTags)signal.addEventListener('abort',stopTags,{once:true});
    this.updateSuggestions=bindCategory(this.draftCategory,this.suggestions,ui.taskColors,this.tagsChanged);
    if(ui.host&&!seed.compose){
      const desk=ui.host.closest<HTMLElement>('.sac-desk');
      if(desk&&ui.onSection)this.clearInboxDrag=bindInboxDrag(this.el,desk,signal,()=>this.canAssignInbox(),
        (source,workId)=>this.run(()=>this.assignInbox(this.taskOf(source),workId),true));
      this.get('[data-to=close]').hidden=true;
      const heading=this.get('[data-heading]');
      heading.setAttribute('role','heading');heading.setAttribute('aria-level','2');
      if(this.workspace){
        this.el.append(this.get('[data-add]'));
        const create=this.get('[data-to=new-task]');
        create.insertAdjacentHTML('beforebegin',button('more','•••','aria-label="更多任务操作" aria-expanded="false" title="更多任务操作"')+
          '<div data-task-more hidden></div>');
        const more=this.get('[data-task-more]');
        for(const control of this.el.querySelectorAll<HTMLElement>('header [data-to=settings],header [data-to=reload]'))
          more.append(control);
        more.addEventListener('click',()=>this.closeMore?.(),{capture:true,signal});
        heading.insertAdjacentHTML('afterend',boardSwitch);
        const results=this.get('[data-results]');
        results.insertAdjacentHTML('beforebegin','<div data-task-scope role="group" aria-label="筛选任务">'+
          '<span data-list-label>筛选</span>'+
          '<button type="button" data-task-project-filter data-page-action="pick-project" aria-label="按项目筛选任务" aria-haspopup="dialog" aria-expanded="false"></button>'+
          button('pick-tag','全部标签','data-tag-filter aria-haspopup="dialog" aria-expanded="false"')+
          button('clear-scope','清除筛选','hidden title="清除筛选，保留任务状态"')+'</div>');
        this.get('[data-task-scope]').append(this.get('[data-view-count]'),this.get('[data-to=select]'));
        this.get('[data-view-count]').insertAdjacentHTML('beforebegin',statusSwitch);
        this.get('[data-tab=done]').remove();
        this.get('[data-tab=all] span:last-child').textContent='日期不限';
        const unbind=bindBoardDrag(this.get('[data-results]'),()=>this.canMoveCard(),
          (id,to)=>{if(isLane(to))this.run(()=>this.moveCard(id,to),true);});
        signal.addEventListener('abort',unbind,{once:true});
      }
      const nav=this.get('[data-main] nav');
      const headingRow=this.get('.to-list-heading');
      headingRow.prepend(nav);
      if(!this.workspace)headingRow.before(this.get('[data-add]'));
      this.get('[data-view-title]').hidden=true;
      nav.prepend(this.get('[data-tab=all]'));
      // The workbench already provides a permanent, independent inbox entry.
      if(ui.onSection)this.get('[data-tab=inbox]').hidden=true;
      if(seed.filters)this.restoreFilters(seed.filters);
      if(typeof seed.keyword==='string')this.setSearch(seed.keyword.slice(0,120));
      this.tabs();
    }
    if(dialog)dialog.addEventListener('cancel',event=>{event.preventDefault();if(!this.writing)this.escape();},{signal});
    this.el.addEventListener('keydown',event=>{
      if(event.key==='Escape'&&!canDismiss(event))return;
      if(this.toolsLifetime){
        if(event.key==='Escape' && !event.isComposing){event.preventDefault();event.stopPropagation();this.escape();}
        return;
      }
      if(event.isComposing && (event.key==='Enter' || event.key==='Escape')) {event.preventDefault();return;}
      if(this.shortcuts?.editing&&event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        if(!this.job)this.escape();
        return;
      }
      if(!seed.compose && !event.isComposing && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey &&
         event.key.toLowerCase()==='f' && !this.get('[data-main]').hidden){
        event.preventDefault();
        event.stopPropagation();
        this.run(()=>this.searchMode(true));
        return;
      }
      if(dialog)trapDialogKey(event,this.el,this.writing,()=>this.escape());
      else if(event.key==='Escape'&&!this.writing&&!this.job&&
        (this.selecting||this.keyword!==undefined||this.parent||this.el.querySelector('[data-edit],[data-settings]:not([hidden])'))){
        event.preventDefault();event.stopPropagation();this.escape();
      }
    },{signal});
    this.el.addEventListener('click',event=>this.click(event),{signal});
    this.el.addEventListener('input',event=>{
      const target=event.target as HTMLInputElement;
      if(target.hasAttribute('data-filter-name')){this.shortcuts?.typing();return;}
      if(this.selecting&&target.closest('[data-batch]'))this.notice();
      if(target.form?.hasAttribute('data-edit'))target.form.setAttribute('data-edited','');
      if(target.closest('.to-time-options'))target.dataset.touched='';
      if(target.name==='category'&&target.form?.hasAttribute('data-add'))this.categoryTouched=true;
      if(target.name==='important'&&target.form?.hasAttribute('data-add')){
        target.dataset.touched='';
        this.preview();
      }
      touchScheduleInput(target);
      if(this.workspace&&target.form?.hasAttribute('data-add')&&!target.matches('[data-title],[name=important],[name=note]'))this.targetHint();
    },{signal});
    this.el.addEventListener('change',event=>{
      const target=event.target as HTMLInputElement;
      if(this.selecting){
        if(this.job)return;
        if(target.matches('[data-operation]'))this.run(()=>this.batchField());
        else if(target.matches('[data-mark],[data-all-page]'))this.selectionCount(target);
        return;
      }
      if(target.matches('[data-add-work]')){
        if(!this.writing && !this.parent && (!target.value || (this.draftGroup?.works??this.works)?.has(target.value))){
          this.assignment=target.value || undefined;
          this.assignmentControls();
          this.preview();
        }else target.value=this.assignment || '';
        return;
      }
      if(!target.matches('[data-flag],[data-origin],[data-category-filter],[data-has-reminder],[data-repeating],[data-period],[data-saved-filter]'))return;
      if(this.job || this.shortcuts?.editing || this.el.querySelector('[data-edit]')){
        this.filters();
        if(!this.job)this.notice(this.shortcuts?.editing?'请先保存或取消筛选名称。':'请先保存或取消正在编辑的任务。');
        return;
      }
      if(target.matches('[data-saved-filter]')){
        this.run(()=>this.applySavedFilter());return;
      }
      if(target.matches('[data-period]'))this.period=isTodoPeriod(target.value)?target.value:undefined;
      else if(target.matches('[data-flag]'))this.flagged=target.checked;
      else if(target.matches('[data-has-reminder]'))this.hasReminder=target.checked;
      else if(target.matches('[data-repeating]'))this.repeating=target.checked;
      else if(target.matches('[data-category-filter]'))this.selectCategory(categoryFilter(target.value));
      else this.scopeFilter=target.value;
      this.run(()=>this.load());
    },{signal});
    this.el.addEventListener('submit',event=>{
      if(this.toolsLifetime)return;
      event.preventDefault();
      const form=event.target as HTMLFormElement;
      if(this.selecting)return;
      if(form.hasAttribute('data-filter-editor')){
        this.run(async()=>{
          if(!this.shortcuts?.editing)return;
          this.checkQuery();
          await this.shortcuts.save(this.filterSnapshot());
          if(!this.closed){this.filters();this.notice('已保存到本机的常用筛选。');}
        },true,form);
        return;
      }
      if(this.shortcuts?.editing){this.notice('请先保存或取消筛选名称。');return;}
      if(form.hasAttribute('data-search')) this.run(async()=>{
        if(this.keyword===undefined) return;
        this.guardSearch();
        this.keyword=this.query.value.trim();
        this.query.value=this.keyword;
        await this.load();
      });
      else if(form.hasAttribute('data-add') && (this.workspace?this.taskWindow?.dialog.dataset.taskWindow==='add':this.keyword===undefined||!!this.parent) && !this.job && !this.unconfirmed){
        if(!this.title.value.trim()){
          if(!this.seed.compose && this.get('[data-add-schedule]').hidden)this.compose();
          else{
            this.title.setAttribute('aria-invalid','true');
            this.get('[data-title-error]').hidden=false;
          }
          this.title.focus({preventScroll:true});
          return;
        }
        this.run(()=>this.add(),true);
      }
      else if(form.hasAttribute('data-edit')) this.run(()=>this.save(form),true,form);
      else if(form.hasAttribute('data-doc')) this.run(()=>this.collectDocument(scopeId(this.get<HTMLInputElement>('[data-link]').value)),true);
    },{signal});
    this.assignmentControls();
    if(seed.compose)bindTimeFields(this.get('[data-add]'));
    this.title.value=seed.bind?'':seed.text?.slice(0,500) || seed.draft?.slice(0,500) || '';
    this.literal=!!seed.text||!!this.source;
    this.title.oninput=()=>{
      this.toolDraft=undefined;this.literal=!!this.source;
      if(this.title.hasAttribute('aria-invalid')&&this.title.value.trim())this.clearTitleError();
      if(!this.workspace&&!this.hasTaskDraft())this.setDraftGroup(this.group);
      this.preview();
    };
    if(dialog){
      this.returnFocus=doc.activeElement as HTMLElement|undefined;
      doc.body.append(dialog);
      signal.addEventListener('abort',watchDialog(dialog),{once:true});
      if(dialog.showModal)dialog.showModal();else dialog.setAttribute('open','');
      this.title.focus();
    }else ui.host!.append(this.el);
    if(this.activeWork&&!seed.compose&&api.kernel.reparent){
      this.clearDrag=bindBranchMoves(this.get('.to-list'),signal,el=>{
        if(!this.tree||this.job||this.closed||this.selecting||this.parent||this.el.querySelector('[data-edit]'))return;
        const id=el.closest('article')?.dataset.id;
        return this.rows.find(t=>t.id===id);
      },(task,target)=>this.run(()=>this.moveBranch(task,target),true),text=>this.notice(text));
    }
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
  private get group(){return this.view==='inbox'?undefined:this.taskScope;}
  // Commit the sidebar and list scope together. Keep an existing draft's
  // destination and title, even when the selected project is in another group.
  applyProjectScope(select:()=>WorkGroupScope|undefined,unassigned=false){
    if(!this.workspace)return;
    if(this.view==='inbox'||this.closed)return false;
    if(this.job){this.notice('正在更新任务，请稍后再切换项目。');return false;}
    if(this.releaseChild||this.taskWindow||this.parent||this.get('[data-main]').hidden||this.toolsLifetime||
      this.toolsBusy||this.selecting||this.shortcuts?.editing||this.unconfirmed||this.el.querySelector('[data-edit]')){
      if(this.canLeave())this.notice('请先返回任务列表再切换项目。');
      return false;
    }
    this.taskScope=select();
    this.unassigned=unassigned;
    this.undo=undefined;
    this.expanded.clear();

    this.run(()=>this.load());
    return true;
  }
  private changeView(view:TodoView){
    const prior=this.group;
    if(view!==this.view)this.period=undefined;
    this.view=view;
    if(view==='inbox'){
      if(this.activeWork&&this.assignment===this.activeWork&&!this.hasTaskDraft()){
        this.assignment=undefined;
        this.assignmentControls();
      }
      this.activeWork=undefined;
    }
    if(this.workspace||prior===this.group)return;
    [this.category,this.otherCategory]=[this.otherCategory,this.category];
    this.undo=undefined;
    this.el.querySelector('[data-category-filter]')?.replaceChildren();
    // Changing the list must not reassign a draft already in progress.
    if(!this.title.value.trim()&&!this.parent&&!this.unconfirmed&&!this.draftNote?.value.trim()&&!this.draftStar.checked){
      this.setDraftGroup(this.group);
    }
  }
  private setDraftGroup(group?:WorkGroupScope){
    if(group===this.draftGroup)return;
    this.draftGroup=group;
    this.assignment=undefined;
    this.get('[data-add-work]').replaceChildren();
    this.assignmentControls();
  }
  private async verifyGroupWork(id:string|undefined,group:WorkGroupScope){
    if(!validId(id)||!group.works.has(id))throw Error('请选择本组的项目。');
    const valid=this.ui.verifyGroupWork?await this.ui.verifyGroupWork(id,group):
      (await this.ui.works(id)).some(row=>row.id===id&&!row.unavailable);
    if(!valid)throw Error('项目已移出本组或暂不可用，请重新打开后选择。');
  }
  private get title(){return this.get<HTMLInputElement>('[data-title]');}
  private get draftStar(){return this.get<HTMLInputElement>('[data-add] [name=important]');}
  private get draftNote(){return this.el.querySelector<HTMLTextAreaElement>('[data-add] [name=note]');}
  private get draftCategory(){return this.get<HTMLInputElement>('[data-add] [name=category]');}
  private selectCategory(category?:string){
    if(this.workspace){this.category=category;return;}
    if(this.category!==category)this.get('[data-category-filter]').replaceChildren();
    this.category=category;
  }
  // A global deletion is already committed even if this editor is later cancelled.
  private windowTagsChanged?:(from:string,to?:string)=>void;
  private editBase?:TodoMeta;
  private tagsChanged=(from:string,to?:string)=>{
    if(this.closed)return;
    if(this.category===from)this.selectCategory(to);
    if(this.otherCategory===from)this.otherCategory=to;
    for(const tag of this.el.querySelectorAll<HTMLInputElement>('input[name=category],input[name=batchCategory]')){
      if(tag.value===from)tag.value=to??'';
    }
    this.categories=this.categories.filter(n=>n!==from);
    this.suggestions=this.suggestions.filter(n=>n!==from);
    this.updateSuggestions(this.suggestions);
    this.windowTagsChanged?.(from,to);
    this.added=true;this.requestRefresh();
  };
  private tagCounts=new Map<string,number>();
  private refreshCategories(state:TodoState){
    const counts=this.tagCounts,group=this.group,work=this.activeWork,scopes=scopesOf(state);
    counts.clear();
    const tags=new Set<string>();
    for(const id in state.items){
      const m=state.items[id];
      if(!m.manual&&!within(scopes,m)||!this.workspace&&group&&(!m.workId||!group.works.has(m.workId)))continue;
      if(m.category)tags.add(m.category);
      if(work&&work!==m.workId||this.view==='inbox'&&m.workId)continue;
      // Unassigned native tasks may have no journal row. Never claim a partial count for them.
      if(!m.category&&!group&&!work)continue;
      const tag=m.category??'';
      counts.set(tag,(counts.get(tag)??0)+1);
    }
    const names=sortedTags(tags);
    this.categories=names.filter(name=>counts.has(name));
    if(!this.seed.compose&&!this.workspace)this.get('[data-category-filter]').replaceChildren();
    if(names.length===this.suggestions.length&&names.every((name,i)=>name===this.suggestions[i]))return;
    this.suggestions=names;
    // Update suggestions without replacing the focused input or a pending IME draft.
    this.updateSuggestions(names);
  }
  private get query(){return this.get<HTMLInputElement>('[data-query]');}
  private guardSearch(){
    if(this.selecting)throw Error('请先结束批量选择。');
    if(this.shortcuts?.editing)throw Error('请先保存或取消筛选名称。');
    if(this.el.querySelector('[data-edit]')) throw Error('请先保存或取消正在编辑的任务。');
  }
  private async searchMode(open:boolean){
    this.guardSearch();
    if(open && this.keyword!==undefined){this.query.focus();this.query.select();return;}
    const filtered=!!this.keyword;
    this.setSearch(open?'':undefined);
    this.focus();
    if(filtered||this.activeWork&&this.view==='all')await this.load();
  }
  private setSearch(keyword?:string){
    const open=keyword!==undefined;
    this.keyword=keyword;
    this.query.value=keyword??'';
    if(!this.workspace)this.get('[data-add]').hidden=open;
    this.get('[data-search]').hidden=!open;
    this.get('[data-to=search]').setAttribute('aria-expanded',String(open));
  }
  private notice(text='',confirmation=false){
    this.assignmentUndo=undefined;
    const status=this.get('[data-todo-notice]');
    status.toggleAttribute('data-confirmation',confirmation);
    status.textContent=text;
  }
  private run(fn:()=>Promise<void>,write=false,edit?:HTMLFormElement,background=false){
    if(this.job || this.closed) return;
    // Keep the receipt mounted through delayed transactions, including keyboard focus.
    if(!background||!this.assignmentUndo&&!this.el.querySelector('[data-to=view-added]'))this.notice();
    this.el.setAttribute('aria-busy','true');
    this.writing=write;
    if(write)this.index=undefined;
    if(edit)edit.inert=true;
    if(this.selecting){
      this.get('[data-batch]').inert=true;
      this.get('[data-results]').inert=true;
    }
    this.title.readOnly=write;
    this.draftCategory.readOnly=write;
    const schedule=write?this.el.querySelectorAll<HTMLInputElement|HTMLTextAreaElement>('[data-add-schedule] input,[data-add-schedule] select,[data-add] [name=important],[data-add] [name=note]'):[];
    for(const input of schedule)input.disabled=true;
    const submit=this.get<HTMLButtonElement>('.to-submit');
    submit.disabled=true;
    if(!this.seed.compose)this.query.readOnly=true;
    const action=write&&(edit?.querySelector<HTMLButtonElement>('button[type=submit]')||
      (this.seed.compose||submit.closest('dialog[data-task-window]')?submit:null));
    if(action)action.textContent=edit?'保存中…':'添加中…';
    this.get<HTMLSelectElement>('[data-add-work]').disabled=write;
    const destination=this.get<HTMLSelectElement>('[data-destination]');
    if(destination)destination.disabled=write;
    this.job=Promise.resolve().then(fn).catch(e=>{if(!this.closed)this.notice(message(e));}).finally(()=>{
      this.job=undefined;
      this.writing=false;
      if(edit)edit.inert=false;
      if(this.selecting){
        this.get('[data-batch]').inert=false;
        this.get('[data-results]').inert=false;
      }
      this.el.removeAttribute('aria-busy');
      if(this.closed) return;
      this.title.readOnly=false;
      this.draftCategory.readOnly=false;
      for(const input of schedule)input.disabled=false;
      submit.disabled=this.unconfirmed || (!!this.seed.compose && !this.title.value.trim());
      if(!this.seed.compose)this.query.readOnly=!!this.shortcuts?.editing;
      if(action&&action.isConnected&&(edit||this.workspace||this.seed.compose||action.closest('dialog[data-task-window]')))action.textContent=edit?'保存':'添加';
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
    if(this.undo && Array.isArray(roots) && roots.includes(this.undo.task.rootId))return this.requestRefresh();
    const relevant=data.some(tx=>Array.isArray(tx?.doOperations) && tx.doOperations.some((op:{id?:string;data?:unknown})=>
      (typeof op.id==='string' && Object.hasOwn(items,op.id)) || this.rows.some(r=>r.id===op.id) || (typeof op.data==='string' && op.data.includes('NodeListItem')
        && op.data.includes('subtype="t"') && (notebook || this.rows.some(r=>String(op.data).includes(r.id))))));
    if(relevant) this.requestRefresh();
  }
  refreshTasks(){if(!this.closed)this.requestRefresh();}
  private requestRefresh(){
    this.dirty=true;
    this.index=undefined;
    clearTimeout(this.refreshTimer);
    if(this.selecting||this.parent||this.taskWindow||this.releaseChild||this.closeTags)return;
    if(this.job || this.shortcuts?.editing || this.get('[data-main]').hidden || this.el.querySelector('[data-edit]')) return;
    this.refreshTimer=setTimeout(()=>{
      if(this.closed || this.parent || this.taskWindow || this.releaseChild || this.closeTags || this.selecting || this.job || this.shortcuts?.editing || this.el.querySelector('[data-edit]') || this.get('[data-main]').hidden) return;
      this.dirty=false;
      this.run(()=>this.load(false),false,undefined,true);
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
    if(this.layout)this.get('[data-task-project-filter]').hidden=!!tab||this.view==='inbox';
    if(tab)this.watchFocus(false);
    const control=this.get('[data-to=tools]');
    control.innerHTML=tab?this.backLabel:assistantIcon+'AI 与提醒';
    control.setAttribute('aria-expanded',String(!!tab));
    for(const key of ['settings','work','search','filter','fields','reload'])this.get('[data-to='+key+']').hidden=!!tab;
    if(!tab){
      box.querySelector('style')?.remove();
      this.get('[data-to=work]').hidden=!!this.activeWork || !this.seed.workId;
      if(this.toolsSaved){
        this.toolsSaved=0;
        this.resetInput();
        this.toolDraft=undefined;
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
    else new ExtractPanel(root,this.api,ai,{signal,taskColors:this.ui.taskColors,
      draft:this.toolDraft??(this.title.value===this.seed.text && this.seed.aiText || this.title.value),
      source:this.source,workId:this.assignment,workTitle:this.assignment?this.workLabel(this.assignment):undefined,
      category:this.draftCategory.value,group:this.draftGroup,
      verifyWork:async(id,group)=>{
        if(group)return this.verifyGroupWork(id,group);
        const works=await this.ui.works(id);
        if(!works.some(w=>w.id===id&&!w.unavailable))throw Error('所选项目暂不可用。请取消关联或返回任务列表重新选择。');
      },
      view:this.viewCreated,onBusy:busy,onSaved:count=>{
        if(!count||signal.aborted)return;
        this.toolsSaved+=count;this.added=true;this.toolDraft='';this.dirty=true;this.index=undefined;
      }});
    if(!root.contains(this.ui.doc.activeElement))this.get('[data-to='+tab+']').focus();
  }
  private escape(){
    if(this.taskWindow){this.dismissTask();return;}
    if(this.shortcuts?.editing){
      if(!this.job){this.shortcuts.cancel();this.query.readOnly=false;this.notice();if(this.dirty)this.requestRefresh();}
      return;
    }
    if(this.selecting){if(!this.job)this.selection(false);return;}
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
  private resetConditions(){
    this.scopeFilter='';this.flagged=this.hasReminder=this.repeating=false;
    this.period=undefined;this.planDay=undefined;this.week=0;
    this.shortcuts?.clear();
    if(this.keyword!==undefined)this.setSearch();
  }
  private hasPendingQuery(){
    return this.keyword!==undefined&&this.keyword!==this.query.value.trim();
  }
  private checkQuery(){
    if(this.hasPendingQuery())
      throw Error('请先搜索或取消尚未提交的关键词。');
  }
  private hasTaskDraft(){
    return !!(this.title.value.trim()||this.workspace&&this.assignment||this.parent||this.categoryTouched||this.draftNote?.value.trim()||this.draftStar.checked||
      this.el.querySelector('[data-add-schedule] [data-touched]'));
  }
  private checkDefaults(state:FilterSnapshot){
    if(this.workspace||!this.hasTaskDraft())return;
    // Don't let one choice change both the results and an unrelated new task.
    if(this.taskWindow)throw Error('请先添加或取消新任务。');
    const day=state.view==='later'&&!this.activeWork?state.filters?.day:undefined;
    const input=this.el.querySelector<HTMLInputElement>('[data-add-schedule] [name=day]');
    const usesDay=!this.literal&&!parseTodoInput(this.title.value).due&&
      (!input||(!input.hasAttribute('data-touched')&&input.value===input.defaultValue));
    if(usesDay&&day!==this.defaultDay())throw Error('筛选会改变新任务的日期，请先添加任务或清空草稿。');
  }
  private async applySavedFilter(){
    if(!this.shortcuts)return;
    try{
      this.guardSearch();
      this.checkQuery();
      const state=this.shortcuts.choose(this.view==='inbox',value=>this.checkDefaults(value));
      if(!this.workspace&&state.status)throw Error('请在工作台任务页使用这个筛选。');
      this.changeView(this.workspace&&state.view==='done'?'all':state.view);
      if(this.workspace&&this.view!=='inbox')this.setStatus(filterStatus(state));
      this.selectCategory(state.category);
      this.setSearch(state.keyword||undefined);
      this.week=0;
      this.restoreFilters(state.filters??{});
      this.filterOpen=true;
    }catch(error){
      this.filters();
      throw error;
    }
    await this.load();
  }
  private restoreFilters({source,important,day,hasReminder,repeating,period}:TodoFilters){
    const validPeriod=period===undefined||((this.view==='all'||this.view==='inbox')&&isTodoPeriod(period));
    const validSource=source===undefined||source==='manual'||
      typeof source==='string'&&/^(document|notebook):/.test(source)&&validId(source.split(':')[1])&&source.split(':').length===2;
    const validDay=day===undefined||(this.view==='later'&&typeof day==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(day)&&
      todayKey(new Date(day+'T12:00'))===day&&day>todayKey());
    if(!validSource||!validDay||!validPeriod||[important,hasReminder,repeating].some(x=>x!==undefined&&typeof x!=='boolean')){
      // Never turn invalid or expired filters into "show everything".
      this.flagged=this.hasReminder=this.repeating=false;
      this.period=undefined;this.planDay=undefined;
      this.scopeFilter=unavailableFilter;
    }else{
      this.scopeFilter=source??'';
      this.flagged=!!important;this.hasReminder=!!hasReminder;this.repeating=!!repeating;
      this.period=period;this.planDay=day;
      if(day)this.week=Math.floor((Date.parse(day)-Date.parse(dayOffset(1)))/604800000);
    }
    this.filterOpen=!!this.scopeFilter||!!this.period||this.flagged||this.hasReminder||this.repeating;
  }
  snapshot():FilterSnapshot & Pick<TodoSeed,'layout'>{
    return {...this.filterSnapshot(),...this.layout&&{layout:this.layout},...this.unassigned&&{unassigned:true}};
  }
  private setStatus(status:TaskStatus){
    this.status=status;
    this.fields.rememberStatus(status);
  }
  private filterSnapshot():FilterSnapshot{
    const day=this.view==='later'&&this.planDay;
    const filters:TodoFilters={...this.scopeFilter&&{source:this.scopeFilter},
      ...this.flagged&&{important:true},...this.hasReminder&&{hasReminder:true},...this.repeating&&{repeating:true},...this.period&&{period:this.period},...day&&{day}};
    const state:FilterSnapshot={view:this.view,...this.category!==undefined&&{category:this.category},
      ...this.keyword!==undefined&&{keyword:this.keyword},...Object.keys(filters).length&&{filters}};
    if(this.workspace&&this.view!=='inbox'&&this.status!=='open'){
      if(this.view==='all'&&this.status==='all')state.includeDone=true;
      else if(this.view==='all'&&!this.period)state.view='done';
      else state.status=this.status;
    }
    return state;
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
    if(this.selecting)return block('请先应用或取消批量选择。');
    if(this.shortcuts?.editing)return block('请先保存或取消筛选名称。');
    if(this.writing||this.toolsBusy)return block('正在保存，请稍后再切换。');
    if(this.el.querySelector('[data-edit]'))return block('请先保存或取消正在编辑的任务。');
    if(this.unconfirmed)return block('任务写入结果尚未确认，请先核对原文。');
    if(this.el.querySelector('[data-daily-changed]'))return block('请保存提醒，或点「'+this.backLabel+'」取消设置。');
    const text=this.el.querySelector<HTMLTextAreaElement>('.to-extract textarea')?.value??this.toolDraft;
    if(!this.toolsSaved&&text?.trim())return block('有待处理的 AI 输入，请先提取并添加，或放弃草稿。',true);
    if(this.el.querySelector<HTMLInputElement>('[data-settings]:not([hidden]) [data-link]')?.value.trim())
      return block('请先添加文档或清空链接。');
    if(this.hasPendingQuery())return block('请先搜索或取消尚未提交的关键词。');
    if(this.hasTaskDraft()){
      if(this.workspace)return block('新任务草稿尚未添加，请继续编辑或放弃草稿。',true);
      return block(this.get('[data-main]').hidden?'请先'+this.backLabel+'处理草稿。':
        this.keyword!==undefined?'请先退出搜索，添加任务或放弃草稿。':'请先添加任务或放弃草稿。',true);
    }
    if(this.releaseChild||this.taskWindow)return block('请先添加任务或关闭新建窗口。');
    return true;
  }
  async dispose(){
    if(this.closed) return;
    this.closed=true;this.releaseChild?.();
    this.closeMore?.();this.closeTags?.();this.index=undefined;this.projectTotals.clear();
    this.closeWindow();
    this.documentPicker?.dispose();this.documentPicker=undefined;
    this.events.abort();
    this.tree=this.branches=undefined;
    this.expanded.clear();
    this.releaseShortcuts();
    this.watchFocus(false);
    this.title.oninput=null;
    this.toolsLifetime?.abort();
    ++this.sequence;
    clearTimeout(this.refreshTimer);
    this.off();
    this.el.remove();
    if(this.added)this.onClose(true);else this.onClose();
    if(this.returnFocus?.isConnected) this.returnFocus.focus({preventScroll:true});
    await this.job;
    this.rows=[];
    this.board=this.boardUndo=undefined;
    this.state=undefined;
    this.parent=this.undo=undefined;
    this.clearDrag=undefined;
  }
  focus(){
    if(this.taskWindow){
      this.taskWindow.dialog.querySelector<HTMLElement>('input:not([type=hidden],[disabled])')?.focus({preventScroll:true});
      return;
    }
    if(this.toolsLifetime){this.get('[data-to=tools]').focus();return;}
    const input=this.keyword===undefined ? (this.workspace?this.get('[data-to=new-task]'):this.title) : this.query;
    const target=this.get('[data-main]').hidden ? this.get('[data-to=settings]') : input;
    target.focus({preventScroll:true});
  }
  private dismissTask(){
    if(this.writing)return;
    if(this.taskWindow?.dialog.dataset.taskWindow==='edit')this.cancelEdit();
    else this.closeWindow(true);
    if(this.dirty)this.requestRefresh();
  }
  private closeWindow(cancel=false){
    const win=this.taskWindow;
    this.taskWindow=undefined;
    this.windowTagsChanged=undefined;this.editBase=undefined;
    win?.close(cancel);
  }
  private showWindow(kind:'add'|'edit',form:HTMLFormElement,focus:HTMLElement,
      host:HTMLElement,restore?:(cancel:boolean)=>void,returnTo?:HTMLElement){
    const title=kind==='edit'?taskLabels.edit:this.parent?'新建子任务':taskLabels.create;
    const dialog=this.ui.doc.createElement('dialog');
    dialog.dataset.taskWindow=kind;
    dialog.setAttribute('aria-label',title);
    dialog.innerHTML='<div class="to-dialog-heading"><strong>'+title+'</strong>'+closeIcon('dismiss-task')+'</div>';
    host.append(dialog);
    const notice=this.get('[data-todo-notice]');
    this.notice();
    dialog.firstElementChild!.append(notice);
    dialog.append(form);
    const release=showTaskWindow(dialog,focus,()=>this.dismissTask(),()=>this.writing,returnTo);
    this.taskWindow={dialog,close:cancel=>{
      this.el.append(notice);
      this.notice();
      restore?.(cancel);
      release();
    }};
  }
  private async showBranches(tree:ProjectTree,start:number,reveal?:string){
    const state=this.state!,work=this.activeWork!,seq=this.sequence;
    const current=()=>!this.closed&&seq===this.sequence;
    const page=branchPage(tree,this.expanded,start,reveal);
    const rows=new Map(this.rows.map(t=>[t.id,t]));
    const ids=Array.from(page.levels.keys());
    const missing=ids.filter(id=>!rows.has(id));
    for(const task of await readTreeRows(this.api.kernel,state,work,tree,missing,current))rows.set(task.id,task);
    if(!current())return;
    this.tree=tree;
    this.branches=page;
    this.rows=ids.map(id=>rows.get(id)!);
    this.renderRows();
  }
  private async flipBranch(task:NativeTodo){
    this.guardSearch();
    if(!this.tree||!this.branches)return;
    if(this.parent)throw Error('请先添加或取消正在输入的子任务。');
    const results=this.get('[data-results]'),top=results.scrollTop;
    // The last row can have all its children on the next page.
    const last=this.rows.length===treePageSize&&this.rows.at(-1)===task;
    const wasOpen=this.expanded.delete(task.id);
    if(!wasOpen)this.expanded.add(task.id);
    const advance=last&&!wasOpen;
    try{await this.showBranches(this.tree,this.branches.start+(advance?treePageSize:0));}
    catch(error){
      if(wasOpen)this.expanded.add(task.id);else this.expanded.delete(task.id);
      throw error;
    }
    if(advance){
      results.querySelector<HTMLElement>('[data-to=branch-up]')?.focus();
      return;
    }
    results.scrollTop=top;
    results.querySelector<HTMLElement>('[data-id="'+task.id+'"] [data-to=fold]')?.focus({preventScroll:true});
  }
  private async moveBranch(task:NativeTodo,target:NativeTodo|null|'left'|'right'){
    const tree=this.tree,work=this.activeWork;
    if(!tree||!work||this.closed||this.parent||!this.rows.includes(task))return;
    this.guardSearch();
    if(typeof target==='string'){
      const id=branchTarget(tree,task.id,target==='left');
      if(id===undefined)throw Error(target==='left'?'已在顶层。':'上方没有可作为父任务的同级任务。');
      target=id?(this.rows.find(t=>t.id===id)??(await readTreeRows(this.api.kernel,this.state!,work,tree,[id],()=>!this.closed))[0]):null;
    }
    if(this.closed)return;
    for(let id=target?.id;id;id=tree.nodes.get(id)?.parentId){
      if(id===task.id)throw Error('不能把任务移到自己的子任务下。');
    }
    if(this.group)await this.verifyGroupWork(work,this.group);
    if(this.closed)return;
    try{await this.api.reparent(task,target,work);}
    catch(error){await this.load(false).catch(()=>{});throw error;}
    this.undo=undefined;
    try{await this.load(false,task.id);}
    catch{throw Error('层级已调整，请刷新列表查看。');}
    if(this.closed)return;
    this.get('[data-id="'+task.id+'"] .to-task')?.focus();
    this.notice(target?'已移到「'+target.title.slice(0,32)+'」下':'已移到顶层');
  }
  private async load(first=true,reveal?:string){
    // A status edit keeps the old rows visible until the replacement page
    // is ready. Their action targets are invalidated immediately in readPage.
    const keep=!first&&!this.seed.compose&&!this.closed;
    const results=keep?this.get('[data-results]'):undefined;
    const active=this.ui.doc.activeElement as HTMLElement|null;
    const prior=active&&results?.contains(active)?active.closest<HTMLElement>('article[data-id]'):null;
    const neighbor=prior?.nextElementSibling??prior?.previousElementSibling;
    const ids=prior?[prior.dataset.id,neighbor?.getAttribute('data-id')]:[];
    const pending=this.readPage(first,reveal),seq=this.sequence;
    try{
      await pending;
      if(seq!==this.sequence||!results||this.closed||!prior||this.ui.doc.activeElement!==this.ui.doc.body)return;
      for(const id of ids){
        if(!validId(id))continue;
        const row=results.querySelector<HTMLElement>('article[data-id="'+id+'"]');
        const target=row?.querySelector<HTMLElement>(active?.dataset.to==='toggle'?'[data-to=toggle]':'.to-task');
        if(target){target.focus({preventScroll:true});break;}
      }
    }catch(error){
      if(seq===this.sequence&&results&&!this.closed){
        results.replaceChildren();this.clearCounts();
      }
      throw error;
    }
  }
  private async readPage(first:boolean,reveal?:string){
    if(this.closed) return;
    this.closeTags?.();
    if(!this.seed.compose){
      // A failed read must not leave the previous scope's save controls active.
      if(this.shortcuts&&this.shortcuts.area!==this.filterArea())this.releaseShortcuts();
      this.tabs();
    }
    if(this.ui.host&&!this.seed.compose){
      const section=this.view==='inbox'?'inbox':'tasks';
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
    const start=first?0:this.branches?.start??0;
    const results=this.get('[data-results]');
    const left=results?.scrollLeft,top=first?0:results?.scrollTop;
    const scroll=!first&&this.inBoard?Array.from(results.querySelectorAll('[data-cards]'),el=>el.scrollTop):[];
    if(first||!this.inBoard)this.board=this.boardUndo=undefined;
    this.clearDrag?.();this.clearInboxDrag?.();
    this.closeWindow();
    this.tree=this.branches=undefined;
    this.rows=[];
    this.next=undefined;
    if(!this.seed.compose){
      this.documentPicker?.dispose();this.documentPicker=undefined;
      if(first){
        this.clearCounts();
        this.get('[data-results]').replaceChildren();
      }
    }
    const state=await this.api.read();
    if(this.closed || seq!==this.sequence) return;
    this.state=state;
    if(this.assignmentUndo&&state.items[this.assignmentUndo.id]?.workId!==this.assignmentUndo.workId)
      this.notice('任务归属已变化，无法撤销分配。');
    const last=this.undo?.task;
    if(last?.undoRepeat&&!sameOccurrence(state.items[last.id],last.undoRepeat.after))this.undo=undefined;
    if(!this.workspace)this.refreshCategories(state);
    if(first) this.stack=[undefined];
    if(!state.inbox && !this.notebooks.length) this.notebooks=await this.api.kernel.notebooks();
    if(this.closed) return;
    const work=this.activeWork;
    if(work && !this.workName){
      this.workName=this.works?.get(work) ||
        (await this.ui.works(work).catch(()=>[])).find(w=>w.id===work&&!w.unavailable)?.title ||
        '项目暂不可用';
    }
    if(this.closed) return;
    this.assignmentControls();
    this.preview();
    if(this.seed.compose)return;
    this.tabs();
    this.calendar();
    this.filters();
    if(!this.get('[data-settings]').hidden) this.renderSettings();
    if(this.workspace){
      const current=()=>!this.closed&&seq===this.sequence;
      await this.readWorkspace(state,first,current,reveal);
      if(!current())return;
      this.renderRows();
      if(!first){
        results.scrollLeft=left;
        results.scrollTop=top;
        results.querySelectorAll('[data-cards]').forEach((el,i)=>el.scrollTop=scroll[i]??0);
      }
      return;
    }
    if(work&&this.view==='all'&&this.keyword===undefined&&!this.scopeFilter&&!this.period&&!this.flagged&&
       !this.hasReminder&&!this.repeating&&this.category===undefined&&(!this.group||this.group.works.has(work))){
      const tree=await readProjectTree(this.api.kernel,state,work,()=>!this.closed&&seq===this.sequence);
      if(this.closed||seq!==this.sequence)return;
      for(const id of this.expanded)if(!tree.nodes.has(id))this.expanded.delete(id);
      await this.showBranches(tree,start,reveal);
      if(!first)results.scrollTop=top;
      return;
    }
    const page=await this.api.page(state,this.view,work,this.stack.at(-1),this.keyword,
      {important:this.flagged,hasReminder:this.hasReminder,repeating:this.repeating,period:this.period,source:this.scopeFilter,category:this.category,group:this.group,day:this.view==='later'?this.planDay:undefined},
      ()=>!this.closed&&seq===this.sequence);
    if(this.closed || seq!==this.sequence) return;
    this.rows=page.rows;
    this.next=page.next;
    this.renderRows();
    if(!first)results.scrollTop=top;
  }
  private browseFilter():BrowseFilter{
    return {view:this.view,board:this.inBoard,plan:this.layout==='plan',unassigned:this.unassigned,
      status:this.status,
      group:this.group,category:this.category,search:this.keyword||undefined,important:this.flagged,
      hasReminder:this.hasReminder,repeating:this.repeating,period:this.period,
      source:this.scopeFilter||undefined,day:this.view==='later'?this.planDay:undefined};
  }
  private async readWorkspace(state:TodoState,first:boolean,current:()=>boolean,reveal?:string,retry=true):Promise<void>{
    const filter=this.browseFilter(),source=taskSources(state,filter);
    let index=this.index;
    if(!index||index.key!==source.key){
      index=source.possible?await TaskIndex.read(this.api.kernel,state,filter,source,current):new TaskIndex(source.key);
      if(!current())return;
      this.index=source.possible&&index.cacheable&&!this.dirty?index:undefined;
    }
    const result=index.project(state,filter);
    this.total=result.total;
    this.counts=result.counts;
    this.tagCounts=result.tags;
    this.projectTotals=result.projects;
    const names=sortedTags(source.tags);
    if(names.length!==this.suggestions.length||names.some((n,i)=>this.suggestions[i]!==n)){
      this.suggestions=names;
      this.updateSuggestions(names);
    }
    let ids:string[];
    if(this.inBoard){
      this.board??=new TaskBoard();
      ids=this.board.slice(result,reveal);
    }else{
      const at=reveal?result.list.indexOf(reveal):-1;
      this.listPage=at>=0?Math.floor(at/48):first?0:Math.max(0,Math.min(this.listPage,Math.ceil(result.total/48)-1));
      ids=result.list.slice(this.listPage*48,this.listPage*48+48);
    }
    const rows=await readVisible(this.api.kernel,state,ids,filter);
    if(!current())return;
    if(rows.length!==ids.length||this.status==='all'&&!index.matchesStatus(rows)){
      // A native edit landed between the index and page reads. Never put the
      // remaining rows into the missing card's lane.
      this.index=undefined;
      if(retry)return this.readWorkspace(state,first,current,reveal,false);
      throw Error('任务已变化，请刷新后再试。');
    }
    this.rows=rows;
  }
  private listTitle(){
    if(this.view==='inbox')return taskLabels.inbox;
    const scope=this.activeWork?(this.workName||this.works?.get(this.activeWork)):this.group&&(this.group.works.get(this.group.workId??'')||this.group.name||'未分组');
    return scope?scope+' · '+taskLabels.tasks:this.activeWork?taskLabels.work:taskLabels.tasks;
  }
  private get backLabel(){return '返回'+(this.view==='inbox'?taskLabels.inbox:taskLabels.tasks);}
  private tabs(){
    const heading=this.get('[data-heading]'),title=this.listTitle();
    heading.title=title;
    heading.textContent=this.layout&&this.group?taskLabels.tasks:title;
    this.el.setAttribute('aria-label',title);
    if(this.workspace){
      const inbox=this.view==='inbox';
      this.get('[data-main] nav').hidden=inbox||this.view==='all'&&(this.layout==='board'||this.layout==='plan');
      this.el.toggleAttribute('data-board',this.inBoard);
      this.el.toggleAttribute('data-history',this.status==='done'&&!inbox);
      this.get('[data-layout-switch]').hidden=inbox||!this.layout;
      this.get('[data-view-count]').hidden=!inbox;
      this.get('[data-task-status]').hidden=inbox;
      for(const b of this.el.querySelectorAll<HTMLElement>('[data-task-status] button'))
        b.setAttribute('aria-pressed',String(b.dataset.status===this.status));
      const project=this.get('[data-task-project-filter]');
      project.hidden=inbox||this.get('[data-main]').hidden;
      const group=this.group,work=group?.workId&&group.works.get(group.workId);
      const label=work||(group?(group.name?'分组 · '+group.name:'未分组'):this.unassigned?'收集箱（未分配）':'全部项目');
      project.textContent=label;
      project.title='按项目筛选任务 · '+(work?(group?.name||'未分组')+' / ':'')+label;
      project.setAttribute('aria-label',project.title);
      project.classList.toggle('to-selected',!!group||this.unassigned);
      for(const b of this.el.querySelectorAll<HTMLElement>('[data-layout]'))
        b.setAttribute('aria-pressed',String(b.dataset.layout===this.layout));
    }
    this.get('[data-to=work]').hidden=!!this.activeWork || !this.seed.workId;
    this.get('[data-main]').dataset.view=this.view;
    this.get('[data-view-title]').textContent=labels[this.view];
    // Keep focus on the selected view, including across background refreshes.
    for(const tab of this.el.querySelectorAll<HTMLElement>('[data-tab]')){
      tab.setAttribute('aria-pressed',String(tab.dataset.tab===this.view));
    }
    this.get('[data-tab=inbox] span:last-child').textContent=this.activeWork?'‹ 收集箱':labels.inbox;
  }
  private filterArea(){
    return this.view==='inbox'?'inbox':this.unassigned?'unassigned':this.activeWork?'work:'+this.activeWork:this.group?.workId?'work:'+this.group.workId:this.group?'group:'+this.group.name:'tasks';
  }
  private releaseShortcuts(){
    this.shortcuts?.dispose();this.shortcuts=undefined;
  }
  private filters(){
    const box=this.get('[data-filters]'),btn=this.get('[data-to=filter]');
    if(this.workspace){
      const tag=this.get('[data-tag-filter]');
      tag.textContent=this.category===undefined?'全部标签':this.category?'#'+this.category:'无标签';
      tag.title='按标签筛选任务 · '+tag.textContent;
      tag.setAttribute('aria-label',tag.title);
      tag.classList.toggle('to-selected',this.category!==undefined);
      this.get('[data-to=clear-scope]').hidden=!this.hasWorkspaceFilter;
    }else{
    const picker=this.get<HTMLSelectElement>('[data-category-filter]');
    picker.hidden=!this.categories.length && this.category===undefined;
    if(!picker.hidden){
      if(!picker.childElementCount)fillCategoryFilter(picker,this.categories,this.category,this.tagCounts,this.ui.taskColors);
      picker.value=this.category??'*';
      picker.title=picker.selectedOptions[0].textContent || '';
      picker.classList.toggle('to-selected',this.category!==undefined);
    }else picker.replaceChildren();
    const noMatch=this.get('[data-no-tag-matches]');
    noMatch.hidden=this.category===undefined||!!this.tagCounts.get(this.category)||!this.category&&!this.activeWork&&!this.group;
    if(!noMatch.hidden){
      const scope=this.listTitle();
      noMatch.querySelector('span')!.textContent='「'+scope+'」中没有'+(this.category?'带 #'+this.category+' 的':'无标签')+'任务';
    }
    }
    const active=!!(this.scopeFilter || this.period || this.flagged || this.hasReminder || this.repeating || !this.workspace&&this.category!==undefined);
    btn.setAttribute('aria-expanded',String(this.filterOpen));
    btn.setAttribute('aria-label',active?'已筛选，点此调整':'筛选任务');
    btn.classList.toggle('to-selected',active);
    box.hidden=!this.filterOpen;
    const summary=this.get('[data-filter-summary]');
    const tags=[this.period&&periodLabels[this.period],this.scopeFilter&&(this.scopeFilter===unavailableFilter?'筛选已过期':'指定来源'),
      this.flagged&&'仅重要',this.hasReminder&&'有提醒',this.repeating&&'重复任务'].filter(Boolean);
    summary.hidden=!box.hidden||!tags.length;
    summary.textContent=summary.hidden?'':tags.join(' · ')+'  ›';
    if(box.hidden || !this.state){this.releaseShortcuts();return;}
    if(this.ui.savedFilters){
      const area=this.filterArea();
      if(this.shortcuts?.area!==area){
        this.releaseShortcuts();
        this.shortcuts=new FilterShortcuts(box,this.ui.savedFilters,area);
      }
      this.shortcuts.update(this.filterSnapshot(),this.scopeFilter===unavailableFilter);
    }
    const date=this.get<HTMLSelectElement>('[data-period]');
    date.hidden=this.view!=='all'&&this.view!=='inbox';
    if(!date.hidden){
      if(!date.childElementCount)date.innerHTML='<option value="">日期不限</option>'+
        Object.entries(periodLabels).map(([k,label])=>'<option value="'+k+'">'+label+'</option>').join('');
      date.value=this.period??'';
      const range=this.period&&periodWindow(this.period);
      date.title=this.period==='missed'?'错过计划日期，尚未逾期':this.period==='overdue'?'截止日期早于今天':
        range?range.start+' 至 '+range.end+'，按计划或截止日期筛选':'按计划或截止日期筛选';
    }
    const sources=scopesOf(this.state);
    const choices=[['','全部来源'],['manual','单独收集'],...sources.map(s=>[sourceKey(s),(s.kind==='document'?'文档 · ':'笔记本 · ')+s.title])];
    if(!choices.some(([key])=>key===this.scopeFilter))choices.push([this.scopeFilter,this.scopeFilter===unavailableFilter?'筛选已过期':'原来源已移除']);
    this.get('[data-origin]').innerHTML=choices.map(([key,label])=>
      '<option value="'+esc(key)+'" '+(this.scopeFilter===key?'selected':'')+'>'+esc(label)+'</option>').join('');
    this.get<HTMLInputElement>('[data-flag]').checked=this.flagged;
    this.get<HTMLInputElement>('[data-has-reminder]').checked=this.hasReminder;
    this.get<HTMLInputElement>('[data-repeating]').checked=this.repeating;
    this.get<HTMLButtonElement>('[data-to=reset-filter]').disabled=!active&&!this.keyword&&!(this.view==='later'&&this.planDay);
  }
  private calendar(){
    const box=this.get('[data-week]');
    box.hidden=this.view!=='later';
    if(box.hidden){box.replaceChildren();return;}
    const today=todayKey();
    if(this.planDay && this.planDay<=today){
      this.planDay=undefined;
      this.filterOpen=true;this.scopeFilter=unavailableFilter;
    }
    const start=dayOffset(1+this.week*7,today);
    const days=Array.from({length:7},(_,i)=>dayOffset(i,start));
    const label=(day:string)=>day.slice(5).replace('-','/');
    const selected=this.planDay;
    const focused=this.ui.doc.activeElement;
    const buttonIndex=box.contains(focused)?[...box.querySelectorAll('button')].findIndex(b=>b===focused):-1;
    box.innerHTML='<div class="to-line"><strong class="to-spacer">'+(selected?selected+' 的任务':label(start)+' – '+label(days[6]))+'</strong>'+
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
    if(this.workspace||this.parent||this.activeWork)return;
    return this.view==='later'?this.planDay:undefined;
  }
  private workLabel(id:string){
    return this.group?.works.get(id) || this.works?.get(id) || (id===this.seed.workId && this.workName) || (this.works?'项目暂不可用':'已分配');
  }
  private workOptions(current:string,works=this.works){
    let html='';
    if(!works)return html;
    for(const [id,title] of works){
      if(validId(id)&&(!this.hiddenWorks?.has(id)||id===current))html+='<option value="'+id+'">'+esc(title)+'</option>';
    }
    if(validId(current) && !works.has(current))html+='<option disabled value="'+current+'">原项目暂不可用</option>';
    return html;
  }
  private assignmentControls(){
    const select=this.get<HTMLSelectElement>('[data-add-work]');
    const trigger=this.get<HTMLButtonElement>('[data-to=assign]');
    const id=this.assignment;
    if(this.workspace&&this.get('[data-add]').hidden)return;
    const works=this.draftGroup?.choices??this.draftGroup?.works??this.works;
    trigger.hidden=!!works;
    select.hidden=!works;
    if(!works){
      trigger.textContent=id?this.workLabel(id):taskLabels.unassigned;
      trigger.setAttribute('aria-label','新任务归属，'+trigger.textContent);
      return;
    }
    if(!select.childElementCount){
      select.innerHTML='<option value="">'+taskLabels.unassigned+'</option>'+this.workOptions(id||'',works);
    }
    select.value=id||'';
    select.title=select.selectedOptions[0]?.textContent || '';
  }
  private async readWorks(){
    if(!this.works){
      const rows=await this.ui.works();
      if(this.closed)return;
      this.hiddenWorks=new Set(rows.filter(w=>w.completed).map(w=>w.id));
      this.works=new Map(rows.filter(w=>!w.unavailable && validId(w.id)).map(w=>[w.id,w.title]));
      this.assignmentControls();
      for(const label of this.el.querySelectorAll<HTMLElement>('[data-item-work]')){
        label.textContent=this.workLabel(label.dataset.itemWork!);
      }
    }
  }
  private canAssignInbox(){
    return !this.closed&&this.view==='inbox'&&!this.selecting&&!this.job&&!this.taskWindow&&!this.toolsBusy&&
      !this.shortcuts?.editing&&!this.unconfirmed&&!this.get('[data-main]').hidden;
  }
  // Use one transient picker for the clicked row, never a project list per task.
  private async pickInboxProject(trigger:HTMLButtonElement,task:NativeTodo){
    await this.readWorks();
    if(this.closed||!this.el.contains(trigger)||this.view!=='inbox')return;
    if(!this.works?.size||this.hiddenWorks?.size===this.works.size){this.notice('暂无可用项目，请先新建项目。');return;}
    const picker=this.ui.doc.createElement('select');
    picker.setAttribute('data-inbox-picker','');
    picker.setAttribute('aria-label','为「'+task.title+'」选择项目');
    picker.innerHTML='<option value="" disabled selected>分配项目</option>'+this.workOptions('');
    const close=()=>{
      // Detaching a focused select synchronously fires focusout in Chromium.
      picker.onchange=null;
      picker.removeEventListener('focusout',outside);
      picker.remove();trigger.hidden=false;
    };
    const outside=(event:FocusEvent)=>{
      if(!picker.contains(event.relatedTarget as Node|null))close();
    };
    picker.onchange=()=>{
      const workId=picker.value;
      close();
      if(this.el.contains(trigger)&&this.canAssignInbox()&&this.works?.has(workId))
        this.run(()=>this.assignInbox(task,workId),true);
    };
    // With appearance:base-select the browser focuses the selected option.
    // Only a focus change outside the whole control dismisses the picker.
    picker.addEventListener('focusout',outside);
    // Chromium can consume keydown in the picker and deliver only keyup.
    picker.onkeydown=picker.onkeyup=event=>{
      if(event.key==='Escape'){
        event.preventDefault();event.stopPropagation();
        close();trigger.focus();
      }
    };
    trigger.hidden=true;
    trigger.after(picker);
    this.openWorkPicker(picker);
  }
  private async assignInbox(task:NativeTodo,workId:string){
    const state=this.state;
    if(!state||this.view!=='inbox'||!validId(workId)||state.items[task.id]?.workId||!this.rows.includes(task))return;
    const destination=(await this.ui.works(workId)).find(w=>w.id===workId&&!w.unavailable);
    if(this.closed)return;
    if(!destination)throw Error('项目暂不可用，请刷新后重新选择。');
    // The normal batch operation checks both the original native task and
    // the latest owner under the journal lock. It never rewrites the block.
    const result=await this.api.batch([task],state,{kind:'work',workId});
    if(this.closed)return;
    const saved=result.items[task.id];
    this.undo=undefined;
    await this.load(false);
    if(!this.rows.length&&this.stack.length>1){this.stack.pop();await this.load(false);}
    if(this.closed)return;
    if(this.state?.items[task.id]?.workId!==workId)return this.notice('任务归属已变化，无法撤销分配。');
    this.notice('已分配到「'+destination.title+'」 ');
    this.assignmentUndo={id:task.id,workId};
    const undo=this.ui.doc.createElement('button');
    undo.type='button';undo.dataset.to='undo-assign';undo.textContent='撤销';
    undo.onclick=event=>{
      event.stopPropagation();
      if(!this.canAssignInbox()||!this.el.contains(undo))return;
      this.run(async()=>{
        // Recheck the assignment. Never undo through newly added dependencies.
        try{await this.api.reschedule(task,saved,{...saved,workId:undefined});}
        catch(error){
          if(error instanceof PendingProjectMove)throw Error('撤销会解除 '+error.impact+'，请在编辑任务时确认是否移回收集箱。');
          throw error;
        }
        await this.load(false);
        if(!this.closed)this.notice('已移回收集箱。');
      },true);
    };
    this.get('[data-todo-notice]').append(undo);
  }
  private async chooseAssignment(){
    const active=this.taskWindow;
    try{await this.readWorks();}
    catch{
      if(this.closed||this.taskWindow!==active)return;
      this.notice('暂时无法读取项目，请稍后重试。');
      if(this.assignment)this.get('[data-todo-notice]').insertAdjacentHTML('beforeend',button('unassign','改为未分配'));
      return;
    }
    if(this.closed||this.taskWindow!==active)return;
    if(!this.works?.size)this.notice('没有可用的项目。可先添加到收集箱。');
    this.openWorkPicker(this.get<HTMLSelectElement>('[data-add-work]'));
  }
  private openWorkPicker(field:HTMLSelectElement){
    field.focus();
    // Native pickers require a recent user activation, which may expire on slow hosts.
    try{field.showPicker?.();}catch{/* The focused select stays usable. */}
  }
  private closeMore?:()=>void;
  private moreMenu(trigger:HTMLElement){
    if(this.closeMore){this.closeMore();return;}
    const box=this.get('[data-task-more]');
    box.setAttribute('popover','manual');
    box.hidden=false;box.showPopover?.();
    trigger.setAttribute('aria-expanded','true');
    const close=()=>{
      box.hidden=true;box.removeAttribute('popover');box.removeAttribute('style');
      trigger.setAttribute('aria-expanded','false');
      box.onkeydown=null;box.removeEventListener('focusout',blur);
      this.closeMore=undefined;release();
    };
    const release=positionMenu(trigger,box,close,170,180);
    this.closeMore=close;
    box.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();trigger.focus();}};
    const blur=(e:FocusEvent)=>{if(e.relatedTarget&&e.relatedTarget!==trigger&&!box.contains(e.relatedTarget as Node))close();};
    box.addEventListener('focusout',blur);
    box.querySelector('button')?.focus({preventScroll:true});
  }
  private chooseProject(id?:string,unassigned=false){
    const group=this.seed.selectScope?this.seed.selectScope(id,unassigned):id&&this.works?.has(id)?
      {name:'',workId:id,works:new Map([[id,this.works.get(id)!]])}:undefined;
    if(group===false||id&&!group)throw Error('该项目暂不可用，请刷新后重试。');
    this.taskScope=group;
    this.unassigned=unassigned;
    this.undo=undefined;
  }
  private newTask(){
    if(this.taskWindow||!this.workspace)return;
    this.guardSearch();
    const form=this.get<HTMLFormElement>('[data-add]');
    const schedule=this.get('[data-add-schedule]'),notes=this.get('[data-add-note]');
    form.hidden=false;
    if(!schedule.childElementCount){
      schedule.innerHTML=addSchedule();
      notes.innerHTML=createNote();
      schedule.hidden=notes.hidden=false;
      bindTimeFields(form);
    }
    this.clearTitleError();
    this.assignmentControls();
    this.preview();
    const trigger=this.get('[data-to=new-task]');
    this.showWindow('add',form,this.title,this.el,()=>{
      form.hidden=true;
      this.el.append(form);
      this.clearTitleError();
      this.draftIndicator();
    },trigger);
  }
  private draftIndicator(){
    if(!this.workspace)return;
    const trigger=this.get('[data-to=new-task]'),pending=this.hasTaskDraft();
    trigger.toggleAttribute('data-draft',pending);
    trigger.title=pending?'继续编辑新任务草稿':taskLabels.create;
  }
  private targetHint(){
    if(!this.workspace||!this.state||this.get('[data-add]').hidden)return;
    const hint=this.get('[data-add-target]'),target=this.assignment?this.workLabel(this.assignment):taskLabels.inbox;
    const form=this.get<HTMLFormElement>('[data-add]');
    const parsed=this.literal?{title:this.title.value}:parseTodoInput(this.title.value);
    let outside=false;
    try{
      const slot=readSchedule(form);
      outside=!matchesDraft(this.browseFilter(),{...slot,...timeFieldValues(form),category:categoryName(this.draftCategory.value),
        important:this.draftStar.checked,workId:this.assignment},parsed.title,this.state);
    }catch{/* Invalid dates and labels get a specific error on submission. */}
    const text='将添加到「'+target+'」'+(outside?'，当前筛选未显示':'');
    hint.toggleAttribute('data-outside',outside);
    if(hint.textContent!==text)hint.textContent=text;
  }
  private clearTitleError(){
    this.title.removeAttribute('aria-invalid');
    this.get('[data-title-error]').hidden=true;
  }
  // Use the very same inputs for quick entry and the floating form. A small,
  // inert placeholder keeps the list at its original position while editing.
  private compose(parent?:NativeTodo){
    if(this.taskWindow||this.unconfirmed)return;
    const form=this.get<HTMLFormElement>('[data-add]');
    const schedule=this.get('[data-add-schedule]'),notes=this.get('[data-add-note]');
    const submit=this.get<HTMLButtonElement>('.to-submit');
    const line=this.get('[data-add] > .to-line'),trigger=this.get('[data-to=schedule]');
    const label=this.get('[data-add] > .to-label'),footer=this.get('[data-add] > footer');
    const destination=form.querySelector<HTMLSelectElement>('[data-destination]');
    const title=this.title,star=this.draftStar,category=this.draftCategory;
    // Moving the submit button or hiding the schedule trigger drops native focus.
    const active=this.ui.doc.activeElement;
    const returnTo=active===trigger?trigger:active===submit?submit:parent?undefined:title;
    const draft={title:title.value,important:star.checked,touched:star.hasAttribute('data-touched'),
      category:category.value,categoryTouched:this.categoryTouched,assignment:this.assignment,group:this.draftGroup,
      literal:this.literal,source:this.source,book:destination?.value};
    this.windowTagsChanged=(from,to)=>{if(draft.category===from)draft.category=to??'';};
    const spacer=this.ui.doc.createElement('div');
    spacer.className='to-quick-echo';spacer.inert=true;
    spacer.style.flexBasis=form.getBoundingClientRect().height+'px';
    const echo=spacer.appendChild(this.ui.doc.createElement('div'));
    echo.textContent=title.value||title.placeholder;
    form.before(spacer);
    this.parent=parent;
    form.hidden=false;
    if(parent)category.value=this.state?.items[parent.id]?.category??'';
    this.clearTitleError();
    trigger.hidden=true;
    schedule.hidden=notes.hidden=label.hidden=footer.hidden=false;
    schedule.innerHTML=addSchedule();
    notes.innerHTML=createNote();
    submit.removeAttribute('aria-haspopup');submit.dataset.taskSubmit='';
    submit.setAttribute('aria-label','添加');submit.title='添加';
    footer.append(submit);
    bindTimeFields(form);
    this.preview();
    this.showWindow('add',form,title,this.el,restore=>{
      spacer.replaceWith(form);
      form.hidden=this.keyword!==undefined;delete submit.dataset.taskSubmit;
      line.append(submit);
      trigger.hidden=false;
      schedule.hidden=notes.hidden=label.hidden=footer.hidden=true;
      schedule.replaceChildren();notes.replaceChildren();
      this.clearTitleError();
      this.parent=undefined;
      if(restore&&!this.unconfirmed){
        title.value=draft.title;this.literal=draft.literal;this.source=draft.source;
        star.checked=draft.important;star.toggleAttribute('data-touched',draft.touched);
        category.value=draft.category;this.categoryTouched=draft.categoryTouched;
        this.setDraftGroup(draft.group);this.assignment=draft.assignment;this.assignmentControls();
        if(destination)destination.value=draft.book??'';
      }
      if(!this.closed)this.preview();
    },returnTo);
  }
  private quickButton(){
    if(this.seed.compose||this.workspace)return;
    const submit=this.get<HTMLButtonElement>('.to-submit');
    const quick=!!this.title.value.trim()||!this.get('[data-add-schedule]').hidden;
    if(submit.classList.contains('to-submit-expanded')===quick)return;
    submit.classList.toggle('to-submit-expanded',quick);
    submit.innerHTML=quick?'添加':plusIcon;
    submit.title=quick?'添加':taskLabels.create;
    submit.setAttribute('aria-label',submit.title);
    if(quick)submit.removeAttribute('aria-haspopup');else submit.setAttribute('aria-haspopup','dialog');
  }
  private chooseDate(form:HTMLFormElement,action:'due-today'|'due-tomorrow'|'due-clear'){
    const day=form.querySelector<HTMLInputElement>('[name=day]')!;
    const end=form.querySelector<HTMLInputElement>('[name=endDay]')!;
    const next=action==='due-clear'?'':dayOffset(action==='due-today'?0:1);
    if(next&&day.value&&end.value>=day.value)end.value=shiftEndDay({due:day.value,endDay:end.value},next)!;
    day.value=next;
    touchScheduleInput(day);
    if(form.hasAttribute('data-edit'))form.setAttribute('data-edited','');
    if(action==='due-clear'){
      for(const field of form.querySelectorAll<HTMLInputElement>('[name=endDay],[name=clock],[name=endTime]')){
        field.value='';field.dataset.touched='';
      }
      form.querySelector<HTMLElement>('[data-midnight]')!.hidden=true;
    }
    refreshTimeFields(form);
    if(form.hasAttribute('data-add'))this.targetHint();
  }
  private preview(){
    this.quickButton();
    const raw=this.title.value;
    if(this.workspace&&this.get('[data-add]').hidden){this.draftIndicator();return;}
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
      if(syncScheduleInputs(schedule,due))refreshTimeFields(this.get('[data-add]'));
    }
    if(schedule.hidden && this.defaultDay() && !parsed.due && !this.literal)hints.push(button('literal','计划 · '+dateText(this.defaultDay()!)+' ×'));
    if(parsed.due || parsed.important){
      // The visible fields can be manually overridden. Don't repeat stale
      // date or priority hints when showing the parsed title.
      const text=[parsed.due && schedule.hidden && dateText(parsed.due),parsed.important && star.checked && '重要'].filter(Boolean).join(' · ');
      const label=this.literal?'识别日期与重要标记':(text||'名称「'+esc(parsed.title)+'」')+' ×';
      hints.push(button('literal',label,'title="切换原样保存与自动识别"'));
    }
    preview.innerHTML=hints.join('');
    preview.hidden=!hints.length;
    this.targetHint();
    const location=this.get('[data-location]');
    const parent=this.get('[data-parent-work]');
    this.get('[data-assign-controls]').hidden=!!this.parent;
    if(!this.workspace&&!this.layout&&this.taskScope){
      this.get('[data-assign-controls] span').textContent=this.draftGroup!==this.group?
        (this.draftGroup?.name??'收集箱')||'未分组':'所属项目';
    }
    parent.hidden=!this.parent;
    location.hidden=!this.state || !!this.parent || (!this.seed.compose && schedule.hidden && !this.state.inbox && !raw.trim());
    if(this.parent){
      const owner=this.state?.items[this.parent.id]?.workId;
      parent.textContent='写入父任务下方 · '+(owner?this.workLabel(owner):'未分配项目');
    }else if(this.state?.inbox&&this.workspace){
      location.hidden=true;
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
    this.closeWindow();
    this.parent=undefined;
    if(this.dirty)this.requestRefresh();
    this.source=undefined;
    this.categoryTouched=false;
    this.draftCategory.value='';
    this.title.value='';
    if(this.workspace){
      this.assignment=undefined;
      this.get('[data-add-work]').replaceChildren();
      const schedule=this.get('[data-add-schedule]');
      schedule.hidden=true;schedule.replaceChildren();
      this.get('[data-add-note]').replaceChildren();
    }else{
      this.setDraftGroup(this.group);
      this.assignment=this.activeWork;
      this.assignmentControls();
    }
    this.literal=false;
    this.draftStar.checked=false;
    delete this.draftStar.dataset.touched;
    if(this.draftNote)this.draftNote.value='';
    if(this.seed.compose){
      this.get('[data-add-schedule]').innerHTML=addSchedule();bindTimeFields(this.get('[data-add]'));
      this.preview();
    }else{
      this.title.placeholder='任务名称，例如「明天下午3点联系供应商」';
      this.clearTitleError();this.preview();
    }
  }
  private checkEdited(){
    if(this.documentPicker?.dirty||this.el.querySelector('[data-edit][data-edited]'))throw Error('请先保存或取消正在编辑的任务。');
  }
  private async add(){
    this.checkEdited();
    const raw=this.title.value.trim();
    if(!this.state) throw Error('请先刷新任务。');
    const parsed=this.literal?{title:raw}:parseTodoInput(raw);
    const slot:TodoSchedule=this.get('[data-add-schedule]').hidden
      ? {due:parsed.due || (!this.literal ? this.defaultDay() : undefined)}
      : readSchedule(this.get<HTMLFormElement>('[data-add]'));
    const timing=this.get('[data-add-schedule]').hidden?{deadline:''}:this.readTiming(this.get('[data-add]'),slot);
    const category=categoryName(this.draftCategory.value);
    const important=this.draftStar.checked;
    const note=this.draftNote?.value.trim();
    const workId=this.parent?this.state.items[this.parent.id]?.workId:this.assignment;
    if(this.unconfirmed) return;
    const destination=this.el.querySelector<HTMLSelectElement>('[data-destination]');
    const notebook=destination?.value;
    if(!this.parent && !this.state.inbox && !this.state.pendingInbox && !notebook){
      void this.job?.then(()=>{if(!this.closed)destination?.focus();});
      throw Error(destination?'请先选择存放收集箱的笔记本。':'请先打开一个笔记本，再刷新任务。');
    }
    const group=workId?(this.parent?this.taskScope:this.draftGroup):undefined;
    let project=workId?group?.works.get(workId)||this.workLabel(workId):undefined;
    if(group){
      await this.verifyGroupWork(workId,group);
      if(this.closed)return;
    }else if(workId && !this.parent){
      const owner=(await this.ui.works(workId)).find(w=>w.id===workId&&!w.unavailable);
      if(this.closed)return;
      if(!owner){
        this.clearWorks();
        this.assignmentControls();
        throw Error('所选项目暂不可用，未添加任务。请重新选择归属。');
      }
      project=owner.title||project;
    }
    let result:Awaited<ReturnType<TodoService['add']>>;
    try {
      result=await this.api.add({title:parsed.title,notebook,
        source:this.source,parent:this.parent,parentCurrent:this.parent?()=>!this.closed:undefined,fields:{...slot,...timing,important,note,workId,category:category||undefined}});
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
    const receipt=taskReceipt(project,category);
    if(this.seed.compose&&!warning){
      const {doc,name,openBlock}=this.ui;
      void this.dispose();
      queueMicrotask(()=>showTaskReceipt(doc,name,receipt,task.id,openBlock));
      return;
    }
    if(this.parent&&this.tree)this.expanded.add(this.parent.id);
    this.resetInput();
    let info=warning;
    if(!this.seed.compose){
      // Refresh counts and the current page, preserving every browse filter.
      // The receipt opens the native item even when the list excludes it.
      try{await this.load(false);}
      catch{info??=receipt+' · 列表刷新失败。请刷新查看，无需再次添加。';}
    }
    if(this.closed)return;
    const visible=validId(task.id)&&this.el.querySelector('article[data-id="'+task.id+'"]');
    if(visible)visible.setAttribute('data-revealed','');
    const outside=this.workspace&&!visible&&!info&&matchesDraft(this.browseFilter(),
      {...slot,...timing,important,category,workId},task.title,this.state!);
    this.notice(info||receipt+(visible?'':outside?'，在其他页':'，当前筛选未显示'));
    const view=appendTaskView(this.get('[data-todo-notice]'),task.id,this.viewCreated);
    if(view)view.dataset.to='view-added';
    if(!this.workspace&&this.keyword===undefined)this.title.focus({preventScroll:true});
  }

  private clearCounts(){
    this.get('[data-view-count]').textContent='';
    for(const count of this.el.querySelectorAll('[data-task-status] small'))count.textContent='';
  }
  private get hasWorkspaceFilter(){
    return !!(this.keyword||this.flagged||this.hasReminder||this.repeating||this.period||this.scopeFilter||
      this.category!==undefined||this.group||this.unassigned||this.view!=='all'&&this.view!=='inbox');
  }
  private emptyResults(hint:string){
    if(!this.workspace)return '<p class="to-empty">'+viewIcons[this.view]+hint+'</p>';
    const {open,done}=this.counts;
    let next='';
    if(this.status==='open'&&done){
      hint='当前范围的任务已全部完成';
      next=button('status','查看已完成的 '+done+' 项','data-status="done"');
    }else if(this.status==='done'&&open){
      hint='当前范围还没有已完成任务';
      next=button('status','查看未完成任务','data-status="open"');
    }else if(this.hasWorkspaceFilter){
      if(this.scopeFilter!==unavailableFilter)hint='没有符合条件的任务';
      if(this.category!==undefined&&(this.group||this.unassigned))next=button('clear-tag','清除标签');
    }else if(this.view!=='inbox')hint='暂无任务';
    return '<div class="to-empty" data-no-results>'+hint+'<div>'+next+'</div></div>';
  }
  private renderRows(){
    const state=this.state!;
    this.closeWindow();
    const tree=this.tree,page=this.branches;
    // A cursor page contains no total. Only count a complete projection.
    if(this.workspace&&this.view!=='inbox'){
      for(const b of this.el.querySelectorAll<HTMLElement>('[data-task-status] button'))
        b.querySelector('small')!.textContent=String(this.counts[b.dataset.status as TaskStatus]);
    }else this.get('[data-view-count]').textContent=this.workspace?'共 '+this.total+' 项任务':tree?String(tree.unfinished):this.next || this.stack.length>1?'':String(this.rows.length);
    const today=todayKey();
    this.get('[data-to=select]').hidden=!!this.board||this.rows.length<2;
    this.watchFocus(!this.selecting&&!this.get('[data-main]').hidden&&this.rows.some(t=>!t.done));
    const byId=new Map(this.rows.map(t=>[t.id,t]));
    const period=this.period,span=period&&periodWindow(period,today);
    let group='';
    const cards=this.rows.map((t,index)=>{
      const m=state.items[t.id];
      const when=rowTime(m,this.view,today,this.planDay,m&&period&&span?periodDate(m,period,span):undefined);
      const due=when?.value;
      const parent=t.parentId && byId.get(t.parentId);
      const node=tree?.nodes.get(t.id),depth=page?.levels.get(t.id)??0;
      const total=node?.children.length??0;
      const expandable=!!node&&total>node.completed;
      const folded=!this.expanded.has(t.id);
      const fold=expandable&&!this.selecting?button('fold',glyph('M7 4l6 6-6 6'),
        `aria-expanded="${!folded}" aria-label="${folded?'展开':'收起'}子任务 · ${esc(t.title)}"`):'';
      const progress=this.fields.show('tree')&&node&&total?`<small data-progress title="已完成 ${node.completed} 项，共 ${total} 项直接子任务" aria-label="已完成 ${node.completed} 项，共 ${total} 项直接子任务">${node.completed}/${total}</small>`:'';
      const assign=this.view==='inbox'&&!this.selecting&&!m?.workId;
      const drag=assign&&this.clearInboxDrag?'draggable="true" data-inbox-drag':
        node&&this.clearDrag&&!this.selecting?'draggable="true" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="拖到另一项下成为子任务，或拖到顶部移至顶层。Alt + ← 提升一级，Alt + → 缩进一级"':'';
      const up=node?.parentId&&index===0&&!this.selecting?button('branch-up','↑ 上一级','title="回到父任务"'):'';
      const parentLabel=!this.fields.show('tree')||node&&parent&&depth&&depth<5?undefined:
        parent?'子任务 · '+esc(parent.title.slice(0,34)):t.parentId&&'子任务';
      const titles:string[]=[];
      const owner=m?.workId,showWork=this.fields.show('work')&&!this.activeWork&&!this.group?.workId;
      if(showWork&&owner)titles.push(this.workspace&&!this.selecting?
        button('filter-work',esc(this.workLabel(owner)),'data-item-work="'+esc(owner)+'" title="只看此项目"'+projectStyle(owner)):
        '<span data-item-work="'+esc(owner)+'"'+projectStyle(owner)+'>'+esc(this.workLabel(owner))+'</span>');
      else if(showWork&&!owner&&this.workspace&&!this.selecting&&this.view!=='inbox'&&!this.unassigned)
        titles.push(button('filter-work','收集箱','title="只看未分配项目的任务"'));
      if(this.fields.show('category')&&m?.category&&(this.workspace||m.category!==t.title&&
         !(showWork&&owner&&m.category===this.workLabel(owner))))
        titles.push(this.workspace&&!this.selecting?button('filter-tag','#'+esc(m.category),'data-item-category title="只看此标签"'):
          '<span data-item-category>#'+esc(m.category)+'</span>');
      if(parentLabel)titles.push(parentLabel);
      if(t.marker==='/')titles.push('进行中');
      const rules=this.fields.show('rules')&&scheduleRules(m);
      if(rules&&!t.done)titles.push(esc(rules));
      const other=this.fields.show('date')&&secondaryTime(m,when,today);
      if(other){
        const text=rowTimeText(other,today,dateText(other.value.slice(0,10),today),t.done);
        titles.push(!t.done&&other.late?'<span class="to-late">'+text+'</span>':text);
      }
      const day=due?.slice(0,10);
      const label=this.layout==='plan'?m?.due?.slice(0,10)||'待安排':day && (this.view==='today'||this.view==='later' && !this.planDay)
        ?day<today&&this.status==='open'?'已逾期':day===today?'今天':day===dayOffset(1,today)?'明天':dateText(day):'';
      const heading=!this.board && label && label!==group?'<h3 class="to-group">'+label+'</h3>':'';
      group=label;
      const editHint=assign&&this.clearInboxDrag?'点击编辑，拖到项目以分配':'编辑任务';
      const toggleLabel=t.done?taskLabels.reopen:m?.repeat?taskLabels.completeOnce:taskLabels.complete;
      return heading+`<article data-id="${t.id}" ${this.board?'draggable="true"':''} ${node?`data-level="${depth+1}" style="--depth:${Math.min(depth,6)}"`:''}>
        ${up}<div class="to-row"${taskStyle(m)}>${fold}
          ${this.selecting?'<input type="checkbox" data-mark aria-label="选择 '+esc(t.title)+'">':
            button('toggle',t.done?viewIcons.done:t.marker==='/'?'／':'',`role="checkbox" aria-checked="${t.done}" title="${toggleLabel}" aria-label="${this.workspace||!t.done&&m?.repeat?toggleLabel+' · ':''}${esc(t.title)}"`)}
          ${this.workspace?'<div data-card-text>':''}
          <button class="to-task" ${drag} type="button" data-to="${this.selecting?'mark':'edit'}" ${this.selecting?'':'aria-haspopup="dialog" title="'+editHint+'"'} aria-expanded="false">
            <span>${m?.important?'<b aria-label="重要">★</b> ':''}${esc(t.title)}${progress}</span>
            ${this.workspace?'</button>':''}
            ${titles.length?' <small>'+titles.join(' · ')+'</small>':''}
            ${this.fields.show('note')&&m?.note?'<small data-item-note>'+esc(m.note.slice(0,100))+'</small>':''}
          ${this.workspace?'</div>':'</button>'}
          ${this.board?boardGrip+'<div data-card-actions>':''}
          ${this.fields.show('date')&&when?`<time datetime="${when.value}" ${when.range?'data-range':''} class="${!t.done && when.late?'to-late':''}">${rowTimeText(when,today,dateText(when.value.slice(0,10),today),t.done)}</time>`:''}
          ${assign?button('assign-project','分配项目','aria-label="为「'+esc(t.title)+'」分配项目" aria-haspopup="listbox"'):''}
          ${!this.selecting && this.ui.taskFocus && !t.done?taskFocusButton(this.ui.taskFocus.getState(t.id),true,'task'):''}
          ${!t.done&&!this.board&&!this.selecting?button(node?'quick-child':'add-child',glyph('M4 10h12M10 4v12'),`aria-label="为「${esc(t.title)}」添加子任务" title="添加子任务"`):''}
          ${this.board?'</div>':''}
        </div></article>`;
    });
    const list=!cards.length?'':this.board?this.board.markup(cards,this.hasWorkspaceFilter):cards.join('');
    const pagination=this.workspace&&!this.board&&!this.selecting&&this.total>48?`<footer>
      ${button('prev','上一页',this.listPage?'':'disabled')}
      第 ${this.listPage+1} / ${Math.ceil(this.total/48)} 页 ${button('next','下一页',(this.listPage+1)*48<this.total?'':'disabled')}</footer>`:
      page&&!this.selecting&&(page.more||page.start)?`<footer>
      ${button('prev','上一页',page.start?'':'disabled')}
      第 ${page.start/treePageSize+1} 页 ${button('next','下一页',page.more?'':'disabled')}</footer>`:
      !this.selecting&&(this.stack.length>1 || this.next) ? `<footer>
      ${button('prev','上一页',this.stack.length===1?'disabled':'')}
      第 ${this.stack.length} 页 ${button('next','下一页',this.next?'':'disabled')}</footer>`:'';
    const hint=this.scopeFilter===unavailableFilter?'筛选已过期。请清除筛选后重新选择。':this.next?'本页没有符合条件的任务，可继续翻页。':this.stack.length>1?'已到最后一页。'
       :this.keyword || this.period || this.flagged || this.hasReminder || this.repeating || this.scopeFilter || this.category!==undefined||this.unassigned||this.group?'当前列表没有匹配的任务。':
        this.view==='later' && this.planDay?'这一天没有安排，直接输入即可添加。':empty[this.view];
    const listHeader=this.workspace&&this.view!=='inbox'&&!this.board&&list?
      '<div data-list-title><h3>'+(this.layout==='plan'?'按计划日':statusLabels[this.status]+'任务')+'</h3>'+pagination+'</div>':'';
    this.get('[data-results]').innerHTML=listHeader+(list||this.emptyResults(hint))+(listHeader?'':pagination);
    this.get('[data-results]').scrollTop=0;
    if(this.board&&this.boardUndo&&!this.get('[data-todo-notice]').textContent){
      const {undo,message}=this.boardUndo;
      const latest=state.items[undo.task.id];
      if(sameOccurrence(latest,undo.after)&&latest?.workId===undo.after?.workId){
        this.notice(message+' ');
        this.get('[data-todo-notice]').insertAdjacentHTML('beforeend',button('undo-plan','撤销'));
      }else this.boardUndo=undefined;
    }
    if(this.undo && !this.get('[data-todo-notice]').textContent){
      const {task}=this.undo;
      const text=task.advancedTo?esc(repeatReceipt(task.advancedTo,task.undoRepeat?.after.lastAction==='skip')):
        (task.undoReopen?'已恢复':'已完成')+'「'+esc(task.title.slice(0,24))+'」';
      this.get('[data-todo-notice]').innerHTML=text+' '+button('undo','撤销');
    }
  }
  private selection(enable:boolean){
    this.selecting=enable;
    const btn=this.get('[data-to=select]'),bar=this.get('[data-batch]');
    this.el.toggleAttribute('data-selecting',enable);
    btn.setAttribute('aria-pressed',String(enable));
    btn.textContent=enable?'取消':'选择';
    bar.hidden=!enable;bar.inert=false;this.get('[data-results]').inert=false;
    if(!this.workspace)this.get('[data-add]').hidden=enable||this.keyword!==undefined;
    this.get('[data-search]').hidden=enable||this.keyword===undefined;
    for(const el of this.el.querySelectorAll<HTMLElement>('header [data-to]:not([data-to=close]),header [data-color-settings],[data-task-project-filter],[data-tag-filter],[data-task-status],[data-to=clear-scope],[data-category-filter],[data-main] nav,[data-filters],[data-filter-summary],[data-week]'))el.inert=enable;
    if(enable){
      this.undo=undefined;
      bar.innerHTML='<label><input type="checkbox" data-all-page>本页全选</label>'+
        '<select data-operation aria-label="批量操作"><option value="date">安排时间</option><option value="category">设置标签</option><option value="work">分配项目</option></select>'+
        '<span data-batch-value>'+batchSchedule+'</span>'+button('batch-save','应用','class="to-primary" disabled');
      bindDates(bar);
    }else bar.replaceChildren();
    this.renderRows();
    if(!enable && this.dirty)this.requestRefresh();
    btn.focus({preventScroll:true});
  }
  private selectionCount(input:HTMLInputElement){
    const marks=this.el.querySelectorAll<HTMLInputElement>('[data-mark]');
    const all=this.get<HTMLInputElement>('[data-all-page]');
    let n=0;
    for(const mark of marks){
      if(input===all)mark.checked=all.checked;
      if(mark.checked)n++;
    }
    all.checked=n>0&&n===marks.length;
    all.indeterminate=n>0&&!all.checked;
    const save=this.get<HTMLButtonElement>('[data-to=batch-save]');
    save.textContent=n?'应用到 '+n+' 项':'应用';
    save.disabled=!n;
  }
  private async batchField(){
    const field=this.get('[data-batch-value]');
    const kind=this.get<HTMLSelectElement>('[data-operation]').value;
    if(kind==='work'){
      field.replaceChildren();
      await this.readWorks();
      if(this.closed||!this.selecting)return;
      field.innerHTML='<select aria-label="分配项目"><option value="" disabled selected>选择项目</option>'+
        '<option value="inbox">移至收集箱</option>'+this.workOptions('')+'</select>';
    }else field.innerHTML=kind==='category'?categoryInput('batchCategory').replace('选择或输入标签','留空清除标签'):batchSchedule;
    if(kind==='category')bindCategory(field.querySelector('input')!,this.suggestions,this.ui.taskColors,this.tagsChanged);
    if(kind==='date')bindDates(field);
    // The toolbar is inert until run() finishes, so focus the new field afterwards.
    void this.job?.then(()=>{
      const active=this.ui.doc.activeElement;
      if(!this.closed && this.selecting && field.isConnected && (active===this.ui.doc.body || active===this.get('[data-operation]')))
        field.querySelector<HTMLElement>('input,select')?.focus();
    });
  }
  private async allowMove(rows:NativeTodo[],target?:string){
    const impact=projectMoveImpact(this.state!,rows,target);
    if(!impact)return true;
    const destination=target?'「'+this.workLabel(target)+'」':'收集箱';
    if(await confirmProjectMove(this.el,this.events.signal,destination,impact))return !this.closed;
    // The form and batch toolbar stay inert until run() releases its guard.
    void this.job?.then(()=>{
      if(!this.closed)this.el.querySelector<HTMLElement>(this.selecting?'[data-to=batch-save]':'[data-edit] [type=submit]')?.focus({preventScroll:true});
    });
    return false;
  }
  private async applyBatch(){
    if(!this.selecting||!this.state)return;
    const rows=Array.from(this.el.querySelectorAll('[data-mark]:checked'),el=>this.taskOf(el));
    const kind=this.get<HTMLSelectElement>('[data-operation]').value;
    const value=this.get<HTMLInputElement>('[data-batch-value] :is(input,select)')?.value;
    if(value===undefined)throw Error('请重新选择批量操作。');
    let patch:BatchEdit;
    if(kind==='work'){
      if(!value||value!=='inbox'&&(!this.works?.has(value)||!(await this.ui.works(value)).some(w=>w.id===value&&!w.unavailable)))throw Error('请选择可用的项目。');
      patch={kind,workId:value==='inbox'?undefined:value};
    }else if(kind==='date'){
      const clock=this.get<HTMLInputElement>('[data-batch-value] input[type=time]');
      if(clock.validity.badInput)throw Error('请填写完整的开始时间，或留空保留原时段。');
      patch={kind,day:value,clock:clock.value||undefined};
    }else patch={kind:'category',category:categoryName(value)||undefined};
    if(this.group){
      const group=this.group;
      const ids=Array.from(new Set(rows.map(row=>this.state!.items[row.id]?.workId)));
      for(let i=0;i<ids.length;i+=4){
        if(this.closed)return;
        await Promise.all(ids.slice(i,i+4).map(id=>this.verifyGroupWork(id,group)));
      }
    }
    if(this.closed)return;
    if(patch.kind==='work'&&(!await this.allowMove(rows,patch.workId)||this.closed))return;
    const result=await this.api.batch(rows,this.state,patch,this.group);
    if(this.closed)return;
    this.selection(false);
    await this.load();
    this.notice('已更新 '+rows.length+' 项任务'+scheduleNotice(result)+'。');
  }
  private cancelEdit(){
    this.documentPicker?.dispose();this.documentPicker=undefined;
    const form=this.el.querySelector('[data-edit]');
    const trigger=this.el.querySelector<HTMLButtonElement>('.to-row [aria-haspopup=dialog][aria-expanded=true]');
    const row=form?.closest('article');
    this.closeWindow();
    if(this.board)row?.setAttribute('draggable','true');
    form?.remove();
    trigger?.setAttribute('aria-expanded','false');
    trigger?.focus({preventScroll:true});
    if(this.dirty) this.requestRefresh();
  }
  private async edit(task:NativeTodo,btn:HTMLButtonElement){
    const open=btn.getAttribute('aria-expanded')==='true';
    this.cancelEdit();
    if(open) return;
    const m=this.state!.items[task.id];
    const row=btn.closest('article')!;
    if(this.board)row.removeAttribute('draggable');
    btn.setAttribute('aria-expanded','true');
    const focus=!task.done&&this.ui.taskFocus;
    const state=focus?focus.getState(task.id):undefined;
    row.insertAdjacentHTML('beforeend',`<form data-edit>
      <div class="to-edit-title">${taskNameField(this.api.kernel,task,esc(task.title))}
        <label class="to-star" title="标为重要"><input type="checkbox" name="important" aria-label="标为重要" ${m?.important?'checked':''}><span>重要</span></label></div>
      ${focus||this.ui.taskFocusMs?`<div class="to-line to-focus-actions">
        ${focus?taskFocusButton(state,false,'task')+button('finish-task','结束专注',state?'':'hidden'):''}
        <small data-task-duration hidden></small>
      </div>`:''}
      <div data-edit-schedule>${scheduleInputs(m??{})}</div>
      <div class="to-line to-dates">${dateChoices()}</div>
      ${timeFields(m)}
      <div class="to-line"><label hidden>项目 <select name="work"><option value="">未分配</option>
        ${m?.workId?`<option value="${m.workId}" selected>保留原项目</option>`:''}</select></label>
        ${button('works',m?.workId?'更改项目':'分配到项目')}
        <label>任务标签 ${categoryInput('category',m?.category)}</label></div>
      ${this.api.documents?documentField:''}
      ${noteInput(m?.note)}
      <div class="to-line to-related">
        ${button('open','查看任务原文')}
        ${m?.source?button('source','查看来源'):''}
        ${button('link',m?.source?'更改来源':'粘贴来源链接','aria-expanded="false"')}
      </div>
      <div class="to-line" data-link-field hidden><input name="origin" class="to-spacer" aria-label="关联笔记或块" placeholder="粘贴思源文档链接或块 ID" value="${m?.source||''}">
        ${button('clear-origin','清除来源')}</div>
      <footer class="to-line">
        ${m?.repeat&&!task.done?button('skip-repeat',taskLabels.skipOnce):''}
        ${task.done?'':button(this.board||this.ui.host?'add-child':'child','＋ 子任务')}
        ${m?.manual?button('unlink','停止单独收集','title="保留原文和任务"'):''}
        <span class="to-spacer"></span>
        ${button('cancel','取消')}
        <button type="submit" class="to-primary">保存</button>
      </footer>
    </form>`);
    const form=row.querySelector<HTMLFormElement>('[data-edit]')!;
    if(this.api.documents){
      this.documentPicker=new DocumentPicker(form,this.api.documents,task);
      this.documentPicker.onOpened=()=>{if(!this.job){if(this.ui.host)this.cancelEdit();else void this.dispose();}};
    }
    bindTimeFields(form);
    const updateTags=bindCategory(form.querySelector<HTMLInputElement>('[name=category]')!,this.suggestions,this.ui.taskColors,this.tagsChanged);
    this.editBase=m;
    this.windowTagsChanged=(from,to)=>{
      if(this.editBase?.category===from)this.editBase={...this.editBase,category:to};
      updateTags(this.suggestions);
    };
    bindDependencies(form,this.api,task,m);
    this.paintDuration(form,task.id,state==='running');
    this.showWindow('edit',form,form.querySelector<HTMLElement>('[name=taskName],[name=day]')!,row);
    if(this.works) await this.loadWorks(row,false);
  }
  private watchFocus(active:boolean){
    if(active){
      this.unwatchFocus??=this.ui.taskFocus?.subscribe(this.paintFocus);
    }else{
      this.unwatchFocus?.();this.unwatchFocus=undefined;
    }
  }
  private readonly paintFocus=()=>{
    const port=this.ui.taskFocus;
    if(!port||this.closed)return;
    for(const button of this.el.querySelectorAll<HTMLButtonElement>('[data-task-focus]')){
      const id=button.closest('article')?.dataset.id;
      if(!id)continue;
      const state=port.getState(id);
      if(!updateTaskFocusButton(button,state)||!button.form)continue;
      const finish=button.form.querySelector<HTMLButtonElement>('[data-to=finish-task]')!;
      if(!state&&finish===this.ui.doc.activeElement)button.focus({preventScroll:true});
      finish.hidden=!state;
      this.paintDuration(button.form,id,state==='running');
    }
  };
  private paintDuration(form:HTMLFormElement,id:string,running:boolean){
    const read=this.ui.taskFocusMs;
    if(!read)return;
    const request=++this.durationRequest;
    const el=form.querySelector<HTMLElement>('[data-task-duration]')!;
    el.hidden=true;
    // The live clock is already on the toolbar. Read task history only on
    // demand, once when opening a detail or when its clock stops.
    if(running)return;
    void read(id).then(ms=>{
      if(ms<=0||request!==this.durationRequest||this.closed||!form.isConnected)return;
      el.hidden=false;el.textContent='已专注 '+focusDurationText(ms);
    }).catch(()=>{});
  }
  private async loadWorks(row:Element,open:boolean){
    const dropdown=row.querySelector<HTMLSelectElement>('select[name=work]')!;
    const btn=row.querySelector<HTMLButtonElement>('[data-to=works]')!;
    const current=dropdown.value;
    await this.readWorks();
    if(this.closed || !dropdown.isConnected || !this.works) return;
    if(!this.works.size && !current){btn.textContent='暂无可选项目';return;}
    dropdown.closest('label')!.hidden=false;
    dropdown.innerHTML='<option value="">未分配</option>'+this.workOptions(current);
    dropdown.value=current;
    btn.hidden=true;
    if(open)this.openWorkPicker(dropdown);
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
  private readTiming(form:HTMLFormElement,slot:TodoSchedule){
    try{
      const timing=timeFieldValues(form);
      const error=timingError({...slot,...timing});
      if(error)throw Error(error);
      return timing;
    }catch(error){
      // Re-enable the editor before focusing a field. run() makes it inert
      // while a write is in progress, including the validation step.
      void this.job?.then(()=>{if(!this.closed&&form.isConnected)focusTimeError(form);});
      throw error;
    }
  }
  private async save(form:HTMLFormElement){
    const task=this.taskOf(form);
    const value=(name:string)=>(form.elements.namedItem(name) as HTMLInputElement).value;
    const slot=readSchedule(form);
    const fields:TodoFields={...slot,...this.readTiming(form,slot),note:value('note'),category:categoryName(value('category'))||undefined,
      important:(form.elements.namedItem('important') as HTMLInputElement).checked,workId:value('work') || undefined};
    const baseline=this.editBase;
    Object.assign(fields,dependencyChanges(form,baseline));
    if(baseline?.deadline===undefined && fields.due===baseline?.due && fields.endDay===baseline?.endDay && fields.deadline===(baseline?.due??''))delete fields.deadline;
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
        throw Error('所选项目暂不可用，请重新选择。');
      if(this.closed)return;
    }
    const source=origin?scopeId(origin):undefined;
    if(owner&&owner!==fields.workId&&(!await this.allowMove([task],fields.workId)||this.closed))return;
    const picker=this.documentPicker;
    const rename=await prepareNameChange(form,this.api.kernel,task);
    if(this.closed)return;
    const result=await this.api.saveDraft(task,baseline,fields,source,group);
    if(picker?.dirty)try{await picker.save();}catch{
      await this.load(false);this.notice(linkWarning+(rename?' 名称未修改。':''));return;
    }
    if(rename)try{await rename();}catch{
      await this.load(false);this.notice(nameWarning);return;
    }
    const extra=scheduleNotice(result);
    const notice=(text:string,brief=false)=>this.notice(text+extra+'。',brief&&!extra);
    await this.load(false);
    if(this.closed)return;
    this.el.querySelector<HTMLElement>('article[data-id="'+task.id+'"] .to-task')?.focus({preventScroll:true});
    if(group && (!fields.workId||!group.works.has(fields.workId))){
      notice(fields.workId?'已保存。此任务已移出当前分组':'已移至收集箱');
      return;
    }
    if((this.hasReminder&&!fields.reminder)||(this.repeating&&!fields.repeat)||(this.period&&!periodDate(fields,this.period,periodWindow(this.period)))){
      notice('已保存。此任务已移出当前筛选');return;
    }
    if(this.category!==undefined&&this.category!==(fields.category??''))notice('已保存。此任务已移出当前标签');
    else notice('已保存',true);
  }
  private async backFromSettings(){
    this.showSettings(false);
    await this.load();
  }
  private showSettings(on:boolean){
    this.get('[data-settings]').hidden=!on;
    this.get('[data-main]').hidden=on;
    if(this.layout)this.get('[data-task-project-filter]').hidden=on||this.view==='inbox';
    if(on)this.watchFocus(false);
    const btn=this.get('[data-to=settings]');
    if(this.workspace){
      if(on)this.get('[data-to=more]').before(btn);
      else this.get('[data-task-more]').prepend(btn);
    }
    btn.setAttribute('aria-expanded',String(on));
    btn.textContent=on?this.backLabel:'收集范围';
    btn.title=on?this.backLabel:'选择从哪些文档或笔记本收集任务';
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
      <h3>从哪些文档收集任务</h3>
      <p>默认只收集新建和单独选中的任务。可在此添加文档或笔记本。</p>
      <p>收集范围不改变任务归属。未分配项目的任务在收集箱里。</p>
      ${scopes.length?'<p>移除来源不会删除原文或任务。</p>':''}
      ${inbox ? button('inbox-doc','打开收集箱文档 ↗'):''}
      ${scopes.map((s,i)=>`<div class="to-row"><small>${s.kind==='document'?'文档':'笔记本'}</small><span class="to-spacer">${esc(s.title)}</span>${button('remove','移除来源',`data-index="${i}" aria-label="移除来源 · ${esc(s.title)}"`)}</div>`).join('')}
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
      this.closeWindow();
      this.tree=this.branches=undefined;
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
    this.notice(enable?'已加入收集范围。':'已移除来源，原文和任务已保留。');
  }
  private readonly viewCreated=(id:string)=>{
    if(this.closed)return;
    if(this.ui.viewTask)return this.ui.viewTask(id,()=>{if(!this.closed)this.requestRefresh();});
    return this.ui.openBlock(id);
  };
  private async jump(id:string){
    await this.ui.openBlock(id);
    if(!this.closed&&!this.ui.host)void this.dispose();
  }
  private canMoveCard(){
    return this.inBoard&&!this.closed&&!this.job&&!this.toolsLifetime&&!this.selecting&&!this.parent&&
      !this.shortcuts?.editing&&!this.hasPendingQuery()&&!this.el.querySelector('[data-edit]');
  }
  private async moveCard(id:string,to?:Lane){
    this.guardSearch();this.checkQuery();
    const task=this.rows.find(t=>t.id===id);
    if(!task||!this.inBoard||this.parent||!this.state)return;
    const meta=this.state.items[id],seq=this.sequence;
    const current=()=>!this.closed&&seq===this.sequence&&this.el.isConnected;
    const choice=await chooseMove(this.el,this.events.signal,task,meta,to);
    if(!choice||!current())return;
    if(choice.to==='done')await this.toggleTask(task,false);
    else{
      if(this.group)await this.verifyGroupWork(meta?.workId,this.group);
      if(!current())return;
      try{
        const result=await movePlan(this.api,this.el,current,task,meta,this.group,choice.day);
        if(!current())return;
        this.undo=undefined;this.boardUndo=result;
      }catch(error){
        // Compensation may have restored the checkbox with a new native timestamp.
        if(task.done&&current())await this.load(false).catch(()=>{});
        throw error;
      }
      await this.load(false);
    }
    if(!this.closed&&validId(id)){
      const grip=this.get('[data-id="'+id+'"] [data-grip]');
      grip?.focus({preventScroll:true});
      grip?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    }
  }
  private async toggleTask(task:NativeTodo,skip:boolean,index?:TaskIndex){
    const canUndo=!task.done && (!task.marker || task.marker===' '||task.marker==='/');
    const reopen=this.workspace&&task.done&&(!task.marker||/^[Xx]$/.test(task.marker));
    const focusUndo=this.workspace&&this.status!=='all'&&this.ui.doc.activeElement?.matches('[data-to=toggle]:focus-visible');
    const m=this.state!.items[task.id];
    const verify=async()=>{if(this.group)await this.verifyGroupWork(m?.workId,this.group);};
    if(skip)await verify();
    if(this.closed)return;
    const result=skip?{saved:await this.api.toggle(task,this.group,m??null,true)}:
      await toggleReviewed(this.el,this.api,task,m??null,()=>!this.closed,this.group,verify);
    if(!result||this.closed)return;
    this.undo=this.boardUndo=undefined;
    const saved=result.saved;
    if(canUndo && saved&&(saved.done||saved.advancedTo))this.undo={task:{...saved},expected:saved.undoRepeat?.after??m??null};
    // Restoring a checked marker must not complete another occurrence or
    // invoke focus/completion hooks a second time.
    if(reopen&&saved&&!saved.done)this.undo={task:{...saved,undoReopen:true},expected:m??null};
    if(saved&&!saved.undoChildren&&!this.dirty)this.index=index?.afterToggle(saved);
    await this.load(false);
    if(!this.rows.length && this.stack.length>1){this.stack.pop();await this.load(false);}
    if(result.message)this.notice(result.message);
    else if(task.done&&saved&&!this.undo)this.notice('已恢复「'+task.title.slice(0,24)+'」');
    else if(focusUndo&&!this.rows.some(row=>row.id===task.id))this.get('[data-to=undo]')?.focus({preventScroll:true});
  }
  private click(event:Event){
    const btn=(event.target as HTMLElement).closest<HTMLButtonElement>('button[data-to]');
    if(!btn || this.closed || btn.disabled || this.toolsBusy) return;
    const action=btn.dataset.to;
    if(action==='status'&&btn.dataset.status===this.status)return;
    if((action==='focus-task'||action==='finish-task'||action==='toggle'||action==='skip-repeat'||action==='undo'||action==='remove-filter'||action==='remove')&&(event as MouseEvent).detail>1)return;
    if(this.selecting&&!['close','select','mark','batch-save'].includes(action??''))return;
    if(this.shortcuts?.editing && action!=='cancel-filter' && action!=='remove-filter'){
      this.notice('请先保存或取消筛选名称。');return;
    }
    if(action==='more'){
      if(!this.job&&!this.selecting)this.moreMenu(btn);
      return;
    }
    if(action==='pick-tag'){
      if(this.job||this.taskWindow)return;
      if(this.closeTags){this.closeTags();return;}
      const open=(names:string[])=>{
        const tags=[...new Set([...this.suggestions,...names])];
        this.closeTags=openTagFilter(btn,tags,this.category,this.tagCounts,name=>{
          if(!this.closed&&!this.job&&!this.selecting)this.run(async()=>{
            this.guardSearch();this.checkQuery();this.selectCategory(name);await this.load();
          });
        },()=>{
          this.closeTags=undefined;
          // A late transaction must not remove the menu while someone is typing.
          if(this.dirty&&!this.closed)this.requestRefresh();
        },this.ui.taskColors?(name?:string)=>{
          if(!this.closed&&!this.job&&this.ui.taskColors)
            openTaskColors(btn,this.ui.taskColors,this.suggestions,this.category,undefined,false,name);
        }:undefined);
      };
      if(this.ui.taskColors){
        void this.ui.taskColors.directory().then(names=>{
          if(!this.closed&&btn.isConnected&&!this.closeTags&&!this.job&&!this.taskWindow)open(names);
        }).catch(()=>this.notice('无法读取共用标签，请刷新后重试。'));
      }else open([]);
      return;
    }
    if(action==='fields'){
      if(!this.job&&this.state&&!this.el.querySelector('[data-task-window]'))this.fields.choose(this.el,this.events.signal,()=>{
        if(this.closed||!this.state)return;
        const results=this.get('[data-results]'),top=results.scrollTop,left=results.scrollLeft;
        const lanes=Array.from(results.querySelectorAll('[data-cards]'),el=>el.scrollTop);
        this.renderRows();results.scrollTop=top;results.scrollLeft=left;
        results.querySelectorAll('[data-cards]').forEach((el,i)=>el.scrollTop=lanes[i]??0);
      },this.workspace&&this.view!=='inbox'?this.status:undefined);
      return;
    }
    if(action==='dismiss-task'||action==='dismiss-add'||action==='cancel'){this.dismissTask();return;}
    if(action==='close'){if(!this.writing)void this.dispose();return;}
    if(this.job){
      if(action==='end-search' && !this.writing) this.exitSearch=true;
      return;
    }
    // Keep the old ID index only for a single verified toggle. A concurrent
    // native event or a child review forces the normal full index refresh.
    const index=this.view!=='inbox'&&(action==='toggle'||action==='undo')?this.index:undefined;
    this.run(async()=>{
      if(['settings','reload','edit','work','prev','next','unlink'].includes(action||''))this.checkEdited();
      switch(action){
        case 'new-task':return this.newTask();
        case 'clear-scope':
          this.guardSearch();this.checkQuery();
          if(this.group||this.unassigned)this.chooseProject();
          if(this.view!=='inbox')this.changeView('all');
          this.resetConditions();this.selectCategory();return this.load();
        case 'filter-work':case 'filter-tag':{
          this.guardSearch();this.checkQuery();
          const meta=this.state?.items[this.taskOf(btn).id];
          if(action==='filter-work')this.chooseProject(meta?.workId,!meta?.workId);
          else this.selectCategory(meta?.category);
          return this.load();
        }
        case 'layout':{
          if(!this.layout||this.view==='inbox'||btn.getAttribute('aria-pressed')==='true')return;
          this.guardSearch();this.checkQuery();
          this.layout=btn.dataset.layout==='board'?'board':btn.dataset.layout==='plan'?'plan':'list';
          return this.load();
        }
        case 'lane-page':{
          this.guardSearch();this.checkQuery();
          const lane=btn.closest<HTMLElement>('[data-lane]')?.dataset.lane;
          if(!isLane(lane)||!this.board)return;
          this.board.turn(lane,btn.dataset.step==='next');
          await this.load(false);
          const box=this.get('[data-lane="'+lane+'"] [data-cards]');
          if(box)box.scrollTop=0;
          return;
        }
        case 'move-card':
          if(this.parent)throw Error('请先添加或取消当前子任务。');
          return this.moveCard(this.taskOf(btn).id);
        case 'undo-plan':{
          this.guardSearch();this.checkQuery();
          const undo=this.boardUndo?.undo;
          if(!undo||!this.inBoard)return;
          if(this.group)await this.verifyGroupWork(undo.after?.workId,this.group);
          if(this.closed)return;
          this.boardUndo=undefined;
          try{await undoPlan(this.api,undo,this.group,()=>!this.closed&&this.el.isConnected);}
          finally{await this.load(false);}
          this.notice('已撤销移动。');
          return;
        }
        case 'select':
          if(!this.selecting)this.guardSearch();
          this.selection(!this.selecting);return;
        case 'batch-save':return this.applyBatch();
        case 'mark':{
          const mark=btn.closest('article')!.querySelector<HTMLInputElement>('[data-mark]')!;
          mark.checked=!mark.checked;this.selectionCount(mark);return;
        }
        case 'search': return this.searchMode(this.keyword===undefined);
        case 'clear-search':{
          if(this.keyword===undefined)return;
          this.guardSearch();
          const filtered=!!this.keyword;
          this.setSearch('');
          this.query.focus({preventScroll:true});
          if(filtered)await this.load();
          return;
        }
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
        case 'clear-tag':this.guardSearch();this.checkQuery();this.selectCategory(undefined);return this.load();
        case 'expand-filter':
        case 'filter': this.filterOpen=!this.filterOpen;this.filters();return;
        case 'edit-filter':
          this.guardSearch();this.checkQuery();this.shortcuts?.start();return;
        case 'cancel-filter':this.shortcuts?.cancel();return;
        case 'remove-filter':
          if(await this.shortcuts?.remove()&&!this.closed){this.filters();this.notice('已移除常用筛选，任务保留。');}
          return;
        case 'reset-filter':
          this.guardSearch();this.checkQuery();this.checkDefaults({view:this.view});
          this.resetConditions();this.selectCategory();return this.load();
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
          const {task:last,expected}=this.undo;
          this.undo=undefined;
          if(this.group)await this.verifyGroupWork(this.state?.items[last.id]?.workId,this.group);
          if(this.closed)return;
          const saved=await this.api.toggle(last,this.group,expected);
          if(this.closed)return;
          if(!last.undoChildren&&!this.dirty)this.index=index?.afterToggle(saved);
          if(this.workspace)await this.load(false,last.id);
          else await this.load();
          if(this.closed)return;
          this.notice(last.undoReopen?'已撤销恢复。':'已恢复任务。');
          if(this.workspace)this.get('[data-id="'+last.id+'"] [data-to=toggle]')?.focus({preventScroll:true});
          return;
        }
        case 'status':{
          const status=btn.dataset.status;
          if(this.view==='inbox'||status!=='open'&&status!=='done'&&status!=='all')return;
          this.guardSearch();this.checkQuery();
          this.setStatus(status);
          if(btn.closest('[data-no-results]'))this.get('[data-task-status] [data-status="'+status+'"]').focus({preventScroll:true});
          return this.load();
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
        case 'schedule': return this.compose();
        case 'assign': return this.chooseAssignment();
        case 'unassign':
          this.assignment=undefined;
          this.assignmentControls();this.preview();this.title.focus();return;
        case 'reload':
          this.index=undefined;
          this.notebooks=[];
          this.clearWorks();
          if(this.workspace)await this.readWorks();
          this.get('[data-location]').replaceChildren();
          return this.load();
        case 'prev':case 'next':{
          if(this.workspace){
            this.listPage+=action==='next'?1:-1;
            await this.load(false);
            if(!this.closed)this.get('[data-results]').scrollTop=0;
            return;
          }
          if(this.tree&&this.branches){
            this.guardSearch();
            return this.showBranches(this.tree,this.branches.start+(action==='next'?treePageSize:-treePageSize));
          }
          if(action==='prev'&&this.stack.length>1)this.stack.pop();
          if(action==='next'&&this.next)this.stack.push(this.next);
          return this.load(false);
        }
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
        case 'cancel-child': return this.dismissTask();
      }
      const task=this.taskOf(btn);
      const m=this.state!.items[task.id];
      switch(action){
        case 'finish-task':
        case 'focus-task':{
          const focus=this.ui.taskFocus;
          if(!focus||task.done)return;
          const state=focus.getState(task.id);
          const owner=btn.form?.querySelector<HTMLSelectElement>('[name=work]');
          if(action==='focus-task'&&state!=='running'&&owner&&owner.value!==(m?.workId??''))
            throw Error('请先保存项目归属，再开始专注。');
          if(this.group)await this.verifyGroupWork(m?.workId,this.group);
          if(this.closed||!btn.isConnected)return;
          if(state!==focus.getState(task.id))throw Error('专注状态已变化，请重新操作。');
          try{
            const text=await (action==='finish-task'?focus.finish(task,m?.workId):focus.press(task,m?.workId));
            if(!this.closed&&text.startsWith('已暂停上一轮'))this.notice(text);
          }catch(error){if(!this.closed)this.notice(taskFocusError(error));}
          return;
        }
        case 'open':case 'source':
          this.checkEdited();
          await this.jump(action==='source'?m.source!:task.id);
          if(!this.closed)this.cancelEdit();
          return;
        case 'link':
          this.get('[data-link-field]').hidden=false;
          btn.setAttribute('aria-expanded','true');
          this.get<HTMLInputElement>('[name=origin]').select();return;
        case 'clear-origin':btn.form!.setAttribute('data-edited','');this.get<HTMLInputElement>('[name=origin]').value='';return;
        case 'skip-repeat':
        case 'toggle':{
          if(action==='skip-repeat'){
            if(!m?.repeat||task.done)return;
            const form=btn.closest('form')!;
            if(this.documentPicker?.dirty||form.hasAttribute('data-edited'))throw Error('请先保存修改，再跳过本次。');
          }else this.guardSearch();
          return this.toggleTask(task,action==='skip-repeat',index);
        }
        case 'unlink':
          await this.api.unbind(task);
          await this.load();
          this.notice('已停止单独收集，原文和任务已保留。仍在收集范围内的任务会继续显示。');
          return;
        case 'assign-project': return this.pickInboxProject(btn,task);
        case 'works': return this.loadWorks(btn.closest('article')!,true);
        case 'edit': return this.edit(task,btn);
        case 'branch-up':{
          this.guardSearch();
          const id=this.tree?.nodes.get(task.id)?.parentId;
          if(!this.tree||!id)return;
          await this.showBranches(this.tree,0,id);
          if(!this.closed)this.get('[data-id="'+id+'"] .to-task')?.focus();
          return;
        }
        case 'fold':return this.flipBranch(task);
        case 'add-child':{
          if(task.done)return;
          const editing=btn.form?.matches('[data-edit]');
          if(editing)this.checkEdited();
          this.releaseChild=quickChild(btn,this.api,task,editing?this.editBase:m,{
            host:this.el,colors:this.ui.taskColors,group:this.group,filter:this.category,view:this.viewCreated,
            project:m?.workId?this.workLabel(m.workId):undefined,
            current:()=>!this.closed&&this.el.isConnected,
            verify:this.group?()=>this.verifyGroupWork(m?.workId,this.group!):undefined,
            removed:this.tagsChanged,changed:(_,dirty)=>{
              this.releaseChild=undefined;
              if(!dirty){if(this.dirty)this.requestRefresh();return;}
              this.added=true;this.expanded.add(task.id);this.requestRefresh();
            }
          });
          return;
        }
        case 'quick-child':case 'child':
          if(this.hasTaskDraft()||this.unconfirmed) throw Error('请先保存或取消当前输入的任务。');
          this.checkEdited();
          this.cancelEdit();
          this.compose(task);
      }
    },['move-card','undo-plan','remove-filter','create-inbox','batch-save','toggle','skip-repeat','undo','unlink','collect','remove','current'].includes(action || ''));
  }
}
