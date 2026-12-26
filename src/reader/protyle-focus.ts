import type {ReaderEditor} from './workspace.ts';

// In SiYuan 3.9.0 the document-wide focus tracker closes over the very
// first wysiwyg. Its shared listeners must stay installed. Once destroyed,
// that detached div's own input/undo handlers otherwise keep Protyle alive.
type Binding={type:string;listener:WeakRef<EventListener>;capture:boolean};
type Registration={body:HTMLElement;bindings:Binding[];finish:()=>boolean};
const registered=new WeakMap<ReaderEditor,Registration>();
const checked=new WeakSet<Document>();

export function observeFirstBody(doc:Document){
  const win=doc.defaultView;
  if(!win||checked.has(doc)||Object.hasOwn(doc,'createElement')||
    doc.createElement!==win.Document.prototype.createElement)return;
  const create=doc.createElement,add=win.EventTarget.prototype.addEventListener;
  // At most one newly created div shadows addEventListener. As soon as the
  // constructor moves on, return the previous div to its inherited method.
  // Neither the window's prototypes nor an existing element are changed.
  const bindings:Binding[]=[];
  let candidate:HTMLElement|undefined,body:HTMLElement|undefined,tracker:EventListener|undefined;
  let confirmed=false,loading=false;
  const restore=()=>{
    if(!candidate)return true;
    const el=candidate;
    candidate=undefined;
    return Object.getOwnPropertyDescriptor(el,'addEventListener')?.value===record&&Reflect.deleteProperty(el,'addEventListener');
  };
  function record(this:HTMLElement,...args:Parameters<EventTarget['addEventListener']>){
    Reflect.apply(add,this,args);
    const [type,listener,options]=args;
    if(this!==candidate||typeof listener!=='function')return;
    if(!body){
      // The SDK installs editor history immediately after creating its div.
      if(type!=='siyuan-editor-history'||this.className!=='protyle-wysiwyg')return;
      body=this;
    }
    // afterOnGet adds just one more focus handler before calling after().
    // Ignore any unrelated plugins that attach during the asynchronous load.
    try{
      if(loading&&(type!=='focusin'||!Function.prototype.toString.call(listener).includes('layout__wnd--active')))return;
      if(options&&typeof options==='object'){
        // The SDK's long-press recognizer must be able to preventDefault
        // on touchend. Its non-passive callback also holds the editor.
        const passive=Object.getOwnPropertyDescriptor(options,'passive')?.value;
        if(Reflect.ownKeys(options).length!==1||!(passive===true||type==='touchend'&&passive===false))return;
      }
      bindings.push({type,listener:new WeakRef(listener),capture:options===true});
    }catch{/* A third-party options object may be opaque. */}
  }
  function createElement(this:Document,...args:Parameters<Document['createElement']>){
    const el=Reflect.apply(create,this,args);
    if(this===doc&&!body&&args[0]==='div'){
      restore();
      if(!Object.hasOwn(el,'addEventListener')&&el.addEventListener===add&&
        Reflect.defineProperty(el,'addEventListener',{value:record,writable:true,configurable:true}))candidate=el;
    }
    return el;
  }
  try{if(!Reflect.defineProperty(doc,'createElement',{value:createElement,writable:true,configurable:true}))return;}
  catch{return;}
  return {
    documentListener(type:string,listener:EventListener,options?:boolean|AddEventListenerOptions){
      if(!body)return;
      if(type==='selectionchange'&&Function.prototype.toString.call(listener).includes('.closest(".protyle-wysiwyg")'))tracker=listener;
      if(type==='focusout'&&options===true&&listener===tracker)confirmed=true;
    },
    finish(editor?:ReaderEditor){
      const unchanged=Object.getOwnPropertyDescriptor(doc,'createElement')?.value===createElement&&Reflect.deleteProperty(doc,'createElement');
      try{
        if(unchanged&&editor&&body&&body.parentElement===editor.protyle.contentElement){
          checked.add(doc);
          if(confirmed){
            loading=true;
            registered.set(editor,{body,bindings,finish:restore});
            return;
          }
        }
      }catch{/* Unrecognized host instances retain native behaviour. */}
      restore();
    }
  };
}

export function finishEmbeddedBody(editor:ReaderEditor){
  const registration=registered.get(editor);
  if(registration&&!registration.finish())registered.delete(editor);
}

export function releaseEmbeddedBody(editor:ReaderEditor,body:Element){
  const registration=registered.get(editor);
  registered.delete(editor);
  if(!registration||body!==registration.body||body.isConnected||
     body.removeEventListener!==body.ownerDocument.defaultView?.EventTarget.prototype.removeEventListener)return;
  for(const {type,listener,capture} of registration.bindings){
    const callback=listener.deref();
    if(callback)body.removeEventListener(type,callback,capture);
  }
}
