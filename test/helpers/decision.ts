// Arm before the triggering click. A missing dialog fails the test instead
// of silently granting a write. Multiple calls can answer a sequence.
const queues=new WeakMap<Document,Array<()=>void>>();
export function answerNext(doc:Document,accept=true,text?:string):Promise<string>{
 return new Promise((resolve,reject)=>{
  const queue=queues.get(doc)??[];
  queues.set(doc,queue);
  const show=()=>{
   const observer=new doc.defaultView!.MutationObserver(answer);
   const timeout=setTimeout(()=>{done();reject(Error('Waiting for in-app confirmation timed out'));},5000);
   function done(){
    observer.disconnect();clearTimeout(timeout);queue.shift();
    if(queue.length)queueMicrotask(queue[0]);else queues.delete(doc);
   }
   function answer(){
    const dialog=doc.querySelector<HTMLElement>('dialog[data-decision][open]');
    if(!dialog)return;
    const message=dialog.querySelector('[data-decision-message]')!.textContent!;
    const input=dialog.querySelector<HTMLTextAreaElement>('[data-decision-input]');
    if(input&&text!==undefined)input.value=text;
    const button=dialog.querySelector<HTMLButtonElement>(accept?'[data-decision-accept]':'[data-decision-cancel]')!;
    done();button.click();resolve(message);
   }
   observer.observe(doc.body,{childList:true,subtree:true});answer();
  };
  if(queue.push(show)===1)show();
 });
}
