import test from 'node:test';
import assert from 'node:assert/strict';
import { ReaderWorkContext } from '../src/reader/work-context.ts';
import { WorkStore } from '../src/work/store.ts';
import { WorkService, type WorkHost } from '../src/work/service.ts';
import { DocumentTaskLinks } from '../src/task/document-links.ts';

const W='20261119000000-work001',C='20261119000000-child01',X='20261119000000-extern1',N='20261119000000-notes01',F='20261119000000-fold001',H='20261119000000-hidden1';
function fixture(taskIntegration = true){
 const data=new Map<string,unknown>([['work-formal-v2',{schema:2,works:[W],chats:[],tasks:[{workId:W,taskId:'task-1',connectionId:'siyuan-native-local'}],pins:{}}],['ai-work-document-task-links-v1',{schema:1,links:[{documentId:X,taskId:'task-1',connectionId:'siyuan-native-local'}]}]]);
 const storage={loadData:async(k:string)=>structuredClone(data.get(k)),saveData:async(k:string,v:unknown)=>{data.set(k,structuredClone(v));}};
 const attrs=new Map<string,Record<string,string>>([[W,{'custom-ai-work-v0':'1','custom-ai-work-status':'active'}],[C,{}],[X,{}],[F,{'custom-hermes-reader-role':'reader-container'}],[N,{'custom-hermes-reader-role':'reader-notes'}],[H,{}]]);
 const paths=new Map([[W,`/${W}.sy`],[C,`/${W}/${C}.sy`],[X,`/${X}.sy`],[F,`/${W}/${F}.sy`],[N,`/${W}/${F}/${N}.sy`],[H,`/${W}/${F}/${H}.sy`]]);
 const titles=new Map([[W,'合成研究'],[C,'内部文档'],[X,'外部文档'],[F,'管理目录'],[N,'私有阅读笔记'],[H,'管理目录的普通子页']]);
 let references:string[]=[X,C];let writes=0;
 const host:WorkHost&{listDescendantDocuments(id:string):Promise<string[]>}={
  getAttrs:async id=>attrs.get(id)??{},setAttrs:async(id,a)=>{attrs.set(id,a);},getChildren:async()=>references.map((_,i)=>'reference-'+i),
  getBlockMarkdown:async()=>'',prependMarkdown:async()=>{throw Error('unexpected prepend');},
  appendMarkdown:async(_id,md)=>{writes++;const id=/custom-ai-work-document-id="([^"]+)"/.exec(md)?.[1];assert.ok(id);references.push(id);},
  getDocumentPath:async id=>paths.get(id)??null,getDocumentTitle:async id=>titles.get(id)??'',listDescendantDocuments:async()=>[C,F,N,H]
 };
 const getAttrs=host.getAttrs;host.getAttrs=async id=>id.startsWith('reference-')?{'custom-ai-work-role':'external-ref','custom-ai-work-document-id':references[Number(id.slice(10))]}:getAttrs(id);
 const store=new WorkStore(storage),service=new WorkService(host,store),taskLinks=new DocumentTaskLinks(storage);
 const taskReader={getTask:async(id:string)=>({kind:'found' as const,value:{id,title:'完成综述',documentId:C,projectId:null,completed:false,createdAt:'2026-11-19T00:00:00Z'}})};
 const context=new ReaderWorkContext({store,service,host,taskLinks,taskReader,taskIntegration});
 return {context,attrs,paths,titles,host,store,service,taskReader,taskLinks,data,get writes(){return writes;},clearReferences:()=>{references=[];}};
}
test('Work materials preserve ownership order, de-duplicate references and exclude Reader role subtrees',async()=>{
 const h=fixture(),scope=await h.context.load(W,{tasks:true});
 assert.deepEqual(scope.materials.map(m=>[m.documentId,m.kind]),[[W,'root'],[C,'child'],[X,'reference']]);
 assert.deepEqual(scope.materials.map(m=>m.taskIds),[[],['task-1'],['task-1']]);
 assert.equal(scope.work.title,'合成研究');assert.equal(scope.tasks[0].title,'完成综述');assert.equal(h.writes,0);
 const list=await h.context.list();assert.equal(list[0].internalCount,2);assert.equal(list[0].referenceCount,1);assert.equal(list[0].taskCount,1);
});
test('a revoked reference and a moved child cannot be selected from stale results',async()=>{
 const h=fixture();await h.context.assertSource(W,X);h.clearReferences();await assert.rejects(h.context.assertSource(W,X),/不属于/);
 h.paths.set(C,`/${C}.sy`);await assert.rejects(h.context.assertSource(W,C),/归属|目录|不属于/);assert.equal(h.writes,0);
});
test('a native enumeration failure is not an empty scope or permission to use all documents',async()=>{
 const h=fixture();h.host.listDescendantDocuments=async()=>{throw Error('native inventory unavailable');};
 await assert.rejects(h.context.load(W),/native inventory unavailable/);
 const rows=await h.context.list();assert.match(rows[0].error!,/native inventory unavailable/);assert.equal(rows[0].internalCount,null);
});
test('task lookup unavailable does not disable Work reading or invent an empty task',async()=>{
 const h=fixture();h.taskReader.getTask=async()=>{throw Error('tasks offline');};const scope=await h.context.load(W,{tasks:true});
 assert.equal(scope.materials.length,3);assert.equal(scope.tasks[0].available,false);assert.match(scope.issues.join(' '),/tasks offline/);
});
test('reference rejects unmarked Reader descendants before writing, including external ancestors',async()=>{
 const h=fixture();h.clearReferences();await assert.rejects(h.context.reference(W,H,()=>true),/Reader|阅读笔记/);assert.equal(h.writes,0);
 h.paths.set(H,`/${F}/${H}.sy`);h.host.listDescendantDocuments=async()=>[C];
 await assert.rejects(h.context.reference(W,H,()=>true),/Reader|阅读笔记/);assert.equal(h.writes,0);
});
test('a confirmed missing external document does not disable surviving Work materials',async()=>{
 const h=fixture();h.paths.delete(X);const scope=await h.context.load(W);
 assert.deepEqual(scope.materials.map(x=>x.documentId),[W,C]);assert.ok(scope.issues.length);await h.context.assertSource(W,C);
});
test('membership checks never wait on optional task MCP calls',async()=>{
 const h=fixture();let calls=0;h.taskReader.getTask=async()=>{calls++;throw Error('must not be requested for membership');};
 await h.context.assertSource(W,C);assert.equal(calls,0);
});
test('global reference requires a current explicit action and refuses Reader documents',async()=>{
 const h=fixture();h.clearReferences();await h.context.reference(W,X,()=>true);assert.equal(h.writes,1);
 await h.context.reference(W,X,()=>true);assert.equal(h.writes,1);
 await assert.rejects(h.context.reference(W,N,()=>true),/阅读笔记|Reader/);
 await assert.rejects(h.context.reference(W,X,()=>false),/变化|过期/);assert.equal(h.writes,1);
});
test('reference validates the same Work after suspended reads before writing',async()=>{
 const h=fixture();h.clearReferences();let current=true;const title=h.host.getDocumentTitle;
 h.host.getDocumentTitle=async id=>{if(id===X)current=false;return title(id);};
 await assert.rejects(h.context.reference(W,X,()=>current),/变化|过期/);assert.equal(h.writes,0);
});

