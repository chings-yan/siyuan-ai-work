import {interruptedRead} from './transport.ts';

// Only classify failures of the local connection here. A provider rejecting
// a model or an existing conversation is not a request to replace pairing.
export function connectionHint(error:unknown):string|undefined {
  const raw=error instanceof Error?error.message:typeof error==='string'?error:'';
  const failure=error&&typeof error==='object'?error as {code?:string;status?:number}:{};
  const {code}=failure;
  if(code==='origin_denied')return '当前思源窗口未获访问许可，请检查连接设置。';
  if(code==='bridge_pairing_rejected'||code==='unauthorized'||code==='auth_failed'&&/Bridge.*配对/.test(raw))
    return '本机配对未通过，原设置和会话已保留。';
  if(code==='auth_failed')return '原服务认证失败，请核对服务授权。';
  if(code==='model_chat_unavailable')return '暂时无法读取本机模型服务，请检查连接。';
  if(code==='bridge_pairing_required'||raw==='Bridge 未配对'||raw.startsWith('Hermes Bridge 尚未配对')||raw==='缺少 Bridge 能力凭证')
    return '这台电脑还没有完成配对。';
  if(typeof code==='string'&&code&&code!=='ERR_NETWORK')return;
  if(interruptedRead(error))return error instanceof Error&&error.name==='TimeoutError'
    ?'本机连接响应超时，已保留当前会话。':'本机连接中断，已保留当前会话。';
  const status=failure.status??Number(/^(?:Bridge\s*(?:请求失败（)?)?HTTP\s+(\d{3})/i.exec(raw.trim())?.[1]);
  if(status===401||status===403)return '本机连接未获授权，请检查连接设置。';
  if(status===408||status===504)return '本机连接响应超时，请稍后重试。';
  if(status===429)return '请求过于频繁，请稍后重试。';
  if(status>=500&&status<600)return '本机连接暂时不可用，请稍后重试。';
  if(status>=400&&status<500)return '本机连接未能处理请求，请检查连接设置。';
}
