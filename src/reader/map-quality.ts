import {checkedPdfMapScope,checkedPdfPageSpans,mapPassages,type MapPassage,type PdfPageSpan} from '../../scripts/reader-map-passages.mjs';
import {isValidDocumentRootId} from '../core.ts';
import type {MapEvidencePassage,MapReadingRole,MapReviewHint,ReaderTreeNode,ReaderPdfMapScope} from './contracts.ts';

export interface WorkMapQuality {
  version:2; focus:string; passageCount:number; sectionCount:number; citedSectionCount:number; uncitedSections:string[];
}
export const WORK_MAP_MAX_NATIVE_BYTES=1024*1024;
// Leave room for bounded Work, source and agent identities in the saved native envelope.
const previewByteBudget=WORK_MAP_MAX_NATIVE_BYTES-16*1024;
const diagnostics={
  format:'Agent 返回的导图格式不完整，请让 Agent 输出一棵带观点和出处的树。',
  tree:'导图层级、节点类型或规模无法核验，请重做并保留文章的主要观点。',
  duplicate:'同一层出现重复节点，请重做并区分各分支的含义。',
  evidence:'原文观点或限制缺少可定位的逐字引文，请重做并保留对应原句。',
  reference:'引文与标注的原文片段不符，请重做并使用同一片段的连续原句。',
  ambiguous:'引文有多个可能出处，请重做并给出更明确的原文片段和引文。',
  ungrounded:'结果没有带原文依据的观点或条件，请重做并明确文章本身说了什么。',
  size:'导图和引文超出思源可保存的大小，请聚焦关键结论后重做。'
};
export class MapQualityError extends Error {
  constructor(code:keyof typeof diagnostics){super(diagnostics[code]);this.name='MapQualityError';}
}
export const isMapQualityIssue=(s:unknown):s is string=>typeof s==='string'&&Object.values(diagnostics).includes(s);
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const keys=(v:Record<string,unknown>,allowed:string[])=>Object.keys(v).every(k=>allowed.includes(k));
const clean=(s:unknown,n=512):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=n&&!/[\u0000-\u001f\u007f-\u009f\p{Cs}]/u.test(s);
const plain=(s:unknown,n:number):s is string=>clean(s,n)&&!/<\/?[a-z][^>]*>/i.test(s);
const hiddenControl=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\p{Cs}]/u;
const snippet=(s:unknown,n:number):s is string=>typeof s==='string'&&!!s.trim()&&s.length<=n&&!hiddenControl.test(s);
const roles=new Set<MapReadingRole>(['topic','claim','caveat','inference']);
const direct=(role:unknown)=>role==='claim'||role==='caveat';
const finiteInt=(n:unknown,low:number,high:number):n is number=>typeof n==='number'&&Number.isSafeInteger(n)&&n>=low&&n<=high;
const validFocus=(v:unknown):v is string=>typeof v==='string'&&v===v.trim()&&v.length<=400&&!/[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Cs}]/u.test(v);
const maxMissing=8;

export function summarizeMapRoles(tree:ReaderTreeNode):Record<MapReadingRole,number>{
  const counts={topic:0,claim:0,caveat:0,inference:0};
  function visit(n:ReaderTreeNode){if(n.readingRole)counts[n.readingRole]++;n.children.forEach(visit);}
  visit(tree);return counts;
}

function numbers(s:string):Set<string>{
  return new Set((s.normalize('NFKC').replace(/−/g,'-').match(/[+-]?\d+(?:[.,]\d+)*(?:[ \t]*[%‰])?/g)??[]).map(x=>x.replace(/[ \t]/g,'')));
}
// These are local prompts for human review. They do not determine entailment or bar saving.
function reviewHints(label:string,quote:string,context:string):MapReviewHint[]{
  const hints:MapReviewHint[]=[];
  const limit=/无(?:法(?:归因|分清|排除|区分|确定)|对照)|没有对照|未(?:设.{0,4}对照|能(?:确定|排除))|(?:不能|不足以)(?:.{0,6})(?:归因|因果|证明)|仅(?:有)?相关|同期.{0,12}(?:促销|调整)|without a control|no control group|cannot (?:separate|rule out|establish|attribute)|correlation|confound/i;
  const cause=/导致|造成|使得|归因于|得益于|带来了|引起|(?:提升|降低|提高|改善|减少|增加)了|caus(?:ed|es|al)|led to|result(?:ed|s) in|due to|responsible for/i;
  const hedge=/可能|尚|未能|不能|不足|未确认|无法|未证实|不确定|未明|待|假设|难以|may\b|might\b|could\b|cannot\b|unclear|unproven|not\b/i;
  if(cause.test(label)&&limit.test(context)&&!hedge.test(label))hints.push('causality');
  const stated=numbers(quote);
  if([...numbers(label)].some(n=>!stated.has(n)))hints.push('numbers');
  const quoteLength=quote.match(/[\p{L}\p{N}]/gu)?.length??0;
  if(quoteLength<=2&&(label.match(/[\p{L}\p{N}]/gu)?.length??0)>quoteLength+5)hints.push('thin-evidence');
  return hints;
}

