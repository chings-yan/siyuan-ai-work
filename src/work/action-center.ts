import {markPluginRoot,scopePluginStyles} from '../plugin-identity.ts';
import type {ReaderAiTask} from '../reader/ai-tasks.ts';

type Action=()=>void|Promise<void>;
export type Shortcut={label:string;hint:string;keywords?:string;run:Action};
export type CenterTask=Pick<ReaderAiTask,'id'|'state'|'title'|'detail'|'done'|'total'> & {
  kind:string; location?:string; open?:Action; pause?:Action; resume?:Action; stop?:Action;
};
export type CenterView='actions'|'tasks';
export interface ActionPort {
  name:string;
  doc:Document;
  shortcuts:Shortcut[];
  works:(signal:AbortSignal)=>Promise<Shortcut[]>;
  tasks:()=>readonly CenterTask[];
  observe:(notify:()=>void)=>()=>void;
  report:(message:string)=>void;
  closed:()=>void;
}
const statuses={running:'进行中',queued:'排队中',pending:'待核对',paused:'已暂停',done:'已完成',error:'需处理'};
const urgency={running:0,queued:1,pending:2,error:3,paused:4,done:5};
const isActive=(t:CenterTask)=>t.state==='running'||t.state==='queued';
const errorText=(e:unknown)=>e instanceof Error?e.message:'操作未完成，请重新打开后再试。';
const css=`
.hwb-actions{width:min(520px,92vw);padding:0;max-height:86vh;border-radius:17px;background:var(--b3-theme-surface);color:var(--b3-theme-on-surface);border:1px solid var(--b3-border-color);box-shadow:0 14px 58px #0002;overscroll-behavior:contain;font:inherit;font-size:14px;--act:var(--b3-theme-primary);--wash:color-mix(in srgb,var(--act) 9%,transparent);--sub:var(--b3-theme-on-surface-light)}
.hwb-actions::backdrop{background:#0002}
.hwb-actions button,.hwb-actions input{border:0;background:none;box-shadow:none;color:inherit;font:inherit;padding:0;margin:0;min-width:0}
.hwb-actions button{cursor:pointer;border-radius:8px;padding:6px 10px}
.hwb-actions button:focus-visible{outline:2px solid var(--act);outline-offset:-2px}
.hwb-actions button:hover,.hwb-actions button[aria-pressed=true]{background:var(--wash);color:var(--act)}
.hwb-actions header{display:flex;align-items:center;gap:4px;padding:12px 14px 6px;font-weight:600}
.hwb-actions header button:last-child{margin-left:auto;color:var(--sub);font-size:18px}
.hwb-actions input{padding:10px 22px 14px;box-sizing:border-box;width:100%;font-size:16px;border-radius:0;border-bottom:1px solid var(--b3-border-color);outline:none}
.hwb-actions input:focus{border-color:var(--act)}
.hwb-choices{padding:8px;max-height:min(48vh,412px);overflow:auto;min-height:52px}
.hwb-choices button[data-main]{text-align:left;display:flex;align-items:center;gap:12px;flex:1;padding:10px 14px}
.hwb-choices button[data-main] span{overflow-wrap:anywhere}
.hwb-choices small,.hwb-actions footer{font-size:12px;color:var(--sub);line-height:1.55}
.hwb-choices small{margin-left:auto;overflow-wrap:anywhere}
.hwb-choices article{display:flex;align-items:center;border-radius:10px;padding-right:4px}
.hwb-choices article[data-current]{background:var(--wash)}
.hwb-choices article[data-current] button[data-main]{color:var(--act)}
.hwb-choices article button:disabled{cursor:default;color:inherit}
.hwb-choices article[data-job] button[data-main]{display:grid;gap:4px;grid-template-columns:minmax(0,1fr) auto;align-items:center}
.hwb-choices article[data-job] button[data-main] .hwb-open{grid-area:1/2/4/3;color:var(--act);font-size:13px;font-weight:400;align-self:center;margin-left:8px}
.hwb-choices article[data-job] button[data-main]>*{grid-column:1}
.hwb-choices article[data-job] button[data-main] span{font-weight:550;line-height:1.45}
.hwb-choices article[data-job] button[data-main] small{display:block}
.hwb-choices article[data-state=running] small,.hwb-choices article[data-state=queued] small{color:var(--act)}
.hwb-choices article[data-state=pending] small,.hwb-choices article[data-state=error] small{color:var(--b3-theme-error)}
.hwb-choices article[data-job] + article{margin-top:3px}
.hwb-choices article[data-job] button[data-main] span{color:var(--b3-theme-on-background)}
.hwb-choices article[data-job] small{margin:0}
.hwb-choices article[data-job] button:not([data-main]){flex:none;font-size:13px;color:var(--act)}
.hwb-choices progress{appearance:none;width:100%;height:4px;margin-top:4px;overflow:hidden;border:none;border-radius:6px;background:var(--b3-border-color);accent-color:var(--act)}
.hwb-choices progress::-webkit-progress-bar{background:transparent}
.hwb-choices progress::-webkit-progress-value{background:var(--act);border-radius:6px}
.hwb-choices article[data-state=paused] progress::-webkit-progress-value{background:var(--sub)}
.hwb-choices p{margin:18px 14px;color:var(--sub)}
.hwb-actions footer{padding:9px 20px 12px;border-top:1px solid var(--b3-border-color)}
.hwb-actions footer[data-error]{color:var(--b3-theme-error)}
`;

