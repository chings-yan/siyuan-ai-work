import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {ModelPicker,modelDisplay} from '../src/model-chat/model-picker.ts';

function setup(){
 const doc=new JSDOM('<div></div>').window.document;
 const host=doc.querySelector('div')!;
 const selected:string[]=[],requests:AbortSignal[]=[];
 const rows=['codex','api'].map(key=>({...modelDisplay(key==='api'?'api':'codex','gpt-5','公司','metered'),key,choose:()=>selected.push(key)}));
 const picker=new ModelPicker(host,'阅读模型',(signal,paint)=>{requests.push(signal);paint(rows);},()=>selected.push('manage'));
 return {doc,host,picker,selected,requests,rows};
}
test('same model, separate budgets, no implicit selection, identity retained on close',()=>{
 const {doc,host,picker,selected,requests,rows}=setup();
 assert.equal(requests.length,0);
 picker.trigger.click();
 const options=host.querySelectorAll<HTMLButtonElement>('[role=option]');
 assert.equal(options.length,2);
 assert.match(options[0].textContent!,/gpt-5.*ChatGPT/);assert.match(options[1].textContent!,/gpt-5.*公司/);
 assert.deepEqual(selected,[]);
 options[1].click();
 assert.deepEqual(selected,['api']);assert.ok(requests[0].aborted);
 picker.set(rows[1]);assert.match(picker.trigger.textContent!,/公司/);assert.match(host.textContent!,/单独计费/);
 picker.trigger.click();
 assert.equal(host.querySelector('[aria-selected=true]')?.textContent,options[1].textContent);
 picker.trigger.dispatchEvent(new doc.defaultView!.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
 assert.ok(requests[1].aborted);assert.equal(host.querySelector('[role=option]'),null);
 picker.trigger.click();picker.dispose();assert.ok(requests[2].aborted);assert.equal(host.childElementCount,0);
});
test('unavailable connection keeps its label, empty picker only enters management by explicit action',()=>{
 const {host,picker,selected,rows}=setup();rows.length=0;
 picker.set({key:'expired',name:'原模型',origin:'原账号',unavailable:true});
 picker.trigger.click();assert.match(host.textContent!,/原账号/);assert.match(host.textContent!,/暂无可用模型/);
 assert.deepEqual(selected,[]);host.querySelector<HTMLButtonElement>('[data-model-manage]')!.click();assert.deepEqual(selected,['manage']);
});
test('billing is never guessed from editable provider names',()=>{
 assert.match(modelDisplay('api','a','ChatGPT 订阅').warning!,/计费/);
 assert.equal(modelDisplay('api','a','订阅','plan').group,'订阅计划');
 assert.equal(modelDisplay('api','a','本机','local').group,'本地运行');
});

test('待部署的 GPU 通过实际插件存储校验，重新打开可找到，移除后保持为空',async t=>{
  const {CheckedPluginStorage}=await import('../src/work/plugin-storage.ts');
  const {drainLocal}=await import('../src/work/local-journal.ts');
  const {gpuPlans}=await import('../src/model-chat/model-settings.ts');
  const dom=new JSDOM('<main></main>');t.after(()=>dom.window.close());
  const host=dom.window.document.querySelector('main')!;
  let file:string|undefined;
  const storage=new CheckedPluginStorage({request:async (url,init)=>{
    if(url==='/api/file/putFile'){
      file=await ((init?.body as FormData).get('file') as Blob).text();
      return Response.json({code:0,data:null});
    }
    return file?new Response(file):Response.json({code:404,msg:'missing',data:null},{status:202});
  }});
  const mount=()=>gpuPlans(host,storage,{startPlan:()=>assert.fail()});
  mount();host.querySelector('input')!.value='测试队列';
  host.querySelector('form')!.requestSubmit();await drainLocal(storage);
  assert.match(host.textContent!,/测试队列 · 待部署/);
  mount();await new Promise(r=>setImmediate(r));
  assert.match(host.textContent!,/测试队列 · 待部署/);
  host.querySelector<HTMLButtonElement>('[data-plans] button:last-child')!.click();
  await drainLocal(storage);
  assert.deepEqual(JSON.parse(file!),{schema:1,items:[]});
});

test('同一连接变更额度标记后须重选，其他渠道失败和已取消请求均不影响选中项',async t=>{
  const {textModelPicker}=await import('../src/todos/text-model-picker.ts');
  const {choiceDisplay}=await import('../src/todos/assistant.ts');
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;
  const selected={kind:'api' as const,key:'a'.repeat(64),label:'同名模型',billing:'plan' as const};
  const changes:(string|undefined)[]=[];
  let metered=false,wait=false,late:()=>void=()=>{};
  const assistant={
    async catalog(kind:string){
      if(kind==='codex')throw Error('offline');
      if(wait){await new Promise<void>(resolve=>{late=resolve;});return [];}
      const item={...selected,billing:metered?'metered' as const:'plan' as const};
      choiceDisplay.set(item,{label:'示例连接',model:item.label});
      return [item];
    }
  };
  const field=textModelPicker(host,'提炼模型',assistant as unknown as import('../src/todos/assistant.ts').TodoAssistant,
    c=>changes.push(c?.key));
  t.after(()=>{field.dispose();dom.window.close();});
  const click=(selector='.dx-trigger')=>host.querySelector<HTMLButtonElement>(selector)!.click();
  const tick=()=>new Promise<void>(r=>setImmediate(r));
  field.set(selected);click();await tick();
  assert.match(host.querySelector('.dx-trigger')!.textContent!,/套餐/);
  assert.deepEqual(field.selected(),selected);
  click();wait=true;click();click();late();await tick();
  assert.deepEqual(changes,[]);assert.deepEqual(field.selected(),selected);
  wait=false;metered=true;click();await tick();
  assert.equal(field.selected(),undefined);assert.deepEqual(changes,[undefined]);
  click('[role=option]');
  assert.deepEqual(changes,[undefined,selected.key]);
  assert.match(host.querySelector('.dx-warning')!.textContent!,/单独计费/);
});