function sourceEvidence(text:string,p:MapPassage,quote:string):MapEvidencePassage{
  const index=p.text.indexOf(quote);
  if(index<0)throw new MapQualityError('reference');
  if(p.text.indexOf(quote,index+1)>=0)throw new MapQualityError('ambiguous');
  const absolute=p.start+index;
  let start=Math.max(p.pageStart??0,absolute-120),end=Math.min(p.pageEnd??text.length,absolute+quote.length+180);
  if(start>0&&/[\uDC00-\uDFFF]/.test(text[start]))start--;
  if(end<text.length&&/[\uD800-\uDBFF]/.test(text[end-1]))end++;
  const prefix=text.slice(start,absolute);
  const controls=prefix.matchAll(new RegExp(hiddenControl,'gu'));
  for(const control of controls)start=absolute-prefix.length+control.index+control[0].length;
  const afterQuote=absolute+quote.length;
  const control=text.slice(afterQuote,end).search(hiddenControl);
  if(control>=0)end=afterQuote+control;
  return {id:p.id,section:p.section,sectionIndex:p.sectionIndex,context:text.slice(start,end),quoteOffset:absolute-start};
}

export function readQualityTree(output:string,sourceId:string,digest:string,sourceText:string,focus:string,pdf?:{scope:ReaderPdfMapScope;pdfPages:PdfPageSpan[]}) {
  if(!isValidDocumentRootId(sourceId)||!/^[a-f0-9]{64}$/.test(digest)||!validFocus(focus))throw Error('导图资料身份或阅读重点无效');
  if(typeof output!=='string'||output.length>256000)throw new MapQualityError('format');
  const raw=output.trim(),fenced=/^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(raw);
  let value:unknown;
  try{value=JSON.parse(fenced?fenced[1]:raw);}catch{throw new MapQualityError('format');}
  if(!obj(value)||!keys(value,['version','title','root'])||value.version!==2||!plain(value.title,256))throw new MapQualityError('format');
  const pdfScope=pdf&&checkedPdfMapScope(pdf.scope,sourceId);
  const passages=mapPassages(sourceText,pdf&&checkedPdfPageSpans(sourceText,pdf.pdfPages,pdfScope)),byId=new Map(passages.map(p=>[p.id,p]));
  const sections=new Map(passages.filter(p=>p.sectionIndex>0).map(p=>[p.sectionIndex,p.section]));
  const cited=new Set<number>();let count=0,assertions=0;

  function visit(v:unknown,depth:number):ReaderTreeNode{
    if(!obj(v)||!keys(v,['text','role','quote','passage','children'])||!plain(v.text,4096)||!roles.has(v.role as MapReadingRole)||
        !Array.isArray(v.children)||depth>12||++count>500)throw new MapQualityError('tree');
    const role=v.role as MapReadingRole,id='n'+count,refs:ReaderTreeNode['sourceRefs']=[];
    if(role==='topic'&&(!v.children.length||Object.hasOwn(v,'quote')||Object.hasOwn(v,'passage')))throw new MapQualityError('tree');
    if(direct(role)&&!Object.hasOwn(v,'quote'))throw new MapQualityError('evidence');
    let hints:MapReviewHint[]=[];
    if(Object.hasOwn(v,'quote')){
      if(!snippet(v.quote,1024)||!/[\p{L}\p{N}]/u.test(v.quote))throw new MapQualityError('evidence');
      const quote=v.quote;let p:MapPassage|undefined;
      if(Object.hasOwn(v,'passage')){
        if(typeof v.passage!=='string'||!(p=byId.get(v.passage)))throw new MapQualityError('reference');
      }else{
        const matches=passages.filter(p=>p.text.includes(quote));
        if(matches.length!==1)throw new MapQualityError(matches.length?'ambiguous':'reference');
        p=matches[0];
      }
      const passage=sourceEvidence(sourceText,p,quote);
      if(pdfScope){
        if(p.page===undefined)throw new MapQualityError('reference');
        const {attachmentDocumentId,assetPath,fileDigest,totalPages}=pdfScope;
        refs.push({kind:'pdf-page',documentId:sourceId,digest,attachmentDocumentId,assetPath,fileDigest,totalPages,page:p.page,quote,passage});
      }else refs.push({kind:'document',documentId:sourceId,digest,quote,passage});
      if(direct(role)){assertions++;if(p.sectionIndex)cited.add(p.sectionIndex);hints=reviewHints(v.text,quote,passage.context);}
    }else if(Object.hasOwn(v,'passage'))throw new MapQualityError('evidence');
    const children=v.children.map(c=>visit(c,depth+1));
    const leaves=new Set<string>();
    for(const c of children){
      if(c.children.length)continue;
      const key=JSON.stringify([c.readingRole,c.text.normalize('NFKC').trim().toLowerCase(),c.sourceRefs[0]?.passage?.id,c.sourceRefs[0]?.quote]);
      if(leaves.has(key))throw new MapQualityError('duplicate');
      leaves.add(key);
    }
    return {id,text:v.text,readingRole:role,sourceRefs:refs,children,...(hints.length?{reviewHints:hints}:{})};
  }
  const tree=visit(value.root,0);
  if(!assertions)throw new MapQualityError('ungrounded');
  const quality:WorkMapQuality={version:2,focus,passageCount:passages.length,sectionCount:sections.size,citedSectionCount:cited.size,
    uncitedSections:[...sections].filter(([i])=>!cited.has(i)).slice(0,maxMissing).map(([,name])=>name)};
  const result={title:value.title,tree,quality};
  if(new TextEncoder().encode(JSON.stringify(result)).length>previewByteBudget)throw new MapQualityError('size');
  return result;
}

