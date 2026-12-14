import {BridgeError} from '../bridge.ts';

// Fetch can reject before headers or while consuming the body. Only retry a
// transport failure. An HTTP refusal, a validation error and an abort all keep
// their own semantics, even if a server message mentions the network.
export function interruptedRead(error:unknown){
  if(error instanceof BridgeError)return false;
  const message=error instanceof Error?error.message:String(error);
  return error instanceof Error&&error.name==='TimeoutError'||
    /^(?:TypeError: )?(?:failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.?|network error|network request failed|the network connection was lost\.?)$/i.test(message.trim());
}
export function guideError(error:unknown){
  if(interruptedRead(error))return '连接中断，暂时无法核对进度。请检查思源和阅读服务连接后继续。';
  return error instanceof Error?error.message:String(error);
}
export const receiptInterrupted='连接中断，尚未收到这一步的结果。已完成的章节可继续读，恢复连接后会先核对原请求。';
export const catalogInterrupted='暂时连不上阅读服务。请检查连接后继续，已准备的章节仍可使用。';

/** Bounded recovery for read-only catalog / receipt requests. Never wrap a generation submit. */
export async function retryAnalysisRead<T>(read:()=>Promise<T>,signal:AbortSignal,explanation:string,onRetry?:()=>void){
  try{return await read();}
  catch(error){
    if(!interruptedRead(error)||signal.aborted)throw error;
    onRetry?.();
    await new Promise<void>((resolve,reject)=>{
      const stop=()=>{clearTimeout(timer);reject(signal.reason);};
      const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},600);
      signal.addEventListener('abort',stop,{once:true});
      if(signal.aborted)stop();
    });
    signal.throwIfAborted();
    try{return await read();}
    catch(retry){if(interruptedRead(retry)&&!signal.aborted)throw Error(explanation);throw retry;}
  }
}
