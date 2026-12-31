import {isValidDocumentRootId as validId} from '../core.ts';
import {EPUB_ATTR} from '../reader/epub-import.ts';
import {PDF_ORIGIN} from '../reader/pdf-primary-source.ts';
import type {ReaderWorkDocuments} from '../reader/work-documents.ts';
import {bookImportAttribute,bookSourceAttribute,validBookImport,type WorkService} from './service.ts';
import type {ExistingDocument,Notebook,WorkCreator} from './create.ts';
import {trapDialogKey} from './dialog-focus.ts';
import {showProjectDialog} from './viewport.ts';

type Current=()=>boolean;
type BookFile={key:string;import:(workId:string,current:Current)=>Promise<string>};
export type BookChoice={title:string;documentId?:string;file?:BookFile};
type Location={owners:string[];sourceId?:string;reserved?:string};
type Setup={notebooks:Notebook[];notebookId:string;works:{id:string;title:string;unavailable?:boolean;completed?:boolean}[]};
export interface BookPorts{
  creator:Pick<WorkCreator,'submit'>;
  service:Pick<WorkService,'finishBook'>;
  setup(signal:AbortSignal):Promise<Setup>;
  search(query:string,boxes:string[]):Promise<ExistingDocument[]>;
  file(file:File):Promise<BookChoice>;
  locate(choice:BookChoice):Promise<Location>;
  reference(workId:string,sourceId:string,current:Current):Promise<void>;
  pin(workId:string,sourceId:string,title:string,current:Current,pdf:boolean):Promise<void>;
}
type Index={
  ids:()=>Promise<string[]>;
  documents:Pick<ReaderWorkDocuments,'readablePaths'>;
  query:(stmt:string)=>Promise<unknown>;
  attrs:(id:string)=>Promise<Record<string,string>>;
};
const changed=()=>Error('原文或所属项目已变化，请重新选书。');

// Only query the selected source and its explicit references. Never load the
// complete project catalog, reading workspaces or task lists to fill a picker.
export async function locateBook(choice:BookChoice,index:Index):Promise<Location>{
  const ids=new Set(await index.ids());
  let sourceId=choice.documentId,reserved:string|undefined;
  const {file}=choice;
  if(file){
    if(!validBookImport(file.key)||sourceId)throw changed();
    const pdf=file.key.startsWith('pdf:'),digest=file.key.split(':')[1];
    const attr=pdf?PDF_ORIGIN.digest:EPUB_ATTR.sha;
    const rows=await index.query(`select distinct b.id,a.name from attributes a join blocks b on b.id=a.block_id
      where b.type='d' and ((a.name='${bookImportAttribute}' and a.value='${file.key}')
      or (a.name='${attr}' and a.value='${digest}' and not exists
        (select 1 from attributes e where e.block_id=b.id and e.name='custom-hermes-epub-edition'))) limit 3`);
    if(!Array.isArray(rows)||rows.length>2)throw Error('找到多份导入记录，请从项目资料选择原文。');
    let verifiedSource=false;
    for(const row of rows){
      if(!validId(row?.id))throw changed();
      const a=await index.attrs(row.id);
      if(row.name===bookImportAttribute){
        if(!ids.has(row.id)||a[bookImportAttribute]!==file.key||a['custom-ai-work-v0']!=='1')throw changed();
        if(!a[bookSourceAttribute]){
          if(reserved)throw changed();
          reserved=row.id;
        }else{
          if(!validId(a[bookSourceAttribute])||sourceId&&sourceId!==a[bookSourceAttribute])throw changed();
          sourceId=a[bookSourceAttribute];
        }
      }else{
        if(row.name!==attr||a[attr]!==digest||a[pdf?PDF_ORIGIN.source:EPUB_ATTR.source]!==row.id||sourceId&&sourceId!==row.id)throw changed();
        sourceId=row.id;verifiedSource=true;
      }
    }
    if(reserved)return {owners:[reserved],reserved};
    if(!sourceId)return {owners:[]};
    if(!verifiedSource)throw changed();
  }
  if(!validId(sourceId))throw changed();
  const path=(await index.documents.readablePaths([sourceId])).get(sourceId);
  if(!path||!path.title||!file&&path.title!==choice.title)throw Error('请选择可阅读的原文。文档可能已改名、移走或属于阅读笔记。');
  const owners=new Set(path.path.slice(1,-3).split('/').reverse().filter(id=>ids.has(id)));
  if(ids.size){
    const refs=await index.query(`select distinct b.root_id as work_id from attributes a join blocks b on b.id=a.block_id
      join attributes r on r.block_id=b.id and r.name='custom-ai-work-role' and r.value='external-ref'
      where a.name='custom-ai-work-document-id' and a.value='${sourceId}'`);
    if(!Array.isArray(refs))throw changed();
    for(const row of refs)if(ids.has(row?.work_id))owners.add(row.work_id);
  }
  return {owners:[...owners],sourceId};
}

