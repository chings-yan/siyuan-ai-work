import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

// Test-only copies of SiYuan's host bundles. Never import or package these files here.
// The pinned commit's bytes match the official SiYuan desktop bundles used by the tests.
const commit='be17ed1e0510bb6371cb8a162e16898a697fa118';
const origin=`https://raw.githubusercontent.com/siyuan-note/siyuan/${commit}/app/stage/protyle/js/pdf/`;
const bundles=[
  {name:'pdf.min.mjs',bytes:534860,sha256:'9d619069bbbd04177b5f5c61a03dde704ac0a4f25efed0383b89843118c432db'},
  {name:'pdf.worker.min.mjs',bytes:1333774,sha256:'abf571765f5baae593fa04c335344ff14ef4d33915139a6381baf458411fb3b5'},
];
const defaultCache=fileURLToPath(new URL('../.cache/pdf-test-runtime/',import.meta.url));
const setupCommand='node scripts/prepare-pdf-test-runtime.mjs';

function runtimePaths(options){
  const overridePath=Object.hasOwn(options,'overridePath')?options.overridePath:process.env.HERMES_READER_PDFJS_PATH;
  if(overridePath!==undefined){
    if(typeof overridePath!=='string'||!overridePath.trim()){
      throw Error('PDF test runtime: HERMES_READER_PDFJS_PATH must name the official pdf.min.mjs file.');
    }
    const pdfPath=resolve(overridePath);
    return {paths:{pdfPath,workerPath:join(dirname(pdfPath),'pdf.worker.min.mjs')},override:true};
  }
  const cacheDir=resolve(options.cacheDir??defaultCache);
  return {paths:{pdfPath:join(cacheDir,bundles[0].name),workerPath:join(cacheDir,bundles[1].name)},override:false};
}

function verifyBytes(bytes,bundle){
  if(bytes.byteLength!==bundle.bytes){
    throw Error(`PDF test runtime: ${bundle.name} byte length mismatch (expected ${bundle.bytes}, received ${bytes.byteLength}).`);
  }
  if(createHash('sha256').update(bytes).digest('hex')!==bundle.sha256){
    throw Error(`PDF test runtime: ${bundle.name} SHA-256 mismatch; refusing unverified code.`);
  }
}

async function cachedBytes(path,bundle){
  let bytes;
  try{bytes=await readFile(path);}
  catch(error){if(error.code==='ENOENT')return undefined;throw error;}
  verifyBytes(bytes,bundle);
  return bytes;
}

/** Verify both files before any test imports the main bundle or starts its worker. */
export async function verifyPdfTestRuntime(options={}){
  const {paths,override}=runtimePaths(options);
  for(const [index,path] of [paths.pdfPath,paths.workerPath].entries()){
    if(await cachedBytes(path,bundles[index])===undefined){
      throw Error(override
        ? `PDF test runtime: HERMES_READER_PDFJS_PATH requires both verified official bundles; missing ${path}.`
        : `PDF test runtime is not prepared; run ${setupCommand} (or npm test). Missing ${path}.`);
    }
  }
  return paths;
}

/** Prepare only the ignored test cache; explicit overrides are read and verified only. */
export async function preparePdfTestRuntime(options={}){
  const {paths,override}=runtimePaths(options);
  if(override)return verifyPdfTestRuntime(options);
  const fetchImpl=options.fetchImpl??globalThis.fetch;
  const pending=[];
  for(const [index,path] of [paths.pdfPath,paths.workerPath].entries()){
    const bundle=bundles[index];
    if(await cachedBytes(path,bundle)!==undefined)continue;
    const response=await fetchImpl(origin+bundle.name,{redirect:'error',signal:AbortSignal.timeout(30000)});
    if(response.status!==200)throw Error(`PDF test runtime: ${bundle.name} download failed with HTTP ${response.status}.`);
    const bytes=Buffer.from(await response.arrayBuffer());
    verifyBytes(bytes,bundle);
    pending.push({path,bundle,bytes});
  }
  // Check every download before writing any file, then atomically install verified bytes.
  if(pending.length){
    const cacheDir=dirname(paths.pdfPath);
    await mkdir(cacheDir,{recursive:true});
    const staging=await mkdtemp(join(cacheDir,'.verified-'));
    try{
      for(const {bundle,bytes} of pending)await writeFile(join(staging,bundle.name),bytes,{flag:'wx',mode:0o600});
      for(const {path,bundle} of pending)await rename(join(staging,bundle.name),path);
    }finally{await rm(staging,{recursive:true,force:true});}
  }
  return verifyPdfTestRuntime(options);
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    await preparePdfTestRuntime();
    console.log(`PDF test runtime verified against SiYuan commit ${commit}.`);
  }catch(error){
    console.error(error instanceof Error?error.message:String(error));
    process.exitCode=1;
  }
}
