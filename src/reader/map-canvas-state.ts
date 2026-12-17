import type {AnnotatableMap} from './work-map-types.ts';

export interface CanvasPoint {x:number;y:number}
export interface CanvasLayout {positions:Record<string,CanvasPoint>;view:{x:number;y:number;scale:number}|null}
export type CanvasMode='free'|'structure'|'tree'|'outline';
export const canvasModes:Record<CanvasMode,string>={free:'自由画布',structure:'横向结构',tree:'纵向树状',outline:'阅读纲要'};
export interface CanvasPresentation {
  layout:CanvasLayout;
  change:(layout:CanvasLayout)=>void;
  mode?:CanvasMode;
  selectMode?:(mode:CanvasMode)=>void;
  caption?:(id:string)=>{label:string;text:string}|undefined;
}
export interface CanvasRecord extends CanvasLayout {schemaVersion:1;workId:string;mapId:string;operationId:string}
export const canvasStorageKey=(id:string)=>'reader-map-canvas-v1-'+id;
export const canvasViewsKey=(id:string)=>'reader-map-views-v1-'+id;
export interface CanvasViews {schemaVersion:1;workId:string;mapId:string;operationId:string;mode:CanvasMode;layouts:Partial<Record<CanvasMode,CanvasLayout>>}
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&Object.keys(v).every(k=>keys.includes(k));
const coordinate=(v:unknown):v is number=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1000000;
export const canvasPoint=(v:unknown):v is CanvasPoint=>object(v)&&exact(v,['x','y'])&&coordinate(v.x)&&coordinate(v.y);
/** Presentation state only. Never rewrite the map payload or infer new parent relationships. */
export function readCanvasRecord(raw:unknown,map:AnnotatableMap):CanvasRecord {
  if(raw===undefined)return {schemaVersion:1,workId:map.workId,mapId:map.mapDocumentId,operationId:map.operationId,positions:{},view:null};
  const fail=()=>Error('画布布局暂不能核验，原记录已保留。');
  if(!object(raw)||!exact(raw,['schemaVersion','workId','mapId','operationId','positions','view'])||raw.schemaVersion!==1||raw.workId!==map.workId||raw.mapId!==map.mapDocumentId||raw.operationId!==map.operationId||!object(raw.positions))throw fail();
  if(Object.keys(raw.positions).length>6000)throw fail();
  for(const [id,p] of Object.entries(raw.positions))if(!id||id.length>128||['__proto__','constructor','prototype'].includes(id)||!canvasPoint(p))throw fail();
  if(raw.view!==null&&(!object(raw.view)||!exact(raw.view,['x','y','scale'])||!coordinate(raw.view.x)||!coordinate(raw.view.y)||typeof raw.view.scale!=='number'||raw.view.scale<.15||raw.view.scale>2))throw fail();
  return structuredClone(raw) as unknown as CanvasRecord;
}

/** New view records never migrate or overwrite the existing free-canvas record. */
export function readCanvasViews(raw:unknown,map:AnnotatableMap,hasLegacy=false):CanvasViews {
  if(raw===undefined)return {schemaVersion:1,workId:map.workId,mapId:map.mapDocumentId,operationId:map.operationId,mode:hasLegacy?'free':'structure',layouts:{}};
  const fail=()=>Error('导图视图设置无法核验，原记录已保留。');
  if(!object(raw)||!exact(raw,['schemaVersion','workId','mapId','operationId','mode','layouts'])||raw.schemaVersion!==1||raw.workId!==map.workId||raw.mapId!==map.mapDocumentId||raw.operationId!==map.operationId||typeof raw.mode!=='string'||!Object.hasOwn(canvasModes,raw.mode)||!object(raw.layouts))throw fail();
  for(const [mode,value] of Object.entries(raw.layouts)){
    if(!Object.hasOwn(canvasModes,mode)||mode==='free'||!object(value)||!exact(value,['positions','view']))throw fail();
    readCanvasRecord({schemaVersion:1,workId:map.workId,mapId:map.mapDocumentId,operationId:map.operationId,...value},map);
  }
  return structuredClone(raw) as unknown as CanvasViews;
}
