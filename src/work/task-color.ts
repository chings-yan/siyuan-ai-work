import {TagImpact,previewProjects,tagCommit,type TagProjects} from './tag-directory.ts';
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
    const hidden=new Set<string>();
    if('hidden' in raw){
      if(!Array.isArray(raw.hidden)||raw.hidden.some(n=>!defaultCategories.includes(n)))throw Error('标签建议记录无效。');
      for(const n of raw.hidden)hidden.add(n);
    }
    if('retired' in raw){
      if(!Array.isArray(raw.retired)||raw.retired.some(n=>!n||categoryName(n)!==n))throw Error('已删除标签记录无效。');
      for(const n of raw.retired)hidden.add(n);
    }
    return {mode:raw.mode,colors,...hidden.size&&{hidden}};
  }
  throw Error('无法读取任务配色。');
}

// Keep v1 defaults readable by 0.4.93. Retired custom names are separate
// so that an older reader can still decode the original palette on rollback.
function serialize(mode:ColorMode,colors:Map<string,string>,disabled:Set<string>){
  const hidden:string[]=[],retired:string[]=[];
  for(const name of disabled)(defaultCategories.some(n=>n===name)?hidden:retired).push(name);
  return {schema:1,mode,colors:[...colors],...hidden.length&&{hidden},...retired.length&&{retired}};
}
const isHidden=(prefs:TaskPalette,name:string)=>prefs.hidden?.has(name)??false;
const enabledDefault=(prefs:TaskPalette,name:string)=>defaultCategories.some(n=>n===name)&&!isHidden(prefs,name);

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
  private references?:Set<string>;
  private scanning?:Promise<string[]>;
  private revision=0;
  private validUntil=0;
  private channel?:BroadcastChannel;
  private listeners=new Set<(from?:string,to?:string)=>void>();
  constructor(private storage:StoragePort,pluginName:string,private todos?:()=>Pick<TodoService,'read'|'replaceCategory'>,private projects?:TagProjects){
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
  // Broadcast an invalidation only. Never trust another window's data.
  connect(win:Window & typeof globalThis,id:string){
    if(this.disposed||this.channel||!id||!win.BroadcastChannel)return;
    this.channel=new win.BroadcastChannel('hwb-tags-'+id);
    this.channel.onmessage=()=>{
      const previous=this.value;
      this.invalidate();this.value=undefined;
      void this.read().then(async latest=>{
        // The invalidation contains no label names. Verify any rename using
        // this workspace's own durable change record before updating a view.
        const record=await this.storage.loadData('tag-change-backup-v1');
        if(this.disposed||this.value!==latest)return;
        if(record&&typeof record==='object'&&'from' in record&&typeof record.from==='string'&&
            'to' in record&&(record.to===null||typeof record.to==='string'&&latest.colors.has(record.to))&&
            previous&&!isHidden(previous,record.from)&&isHidden(latest,record.from))
          this.notify(record.from,record.to??undefined);
        else this.notify();
      }).catch(()=>{});
    };
  }
  observe(fn:(from?:string,to?:string)=>void){
    this.listeners.add(fn);
    return ()=>{this.listeners.delete(fn);};
  }
  private notify(from?:string,to?:string){
    for(const listener of this.listeners)try{listener(from,to);}catch{/* A closing view cannot undo a verified write. */}
  }
  private invalidate(){
    this.revision++;this.references=undefined;this.scanning=undefined;
  }
  private changed(from?:string,to?:string){
    this.invalidate();
    if(this.disposed)return;
    this.channel?.postMessage(null);
    this.notify(from,to);
  }
  tint(name:string){return this.value?.colors.get(name)??categoryDefault(name);}
  available(name:string){return !this.value?.hidden?.has(name);}
  *names(){
    for(const name of this.value?.colors.keys()??[])if(this.available(name))yield name;
    for(const name of this.references??[])if(this.available(name))yield name;
  }
  defaults(){return defaultCategories.filter(name=>this.available(name));}
  *suggestions(){yield* this.defaults();yield* this.names();}
  get canManage(){return !!this.todos;}
  async usedNames(){
    if(!this.todos||this.disposed)return [];
    const [state,rows]=await Promise.all([this.todos().read(),this.projects?.read()]);
    const result=new Set(categoryNames(state.items));
    for(const tags of rows?.values()??[])for(const tag of tags)result.add(tag);
    return [...result];
  }
  // Resolve actual references lazily when a picker opens. Never retain
  // project attributes or task objects. No host calls on individual keys.
  async directory(fresh=false):Promise<string[]>{
    if(this.scanning)return this.scanning;
    if(!fresh&&this.references&&Date.now()<this.validUntil)return [...new Set(this.suggestions())];
    const reload=fresh||!!this.references;
    const revision=this.revision;
    this.scanning=Promise.all([reload?readLocal(this.storage,key).then(readPalette):this.read(),this.usedNames()]).then(([prefs,used])=>{
      if(this.disposed)throw Error('工作台已关闭。');
      if(revision!==this.revision)return this.directory();
      this.paint(prefs);
      this.references=new Set(used);this.validUntil=Date.now()+15000;
      return [...new Set(this.suggestions())];
    }).finally(()=>{if(revision===this.revision)this.scanning=undefined;});
    return this.scanning;
  }
  async checkTag(name:string){
    // This may run while the todo lock is held. Never wait on the palette
    // queue here; global changes acquire those locks in the other order.
    const prefs=readPalette(await this.storage.loadData(key));
    this.paint(prefs);
    this.assertAllowed(name,prefs);
  }
  private assertAllowed(name:string,prefs:TaskPalette){
    if(this.disposed||!name||categoryName(name)!==name||isHidden(prefs,name))
      throw Error('此标签已删除或隐藏，请重新选择，或在「管理标签」中恢复。');
  }
  // Only explicit, committed assignments may create a durable entry. Opening
  // an old document never imports or recolours its historical tags.
  async remember(names:Iterable<string>){
    if(this.disposed)return;
    const additions=new Set([...names].filter(n=>!this.value?.colors.has(n)&&!defaultCategories.some(d=>d===n)));
    if(additions.size)try{
      const saved=await changeLocal(this.storage,key,raw=>{
        const prefs=readPalette(raw),colors=new Map(prefs.colors);
        for(const name of additions)if(!colors.has(name)&&!isHidden(prefs,name))colors.set(name,categoryDefault(name));
        return colors.size===prefs.colors.size?raw:serialize(prefs.mode,colors,new Set(prefs.hidden));
      });
      this.paint(readPalette(saved));
    }catch{/* Never suggest re-creating a successfully written task or project. */}
    this.changed();
  }
  async assign(id:string,next:readonly string[],before:readonly string[]|undefined,current:()=>boolean){
    const adapter=this.projects;
    if(!adapter)throw Error('暂时无法读取项目。');
    await changeLocal(this.storage,key,async raw=>{
      const prefs=readPalette(raw);
      for(const tag of next)if(!before?.includes(tag))this.assertAllowed(tag,prefs);
      await adapter.write(id,next,before,current);
      this.paint(prefs);
      return raw;
    });
    await this.remember(next.filter(n=>!before?.includes(n)));
  }
  async members(name:string){
    if(!this.todos||this.disposed)throw Error('暂时无法读取任务。');
    const [state,rows]=await Promise.all([this.todos().read(),this.projects?.read()]);
    return new TagImpact(name,state.items,rows);
  }
  async replace(original:TaskPalette,from:string,to:string|undefined,members:ReadonlySet<string>,current:()=>boolean){
    const api=this.todos?.();
    if(!api)throw Error('暂时无法读取任务。');
    const active=()=>current()&&!this.disposed;
    let result:TaskPalette|undefined;
    await changeLocal(this.storage,key,async raw=>{
      if(!active())throw Error('标签窗口已关闭。');
      const latest=readPalette(raw);
      if(latest.colors.get(from)!==original.colors.get(from)||isHidden(latest,from)!==isHidden(original,from)||
         to&&(latest.colors.has(to)||enabledDefault(latest,to)||isHidden(latest,to))){
        this.paint(latest);
        throw Error('标签已变化或名称重复，请重新打开后核对。');
      }
      const colors=new Map(latest.colors),hidden=new Set(latest.hidden);
      const color=colors.get(from);
      colors.delete(from);hidden.add(from);
      if(to)colors.set(to,color??categoryDefault(from));
      const next=serialize(latest.mode,colors,hidden);
      result=readPalette(next);
      if(!this.projects){
        await api.replaceCategory(from,to,members,active);
        return next;
      }
      const rows=await this.projects.read(),updates=previewProjects(rows,members,from,to);
      await tagCommit(this.storage,key,this.projects,rows,updates,from,to,active,raw,next,()=>api.read(),
        stage=>api.replaceCategory(from,to,members,active,stage));
      return raw; // tagCommit wrote the palette while both locks were held.
    });
    this.paint(result!);
    this.changed(from,to);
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
        if(isHidden(latest,name)!==isHidden(original,name)||
           colors.get(name)!==original.colors.get(name)&&colors.get(name)!==color)conflict();
        if(color===undefined)colors.delete(name);
        else colors.set(name,color.toLowerCase());
      }
      const hidden=new Set(latest.hidden);
      for(const [name,color] of changes)if(color)hidden.delete(name);
      return serialize(mode===original.mode?latest.mode:mode,colors,hidden);
    });
    this.paint(readPalette(record));this.changed();
  }
  dispose(){
    this.disposed=true;this.channel?.close();this.listeners.clear();this.references=undefined;
    for(const ref of this.sheets)ref.deref()?.remove();
    this.sheets.clear();this.value=undefined;
  }
}
