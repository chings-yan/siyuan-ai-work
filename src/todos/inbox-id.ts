// Reserve a native ID before dispatching the first create request. Recovery
// can then verify the same document even if SiYuan's response was lost.
export function inboxId(){
  const now = new Date();
  const time = new Date(now.getTime() - now.getTimezoneOffset()*60000).toISOString().slice(0,19).replace(/\D/g,'');
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(7)), n => (n % 36).toString(36)).join('');
  return time + '-' + suffix;
}

export class UnconfirmedAppend extends Error {
  constructor(){super('写入结果未确认，请先检查原文，避免重复添加。');}
}
