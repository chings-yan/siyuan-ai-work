import type { StoragePort } from '../work/store.ts';
import {parseNotesView,type ReaderViewMode,defaultReaderViewPreferences,parseReaderViewPreferences,type ReaderViewPreferences} from './view-mode.ts';
export type ReaderRightTab = 'ai' | 'maps' | 'materials';
// Store the last ordinary tool separately. Previous versions strictly validate both
// the Work binding and the article UI and must still be able to open either.
export type ReaderTool = ReaderRightTab | 'guide';
export type GuideView = 'guide' | 'tools' | 'notes';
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
    rightWidth=Math.min(available,toolsOpen?Math.min(contentWidth*.36,300):60);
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
/** Shared by every Reader tab; ordered physical writes prevent older snapshots winning. */
export class ReaderUiStore {
  layout=defaultReaderLayout();
  view=defaultReaderViewPreferences();
  notesView=parseNotesView(undefined);
  get mode():ReaderViewMode{return this.notesView.enabled?'source-notes':this.view.mode;}
  private loading?:Promise<void>;
  private readonly workspaces=new Map<string,ReaderWorkspaceUi>();
  private readonly workspaceLoads=new Map<string,Promise<ReaderWorkspaceUi>>();
  private readonly writes=new Map<string,Promise<void>>();
  private readonly updates=new Set<Promise<void>>();
  private readonly listeners=new Set<()=>void>();
  constructor(private readonly storage:StoragePort){}
  ready():Promise<void>{return this.loading??=Promise.all([
    Promise.resolve().then(()=>this.storage.loadData('reader-v1-layout')),
    Promise.resolve().then(()=>this.storage.loadData('reader-v1-view')),
    Promise.resolve().then(()=>this.storage.loadData('reader-v1-note-view'))
  ]).then(([layout,view,pair])=>{this.notesView=parseNotesView(pair);this.layout=layoutValue(layout);this.view=parseReaderViewPreferences(view);});}
  subscribe(listener:()=>void):()=>void{this.listeners.add(listener);return()=>this.listeners.delete(listener);}
  private write(key:string,value:unknown):Promise<void>{
    const snapshot=structuredClone(value);
    // A failed verification fences later writes to this key, including the unload flush.
    const pending=(this.writes.get(key)??Promise.resolve()).then(async()=>{await this.storage.saveData(key,snapshot);});
    this.writes.set(key,pending);
    void pending.then(()=>{if(this.writes.get(key)===pending)this.writes.delete(key);},()=>{/* retain failed fence */});
    return pending;
  }
  private track(update:Promise<void>):Promise<void>{
    this.updates.add(update);
    const done=()=>{this.updates.delete(update);};
    void update.then(done,done);
    return update;
  }
  async loadGuideView(scope:string):Promise<GuideView|undefined>{
    const key='reader-v1-guide-view-'+scope;
    await this.writes.get(key);
    const value=await this.storage.loadData(key);
    if(value===undefined)return;
    if(record(value)&&value.schemaVersion===1&&exactKeys(value,['schemaVersion','view'])&&
      (value.view==='guide'||value.view==='tools'||value.view==='notes'))return value.view;
    throw invalid();
  }
  saveGuideView(scope:string,view:GuideView){
    return this.track(this.write('reader-v1-guide-view-'+scope,{schemaVersion:1,view}));
  }
  updateLayout(patch:Partial<ReaderLayout>):Promise<void>{
    return this.track(this.ready().then(()=>{
      this.layout=layoutValue({...this.layout,...patch});this.listeners.forEach(fn=>fn());
      return this.write('reader-v1-layout',this.layout);
    }));
  }
  /** Separate from the v1 geometry so an older plugin can still restore its three-column layout. */
  updateNotesRatio(ratio:number){
    return this.track(this.ready().then(()=>{
      this.notesView=parseNotesView({...this.notesView,ratio});
      this.listeners.forEach(fn=>fn());
      return this.write('reader-v1-note-view',this.notesView);
    }));
  }
  setMode(mode:ReaderViewMode):Promise<void>{
    return this.track(this.ready().then(async()=>{
      if(this.mode===mode)return;
      const enabled=mode==='source-notes';
      const writes:Promise<void>[]=[];
      if(mode!=='source-notes'&&this.view.mode!==mode){
        this.view=parseReaderViewPreferences({...this.view,mode});
        writes.push(this.write('reader-v1-view',this.view));
      }
      if(this.notesView.enabled!==enabled){
        this.notesView=parseNotesView({...this.notesView,enabled});
        writes.push(this.write('reader-v1-note-view',this.notesView));
      }
      this.listeners.forEach(fn=>fn());
      await Promise.all(writes);
    }));
  }
  updateView(patch:Partial<ReaderViewPreferences>):Promise<void>{
    return this.track(this.ready().then(()=>{
      this.view=parseReaderViewPreferences({...this.view,...patch});this.listeners.forEach(fn=>fn());
      return this.write('reader-v1-view',this.view);
    }));
  }
  // An optional hint for batching fresh ownership checks on a warm reopen.
  positionIds(workspaceId:string){
    const ui=this.workspaces.get(workspaceId);
    if(!ui)return [];
    return [ui.sourcePosition.blockId,ui.notesPosition.blockId].filter(id);
  }
  loadWorkspace(workspaceId:string):Promise<ReaderWorkspaceUi>{
    if(!id(workspaceId))return Promise.reject(invalid());
    const current=this.workspaces.get(workspaceId);if(current)return Promise.resolve(structuredClone(current));
    let pending=this.workspaceLoads.get(workspaceId);
    if(!pending){
      pending=Promise.resolve().then(()=>this.storage.loadData('reader-v1-ui-'+workspaceId)).then(value=>{
        const result=workspaceValue(value,workspaceId);
        this.workspaces.set(workspaceId,result);
        return result;
      });
      this.workspaceLoads.set(workspaceId,pending);
      void pending.then(()=>{this.workspaceLoads.delete(workspaceId);},()=>{/* preserve failed loads until reload */});
    }
    return pending.then(value=>structuredClone(value));
  }
  async savedWorkspace(workspaceId:string):Promise<ReaderWorkspaceUi>{
    if(!id(workspaceId))throw invalid();
    const key='reader-v1-ui-'+workspaceId;
    // Another window can save a new position. A failed local write never confirms its optimistic page.
    await this.writes.get(key);
    return workspaceValue(await this.storage.loadData(key),workspaceId);
  }
  updateWorkspace(workspaceId:string,patch:Partial<ReaderWorkspaceUi>):Promise<void>{
    return this.track(this.loadWorkspace(workspaceId).then(()=>{
      const value=workspaceValue({...this.workspaces.get(workspaceId),...patch},workspaceId);this.workspaces.set(workspaceId,value);
      return this.write('reader-v1-ui-'+workspaceId,value);
    }));
  }
  async flush():Promise<void>{
    const result=await Promise.allSettled([this.loading,...this.updates,...this.writes.values()]);
    for(const item of result)if(item.status==='rejected')throw item.reason;
  }
}

export { layoutValue as parseReaderLayout, workspaceValue as parseReaderWorkspaceUi };
