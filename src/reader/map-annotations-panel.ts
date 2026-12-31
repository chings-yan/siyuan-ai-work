import {askDecision} from '../decision.ts';
import type {StoragePort} from '../work/store.ts';
import {changeLocal,readLocal} from '../work/local-journal.ts';
import type {ReaderTreeNode} from './contracts.ts';
import type {AnnotatableMap,WorkMapPort} from './work-map-types.ts';
import {annotationProjection,checkedMapNote,mapNodeIndex,type MapNote,type MapNoteChange,type MapNoteSnapshot} from './map-annotations.ts';
import {marked,markForReview,recallCards,RecallOverlay} from './map-review.ts';
import type {ReaderMapEditing} from './mindmap.ts';
import {canvasStorageKey,canvasViewsKey,readCanvasViews,readCanvasRecord,type CanvasViews,type CanvasMode,type CanvasRecord,type CanvasLayout,type CanvasPoint,type CanvasPresentation} from './map-canvas-state.ts';

interface Draft {id:string;parentId:string;text:string;previous:MapNote|null}
interface Ui {schemaVersion:1;workId:string;mapId:string;operationId:string;showNotes:boolean;draft:Draft|null}
interface Options {
  element:HTMLElement;workId:string;sourceId:string;service:Pick<WorkMapPort,'loadNotes'|'saveNote'>&{
    load:(workId:string,mapId:string)=>Promise<AnnotatableMap>
  };localGuide?:boolean;storage:StoragePort;
  render:(tree:ReaderTreeNode,editing?:ReaderMapEditing,focus?:string,presentation?:CanvasPresentation)=>void;
  locate:(node:ReaderTreeNode)=>void;
}
const reason=(e:unknown)=>e instanceof Error?e.message:String(e);
const key=(id:string)=>'reader-map-annotations-ui-v1-'+id;
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
function readUi(raw:unknown,map:AnnotatableMap):Ui{
  if(raw===undefined)return {schemaVersion:1,workId:map.workId,mapId:map.mapDocumentId,operationId:map.operationId,showNotes:false,draft:null};
  if(!object(raw)||Object.keys(raw).length!==6||raw.schemaVersion!==1||raw.workId!==map.workId||raw.mapId!==map.mapDocumentId||raw.operationId!==map.operationId||typeof raw.showNotes!=='boolean')throw Error('图上笔记草稿尚不能核验，已停止覆盖。');
  if(raw.draft!==null){const d=raw.draft;
    if(!object(d)||Object.keys(d).length!==4||typeof d.text!=='string'||d.text.length>4000)throw Error('图上笔记草稿无效，原记录已保留。');
    // A draft may start with indentation or blank lines before its first word.
    checkedMapNote({id:d.id,parentId:d.parentId,text:/^[ \t\r\n\u3000]*$/.test(d.text)?'草稿':d.text,revision:1});
    if(d.previous!==null){const previous=checkedMapNote(d.previous);if(previous.id!==d.id||previous.parentId!==d.parentId)throw Error('笔记草稿与原节点不符。');}
  }
  return structuredClone(raw) as unknown as Ui;
}

