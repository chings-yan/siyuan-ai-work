import {choiceInput,bindChoices} from './choice-input.ts';
import {palette} from './project-color-dialog.ts';
import {validColor,type ProjectColors} from './project-color.ts';
import {createProjectLabel,projectLabel} from './destinations.ts';
import {taskLabels} from '../todos/labels.ts';
import {periodFields,fillPeriod,readPeriodFields,periodStyles} from './work-period-fields.ts';
import {askDecision} from '../decision.ts';
import {groupSuggestions,type GroupChoices} from './work-group.ts';
import {markPluginRoot} from '../plugin-identity.ts';
import {trapDialogKey} from './dialog-focus.ts';
import { WorkCreator, type CreateContext, type CreateInput, type CreateResult, type ExistingDocument, type Notebook } from './create.ts';
import type { TaskView } from '../task/reader.ts';
import type { PendingOperation } from './store.ts';
import { listWorkTemplates, workTemplateSnapshot } from './templates.ts';
import { surfaceTokens } from './surface.ts';
import { pageIcon } from './page-icons.ts';
const esc = (v: string) => v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);
const existingRecovery = (p:PendingOperation):{title:string;goal:string;workReady:boolean;repairAttempted:boolean}|null => {
  try { const v=JSON.parse(p.details);return v?.input?.mode==='current'&&typeof v.workReady==='boolean'&&v.documentId===p.workId?{title:typeof v.input.title==='string'?v.input.title:'',goal:typeof v.input.goal==='string'?v.input.goal:'',workReady:v.workReady,repairAttempted:v.repairAttempted===true}:null; } catch {return null;}
};
const pendingHasTask = (p:PendingOperation):boolean => {try {return Boolean(JSON.parse(p.details)?.input?.taskId);}catch{return false;}};
type Draft = { color?:string; groups?:GroupChoices; context: CreateContext | null; input: CreateInput; notebooks: Notebook[]; blankNotebookId: string; contextNotebookId: string; selectedDocument: ExistingDocument | null; query: string; results: ExistingDocument[]; searchGeneration: number; searching: boolean; searchError: string; tasks: TaskView[]; taskQuery:string; taskResults:TaskView[]; selectedTask:TaskView|null; taskSearchGeneration:number; taskSearching:boolean; taskSearchError:string; pending: PendingOperation[]; deferred:Set<string>; taskError: string; locationError: string; error: string; notice:string; loadFailed: boolean; loading: boolean; busy: boolean; result: CreateResult | null };

