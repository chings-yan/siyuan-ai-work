import type {Protyle} from 'siyuan';
import type {ReaderEditor} from '../reader/workspace.ts';
import {createEmbeddedEditor,releaseEmbeddedDrag} from '../reader/protyle-drag.ts';
import {finishEmbeddedBody} from '../reader/protyle-focus.ts';
import {retireClosedEditor} from '../reader/protyle-retire.ts';
import {todayKey} from '../todos/date.ts';
import {safe} from './calendar-plan-view.ts';
import {pageIcon} from './page-icons.ts';
import type {DailyNotes} from './daily-notes.ts';
import {mountDiaryPanel,type DiaryPanelPort} from './diary-panel.ts';
import {DailyTasks} from './daily-tasks.ts';

export type DiaryRequest={day:string;existing?:boolean};
export type DiaryPort={
  notes:Pick<DailyNotes,'resolve'>;
  tasks:Pick<ConstructorParameters<typeof DailyTasks>[1],'service'|'storage'|'taskColors'|'openBlock'|'projects'|'projectNames'>;
  create:(el:HTMLElement,id:string,ready:()=>void)=>Protyle;
  editors?:Protyle[];
  related?:DiaryPanelPort;
  openWindow:(id:string)=>void;
  report:(text:string)=>void;
};
type Editor=ReaderEditor & Pick<Protyle,'focus'>;
type Nav={
  visible:()=>boolean;back:string;
  returnToSource:()=>void;calendar:()=>void;
};

// The SDK may hold on to its async callback after a tab has been destroyed.
// Sever the callback's link to this page as soon as it has run or is retired.
function once(fn:()=>void){
  let callback:(()=>void)|undefined=fn;
  return {run:()=>queueMicrotask(()=>{const f=callback;callback=undefined;f?.();}),detach:()=>{callback=undefined;}};
}

