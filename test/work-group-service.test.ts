import test from 'node:test';
import assert from 'node:assert/strict';
import {categoryName,categoryNames} from '../src/category.ts';
import {WorkCreator,type CreateInput,type CreationHost} from '../src/work/create.ts';
import {WorkService,type WorkHost} from '../src/work/service.ts';
import {WorkStore} from '../src/work/store.ts';
import {groupName,encodeGroup,readGroup,groupAttribute,groupsOf} from '../src/work/work-group.ts';
import {normalizePeriod,periodLabel,periodAttribute} from '../src/work/work-period.ts';
import type {CatalogWork} from '../src/work/catalog.ts';

const doc='20290621130000-abcdef0',box='20290621130001-abcdef0';
const blank:CreateInput={mode:'blank',title:'工作区',documentId:null,notebookId:box,taskId:null,goal:'',group:'阅读'};
function fixture(){
  const attrs:Record<string,string>={id:doc,'custom-user-note':'原有属性'};
  const writes:Record<string,string>[]=[];
  const disk=new Map<string,unknown>();
  let creates=0;
  const host:WorkHost&CreationHost={
    async listNotebooks(){return [{id:box,name:'笔记本'}];},
    async getDocumentTitle(){return '原文档';},
    async getDocumentPath(){return '/'+doc+'.sy';},
    async getDocumentNotebook(){return box;},
    async getDocumentIdsByPath(){return [];},
    async searchDocuments(){return [];},
    async createDocument(_book,_title,operation){
      creates++;attrs['custom-ai-work-create-op']=operation;return doc;
    },
    async findCreatedDocuments(_book,operation){return attrs['custom-ai-work-create-op']===operation?[doc]:[];},
    async getChildren(){return [];},
    async getAttrs(id){assert.equal(id,doc);return {...attrs};},
    async setAttrs(id,patch){assert.equal(id,doc);writes.push({...patch});Object.assign(attrs,patch);},
    async getBlockMarkdown(){throw Error('不应读取原文');},
    async appendMarkdown(){throw Error('不应改写原文');},
    async prependMarkdown(){throw Error('不应改写原文');},
  };
  const store=new WorkStore({
    loadData:key=>structuredClone(disk.get(key)),
    saveData:(key,value)=>{disk.set(key,structuredClone(value));},
  });
  const service=new WorkService(host,store);
  const creator=()=>new WorkCreator(host,store,service,{
    listRecent:async()=>({kind:'unavailable',reason:'offline'}),getTask:async()=>({kind:'missing'}),
  },{taskIntegration:false});
  return {attrs,disk,writes,host,store,service,creator,get creates(){return creates;}};
}

test('新建时写入编码后的分组，重载、状态变更、改组和移出分组都保留原文档与属性',async()=>{
  const f=fixture();
  const initial='📚 研发 <A> "&%';
  const result=await f.creator().submit({...blank,group:'  '+initial+'  '});
  assert.equal(result.kind,'complete');
  assert.equal(result.work?.group,initial);
  assert.equal(f.attrs[groupAttribute],'v1:'+encodeURIComponent(initial));
  assert.equal(f.writes.length,1);
  const reloaded=new WorkService(f.host,f.store);
  await reloaded.setStatus(doc,'paused',true);
  assert.equal((await reloaded.readCatalogWork(doc)).work?.group,initial);
  await reloaded.setGroup(doc,' 公司  项目 ',initial,()=>true);
  assert.equal((await reloaded.readWork(doc))?.group,'公司 项目');
  await reloaded.setGroup(doc,'','公司 项目',()=>true);
  assert.deepEqual(f.writes.at(-1),{[groupAttribute]:''});
  assert.deepEqual(await reloaded.readWork(doc),{id:doc,title:'原文档',status:'paused',goal:''});
  assert.equal(f.attrs['custom-user-note'],'原有属性');
  assert.deepEqual(await f.store.listWorks(),[doc]);
});

test('已建工作区属性与所选分组冲突在建前拦截，未指定分组时沿用原值',async()=>{
  const f=fixture(),input={...blank,mode:'current' as const,documentId:doc};
  f.attrs['custom-ai-work-v0']='1';
  f.attrs[groupAttribute]=encodeGroup('个人');
  await assert.rejects(f.creator().submit(input),/已是项目/);
  assert.equal(f.disk.size,0);
  const result=await f.creator().submit({...input,group:undefined});
  assert.equal(result.work?.group,'个人');
  assert.equal(f.writes.length,0);
  assert.equal(f.creates,0);
});