// A short-lived projection. No editor subscriptions, local index, or timer when closed.
export class WorkbenchActionCenter {
  private readonly el:HTMLDialogElement;
  private readonly input:HTMLInputElement;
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
  private tasks:readonly CenterTask[]=[];
  constructor(private port:ActionPort,view:CenterView){
    const doc=port.doc;
    this.previous=doc.activeElement as HTMLElement|null;
    this.el=doc.createElement('dialog');
    markPluginRoot(this.el,port.name);
    this.el.className='hwb-actions';
    this.el.setAttribute('aria-label','快捷操作与 AI 任务');
    this.el.innerHTML=`<style>${scopePluginStyles(css,port.name)}</style>
      <header><button data-tab="actions">快捷操作</button><button data-tab="tasks">AI 任务</button>
      <button data-close aria-label="关闭">×</button></header>
      <input type="text" autocomplete="off" spellcheck="false" aria-label="搜索">
      <div class="hwb-choices" role="group" aria-label="结果"></div><footer role="status"></footer>`;
    this.input=this.el.querySelector('input')!;
    this.list=this.el.querySelector('.hwb-choices')!;
    this.status=this.el.querySelector('footer')!;
    this.el.querySelector<HTMLButtonElement>('[data-close]')!.onclick=()=>this.dispose();
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.onclick=()=>this.show(b.dataset.tab as CenterView));
    this.el.oncancel=e=>{e.preventDefault();this.dispose();};
    this.el.onclick=e=>{if(e.target===this.el){const b=this.el.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)this.dispose();}};
    this.el.onclose=()=>this.dispose();
    this.el.onkeydown=e=>this.key(e);
    this.input.oninput=()=>{this.current=0;this.list.scrollTop=0;this.paint();};
    doc.body.append(this.el);
    if(this.el.showModal)this.el.showModal();else this.el.open=true;
    this.show(view);
    this.unsubscribe=port.observe(()=>this.refresh());
  }
  show(view:CenterView){
    this.view=view;this.current=0;this.list.scrollTop=0;
    this.input.value='';
    this.input.placeholder=view==='tasks'?'搜索任务、资料或工作区':'搜索操作，# 工作区，@ Hermes';
    this.el.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===view)));
    this.sync();this.input.focus();
  }
  refresh(){
    if(this.queued||this.disposed)return;
    this.queued=true;
    queueMicrotask(()=>{this.queued=false;if(!this.disposed)this.sync(true);});
  }
  private sync(update=false){
    this.tasks=this.port.tasks();
    const count=this.tasks.filter(isActive).length;
    const tab=this.el.querySelector<HTMLButtonElement>('[data-tab=tasks]')!;
    const title='AI 任务'+(count?' · '+count:'');
    if(tab.textContent!==title)tab.textContent=title;
    if(!update||this.view==='tasks')this.paint(update);
  }
  private async loadWorks(){
    this.loading=true;
    try{const rows=await this.port.works(this.lifetime.signal);if(!this.disposed)this.workChoices=rows;}
    catch{this.workError='工作区暂时无法读取，请稍后重试。';}
    finally{this.loading=false;if(!this.disposed&&this.view==='actions'&&this.input.value.trim().startsWith('#'))this.paint();}
  }
  private paint(keep=false){
    const doc=this.port.doc,frag=doc.createDocumentFragment(),q=this.input.value.trim().toLowerCase();
    const job=keep&&this.list.children[this.current]?.getAttribute('data-job');
    const active=doc.activeElement as HTMLButtonElement|null;
    const focused=keep&&active&&this.list.contains(active)&&active.closest('article')?.dataset.job;
    const matches=(value:string,query=q)=>value.toLowerCase().includes(query);
    if(!this.working){
      this.status.removeAttribute('data-error');
      this.status.textContent=this.view==='tasks'?'本次运行 · 打开任务查看详情，待核对的请求不会自动重发':'↑ ↓ 选择　↵ 打开　Esc 关闭';
    }
    const row=(label:string,hint:string,run?:Action,task?:CenterTask)=>{
      const item=doc.createElement('article'),main=doc.createElement('button');
      const title=doc.createElement('span'),detail=doc.createElement('small');
      title.textContent=label;detail.textContent=hint;
      main.dataset.main='';main.append(title,detail);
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
          b.dataset.control=text;b.disabled=this.working;b.onclick=()=>void this.change(act);item.append(b);
        };
        add('暂停',task.pause);add('继续',task.resume);add('停止',task.stop);
        if(run){
          const cue=doc.createElement('span');cue.className='hwb-open';cue.textContent=task.state==='done'?'查看结果':'打开';
          main.prepend(cue);
        }
      }
      frag.append(item);return main;
    };
    let empty='没有匹配项，换个关键词试试。';
    if(this.view==='tasks'){
      if(!this.tasks.length)empty='暂无任务。生成导读、题卡或导图后，可以在这里查看进度。';
      for(const t of [...this.tasks].sort((a,b)=>urgency[a.state]-urgency[b.state])){
        const progress=t.total&&t.total>0&&t.done!==undefined?t.done+' / '+t.total:'';
        const state=statuses[t.state];
        const detail=t.detail===state?'':t.detail.startsWith(state+'，')?t.detail.slice(state.length+1):t.detail;
        const info=[state,progress,t.location,detail].filter(Boolean).join(' · ');
        if(matches([t.kind,t.title,info].join(' ')))row(t.title,info,t.open,t);
      }
    }else{
      const works=q.startsWith('#'),hermes=q.startsWith('@');
      const query=q.replace(/^[#@/]\s*/,'');
      if(works&&!this.workChoices&&!this.loading&&!this.workError)void this.loadWorks();
      if(works)empty=this.workError||(this.loading?'正在读取工作区…':'没有匹配的工作区。');
      for(const s of works?this.workChoices??[]:this.port.shortcuts){
        const value=[s.label,s.hint,s.keywords].join(' ');
        if((!hermes||matches(value,'hermes'))&&matches(value,query))row(s.label,s.hint,s.run);
      }
      if(!works&&!hermes&&query&&matches('AI 任务 导读 分析 题卡 导图 PDF 暂停 继续 进度',query)){
        const button=row('AI 任务','查看进度');button.disabled=false;button.onclick=()=>this.show('tasks');
      }
      if(!works&&!hermes&&matches('切换工作区',query)){
        const button=row('切换工作区','#');button.disabled=false;button.onclick=()=>{this.input.value='#';this.current=0;this.paint();this.input.focus();};
      }
    }
    if(!frag.childElementCount){const msg=doc.createElement('p');msg.textContent=empty;frag.append(msg);}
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
    if(main){row.setAttribute('data-current','');main.id=this.port.name+'-choice-'+this.current;this.input.setAttribute('aria-activedescendant',main.id);}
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
