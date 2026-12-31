import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import test, {type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {DiaryNative,diaryLabel} from '../src/work/diary-native.ts';

const id=(n:number)=>'20261231000000-'+String(n).padStart(7,'0');
const doc=id(1),a=id(2),b=id(3),other=id(4),signal=new AbortController().signal;
const current=async()=>true;
const document=new JSDOM('').window.document;
const paragraph=(block:string,text:string)=>`<div data-node-id="${block}" data-type="NodeParagraph" custom-x="私有属性"><div contenteditable="true">${text}</div><div class="protyle-attr" contenteditable="false">备注</div></div>`;

test('仅读取指定文档，按原生顺序核对嵌套块，不展开引用、嵌入或标签和属性',async()=>{
  let tag='手动标签';
  const calls:string[]=[];
  const native=new DiaryNative(async(path,body,s)=>{
    calls.push(path);
    assert.equal(s,signal);assert.deepEqual(body,{id:doc});
    if(path==='/api/block/getDocBlocksOrders')return [b,id(5),id(6),a,id(7),id(8)];
    assert.equal(path,'/api/block/getBlockDOM');
    return {id:doc,dom:paragraph(b,`写 <span data-type="strong">计划</span> <span data-type="tag em">${tag}</span>\u200b<span data-type="block-ref" data-id="${other}">旧日记标题</span>`)+
      `<div data-node-id="${id(5)}" data-type="NodeList"><div data-node-id="${id(6)}" data-type="NodeListItem">${paragraph(a,'今日<br>完成<span data-type="file-annotation-ref">摘录</span>')}</div></div>`+
      `<div data-node-id="${id(7)}" data-type="NodeBlockQueryEmbed" data-content="select ...">嵌入的内容</div>`+
      paragraph(id(8),'<span data-type="tag">只有标签</span>')};
  },document);
  const expected=[{id:b,text:'写 计划'},{id:a,text:'今日\n完成'}];
  assert.deepEqual(await native.body(doc,signal),expected);
  tag='更新后';
  assert.deepEqual(await native.body(doc,signal),expected);
  assert.equal(calls.length,4);
});
test('标题与表格只提取正文，空文档不生成伪块',async()=>{
  const heading=paragraph(a,'当天小结').replace('NodeParagraph','NodeHeading');
  const table=`<div data-type="NodeTable" data-node-id="${b}"><div contenteditable="false">
    <table contenteditable="true"><caption>表格属性</caption><tr><td>阅读</td><td>完成</td></tr>
    <tr><td>项目<span data-type="tag">标签</span></td><td>跟进</td></tr></table></div><div class="protyle-attr"></div></div>`;
  let empty=false;
  const native=new DiaryNative(async path=>path.endsWith('Orders')?(empty?[]:[a,b]):{id:doc,dom:empty?'':heading+table},document);
  assert.deepEqual(await native.body(doc,signal),[{id:a,text:'当天小结'},{id:b,text:'阅读 完成\n项目 跟进'}]);
  empty=true;
  assert.deepEqual(await native.body(doc,signal),[]);
});
test('拒绝混入别的文档、截断、重复、顺序不符和超大正文',async()=>{
  const dom=paragraph(a,'正文');
  for(const [order,raw] of [
    [[a],{id:other,dom}],[[a],{id:doc,dom,truncated:true}],[[a,b],{id:doc,dom}],
    [[a,b],{id:doc,dom:paragraph(b,'错序')+dom}],[[a,a],{id:doc,dom:dom+dom}],
    [[a],{id:doc,dom:dom.slice(0,100)}],[[a],{id:doc,dom:dom.split('<div class=')[0]}],
    [[doc],{id:doc,dom:paragraph(doc,'标题')}],
    [[a],{id:doc,dom:paragraph(a,'大'.repeat(30001))}],
    [Array.from({length:1025},(_,i)=>id(i+2)),{id:doc,dom:''}]
  ]){
    const native=new DiaryNative(async path=>path.endsWith('Orders')?order:raw,document);
    await assert.rejects(native.body(doc,signal));
  }
});
test('统一全角、空白和标签包裹符，拒绝分隔符、无效层级、隐藏字符和过长建议',()=>{
  assert.equal(diaryLabel(' ＃ＡＩ  读书＃ '),'AI 读书');
  assert.equal(diaryLabel('#项目/周报'),'项目/周报');
  for(const label of ['','  ','#a#b#','C#','a，b','A,B','/a','a//b','a/','x\ny','x\u200by','<标签>','文'.repeat(33)]){
    assert.equal(diaryLabel(label),'',label);
  }
});

function fixture(t:TestContext){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(`create table blocks(id text primary key,root_id text,type text,content text);
    create virtual table blocks_fts using fts5(root_id unindexed,tag);
    create table spans(root_id text,block_id text,type text,content text);
    create index root_spans on spans(root_id);`);
  const add=(root:string,title:string,tag:string)=>{
    db.prepare('insert into blocks values (?,?,?,?)').run(root,root,'d',title);
    db.prepare('insert into blocks_fts values (?,?)').run(root,tag);
  };
  add(doc,'今天','#AI#');add(other,'旧项目','#AI# #O\'Reilly#');
  add(id(5),'仅子标签','#AI/模型#');add(id(6),'同一内联标签','#周报#');
  db.prepare("insert into spans values (?,?,'textmark tag',?)").run(doc,a,'周报');
  db.prepare("insert into spans values (?,?,'textmark tag',?)").run(other,b,'私有');
  const state={attrs:{id:doc,type:'doc',tags:'人工,AI'} as Record<string,string>,writes:[] as unknown[],sql:[] as string[],
    links:{backlinks:[{id:a,name:'引用'},{id:a,name:'重复'},{id:doc,name:'自身'}],backmentions:[{id:b,name:'提及'}]} as unknown,
    readonly:false,index:true};
  const native=new DiaryNative(async(path,body,s)=>{
    s.throwIfAborted();
    if(path==='/api/query/sql'){
      if(!state.index)throw Error('unsupported');
      const stmt=String(body.stmt);state.sql.push(stmt);
      assert.equal(body.mode,'readonly');assert.match(stmt,/ limit \d+$/i);
      return db.prepare(stmt).all();
    }
    assert.equal(body.id,doc);
    if(path==='/api/attr/getBlockAttrs')return {...state.attrs};
    if(path==='/api/attr/setBlockAttrs'){
      state.writes.push(body);
      if(!state.readonly)Object.assign(state.attrs,body.attrs);
      return null;
    }
    assert.equal(path,'/api/ref/getBacklink2');
    assert.equal(body.includeMentions,true);assert.equal(body.containChildren,true);
    return state.links;
  },document);
  return {state,native,add,db};
}
test('未启用模型也能独立读取反链、提及和精确同标签，只取有限结果',async t=>{
  const {native,add,state}=fixture(t);
  assert.deepEqual(await native.related(doc,signal),{
    tags:['人工','AI','周报'],backlinks:[{id:a,title:'引用'}],mentions:[{id:b,title:'提及'}],
    similar:[{id:other,title:'旧项目',tag:'AI'},{id:id(6),title:'同一内联标签',tag:'周报'}]
  });
  for(let i=10;i<40;i++)add(id(i),'相关'+i,'#AI#');
  assert.equal((await native.related(doc,signal)).similar?.length,6);
  assert.ok(state.sql.every(sql=>/root_id\s*=\s*'20261231000000-0000001'|tag match/i.test(sql)));
  assert.ok(state.sql.every(sql=>!/select \*|markdown|history/i.test(sql)));
});
test('空结果有别于不支持的能力，单项失败不伪造链接或吞掉可用标签',async t=>{
  const {native,state}=fixture(t);
  state.links={backlinks:[],backmentions:[{id:'bogus',name:'无效'}]};state.index=false;
  const data=await native.related(doc,signal);
  assert.deepEqual(data.backlinks,[]);assert.equal(data.mentions,undefined);
  assert.deepEqual(data.tags,['人工','AI']);assert.equal(data.similar,undefined);
  state.links=null;
  assert.equal((await native.related(doc,signal)).backlinks,undefined);
  await assert.rejects(native.append(doc,doc,['新标签'],signal,current));
  assert.equal(state.writes.length,0);
});
test('复用原生大小写和含引号的名称，去重，保留手工标签，仅写文档 tags 并读回确认',async t=>{
  const {native,state}=fixture(t);
  state.attrs.tags='人工,仍然保留！';
  let checked=false;
  const added=await native.append(doc,doc,['＃ａｉ＃','AI',"o'reilly",'人工','新标签','注入,逗号'],signal,async()=>{
    assert.equal(state.writes.length,0);checked=true;
    state.attrs.tags+=',手动新增';return true;
  });
  assert.ok(checked);assert.deepEqual(added,['AI',"O'Reilly",'新标签']);
  assert.deepEqual(state.writes,[{id:doc,attrs:{tags:"人工,仍然保留！,手动新增,AI,O'Reilly,新标签"}}]);
  assert.deepEqual(await native.append(doc,doc,['AI','新标签'],signal,current),[]);
  assert.equal(state.writes.length,1);
  assert.ok((await native.related(doc,signal)).tags?.includes("O'Reilly"));
});
test('禁止无效身份、直接写块、撤销授权和中断写入，识别只读内核静默失败',async t=>{
  const {native,state}=fixture(t);
  const bad="x' or 1=1 --";
  await assert.rejects(native.related(bad,signal));await assert.rejects(native.body(bad,signal));
  await assert.rejects(native.append(bad,bad,['项目'],signal,current));
  assert.equal(state.sql.length,0);
  await assert.rejects(native.append(doc,a,['项目'],signal,current),/块/);
  await assert.rejects(native.append(doc,doc,['项目'],signal,async()=>false));
  const cancel=new AbortController();
  await assert.rejects(native.append(doc,doc,['项目'],cancel.signal,async()=>{cancel.abort();return true;}));
  state.attrs.id=other;
  await assert.rejects(native.append(doc,doc,['项目'],signal,current));
  state.attrs.id=doc;state.attrs.type='p';
  await assert.rejects(native.append(doc,doc,['项目'],signal,current));
  assert.equal(state.writes.length,0);
  state.attrs.type='doc';state.readonly=true;
  await assert.rejects(native.append(doc,doc,['项目'],signal,current));
  assert.equal(state.writes.length,1);
});
test('高频建议不会挤掉其他建议的原生拼写，含引号的搜索仅按字面匹配',async t=>{
  const {native,add,state}=fixture(t);
  for(let i=10;i<90;i++)add(id(i),'常用'+i,'#AI#');
  add(id(100),'低频','#SiYuan#');
  assert.deepEqual(await native.append(doc,doc,['ai','siyuan'],signal,current),['SiYuan']);
  assert.equal(state.sql.length,1);
  state.attrs.tags='nope" OR "AI';
  assert.deepEqual((await native.related(doc,signal)).similar,[{id:id(6),title:'同一内联标签',tag:'周报'}]);
});

test('选择一个标签会独立检索，超过八个标签时也能定位',async t=>{
  const {native,add}=fixture(t);
  add(id(101),'第九个标签的文档','#排期# #跟进#');
  assert.deepEqual(await native.forTag(doc,'跟进',signal),[{id:id(101),title:'第九个标签的文档',tag:'跟进'}]);
  await assert.rejects(native.forTag(doc,'a,非法',signal));
});

test('关联索引保留原生次序、区分提及并去重，不提前查询同标签',async t=>{
  const {native,state}=fixture(t);
  const records=Array.from({length:31},(_,i)=>({id:id(i+10),name:'文档'+i}));
  state.links={backlinks:[{id:doc,name:'日记'},...records,...records],backmentions:[...records].reverse()};
  const data=await native.related(doc,signal,'index');
  assert.deepEqual(data.backlinks?.map(r=>r.id),records.map(r=>r.id));
  assert.deepEqual(data.mentions?.map(r=>r.id),records.map(r=>r.id).reverse());
  assert.equal(data.similar,undefined);
  assert.equal(state.sql.length,1);
  assert.match(state.sql[0],/from spans/i);
  assert.equal((await native.related(doc,signal)).backlinks?.length,6);
});

test('同标签按根文档去重后分页，排除子标签和自身，支持在所有页按文档名查找',async t=>{
  const {native,add,state,db}=fixture(t);
  for(let n=10;n<=30;n++){
    add(id(n),'排期'+n,'#周报# #AI#');
    for(let i=0;i<10;i++)db.prepare('insert into blocks_fts values (?,?)').run(id(n),'#ai#');
  }
  add(id(31),"O'Reilly 100%_《原文》",'#AI#');
  add(id(32),"O'Reilly 10020《原文》",'#AI#');
  add(id(33),'低频文档','#目标#');
  const many=['AI','周报',...Array.from({length:33},(_,i)=>'未使用'+i),'目标'];
  const ids:string[]=[];
  let after='';
  for(let i=0;i<5;i++){
    const page=await native.forTag(doc,many,signal,{after,search:'',limit:13});
    const rows=page.slice(0,12);
    ids.push(...rows.map(row=>row.id));
    if(page.length<13)break;
    after=rows.at(-1)!.id;
  }
  assert.deepEqual(ids,[other,id(6),...Array.from({length:24},(_,i)=>id(i+10))]);
  const search=(term:string)=>native.forTag(doc,many,signal,{after:'',search:term,limit:13});
  assert.deepEqual((await search("o'REILLY 100%_")).map(r=>r.id),[id(31)]);
  assert.deepEqual(await search("' or 1=1 --"),[]);
  assert.deepEqual(await search('仅子标签'),[]);
  assert.deepEqual(await search('AI'),[],'不把标签名误当作文档名');
  assert.ok(state.sql.every(sql=>/tag match/i.test(sql)&&/limit 13$/i.test(sql)&&!/markdown|select \*/i.test(sql)));
  await assert.rejects(native.forTag(doc,many,signal,{after:"' or 1",search:'',limit:13}));
  await assert.rejects(native.forTag(doc,many,signal,{after:'',search:'',limit:1e9}));
});