test('分组漏写不阻塞工作区登记，保留实际读回结果并提示核对',async()=>{
  const f=fixture(),set=f.host.setAttrs;
  f.host.setAttrs=async(id,patch)=>{await set(id,patch);delete f.attrs[groupAttribute];};
  const result=await f.creator().submit(blank);
  assert.equal(result.kind,'complete');
  assert.equal(result.work?.group,undefined);
  assert.match(result.message,/分组.*核对/);
  assert.deepEqual(await f.store.listWorks(),[doc]);
  assert.deepEqual(await f.creator().pending(),[]);
  assert.equal(f.creates,1);
  assert.equal(f.writes.length,1);
});

test('标记已写、登记失败后重启，保留其他窗口改过的分组，不重建或覆盖',async()=>{
  const f=fixture(),register=f.store.registerWork.bind(f.store);
  f.store.registerWork=async()=>{throw Error('登记失败');};
  const first=await f.creator().submit(blank);
  assert.equal(first.kind,'pending');
  f.store.registerWork=register;
  f.attrs[groupAttribute]=encodeGroup('其他人已修改');
  const result=await f.creator().resume(first.operationId);
  assert.equal(result.kind,'complete');
  assert.equal(result.work?.group,'其他人已修改');
  assert.match(result.message,/分组.*核对/);
  assert.deepEqual(await f.store.listWorks(),[doc]);
  assert.deepEqual(await f.creator().pending(),[]);
  assert.equal(f.creates,1);
  assert.equal(f.writes.length,1);
});

test('异常分组属性不会被自动修复，原有工作区仍可读取和使用',async()=>{
  for(const raw of ['v1:%E0%A4','v2:future','原值']){
    const f=fixture();
    f.attrs[groupAttribute]=raw;
    const result=await f.creator().submit({...blank,mode:'current',documentId:doc});
    assert.equal(result.kind,'complete');
    assert.match(result.message,/分组.*核对/);
    assert.equal(Object.hasOwn(f.writes[0],groupAttribute),false);
    assert.equal((await f.service.readWork(doc))?.group,undefined);
    await assert.rejects(f.service.setGroup(doc,'项目',undefined,()=>true),/变化/);
    assert.equal(f.attrs[groupAttribute],raw);
    assert.equal(f.writes.length,1);
  }
});

test('无效 UTF-16 在创建文档及写入恢复记录前拒绝，保留完整的增补平面字符',async()=>{
  const f=fixture();
  for(const name of ['\ud800','私\udc01人','\ud800\ud800']){
    assert.throws(()=>categoryName(name),/分类/);
    assert.throws(()=>groupName(name),/分组/);
    await assert.rejects(f.creator().submit({...blank,group:name}),/分组/);
  }
  assert.equal(f.creates,0);
  assert.equal(f.disk.size,0);
  assert.equal(f.writes.length,0);
  assert.equal(groupName('📘'),categoryName('📘'));
  assert.equal(readGroup({[groupAttribute]:encodeGroup('📘')}),'📘');
});

