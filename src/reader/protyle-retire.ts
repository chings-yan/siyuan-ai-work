import type {ReaderEditor} from './workspace.ts';
import {releaseEmbeddedBody} from './protyle-focus.ts';

// SiYuan 3.8 can hold an embedded Protyle until the next dragend. Its
// native destroy() aborts observers and records the *calling stack* on the
// abort reason, keeping the complete Reader tab alive. A top-level function
// on a fresh stack prevents that edge without touching host listeners.
export async function retireClosedEditor(editor:ReaderEditor,host:HTMLElement,content:HTMLElement,onError:(error:unknown)=>void,flushed:boolean){
  // Ctrl+W may arrive during composition or while the last keystroke is still
  // debounced. Keep the editor intact until SiYuan settles its transactions.
  if(!flushed&&editor.flushPendingTransactions){
    try{await editor.flushPendingTransactions();}
    catch(error){
      // Let the SDK finish its own teardown, but don't erase a failed input.
      try{editor.destroy();}catch(destroyError){onError(destroyError);}
      onError(error);
      return;
    }
  }
  const body=content.querySelector(':scope > .protyle-wysiwyg');
  // Some controls are detached by destroy(), but retained by the SDK.
  // Capture only this editor's own chrome, never a nested editable block.
  // Leave the scrollbar in its detached parent. SiYuan schedules a final
  // resize that reads scroll.element.parentElement after destroy().
  const chrome=Array.from(host.children).filter(node=>node.matches(
    '.protyle-toolbar,.protyle-preview,.protyle-gutters,.protyle-table-control,.protyle-util,.protyle-hint'
  ));
  try{
    editor.destroy();
    if(host.parentNode||content.parentElement!==host)return;
    if(body?.parentElement===content){releaseEmbeddedBody(editor,body);body.replaceChildren();}
    content.replaceChildren();
    content.remove();
    for(const node of chrome){
      if(node.parentNode&&node.parentNode!==host)continue;
      // Table tools also retain individual buttons and their SVG subtrees.
      if(node.classList.contains('protyle-table-control')){
        for(const button of node.querySelectorAll('button'))button.replaceChildren();
      }
      node.replaceChildren();
      node.remove();
    }
  }catch(error){onError(error);}
}
