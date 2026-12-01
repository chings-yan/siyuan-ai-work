import {isValidDocumentRootId} from '../core.ts';
import type {ReaderAiMap,ReaderWorkspace} from './contracts.ts';
import {isReviewDeck,type ReviewCard} from './review-cards.ts';
import {generationAgentMatches,generationReceiptId,hash,label,operation,record,validateChoice,type GenerationReceipt,type WorkMapChoice} from './work-map-types.ts';

export type ReviewRating='known'|'again';
export type ReviewVersion=1|2|3;
export interface ReviewRun {
  state:'pending'|'ready'|'rejected';
  reviewVersion?:ReviewVersion;
  workId:string;
  sourceId:string;
  workspaceId:string;
  sourceTitle:string;
  sourceDigest:string;
  notesDocumentId?:string;
  notesDigest?:string;
  operationId:string;
  agent:WorkMapChoice;
  cards:ReviewCard[];
  ratings:(ReviewRating|null)[];
  generatedBy?:ReaderAiMap['generatedBy'];
  issue?:string;
  canRestore?:true;
}
export interface ReviewCaptureOptions {
  beforeCapture?:()=>Promise<void>;
  isCurrent?:()=>boolean;
  replaceOperationId?:string;
}
export interface ReviewSelection {service:ReviewPort;includesNotes:boolean;saved?:ReviewRun|null}
export interface ReviewAgentPreference {agent:WorkMapChoice|null;inherited:boolean}
export interface ReviewPort {
  forReading?(workId:string,workspace:ReaderWorkspace,isCurrent?:()=>boolean):Promise<ReviewSelection>;
  read(workId:string,sourceId:string):Promise<ReviewRun|null>;
  agents(workId:string):Promise<WorkMapChoice[]>;
  preferredAgent?(workId:string):Promise<WorkMapChoice|null>;
  agentPreference?(workId:string):Promise<ReviewAgentPreference>;
  setPreferredAgent?(workId:string,agent:WorkMapChoice,isCurrent?:()=>boolean):Promise<void>;
  generate(workId:string,workspace:ReaderWorkspace,agent:WorkMapChoice,options?:ReviewCaptureOptions):Promise<ReviewRun>;
  inspect(workId:string,sourceId:string,operationId:string,isCurrent?:()=>boolean):Promise<ReviewRun>;
  rate(workId:string,sourceId:string,operationId:string,index:number,rating:ReviewRating,isCurrent?:()=>boolean,expectedRating?:ReviewRating|null):Promise<ReviewRun>;
  restore?(workId:string,sourceId:string,operationId:string,isCurrent?:()=>boolean):Promise<ReviewRun>;
}
export type ReviewAgentSettingsPort=Required<Pick<ReviewPort,'agents'|'agentPreference'|'preferredAgent'|'setPreferredAgent'>>;

export type ReviewReceipt=GenerationReceipt;
export interface ReviewNotesBinding {workId:string;sourceId:string;workspaceId:string;notesDocumentId:string}
interface StoredReady extends Omit<ReviewRun,'state'|'canRestore'|'issue'|'generatedBy'> {
  state:'ready';
  pairing:string;
  generatedBy:ReaderAiMap['generatedBy'];
}
export interface StoredReview extends Omit<ReviewRun,'canRestore'> {
  pairing:string;
  receipt?:ReviewReceipt;
  previousReady?:StoredReady;
}
export const isStoredReady=(v:StoredReview):v is StoredReady=>v.state==='ready'&&v.generatedBy!==undefined;
export const reviewPairing=(v:unknown):v is string=>typeof v==='string'&&/^bridge:[a-f0-9]{64}$/.test(v);
export const hermesTaskId=generationReceiptId;
export const isRating=(v:unknown):v is ReviewRating=>v==='known'||v==='again';
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const invalid=()=>Error('本篇复习记录损坏或版本不受支持，原记录已保留');

/** The review default belongs to the Work. It stores no article data or Bridge credentials. */
export function parseReviewAgentPreference(value:unknown,workId:string){
  if(!isValidDocumentRootId(workId)||!record(value)||!exact(value,['schemaVersion','workId','pairing','agent'])||
     value.schemaVersion!==1||value.workId!==workId||!reviewPairing(value.pairing)||!record(value.agent)||
     !exact(value.agent,['agentId','profile','connectionId','installId','name','identity']))
    throw Error('此工作区的题卡默认 Agent 记录损坏或版本不兼容，原记录已保留');
  return {schemaVersion:1 as const,workId,pairing:value.pairing,agent:validateChoice(value.agent)};
}

export {generationAgentMatches as reviewAgentMatches};
export function sameReviewChoice(a:WorkMapChoice,b:WorkMapChoice):boolean {
  return generationAgentMatches(a,b)&&a.identity===b.identity&&a.name===b.name;
}

