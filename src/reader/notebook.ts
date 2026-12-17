import type {ReaderHeading,ReaderTreeNode} from './contracts.ts';
import {readingHierarchy} from './note-structure.ts';
import {isValidDocumentRootId} from '../core.ts';

export const notebookLabels = {outline:'一级目录',blank:'空白',map:'导图',template:'自选模板'};
export type NotebookKind=keyof typeof notebookLabels;
export interface NoteLine {text:string;level:1|2;sourceId?:string}
export interface NotebookPlan {title:string;kind:NotebookKind;lines:NoteLine[]}
export interface NotebookSummary {documentId:string;title:string;kind:NotebookKind}
export interface NotebookMap {id:string;label:string;read:()=>Promise<ReaderTreeNode>}
export interface NotePattern {name:string;body:string}

export const patterns:readonly NotePattern[]=[
  {name:'问题带读',body:'我想弄懂的问题\n关键概念\n作者的论点与依据\n我的判断'},
  {name:'读书摘记',body:'值得重读的句子\n我的理解\n联想到的事'},
  {name:'方法实践',body:'适用场景\n做法与步骤\n可能失效的条件\n我的下一步'}
];

export function outlineLines(headings:ReaderHeading[]):NoteLine[]{
  const items=readingHierarchy(headings);
  // Some older imports expose flat H2 / H3 rows even when parent IDs are missing.
  const minimum=Math.min(...items.map(item=>item.level));
  const top=items.some(h=>h.parentId)?items.filter(h=>!h.parentId):
    items.filter(h=>h.level===minimum);
  return top.map(h=>({text:h.text,level:1,sourceId:h.id}));
}

// Resolve a subheading to the same native chapter as the outline preview.
// Keep this table for the lifetime of the source outline, never per scroll.
export function chapterAnchors(headings:ReaderHeading[]){
  const ids=new Set(outlineLines(headings).map(h=>h.sourceId));
  const anchors=new Map<string,ReaderHeading>();
  let current:ReaderHeading|undefined;
  for(const heading of headings){
    if(ids.has(heading.id))current=heading;
    if(current)anchors.set(heading.id,current);
  }
  return anchors;
}

export function mapLines(tree:ReaderTreeNode,depth:1|2):NoteLine[]{
  const label=(node:ReaderTreeNode)=>node.text.replace(/[\r\n\t]+/gu,' ').trim();
  const result:NoteLine[]=[];
  for(const branch of tree.children){
    result.push({level:1,text:label(branch)});
    if(depth===2)for(const child of branch.children)result.push({level:2,text:label(child)});
  }
  return result;
}

/** Templates are outlines, never executable SiYuan templates or raw Markdown. */
export function patternLines(body:string):NoteLine[]{
  if(body.length>8000)throw Error('模板过长，请保留标题，每行一个。');
  return body.split(/\r?\n/).map(t=>t.trim()).filter(Boolean).map(t=>{
    if(/^#{3,}\s/.test(t))throw Error('模板支持两级标题，请用 ## 标记小标题。');
    return {text:t.replace(/^#{1,2}\s+/,'').trim(),level:/^##\s/.test(t)?2:1};
  });
}

export function validatePlan(plan:NotebookPlan){
  if(!Object.hasOwn(notebookLabels,plan.kind)||typeof plan.title!=='string'||!plan.title.trim()||
    plan.title.trim().length>100||/[\x00-\x1f\x7f]/u.test(plan.title))throw Error('请填写 100 字以内的笔记名称。');
  if(!Array.isArray(plan.lines)||plan.lines.length>1000)throw Error('标题太多，请减少导图层级或缩短模板。');
  if(plan.kind==='blank'&&plan.lines.length)throw Error('空白笔记不能包含预设标题。');
  if(plan.kind!=='blank'&&!plan.lines.length)throw Error('没有可用标题。可选空白笔记或自选模板。');
  const ids=new Set<string>();
  for(const [i,line] of plan.lines.entries()){
    if(typeof line.text!=='string'||!line.text.trim()||line.text.length>4096||/[\x00-\x1f\x7f]/u.test(line.text))
      throw Error('第 '+(i+1)+' 个标题无效。请检查空标题和换行。');
    if((line.level!==1&&line.level!==2)||!i&&line.level!==1)throw Error('请先写一个一级标题，再添加小标题。');
    if(plan.kind==='outline'){
      if(line.level!==1||!isValidDocumentRootId(line.sourceId)||ids.has(line.sourceId))throw Error('请重新读取原文目录。');
      ids.add(line.sourceId);
    }else if(line.sourceId!==undefined)throw Error('只有原文目录可以关联原文章节。');
  }
}
