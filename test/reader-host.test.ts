import test from 'node:test';
import assert from 'node:assert/strict';
import { SiYuanReaderHost, supportsReaderVersion } from '../src/reader/host.ts';

const source='20261114090000-source1',child='20261114090000-child01',box='20261114090000-box0001';
const root=(id:string,path=`/${id}.sy`)=>({id,root_id:id,box,path,type:'d'});
const ok=(data:unknown)=>new Response(JSON.stringify({code:0,msg:'',data,limit:0,truncated:false}),{headers:{'Content-Type':'application/json'}});
function requests(change?:(path:string,body:Record<string,unknown>)=>Response|undefined):typeof fetch {
  return (async(input,init)=>{
    const path=String(input),body=JSON.parse(String(init?.body??'{}')) as Record<string,unknown>;
    const changed=change?.(path,body);if(changed)return changed;
    if(path==='/api/system/version')return ok('3.8.10');
    if(path==='/api/sqlite/flushTransaction')return ok(null);
    if(path==='/api/query/sql')return ok([root(source)]);
    if(path==='/api/block/getBlockInfo')return ok({rootID:body.id,box,path:`/${body.id}.sy`});
    if(path==='/api/attr/getBlockAttrs')return ok({id:body.id,type:'doc'});
    if(path==='/api/attr/batchGetBlockAttrs')return ok(Object.fromEntries((body.ids as string[]).map(id=>[id,{id,type:'doc'}])));
    throw Error('Unexpected request '+path);
  }) as typeof fetch;
}

test('Reader version floor is independent of older plugin support',()=>{
  for(const v of ['3.8.10','3.8.11','3.9.0','4.0.0'])assert.equal(supportsReaderVersion(v),true,v);
  for(const v of ['3.8.4','3.8.9','3.7.99','3.8.10-dev','latest','','3.8','3.8.10.1'])assert.equal(supportsReaderVersion(v),false,v);
});
test('native identity is checked by root ID, notebook, path and root attributes',async()=>{
  const actual=await new SiYuanReaderHost(requests()).readDocument(source);
  assert.deepEqual(actual,{id:source,notebookId:box,path:`/${source}.sy`,attrs:{id:source,type:'doc'}});
});
test('only a checked empty index result reports an absent document',async()=>{
  assert.equal(await new SiYuanReaderHost(requests((p)=>p==='/api/query/sql'?ok([]):undefined)).readDocument(source),null);
  await assert.rejects(new SiYuanReaderHost(requests((p)=>p==='/api/query/sql'?ok(null):undefined)).readDocument(source));
});
test('native error, bad HTTP and malformed envelope never become empty inventory',async()=>{
  for(const response of [new Response('{}',{status:503}),ok({not:'rows'}),new Response(JSON.stringify({code:-1,msg:'index unavailable',data:[]})),new Response(JSON.stringify({data:[]}))]){
    await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?response:undefined)).findRoleDocuments(source));
  }
});
test('index flush failure is not treated as an empty index',async()=>{
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/sqlite/flushTransaction'?new Response(JSON.stringify({code:-1,data:null})):undefined)).findRoleDocuments(source));
});
test('body block and inconsistent native root proof are rejected',async()=>{
  for(const row of [{...root(source),type:'p'}, {...root(source),root_id:child}, {...root(source),path:`/${child}.sy`}]){
    await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?ok([row]):undefined)).readDocument(source));
  }
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/block/getBlockInfo'?ok({rootID:child,box,path:`/${source}.sy`}):undefined)).readDocument(source));
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/attr/getBlockAttrs'?ok({id:child,type:'doc'}):undefined)).readDocument(source));
});
test('invalid IDs never reach native APIs',async()=>{
  const host=new SiYuanReaderHost((async()=>{assert.fail('must not send invalid IDs');}) as typeof fetch);
  for(const id of ["x' or 1=1 --",'../assets/file','not-a-document'])await assert.rejects(host.readDocument(id));
});
test('a saturated role query is refused instead of silently truncated',async()=>{
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?ok(Array(201).fill(root(source))):undefined)).findRoleDocuments(source));
});
test('SQL completeness metadata must prove an untruncated native result',async()=>{
  for(const metadata of [
    {limit:2,truncated:true},
    {limit:0},
    {truncated:false},
    {limit:-1,truncated:false},
    {limit:'2',truncated:false},
    {limit:0,truncated:'false'},
  ]){
    const host=new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?new Response(JSON.stringify({code:0,data:[root(source)],...metadata})):undefined));
    await assert.rejects(host.findRoleDocuments(source));
  }
  const truncatedEmpty=new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?new Response(JSON.stringify({code:0,data:[],limit:1,truncated:true})):undefined));
  await assert.rejects(truncatedEmpty.readDocument(source));
});
test('duplicate candidate IDs are refused',async()=>{
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/query/sql'?ok([root(source),root(source)]):undefined)).findRoleDocuments(source));
});
test('native direct documents use the verified parent path and require a direct child',async()=>{
  const host=new SiYuanReaderHost(requests((p,b)=>{
    if(p==='/api/filetree/listDocsByPath'){
      assert.equal(b.path,`/${source}.sy`);assert.equal(b.notebook,box);assert.equal(b.showHidden,true);
      return ok({box,path:`/${source}.sy`,files:[{id:child,name:'renamed'}]});
    }
    if(p==='/api/query/sql')return ok([String(b.stmt).includes(child)?root(child,`/${source}/${child}.sy`):root(source)]);
    if(p==='/api/block/getBlockInfo'&&b.id===child)return ok({rootID:child,box,path:`/${source}/${child}.sy`});
  }));
  assert.equal((await host.listDirectDocuments(source))[0]?.id,child);
});
test('partial direct-document enumeration and index/native races do not return success',async()=>{
  await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/filetree/listDocsByPath'?ok({box,path:`/${source}.sy`,files:[{id:child}]}):undefined)).listDirectDocuments(source));
});
test('even an empty child list must identify the verified native parent',async()=>{
  for(const result of [
    {files:[]},
    {box:child,path:`/${source}.sy`,files:[]},
    {box,path:`/${child}.sy`,files:[]},
  ])await assert.rejects(new SiYuanReaderHost(requests(p=>p==='/api/filetree/listDocsByPath'?ok(result):undefined)).listDirectDocuments(source));
  assert.deepEqual(await new SiYuanReaderHost(requests(p=>p==='/api/filetree/listDocsByPath'?ok({box,path:`/${source}.sy`,files:[]}):undefined)).listDirectDocuments(source),[]);
});
test('a stalled transport settles at the read deadline',async()=>{
  await assert.rejects(new SiYuanReaderHost((()=>new Promise(()=>{})) as typeof fetch,{timeoutMs:20}).version(),/超时|读取/);
});

