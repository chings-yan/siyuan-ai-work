import {bridgeSettingsPath} from '../work/destinations.ts';
import {record} from './work-map-types.ts';
import type {GenerationSourceState,ReadingModelCatalog} from './generation-catalog.ts';
import type {WorkMapChoice} from './work-map-types.ts';

const stages=['configuration','credential','models','account','device'] as const;
const codes=['ok','timeout','connection_refused','network_error','http_error','unauthorized','unsupported',
  'invalid_response','invalid_configuration','unconfigured','credential_read_failed','internal_error'] as const;
type Stage=typeof stages[number];
type Code=typeof codes[number];
export interface ReadingConnectionDiagnostic {
  kind:'studio';state:GenerationSourceState;timeoutMs:number;
  checks:{stage:Stage;code:Code;elapsedMs:number;httpStatus?:number}[];
}
export interface ReadingDiagnostics {version:1;hermes:ReadingConnectionDiagnostic[]}
const stateNames=['ready','unconfigured','unreachable','unauthorized','invalid','empty','unsupported','unknown'];
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const milliseconds=(v:unknown)=>Number.isSafeInteger(v)&&Number(v)>=0&&Number(v)<=120000;

/** Diagnostics are optional. Never render arbitrary error messages from an upstream process. */
export function readReadingDiagnostics(value:unknown):ReadingDiagnostics|undefined {
  if(!record(value)||!exact(value,['version','hermes'])||value.version!==1||!Array.isArray(value.hermes)||value.hermes.length>16)return;
  for(const row of value.hermes){
    if(!record(row)||!exact(row,['kind','state','timeoutMs','checks'])||row.kind!=='studio'||typeof row.state!=='string'||!stateNames.includes(row.state)||
      !milliseconds(row.timeoutMs)||row.timeoutMs===0||!Array.isArray(row.checks)||!row.checks.length||row.checks.length>5)return;
    const seen=new Set();
    for(const check of row.checks){
      if(!record(check)||!exact(check,['stage','code','elapsedMs',...(Object.hasOwn(check,'httpStatus')?['httpStatus']:[])])||
        !stages.includes(check.stage as Stage)||!codes.includes(check.code as Code)||!milliseconds(check.elapsedMs)||seen.has(check.stage))return;
      if(Object.hasOwn(check,'httpStatus')&&(!Number.isSafeInteger(check.httpStatus)||Number(check.httpStatus)<100||Number(check.httpStatus)>599))return;
      seen.add(check.stage);
    }
  }
  return structuredClone(value) as unknown as ReadingDiagnostics;
}

const stageNames:Record<Stage,string>={configuration:'连接配置',credential:'本机授权',models:'模型目录',account:'账号校验',device:'设备校验'};
function checkMessage(check:ReadingConnectionDiagnostic['checks'][number],budget:number):string {
  const stage=stageNames[check.stage],status=check.httpStatus?`（HTTP ${check.httpStatus}）`:'';
  switch(check.code){
    case 'timeout':return `${stage}检查超时（${Math.round(budget/100)/10} 秒）。`;
    case 'connection_refused':return `${stage}连接被拒绝，服务端口未接受连接。`;
    case 'network_error':return `${stage}读取时连接中断或无法建立连接。`;
    case 'http_error':return `${stage}接口报错${status}。`;
    case 'unauthorized':return `${stage}授权被拒绝${status}。`;
    case 'unsupported':return `${stage}接口不可用${status}。`;
    case 'invalid_response':return `${stage}返回格式无法核验${status}。`;
    case 'invalid_configuration':return `${stage}配置无法核验。`;
    case 'unconfigured':return '尚未读取到本机 Hermes 授权。';
    case 'credential_read_failed':return '无法读取本机 Hermes 授权。';
    case 'internal_error':return `${stage}检查未能完成。`;
    case 'ok':return '';
  }
}

/** A ready Serve or API must not conceal a failure of the saved Studio target. */
export function readingConnectionIssue(catalog:Pick<ReadingModelCatalog,'sources'|'diagnostics'>,choice?:WorkMapChoice|null):{message:string;retryable:boolean}|undefined {
  if(choice&&!choice.agentId.startsWith('hermes-studio-'))return;
  const diagnostics=readReadingDiagnostics(catalog.diagnostics)?.hermes;
  if(!diagnostics?.length)return;
  // Multiple Studio instances are not individually identified by older saved choices.
  // Don't attribute an unrelated instance's fault to the selected model.
  if(choice&&diagnostics.length!==1)return;
  if(!choice&&catalog.sources?.hermes==='ready')return;
  const failures=diagnostics.filter(row=>row.state!=='ready'&&row.state!=='empty').flatMap(row=>
    row.checks.filter(check=>check.code!=='ok').map(check=>({row,check})));
  if(!failures.length)return;
  const priority=(code:Code)=>code==='unauthorized'?0:['invalid_response','invalid_configuration','unconfigured','credential_read_failed'].includes(code)?1:2;
  failures.sort((a,b)=>priority(a.check.code)-priority(b.check.code));
  const {row,check}=failures[0];
  const retryable=['timeout','network_error','connection_refused'].includes(check.code)||check.code==='http_error'&&[408,429,502,503,504].includes(check.httpStatus??0);
  const action=check.code==='connection_refused'?'请启动或恢复 Hermes 服务后刷新。':
    check.code==='timeout'||check.code==='http_error'||check.code==='network_error'?'请核对 Hermes 服务状态后刷新。':
    check.code==='unauthorized'||check.code==='credential_read_failed'||check.code==='unconfigured'?'请在「'+bridgeSettingsPath+'」中检查 Hermes 授权。':
    '请核对 Hermes 与配套 Bridge 的版本及连接。';
  return {message:'Hermes Studio · '+checkMessage(check,row.timeoutMs)+action+(choice?'已保留模型选择，无需重选。':''),retryable};
}
