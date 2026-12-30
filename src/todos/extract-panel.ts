import {bindDates} from '../work/date-menu.ts';
import {CodexConnection} from '../model-chat/subscription.ts';
import {taskDestination,taskLabels} from './labels.ts';
import {isValidDocumentRootId} from '../core.ts';
import type {AiChoice,TodoAssistant} from './assistant.ts';
import {categoryInput,categoryName,categoryNames,bindCategory} from '../category.ts';
import {todayKey} from './date.ts';
import {validDate} from './timing.ts';
import {UnconfirmedAppend} from './inbox-id.ts';
import type {TodoService} from './service.ts';
import type {WorkGroupScope} from './types.ts';

type Options={signal:AbortSignal;taskColors?:import('../work/task-color.ts').TaskColors;draft:string;category?:string;source?:string;workId?:string;workTitle?:string;
  group?:WorkGroupScope;verifyWork?:(id:string,group?:WorkGroupScope)=>Promise<void>;onBusy:(writing:boolean)=>void;onSaved:(count:number,category?:string)=>void};
type Suggestion=Awaited<ReturnType<TodoAssistant['extract']>>[number];
type Input=Parameters<TodoService['add']>[0];
const message=(error:unknown)=>error instanceof Error?error.message:'暂时无法完成操作，请稍后重试。';

export const EXTRACT_CSS=`
.hwb-inbox .to-extract{display:grid;gap:10px;min-width:0}
.hwb-inbox .to-extract fieldset{min-width:0;padding:0;border:0;margin:0}
.hwb-inbox .to-extract .to-line{flex-wrap:wrap}
.hwb-inbox .to-extract select{max-width:100%}
.hwb-inbox .to-extract textarea{font:inherit;line-height:1.6;resize:vertical;display:block;min-height:80px;width:100%;max-height:32vh;box-sizing:border-box;background:var(--mist);border:1px solid transparent;border-radius:12px;padding:10px 12px;color:var(--ink);margin:10px 0}
.hwb-inbox .to-extract textarea:focus{outline:2px solid var(--to-accent)}
.hwb-inbox .to-extract :is(small,output){color:var(--hint);font-size:12px;overflow-wrap:anywhere}
.hwb-inbox .to-extract label{display:inline-flex;align-items:center;gap:4px;font-size:13px}
.hwb-inbox .to-extract input[type=checkbox]{accent-color:var(--to-accent);margin:0 3px}
.hwb-inbox .to-extract [data-candidates]{max-height:38vh;overflow:auto;overscroll-behavior:contain;padding-inline:3px;margin:6px -3px}
.hwb-inbox .to-extract [data-entry]{border-top:1px solid var(--line);padding:10px 0;display:grid;gap:5px}
.hwb-inbox .to-extract [data-entry] input:not([type=checkbox]){padding:4px 6px;font-size:13px}
.hwb-inbox .to-extract [data-entry] .to-line+.to-line{padding-left:24px}
.hwb-inbox .to-extract [data-entry]:disabled input{opacity:.65}
.hwb-inbox .to-extract [data-dest]{padding:8px 0}
.hwb-inbox .to-extract [data-work-title]{overflow-wrap:anywhere}
.hwb-inbox .to-extract [data-batch-work]{max-width:15em;text-overflow:ellipsis}
`;

/** Only the explicit extraction action may send text. Only checked rows are
 * passed to TodoService. Acknowledgements belong to this one preview. */