/** Shared form for Home and the current-document side action. Nothing automatically navigates after a write. */
export class WorkCreateForm {
  private element?: HTMLElement;
  private returnFocus?:HTMLElement;
  private optionalGoal=false;
  private optionalTask=false;
  private draft?: Draft;
  private blankTitle='';
  private blankTemplate?: CreateInput['template'];
  private readonly notified=new Set<string>();
  private taskSearchTimer?:ReturnType<typeof setTimeout>;
  constructor(private readonly creator: WorkCreator, private readonly enter: (id: string) => Promise<void>, private readonly defaultNotebookId: () => string | Promise<string> = () => '', private readonly openDocument?:(id:string)=>Promise<void>,private readonly pluginName?:string, private readonly onCreated?:(id:string)=>void, private readonly addTodo?:(workId:string)=>void, private readonly colors?:ProjectColors) {}
  private get taskIntegration(): boolean { return this.creator.taskIntegration !== false; }
  async open(context: CreateContext | null, initialMode: CreateInput['mode'] = 'blank',groups?:GroupChoices): Promise<void> {
    if (this.element) { this.element.querySelector<HTMLElement>('button')?.focus(); return; }
    const frozen = context ? { ...context } : null;
    const draft: Draft = {context:frozen,groups,input:{...groups?.selected&&{group:groups.selected},mode:initialMode,documentId:null,title:'',goal:'',notebookId:'',taskId:null},notebooks:[],blankNotebookId:'',contextNotebookId:'',selectedDocument:null,query:'',results:[],searchGeneration:0,searching:false,searchError:'',tasks:[],taskQuery:'',taskResults:[],selectedTask:null,taskSearchGeneration:0,taskSearching:false,taskSearchError:'',pending:[],deferred:new Set(),taskError:'正在读取最近未完成任务，可跳过',locationError:'',error:'',notice:'',loadFailed:false,loading:true,busy:false,result:null};
    this.returnFocus=document.activeElement as HTMLElement;this.optionalGoal=false;this.optionalTask=false;
    this.draft=draft;
    this.element=document.createElement('div');markPluginRoot(this.element,this.pluginName);this.element.className='sac-create-overlay';
    this.element.addEventListener('input',event=>this.input(event));this.element.addEventListener('change',event=>this.input(event));
    this.element.addEventListener('keydown',event=>{if(this.element)trapDialogKey(event,this.element,Boolean(this.draft?.busy||this.draft?.loading),()=>this.dispose());});
    this.element.addEventListener('click',event=>{void this.click(event);});document.body.appendChild(this.element);this.render();
    // Task availability never holds the main form hostage.
    if (this.taskIntegration) void this.creator.recentTasks().then(tasks=>{if(this.draft!==draft)return;draft.tasks=tasks.kind==='found'?tasks.value.filter(t=>!t.completed):[];draft.taskError=tasks.kind==='unavailable'?tasks.reason:'';this.renderTaskSelect();this.renderTaskAvailability();}).catch(error=>{if(this.draft===draft){draft.taskError=errorText(error);this.renderTaskSelect();this.renderTaskAvailability();}});
    const [prepared,pending]=await Promise.allSettled([Promise.resolve().then(()=>this.defaultNotebookId()).then(id=>this.creator.prepare(frozen,id)),this.creator.pending()]);
    if(this.draft!==draft)return;
    if(pending.status==='fulfilled')draft.pending=pending.value;else draft.error=`上次的创建记录读取失败：${errorText(pending.reason)}`;
    if(prepared.status==='fulfilled'){
      const data=prepared.value;draft.context=data.context;draft.notebooks=data.notebooks;draft.blankNotebookId=data.notebookId;draft.input.notebookId=data.notebookId;draft.contextNotebookId=data.contextNotebookId??data.notebookId;draft.locationError=data.locationError;
      if(initialMode==='current')this.chooseCaptured(draft);
    }else draft.error += ` 保存位置读取失败：${errorText(prepared.reason)}`;
    draft.loadFailed=Boolean(draft.error);draft.loading=false;this.render();
  }
  dispose(): void {
    if(this.taskSearchTimer)clearTimeout(this.taskSearchTimer);
    this.element?.remove();this.element=undefined;this.draft=undefined;
    this.blankTitle='';this.blankTemplate=undefined;this.notified.clear();
    this.returnFocus?.isConnected&&this.returnFocus.focus();this.returnFocus=undefined;
  }
  private input(event: Event): void {
    const draft=this.draft,target=event.target as HTMLInputElement;if(!draft||draft.busy||draft.result)return;
    if(target.name==='projectColor'&&this.colors&&validColor(target.value)){
      this.setColor(draft,target.value);
    }
    else if(target.name==='mode') {
      const mode=target.value==='current'?'current':'blank';
      if(draft.input.mode===mode)return;
      draft.input.mode=mode;
      if(mode==='current'){
        this.blankTitle=draft.input.title;
        this.blankTemplate=draft.input.template;
        delete draft.input.template;
        if(draft.selectedDocument)this.selectDocument(draft,draft.selectedDocument);
        else this.chooseCaptured(draft);
      }else {
        draft.input.documentId=null;
        draft.input.title=this.blankTitle;
        draft.input.notebookId=draft.blankNotebookId;
        draft.input.template=this.blankTemplate;
      }
      this.render();
      this.element?.querySelector<HTMLSelectElement>('[name="mode"]')?.focus();
    }
    else if(target.name==='template'&&draft.input.mode==='blank'){
      draft.input.template=workTemplateSnapshot(target.value);
      const body=this.element?.querySelector('[data-create-body]');
      if(body)body.innerHTML=this.templateBody(draft);
    }
    else if(target.name==='title'&&draft.input.mode==='blank'){
      draft.input.title=target.value;
      const title=this.element?.querySelector('[data-create-title]');
      if(title)title.textContent=target.value.trim()||'未命名项目';
    }
    else if(target.name==='periodStart'||target.name==='periodEnd'){
      const key=target.name==='periodStart'?'start':'end';
      draft.input.period={...draft.input.period,[key]:target.value};
      const message=this.element?.querySelector<HTMLElement>('[data-period-error]');
      if(message)message.textContent='';
    }
    else if(target.name==='group'){draft.input.group=target.value;}
    else if(target.name==='goal'){
      draft.input.goal=target.value;
      const goal=this.element?.querySelector('[data-create-goal-summary]');
      if(goal)goal.textContent=this.goalPreview(draft);
    }
    else if(target.name==='notebook'&&draft.input.mode==='blank'){
      draft.input.notebookId=target.value;draft.blankNotebookId=target.value;
      const location=this.element?.querySelector('[data-create-location]');
      if(location)location.textContent=this.location(draft);
      const warning=this.element?.querySelector<HTMLElement>('[data-create-location-warning]');
      if(warning)warning.hidden=Boolean(target.value);
    }
    else if(this.taskIntegration&&target.name==='task'){const selected=this.taskOptions(draft).find(t=>t.id===target.value);draft.selectedTask=selected?{...selected}:null;draft.input.taskId=draft.selectedTask?.id||null;this.updateTaskSummary();}
    else if(this.taskIntegration&&target.name==='taskSearch'&&event.type==='input'){
      draft.taskQuery=target.value;draft.taskResults=[];draft.taskSearchError='';draft.taskSearching=Boolean(target.value.trim());
      const generation=++draft.taskSearchGeneration;if(this.taskSearchTimer)clearTimeout(this.taskSearchTimer);this.renderTaskResults();this.renderTaskSelect();
      if(draft.taskSearching)this.taskSearchTimer=setTimeout(()=>void this.searchTasks(draft,generation),150);
    }
    else if(target.name==='documentSearch'&&event.type==='input'){
      draft.query=target.value;void this.searchDocuments(draft);
    }
  }
  private setColor(draft:Draft,color?:string){
    draft.color=color;
    for(const btn of this.element!.querySelectorAll<HTMLButtonElement>('[data-create-color]'))
      btn.setAttribute('aria-pressed',String(btn.dataset.createColor===(color??'')));
    const custom=this.element!.querySelector<HTMLInputElement>('[name=projectColor]')!;
    if(color)custom.value=color;
    custom.toggleAttribute('data-chosen',!!color&&!palette.some(([,hex])=>hex===color));
  }
  private chooseCaptured(draft:Draft):void {
    const context=draft.context;
    this.selectDocument(draft,context?{id:context.documentId,title:context.title,notebookId:draft.contextNotebookId}:null);
  }
  private selectDocument(draft:Draft,document:ExistingDocument|null):void {
    draft.selectedDocument=document;
    draft.input.documentId=draft.selectedDocument?.id||null;
    draft.input.notebookId=draft.selectedDocument?.notebookId||'';
    draft.input.title=draft.selectedDocument?.title||'';
  }
  private async searchDocuments(draft:Draft):Promise<void> {
    const generation=++draft.searchGeneration,query=draft.query.trim();
    draft.results=[];draft.searchError='';draft.searching=Boolean(query);this.renderResults();
    if(!query)return;
    try {
      const rows=await this.creator.searchDocuments(query,draft.notebooks.map(n=>n.id));
      if(this.draft!==draft||generation!==draft.searchGeneration)return;
      draft.results=rows;
    }catch(error){if(this.draft!==draft||generation!==draft.searchGeneration)return;draft.searchError=errorText(error);}
    if(this.draft!==draft||generation!==draft.searchGeneration)return;
    draft.searching=false;this.renderResults();
  }
  private resultsMarkup(d:Draft):string {
    if(d.searching)return '<p>正在搜索文档…</p>';
    if(d.searchError)return `<p role="alert">搜索失败：${esc(d.searchError)}</p>`;
    if(!d.query.trim())return '';
    if(!d.results.length)return '<p>没有找到匹配的文档。</p>';
    return d.results.map(row=>`<button type="button" data-create-action="choose-document" data-document-id="${esc(row.id)}">${esc(row.title)} · ${esc(d.notebooks.find(n=>n.id===row.notebookId)?.name||row.notebookId)}<br><small>${esc(row.id)}</small></button>`).join('');
  }
  private renderResults():void {const target=this.element?.querySelector<HTMLElement>('[data-create-results]'),draft=this.draft;if(target&&draft)target.innerHTML=this.resultsMarkup(draft);}
  private taskOptions(d:Draft):TaskView[] {return [...new Map([...d.tasks,...d.taskResults,...(d.selectedTask?[d.selectedTask]:[])].map(t=>[t.id,t])).values()];}
  private taskOptionsMarkup(d:Draft):string {return '<option value="">不关联任务，稍后再选</option>'+this.taskOptions(d).map(t=>`<option value="${esc(t.id)}" ${t.id===d.input.taskId?'selected':''}>${esc(t.title)}</option>`).join('');}
  private updateTaskSummary():void{const summary=this.element?.querySelector('[data-create-task-summary]');if(summary)summary.textContent=this.draft?.selectedTask?.title||'暂不关联';}
  private renderTaskAvailability():void{const target=this.element?.querySelector('[data-create-task-availability]');if(target&&this.draft)target.textContent=this.draft.taskError?'最近任务暂不可用：'+this.draft.taskError+'。仍可搜索或不关联任务。':'';}
  private renderTaskSelect():void {const select=this.element?.querySelector<HTMLSelectElement>('[name="task"]');if(select&&this.draft)select.innerHTML=this.taskOptionsMarkup(this.draft);this.updateTaskSummary();}
  private taskResultsMarkup(d:Draft):string {
    if(d.taskSearching)return '<p role="status">正在搜索未完成任务…</p>';
    if(d.taskSearchError)return `<p role="alert">任务搜索失败：${esc(d.taskSearchError)}。仍可跳过任务。</p>`;
    if(!d.taskQuery.trim())return '';
    return d.taskResults.map(task=>`<button type="button" data-create-action="choose-task" data-task-id="${esc(task.id)}" ${d.busy?'disabled':''}>选择：${esc(task.title)}</button>`).join('')||'<p>没有匹配的未完成任务。</p>';
  }
  private renderTaskResults():void {const target=this.element?.querySelector<HTMLElement>('[data-create-task-results]');if(target&&this.draft)target.innerHTML=this.taskResultsMarkup(this.draft);}
  private async searchTasks(d:Draft,generation:number):Promise<void> {
    try {const result=await this.creator.searchTasks(d.taskQuery.trim());if(this.draft!==d||generation!==d.taskSearchGeneration)return;
      d.taskResults=result.kind==='found'?result.value.filter(t=>!t.completed):[];d.taskSearchError=result.kind==='unavailable'?result.reason:'';
    }catch(error){if(this.draft!==d||generation!==d.taskSearchGeneration)return;d.taskSearchError=errorText(error);}
    if(this.draft!==d||generation!==d.taskSearchGeneration)return;d.taskSearching=false;this.renderTaskResults();this.renderTaskSelect();
  }
  private async click(event: Event): Promise<void> {
    const button=(event.target as Element).closest<HTMLButtonElement>('[data-create-action]'),draft=this.draft;
    if(!button||!draft||draft.busy)return;
    const action=button.dataset.createAction;
    if (!this.taskIntegration && (action==='choose-task'||action==='skip')) return;
    if(action==='color'&&this.colors){
      const color=button.dataset.createColor;
      if(color===''||validColor(color))this.setColor(draft,color||undefined);
      return;
    }
    if(action==='close'){if(!draft.loading)this.dispose();return;}
    if(action==='add-todo'&&draft.result?.kind==='complete'&&draft.result.work&&this.addTodo){
      const id=draft.result.work.id;
      this.dispose();this.addTodo(id);return;
    }
    if(action==='submit'){
      if(!this.element||draft.loading||draft.result||draft.loadFailed)return;
      try{
        const period=readPeriodFields(this.element);
        if(period)draft.input.period=period;
        else delete draft.input.period;
      }catch(err){
        this.element.querySelector<HTMLElement>('[data-period-error]')!.textContent=errorText(err);
        return;
      }
    }
    if(action==='reload'){const captured=draft.context,mode=draft.input.mode;this.dispose();await this.open(captured,mode,draft.groups);return;}
    if(action==='captured'){this.chooseCaptured(draft);this.render();return;}
    if(action==='choose-task'){const task=draft.taskResults.find(t=>t.id===button.dataset.taskId);if(task){draft.selectedTask={...task};draft.input.taskId=task.id;this.renderTaskSelect();}return;}
    if(action==='choose-document'){
      const selected=draft.results.find(row=>row.id===button.dataset.documentId);
      if(!selected)return;
      this.selectDocument(draft,selected);this.render();return;
    }
    const operation=button.dataset.operation||'';
    if(action==='set-aside'||action==='repair'||action==='without-goal'){
      const pending=draft.pending.find(p=>p.id===operation),existing=pending&&existingRecovery(pending);
      if(!pending||!existing)return;
      const target=existing.title||pending.workId||'上次选中的文档';
      let decision;
      if(action==='set-aside'){
        decision={title:'保留记录，另建项目',accept:'保留并另建',
          message:`「${target}」的文档、关联和创建记录都会保留。之后仍需回来核对这条记录。`};
      }else if(action==='repair'){
        if(!pending.workId||!existing.goal.trim()){draft.error='旧创建记录没有可核对的目标，请人工核对文档';this.render();return;}
        decision=existing.repairAttempted
          ? {title:'核对上次修复',accept:'核对并继续',message:`检查「${target}」是否已写入以下目标。不会重复写入，核对一致后将继续完成剩余关联。\n\n${existing.goal}`}
          : {title:'补写项目目标',accept:'写入并继续',message:`把以下目标添加到「${target}」的文档顶部，再继续完成剩余关联。原文和已有关系都会保留。\n\n${existing.goal}`};
      }else{
        if(!existing.goal.trim()||existing.repairAttempted){draft.error='上次目标写入仍需核对，不能直接跳过';this.render();return;}
        decision={title:'跳过项目目标',accept:'跳过并继续',
          message:`继续创建「${target}」，不写入以下目标。原文和已有关系都会保留，之后可在项目中添加目标。\n\n${existing.goal}`};
      }
      draft.busy=true;
      try{
        if(!await askDecision(button,decision)||this.draft!==draft||!button.isConnected)return;
      }finally{draft.busy=false;}
    }
    draft.busy=true;draft.error='';this.render();
    try {
      if(action==='open-pending'){const p=draft.pending.find(p=>p.id===button.dataset.operation);if(p?.workId&&this.openDocument)await this.openDocument(p.workId);return;}
      if(action==='set-aside'){await this.creator.setAsideExistingCreation(operation,true);if(this.draft!==draft)return;draft.pending=await this.creator.pending();draft.deferred.add(operation);draft.result=null;draft.notice='上一条创建记录仍保留待核对。可以选择其他文档或新建主文档；原文档不能重复提交。';return;}
      if(action==='enter'&&draft.result?.work){await this.enter(draft.result.work.id);if(this.draft===draft)this.dispose();return;}
      const result=action==='submit'?await this.creator.submit({...draft.input,taskSelection:draft.selectedTask?{id:draft.selectedTask.id,title:draft.selectedTask.title,documentId:draft.selectedTask.documentId??null,projectId:draft.selectedTask.projectId??null}:undefined}):action==='repair'?await this.creator.repairExistingCreation(operation,true):action==='without-goal'?await this.creator.continueWithoutGoal(operation,true):await this.creator.resume(operation,action==='skip');
      if(this.draft!==draft)return;
      draft.result=result;
      if(this.colors&&draft.color&&action==='submit'&&result.kind==='complete'&&result.work){
        // Creation and palette overrides have separate stores. Never retry a
        // successful document creation or replace a pre-existing colour silently.
        try{await this.colors.set(result.work.id,draft.color,undefined,()=>this.draft===draft);}
        catch{draft.notice='项目已创建。颜色未更改，可点击项目名称旁的色块重新选择。';}
        if(this.draft!==draft)return;
      }
      if(result.work && this.onCreated && !this.notified.has(result.work.id)){
        this.notified.add(result.work.id);
        try{this.onCreated(result.work.id);}
        catch{draft.error='项目已建立，请手动刷新项目列表。';}
      }
      // Do not hide a success/partial result if re-reading local recovery metadata fails.
      try{draft.pending=await this.creator.pending();}catch(error){draft.error=`上次的创建记录读取失败：${errorText(error)}`;}
    }catch(error){if(this.draft===draft)draft.error=errorText(error);}
    finally{if(this.draft===draft){draft.busy=false;this.render();}}
  }
  private location(d:Draft):string {
    const notebook=d.notebooks.find(row=>row.id===d.input.notebookId);
    if(!notebook)return d.input.mode==='blank'?'选择笔记本后，在根目录创建主文档':'原笔记本暂不可核对';
    return notebook.name+(d.input.mode==='blank'?' › 根目录':' · 原文档位置');
  }
  private goalPreview(d:Draft):string {
    const goal=d.input.goal.trim().replace(/\s+/g,' ');
    if(!goal)return '';
    return (d.input.mode==='blank'?'目标 · ':'拟添加的目标 · ')+goal;
  }
  private templateBody(d:Draft):string {
    const template=d.input.template;
    if(!template)return '<small>空白文档，无预设章节。</small>';
    // The selected version is the same snapshot that submit will verify.
    const blocks=template.markdown.split('\n\n').map(block=>block.startsWith('## ')
      ? `<strong><span aria-hidden="true">## </span>${esc(block.slice(3))}</strong>`
      : `<span>${esc(block)}</span>`);
    return `<div class="sac-create-template" data-create-template-preview>${blocks.join('\n\n')}</div>`;
  }
  private preview(d:Draft):string {
    const current=d.input.mode==='current';
    if(current&&!d.selectedDocument)return '<p class="sac-create-selected">请选择一篇文档作为项目主文档。</p>';
    return `<section class="sac-create-selected" data-create-preview aria-label="主文档预览">
      <div class="sac-create-path">${pageIcon('document')}<span data-create-location>${esc(this.location(d))}</span></div>
      <h3 data-create-title>${esc(d.input.title.trim()||'未命名项目')}</h3>
      <p data-create-goal-summary>${esc(this.goalPreview(d))}</p>
      ${current?`<small>保留原文档的位置和正文。首次设置项目时，填写的目标会加在文首，已有目标会保留。</small>
        <details><summary>查看文档 ID</summary>${esc(d.input.documentId||'')}</details>`
        :`<div data-create-body>${this.templateBody(d)}</div>`}
    </section>`;
  }
  private documentFields(d:Draft):string {
    const current=d.input.mode==='current';
    const mode=`<label>主文档<select name="mode">
      <option value="blank" ${current?'':'selected'}>新建主文档</option>
      <option value="current" ${current?'selected':''}>使用现有文档</option>
    </select></label>`;
    if(current)return `<div class="sac-create-grid">${mode}
      <label>搜索现有文档<input name="documentSearch" value="${esc(d.query)}" placeholder="输入文档标题关键字" maxlength="100"></label>
      </div>
      ${d.context&&d.context.documentId!==d.input.documentId?`<button type="button" data-create-action="captured">使用当前文档 · ${esc(d.context.title)}</button>`:''}
      <div class="sac-create-results" data-create-results>${this.resultsMarkup(d)}</div>`;
    const options=d.notebooks.map(n=>`<option value="${esc(n.id)}" ${n.id===d.input.notebookId?'selected':''}>${esc(n.name)}</option>`).join('');
    const templates=listWorkTemplates().map(t=>`<option value="${t.id}" ${(d.input.template?.id||'blank')===t.id?'selected':''}>${esc(t.title)}</option>`).join('');
    return `<div class="sac-create-grid sac-create-storage">${mode}
      <label>保存位置<select name="notebook"><option value="">请选择笔记本</option>${options}</select></label>
      <label>文档模板<select name="template">${templates}</select></label>
      </div>${d.locationError?`<p data-create-location-warning ${d.input.notebookId?'hidden':''}>${esc(d.locationError)}</p>`:''}`;
  }
  private colorField(d:Draft):string{
    if(!this.colors)return '';
    const swatch=(name:string,value:string)=>
      `<button type="button" data-create-action="color" data-create-color="${value}" title="${name}" aria-label="${name}" aria-pressed="${(d.color??'')===value}"${value?' style="--swatch:'+value+'"':''}>${value?'':name}</button>`;
    return `<div class="sac-create-colors" role="group" aria-label="项目颜色">
      <span>项目颜色</span>${swatch('自动','')}${palette.map(([name,value])=>swatch(name,value)).join('')}
      <label>自选<input name="projectColor" type="color" aria-label="自选项目颜色" value="${d.color??palette[7][1]}" ${d.color&&!palette.some(([,value])=>value===d.color)?'data-chosen':''}></label>
    </div>`;
  }
  private render(): void {
    const d=this.draft,e=this.element;if(!d||!e)return;
    this.optionalGoal=e.querySelector<HTMLDetailsElement>('[data-create-optional="goal"]')?.open??this.optionalGoal;this.optionalTask=e.querySelector<HTMLDetailsElement>('[data-create-optional="task"]')?.open??this.optionalTask;
    const disabled=d.busy||d.loading?'disabled':'';
    const pending=d.pending.map(p=>{
      const existing=existingRecovery(p),canRepair=Boolean(existing?.goal.trim()),showRepair=canRepair&&!existing?.workReady,needsGoalChoice=showRepair&&!existing?.repairAttempted;
      const repairText=existing?.workReady
        ? '项目已创建，请继续核对剩余关联。不会重复写入目标。'
        : existing?.repairAttempted
        ? '上次修复结果尚未确认。再次点击只核对原文档，不会重新写入目标。'
        : '修复时会在原文档最上方补入目标，再读回核对；原有内容和关联保留。';
      return `<article><p>${existing?'上次选用的现有文档':'上次未完成的文档创建'}：${esc(existing?.title||p.workId||'结果尚未确认')}。${d.deferred.has(p.id)?'记录已保留，可以另建项目。':''}</p><details><summary>核对信息</summary>${esc(p.id)}${p.workId?` · 文档 ${esc(p.workId)}`:''}</details>${canRepair?`<p class="sac-create-repair-goal">上次填写的目标：${esc(existing!.goal)}</p><p>${repairText}</p>`:''}${p.workId&&this.openDocument?`<button data-create-action="open-pending" data-operation="${esc(p.id)}" ${disabled}>打开问题文档</button> `:''}${showRepair?`<button data-create-action="repair" data-operation="${esc(p.id)}" ${disabled}>${existing!.repairAttempted?'核对修复结果':'补写上次的目标'}</button> `:''}${needsGoalChoice?`<button data-create-action="without-goal" data-operation="${esc(p.id)}" ${disabled}>跳过目标，继续创建</button> `:''}${!showRepair?`<button data-create-action="resume" data-operation="${esc(p.id)}" ${disabled}>${existing?.workReady?'继续核对剩余关联':'核对并继续'}</button> `:''}${this.taskIntegration&&!showRepair&&pendingHasTask(p)?`<button data-create-action="skip" data-operation="${esc(p.id)}" ${disabled}>核对并跳过任务</button>`:''}${existing?` <button data-create-action="set-aside" data-operation="${esc(p.id)}" ${disabled}>保留记录，另建项目</button><p>另建时仍会保留原文档、已有关联和创建记录；重启后须继续核对。</p>`:''}</article>`;
    }).join('');
    const taskFields=this.taskIntegration?`<label>最近未完成任务 · 可选<select name="task">${this.taskOptionsMarkup(d)}</select></label><label>搜索其他未完成任务<input name="taskSearch" value="${esc(d.taskQuery)}" placeholder="搜索任务标题或备注" maxlength="100"></label><div class="sac-create-results" data-create-task-results>${this.taskResultsMarkup(d)}</div><p data-create-task-availability>${d.taskError?`最近任务暂不可用：${esc(d.taskError)}。仍可搜索或不关联任务。`:''}</p>`:'';
    const fields=!d.result&&d.pending.every(p=>d.deferred.has(p.id))?`<fieldset ${disabled}>
      ${d.input.mode==='current'?this.documentFields(d):''}
      <div class="sac-create-grid sac-create-identity">
        ${d.input.mode==='blank'?`<label>项目名称<input name="title" autocomplete="off" required value="${esc(d.input.title)}" placeholder="例如，行业研究"></label>`:
          `<label>项目名称<input readonly value="${esc(d.input.title)}" placeholder="使用所选文档标题"></label>`}
        <label>分组（可选）${choiceInput('分组','group',d.input.group)}</label>
      </div>
      ${this.colorField(d)}
      <div class="sac-create-period">${periodFields}<div role="alert" data-period-error></div>
        <small>可只填开始或截止日期。</small></div>
      ${d.deferred.size?'<p>请新建主文档或明确选择其他文档，原问题文档仍需核对。</p>':''}
      <details class="sac-create-optional" data-create-optional="goal" ${this.optionalGoal?'open':''}>
        <summary>项目目标（可选）</summary>
        <label>希望达成什么<textarea name="goal" rows="2" placeholder="简短描述想达成的结果">${esc(d.input.goal)}</textarea></label>
      </details>
      ${this.taskIntegration?`<details class="sac-create-optional" data-create-optional="task" ${this.optionalTask?'open':''}>
        <summary>关联任务（可选）<span data-create-task-summary>${d.selectedTask?esc(d.selectedTask.title):'暂不关联'}</span></summary>${taskFields}</details>`:''}
      ${d.input.mode==='blank'?this.documentFields(d):''}
      ${d.loading?'':this.preview(d)}
      <button data-create-action="submit" ${d.loading||d.loadFailed||(d.input.mode==='current'&&!d.input.documentId)?'disabled':''}>${d.busy?'正在保存并核对…':d.input.mode==='blank'?'创建项目':'用此文档建立项目'}</button>
    </fieldset>`:'';
    const result=d.result?`<p role="status">${esc(d.result.message)}</p>
      ${d.result.work?`${this.addTodo&&d.result.kind==='complete'?`<button data-create-action="add-todo" ${disabled}>＋ ${taskLabels.create}</button>`:
         !this.taskIntegration&&d.result.kind==='complete'?'<p>打开「项目任务」即可添加任务。</p>':''}
        <button data-create-action="enter" ${disabled}>进入项目</button>`:''}`:'';
    e.innerHTML=`<section class="sac-create-form" role="dialog" aria-modal="true" aria-label="${createProjectLabel}">
      <header><h2>${d.result?.work?esc(d.result.work.title||projectLabel):createProjectLabel}</h2><button data-create-action="close" ${disabled}>关闭</button></header>
      ${d.loading?'<p>正在读取保存位置和上次的创建记录…</p>':''}
      ${d.notice?`<p role="status">${esc(d.notice)}</p>`:''}
      ${d.error?`<p role="alert">${esc(d.error)}</p>`:''}${result}
      ${pending?`<section class="sac-create-recovery"><h3>上次创建未完成</h3><p>先确认已建立的文档和剩余步骤，避免重复创建。</p>${pending}</section>`:''}
      ${fields}${d.error&&!d.busy?'<button data-create-action="reload">重新读取表单</button>':''}
    </section>`;
    const group=e.querySelector<HTMLInputElement>('input[name=group]');
    if(group)bindChoices(group,d.groups?.names??[],groupSuggestions);
    if(e.querySelector('.sac-period-fields'))fillPeriod(e,d.input.period);
    const target=e.querySelector<HTMLElement>('[name="title"]:enabled,[name="documentSearch"]:enabled,[data-create-action="enter"]:enabled')
      ?? e.querySelector<HTMLElement>('button:enabled');
    target?.focus({preventScroll:true});
  }
}

