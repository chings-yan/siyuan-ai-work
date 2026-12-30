import {askDecision} from '../decision.ts';
import type {ReaderTreeNode, ReaderWorkspace, ReaderMapScope} from './contracts.ts';
import {WorkMapEvidence, type MapLocation, type MapNodeLocation} from './work-map-evidence.ts';
export type {MapLocation,MapNodeLocation} from './work-map-evidence.ts';
import {usesBridgeReceipt,type SavedWorkMap,type WorkMapChoice,type WorkMapDraft,type WorkMapPort,type WorkMapPreview,type WorkMapSummary,type WorkMapProgress} from './work-map-types.ts';
import type {OpenGenerationSettings} from './workspace.ts';
import {generationDestination, generationTarget} from './generation-settings.ts';
import {resolveReadingModel, type ReadingModelResolution} from './generation-model.ts';
import {temporaryModelReadFailure} from './generation-catalog-status.ts';
import {sameReviewChoice} from './review-types.ts';
import type {ReaderExcerpt} from './ai-context.ts';
import {fullMapScope,mapScopeLabel,type WorkMapSourceInput} from './map-scope.ts';

interface Options {
  element: HTMLElement;
  workId: string;
  workspace: ReaderWorkspace;
  service: WorkMapPort;
  openGenerationSettings?: OpenGenerationSettings;
  beforeCapture?: () => Promise<void>;
  isCurrentSource?: () => boolean;
  pdfSource?: () => {scope:Extract<ReaderMapScope,{kind:'pdf-pages'|'pdf-document'}>|null;label:string}|null;
  sourceChapter?: () => {id:string;text:string}|undefined;
  sourceExcerpt?: () => ReaderExcerpt|null;
  savedSelection: () => string | null;
  remember: (id: string) => void;
  refresh: () => void;
  prepareNew?: () => void;
  draw: (map: WorkMapPreview | SavedWorkMap, preview: boolean, locate: MapNodeLocation, unreferenced: (node?: ReaderTreeNode) => void) => void;
  empty: (text: string) => void;
  locate: MapLocation;
}

type WorkMapListener = (workId: string) => void;
const listeners = new WeakMap<WorkMapPort, Set<WorkMapListener>>();
const reason = (error: unknown) => error instanceof Error ? error.message : String(error);
const toolsMarkup = [
  '<div class="reader-work-map-setup" data-reader-work-map-setup>',
  '<div class="reader-work-map-row"><button class="reader-button" type="button" aria-haspopup="dialog" data-reader-work-map-generation-settings hidden>阅读模型</button>',
  '<button class="reader-button" type="button" data-reader-work-map-refresh title="重新读取模型、预览和已保存导图">刷新</button></div>',
  '<p data-reader-work-map-agent-status role="status" hidden></p>',
  '<label class="reader-work-map-focus">原文范围<select class="reader-map-choice" data-reader-work-map-scope-select><option value="full-document">当前原文全文</option><option value="chapter">当前原文章节</option><option value="selection">当前原文选段</option></select></label>',
  '<p data-reader-work-map-scope></p>',
  '<p data-reader-work-map-destination hidden></p>',
  '<div class="reader-work-map-actions"><button class="reader-button reader-primary" data-reader-map-generate disabled>生成 AI 导图</button></div>',
  '<div data-reader-work-map-new hidden><p>当前有未保存的预览。先保存或放弃，再选择新图范围；此步不会发起 AI 生成。</p><div class="reader-work-map-actions">',
  '<button class="reader-button reader-primary" data-reader-work-map-new-save>保存预览，准备新图</button>',
  '<button class="reader-button" data-reader-work-map-new-discard>放弃预览，准备新图</button>',
  '<button class="reader-button" data-reader-work-map-new-cancel>返回预览</button></div></div>',
  '</div>',
  '<p data-reader-work-map-progress role="status" aria-live="polite" hidden></p>',
  '<p data-reader-work-map-draft-status role="status" hidden></p>',
  '<div class="reader-work-map-actions"><button class="reader-button" data-reader-work-map-inspect hidden>核对生成结果</button>',
  '<button class="reader-button reader-primary" data-reader-work-map-regenerate hidden>重新生成</button>',
  '<button class="reader-button" data-reader-work-map-preview hidden>查看待保存预览</button>',
  '<button class="reader-button reader-primary" data-reader-work-map-save hidden>保存到当前项目</button>',
  '<button class="reader-button" data-reader-work-map-discard hidden>放弃预览</button></div>',
  '<p data-reader-work-map-notice role="status" hidden></p>',
  '<p data-reader-work-map-list-status role="status" hidden></p>'
].join('');
/** The Bridge catalog, the local attempt and the Work archive can each be read independently. */
export class ReaderWorkMapsPanel {
  private readonly root: HTMLElement;
  private readonly evidence: WorkMapEvidence;
  private readonly savedSelect: HTMLSelectElement;
  private model: WorkMapChoice | null = null;
  private modelRevision = 0;
  private modelRetry?:ReturnType<typeof setTimeout>;
  private modelLoading=false;
  private preparingNew=false;
  private standaloneSelect?: HTMLSelectElement;
  private refreshPreferenceAfterAction = false;
  private draft: WorkMapDraft | null = null;
  private draftReady = false;
  private rows: WorkMapSummary[] = [];
  private rowsReady = false;
  private prefersSaved = false;
  private compareSavedId?:string;
  private comparePreviewId?:string;
  private savedId: string | null;
  private choiceRevision = 0;
  private inputRevision = 0;
  private displayKey: string | null = null;
  private displayRevision = 0;
  private readRevision = 0;
  private draftRevision = 0;
  private busy = false;
  private disposed = false;
  private unsubscribe?:()=>void;
  private active = () => false;
  private progressTimer?:ReturnType<typeof setInterval>;
  private watchTimer?:ReturnType<typeof setInterval>;
  private watchedOperation:string|null=null;
  private watchAttempts=0;
  private progressStarted=0;
  private progressStage:WorkMapProgress['stage']='checking';

