import {billingFixture} from './helpers/todo-billing.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DiaryTags,defaultDiaryOptions,type DiaryOptions} from '../src/work/diary-tags.ts';

const doc='20261231000000-note001', book='20261231000000-noteb01', a='20261231000000-para001', b='20261231000000-para002';
const note={id:doc,book,day:'2026-12-31'};
const model={kind:'api' as const,key:'f'.repeat(64),label:'示例模型',billing:'plan' as const};
const settings:DiaryOptions={...defaultDiaryOptions,model};
function fixture(generate?:ConstructorParameters<typeof DiaryTags>[0]['generate']){
  const files=new Map<string,unknown>();
  const storage={loadData:(key:string)=>structuredClone(files.get(key)),saveData:(key:string,v:unknown)=>{files.set(key,structuredClone(v));}};
  const raw={now:new Date('2026-12-31T19:15:00'),rows:[{id:a,text:'变化段落一'},{id:b,text:'变化段落二'}],
    reports:[] as string[],inputs:[] as string[][],writes:[] as string[][],during:()=>{},verify:true,failed:false,bodyCalls:0};
  const native={
    async body(){raw.bodyCalls++;return structuredClone(raw.rows);},
    async related(){return {};},async forTag(){return [];},
    async append(id:string,target:string,tags:string[],signal:AbortSignal,current:()=>Promise<boolean>){
      assert.equal(id,doc);assert.equal(target,doc);
      assert.ok(await current());signal.throwIfAborted();
      raw.writes.push(tags);return tags;
    }
  };
  const make=()=>new DiaryTags({storage,native,now:()=>raw.now,report:text=>{raw.reports.push(text);},verify:async()=>raw.verify,
    generate:generate??(async(id,choice,texts,signal)=>{
      assert.equal(id,doc);assert.deepEqual(choice,model);raw.inputs.push(texts);raw.during();
      if(raw.failed)throw Error('private provider details');
      return texts.map(()=>['工作','工作']);
    })});
  return {raw,files,make};
}
test('手动首轮、单段修改、重启后跳过相同正文，缓存和请求均无历史日记',async()=>{
  const {make,raw,files}=fixture();
  const service=make();await service.start();
  assert.equal(raw.bodyCalls,0);
  await service.configure(settings);
  await service.run(note);await service.run(note);
  raw.rows[1].text='只有本段改过';await service.run(note);service.dispose();
  const next=make();await next.start();await next.run(note);
  assert.deepEqual(raw.inputs,[['变化段落一','变化段落二'],['只有本段改过']]);
  assert.deepEqual(raw.writes,[['工作'],['工作']]);
  assert.doesNotMatch(JSON.stringify([...files]),/变化段落|本段改过|工作/);
  await next.run({...note,day:'2026-12-30'});
  assert.equal(raw.inputs.length,2);next.dispose();
});
test('自动默认关闭。仅在改动后挂起，定时之前不执行，重启补处理已核对的当日版本',async()=>{
  const {make,raw}=fixture();
  const first=make();await first.start();
  await first.opened(note,async()=>true);
  await first.changed(note);await first.closed(note,true);
  assert.equal(raw.bodyCalls,0);
  await first.configure({...settings,enabled:true});
  await first.opened(note,async()=>true);
  raw.rows[1].text='需要处理';
  await first.changed(note);await first.closed(note,true);await first.pump();
  assert.equal(first.jobs.length,1);assert.deepEqual(raw.inputs,[]);first.dispose();
  raw.now=new Date('2027-01-01T08:30:00');
  const next=make();await next.start();await next.pump();
  assert.deepEqual(raw.inputs,[['需要处理']]);assert.equal(next.jobs.length,0);next.dispose();
});
test('启动时只有队列里已确认的版本能执行，关闭自动处理会取消排队',async()=>{
  const {raw,make}=fixture();
  const first=make();await first.start();await first.configure({...settings,enabled:true});
  await first.opened(note,async()=>true);raw.rows[0].text='今天改过';await first.changed(note);await first.closed(note,true);
  first.dispose();
  raw.now=new Date('2027-01-01T08:00:00');raw.rows[0].text='其他窗口修改，未授权';
  const second=make();await second.start();await second.pump();
  assert.equal(raw.inputs.length,0);assert.equal(second.jobs[0].failed,true);
  await second.configure(settings);assert.equal(second.jobs.length,0);second.dispose();
});
test('取消、授权变化或生成期间编辑，均不得应用迟到的结果或缓存命中',async()=>{
  const {raw,make}=fixture(),s=make();await s.start();await s.configure(settings);
  raw.during=()=>s.cancel(doc);await s.run(note);
  raw.during=()=>{raw.rows[0].text='生成时已改';};await s.run(note);
  raw.during=()=>{raw.verify=false;};await s.run(note);
  assert.equal(raw.writes.length,0);
  raw.verify=true;raw.during=()=>{};await s.run(note);
  assert.equal(raw.inputs.length,4);assert.equal(raw.writes.length,1);s.dispose();
});
test('保存冲突和模型失败只保留待处理项，手动重试后按真实块定位，修改粒度后重新提炼',async()=>{
  const {raw,make}=fixture(),s=make();await s.start();
  await s.configure({...settings,enabled:true,timed:false,scope:'block'});
  await s.opened(note,async()=>false);raw.rows[0].text='新增';await s.changed(note);
  await s.run(note);assert.equal(raw.inputs.length,0);
  raw.failed=true;await s.closed(note,true);await s.pump();
  assert.equal(s.jobs[0].failed,true);assert.equal(raw.writes.length,0);
  await s.pump();assert.equal(raw.inputs.length,1);
  raw.failed=false;await s.run(note);
  assert.deepEqual(await s.anchors(doc,'工作'),[a]);assert.deepEqual(await s.anchors(doc,'别的'),[]);
  await s.configure(settings);await s.run(note);assert.equal(raw.inputs.length,3);
  assert.deepEqual(await s.anchors(doc,'工作'),[]);s.dispose();
});