export const WORK_CREATE_CSS=`

.sac-create-overlay{position:fixed;inset:0;z-index:100;background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background,CanvasText) 35%,transparent));display:flex;align-items:center;justify-content:center;padding:16px}
.sac-create-form{${surfaceTokens}box-sizing:border-box;width:610px;max-width:100%;max-height:90vh;overflow:auto;padding:22px;border-radius:16px;box-shadow:var(--b3-dialog-shadow);overflow-wrap:anywhere}
.sac-create-form header{display:flex;gap:12px;justify-content:space-between;align-items:center;margin-bottom:18px}
.sac-create-form h2{font-size:19px;line-height:1.35;margin:0}
.sac-create-form fieldset{border:0;padding:0;margin:0;min-width:0}
.sac-create-form label{display:flex;flex-direction:column;gap:5px;margin:10px 0;min-width:0;color:var(--hwb-label);font-size:13px}
.sac-create-form input,.sac-create-form textarea,.sac-create-form select,.sac-create-form button{box-sizing:border-box;font:14px/1.5 var(--hwb-font);padding:7px 10px;border:1px solid var(--hwb-line);border-radius:8px;background:var(--hwb-paper);color:var(--hwb-ink);min-width:0;max-width:100%}
.sac-create-form textarea{resize:vertical}
.sac-create-form p{margin:8px 0;line-height:1.6}
.sac-create-form [role=alert]{color:var(--b3-theme-error)}
.sac-create-form button{cursor:pointer;background:var(--hwb-wash);border-color:transparent}
.sac-create-form button:enabled:hover{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-create-form button:disabled{opacity:.5;cursor:default}
.sac-create-form :is([data-create-action=submit],[data-create-action=enter],[data-goal-action=submit]){width:100%;margin-top:14px;font-weight:600;background:var(--hwb-accent);color:var(--b3-theme-on-primary)}
.sac-create-form :is([data-create-action=submit],[data-create-action=enter],[data-goal-action=submit]):enabled:hover{background:var(--hwb-link);color:var(--b3-theme-on-primary)}
.sac-create-form header button{flex-shrink:0;background:transparent;padding:4px 8px;color:var(--hwb-link)}
.sac-create-form :focus-visible{outline:2px solid var(--hwb-accent);outline-offset:2px}
.sac-create-form summary{cursor:pointer}
.sac-create-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-bottom:12px}
${periodStyles}
.sac-create-grid label,.sac-create-period label{margin:0}
.sac-create-period{margin:14px 0 10px}
.sac-create-period small{display:block;color:var(--hwb-label);margin-top:6px;font-size:12px}
.sac-create-storage{grid-template-columns:repeat(3,minmax(0,1fr));border-top:1px solid var(--hwb-line);padding-top:14px;margin-top:12px}
.sac-create-form [name=title]{font-weight:550}
.sac-create-form [data-create-action=add-todo]{margin-top:8px;color:var(--hwb-link);background:var(--hwb-soft)}
.sac-create-grid select{text-overflow:ellipsis}
.sac-create-colors{display:flex;align-items:center;flex-wrap:wrap;gap:6px;color:var(--hwb-label);font-size:13px}
.sac-create-colors>span{margin-inline-end:3px}
.sac-create-colors button{padding:3px;display:grid;place-items:center;background:transparent;border:0;color:inherit;font-size:13px}
.sac-create-colors [data-create-color=""]{padding:3px 7px}
.sac-create-colors [data-create-color=""][aria-pressed=true]{background:var(--hwb-soft);color:var(--hwb-link)}
.sac-create-colors button:not([data-create-color=""])::before{content:"";width:17px;height:17px;border-radius:50%;background:var(--swatch);box-shadow:inset 0 0 0 1px var(--hwb-line)}
.sac-create-colors [aria-pressed=true]::before{outline:2px solid var(--swatch);outline-offset:2px}
.sac-create-colors label{display:inline-flex;flex-direction:row;align-items:center;gap:5px;margin:0;cursor:pointer}
.sac-create-colors input{width:24px;height:24px;cursor:pointer;padding:0 2px;border-radius:5px}
.sac-create-colors input[data-chosen]{outline:2px solid var(--hwb-accent);outline-offset:1px}
.sac-create-results{max-height:160px;overflow:auto;display:grid;gap:4px}
.sac-create-results button{text-align:left}
.sac-create-optional{margin:6px 0}
.sac-create-optional summary{font-size:13px;line-height:2;color:var(--hwb-link)}
.sac-create-optional summary span{margin-left:8px;color:var(--hwb-label)}
.sac-create-selected,.sac-create-recovery{padding:14px 16px;background:var(--hwb-wash);border-radius:11px;margin-top:12px}
.sac-create-path{display:flex;align-items:center;gap:6px;color:var(--hwb-label);font-size:12px}
.sac-create-path svg{flex-shrink:0;color:var(--hwb-link)}
.sac-create-selected h3{margin:6px 0 2px;font-size:17px;line-height:1.5}
.sac-create-selected small,.sac-create-selected details{font-size:13px;color:var(--hwb-label)}
.sac-create-selected details{margin-top:6px}
.sac-create-selected [data-create-goal-summary]{font-size:13px;margin:4px 0}
.sac-create-template{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:7px 18px;font-size:13px;padding-top:10px;margin-top:10px;border-top:1px solid var(--hwb-line)}
.sac-create-template strong span{display:none}
.sac-create-template>span{color:var(--hwb-label)}
.sac-create-recovery article{padding:12px 0;border-top:1px solid var(--hwb-line)}
.sac-create-recovery h3{margin:0}
.sac-create-form [hidden],.sac-create-form p:empty{display:none}
.sac-create-form [data-period-error]:empty{display:none}
@media(max-width:480px){
  .sac-create-form{padding:16px}
  .sac-create-overlay{padding:10px}
  .sac-create-grid{grid-template-columns:minmax(0,1fr)}
  .sac-create-template{gap:8px}
}

`;
