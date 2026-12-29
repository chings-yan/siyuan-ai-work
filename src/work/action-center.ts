import {taskLabels} from '../todos/labels.ts';
import { focusLabel, hermesConnectionLabel, linkHermesSessionLabel, manageHermesGroupsLabel, projectLabel, readingWorkLabel, switchProjectLabel, workListLabel } from './destinations.ts';
import {markPluginRoot,scopePluginStyles} from '../plugin-identity.ts';
import type {ReaderAiTask} from '../reader/ai-tasks.ts';
import {actionCenterStyles} from './action-center-styles.ts';

type Action=()=>void|Promise<void>;
export type Shortcut={label:string;hint:string;keywords?:string;run:Action};
export type CenterTask=Pick<ReaderAiTask,'id'|'state'|'title'|'detail'|'done'|'total'> & {
  kind:string; location?:string; open?:Action; pause?:Action; resume?:Action; stop?:Action; dismiss?:Action;
};
export type CenterView='actions'|'tasks';
export interface ActionPort {
  captureTodo?:(draft:string)=>void;
  captureProjectTodo?:(draft:string)=>void;
  name:string;
  doc:Document;
  shortcuts:Shortcut[];
  works:(signal:AbortSignal)=>Promise<Shortcut[]>;
  tasks:()=>readonly CenterTask[];
  restoreTasks?:()=>Promise<void>|undefined;
  observe:(notify:()=>void)=>()=>void;
  report:(message:string)=>void;
  closed:()=>void;
}
const statuses={running:'进行中',queued:'排队中',pending:'待核对',paused:'已暂停',done:'已完成',error:'需处理'};
const urgency={running:0,queued:1,pending:2,error:3,paused:4,done:5};
const isActive=(t:CenterTask)=>t.state==='running'||t.state==='queued';
const errorText=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重新打开后再试。';
const symbols={
  search:'M17 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0ZM15 16l6 6',
  close:'M5 5l14 14M19 5 5 19',
  inbox:'M3 13l3-8h12l3 8v6H3zM3 13h6l1 2h4l1-2h6',
  check:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
  add:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 8v8m-4-4h8',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM8 3v4m8-4v4M3 10h18M7 14h1m3 0h1m3 0h1m-9 3h1m3 0h1',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l4 2',
  workspace:'M3 5h7v6H3zm11 0h7v6h-7zM3 15h7v5H3zm11 0h7v5h-7z',
  folder:'M3 7q0-2 2-2h5l2 2h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2zM3 10h18',
  book:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  chat:'M8 17l-5 3 1.5-5A7 7 0 0 1 3 11a9 7.5 0 1 1 9 7.5Q10 18.5 8 17ZM8 11h.2m3.8 0h.2m3.8 0h.2',
  sidebar:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2Zm10 0v16',
  link:'M9 8l2-2a5 5 0 0 1 7 7l-2 2M8 9l-2 2a5 5 0 0 0 7 7l2-2M9 15l6-6',
  settings:'M3 7h4m6 0h8M3 17h8m6 0h4M13 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm4 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  pause:'M8 5v14m8-14v14',
  notice:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.15',
  activity:'M2 12h5l3-8 4 16 3-8h5',
};
type SymbolName=keyof typeof symbols;
const glyph=(name:SymbolName)=>`<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${symbols[name]}"/></svg>`;
type SymbolStyle=[SymbolName,('schedule'|'success'|'info'|'muted')?];
const jobSymbol:Record<CenterTask['state'],SymbolStyle>={
  running:['activity'],queued:['clock','muted'],pending:['notice'],paused:['pause','schedule'],done:['check','success'],error:['notice']
};
const shortcutSymbol:Record<string,SymbolStyle>={
  '书架':['book'],[readingWorkLabel]:['book'],'日历':['calendar'],[taskLabels.tasks]:['check'],[taskLabels.inbox]:['inbox'],[taskLabels.todayTasks]:['check','schedule'],[taskLabels.laterTasks]:['check','schedule'],[taskLabels.work]:['check'],
  [taskLabels.fromSelection]:['add'],'工作台首页':['workspace'],[workListLabel]:['folder'],[switchProjectLabel]:['folder'],[focusLabel]:['clock','schedule'],
  '打开协作侧栏':['sidebar','info'],[manageHermesGroupsLabel]:['chat','info'],[linkHermesSessionLabel]:['link','info'],[hermesConnectionLabel]:['settings','muted'],'AI 任务':['activity','info']
};
const keyHints='<span><kbd>↑</kbd><kbd>↓</kbd>选择</span><span><kbd>↵</kbd>打开</span><span><kbd>Esc</kbd>关闭</span>';

