import {bridgeSettingsPath} from '../work/destinations.ts';
import {BridgeError,type ReaderDiscoveredModels,type ReaderModelsQuery} from '../bridge.ts';

export const providerModelLimit=32;
type ModelDirectory={discover?(query:ReaderModelsQuery,signal?:AbortSignal):Promise<ReaderDiscoveredModels>};

function readIssue(error:unknown):string {
  if(error instanceof BridgeError){
    switch(error.code){
      case 'reader_api_models_auth':return '服务商未接受本次凭证，请核对密钥和账户权限。';
      case 'reader_api_models_unsupported':return '此服务未提供兼容的模型列表，可手动填写模型标识。';
      case 'reader_api_models_timeout':return '读取模型列表超时，可稍后重试或手动填写模型标识。';
      case 'reader_api_unsupported':return '当前 Bridge 不支持读取模型列表，可手动填写模型标识。';
      case 'reader_api_invalid':case 'reader_api_key_required':return '请核对服务地址、接口协议和密钥后重试。';
      case 'reader_api_network':return '暂时无法连接本机 Bridge，请核对「'+bridgeSettingsPath+'」。';
    }
  }
  return '未能读取模型列表，请核对服务地址和连接，也可手动填写模型标识。';
}

/** The textarea is the draft. Listing models offers choices without replacing it. */
export class ProviderModelPicker {
  private pending?:AbortController;
  private readonly readButton:HTMLButtonElement;
  private readonly section:HTMLFieldSetElement;
  private readonly list:HTMLElement;
  private readonly models:HTMLTextAreaElement;
  private readonly filter:HTMLInputElement;

  constructor(private readonly root:HTMLElement,private readonly port:ModelDirectory|undefined,
    private readonly binding:()=>ReaderModelsQuery,private readonly active:()=>boolean,
    private readonly invalidate:(error:unknown)=>boolean){
    this.readButton=this.field('discover');this.section=this.field('choices');
    this.list=this.field('choice-list');this.models=this.field('models');this.filter=this.field('model-filter');
    this.readButton.onclick=()=>void this.read();
    this.models.oninput=()=>this.sync();
    this.filter.oninput=()=>this.filterModels();
    this.filter.onkeydown=event=>{if(event.key==='Enter')event.preventDefault();};
    this.reset();
  }

  private field<T extends HTMLElement=HTMLElement>(name:string):T {
    return this.root.querySelector<T>('[data-reader-provider-'+name+']')!;
  }
  private status(text:string){this.field('discovery-status').textContent=text;}
  private choices(){return this.list.querySelectorAll<HTMLInputElement>('input');}
  selected(){return this.models.value.split('\n').map(s=>s.trim()).filter(Boolean);}

  reset(){
    this.pending?.abort();this.pending=undefined;
    this.readButton.removeAttribute('aria-busy');this.readButton.removeAttribute('aria-disabled');
    this.readButton.disabled=!this.port?.discover;
    this.status(this.readButton.disabled?'当前连接无法读取模型列表，可手动填写下方的模型标识。':'');
    this.filter.value='';this.field('filter-status').textContent='';
    this.list.replaceChildren();this.section.hidden=true;
  }

  private async read(){
    if(!this.port?.discover||!this.active()||this.pending)return;
    let query:ReaderModelsQuery;
    try{query=this.binding();}
    catch(error){this.reset();this.status((error as Error).message);return;}
    this.reset();
    const request=new AbortController();this.pending=request;
    this.readButton.setAttribute('aria-disabled','true');this.readButton.setAttribute('aria-busy','true');
    this.status('正在从服务商读取模型…');
    try{
      const result=await this.port.discover(query,request.signal);
      if(!this.currentRequest(request,query))return;
      this.show(result);
    }catch(error){
      if(!this.currentRequest(request,query)||this.invalidate(error))return;
      this.status(readIssue(error));
    }finally{
      if(this.pending===request){
        this.pending=undefined;
        this.readButton.removeAttribute('aria-busy');this.readButton.removeAttribute('aria-disabled');
      }
    }
  }

  private currentRequest(request:AbortController,query:ReaderModelsQuery){
    if(this.pending!==request||!this.active())return false;
    try{
      const current=this.binding();
      if(current.expectedRevision===query.expectedRevision&&current.baseUrl===query.baseUrl&&
        current.protocol===query.protocol&&current.id===query.id&&current.apiKey===query.apiKey)return true;
    }catch{/* The replacement binding can still be incomplete. */}
    this.reset();
    return false;
  }

  private show({models,truncated}:ReaderDiscoveredModels){
    const doc=this.root.ownerDocument,fragment=doc.createDocumentFragment();
    for(const model of models){
      const label=doc.createElement('label'),checkbox=doc.createElement('input');
      checkbox.type='checkbox';checkbox.dataset.readerProviderChoice='';checkbox.value=model;
      checkbox.onchange=()=>this.toggle(checkbox);
      label.append(checkbox,doc.createTextNode(model));fragment.append(label);
    }
    this.list.replaceChildren(fragment);this.section.hidden=!models.length;
    this.field('model-filter-label').hidden=models.length<8;
    this.sync();
    this.status(models.length
      ? '已读取 '+models.length+' 个模型。'+(truncated?'仅显示部分结果，可手动填写其他模型。':'')
      : '服务商未列出模型，可手动填写模型标识。');
  }

  private filterModels(){
    const term=this.filter.value.trim().toLowerCase();
    let matches=0;
    for(const checkbox of this.choices()){
      const visible=checkbox.value.toLowerCase().includes(term);
      checkbox.parentElement!.hidden=!visible;
      if(visible)matches++;
    }
    this.field('filter-status').textContent=matches?'':'未找到匹配的模型。';
  }

  private toggle(checkbox:HTMLInputElement){
    if(!this.active()||!this.list.contains(checkbox))return;
    const selected=this.selected(),model=checkbox.value;
    if(checkbox.checked){
      if(!selected.includes(model)&&selected.length<providerModelLimit){
        const draft=this.models.value;
        this.models.value=draft+(draft&&!draft.endsWith('\n')?'\n':'')+model;
      }
    }else{
      this.models.value=this.models.value.split('\n').filter(line=>line.trim()!==model).join('\n');
    }
    this.sync();
  }

  private sync(){
    const selected=this.selected(),chosen=new Set(selected);
    for(const checkbox of this.choices()){
      checkbox.checked=chosen.has(checkbox.value);
      checkbox.disabled=!checkbox.checked&&selected.length>=providerModelLimit;
    }
  }
}
