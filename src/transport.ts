/** Fetch may fail before headers or while consuming a body. HTTP errors and
 * explicit cancellation must never be confused with a lost listener. */
export function interruptedRead(error:unknown):boolean {
  if(error instanceof Error){
    if(error.name==='AbortError'||error.name==='BridgeError')return false;
    if(error.name==='TimeoutError')return true;
  }
  const message=error instanceof Error?error.message:String(error);
  return /^(?:TypeError: )?(?:failed to fetch|fetch failed|load failed|networkerror when attempting to fetch resource\.?|network error|network request failed|the network connection was lost\.?)$/i.test(message.trim());
}