export class ExtractPanel {
  private readonly host:HTMLElement;
  private models:AiChoice[]=[];
  private subscription?:CodexConnection;
  private catalog?:AbortController;
  private writing=false;
  private extracting=false;
  private saved=0;
  private caution=false;
  constructor(root:HTMLElement,private api:TodoService,private assistant:TodoAssistant,private opts:Options){
    const host=this.host=root.ownerDocument.createElement('div');
    if(opts.signal.aborted)return;
    host.className='to-extract';
    host.innerHTML=`<fieldset data-input>
      <div class="to-line">
        <select data-kind aria-label="接入方式"><option value="">选择接入方式</option><option value="api">API</option><option value="codex">Codex</option></select>
        <select class="to-spacer" data-model aria-label="提取任务的模型" disabled><option>选择模型</option></select>
        <button type="button" data-reload disabled>刷新</button>
      </div>
      <div data-subscription hidden></div>
      <textarea rows="4" aria-label="将发送的文本" placeholder="写下安排，或粘贴要整理的对话片段"></textarea>
      <div class="to-line"><small class="to-spacer">仅发送框内文字和今天的日期，预览后再添加。<br><span data-count></span></small>
        <button type="button" class="to-primary" data-generate disabled>提取任务</button></div>
    </fieldset>
    <fieldset data-confirm hidden>
      <div class="to-line"><label><input type="checkbox" data-all>全选</label><span class="to-spacer"></span>
      <button type="button" data-adjust>调整输入</button></div>
      <div data-candidates></div>
      <div data-dest class="to-line">
        <span data-write-target></span><select data-notebook class="to-spacer" aria-label="存放收集箱的笔记本" hidden></select>
        <label hidden>归属 <select data-batch-work aria-label="所选任务的项目"></select></label>
        <label data-batch-category></label>
        <label hidden><input type="checkbox" data-work><span data-work-title></span></label>
        <label hidden><input type="checkbox" data-source>保留来源链接</label>
      </div>
      <div class="to-line"><small class="to-spacer">可修改任务名称、计划、截止时间和重要标记。</small>
        <button type="button" data-save class="to-primary" disabled>确认添加</button></div>
    </fieldset>
    <output tabindex="-1" aria-live="polite"></output>`;
    this.subscription=new CodexConnection(this.get('[data-subscription]'),assistant,()=>void this.loadModels(),
      busy=>{this.get('[data-reload]').disabled=busy;});
    opts.signal.addEventListener('abort',()=>this.subscription?.hide(),{once:true});
    this.get('[data-work-title]').textContent='关联项目「'+(opts.workTitle||'未命名')+'」';
    root.append(host);
    opts.signal.addEventListener('abort',()=>{this.catalog?.abort();this.models=[];host.remove();},{once:true});
    const text=this.get('textarea');
    text.value=opts.draft;
    text.oninput=()=>this.sync();
    this.get('[data-kind]').onchange=this.get('[data-reload]').onclick=()=>void this.loadModels();
    this.get('[data-model]').onchange=()=>this.sync();
    this.get('[data-generate]').onclick=()=>void this.extract();
    this.get('[data-adjust]').onclick=()=>{
      if(this.writing||this.saved||this.caution)return;
      this.get('[data-candidates]').replaceChildren();this.get('[data-confirm]').hidden=true;
      this.get('[data-input]').hidden=false;this.notice('');this.sync();text.focus();
    };
    this.get('[data-all]').onchange=()=>{
      for(const c of this.available())c.checked=this.get('[data-all]').checked;
    };
    this.get('[data-confirm]').onchange=()=>this.selection();
    this.get('[data-save]').onclick=()=>void this.save();
    this.sync();text.focus();
  }
  private get<T extends HTMLElement=HTMLInputElement>(selector:string,base:ParentNode=this.host){
    return base.querySelector<T>(selector)!;
  }
  private notice(text:string){this.get('output').textContent=text;}
  // Keep Escape in the dialog while a fieldset is disabled. Do not take
  // focus back if the reader moved on during an asynchronous request.
  private pending(fields:HTMLElement){
    const status=this.get('output');
    if(fields.contains(this.host.ownerDocument.activeElement))status.focus({preventScroll:true});
    fields.setAttribute('disabled','');
    return (target:HTMLElement|undefined)=>{
      if(target && this.host.ownerDocument.activeElement===status)target.focus({preventScroll:true});
    };
  }
  private option(label:string,value:string){
    const o=this.host.ownerDocument.createElement('option');o.textContent=label;o.value=value;return o;
  }
  private selected(){
    return this.models[this.get<HTMLSelectElement>('[data-model]').selectedIndex];
  }
  private sync(){
    const text=this.get('textarea').value;
    this.get('[data-count]').textContent=text.length>8000?'内容过长，请精简至 8000 字以内。':text.length+' / 8000';
    this.get('[data-generate]').disabled=!this.selected()||!text.trim()||text.length>8000||this.extracting;
  }
  private async loadModels(){
    this.subscription?.hide();
    this.catalog?.abort();
    const kind=this.get('[data-kind]').value;
    const select=this.get<HTMLSelectElement>('[data-model]');
    this.models=[];select.disabled=true;this.get('[data-reload]').disabled=!kind;
    select.replaceChildren(this.option(kind?'正在读取…':'选择模型',''));this.notice('');this.sync();
    if(kind!=='api'&&kind!=='codex')return;
    const request=this.catalog=new AbortController();
    try{
      const list=await this.assistant.catalog(kind,request.signal);
      if(request.signal.aborted)return;
      this.models=list.filter(m=>m.kind===kind);
      select.replaceChildren(...this.models.map((m,i)=>this.option(m.label,String(i))));
      if(!this.models.length){
        select.append(this.option('无可用模型',''));
        if(kind==='codex')this.subscription?.show();
        else this.notice('请先在模型对话中配置可用模型，再点刷新。');
      }else select.disabled=false;
    }catch(error){
      if(request.signal.aborted)return;
      select.replaceChildren(this.option('模型暂不可用',''));this.notice(message(error));
    }
    this.sync();
  }
  private async extract(){
    const choice=this.selected(),{signal}=this.opts,text=this.get('textarea').value;
    if(this.extracting||this.writing||signal.aborted||!choice||!text.trim()||text.length>8000||this.get('[data-input]').hidden)return;
    this.extracting=true;
    const resume=this.pending(this.get('[data-input]'));
    this.notice('正在提取任务，尚未写入思源…');
    try{
      const rows=await this.assistant.extract(choice,text,todayKey(),signal);
      if(signal.aborted)return;
      if(!rows.length){this.notice('没有找到明确的任务，请补充要做的事。');return;}
      const list=this.get('[data-candidates]');
      list.replaceChildren(...rows.map((r,i)=>this.row(r,i+1)));list.scrollTop=0;
      this.get('[data-work]').parentElement!.hidden=!!this.opts.group||!isValidDocumentRootId(this.opts.workId);
      this.get('[data-source]').parentElement!.hidden=!isValidDocumentRootId(this.opts.source);
      this.get('[data-input]').hidden=true;
      this.get('[data-confirm]').hidden=false;
      this.selection();
      await this.destination();
    }catch(error){
      if(!signal.aborted){
        const reason=message(error);
        this.notice(reason.includes('收集箱或可用的文档')?'请先打开一篇思源文档，再从该文档提取任务，或先建立收集箱。':reason);
      }
    }finally{
      this.extracting=false;
      if(!signal.aborted){
        this.get('[data-input]').disabled=false;this.sync();
        resume(this.get('[data-input]').hidden?this.available()[0]:this.get('textarea'));
      }
    }
  }
  private async destination(){
    const {signal}=this.opts,confirm=this.get('[data-confirm]'),select=this.get('[data-notebook]');
    confirm.disabled=true;select.hidden=true;
    this.notice('正在核对收集箱…');
    try{
      const state=await this.api.read();
      if(signal.aborted)return;
      this.get('[data-write-target]').textContent=state.inbox?taskDestination(state.inbox.title):'存放收集箱的笔记本';
      const {group,workId}=this.opts;
      const owner=this.get<HTMLSelectElement>('[data-batch-work]');
      if(group&&!owner.childElementCount){
        const placeholder=this.option(group.works.size?'请选择项目':'本组暂无项目','');
        placeholder.disabled=true;
        owner.append(placeholder);
        for(const [id,name] of group.works)if(isValidDocumentRootId(id))owner.append(this.option(name,id));
        owner.value=workId&&group.works.has(workId)?workId:owner.options.length===2?owner.options[1].value:'';
        owner.parentElement!.hidden=false;
      }
      const category=this.get('[data-batch-category]');
      if(!category.childElementCount){
        category.innerHTML='所选标签 '+categoryInput('category',this.opts.category);
        bindCategory(category.querySelector('input')!,categoryNames(state.items,group),this.opts.taskColors);
      }
      if(!state.inbox){
        const books=await this.api.kernel.notebooks();
        if(signal.aborted)return;
        const list=books.filter(b=>isValidDocumentRootId(b.id)&&(!state.pendingInbox||b.id===state.pendingInbox.box));
        if(!list.length)throw Error('请打开存放收集箱的笔记本，再重试。');
        select.hidden=false;
        select.replaceChildren(this.option('选择笔记本…',''),...list.map(b=>this.option(b.title,b.id)));
        if(state.pendingInbox)select.value=state.pendingInbox.box!;
      }
      this.notice(state.inbox?'勾选要添加的任务。':'首次使用，请指定收集箱所在笔记本。');
      confirm.disabled=false;this.selection();
    }catch(error){
      if(signal.aborted)return;
      this.notice(message(error));
      const retry=this.host.ownerDocument.createElement('button');
      retry.type='button';retry.textContent='重试读取收集箱';retry.onclick=()=>void this.destination();
      this.get('output').append(retry);
    }
  }
  private row(s:Suggestion,n:number){
    const row=this.host.ownerDocument.createElement('fieldset');row.dataset.entry='';
    row.innerHTML=`<div class="to-line"><input type="checkbox" data-choose aria-label="选择第 ${n} 项">
      <input class="to-spacer" data-title-edit maxlength="500" aria-label="第 ${n} 项${taskLabels.name}"></div>
      <div class="to-line"><label>计划<input type="date" data-day aria-label="第 ${n} 项计划日期"></label><input type="time" data-time aria-label="第 ${n} 项计划时间">
      <button type="button" data-add-deadline aria-label="第 ${n} 项添加截止日期">＋ 截止</button>
      <label><input type="checkbox" data-important>重要</label></div><small></small>`;
    this.get('[data-title-edit]',row).value=s.title;
    const populate=(prefix:string,value?:string)=>{
      const day=this.get('[data-'+prefix+'day]',row),time=this.get('[data-'+prefix+'time]',row);
      day.value=value?.slice(0,10)??'';time.value=value?.slice(11)??'';
      day.onchange=()=>{if(!day.value)time.value='';};
      return day;
    };
    populate('',s.due);bindDates(row);
    const add=this.get('[data-add-deadline]',row);
    const expand=(value?:string)=>{
      if(add.hidden)return;
      const line=row.ownerDocument.createElement('div');
      line.className='to-line';
      line.innerHTML=`<label>截止<input type="date" data-deadline-day aria-label="第 ${n} 项截止日期"></label>
        <input type="time" data-deadline-time aria-label="第 ${n} 项截止时间">
        <button type="button" data-remove-deadline aria-label="移除第 ${n} 项截止日期">移除</button>`;
      add.hidden=true;add.parentElement!.after(line);
      this.get('[data-remove-deadline]',line).onclick=()=>{line.remove();add.hidden=false;add.focus();};
      const day=populate('deadline-',value);bindDates(line);
      if(!value)day.focus();
    };
    add.onclick=()=>expand();
    if(s.deadline)expand(s.deadline);
    this.get('[data-important]',row).checked=!!s.important;
    return row;
  }
  private available(){
    return Array.from(this.host.querySelectorAll<HTMLInputElement>('[data-entry]:not(:disabled) [data-choose]'));
  }
  private selection(){
    const available=this.available(),n=available.filter(input=>input.checked).length;
    const all=this.get('[data-all]'),save=this.get('[data-save]'),book=this.get('[data-notebook]');
    all.disabled=!available.length;all.checked=!!n&&n===available.length;all.indeterminate=!!n&&!all.checked;
    save.disabled=!n||(!book.hidden&&!book.value)||!!(this.opts.group&&!this.opts.group.works.has(this.get('[data-batch-work]').value));
    save.textContent=n?'确认添加 '+n+' 项':'确认添加';
  }
  private input(row:HTMLElement):Input{
    const field=(key:string)=>this.get('[data-'+key+']',row);
    const title=field('title-edit').value.replace(/\u200b/g,'').trim();
    if(!title||title.length>500||/[\x00-\x1f\x7f\u2028\u2029]/.test(title))throw Error('请填写任务名称，最多 500 字。');
    const readDate=(prefix:string,label:string)=>{
      const day=field(prefix+'day'),time=field(prefix+'time');
      const value=day.value+(time.value?'T'+time.value:'');
      if(!day.validity.valid||!time.validity.valid||(value&&!validDate(value))){
        throw Error('请核对'+label+'日期。设置时间时也需要选择日期。');
      }
      return value;
    };
    const due=readDate('','计划');
    const deadline=row.querySelector('[data-deadline-day]')?readDate('deadline-','截止'):'';
    const book=this.get('[data-notebook]');
    const workId=this.opts.group?this.get('[data-batch-work]').value:this.get('[data-work]').checked?this.opts.workId:undefined;
    if(this.opts.group&&(!isValidDocumentRootId(workId)||!this.opts.group.works.has(workId)))throw Error('请选择本组的项目。');
    return {title,notebook:book.hidden?undefined:book.value,source:this.get('[data-source]').checked?this.opts.source:undefined,
      fields:{category:categoryName(this.get('[name=category]').value)||undefined,important:field('important').checked,due:due||undefined,deadline,workId}};
  }
  private async save(){
    const confirm=this.get('[data-confirm]'),{signal}=this.opts;
    if(this.writing||signal.aborted||this.extracting||confirm.hidden||confirm.disabled||this.get('[data-save]').disabled)return;
    const chosen=this.available().filter(input=>input.checked).map(input=>input.closest('fieldset')!);
    if(!chosen.length)return;
    let batch:Input[];
    try{batch=chosen.map(row=>this.input(row));}
    catch(error){this.notice(message(error));return;}
    if(new Set(batch.map(item=>JSON.stringify([item.title,item.fields.due,item.fields.deadline]))).size!==batch.length){
      this.notice('所选任务的名称和时间重复。请修改名称或取消重复勾选。');return;
    }
    const before=this.saved;
    this.writing=true;this.opts.onBusy(true);
    const resume=this.pending(confirm);
    this.notice('正在添加任务…');
    try{
      for(const [i,input] of batch.entries()){
        if(signal.aborted)return;
        const row=chosen[i];
        try{
          // Resolve the chosen workspace immediately before each append.
          // Previously acknowledged rows must never be repeated after a move.
          if(this.opts.group||input.fields.workId){
            if(!this.opts.verifyWork||!isValidDocumentRootId(input.fields.workId))throw Error('请重新选择项目。');
            await this.opts.verifyWork(input.fields.workId,this.opts.group);
            if(signal.aborted)return;
          }
          const result=await this.api.add(input);
          if(signal.aborted)return;
          this.saved++;row.disabled=true;
          this.get('small',row).textContent=result.warning||'已添加';
          if(result.warning)this.caution=true;
        }catch(error){
          if(signal.aborted)return;
          if(error instanceof UnconfirmedAppend){
            row.disabled=true;this.caution=true;this.get('small',row).textContent=error.message;
          }
          this.notice('已添加 '+this.saved+' 项。'+message(error));return;
        }
      }
      this.notice('已添加 '+this.saved+' 项。'+(this.caution?'请核对列表中标记的项目，避免重复添加。':''));
    }finally{
      this.writing=false;this.opts.onBusy(false);
      if(!signal.aborted){
        confirm.disabled=false;this.get('[data-adjust]').hidden=this.caution||this.saved>0;
        this.selection();
        resume(this.available()[0]);
        // A partially successful batch must also refresh the parent list.
        if(this.saved>before)this.opts.onSaved(this.saved-before,batch[0].fields.category);
      }
    }
  }
}