  private stopProgress(){if(this.progressTimer!==undefined)clearInterval(this.progressTimer);this.progressTimer=undefined;}
  private showProgress(stage:WorkMapProgress['stage']){
    this.progressStage=stage;
    if(!this.active())return;
    const seconds=Math.max(0,Math.floor((Date.now()-this.progressStarted)/1000));
    const clock=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    const labels={checking:'核对阅读模型',source:'核验并准备资料',waiting:'等待阅读模型返回',validating:'核对节点与原文依据'};
    this.say('progress',labels[stage]+' · 已用时 '+clock+(stage==='waiting'?'。模型未提供中间进度；等待不会重复提交。':''));
  }
  private startProgress(stage:WorkMapProgress['stage']){
    this.stopProgress();this.progressStarted=Date.now();this.showProgress(stage);
    this.progressTimer=setInterval(()=>{if(!this.active()){this.stopProgress();return;}this.showProgress(this.progressStage);},1000);
  }
  private stopWatching(){if(this.watchTimer!==undefined)clearInterval(this.watchTimer);this.watchTimer=undefined;}
  private watchPending(){
    if(this.options.service.subscribe)return;
    const draft=this.draft;
    if(!this.active()||!this.draftReady||draft?.state!=='pending'||!this.sameOrigin(draft)){this.stopWatching();return;}
    if(this.watchedOperation!==draft.operationId){this.stopWatching();this.watchedOperation=draft.operationId;this.watchAttempts=0;}
    if(this.watchAttempts>=3||this.watchTimer!==undefined)return;
    const operation=draft.operationId;
    this.watchTimer=setInterval(()=>{
      if(!this.active()||this.draft?.operationId!==operation||this.draft.state!=='pending'||this.watchAttempts>=3){this.stopWatching();return;}
      if(this.busy||!this.draftReady)return;
      ++this.watchAttempts;if(this.watchAttempts===3)this.stopWatching();
      // Inspect uses the existing operation and never resubmits its material.
      void this.action('inspect');
    },10000);
  }

