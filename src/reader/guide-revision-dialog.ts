import type {GuideSnapshot} from './document-analysis-service.ts';
import type {GuideChange,GuideVersion} from './guide-revisions.ts';

interface Options {
  host:HTMLElement;
  choice:()=>{snapshot?:GuideSnapshot;selected:string;pdf:boolean};
  apply:(change:GuideChange)=>void;
}

/** Shared by the docked guide and the standalone study view. Opening,
 * selecting scope and cancelling have no network or storage side effects. */
export class GuideRevisionDialog {
  readonly button:HTMLButtonElement;
  private dialog?:HTMLDialogElement;
  constructor(private readonly options:Options){
    const b=this.button=options.host.ownerDocument.createElement('button');
    b.type='button';b.className='reader-button';b.dataset.guideRegenerate='';
    b.setAttribute('aria-haspopup','dialog');b.hidden=true;
    b.onclick=()=>this.show();
  }
  update(blocked:boolean,running:boolean){
    const {snapshot}=this.options.choice();
    const pending=snapshot?.revisions?.pending;
    this.button.hidden=running||!snapshot?.complete||!snapshot.jobId;
    this.button.disabled=blocked;
    this.button.textContent=pending?'继续生成导读…':'重新生成 / 深读…';
    this.button.title=pending?'继续上次生成或放弃进度':'本节重读、双视角深读或重新生成全文导读';
    if(this.button.hidden||blocked)this.close();
  }
  close(){
    const dialog=this.dialog;if(!dialog)return;
    this.dialog=undefined;
    if(dialog.open&&typeof dialog.close==='function')dialog.close();
    dialog.remove();
  }
  private show(){
    const {snapshot,selected,pdf}=this.options.choice();
    if(!snapshot?.complete||!snapshot.jobId||this.button.disabled||this.button.hidden||this.dialog)return;
    const {revisions,chapters}=snapshot,current=revisions?.current??snapshot.jobId;
    const pending=revisions?.pending;
    const selectedRow=chapters.find(c=>c.id===selected);
    const single=pdf?'本页段':'本节';
    const titles=new Map(chapters.map(c=>[c.unit,c.title]));
    const label=(unit:GuideVersion['unit'])=>unit===null?'全文':titles.get(unit)??single;
    const d=this.button.ownerDocument,dialog=this.dialog=d.createElement('dialog');
    dialog.className='reader-revision-dialog';dialog.dataset.guideRevision='';
    const title=pending?'继续生成导读':'重新生成导读';
    dialog.setAttribute('aria-label',title);
    dialog.innerHTML=`<h3></h3>
      <div class="reader-revision-scope" role="group" aria-label="生成范围">
        <button type="button" data-guide-scope="unit"></button>
        <button type="button" data-guide-scope="deep">双视角深读</button>
        <button type="button" data-guide-scope="all">全文</button>
      </div>
      <strong data-guide-target></strong>
      <textarea data-guide-view hidden aria-label="我的判断（选填）" rows="2" maxlength="200" placeholder="我的判断（选填） · 试着写下一句你想检验的想法"></textarea>
      <p data-guide-impact></p>
      <div class="reader-revision-history" hidden>
        <label>历史版本<select aria-label="导读历史版本" class="reader-map-choice"></select></label>
        <button type="button" class="reader-button" data-guide-restore>切换</button>
      </div>
      <div class="reader-revision-actions">
        <button type="button" class="reader-button" data-guide-discard hidden>放弃进度…</button>
        <button type="button" class="reader-button" data-guide-cancel>取消</button>
        <button type="button" class="reader-button" data-guide-confirm></button>
      </div>`;
    const q=<T extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<T>(s)!;
    const btn=(s:string)=>q<HTMLButtonElement>('[data-guide-'+s+']');
    const unit=q<HTMLButtonElement>('[data-guide-scope=unit]'),all=q<HTMLButtonElement>('[data-guide-scope=all]');
    const confirm=btn('confirm'),discard=btn('discard'),impact=q('[data-guide-impact]');
    const apply=(change:GuideChange)=>{
      if(this.dialog!==dialog)return;
      this.close();this.options.apply(change);
    };
    q('h3').textContent=title;
    unit.textContent=single;
    unit.disabled=!selectedRow;
    const deep=q<HTMLButtonElement>('[data-guide-scope=deep]'),view=q<HTMLTextAreaElement>('[data-guide-view]');
    deep.disabled=unit.disabled;
    deep.title='围绕'+single+'独立解读两次，先还原论证，再检验适用边界';
    unit.title=selectedRow?.title??'请先选择要重新生成的章节';
    const choose=(local:boolean,discuss=false)=>{
      const target=pending?pending.unit:local&&selectedRow?selectedRow.unit:null;
      const scope=target===null?'全文':single;
      const discussing=!!pending?.deep||discuss&&target!==null;
      deep.setAttribute('aria-pressed',String(discussing));
      view.hidden=!discussing||!!pending;if(view.hidden)view.value='';
      unit.setAttribute('aria-pressed',String(target!==null&&!discussing));all.setAttribute('aria-pressed',String(target===null));
      q('[data-guide-target]').textContent=target===null?
        '整份资料 · '+chapters.length+(pdf?' 个页段':' 节')+' · '+snapshot.totalBatches+' 批':label(target);
      impact.textContent=pending?(pending.deep?'继续双视角深读。':'')+'先核对上次请求，再继续未完成的部分。当前导读仍可阅读。':
        discussing?'只读'+single+'。同一模型每批独立解读两次，分别还原作者的思路、检验适用边界。可能产生两次费用。选填的判断仅随第二个视角发送，随导读版本保存。不会读取笔记或群聊。':
        (target===null?'将全文分批发送给当前阅读模型':'只将'+single+'原文发送给当前阅读模型')+
        '，重新生成导读和自测题，可能产生费用。不会读取或改写笔记。旧版及图上想法可从历史版本查看。';
      confirm.textContent=pending?'继续生成':discussing?'开始深读':'重新生成'+scope;
      confirm.onclick=()=>apply(pending?{kind:'resume',current,id:pending.id}:{kind:'regenerate',current,unit:target,...(discussing?{discussion:view.value.replace(/[\u0000-\u001f\u007f]+/gu,' ').trim()}:{})});
    };
    unit.onclick=()=>choose(true);deep.onclick=()=>choose(true,true);all.onclick=()=>choose(false);
    choose(!!selectedRow);
    if(pending){
      unit.parentElement!.hidden=true;discard.hidden=false;
      discard.onclick=()=>{
        discard.hidden=true;q('h3').textContent='放弃这次生成进度？';
        impact.textContent='原导读会保留。已发送的请求可能仍会计费。放弃后无法续接，再次生成会发送新请求。';
        confirm.textContent='放弃本次进度';confirm.dataset.discard='';
        confirm.onclick=()=>apply({kind:'discard',current,id:pending.id});
        btn('cancel').focus();
      };
    }else if(revisions&&revisions.versions.length>1){
      const select=q<HTMLSelectElement>('select'),restore=btn('restore');
      q('.reader-revision-history').hidden=false;
      for(const [i,edition] of revisions.versions.entries()){
        const option=d.createElement('option');
        option.value=edition.id;
        option.textContent=(edition.id===current?'当前 · ':'')+(i===0?'初始导读':'版本 '+(i+1)+(edition.deep?' · 双视角深读 · ':' · ')+label(edition.unit));
        select.prepend(option);
      }
      select.value=current;restore.disabled=true;
      restore.title='切换导读、自测题和对应的图上想法，无需调用模型';
      select.onchange=()=>{
        restore.disabled=select.value===current;
        confirm.disabled=!restore.disabled;
        const discussing=deep.getAttribute('aria-pressed')==='true';
        view.hidden=!restore.disabled||!discussing;
        if(restore.disabled)choose(discussing||unit.getAttribute('aria-pressed')==='true',discussing);
        else impact.textContent='切换后会显示该版本的导读、自测题和图上想法。不会调用模型，可以随时切回。';
      };
      for(const b of [unit,all,deep])b.addEventListener('click',()=>{
        select.value=current;restore.disabled=true;confirm.disabled=false;
      });
      restore.onclick=()=>apply({kind:'restore',current,id:select.value});
    }
    const cancel=()=>{this.close();this.button.focus({preventScroll:true});};
    btn('cancel').onclick=cancel;
    dialog.oncancel=e=>{e.preventDefault();cancel();};
    dialog.onkeydown=e=>{if(e.key==='Escape'&&!e.isComposing){e.stopPropagation();e.preventDefault();cancel();}};
    this.options.host.append(dialog);
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.open=true;
    (pending?btn('cancel'):selectedRow?unit:all).focus({preventScroll:true});
  }
}

