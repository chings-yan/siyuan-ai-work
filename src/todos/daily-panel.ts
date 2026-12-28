import {CodexConnection} from '../model-chat/subscription.ts';
import type {AiChoice,TodoAssistant} from './assistant.ts';
import type {DailyPlan,TodoDaily} from './daily.ts';
import {isReminderTarget,type ReminderTarget,type TodoHermes} from './hermes.ts';

export const DAILY_CSS=`
.hwb-inbox .to-daily{display:grid;grid-template-columns:minmax(0,1fr);gap:10px;overflow-wrap:anywhere}
.hwb-inbox .to-daily .to-line{flex-wrap:wrap;row-gap:5px}
.hwb-inbox .to-daily select{flex:1 1 7em;max-width:100%;text-overflow:ellipsis}
.hwb-inbox .to-daily input[type=time]{background:var(--mist);max-width:100%}
.hwb-inbox .to-daily p{margin:0;font-size:12px}
.hwb-inbox .to-daily small{color:var(--hint)}
.hwb-inbox .to-daily pre{white-space:pre-wrap;overflow:auto;max-height:10em;font:inherit;font-size:13px;margin:0;background:var(--mist);padding:10px;border-radius:10px}
.hwb-inbox .to-daily .to-permission{display:flex;align-items:baseline;gap:5px;font-size:13px}
.hwb-inbox .to-daily input[type=checkbox]{accent-color:var(--to-accent);flex:none}
.hwb-inbox .to-daily [role=status]:empty{display:none}
@media(max-width:380px){
  .hwb-inbox .to-daily .to-line:has(>[data-daily-channel]){display:grid;grid-template-columns:auto minmax(0,1fr)}
  .hwb-inbox .to-daily label:has(>[data-daily-time]){grid-column:1/-1}
  .hwb-inbox .to-daily [data-daily-time]{flex:1}
}
`;

type Option=AiChoice|ReminderTarget;
const label=(option:Option)=>option.kind==='room'?'群聊 · '+option.label:option.kind==='chat'?'会话 · '+option.label:option.label;
function validModel(value:AiChoice){
  return value&&(value.kind==='api'||value.kind==='codex')&&/^[a-f0-9]{64}$/.test(value.key)&&
    typeof value.label==='string'&&!!value.label.trim()&&value.label.length<=256&&Object.keys(value).length===3;
}

/** An empty option is intentional. Refreshing a catalog never promotes its
 * first row to an approved destination, even when there is only one row. */
function picker<T extends Option>(select:HTMLSelectElement,caption:string,valid:(value:T)=>boolean,
                                  changed:()=>void,signal:AbortSignal){
  let request:AbortController|undefined;
  let rows=new Map<string,T>();
  const option=(text:string,key='')=>{
    const node=select.ownerDocument.createElement('option');
    node.value=key;node.textContent=text;return node;
  };
  const render=(items:T[],empty:string)=>{
    const next=new Map<string,T>();
    for(const item of items)if(valid(item)){
      if(next.has(item.key))throw Error('列表重复');
      next.set(item.key,item);
    }
    rows=next;
    select.replaceChildren(option(rows.size?'选择'+caption:empty),
      ...Array.from(rows.values(),item=>option(label(item),item.key)));
    select.disabled=!rows.size;
  };
  const clear=(saved?:T)=>{
    request?.abort();request=undefined;
    render(saved?[saved]:[],'请选择'+caption);
    if(saved&&rows.has(saved.key))select.value=saved.key;
  };
  const load=async(read:(signal:AbortSignal)=>Promise<T[]>)=>{
    if(signal.aborted)return;
    request?.abort();
    const owner=request=new AbortController();
    render([],'读取中…');changed();
    try{
      const list=await read(owner.signal);
      if(!owner.signal.aborted)render(list,'没有可用的'+caption);
    }catch{
      if(!owner.signal.aborted)render([],caption+'读取失败，请重试');
    }finally{
      if(owner===request){request=undefined;changed();}
    }
  };
  signal.addEventListener('abort',()=>{request?.abort();request=undefined;rows.clear();},{once:true});
  select.onchange=changed;
  return {clear,load,selected:()=>rows.get(select.value)};
}

