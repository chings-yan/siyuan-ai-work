import assert from 'node:assert/strict';
import test from 'node:test';
import { dockModelChatContext, linkedModelChatNotes } from '../src/model-chat/materials.ts';
import type { CatalogMaterial } from '../src/work/materials.ts';
import type { CatalogDocument } from '../src/work/catalog.ts';
import type { ReaderWorkScope } from '../src/reader/work-context.ts';

const work = '20261203000000-work001', article = '20261203000000-article', external = '20261203000000-other01';
const note = '20261203000000-note001', linked = '20261203000000-linked1', pdf = '20261203000000-pdf0001';
const titles: Record<string, string> = { [work]: '合成工作区', [article]: '合成附录', [external]: '外部资料', [note]: '本地笔记', [linked]: '其他阅读页笔记', [pdf]: 'PDF 原件' };
function fixture() {
  const state = { current: true, supported: true, rootsMatch: true, canonicalWork: work, materialIssues: [] as string[],
    scopeIssues: [] as string[], title: titles[article], body: '第一行\n[普通引用](https://example.invalid)\n{: id="合成块属性" }',
    attrs: {} as Record<string, string>, linked: new Set([linked]), original: true };
  const reads: string[] = [], checks: string[] = [];
  const context = {
    load: async (id: string, opts?: {tasks?:boolean}): Promise<ReaderWorkScope> => {
      assert.equal(id, work); assert.deepEqual(opts, {tasks:false});
      return { work: { id:state.canonicalWork, title:titles[work], status:'active', goal:'' }, tasks: [], issues:state.scopeIssues,
        materials:Object.entries(titles).map(([id, title]) => ({documentId:id, title:id===article?state.title:title,
          kind:id===work?'root':id===external?'reference':'child',taskIds:[]})) };
    },
  };
  const deps = {
    workContext: context,
    materials: {list:async (id:string, docs:readonly CatalogDocument[]) => {
      assert.equal(id,work);
      assert.equal(docs.some(d=>d.id===external),false);
      const originals:CatalogMaterial[]=docs.map(d=>({...d,workId:work,category:d.id===article?'appendix':'document',classifiable:true}));
      originals.push({...originals.find(x=>x.id===note)!,category:'note',sourceState:'excluded',derived:{role:'reader-notes',sourceDocumentId:article,sourceTitle:state.title,linked:true}});
      const attachment:CatalogMaterial={...originals.find(x=>x.id===pdf)!,id:'20261203000000-attach1',category:'pdf',sourceState:'excluded',derived:{
        role:'reader-pdf',sourceDocumentId:pdf,sourceTitle:titles[pdf],pdf:{assetPath:'assets/synthetic.pdf',primary:true}}};
      originals.push(attachment);
      return {items:originals,issues:state.materialIssues};
    }},
    host: {getDocumentRoot:async(id:string)=>state.rootsMatch?id:null,getDocumentTitle:async(id:string)=>id===article?state.title:titles[id],
      getAttrs:async(id:string)=>({id,type:'doc',...state.attrs})},
    article: {capture:async()=>{throw Error('fixture has an inert article link');},revalidate:async (owner:string,id:string)=>{
      checks.push(id); if(owner!==work||!state.original)throw Error('原文归属不符');
    }},
    linkedReaderNotes:async(ids:readonly string[])=>new Set(ids.filter(id=>state.linked.has(id))),
    canInspectReader:()=>state.supported,
    readNativeText:async(id:string)=>{reads.push(id);return state.body;},
  };
  return {state,reads,checks,deps,work:()=>dockModelChatContext({kind:'work',id:work},()=>state.current,deps),
    document:()=>dockModelChatContext({kind:'document',id:article},()=>state.current,deps)};
}

test('question-only verifies the original workspace/document without reading or sending material',async()=>{
  const f=fixture();
  for(const mount of [f.work(),f.document()]){
    assert.equal(mount.shares.some(s=>s.id==='none'||s.id==='question'),false);
    const ctx=await mount.prepare('none');assert.equal(ctx.sourceDocumentId,null);
    assert.equal(ctx.text,'');assert.equal(ctx.tools,undefined);
    await ctx.revalidate!();
  }
  assert.deepEqual(f.reads,[]);
  f.state.canonicalWork=external;
  await assert.rejects(f.work().prepare('none'));
  f.state.rootsMatch=false;
  await assert.rejects(f.document().prepare('none'));
});