export const GUIDE_REVISION_CSS=`
.hermes-reader [data-guide-regenerate].reader-button {margin-inline-start:auto;color:var(--reading-tint);font-weight:500;}
@container (max-width:365px) {
  .hermes-reader [data-reader-panel=guide] .reader-guide-footer .reader-notes-guide-actions {gap:3px;}
  .hermes-reader [data-reader-panel=guide] .reader-guide-footer .reader-notes-guide-actions button.reader-button {font-size:12px;padding-inline:4px;}
}
.hermes-reader dialog.reader-revision-dialog {
  position:fixed;inset:0;box-sizing:border-box;width:min(394px,calc(100vw - 32px));max-height:calc(100vh - 32px);
  margin:auto;padding:21px 22px 18px;border:1px solid var(--reading-edge);border-radius:18px;box-shadow:0 16px 72px color-mix(in srgb,var(--b3-theme-on-background) 15%,transparent);
  background:var(--b3-theme-background);color:var(--b3-theme-on-background);line-height:1.55;text-align:left;
}
.hermes-reader .reader-revision-dialog::backdrop {background:var(--b3-mask-background,color-mix(in srgb,var(--b3-theme-on-background) 23%,transparent));}
.hermes-reader .reader-revision-dialog [hidden] {display:none!important;}
.hermes-reader .reader-revision-dialog h3 {margin:0 0 16px;font-size:17px;font-weight:650;}
.hermes-reader .reader-revision-scope {display:flex;gap:2px;background:var(--reading-wash);border-radius:10px;padding:3px;margin-bottom:14px;}
.hermes-reader .reader-revision-scope button {flex:1;font:inherit;font-size:13px;line-height:28px;color:inherit;background:transparent;border:0;border-radius:8px;cursor:pointer;}
.hermes-reader .reader-revision-scope button[aria-pressed=true] {background:var(--b3-theme-background);box-shadow:var(--reading-raised);font-weight:600;color:var(--reading-tint);}
.hermes-reader .reader-revision-scope button:disabled {opacity:.45;cursor:default;}
.hermes-reader .reader-revision-dialog [data-guide-view] {display:block;box-sizing:border-box;width:100%;margin-top:10px;border:1px solid var(--reading-edge);border-radius:10px;padding:9px 11px;background:var(--reading-wash);font:inherit;font-size:13px;line-height:1.6;color:inherit;resize:vertical;}
.hermes-reader .reader-revision-dialog [data-guide-view]:focus-visible {outline:2px solid var(--reading-tint);outline-offset:1px;}
.hermes-reader .reader-revision-dialog strong {display:block;font-size:14px;overflow-wrap:anywhere;}
.hermes-reader .reader-revision-dialog p {font-size:13px;line-height:1.65;color:var(--b3-theme-on-surface);margin:6px 0 0;}
.hermes-reader .reader-revision-history,.hermes-reader .reader-revision-actions,.hermes-reader .reader-revision-history label {display:flex;gap:8px;align-items:center;}
.hermes-reader .reader-revision-history {margin-top:14px;padding-top:12px;border-top:1px solid var(--reading-edge);}
.hermes-reader .reader-revision-history label {flex:1;min-width:0;font-size:12px;}
.hermes-reader .reader-revision-history select {flex:1;min-width:0;width:0;font-size:12px;}
.hermes-reader .reader-revision-actions {justify-content:flex-end;flex-wrap:wrap;margin-top:20px;}
.hermes-reader .reader-revision-dialog button.reader-button {min-height:31px;font-size:13px;padding:5px 12px;background:var(--reading-wash);border:none;border-radius:9px;}
.hermes-reader .reader-revision-dialog [data-guide-confirm].reader-button {background:var(--reading-tint);color:var(--b3-theme-on-primary);font-weight:600;}
.hermes-reader .reader-revision-dialog [data-guide-confirm][data-discard] {background:var(--b3-theme-error);color:var(--b3-theme-on-error);}
.hermes-reader .reader-revision-dialog [data-guide-discard].reader-button {background:none;color:var(--b3-theme-error);margin-right:auto;padding-inline:0;}
.hermes-reader .reader-revision-dialog :is(button,select):focus-visible {outline:2px solid var(--reading-tint);outline-offset:2px;}
`;
