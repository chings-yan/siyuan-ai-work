import type { HermesHistorySnapshotMessage } from '../bridge.ts';
import { isValidDocumentRootId } from '../core.ts';
import { adoptionDigest } from '../work/answer-adoption.ts';
import type { StoragePort } from '../work/store.ts';

export interface ReaderAnswerSource {
  turnId:string; documentId:string; userId:string; userDigest:string; messageId:string; answerDigest:string;
}
interface AnswerIndex {
  version:1; workId:string; chatId:string; sessionId:string; sources:ReaderAnswerSource[];
}
const uuid=(v:unknown):v is string=>typeof v==='string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
const hash=(v:unknown):v is string=>typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
const row=(v:unknown):v is string=>typeof v==='string' && /^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v));
const invalid=()=>Error('阅读回答的来源记录无法核验，请保留原记录。');
const key=(chatId:string)=>'reader-answer-sources-v1-'+chatId;
export function parseReaderAnswerIndex(value:unknown,chatId:string):AnswerIndex {
  if(!value || typeof value!=='object' || Array.isArray(value))throw invalid();
  const v=value as AnswerIndex;
  if(v.version!==1 || v.chatId!==chatId || !uuid(chatId) || typeof v.workId!=='string' || !isValidDocumentRootId(v.workId) ||
    typeof v.sessionId!=='string' || !v.sessionId.trim() || v.sessionId.length>512 || !Array.isArray(v.sources) ||
    Object.keys(v).length!==5)throw invalid();
  const ids=new Set<string>(),turns=new Set<string>();
  for(const s of v.sources){
    if(!s || typeof s!=='object' || Object.keys(s).length!==6 || !uuid(s.turnId) || typeof s.documentId!=='string' ||
      !isValidDocumentRootId(s.documentId) || !row(s.userId) || !row(s.messageId) || s.userId===s.messageId ||
      !hash(s.userDigest) || !hash(s.answerDigest) || ids.has(s.messageId) || ids.has(s.userId) || turns.has(s.turnId))throw invalid();
    ids.add(s.messageId);ids.add(s.userId);turns.add(s.turnId);
  }
  return v;
}

/** Only row identifiers and hashes live locally. Content is read back from the bound Hermes history. */
export class ReaderAnswerSources {
  constructor(private readonly storage:StoragePort) {}
  private async read(workId:string,chatId:string,sessionId:string):Promise<AnswerIndex>{
    const raw=await this.storage.loadData(key(chatId));
    const record=parseReaderAnswerIndex(raw===undefined || raw==='' ? {version:1,workId,chatId,sessionId,sources:[]} : raw,chatId);
    if(record.workId!==workId || record.sessionId!==sessionId)throw invalid();
    return record;
  }
  /** Called while ReaderAiStore holds the Work writer lock, before its pending run is cleared. */
  async record(workId:string,chatId:string,sessionId:string,entry:ReaderAnswerSource){
    const value=await this.read(workId,chatId,sessionId);
    const old=value.sources.find(s=>s.turnId===entry.turnId || s.messageId===entry.messageId);
    if(old){
      if((Object.keys(entry) as (keyof ReaderAnswerSource)[]).some(k=>old[k]!==entry[k]))throw invalid();
      return;
    }
    const updated=parseReaderAnswerIndex({...value,sources:[...value.sources,entry]},chatId);
    await this.storage.saveData(key(chatId),updated);
    const readback=await this.read(workId,chatId,sessionId);
    if(JSON.stringify(updated)!==JSON.stringify(readback))throw invalid();
  }
  async confirmed(workId:string,chatId:string,sessionId:string,rows:HermesHistorySnapshotMessage[]){
    const index=await this.read(workId,chatId,sessionId);
    const byId=new Map(rows.map((r,i)=>[r.id,i]));
    const result:Record<string,string>={};
    const materialUserRows=new Set<string>();
    for(const entry of index.sources){
      const u=byId.get(entry.userId),a=byId.get(entry.messageId);
      if(u===undefined || a===undefined || a<=u || rows[u].role!=='user' || rows[a].role!=='assistant')continue;
      if(rows.slice(u+1,a).some(r=>r.role==='user'))continue;
      if(await adoptionDigest(rows[u].content)===entry.userDigest && await adoptionDigest(rows[a].content)===entry.answerDigest){
        result[entry.messageId]=entry.documentId;
        materialUserRows.add(entry.userId);
      }
    }
    return {answerSources:result,materialUserRows};
  }
}
