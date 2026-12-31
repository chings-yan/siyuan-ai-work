import type { StoragePort } from '../work/store.ts';
import {changeLocal,readLocal} from '../work/local-journal.ts';
import {parseNotesView,type ReaderViewMode,defaultReaderViewPreferences,parseReaderViewPreferences,type ReaderViewPreferences} from './view-mode.ts';
export type ReaderRightTab = 'ai' | 'maps' | 'materials';
// Store the last ordinary tool separately. Previous versions strictly validate both
// the Work binding and the article UI and must still be able to open either.
export type ReaderTool = ReaderRightTab | 'guide';
export type GuideView = 'guide' | 'tools' | 'notes';
export type ReaderPane = 'source'|'notes'|'tools';
type PaneOrders=Record<ReaderViewMode,ReaderPane[]>;
const presetOrders:PaneOrders={
  'three-column':['source','notes','tools'],
  'source-map':['source','tools'],
  'source-notes':['source','notes']
};
export interface ReaderLayout {schemaVersion:1;leftRatio:number;rightWidth:number;rightCollapsed:boolean;notesOutlineCollapsed:boolean;mapExpanded:boolean}
export interface ReaderScrollAnchor {blockId:string|null;offset:number;scrollTop:number}
export type ReaderActiveResource = {kind:'auto'|'document'} | {kind:'pdf';attachmentDocumentId:string};
export interface ReaderPdfPosition {attachmentDocumentId:string;page:number}
export interface ReaderWorkspaceUi {schemaVersion:1;workspaceId:string;activeResource:ReaderActiveResource;pdfPosition:ReaderPdfPosition|null;activeChatId:string|null;activeMapDocumentId:string|null;mapMode:'outline'|'ai';activeAiMapDocumentId:string|null;sourcePosition:ReaderScrollAnchor;notesPosition:ReaderScrollAnchor;sourceChapterId:string|null;notesChapterId:string|null;rightTab:ReaderRightTab}
export const defaultReaderLayout=():ReaderLayout=>({schemaVersion:1,leftRatio:53,rightWidth:360,rightCollapsed:false,notesOutlineCollapsed:true,mapExpanded:false});
export const defaultWorkspaceUi=(workspaceId:string):ReaderWorkspaceUi=>({schemaVersion:1,workspaceId,activeResource:{kind:'auto'},pdfPosition:null,activeChatId:null,activeMapDocumentId:null,mapMode:'outline',activeAiMapDocumentId:null,sourcePosition:{blockId:null,offset:0,scrollTop:0},notesPosition:{blockId:null,offset:0,scrollTop:0},sourceChapterId:null,notesChapterId:null,rightTab:'ai'});
const clamp=(value:number,min:number,max:number)=>Math.max(min,Math.min(max,value));
export function readerGeometry(layout:ReaderLayout,tab:ReaderTool,width:number,compactToolsOpen=false){
  // A newly mounted or hidden native tab may not have a measurable box yet.
  const contentWidth=Number.isFinite(width)&&width>0?width:1440;
  const compact=contentWidth<=960;
  const dividerWidth=compact?Math.min(4,contentWidth/2):5;
  const available=contentWidth-2*dividerWidth;
  const toolsOpen=compact?compactToolsOpen:!layout.rightCollapsed;
  let rightWidth:number;
  if(compact){
    rightWidth=Math.min(available,60);
    if(toolsOpen){
      // Keep the source track identical to the folded layout. The tool gets
      // the notes track, its separator and the full width of the rail.
      const sourceWidth=(available-rightWidth)*clamp(layout.leftRatio,38,62)/100;
      return {contentWidth,sourceWidth,notesWidth:0,rightWidth:contentWidth-dividerWidth-sourceWidth,dividerWidth,compact,toolsOpen};
    }
  }else if(toolsOpen){
    const expanded=tab==='maps'&&layout.mapExpanded;
    const readingReserve=expanded?650:800;
    rightWidth=clamp(expanded?680:layout.rightWidth,300,Math.max(300,available-readingReserve));
  }else{
    rightWidth=40;
  }
  const readingWidth=available-rightWidth;
  const sourceWidth=readingWidth*clamp(layout.leftRatio,38,62)/100;
  return {contentWidth,rightWidth,sourceWidth,notesWidth:readingWidth-sourceWidth,dividerWidth,compact,toolsOpen};
}
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const id=(v:unknown):v is string=>typeof v==='string'&&/^\d{14}-[a-z0-9]{7}$/.test(v);
const nullableId=(v:unknown)=>v===null||id(v);
const finite=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v);
const exactKeys=(value:Record<string,unknown>,keys:string[])=>Object.keys(value).length===keys.length&&Object.keys(value).every(key=>keys.includes(key));
const invalid=()=>new Error('Reader 布局或阅读位置数据无效，已停止覆盖；请核对插件存储');
function layoutValue(value:unknown):ReaderLayout{
  if(value===undefined)return defaultReaderLayout();
  if(!record(value)||!exactKeys(value,['schemaVersion','leftRatio','rightWidth','rightCollapsed','notesOutlineCollapsed','mapExpanded'])||value.schemaVersion!==1||!finite(value.leftRatio)||value.leftRatio<38||value.leftRatio>62||!finite(value.rightWidth)||value.rightWidth<300||value.rightWidth>4000||!['rightCollapsed','notesOutlineCollapsed','mapExpanded'].every(k=>typeof value[k]==='boolean'))throw invalid();
  return structuredClone(value) as unknown as ReaderLayout;
}
function anchor(value:unknown):boolean{return record(value)&&exactKeys(value,['blockId','offset','scrollTop'])&&nullableId(value.blockId)&&finite(value.offset)&&Math.abs(value.offset)<1e7&&finite(value.scrollTop)&&value.scrollTop>=0&&value.scrollTop<1e9;}
function resource(value:unknown):boolean{
  if(!record(value))return false;
  if(value.kind==='pdf')return exactKeys(value,['kind','attachmentDocumentId'])&&id(value.attachmentDocumentId);
  return exactKeys(value,['kind'])&&(value.kind==='document'||value.kind==='auto');
}
function pdfPosition(value:unknown):boolean {
  return value===null || (record(value)&&exactKeys(value,['attachmentDocumentId','page'])&&id(value.attachmentDocumentId)&&
    typeof value.page==='number'&&Number.isSafeInteger(value.page)&&value.page>0);
}
function workspaceValue(value:unknown,workspaceId:string):ReaderWorkspaceUi{
  if(value===undefined)return defaultWorkspaceUi(workspaceId);
  // v1 layouts from the previous candidate had only an outline selection. Never discard their reading positions.
  if(record(value)&&!Object.hasOwn(value,'mapMode')&&!Object.hasOwn(value,'activeAiMapDocumentId'))value={...value,mapMode:'outline',activeAiMapDocumentId:null};
  if(record(value)&&!Object.hasOwn(value,'pdfPosition'))value={...value,pdfPosition:null};
  if(!record(value)||!exactKeys(value,['schemaVersion','workspaceId','activeResource','pdfPosition','activeChatId','activeMapDocumentId','mapMode','activeAiMapDocumentId','sourcePosition','notesPosition','sourceChapterId','notesChapterId','rightTab'])||value.schemaVersion!==1||value.workspaceId!==workspaceId||!resource(value.activeResource)||!pdfPosition(value.pdfPosition)||!(value.activeChatId===null||typeof value.activeChatId==='string')||!nullableId(value.activeMapDocumentId)||!nullableId(value.activeAiMapDocumentId)||!['outline','ai'].includes(String(value.mapMode))||!anchor(value.sourcePosition)||!anchor(value.notesPosition)||!nullableId(value.sourceChapterId)||!nullableId(value.notesChapterId)||!['ai','maps','materials'].includes(String(value.rightTab)))throw invalid();
  return structuredClone(value) as unknown as ReaderWorkspaceUi;
}
function paneOrder(mode:ReaderViewMode,value:unknown):ReaderPane[]{
  const panes=presetOrders[mode];
  if(!panes||!Array.isArray(value)||value.length!==panes.length||!panes.every(pane=>value.includes(pane)))throw invalid();
  return [...value];
}
function readOrders(value:unknown):PaneOrders{
  if(!record(value)||!exactKeys(value,Object.keys(presetOrders)))throw invalid();
  return {
    'three-column':paneOrder('three-column',value['three-column']),
    'source-map':paneOrder('source-map',value['source-map']),
    'source-notes':paneOrder('source-notes',value['source-notes'])
  };
}
class SharedReaderUi {
  readonly anchors=new Map<string,string[]>();
  readonly workspaceLoads=new Map<string,Promise<ReaderWorkspaceUi>>();
  readonly writes=new Map<string,Promise<void>>();
  readonly updates=new Map<Promise<void>,string|undefined>();
}
/** Views share article positions and ordered writes. Layout listeners belong only
 * to the tabs displaying the same Work (or the same standalone workspace). */
