/** Plain, citation-checked answers from older jobs remain readable as-is. */
const line=/^(概念|观点|论证|路径|对照|反例|边界)｜(.+)$/u;
export function learningSections(answer:string){
  // Some JSON providers escape the separator twice. Only interpret a literal
  // escape immediately before a known heading, never inside ordinary prose.
  const rows=answer.trim().split(/\r?\n|(?:\\r)?\\n(?=(?:概念|观点|论证|路径|对照|反例|边界)｜)/u);
  if(rows.length<2||rows.length>4)return [];
  const parts:{label:string;text:string}[]=[];
  for(const row of rows){
    const match=line.exec(row.trim());
    if(!match?.[2].trim()||!parts.length&&!['概念','观点'].includes(match[1]))return [];
    parts.push({label:match[1],text:match[2].trim()});
  }
  return parts;
}
export function mapLearningLabel(text:string,role?:string){
  const m=line.exec(text);
  if(!m||!m[2].trim()||m[1]==='路径'||m[1]==='对照')return;
  const expected=['边界','反例'].includes(m[1])?'caveat':'claim';
  if(role===expected)return {label:m[1],text:m[2].trim()};
}
export function renderExplanation(parent:HTMLElement,answer:string,heading=true){
  const doc=parent.ownerDocument,sections=learningSections(answer);
  if(!sections.length){
    if(heading){const label=doc.createElement('strong');label.textContent='核心论点';parent.append(label);}
    const p=doc.createElement('p');p.textContent=answer;parent.append(p);return;
  }
  const list=doc.createElement('dl');list.className='reader-explanation';
  for(const part of sections){
    const tag=doc.createElement('dt'),detail=doc.createElement('dd');
    tag.textContent=part.label;tag.dataset.kind=part.label;detail.textContent=part.text;
    list.append(tag,detail);
  }
  parent.append(list);
}

/** Open reflection belongs to the reader, outside quotes and scored answers. */
export function renderReflection(parent:HTMLElement,text?:string){
  if(!text)return;
  const doc=parent.ownerDocument,block=doc.createElement('div');
  block.className='reader-guide-reflect';
  const label=doc.createElement('b'),prompt=doc.createElement('span');
  label.textContent='想一想';prompt.textContent=text;
  block.append(label,prompt);parent.append(block);
}
