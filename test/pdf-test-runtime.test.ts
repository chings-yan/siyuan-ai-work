import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp, mkdir, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
// @ts-expect-error -- test setup is a plain Node ESM script.
import {preparePdfTestRuntime, verifyPdfTestRuntime} from '../scripts/prepare-pdf-test-runtime.mjs';

const execute=promisify(execFile);
const script=fileURLToPath(new URL('../scripts/prepare-pdf-test-runtime.mjs',import.meta.url));
const filenames=['pdf.min.mjs','pdf.worker.min.mjs'] as const;
const origin='https://raw.githubusercontent.com/siyuan-note/siyuan/be17ed1e0510bb6371cb8a162e16898a697fa118/app/stage/protyle/js/pdf/';

async function fixture(t:TestContext){
  const root=await mkdtemp(join(tmpdir(),'hermes-pdf-runtime-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  return {root,cacheDir:join(root,'cache')};
}
async function officialBytes(){
  const paths=await verifyPdfTestRuntime();
  return [await readFile(paths.pdfPath),await readFile(paths.workerPath)];
}
async function writeRuntime(directory:string,bytes:Buffer[]){
  await mkdir(directory,{recursive:true});
  for(const [index,name] of filenames.entries())await writeFile(join(directory,name),bytes[index]);
}
async function cacheEntries(directory:string){
  return readdir(directory).catch((error:NodeJS.ErrnoException)=>{
    if(error.code==='ENOENT')return [];
    throw error;
  });
}
const offline=async()=>{throw Error('Unexpected network access');};
const corrupt=(bytes:Buffer)=>{const changed=Buffer.from(bytes);changed[changed.length-1]^=1;return changed;};

test('PDF test setup downloads the pinned official pair and verifies bytes before caching',async t=>{
  const {cacheDir}=await fixture(t),bytes=await officialBytes(),requests:string[]=[];
  const result=await preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:async(url:string,options:RequestInit)=>{
    requests.push(url);assert.equal(options.redirect,'error');
    const index=filenames.findIndex(name=>url===origin+name);
    assert.notEqual(index,-1,'only the pinned official URLs may be requested');
    return new Response(new Uint8Array(bytes[index]));
  }});
  assert.deepEqual(requests,filenames.map(name=>origin+name));
  assert.deepEqual(result,{pdfPath:join(cacheDir,filenames[0]),workerPath:join(cacheDir,filenames[1])});
  for(const [index,name] of filenames.entries())assert.deepEqual(await readFile(join(cacheDir,name)),bytes[index]);
  assert.deepEqual((await cacheEntries(cacheDir)).sort(),[...filenames].sort());
});

test('a complete verified PDF test cache can be reused without network access',async t=>{
  const {cacheDir}=await fixture(t);await writeRuntime(cacheDir,await officialBytes());
  assert.deepEqual(await preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:offline}),{
    pdfPath:join(cacheDir,filenames[0]),workerPath:join(cacheDir,filenames[1]),
  });
  assert.deepEqual(await verifyPdfTestRuntime({cacheDir,overridePath:undefined}),{
    pdfPath:join(cacheDir,filenames[0]),workerPath:join(cacheDir,filenames[1]),
  });
});

test('direct PDF test loading fails with a setup command when the cache is missing',async t=>{
  const {cacheDir}=await fixture(t);
  await assert.rejects(verifyPdfTestRuntime({cacheDir,overridePath:undefined}),/node scripts\/prepare-pdf-test-runtime\.mjs/);
  assert.deepEqual(await cacheEntries(cacheDir),[]);
});

test('same-length corruption of either cached PDF bundle fails closed before reuse or repair',async t=>{
  const {cacheDir}=await fixture(t),bytes=await officialBytes();
  for(const [index,name] of filenames.entries()){
    await writeRuntime(cacheDir,bytes);
    const changed=corrupt(bytes[index]);await writeFile(join(cacheDir,name),changed);
    await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:offline}),/SHA-256/);
    await assert.rejects(verifyPdfTestRuntime({cacheDir,overridePath:undefined}),/SHA-256/);
    assert.deepEqual(await readFile(join(cacheDir,name)),changed);
  }
});

