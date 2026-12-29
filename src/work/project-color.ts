import {isValidDocumentRootId} from '../core.ts';
import {pluginIdentity} from '../plugin-identity.ts';
import {changeLocal,readLocal} from './local-journal.ts';
import type {StoragePort} from './store.ts';

// Stable across renames, filters and devices. Spread adjacent document IDs
// around the colour wheel. Only generated numbers can reach the style attribute.
export function automaticColor(id:string){
  let key=0;
  for(let i=0;i<id.length;i++)key=(Math.imul(key,31)+id.charCodeAt(i))|0;
  const hue=((Math.imul(key,0x9e3779b1)>>>0)*360/4294967296).toFixed(3);
  return `oklch(63% .15 ${hue})`;
}
export function projectStyle(id?:string,layout=''):string {
  if(!id)return layout?' style="'+layout+'"':'';
  return ` data-project-color="${isValidDocumentRootId(id)?id:''}" style="--hwb-project:${automaticColor(id)};${layout}"`;
}

const key='project-colors-v1';
type Colors=Record<string,string>;
export const validColor=(value:unknown):value is string=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value);
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function parse(raw:unknown):Colors{
  const colors:Colors={};
  if(raw===undefined||raw==='')return colors;
  if(record(raw)&&raw.schema===1&&record(raw.colors)){
    for(const [id,color] of Object.entries(raw.colors)){
      if(!isValidDocumentRootId(id)||!validColor(color))throw Error('项目颜色记录无效。');
      colors[id]=color.toLowerCase();
    }
    return colors;
  }
  throw Error('无法读取项目颜色。');
}

// One override sheet per plugin document, shared by calendar, projects and
// tasks. No task scans, element references or listeners on individual rows.
export class ProjectColors {
  private readonly sheets=new Set<WeakRef<HTMLStyleElement>>();
  private readonly scope:string;
  private values?:Colors;
  private loading?:Promise<void>;
  private disposed=false;
  constructor(private storage:StoragePort,pluginName:string,doc?:Document){
    this.scope=pluginIdentity(pluginName).key;
    if(doc)this.attach(doc);
  }
  private css(){
    // Override only our own inline automatic colour. Both the ID and colour
    // are validated before reaching these selectors, including disk reads.
    return Object.entries(this.values??{}).map(([id,color])=>
      `[data-hermes-plugin="${this.scope}"] [data-project-color="${id}"]{--hwb-project:${color} !important}`).join('\n');
  }
  attach(doc:Document){
    if(this.disposed)return;
    for(const ref of this.sheets){
      const sheet=ref.deref();
      if(!sheet?.isConnected)this.sheets.delete(ref);
      else if(sheet.ownerDocument===doc)return;
    }
    const sheet=doc.createElement('style');
    sheet.dataset.projectColors=this.scope;
    sheet.textContent=this.css();
    doc.head.append(sheet);
    this.sheets.add(new WeakRef(sheet));
    // A read failure leaves automatic colours intact. Opening the picker retries.
    void this.load().catch(()=>{});
  }
  private paint(values:Colors){
    if(this.disposed)return;
    this.values=values;
    const css=this.css();
    for(const ref of this.sheets){
      const sheet=ref.deref();
      if(sheet?.isConnected)sheet.textContent=css;
      else this.sheets.delete(ref);
    }
  }
  private async load(){
    if(this.disposed)throw Error('请重新打开项目。');
    if(this.values)return;
    this.loading??=readLocal(this.storage,key).then(raw=>this.paint(parse(raw))).finally(()=>{this.loading=undefined;});
    await this.loading;
  }
  async get(id:string){
    if(!isValidDocumentRootId(id))throw Error('项目不可用。');
    await this.load();
    return this.values?.[id];
  }
  async set(id:string,value:string|undefined,expected:string|undefined,current:()=>boolean){
    if(!isValidDocumentRootId(id)||value!==undefined&&!validColor(value))throw Error('请选择有效的项目颜色。');
    await this.load();
    const next=await changeLocal(this.storage,key,raw=>{
      if(this.disposed||!current())throw Error('项目已切换，请重新选择。');
      const colors=parse(raw);
      if(colors[id]!==expected){
        this.paint(colors);
        throw Error('项目颜色已更新，请重新打开后选择。');
      }
      if(value===undefined)delete colors[id];
      else colors[id]=value.toLowerCase();
      return {schema:1,colors};
    });
    this.paint(next.colors);
  }
  dispose(){
    this.disposed=true;
    for(const ref of this.sheets)ref.deref()?.remove();
    this.sheets.clear();this.values=undefined;
  }
}
