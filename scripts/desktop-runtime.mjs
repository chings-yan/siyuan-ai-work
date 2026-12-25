// SiYuan retains the text of index.js alongside the compiled script. Keep that
// entry small. A cached CommonJS factory still creates fresh state per activation.
import {createHash} from 'node:crypto';
import {buildSync} from 'esbuild';

const libraries = new Map([
  ['simple-mind-map/index.js', {name: 'map', label: '导图', entry: 'simple-mind-map/index.js'}],
  ['jszip', {name: 'epub', label: 'EPUB', entry: 'jszip/dist/jszip.min.js'}],
]);
export const desktopExternals = Object.freeze(['siyuan', ...libraries.keys()]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const ascii = text => text.replace(/[^\x00-\x7f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));

// Only the two pinned browser builds can leave the main bundle. No runtime
// specifier, URL, workspace setting or document content becomes a require path.
function buildLibrary(root, specifier) {
  const {name, label, entry} = libraries.get(specifier);
  const {outputFiles, metafile} = buildSync({
    absWorkingDir: root, entryPoints: [specifier], write: false, bundle: true,
    format: 'cjs', platform: 'browser', minify: true, metafile: true, charset: 'ascii',
    supported: {'template-literal': false}, preserveSymlinks: true, logLevel: 'silent',
  });
  const [output] = Object.values(metafile.outputs);
  if (outputFiles.length !== 1 || output.imports.length ||
      output.entryPoint.replaceAll('\\', '/') !== 'node_modules/' + entry ||
      Object.keys(metafile.inputs).some(path => !path.replaceAll('\\', '/').startsWith('node_modules/'))) {
    throw Error('Unexpected desktop dependency: ' + specifier);
  }
  // Node caches a factory, never the activated library or its DOM references.
  const bytes = Buffer.from('"use strict";module.exports=function(){const module={exports:{}},exports=module.exports;\n' +
    outputFiles[0].text + '\nreturn module.exports;\n};\n');
  const file = 'reader-' + name + '-' + digest(bytes) + '.cjs';
  const id = '__hwbDeferred_' + name;
  const error = ascii(JSON.stringify(label + '组件加载失败，请重试。若问题持续，请重新安装完整插件。'));
  return {
    file, bytes, inputs: metafile.inputs, output: {...output, bytes: bytes.length},
    // The relative require belongs to the .cjs file. SiYuan's injected require
    // is reserved for its SDK. Only successful loads are memoized.
    factory: 'const ' + id + '=()=>require("./' + file + '")();\n',
    activate: 'const ' + id + '_load=__hwbDeferred_create(' + id + ',' + error + ');\n',
    call: id + '_load',
  };
}

const loader = `function __hwbDeferred_create(init,message){
  let cached;
  return async function(){
    if(cached)return cached;
    await Promise.resolve();
    if(cached)return cached;
    try{
      const lib=init(),value=lib?.default??lib;
      if(typeof value!=="function")throw Error();
      return cached={default:value};
    }catch{throw Error(message);}
  };
}
`;

export function installDesktopRuntime(distribution, manifest, compiled, ts, root) {
  if (JSON.stringify(manifest.frontends) !== '["desktop"]' || !/^[a-z0-9][a-z0-9-]*$/.test(manifest.name)) {
    throw Error('Desktop entry only');
  }
  const source = compiled.outputFiles[0].text;
  const sf = ts.createSourceFile('index.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  if (compiled.outputFiles.length !== 1 || sf.parseDiagnostics.length || /__hostImport|__hwbDeferred_/.test(source)) {
    throw Error('Unknown runtime syntax');
  }
  const imports = Object.values(compiled.metafile?.outputs ?? {}).flatMap(output => output.imports);
  const external = new Set();
  for (const item of imports) {
    if (item.path === 'siyuan') continue;
    if (!root || !libraries.has(item.path) || item.kind !== 'dynamic-import' || !item.external) {
      throw Error('Unexpected external frontend entry');
    }
    external.add(item.path);
  }

  const dependencies = new Map();
  const replacements = [];
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [arg] = node.arguments;
      const specifier = ts.isStringLiteral(arg) ? arg.text : null;
      if (libraries.has(specifier)) {
        if (!external.has(specifier) || node.arguments.length !== 1) throw Error('Undeclared desktop dependency');
        if (!dependencies.has(specifier)) dependencies.set(specifier, buildLibrary(root, specifier));
        replacements.push([node.getStart(sf), node.end, dependencies.get(specifier).call + '()']);
        return;
      }
      // PDF.js comes from the browser's /stage/ origin, never Node's filesystem.
      replacements.push([node.expression.getStart(sf), node.expression.end, '__hostImport']);
    } else if (ts.isRegularExpressionLiteral(node)) {
      // esbuild charset=ascii skips regex literals. Keep the script Latin-1 in V8.
      // Only unescaped, BMP characters are eligible. Reject unfamiliar forms.
      const raw = node.getText(sf);
      if (/[^\x00-\x7f]/.test(raw)) {
        if (/\\[^\x00-\x7f]|[\ud800-\udfff]/.test(raw)) throw Error('Review regexp escaping');
        replacements.push([node.getStart(sf), node.end, ascii(raw)]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (external.size !== dependencies.size) throw Error('Missing desktop dependency import');
  let result = '', offset = 0;
  for (const [start, end, text] of replacements) {
    result += source.slice(offset, start) + text;
    offset = end;
  }
  result += source.slice(offset);
  if (/[^\x00-\x7f]/.test(result) || !result.includes('__hostImport(')) throw Error('Review runtime encoding and host imports');
  const chunks = [...dependencies.values()];
  const factory = Buffer.from('"use strict";' + (chunks.length ? loader : '') + chunks.map(c => c.factory).join('') +
    'module.exports=function(require,module,exports,__hostImport){' + chunks.map(c => c.activate).join('') + result + '\n};\n');
  const filename = 'runtime-' + digest(factory) + '.cjs';
  const bootstrap = '"use strict";const installer=window.require("path").join(window.siyuan.config.system.workspaceDir,"data","plugins",' +
    JSON.stringify(manifest.name) + ',' + JSON.stringify(filename) +
    ');window.require(installer)(require,module,exports,specifier=>import(specifier));\n';

  // A private rebrand may reuse the reviewed distribution with a new embedded
  // manifest. Don't ship a second, unreachable version of the public runtime.
  for (const name of distribution.plugin.keys()) {
    if (/^(?:runtime|reader-map|reader-epub)-[a-f0-9]{64}\.cjs$/.test(name)) distribution.plugin.delete(name);
  }
  distribution.plugin.set('index.js', Buffer.from(bootstrap));
  distribution.plugin.set(filename, factory);
  for (const chunk of chunks) {
    distribution.plugin.set(chunk.file, chunk.bytes);
    // Preserve the complete license / provenance graph for all package callers.
    Object.assign(compiled.metafile.inputs, chunk.inputs);
    compiled.metafile.outputs[chunk.file] = chunk.output;
  }
}
