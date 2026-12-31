import {isValidDocumentRootId} from '../core.ts';
import type {StoragePort} from '../work/store.ts';
import {ReaderKernel,type ReaderKernelPort} from './kernel.ts';
import {makeReaderNodeId} from './library.ts';
import {readEpub,epubMarkdown,isEpubName} from './epub.ts';
import {assertPdfDocument,assertPdfChild,readPdfWork} from './pdf-primary-source.ts';
import {ReaderWorkDocuments,WORK_SOURCE_LIMIT} from './work-documents.ts';
import {supportsReaderVersion} from './host.ts';
import {hash,operation,record} from './work-map-types.ts';
import type {ReaderWorkContextPort} from './work-context.ts';

export const EPUB_ATTR={source:'custom-hermes-epub-source',work:'custom-hermes-epub-work',sha:'custom-hermes-epub-sha256',proof:'custom-hermes-epub-proof',operation:'custom-hermes-epub-operation',original:'custom-hermes-epub-original'} as const;
interface ImportRecord {schemaVersion:1;workId:string;sha256:string;bytes:number;fileName:string;sourceId:string;proofId:string;operationId:string;notebookId:string;state:'preparing'|'ready';assets:Record<string,string>}
const keys=['schemaVersion','workId','sha256','bytes','fileName','sourceId','proofId','operationId','notebookId','state','assets'];
const invalid=()=>Error('EPUB 导入记录或原文归属无法核验，已保留原记录；请恢复同一文件');
const pathOK=(v:unknown):v is string=>typeof v==='string'&&/^assets\/[a-zA-Z0-9/_-]+\.(?:epub|png|jpg|gif)$/.test(v)&&!v.includes('//');
export function parseEpubImport(v:unknown,workId:string,digest:string):ImportRecord {
  if(!record(v)||Object.keys(v).length!==keys.length||!keys.every(k=>Object.hasOwn(v,k))||v.schemaVersion!==1||v.workId!==workId||v.sha256!==digest||!hash(digest)||!isEpubName(v.fileName)||
    !Number.isSafeInteger(v.bytes)||Number(v.bytes)<1||Number(v.bytes)>64*1024*1024||!operation(v.operationId)||!['preparing','ready'].includes(String(v.state))||
    ![v.workId,v.sourceId,v.proofId,v.notebookId].every(isValidDocumentRootId)||new Set([v.workId,v.sourceId,v.proofId,v.notebookId]).size!==4||
    !record(v.assets)||Object.keys(v.assets).length>5001||!Object.entries(v.assets).every(([k,p])=>/^(?:original|image-\d+)$/.test(k)&&pathOK(p)))throw invalid();
  return v as unknown as ImportRecord;
}
interface Options {storage:StoragePort;context:Pick<ReaderWorkContextPort,'assertSource'>;kernel?:ReaderKernelPort;dom?:Document;makeId?:()=>string;withWriter?:<T>(workId:string,run:()=>Promise<T>)=>Promise<T>}
/** One native document per book, under the existing Work. No PDF role, OCR cache, AI request or existing-note rewrite. */
export class ReaderEpubImports {
  private kernel:ReaderKernelPort;private nextId:()=>string;
  constructor(private options:Options){this.kernel=options.kernel??new ReaderKernel();this.nextId=options.makeId??makeReaderNodeId;}
  // Parse before creating an empty project. The dialog owns this one prepared
  // import until it is confirmed or dismissed, never a global cache of books.
  async prepare(file:File){
    const book=await readEpub(file,this.options.dom);
    const title=book.title.replace(/[\\/]/g,'／').trim()||file.name.slice(0,-5).trim();
    return {title,file:{key:'epub:'+book.sha256,import:(id:string,current:()=>boolean)=>this.importBook(id,file,current,{},book)}};
  }
  async add(workId:string,file:File,current:()=>boolean,options:{navigationCopy?:boolean}={}):Promise<string> {
    return this.importBook(workId,file,current,options);
  }
  private async importBook(workId:string,file:File,current:()=>boolean,options:{navigationCopy?:boolean},prepared?:Awaited<ReturnType<typeof readEpub>>):Promise<string> {
    if(!isValidDocumentRootId(workId))throw invalid();
    const check=()=>{if(!current())throw Error('项目已变化，EPUB 导入已暂停。返回原项目后选择同一文件可继续。');};
    check();const book=prepared??await readEpub(file,this.options.dom);check();
    const copy=options.navigationCopy===true,edition='custom-hermes-epub-edition';
    const key=(copy?'reader-epub-copy-v2-':'reader-epub-import-v1-')+workId+'-'+book.sha256,k=this.kernel;
    const run=async()=>{
      const scope=async()=>{check();await this.options.context.assertSource(workId,workId);check();return readPdfWork(k,workId);};
      const work=await scope();if(!supportsReaderVersion(await k.read.version()))throw Error('导入 EPUB 需要思源 3.8.10 或以上');
      const saved=await this.options.storage.loadData(key);check();let entry:ImportRecord;
      const save=async()=>{check();parseEpubImport(entry,workId,book.sha256);await this.options.storage.saveData(key,entry);
        const read=parseEpubImport(await this.options.storage.loadData(key),workId,book.sha256);if(JSON.stringify(read)!==JSON.stringify(entry))throw invalid();check();};
      if(saved!==undefined&&saved!=='')entry=parseEpubImport(saved,workId,book.sha256);
      else {
        await k.call('/api/sqlite/flushTransaction');
        const rows=await k.call('/api/query/sql',{stmt:`select distinct b.root_id as source_id,p.value as proof_id,o.value as operation_id from attributes a join blocks b on b.id=a.block_id join attributes w on w.block_id=b.id and w.name='${EPUB_ATTR.work}' join attributes p on p.block_id=b.id and p.name='${EPUB_ATTR.proof}' join attributes o on o.block_id=b.id and o.name='${EPUB_ATTR.operation}' where a.name='${EPUB_ATTR.sha}' and a.value='${book.sha256}' and w.value='${workId}' and ${copy?'':'not '}exists(select 1 from attributes e where e.block_id=b.id and e.name='${edition}' ${copy?"and e.value='navigation-v2'":''}) limit 2`});
        if(!Array.isArray(rows)||rows.length>1||rows.length&&!record(rows[0]))throw invalid();const prior=rows[0];
        if(!prior&&(await new ReaderWorkDocuments(k).list(workId)).length>=WORK_SOURCE_LIMIT)throw Error('项目资料已达上限，无法添加 EPUB');
        entry=parseEpubImport({schemaVersion:1,workId,sha256:book.sha256,bytes:book.bytes,fileName:book.fileName,sourceId:prior?.source_id??this.nextId(),proofId:prior?.proof_id??this.nextId(),operationId:prior?.operation_id??crypto.randomUUID(),notebookId:work.notebookId,state:'preparing',assets:{}},workId,book.sha256);
        await save();
      }
      if(entry.bytes!==book.bytes)throw invalid();
      const attrs=():Record<string,string>=>({[EPUB_ATTR.source]:entry.sourceId,[EPUB_ATTR.work]:workId,[EPUB_ATTR.sha]:entry.sha256,[EPUB_ATTR.proof]:entry.proofId,[EPUB_ATTR.operation]:entry.operationId,[EPUB_ATTR.original]:entry.assets.original,...(copy?{[edition]:'navigation-v2'}:{})});
      const document=async(requireAttrs:boolean)=>{
        const parent=await scope(),doc=await k.read.readDocument(entry.sourceId);check();if(!doc)return null;
        assertPdfDocument(doc,entry.sourceId);await assertPdfChild(k,doc,parent,true);
        const info=await k.call('/api/block/getBlockInfo',{id:entry.proofId}),proof=await k.call('/api/attr/getBlockAttrs',{id:entry.proofId});
        if(!record(info)||info.rootID!==doc.id||info.path!==doc.path||info.box!==doc.notebookId||!record(proof)||proof.id!==entry.proofId)throw invalid();
        for(const [name,value] of Object.entries(attrs())){
          if(value!==undefined&&proof[name]!==value)throw invalid();
          if(value!==undefined&&(requireAttrs||Object.hasOwn(doc.attrs,name))&&doc.attrs[name]!==value)throw invalid();
        }
        if(!pathOK(proof[EPUB_ATTR.original]))throw invalid();
        return doc;
      };
      if(entry.state==='ready'){
        if(!entry.assets.original||!await document(true))throw invalid();
        if(!k.verifyAsset)throw Error('当前宿主无法核验电子书原件');await k.verifyAsset(entry.assets.original,file);check();return entry.sourceId;
      }
      // Reuse deterministic upload names after an uncertain reply. All retained files are verified byte for byte.
      const stage=async(slot:string,data:File,ext:string)=>{
        if(!k.uploadAsset||!k.verifyAsset)throw Error('当前宿主无法保存电子书资源');
        const name='reader-epub-'+entry.operationId+'-'+slot,upload=name+'.'+ext;let path=entry.assets[slot];
        if(!path){
          const found=await k.call('/api/search/searchAsset',{k:name,exts:[ext],page:1,pageSize:2,includeMetadata:false,match:{field:'name',mode:'prefix',value:name}});check();
          if(!Array.isArray(found)||found.length>1)throw invalid();
          if(found.length){const row=found[0],leaf=String(row?.path).split('/').at(-1)!;
            if(!pathOK(row?.path)||!(leaf===upload||leaf.startsWith(name+'-')&&leaf.endsWith('.'+ext)&&isValidDocumentRootId(leaf.slice(name.length+1,-ext.length-1))))throw invalid();path=row.path;
          }else{
            await scope();const receipt=await k.uploadAsset(workId,data,upload);check();
            if(!record(receipt)||!record(receipt.succMap)||Object.keys(receipt.succMap).length!==1||!pathOK(receipt.succMap[upload])||
              [receipt.errFiles,receipt.failedFiles].some(e=>e!=null&&(!Array.isArray(e)||e.length)))throw Error('电子书上传结果尚未确认，请重试同一文件');
            path=receipt.succMap[upload];
          }
        }
        await k.verifyAsset(path,data);check();entry={...entry,assets:{...entry.assets,[slot]:path}};await save();return path;
      };
      await document(false); // Refuse an ID collision before uploading anything further.
      await stage('original',file,'epub');
      const images=new Map<string,string>();
      for(let i=0;i<book.images.length;i++){
        const image=book.images[i],ext=image.mime==='image/png'?'png':image.mime==='image/jpeg'?'jpg':'gif';
        images.set(image.path,await stage('image-'+i,new File([image.bytes as BlobPart],'image.'+ext,{type:image.mime}),ext));
      }
      let doc=await document(false);
      if(!doc){
        const parent=await scope();if(parent.notebookId!==entry.notebookId)throw invalid();
        if((await new ReaderWorkDocuments(k).list(workId)).length>=WORK_SOURCE_LIMIT)throw Error('项目资料已达上限，已保留导入记录');
        const proof=Object.entries(attrs()).map(([name,value])=>name+'="'+value+'"').join(' ');
        const markdown='[EPUB 原件]('+entry.assets.original+')\n{: id="'+entry.proofId+'" '+proof+'}\n\n'+epubMarkdown(book,images);
        let error:unknown;try{await k.call('/api/filetree/createDocByParent',{notebook:entry.notebookId,parentID:workId,id:entry.sourceId,title:{format:'plain',text:book.title+' · EPUB'+(copy?'（目录修订）':'')},markdown});}catch(e){error=e;}
        check();doc=await document(false);if(!doc)throw error??Error('EPUB 正文尚未读回，请重试同一文件');
      }
      const missing=Object.fromEntries(Object.entries(attrs()).filter(([name])=>!Object.hasOwn(doc!.attrs,name)));
      if(Object.keys(missing).length){await scope();await k.call('/api/attr/setBlockAttrs',{id:entry.sourceId,attrs:missing});}
      if(!await document(true))throw invalid();entry={...entry,state:'ready'};await save();return entry.sourceId;
    };
    if(this.options.withWriter)return this.options.withWriter(workId,run);
    if(!globalThis.navigator?.locks)throw Error('当前宿主缺少导入写入锁');
    return navigator.locks.request('hermes-reader-pdf-import-v1:'+workId,run);
  }
}
