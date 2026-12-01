import assert from 'node:assert/strict';
import {test} from 'node:test';
import {JSDOM} from 'jsdom';
import {captureReviewNotes} from '../src/reader/review-notes.ts';
import type {ReaderKernelPort} from '../src/reader/kernel.ts';
import {READER_ATTRS as A, type ReaderNativeDocument} from '../src/reader/types.ts';
import type {ReaderWorkspace} from '../src/reader/contracts.ts';
import {fixture, notebook, operationA, source} from './helpers/reader-native-fixture.ts';

const doc=new JSDOM('').window.document;
const id=(i:number)=>'20261130000000-'+String(i).padStart(7,'0');
const ws:ReaderWorkspace={schemaVersion:1,sourceDocumentId:id(1),workspaceId:id(2),containerId:id(3),notesDocumentId:id(4),outlineMapDocumentId:id(5),state:'ready',title:'读书',sourceTitle:'潮汐',defaultAgent:null};
const native:ReaderNativeDocument={id:ws.notesDocumentId,notebookId:id(6),path:'/notes.sy',attrs:{
  id:ws.notesDocumentId,type:'doc',[A.source]:ws.sourceDocumentId,[A.role]:'reader-notes',[A.schema]:'1',[A.operation]:'op','custom-hermes-reader-notes-init-state':'ready'}};
