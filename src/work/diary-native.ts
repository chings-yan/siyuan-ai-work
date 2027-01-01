import {isValidDocumentRootId as validId} from '../core.ts';

export type DiaryBlock={id:string;text:string};
export type DiaryLink={id:string;title:string;tag?:string};
export type DiaryRelated={tags?:string[];partialTags?:true;backlinks?:DiaryLink[];mentions?:DiaryLink[];similar?:DiaryLink[]};
type TagPage={after:string;search:string;limit:number};
type Api=(path:string,body:Record<string,unknown>,signal:AbortSignal)=>Promise<unknown>;
const record=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const invalid=()=>Error('未能核对思源日记，请稍后重试。');
export const diaryPreviewSize=6,diaryPageSize=12;
const maxLabels=8;
function check(doc:string,signal:AbortSignal){
  signal.throwIfAborted();
  if(!validId(doc))throw invalid();
}

export function diaryLabel(value:string):string{
  if(typeof value!=='string'||value.length>128||/[\p{Cc}\p{Cf}\p{Cs}]/u.test(value))return '';
  const raw=value.normalize('NFKC').trim();
  const label=(raw.startsWith('#')?raw.slice(1).replace(/#$/,''):raw).trim().replace(/\s+/g,' ');
  if([...label].length>32||/[#,、<>\\]/.test(label)||!/[\p{L}\p{N}]/u.test(label)||
    label.split('/').some(s=>!s.trim()||s==='.'||s==='..'))return '';
  return label;
}
function labels(names:string[]){
  const unique=new Map<string,string>();
  for(const value of names){
    const label=diaryLabel(value),key=label.toLowerCase();
    if(label&&!unique.has(key))unique.set(key,label);
  }
  return unique;
}

// Only authored prose inside real text blocks. IAL, tag spans, links, annotations,
// widgets and dynamically expanded block references never enter the fingerprint.
const marks=new Set(['strong','em','s','mark','u','sup','sub','text','code','kbd']);
function prose(el:Element):string{
  let text='';
  for(const node of el.childNodes){
    if(node.nodeType===3){text+=node.textContent;continue;}
    if(node.nodeType!==1)continue;
    const span=node as Element;
    if(span.tagName==='BR')text+='\n';
    if(span.tagName==='SPAN'&&!span.hasAttribute('data-id')&&!span.hasAttribute('data-href')&&
      span.getAttribute('data-type')?.split(/\s+/).every(t=>marks.has(t)))text+=prose(span);
  }
  return text;
}
function blockText(block:Element){
  switch(block.getAttribute('data-type')){
    case 'NodeParagraph':
    case 'NodeHeading':{
      const editable=block.querySelector(':scope > div[contenteditable="true"]');
      if(!editable||!editable.nextElementSibling?.classList.contains('protyle-attr'))throw invalid();
      return prose(editable);
    }
    case 'NodeTable':{
      const table=block.querySelector<HTMLTableElement>(':scope > div > table[contenteditable="true"]');
      if(!table||!table.parentElement?.nextElementSibling?.classList.contains('protyle-attr'))throw invalid();
      return [...table.rows].map(row=>[...row.cells].map(prose).join(' ')).join('\n');
    }
    default:return '';
  }
}
// getBacklink2 has no page parameter. Keep just IDs and document names in
// native order so paging and title searches never need another full fetch.
function links(doc:string,rows:unknown,limit:number){
  if(!Array.isArray(rows))return;
  const found=new Map<string,DiaryLink>();
  for(const row of rows){
    if(!validId(row?.id)||typeof row.name!=='string'||!row.name.trim())return;
    if(row.id!==doc&&!found.has(row.id))found.set(row.id,{id:row.id,title:row.name.trim()});
    if(found.size===limit)break;
  }
  return [...found.values()];
}

// Bound each FTS5 lookup independently so one frequent term can't crowd out
// another. Quote the phrase and the enclosing SQL literal separately.
const quote=(text:string)=>"'"+text.replaceAll("'","''")+"'";
const phrase=(name:string)=>'"'+name.replaceAll('"','""')+'"';
function tagSamples(names:string[]){
  return names.map(name=>`select tag from (select tag from blocks_fts
      where tag match ${quote(phrase(name))} limit 6)`).join(' union all ');
}
function tagged(row:Record<string,unknown>){
  if(typeof row.tag!=='string')throw invalid();
  return labels([...row.tag.matchAll(/#([^#]+)#/g)].map(m=>m[1]));
}

export class DiaryNative {
  constructor(private api:Api,private document:Document=globalThis.document){}
  async body(doc:string,signal:AbortSignal):Promise<DiaryBlock[]>{
    check(doc,signal);
    // getDocBlocksOrders enumerates the whole tree, including nested list items.
    const order=await this.api('/api/block/getDocBlocksOrders',{id:doc},signal);
    if(!Array.isArray(order)||order.length>1024||!order.every(validId)||order.includes(doc)||
      new Set(order).size!==order.length)throw invalid();
    signal.throwIfAborted();
    const raw=await this.api('/api/block/getBlockDOM',{id:doc},signal);
    signal.throwIfAborted();
    if(!record(raw)||raw.id!==doc||raw.truncated||typeof raw.dom!=='string'||raw.dom.length>1048576||
      raw.dom&&!raw.dom.trimEnd().endsWith('</div>'))throw invalid();
    // A template fragment is inert and never mounted or rendered.
    const template=this.document.createElement('template');
    template.innerHTML=raw.dom;
    const blocks=template.content.querySelectorAll('[data-node-id]');
    if(blocks.length!==order.length)throw invalid();
    const result:DiaryBlock[]=[];
    let size=0;
    for(const [i,block] of blocks.entries()){
      const id=order[i];
      if(block.getAttribute('data-node-id')!==id||!block.hasAttribute('data-type'))throw invalid();
      const text=blockText(block).replace(/[\u200b\u200d\ufeff]/g,'').replace(/[ \t]+/g,' ').trim();
      size+=text.length;
      if(size>30000)throw invalid();
      if(text)result.push({id,text});
    }
    return result;
  }
  private async rows(stmt:string,signal:AbortSignal){
    signal.throwIfAborted();
    const rows=await this.api('/api/query/sql',{stmt,mode:'readonly'},signal);
    signal.throwIfAborted();
    if(!Array.isArray(rows)||!rows.every(record))throw invalid();
    return rows;
  }
  private async tags(doc:string,signal:AbortSignal){
    signal.throwIfAborted();
    const attrs=await this.api('/api/attr/getBlockAttrs',{id:doc},signal);
    if(!record(attrs)||attrs.id!==doc||attrs.type!=='doc'||attrs.tags!==undefined&&typeof attrs.tags!=='string')throw invalid();
    return attrs.tags??'';
  }
  async forTag(doc:string,value:string|string[],signal:AbortSignal,
      {after,search,limit}:TagPage={after:'',search:'',limit:diaryPreviewSize}){
    check(doc,signal);
    const wanted=labels(typeof value==='string'?[value]:value);
    if(!wanted.size&&typeof value==='string')throw invalid();
    if(after!==''&&!validId(after)||!Number.isInteger(limit)||limit<1||limit>diaryPageSize+1||
      search.length>128||search.includes('\0'))throw invalid();
    const names=[...wanted.values()],query=search.trim();
    let page:DiaryLink[]=[];
    // FTS can also match child tags or several blocks of the same document.
    // Check the literal tag and group by root *before* taking a page. Each
    // batch uses the same keyset cursor. Retain only the first page of the merge.
    for(let i=0;i<names.length;i+=32){
      const batch=names.slice(i,i+32);
      const exact=batch.map(name=>`instr(lower(h.tag),lower(${quote('#'+name+'#')}))>0`).join(' or ');
      const rows=await this.rows(`select d.id,d.content as title,min(h.tag) as tag from blocks_fts h
        join blocks d on d.id=h.root_id and d.type='d' and d.root_id=d.id
        where h.tag match ${quote(batch.map(phrase).join(' OR '))} and (${exact})
        and h.root_id!='${doc}' and h.root_id>'${after}'
        ${query?`and instr(lower(d.content),lower(${quote(query)}))>0`:''}
        group by h.root_id order by h.root_id limit ${limit}`,signal);
      const found=new Map(page.map(item=>[item.id,item]));
      for(const row of rows){
        if(!validId(row.id)||typeof row.title!=='string'||!row.title.trim())throw invalid();
        if(row.id===doc||row.id<=after||found.has(row.id))continue;
        const tag=[...tagged(row).keys()].find(k=>wanted.has(k));
        if(tag)found.set(row.id,{id:row.id,title:row.title.trim(),tag:wanted.get(tag)});
      }
      page=[...found.values()].sort((a,b)=>a.id===b.id?0:a.id<b.id?-1:1).slice(0,limit);
    }
    return page;
  }
  async related(doc:string,signal:AbortSignal,mode:'preview'|'index'='preview'):Promise<DiaryRelated>{
    check(doc,signal);
    const [refs,raw,inline]=await Promise.all([
      this.api('/api/ref/getBacklink2',{id:doc,k:'',mk:'',containChildren:true,includeMentions:true,sourceFilter:{excludeSelf:true}},signal).catch(()=>undefined),
      this.tags(doc,signal).catch(()=>undefined),
      this.rows(`select distinct content as label from spans where root_id='${doc}' and block_id!=root_id and type like '%tag%' limit 64`,signal)
        .then(rows=>rows.map(r=>{if(typeof r.label!=='string')throw invalid();return r.label;})).catch(()=>undefined)
    ]);
    signal.throwIfAborted();
    const names=[...labels([...(raw?.split(',')??[]),...(inline??[])]).values()];
    const partial=raw===undefined||inline===undefined;
    const tags=names.length||!partial?names:undefined;
    const limit=mode==='preview'?diaryPreviewSize:Infinity;
    const similar=mode==='preview'&&tags?await this.forTag(doc,tags,signal).catch(()=>undefined):undefined;
    signal.throwIfAborted();
    return {tags,...(partial?{partialTags:true}:{}),similar,backlinks:record(refs)?links(doc,refs.backlinks,limit):undefined,
      mentions:record(refs)?links(doc,refs.backmentions,limit):undefined};
  }
  async append(doc:string,target:string,tags:string[],signal:AbortSignal,current:()=>Promise<boolean>):Promise<string[]>{
    check(doc,signal);
    // SiYuan indexes the tags IAL on document roots only. A native block tag
    // requires an inline text edit, which this adapter never performs.
    if(target!==doc)throw Error('块标签需要编辑正文，仅支持追加文档标签。');
    const wanted=labels(tags);
    if(!wanted.size)return [];
    if(wanted.size>maxLabels)throw invalid();
    const rows=await this.rows(`select tag from (${tagSamples([...wanted.values()])}) limit 48`,signal);
    for(const row of rows){
      for(const [key,label] of tagged(row))if(wanted.has(key))wanted.set(key,label);
    }
    const commit=async()=>{
      if(!await current())throw invalid();
      // SiYuan has no atomic append. Read the latest list after the potentially
      // long content check, merge only missing labels and verify the result.
      const raw=await this.tags(doc,signal);
      const before=raw.split(',').map(s=>s.trim()).filter(Boolean);
      const existing=labels(before);
      const added=[...wanted.values()].filter(label=>!existing.has(label.toLowerCase()));
      if(!added.length)return [];
      signal.throwIfAborted();
      await this.api('/api/attr/setBlockAttrs',{id:doc,attrs:{tags:[raw,...added].filter(Boolean).join(',')}},signal);
      const after=new Set((await this.tags(doc,signal)).split(',').map(s=>s.trim()));
      if(![...before,...added].every(s=>after.has(s)))throw invalid();
      return added;
    };
    return globalThis.navigator?.locks?await navigator.locks.request('sac-diary-tags-'+doc,{signal},commit):commit();
  }
}