function readProof(v:unknown,choice:WorkMapChoice):ReaderAiMap['generatedBy'] {
  if(!record(v)||!exact(v,['agent','originChatId','runId','generatedAt'])||!record(v.agent)||
    !exact(v.agent,['agentId','profile','connectionId','installId'])||!generationAgentMatches(v.agent,choice)||
    !hermesTaskId(v.originChatId)||!hermesTaskId(v.runId)||!label(v.generatedAt,64)||!Number.isFinite(Date.parse(v.generatedAt)))throw invalid();
  const {agentId,profile,connectionId,installId}=choice;
  return {agent:{agentId,profile,connectionId,installId},originChatId:v.originChatId,runId:v.runId,generatedAt:v.generatedAt};
}

/** Local schema v1 contains selected card evidence and progress. Source bodies and credentials never enter the envelope. */
export function decodeReview(value:unknown,workId:string,sourceId:string,notes?:ReviewNotesBinding):StoredReview|null {
  if(value===undefined||value==='')return null;
  if(!record(value)||!exact(value,['schemaVersion','workId','sourceId','run'])||value.schemaVersion!==1||value.workId!==workId||value.sourceId!==sourceId)throw invalid();
  return value.run===null?null:decodeRun(value.run,workId,sourceId,notes);
}

function decodeRun(d:unknown,workId:string,sourceId:string,notes?:ReviewNotesBinding):StoredReview {
  if(!record(d)||d.workId!==workId||d.sourceId!==sourceId||!isValidDocumentRootId(d.workspaceId)||!operation(d.operationId)||
    !hash(d.sourceDigest)||!label(d.sourceTitle)||!reviewPairing(d.pairing)||!record(d.agent)||
    !exact(d.agent,['agentId','profile','connectionId','installId','name','identity'])||!Array.isArray(d.cards)||!Array.isArray(d.ratings))throw invalid();
  const agent=validateChoice(d.agent);
  const base=['workId','sourceId','workspaceId','sourceTitle','sourceDigest','operationId','pairing','agent','state','cards','ratings'];
  // The original writer had no version field. Keep that shape when continuing or restoring an old deck.
  const explicit=Object.hasOwn(d,'reviewVersion'),version=explicit?d.reviewVersion:1;
  if(version!==1&&version!==2&&version!==3||(version===3)!==Boolean(notes))throw invalid();
  if(explicit)base.push('reviewVersion');
  const versionField:Pick<StoredReview,'reviewVersion'|'notesDocumentId'|'notesDigest'>={};
  if(explicit)versionField.reviewVersion=version;
  if(notes){
    if(notes.workId!==workId||notes.sourceId!==sourceId||notes.workspaceId!==d.workspaceId||notes.notesDocumentId!==d.notesDocumentId||
      !isValidDocumentRootId(d.notesDocumentId)||d.notesDocumentId===sourceId||!hash(d.notesDigest))throw invalid();
    versionField.notesDocumentId=d.notesDocumentId;versionField.notesDigest=d.notesDigest;
    base.push('notesDocumentId','notesDigest');
  }
  const scope={workId,sourceId,workspaceId:d.workspaceId,operationId:d.operationId,sourceDigest:d.sourceDigest,sourceTitle:d.sourceTitle,pairing:d.pairing,agent,...versionField};
  if(d.state==='ready'){
    if(!exact(d,[...base,'generatedBy'])||!isReviewDeck(d.cards,version)||d.ratings.length!==d.cards.length||
        !Array.from(d.ratings).every(r=>r===null||isRating(r)))throw invalid();
    return {...scope,state:'ready',cards:structuredClone(d.cards),ratings:[...d.ratings],generatedBy:readProof(d.generatedBy,agent)};
  }
  if(d.cards.length||d.ratings.length)throw invalid();
  // A replacement keeps exactly one prior ready deck. The ready schema above cannot contain another backup.
  let previousReady:StoredReady|undefined;
  if(Object.hasOwn(d,'previousReady')){
    const saved=d.previousReady;
    if(!record(saved)||saved.state!=='ready'||saved.operationId===d.operationId||saved.workspaceId!==d.workspaceId)throw invalid();
    const backup=decodeRun(saved,workId,sourceId,notes);
    if(!isStoredReady(backup))throw invalid();
    previousReady=backup;base.push('previousReady');
  }
  const unfinished={...scope,cards:[],ratings:[],...(previousReady?{previousReady}:{})};
  if(d.state==='rejected'&&exact(d,[...base,'issue'])&&label(d.issue,512))return {...unfinished,state:'rejected',issue:d.issue};
  if(d.state!=='pending')throw invalid();
  if(exact(d,base))return {...unfinished,state:'pending'};
  const r=d.receipt;
  if(!exact(d,[...base,'receipt'])||!record(r)||!exact(r,['contextId','taskId'])||!hermesTaskId(r.contextId)||r.taskId!==null&&!hermesTaskId(r.taskId))throw invalid();
  return {...unfinished,state:'pending',receipt:{contextId:r.contextId,taskId:r.taskId}};
}