test('source role inspection can reopen a source with more than 200 independent saved maps',async()=>{
  const ids=Array.from({length:205},(_,i)=>'20261120000000-'+String(i+1).padStart(7,'0'));
  const query=requests((p,b)=>{
    if(p!=='/api/query/sql')return;
    const sql=String(b.stmt),last=sql.match(/b\.id\s*>\s*'([^']*)'/)?.[1]??'',limit=Number(sql.match(/limit (\d+)$/)?.[1]);
    return ok(ids.filter(id=>id>last).slice(0,limit).map(id=>root(id)));
  });
  assert.deepEqual((await new SiYuanReaderHost(query).findRoleDocuments(source)).map(d=>d.id),ids);
});

test('the read-only opening index rejects moved, duplicate and cross-root payloads and foreign anchors',async()=>{
 const {openingIndex,checkAnchor}=await import('../src/reader/opening-index.ts');
 const {READER_ATTRS:A}=await import('../src/reader/types.ts');
 const payload='20261114090000-proof01';
 const make=()=>({...root(child),proof:payload,owner:child,parent:child,location:'/'+child+'.sy',notebook:box,kind:'c',body:'example'});
 let rows:any[]=[root(source),make()];
 const api=async(p:string)=>p.endsWith('/sql')?rows:p.endsWith('batchGetBlockAttrs')?{
  [child]:{id:child,type:'doc',[A.role]:'reader-workspace',[A.payloadBlock]:payload},
  [source]:{id:source,type:'doc'},[payload]:{id:payload,'custom-hermes-reader-payload':'reader-workspace-v1'}
 }:null;
 const kernel={call:api,read:{version:async()=>'3.8.10'}} as any;
 rows[0].anchor0=source;
 const index=await openingIndex(kernel,source,child,[payload]);
 assert.equal(index?.anchorRoots.get(payload),source);
 await assert.rejects(openingIndex(kernel,source,child,["' invalid"]));
 assert.equal(index?.payloads.get(child),'example');
 for(const bad of [{owner:source},{location:'/'+source+'.sy'},{parent:source},{kind:'p'},{proof:source},{root_id:source},{path:'/'+source+'.sy'}]){
   rows=[root(source),{...make(),...bad}];await assert.rejects(openingIndex(kernel,source,child));
 }
 rows=[root(source),make(),make()];await assert.rejects(openingIndex(kernel,source,child));
 rows=[{id:payload,root_id:child}];await checkAnchor(kernel,child,payload);
 await assert.rejects(checkAnchor(kernel,source,payload));
});

