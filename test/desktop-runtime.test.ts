import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {buildSync} from 'esbuild';
import {JSDOM} from 'jsdom';
// @ts-expect-error build-only helper
import {desktopExternals,installDesktopRuntime} from '../scripts/desktop-runtime.mjs';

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


test('desktop chunks are local, content-addressed and lazy, retry failed loads and isolate activations', async t => {
  const root = process.cwd();
  const compiled = buildSync({
    absWorkingDir: root, write: false, bundle: true, platform: 'browser', format: 'cjs',
    external: desktopExternals, metafile: true, minify: true, charset: 'ascii',
    stdin: {contents: 'module.exports={map:()=>import("simple-mind-map/index.js"),epub:()=>import("jszip"),pdf:url=>import(url)};'},
  });
  const stale = 'runtime-' + '0'.repeat(64) + '.cjs';
  const plugin = new Map([[stale, Buffer.from('stale')], ['bridge/other.cjs', Buffer.from('preserve')]]);
  installDesktopRuntime({plugin}, desktop, compiled, ts, root);
  assert.ok(!plugin.has(stale));
  assert.ok(plugin.has('bridge/other.cjs'));
  const names = [...plugin.keys()].filter(key => !key.includes('/') && key.endsWith('.cjs'));
  assert.equal(names.length, 3);
  for (const name of names) {
    const hash = createHash('sha256').update(plugin.get(name)!).digest('hex');
    assert.equal(name.slice(-68), hash + '.cjs');
  }
  const inputs = Object.keys(compiled.metafile.inputs);
  assert.ok(inputs.some(key => key.endsWith('/jszip/dist/jszip.min.js')));
  assert.ok(inputs.some(key => key.endsWith('/simple-mind-map/index.js')));
  const runtime = plugin.get(names.find(name => name.startsWith('runtime-'))!)!.toString();
  assert.ok(runtime.length < 5000, 'The activation factory should not contain either browser library');
  const dom = new JSDOM('');
  t.after(() => dom.window.close());
  const loaded: string[] = [];
  const commonjs = (source: string) => {
    const module: {exports: any} = {exports: {}};
    runInNewContext(source, {
      module, window: dom.window, document: dom.window.document, navigator: dom.window.navigator,
      setTimeout, clearTimeout, setImmediate, clearImmediate, TextDecoder, TextEncoder,
      require: (path: string) => {
        assert.match(path, /^\.\/reader-(map|epub)-[a-f0-9]{64}\.cjs$/);
        loaded.push(path);
        if (loaded.length === 1) throw Error('missing file under a private workspace path');
        return commonjs(plugin.get(path.slice(2))!.toString());
      },
    });
    return module.exports;
  };
  const factory = commonjs(runtime);
  const activate = () => {
    const target = {exports: {} as any};
    factory(() => assert.fail('Unexpected SDK require'), target, target.exports, (url: string) => 'host:' + url);
    return target.exports;
  };
  const a = activate();
  assert.equal(await a.pdf('/stage/pdf.mjs'), 'host:/stage/pdf.mjs');
  assert.equal(await a.pdf('jszip'), 'host:jszip');
  assert.equal(loaded.length, 0);
  await assert.rejects(a.epub(), (err: Error) => /EPUB.*重试/.test(err.message) && !err.message.includes('private'));
  const [first, second] = await Promise.all([a.epub(), a.epub()]);
  assert.equal(first, second);
  assert.equal(loaded.length, 2);
  assert.ok(loaded.every(name => name.startsWith('./reader-epub-')));
  const archive = new first.default();
  const bytes = await archive.file('mimetype', 'application/epub+zip').generateAsync({type: 'uint8array'});
  assert.equal(await (await first.default.loadAsync(bytes)).file('mimetype').async('string'), 'application/epub+zip');
  const map = await a.map();
  assert.equal(typeof map.default, 'function');
  assert.equal(await a.map(), map);
  assert.match(loaded[2], /^\.\/reader-map-/);
  assert.equal(loaded.length, 3);
  assert.notEqual((await activate().epub()).default, first.default);
});

test('desktop runtime rejects non-dynamic dependencies, unreviewed paths and incomplete build metadata', () => {
  const pack = (path: string, kind: string) => installDesktopRuntime({plugin: new Map()}, desktop, {
    outputFiles: [{text: 'module.exports=url=>import(url);'}],
    metafile: {inputs: {}, outputs: {'index.js': {imports: [{path, kind, external: true}]}}},
  }, ts, process.cwd());
  assert.throws(() => pack('jszip', 'require-call'), /Unexpected external/);
  assert.throws(() => pack('../jszip', 'dynamic-import'), /Unexpected external/);
  assert.throws(() => pack('simple-mind-map/index.js', 'dynamic-import'), /Missing desktop dependency/);
  assert.throws(() => build('import("jszip");import(url);'), /Undeclared desktop dependency/);
  assert.throws(() => build('const __hwbDeferred_map=0;import(url);'), /Unknown runtime/);
});
