import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {createEmbeddedEditor} from '../src/reader/protyle-drag.ts';
import {finishEmbeddedBody,releaseEmbeddedBody} from '../src/reader/protyle-focus.ts';
import type {ReaderEditor} from '../src/reader/workspace.ts';

function fixture(t:TestContext){
  const dom=new JSDOM('<main data-reader-native></main>');
  t.after(()=>dom.window.close());
  const doc=dom.window.document,host=doc.querySelector('main')!,content=doc.createElement('div');
  host.className='protyle';host.append(content);
  const calls:string[]=[];
  const createElement=doc.createElement,add=doc.addEventListener;
  let body:HTMLElement;
  const create=(mode?:'error'|'unrecognized'|'replaced'|'foreign')=>createEmbeddedEditor(host,()=>{
    body=doc.createElement('div');
    body.className='protyle-wysiwyg';
    body.addEventListener('siyuan-editor-history',()=>calls.push('undo'));
    const tracker=Function('report','div','return ()=>{div.closest(".protyle-wysiwyg");report()}')(()=>calls.push('shared'),body);
    if(mode!=='unrecognized'){
      doc.addEventListener('selectionchange',tracker);
      doc.addEventListener('focusout',tracker,true);
    }
    body.addEventListener('compositionstart',()=>calls.push('ime'),true);
    body.addEventListener('touchend',()=>calls.push('touch'),{passive:false});
    if(mode==='replaced')body.addEventListener=add.bind(body);
    if(mode==='error')throw Error('load');
    content.append(body);
    const editor={protyle:{element:host,contentElement:content,getInstance:()=>mode==='foreign'?{}:editor}} as unknown as ReaderEditor;
    return editor;
  });
  const fire=(target:EventTarget,type:string)=>target.dispatchEvent(new dom.window.Event(type));
  return {host,doc,create,fire,calls,get body(){return body;},check(){
    assert.equal(doc.createElement,createElement);
    assert.equal(doc.addEventListener,add);
    assert.equal(Object.hasOwn(doc,'createElement'),false);
    assert.equal(Object.hasOwn(doc,'addEventListener'),false);
  }};
}

test('retiring the first native body releases only its own handlers and preserves shared document focus',t=>{
  const h=fixture(t),editor=h.create();
  h.check();
  h.body.addEventListener('focusin',Function('report','return ()=>{report("layout__wnd--active")}')(()=>h.calls.push('focus')));
  h.body.addEventListener('compositionstart',()=>h.calls.push('other'));
  finishEmbeddedBody(editor);
  assert.equal(Object.hasOwn(h.body,'addEventListener'),false);
  const run=()=>{
    h.fire(h.body,'siyuan-editor-history');h.fire(h.body,'compositionstart');
    h.fire(h.body,'touchend');h.fire(h.body,'focusin');h.fire(h.doc,'selectionchange');
  };
  run();assert.deepEqual(h.calls,['undo','ime','other','touch','focus','shared']);
  h.host.remove();h.calls.length=0;
  releaseEmbeddedBody(editor,h.body);
  run();assert.deepEqual(h.calls,['other','shared']);
});

test('foreign, live, replaced and unrecognized instances keep their listeners',t=>{
  for(const mode of ['foreign','live','replaced','unrecognized'] as const){
    const h=fixture(t),editor=h.create(mode==='live'?undefined:mode);
    h.check();finishEmbeddedBody(editor);
    assert.equal(Object.hasOwn(h.body,'addEventListener'),mode==='replaced');
    if(mode!=='live')h.host.remove();
    releaseEmbeddedBody(editor,h.body);
    h.fire(h.body,'siyuan-editor-history');assert.deepEqual(h.calls,['undo']);
  }
});

test('failed creation restores inherited methods and respects existing overrides',t=>{
  const h=fixture(t);
  assert.throws(()=>h.create('error'),/load/);
  h.check();assert.equal(Object.hasOwn(h.body,'addEventListener'),false);
  const custom=h.doc.createElement.bind(h.doc);
  h.doc.createElement=custom;
  const editor=h.create();finishEmbeddedBody(editor);h.host.remove();
  releaseEmbeddedBody(editor,h.body);h.fire(h.body,'siyuan-editor-history');
  assert.equal(h.doc.createElement,custom);assert.deepEqual(h.calls,['undo']);
});
