export type Choice={value:string;label:string;disabled?:boolean};

/** Flat dynamic menus only. A base-select option can hold keyboard focus while
 * its label changes (guide progress, chat title, model availability). */
export function setChoices(select:HTMLSelectElement,choices:Choice[],value:string,empty?:string){
  const rows=!choices.length&&empty!==undefined?[{value:'',label:empty}]:choices;
  const old=select.options;
  if(old.length!==rows.length||rows.some((row,i)=>old[i].value!==row.value)){
    const fragment=select.ownerDocument.createDocumentFragment();
    for(const row of rows){
      const option=select.ownerDocument.createElement('option');
      option.value=row.value;option.textContent=row.label;option.disabled=!!row.disabled;
      fragment.append(option);
    }
    select.replaceChildren(fragment);
  }else{
    rows.forEach((row,i)=>{
      const option=old[i];
      if(option.textContent!==row.label)option.textContent=row.label;
      if(option.disabled!==!!row.disabled)option.disabled=!!row.disabled;
    });
  }
  if(select.value!==value)select.value=value;
}
