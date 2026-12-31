import {build} from 'esbuild';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {readFile,lstat} from 'node:fs/promises';
import {createHash} from 'node:crypto';

const resources={
  chi_sim:'a5fcb6f0db1e1d6d8522f39db4e848f05984669172e584e8d76b6b3141e1f730',
  eng:'7d4322bd2a7749724879683fc3912cb542f19906c83bcc1a52132556427170b2'
};
export async function buildShot(root,plugin){
  const req=createRequire(join(root,'package.json'));
  const inputs=new Set();
  for(const [file,entry] of [
    ['desktop','scripts/shot/desktop.cjs'],
    ['ocr','scripts/shot/ocr-entry.mjs'],
    ['worker','node_modules/tesseract.js/src/worker-script/node/index.js'],
  ]){
    const output=await build({absWorkingDir:root,entryPoints:[entry],platform:'node',format:'cjs',target:'node20',
      bundle:true,write:false,metafile:true,charset:'ascii',minify:true,preserveSymlinks:true,
      external:['electron'],banner:{js:file==='desktop'?'':'globalThis.fetch=()=>{throw Error("Offline OCR only")};'},
      plugins:[{name:'local-ocr',setup(builder){
        builder.onResolve({filter:/^tesseract\.js-core\//},()=>({path:join(root,'node_modules','tesseract.js-core','tesseract-core-lstm.js')}));
        builder.onResolve({filter:/^node-fetch$/},()=>({path:'offline',namespace:'local'}));
        builder.onLoad({filter:/.*/,namespace:'local'},()=>({contents:'module.exports=globalThis.fetch;'}));
      }}]});
    for(const path of Object.keys(output.metafile.inputs))if(path!=='local:offline')inputs.add(path.replaceAll('\\','/'));
    plugin.set('screenshot/'+file+'.cjs',Buffer.from(output.outputFiles[0].contents));
  }
  const wasm=await readFile(req.resolve('tesseract.js-core/tesseract-core-lstm.wasm'));
  if(createHash('sha256').update(wasm).digest('hex')!=='66b17df6e20c5329a17ffa9c202a47eaa3e32500b253d4c7f38e7f2bc01457c3')
    throw Error('Changed OCR runtime');
  plugin.set('screenshot/tesseract-core-lstm.wasm',wasm);
  for(const [lang,digest] of Object.entries(resources)){
    const name=lang+'.traineddata',path=join(root,'assets','ocr',name);
    if(!(await lstat(path)).isFile())throw Error('Missing OCR model');
    const bytes=await readFile(path);
    if(createHash('sha256').update(bytes).digest('hex')!==digest)throw Error('Changed OCR model');
    plugin.set('screenshot/ocr/'+name,bytes);
  }
  return [...inputs];
}
