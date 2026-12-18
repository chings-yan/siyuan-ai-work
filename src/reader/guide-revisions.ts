import {analysisBatches,type AnalysisBatch,type Discussion} from '../../scripts/reader-document-analysis.mjs';
import {adoptionDigest} from '../work/answer-adoption.ts';
import {hash,operation,record} from './work-map-types.ts';

/** A revision replaces just the requested guide rows. The original analysis,
 * its merge results and all prior section receipts remain independently usable. */
export type GuideChange=
  | {kind:'regenerate';current:string;unit:number|null;discussion?:string}
  | {kind:'resume'|'discard'|'restore';current:string;id:string};
export interface GuideVersion {id:string;unit:number|null;deep?:boolean}
interface Run {id:string;unit:number|null;parent:string;model:string;nonce:string;discussion?:string}
export interface GuideHistory {schema:1;base:string;current:string;versions:Run[];pending:Run|null}
export interface GuideVersions {current:string;versions:GuideVersion[];pending:GuideVersion|null}

export const guideHistoryKey=(base:string)=>'reader-guide-versions-v1-'+base;
const damaged=()=>Error('导读版本记录无法核对，已保留原记录。');
const stale=()=>Error('导读版本或进度已变化，请重新查看后再操作。');
const unitValid=(unit:unknown)=>unit===null||typeof unit==='number'&&Number.isSafeInteger(unit)&&unit>0;
const validView=(v:unknown)=>typeof v==='string'&&v.length<=200&&!/[\u0000-\u001f\u007f]/u.test(v);
const revisionId=(base:string,r:Omit<Run,'id'>)=>adoptionDigest(JSON.stringify(['guide-v1',base,r.parent,r.model,r.nonce,r.unit,...(r.discussion===undefined?[]:[r.discussion])]));

export async function readGuideHistory(base:string,value:unknown):Promise<GuideHistory>{
  if(value===undefined)return {schema:1,base,current:base,versions:[],pending:null};
  if(!record(value)||Object.keys(value).length!==5||value.schema!==1||value.base!==base||
    !hash(value.current)||!Array.isArray(value.versions)||!(value.pending===null||record(value.pending)))throw damaged();
  const seen=new Set([base]);
  const checked=async(r:unknown)=>{
    if(!record(r)||Object.keys(r).length!==(Object.hasOwn(r,'discussion')?6:5)||
      Object.hasOwn(r,'discussion')&&(r.unit===null||!validView(r.discussion))||!hash(r.id)||!hash(r.parent)||!seen.has(r.parent)||seen.has(r.id)||
      !hash(r.model)||!operation(r.nonce)||!unitValid(r.unit)||r.id!==await revisionId(base,r as unknown as Run))throw damaged();
    seen.add(r.id);
  };
  for(const version of value.versions)await checked(version);
  if(!seen.has(value.current))throw damaged();
  if(value.pending){
    await checked(value.pending);
    if(value.pending.parent!==value.current)throw damaged();
  }
  return value as unknown as GuideHistory;
}

export function guideVersions(h:GuideHistory):GuideVersions|undefined{
  if(!h.versions.length&&!h.pending)return;
  const info=({id,unit,discussion}:Run)=>({id,unit,...(discussion!==undefined?{deep:true}:{})});
  return {current:h.current,versions:[{id:h.base,unit:null},...h.versions.map(info)],pending:h.pending&&info(h.pending)};
}

export async function beginRevision(h:GuideHistory,change:GuideChange,model:string){
  if(change.current!==h.current)throw stale();
  if(change.kind==='resume'){
    if(!h.pending||change.id!==h.pending.id)throw stale();
    if(model!==h.pending.model)throw Error('阅读模型或连接已切换。请切回原模型继续，或放弃本次进度后重新生成。');
    return h.pending;
  }
  if(h.pending||change.kind!=='regenerate'||!unitValid(change.unit))throw stale();
  if(change.discussion!==undefined&&(!validView(change.discussion)||change.unit===null))throw stale();
  const run={parent:h.current,model,nonce:crypto.randomUUID(),unit:change.unit,
    ...(change.discussion!==undefined?{discussion:change.discussion}:{})};
  return {...run,id:await revisionId(h.base,run)};
}

export function switchRevision(h:GuideHistory,change:GuideChange):GuideHistory{
  if(change.current!==h.current)throw stale();
  if(change.kind==='discard'&&h.pending?.id===change.id)return {...h,pending:null};
  if(change.kind==='restore'&&!h.pending&&(change.id===h.base||h.versions.some(r=>r.id===change.id)))return {...h,current:change.id};
  throw stale();
}

/** Walk the selected branch once. Newer section results shadow older ones;
 * a whole-book version ends the lookup. No network or old model is needed. */
export function guideSources(h:GuideHistory){
  type Source=Pick<Run,'unit'|'id'|'discussion'>;
  const units=new Map<number,Source>();
  let whole:Source={id:h.base,unit:null},next=h.current;
  for(let i=h.versions.length-1;i>=0&&next!==h.base;i--){
    const r=h.versions[i];
    if(r.id!==next)continue;
    if(r.unit===null){whole=r;break;}
    if(!units.has(r.unit))units.set(r.unit,r);
    next=r.parent;
  }
  return (unit:number)=>units.get(unit)??whole;
}

export function guideUnits(batch:AnalysisBatch){
  const first=batch.passages[0];
  return 'page' in first?[first.page]:[...new Set(batch.passages.map(p=>'sectionIndex' in p?p.sectionIndex:0))];
}

/** Preserve the original batch index for multi-batch sections and PDF page
 * ranges. A single-section request never includes neighbours or the book TOC. */
export function guideBatch(batch:AnalysisBatch,unit:number|null,upgrade=false):AnalysisBatch{
  if(unit===null)return batch;
  const first=batch.passages[0];
  if('page' in first){
    if(first.page!==unit)throw stale();
    return {passages:batch.passages};
  }
  const passages=batch.passages.filter(p=>'sectionIndex' in p&&p.sectionIndex===unit);
  if(!passages.length)throw stale();
  return batch.outline||upgrade?{passages,outline:analysisBatches(passages,'outline-v5')[0].outline}:{passages};
}


/** The author pass is blind to the reader's view. Journal keys and ordering
 * are identical on initial dispatch, receipt recovery and offline replay. */
export function guidePasses(index:number,view?:string):{key:string;discussion?:Discussion}[]{
  if(view===undefined)return [{key:'s'+index}];
  return [{key:'s'+index,discussion:{lens:'explain'}},{key:'c'+index,discussion:{lens:'challenge',view}}];
}