  constructor(private readonly options: Options) {
    const {element} = options;
    this.root = element.querySelector<HTMLElement>('[data-reader-ai-generation]')!;
    this.root.className = 'reader-work-map-tools';
    this.root.dataset.readerWorkMapTools = '';
    this.root.innerHTML = toolsMarkup;
    const picker = element.querySelector<HTMLElement>('[data-reader-ai-map-picker]')!;
    element.insertBefore(this.root, picker);
    this.savedSelect = picker.querySelector('select')!;
    this.savedId = options.savedSelection();
    this.evidence = new WorkMapEvidence(picker);
    this.field<HTMLSelectElement>('scope-select').onchange=()=>{++this.inputRevision;this.buttons();};
    this.field<HTMLButtonElement>('refresh').onclick = () => {if (!this.busy) options.refresh();};
    const openSettings = options.openGenerationSettings;
    if (openSettings) {
      const settings = this.field<HTMLButtonElement>('generation-settings');
      settings.hidden = false;
      settings.onclick = () => {
        if (this.active() && (options.isCurrentSource?.() ?? true)) openSettings('map',settings);
      };
    } else if (!options.service.agentPreference) {
      // Standalone hosts without a settings owner can supply a catalog for a single request.
      const label = element.ownerDocument.createElement('label');
      label.textContent = '阅读模型';
      const select = this.standaloneSelect = element.ownerDocument.createElement('select');
      select.className = 'reader-map-choice';
      select.dataset.readerWorkMapAgent = '';
      label.append(select);
      this.field('refresh').before(label);
    }
    this.generateButton.onclick = () => {
      if(this.generateButton.disabled||!this.active())return;
      if(this.draft?.state==='preview'){
        this.preparingNew=true;this.buttons();this.field<HTMLButtonElement>('new-save').focus();
      }else void this.action('generate');
    };
    for(const kind of ['save','discard'] as const)this.field<HTMLButtonElement>('new-'+kind).onclick=()=>{
      if(this.preparingNew&&this.visiblePreview())void this.action(kind,true);
    };
    this.field<HTMLButtonElement>('new-cancel').onclick=()=>{
      if(this.busy)return;this.preparingNew=false;this.buttons();this.generateButton.focus();
    };
    for (const action of ['regenerate','inspect','save','discard'] as const) {
      this.field<HTMLButtonElement>(action).onclick = () => void this.action(action);
    }
    this.field<HTMLButtonElement>('preview').onclick = () => {
      if (!this.active() || !this.draft?.preview) return;
      ++this.choiceRevision;
      this.prefersSaved = false;
      this.comparePreviewId=this.draft.operationId;
      this.display();
    };
    const peers = listeners.get(options.service) ?? new Set<WorkMapListener>();
    peers.add(this.otherViewChanged);
    listeners.set(options.service, peers);
    this.unsubscribe=options.service.subscribe?.(options.workId,()=>{if(this.active()&&!this.busy)this.readLocal();});
  }

  private field<T extends HTMLElement = HTMLElement>(name: string): T {
    return this.options.element.querySelector<T>('[data-reader-work-map-' + name + ']')!;
  }
  private get generateButton(): HTMLButtonElement {
    return this.root.querySelector<HTMLButtonElement>('[data-reader-map-generate]')!;
  }
  prepareGeneration(scope:'chapter'|'full-document'){
    if(this.busy||this.draft||this.options.pdfSource?.())return;
    const select=this.field<HTMLSelectElement>('scope-select');
    select.value=scope;this.sourceScopeChanged();
  }
  sourceScopeChanged(){++this.inputRevision;if(this.active())this.buttons();}
  private sourceScope():WorkMapSourceInput|null {
    const pdf=this.options.pdfSource?.();if(pdf)return pdf.scope;
    switch(this.field<HTMLSelectElement>('scope-select').value){
      case 'full-document':return fullMapScope;
      case 'chapter':{
        const heading=this.options.sourceChapter?.();
        return heading?{kind:'chapter',headingId:heading.id,headingTitle:heading.text}:null;
      }
      case 'selection':{
        const excerpt=this.options.sourceExcerpt?.();
        return excerpt?.documentId===this.options.workspace.sourceDocumentId?{kind:'selection',excerpt}:null;
      }
      default:return null;
    }
  }
  private say(name: string, text = '') {
    const field = this.field(name);
    field.textContent = text;
    field.title = text;
    field.hidden = !text;
  }
  private option(label: string, value: string) {
    const option = this.root.ownerDocument.createElement('option');
    option.value = value;
    option.textContent = label;
    return option;
  }
  private readonly otherViewChanged: WorkMapListener = workId => {
    if (workId === this.options.workId && this.active()) this.readLocal();
  };
  private notifyOtherViews() {
    for (const listener of listeners.get(this.options.service) ?? []) {
      if (listener !== this.otherViewChanged) listener(this.options.workId);
    }
  }

  generationPreferenceChanged() {
    if (this.busy) this.refreshPreferenceAfterAction = true;
    else if (this.active()) void this.readModel(this.active);
  }

