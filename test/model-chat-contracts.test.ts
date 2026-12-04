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
