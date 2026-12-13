export type ReaderViewMode = 'three-column' | 'source-map';
export interface ReaderViewPreferences {schemaVersion:1;mode:ReaderViewMode;sourceMapRatio:number;mapSurface:'notes'|'reference'}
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
export const readerViewMarkup='<div class="reader-view-modes" role="group" aria-label="阅读布局"><button type="button" data-reader-view="three-column" aria-pressed="true">三栏阅读</button><button type="button" data-reader-view="source-map" aria-pressed="false">原文＋导图</button></div>';
