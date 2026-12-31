import {textModelPicker} from '../todos/text-model-picker.ts';
import {choiceDisplay,type AiChoice,type TodoAssistant} from '../todos/assistant.ts';
import {taskLabels,taskReceipt} from '../todos/labels.ts';
import type {TodoService} from '../todos/service.ts';
import type {TodoRef} from '../todos/types.ts';
import {todayKey} from '../todos/date.ts';
import {validDate} from '../todos/timing.ts';
import {journalId} from '../work/local-journal.ts';
import {categoryDefault} from '../work/task-tint.ts';
import {BridgeError} from '../bridge.ts';
import {review,submit,type Selection,type Project} from './commit.ts';
// @ts-expect-error The supplied standalone extractor has no TypeScript declarations.
import {analyseCapture} from '../../scripts/shot/core.mjs';

type Options={
  window:Window; name:string; service:TodoService;
  assistant:(root?:string)=>TodoAssistant;
  projects:(signal:AbortSignal,id?:string)=>Promise<Project[]>;
  tags:()=>Promise<string[]>;
  tagColor?:(name:string)=>string;
  manageTags?:()=>Promise<void>;
  checkTag?:(tag:string)=>Promise<void>;
  openTask?:(id:string)=>Promise<void>;
  report:(text:string)=>void;
  changed:()=>void;
};
type Pref={enabled:boolean;key:string;choice?:AiChoice};
type ShotEvent={id:string;type:'capture'|'cancel'|'confirm'|'failed'|'view'|'manageTags';png?:string;rows?:Selection[];taskId?:string};
type Binding=Parameters<typeof submit>[1]['journal']&{
  close():void;update(id:string,state:object):void;ocr(id:string):Promise<{text:string}>;
};
type Candidate=Omit<Selection,'approved'|'category'|'projectId'|'note'>&{evidence:string};
type Batch={batchId:string;route:string;drafts:Candidate[];rejected:unknown[]};
type Ready={projects:Project[];tags:string[];inbox:TodoRef;batch:Parameters<typeof review>[0];choice:AiChoice};
type Receipt={id:string;title:string;destination:string};
type Session={id:string;abort:AbortController;ready?:Ready;busy?:boolean;receipts?:Set<string>;opening?:boolean};
const defaultKey='Ctrl+Alt+T';
const validKey=(key:string)=>/^(?:Ctrl\+Alt\+(?:Shift\+)?|Ctrl\+Shift\+|Alt\+Shift\+)(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(key)&&!key.endsWith('+F4');
export function shortcut(e:KeyboardEvent){
  if(e.metaKey||e.isComposing||e.repeat)return '';
  const key=[e.ctrlKey&&'Ctrl',e.altKey&&'Alt',e.shiftKey&&'Shift',e.code.replace(/^(Key|Digit)/,'')].filter(Boolean).join('+');
  return validKey(key)?key:'';
}
const unavailable='请在 Windows 版思源主窗口中使用快捷截图。';
const conflict='该快捷键已被占用或系统不允许注册，请更换组合键。';
const stale='模型或连接已变更，请在「快捷截图」重新选择。';
function currentChoice(models:AiChoice[],choice:AiChoice){
  const prior=choiceDisplay.get(choice);
  return models.find(m=>m.kind===choice.kind&&m.key===choice.key&&m.label===choice.label&&
    (!prior||prior.billing===choiceDisplay.get(m)?.billing));
}
function errorMessage(e:unknown){
  if(e instanceof BridgeError)return e.message;
  const code=(e as {code?:string})?.code;
  if(code==='MODEL_OUTPUT_INVALID')return '模型没有返回可核对的任务，请缩小选区。';
  if(code==='OCR_EMPTY'||code==='OCR_FAILED'||code==='OCR_TOO_LONG')return '无法读取有效文字，请重新框选清晰、较小的区域。';
  return '请检查收集箱、快捷截图模型和本机连接，再试一次。';
}
// Only the reviewer's explicit choices may assign a project, tag or note.
export function localCandidate(row:Candidate){
  const text=row.evidence.replace(/\s+/g,'');
  const cue=/今天|今[早晚]|明天|明[早晚]|后天|[本下]?周[一二三四五六日天]|星期[一二三四五六日天]|\d{1,2}[月./-]\d{1,2}|\d{1,2}[日号]|today|tomorrow|\b(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day\b/i.test(text);
  const clock=/\d{1,2}[:：]\d{2}|[一二三四五六七八九十\d]点|\d(?:am|pm)/i.test(text);
  const plannedDate=cue&&row.plannedDate&&validDate(row.plannedDate)?row.plannedDate:null;
  const dueDate=cue&&row.dueDate&&validDate(row.dueDate)?row.dueDate:null;
  return {id:row.id,title:row.title,evidence:row.evidence,projectId:null,
    plannedDate,dueDate,plannedTime:plannedDate&&clock?row.plannedTime:null,dueTime:dueDate&&clock?row.dueTime:null};
}

export class ScreenshotController {
  private pref:Pref={enabled:false,key:defaultKey};
  private active?:Session;
  private port?:Binding;
  private savedKey='';
  private workspace='';
  private scope='';
  private stopped=false;
  private problem='';
  constructor(private options:Options){}
  start(){
    if(this.savedKey||this.stopped)return;
    try{
      const win=this.options.window;
      this.workspace=(win as any).siyuan?.config?.system?.workspaceDir;
      if(!this.workspace)return;
      this.scope=journalId([this.options.name,this.workspace]);
      this.savedKey='duxing-shot-v1-'+this.scope;
      const p=JSON.parse(win.localStorage.getItem(this.savedKey)||'null');
      if(!p||typeof p.enabled!=='boolean'||!validKey(p.key))return;
      const c=p.choice;
      if(!c||!['api','codex'].includes(c.kind)||!/^[a-f0-9]{64}$/.test(c.key)||typeof c.label!=='string'||c.label.length>256)return;
      this.pref={enabled:p.enabled,key:p.key,choice:{kind:c.kind,key:c.key,label:c.label}};
      if(this.pref.enabled)this.bind(this.pref);
    }catch{
      if(this.pref.enabled){
        this.pref.enabled=false;
        try{this.options.window.localStorage.setItem(this.savedKey,JSON.stringify(this.pref))}catch{/* storage unavailable */}
        this.options.report(this.problem||unavailable);
      }
    }
  }
  private release(){
    this.active?.abort.abort();this.active=undefined;
    const old=this.port;this.port=undefined;
    try{old?.close()}catch{/* Main-process owner cleanup also releases the binding on teardown. */}
  }
  dispose(){this.stopped=true;this.release()}
  private bind(next:Pref){
    const {window:win,name}=this.options;
    const native=(win as any).require;
    this.problem=unavailable;
    if(!native||!this.workspace||native('process').platform!=='win32'||!/^[a-z0-9-]+$/.test(name))throw Error();
    const remote=native('@electron/remote'),owner=remote.getCurrentWebContents();
    const origin=new URL(owner.getURL());
    if(origin.origin!==win.location.origin||!origin.pathname.startsWith('/stage/build/app/')||
      !/^https?:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin.origin))throw Error();
    const file=native('path').join(this.workspace,'data','plugins',name,'screenshot','desktop.cjs');
    const api=remote.require(file);
    this.problem='快捷截图组件不可用，请检查插件安装和系统权限。';
    this.release();
    try{
      const port:Binding=api.install(owner.id,next.key,this.scope,(event:ShotEvent)=>{
        if(this.stopped||port!==this.port)return;
        this.event(event,port,next.choice!);
      });
      this.port=port;this.problem='';
    }catch(e){if(String(e).includes('CONFLICT'))this.problem=conflict;throw e}
  }
  private save(next:Pref){
    if(this.stopped||!this.savedKey)return unavailable;
    try{
      if(next.enabled)this.bind(next);
      else{this.problem='';this.release()}
    }catch{
      next={...next,enabled:false};
      this.release();
    }
    try{
      this.pref=next;
      this.options.window.localStorage.setItem(this.savedKey,JSON.stringify(next));
    }catch{
      this.pref.enabled=false;this.release();
      return '无法保存本机设置，快捷键已释放。';
    }
    return next.enabled?'已启用 '+next.key:this.problem||'已关闭，快捷键已释放。';
  }
  private event(e:ShotEvent,port:Binding,choice:AiChoice){
    if(e.type==='failed'){this.options.report('无法打开框选窗口，请检查桌面权限。');return}
    if(e.type==='cancel'){
      if(e.id===this.active?.id){this.active.abort.abort();this.active=undefined}
      return;
    }
    if(e.type==='capture'&&!this.active&&e.png){
      const s:Session={id:e.id,abort:new AbortController()};
      this.active=s;
      void this.analyze(s,port,choice,e.png).catch(error=>{
        if(this.active===s)port.update(s.id,{type:'result',title:'未添加任务',message:errorMessage(error)});
      });
    }else if(this.active?.id===e.id&&this.active.ready&&!this.active.busy){
      if(e.type==='confirm'&&Array.isArray(e.rows))void this.confirm(this.active,port,e.rows);
      if(e.type==='manageTags'&&this.options.manageTags)void this.manageTags(this.active,port);
    }else if(e.type==='view'&&this.active?.id===e.id&&e.taskId&&this.active.receipts?.has(e.taskId)){
      void this.view(this.active,port,e.taskId);
    }
  }
  private tagFields(tags:string[]){
    return {tags,tagColors:tags.map(tag=>this.options.tagColor?.(tag)??categoryDefault(tag))};
  }
  private async manageTags(s:Session,port:Binding){
    s.busy=true;
    let update:object;
    try{
      await this.options.manageTags!();
      if(this.active!==s)return;
      const tags=await this.options.tags();
      if(this.active!==s)return;
      update={type:'tags',...this.tagFields(tags),message:'任务标签已刷新。'};
      s.ready!.tags=tags;
    }catch{
      update={type:'tags',message:'无法刷新任务标签，请重新打开「管理标签」。'};
    }
    if(this.active!==s)return;
    s.busy=false;
    port.update(s.id,update);
  }
  private async view(s:Session,port:Binding,id:string){
    if(s.opening)return;
    s.opening=true;
    let failed=!this.options.openTask;
    try{await this.options.openTask?.(id)}
    catch{failed=true}
    finally{s.opening=false}
    if(this.active===s&&!this.stopped)port.update(s.id,{type:'view-result',taskId:id,failed});
  }
  private async analyze(s:Session,port:Binding,choice:AiChoice,png:string){
    const {signal}=s.abort;
    const send=(state:object)=>{signal.throwIfAborted();port.update(s.id,state)};
    const progress=(title:string)=>send({type:'progress',title,message:choice.label});
    progress('正在核对模型…');
    const {inbox}=await this.options.service.read();
    if(!inbox)return send({type:'result',title:'请先设置收集箱',message:'打开工作台的收集箱，选择存放任务的笔记本。'});
    const assistant=this.options.assistant(inbox.id);
    const model=await assistant.screenshotModel(choice,signal);
    signal.throwIfAborted();
    const raw=atob(png),bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    const batch:Batch=await analyseCapture({
      capture:{id:s.id,mime:'image/png',bytes},model,today:todayKey(),
      timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,allowImage:true,allowText:true,signal,
      ocr:async()=>{
        progress('正在本机识别文字…');
        try{
          const result=await port.ocr(s.id);
          if(!result?.text||result.text.length>8000)throw Error();
          return result;
        }catch{throw Object.assign(Error(),{code:'OCR_FAILED'})}
      },
      ai:(r:Parameters<TodoAssistant['screenshotTurn']>[1])=>{
        progress(r.kind==='vision'?'正在识别选区…':'正在从文字提炼任务…');
        return assistant.screenshotTurn(choice,r,r.kind==='vision'?png:'',signal);
      }
    });
    signal.throwIfAborted();
    if(!batch.drafts.length)return send({type:'result',title:'没有可添加的任务',message:'请框选包含明确任务要求的内容。'});
    const [projects,tags,models]=await Promise.all([this.options.projects(signal),this.options.tags(),assistant.catalog(choice.kind,signal)]);
    const current=currentChoice(models,choice);
    if(!current)return send({type:'result',title:'未添加任务',message:stale});
    const rows=batch.drafts.map(localCandidate);
    // Confirmation only needs the original row IDs. Discard model text and evidence here.
    s.ready={projects,tags,inbox,choice:current,batch:{batchId:batch.batchId,drafts:rows.map(({id})=>({id}))}};
    send({type:'review',title:'识别到 '+rows.length+' 项任务',message:(batch.route==='vision'?'直接识图':'本地 OCR')+
      ' · 未选项目的任务将添加到收集箱'+(batch.rejected.length?'，已略过 '+batch.rejected.length+' 项重复或无法核对的内容':''),
      rows,projects,...this.tagFields(tags),canManageTags:!!this.options.manageTags,unassigned:taskLabels.unassigned});
  }
  private async confirm(s:Session,port:Binding,rows:Selection[]){
    const ready=s.ready!,{batch,projects,tags,inbox,choice}=ready,{signal}=s.abort;
    s.busy=true;
    const invalid=(message:string,nextTags?:string[])=>{
      if(signal.aborted)return;
      s.busy=false;
      if(nextTags)ready.tags=nextTags;
      port.update(s.id,{type:'invalid',message,...nextTags&&this.tagFields(nextTags)});
    };
    let plan;
    try{
      plan=review(batch,rows,projects,tags);
    }catch{
      return invalid('请检查勾选项、任务名称和时间。时刻需有日期，计划不能晚于截止。');
    }
    const result=(title:string,message:string,receipts:Receipt[]=[])=>{
      if(signal.aborted)return;
      s.ready=undefined;
      s.receipts=new Set(receipts.map(r=>r.id));
      port.update(s.id,{type:'result',title,message,receipts});
    };
    try{
      const models=await this.options.assistant(inbox.id).catalog(choice.kind,signal);
      if(!currentChoice(models,choice))return result('未添加任务',stale);
      const selected=new Set([...plan.category.values()].filter(Boolean));
      if(selected.size){
        const available=await this.options.tags();
        if([...selected].some(tag=>!available.includes(tag)))return invalid('标签已变更，请重新选择任务标签。',available);
        for(const tag of selected)await this.options.checkTag?.(tag);
      }
    }catch{return invalid('暂时无法核对模型或任务标签，未添加任务。请检查后重试。')}
    try{
      signal.throwIfAborted();
      const report=await submit(plan,{service:this.options.service,inbox,signal,projects:id=>this.options.projects(signal,id),journal:port});
      const receipts:Receipt[]=[];
      for(const item of report.results){
        if(!item.id)continue;
        const row=plan.plan.payload.find(row=>row.operationKey===item.operationKey)!;
        const destination=taskReceipt(projects.find(p=>p.id===row.projectId)?.name,plan.category.get(item.operationKey));
        receipts.push({id:item.id,title:row.title,destination});
      }
      const duplicates=report.results.filter(r=>r.status==='duplicate').length;
      if(receipts.length||report.results.some(r=>r.status==='unknown'))this.options.changed();
      const summary='已添加 '+receipts.length+' 项'+(duplicates?'，跳过 '+duplicates+' 项疑似重复':'');
      if(report.complete)return result(summary,'',receipts);
      const problem=report.results.find(r=>!r.id&&r.status!=='duplicate');
      const affected=problem&&rows.find(r=>problem.operationKey.endsWith(':'+r.id));
      result(summary,problem?(affected?'「'+affected.title.slice(0,36)+'」':'')+
        (problem.status==='project-changed'?'项目已变更，已停止添加。':'未能核对写入结果，已停止。请查看思源任务，勿重复提交。'):'已有相同名称、归属和时间的任务。',receipts);
    }catch{result('无法确认添加结果','请在思源中核对，勿重复提交。')}
  }
  mount(host:HTMLElement){return mountSettings(host,this.pref,this.problem,this.options,p=>this.save(p))}
}

function mountSettings(host:HTMLElement,initial:Pref,problem:string,opt:Options,save:(pref:Pref)=>string){
  host.innerHTML=`<h3>快捷截图转任务</h3>
    <label class="sac-shot-toggle"><input type="checkbox" data-shot="enabled"> 启用快捷截图</label>
    <p>Windows 版思源运行时，在任何应用按快捷键，拖动框选同一屏幕上的文字。取消或按 Esc 退出。</p>
    <div data-shot="fields">
      <div class="sac-shot-keys">截图快捷键 <kbd data-shot="key"></kbd>
      <button type="button" data-shot="record">录制快捷键</button> <button type="button" data-shot="reset">恢复默认</button></div>
      <div class="sac-shot-models">
      <div data-shot="model"></div></div>
      <p>框选完成即发送给选定的模型，可能消耗额度。支持识图时发送选区，能力未知或不支持时在本机识别，只发送提取的文字。请避开敏感内容。</p>
      <p>核对并点击「添加」后才写入思源。不选项目时添加到收集箱。截图和识别原文不存档，不监听剪贴板。</p>
      <button type="button" class="sac-settings-primary" data-shot="save">保存并启用</button>
    </div>
    <p role="status" data-shot="status"></p>`;
  const q=<T extends HTMLElement>(name:string)=>host.querySelector<T>('[data-shot="'+name+'"]')!;
  const enabled=q<HTMLInputElement>('enabled');
  const fields=q('fields'),status=q('status'),keyLabel=q('key'),button=q<HTMLButtonElement>('save'),record=q('record');
  let key=initial.key,recording=false,previous=initial.choice;
  const model=textModelPicker(q('model'),'截图模型',opt.assistant(),choice=>{keyText();say(choice?'保存后生效。':'请重新选择截图模型，原设置保留。');});
  model.set(initial.choice);
  const say=(text:string)=>{status.textContent=text};
  const keyText=()=>{keyLabel.textContent=recording?'请按组合键…':key.replaceAll('+',' + ');button.disabled=recording||!model.selected()};
  const maybe=()=>{fields.hidden=!enabled.checked;keyText()};
  enabled.checked=initial.enabled;
  say(problem||(initial.enabled?'已启用 '+key:'默认关闭，开启后可选择已连接的模型。'));
  maybe();
  enabled.onchange=()=>{
    recording=false;
    model.set(previous);
    if(!enabled.checked)say(save({enabled:false,key,choice:previous}));
    maybe();
  };
  record.onclick=()=>{recording=true;record.focus();keyText();say('请同时按两个修饰键和一个字母、数字或功能键。Esc 取消。')};
  q('reset').onclick=()=>{recording=false;key=defaultKey;keyText();say('保存后生效。')};
  const onKey=(e:KeyboardEvent)=>{
    if(!recording)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(e.key==='Escape'){recording=false;keyText();say('已取消录制。');return}
    if(e.repeat||e.isComposing||/^(Control|Alt|Meta|Shift)/.test(e.key))return;
    const next=shortcut(e);
    if(!next){say('该组合不适用，请尝试 Ctrl + Alt + 字母。');return}
    key=next;recording=false;keyText();say('保存时会检查快捷键是否被占用。');
  };
  host.addEventListener('keydown',onKey,true);
  record.onblur=()=>{if(recording){recording=false;keyText()}};

  button.onclick=()=>{
    const choice=model.selected();
    if(!choice||!enabled.checked||recording)return;
    previous=choice;
    say(save({enabled:true,key,choice}));
  };
  return ()=>{model.dispose();host.removeEventListener('keydown',onKey,true);host.replaceChildren()};
}