test('review membership opens only the requested article and its verified Work, without material or task hydration',async()=>{
 const h=fixture(),titles:string[]=[];let references=0;
 const getTitle=h.host.getDocumentTitle,external=h.service.listExternalDocuments.bind(h.service);
 h.host.getDocumentTitle=async id=>{titles.push(id);return getTitle(id);};
 h.service.listExternalDocuments=async id=>{references++;return external(id);};
 for(const [source,kind] of [[W,'root'],[C,'child'],[X,'reference']] as const){
  titles.length=0;const before=references;
  assert.equal((await h.context.assertReviewSource(W,source)).kind,kind);
  assert.ok(titles.every(id=>id===W||id===source));
  assert.equal(references-before,kind==='reference'?1:0);
 }
});
test('a single-article review still requires its live Work relationship and rejects Reader-managed ancestors',async()=>{
 const h=fixture();
 for(const source of [N,H])await assert.rejects(h.context.assertReviewSource(W,source),/不属于|Reader/);
 h.paths.set(C,'/'+W+'/'+X+'.sy');
 await assert.rejects(h.context.assertReviewSource(W,C),/身份|不属于/);
 h.paths.set(C,'/'+C+'.sy');
 await assert.rejects(h.context.assertReviewSource(W,C),/不属于/);
 h.clearReferences();await assert.rejects(h.context.assertReviewSource(W,X),/不属于/);
 h.host.listDescendantDocuments=async()=>{throw Error('目录不可核验');};
 await assert.rejects(h.context.assertReviewSource(W,C),/目录不可核验/);
 assert.equal(h.writes,0);
});

