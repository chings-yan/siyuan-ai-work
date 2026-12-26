import {observeFirstBody} from './protyle-focus.ts';
import type {ReaderEditor} from './workspace.ts';

// SiYuan 3.8.4/3.8.10/3.9.0 registers an anonymous, one-shot document
// dragend handler in the synchronous Wysiwyg constructor. Its closure owns
// the editable element. destroy() does not unregister it. The public SDK
// exposes neither the callback nor a signal for this particular listener.
//
// Match only that known compiled callback and the exact options. If SiYuan
// changes the implementation, keep its default behaviour. Never synthesize
// drag events, patch prototypes, or remove all listeners of a given type.
const nativeReset=/^\(\)=>\{[\w$]+\(\),[\w$]+="",[\w$]+\(document\)\}$/;
type Observation={candidate?:WeakRef<EventListener>;ambiguous?:boolean};
const observing=new WeakMap<Document,Observation>();
const owned=new WeakMap<ReaderEditor,{doc:Document;callback:WeakRef<EventListener>}>();

export function createEmbeddedEditor(host:HTMLElement,create:()=>ReaderEditor):ReaderEditor{
  const doc=host.ownerDocument;
  const outer=observing.get(doc);
  if(outer){outer.ambiguous=true;return create();}
  if(!host.hasAttribute('data-reader-native')||Object.hasOwn(doc,'addEventListener')||
      doc.addEventListener!==doc.defaultView?.EventTarget.prototype.addEventListener)return create();

  const observation:Observation={};
  const add=doc.addEventListener;
  function register(this:Document,...args:Parameters<EventTarget['addEventListener']>){
    Reflect.apply(add,this,args);
    const [type,listener,options]=args;
    if(this===doc&&typeof listener==='function'&&observing.get(doc)===observation){
      try{focus?.documentListener(type,listener,options);}catch{observation.ambiguous=true;}
    }
    if(this!==doc||type!=='dragend'||typeof listener!=='function'||!options||typeof options!=='object'||
       observing.get(doc)!==observation)return;
    try{
      if(Object.getPrototypeOf(options)!==Object.prototype||Reflect.ownKeys(options).length!==1||Object.getOwnPropertyDescriptor(options,'once')?.value!==true||
         !nativeReset.test(Function.prototype.toString.call(listener)))return;
      if(observation.candidate)observation.ambiguous=true;
      else observation.candidate=new WeakRef(listener);
    }catch{observation.ambiguous=true;}
  }
  // Only shadow the inherited method on this document during new Protyle().
  // Forward every call unchanged. Leave wrappers installed by other plugins alone.
  let installed=false;
  try{installed=Reflect.defineProperty(doc,'addEventListener',{value:register,writable:true,configurable:true});}
  catch{/* A hardened host may not allow a per-document override. */}
  if(!installed)return create();
  observing.set(doc,observation);
  const focus=observeFirstBody(doc);
  let editor:ReaderEditor|undefined;
  try{
    editor=create();
  }finally{
    observing.delete(doc);
    if(Object.getOwnPropertyDescriptor(doc,'addEventListener')?.value===register)Reflect.deleteProperty(doc,'addEventListener');
    else observation.ambiguous=true;
    let native:ReaderEditor|undefined;
    try{
      if(!observation.ambiguous&&editor?.protyle?.element===host&&host.classList.contains('protyle')&&editor.protyle.getInstance?.()===editor)
        native=editor;
    }catch{/* Unrecognized SDK instances retain their native lifecycle. */}
    focus?.finish(native);
    if(native&&observation.candidate)owned.set(native,{doc,callback:observation.candidate});
  }
  return editor;
}

export function releaseEmbeddedDrag(editor:ReaderEditor){
  const registration=owned.get(editor);
  if(!registration)return;
  owned.delete(editor);
  const callback=registration.callback.deref();
  if(callback){
    try{registration.doc.removeEventListener('dragend',callback);}
    catch{/* Third-party wrappers must not prevent native destroy(). */}
  }
}