const key='custom-hermes-reader-template-key', marker='custom-hermes-reader-source-heading-id';
const block=(i:number,type:string,body:string,attrs='')=>'<div data-node-id="'+id(i)+'" data-type="'+type+'" '+attrs+'>'+body+'</div>';
const edit=(s:string)=>'<div contenteditable="true">'+s+'</div><div class="protyle-attr" contenteditable="false">属性中的文本</div>';
const paragraph=(i:number,s:string,attrs='')=>block(i,'NodeParagraph',edit(s),attrs);
function host(blocks:string[],change?:(api:string,n:number,value:any)=>unknown) {
  const reads:string[]=[], counts=new Map<string,number>();
  const answer=(api:string,value:unknown)=>{reads.push(api);const n=(counts.get(api)??0)+1;counts.set(api,n);return change?change(api,n,value):value;};
  const kernel:ReaderKernelPort={
    read:{version:async()=>'3.8.10',readDocument:async note=>{assert.equal(note,ws.notesDocumentId);return answer('document',structuredClone(native)) as ReaderNativeDocument;},findRoleDocuments:async()=>{throw Error('scope');},listDirectDocuments:async()=>{throw Error('scope');}},
    call:async(path,body)=>{
      assert.deepEqual(body,{id:ws.notesDocumentId});
      if(path.endsWith('/getBlockDOM'))return answer('dom',{id:ws.notesDocumentId,dom:blocks.join('')});
      if(path.endsWith('/getChildBlocks'))return answer('children',blocks.map(b=>({id:/data-node-id="([^"]+)"/.exec(b)![1]})));
      throw Error(path);
    },
  };
  return {kernel,reads,capture:()=>captureReviewNotes(kernel,ws,doc)};
}

test('note review reads only authored prose within its native notes document, in native order',async()=>{
  const blocks=[
    block(7,'NodeHeading',edit('自动章节'),marker+'="'+id(12)+'" data-subtype="h2"'),
    block(8,'NodeHeading',edit('核心观点'),key+'="core" data-subtype="h3"'),
    paragraph(9,'<span data-type="strong">我的理解</span> 用自己的话解释，这和你已有的认识有什么联系？ 我想在早班交接时验证。',key+'="understanding"'),
    block(10,'NodeList',block(11,'NodeListItem',paragraph(12,'如果跨天，结论是否仍成立？'))),
    block(13,'NodeBlockquote',paragraph(14,'一条值得比较的记录。')),
    block(15,'NodeTable','<div contenteditable="false"><table contenteditable="true"><tbody><tr><td>班次</td><td>交接频次</td></tr><tr><td>夜班</td><td>两次</td></tr></tbody></table></div>'),
    paragraph(16,'另一个 <span data-type="em strong">观察</span>。'),
  ];
  assert.equal(await host(blocks).capture(),'我想在早班交接时验证。\n\n如果跨天，结论是否仍成立？\n\n一条值得比较的记录。\n\n班次 | 交接频次\n夜班 | 两次\n\n另一个 观察。');
});

test('pure headings, template prompts, internal metadata, query results, assets and linked text are never review notes',async()=>{
  const blocks=[
    block(7,'NodeHeading',edit('全文'),'data-subtype="h2" '+A.operation+'="old"'),
    block(8,'NodeHeading',edit('摘录'),'data-subtype="h3"'),
    paragraph(9,'<span data-type="strong">核心观点</span> 作者最想说明什么？哪条依据最关键？',key+'="core"'),
    block(10,'NodeBlockQueryEmbed',paragraph(11,'外篇嵌入结果')),
    paragraph(12,'<span data-type="block-ref" data-id="'+id(40)+'">外篇题名</span>'),
    block(13,'NodeIFrame',paragraph(14,'外部资源')),
    paragraph(15,'<a href="https://example.invalid">外部链接</a>'),
    paragraph(16,'<span data-type="inline-memo" data-inline-memo-content="元数据">批注内容</span>'),
    paragraph(17,'<span data-type="img"><img src="https://example.invalid/file"/></span>'),
    paragraph(18,'&#8203;'),
  ];
  assert.equal(await host(blocks).capture(),'');
});

test('note review fails closed before reading a wrong native role and after a mid-read ownership change',async()=>{
  for(const when of [1,2]){
    const h=host([paragraph(7,'我有疑问。')],(api,n,v)=>api==='document'&&n===when?{...v,attrs:{...v.attrs,[A.source]:id(99)}}:v);
    await assert.rejects(h.capture,/归属|身份/);
    assert.equal(h.reads.includes('dom'),when===2);
  }
});

test('incomplete DOM, invalid root, duplicate top blocks, changing text and oversized notes cannot look like empty notes',async()=>{
  const b=paragraph(7,'读者的疑问。');
  const cases=[
    host([b],(api,_n,v)=>api==='dom'?{...v,id:id(99)}:v),
    host([b],(api,_n,v)=>api==='dom'?{...v,dom:''}:v),
    host([b,b]),
    host([b],(api,n,v)=>api==='dom'&&n%2===0?{...v,dom:paragraph(7,'我改了。')}:v),
    host([paragraph(7,'记'.repeat(30001))]),
  ];
  for(const h of cases)await assert.rejects(h.capture,/笔记/);
});

test('unchanged SiYuan DOM with reordered attributes has the same note snapshot identity',async()=>{
  const first=paragraph(7,'我想比较夜班交接。','updated="20261130" data-position="one"');
  const h=host([first],(api,n,v)=>api==='dom'&&n%2===0?{...v,dom:v.dom.replace('updated="20261130" data-position="one"','data-position="one" updated="20261130"')}:v);
  assert.equal(await h.capture(),'我想比较夜班交接。');
});

test('one change that finishes saving can settle locally before any mixed review submission',async()=>{
  const h=host([paragraph(7,'草稿。')],(api,n,v)=>api==='dom'&&n>1?{...v,dom:paragraph(7,'我写完的问题。')}:v);
  assert.equal(await h.capture(),'我写完的问题。');
});

test('a workspace field alone cannot authorize reading an external note or fall back to the article default',async()=>{
  const h=host([paragraph(7,'本篇默认笔记的私密正文')]);
  await assert.rejects(captureReviewNotes(h.kernel,{...ws,linkedNotesDocumentId:id(70)},doc));
  assert.equal(h.reads.length,0);
});

test('an ordinary selected note contributes only its own authored prose and a stale selection cannot read either body',async()=>{
  const f=fixture(),library=f.library(),canonical=await library.createWorkspace(source,'合成资料',operationA);
  const external=id(70),other=id(71);
  for(const root of [external,other])f.docs.set(root,{id:root,notebookId:notebook,path:'/'+root+'.sy',attrs:{id:root,type:'doc',title:'合成的个人笔记'}});
  const roots:string[]=[],call=f.options.kernel.call;
  const blocks=[
    paragraph(72,'普通笔记中的手写观察。'),
    paragraph(73,'<span data-type="block-ref" data-id="'+other+'">别篇私密引文</span>'),
    block(74,'NodeBlockQueryEmbed',paragraph(75,'嵌入文档的完整内容')),
  ];
  f.options.kernel.call=async(path,body={})=>{
    if(path==='/api/block/getBlockDOM'){
      roots.push(String(body.id));
      return {id:body.id,dom:blocks.join('')};
    }
    if(path==='/api/block/getChildBlocks'&&body.id===external)return [72,73,74].map(n=>({id:id(n),type:'p'}));
    return call(path,body);
  };
  const selected=await library.setNoteSelection(canonical,external);
  assert.equal(await library.reviewNotes(selected,doc),'普通笔记中的手写观察。');
  assert.ok(roots.length>=2&&roots.every(id=>id===external));
  await library.setNoteSelection(selected,other);
  const count=roots.length;
  await assert.rejects(library.reviewNotes(selected,doc));
  await assert.rejects(library.reviewNotes(canonical,doc));
  assert.equal(roots.length,count);
});
