import {mapLearningLabel} from './learning-answer.ts';
import type {ReaderTreeNode} from './contracts.ts';
import {mapNodeAppearance,readerMapRoleLabels} from './map-appearance.ts';

export const mapReadingControls = `<div class="reader-map-bar reader-map-reading-controls" data-reader-map-reading-controls hidden>
  <div class="reader-map-view-switch" role="group" aria-label="导图阅读方式">
    <button type="button" class="reader-button" data-reader-map-view="graph" aria-pressed="true">画布</button>
    <button type="button" class="reader-button" data-reader-map-view="reading" aria-pressed="false">分支阅读</button>
  </div>
  <select class="reader-map-choice" data-reader-map-branch aria-label="选择导图分支"></select>
  <button type="button" class="reader-button" data-reader-map-evidence-toggle aria-expanded="false" hidden>来源与依据</button>
</div>`;

interface PersonalReview {
  ids:ReadonlySet<string>;
  marked:(id:string)=>boolean;
  toggle:(id:string)=>Promise<void>;
}
/** A second, accessible view of the exact saved/preview tree; never rewrites the artifact. */
export class MapReadingView {
  private tree?:ReaderTreeNode;
  private selected='';
  private personal?:PersonalReview;
  private mode:'graph'|'reading'='graph';
  private readonly list:HTMLElement;
  private readonly branch:HTMLSelectElement;
  private readonly controls:HTMLElement;
  private readonly legend:HTMLElement;
  private selectNode?:(node:ReaderTreeNode)=>void;
  constructor(private readonly element:HTMLElement,private readonly focus:(id:string)=>void,private readonly resize:()=>void) {
    this.list=element.querySelector('[data-reader-map-reading-list]')!;
    this.branch=element.querySelector('[data-reader-map-branch]')!;
    this.controls=element.querySelector('[data-reader-map-reading-controls]')!;
    this.legend=element.ownerDocument.createElement('div');this.legend.className='reader-map-legend';this.legend.dataset.readerMapLegend='';this.legend.setAttribute('aria-label','导图颜色含义');this.legend.hidden=true;this.controls.after(this.legend);
    this.branch.onchange=()=>{this.selected=this.branch.value;this.renderList();this.focusSelected();};
    element.querySelectorAll<HTMLButtonElement>('[data-reader-map-view]').forEach(button=>button.onclick=()=>{
      this.mode=button.dataset.readerMapView==='reading'?'reading':'graph';this.renderList();this.applyMode();this.focusSelected();
    });
  }
  reset() {
    this.tree=undefined;this.personal=undefined;this.selectNode=undefined;this.selected='';this.controls.hidden=true;
    this.branch.replaceChildren();this.list.replaceChildren();this.list.hidden=true;this.legend.replaceChildren();this.legend.hidden=true;
  }
  show(tree:ReaderTreeNode,select:(node:ReaderTreeNode)=>void,personal?:PersonalReview) {
    this.tree=tree;this.selectNode=select;this.personal=personal;
    if(!tree.children.some(n=>n.id===this.selected))this.selected='';
    const option=(text:string,value:string)=>{const el=this.element.ownerDocument.createElement('option');el.textContent=text;el.value=value;return el;};
    this.branch.replaceChildren(option('全部分支',''),...tree.children.map(node=>option(node.text,node.id)));
    this.branch.value=this.selected;this.branch.disabled=!tree.children.length;this.controls.hidden=false;
    const roles=new Set<string>();const collect=(node:ReaderTreeNode)=>{if(node.readingRole)roles.add(node.readingRole);node.children.forEach(collect);};collect(tree);
    this.legend.replaceChildren();
    for(const [role,label] of Object.entries(readerMapRoleLabels))if(roles.has(role)){const item=this.element.ownerDocument.createElement('span');item.textContent=label;item.style.setProperty('--reader-node-accent','var(--reader-map-'+role+')');this.legend.append(item);}
    if(!roles.size)this.legend.textContent='颜色区分主题、章节与细节';this.legend.hidden=false;
    this.renderList();this.applyMode();
  }
  private applyMode() {
    this.element.dataset.readerMapView=this.mode;
    this.list.hidden=!this.tree||this.mode!=='reading';
    this.element.querySelector<HTMLElement>('[data-reader-map-canvas]')!.hidden=!this.tree||this.mode!=='graph';
    this.element.querySelector<HTMLElement>('[data-reader-map-zoom-controls]')!.hidden=!this.tree||this.mode!=='graph';
    this.element.querySelector<HTMLElement>('[data-reader-map-hint]')!.textContent=this.mode==='graph'?'拖动平移 · 点击节点查看依据':'展开阅读 · 点击原文依据核对';
    this.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-view]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.readerMapView===this.mode)));
    this.resize();
  }
  private focusSelected(){if(this.tree&&this.mode==='graph')this.focus(this.selected||this.tree.id);}
  private renderList() {
    // The graph already has its own DOM. Build a reading outline only while visible.
    this.list.replaceChildren();if(!this.tree||this.mode!=='reading')return;
    const selectNode=this.selectNode,review=this.personal;
    const selectBranch=(id:string)=>{this.selected=id;this.branch.value=id;this.renderList();this.list.focus({preventScroll:true});};
    const doc=this.list.ownerDocument, heading=doc.createElement('p');
    heading.className='reader-map-reading-title';heading.textContent=this.tree.text;if(this.selected)this.list.append(heading);
    if(this.selected){
      const back=doc.createElement('button');back.type='button';back.className='reader-button';back.textContent='← 全部分支';back.onclick=()=>selectBranch('');this.list.prepend(back);
    }
    const make=(node:ReaderTreeNode,depth:number):HTMLElement=>{
      const li=doc.createElement('li'),line=doc.createElement('div'),label=doc.createElement('span');
      const own=review?.ids.has(node.id),part=own?undefined:mapLearningLabel(node.text,node.readingRole);
      line.className='reader-map-reading-node';label.textContent=part?.text??node.text;
      mapNodeAppearance(label,node.readingRole,depth);
      if(part&&label.firstElementChild)label.firstElementChild.textContent=part.label;
      if(own){
        label.style.setProperty('--reader-node-accent','var(--reader-map-note)');
        const tag=doc.createElement('small');tag.textContent='我的笔记';tag.style.color='var(--reader-map-note)';label.prepend(tag);
      }
      label.className='reader-branch-label';
      if(node.children.length){
        const details=doc.createElement('details'),summary=doc.createElement('summary');// A focused branch is the reading surface. Reveal nested notes and their actions together.
        details.open=!!this.selected||depth<2;
        summary.append(label);details.append(summary);li.append(details);
        const children=doc.createElement('ul');for(const child of node.children)children.append(make(child,depth+1));
        details.append(line,children);
      }else{line.append(label);li.append(line);}
      if(!this.selected&&depth===1&&node.children.length){
        const focus=doc.createElement('button');focus.className='reader-map-reading-evidence';focus.type='button';focus.textContent='只读这一支';
        focus.dataset.focusBranch=node.id;focus.onclick=()=>selectBranch(node.id);line.append(focus);
      }
      if(own&&review){
        const mark=doc.createElement('button');mark.type='button';mark.className='reader-map-reading-evidence';mark.dataset.branchReview=node.id;
        const update=()=>{const active=review.marked(node.id);mark.textContent=active?'移出复习':'加入复习';mark.setAttribute('aria-pressed',String(active));};
        const feedback=doc.createElement('small');feedback.setAttribute('role','status');
        update();mark.onclick=async()=>{
          if(mark.disabled||!this.list.contains(mark))return;
          const before=review.marked(node.id);mark.disabled=true;
          try{
            await review.toggle(node.id);update();
            feedback.textContent=review.marked(node.id)===before?'未确认保存，请回画布核对。':review.marked(node.id)?'已加入本图的本地题卡':'已移出，笔记保留';
          }catch{feedback.textContent='未确认保存，请回画布核对。';}
          finally{mark.disabled=false;}
        };
        line.append(mark,feedback);return li;
      }
      if(!node.sourceRefs.length&&(!node.readingRole||node.readingRole==='topic'))return li;
      const evidence=doc.createElement('button');evidence.type='button';evidence.className='reader-map-reading-evidence';
      evidence.dataset.readerMapNodeEvidence=node.id;
      evidence.textContent=node.sourceRefs.length?'原文依据':'查看节点';
      evidence.setAttribute('aria-label',evidence.textContent+' · '+node.text);
      evidence.onclick=()=>selectNode?.(node);line.append(evidence);
      return li;
    };
    const nodes=this.selected?this.tree.children.filter(n=>n.id===this.selected):[this.tree];
    const ul=doc.createElement('ul');for(const node of nodes)ul.append(make(node,this.selected?1:0));this.list.append(ul);this.list.scrollTop=0;
  }
  dispose(){this.reset();this.legend.remove();this.branch.onchange=null;this.element.querySelectorAll<HTMLButtonElement>('[data-reader-map-view]').forEach(b=>b.onclick=null);}
}
