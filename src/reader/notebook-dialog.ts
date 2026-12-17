import {trapDialogKey} from '../work/dialog-focus.ts';
import type {StoragePort} from '../work/store.ts';
import type {ReaderTreeNode} from './contracts.ts';
import {storedPatterns,savePattern} from './notebook-patterns.ts';
import {IncompatibleNotebookMap} from './notebook-maps.ts';
import {mapLines,notebookLabels,patterns,patternLines,validatePlan,
  type NoteLine,type NotebookKind,type NotebookMap,type NotebookPlan,type NotebookSummary} from './notebook.ts';

interface Options {
  document:Document;
  article:string;
  current:string;
  outline:NoteLine[];
  storage?:StoragePort;
  existing?:()=>Promise<NotebookSummary[]>;
  maps:()=>Promise<{items:NotebookMap[];warning:string;pending?:boolean}>;
  initialMap?:NotebookMap;
  openAiMap?:()=>void;
  submit:(plan:NotebookPlan,created:NotebookSummary|undefined,remember:(entry:NotebookSummary)=>void)=>Promise<void>;
  close:()=>void;
}
const message=(error:unknown)=>error instanceof Error?error.message:'操作未完成，请稍后重试。';
export function notebookDialog(options:Options){
  const {document:doc,storage}=options;
  const overlay=doc.createElement('div');
  overlay.className='reader-overlay';
  overlay.dataset.readerNotebookDialog='';
  overlay.innerHTML=`<section class="reader-dialog reader-notebook" role="dialog" aria-modal="true" aria-label="新建阅读笔记" tabindex="-1">
    <header><h2>新建阅读笔记</h2><p data-nb-original></p></header>
    <fieldset>
      <div class="nb-modes" role="group" aria-label="起稿方式">
        <button type="button" data-nb-kind="outline"><svg viewBox="0 0 24 24"><path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5"/></svg>一级目录</button>
        <button type="button" data-nb-kind="blank"><svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6"/></svg>空白</button>
        <button type="button" data-nb-kind="map"><svg viewBox="0 0 24 24"><rect x="2" y="9" width="6" height="6" rx="2"/><rect x="15" y="3" width="7" height="6" rx="2"/><rect x="15" y="15" width="7" height="6" rx="2"/><path d="M8 12h4M15 6h-1q-2 0-2 2v8q0 2 2 2h1"/></svg>AI 导图</button>
        <button type="button" data-nb-kind="template"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 9h18M10 9v12"/></svg>自选模板</button>
      </div>
      <p data-nb-hint></p>
      <div data-nb-maps hidden>
        <div class="nb-row">
          <span data-nb-source hidden></span>
          <select data-nb-map aria-label="选择本篇 AI 导图"></select>
          <div class="nb-depth" role="group" aria-label="AI 导图层级"><button type="button" data-nb-depth="1">仅一级</button><button type="button" data-nb-depth="2">到二级</button></div>
        </div>
        <p data-nb-warning></p>
      </div>
      <div data-nb-patterns hidden>
        <div class="nb-row">
          <select data-nb-pattern aria-label="选择模板"></select>
          <button type="button" class="reader-button" data-nb-save-as>另存为模板</button>
        </div>
        <textarea rows="4" data-nb-body maxlength="8000" aria-label="编辑模板" spellcheck="false" placeholder="每行一个标题，二级标题前加 ## 和空格"></textarea>
        <div class="nb-row" data-nb-save-row hidden>
          <input type="text" data-nb-name maxlength="36" aria-label="模板名" placeholder="给模板起个名字">
          <button type="button" class="reader-button" data-nb-save>保存模板</button>
        </div>
        <p role="status" data-nb-saved></p>
      </div>
      <div class="nb-sheet">
        <div class="nb-row">
          <strong data-nb-sheet-title>起稿预览</strong><span data-nb-count aria-live="polite"></span>
          <button type="button" class="reader-button" data-nb-retry hidden>刷新列表</button>
        </div>
        <div data-nb-preview tabindex="0" role="region" aria-label="笔记标题预览" aria-live="polite"></div>
      </div>
      <label class="nb-row">笔记名称<input type="text" data-nb-title maxlength="100" autocomplete="off"></label>
    </fieldset>
    <p data-nb-status role="status"></p>
    <footer><button type="button" class="reader-button" data-nb-cancel>取消</button><button type="button" class="reader-button reader-primary" data-nb-open-map hidden>去生成 AI 导图</button><button type="button" class="reader-button reader-primary" data-nb-create>创建并使用</button></footer>
  </section>`;
  const get=<T extends HTMLElement=HTMLElement>(selector:string)=>overlay.querySelector<T>(selector)!;
  const dialog=get('[role=dialog]'),fields=get<HTMLFieldSetElement>('fieldset');
  const title=get<HTMLInputElement>('[data-nb-title]'),status=get('[data-nb-status]');
  const cancel=get<HTMLButtonElement>('[data-nb-cancel]'),create=get<HTMLButtonElement>('[data-nb-create]');
  const modes=dialog.querySelectorAll<HTMLButtonElement>('[data-nb-kind]');
  const depthButtons=dialog.querySelectorAll<HTMLButtonElement>('[data-nb-depth]');
  const preview=get('[data-nb-preview]'),count=get('[data-nb-count]');
  const body=get<HTMLTextAreaElement>('[data-nb-body]'),pattern=get<HTMLSelectElement>('[data-nb-pattern]');
  const map=get<HTMLSelectElement>('[data-nb-map]'),warning=get('[data-nb-warning]');
  const source=get('[data-nb-source]');
  const retry=get<HTMLButtonElement>('[data-nb-retry]'),openMap=get<HTMLButtonElement>('[data-nb-open-map]');
  const saved=get('[data-nb-saved]'),name=get<HTMLInputElement>('[data-nb-name]');
  const saveAs=get<HTMLButtonElement>('[data-nb-save-as]'),saveRow=get('[data-nb-save-row]');
  const base=options.article.trim().slice(0,66);
  get('[data-nb-original]').textContent='保留《'+options.current+'》，可随时从「选择笔记」切回。';
  let kind:NotebookKind=options.initialMap?'map':options.outline.length?'outline':'blank';
  let depth:1|2=1,tree:ReaderTreeNode|undefined,mapIssue='',request=0;
  let pending=false;
  let items:NotebookMap[]|undefined;
  let changedTitle=false,closed=false,busy=false,created:NotebookSummary|undefined;
  let plan:NotebookPlan|undefined;
  const existing=new Set([options.current]);
  if(options.existing)void options.existing().then(entries=>{
    if(closed||busy||created)return;
    for(const entry of entries)existing.add(entry.title);
    render();
  }).catch(()=>{/* Creating a fresh document is independent of the picker. */});
  function option(label:string,id:string){
    const el=doc.createElement('option');el.textContent=label;el.value=id;return el;
  }
  function ready(){
    fields.disabled=busy||!!created;
    cancel.disabled=busy;
    create.disabled=busy||!plan;
    create.textContent=busy?'正在处理…':created?'切换到新笔记':'创建并使用';
    cancel.textContent=created?'稍后打开':'取消';
  }
  function render(){
    if(closed||created)return;
    plan=undefined;status.textContent='';count.textContent='';
    const hint=get('[data-nb-hint]');
    hint.textContent={
      outline:'按书本目录的一级标题起稿。读到小节，笔记仍跟随所在章。',
      blank:'直接写下第一个想法。需要分节时，再添加标题。',
      map:'把 AI 导图的观点分支作为标题。编辑笔记不会改变导图。',
      template:'每行一个标题，二级标题前加 ## 和空格。可直接改写。'
    }[kind];
    const unavailable=kind==='map'&&!tree&&!!mapIssue;
    get('[data-nb-maps]').hidden=kind!=='map'||!items?.length;
    get('label.nb-row').hidden=unavailable;
    get('[data-nb-sheet-title]').textContent=unavailable?'本篇 AI 导图':'起稿预览';
    retry.hidden=!unavailable;
    openMap.hidden=!unavailable||!options.openAiMap;
    openMap.textContent=pending?'查看生成进度':warning.textContent||items?.length?'打开 AI 导图':'去生成 AI 导图';
    create.hidden=unavailable;
    get('[data-nb-patterns]').hidden=kind!=='template';
    for(const button of modes)button.setAttribute('aria-pressed',String(kind===button.dataset.nbKind));
    for(const button of depthButtons)button.setAttribute('aria-pressed',String(depth===Number(button.dataset.nbDepth)));
    if(!changedTitle){
      const suffix=kind==='template'?pattern.value:kind==='map'?'AI 导图笔记':kind==='blank'?'随笔':'章节笔记';
      const stem=(base+' · '+suffix).slice(0,95);
      let proposed=stem;
      for(let n=2;existing.has(proposed);n++)proposed=stem+' '+n;
      title.value=proposed;
    }
    preview.replaceChildren();
    try{
      if(kind==='map'&&!tree){
        preview.textContent=mapIssue||'正在读取本篇 AI 导图…';
        return;
      }
      if(kind==='outline'&&!options.outline.length){
        preview.textContent='当前原文没有可用目录。可选择空白、AI 导图或自选模板。';
        return;
      }
      const lines=kind==='map'?mapLines(tree!,depth):kind==='template'?patternLines(body.value):kind==='outline'?options.outline:[];
      validatePlan({kind,title:'预览',lines});
      const fragment=doc.createDocumentFragment();
      for(const line of lines){
        const row=doc.createElement('div');row.dataset.level=String(line.level);row.textContent=line.text;fragment.append(row);
      }
      if(!lines.length)fragment.append('从这里开始写…');
      preview.append(fragment);
      count.textContent=lines.length?lines.length+' 个标题':'无预设标题';
      const next={title:title.value.trim(),kind,lines};
      validatePlan(next);
      if(existing.has(next.title))throw Error('本篇已有同名笔记，请换一个名字。');
      plan=next;
    }catch(e){status.textContent=message(e);}
    finally{ready();}
  }
  function showMaps(list:NotebookMap[],choose=false){
    const single=list.length===1&&!choose;
    map.replaceChildren(...list.map(entry=>option(entry.label,entry.id)));
    if(choose){map.prepend(option('请重新选择 AI 导图',''));map.value='';}
    map.hidden=single;
    source.hidden=!single;
    source.title=source.textContent=single?list[0].label:'';
  }
  async function loadMap(automatic=true){
    const revision=++request;
    tree=undefined;mapIssue='';render();
    try{
      if(!items){
        const result=options.initialMap&&revision===1?{items:[options.initialMap],warning:'',pending:false}:await options.maps();
        if(closed||revision!==request)return;
        items=[...result.items];warning.textContent=result.warning;pending=!!result.pending;
        showMaps(items);
        render();
      }
      while(items.length){
        const item:NotebookMap|undefined=items.find(entry=>entry.id===map.value);
        if(!item)throw Error('请选择本篇的 AI 导图。');
        try{
          const result=await item.read();
          if(closed||revision!==request)return;
          if(!result.children.length)throw Error('这张 AI 导图只有中心主题，请选择含有观点分支的图。');
          tree=result;
          break;
        }catch(e){
          if(closed||revision!==request)return;
          if(!(e instanceof IncompatibleNotebookMap))throw e;
          items=items.filter(entry=>entry!==item);
          const choose=!automatic&&items.length>0;
          showMaps(items,choose);
          if(choose)throw e;
        }
      }
      if(!tree)mapIssue=warning.textContent||(pending?'本篇 AI 导图正在生成。完成后刷新列表即可起稿。':
        options.openAiMap?'本篇还没有 AI 导图。先生成一张，再从图上选择「用图建笔记」。':'本篇还没有 AI 导图。请在工作区生成后再打开。');
    }catch(e){if(!closed&&revision===request)mapIssue=message(e);}
    if(revision===request)render();
  }
  let templates=[...patterns];
  function showPatterns(){
    const value=pattern.value;
    pattern.replaceChildren(...templates.map(p=>option(p.name,p.name)));
    if(value)pattern.value=value;
  }
  showPatterns();body.value=patterns[0].body;
  saveAs.hidden=!storage;
  if(storage)void storedPatterns(storage).then(list=>{
    if(!closed){templates=[...patterns,...list];showPatterns();}
  }).catch(()=>{saved.textContent='暂时无法读取已存模板。仍可编辑并使用下方内容。';});
  pattern.onchange=()=>{body.value=templates.find(p=>p.name===pattern.value)!.body;saved.textContent='';render();};
  saveAs.onclick=()=>{saveRow.hidden=!saveRow.hidden;if(!saveRow.hidden)name.focus();};
  get('[data-nb-save]').onclick=async()=>{
    if(!storage||busy||closed)return;
    busy=true;ready();
    try{
      templates=[...patterns,...await savePattern(storage,{name:name.value,body:body.value})];
      showPatterns();pattern.value=name.value.trim();name.value='';saveRow.hidden=true;
      saved.textContent='已保存，下次可直接选择。';
    }catch(e){saved.textContent=message(e);}
    finally{busy=false;render();}
  };
  map.onchange=()=>void loadMap(false);
  retry.onclick=()=>{items=undefined;warning.textContent='';void loadMap();};
  openMap.onclick=()=>{
    if(!closed&&!busy&&!openMap.hidden){close();options.openAiMap?.();}
  };
  for(const b of depthButtons)b.onclick=()=>{depth=b.dataset.nbDepth==='1'?1:2;render();};
  for(const button of modes)button.onclick=()=>{
    if(busy||created||closed||kind===button.dataset.nbKind)return;
    if(kind==='map'&&!tree)++request;
    kind=button.dataset.nbKind as NotebookKind;
    if(kind==='map'&&!tree)void loadMap();else render();
  };
  body.oninput=()=>{saved.textContent='';render();};
  title.oninput=()=>{changedTitle=true;render();};
  function close(){if(!closed&&!busy){closed=true;options.close();}}
  cancel.onclick=close;
  create.onclick=async()=>{
    if(!plan||busy||closed)return;
    busy=true;ready();dialog.focus();
    status.textContent=created?'正在切换…':'正在创建「'+(plan.kind==='map'?'AI 导图':notebookLabels[plan.kind])+'」笔记…';
    try{
      await options.submit(plan,created,entry=>{created=entry;});
      closed=true;
    }catch(error){
      busy=false;ready();
      status.textContent=(created?'笔记已创建，可从「选择笔记」打开。':'')+message(error);
    }
  };
  overlay.addEventListener('keydown',e=>{if(!e.isComposing)trapDialogKey(e,dialog,busy,close);});
  overlay.addEventListener('pointerdown',e=>{if(e.target===overlay)close();});
  if(options.initialMap)void loadMap();else render();
  return overlay;
}