  open(current: () => boolean) {
    this.active = current;
    this.options.element.classList.add('reader-show-work-maps');
    this.displayKey = null;
    this.say('notice');
    this.renderRows();
    this.readLocal();
    if(!this.busy)void this.readModel(current);
    else {this.showProgress(this.progressStage);this.progressTimer=setInterval(()=>this.showProgress(this.progressStage),1000);}
  }
  hide() {
    this.active = () => false;
    clearTimeout(this.modelRetry);this.modelRetry=undefined;
    this.stopProgress();this.stopWatching();
    ++this.displayRevision;
    this.evidence.hide();
    this.options.element.classList.remove('reader-show-work-maps');
  }
  dispose() {
    this.disposed=true;
    this.unsubscribe?.();
    this.hide();
    listeners.get(this.options.service)?.delete(this.otherViewChanged);
  }
  private async readModel(current: () => boolean,attempt=0) {
    clearTimeout(this.modelRetry);this.modelRetry=undefined;
    if(this.busy){this.refreshPreferenceAfterAction=true;return;}
    const {service,workId} = this.options, revision = ++this.modelRevision;
    const select = this.standaloneSelect, previous = this.model;
    this.model = null;
    this.modelLoading=true;
    if (select) {
      select.replaceChildren(this.option('正在读取…',''));
      select.disabled = true;
    }
    this.say('agent-status','正在恢复此项目已保存的阅读模型…');
    this.buttons();
    const retry=(issue:string)=>{
      if(attempt>=2||!current()||revision!==this.modelRevision)return false;
      this.say('agent-status',issue+' 正在自动重连（'+(attempt+1)+'/2），已保存的模型选择不会改变。');
      this.modelRetry=setTimeout(()=>{
        this.modelRetry=undefined;
        if(current()&&revision===this.modelRevision)void this.readModel(current,attempt+1);
      },attempt===0?1000:3000);
      return true;
    };
    try {
      const {agents,agent,issue,unconfigured,retryable} = await resolveReadingModel(service,workId,'导图');
      if (!current() || revision !== this.modelRevision) return;
      this.model = agent;
      if (select) {
        select.replaceChildren(this.option('请选择阅读模型',''),...agents.map(choice => this.option(generationTarget(choice),choice.identity)));
        if (previous) this.model = agents.find(choice => sameReviewChoice(choice,previous)) ?? agent;
        select.value = this.model?.identity ?? '';
        select.onchange = () => {
          this.model = agents.find(choice => choice.identity === select.value) ?? null;
          ++this.inputRevision;
          this.buttons();
        };
      }
      this.say('agent-status', select && unconfigured && agents.length ? '' : issue);
      if(!agent&&retryable)retry(issue);
    } catch (error) {
      if (!current() || revision !== this.modelRevision) return;
      const issue='无法核验阅读模型。' + reason(error);
      if(!temporaryModelReadFailure(error)||!retry(issue))this.say('agent-status',issue);
    }
    if(revision===this.modelRevision)this.modelLoading=false;
    this.buttons();
  }

