// The desktop loader retains the text of index.js alongside its compiled script.
// Ship an immutable, content-addressed CommonJS factory. The host calls the
// factory with fresh module state on each activation, even on a cache hit.
import {createHash} from 'node:crypto';
export function installDesktopRuntime(distribution,manifest,compiled,ts){
 if(JSON.stringify(manifest.frontends)!=='["desktop"]'||!/^[a-z0-9][a-z0-9-]*$/.test(manifest.name))throw Error('Desktop entry only');
 const source=compiled.outputFiles[0].text;
 const sf=ts.createSourceFile('index.js',source,ts.ScriptTarget.Latest,false,ts.ScriptKind.JS);
 if(sf.parseDiagnostics.length||source.includes('__hostImport'))throw Error('Unknown runtime syntax');
 const replacements=[];
 const visit=node=>{
  if(node.kind===ts.SyntaxKind.ImportKeyword){
   // PDF.js comes from the browser's /stage/ origin, never Node's filesystem.
   replacements.push([node.getStart(sf),node.end,'__hostImport']);
  }else if(ts.isRegularExpressionLiteral(node)){
   // esbuild charset=ascii skips regex literals. Keep the script Latin-1 in V8.
   // Only unescaped, BMP characters are eligible. Reject unfamiliar forms.
   const raw=node.getText(sf);
   if(/[^\x00-\x7f]/.test(raw)){
    if(/\\[^\x00-\x7f]|[\ud800-\udfff]/.test(raw))throw Error('Review regexp escaping');
    replacements.push([node.getStart(sf),node.end,raw.replace(/[^\x00-\x7f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))]);
   }
  }
  ts.forEachChild(node,visit);
 };
 visit(sf);
 let result='',offset=0;
 for(const [start,end,text] of replacements){result+=source.slice(offset,start)+text;offset=end;}
 result+=source.slice(offset);
 if(/[^\x00-\x7f]/.test(result)||!result.includes('__hostImport('))throw Error('Review runtime encoding and host imports');
 const factory=Buffer.from('"use strict";module.exports=function(require,module,exports,__hostImport){'+result+'\n};\n');
 const filename='runtime-'+createHash('sha256').update(factory).digest('hex')+'.cjs';
 const bootstrap='"use strict";const installer=window.require("path").join(window.siyuan.config.system.workspaceDir,"data","plugins",'+JSON.stringify(manifest.name)+','+JSON.stringify(filename)+');window.require(installer)(require,module,exports,specifier=>import(specifier));\n';
 distribution.plugin.set('index.js',Buffer.from(bootstrap));
 distribution.plugin.set(filename,factory);
}