test('a Reader with task integration disabled lists all materials and leaves historical task links alone',async()=>{
 const h=fixture(false),initial=structuredClone(h.data),calls:string[]=[];
 h.taskReader.getTask=async()=>{calls.push('native');throw Error('unexpected task lookup');};
 h.taskLinks.list=async()=>{calls.push('document links');throw Error('unexpected link lookup');};
 h.store.listTasks=async()=>{calls.push('formal links');throw Error('unexpected task inventory');};
 const scope=await h.context.load(W,{tasks:true}),list=await h.context.list();
 assert.equal(h.context.taskIntegration,false);
 assert.deepEqual(scope.materials.map(m=>[m.documentId,m.kind]),[[W,'root'],[C,'child'],[X,'reference']]);
 assert.deepEqual(scope.tasks,[]);assert.deepEqual(scope.issues,[]);assert.equal(list[0].taskCount,null);
 assert.deepEqual(calls,[]);assert.deepEqual(h.data,initial);
});

test('the native selected path checks one pair of roots, including revoked references and notebook moves',async()=>{
 const h=fixture(),rows=new Map([[W,{path:'/'+W+'.sy',box:N}],[C,{path:'/'+W+'/'+C+'.sy',box:N}],[X,{path:'/'+X+'.sy',box:F}]]);
 const ctx=new ReaderWorkContext({...h,readablePaths:async ids=>new Map(ids.map(id=>[id,rows.get(id)!]))});
 h.host.listDescendantDocuments=async()=>{throw Error('should not enumerate all chapters');};
 assert.equal((await ctx.assertReviewSource(W,C)).kind,'child');
 assert.equal((await ctx.assertReviewSource(W,X)).kind,'reference');
 h.clearReferences();await assert.rejects(ctx.assertReviewSource(W,X));
 rows.get(C)!.box=F;await assert.rejects(ctx.assertReviewSource(W,C));
 rows.delete(W);await assert.rejects(ctx.assertReviewSource(W,C));
});

test('selected reading uses the titles from the verified index pass and refreshes them on the next pass',async()=>{
 const h=fixture();
 let title='最新原文',count=0;
 const ctx=new ReaderWorkContext({...h,readablePaths:async()=>{
  count++;
  return new Map([[W,{path:'/'+W+'.sy',box:N,title:'当前工作区'}],[C,{path:'/'+W+'/'+C+'.sy',box:N,title}]]);
 }});
 h.host.getDocumentTitle=async()=>assert.fail('redundant title lookup');
 const scope=await ctx.loadSelection(W,C);
 assert.equal(scope.work.title,'当前工作区');
 assert.equal(scope.materials[0].title,title);
 title='改名后的原文';
 assert.equal((await ctx.assertReviewSource(W,C)).title,title);
 title='';
 await assert.rejects(ctx.loadSelection(W,C),/变化/);
 assert.equal(count,3);
});