export class ReaderUiStore {
  layout=defaultReaderLayout();
  view=defaultReaderViewPreferences();
  notesView=parseNotesView(undefined);
  private orders={...presetOrders};
  get mode():ReaderViewMode{return this.notesView.enabled?'source-notes':this.view.mode;}
  get order():ReaderPane[]{return [...this.orders[this.mode]];}
  private loading?:Promise<void>;
  private readonly shared:SharedReaderUi;
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly storage:StoragePort,private readonly parent?:ReaderUiStore,readonly scope?:string){
    this.shared=parent?.shared??new SharedReaderUi();
  }
  get readingWindowOwner():object{return this.shared;}
  forLayout(kind:'work'|'article',identity:string){
    if((kind!=='work'&&kind!=='article')||!id(identity))throw invalid();
    return new ReaderUiStore(this.storage,this.parent??this,kind+'-'+identity);
  }
  ready():Promise<void>{return this.loading??=this.loadArrangement();}
  private async loadArrangement(){
    if(!this.parent){
      const [layout,view,pair,orders]=await Promise.all([
        this.storage.loadData('reader-v1-layout'),this.storage.loadData('reader-v1-view'),
        this.storage.loadData('reader-v1-note-view'),this.storage.loadData('reader-v1-pane-order')
      ]);
      this.notesView=parseNotesView(pair);this.layout=layoutValue(layout);this.view=parseReaderViewPreferences(view);
      if(orders!==undefined)this.orders=readOrders(orders);
      return;
    }
    const key='reader-v1-layout-'+this.scope;
    // An immediate reopen can race the last split's change before its write
    // reaches the queue. Wait only for changes to this particular layout.
    const changes:Promise<void>[]=[];
    for(const [update,scope] of this.shared.updates)if(scope===this.scope)changes.push(update);
    if(changes.length)await Promise.allSettled(changes);
    await this.shared.writes.get(key);
    const value=await this.storage.loadData(key);
    if(value===undefined){
      await this.parent.ready();
      this.layout={...this.parent.layout};
      this.view={...this.parent.view};
      this.notesView={...this.parent.notesView};
      return;
    }
    if(!record(value)||!exactKeys(value,['schemaVersion','scope','layout','view','notesView','orders'])||
      value.schemaVersion!==1||value.scope!==this.scope||!record(value.layout)||!record(value.view)||
      !record(value.notesView)||typeof value.view.mode!=='string'||typeof value.view.mapSurface!=='string')throw invalid();
    this.orders=readOrders(value.orders);
    this.layout=layoutValue(value.layout);
    this.view=parseReaderViewPreferences(value.view);
    this.notesView=parseNotesView(value.notesView);
  }
  subscribe(listener:()=>void):()=>void{this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  private write(key:string,value:unknown):Promise<void>{
    const snapshot=structuredClone(value);
    return this.queueWrite(key,async()=>{await this.storage.saveData(key,snapshot);});
  }
  private queueWrite(key:string,write:()=>Promise<void>):Promise<void>{
    // A failed verification fences later writes to this key, including the unload flush.
    const pending=(this.shared.writes.get(key)??Promise.resolve()).then(write);
    this.shared.writes.set(key,pending);
    void pending.then(()=>{if(this.shared.writes.get(key)===pending)this.shared.writes.delete(key);},()=>{/* retain failed fence */});
    return pending;
  }
  private track(update:Promise<void>,layoutScope?:string):Promise<void>{
    this.shared.updates.set(update,layoutScope);
    const done=()=>{this.shared.updates.delete(update);};
    void update.then(done,done);
    return update;
  }
  async loadGuideView(scope:string):Promise<GuideView|undefined>{
    const key='reader-v1-guide-view-'+scope;
    await this.shared.writes.get(key);
    const value=await this.storage.loadData(key);
    if(value===undefined)return;
    if(record(value)&&value.schemaVersion===1&&exactKeys(value,['schemaVersion','view'])&&
      (value.view==='guide'||value.view==='tools'||value.view==='notes'))return value.view;
    throw invalid();
  }
  saveGuideView(scope:string,view:GuideView){
    return this.track(this.write('reader-v1-guide-view-'+scope,{schemaVersion:1,view}));
  }
  private saveArrangement(...changed:('layout'|'view'|'notesView'|'orders')[]):Promise<void>{
    this.listeners.forEach(fn=>fn());
    if(this.scope)return this.write('reader-v1-layout-'+this.scope,{
      schemaVersion:1,scope:this.scope,layout:this.layout,view:this.view,notesView:this.notesView,orders:this.orders
    });
    // Unscoped clients still use the original, independently validated files.
    const keys={layout:'reader-v1-layout',view:'reader-v1-view',notesView:'reader-v1-note-view',orders:'reader-v1-pane-order'};
    return Promise.all(changed.map(field=>this.write(keys[field],this[field]))).then(()=>{});
  }
  private changeArrangement(change:()=>Promise<void>|undefined){
    return this.track(this.ready().then(change),this.scope);
  }
  updateLayout(patch:Partial<ReaderLayout>):Promise<void>{
    return this.changeArrangement(()=>{
      this.layout=layoutValue({...this.layout,...patch});
      return this.saveArrangement('layout');
    });
  }
  updateNotesRatio(ratio:number){
    return this.changeArrangement(()=>{
      this.notesView=parseNotesView({...this.notesView,ratio});
      return this.saveArrangement('notesView');
    });
  }
  setMode(mode:ReaderViewMode):Promise<void>{
    return this.changeArrangement(()=>{
      if(this.mode===mode)return;
      const changed:('view'|'notesView')[]=[];
      if(mode!=='source-notes'&&this.view.mode!==mode){
        this.view=parseReaderViewPreferences({...this.view,mode});
        changed.push('view');
      }
      const enabled=mode==='source-notes';
      if(this.notesView.enabled!==enabled){
        this.notesView=parseNotesView({...this.notesView,enabled});
        changed.push('notesView');
      }
      return this.saveArrangement(...changed);
    });
  }
  updateView(patch:Partial<ReaderViewPreferences>):Promise<void>{
    return this.changeArrangement(()=>{
      this.view=parseReaderViewPreferences({...this.view,...patch});
      return this.saveArrangement('view');
    });
  }
  updateOrder(order:ReaderPane[]):Promise<void>{
    return this.changeArrangement(()=>{
      const mode=this.mode,next=paneOrder(mode,order);
      if(next.every((pane,index)=>this.orders[mode][index]===pane))return;
      this.orders[mode]=next;
      return this.saveArrangement('orders');
    });
  }
  resetArrangement():Promise<void>{
    return this.changeArrangement(()=>{
      const mode=this.mode;
      this.orders[mode]=presetOrders[mode];
      if(mode==='source-notes'){
        this.notesView={...this.notesView,ratio:parseNotesView(undefined).ratio};
        return this.saveArrangement('orders','notesView');
      }
      if(mode==='source-map'){
        this.view={...this.view,sourceMapRatio:defaultReaderViewPreferences().sourceMapRatio};
        return this.saveArrangement('orders','view');
      }
      this.layout={...defaultReaderLayout(),notesOutlineCollapsed:this.layout.notesOutlineCollapsed};
      return this.saveArrangement('orders','layout');
    });
  }
  // An optional hint for batching fresh ownership checks on a warm reopen.
  positionIds(workspaceId:string){
    return this.shared.anchors.get(workspaceId)?.slice()??[];
  }
  private rememberAnchors(ui:ReaderWorkspaceUi){
    const recent=this.shared.anchors;
    recent.delete(ui.workspaceId);
    recent.set(ui.workspaceId,[ui.sourcePosition.blockId,ui.notesPosition.blockId].filter(id));
    if(recent.size>24)recent.delete(recent.keys().next().value!);
  }
  loadWorkspace(workspaceId:string):Promise<ReaderWorkspaceUi>{
    if(!id(workspaceId))return Promise.reject(invalid());
    const writing=this.shared.writes.get('reader-v1-ui-'+workspaceId);
    if(writing)return writing.then(()=>this.loadWorkspace(workspaceId));
    let pending=this.shared.workspaceLoads.get(workspaceId);
    if(!pending){
      pending=this.savedWorkspace(workspaceId).then(result=>{
        this.rememberAnchors(result);
        return result;
      });
      this.shared.workspaceLoads.set(workspaceId,pending);
      void pending.then(()=>{this.shared.workspaceLoads.delete(workspaceId);},()=>{/* preserve failed loads until reload */});
    }
    return pending.then(value=>structuredClone(value));
  }
  async savedWorkspace(workspaceId:string):Promise<ReaderWorkspaceUi>{
    if(!id(workspaceId))throw invalid();
    const key='reader-v1-ui-'+workspaceId;
    // Another window can save a new position. A failed local write never confirms its optimistic page.
    await this.shared.writes.get(key);
    return workspaceValue(await readLocal(this.storage,key),workspaceId);
  }
  updateWorkspace(workspaceId:string,patch:Partial<ReaderWorkspaceUi>):Promise<void>{
    if(!id(workspaceId))return Promise.reject(invalid());
    const key='reader-v1-ui-'+workspaceId,loading=this.shared.workspaceLoads.get(workspaceId);
    if(!Object.keys(patch).length)return this.shared.writes.get(key)??Promise.resolve();
    const snapshot=structuredClone(patch);
    // Register the pending save synchronously for close/reopen. Another native
    // window may have moved either editor since this tab last read the file.
    return this.track(this.queueWrite(key,async()=>{
      if(loading)await loading;
      const saved=await changeLocal(this.storage,key,raw=>
        workspaceValue({...workspaceValue(raw,workspaceId),...snapshot},workspaceId));
      this.rememberAnchors(saved);
    }));
  }
  async flush():Promise<void>{
    const result=await Promise.allSettled([this.loading,...this.shared.updates.keys(),...this.shared.writes.values()]);
    for(const item of result)if(item.status==='rejected')throw item.reason;
  }
}

export { layoutValue as parseReaderLayout, workspaceValue as parseReaderWorkspaceUi };
