import test from 'node:test';
import assert from 'node:assert/strict';
import {isModelChatTarget} from '../src/model-chat/contracts.ts';

const saved = {kind:'api',id:'saved-profile',model:'local-model',label:'本机服务',identity:'a'.repeat(64)};
test('the saved model target contains only its public immutable identity and label',()=>{
  for (const kind of ['api','codex','openclaw']) assert.equal(isModelChatTarget({...saved,kind}),true);
  for (const wrong of [
    {...saved,kind:'serve'}, {...saved,identity:'not-an-identity'}, {...saved,model:''},
    {...saved,label:'name\nother'}, {...saved,label:'a'.repeat(161)}, {...saved,token:'synthetic'},
    {...saved,model:'a'.repeat(129)}, null, [], saved.id,
  ]) assert.equal(isModelChatTarget(wrong),false);
});

test('explicit effort is a bounded public token, never a route or provider config',()=>{
  for (const kind of ['api','codex']) assert.ok(isModelChatTarget({...saved,kind,reasoningEffort:'high'}));
  for(const reasoningEffort of [null,{},undefined,'','untrusted\nvalue','a'.repeat(33)])assert.ok(!isModelChatTarget({...saved,reasoningEffort}));
  assert.ok(!isModelChatTarget({...saved,reasoningEffort:'low',token:'secret'}));
  assert.ok(!isModelChatTarget({...saved,kind:'openclaw',reasoningEffort:'low'}));
});
