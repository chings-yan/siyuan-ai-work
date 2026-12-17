import assert from 'node:assert/strict';
import type {ReaderKernelPort} from '../../src/reader/kernel.ts';
import { ReaderLibrary } from '../../src/reader/library.ts';
import type { ReaderNativeDocument } from '../../src/reader/types.ts';

export const source = '20261115000000-source1', notebook = '20261115000000-notebk1';
export const h1 = '20261115000000-head001', h2 = '20261115000000-head002';
export const operationA='30000000-0000-4000-8000-000000000001',operationB='30000000-0000-4000-8000-000000000002';
export const clone = <T>(x: T): T => structuredClone(x);
export type Block = {id: string; root: string; type: string; subType?: string; content: string; markdown: string; attrs: Record<string,string>};
export function fixture(initialNotes?:'outline'|'minimal') {
  const docs = new Map<string, ReaderNativeDocument>([[source,{id:source,notebookId:notebook,path:`/${source}.sy`,attrs:{id:source,type:'doc',title:'合成原文'}}]]);
  const blocks = new Map<string, Block>();
  blocks.set(h1,{id:h1,root:source,type:'h',subType:'h2',content:'第一章',markdown:'## 第一章',attrs:{id:h1}});
  blocks.set(h2,{id:h2,root:source,type:'h',subType:'h3',content:'子节 <测试>',markdown:'### 子节 <测试>',attrs:{id:h2}});
  const disk = new Map<string,unknown>(); let sequence=10;
  const state={closed:false,loseCreate:false,loseAttrs:false,failStorage:false,version:'3.8.10',createCalls:0,updateCalls:0};
  const parse=(markdown:string,root:string):Block[]=>{
    const result:Block[]=[];
    for(const match of markdown.matchAll(/([\s\S]*?)\n\{: ([^}]+)\}(?:\n|$)/g)) {
      const attrs=Object.fromEntries([...match[2].matchAll(/([\w-]+)="([^"]*)"/g)].map(m=>[m[1],m[2]]));
      assert.ok(attrs.id,'writes must preallocate native block IDs');
      const md=match[1].trim(),level=/^(#{1,6}) /.exec(md);
      result.push({id:attrs.id,root,type:md.startsWith('```')?'c':level?'h':'p',subType:level?`h${level[1].length}`:undefined,content:level?md.slice(level[0].length).replace(/\\([\\`*_{}\[\]<>#!|])/g,'$1'):md,markdown:md,attrs});
    }
    return result;
  };
  const children=(root:string)=>[...blocks.values()].filter(b=>b.root===root);
  const kernel:ReaderKernelPort={read:{
    version:async()=>state.version,
    readDocument:async(id:string)=>clone(docs.get(id)??null),
    findRoleDocuments:async(id:string)=>clone([...docs.values()].filter(d=>d.attrs['custom-hermes-reader-source-id']===id)),
    listDirectDocuments:async(id:string)=>clone([...docs.values()].filter(d=>d.path===`${docs.get(id)?.path.slice(0,-3)}/${d.id}.sy`)),
  },call:async(path:string,body:Record<string,unknown>={})=>{
    const id=String(body.id??'');
    if(path==='/api/notebook/lsNotebooks')return {notebooks:[{id:notebook,closed:state.closed}]};
    if(path==='/api/sqlite/flushTransaction')return null;
    if(path==='/api/outline/getDocOutline')return children(id).filter(b=>b.type==='h').map(b=>({id:b.id,subType:b.subType,blocks:[]}));
    if(path==='/api/query/sql')return [...blocks.values()].filter(b=>String(body.stmt).includes(`'${b.id}'`)).map(b=>({id:b.id,root_id:b.root,type:b.type,subtype:b.subType,content:b.content}));
    // SiYuan ChildBlock serializes empty optional strings with omitempty.
    if(path==='/api/block/getChildBlocks')return children(id).map(b=>({id:b.id,type:b.type,...(b.subType?{subType:b.subType}:{}),...(b.content?{content:b.content}:{}),...(b.markdown?{markdown:b.markdown}:{})}));
    if(path==='/api/attr/getBlockAttrs')return clone(docs.get(id)?.attrs??blocks.get(id)?.attrs??{});
    if(path==='/api/attr/batchGetBlockAttrs')return Object.fromEntries((body.ids as string[]).map(blockId=>[blockId,clone(blocks.get(blockId)?.attrs??{})]));
    if(path==='/api/block/checkBlockExist')return docs.has(id)||blocks.has(id);
    if(path==='/api/block/getBlockInfo'){
      const b=blocks.get(id),d=docs.get(b?.root??id); if(!d)throw Error('block missing');return {rootID:d.id,box:d.notebookId,path:d.path};
    }
    if(path==='/api/block/getBlockKramdown'){
      const rows=docs.has(id)?children(id):[blocks.get(id)!];if(rows.some(b=>!b))throw Error('block missing');
      return {id,kramdown:rows.map(b=>b.markdown+'\n{: '+Object.entries(b.attrs).map(([k,v])=>`${k}="${v}"`).join(' ')+'}').join('\n\n')};
    }
    if(path==='/api/filetree/createDocByParent') {
      state.createCalls++; assert.equal(body.notebook,notebook);assert.equal((body.title as {format:string}).format,'plain');
      if(docs.has(id))throw Error('documentIDConflict');
      const parent=docs.get(String(body.parentID));assert.ok(parent);
      docs.set(id,{id,notebookId:notebook,path:parent.path.slice(0,-3)+`/${id}.sy`,attrs:{id,type:'doc',title:(body.title as {text:string}).text}});
      for(const b of parse(String(body.markdown),id))blocks.set(b.id,b);
      if(state.loseCreate){state.loseCreate=false;throw Error('create receipt lost');}return {id};
    }
    if(path==='/api/attr/setBlockAttrs') {
      const target=docs.get(id)??blocks.get(id);assert.ok(target);
      if(state.loseAttrs){state.loseAttrs=false;throw Error('attribute receipt unavailable');}
      Object.assign(target.attrs,body.attrs);return null;
    }
    if(path==='/api/block/updateBlock') {
      const old=blocks.get(id);assert.ok(old);assert.equal(old.type,'c');
      const parsed=parse(String(body.data),old.root);assert.equal(parsed.length,1);assert.equal(parsed[0].id,id);
      blocks.set(id,{...parsed[0],attrs:{...old.attrs,...parsed[0].attrs}});state.updateCalls++;return [];
    }
    if(path==='/api/block/insertBlock'||path==='/api/block/appendBlock') {
      const next=blocks.get(String(body.nextID??'')),previous=blocks.get(String(body.previousID??''));
      const root=next?.root??previous?.root??String(body.parentID);assert.ok(docs.has(root),'must write to a document or sibling boundary');
      const inserted=parse(String(body.data),root),all=[...blocks.entries()];
      for(const b of inserted)assert.ok(!blocks.has(b.id));
      const at=next?all.findIndex(([k])=>k===next.id):previous?all.findIndex(([k])=>k===previous.id)+1:all.length;
      all.splice(at,0,...inserted.map(b=>[b.id,b] as [string,Block]));blocks.clear();for(const [k,b] of all)blocks.set(k,b);return [];
    }
    throw Error('unexpected native API: '+path);
  }};
  const storage={loadData:async(k:string)=>clone(disk.get(k)),saveData:async(k:string,v:unknown)=>{if(state.failStorage)throw Error('storage failed');disk.set(k,clone(v));}};
  const options={initialNotes,kernel,storage,withWriter:async<T>(fn:()=>Promise<T>)=>fn(),makeId:()=>`20261115000000-${String(sequence++).padStart(7,'0')}`};
  return {docs,blocks,disk,state,options,library:()=>new ReaderLibrary(options)};
}

