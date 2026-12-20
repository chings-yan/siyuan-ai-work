/** Serialize mutations per owner. The queue only tracks completion, never a
 * caller's result (a chat, reading state, map or review) or its error. */
export function enqueueReaderWrite<T>(pending:Map<string,Promise<void>>,key:string,write:()=>Promise<T>):Promise<T>{
  const next=(pending.get(key)??Promise.resolve()).then(write);
  function release(){if(pending.get(key)===tail)pending.delete(key);}
  const tail=next.then(release,release);
  pending.set(key,tail);
  return next;
}
