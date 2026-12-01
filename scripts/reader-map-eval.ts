// Offline, source-only evaluation. This command never contacts a model or reads any SiYuan data.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {mapPrompt} from './reader-map-a2a-protocol.mjs';
import {readGeneratedTree} from '../src/reader/work-map-types.ts';
import {readQualityTree,summarizeMapRoles} from '../src/reader/map-quality.ts';
import type {ReaderTreeNode} from '../src/reader/contracts.ts';

interface Sample {id:string;title:string;text:string;focus:string}
const evalSourceId='20261120000000-sample1';
async function samples(set:string):Promise<Sample[]> {
  if(set!=='samples'&&set!=='holdout')throw Error('样文组只支持 samples 或 holdout');
  return JSON.parse(await readFile(new URL('../test/fixtures/reader-map-quality-'+set+'.json',import.meta.url),'utf8'));
}
function counts(tree:ReaderTreeNode){
  let nodes=0,quoted=0,located=0;const stack=[tree];
  while(stack.length){const n=stack.pop()!;nodes++;if(n.sourceRefs[0]?.quote)quoted++;if(n.sourceRefs[0]?.passage)located++;stack.push(...n.children);}
  return {nodes,quoted,located};
}
export async function evaluate(mode:string,version:string,set:string,answerFile?:string){
  if(!['v1','v2'].includes(version))throw Error('生成协议只支持 v1 或 v2');
  const cases=await samples(set);
  if(mode==='prompts'&&!answerFile)return cases.map(c=>({id:c.id,prompt:version==='v2'?mapPrompt(c.title,c.text,{qualityVersion:2,focus:c.focus}):mapPrompt(c.title,c.text)}));
  if(mode!=='check'||!answerFile)throw Error('用法：reader-map-eval.ts prompts v1|v2 samples|holdout，或 check v1|v2 samples|holdout responses.json');
  const outputs:unknown=JSON.parse(await readFile(answerFile,'utf8'));
  if(!outputs||typeof outputs!=='object'||Array.isArray(outputs)||Object.keys(outputs).length!==cases.length||cases.some(c=>!Object.hasOwn(outputs,c.id)))throw Error('每篇样文都需要一条原始模型回复');
  return cases.map(c=>{
    const raw=(outputs as Record<string,unknown>)[c.id];if(typeof raw!=='string')throw Error('回复文件的值应为原始回复字符串');
    const digest=createHash('sha256').update(c.text).digest('hex');
    try{
      if(version==='v1'){const map=readGeneratedTree(raw,evalSourceId,digest,c.text);return {id:c.id,status:'accepted',...counts(map.tree)};}
      const map=readQualityTree(raw,evalSourceId,digest,c.text,c.focus);
      return {id:c.id,status:'accepted',...counts(map.tree),roles:summarizeMapRoles(map.tree),quality:map.quality};
    }catch(e){return {id:c.id,status:'rejected',reason:e instanceof Error?e.message:String(e)};}
  });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [mode,version,set,file]=process.argv.slice(2);
  evaluate(mode,version,set,file).then(rows=>{console.log(JSON.stringify(rows,null,2));if(rows.some(r=>'status' in r&&r.status==='rejected'))process.exitCode=1;}).catch(e=>{console.error(e.message);process.exitCode=2;});
}
