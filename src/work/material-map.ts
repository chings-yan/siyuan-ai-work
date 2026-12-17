import type {ReaderMap,ReaderTreeNode} from '../reader/contracts.ts';
import {ReaderMindMap} from '../reader/mindmap.ts';
import type {CatalogMaterial} from './materials.ts';

/** Present the verified saved tree in place. Viewing an archive entry never creates a reading workspace. */
export function showMaterialMap(root:HTMLElement,row:CatalogMaterial,map:ReaderMap,opener:HTMLElement):()=>void {
  const doc=root.ownerDocument,dialog=doc.createElement('dialog');
  dialog.className='sac-material-map';dialog.dataset.workMaterialMap=map.mapDocumentId;
  dialog.setAttribute('aria-label',row.title.value||map.title);
  dialog.innerHTML='<header><div><h3></h3><small></small></div><button type="button" data-material-map-close>关闭</button></header>'+
    '<div class="sac-page-actions"><button type="button" data-map-zoom="out">缩小</button><button type="button" data-map-zoom="in">放大</button><button type="button" data-map-fit>适合窗口</button></div>'+
    '<div data-material-map-canvas></div><p role="status" hidden></p><details><summary>按层级查看导图文字</summary></details>';
  dialog.querySelector('h3')!.textContent=row.title.value||map.title;
  dialog.querySelector('small')!.textContent=(map.kind==='ai'?'本工作区 AI 导图':'文章共享 · 目录图')+' · 来源《'+row.derived!.sourceTitle+'》';
  const details=dialog.querySelector('details')!,status=dialog.querySelector('p')!,closeButton=dialog.querySelector<HTMLButtonElement>('[data-material-map-close]')!;
  function hierarchy(nodes:ReaderTreeNode[]):HTMLUListElement{
    const list=doc.createElement('ul');
    for(const node of nodes){
      const item=doc.createElement('li');item.textContent=node.text;
      if(node.children.length)item.append(hierarchy(node.children));
      list.append(item);
    }
    return list;
  }
  const tree=map.kind==='outline'&&map.tree.text==='原文大纲'?{...map.tree,text:'目录图'}:map.tree;
  details.append(hierarchy([tree]));
  (root.querySelector('.sac-page-inner')??root).append(dialog);
  if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
  closeButton.focus();
  const say=(text:string)=>{status.textContent=text;status.hidden=false;};
  const view=new ReaderMindMap(dialog.querySelector('[data-material-map-canvas]')!,{tree},
    (ref,node)=>say(ref.quote?node.text+' · 原文摘录：'+ref.quote:node.text),
    ()=>{details.open=true;say('图形暂不可用，可按层级阅读下方导图文字。');},
    undefined,node=>say(node.text));
  for(const button of dialog.querySelectorAll<HTMLButtonElement>('[data-map-zoom]'))
    button.onclick=()=>view.zoom(button.dataset.mapZoom==='in'?1:-1);
  dialog.querySelector<HTMLButtonElement>('[data-map-fit]')!.onclick=()=>view.fit();
  let closed=false;
  const close=()=>{
    if(closed)return;closed=true;
    view.dispose();if(dialog.open&&typeof dialog.close==='function')dialog.close();dialog.remove();
    if(opener.isConnected)opener.focus({preventScroll:true});
  };
  closeButton.onclick=close;dialog.oncancel=event=>{event.preventDefault();close();};dialog.onclose=close;
  return close;
}
