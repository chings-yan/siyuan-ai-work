import assert from 'node:assert/strict';
import test from 'node:test';
import {readReadingModelCatalog} from '../src/reader/generation-catalog.ts';
import {ReaderGenerationModelService} from '../src/reader/generation-model-service.ts';
import {generationAgentMatches,readerRunSource,validateChoice} from '../src/reader/work-map-types.ts';

const work = '20261203000000-work001';
const identity = 'a'.repeat(64);
const studio = {connectionId:'reader-hermes',agentId:'hermes-studio-'+identity.slice(0,32),
  installId:null,profile:'reading',name:'Studio · example/model-one',identity};
const serve = {...studio,agentId:'hermes-serve-'+identity.slice(0,32),installId:'install-A'};
const api = {connectionId:'reader-model-api',agentId:'reader-api',name:'Local API',profile:'model-A',installId:null,identity:'b'.repeat(64)};

test('new catalog separates callable destinations from chat connectivity and preserves old responses', () => {
  assert.deepEqual(readReadingModelCatalog({agents:[studio],sources:{hermes:'ready',api:'unauthorized'}}),
    {agents:[studio],sources:{hermes:'ready',api:'unauthorized'}});
  assert.deepEqual(readReadingModelCatalog({agents:[]}),{agents:[]});
  assert.deepEqual(readReadingModelCatalog({agents:[api],sources:{hermes:'ready',api:'ready'}}).sources,
    {hermes:'unknown',api:'ready'});
  assert.deepEqual(readReadingModelCatalog({agents:[],sources:{hermes:'not an accepted state',api:'empty'}}).sources,
    {hermes:'unknown',api:'empty'});
});
test('native identities bind destination kind, digest and exact verified installation', () => {
  assert.deepEqual(validateChoice(serve),serve);
  assert.deepEqual(readerRunSource(studio),{connectionId:'reader-hermes'});
  for(const invalid of [{...studio,installId:'unexpected'}, {...serve,installId:null},
    {...studio,identity:'e'.repeat(64)}, {...studio,agentId:'hermes-other-'+identity.slice(0,32)}]){
    assert.throws(()=>validateChoice(invalid));
  }
  assert.equal(generationAgentMatches({...serve,installId:'other'},serve),false);
  assert.throws(()=>readReadingModelCatalog({agents:[studio,studio]}));
});
test('a Work offers and persists only a verified explicit target, for maps and reviews alike', async () => {
  const data = new Map<string,unknown>();
  let choices = [studio];
  const service = new ReaderGenerationModelService({
    storage:{loadData:async k=>structuredClone(data.get(k)),saveData:async(k,v)=>{data.set(k,structuredClone(v));}},
    work:async()=>{},session:async()=>({pairing:'bridge:'+'1'.repeat(64)}),assertSession:()=>{},
    catalog:async()=>readReadingModelCatalog({agents:choices,sources:{hermes:choices.length?'ready':'empty',api:'unconfigured'}}),
    withWriter:async(_key,run)=>run(),
  });
  const catalog=await service.modelCatalog(work);
  assert.equal(await service.preferredAgent(work),null);
  await service.setPreferredAgent(work,catalog.agents[0]);
  assert.deepEqual(await service.preferredAgent(work),studio);
  choices=[{...studio,name:'Studio updated display label'}];
  assert.deepEqual(await service.preferredAgent(work),choices[0]);
  choices=[];
  assert.deepEqual((await service.agentPreference(work)).unavailable,studio);
  assert.equal((await service.modelCatalog(work)).sources?.hermes,'empty');
  assert.equal(data.size,1);
});
