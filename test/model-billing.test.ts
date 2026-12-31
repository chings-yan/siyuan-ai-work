import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const settingsModule='../scripts/reader-api-settings.mjs';
const {createReaderApiSettings}=await import(settingsModule);

test('billing is explicit and validated, never changes the model identity or exposes a credential',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'dx-connection-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const store=createReaderApiSettings(dir);
 const draft={action:'save',expectedRevision:0,name:'我的连接',baseUrl:'https://api.minimax.cn/v1',models:['MiniMax-M2'],apiKey:'secret-test-123456'};
 await assert.rejects(store.updateProviders({...draft,billing:'unrecognized'}),{code:'reader_api_invalid'});
 const saved=await store.updateProviders({...draft,billing:'plan'});
 assert.equal(saved.providers[0].billing,'plan');assert.ok(!JSON.stringify(saved).includes(draft.apiKey));
 const {apiKey,...edit}=draft;
 const next=await store.updateProviders({...edit,id:saved.providers[0].id,expectedRevision:1,billing:'metered'});
 assert.equal(next.providers[0].billing,'metered');
 assert.deepEqual(saved.providers[0].models,next.providers[0].models);
 assert.deepEqual((await createReaderApiSettings(dir).readProviders()),next);
});
