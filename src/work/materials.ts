import {isValidDocumentRootId} from '../core.ts';
import type {ReaderLibraryPort,ReaderMap} from '../reader/contracts.ts';
import type {ReaderLibrary} from '../reader/library.ts';
import {isPdfFileName,isPendingPrimaryPdf,isUnavailablePrimaryPdf,type ReaderPdfAttachment} from '../reader/pdf-attachment.ts';
import type {ReaderWorkContext} from '../reader/work-context.ts';
import type {ReaderWorkDocuments} from '../reader/work-documents.ts';
import type {CatalogDocument} from './catalog.ts';
import type {StoragePort} from './store.ts';

export type DocumentCategory = 'document'|'note'|'appendix';
export type MaterialCategory = DocumentCategory|'map'|'pdf';
export type MaterialRole = 'reader-notes'|'reader-outline-map'|'reader-ai-map'|'reader-pdf';
export interface CatalogMaterial extends CatalogDocument {
  workId: string;
  category: MaterialCategory;
  classifiable: boolean;
  derived?: {role:MaterialRole;sourceDocumentId:string;sourceTitle:string;linked?:true;workspaceId?:string;operationId?:string;pdf?:{assetPath:string;primary:boolean}};
}
export interface MaterialListing {items:CatalogMaterial[];issues:string[]}
type Classes = Partial<Record<string,'note'|'appendix'>>;
interface Options {
  storage:StoragePort;
  inventory:Pick<ReaderWorkDocuments,'sourcesWithReaderRecords'|'readableDocuments'> & Partial<Pick<ReaderWorkDocuments,'sourcesWithPdfAttachments'>>;
  library:Pick<ReaderLibrary,'sharedMaterials'|'listWorkMaps'|'loadWorkMap'> & Pick<ReaderLibraryPort,'readPdfAttachment'>;
  context:Pick<ReaderWorkContext,'assertReviewSource'>;
  hasWork?:(id:string)=>Promise<boolean>;
  canInspectReader?:()=>boolean;
  withWriter?:<T>(workId:string,operation:()=>Promise<T>)=>Promise<T>;
}
type State = {schemaVersion:1;workId:string;classes:Classes};
const key = (workId:string) => 'work-material-kinds-v1-'+workId;
const changed = () => Error('资料、分类或工作区归属已变化，请刷新后重新选择。');
const reason = (error:unknown) => error instanceof Error ? error.message : String(error);
const record = (value:unknown):value is Record<string,unknown> => !!value && typeof value==='object' && !Array.isArray(value);
export const isDocumentCategory = (value:unknown):value is DocumentCategory => value==='document'||value==='note'||value==='appendix';

export function parseWorkMaterialKinds(value:unknown,workId:string):State{
    if(!isValidDocumentRootId(workId))throw changed();
    if(value===undefined||value==='')return {schemaVersion:1,workId,classes:{}};
    if(!record(value)||Object.keys(value).length!==3||value.schemaVersion!==1||value.workId!==workId||!record(value.classes)||
       !Object.entries(value.classes).every(([id,category])=>isValidDocumentRootId(id)&&id!==workId&&(category==='note'||category==='appendix')))
      throw Error('此工作区的资料分类记录无法核验，原记录已保留。');
    return {schemaVersion:1,workId,classes:{...value.classes} as Classes};
}

/** A Work's presentation metadata is independent of both native article contents and Reader bindings. */
export class WorkMaterials {
  constructor(private readonly options:Options) {}
  private async state(workId:string):Promise<State>{
    return parseWorkMaterialKinds(await this.options.storage.loadData(key(workId)),workId);
  }