// A view preference must never replace a draft. Hold the same per-map lock
// through a branch commit and its draft clear, including during tab teardown.
class MapDraftJournal {
  private expected:Draft|null;
  constructor(private readonly storage:StoragePort,private readonly map:AnnotatableMap,draft:Draft|null){
    this.expected=structuredClone(draft);
  }
  async write(value:Ui,commit?:()=>Promise<MapNoteSnapshot>){
    const name=key(value.mapId);
    readUi(value,this.map);
    let result:MapNoteSnapshot|undefined;
    const saved=await changeLocal(this.storage,name,async raw=>{
      const current=readUi(raw,this.map);
      if(!commit&&JSON.stringify(value.draft)===JSON.stringify(this.expected)){
        return {...current,showNotes:value.showNotes};
      }
      if(JSON.stringify(current.draft)!==JSON.stringify(this.expected)){
        // Discarding this window's stale text leaves the other copy intact.
        if(!commit&&!value.draft)return raw;
        throw Error('图上草稿已在其他窗口变化，请保留当前文字并重新打开导图。');
      }
      if(commit)result=await commit();
      return value;
    });
    if(saved===value)this.expected=value.draft;
    if(JSON.stringify(await this.storage.loadData(name))!==JSON.stringify(saved))throw Error('草稿尚未读回，请暂勿关闭编辑。');
    return result;
  }
}
export class MapAnnotationsPanel {
  private journal?:MapDraftJournal;
  private readonly bar:HTMLElement;private readonly modes:HTMLElement;private readonly editor:HTMLElement;private readonly text:HTMLTextAreaElement;
  private map?:AnnotatableMap;private ui?:Ui;private notes:MapNote[]=[];private selected?:string;private revision=0;
  private canvas?:CanvasRecord;private editorOpen=false;
  private views?:CanvasViews;
  private projection?:ReaderTreeNode;
  private nodes=new Map<string,ReaderTreeNode>();
  private personal=new Set<string>();
  private readonly selectedTitle:HTMLElement;
  private readonly selectionActions:HTMLElement;
  private readonly controls=new Map<string,HTMLButtonElement>();
  private readonly deck:HTMLButtonElement;private readonly recall:RecallOverlay;
  private marks=new Set<string>();private reviewError?:unknown;private reviewTask?:Promise<void>;
  private draftError?:unknown;private layoutError?:unknown;private viewsError?:unknown;
  private writes:Promise<void>=Promise.resolve();private pending?:Promise<void>;private busy=false;private disposed=false;private composing=false;
  constructor(private readonly options:Options){
    const doc=options.element.ownerDocument;
    this.bar=doc.createElement('div');this.bar.className='reader-annotations';this.bar.hidden=true;
    this.bar.innerHTML='<div class="reader-annotation-modes" role="group" aria-label="AI 导图笔记"><button type="button" class="reader-button" data-map-notes-view="plain" aria-pressed="true">AI 导图</button><button type="button" class="reader-button" data-map-notes-view="notes" aria-pressed="false" title="从观点拉出分支，把个人想法写在图上">图上批注</button></div><div class="reader-annotation-actions"><span data-map-note-selected>选择一个观点</span><button type="button" class="reader-button" data-map-note-add disabled>＋ 写想法</button><button type="button" class="reader-button" data-map-note-edit hidden>继续编辑</button><button type="button" class="reader-button" data-map-note-evidence hidden>原文依据 ↗</button><button type="button" class="reader-button" data-map-note-mark hidden>加入复习</button></div><div data-map-note-status role="status" aria-live="polite"></div>';
    const viewport=options.element.querySelector<HTMLElement>('[data-reader-map-viewport]')!;viewport.append(this.bar);
    this.selectedTitle=this.bar.querySelector('[data-map-note-selected]')!;
    this.selectionActions=this.bar.querySelector('.reader-annotation-actions')!;
    this.modes=this.bar.querySelector<HTMLElement>('.reader-annotation-modes')!;this.modes.hidden=true;options.element.querySelector('.reader-map-bar .reader-map-modes')!.after(this.modes);
    if(options.localGuide){
      this.modes.setAttribute('aria-label','导读图笔记');
      this.modes.querySelector('[data-map-notes-view=plain]')!.textContent='导读图';
      this.modes.querySelector('[data-map-notes-view=notes]')!.textContent='图＋笔记';
    }
    this.deck=doc.createElement('button');this.deck.type='button';this.deck.className='reader-button';this.deck.dataset.mapNoteDeck='';this.deck.hidden=true;
    this.modes.after(this.deck);this.recall=new RecallOverlay(viewport,this.deck);
    this.deck.onclick=()=>this.review();this.button('mark').onclick=()=>this.review(this.selected);
    this.editor=doc.createElement('section');this.editor.className='reader-annotation-editor';this.editor.hidden=true;this.editor.setAttribute('aria-label','图上写笔记');
    this.editor.innerHTML='<div class="reader-canvas-editor-heading"><strong data-map-note-editor-title>我的想法</strong><button type="button" class="reader-button" data-map-note-close aria-label="保留草稿，收起编辑" title="保留草稿，稍后继续">×</button></div><p data-map-note-parent></p><textarea data-map-note-text maxlength="4000" rows="5" aria-label="我的想法" placeholder="写下理解、例子或疑问…"></textarea><div class="reader-annotation-editor-actions"><span data-map-note-draft-state role="status"></span><button type="button" class="reader-button" data-map-note-discard title="放弃本次未保存草稿">放弃</button><button type="button" class="reader-button" data-map-note-save title="Ctrl / ⌘ + Enter 保存">保存 ↵</button></div>';
    if(viewport.closest('[data-reader-memory]')||viewport.closest('[data-reader-workspace]')?.querySelector('[data-reading-desk]')){
      const importButton=doc.createElement('button');importButton.type='button';
      importButton.className='reader-button';importButton.dataset.readerImportMemory='';importButton.textContent='引用回顾';
      this.editor.querySelector('.reader-canvas-editor-heading')!.insertBefore(importButton,this.editor.querySelector('[data-map-note-close]'));
    }
    viewport.append(this.editor);this.text=this.editor.querySelector('textarea')!;
    this.modes.querySelectorAll<HTMLButtonElement>('[data-map-notes-view]').forEach(b=>b.onclick=()=>{if(this.busy||!this.map||!this.ui||this.composing)return;this.recall.close(false);this.ui.showNotes=b.dataset.mapNotesView==='notes';this.writeUi();this.paint();});
    this.button('add').onclick=()=>this.add(this.selected);
    this.button('edit').onclick=()=>this.edit(this.selected);
    this.button('evidence').onclick=()=>{const n=this.map&&mapNodeIndex(this.map.tree).get(this.selected??'');if(n)options.locate(n);};
    this.text.oninput=()=>{if(!this.ui?.draft)return;this.ui.draft.text=this.text.value;this.draftStatus('正在保存草稿…');this.writeUi();};
    this.text.addEventListener('compositionstart',()=>{this.composing=true;});this.text.addEventListener('compositionend',()=>{this.composing=false;this.text.oninput?.(new Event('input'));});
    this.text.onkeydown=e=>{if(e.isComposing||this.composing)return;if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();this.save();}else if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.closeEditor();}};
    this.editor.querySelector<HTMLButtonElement>('[data-map-note-save]')!.onclick=()=>this.save();
    this.editor.querySelector<HTMLButtonElement>('[data-map-note-close]')!.onclick=()=>this.closeEditor();
    const discard=this.editor.querySelector<HTMLButtonElement>('[data-map-note-discard]')!;
    discard.onclick=async()=>{
      if(this.busy||this.composing||this.disposed||!this.ui?.draft||!this.editorOpen)return;
      const draft=this.ui.draft,text=draft.text,revision=this.revision;
      if(text&&!await askDecision(discard,{title:'放弃图上草稿？',message:'放弃这段尚未保存的草稿？已保存的笔记不会删除。',accept:'放弃草稿',cancel:'继续编辑',danger:true}))return;
      if(this.disposed||this.busy||this.composing||this.revision!==revision||!this.editorOpen||this.editor.hidden||
         this.ui?.draft!==draft||draft.text!==text||this.text.value!==text)return;
      this.ui.draft=null;this.editorOpen=false;this.writeUi();this.paint();
    };
  }
  private button(name:string){
    if(!this.controls.has(name))this.controls.set(name,this.bar.querySelector<HTMLButtonElement>('[data-map-note-'+name+']')!);
    return this.controls.get(name)!;
  }
  // Rebuild only when a validated native snapshot changes. A click must not
  // clone the whole graph, walk all parents or encode the entire notes payload.
  private project(map:AnnotatableMap,notes:MapNote[]){
    const {tree,nodes}=annotationProjection(map,notes);
    this.projection=tree;this.nodes=nodes;
    this.notes=notes;this.personal=new Set(notes.map(n=>n.id));
  }
  private updateDeck(){
    const count=[...this.marks].filter(id=>this.personal.has(id)).length;
    this.deck.hidden=!this.map||!count||!!this.reviewError;
    this.deck.textContent='图上题卡 '+count;this.deck.title='复习本图已标记的个人想法，仅在本地翻面核对';
    for(const card of this.options.element.querySelectorAll<HTMLElement>('[data-reader-map-personal]')){
      card.toggleAttribute('data-in-review',this.marks.has(card.dataset.readerNoteNode??''));
    }
  }
  private say(text:string,error=false,hint=false){const el=this.bar.querySelector<HTMLElement>('[data-map-note-status]')!;el.textContent=text;el.title=text;el.toggleAttribute('data-canvas-hint',hint);el.classList.toggle('reader-error',error);}
  notice(text:string){this.bar.hidden=false;this.say(text,true);}
  private draftStatus(text:string){this.editor.querySelector('[data-map-note-draft-state]')!.textContent=text;}
  private writeUi(){
    if(!this.ui||!this.journal)return;const value=structuredClone(this.ui),version=this.revision;
    this.writes=Promise.all([this.writes.catch(()=>{}),this.journal.write(value)]).then(()=>{
      if(!this.disposed&&version===this.revision){this.draftError=undefined;this.draftStatus(value.draft?'草稿已保留':'');}
    });
    void this.writes.catch(e=>{if(!this.disposed&&version===this.revision){this.draftError=e;this.say(reason(e),true);this.draftStatus('草稿保存失败，请保留当前文字');}});
  }
  private writeViews(){
    if(!this.views||!this.map)return;const value=readCanvasViews(this.views,this.map),version=this.revision;
    this.writes=this.writes.catch(()=>{}).then(async()=>{
      await this.options.storage.saveData(canvasViewsKey(value.mapId),value);
      if(JSON.stringify(await this.options.storage.loadData(canvasViewsKey(value.mapId)))!==JSON.stringify(value))throw Error('导图布局设置尚未读回，请暂勿关闭。');
      if(!this.disposed&&version===this.revision)this.viewsError=undefined;
    });
    void this.writes.catch(e=>{if(!this.disposed&&version===this.revision){this.viewsError=e;this.say(reason(e),true);}});
  }
  private activeLayout():CanvasLayout {return this.views?.mode==='free'?this.canvas! : this.views?.layouts[this.views.mode]??{positions:{},view:null};}
  private writeCanvas(layout:CanvasLayout,mode:CanvasMode=this.views?.mode??'free'){
    if(!this.canvas||!this.map)return;
    if(mode!=='free'&&this.views){this.views.layouts[mode]=structuredClone(layout);this.writeViews();return;}
    const value=readCanvasRecord({...this.canvas,...structuredClone(layout)},this.map),version=this.revision;
    this.canvas=value;
    this.writes=this.writes.catch(()=>{}).then(async()=>{
      await this.options.storage.saveData(canvasStorageKey(value.mapId),value);
      if(JSON.stringify(await this.options.storage.loadData(canvasStorageKey(value.mapId)))!==JSON.stringify(value))throw Error('画布位置尚未读回，请暂勿关闭。');
      if(!this.disposed&&version===this.revision)this.layoutError=undefined;
    });
    void this.writes.catch(e=>{if(!this.disposed&&version===this.revision){this.layoutError=e;this.say(reason(e),true);}});
  }
  get composingText(){return this.composing;}
  async flush(){if(this.composing)throw Error('请先完成当前中文输入，再切换导图。');await this.writes;await this.pending;await this.reviewTask;await this.writes;if(this.draftError)throw this.draftError;if(this.layoutError)throw this.layoutError;if(this.viewsError)throw this.viewsError;}
  hide(){this.recall.close(false);this.deck.hidden=true;this.marks.clear();this.notes=[];this.nodes.clear();this.personal=new Set();this.projection=undefined;this.reviewError=undefined;this.options.element.classList.remove('reader-has-canvas-notes');++this.revision;this.bar.hidden=true;this.modes.hidden=true;this.editor.hidden=true;this.map=undefined;this.ui=undefined;this.journal=undefined;this.canvas=undefined;this.views=undefined;this.selected=undefined;this.editorOpen=false;this.draftError=undefined;this.layoutError=undefined;this.viewsError=undefined;}
  preview(){this.hide();this.bar.hidden=false;this.modes.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);this.bar.querySelector<HTMLElement>('.reader-annotation-actions')!.hidden=true;this.say('保存 AI 导图后，即可从任意观点拉出自己的笔记分支。');}
  async show(map:AnnotatableMap){
    this.hide();const version=this.revision;this.bar.hidden=false;this.say('正在读取图上笔记…');
    this.bar.querySelector<HTMLElement>('.reader-annotation-actions')!.hidden=true;
    this.bar.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);this.modes.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=true);
    if(map.workId!==this.options.workId||map.sourceDocumentId!==this.options.sourceId){this.say('这张图属于其他资料，请先打开它的原文，再写图上笔记。');return;}
    try{
      await this.writes;
      // A pending branch commit clears its draft only after the native save.
      // Read the note list after that barrier so a fast reopen sees the branch.
      const raw=await readLocal(this.options.storage,key(map.mapDocumentId));
      if(this.disposed||version!==this.revision)return;
      const [snapshot,canvas,views,choices]=await Promise.all([
        this.options.service.loadNotes!(map.workId,map.mapDocumentId),
        this.options.storage.loadData(canvasStorageKey(map.mapDocumentId)),
        this.options.storage.loadData(canvasViewsKey(map.mapDocumentId)),
        marked(this.options.storage,map).then(ids=>({ids,error:undefined}),error=>({ids:[],error}))
      ]);
      if(this.disposed||version!==this.revision)return;
      if(snapshot.workId!==map.workId||snapshot.mapDocumentId!==map.mapDocumentId||snapshot.sourceDocumentId!==map.sourceDocumentId)throw Error('笔记与当前导图不符。');
      this.project(map,snapshot.notes);this.canvas=readCanvasRecord(canvas,map);this.views=readCanvasViews(views,map,canvas!==undefined);
      if(this.options.localGuide&&views===undefined&&canvas===undefined)this.views.mode='outline';
      this.ui=readUi(raw,map);this.map=map;this.marks=new Set(choices.ids);this.reviewError=choices.error;this.options.element.classList.add('reader-has-canvas-notes');
      this.journal=new MapDraftJournal(this.options.storage,map,this.ui.draft);
      this.modes.hidden=false;
      // A confirmed native write with a lost UI acknowledgement must not resurrect its draft.
      if(this.ui.draft){const d=this.ui.draft,n=this.notes.find(n=>n.id===d.id);if(n&&n.text===d.text&&n.revision===(d.previous?.revision??0)+1){this.ui.draft=null;this.writeUi();}}
      this.editorOpen=!!this.ui.draft;this.paint();if(this.reviewError)this.say(reason(this.reviewError),true);
    }catch(e){if(!this.disposed&&version===this.revision)this.say(reason(e),true);}
  }
  private paint(focus?:string){
    if(!this.map||!this.ui)return;const show=this.ui.showNotes,mode=this.views?.mode??'free',layout=this.activeLayout();
    this.modes.querySelectorAll<HTMLButtonElement>('[data-map-notes-view]').forEach(b=>{b.disabled=this.busy;b.setAttribute('aria-pressed',String((b.dataset.mapNotesView==='notes')===show));});
    this.bar.querySelector<HTMLElement>('.reader-annotation-actions')!.hidden=!show||!this.selected&&!this.ui.draft;
    const tree=show?this.projection!:this.map.tree;
    const draft=show&&this.editorOpen?this.ui.draft:null;
    this.editor.hidden=!draft;
    if(draft)this.fillEditor();
    this.options.render(tree,show?{
      select:n=>{this.selected=n.id;this.selection();},edit:n=>this.personal.has(n.id)?this.edit(n.id):this.add(n.id),
      add:(n,p)=>this.add(n.id,p),personalIds:this.personal,isMarked:id=>this.isMarked(id),selectedId:this.selected,
      label:'双击写想法；拖动连接点拉出笔记',layout,
      layoutChange:layout=>this.writeCanvas(layout,mode),deselect:()=>{this.selected=undefined;this.selection();},
      ...(draft?{draft:{id:draft.id,parentId:draft.parentId,element:this.editor}}:{}),
    }:undefined,focus??(draft?draft.id:undefined),this.canvas?{layout,mode,change:layout=>this.writeCanvas(layout,mode),selectMode:next=>{
      if(!this.views||this.busy||this.composing)return;this.views.mode=next;this.writeViews();this.paint();
    }}:undefined);
    this.say(show?(this.notes.length?'我的笔记 '+this.notes.length+' 条 · ':'')+'拖动卡片整理 · 从 + 拉出想法'+(this.ui.draft&&!draft?' · 有草稿待继续':''):this.options.localGuide?'基于已有导读 · 切换「图＋笔记」可拉出想法':'切换「图上批注」，从观点拉出自己的想法',false,!this.ui.draft);
    this.updateDeck();this.selection();this.editor.hidden=!draft;
    if(draft)this.text.focus();
  }
  private selection(){
    const node=this.nodes.get(this.selected??'');
    this.selectedTitle.textContent=node?node.text.slice(0,90):'选择一个观点，接着写下你的想法';
    const hideActions=!this.ui?.showNotes||this.editorOpen||!node&&!this.ui?.draft;
    if(this.selectionActions.hidden!==hideActions)this.selectionActions.hidden=hideActions;
    const personal=this.personal.has(this.selected??'');
    const pending=this.busy||!!this.reviewTask;
    if(this.deck.disabled!==(pending||this.editorOpen))this.deck.disabled=pending||this.editorOpen;
    const mark=this.button('mark');
    if(mark.hidden!==!personal)mark.hidden=!personal;
    if(mark.disabled!==(pending||!!this.reviewError))mark.disabled=pending||!!this.reviewError;
    const active=this.marks.has(this.selected??'');
    if(mark.getAttribute('aria-pressed')!==String(active)){
      mark.textContent=active?'移出复习':'加入复习';mark.setAttribute('aria-pressed',String(active));
    }
    const hint=this.reviewError?reason(this.reviewError):'使用已保存的想法制作本地题卡，不发送给 AI';
    if(mark.title!==hint)mark.title=hint;
    const add=this.button('add'),edit=this.button('edit'),evidence=this.button('evidence');
    if(add.disabled!==(!node||this.busy))add.disabled=!node||this.busy;
    if(edit.hidden!==(!this.ui?.draft&&!personal))edit.hidden=!this.ui?.draft&&!personal;
    if(edit.disabled!==this.busy)edit.disabled=this.busy;
    if(evidence.hidden!==!node?.sourceRefs.length)evidence.hidden=!node?.sourceRefs.length;
    if(evidence.disabled!==this.busy)evidence.disabled=this.busy;
  }
  isMarked(id:string){return this.marks.has(id);}
  async toggleReview(id:string){
    if(!this.personal.has(id))return;
    this.review(id);await this.reviewTask;
  }
  private review(id?:string){
    if(this.busy||this.reviewTask||this.composing||this.editorOpen||!this.map||!this.ui||this.reviewError)return;
    const map=this.map,version=this.revision,{storage,service}=this.options;
    const current=()=>version===this.revision&&!this.disposed;
    const verify=async()=>{
      const saved=await service.load(map.workId,map.mapDocumentId);
      if(saved.operationId!==map.operationId||saved.sourceSnapshotDigest!==map.sourceSnapshotDigest||saved.mapDocumentId!==map.mapDocumentId||saved.sourceDocumentId!==map.sourceDocumentId||saved.workId!==map.workId)throw Error('导图已变更，请重新打开。');
      return service.loadNotes!(map.workId,map.mapDocumentId);
    };
    const run=async()=>{
      if(id){
        const add=!this.marks.has(id),ids=await markForReview(storage,map,id,add,verify);
        if(current()){this.marks=new Set(ids);this.updateDeck();this.say(add?'已加入图上题卡 · 仅在本地复习':'已移出复习，图上笔记已保留');}
        return;
      }
      const [ids,snapshot]=await Promise.all([marked(storage,map),verify()]);
      if(!current()||this.editorOpen)return;
      const cards=recallCards(map,snapshot,ids);
      if(!cards.length)throw Error('已选分支已变更，请重新打开导图核对。');
      this.marks=new Set(ids);
      if(JSON.stringify(snapshot.notes)!==JSON.stringify(this.notes)){
        this.project(map,snapshot.notes);this.paint();
      }else this.updateDeck();
      this.recall.open(cards,map.title,branch=>{
        if(!current()||!this.ui)return;
        if(this.options.element.dataset.readerMapView==='reading')this.options.element.querySelector<HTMLButtonElement>('button[data-reader-map-view=graph]')?.click();
        this.selected=branch;this.ui.showNotes=true;this.writeUi();this.paint(branch);
        this.options.element.querySelector<HTMLElement>('[data-reader-canvas-card="'+branch+'"]')?.focus({preventScroll:true});
      });
    };
    this.reviewTask=run().catch(e=>{if(current())this.say(reason(e),true);}).finally(()=>{this.reviewTask=undefined;if(current())this.selection();});
    this.selection();
  }
  private add(parentId?:string,point?:CanvasPoint){
    if(this.busy||this.composing||!this.map||!this.ui||!parentId)return;
    if(this.ui.draft){this.openEditor();this.say('先保存当前想法，再从其他节点添加新分支。');return;}
    if(!this.nodes.has(parentId))return;
    this.selected=parentId;this.ui.showNotes=true;this.ui.draft={id:'note-'+crypto.randomUUID(),parentId,text:'',previous:null};
    if(point&&this.canvas){const layout=structuredClone(this.activeLayout());layout.positions[this.ui.draft.id]=point;this.writeCanvas(layout);}
    this.writeUi();this.openEditor();
  }
  private edit(id?:string){
    if(this.busy||this.composing||!this.ui)return;
    if(this.ui.draft){this.openEditor();return;}const note=this.notes.find(n=>n.id===id);if(!note)return;
    this.ui.draft={id:note.id,parentId:note.parentId,text:note.text,previous:structuredClone(note)};this.writeUi();this.openEditor();
  }
  private openEditor(){
    if(!this.ui?.draft)return;this.editorOpen=true;this.paint(this.ui.draft.id);
  }
  private fillEditor(){
    const draft=this.ui?.draft;if(!draft||!this.map)return;
    this.editor.hidden=false;this.text.value=draft.text;
    this.editor.querySelector('[data-map-note-editor-title]')!.textContent='我的想法';
    const parent=this.nodes.get(draft.parentId);
    const label=this.editor.querySelector<HTMLElement>('[data-map-note-parent]')!;label.textContent='↳ '+(parent?.text??'原节点待核对');label.title=label.textContent;
  }
  private closeEditor(){if(this.composing||this.busy)return;this.writeUi();this.editorOpen=false;this.paint();}
  private save(){
    if(this.busy||this.composing||!this.ui?.draft||!this.map||!this.journal)return;
    const journal=this.journal,ready=this.writes;
    const draft=structuredClone(this.ui.draft);if(!draft.text.trim()){this.draftStatus('先写一点想法再保存');return;}
    const map=this.map,version=this.revision,change:MapNoteChange={note:{id:draft.id,parentId:draft.parentId,text:draft.text,revision:(draft.previous?.revision??0)+1},previous:draft.previous};
    this.busy=true;this.selection();this.text.disabled=true;this.draftStatus('正在保存到这张导图…');
    this.pending=(async()=>{
      try{
        const value:Ui={schemaVersion:1,workId:map.workId,mapId:map.mapDocumentId,operationId:map.operationId,showNotes:true,draft:null};
        const snapshot=await journal.write(value,async()=>{
          await ready;
          const saved=await this.options.service.saveNote!(map.workId,map.mapDocumentId,change);
          const found=saved.notes.find(n=>n.id===change.note.id);
          if(JSON.stringify(found)!==JSON.stringify(change.note))throw Error('笔记尚未完整读回。');
          return saved;
        });
        if(!snapshot||this.disposed||version!==this.revision)return;
        this.project(map,snapshot.notes);this.ui=value;this.selected=change.note.id;this.editorOpen=false;this.editor.hidden=true;this.paint(change.note.id);this.say('✓ 笔记已保存');
      }catch(e){if(!this.disposed&&version===this.revision){this.say(reason(e),true);this.draftStatus('未确认保存，文字和草稿已保留，可重试');}}
      finally{this.busy=false;this.text.disabled=false;if(!this.disposed&&version===this.revision){this.selection();this.modes.querySelectorAll<HTMLButtonElement>('button').forEach(b=>b.disabled=false);}}
    })();
  }
  dispose(){this.disposed=true;this.hide();this.recall.root.remove();this.deck.remove();this.bar.remove();this.modes.remove();this.editor.remove();}
}