  private readLocal() {
    const active = this.active, revision = ++this.readRevision;
    const draftRevision = ++this.draftRevision;
    const current = () => active() && revision === this.readRevision;
    this.draftReady = false;
    this.buttons();
    void this.readDraft(() => current() && draftRevision === this.draftRevision);
    void this.readRows(current);
  }
  private async readDraft(current: () => boolean) {
    try {
      const draft = await this.options.service.current(this.options.workId);
      if (!current()) return;
      if (draft && draft.workId !== this.options.workId) throw Error('这份导图草稿不属于当前项目');
      this.acceptDraft(draft);
      this.display();
    } catch (error) {
      if (!current()) return;
      this.draftReady = false;
      this.buttons();
      this.say('draft-status', '无法读取当前项目未保存的导图预览：' + reason(error) + '。请刷新后核对。');
    }
  }
  private sameOrigin(draft:Pick<WorkMapDraft,'workspaceId'|'sourceDocumentId'>) {
    const {workspace} = this.options;
    return draft.workspaceId === workspace.workspaceId && draft.sourceDocumentId === workspace.sourceDocumentId;
  }
  private acceptDraft(draft:WorkMapDraft|null) {
    ++this.draftRevision;
    if(draft && this.draft?.operationId !== draft.operationId){
      // Whole-article analysis is a captured snapshot, not a selectable input mode.
      const kind=draft.scope?.kind;
      this.field<HTMLSelectElement>('scope-select').value=this.sameOrigin(draft)&&(kind==='chapter'||kind==='selection')?kind:'full-document';
    }
    if(!draft)this.preparingNew=false;
    this.draft = draft;
    this.draftReady = true;
    this.watchPending();
  }
  private async readRows(current: () => boolean, justSaved?: SavedWorkMap) {
    try {
      const rows = await this.options.service.list(this.options.workId);
      if (!current()) return;
      this.rows = justSaved && !rows.some(row => row.mapDocumentId === justSaved.mapDocumentId) ? [justSaved,...rows] : rows;
      this.rowsReady = true;
      this.say('list-status');
      this.renderRows();
      this.display();
    } catch (error) {
      if (!current()) return;
      this.say('list-status', '无法读取当前项目已保存的导图：' + reason(error) + '。请点击“刷新”重试。');
      if (!this.rowsReady && !this.draft?.preview) this.options.empty('已保存导图列表暂时无法读取。');
    }
  }
  private renderRows() {
    this.savedSelect.replaceChildren(this.option(this.rows.length ? '选择导图' : this.rowsReady ? '暂无已保存的导图' : '读取中…', ''),
      ...this.rows.filter(row=>this.sameOrigin(row)).map(row=>this.option(row.title+' · '+row.sourceTitle,row.mapDocumentId)),
      ...this.rows.filter(row=>!this.sameOrigin(row)).map(row=>this.option('其他资料 · '+row.title+' · '+row.sourceTitle,row.mapDocumentId)));
    this.savedSelect.disabled = !this.rows.length;
  }
  // Reset transient comparisons before revealing the original task. The
  // normal row loader still verifies that a saved ID belongs to this source.
  selectTask(savedId?:string){
    ++this.choiceRevision;
    this.preparingNew=false;
    this.comparePreviewId=this.compareSavedId=undefined;
    this.prefersSaved=!!savedId;
    if(savedId)this.savedId=savedId;
  }
  selectSaved(id: string) {
    if (!this.active()) return;
    ++this.choiceRevision;
    this.preparingNew=false;
    this.prefersSaved = !!id;
    this.comparePreviewId=undefined;
    const row=this.rows.find(item=>item.mapDocumentId===id);
    this.compareSavedId=row&&!this.sameOrigin(row)?id:undefined;
    if(row&&this.sameOrigin(row)){
      this.savedId=id;
      this.options.remember(id);
    }
    this.display();
  }

  private selectedRow(){
    // Cross-material comparison lasts only until this panel closes. Do not
    // restore an old foreign ID or turn another material into today's default.
    const same=(row:WorkMapSummary)=>this.sameOrigin(row);
    return this.rows.find(row=>row.mapDocumentId===this.compareSavedId)??
      this.rows.find(row=>row.mapDocumentId===this.savedId&&same(row))??this.rows.find(same);
  }
  private visiblePreview(row=this.selectedRow()){
    const draft=this.draft;
    return draft?.state==='preview'&&!!draft.preview&&
      (this.sameOrigin(draft)||this.comparePreviewId===draft.operationId)&&(!this.prefersSaved||!row);
  }

