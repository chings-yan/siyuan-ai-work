import {readGenerationCatalog,record,hash,type WorkMapChoice} from './work-map-types.ts';
import {readReadingDiagnostics,type ReadingDiagnostics} from './generation-diagnostics.ts';

export class ReadingPairingChanged extends Error {
  constructor(){super('原连接已变更，请在「阅读模型」中为当前连接选择模型。');}
}

export type GenerationSourceState =
  | 'ready' | 'unconfigured' | 'unreachable' | 'unauthorized' | 'invalid' | 'empty' | 'unsupported' | 'unknown';

const localEfforts = ['none','minimal','low','medium','high','xhigh','max','ultra'] as const;
export type ReadingEffort = typeof localEfforts[number];
export interface LocalReadingModel {
  route:'auto'|'main'|'pinned';
  model?:string;
  configured?:ReadingEffort|null;
  levels?:ReadingEffort[];
  unsupported?:boolean;
}

// Display metadata is optional. Invalid detail must not take a healthy agent offline.
function readLocalModel(value:unknown):LocalReadingModel|undefined {
  if(!record(value))return;
  const {route,model,configured,levels,unsupported}=value;
  const valid=(level:unknown):level is ReadingEffort=>localEfforts.some(item=>item===level);
  if(route!=='auto'&&route!=='main'&&route!=='pinned')return;
  const result:LocalReadingModel={route};
  if(model!==undefined){
    if(typeof model!=='string'||model.length>160||!/^[a-z0-9][a-z0-9_.+~:-]*(?:\/[a-z0-9][a-z0-9_.+~:-]*)*$/i.test(model))return;
    result.model=model;
  }
  if(configured===null||valid(configured))result.configured=configured;
  if(model&&unsupported===true)result.unsupported=true;
  else if(model&&Array.isArray(levels)&&levels.length>0&&levels.length<=localEfforts.length&&levels.every(valid))result.levels=[...new Set(levels)];
  return result;
}

export interface ReadingModelCatalog {
  agents: WorkMapChoice[];
  localAgentIdentity?:string;
  localModel?:LocalReadingModel;
  reasoning?:{identity:string;modelIdentity:string;effort:string}[];
  sources?: {hermes: GenerationSourceState; api: GenerationSourceState; codex?:GenerationSourceState};
  diagnostics?:ReadingDiagnostics;
}

const states = new Set<GenerationSourceState>(['ready','unconfigured','unreachable','unauthorized','invalid','empty','unsupported','unknown']);

function reportedState(value: unknown, hasChoice: boolean): GenerationSourceState {
  if(!states.has(value as GenerationSourceState))return 'unknown';
  if((value==='ready')!==hasChoice)return 'unknown';
  return value as GenerationSourceState;
}

/** Older paired Bridges only return the agent array. Health of a chat connection never grants a reading capability. */
export function readReadingModelCatalog(data: Record<string,unknown>): ReadingModelCatalog {
  const codex=data.codexVersion===1;
  if(codex&&(!Array.isArray(data.agents)||data.agents.length>512))throw Error('Codex 阅读目录无法核验。');
  const agents=readGenerationCatalog(data.agents);
  if(agents.some(a=>(a.connectionId==='reader-codex')!==codex))throw Error('Codex 阅读目录无法核验。');
  if(codex){
    if(!record(data.sources)||(data.agents as Record<string,unknown>[]).some(row=>Object.hasOwn(row,'reasoning'))||
       (agents.length>0&&data.sources.codex!=='ready'))throw Error('Codex 阅读目录无法核验。');
    return {agents,sources:{hermes:'unknown',api:'unknown',codex:reportedState(data.sources.codex,!!agents.length)}};
  }
  const reasoning=(data.agents as Record<string,unknown>[]).flatMap(row=>{
    if(!Object.hasOwn(row,'reasoning'))return [];
    const r=row.reasoning,base=record(r)&&agents.find(a=>a.identity===r.modelIdentity),choice=agents.find(a=>a.identity===row.identity);
    if(!record(r)||!hash(r.modelIdentity)||!['low','medium','high','xhigh'].includes(String(r.effort))||!base||!choice||
        base.connectionId!==choice.connectionId||base.profile!==choice.profile||base.installId!==choice.installId||base.identity===choice.identity)
      throw Error('阅读模型思考力度目录无法核验');
    return [{identity:choice.identity,modelIdentity:r.modelIdentity,effort:String(r.effort)}];
  });
  if(new Set(reasoning.map(r=>r.modelIdentity+':'+r.effort)).size!==reasoning.length||reasoning.some(r=>reasoning.some(b=>b.identity===r.modelIdentity)))throw Error('阅读模型思考力度目录重复');
  const diagnostics=readReadingDiagnostics(data.diagnostics);
  const result={agents,...(reasoning.length?{reasoning}:{}),...(diagnostics?{diagnostics}:{})};
  if(!Object.hasOwn(data,'sources'))return result;
  const sources=record(data.sources)?data.sources:{};
  const local=agents.find(a=>a.identity===data.localAgentIdentity&&a.connectionId==='reader-hermes'&&
    a.agentId==='hermes-serve-'+a.identity.slice(0,32)&&a.profile==='default'&&a.installId&&sources.hermes==='ready');
  const localModel=local?readLocalModel(data.localModel):undefined;
  return {...result,...(local?{localAgentIdentity:local.identity}:{}),...(localModel?{localModel}:{}),sources:{
    hermes:reportedState(sources.hermes,agents.some(agent=>agent.connectionId!=='reader-model-api')),
    api:reportedState(sources.api,agents.some(agent=>agent.connectionId==='reader-model-api')),
  }};
}

/** Only the paired Bridge can nominate the default local model, with a fresh reading capability. */
export function automaticReadingAgent(catalog:ReadingModelCatalog):WorkMapChoice|null {
  return catalog.localAgentIdentity&&catalog.sources?.hermes==='ready'?
    catalog.agents.find(a=>a.identity===catalog.localAgentIdentity)??null:null;
}
