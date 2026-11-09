import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeTaskReadResponse } from '../scripts/diagnose-task-read.mjs';
import { NativeTaskReader } from '../src/task/reader.ts';

const tool = 'plugin__siyuan_plugin_task_note_management__task__synthetic';
const valid = {id:'synthetic-task',title:'虚构任务',completed:false,blockId:'20990101000000-aaaaaaa'};
function packet(data:unknown, text=false) {
 const value={success:true,data};
 return JSON.stringify({jsonrpc:'2.0',id:3,result:text?{content:[{type:'text',text:JSON.stringify(value)}]}:{structuredContent:value}});
}
async function production(data:unknown) {
 return new NativeTaskReader(async(_url,init)=>{
  const request=JSON.parse(String(init?.body));
  return new Response(request.method==='tools/call'?packet(data):JSON.stringify({result:request.method==='tools/list'?{tools:[{name:tool}]}:{}}),{status:200});
 }).listRecent();
}

test('offline task diagnostic distinguishes four rejection fields without replacing the production reader',async()=>{
 const data=[valid,{...valid,id:0},{...valid,title:null},{...valid,completed:undefined},{...valid,blockId:'invalid-block'}];
 assert.equal((await production(data)).kind,'unavailable');
 const result=summarizeTaskReadResponse(packet(data));
 assert.equal(result.status,'complete');
 assert.equal(result.rows,5);
 assert.equal(result.acceptedOpenRows,1);
 assert.equal(result.rejectedRows,4);
 assert.deepEqual(result.invalidFields,{row:0,id:1,title:1,completed:1,blockId:1});
 assert.equal(result.readerWouldRejectList,true);
 assert.equal(result.networkRequests,0);
 assert.equal(result.writes,0);
});

test('diagnostic preserves false, distinguishes missing/null/number/string, and agrees with real reader',async()=>{
 const cases=[
  {row:valid,kind:'found',category:'false'},
  {row:{...valid,completed:true},kind:'found',category:'true'},
  {row:{...valid,completed:undefined},kind:'unavailable',category:'missing'},
  {row:{...valid,completed:null},kind:'unavailable',category:'null'},
  {row:{...valid,completed:0},kind:'unavailable',category:'number'},
  {row:{...valid,completed:'false'},kind:'unavailable',category:'string'},
  {row:{...valid,completed:[]},kind:'unavailable',category:'array'},
  {row:{...valid,completed:{}},kind:'unavailable',category:'object'},
 ] as const;
 for(const {row,kind,category} of cases){
  assert.equal((await production([row])).kind,kind);
  const summary=summarizeTaskReadResponse(packet([row]));
  assert.equal(summary.status,'complete');
  assert.equal(summary.completedTypes[category],1);
  assert.equal(summary.readerWouldRejectList,kind==='unavailable');
 }
});

test('diagnostic counts valid closed tasks without recommending them and accepts both MCP representations',async()=>{
 const data=[valid,{...valid,id:'closed',completed:true}];
 assert.equal((await production(data)).kind,'found');
 for(const text of [false,true]){
  const summary=summarizeTaskReadResponse(packet(data,text));
  assert.equal(summary.status,'complete');assert.equal(summary.acceptedOpenRows,1);assert.equal(summary.acceptedCompletedRows,1);
  assert.equal(summary.readerWouldRejectList,false);assert.equal(summary.source,text?'text-content':'structured-content');
 }
});

test('block presence is measured exactly; optional empty/null is different from invalid references',async()=>{
 const data=[valid,{...valid,blockId:undefined},{...valid,blockId:null},{...valid,blockId:''},{...valid,blockId:0},{...valid,blockId:'siyuan://blocks/20990101000000-aaaaaaa'}];
 const result=summarizeTaskReadResponse(packet(data));
 assert.equal(result.status,'complete');
 assert.deepEqual(result.blockIdTypes,{missing:1,null:1,empty:1,valid:1,invalidString:1,number:1,boolean:0,array:0,object:0});
 assert.equal(result.invalidFields.blockId,2);
 assert.equal(result.acceptedOpenRows,4);
});

test('a mixed malformed list retains exact rejected row and multi-field counts',()=>{
 const summary=summarizeTaskReadResponse(packet([null,[],false,42,'private-value',{id:' ',title:7,completed:'true',blockId:{}},valid]));
 assert.equal(summary.status,'complete');
 assert.equal(summary.rows,7);assert.equal(summary.rejectedRows,6);
 assert.deepEqual(summary.invalidFields,{row:5,id:1,title:1,completed:1,blockId:1});
});

