import {readGenerationCatalog,record,type WorkMapChoice} from './work-map-types.ts';

export type GenerationSourceState =
  | 'ready' | 'unconfigured' | 'unreachable' | 'unauthorized' | 'invalid' | 'empty' | 'unsupported' | 'unknown';

export interface ReadingModelCatalog {
  agents: WorkMapChoice[];
  sources?: {hermes: GenerationSourceState; api: GenerationSourceState};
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
  if(!Object.hasOwn(data,'sources'))return {agents};
  const sources=record(data.sources)?data.sources:{};
  return {agents,sources:{
    hermes:reportedState(sources.hermes,agents.some(agent=>agent.connectionId!=='reader-model-api')),
    api:reportedState(sources.api,agents.some(agent=>agent.connectionId==='reader-model-api')),
  }};
}