test('a downloaded PDF bundle with a wrong hash is never cached even when the other bundle is valid',async t=>{
  const {cacheDir}=await fixture(t),bytes=await officialBytes();
  for(const invalidIndex of [0,1]){
    await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:async(url:string)=>{
      const index=filenames.findIndex(name=>url===origin+name);
      assert.notEqual(index,-1);
      return new Response(new Uint8Array(index===invalidIndex?corrupt(bytes[index]):bytes[index]));
    }}),/SHA-256/);
    assert.deepEqual(await cacheEntries(cacheDir),[]);
  }
});

test('a truncated PDF runtime download fails the byte-length check without creating cache files',async t=>{
  const {cacheDir}=await fixture(t);
  await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:async()=>new Response('truncated')}),/byte length/);
  assert.deepEqual(await cacheEntries(cacheDir),[]);
});

test('HTTP errors preparing the PDF test runtime fail closed without cache files',async t=>{
  const {cacheDir}=await fixture(t);
  await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:async()=>new Response('Unavailable',{status:503})}),/HTTP 503/);
  assert.deepEqual(await cacheEntries(cacheDir),[]);
});

test('network errors preparing the PDF test runtime fail closed without cache files',async t=>{
  const {cacheDir}=await fixture(t);
  await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath:undefined,fetchImpl:async()=>{throw Error('synthetic network failure');}}),/network failure/);
  assert.deepEqual(await cacheEntries(cacheDir),[]);
});

test('an explicit official PDF runtime override verifies both adjacent files without downloads',async t=>{
  const {root,cacheDir}=await fixture(t),overrideDir=join(root,'official');
  await writeRuntime(overrideDir,await officialBytes());
  const overridePath=join(overrideDir,filenames[0]);
  const expected={pdfPath:overridePath,workerPath:join(overrideDir,filenames[1])};
  assert.deepEqual(await preparePdfTestRuntime({cacheDir,overridePath,fetchImpl:offline}),expected);
  assert.deepEqual(await verifyPdfTestRuntime({cacheDir,overridePath}),expected);
  assert.deepEqual(await cacheEntries(cacheDir),[]);
});

test('a mismatched explicit PDF runtime override cannot fall back to a valid default cache',async t=>{
  const {root,cacheDir}=await fixture(t),overrideDir=join(root,'override'),bytes=await officialBytes();
  await writeRuntime(cacheDir,bytes);
  for(const [index,name] of filenames.entries()){
    await writeRuntime(overrideDir,bytes);await writeFile(join(overrideDir,name),corrupt(bytes[index]));
    const options={cacheDir,overridePath:join(overrideDir,filenames[0])};
    await assert.rejects(preparePdfTestRuntime({...options,fetchImpl:offline}),/SHA-256/);
    await assert.rejects(verifyPdfTestRuntime(options),/SHA-256/);
  }
});

test('missing or empty explicit PDF runtime overrides fail instead of selecting the default cache',async t=>{
  const {root,cacheDir}=await fixture(t),overrideDir=join(root,'override'),bytes=await officialBytes();
  await writeRuntime(cacheDir,bytes);
  await mkdir(overrideDir);await writeFile(join(overrideDir,filenames[0]),bytes[0]);
  for(const overridePath of ['',join(root,'absent',filenames[0]),join(overrideDir,filenames[0])]){
    await assert.rejects(preparePdfTestRuntime({cacheDir,overridePath,fetchImpl:offline}),/HERMES_READER_PDFJS_PATH/);
    await assert.rejects(verifyPdfTestRuntime({cacheDir,overridePath}),/HERMES_READER_PDFJS_PATH/);
  }
});

test('the PDF setup command rejects an invalid environment override without executing its contents',async t=>{
  const {root}=await fixture(t),marker=join(root,'executed'),overridePath=join(root,filenames[0]);
  await writeFile(overridePath,`import {writeFileSync} from 'node:fs';writeFileSync(${JSON.stringify(marker)},'executed');`);
  await assert.rejects(execute(process.execPath,[script],{
    cwd:root,env:{...process.env,HERMES_READER_PDFJS_PATH:overridePath},timeout:10000,
  }),(error:any)=>{
    assert.equal(error.code,1);assert.match(error.stderr,/PDF test runtime.*byte length/);return true;
  });
  await assert.rejects(readFile(marker),{code:'ENOENT'});
});
