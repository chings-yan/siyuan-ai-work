import type { Plugin, Protyle, getAllTabs, openTab as sdkOpenTab } from 'siyuan';
import {hasCompetingTabFactory,registerNativeTab,type NativeTabPlugin} from '../native-tab.ts';
import {pluginIdentity,publicPluginName,publicWorkIcon} from '../plugin-identity.ts';
import { isWorkPageVisible, type WorkPage, type WorkPageContext, type WorkPageRoute } from './page.ts';

/** Register during onload, before settings or other asynchronous work. */
export class WorkNativeTab {
  private readonly id: string;
  private page?: WorkPage;
  private element?: HTMLElement;
  private route: WorkPageRoute = {kind:'home'};
  private context: WorkPageContext | null = null;
  private disposed = false;
  private queued?:object;
  private visibilityObserver?:MutationObserver;
  private wasVisible=false;
  private refreshOnReturn=false;
  private releaseTimer?:ReturnType<typeof setTimeout>;
  private tasksInvalidated=false;
  private eventsBound=false;
  private readonly eventWindow=globalThis.window;
  private readonly eventDocument=globalThis.document;
  private readonly invalidate=()=>{
    if(this.options.taskIntegration===false)this.updateVisibility();
    else this.refreshTasks();
  };
  constructor(private readonly plugin: NativeTabPlugin & Pick<Plugin,'app'>, private readonly openTab: typeof sdkOpenTab,
    private readonly mount: (element: HTMLElement, context: WorkPageContext | null, editors?:Protyle[]) => WorkPage,
    private readonly listTabs?: typeof getAllTabs, private readonly options:{taskIntegration?:boolean}={}) {
    const owner=this;
    this.id=registerNativeTab(plugin,'work',{init:function(this:{element:HTMLElement; editors?:Protyle[]}) {
      if(owner.disposed)return;
      owner.bindEvents();
      owner.stopObserving();
      owner.page?.dispose(); owner.element=this.element;
      owner.page=owner.mount(this.element,owner.context,this.editors??=[]);owner.page.show(owner.route);void owner.page.refresh();
      owner.observeVisibility(this.element);
    },destroy:function(this:{element:HTMLElement}) {
      if(owner.element!==this.element)return;
      owner.unbindEvents();owner.stopObserving();owner.page?.dispose();owner.page=undefined;owner.element=undefined;
    }});
  }
  private bindEvents():void {
    if(this.eventsBound)return;this.eventsBound=true;
    if(this.options.taskIntegration!==false)this.eventWindow?.addEventListener('reminderUpdated',this.invalidate);
    this.eventWindow?.addEventListener('focus',this.invalidate);
    this.eventDocument?.addEventListener('visibilitychange',this.invalidate);
  }
  private unbindEvents():void {
    if(!this.eventsBound)return;this.eventsBound=false;
    if(this.options.taskIntegration!==false)this.eventWindow?.removeEventListener('reminderUpdated',this.invalidate);
    this.eventWindow?.removeEventListener('focus',this.invalidate);
    this.eventDocument?.removeEventListener('visibilitychange',this.invalidate);
  }
  async open(route: WorkPageRoute, context: WorkPageContext | null): Promise<void> {
    if(this.disposed)return;
    this.route=route;this.context=context;
    const existing=this.page,invalidated=this.refreshOnReturn;
    this.refreshOnReturn=false;
    if(route.kind!=='home'||!route.diary)existing?.setContext(context);
    const startedRefresh=existing?.show(route);
    // Restore the reader cursor only once, after the last catalog render.
    // A prior import or an invalidation while reading requires fresh materials.
    if(route.fromReader&&existing&&!startedRefresh&&(route.kind==='detail'||invalidated))void existing.refresh();
    const identity=pluginIdentity(this.plugin.name);
    const open=(id:string)=>this.openTab({app:this.plugin.app,custom:{id,data:{},title:identity.workTitle,icon:identity.iconId},openNewTab:false});
    const legacy=publicPluginName+'ai-work-home';
    // Let SiYuan activate an unopened 0.3.29 tab before creating a second Work. Its resolver owns the saved data.
    if(!existing&&this.plugin.name===publicPluginName&&!hasCompetingTabFactory(this.plugin,legacy)&&
        this.listTabs?.(legacy).some(tab=>!tab.model&&tab.icon===publicWorkIcon&&tab.headElement?.hasAttribute('data-initdata')&&!tab.panelElement.childElementCount)){
      await open(legacy);
      if(this.page||this.disposed)return;
    }
    await open(this.id);
    if(existing&&!startedRefresh&&!route.fromReader)void existing.refresh();
  }
  workIdForPanel(panel:HTMLElement):string|null {
    return this.element && panel.contains(this.element) && this.visible() ? this.page?.displayedFocusWork()??null : null;
  }
  createdWork(id:string):void {
    this.page?.createdWork(id);
    this.refresh();
  }
  focusScene(area:'tasks'|'calendar'|'inbox'){
    return !this.disposed&&this.page?.focusScene?.(area);
  }
  projectNames(){if(!this.disposed)return this.page?.workNames?.();}
  calendarSelection(){if(!this.disposed)return this.page?.calendarSelection?.();}
  restoreCalendar(day:string,category:string|undefined,changed:boolean,writing:boolean){
    if(!this.disposed)this.page?.restoreCalendar?.(day,category,changed,writing);
  }
  refreshHomeCalendar():void {
    if(!this.disposed)this.page?.refreshHomeCalendar?.();
  }
  refreshHomeTodos(added=false,tasksOnly=true,scheduledDay?:string):void {
    if(!this.disposed)this.page?.refreshHomeTodos(added,tasksOnly,scheduledDay);
  }
  refresh(): void {
    if(this.disposed||!this.page)return;
    if(this.visibilityObserver&&this.element?.isConnected&&
      this.element.closest('.fn__none,[hidden],[aria-hidden="true"]')&&!this.visible()){
      this.refreshOnReturn=true;
      return;
    }
    this.refreshOnReturn=false;
    void this.page.refresh();
  }
  closeBotRooms():void {this.page?.closeBotRooms?.();}
  private visible():boolean {return !!this.element&&isWorkPageVisible(this.element);}
  private updateVisibility():boolean {
    const visible=this.visible(),returned=visible&&!this.wasVisible;
    if(this.wasVisible&&!visible){
      this.closeBotRooms();
      this.releaseTimer=setTimeout(()=>{
        this.releaseTimer=undefined;
        if(!this.disposed&&!this.visible())this.page?.releaseHiddenRows?.();
      },1200);
    }
    this.wasVisible=visible;
    // A tab can hide and reopen in one observer delivery. Do not lose the
    // invalidation when both mutations are batched and wasVisible stays true.
    if(returned||(visible&&this.refreshOnReturn)){
      clearTimeout(this.releaseTimer);this.releaseTimer=undefined;
      if(this.refreshOnReturn)this.refresh();
      else this.page?.refreshReadingProgress();
    }
    return returned;
  }
  private stopObserving():void {
    clearTimeout(this.releaseTimer);this.releaseTimer=undefined;this.refreshOnReturn=false;
    this.visibilityObserver?.disconnect();this.visibilityObserver=undefined;
    this.queued=undefined;this.tasksInvalidated=false;this.wasVisible=false;
  }
  private observeVisibility(element:HTMLElement):void {
    this.wasVisible=this.visible();
    const Observer=element.ownerDocument.defaultView?.MutationObserver;
    if(!Observer)return;
    this.visibilityObserver=new Observer(()=>{
      if(this.disposed||this.element!==element)return;
      const returned=this.updateVisibility();
      if(this.wasVisible&&(returned||this.tasksInvalidated))this.refreshTasks();
    });
    // SiYuan switches Custom panels with fn__none, without calling Custom.update.
    // Observe only this instance's visibility attributes and necessary ancestors.
    for(let current:HTMLElement|null=element;current;current=current.parentElement){
      this.visibilityObserver.observe(current,{attributes:true,attributeFilter:['class','style','hidden','aria-hidden']});
    }
  }
  refreshTasks():void {
    if(this.options.taskIntegration===false||this.disposed||!this.page)return;
    this.tasksInvalidated=true;this.updateVisibility();
    if(this.queued||!this.wasVisible)return;
    const ticket={},page=this.page,element=this.element;this.queued=ticket;
    queueMicrotask(()=>{
      if(this.queued!==ticket)return;this.queued=undefined;
      if(this.disposed||this.page!==page||this.element!==element||!this.visible())return;
      this.tasksInvalidated=false;void page.refreshTasks();
    });
  }
  dispose(): void {
    this.disposed=true;this.unbindEvents();this.stopObserving();this.page?.dispose();
    if(this.element)this.element.textContent=pluginIdentity(this.plugin.name).workTitle+' 已停用，重新启用插件后可继续。';
    this.page=undefined;this.element=undefined;
  }
}
