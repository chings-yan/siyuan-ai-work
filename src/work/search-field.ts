import {safe} from './calendar-plan-view.ts';
import {pageIcon} from './page-icons.ts';

export function searchField(kind:'work'|'shelf',query=''){
  const hint=kind==='work'?'搜索名称、分组、标签、目标或状态':'搜索书名、文档名或项目';
  const name=kind==='work'?'搜索项目名称、分组、标签、目标或状态':hint;
  return `<span class="sac-work-search">${pageIcon('search')}<input type="search" data-${kind}-search aria-label="${name}" placeholder="${hint}" value="${safe(query)}"><button type="button" data-search-clear data-page-action="clear-search" aria-label="清空搜索" title="清空搜索">×</button></span>`;
}

// Reuse the normal input path, including the current project scope and status.
export function clearSearch(trigger:HTMLElement){
  const input=trigger.parentElement?.querySelector('input');
  if(!input||input.disabled||input.readOnly)return;
  input.focus({preventScroll:true});
  if(!input.value)return;
  input.value='';
  input.dispatchEvent(new input.ownerDocument.defaultView!.Event('input',{bubbles:true}));
}