test('material lookup only exposes verified internal original documents and appendices, and only reads an offered member',async()=>{
  const f=fixture(),mount=f.work();
  assert.deepEqual(mount.shares.map(s=>s.id),['work-materials']);
  const ctx=await mount.prepare('work-materials'),tools=ctx.tools!;
  assert.equal(ctx.sourceDocumentId,null);
  await assert.rejects(tools.read(article));
  assert.deepEqual(await tools.search(''),[{id:work,title:titles[work]},{id:article,title:titles[article]}]);
  assert.deepEqual(await tools.search('附录'),[{id:article,title:titles[article]}]);
  for(const id of [note,linked,pdf,external,'20261203000000-attach1','../file'])await assert.rejects(tools.read(id));
  assert.deepEqual(f.reads,[]);
  const read=await tools.read(article);
  assert.equal(read.id,article);assert.equal(read.title,titles[article]);assert.match(read.text,/普通引用/);assert.doesNotMatch(read.text,/合成块属性/);
  await ctx.revalidate!();
  assert.ok(f.reads.length>=2);assert.deepEqual(new Set(f.reads),new Set([article]));assert.ok(f.checks.includes(article));
  f.state.body='资料已被编辑';await assert.rejects(ctx.revalidate!());
});

test('reclassification, unresolved role bindings, changed Work and navigation stop further material use',async()=>{
  const f=fixture();
  const ctx=await f.work().prepare('work-materials');await ctx.tools!.search('附录');
  f.state.linked.add(article);
  await assert.rejects(ctx.tools!.read(article));await assert.rejects(ctx.revalidate!());
  f.state.linked.delete(article);f.state.original=false;
  await assert.rejects(ctx.tools!.read(article));assert.deepEqual(f.reads,[]);
  f.state.original=true;f.state.materialIssues=['笔记绑定待核对'];
  await assert.rejects(f.work().prepare('work-materials'));
  f.state.materialIssues=[];f.state.scopeIssues=['资料已移动'];
  await assert.rejects(f.work().prepare('work-materials'));
  f.state.scopeIssues=[];f.state.supported=false;
  await assert.rejects(f.work().prepare('work-materials'));
  f.state.supported=true;f.state.current=false;
  await assert.rejects(ctx.tools!.search(''));
});

test('a private note binding created while a previous result is being revalidated stops the next model step',async()=>{
  const f=fixture(), ctx=await f.work().prepare('work-materials');
  await ctx.tools!.search('附录');await ctx.tools!.read(article);
  f.deps.readNativeText=async()=>{f.state.linked.add(article);return f.state.body;};
  await assert.rejects(ctx.revalidate!());
});

test('standalone document sharing captures bounded original body and title twice and refuses changing or managed roots',async()=>{
  const f=fixture();
  const mount=f.document();assert.deepEqual(mount.shares.map(s=>s.id),['document']);
  const ctx=await mount.prepare('document');
  assert.equal(ctx.sourceDocumentId,article);assert.match(ctx.text,/第一行/);assert.match(ctx.text,/普通引用/);
  assert.equal(ctx.tools,undefined);assert.deepEqual(new Set(f.reads),new Set([article]));
  await ctx.revalidate!();f.state.title='已更名';await assert.rejects(ctx.revalidate!());f.state.title=titles[article];
  const invalidAttrs:Record<string,string>[]=[{'custom-hermes-reader-role':'reader-notes'},{'custom-hermes-reader-pdf-primary':article},
    {'custom-hermes-reader-payload-block-id':article},{id:external}];
  for(const attrs of invalidAttrs){
    f.state.attrs=attrs;
    const count=f.reads.length;await assert.rejects(mount.prepare('document'));assert.equal(f.reads.length,count);
  }
  f.state.attrs={};f.state.body='x'.repeat(60001);await assert.rejects(mount.prepare('document'));
  let i=0;f.deps.readNativeText=async()=>String(++i);await assert.rejects(mount.prepare('document'));
  await assert.rejects(mount.prepare('work-materials'));
});

test('native reverse lookup returns only supplied candidate IDs and rejects unverified rows before disclosing titles',async()=>{
  const calls:{path:string;body:Record<string,unknown>}[]=[];
  const call=async(path:string,body:Record<string,unknown>)=>{
    calls.push({path,body});return path==='/api/query/sql'?[{id:linked}]:null;
  };
  assert.deepEqual(await linkedModelChatNotes(call,[article,linked]),new Set([linked]));
  assert.deepEqual(calls.map(c=>c.path),['/api/sqlite/flushTransaction','/api/query/sql']);
  const query=String(calls.at(-1)!.body.stmt);assert.match(query,/custom-hermes-reader-linked-notes-id/);assert.ok(query.includes(article)&&query.includes(linked));
  await assert.rejects(linkedModelChatNotes(call,[article]));
  const count=calls.length;await assert.rejects(linkedModelChatNotes(call,["' OR '1'='1"]));assert.equal(calls.length,count);
});
