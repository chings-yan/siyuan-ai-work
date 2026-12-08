import {readGenerationCatalog,record,hash,type WorkMapChoice} from './work-map-types.ts';
import {readReadingDiagnostics,type ReadingDiagnostics} from './generation-diagnostics.ts';

export type GenerationSourceState =
  | 'ready' | 'unconfigured' | 'unreachable' | 'unauthorized' | 'invalid' | 'empty' | 'unsupported' | 'unknown';

export interface ReadingModelCatalog {
  agents: WorkMapChoice[];
  reasoning?:{identity:string;modelIdentity:string;effort:string}[];
  sources?: {hermes: GenerationSourceState; api: GenerationSourceState};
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
  const agents=readGenerationCatalog(data.agents);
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
  return {...result,sources:{
    hermes:reportedState(sources.hermes,agents.some(agent=>agent.connectionId!=='reader-model-api')),
    api:reportedState(sources.api,agents.some(agent=>agent.connectionId==='reader-model-api')),
  }};
}
