import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
// @ts-expect-error build-only helper
import {installDesktopRuntime} from '../scripts/desktop-runtime.mjs';

const desktop={frontends:['desktop'],name:'test-reader'};
function build(source:string,manifest=desktop){
 const plugin=new Map<string,Buffer>();
 installDesktopRuntime({plugin},manifest,{outputFiles:[{text:source}]},ts);
 return plugin;
}
test('desktop runtime keeps source in a single immutable factory with fresh plugin state and host PDF imports',async()=>{
 const plugin=build('let n=0;module.exports={next:()=>++n,sdk:require("siyuan"),literal:"import(fake)",check:/[一-龥]/,pdf:url=>import(url)};');
 const entry=plugin.get('index.js')!.toString();
 const name=entry.match(/runtime-[a-f0-9]{64}\.cjs/)![0];
 const bytes=plugin.get(name)!;
 assert.equal(name,'runtime-'+createHash('sha256').update(bytes).digest('hex')+'.cjs');
 const factory=bytes.toString();assert.doesNotMatch(factory,/[^\x00-\x7f]/);
 const module={exports:null as any};
 runInNewContext(factory,{module});
 const sdk={};const load=()=>{
  const target={exports:{} as any};
  module.exports((key:string)=>key==='siyuan'?sdk:undefined,target,target.exports,(url:string)=>Promise.resolve('host:'+url));
  return target.exports;
 };
 const a=load(),b=load();
 assert.equal(a.next(),1);assert.equal(a.next(),2);assert.equal(b.next(),1);
 assert.equal(a.sdk,sdk);assert.ok(a.check.test('读'));assert.ok(!a.check.test('abc'));
 assert.equal(a.literal,'import(fake)');
 assert.equal(await a.pdf('/stage/pdf.mjs'),'host:/stage/pdf.mjs');
});
test('desktop runtime rejects browser targets and unexpected source forms before packing',()=>{
 assert.throws(()=>build('import(url)',{...desktop,frontends:['browser-desktop']}));
 assert.throws(()=>build('import(url)',{...desktop,name:'../other'}));
 assert.throws(()=>build('import(missing'));
 assert.throws(()=>build('const __hostImport=0;import(url)'));
 assert.throws(()=>build('import(url);const regex=/😀/u;'));
});