export class BookIntake{
  constructor(readonly ports:BookPorts){}
  async save(choice:BookChoice,destination:string,notebookId:string,current:Current){
    const check=()=>{if(!current())throw Error('书架已关闭，请重新选书。');};
    const {file,documentId,title}=choice;
    const {creator,service,locate,reference,pin}=this.ports;
    const run=async()=>{
      check();
      const location=await locate(choice);check();
      let workId=destination||location.reserved||'',sourceId=location.sourceId;
      if(!workId){
        if(location.owners.length)throw Error('这本书已有项目，请重新选择原文以沿用已有项目。');
        if(!file&&!validId(documentId)||file&&!validBookImport(file.key))throw changed();
        const result=await creator.submit({mode:file?'blank':'current',book:file?.key??'root',title,
          documentId:documentId??null,notebookId,goal:'',taskId:null});
        if(result.kind!=='complete'||!result.work)throw Error(result.message+' 请到「项目 → 新建项目」核对创建记录。');
        workId=result.work.id;
        if(!file&&workId!==documentId)throw changed();
      }
      check();
      if(!validId(workId)||location.reserved&&workId!==location.reserved)throw changed();
      if(file&&!sourceId){
        sourceId=await file.import(workId,current);check();
        if(!destination||location.reserved)await service.finishBook(workId,sourceId,file.key);
      }else if(sourceId&&workId!==sourceId&&!location.owners.includes(workId)){
        await reference(workId,sourceId,current);
      }
      check();if(!validId(sourceId))throw changed();
      await pin(workId,sourceId,title,current,!!file?.key.startsWith('pdf:'));
      return {workId,sourceId};
    };
    // Two windows may have previewed an unowned file. Recheck after acquiring
    // the same lock, before creating any document or writing a reference.
    const locks=globalThis.navigator?.locks;
    return locks?locks.request('siyuan-ai-collab:book-add:'+(documentId??file?.key),run):run();
  }
}

