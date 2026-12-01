import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {showMaterialMap} from '../src/work/material-map.ts';
import {fixture,source,operationA} from './helpers/reader-native-fixture.ts';

test('an accessible Work map preview exposes the saved hierarchy and returns focus to its exact opener',async()=>{
  const f=fixture(),lib=f.library(),w=await lib.createWorkspace(source,'阅读',operationA),map=await lib.loadOutlineMap(w);
  map.tree.children[0].text='<img src=x>合成章节';
  const dom=new JSDOM('<main><button>查看导图</button></main>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!,opener=root.querySelector('button')!;
  try{
    const close=showMaterialMap(root,{workId:source,id:map.mapDocumentId,title:{value:'大纲'},kind:'root',category:'map',classifiable:false,
      derived:{role:'reader-outline-map',sourceDocumentId:source,sourceTitle:'文章'}},map,opener);
    const dialog=root.querySelector<HTMLDialogElement>('dialog[data-work-material-map="'+map.mapDocumentId+'"]');
    assert.ok(dialog);assert.equal(dialog.hasAttribute('open'),true);
    assert.match(dialog.querySelector('details')?.textContent??'',/<img src=x>合成章节/);assert.equal(dialog.querySelector('img'),null);
    dialog.querySelector<HTMLButtonElement>('[data-material-map-close]')!.click();close();
    assert.equal(dialog.isConnected,false);assert.equal(dom.window.document.activeElement,opener);
  }finally{dom.window.close();}
});
