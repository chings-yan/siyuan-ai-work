import {pluginIdentity} from '../plugin-identity.ts';
import {categoryName,categoryNames} from '../category.ts';
import type {TodoService} from '../todos/service.ts';
import {categoryKey,categoryDefault,defaultCategories} from './task-tint.ts';
import {validColor} from './project-color.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import type {StoragePort} from './store.ts';

const key='task-colors-v1';
export const colorModes={smart:'智能配色',project:'按项目',category:'按标签'} as const;
export type ColorMode=keyof typeof colorModes;
export interface TaskPalette {mode:ColorMode;colors:ReadonlyMap<string,string>;hidden?:ReadonlySet<string>}
const validMode=(m:unknown):m is ColorMode=>typeof m==='string'&&Object.hasOwn(colorModes,m);
function readPalette(raw:unknown):TaskPalette{
  const colors=new Map<string,string>();
  if(raw===undefined||raw==='')return {mode:'smart',colors};
  if(raw&&typeof raw==='object'&&'schema' in raw&&raw.schema===1&&'mode' in raw&&validMode(raw.mode)&&
      'colors' in raw&&Array.isArray(raw.colors)){
    for(const entry of raw.colors){
      if(!Array.isArray(entry)||entry.length!==2||!entry[0]||categoryName(entry[0])!==entry[0]||
          !validColor(entry[1])||colors.has(entry[0]))throw Error('标签颜色记录无效。');
      colors.set(entry[0],entry[1].toLowerCase());
    }
    if('hidden' in raw){
      if(!Array.isArray(raw.hidden)||raw.hidden.some(name=>!defaultCategories.includes(name)))throw Error('标签建议记录无效。');
      return {mode:raw.mode,colors,hidden:new Set<string>(raw.hidden)};
    }
    return {mode:raw.mode,colors};
  }
  throw Error('无法读取任务配色。');
}

// A shared rule per document resolves colours on existing and future rows.
// Never repaint a task list, query the journal, or retain task objects here.
function rules(scope:string,{mode,colors}:TaskPalette){
  const root='[data-hermes-plugin="'+scope+'"]';
  const neutral='var(--hwb-label,var(--hint,#778494))';
  const tag=mode==='project'?neutral:'var(--hwb-category,'+neutral+')';
  const tokens=Array.from(colors,([name,value])=>'--hwb-tag-'+categoryKey(name)+':'+value+';').join('');
  return root+'{'+tokens+'--hwb-tag-dot:'+(mode==='project'?'none':'inline-block')+';--hwb-owner-dot:'+(mode==='category'?'none':'inline-block')+'}'+
    root+' [data-task-color]{--hwb-task:'+tag+'}'+
    (mode==='category'?'':root+' [data-task-color][data-project-color]{--hwb-task:var(--hwb-project,'+neutral+')}');
}

