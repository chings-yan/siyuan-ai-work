import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, W, S, T } from './helpers/reader-ai-fixture.ts';

const question = '文章中的对比能够说明什么？';
async function articleTurn() {
  const f = await fixture(), chat = await f.ai.create(W, 'serve-local');
  await f.ai.draft(W, chat.id, question);
  await f.ai.send(W, chat.id, S, 'document');
  return {f, id:chat.id};
}
test('ordinary and selected Reader turns separate fixed guidance from user material on the chat wire', async () => {
  const {f}=await articleTurn();
  const sent=f.calls[0];
  assert.ok(!sent.system.includes(S), 'source ID and article data must stay out of model instructions');
  const turn=JSON.parse(sent.text);
  assert.equal(turn.question,question); assert.equal(turn.material.documentId,S);
  assert.equal(turn.material.text,'只有原文 '+S);
  assert.match(turn.turnId,/^[0-9a-f-]{36}$/);
  assert.match(sent.system,/引文|原句|引用/);
});
test('only a confirmed reply tied to this original can be adopted after a restart', async () => {
  const {f,id}=await articleTurn(), restarted=f.make();
  const answer=await restarted.answerForNotes(W,id,S,'2');
  assert.deepEqual(answer,{workId:W,chatId:id,sessionId:'authoritative-'+id,messageId:'2',content:'合成回答'});
  await assert.rejects(restarted.answerForNotes(W,id,T,'2'),/本篇|当前原文|来源/);
  const rows=f.messages.get(id)!;
  rows[1].content='同一条历史的内容已变';
  await assert.rejects(restarted.answerForNotes(W,id,S,'2'),/核对|来源|变化/);
  rows[1].content='合成回答';rows.push({id:'3',role:'assistant',content:'未确认的回答'});
  await assert.rejects(restarted.answerForNotes(W,id,S,'3'),/核对|来源/);
  assert.ok(!JSON.stringify([...f.data.values()]).includes('只有原文 '+S));
  assert.ok(!JSON.stringify([...f.data.values()]).includes('合成回答'));
});
test('Serve single-field stored input is recognized only for a matching Reader turn and owned receipt', async () => {
  const f=await fixture(),c=await f.ai.create(W,'serve-local');
  f.eventHook=()=>{const row=f.messages.get(c.id)![0],call=f.calls[0];row.content=call.system+'\n\n【用户问题】\n'+call.text;};
  await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
  assert.equal((await f.ai.state(W)).chats[0].run,null);
  assert.equal((await f.ai.answerForNotes(W,c.id,S,'2')).content,'合成回答');
  assert.equal(f.ai.view(c.id).messages[0].content,question);
  assert.equal((await f.ai.history(W,c.id))[0].content,f.messages.get(c.id)![0].content);
});
test('Studio can confirm its own terminal reply on older Bridge status without treating an unrelated idle response as completion',async()=>{
  const f=await fixture('studio'),c=await f.ai.create(W,'studio-local');
  f.statusOverride={chatId:c.id,state:'ready',lastRunState:null};
  await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
  assert.equal((await f.ai.state(W)).chats[0].run,null);
  assert.equal((await f.ai.answerForNotes(W,c.id,S,'2')).messageId,'2');
  f.mode='unknown';await f.ai.draft(W,c.id,'第二次');await f.ai.send(W,c.id,S,'document');
  f.messages.get(c.id)!.push({role:'assistant',id:'4',content:'未确认的片段'});
  await f.ai.recover(W,c.id);assert.ok((await f.ai.state(W)).chats[0].run);
});
test('a changed or replayed material envelope does not settle an owned run',async()=>{
  const f=await fixture(),c=await f.ai.create(W,'serve-local');
  f.eventHook=()=>{const row=f.messages.get(c.id)![0], changed=JSON.parse(row.content);changed.material.text+='额外段落';row.content=JSON.stringify(changed);};
  await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
  assert.ok((await f.ai.state(W)).chats[0].run);
  assert.deepEqual(f.ai.view(c.id).answerSources,{});assert.equal(f.calls.length,1);
});

test('a broader stored input or changed single-field policy never proves the outgoing material',async t=>{
  for(const mode of ['extra-field','different-policy'])await t.test(mode,async()=>{
    const f=await fixture(),c=await f.ai.create(W,'serve-local');
    f.eventHook=()=>{
      const row=f.messages.get(c.id)![0];
      if(mode==='different-policy'){row.content='不同的固定指令\n\n【用户问题】\n'+row.content;return;}
      const changed=JSON.parse(row.content);changed.material.otherText='本次没有选择的资料';row.content=JSON.stringify(changed);
    };
    await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
    assert.ok((await f.ai.state(W)).chats[0].run);assert.deepEqual(f.ai.view(c.id).answerSources,{});
  });
});

test('a reader may ask about literal JSON in question-only mode, including a pasted Reader packet',async t=>{
  for(const kind of ['studio','serve'] as const)await t.test(kind,async()=>{
    const f=await fixture(kind),c=await f.ai.create(W,kind+'-local');
    await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
    const literal=f.calls[0].text;
    if(kind==='serve')f.eventHook=()=>{const row=f.messages.get(c.id)!.at(-1)!,call=f.calls.at(-1)!;row.content=call.system+'\n\n【用户问题】\n'+call.text;};
    await f.ai.draft(W,c.id,literal);await f.ai.send(W,c.id,S,'none');
    assert.equal((await f.ai.state(W)).chats[0].run,null);
    assert.equal(f.ai.view(c.id).messages.at(-2)?.content,literal);
    const reopened=f.make();await reopened.history(W,c.id);
    assert.equal(reopened.view(c.id).messages.at(-2)?.content,literal);
    assert.deepEqual(Object.keys(reopened.view(c.id).answerSources),['2']);
  });
});

test('an accepted user row ID cannot disagree with canonical history even when the live answer text matches',async()=>{
  const f=await fixture(),c=await f.ai.create(W,'serve-local');
  f.snapshotHook=async snapshot=>({...snapshot,messages:snapshot.messages.map((m:any)=>m.role==='user'?{...m,id:'8'}:m)});
  await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
  assert.ok((await f.ai.state(W)).chats[0].run);assert.deepEqual(f.ai.view(c.id).answerSources,{});
});
test('a contradictory terminal answer stays unresolved across reopen until the same canonical reply is confirmed',async()=>{
  const f=await fixture(),c=await f.ai.create(W,'serve-local');
  f.snapshotHook=async snapshot=>({...snapshot,messages:snapshot.messages.map((m:any)=>m.role==='assistant'?{...m,content:'不同的回复'}:m)});
  await f.ai.draft(W,c.id,question);await f.ai.send(W,c.id,S,'document');
  assert.ok((await f.ai.state(W)).chats[0].run);assert.deepEqual(f.ai.view(c.id).answerSources,{});
  const restarted=f.make();
  await restarted.recover(W,c.id);
  assert.ok((await restarted.state(W)).chats[0].run);assert.deepEqual(restarted.view(c.id).answerSources,{});
  f.snapshotHook=async snapshot=>snapshot;await restarted.recover(W,c.id);
  assert.equal((await restarted.answerForNotes(W,c.id,S,'2')).content,'合成回答');
});
