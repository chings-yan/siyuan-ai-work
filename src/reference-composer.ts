import type {Reference} from './references.ts';
import {referenceMarker} from './ui.ts';

type ComposerEdit={text:string;cursor:number;end?:number};

export function insertReferenceAtCaret(textarea:HTMLTextAreaElement,ref:Reference,number:number):ComposerEdit {
  // A range left in the draft after focusing the article is not a replacement request.
  const cursor=textarea.selectionEnd,marker=referenceMarker(ref,number);
  return {text:textarea.value.slice(0,cursor)+marker+textarea.value.slice(cursor),cursor:cursor+marker.length};
}

export function applyReferenceEdit(textarea:HTMLTextAreaElement,edit:ComposerEdit,focus=true):void {
  textarea.value=edit.text;
  if(focus)textarea.focus();
  textarea.setSelectionRange(edit.cursor,edit.end??edit.cursor);
  const EventCtor=textarea.ownerDocument.defaultView!.Event;
  textarea.dispatchEvent(new EventCtor('input',{bubbles:true}));
}

export function renumberReferenceMarkers(textarea:HTMLTextAreaElement,before:Reference[],after:Reference[]):ComposerEdit {
  const numbers=new Map(after.map((ref,index)=>[ref.id,index+1]));
  const replacements=new Map(before.map((ref,index)=>[referenceMarker(ref,index+1),numbers.has(ref.id)?referenceMarker(ref,numbers.get(ref.id)!):'']));
  const positions=[textarea.selectionStart,textarea.selectionEnd],mapped=[...positions];
  if(!replacements.size)return {text:textarea.value,cursor:mapped[0],end:mapped[1]};
  const escaped=[...replacements.keys()].map(marker=>marker.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
  // Match only complete previous labels, in one pass, so 3→2 cannot then cascade to 1.
  const text=textarea.value.replace(new RegExp(escaped.join('|'),'g'),(marker:string,offset:number)=>{
    const replacement=replacements.get(marker)!;
    positions.forEach((position,index)=>{
      if(position>=offset+marker.length)mapped[index]+=replacement.length-marker.length;
      else if(position>offset)mapped[index]+=Math.min(position-offset,replacement.length)-(position-offset);
    });
    return replacement;
  });
  return {text,cursor:mapped[0],end:mapped[1]};
}