// A short-lived projection. No editor subscriptions, local index, or timer when closed.
export class WorkbenchActionCenter {
  private readonly el:HTMLDialogElement;
  private readonly input:HTMLInputElement;
  private readonly filter:HTMLSelectElement;
  private readonly prefixes:HTMLElement;
  private readonly list:HTMLElement;
  private readonly status:HTMLElement;
  private readonly previous:HTMLElement|null;
  private view:CenterView='actions';
  private unsubscribe?:()=>void;
  private workChoices?:Shortcut[];
  private readonly lifetime=new AbortController();
  private workError='';
  private loading=false;
  private current=0;
  private disposed=false;
  private working=false;
  private queued=false;
  private recovery:'idle'|'loading'|'ready'|'error'='idle';
  private tasks:readonly CenterTask[]=[];
  constructor(private port:ActionPort,view:CenterView){
    const doc=port.doc;
    this.previous=doc.activeElement as HTMLElement|null;
    this.el=doc.createElement('dialog');
    markPluginRoot(this.el,port.name);
    this.el.className='hwb-actions';
    this.el.setAttribute('aria-label','快捷操作与 AI 任务');
    this.el.innerHTML=`<style>${scopePluginStyles(actionCenterStyles,port.name)}</style>
      <header>
        <div class="hwb-search">${glyph('search')}<input type="text" autocomplete="off" spellcheck="false" aria-label="搜索">
          <button data-close aria-label="关闭" title="关闭 (Esc)">${glyph('close')}</button>
        </div>
        <div class="hwb-tools">
          <div class="hwb-switch" role="group" aria-label="视图">
            <button data-tab="actions">快捷操作</button><button data-tab="tasks">AI 任务</button>
          </div>
          <div class="hwb-prefixes">
            <button data-prefix="#" title="查找项目"><kbd>#</kbd>${projectLabel}</button>
            ${port.captureTodo?`<button data-prefix="+" title="填写任务名称"><kbd>+</kbd>${taskLabels.tasks}</button>`:''}
            <button data-prefix="@" title="筛选 Hermes 操作"><kbd>@</kbd>Hermes</button>
          </div>
          <select data-job-filter aria-label="按任务状态筛选" hidden><option value="">全部状态</option></select>
        </div>
      </header>
      <div class="hwb-choices" role="group" aria-label="结果"></div><footer role="status"></footer>`;
    this.input=this.el.querySelector('input')!;
    this.filter=this.el.querySelector('select')!;
    for(const [state,title] of Object.entries(statuses)){
      const option=doc.createElement('option');
      option.value=state;option.textContent=title;this.filter.append(option);
    }
    this.filter.onchange=()=>{this.resetSelection();this.input.focus();};
    this.list=this.el.querySelector('.hwb-choices')!;
    this.list.id=this.el.dataset.hermesPlugin+'-action-results';
    this.input.setAttribute('aria-controls',this.list.id);
    this.prefixes=this.el.querySelector('.hwb-prefixes')!;
    this.prefixes.id=this.el.dataset.hermesPlugin+'-action-prefixes';
    this.prefixes.querySelectorAll<HTMLButtonElement>('[data-prefix]').forEach(button=>{
      button.onclick=()=>{
        const prefix=button.getAttribute('aria-pressed')==='true'?'':button.dataset.prefix!;
        const query=this.input.value.trimStart().replace(this.port.captureTodo?/^[#@+＋/]/:/^[#@/]/,'');
        this.input.value=prefix+query;
        this.resetSelection();this.input.focus();
      };
    });
    this.list.addEventListener('focusin',event=>{
      const item=(event.target as HTMLElement).closest('article');
      if(!item||item.hasAttribute('data-current'))return;
      this.current=Array.prototype.indexOf.call(this.list.children,item);
      this.highlight();
    });
    this.status=this.el.querySelector('footer')!;
    this.el.querySelector<HTMLButtonElement>('[data-close]')!.onclick=()=>this.dispose();
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.onclick=()=>this.show(b.dataset.tab as CenterView));
    this.el.oncancel=e=>{e.preventDefault();this.dispose();};
    this.el.onclick=e=>{if(e.target===this.el){const b=this.el.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)this.dispose();}};
    this.el.onclose=()=>this.dispose();
    this.el.onkeydown=e=>this.key(e);
    this.input.oninput=()=>this.resetSelection();
    doc.body.append(this.el);
    if(this.el.showModal)this.el.showModal();else this.el.open=true;
    this.show(view);
    this.unsubscribe=port.observe(()=>this.refresh());
  }
  show(view:CenterView){
    this.view=view;this.current=0;this.list.scrollTop=0;
    this.filter.hidden=view!=='tasks';
    this.filter.value='';
    this.input.value='';
    const prefixes=this.prefixes;
    prefixes.hidden=view!=='actions';
    if(prefixes.hidden)this.input.removeAttribute('aria-describedby');
    else this.input.setAttribute('aria-describedby',prefixes.id);
    this.input.placeholder=view==='tasks'?'搜索任务、资料或项目':'搜索操作';
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===view)));
    if(view==='tasks'&&this.recovery==='idle'&&this.port.restoreTasks){
      this.recovery='loading';void this.restore();
    }
    this.sync();this.input.focus();
  }
  private resetSelection(){
    this.current=0;this.list.scrollTop=0;this.paint();
  }
  private async restore(){
    try{await this.port.restoreTasks?.();this.recovery='ready';}
    catch{this.recovery='error';}
    if(!this.disposed&&this.view==='tasks')this.refresh();
  }
  refresh(){
    if(this.queued||this.disposed)return;
    this.queued=true;
    queueMicrotask(()=>{this.queued=false;if(!this.disposed)this.sync(true);});
  }
  private sync(update=false){
    const jobs=this.port.tasks();
    this.tasks=this.view==='tasks'?jobs:[];
    let count=0;
    for(const job of jobs)if(isActive(job))count++;
    if(this.view==='tasks'){
      const counts=new Map<string,number>();
      for(const job of jobs)counts.set(job.state,(counts.get(job.state)??0)+1);
      for(const option of Array.from(this.filter.options)){
        const state=option.value as CenterTask['state'];
        const label=state?statuses[state]+' · '+(counts.get(state)??0):'全部状态';
        if(option.textContent!==label)option.textContent=label;
      }
    }
    const tab=this.el.querySelector<HTMLButtonElement>('[data-tab=tasks]')!;
    const title='AI 任务'+(count?' · '+count:'');
    if(tab.textContent!==title)tab.textContent=title;
    if(!update||this.view==='tasks')this.paint(update);
  }
  private async loadWorks(){
    this.loading=true;
    try{const rows=await this.port.works(this.lifetime.signal);if(!this.disposed)this.workChoices=rows;}
    catch{this.workError='项目暂时无法读取，请稍后重试。';}
    finally{this.loading=false;if(!this.disposed&&this.view==='actions'&&this.input.value.trim().startsWith('#'))this.paint();}
  }
  private paint(keep=false){
    const doc=this.port.doc,frag=doc.createDocumentFragment(),q=this.input.value.trim().toLowerCase();
    if(this.view==='actions'){
      const prefix=q[0]==='＋'?'+':q[0];
      this.prefixes.querySelectorAll<HTMLButtonElement>('[data-prefix]').forEach(button=>
        button.setAttribute('aria-pressed',String(button.dataset.prefix===prefix)));
    }
    const job=keep&&this.list.children[this.current]?.getAttribute('data-job');
    const active=doc.activeElement as HTMLButtonElement|null;
    const focused=keep&&active&&this.list.contains(active)&&active.closest('article')?.dataset.job;
    const matches=(value:string,query=q)=>value.toLowerCase().includes(query);
    if(!this.working){
      this.status.removeAttribute('data-error');
      const hint=this.recovery==='error'?'上次任务暂时无法读取，仍可查看本次任务。':
        this.recovery==='loading'?'正在查找上次未完成的任务…':'打开查看进度，待核对的请求不会自动重发。';
      if(this.view==='tasks')this.status.textContent=hint;
      else this.status.innerHTML=keyHints;
    }
    const row=(label:string,hint:string,run?:Action,task?:CenterTask,symbol?:SymbolStyle)=>{
      const item=doc.createElement('article'),main=doc.createElement('button');
      const title=doc.createElement('span'),detail=doc.createElement('small');
      const icon=doc.createElement('i');
      const [shape,tint]:SymbolStyle=task?jobSymbol[task.state]:symbol??['activity'];
      icon.className='hwb-symbol';icon.setAttribute('aria-hidden','true');icon.innerHTML=glyph(shape);
      if(tint)icon.dataset.tint=tint;
      title.className='hwb-choice-label';title.textContent=label;detail.textContent=hint;
      main.dataset.main='';main.append(icon,title,detail);
      main.disabled=!run;
      if(run)main.onclick=()=>this.launch(run);
      item.append(main);
      if(task){
        item.dataset.job=task.id;item.dataset.state=task.state;
        if(task.total&&task.total>0&&task.done!==undefined){
          const bar=doc.createElement('progress');bar.max=task.total;bar.value=task.done;
          bar.setAttribute('aria-label',task.title);main.append(bar);
        }
        const add=(text:string,act?:Action)=>{
          if(!act)return;
          const b=doc.createElement('button');b.textContent=text;
          if(text==='移除')b.title='仅移除上次任务的入口，保留原资料与生成记录';
          b.dataset.control=text;b.disabled=this.working;b.onclick=()=>void this.change(act);item.append(b);
        };
        add('暂停',task.pause);add('继续',task.resume);add('停止',task.stop);add('移除',task.dismiss);
        if(run){
          const cue=doc.createElement('span');cue.className='hwb-open';cue.textContent=task.state==='done'?'查看结果':'打开';
          main.prepend(cue);
        }
      }
      frag.append(item);return main;
    };
    let empty='没有匹配项，换个关键词试试。';
    if(this.view==='tasks'){
      if(!this.tasks.length)empty=this.recovery==='loading'?'正在读取任务…':'暂无任务。生成导读、题卡或导图后，可以在这里查看进度。';
      const filter=this.filter.value;
      const rows=filter?this.tasks.filter(t=>t.state===filter):[...this.tasks].sort((a,b)=>urgency[a.state]-urgency[b.state]);
      if(filter&&!rows.length)empty='暂无该状态的任务。';
      for(const t of rows){
        const progress=t.total&&t.total>0&&t.done!==undefined?t.done+' / '+t.total:'';
        const state=statuses[t.state];
        const detail=t.detail===state?'':t.detail.startsWith(state+'，')?t.detail.slice(state.length+1):t.detail;
        const info=[state,progress,t.location,detail].filter(Boolean).join(' · ');
        if(matches([t.kind,t.title,info].join(' ')))row(t.title,info,t.open,t);
      }
    }else if(this.port.captureTodo && /^[+＋]/.test(q)){
      const draft=this.input.value.trim().slice(1).trim();
      if(draft.length>500)empty='任务名称不能超过 500 字。';
      else{
        row(draft||taskLabels.create,'预览后添加到收集箱',()=>this.port.captureTodo!(draft),undefined,['add']);
        const project=this.port.captureProjectTodo;
        if(project)row('添加到当前项目',draft||taskLabels.create,()=>project(draft),undefined,['add']);
      }
    }else{
      const works=q.startsWith('#'),hermes=q.startsWith('@');
      const term=q.replace(/^[#@/]\s*/,'');
      // Alias the former name only in commands. A # search must match the user's actual title.
      const query=works?term:term.replaceAll('工作区',projectLabel);
      if(works&&!this.workChoices&&!this.loading&&!this.workError)void this.loadWorks();
      if(works)empty=this.workError||(this.loading?'正在读取项目…':'没有匹配的项目。');
      // Keep navigation order when browsing. On a search, match the destination
      // itself before another command's description. Never sort the project index.
      let choices=works?this.workChoices??[]:this.port.shortcuts;
      if(!works&&query){
        const rank=({label}:Shortcut)=>{
          const name=label.toLowerCase();
          return name===query?0:name.startsWith(query)?1:name.includes(query)?2:3;
        };
        choices=choices.slice().sort((a,b)=>rank(a)-rank(b));
      }
      for(const s of choices){
        const value=[s.label,s.hint,s.keywords].join(' ');
        if((!hermes||matches(value,'hermes'))&&matches(value,query)){
          const icon:SymbolStyle=works?['folder']:shortcutSymbol[s.label]??(s.hint==='Hermes'?['chat','info']:['book','success']);
          row(s.label,s.hint,s.run,undefined,icon);
        }
      }
      if(!works&&!hermes&&query&&matches('AI 任务 AI任务 导读 分析 题卡 导图 PDF 暂停 继续 进度',query)){
        const button=row('AI 任务','查看进度',undefined,undefined,shortcutSymbol['AI 任务']);button.disabled=false;button.onclick=()=>this.show('tasks');
      }
      if(!works&&!hermes&&matches(switchProjectLabel,query)){
        const button=row(switchProjectLabel,'#',undefined,undefined,shortcutSymbol[switchProjectLabel]);button.disabled=false;button.onclick=()=>{this.input.value='#';this.resetSelection();this.input.focus();};
      }
    }
    if(!frag.childElementCount){const msg=doc.createElement('p');msg.textContent=empty;frag.append(msg);}
    this.list.toggleAttribute('data-shortcuts',this.view==='actions'&&!q.startsWith('#')&&!/^[+＋]/.test(q));
    this.list.replaceChildren(frag);
    const rows=Array.from(this.list.children) as HTMLElement[];
    this.current=Math.max(0,Math.min(this.current,rows.length-1));
    if(job)this.current=Math.max(0,rows.findIndex(r=>r.dataset.job===job));
    this.highlight();
    if(focused){
      const item=rows.find(r=>r.dataset.job===focused);
      const target=item&&Array.from(item.querySelectorAll('button')).find(b=>!b.disabled&&b.dataset.control===active?.dataset.control);
      (target??this.input).focus({preventScroll:true});
    }
  }
  private highlight(){
    const row=this.list.children[this.current];
    this.list.querySelector('[data-current]')?.removeAttribute('data-current');
    const main=row?.querySelector('button');
    if(main){row.setAttribute('data-current','');main.id=this.el.dataset.hermesPlugin+'-choice-'+this.current;this.input.setAttribute('aria-activedescendant',main.id);}
    else this.input.removeAttribute('aria-activedescendant');
  }
  private key(e:KeyboardEvent){
    if(e.isComposing||e.keyCode===229)return;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.dispose();return;}
    if(e.target!==this.input)return;
    const rows=this.list.querySelectorAll<HTMLElement>('article');
    if(!rows.length)return;
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      e.preventDefault();this.current=(this.current+(e.key==='ArrowDown'?1:-1)+rows.length)%rows.length;
      this.highlight();rows[this.current].scrollIntoView?.({block:'nearest'});
    }else if(e.key==='Enter'){
      e.preventDefault();e.stopPropagation();rows[this.current].querySelector<HTMLButtonElement>('button[data-main]:enabled')?.click();
    }
  }
  private launch(action:Action){
    if(this.disposed||this.working)return;
    this.dispose();
    try{void Promise.resolve(action()).catch(e=>this.port.report(errorText(e)));}
    catch(e){this.port.report(errorText(e));}
  }
  private async change(action:Action){
    if(this.disposed||this.working)return;
    this.working=true;this.status.removeAttribute('data-error');this.status.textContent='正在更新任务…';
    try{await action();this.working=false;if(!this.disposed)this.sync(true);}
    catch(e){if(!this.disposed){this.status.dataset.error='';this.status.textContent=errorText(e);}}
    finally{this.working=false;if(!this.disposed)this.list.querySelectorAll<HTMLButtonElement>('button[data-control]').forEach(b=>b.disabled=false);}
  }
  dispose(){
    if(this.disposed)return;
    this.disposed=true;this.lifetime.abort();this.unsubscribe?.();
    this.el.close?.();this.el.remove();
    if(this.previous?.isConnected)this.previous.focus?.({preventScroll:true});
    this.port.closed();
  }
}