export class DailyPanel{
  constructor(root:HTMLElement,daily:TodoDaily,assistant:TodoAssistant,hermes:TodoHermes,signal:AbortSignal){
    if(signal.aborted)return;
    root.innerHTML=`<section class="to-daily" aria-label="每日提醒设置">
      <div class="to-line"><strong data-daily-state></strong><span class="to-spacer"></span>
        <button type="button" data-daily-stop hidden>关闭提醒</button></div>
      <div class="to-line">
        <label>每天 <input type="time" data-daily-time required step="60" aria-label="每日提醒时间"></label>
        <span>提醒到</span><select data-daily-channel aria-label="提醒方式">
          <option value="local">思源内</option><option value="hermes">Hermes</option><option value="both">思源与 Hermes</option>
        </select>
      </div>
      <div class="to-line" data-daily-outside hidden>
        <select data-daily-target aria-label="Hermes 接收会话"></select>
        <button type="button" data-daily-refresh-target>刷新会话</button>
      </div>
      <div class="to-line">内容
        <select data-daily-kind aria-label="提醒内容">
          <option value="local">本地清单</option><option value="api">清单与 API 简报</option><option value="codex">清单与 Codex 简报</option>
        </select>
      </div>
      <div class="to-line" data-daily-ai hidden>
        <select data-daily-model aria-label="简报模型"></select>
        <button type="button" data-daily-refresh-model>刷新模型</button>
      </div>
      <div data-daily-subscription hidden></div>
      <p>列出已逾期、今天截止和今天计划的未完成任务，最多 24 条。使用你的收集范围，不受当前工作区和筛选影响。</p>
      <p data-daily-privacy hidden></p>
      <label class="to-permission" data-daily-approval hidden>
        <input type="checkbox" data-daily-consent><span data-daily-recipient></span>
      </label>
      <div class="to-line">
        <button type="button" data-daily-preview>本地预览</button>
        <span class="to-spacer"></span><button class="to-primary" type="button" data-daily-save disabled>保存提醒</button>
      </div>
      <pre hidden data-daily-list aria-label="本地预览"></pre>
      <div role="status" tabindex="-1" aria-live="polite" data-daily-status></div>
      <small>仅本机，每天一次。思源运行时提醒，当天重开可补发。保存时已过提醒时间则从明天开始。无任务跳过，异常时在思源内提示。</small>
    </section>`;
    const form=root.querySelector<HTMLElement>('.to-daily')!;
    form.oninput=form.onchange=()=>{form.dataset.dailyChanged='';};
    const el=<E extends HTMLElement=HTMLElement>(name:string)=>root.querySelector<E>('[data-daily-'+name+']')!;
    const time=el<HTMLInputElement>('time'),channel=el<HTMLSelectElement>('channel'),kind=el<HTMLSelectElement>('kind');
    const consent=el<HTMLInputElement>('consent'),status=el('status'),save=el<HTMLButtonElement>('save');
    const list=el('list'),preview=el<HTMLButtonElement>('preview'),stop=el<HTMLButtonElement>('stop');
    const target=picker<ReminderTarget>(el('target'),'会话',isReminderTarget,changed,signal);
    const model=picker<AiChoice>(el('model'),'模型',validModel,changed,signal);
    let approved:string|undefined;
    function plan():DailyPlan|undefined{
      const mode=channel.value;
      if(!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time.value)||(mode!=='local'&&mode!=='both'&&mode!=='hermes'))return;
      const out:DailyPlan={time:time.value,channel:mode};
      if(mode!=='local'){
        const recipient=target.selected();
        if(!recipient)return;
        out.target=recipient;
      }
      if(kind.value!=='local'){
        const choice=model.selected();
        if(!choice||choice.kind!==kind.value)return;
        out.model=choice;
      }
      return out;
    }
    function changed(){
      if(signal.aborted)return;
      status.textContent='';
      const external=channel.value!=='local',ai=kind.value!=='local';
      el('outside').hidden=!external;el('ai').hidden=!ai;
      el('approval').hidden=el('privacy').hidden=!external&&!ai;
      el('privacy').textContent=!external&&!ai?'':[
        '只发送任务名称、计划或截止时间和重要标记，不含笔记正文。',
        ai?'所选模型将据此生成简报，可能产生用量。':'',
        external?'Hermes 会话成员可见清单'+(ai?'和简报':'')+'。普通消息可能触发机器人回复并产生用量。':'',
      ].join('');
      const recipients=[ai&&model.selected(),external&&target.selected()].map(v=>v?label(v):'').filter(Boolean);
      el('recipient').textContent='我同意每天按上述范围发送'+(recipients.length?'给 '+recipients.join('、'):'');
      const valid=!!plan();
      approved=undefined;consent.checked=false;consent.disabled=!valid;
      save.disabled=!valid||external||ai;
    }
    const loadTarget=()=>target.load(s=>hermes.catalog(s));
    const subscription=new CodexConnection(el('subscription'),assistant,()=>loadModel(),
      busy=>{el<HTMLButtonElement>('refresh-model').disabled=busy;});
    signal.addEventListener('abort',()=>subscription.hide(),{once:true});
    const loadModel=()=>{
      subscription.hide();
      const route=kind.value;
      if(route==='api'||route==='codex')void model.load(async s=>{
        const choices=await assistant.catalog(route,s);
        if(!s.aborted&&route==='codex'&&!choices.length)subscription.show();
        return choices;
      });
    };
    channel.onchange=()=>{
      if(channel.value==='local')target.clear();
      else if(!target.selected())void loadTarget();
      changed();
    };
    kind.onchange=()=>{
      subscription.hide();
      if(kind.value==='local')model.clear();else loadModel();
      changed();
    };
    el('refresh-target').onclick=()=>{if(channel.value!=='local')void loadTarget();};
    el('refresh-model').onclick=loadModel;
    time.onchange=time.oninput=changed;
    consent.onchange=()=>{
      approved=consent.checked?JSON.stringify(plan()):undefined;
      save.disabled=!approved;
    };
    const reset=()=>{
      delete form.dataset.dailyChanged;
      const saved=daily.current(),active=saved.plan;
      el('state').textContent=active?'已开启 · 每天 '+active.time:'尚未开启';
      stop.hidden=!active;
      time.value=active?.time??'09:00';
      channel.value=active?.channel??'local';kind.value=active?.model?.kind??'local';
      target.clear(active?.target);model.clear(active?.model);
      changed();
      status.textContent=saved.status??'';
    };
    const persist=(value?:DailyPlan)=>{
      try{
        daily.save(value);
        // Hiding a focused button leaves Electron routing Escape to the editor.
        const focus=root.ownerDocument.activeElement;
        reset();
        if(focus===stop || (focus===save && save.disabled))time.focus({preventScroll:true});
        if(!value)status.textContent='已关闭每日提醒。';
        else if(!status.textContent)status.textContent='已保存每日提醒。';
      }catch{status.textContent='未能保存，请核对本机存储和提醒设置。';}
    };
    save.onclick=()=>{
      const next=plan();
      if(signal.aborted||!next)return;
      if((next.target||next.model)&&(!consent.checked||approved!==JSON.stringify(next))){
        changed();status.textContent='提醒设置已变化，请重新确认。';return;
      }
      persist(next);
    };
    stop.onclick=()=>{if(!signal.aborted&&!stop.hidden)persist();};
    preview.onclick=async()=>{
      if(signal.aborted||preview.disabled)return;
      if(!list.hidden){list.hidden=true;list.textContent='';preview.textContent='本地预览';return;}
      status.textContent='正在读取本机任务…';
      if(root.ownerDocument.activeElement===preview)status.focus({preventScroll:true});
      preview.disabled=true;
      try{
        const text=await daily.preview();
        if(signal.aborted)return;
        list.textContent=text;list.hidden=false;
        preview.textContent='收起预览';status.textContent='仅预览本地清单，未调用模型或发送消息。';
      }catch{if(!signal.aborted)status.textContent='无法预览，请核对任务收集范围。';}
      finally{
        if(!signal.aborted){
          preview.disabled=false;
          if(root.ownerDocument.activeElement===status)preview.focus({preventScroll:true});
        }
      }
    };
    reset();
  }
}
