import test from 'node:test';
import assert from 'node:assert/strict';
import {ReaderAiContext} from '../src/reader/ai-context.ts';
import type {ReaderKernelPort} from '../src/reader/kernel.ts';
const W='20261120000000-work001',S='20261120000000-source1',N='20261120000000-notes01';
function fixture(){let text='# 合成资料\n\n原文事实。\n{: id="20261120000000-block01" updated="20261120120000"}\n';let available=true,reads=0;const calls:string[]=[];
 const context={assertSource:async(_w:string,id:string)=>{if(!available||id!==S)throw Error('资料不属于工作区');return {documentId:S,title:'合成资料',kind:'child' as const,taskIds:[]};}};
 const kernel={call:async(path:string,body:any)=>{calls.push(path);assert.equal(body.id,S);reads++;return {id:S,kramdown:text};},read:{readDocument:async(id:string)=>({id,notebookId:W,path:`/${W}/${id}.sy`,attrs:{}})}} as unknown as ReaderKernelPort;
 return {context,kernel,calls,get reads(){return reads;},set text(v:string){text=v;},set available(v:boolean){available=v;},capture:()=>new ReaderAiContext(context,kernel).capture(W,S,'document')};
}
test('native context reads only the explicitly selected source, strips IAL, and hashes full text',async()=>{const f=fixture();const c=await f.capture();assert.equal(c.documentId,S);assert.match(c.text,/原文事实/);assert.doesNotMatch(c.text,/updated|id=/);assert.match(c.digest!,/^[a-f0-9]{64}$/);assert.equal(f.reads,2);assert.deepEqual([...new Set(f.calls)],['/api/block/getBlockKramdown']);});
test('question-only scope reads no document text and does not invent attachment permissions',async()=>{const f=fixture();const c=await new ReaderAiContext(f.context,f.kernel).capture(W,S,'none');assert.equal(c.text,'');assert.equal(c.documentId,null);assert.equal(f.reads,0);});
test('notes, revoked materials, Reader role attributes and indirect content are rejected before submission',async()=>{const f=fixture();await assert.rejects(new ReaderAiContext(f.context,f.kernel).capture(W,N,'document'),/不属于/);f.available=false;await assert.rejects(f.capture(),/不属于/);f.available=true;
 f.kernel.read.readDocument=async id=>({id,notebookId:W,path:`/${W}/${id}.sy`,attrs:{'custom-hermes-reader-role':'reader-notes'}});await assert.rejects(f.capture(),/笔记|管理/);assert.equal(f.reads,0);
 f.kernel.read.readDocument=async id=>({id,notebookId:W,path:`/${W}/${id}.sy`,attrs:{}});
 for(const text of ['((20261120000000-notes01 "notes label"))','{{select * from blocks}}','[笔记](siyuan://blocks/20261120000000-notes01)','<iframe src="assets/a.pdf"></iframe>','![pdf](assets/a.pdf)']){f.text=text;await assert.rejects(f.capture(),/引用|嵌入|附件/);}
});
test('oversized, changing, or mismatched native response never silently truncates context',async()=>{const f=fixture();f.text='x'.repeat(60001);await assert.rejects(f.capture(),/60000|过长/);let n=0;f.kernel.call=async()=>({id:S,kramdown:String(++n)});await assert.rejects(f.capture(),/变化|保存/);f.kernel.call=async()=>({id:N,kramdown:'notes'});await assert.rejects(f.capture(),/身份|原生/);});
test('file URLs and relative Markdown attachments never enter document context',async()=>{const f=fixture();for(const raw of ['![private note](file:///synthetic/note.png)','![private note](../note.png)','[attachment](./private.pdf)','![image][relative-ref]\n[relative-ref]: ../private.png']){f.text=raw;await assert.rejects(f.capture(),/链接|附件|嵌入/);}});
test('full text sent after chat checks must still have the captured title and exact saved text',async()=>{
 const f=fixture(),context=new ReaderAiContext(f.context,f.kernel),source=await context.capture(W,S,'document');
 f.text='文章在等待期间改写了。';
 await assert.rejects(context.revalidate(W,S,source),/变化|重新/);
 const renamed={assertSource:async(w:string,id:string)=>({...await f.context.assertSource(w,id),title:'改名后的文章'})};
 await assert.rejects(new ReaderAiContext(renamed,f.kernel).revalidate(W,S,source),/变化|重新/);
});
test('a dedicated PDF source never sends its placeholder as an article or excerpt',async()=>{
 const f=fixture();
 f.kernel.read.readDocument=async id=>({id,notebookId:W,path:`/${id}.sy`,attrs:{'custom-hermes-reader-pdf-primary':id}});
 const context=new ReaderAiContext(f.context,f.kernel);
 await assert.rejects(context.capture(W,S,'document'),/PDF/);
 await assert.rejects(context.capture(W,S,{documentId:S,blockId:N,text:'synthetic excerpt'}),/PDF/);
 assert.equal(f.reads,0);
 assert.equal((await context.capture(W,S,'none')).text,'');
});
test('EPUB context uses native chapter text and captions without opening the original archive, images or external links',async()=>{
 const f=fixture();f.kernel.read.readDocument=async id=>({id,notebookId:W,path:`/${id}.sy`,attrs:{'custom-hermes-epub-sha256':'a'.repeat(64)}});
 f.text='[EPUB 原件](assets/reader-epub-test-original.epub)\n{: id="20261120000000-block01" custom-hermes-epub-original="assets/reader-epub-test-original.epub"}\n\n# 章节一\n\n原文事实。\n\n![合成插图](assets/reader-epub-test-image-0.png)\n{: id="'+S+'" custom-hermes-epub-original="assets/reader-epub-test-original.epub"}';
 const value=await f.capture();assert.match(value.text,/原文事实/);assert.match(value.text,/未分析图片/);assert.doesNotMatch(value.text,/assets\/|\.epub|\.png/);
 assert.deepEqual(new Set(f.calls),new Set(['/api/block/getBlockKramdown']));
 f.text='正文\n[笔记](siyuan://blocks/'+N+')';await assert.rejects(f.capture(),/引用|链接/);
 f.text='正文'.repeat(30001);await assert.rejects(f.capture(),/整本书|上限/);
});
test('adjacent imported illustrations are captions, while real reference links remain blocked',async()=>{
 const f=fixture();f.kernel.read.readDocument=async id=>({id,notebookId:W,path:`/${id}.sy`,attrs:{'custom-hermes-epub-sha256':'a'.repeat(64)}});
 f.text='# 序言\n\n合成原文。\n\n![图一](assets/reader-epub-test-image-0.png)\n\n![图二](assets/reader-epub-test-image-1.jpg)';
 const value=await f.capture();assert.match(value.text,/合成原文/);assert.equal((value.text.match(/未分析图片/g)||[]).length,2);
 for(const link of ['[private][ref]','[private](assets/private.pdf)','[private]\n\n[ref]']){
  f.text+='\n\n'+link;await assert.rejects(f.capture(),/引用|链接|附件/);
 }
});

test('a frozen, checked article is compared with one fresh native body per step, never a cached authorization',async()=>{
 const f=fixture(),reader=new ReaderAiContext(f.context,f.kernel);
 const source=await reader.readArticleDocument(W,S);assert.equal(f.reads,2);
 await reader.checkArticleDocument(source);assert.equal(f.reads,3);
 await assert.rejects(reader.checkArticleDocument({...source,text:'伪造传入内容'}),/变化/);
 f.text='字数相似的另一份内容。';await assert.rejects(reader.checkArticleDocument(source),/变化/);
 const end=f.reads;f.available=false;await assert.rejects(reader.checkArticleDocument(source),/工作区/);assert.equal(f.reads,end);
});