for(const fallback of [false,true])test('两个服务并发编辑同一分组时仅一个成功，失败后可按新值继续修改 · '+(fallback?'本地队列':'宿主锁'),async t=>{
  if(fallback){
    const descriptor=Object.getOwnPropertyDescriptor(globalThis,'navigator');
    Object.defineProperty(globalThis,'navigator',{value:{},configurable:true});
    t.after(()=>{
      if(descriptor)Object.defineProperty(globalThis,'navigator',descriptor);
      else Reflect.deleteProperty(globalThis,'navigator');
    });
  }
  const f=fixture(),other=new WorkService(f.host,f.store),set=f.host.setAttrs;
  f.attrs['custom-ai-work-v0']='1';
  f.host.setAttrs=async(id,patch)=>{await new Promise<void>(r=>setImmediate(r));await set(id,patch);};
  const results=await Promise.allSettled([
    f.service.setGroup(doc,'项目',undefined,()=>true),
    other.setGroup(doc,'个人',undefined,()=>true),
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.writes.length,1);
  const actual=readGroup(f.attrs);
  assert.equal(actual,results[0].status==='fulfilled'?'项目':'个人');
  await other.setGroup(doc,'阅读',actual,()=>true);
  assert.equal(readGroup(f.attrs),'阅读');
});

test('离开页面阻止写入，回读不一致时明确告知结果未确认',async()=>{
  const f=fixture(),read=f.host.getAttrs;
  f.attrs['custom-ai-work-v0']='1';
  let current=true;
  f.host.getAttrs=async key=>{current=false;return read(key);};
  await assert.rejects(f.service.setGroup(doc,'项目',undefined,()=>current),/变化/);
  assert.equal(f.writes.length,0);
  f.host.getAttrs=read;
  f.host.setAttrs=async()=>{};
  await assert.rejects(f.service.setGroup(doc,'项目',undefined,()=>true),/未能确认/);
});

test('分组和分类都按数字排序并去重',()=>{
  const names=['团队10','团队2','团队2','团队1'];
  const rows=names.map((group,i)=>({id:String(i),record:{value:{id:String(i),group}}})) as CatalogWork[];
  const expected=['团队1','团队2','团队10'];
  assert.deepEqual(groupsOf(rows),expected);
  assert.deepEqual(categoryNames(Object.fromEntries(names.map((category,i)=>[String(i),{category}]))),expected);
});

test('计划周期可留空、只填一端或跨年，按本地日历日期显示',()=>{
  assert.equal(normalizePeriod(undefined),undefined);
  assert.equal(normalizePeriod({start:'',end:''}),undefined);
  assert.equal(periodLabel(), '');
  assert.deepEqual(normalizePeriod({start:'2028-02-29',end:''}),{start:'2028-02-29'});
  assert.deepEqual(normalizePeriod({end:'2028-02-29',start:''}),{end:'2028-02-29'});
  assert.equal(periodLabel({start:'2026-03-08'}),'开始 2026/3/8');
  assert.equal(periodLabel({end:'2026-11-01'}),'截止 2026/11/1');
  assert.equal(periodLabel({start:'2026-12-28',end:'2027-01-12'}),'2026/12/28 – 2027/1/12');
  const oneDay={start:'2028-02-29',end:'2028-02-29'};
  assert.deepEqual(normalizePeriod(oneDay),oneDay);
});

test('周期无效时拒绝写入文档和待核对记录，恢复记录同样校验',async()=>{
  const f=fixture();
  for(const period of [{start:'2027-02-29'},{end:'2026-06-31'},{end:'2027-1-1'},
    {start:'2027-01-01T10:05'},{start:'2027-05-03',end:'2027-05-02'}]){
    await assert.rejects(f.creator().submit({...blank,period}),/日期/);
  }
  for(const invalid of [null,42,[],{start:42},{end:null},{from:'2027-10-01'}])
    assert.throws(()=>normalizePeriod(invalid),/日期|周期/);
  assert.equal(f.creates,0);
  assert.equal(f.writes.length,0);
  assert.equal(f.disk.size,0);
  const id='work-create:saved';
  const input={...blank,mode:'current',documentId:doc,period:{end:'2027-13-31'}};
  await f.store.setPending({id,kind:'work',workId:doc,state:'partial',updatedAt:'2026-12-26',
    details:JSON.stringify({version:1,input,documentId:doc,workReady:false})});
  await assert.rejects(f.creator().resume(id),/日期|周期/);
  assert.equal(f.writes.length,0);
  assert.equal((await f.creator().pending()).length,1);
});

test('创建时冻结周期并与分组一次保存，修改、清空不影响工作区、状态和原有属性',async()=>{
  const f=fixture(),period={start:'2026-12-28',end:'2027-01-12'};
  const submitted=f.creator().submit({...blank,period});
  period.end='2027-01-24';
  const result=await submitted;
  assert.equal(result.kind,'complete');
  const original={start:'2026-12-28',end:'2027-01-12'};
  assert.deepEqual(result.work?.period,original);
  assert.equal(f.writes.length,1);
  assert.equal(f.writes[0]['custom-ai-work-period'],'v1:2026-12-28/2027-01-12');
  assert.equal(f.writes[0][groupAttribute],encodeGroup('阅读'));
  const service=new WorkService(f.host,f.store);
  assert.deepEqual((await service.readCatalogWork(doc)).work?.period,original);
  await service.setPeriod(doc,original,original,()=>true);
  assert.equal(f.writes.length,1);
  await service.setPeriod(doc,{end:period.end},original,()=>true);
  assert.deepEqual(f.writes[1],{[periodAttribute]:'v1:/2027-01-24'});
  assert.deepEqual((await service.readWork(doc))?.period,{end:'2027-01-24'});
  await service.setPeriod(doc,undefined,{end:period.end},()=>true);
  assert.deepEqual(f.writes[2],{[periodAttribute]:''});
  assert.deepEqual(await service.readWork(doc),{id:doc,title:'原文档',status:'active',group:'阅读',goal:''});
  assert.equal(f.attrs['custom-user-note'],'原有属性');
});

test('已有工作区只能在详情修改周期，漏填时沿用原周期，未知格式不覆盖',async()=>{
  const input={...blank,mode:'current' as const,documentId:doc,group:undefined};
  const f=fixture();
  f.attrs['custom-ai-work-v0']='1';
  f.attrs[periodAttribute]='v1:2027-01-12/';
  await assert.rejects(f.creator().submit({...input,period:{start:'2027-01-13'}}),/已是项目/);
  assert.equal(f.disk.size,0);
  assert.deepEqual((await f.creator().submit(input)).work?.period,{start:'2027-01-12'});
  assert.equal(f.writes.length,0);
  for(const raw of ['v2:future','v1:2027-02-29/','v1:2027-01-13/2027-01-12','v1://']){
    const other=fixture();
    other.attrs[periodAttribute]=raw;
    const result=await other.creator().submit({...input,period:{start:'2027-01-12'}});
    assert.equal(result.kind,'complete');
    assert.match(result.message,/周期.*核对/);
    assert.equal(result.work?.period,undefined);
    assert.equal(Object.hasOwn(other.writes[0],periodAttribute),false);
    await assert.rejects(other.service.setPeriod(doc,{end:'2028-01-12'},undefined,()=>true),/变化/);
    assert.equal(other.attrs[periodAttribute],raw);
  }
});

test('恢复登记时读取其他窗口修改的周期，保留新值并明确提示，不重复创建',async()=>{
  const f=fixture(),register=f.store.registerWork.bind(f.store);
  f.store.registerWork=async()=>{throw Error('登记失败');};
  const first=await f.creator().submit({...blank,period:{start:'2027-01-12'}});
  assert.equal(first.kind,'pending');
  f.store.registerWork=register;
  f.attrs[periodAttribute]='v1:2027-02-01/';
  const result=await f.creator().resume(first.operationId);
  assert.equal(result.kind,'complete');
  assert.deepEqual(result.work?.period,{start:'2027-02-01'});
  assert.match(result.message,/周期.*核对/);
  assert.equal(f.creates,1);
  assert.equal(f.writes.length,1);
  assert.deepEqual(await f.creator().pending(),[]);
});

test('并发周期编辑只接受首个提交，切走或读回失败均不会误报成功',async()=>{
  const f=fixture(),other=new WorkService(f.host,f.store),set=f.host.setAttrs;
  f.attrs['custom-ai-work-v0']='1';
  f.host.setAttrs=async(id,patch)=>{await new Promise<void>(r=>setImmediate(r));await set(id,patch);};
  const edits=await Promise.allSettled([
    f.service.setPeriod(doc,{end:'2027-05-01'},undefined,()=>true),
    other.setPeriod(doc,{end:'2027-06-01'},undefined,()=>true),
  ]);
  assert.equal(edits.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(f.writes.length,1);
  const actual=(await other.readWork(doc))?.period;
  const read=f.host.getAttrs;
  let current=true;
  f.host.getAttrs=async id=>{current=false;return read(id);};
  await assert.rejects(f.service.setPeriod(doc,undefined,actual,()=>current),/变化/);
  assert.equal(f.writes.length,1);
  f.host.getAttrs=read;
  f.host.setAttrs=async()=>{};
  await assert.rejects(other.setPeriod(doc,undefined,actual,()=>true),/未能确认/);
});

test('项目标签独立于分组和思源原生标签，保存校验与原值冲突保护',async()=>{
  const f=fixture();
  await f.creator().submit(blank);
  const key='custom-ai-work-tags';
  f.attrs.tags='#原有标签#';
  const initial=['工作','面试 <A> / 📋'];
  await f.service.setTags(doc,[' 工作 ',initial[1],'工作'],undefined,()=>true);
  assert.deepEqual(Object.keys(f.writes.at(-1)!),[key]);
  assert.ok(!f.attrs[key].includes('<'));
  await assert.rejects(f.service.setTags(doc,[],undefined,()=>true));
  await assert.rejects(f.service.setTags(doc,[],initial,()=>false));
  await assert.rejects(f.service.setTags(doc,['a\nb'],initial,()=>true));
  const reloaded=new WorkService(f.host,f.store);
  await reloaded.setPeriod(doc,{start:'2026-12-30'},undefined,()=>true);
  const work=await reloaded.readWork(doc);
  assert.deepEqual(work?.tags,initial);
  assert.equal(work?.group,'阅读');
  await reloaded.setTags(doc,[],initial,()=>true);
  assert.equal((await reloaded.readWork(doc))?.tags,undefined);
  assert.equal(f.attrs.tags,'#原有标签#');
  f.attrs[key]='v2:unknown';
  assert.equal((await reloaded.readWork(doc))?.tags,undefined);
  await assert.rejects(reloaded.setTags(doc,['生活'],undefined,()=>true));
  assert.equal(f.attrs[key],'v2:unknown');
});