test('a creation checks the planned ID and its parent with one fresh query, verifying the selected native root',async()=>{
  for(const exists of [false,true]){
    const paths:string[]=[];
    const host=new SiYuanReaderHost(requests((path,body)=>{
      paths.push(path);
      if(path==='/api/query/sql'){
        const stmt=String(body.stmt);
        assert.ok(stmt.includes(source)&&stmt.includes(child));
        return ok(exists?[root(source),root(child)]:[root(source)]);
      }
      if(path.endsWith('getBlockInfo')||path.endsWith('getBlockAttrs'))assert.equal(body.id,exists?child:source);
    }));
    assert.equal((await host.readCreationTarget(child,source)).id,exists?child:source);
    assert.deepEqual(paths,['/api/sqlite/flushTransaction','/api/query/sql','/api/block/getBlockInfo','/api/attr/getBlockAttrs']);
  }
});

test('missing, foreign, duplicate, truncated or inconsistent creation rows cannot authorize a create',async()=>{
  for(const rows of [[],[root(box)],[root(child),root(box)],[root(source),root(source)],[root(source),{...root(child),type:'p'}]]){
    await assert.rejects(new SiYuanReaderHost(requests(p=>p.endsWith('/sql')?ok(rows):undefined)).readCreationTarget(child,source));
  }
  await assert.rejects(new SiYuanReaderHost(requests(p=>p.endsWith('/sql')?
    new Response(JSON.stringify({code:0,data:[root(source)],truncated:true,limit:1})):undefined)).readCreationTarget(child,source));
  await assert.rejects(new SiYuanReaderHost(requests(p=>p.endsWith('/getBlockInfo')?ok({rootID:child,box,path:'/'+child+'.sy'}):undefined)).readCreationTarget(child,source));
  const invalid=new SiYuanReaderHost(async()=>assert.fail('invalid document pair reached the kernel'));
  for(const [a,b] of [[source,source],[source,"bad'"],['bad',source]])await assert.rejects(invalid.readCreationTarget(a,b));
});

test('role attribute batches still require native path checks and complete, correctly keyed document identities',async()=>{
  const attrs={[source]:{id:source,type:'doc'},[child]:{id:child,type:'doc'}};
  const read=async(batch:unknown,badPath=false)=>{
    const checked:string[]=[];
    const host=new SiYuanReaderHost(requests((path,body)=>{
      if(path.endsWith('/sql'))return ok([root(child),root(source)]);
      if(path.endsWith('/getBlockInfo')){
        checked.push(String(body.id));
        if(badPath&&body.id===source)return ok({rootID:source,box,path:'/'+child+'.sy'});
      }
      if(path.endsWith('/getBlockAttrs'))assert.fail('unexpected single read');
      if(path.endsWith('/batchGetBlockAttrs'))return ok(batch);
    }));
    const docs=await host.findRoleDocuments(box);
    assert.deepEqual(checked,[child,source]);
    return docs.map(doc=>doc.attrs.id);
  };
  assert.deepEqual(await read(attrs),[child,source]);
  await assert.rejects(read(attrs,true));
  for(const bad of [null,[],{}, {[source]:attrs[source]}, {...attrs,[box]:{}},
    {...attrs,[child]:attrs[source]}, {...attrs,[child]:{id:child,type:'p'}}, {...attrs,[child]:{...attrs[child],title:1}}]){
    await assert.rejects(read(bad));
  }
});

test('only an oversized aggregate can split into smaller verified reads within the original response budget',async()=>{
  for(const response of [
    new Response('{}',{headers:{'content-length':String(2*1024*1024+1)}}),
    new Response(' '.repeat(2*1024*1024+1)),
  ]){
    const singles:string[]=[];
    const host=new SiYuanReaderHost(requests((path,body)=>{
      if(path.endsWith('/batchGetBlockAttrs'))return response;
      if(path.endsWith('/getBlockAttrs'))singles.push(String(body.id));
    }));
    assert.equal((await host.readDocumentAttrs([source,child]))[child].id,child);
    assert.deepEqual(singles,[source,child]);
  }
  const bad=new SiYuanReaderHost(requests(p=>p.endsWith('/getBlockAttrs')?new Response(' '.repeat(2*1024*1024+1)):undefined));
  await assert.rejects(bad.readDocumentAttrs([source]),/上限/);
});
