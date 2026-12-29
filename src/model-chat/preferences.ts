import {isValidDocumentRootId} from '../core.ts';
import {changeLocal,readLocal} from '../work/local-journal.ts';
import type {StoragePort} from '../work/store.ts';
import {isModelChatEffort,type ModelChatScope,type ModelChatTarget} from './contracts.ts';

// Only public directory identities are kept here. A saved choice never contains
// an endpoint, token, transcript or a replacement for a chat's pinned target.
export type Preference={kind:'hermes'}|{kind:ModelChatTarget['kind'];identity:string;reasoningEffort?:string};
type Preferences={schema:1;entries:Record<string,Preference>};
const key='chat-preferences-v1';
function slot(scope?:ModelChatScope){
  if(!scope)return 'global';
  if(!isValidDocumentRootId(scope.id))throw Error('请重新打开项目或文档。');
  return (scope.kind==='document'?'doc':'work')+'-'+scope.id;
}
function decode(raw:unknown):Preferences {
  if(raw===undefined||raw==='')return {schema:1,entries:{}};
  const invalid=()=>Error('无法读取对话设置，请重新打开后再试。');
  const data=raw as Preferences;
  if(!data||data.schema!==1||typeof data.entries!=='object'||!data.entries||Array.isArray(data.entries))throw invalid();
  for(const [id,p] of Object.entries(data.entries)){
    if(!/^(global|(work|doc)-\d{14}-[a-z0-9]{7})$/.test(id)||!p||typeof p!=='object')throw invalid();
    if(p.kind==='hermes'){if(Object.keys(p).length!==1)throw invalid();continue;}
    if(!['api','codex','openclaw'].includes(p.kind)||typeof p.identity!=='string'||!/^[a-f0-9]{64}$/.test(p.identity)
      ||Object.keys(p).some(k=>!['kind','identity','reasoningEffort'].includes(k))
      ||p.reasoningEffort!==undefined&&(p.kind==='openclaw'||!isModelChatEffort(p.reasoningEffort)))throw invalid();
  }
  return data;
}
export class ChatPreferences {
  private values?:Preferences;
  private pending?:Promise<void>;
  constructor(private storage:StoragePort){}
  async load(){
    if(this.values)return;
    await (this.pending??=readLocal(this.storage,key).then(raw=>{this.values??=decode(raw);}).finally(()=>{this.pending=undefined;}));
  }
  exact(scope?:ModelChatScope){return this.values?.entries[slot(scope)];}
  resolve(scope?:ModelChatScope){return this.exact(scope)??this.exact();}
  mode(scope?:ModelChatScope){
    const choice=this.resolve(scope);
    return choice&&choice.kind!=='hermes'?'model':'hermes';
  }
  async save(scope:ModelChatScope|undefined,value:Preference|undefined){
    const name=slot(scope);
    this.values=await changeLocal(this.storage,key,raw=>{
      const entries={...decode(raw).entries};
      if(value)entries[name]={...value};else delete entries[name];
      return decode({schema:1,entries});
    });
  }
}
