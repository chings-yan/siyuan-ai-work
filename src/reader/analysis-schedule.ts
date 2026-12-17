import {mergeWidth,type AnalysisPlan,type AnalysisResult} from '../../scripts/reader-document-analysis.mjs';
import type {WorkMapChoice} from './work-map-types.ts';
import type {ReadingModelCatalog} from './generation-catalog.ts';

/** The shared Hermes gateway runs at most four llm.oneshot requests per
 * owner (gateway/session_llm_oneshot.py). Avoid queueing paid work there. Unsupported remote Serve and A2A agents stay serial. */
export function analysisWorkers(agent:WorkMapChoice,catalog:ReadingModelCatalog,plans:readonly unknown[]){
  const parallel=plans.includes('outline-v5');
  if(parallel&&agent.connectionId==='reader-hermes'&&agent.identity===catalog.localAgentIdentity)return 4;
  if(agent.connectionId==='reader-model-api'||agent.connectionId==='reader-hermes'&&agent.agentId.startsWith('hermes-studio-')){
    if(parallel)return 4;
    if(plans.some(plan=>plan==='balanced-v2'||plan==='guided-v3'||plan==='learning-v4'))return 2;
  }
  return 1;
}

export function planSize(sections:number,plan?:AnalysisPlan){
  const width=mergeWidth(plan);
  let total=sections;
  for(let n=sections;n>1;n=Math.ceil(n/width))total+=Math.ceil(n/width)-(plan&&n%width===1?1:0);
  return {sections,total};
}

/** Keep original order, claim text and quotes intact. Small results often fit
 * in one synthesis. Long answers get additional levels rather than truncation.
 * Two validated children always fit within the existing transport budget. */
export function mergeGroups(results:AnalysisResult[],plan?:AnalysisPlan){
  const width=mergeWidth(plan),groups:AnalysisResult[][]=[];
  let current:AnalysisResult[]=[],size=0;
  for(const result of results){
    const {guides,...evidence}=result;
    const length=plan==='outline-v5'?JSON.stringify(evidence).length+1:0;
    if(current.length===width||current.length>=2&&size+length>32000){
      groups.push(current);current=[];size=0;
    }
    current.push(result);size+=length;
  }
  if(current.length)groups.push(current);
  return groups;
}

/** One job only. Give parallel workers one short window to request a check.
 * Seal the group BEFORE reading SiYuan. A later request must observe a fresh
 * snapshot, even if the previous read is still pending. No permission cache. */
export function batchSourceChecks(read:()=>Promise<void>){
  let waiting:Promise<void>|undefined;
  return ()=>waiting??=new Promise<void>(resolve=>setTimeout(resolve,8)).then(()=>{
    waiting=undefined;
    return read();
  });
}
