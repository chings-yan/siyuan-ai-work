import {pageIcon} from '../work/page-icons.ts';

// Refresh the list beside this button. The owning form still decides what to
// read and when the action is available. Initial opt-in reads keep their text.
export function modelRefreshIcon(button:HTMLButtonElement,label:string){
  button.classList.add('sac-model-refresh');
  button.title=label;
  button.setAttribute('aria-label',label);
  button.innerHTML=pageIcon('refresh');
}

export function modelRefreshState(button:HTMLButtonElement,busy:boolean,blocked=false){
  if(button.disabled!==(busy||blocked))button.disabled=busy||blocked;
  if(busy&&button.getAttribute('aria-busy')!=='true')button.setAttribute('aria-busy','true');
  else if(!busy&&button.hasAttribute('aria-busy'))button.removeAttribute('aria-busy');
}
