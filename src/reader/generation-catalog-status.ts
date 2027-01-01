import {bridgeSettingsPath} from '../work/destinations.ts';
import {BridgeError} from '../bridge.ts';
import {ReadingPairingChanged,type GenerationSourceState,type ReadingModelCatalog} from './generation-catalog.ts';

export type GenerationSource=keyof NonNullable<ReadingModelCatalog['sources']>;
type IssueState=Exclude<GenerationSourceState,'ready'>;

const messages:Record<GenerationSource,Record<IssueState,readonly [string,string]>>={
  hermes:{
    unconfigured:['尚未接入 Hermes 阅读模型。','请在「'+bridgeSettingsPath+'」核对服务后刷新，或选择直接 API。'],
    unreachable:['Bridge 无法连接 Hermes 阅读服务。','请确认服务已启动，核对地址后刷新。'],
    unauthorized:['Hermes 阅读服务拒绝了授权。','请核对该服务的凭证和模型访问权限，然后刷新。'],
    invalid:['Bridge 无法核验 Hermes 阅读服务的配置或目录。','请核对服务地址、版本和已启用的模型或 Agent。'],
    empty:['Hermes 阅读目录为空。','请核对服务已启用的模型或阅读 Agent 名单，然后刷新。'],
    unsupported:['当前 Hermes 服务未提供可核验的单次生成接口。','请核对 Studio 或 Serve 版本和已启用的模型，或选择直接 API。'],
    unknown:['Bridge 未报告 Hermes 阅读模型的状态。','请查看接入说明，或更新配套 Bridge 后刷新。'],
  },
  codex:{
    unconfigured:['还没连接 Codex。','请在「阅读模型 → Codex」中用 ChatGPT 登录。'],
    unreachable:['读取 Codex 模型超时。','请检查网络和登录状态后刷新。'],
    unauthorized:['尚未登录 Codex。','请在「阅读模型 → Codex」中用 ChatGPT 登录。'],
    invalid:['暂时无法读取模型。','请检查 ChatGPT 登录后刷新。'],
    empty:['当前订阅未列出文本模型。','请核对 ChatGPT 账号后刷新。'],
    unsupported:['当前 Codex 版本不兼容。','请在「阅读模型 → Codex」中用 ChatGPT 登录。'],
    unknown:['未能读取 Codex 模型。','请检查登录状态后刷新。'],
  },
  api:{
    unconfigured:['尚未添加 API 服务商。','请打开「管理服务商」，填写 API 地址和模型标识。'],
    unreachable:['Bridge 无法读取 API 服务商目录。','请核对本机 Bridge 后刷新。'],
    unauthorized:['读取 API 服务商目录的授权被拒绝。','请核对 Bridge 连接凭证后刷新。'],
    invalid:['Bridge 无法核验 API 服务商配置。','请打开「管理服务商」核对地址和模型标识。'],
    empty:['直接 API 目录为空。','请打开「管理服务商」添加服务商和模型。'],
    unsupported:['当前 Bridge 未提供 API 服务商目录。','请更新配套 Bridge 后重新读取 API 服务商。'],
    unknown:['Bridge 未报告直接 API 的目录状态。','请更新配套 Bridge 后刷新。'],
  },
};
export function sourceIssueMessage(source:GenerationSource,state:GenerationSourceState,brief=false){
  if(state==='ready')return '';
  const [reason,action]=messages[source][state];
  return brief?reason:reason+action;
}

export interface GenerationReadIssue {source?:GenerationSource;message:string}

/** Only retry read failures that can recover without changing saved credentials or model identity. */
export function temporaryModelReadFailure(error:unknown,depth=0):boolean {
  if(depth>3)return false;
  if(error instanceof BridgeError)return ['reader_map_unavailable','reader_hermes_unavailable','reader_api_network'].includes(error.code??'')||
    [408,429,502,503,504].includes(error.status);
  if(error instanceof Error)return error instanceof TypeError||['TimeoutError','AbortError','NetworkError'].includes(error.name)||
    temporaryModelReadFailure(error.cause,depth+1);
  return false;
}

/** Translate only local codes and HTTP status. Upstream messages can contain credentials. */
export function generationReadIssue(error:unknown,fallback:string):GenerationReadIssue {
  if(error instanceof ReadingPairingChanged)return {message:error.message};
  const offline='无法连接本机 Bridge。请确认 Bridge 已启动，核对连接地址后刷新。';
  const older='当前配套未提供此阅读目录。请更新配套 Bridge，重启后刷新。';
  if(error instanceof BridgeError){
    const code=error.code;
    switch(code){
      case 'reader_bridge_unpaired': return {message:'请先在「'+bridgeSettingsPath+'」中配对本机 Bridge，再刷新阅读模型。'};
      case 'invalid_bridge_url': return {message:'本机 Bridge 地址无效。请在「'+bridgeSettingsPath+'」中核对地址后刷新。'};
      case 'reader_api_unsupported': return {source:'api',message:sourceIssueMessage('api','unsupported')};
      case 'reader_generation_unsupported': case 'not_found': case 'document_scope_required':
        return {message:older};
      case 'reader_map_unconfigured': return {source:'hermes',message:sourceIssueMessage('hermes','unconfigured')};
      case 'reader_map_config_invalid': case 'reader_map_protocol': return {source:'hermes',message:sourceIssueMessage('hermes','invalid')};
      case 'reader_map_agent_denied': case 'reader_map_upstream_auth': case 'reader_hermes_auth': return {source:'hermes',message:sourceIssueMessage('hermes','unauthorized')};
      case 'reader_map_unavailable': case 'reader_hermes_unavailable': return {source:'hermes',message:sourceIssueMessage('hermes','unreachable')};
      case 'reader_hermes_unsupported': return {source:'hermes',message:sourceIssueMessage('hermes','unsupported')};
      case 'reader_api_config': case 'reader_api_protocol': case 'reader_api_storage': return {source:'api',message:sourceIssueMessage('api','invalid')};
      case 'reader_api_network': return {message:offline};
    }
    if(error.status===401||error.status===403)return {message:'本机 Bridge 拒绝了连接凭证。请在「'+bridgeSettingsPath+'」中重新核对配对，再刷新。'};
    if(error.status===404)return {message:older};
  }else if(error instanceof Error){
    // Earlier model services used local version checks before the typed Bridge errors existed.
    if(/^(?:请更新配套 Bridge|阅读模型需要支持导图版本|当前 Bridge 未提供此 AI 导图接口|Bridge 版本过旧)/.test(error.message))return {message:older};
  }
  if(error instanceof TypeError||error instanceof Error&&['TimeoutError','AbortError','NetworkError'].includes(error.name)){
    return {message:offline};
  }
  return {message:fallback};
}