test('基线丢失、未确认关闭、跨午夜离开都不得把其他内容补发给模型',async()=>{
  for(const reason of ['missing','unflushed','midnight','racing']){
    const {raw,files,make}=fixture(),s=make();
    await s.start();await s.configure({...settings,enabled:true,timed:false});
    const attaching=s.opened(note,async()=>true);
    if(reason!=='racing')await attaching;
    raw.rows[0].text='改过的段落';await s.changed(note);await attaching;
    if(reason==='missing')files.delete('daily-tag-hashes-'+doc);
    if(reason==='midnight')raw.now=new Date('2027-01-01T01:00:00');
    await s.closed(note,reason!=='unflushed');s.dispose();
    const next=make();await next.start();await next.pump();
    assert.deepEqual(raw.inputs,[],reason);next.dispose();
  }
});
test('再次开启后以当前正文为基线，处理中再次输入不丢后续修改',async()=>{
  const {make,raw}=fixture(),s=make();await s.start();
  const auto={...settings,enabled:true,time:'19:00'};
  await s.configure(auto);await s.opened(note,async()=>true);
  await s.configure(settings);raw.rows[0].text='未启用期间的修改';
  await s.configure(auto);raw.rows[1].text='第一次编辑';await s.changed(note);
  let edited:Promise<void>|undefined;
  raw.during=()=>{raw.rows[1].text='新的编辑';edited=s.changed(note);};
  await s.pump();await edited;assert.ok(!s.jobs[0]?.failed);
  raw.during=()=>{};await s.closed(note,true);await s.pump();
  assert.deepEqual(raw.inputs,[['第一次编辑'],['新的编辑']]);assert.equal(raw.writes.length,1);
  assert.equal(s.jobs.length,0);s.dispose();
});
test('取消自动提炼后，已失效模型可清空且写入严格 JSON',async()=>{
  const {make,files}=fixture(),s=make();await s.start();await s.configure(settings);
  await s.configure(defaultDiaryOptions);
  for(const value of files.values())assert.deepEqual(value,JSON.parse(JSON.stringify(value)));
  s.dispose();
});

test('两个窗口同时启动只补一次，第二个窗口在锁内重读最新队列',async()=>{
  const {raw,make}=fixture(),first=make();await first.start();
  await first.configure({...settings,enabled:true,timed:false,leave:true});
  await first.opened(note,async()=>true);raw.rows[0].text='只发一次';
  await first.changed(note);await first.closed(note,true);first.dispose();
  const a=make(),b=make();
  await Promise.all([a.start(),b.start()]);await Promise.all([a.pump(),b.pump()]);
  assert.deepEqual(raw.inputs,[['只发一次']]);
  assert.equal(a.jobs.length+b.jobs.length,0);a.dispose();b.dispose();
});

test('仅更改执行时间不会吞掉编辑中的待处理段落',async()=>{
  const {raw,make}=fixture(),s=make();await s.start();const cfg={...settings,enabled:true};
  await s.configure(cfg);await s.opened(note,async()=>true);raw.rows[1].text='待处理';
  await s.changed(note);await s.configure({...cfg,timed:false,leave:true});
  await s.closed(note,true);await s.pump();
  assert.deepEqual(raw.inputs,[['待处理']]);s.dispose();
});

