import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture,W,tick} from './shared-ui-fixture.ts';
import type {BotRoomListing} from '../src/work/hermes-bot-rooms.ts';

const room:BotRoomListing={name:'第六章读书群',memberCount:4,ref:{roomId:'chat-1',profile:'default',connectionId:'hermes-local',installId:'fictional-install',authorityGatewayId:'gateway',authorityEpoch:3,accessId:'private-access-id'}};
async function setup(){
 const f=await fixture();
 const {p,root}=f;
 const choice={...p.connectionViews[0],id:'hermes-local',displayName:'本机 Hermes'};
 p.connectionViews=[choice];p.selectedConnectionId=p.confirmedConnectionId=choice.id;
 const calls:string[]=[];
 const sessions=Array.from({length:90},(_,i)=>({id:'chat-'+i,title:'私聊 '+i,preview:'预览'+i,message_count:i}));
 p.dockRoomScope=()=>({workId:W});
 p.bridgeClient=()=>({botRooms:async()=>{},listCandidates:async(id:string)=>{calls.push(id);return {data:sessions};},
  bindChat:async()=>assert.fail('no implicit private bind')});
 p.hermesRoomPort=()=>({
  discover:async()=>{calls.push('list');return [room,{...room,name:'别的安装',ref:{...room.ref,installId:'other'}}];},
  listLinked:async()=>[],link:async(r:BotRoomListing)=>{assert.equal(r,room);calls.push('link');}
 });
 p.openDockRooms=async(_:unknown,initial:any)=>{assert.deepEqual(initial.scope,{workId:W});assert.equal(initial.room,room);calls.push('open');};
 const el=(q:string)=>root.querySelector<HTMLButtonElement>(q)!;
 const filter=(kind:string)=>el('[data-session-filter='+kind+']').click();
 const input=(text:string)=>{const search=el('[data-studio-search]');search.value=text;search.dispatchEvent(new f.dom.window.Event('input'));};
 return {...f,calls,sessions,el,filter,inputQuery:input};
}

test('the Dock offers the Reader directory, searches all rows and never confirms a filtered-out conversation',async t=>{
 const f=await setup();t.after(f.close);
 await f.p.associateStudio(f.root);await tick();
 const {el}=f;
 assert.ok(el('.sac-session-directory'));
 assert.doesNotMatch(el('.sac-session-directory').innerHTML,/别的安装|private-access-id/);
 assert.equal(f.root.querySelectorAll('.reader-ai-results [data-kind]').length,30);
 assert.match(el('.reader-ai-results').textContent!,/第六章读书群/);
 f.filter('chat');f.inputQuery('预览89');
 assert.equal(f.root.querySelectorAll('[data-studio-options] input').length,1);
 assert.match(el('.reader-ai-results').textContent!,/私聊 89.*89 条消息/);
 el('[data-studio-options] input').click();
 assert.equal(el('[data-studio-confirm]').disabled,false);
 f.inputQuery('没有的名字');
 assert.equal(el('[data-studio-confirm]').disabled,true);
 f.inputQuery('');f.filter('group');
 assert.equal(f.root.querySelectorAll('.reader-ai-results [data-kind]').length,1);
 assert.deepEqual(f.calls.sort(),['hermes-local','list']);
 assert.equal(f.p.activeThreadId,f.chat);
 el('[data-studio-cancel]').click();
 assert.equal(f.input.value,'原 Chat 草稿');
});

test('room and conversation with the same ID cannot cross-bind in the Dock',async t=>{
 const f=await setup();t.after(f.close);
 await f.p.associateStudio(f.root);await tick();
 f.filter('group');
 f.el('[data-kind=group]').click();
 assert.equal(f.calls.includes('link'),false);
 await (f.el('[data-studio-confirm]').onclick as any)();
 assert.deepEqual(f.calls.slice(-2),['link','open']);
 assert.equal(f.p.activeThreadId,f.chat);
 assert.equal(f.input.value,'原 Chat 草稿');
 assert.equal(f.el('.sac-studio-picker'),null);
});