export const MAP_ANNOTATIONS_CSS=`
.hermes-reader .reader-annotations {position:absolute;z-index:3;inset:12px 14px auto;pointer-events:none;}
.hermes-reader .reader-annotation-modes {display:flex;flex:none;gap:2px;align-items:center;padding:2px;border-radius:8px;background:var(--b3-theme-surface);}
.hermes-reader .reader-annotation-modes .reader-button {border-color:transparent;background:transparent;min-height:28px;}
.hermes-reader .reader-annotation-modes [aria-pressed=true] {background:var(--b3-theme-background);color:var(--b3-theme-on-background);box-shadow:0 1px 3px color-mix(in srgb,var(--b3-theme-on-background) 7%,transparent);}
.hermes-reader .reader-annotation-actions {pointer-events:auto;display:flex;gap:4px;align-items:center;width:fit-content;max-width:100%;box-sizing:border-box;margin:0 auto 8px;padding:4px 6px;border:1px solid var(--b3-border-color);border-radius:12px;background:var(--b3-theme-background);box-shadow:0 5px 20px color-mix(in srgb,var(--b3-theme-on-background) 7%,transparent);}
.hermes-reader [data-map-note-selected] {display:none;}
.hermes-reader [data-map-note-status] {font-size:11px;color:var(--b3-theme-on-surface);white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%;width:fit-content;padding:4px 8px;border-radius:6px;background:color-mix(in srgb,var(--b3-theme-background) 90%,transparent);}
.hermes-reader [data-map-note-status].reader-error {color:var(--b3-theme-error);white-space:normal;pointer-events:auto;}
.hermes-reader .reader-map-viewport {position:relative;}
.hermes-reader .reader-annotation-editor {position:absolute;z-index:4;box-sizing:border-box;width:296px;padding:14px;border:1px solid var(--reader-map-note);border-radius:14px;background:var(--b3-theme-background);color:var(--b3-theme-on-background);box-shadow:0 0 0 3px color-mix(in srgb,var(--reader-map-note) 12%,transparent),0 10px 30px color-mix(in srgb,var(--b3-theme-on-background) 7%,transparent);}
.hermes-reader .reader-canvas-editor-heading {display:flex;align-items:center;justify-content:space-between;gap:6px;color:var(--reader-map-note);font-size:12px;}
.hermes-reader .reader-canvas-editor-heading .reader-button {flex:none;min-height:24px;padding:0;background:transparent;color:inherit;border:0;}
.hermes-reader .reader-canvas-editor-heading [data-map-note-close] {width:24px;font-size:18px;}
.hermes-reader .reader-canvas-editor-heading [data-reader-import-memory] {margin-inline-start:auto;width:auto;font:inherit;white-space:nowrap;padding-inline:6px;border-radius:6px;}
.hermes-reader .reader-canvas-editor-heading button:hover {background:color-mix(in srgb,currentColor 9%,transparent);}
.hermes-reader .reader-annotation-editor p {font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--b3-theme-on-surface);margin:4px 0 10px;}
.hermes-reader .reader-annotation-editor textarea {box-sizing:border-box;display:block;width:100%;min-height:120px;max-height:360px;resize:vertical;line-height:1.65;border:0;outline:none;border-radius:4px;padding:4px 0;background:transparent;color:var(--b3-theme-on-background);font:inherit;font-size:14px;}
.hermes-reader .reader-annotation-editor textarea:focus-visible {outline:none;box-shadow:none;}
.hermes-reader .reader-annotation-editor-actions {display:flex;gap:4px;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid var(--b3-border-color);}
.hermes-reader .reader-annotation-editor-actions .reader-button {font:inherit;font-size:12px;min-height:28px;border-radius:7px;}
.hermes-reader [data-map-note-draft-state] {font-size:10px;flex:1;min-width:0;line-height:1.4;color:var(--b3-theme-on-surface);}
.hermes-reader [data-map-note-save] {background:var(--b3-theme-on-background);border-color:transparent;color:var(--b3-theme-background);}
.hermes-reader .reader-annotation-modes[hidden],.hermes-reader .reader-annotations[hidden],.hermes-reader .reader-annotation-editor[hidden],.hermes-reader .reader-annotation-actions[hidden] {display:none;}
.hermes-reader [data-reader-map-view=reading] .reader-annotations {display:none;}
`;
