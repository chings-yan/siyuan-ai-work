export type ReaderViewMode = 'three-column' | 'source-map' | 'source-notes';
export interface ReaderViewPreferences {schemaVersion:1;mode:Exclude<ReaderViewMode,'source-notes'>;sourceMapRatio:number;mapSurface:'notes'|'reference'}
export const defaultReaderViewPreferences=():ReaderViewPreferences=>({schemaVersion:1,mode:'three-column',sourceMapRatio:42,mapSurface:'reference'});
export function parseReaderViewPreferences(value:unknown):ReaderViewPreferences {
  if(value===undefined)return defaultReaderViewPreferences();
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Reader 视图设置无效，未覆盖原设置');
  const v={mapSurface:'reference',...value} as Record<string,unknown>;
  if(Object.keys(v).length!==4||v.schemaVersion!==1||!['three-column','source-map'].includes(String(v.mode))||!['notes','reference'].includes(String(v.mapSurface))||
    typeof v.sourceMapRatio!=='number'||!Number.isFinite(v.sourceMapRatio)||v.sourceMapRatio<30||v.sourceMapRatio>65)
    throw Error('Reader 视图设置无效，未覆盖原设置');
  return structuredClone(v) as unknown as ReaderViewPreferences;
}
export function sourceMapGeometry(width:number,ratio:number){
  const contentWidth=Number.isFinite(width)&&width>0?width:1440;
  const dividerWidth=Math.min(5,contentWidth/4),available=contentWidth-dividerWidth;
  const sourceWidth=available*Math.min(65,Math.max(30,ratio))/100;
  return {contentWidth,sourceWidth,rightWidth:available-sourceWidth,notesWidth:0,dividerWidth,compact:false,toolsOpen:true};
}
// An older installation can still read reader-v1-view on rollback.
export interface NotesViewPreferences {schemaVersion:1;enabled:boolean;ratio:number}
export function parseNotesView(input:unknown):NotesViewPreferences{
  if(input===undefined)return {schemaVersion:1,enabled:false,ratio:55};
  const value=input as Partial<NotesViewPreferences>|null;
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==3||
    value.schemaVersion!==1||typeof value.enabled!=='boolean'||!Number.isFinite(value.ratio)||
    typeof value.ratio!=='number'||value.ratio<32||value.ratio>68)throw Error('原文与笔记布局数据无效，已保留原设置');
  return {schemaVersion:1,enabled:value.enabled,ratio:value.ratio};
}
export function sourceNotesGeometry(width:number,ratio:number){
  const contentWidth=Number.isFinite(width)&&width>0?width:1440;
  const dividerWidth=Math.min(5,contentWidth/4),available=contentWidth-dividerWidth;
  const sourceWidth=available*Math.min(68,Math.max(32,ratio))/100;
  return {contentWidth,sourceWidth,notesWidth:available-sourceWidth,rightWidth:0,dividerWidth,compact:false,toolsOpen:false};
}
export const readerViewMarkup='<div class="reader-view-modes" role="group" aria-label="阅读布局"><button type="button" data-reader-view="three-column" aria-pressed="true">三栏阅读</button><button type="button" data-reader-view="source-notes" aria-pressed="false">原文＋笔记</button><button type="button" data-reader-view="source-map" aria-pressed="false">原文＋导图</button></div>';