  /** A draft and an archive entry can both exist. Saving always targets the visible preview. */
  private display(saved?: SavedWorkMap) {
    if (!this.active()) return;
    const row = this.selectedRow();
    const preview = this.draft?.state === 'preview' ? this.draft.preview : undefined;
    const showPreview = !!preview && this.visiblePreview(row);
    this.savedSelect.value = showPreview ? '' : row?.mapDocumentId ?? '';
    this.savedSelect.title = !showPreview&&row ? row.title+' · '+row.sourceTitle : '选择项目已保存的 AI 导图';
    this.buttons(showPreview);
    const key = showPreview ? 'preview/' + preview.operationId : row ? 'saved/' + row.mapDocumentId : '';
    if (key && key === this.displayKey) return;
    this.displayKey = key;
    const revision = ++this.displayRevision;
    this.evidence.hide();
    if (showPreview) {
      this.draw(preview, true);
    } else if (row) {
      if (saved?.mapDocumentId === row.mapDocumentId) this.draw(saved, false);
      else {
        this.options.empty('正在读取《' + row.title + '》…');
        const active = this.active;
        void this.openSaved(row, () => active() && this.displayRevision === revision);
      }
    } else {
      this.options.empty(this.draft?.previewUnavailable ? '原文范围暂时无法核验。可刷新重试或放弃此预览。' :
        this.draft?.state === 'pending' ? (usesBridgeReceipt(this.draft.agent) ? '等待核对本机 Bridge 的生成回执。' : '等待核对 Hermes 的生成结果。') :
        this.draft?.state === 'rejected' ? '此次生成未产生可保存的导图。' :
        this.rowsReady ? (this.rows.length?'本篇暂无已保存的 AI 导图。可生成新图，或从上方选择其他资料的导图对照。':'当前项目暂无已保存的 AI 导图。') : '正在读取当前项目的导图…');
    }
  }
  private async openSaved(row: WorkMapSummary, current: () => boolean) {
    try {
      const map = await this.options.service.load(this.options.workId, row.mapDocumentId);
      if (!current()) return;
      if (map.workId !== this.options.workId || map.mapDocumentId !== row.mapDocumentId ||
          map.sourceDocumentId !== row.sourceDocumentId || map.workspaceId !== row.workspaceId || map.kind !== 'ai') {
        throw Error('这张导图与所选记录不符');
      }
      this.draw(map, false);
    } catch (error) {
      if (current()) this.options.empty('无法打开这张导图：' + reason(error) + '。请刷新或选择其他导图。');
    }
  }
  private draw(map: WorkMapPreview | SavedWorkMap, preview: boolean) {
    const name = map.generatedBy.agent.connectionId==='reader-codex'?undefined:preview ? this.draft?.agent.name : map.generatedBy.agent.connectionId === 'reader-model-api' ? '直接 API · ' + map.generatedBy.agent.profile : undefined;
    const {select,unreferenced} = this.evidence.show(map,this.options.workspace.sourceDocumentId,this.options.locate,name);
    this.options.draw(map,preview,select,unreferenced);
  }