export class TaskColors {
  private readonly scope:string;
  private readonly sheets=new Set<WeakRef<HTMLStyleElement>>();
  private value?:TaskPalette;
  private loading?:Promise<void>;
  private disposed=false;
  constructor(private storage:StoragePort,pluginName:string,private todos?:()=>Pick<TodoService,'read'|'replaceCategory'>){
    this.scope=pluginIdentity(pluginName).key;
  }
  attach(doc:Document){
    if(this.disposed)return;
    for(const ref of this.sheets){
      const sheet=ref.deref();
      if(!sheet?.isConnected)this.sheets.delete(ref);
      else if(sheet.ownerDocument===doc)return;
    }
    const sheet=doc.createElement('style');
    sheet.dataset.taskColors=this.scope;
    sheet.textContent=rules(this.scope,this.value??readPalette(undefined));
    doc.head.append(sheet);
    this.sheets.add(new WeakRef(sheet));
    void this.read().catch(()=>{}); // Keep smart defaults and retry in the picker.
  }
  private paint(value:TaskPalette){
    if(this.disposed)return;
    this.value=value;
    const css=rules(this.scope,value);
    for(const ref of this.sheets){
      const sheet=ref.deref();
      if(!sheet?.isConnected)this.sheets.delete(ref);
      else if(sheet.textContent!==css)sheet.textContent=css;
    }
  }
  async read():Promise<TaskPalette>{
    if(this.disposed)throw Error('工作台已关闭。');
    if(!this.value){
      this.loading??=readLocal(this.storage,key).then(raw=>this.paint(readPalette(raw))).finally(()=>{this.loading=undefined;});
      await this.loading;
    }
    if(!this.value)throw Error('工作台已关闭。');
    return this.value;
  }
  names(){return this.value?.colors.keys()??[];}
  defaults(){return defaultCategories.filter(name=>!this.value?.hidden?.has(name));}
  get canManage(){return !!this.todos;}
  async usedNames(){
    return this.todos&&!this.disposed?categoryNames((await this.todos().read()).items):[];
  }
  async members(name:string){
    if(!this.todos||this.disposed)throw Error('暂时无法读取任务。');
    const {items}=await this.todos().read();
    const ids=new Set<string>();
    for(const id in items)if(items[id].category===name)ids.add(id);
    return ids;
  }
  async replace(original:TaskPalette,from:string,to:string|undefined,members:ReadonlySet<string>,current:()=>boolean){
    const api=this.todos?.();
    if(!api)throw Error('暂时无法读取任务。');
    let applied=false;
    try{
      const record=await changeLocal(this.storage,key,async raw=>{
        if(!current()||this.disposed)throw Error('标签窗口已关闭。');
        const latest=readPalette(raw);
        if(latest.colors.get(from)!==original.colors.get(from)||latest.hidden?.has(from)!==original.hidden?.has(from)||
           to&&(latest.colors.has(to)||this.defaults().some(n=>n===to)))throw Error('标签已变化或名称重复，请重新核对。');
        const colors=new Map(latest.colors),hidden=new Set(latest.hidden);
        const color=colors.get(from);
        colors.delete(from);
        if(defaultCategories.some(n=>n===from))hidden.add(from);
        if(to){hidden.delete(to);colors.set(to,color??categoryDefault(to));}
        await api.replaceCategory(from,to,members,()=>current()&&!this.disposed);
        applied=true;
        return {schema:1,mode:latest.mode,colors:[...colors],...hidden.size&&{hidden:[...hidden]}};
      });
      this.paint(readPalette(record));
    }catch(err){
      if(applied)throw Error('任务标签已更新，但配色与建议未保存，请重新打开后核对。');
      throw err;
    }
  }
  async save(original:TaskPalette,mode:ColorMode,changes:ReadonlyMap<string,string|undefined>,current:()=>boolean){
    if(!validMode(mode))throw Error('请选择任务配色。');
    const record=await changeLocal(this.storage,key,raw=>{
      if(this.disposed||!current())throw Error('任务配色窗口已关闭。');
      const latest=readPalette(raw);
      const colors=new Map(latest.colors);
      const conflict=()=>{
        this.paint(latest);
        throw Error('配色已在其他窗口更改，请重新打开后选择。');
      };
      if(mode!==original.mode&&latest.mode!==original.mode&&latest.mode!==mode)conflict();
      for(const [name,color] of changes){
        if(!name||categoryName(name)!==name||color!==undefined&&!validColor(color))throw Error('标签颜色无效。');
        if(colors.get(name)!==original.colors.get(name)&&colors.get(name)!==color)conflict();
        if(color===undefined)colors.delete(name);
        else colors.set(name,color.toLowerCase());
      }
      const hidden=new Set(latest.hidden);
      for(const [name,color] of changes)if(color)hidden.delete(name);
      return {schema:1,mode:mode===original.mode?latest.mode:mode,colors:[...colors],...hidden.size&&{hidden:[...hidden]}};
    });
    this.paint(readPalette(record));
  }
  dispose(){
    this.disposed=true;
    for(const ref of this.sheets)ref.deref()?.remove();
    this.sheets.clear();this.value=undefined;
  }
}
