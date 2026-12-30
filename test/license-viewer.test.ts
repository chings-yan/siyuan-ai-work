import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import path from 'node:path';
import {SettingsDialog} from '../src/work/settings-dialog.ts';

for (const name of ['siyuan-ai-collab','siyuan-hermes-workbench','../outside']) {
  test('settings load only packaged legal text on demand for '+name, async () => {
    const dom=new JSDOM('<body><button>设置</button></body>');
    const doc=dom.window.document, reads:string[]=[];
    Object.assign(dom.window, {
      siyuan:{config:{system:{workspaceDir:'workspace'}}},
      require:(module:string) => module==='path'?path:{promises:{
        lstat:async()=>({size:110,isFile:()=>true}),
        readFile:async(file:string)=>{reads.push(file);return '<img src=x>原始文本';}
      }},
    });
    const dialog=new SettingsDialog(doc,{pluginName:name,bridgeUrl:()=>'',bridgeStatus:()=>'',save:async()=>{}});
    dialog.open(doc.querySelector('button')!,'work');
    const root=doc.querySelector<HTMLDetailsElement>('[data-settings-pane="work"] [data-legal]')!;
    assert.ok(root);assert.equal(root.open,false);
    const files=['LICENSE','THIRD-PARTY-NOTICES.md','PRIVACY.md','LICENSE-LEGACY.md'];
    const items=[...root.querySelectorAll('details')];
    assert.equal(items.length,files.length);
    assert.deepEqual(reads,[]);
    root.open=true;
    for(const item of items){
      item.open=true;
      await new Promise(done=>dom.window.setTimeout(done,5));
      assert.equal(item.querySelectorAll('img').length,0);
      assert.match(item.querySelector('pre')!.textContent!,name.includes('..')?/未能读取/:/原始文本/);
    }
    assert.deepEqual(reads,name.includes('..')?[]:files.map(file=>path.join('workspace','data','plugins',name,file)));
    dom.window.close();
  });
}