test('a late room result cannot cross a cancelled Dock picker',async t=>{
 const f=await setup();t.after(f.close);
 let resolve!:(rows:BotRoomListing[])=>void;
 const old=new Promise<BotRoomListing[]>(r=>{resolve=r;});
 f.p.hermesRoomPort=()=>({discover:()=>old,listLinked:async()=>[]});
 await f.p.associateStudio(f.root);
 assert.ok(f.el('[data-kind=chat]'));
 f.el('[data-studio-cancel]').click();
 f.p.hermesRoomPort=()=>({discover:async()=>[],listLinked:async()=>[]});
 await f.p.associateStudio(f.root);
 resolve([room]);await tick();
 assert.ok(!f.el('[data-kind=group]'));assert.ok(f.el('[data-kind=chat]'));
});

test('the Dock keeps a group query during loading and retries just the unavailable source',async t=>{
 const f=await setup();t.after(f.close);
 let reject!:(error:Error)=>void,attempts=0;
 const delayed=new Promise<BotRoomListing[]>((_,fail)=>{reject=fail;});
 f.p.hermesRoomPort=()=>({discover:async()=>++attempts===1?delayed:[room],listLinked:async()=>[]});
 await f.p.associateStudio(f.root);
 f.filter('group');f.inputQuery('第六章');
 assert.match(f.el('.reader-ai-results').textContent!,/读取群聊/);
 reject(Error('synthetic-secret'));await tick();
 assert.doesNotMatch(f.el('.sac-session-directory').innerHTML,/synthetic-secret/);
 assert.match(f.el('.reader-ai-directory-status').textContent!,/群聊暂不可用/);
 f.el('[data-reader-ai-retry-list]').click();await tick();
 assert.equal(f.el('[data-studio-search]').value,'第六章');
 assert.equal(f.el('[data-session-filter=group]').getAttribute('aria-pressed'),'true');
 assert.equal(attempts,2);
 assert.match(f.el('.reader-ai-results').textContent!,/第六章读书群/);
 assert.deepEqual(f.calls,['hermes-local']);
});

test('a Dock opened before its first connection catalog resolves rechecks once without selecting a different service',async t=>{
 const f=await setup();t.after(f.close);
 const catalog=f.p.connectionViews;f.p.connectionViews=[];
 let reads=0;
 f.p.refreshConnection=async()=>{reads++;f.p.connectionViews=catalog;};
 await f.p.associateFromDock(f.root);await tick();
 assert.equal(reads,1);
 assert.equal(f.el('[data-session-source]').textContent,'本机 Hermes · default');
 assert.ok(f.el('[data-kind=chat]'));
 assert.ok(f.el('[data-kind=group]'));
 assert.equal(f.p.activeThreadId,f.chat);
});

test('an installation change invalidates the visible association even when the selected ID is identical',async t=>{
 const f=await setup();t.after(f.close);
 await f.p.associateStudio(f.root);await tick();
 f.el('[data-kind=group]').click();
 f.p.connectionViews=[{...f.p.connectionViews[0],installId:'next-install'}];
 await (f.el('[data-studio-confirm]').onclick as any)();
 assert.equal(f.calls.includes('link'),false);
 assert.equal(f.el('.sac-studio-picker'),null);
 assert.equal(f.input.value,'原 Chat 草稿');
});

test('a failed local link index keeps search and group access without enabling an unchecked private link',async t=>{
 const f=await setup();t.after(f.close);
 const index=f.p.workStore.listAllChatsReadOnly.bind(f.p.workStore);
 f.p.workStore.listAllChatsReadOnly=async()=>{throw Error('sensitive path');};
 await f.p.associateStudio(f.root);await tick();
 assert.match(f.el('.reader-ai-directory-status').textContent!,/本地关联记录/);
 assert.doesNotMatch(f.el('.sac-session-directory').textContent!,/sensitive path/);
 assert.equal(f.el('[data-kind=group] input').disabled,false);
 f.inputQuery('私聊 89');
 assert.equal(f.el('[data-kind=chat] input').disabled,true);
 assert.equal(f.el('[data-studio-confirm]').disabled,true);
 f.p.workStore.listAllChatsReadOnly=index;
 f.el('[data-reader-ai-retry-list]').click();await tick();
 assert.equal(f.el('[data-studio-search]').value,'私聊 89');
 assert.equal(f.el('[data-kind=chat] input').disabled,false);
 assert.equal(f.calls.filter(v=>v==='list').length,1);
});
