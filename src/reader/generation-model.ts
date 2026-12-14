import {generationSource,generationTarget} from './generation-settings.ts';
import {generationReadIssue,sourceIssueMessage} from './generation-catalog-status.ts';
import {readingConnectionIssue} from './generation-diagnostics.ts';
import {automaticReadingAgent,type ReadingModelCatalog} from './generation-catalog.ts';
import {sameReviewChoice, type ReviewAgentPreference, type ReviewPort} from './review-types.ts';
import type {WorkMapChoice} from './work-map-types.ts';

type ModelPort = Pick<ReviewPort,'agents'|'modelCatalog'|'agentPreference'|'preferredAgent'>;
export interface ReadingModelResolution {
  agents: WorkMapChoice[];
  agent: WorkMapChoice | null;
  inherited: boolean;
  issue: string;
  unconfigured: boolean;
  retryable?: boolean;
}

async function preference(service: ModelPort, workId: string): Promise<ReviewAgentPreference> {
  if (service.agentPreference) return service.agentPreference(workId);
  const agent = await service.preferredAgent?.(workId) ?? null;
  return {agent, inherited: !!agent};
}

/** New generation requires the Work choice to exist in this particular operation's catalog. */
export async function resolveReadingModel(service: ModelPort, workId: string, use: '导图'|'题卡'): Promise<ReadingModelResolution> {
  const [catalog, selection] = await Promise.allSettled([
    Promise.resolve().then(async():Promise<ReadingModelCatalog>=>service.modelCatalog?
      service.modelCatalog(workId):{agents:await service.agents(workId)}),
    preference(service,workId),
  ]);
  if(catalog.status==='rejected')throw Error(generationReadIssue(catalog.reason,'未能读取可用阅读模型。请在阅读模型设置中刷新。').message,{cause:catalog.reason});
  if(selection.status==='rejected')throw selection.reason;
  const {agents,sources}=catalog.value,saved=selection.value;
  const result: ReadingModelResolution = {agents, agent:null, inherited:saved.inherited, issue:'', unconfigured:false};
  if (saved.conflict) {
    result.issue = '原有导图和题卡选择不同，请选择此工作区的阅读模型。';
  } else if (saved.unavailable || saved.agent) {
    const previous = saved.unavailable ?? saved.agent!;
    result.agent = !saved.unavailable && agents.find(choice => sameReviewChoice(choice,previous)) || null;
    if (!result.agent) {
      const source=generationSource(previous),state=sources?.[source];
      const connectionIssue=source==='hermes'?readingConnectionIssue(catalog.value,previous):undefined;
      const reason=connectionIssue?.message??(state?sourceIssueMessage(source,state,true):'');
      const ready=previous.connectionId==='reader-hermes'&&previous.agentId.startsWith('hermes-studio-')&&automaticReadingAgent(catalog.value);
      result.issue=ready?'本机 Hermes 已连接。原 Studio 模型暂不可用，请在「阅读模型」中点「使用此模型」确认切换。':
        generationTarget(previous)+' 当前无法生成'+use+'。'+reason+(connectionIssue?'':'请打开「阅读模型」核对。');
      result.retryable=connectionIssue?.retryable??state==='unreachable';
    }
  } else {
    result.agent=automaticReadingAgent(catalog.value);
    if(result.agent)return result;
    result.unconfigured = true;
    const empty=sources?(readingConnectionIssue(catalog.value)?.message??sourceIssueMessage('hermes',sources.hermes,true))+sourceIssueMessage('api',sources.api,true):'尚无可用的阅读模型。';
    result.issue=agents.length?'请选择此工作区的阅读模型。':empty+'请打开「阅读模型」检查接入方式。';
  }
  return result;
}
