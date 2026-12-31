import {categoryName} from '../category.ts';
import {isValidDocumentRootId} from '../core.ts';
import {isTodoPeriod} from './period.ts';
import {validDate} from './timing.ts';
import type {TodoView} from './projection.ts';
import type {TaskStatus,TodoFilters} from './types.ts';

// Keep the original encoding of "all" and "done" for saved filters. A
// separate status is needed when a date condition already occupies view.
export interface FilterSnapshot {view:TodoView;includeDone?:boolean;status?:TaskStatus;category?:string;keyword?:string;filters?:TodoFilters}
export function filterStatus(state:{view?:TodoView;status?:TaskStatus;includeDone?:boolean}):TaskStatus{
  return state.status??(state.view==='done'?'done':state.includeDone?'all':'open');
}
export interface SavedFilter {name:string;state:FilterSnapshot}
type Scopes=Record<string,SavedFilter[]>;
const LIMIT=12,TOTAL=120,MAX_LENGTH=65536;
const scopeId=(s:string)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const text=(s:unknown):s is string=>typeof s==='string'&&!/[\x00-\x1f\x7f-\x9f\u2028\u2029\ud800-\udfff]/u.test(s);
const exact=(value:unknown,keys:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).every(key=>keys.includes(key));
export const filterName=(name:string)=>name.replace(/[\u200b\ufeff]/gu,'').trim().replace(/\s+/gu,' ').normalize('NFC');
const invalid=()=>Error('筛选条件无效，请重新选择。');

// Keep only applied query values. A fixed date can expire after saving. Keep
// its exact value so the panel can mark it expired instead of widening it.
function verified(item:SavedFilter):SavedFilter {
  if(!exact(item,['name','state'])||!exact(item.state,['view','category','keyword','filters','includeDone','status']))throw invalid();
  const name=text(item.name)?filterName(item.name):'';
  if(!name||name.length>24)throw Error('请输入 1 至 24 个字符的筛选名称。');
  const {view,category,keyword,filters,includeDone,status}=item.state;
  if(includeDone!==undefined&&(includeDone!==true||view!=='all'))throw invalid();
  if(status!==undefined&&(includeDone||view==='inbox'||view==='done'||(status!=='done'&&status!=='all')))throw invalid();
  if(!['all','inbox','today','later','unscheduled','done'].includes(view)||
    (category!==undefined&&categoryName(category)!==category)||
    (keyword!==undefined&&(!text(keyword)||keyword.length>120||keyword.trim()!==keyword)))throw invalid();
  const state:FilterSnapshot={view,...includeDone&&{includeDone},...status&&{status},...category!==undefined&&{category},...keyword!==undefined&&{keyword}};
  if(filters!==undefined){
    if(!exact(filters,['source','important','hasReminder','repeating','day','period']))throw invalid();
    const {source,important,hasReminder,repeating,day,period}=filters;
    if(source!==undefined&&source!=='manual'&&!(typeof source==='string'&&/^(document|notebook):/.test(source)&&
        isValidDocumentRootId(source.slice(source.indexOf(':')+1))))throw invalid();
    if([important,hasReminder,repeating].some(v=>v!==undefined&&typeof v!=='boolean')||
      (day!==undefined&&(view!=='later'||!validDate(day)||day.length!==10))||
      (period!==undefined&&((view!=='all'&&view!=='inbox')||!isTodoPeriod(period))))throw invalid();
    // Stable key order makes optimistic comparisons independent of UI order.
    state.filters={...source&&{source},...important!==undefined&&{important},...hasReminder!==undefined&&{hasReminder},
      ...repeating!==undefined&&{repeating},...day&&{day},...period&&{period}};
  }
  return {name,state};
}

export class SavedFilters {
  constructor(private readonly storage:Pick<Storage,'getItem'|'setItem'>,private readonly key:string){}

  private read():Scopes {
    let raw:string|null;
    try{raw=this.storage.getItem(this.key);}catch{throw Error('无法读取本机常用筛选。');}
    if(raw===null)return {};
    try{
      if(raw.length>MAX_LENGTH)throw invalid();
      const data=JSON.parse(raw);
      if(!exact(data,['schema','scopes'])||data.schema!==1||!data.scopes||typeof data.scopes!=='object'||Array.isArray(data.scopes))throw invalid();
      let count=0;
      const scopes:Scopes=data.scopes;
      for(const [scope,items] of Object.entries(scopes)){
        if(!scopeId(scope)||!Array.isArray(items)||!items.length||items.length>LIMIT)throw invalid();
        count+=items.length;
        if(count>TOTAL)throw invalid();
        const checked=items.map(verified);
        if(new Set(checked.map(i=>i.name)).size!==checked.length)throw invalid();
        scopes[scope]=checked;
      }
      return scopes;
    }catch{throw Error('无法核对常用筛选，已保留原数据。');}
  }
  list(scope:string):SavedFilter[]{
    if(!scopeId(scope))throw invalid();
    return this.read()[scope]??[];
  }
  async put(scope:string,item:SavedFilter,expected?:SavedFilter){
    await this.change(scope,verified(item),expected===undefined?undefined:verified(expected));
  }
  async remove(scope:string,expected:SavedFilter){
    await this.change(scope,undefined,verified(expected));
  }
  private async change(scope:string,item:SavedFilter|undefined,expected?:SavedFilter){
    if(!scopeId(scope))throw invalid();
    // Load the latest collection under the shared lock. Without Web Locks
    // the synchronous read/change/write still runs in one JS turn.
    let started=false;
    const update=async()=>{
      started=true;
      const scopes=this.read(),items=scopes[scope]??[];
      const i=expected?items.findIndex(x=>x.name===expected.name):items.length;
      if(expected&&(i<0||JSON.stringify(items[i])!==JSON.stringify(expected)))throw Error('常用筛选已变化，请重新打开筛选再试。');
      if(item){
        if(items.some((x,index)=>index!==i&&x.name===item.name))throw Error('已有同名筛选，请换一个名称。');
        if(i>=LIMIT)throw Error('当前范围最多保存 12 条筛选，请先移除一条。');
        if(!expected&&Object.values(scopes).reduce((n,list)=>n+list.length,0)>=TOTAL)
          throw Error('本机最多保存 120 条筛选，请先移除一条。');
        items[i]=item;
      }else items.splice(i,1);
      if(items.length)scopes[scope]=items;
      else delete scopes[scope];
      const raw=JSON.stringify({schema:1,scopes});
      if(raw.length>MAX_LENGTH)throw Error('常用筛选空间已满，请先移除一条。');
      try{this.storage.setItem(this.key,raw);}catch{throw Error('无法保存常用筛选，请检查本机存储空间。');}
      try{if(this.storage.getItem(this.key)===raw)return;}catch{/* Readback was unavailable. */}
      throw Error('无法核对保存结果，请重新打开筛选查看。');
    };
    try{
      const locks=globalThis.navigator?.locks;
      if(locks)await locks.request(this.key,update);
      else await update();
    }catch(error){
      if(started)throw error;
      throw Error('暂时无法更新常用筛选，请稍后重试。');
    }
  }
}