  private buttons(showPreview = this.visiblePreview()) {
    const draft = this.draft, pending = draft?.state === 'pending', rejected = draft?.state === 'rejected';
    this.root.dataset.draftState=draft?.state??'none';
    const preview = draft?.state === 'preview' && !!draft.preview, savePending = !!draft?.savePending;
    const canReplace = rejected && this.sameOrigin(draft);
    const busy = this.busy, unlocked = this.draftReady && !busy;
    const selected = this.model;
    const lockedInputs = busy || (!!draft && !canReplace);
    const selector=this.field<HTMLSelectElement>('scope-select');
    selector.disabled=lockedInputs||!this.draftReady;
    const pdf=this.options.pdfSource?.();selector.closest<HTMLElement>('label')!.hidden=!!pdf;
    const scope=this.sourceScope();
    const shown=draft&&!canReplace?mapScopeLabel(draft.scope):scope?
      scope.kind==='selection'?'选段（'+scope.excerpt.text.length+' 字符）':mapScopeLabel(scope):'';
    const article=draft&&!canReplace?draft.sourceTitle:this.options.workspace.sourceTitle;
    this.say('scope',shown?(draft&&!this.sameOrigin(draft)?'当前打开《'+this.options.workspace.sourceTitle+'》 · 此次范围来自':'发送范围 · 当前原文')+'《'+article+'》'+shown+
      (scope?.kind==='selection'&&!lockedInputs?' · '+scope.excerpt.text:''):
      pdf?pdf.label:selector.value==='chapter'?'请在“本篇章节”选择要使用的原文章节。':'请在当前原文的同一段正文或标题内选择文字。');
    this.say('destination', draft && !canReplace ? '此次生成来源 · ' + generationTarget(draft.agent) :
      selected && scope ? generationDestination(selected, '当前原文'+shown) :
      selected ? '接收模型 · ' + generationTarget(selected) : '');
    if (this.standaloneSelect) this.standaloneSelect.disabled = lockedInputs || this.standaloneSelect.options.length < 2;
    this.field('generation-settings').textContent = this.modelLoading || selected || draft && !canReplace ? '阅读模型' : '选择阅读模型';
    const canGenerate = unlocked && !!selected && !!scope;
    const hiddenPreview=preview&&!showPreview;
    this.generateButton.hidden = !!rejected||hiddenPreview;
    this.generateButton.textContent=preview?'生成新图':'生成 AI 导图';
    this.generateButton.disabled = preview ? !unlocked||savePending||!selected : !canGenerate || !!draft;
    this.field('new').hidden=!this.preparingNew||!showPreview||savePending;
    for(const kind of ['save','discard','cancel'])this.field<HTMLButtonElement>('new-'+kind).disabled=!unlocked;
    const regenerate = this.field<HTMLButtonElement>('regenerate');
    regenerate.hidden = !canReplace;
    regenerate.disabled = !canReplace || !canGenerate;
    this.field<HTMLButtonElement>('refresh').disabled = busy;
    const inspect = this.field<HTMLButtonElement>('inspect'), save = this.field<HTMLButtonElement>('save');
    const receiptPending = !!pending && usesBridgeReceipt(draft.agent);
    inspect.textContent = receiptPending ? '核对本机 Bridge 回执' : '核对生成结果';
    const discard = this.field<HTMLButtonElement>('discard'), open = this.field<HTMLButtonElement>('preview');
    inspect.hidden = !pending; save.hidden = !showPreview && !(draft?.previewUnavailable && savePending); open.hidden = !preview || showPreview;
    discard.hidden = !rejected && !pending && !showPreview && !draft?.previewUnavailable;
    save.textContent = savePending ? '继续保存 / 核对保存' : '保存到当前项目';
    discard.textContent = rejected ? '放弃此次结果' : pending ? '放弃本地请求' : savePending ? '核对并尝试放弃预览' : '放弃预览';
    for (const button of [inspect, save, discard]) button.disabled = !unlocked;
    if (this.draftReady) {
      const label = draft ? '《' + draft.sourceTitle + '》'+mapScopeLabel(draft.scope)+' · ' + generationTarget(draft.agent) : '';
      const retryHelp = canReplace ? '可重新生成。' : '要重新生成，请通过“选择资料”打开这篇原文。';
      const waitingHelp=draft&&this.sameOrigin(draft)&&this.watchAttempts<3?'正在自动核对原请求（最多 3 次），不会重新发送资料。':'自动核对已停止；可手动核对原请求，不会重新发送资料。';
      this.say('draft-status', draft?.previewUnavailable ? label+' 的原文范围未能核验。'+draft.previewUnavailable :
        receiptPending ? '响应尚未确认。服务端可能已处理，本机 Bridge 尚无可用回执。'+waitingHelp+'这不代表模型仍在运行。放弃仅清除本地记录，新生成可能重复计费。' :
        pending ? label + ' 的生成结果待核对。'+waitingHelp+'Hermes 仍可能完成原任务；放弃不会取消服务端生成。' :
        rejected ? label + ' 的生成结果未通过核验。' + (draft.issue ? draft.issue + ' ' : '') + retryHelp :
        savePending ? label + ' 上次保存待核对。继续保存会先检查这张导图是否已保存。确认尚未写入思源后，才能放弃预览。' :
        preview ? (showPreview?'预览尚未保存':'另有待保存预览') + (draft && !this.sameOrigin(draft) ? ' · 来自《'+draft.sourceTitle+'》' : '') + '。保存或放弃后可生成新图。' : '');
    }
  }
  private async action(kind: 'generate' | 'regenerate' | 'inspect' | 'save' | 'discard',prepareNew=false) {
    const {service, workId, workspace} = this.options, active = this.active, draft = this.draft;
    const agent = this.model;
    if (!active() || this.busy || !this.draftReady) return;
    if (kind === 'generate' ? !!draft : !draft) return;
    const generating = kind === 'generate' || kind === 'regenerate';
    const revision = this.inputRevision;
    const scope=this.sourceScope();
    const inputsCurrent = () => !this.disposed && this.inputRevision === revision && this.model?.identity === agent?.identity &&
      JSON.stringify(this.sourceScope())===JSON.stringify(scope) && (this.options.isCurrentSource?.() ?? true);
    if (generating && (!agent || !scope || !inputsCurrent())) return;
    if (kind === 'regenerate') {
      if (draft?.state !== 'rejected' || !this.sameOrigin(draft)) return;
      const accepted=await askDecision(this.field('regenerate'),{title:'重新生成导图？',accept:'确认重新生成',
        message:this.field('scope').textContent+'。将再次调用'+generationTarget(agent!)+'，可能产生费用。已保存的导图会保留。'});
      if(!accepted||!active()||this.busy||!this.draftReady||this.draft!==draft||!inputsCurrent())return;
    }
    if (kind === 'inspect' && draft?.state !== 'pending') return;
    if (kind === 'save' && ((!draft?.preview && !draft?.savePending) || !prepareNew&&this.field('save').hidden)) return;
    const choice = this.choiceRevision;
    const progress = {generate: '正在生成导图…', regenerate: '正在重新生成导图…', inspect: draft && usesBridgeReceipt(draft.agent) ? '正在核对本机 Bridge 的原回执…' : '正在核对原任务…', save: '正在保存并读回…', discard: draft?.savePending ? '正在核对原生保存状态…' : '正在放弃本地草稿…'};
    this.busy = true;
    this.buttons();
    this.say('notice', progress[kind]);
    if(generating||kind==='inspect')this.startProgress(generating?'checking':'validating');
    try {
      if (generating && !this.standaloneSelect) {
        let checked: ReadingModelResolution;
        try {
          checked = await resolveReadingModel(service,workId,'导图');
        } catch (error) {
          if (inputsCurrent()) {
            this.model = null;
            this.say('agent-status','无法核验阅读模型。' + reason(error));
            this.say('notice');
          }
          return;
        }
        if (!inputsCurrent()) return;
        if (this.refreshPreferenceAfterAction || !checked.agent || !sameReviewChoice(checked.agent,agent!)) {
          this.model = checked.agent;
          this.say('agent-status',checked.issue);
          this.say('notice','阅读模型已变化，请核对后再生成。');
          return;
        }
      }
      if (generating || kind === 'inspect') {
        const result = kind === 'inspect' ? await service.inspect(workId) :
          await service.generate(workId, workspace, agent!, {scope:scope!, beforeCapture:this.options.beforeCapture, isCurrent:inputsCurrent,
            onProgress:p=>{if(active())this.showProgress(p.stage);},
            ...(kind === 'regenerate' ? {replaceRejectedOperationId:draft!.operationId} : {})});
        if (!active()) return;
        if (generating && !inputsCurrent()) {
          ++this.draftRevision;
          this.draftReady = false;
          this.say('notice', '原文范围或阅读模型已变化。请刷新后查看当前项目的生成结果。');
          return;
        }
        if (result.workId !== workId || (kind === 'inspect' && (result.operationId !== draft!.operationId ||
            result.workspaceId !== draft!.workspaceId || result.sourceDocumentId !== draft!.sourceDocumentId || !sameReviewChoice(result.agent,draft!.agent))) ||
            (generating && (!this.sameOrigin(result) || !sameReviewChoice(result.agent,agent!)))) throw Error('生成结果归属不符');
        this.acceptDraft(result);
        if (choice === this.choiceRevision && result.preview) {
          this.prefersSaved=false;
          this.comparePreviewId=this.sameOrigin(result)?undefined:result.operationId;
        }
        this.say('notice');
        this.display();
      } else if (kind === 'save') {
        const map = await service.save(workId, draft!.operationId);
        if (!active()) return;
        if (map.workId !== workId || map.operationId !== draft!.operationId) throw Error('保存结果与预览不符');
        this.acceptDraft(null);
        this.rows = [map, ...this.rows.filter(row => row.mapDocumentId !== map.mapDocumentId)];
        this.rowsReady = true;
        this.renderRows();
        if (choice === this.choiceRevision) {
          this.prefersSaved=true;
          this.compareSavedId=this.sameOrigin(map)?undefined:map.mapDocumentId;
          if(this.sameOrigin(map)){
            this.savedId=map.mapDocumentId;
            this.options.remember(map.mapDocumentId);
          }
        }
        this.say('notice', '已保存到当前项目。');
        this.display(map);
        const revision = ++this.readRevision;
        void this.readRows(() => active() && revision === this.readRevision, map);
      } else {
        await service.discard(workId, draft!.operationId);
        if (!active()) return;
        this.acceptDraft(null);
        this.say('notice', draft!.state === 'rejected' ? '已放弃此次结果。' : draft!.state === 'pending' ? '已放弃本地请求。' : '已放弃预览。');
        this.display();
      }
      if(prepareNew&&active()&&!this.draft){
        this.options.prepareNew?.();
        this.say('notice','请选择新图的原文范围。已保存的导图会保留。');
      }
    } catch (error) {
      if (active()) {
        this.say('notice', reason(error));
        this.readLocal();
      }
    } finally {
      this.stopProgress();if(this.active())this.field('progress').hidden=true;
      this.busy = false;
      if (this.refreshPreferenceAfterAction) {
        this.refreshPreferenceAfterAction = false;
        this.generationPreferenceChanged();
      }
      if (this.active()) {
        if (!active()) this.readLocal();
        this.buttons();
        this.watchPending();
      }
      this.notifyOtherViews();
    }
  }
}