export function showBookDialog(trigger:HTMLButtonElement,intake:BookIntake,active:Current,
    open:(workId:string,sourceId:string)=>Promise<void>,onClose?:()=>void){
  const doc=trigger.ownerDocument,win=doc.defaultView!,dialog=doc.createElement('dialog');
  const lifetime=new win.AbortController();
  dialog.className='sac-group-dialog sac-book-dialog';
  dialog.setAttribute('aria-label','添加书籍');
  dialog.innerHTML=`<form>
    <header><h3>添加书籍</h3><button type="button" data-book-cancel aria-label="关闭">×</button></header>
    <fieldset disabled>
      <div class="sac-book-find"><input type="search" placeholder="搜索思源文档标题" aria-label="搜索思源文档标题" autocomplete="off" maxlength="100">
      <button type="button" data-book-file>选择 PDF / EPUB</button>
      <input type="file" hidden accept=".pdf,.epub,application/pdf,application/epub+zip"></div>
      <div data-book-results></div>
      <div data-book-selection hidden>
        <strong></strong>
        <label>项目<select data-book-owner></select></label>
        <label hidden>保存位置<select data-book-notebook></select></label>
        <p></p>
      </div>
    </fieldset>
    <div role="status">正在读取笔记本和项目…</div>
    <div role="alert"></div>
    <footer><button type="button" data-book-cancel>取消</button><button type="submit" disabled>开始阅读</button></footer>
    </form>`;
  const find=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!;
  const form=find<HTMLFormElement>('form'),fields=find<HTMLFieldSetElement>('fieldset'),search=find<HTMLInputElement>('[type=search]');
  const file=find<HTMLInputElement>('[type=file]'),results=find('[data-book-results]'),selection=find('[data-book-selection]');
  const owner=find<HTMLSelectElement>('[data-book-owner]'),notebook=find<HTMLSelectElement>('[data-book-notebook]');
  const submit=find<HTMLButtonElement>('[type=submit]'),status=find('[role=status]'),error=find('[role=alert]');
  let epoch=0,timer:number|undefined,busy=false,setup:Setup,chosen:BookChoice|undefined,location:Location;
  const current=()=>!lifetime.signal.aborted&&dialog.isConnected&&active();
  const close=(focus=true)=>{
    if(lifetime.signal.aborted)return;
    lifetime.abort();win.clearTimeout(timer);chosen=undefined;file.value='';
    dialog.close?.();dialog.remove();onClose?.();
    if(focus&&trigger.isConnected)trigger.focus({preventScroll:true});
  };
  const fail=(e:unknown)=>{status.textContent='';error.textContent=e instanceof Error?e.message:'无法添加书籍，请重试。';};
  const option=(value:string,title:string)=>{
    const node=doc.createElement('option');node.value=value;node.textContent=title;return node;
  };
  function reset(){
    win.clearTimeout(timer);chosen=undefined;selection.hidden=true;submit.disabled=true;
    results.replaceChildren();status.textContent=error.textContent='';
    return ++epoch;
  }
  function explain(){
    const work=owner.value,create=!work&&owner.selectedIndex>=0;
    notebook.parentElement!.hidden=!create||!chosen?.file;
    const matched=location.owners.includes(work);
    find('[data-book-selection] p').textContent=owner.selectedIndex<0?'这份原文用于多个项目，请选择要继续的项目。':
      create?'将创建同名阅读项目，可在项目里安排计划和任务。':
      location.reserved?'在原项目中继续导入，不重复创建。':
      matched?'沿用该项目中的阅读记录，原文和笔记会保留。':
      location.sourceId?'将原文关联到所选项目，共用阅读笔记。':'将这本书导入所选项目。';
    submit.disabled=owner.selectedIndex<0||create&&!!chosen?.file&&!notebook.value;
  }
  owner.onchange=notebook.onchange=explain;
  async function choose(source:BookChoice|Promise<BookChoice>){
    const ticket=reset();status.textContent='正在核对原文和项目…';
    try{
      const choice=await source;
      if(!current()||epoch!==ticket)return;
      const found=await intake.ports.locate(choice);
      if(!current()||epoch!==ticket)return;
      const owners=new Set(found.owners);
      const works=setup.works.filter(w=>!w.unavailable&&(!w.completed||owners.has(w.id)));
      if(works.filter(w=>owners.has(w.id)).length!==owners.size)throw Error('原项目暂不可用，请重新打开添加书籍核对。');
      location=found;chosen=choice;
      owner.replaceChildren();
      if(!found.owners.length)owner.append(option('','新建同名阅读项目'));
      const options=doc.createDocumentFragment();
      for(const w of works)if(!found.reserved||w.id===found.reserved)
        options.append(option(w.id,w.title+(w.completed?'（已完成）':'')));
      owner.append(options);
      if(found.owners.length===1)owner.value=found.owners[0];
      else if(found.owners.length>1)owner.selectedIndex=-1;
      find('[data-book-selection] strong').textContent=choice.title;
      selection.hidden=false;status.textContent='';explain();
    }catch(e){if(current()&&ticket===epoch)fail(e);}
  }
  search.oninput=()=>{
    const ticket=reset(),q=search.value.trim();
    if(!q)return;
    status.textContent='正在查找文档…';
    timer=win.setTimeout(async()=>{
      if(!current())return;
      try{
        const docs=await intake.ports.search(q,setup.notebooks.map(n=>n.id));
        if(!current()||ticket!==epoch)return;
        status.textContent=docs.length?'':'没有找到匹配的可读文档。';
        for(const d of docs){
          const button=doc.createElement('button');button.type='button';button.dataset.bookResult=d.id;
          const name=doc.createElement('span'),box=doc.createElement('small');
          name.textContent=d.title;box.textContent=setup.notebooks.find(n=>n.id===d.notebookId)?.name??'';
          button.title=d.title+' · '+d.id;button.append(name,box);
          button.onclick=()=>{search.value=d.title;void choose({title:d.title,documentId:d.id});};
          results.append(button);
        }
      }catch(e){if(current()&&ticket===epoch)fail(e);}
    },180);
  };
  find('[data-book-file]').onclick=()=>file.click();
  file.onchange=()=>{
    const value=file.files?.[0];if(!value)return;
    file.value='';search.value='';
    fields.disabled=true;
    void choose(intake.ports.file(value)).finally(()=>{if(current())fields.disabled=false;});
  };
  form.onclick=e=>{
    e.stopPropagation();
    if(!busy&&(e.target as Element).closest('[data-book-cancel]'))close();
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(!current()||busy||!chosen||submit.disabled||fields.disabled)return;
    const choice=chosen;
    busy=fields.disabled=submit.disabled=true;
    error.textContent='';status.textContent=choice.file?'正在导入并加入书架…':'正在加入书架…';
    try{
      const saved=await intake.save(choice,owner.value,notebook.value,current);
      if(!current())return;
      close(false);
      await open(saved.workId,saved.sourceId);
    }catch(e){
      if(!current())return;
      busy=fields.disabled=submit.disabled=false;
      fail(e);
    }
  };
  dialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
  dialog.onkeydown=e=>{e.stopPropagation();trapDialogKey(e,dialog,busy,close);};
  (trigger.closest('.sac-page-inner')??trigger.parentElement!).append(dialog);
  showProjectDialog(dialog);
  void intake.ports.setup(lifetime.signal).then(data=>{
    if(!current())return;
    if(!data.notebooks.length)throw Error('请先在思源打开笔记本。');
    setup=data;
    for(const box of data.notebooks)notebook.append(option(box.id,box.name));
    if(data.notebooks.some(n=>n.id===data.notebookId))notebook.value=data.notebookId;
    status.textContent='';fields.disabled=false;search.focus();
  }).catch(e=>{if(current())fail(e);});
  return ()=>close(false);
}
