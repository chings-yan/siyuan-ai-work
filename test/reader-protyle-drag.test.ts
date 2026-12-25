import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {JSDOM} from 'jsdom';
import {createEmbeddedEditor,releaseEmbeddedDrag} from '../src/reader/protyle-drag.ts';
import type {ReaderEditor} from '../src/reader/workspace.ts';

function fixture(t:TestContext){
  const dom=new JSDOM('<main></main>');
  t.after(()=>dom.window.close());
  const doc=dom.window.document,events:string[]=[];
  const listener=(name:string):EventListener=>
    Function('document','reset','clear','let d;return ()=>{reset(),d="",clear(document)}')(doc,()=>events.push(name),()=>{});
  function create(install:()=>void,foreign=false){
    const host=doc.createElement('div');
    host.dataset.readerNative='';
    return createEmbeddedEditor(host,()=>{
      host.className='protyle';
      install();
      const editor={protyle:{element:host,getInstance:()=>foreign?{}:editor}} as unknown as ReaderEditor;
      return editor;
    });
  }
  return {doc,events,listener,create,drag:()=>doc.dispatchEvent(new dom.window.Event('dragend'))};
}

test('native cleanup uses exact document, editor, callback and capture mode',t=>{
  const {doc,create,listener,drag,events}=fixture(t);
  const first=listener('first');
  const a=create(()=>{
    doc.addEventListener('dragend',first,{once:true});
    doc.addEventListener('dragend',listener('capture'),{once:true,capture:true});
    doc.addEventListener('dragend',listener('ordinary'));
    doc.addEventListener('dragend',()=>events.push('unrelated'),{once:true});
  });
  const b=create(()=>doc.addEventListener('dragend',listener('second'),{once:true}));
  releaseEmbeddedDrag(a);releaseEmbeddedDrag(a);
  drag();
  assert.deepEqual(events,['capture','ordinary','unrelated','second']);
  releaseEmbeddedDrag(b);
  drag();
  assert.equal(events.at(-1),'ordinary');
});

test('unknown ownership, ambiguity and nested creation leave native listeners alone',t=>{
  const {doc,create,listener,drag,events}=fixture(t);
  const add=(name:string)=>doc.addEventListener('dragend',listener(name),{once:true});
  releaseEmbeddedDrag(create(()=>add('foreign'),true));
  releaseEmbeddedDrag(create(()=>{add('one');add('two');}));
  releaseEmbeddedDrag(create(()=>{releaseEmbeddedDrag(create(()=>add('nested')));}));
  drag();
  assert.deepEqual(events,['foreign','one','two','nested']);
});

test('constructor exceptions restore the inherited descriptor even on a failed open',t=>{
  const {doc,create}=fixture(t);
  const original=doc.addEventListener;
  assert.throws(()=>create(()=>{throw Error('interrupted');}),/interrupted/);
  assert.equal(doc.addEventListener,original);
  assert.equal(Object.hasOwn(doc,'addEventListener'),false);
});

test('pre-existing and newly installed document overrides are preserved',t=>{
  const {doc,create,listener,drag,events}=fixture(t);
  const custom=doc.addEventListener.bind(doc);
  releaseEmbeddedDrag(create(()=>{doc.addEventListener=custom;}));
  assert.equal(doc.addEventListener,custom);
  releaseEmbeddedDrag(create(()=>doc.addEventListener('dragend',listener('custom'),{once:true})));
  assert.equal(doc.addEventListener,custom);
  drag();assert.deepEqual(events,['custom']);
});

test('locked documents fall back to the SDK without retrying creation',t=>{
  const {doc,create,listener,drag,events}=fixture(t);
  const add=doc.addEventListener;
  Object.defineProperty(doc,'addEventListener',{value:add,writable:false,configurable:false});
  let count=0;
  releaseEmbeddedDrag(create(()=>{count++;doc.addEventListener('dragend',listener('original'),{once:true});}));
  drag();assert.deepEqual(events,['original']);assert.equal(count,1);
});

test('inactive SDK versions or nonstandard listener options cannot block native teardown',t=>{
  const {doc,create,listener,drag,events}=fixture(t);
  const inherited=Object.assign(Object.create({capture:true}),{once:true});
  const editor=create(()=>{
    doc.addEventListener('dragend',listener('native'),{once:true});
    doc.addEventListener('dragend',listener('inherited'),inherited);
    doc.addEventListener('dragend',listener('table'),{once:true,signal:new doc.defaultView!.AbortController().signal});
  });
  releaseEmbeddedDrag(editor);drag();
  assert.deepEqual(events,['inherited','table']);
});