test('the scan limit is reported independently of row validity, never as a complete task inventory',async()=>{
 const data=Array.from({length:1001},(_,i)=>({...valid,id:`synthetic-${i}`}));
 assert.equal((await production(data)).kind,'unavailable');
 const summary=summarizeTaskReadResponse(packet(data));
 assert.equal(summary.status,'complete');assert.equal(summary.rows,1001);assert.equal(summary.rejectedRows,0);
 assert.equal(summary.scanLimitReached,true);assert.equal(summary.readerWouldRejectList,true);
 const oversized=summarizeTaskReadResponse(packet([...data,valid]));
 assert.equal(oversized.status,'unavailable');assert.equal(oversized.failureCode,'row_limit');
});

test('private values, unknown keys and service error text never enter the diagnostic summary',()=>{
 const secret='PRIVATE-SENTINEL-DO-NOT-EXPORT';
 const row={...valid,id:secret,title:secret,blockId:secret,completed:secret,note:secret,docId:secret,projectId:secret,[secret]:secret};
 for(const text of [false,true]){
  const summary=summarizeTaskReadResponse(packet([row],text));
  assert.equal(summary.status,'complete');assert.equal(JSON.stringify(summary).includes(secret),false);
  assert.deepEqual(Object.keys(summary).sort(),['acceptedCompletedRows','acceptedOpenRows','blockIdTypes','completedTypes','idTypes','invalidFields','networkRequests','readerContract','readerWouldRejectList','rejectedRows','rows','scanLimitReached','schemaVersion','scope','source','status','titleTypes','writes'].sort());
 }
 for(const body of [
  {error:{message:secret}},
  {result:{structuredContent:{success:false,error:secret}}},
  {result:{content:[{type:'text',text:secret}]}},
  {result:{isError:true,content:[{type:'text',text:secret}]}},
 ]){
  const summary=summarizeTaskReadResponse(JSON.stringify(body));
  assert.equal(summary.status,'unavailable');assert.equal(JSON.stringify(summary).includes(secret),false);
 }
});

test('malformed, truncated, oversized or non-list responses have fixed failure codes, not an empty success',()=>{
 for(const [input,code] of [
  ['{','json_invalid'],['null','envelope_invalid'],['[]','envelope_invalid'],
  ['{}','result_invalid'],[JSON.stringify({result:{structuredContent:{success:true,data:{}}}}),'list_invalid'],
  [' '.repeat(8*1024*1024+1),'input_limit'],['汉'.repeat(3*1024*1024),'input_limit'],
 ] as const){
  const summary=summarizeTaskReadResponse(input);assert.equal(summary.status,'unavailable');assert.equal(summary.failureCode,code);
  assert.equal('rows' in summary,false);
 }
 const nonText=summarizeTaskReadResponse({});
 assert.equal(nonText.status,'unavailable');assert.equal(nonText.failureCode,'input_invalid');
});

test('structuredContent takes precedence, and only the first text result mirrors the 0.3.25 reader',()=>{
 const value={success:true,data:[valid]};
 const summary=summarizeTaskReadResponse(JSON.stringify({result:{structuredContent:{success:true,data:[{...valid,completed:null}]},content:[{type:'text',text:JSON.stringify(value)}]}}));
 assert.equal(summary.status,'complete');assert.equal(summary.rejectedRows,1);assert.equal(summary.source,'structured-content');
 const first=summarizeTaskReadResponse(JSON.stringify({result:{content:[{type:'image'},{type:'text',text:JSON.stringify(value)},{type:'text',text:'invalid'}]}}));
 assert.equal(first.status,'complete');assert.equal(first.acceptedOpenRows,1);
});

test('malformed content before the first text cannot be called readable when the production reader rejects it',async()=>{
 const text={type:'text',text:JSON.stringify({success:true,data:[valid]})};
 const json=JSON.stringify({result:{content:[null,text]}});
 const reader=new NativeTaskReader(async(_url,init)=>{
  const request=JSON.parse(String(init?.body));
  return new Response(request.method==='tools/call'?json:JSON.stringify({result:request.method==='tools/list'?{tools:[{name:tool}]}:{}}),{status:200});
 });
 assert.equal((await reader.listRecent()).kind,'unavailable');
 const summary=summarizeTaskReadResponse(json);
 assert.equal(summary.status,'unavailable');assert.equal(summary.failureCode,'content_item_invalid');
 const after=summarizeTaskReadResponse(JSON.stringify({result:{content:[text,null]}}));
 assert.equal(after.status,'complete');assert.equal(after.readerWouldRejectList,false);
});