/** Keep the optional v2 extension verifiable on offline readback, without reopening the source or sending notes. */
export function validateQualitySnapshot(q:unknown,tree:ReaderTreeNode):void{
  const invalid=()=>Error('导图片段、观点类型或引文覆盖记录不完整');
  if(!obj(q)||!keys(q,['version','focus','passageCount','sectionCount','citedSectionCount','uncitedSections'])||q.version!==2||!validFocus(q.focus)||
     !finiteInt(q.passageCount,1,400)||!finiteInt(q.sectionCount,0,q.passageCount)||!finiteInt(q.citedSectionCount,0,q.sectionCount)||
     !Array.isArray(q.uncitedSections)||q.uncitedSections.length!==Math.min(maxMissing,q.sectionCount-q.citedSectionCount)||
     q.uncitedSections.some(s=>!clean(s,200)))throw invalid();
  const limit=q.passageCount,covered=new Set<number>(),locations=new Map<string,string>(),sectionNames=new Map<number,string>();let assertions=0;
  function visit(n:ReaderTreeNode){
    const role=n.readingRole,r=n.sourceRefs[0],p=r?.passage;
    if(!role||!roles.has(role)||role==='topic'&&(!n.children.length||r)||direct(role)&&!p)throw invalid();
    if(r){
      if(!p||!obj(p)||!keys(p,['id','section','sectionIndex','context','quoteOffset'])||!/^P[1-9]\d{0,2}$/.test(p.id)||Number(p.id.slice(1))>limit||
         !clean(p.section,200)||!finiteInt(p.sectionIndex,0,60000)||!snippet(p.context,1330)||!r.quote||
         !finiteInt(p.quoteOffset,0,p.context.length-r.quote.length)||p.context.slice(p.quoteOffset,p.quoteOffset+r.quote.length)!==r.quote)throw invalid();
      const locator=JSON.stringify([p.sectionIndex,p.section]);
      if(locations.has(p.id)&&locations.get(p.id)!==locator||sectionNames.has(p.sectionIndex)&&sectionNames.get(p.sectionIndex)!==p.section)throw invalid();
      locations.set(p.id,locator);sectionNames.set(p.sectionIndex,p.section);
      if(direct(role)){assertions++;if(p.sectionIndex)covered.add(p.sectionIndex);}
    }
    const expected=direct(role)&&p&&r?.quote?reviewHints(n.text,r.quote,p.context):[];
    if(n.reviewHints!==undefined&&(!Array.isArray(n.reviewHints)||!n.reviewHints.length)||JSON.stringify(n.reviewHints??[])!==JSON.stringify(expected))throw invalid();
    n.children.forEach(visit);
  }
  visit(tree);if(!assertions||covered.size!==q.citedSectionCount||[...sectionNames.keys()].filter(i=>i>0).length>q.sectionCount)throw invalid();
}