  async list(workId:string,documents:readonly CatalogDocument[]):Promise<MaterialListing>{
    if(!isValidDocumentRootId(workId)||this.options.hasWork&&!await this.options.hasWork(workId))throw changed();
    const issues:string[]=[];
    let classes:Classes|undefined;
    try{classes=(await this.state(workId)).classes;}catch(error){issues.push(reason(error));}
    const originals=new Map<string,CatalogMaterial>();
    for(const doc of documents){
      if(doc.sourceState!=='verified'||!doc.title.value?.trim()||!isValidDocumentRootId(doc.id))continue;
      originals.set(doc.id,{...doc,workId,category:classes?.[doc.id]??'document',classifiable:!!classes&&doc.kind!=='root'});
    }
    if(documents.some(doc=>doc.sourceState==='unverified'||doc.title.error))
      issues.push('部分文档的身份或名称暂不可读取。');
    if(!originals.size||this.options.canInspectReader?.()===false)return {items:[...originals.values()],issues};
    const items=new Map(originals),conflicts=new Set<string>();
    const linkedNotes:CatalogMaterial[]=[],linkedTargets=new Set<string>();
    const pdfs=new Map<string,{original:CatalogMaterial;binding:ReaderPdfAttachment}|null>();
    const primaryPdfSources=new Set<string>();
    const {inventory,library}=this.options;
    const add=(original:CatalogMaterial,id:string,title:string,role:Exclude<MaterialRole,'reader-pdf'>,proof?:{linked:true}|{workspaceId:string;operationId:string})=>{
      const linked=proof&&'linked' in proof;
      if(!isValidDocumentRootId(id)||typeof title!=='string'||!title.trim()||(linked&&id===original.id))return false;
      const collision=linked?items.get(id)?.derived:items.has(id)||linkedTargets.has(id);
      if(collision||conflicts.has(id)){items.delete(id);conflicts.add(id);return false;}
      const row:CatalogMaterial={id,workId,title:{value:title},kind:original.kind,category:role==='reader-notes'?'note':'map',
        derived:{role,sourceDocumentId:original.id,sourceTitle:original.title.value!,...proof},classifiable:false,sourceState:'excluded',readerEligible:false};
      if(linked){
        // Each source can point at the same ordinary document, including a member of this Work.
        linkedNotes.push(row);linkedTargets.add(id);
      }else items.set(id,row);
      return true;
    };

    const [sources,maps]=await Promise.allSettled([inventory.sourcesWithReaderRecords([...originals.keys()]),library.listWorkMaps(workId)]);
    // The role index narrows expensive native reads. Each candidate still needs its binding verified.
    const pdfSources=sources.status==='fulfilled'&&sources.value.size&&library.readPdfAttachment
      ?await inventory.sourcesWithPdfAttachments?.([...sources.value].filter(id=>originals.has(id))).catch(()=>undefined):undefined;
    if(sources.status==='rejected')issues.push('共享阅读资料暂不可核验。'+reason(sources.reason));
    else for(const sourceId of sources.value){
      const original=originals.get(sourceId);
      if(!original)continue;
      const [sharedResult,pdfResult]=await Promise.allSettled([library.sharedMaterials(sourceId),
        !pdfSources||pdfSources.has(sourceId)?library.readPdfAttachment?.(sourceId):undefined]);
      if(pdfResult.status==='rejected'){
        if(isPendingPrimaryPdf(pdfResult.reason)){
          primaryPdfSources.add(sourceId);
          issues.push('《'+original.title.value+'》尚未完成导入。请在最初添加它的工作区，从「资料 → 添加 PDF」重新选择同一份文件。');
        }else if(isUnavailablePrimaryPdf(pdfResult.reason)){
          primaryPdfSources.add(sourceId);
          issues.push('《'+original.title.value+'》'+reason(pdfResult.reason));
        }else issues.push('《'+original.title.value+'》的 PDF 附件暂不可核验。');
      }else if(pdfResult.value){
        const binding=pdfResult.value,id=binding.attachmentDocumentId;
        if(pdfs.has(id)||originals.has(id)||!isValidDocumentRootId(id)||binding.sourceDocumentId!==sourceId||
           !isPdfFileName(binding.fileName)||!binding.assetPath?.trim()){
          pdfs.set(id,null);
          issues.push('《'+original.title.value+'》的 PDF 附件身份无法核验。');
        }else pdfs.set(id,{original,binding});
      }
      if(sharedResult.status==='rejected'){
        issues.push('《'+original.title.value+'》的共享阅读资料暂不可核验。');
      }else if(sharedResult.value){
        const {note,outline,outlineTitle,issue}=sharedResult.value;
        if(note.unavailable)issues.push('《'+original.title.value+'》的共享阅读笔记暂不可用。'+note.unavailable);
        else if(!add(original,note.id,note.title,'reader-notes',note.linked?{linked:true}:undefined))
          issues.push('《'+original.title.value+'》的共享阅读笔记身份无法核验。');
        const name=outlineTitle??outline?.title??'';
        if((outline&&!add(original,outline.mapDocumentId,name==='原文大纲'?'目录图':name,'reader-outline-map'))||issue)
          issues.push('《'+original.title.value+'》的目录图暂不可核验。');
      }
    }
    if(maps.status==='rejected')issues.push('本工作区的 AI 导图暂不可核验。'+reason(maps.reason));
    else for(const summary of maps.value){
      const original=originals.get(summary.sourceDocumentId);
      if(!original)continue;
      try{
        // The archive's picker summaries are untrusted until the fixed root and signed payload agree.
        const saved=await library.loadWorkMap(workId,summary.mapDocumentId);
        if(saved.workId!==workId||saved.mapDocumentId!==summary.mapDocumentId||
           saved.sourceDocumentId!==original.id||saved.workspaceId!==summary.workspaceId)throw changed();
        if(!add(original,saved.mapDocumentId,summary.title,'reader-ai-map',{workspaceId:saved.workspaceId,operationId:saved.operationId}))throw changed();
      }catch{issues.push('《'+original.title.value+'》有一份 AI 导图暂不可核验。');}
    }
    for(const [id,candidate] of pdfs){
      if(!candidate)continue;
      const {original,binding}=candidate;
      if(items.has(id)||linkedTargets.has(id)||conflicts.has(id)||conflicts.has(original.id)){
        issues.push('《'+original.title.value+'》的 PDF 附件身份无法核验。');
        continue;
      }
      if(binding.primary===true)primaryPdfSources.add(original.id);
      items.set(id,{
        id,workId,title:{value:binding.fileName},kind:original.kind,category:'pdf',classifiable:false,sourceState:'excluded',readerEligible:false,
        derived:{role:'reader-pdf',sourceDocumentId:original.id,sourceTitle:original.title.value!,
          pdf:{assetPath:binding.assetPath,primary:binding.primary===true}},
      });
    }
    for(const id of primaryPdfSources)items.delete(id);
    const rows=[...items.values()];
    for(const note of linkedNotes){
      if(conflicts.has(note.id)||primaryPdfSources.has(note.id)){
        issues.push('《'+note.derived!.sourceTitle+'》的共享阅读笔记身份无法核验。');
      }else rows.push(note);
    }
    return {items:rows.filter(item=>!item.derived||!conflicts.has(item.derived.sourceDocumentId)),issues:[...new Set(issues)]};
  }