test('选入自动处理前先确认原生编辑器旧草稿已保存，失败时保持关闭',async()=>{
  const {raw,make}=fixture(),s=make();await s.start();
  let waiting=true;
  await s.opened(note,async()=>{
    if(waiting)return false;
    raw.rows[0].text='关闭时已输入的未保存段落';
    return true;
  });
  const cfg={...settings,enabled:true,timed:false,leave:true};
  await assert.rejects(s.configure(cfg));assert.equal(s.settings.enabled,false);
  waiting=false;await s.configure(cfg);
  raw.rows[1].text='开启后';await s.changed(note);await s.closed(note,true);await s.pump();
  assert.deepEqual(raw.inputs,[['开启后']]);s.dispose();
});

test('日记设置保留失效模型，禁止启用，仍能关闭自动提炼且不丢模型',async t=>{
  const {JSDOM}=await import('jsdom');
  const {mountDiarySettings}=await import('../src/work/diary-panel.ts');
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main')!;
  const {make,raw}=fixture(),service=make();
  await service.configure({...settings,enabled:true});
  const assistant={catalog:async(kind:string)=>kind==='api'?[]:[{kind,key:'b'.repeat(64),label:model.label}]};
  const unmount=mountDiarySettings(host,service,assistant as unknown as import('../src/todos/assistant.ts').TodoAssistant);
  t.after(()=>{unmount();service.dispose();dom.window.close();});
  const tick=()=>new Promise<void>(r=>setImmediate(r));
  const button=(q:string)=>host.querySelector<HTMLButtonElement>(q)!;
  await tick();button('.dx-trigger').click();await tick();
  assert.equal(button('[data-diary-save]').disabled,true);
  assert.match(button('.dx-warning').textContent!,/不可用/);
  assert.deepEqual(service.settings.model,model);
  button('[name=enabled]').click();
  assert.equal(button('[data-diary-save]').disabled,false);
  button('[data-diary-save]').click();await tick();
  assert.equal(service.settings.enabled,false);
  assert.deepEqual(service.settings.model,model);assert.deepEqual(raw.inputs,[]);
  const status=button('[role=status]:not(.dx-warning)');
  assert.match(status.textContent!,/设置已保存/);
  service.configure=async()=>{throw Error('设置已变化，请重新打开后再试。');};
  button('[data-diary-save]').click();await tick();
  assert.match(status.textContent!,/设置已变化/);
  assert.equal(button('[data-diary-save]').disabled,false);
});

test('提炼设置持久化额度，旧记录暂停自动和手动发送，重选后保留原队列与段落基线',async()=>{
  const {raw,files,make}=fixture();
  const auto={...settings,enabled:true,timed:false,model:{...model,billing:'plan' as const}};
  const s=make();
  await s.configure(auto);await s.opened(note,async()=>true);
  raw.rows[1].text='待处理';await s.changed(note);await s.closed(note,true);s.dispose();
  const state=files.get('daily-tag-queue-v1') as {options:DiaryOptions};
  assert.deepEqual(state.options,auto);
  const {billing,...legacy}=model;
  files.set('daily-tag-queue-v1',{...state,options:{...auto,model:legacy}});
  const next=make();
  try{
    await next.start();await next.pump();await next.run(note);
    assert.deepEqual(raw.inputs,[]);assert.deepEqual(raw.writes,[]);
    assert.match(next.status(doc),/重新选择/);
    assert.equal(next.jobs.length,1);
    await next.configure(auto);
    assert.equal(next.jobs.length,1);
    await next.run(note);
    assert.deepEqual(raw.inputs,[['待处理']]);assert.equal(next.jobs.length,0);
  }finally{next.dispose();}
});

test('日记自动补处理发现套餐改为按量，仅提示一次，原模型重选后仅发送未处理的段落',async t=>{
  const {state,assistant}=billingFixture(t,doc);
  const {raw,make}=fixture((_doc,choice,paragraphs,signal)=>assistant().diaryTags(choice,paragraphs,signal));
  const [model]=await assistant().catalog('api',new AbortController().signal);
  const auto={...settings,model,enabled:true,timed:false};
  const first=make();await first.configure(auto);await first.opened(note,async()=>true);
  raw.rows[0].text='待办事项';await first.changed(note);await first.closed(note,true);first.dispose();
  state.billing='metered';
  const next=make();await next.start();await next.pump();next.dispose();
  const retry=make();t.after(()=>retry.dispose());
  await retry.start();await retry.pump();await retry.run(note);
  assert.equal(raw.reports.length,1);assert.match(raw.reports[0],/重新选择/);
  assert.equal(state.catalogs,2);assert.deepEqual(state.requests,[]);
  assert.deepEqual(raw.writes,[]);assert.equal(retry.jobs.length,1);
  const [updated]=await assistant().catalog('api',new AbortController().signal);
  await retry.configure({...auto,model:updated});await retry.run(note);
  assert.deepEqual(state.requests,['/model-chat/turn']);
  assert.deepEqual(raw.writes,[['新的标签']]);assert.equal(retry.jobs.length,0);
});