export class DailyPage {
  private retired=false;
  private parked=false;
  private token=0;
  private book?:string;
  private id?:string;
  private pending?:Promise<string|undefined>;
  private editor?:Editor;
  private detach?:()=>void;
  private observer?:ResizeObserver;
  private scroll=0;
  private tasks?:DailyTasks;
  private related?:ReturnType<typeof mountDiaryPanel>;
  private readonly sheet:HTMLElement;
  private readonly feedback:HTMLElement;
  private leaving=false;
  private opening=false;
  private composing=false;
  private revision=0;
  private readonly changed=()=>{this.revision++;this.related?.changed();};
  private readonly windowButton:HTMLButtonElement;
  private refreshing=false;
  constructor(private host:HTMLElement,readonly request:DiaryRequest,private port:DiaryPort,private nav:Nav){
    const [y,m,d]=request.day.split('-');
    host.innerHTML='<div class="sac-diary-header"><button type="button" data-diary="back">'+pageIcon('back')+
      '返回'+safe(nav.back)+'</button><button type="button" data-diary="window" disabled>'+pageIcon('expand')+'<span>在新窗口打开</span></button></div>'+
      '<div class="sac-diary-heading"><h2>'+y+'年'+Number(m)+'月'+Number(d)+'日</h2>'+
      (request.day===todayKey()?'<span>今天</span>':'')+'<button type="button" data-diary="calendar">'+pageIcon('planned')+'在日历中查看</button></div>'+
      '<div role="status" data-diary-status></div><div data-diary-sheet></div><div data-diary-links></div><div data-diary-tasks></div>';
    this.sheet=host.querySelector('[data-diary-sheet]')!;
    this.feedback=host.querySelector('[data-diary-status]')!;
    this.windowButton=host.querySelector<HTMLButtonElement>('[data-diary=window]')!;
    this.sheet.addEventListener('input',this.changed);
    this.sheet.addEventListener('compositionstart',this.composition);
    this.sheet.addEventListener('compositionend',this.composition);
    host.onclick=e=>{
      const target=e.target as Element;
      if(target.closest('[data-reader-native],[data-diary-tasks]'))return;
      const op=target.closest<HTMLElement>('[data-diary]')?.dataset.diary;
      if(op==='back')nav.returnToSource();
      if(op==='calendar')nav.calendar();
      if(op==='write')void this.ensure(true);
      if(op==='retry')this.resume();
      if(op==='window')void this.separate();
    };
    this.resume();
  }
  private composition=(e:Event)=>{this.composing=e.type==='compositionstart';};
  private current=()=>!this.retired&&!this.parked;
  private live=()=>this.current()&&this.nav.visible();
  private fail(text:string){
    if(!this.current())return;
    this.feedback.textContent=text;
    if(!this.editor)this.sheet.innerHTML='<button type="button" data-diary="retry">重新打开日记</button>';
  }
  private async separate(){
    if(!this.live()||this.leaving||this.opening)return;
    this.opening=true;
    try{
      const id=await this.ensure();
      if(!id||!this.live()||this.leaving||!await this.flush()||!this.live()||this.leaving)return;
      this.port.openWindow(id);
    }catch{this.feedback.textContent='暂时无法在新窗口打开。可以在这里继续写。';}
    finally{this.opening=false;}
  }
  private ensure(focus=false){
    if(!this.current())return Promise.resolve(undefined);
    if(this.id)return Promise.resolve(this.id);
    if(this.pending)return this.pending;
    if(!this.book||this.request.existing||this.request.day!==todayKey()){
      this.feedback.textContent='请重新打开今日笔记，核对日期和所在笔记本。';
      return Promise.resolve(undefined);
    }
    this.feedback.textContent='正在打开日记…';
    this.refreshing=false;
    const pending=this.resolve('create',focus).finally(()=>{if(this.pending===pending)this.pending=undefined;});
    this.pending=pending;
    return pending;
  }
  private async resolve(mode:'read'|'existing'|'create',focus=false){
    this.windowButton.disabled=true;
    const token=++this.token,current=()=>this.current()&&this.token===token;
    try{
      const note=await this.port.notes.resolve(this.request.day,mode,current,mode==='create'||this.id?this.book:undefined);
      if(!current())return;
      if(!note){this.fail('暂未打开日记，请核对笔记本和日期。');return;}
      if(!note.id&&(mode!=='read'||this.request.day!==todayKey())){
        this.fail('这一天的日记暂时找不到，请返回日历刷新。');
        return;
      }
      if(this.id&&this.id!==note.id){
        this.fail('这一天的日记已变更。请返回后重新打开，核对关联任务。');
        return;
      }
      this.book=note.book;
      this.id=note.id;
      this.windowButton.disabled=false;
      this.windowButton.querySelector('span')!.textContent=note.id?'在新窗口打开':'新建并在新窗口打开';
      this.feedback.textContent='';
      if(note.id&&this.nav.visible())this.mount(note.id,focus);
      else if(!note.id)this.sheet.innerHTML='<button data-diary="write" type="button">开始写今天的笔记…</button>';
      if(this.nav.visible()&&!this.tasks){
        this.tasks=new DailyTasks(this.host.querySelector<HTMLElement>('[data-diary-tasks]')!,{
          ...this.port.tasks,day:this.request.day,current:this.current,
          document:()=>this.id,ensureDocument:()=>this.ensure()
        });
      }else if(this.tasks&&!this.tasks.busy&&!this.tasks.editing)this.tasks.refresh();
      return note.id;
    }catch{
      if(current())this.fail('无法打开日记，请核对保存位置后重试。');
    }
  }
  private mount(id:string,focus:boolean){
    if(this.editor||!this.live())return;
    const el=this.host.ownerDocument.createElement('div');
    el.setAttribute('data-reader-native','diary');
    this.sheet.replaceChildren(el);
    const ready=once(()=>{
      const editor=this.editor;
      if(!editor||!this.current()||!this.sheet.contains(el))return;
      const content=editor.protyle?.contentElement;
      if(content&&this.scroll)content.scrollTop=this.scroll;
      if(this.nav.visible()){
        editor.resize?.();
        if(focus)editor.focus?.();
      }
    });
    try{
      const editor=createEmbeddedEditor(el,()=>this.port.create(el,id,ready.run)) as Editor;
      this.editor=editor;
      this.detach=ready.detach;
      this.port.editors?.push(editor as Protyle);
      if(this.port.related&&this.book)this.related=mountDiaryPanel(this.host.querySelector<HTMLElement>('[data-diary-links]')!,
        this.port.related,{id,book:this.book,day:this.request.day},()=>this.flush(),this.port.report);
      const Observer=el.ownerDocument.defaultView?.ResizeObserver;
      if(Observer){
        this.observer=new Observer(()=>{if(this.live()&&this.editor===editor)editor.resize?.();});
        this.observer.observe(this.sheet);
      }
    }catch{
      ready.detach();
      this.release(false);
      this.fail('编辑器暂时无法打开。可以重试，或在新窗口打开同一篇日记。');
    }
  }
  private release(flushed:boolean){
    this.related?.dispose(flushed);this.related=undefined;
    this.detach?.();this.detach=undefined;
    this.observer?.disconnect();this.observer=undefined;
    const editor=this.editor;
    if(!editor)return;
    this.editor=undefined;
    const registered=this.port.editors,index=registered?.indexOf(editor as Protyle)??-1;
    if(registered&&index!==-1)registered.splice(index,1);
    finishEmbeddedBody(editor);
    releaseEmbeddedDrag(editor);
    const el=this.sheet.firstElementChild as HTMLElement|null,content=editor.protyle?.contentElement;
    this.scroll=content?.scrollTop??0;
    el?.remove();
    const report=this.port.report,failed=()=>report('日记编辑器关闭时遇到问题，请在思源中核对刚才的输入。');
    if(el&&content?.parentElement===el&&editor.protyle.element===el&&el.classList.contains('protyle')){
      queueMicrotask(retireClosedEditor.bind(null,editor,el,content,failed,flushed));
    }else{
      const destroy=()=>{try{editor.destroy();}catch{failed();}};
      if(!flushed&&editor.flushPendingTransactions)void editor.flushPendingTransactions().catch(failed).finally(destroy);
      else destroy();
    }
  }
  private async flush(){
    try{
      const waiting=()=>{
        if(this.composing)this.feedback.textContent='请先完成正在输入的文字，再切换。';
        else if(this.editor?.isUploading?.())this.feedback.textContent='附件正在上传，请等上传完成后再切换。';
        else return false;
        return true;
      };
      if(waiting())return false;
      const revision=this.revision;
      await this.editor?.flushPendingTransactions?.();
      if(this.retired||waiting())return false;
      if(this.revision!==revision){
        this.feedback.textContent='保存时又输入了新内容，请稍后再试。';
        return false;
      }
      this.feedback.textContent='';
      return true;
    }catch{
      this.feedback.textContent='笔记保存未确认，已保留当前内容。请稍后重试。';
      return false;
    }
  }
  async leave(){
    if(this.leaving||this.retired)return false;
    if(this.tasks?.busy||this.tasks?.editing||this.pending){
      this.feedback.textContent=this.tasks?.editing?'请先保存或取消正在编辑的任务。':'正在保存，请稍候。';
      return false;
    }
    this.leaving=true;
    // Making the editor inert mid-composition can discard unfinished input.
    if(!this.composing)this.host.inert=true;
    if(!await this.flush()||this.retired){this.leaving=false;this.host.inert=false;return false;}
    this.dispose(true);
    return true;
  }
  async park(){
    if(this.leaving||!this.current()||this.nav.visible()||this.pending)return;
    if(!await this.flush()||!this.current()||this.leaving||this.nav.visible()||this.pending)return;
    // Preserve a pending task action, but retire the heavy native editor.
    if(this.tasks?.busy||this.tasks?.editing||this.tasks?.canRelink){this.release(true);return;}
    this.parked=true;this.token++;this.refreshing=false;
    this.tasks?.dispose();this.tasks=undefined;
    this.release(true);
  }
  resume(){
    if(this.retired||!this.nav.visible()||this.leaving||this.pending||this.refreshing)return;
    if(this.editor){this.editor.resize?.();this.refreshTasks();return;}
    this.parked=false;
    this.refreshing=true;
    this.feedback.textContent='正在打开日记…';
    const work=this.resolve(this.request.existing||this.id?'existing':'read'),token=this.token;
    void work.finally(()=>{if(this.token===token)this.refreshing=false;});
  }
  refreshTasks(){if(this.live()&&!this.tasks?.busy&&!this.tasks?.editing)this.tasks?.refresh();}
  dispose(flushed=false){
    if(this.retired)return;
    this.retired=true;
    this.host.onclick=null;
    this.sheet.removeEventListener('input',this.changed);
    this.sheet.removeEventListener('compositionstart',this.composition);
    this.sheet.removeEventListener('compositionend',this.composition);
    this.tasks?.dispose();this.tasks=undefined;
    this.release(flushed);
    this.host.replaceChildren();
  }
}