  private async checkSource(workId:string,row:CatalogMaterial,current:()=>boolean):Promise<void>{
    const sourceId=row.derived?.sourceDocumentId??row.id;
    if(!current()||row.workId!==workId||![workId,row.id,sourceId].every(isValidDocumentRootId))throw changed();
    const [native,readable,registered]=await Promise.all([
      this.options.context.assertReviewSource(workId,sourceId),
      this.options.inventory.readableDocuments([workId,sourceId]),
      this.options.hasWork?.(workId)??true
    ]);
    if(!current()||!registered||native.documentId!==sourceId||!readable.has(workId)||!readable.has(sourceId)||
       row.kind!==(native.kind==='reference'?'external':native.kind))throw changed();
  }

  /** Re-read the clicked role and its article immediately before opening its editor or tree. */
  async resolve(workId:string,row:CatalogMaterial,current:()=>boolean):Promise<ReaderMap|null>{
    await this.checkSource(workId,row,current);
    const derived=row.derived;
    let map:ReaderMap|null=null;
    if(!derived){
      if(row.classifiable&&((await this.state(workId)).classes[row.id]??'document')!==row.category)throw changed();
    }else if(derived.role==='reader-pdf'){
      const binding=await this.options.library.readPdfAttachment?.(derived.sourceDocumentId);
      if(row.category!=='pdf'||!derived.pdf||!binding||binding.sourceDocumentId!==derived.sourceDocumentId||
         binding.attachmentDocumentId!==row.id||binding.assetPath!==derived.pdf.assetPath||
         binding.fileName!==row.title.value||(binding.primary===true)!==derived.pdf.primary)throw changed();
    }else if(derived.role==='reader-ai-map'){
      const saved=await this.options.library.loadWorkMap(workId,row.id);
      if(saved.workId!==workId||saved.mapDocumentId!==row.id||saved.sourceDocumentId!==derived.sourceDocumentId||
         saved.workspaceId!==derived.workspaceId||saved.operationId!==derived.operationId)throw changed();
      map=saved;
    }else{
      const shared=await this.options.library.sharedMaterials(derived.sourceDocumentId);
      if(derived.role==='reader-notes'){
        if(shared?.note.id!==row.id||shared.note.unavailable||shared.note.linked!==derived.linked)throw changed();
      }
      else if(derived.role==='reader-outline-map'&&shared?.outline?.mapDocumentId===row.id&&shared.outline.sourceDocumentId===derived.sourceDocumentId)map=shared.outline;
      else throw changed();
    }
    if(derived)await this.checkSource(workId,row,current);
    if(!current())throw changed();
    return map;
  }

  async classify(workId:string,row:CatalogMaterial,next:DocumentCategory,current:()=>boolean):Promise<void>{
    if(!current()||row.workId!==workId||!row.classifiable||row.derived||row.kind==='root'||row.id===workId||
       !isDocumentCategory(next)||!isDocumentCategory(row.category))throw changed();
    const update=async()=>{
      await this.checkSource(workId,row,current);
      const previous=await this.state(workId),expected=previous.classes[row.id]??'document';
      if(!current()||expected!==row.category)throw changed();
      if(next===expected)return;
      const classes={...previous.classes};
      if(next==='document')delete classes[row.id];else classes[row.id]=next;
      await this.options.storage.saveData(key(workId),{...previous,classes});
      const saved=await this.state(workId);
      if((saved.classes[row.id]??'document')!==next)
        throw Error('资料分类写后读回不一致，请刷新核对。');
      try{await this.checkSource(workId,row,current);}
      catch(error){
        const latest=await this.state(workId);
        if((latest.classes[row.id]??'document')===next){
          if(expected==='document')delete latest.classes[row.id];else latest.classes[row.id]=expected;
          await this.options.storage.saveData(key(workId),latest);
        }
        throw error;
      }
    };
    if(this.options.withWriter)return this.options.withWriter(workId,update);
    if(!globalThis.navigator?.locks)throw Error('当前宿主暂不能锁定工作区资料分类。');
    await navigator.locks.request(key(workId),update);
  }
}
