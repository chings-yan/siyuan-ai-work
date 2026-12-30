import {pluginIdentity} from '../plugin-identity.ts';
import {categoryName} from '../category.ts';
import {categoryKey} from './task-tint.ts';
import {validColor} from './project-color.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import type {StoragePort} from './store.ts';

const key='task-colors-v1';
export const colorModes={smart:'智能配色',project:'按项目',category:'按分类'} as const;
export type ColorMode=keyof typeof colorModes;
export interface TaskPalette {mode:ColorMode;colors:ReadonlyMap<string,string>}
const validMode=(m:unknown):m is ColorMode=>typeof m==='string'&&Object.hasOwn(colorModes,m);
function readPalette(raw:unknown):TaskPalette{
  const colors=new Map<string,string>();
  if(raw===undefined||raw==='')return {mode:'smart',colors};
  if(raw&&typeof raw==='object'&&'schema' in raw&&raw.schema===1&&'mode' in raw&&validMode(raw.mode)&&
      'colors' in raw&&Array.isArray(raw.colors)){
    for(const entry of raw.colors){
      if(!Array.isArray(entry)||entry.length!==2||!entry[0]||categoryName(entry[0])!==entry[0]||
          !validColor(entry[1])||colors.has(entry[0]))throw Error('分类颜色记录无效。');
      colors.set(entry[0],entry[1].toLowerCase());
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
  constructor(private storage:StoragePort,pluginName:string){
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
        if(!name||categoryName(name)!==name||color!==undefined&&!validColor(color))throw Error('分类颜色无效。');
        if(colors.get(name)!==original.colors.get(name)&&colors.get(name)!==color)conflict();
        if(color===undefined)colors.delete(name);
        else colors.set(name,color.toLowerCase());
      }
      return {schema:1,mode:mode===original.mode?latest.mode:mode,colors:[...colors]};
    });
    this.paint(readPalette(record));
  }
  dispose(){
    this.disposed=true;
    for(const ref of this.sheets)ref.deref()?.remove();
    this.sheets.clear();this.value=undefined;
  }
}
