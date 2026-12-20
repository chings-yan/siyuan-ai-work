import type {StoragePort} from './store.ts';
import {changeLocal,journalId,readLocal} from './local-journal.ts';

export interface RoomMemoryScope {storage:StoragePort; scope:string; book?:string}
type Entry = {turn:string;offset:number;draft:string};
type Journal = {schema:1;id:string;epoch:number;entries:Record<string,Entry>};
const invalid=()=>Error('无法核实群聊草稿，原记录已保留。');
const empty=():Entry=>({turn:'',offset:0,draft:''});
const keyFor=(id:string)=>'hermes-room-resume-v1-'+id;

function parse(raw:unknown,id:string):Journal{
  if(raw===undefined||raw===''||raw===null)return {schema:1,id,epoch:0,entries:{}};
  const journal=raw as Journal;
  if(journal?.schema!==1||journal.id!==id||!Number.isSafeInteger(journal.epoch)||journal.epoch<0||
     !journal.entries||typeof journal.entries!=='object'||Array.isArray(journal.entries))throw invalid();
  for(const [key,r] of Object.entries(journal.entries)){
    if(!/^[a-f0-9]{64}$/.test(key)||!r||typeof r.draft!=='string'||r.draft.length>65536||
       typeof r.turn!=='string'||r.turn.length>512||!Number.isFinite(r.offset)||r.offset<0)throw invalid();
  }
  return journal;
}

// The binding owns all its document and book slots. Bumping the epoch on
// unlink also fences delayed writes from panels still open in other windows.
export function forgetRoom(storage:StoragePort,scope:string,roomKey:string){
  const id=journalId([scope,roomKey]);
  return changeLocal(storage,keyFor(id),raw=>{
    const old=parse(raw,id);
    return {...old,entries:{},epoch:old.epoch+1};
  });
}

export class RoomMemory {
  private readonly id:string;
  private readonly key:string;
  private readonly slot:string;
  private timer?:ReturnType<typeof setTimeout>;
  private patch:Partial<Entry>={};
  private epoch?:number;
  private base='';
  private writing?:Promise<void>;
  constructor(private readonly scope:RoomMemoryScope,roomKey:string,private error:(e:unknown)=>void) {
    this.id=journalId([scope.scope,roomKey]);
    this.key=keyFor(this.id);
    this.slot=journalId([scope.book??'']);
  }
  async read() {
    const journal=parse(await readLocal(this.scope.storage,this.key),this.id);
    this.epoch=journal.epoch;
    const value=journal.entries[this.slot]??empty();
    this.base=value.draft;
    return value;
  }
  edit(patch:Partial<Entry>) {
    Object.assign(this.patch,patch);
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>void this.flush().catch(()=>{}),320);
  }
  flush(submitting=false) {
    clearTimeout(this.timer);
    if(!Object.keys(this.patch).length)return this.writing??Promise.resolve();
    const patch=this.patch;
    this.patch={};
    const saved=changeLocal(this.scope.storage,this.key,raw=>{
      const journal=parse(raw,this.id);
      if(journal.epoch!==this.epoch)throw Error('群聊已重新绑定，请重新打开。');
      const prior=journal.entries[this.slot]??empty();
      if(patch.draft!==undefined&&prior.draft!==this.base&&(submitting||prior.draft!==patch.draft))
        throw Error('另一窗口的草稿有变化，请先复制本页草稿，重新打开群聊。');
      const entry={...prior,...patch};
      if(entry.turn===prior.turn&&entry.offset===prior.offset&&entry.draft===prior.draft)return journal;
      const entries={...journal.entries,[this.slot]:entry};
      if(!entry.draft&&!entry.turn)delete entries[this.slot];
      const next=parse({...journal,entries},this.id);
      if(new TextEncoder().encode(JSON.stringify(next)).length>4*1024*1024)
        throw Error('这间群聊的草稿已满，请先精简其他书中的草稿。');
      return next;
    }).then(()=>{if(patch.draft!==undefined)this.base=patch.draft;},error=>{
      this.error(error);throw error;
    });
    return this.writing=saved;
  }
  // If the submit ends ambiguously the Bridge owns recovery. Never put
  // unconfirmed text back into a fresh composer on the next launch.
  async beforeSend(){
    // A stale composer must not submit a message another window already sent.
    this.edit({draft:''});
    await this.flush(true);
  }
}
