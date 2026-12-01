import test from 'node:test';
import assert from 'node:assert/strict';
import {readGeneratedTree,validateWorkMapPreview} from '../src/reader/work-map-types.ts';

const source='20261120000000-source1',hash='a'.repeat(64),text='本篇讨论海水温度和潮汐。';
const output=(root:unknown)=>JSON.stringify({title:'海洋',root});
const leaf={text:'潮汐',quote:'海水温度',children:[]};
test('exact excerpts resolve only to the frozen source document; inference remains unlocated',()=>{
 const result=readGeneratedTree(output({text:'概览',children:[leaf,{text:'推论',children:[]}]}),source,hash,text);
 assert.deepEqual(result.tree.children[0].sourceRefs,[{kind:'document',documentId:source,digest:hash,quote:'海水温度'}]);
 assert.deepEqual(result.tree.children[1].sourceRefs,[]);assert.notEqual(result.tree.id,result.tree.children[0].id);
});
test('accept a sole fenced JSON object, refuse invented source evidence, actions, HTML, extra trees and budgets',()=>{
 const json=output(leaf);assert.equal(readGeneratedTree('```json\n'+json+'\n```',source,hash,text).title,'海洋');
 for(const raw of [output({...leaf,quote:'不属于原文'}),output({...leaf,href:'file:///x'}),output({...leaf,sourceRefs:[]}),output({...leaf,text:'<img src=x>'}),json+json,output({text:'x',children:Array(501).fill(leaf)})])
   assert.throws(()=>readGeneratedTree(raw,source,hash,text));
});
test('saved preview validates provenance, duplicate ids and source ownership',()=>{
 const tree=readGeneratedTree(output(leaf),source,hash,text).tree;
 const p={operationId:'12345678-0000-4000-8000-000000000001',workId:'20261120000000-work001',workspaceId:'20261120000000-reader1',sourceDocumentId:source,sourceTitle:'源',sourceSnapshotDigest:hash,agentIdentity:hash,title:'图',tree,generatedBy:{agent:{connectionId:'hermes-a2a-local',agentId:'research',profile:'p',installId:null},originChatId:'ctx',runId:'task',generatedAt:'2026-11-20T01:02:03Z'}};
 assert.deepEqual(validateWorkMapPreview(p),p);
 for(const d of [{workId:'bad'},{generatedBy:{...p.generatedBy,runId:''}},{agentIdentity:'bad'},{tree:{...tree,children:[tree]}},{tree:{...tree,sourceRefs:[{...tree.sourceRefs[0],documentId:p.workId}]}}])assert.throws(()=>validateWorkMapPreview({...p,...d}));
});
