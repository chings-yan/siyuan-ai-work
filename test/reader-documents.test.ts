import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectReaderSource } from '../src/reader/documents.ts';
import type { ReaderNativeDocument, ReaderReadHost, ReaderRole } from '../src/reader/types.ts';

const id=(n:number)=>`20261114090000-${String(n).padStart(7,'0')}`;
const source=id(1),container=id(2),notes=id(3),workspaceA=id(4),workspaceB=id(5),attachment=id(6),outline=id(7),mapA=id(8),mapB=id(9);
const plain=(n:string):ReaderNativeDocument=>({id:n,notebookId:id(100),path:`/${n}.sy`,attrs:{id:n,type:'doc',title:'any name'}});
function role(n:string,r:ReaderRole,workspace?:string):ReaderNativeDocument{
  const doc=plain(n);Object.assign(doc.attrs,{'custom-hermes-reader-schema':'1','custom-hermes-reader-role':r,'custom-hermes-reader-source-id':source,'custom-hermes-reader-create-op':'reader:test:'+n});
  if(workspace)doc.attrs['custom-hermes-reader-workspace-id']=workspace;
  return doc;
}
function scenario(){
  const docs=[role(container,'reader-container'),role(notes,'reader-notes'),role(workspaceA,'reader-workspace',workspaceA),role(workspaceB,'reader-workspace',workspaceB),role(attachment,'reader-attachment'),role(outline,'reader-outline-map'),role(mapA,'reader-ai-map',workspaceA),role(mapB,'reader-ai-map',workspaceB)];
  const sourceDoc=plain(source);
  const host:ReaderReadHost={version:async()=> '3.8.10',readDocument:async n=>n===source?sourceDoc:docs.find(d=>d.id===n)??null,findRoleDocuments:async()=>docs,listDirectDocuments:async()=>[]};
  return {host,docs,sourceDoc};
}
test('two Workspaces resolve one shared notes root and keep their AI maps separate',async()=>{
  const {host}=scenario(),result=await inspectReaderSource(host,source);
  assert.equal(result.state,'resolved');if(result.state!=='resolved')return;
  assert.equal(result.inventoryScope,'open-notebooks');
  assert.equal(result.source.notesDocumentId,notes);assert.equal(result.source.attachmentDocumentId,attachment);assert.equal(result.source.outlineMapDocumentId,outline);
  assert.deepEqual(result.source.workspaces.map(w=>[w.workspaceId,w.aiMapDocumentIds]),[[workspaceA,[mapA]],[workspaceB,[mapB]]]);
});
test('renaming and moving role documents does not change logical ownership',async()=>{
  const {host,docs}=scenario();
  for(const d of docs){d.attrs.title='用户新名称';d.path=`/${id(120)}/${d.id}.sy`;d.notebookId=id(101);}
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'resolved');if(result.state==='resolved')assert.equal(result.source.notesDocumentId,notes);
});
test('duplicate shared notes is a conflict, never first-match selection',async()=>{
  const {host,docs}=scenario();docs.push(role(id(22),'reader-notes'));
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'conflict');if(result.state==='conflict')assert.ok(result.issues.some(i=>i.code==='duplicate_role'&&i.documentIds.includes(notes)&&i.documentIds.includes(id(22))));
});
test('unknown schema is a conflict, not missing or implicit migration',async()=>{
  const {host,docs}=scenario();docs[1].attrs['custom-hermes-reader-schema']='2';
  assert.equal((await inspectReaderSource(host,source)).state,'conflict');
});
test('shared roles cannot carry Workspace ownership',async()=>{
  const {host,docs}=scenario();docs[1].attrs['custom-hermes-reader-workspace-id']=workspaceA;
  assert.equal((await inspectReaderSource(host,source)).state,'conflict');
});
test('wrong source, missing operation, wrong root attributes and unknown role are refused',async()=>{
  for(const change of [
    (d:ReaderNativeDocument)=>{d.attrs['custom-hermes-reader-source-id']=id(20);},
    (d:ReaderNativeDocument)=>{delete d.attrs['custom-hermes-reader-create-op'];},
    (d:ReaderNativeDocument)=>{d.attrs.id=id(20);},
    (d:ReaderNativeDocument)=>{d.attrs['custom-hermes-reader-role']='reader-chat';},
  ]){const {host,docs}=scenario();change(docs[1]);assert.equal((await inspectReaderSource(host,source)).state,'conflict');}
});
test('Workspace identity must refer to itself and AI maps must belong to a known Workspace',async()=>{
  const first=scenario();first.docs[2].attrs['custom-hermes-reader-workspace-id']=workspaceB;
  assert.equal((await inspectReaderSource(first.host,source)).state,'conflict');
  const second=scenario();second.docs[6].attrs['custom-hermes-reader-workspace-id']=id(99);
  assert.equal((await inspectReaderSource(second.host,source)).state,'conflict');
});
test('Reader notes cannot become a new source',async()=>{
  const {host,sourceDoc}=scenario();sourceDoc.attrs['custom-hermes-reader-role']='reader-notes';
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'conflict');
});
test('missing mandatory roles are reported without creating or adopting anything',async()=>{
  const {host,docs}=scenario();docs.splice(1,1);
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'missing');if(result.state==='missing')assert.deepEqual(result.missingRoles,['reader-notes']);
});
test('an uninitialized source is missing, not an empty resolved workspace',async()=>{
  const {host,docs}=scenario();docs.splice(0);
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'missing');if(result.state==='missing')assert.deepEqual(result.missingRoles,['reader-container','reader-notes']);
});
test('missing source differs from an unavailable native read',async()=>{
  const first=scenario();first.host.readDocument=async()=>null;
  assert.equal((await inspectReaderSource(first.host,source)).state,'missing');
  const second=scenario();second.host.findRoleDocuments=async()=>{throw Error('index failed');};
  assert.equal((await inspectReaderSource(second.host,source)).state,'unavailable');
});
test('old version returns unsupported without calling newer native interfaces',async()=>{
  const {host}=scenario();host.version=async()=> '3.8.9';host.readDocument=async()=>{assert.fail('old host must not be probed with Reader APIs');};
  assert.equal((await inspectReaderSource(host,source)).state,'unsupported');
});
test('AI maps may be multiple; attachment and outline are optional singletons',async()=>{
  const {host,docs}=scenario();docs.splice(4,2);docs.push(role(id(23),'reader-ai-map',workspaceA));
  const result=await inspectReaderSource(host,source);assert.equal(result.state,'resolved');if(result.state==='resolved'){
    assert.equal(result.source.attachmentDocumentId,null);assert.equal(result.source.outlineMapDocumentId,null);
    assert.deepEqual(result.source.workspaces[0].aiMapDocumentIds,[mapA,id(23)]);
  }
});
