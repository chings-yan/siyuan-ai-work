import {todayKey} from '../todos/date.ts';
import {textModelPicker} from '../todos/text-model-picker.ts';
import type {TodoAssistant} from '../todos/assistant.ts';
import type {DiaryRef,DiaryTags} from './diary-tags.ts';
import {diaryPageSize,diaryPreviewSize,type DiaryLink,type DiaryRelated} from './diary-native.ts';

const tabs={backlinks:'反向链接',mentions:'提及',similar:'同标签'};
type Group=keyof typeof tabs;
const hints={backlinks:'思源中的真实引用',mentions:'原生提及，未建立引用',similar:'按标签查找，不创建引用'};
const fail='暂时无法读取日记设置，请稍后重试。';
export type DiaryPanelPort={service:DiaryTags;settings:(source:HTMLElement)=>void;open:(id:string)=>Promise<void>};

export function mountDiaryPanel(host:HTMLElement,port:DiaryPanelPort,ref:DiaryRef,flush:()=>Promise<boolean>,report:(message:string)=>void){
  const {service}=port,today=ref.day===todayKey();
  let tab:Group='backlinks',data:DiaryRelated={},filter='',controller:AbortController|undefined;
  let closed=false,wasBusy=false,loading=true,expanded=false;
  let lookup:AbortController|undefined,anchor:AbortController|undefined,timer:ReturnType<typeof setTimeout>|undefined;
  // Retain one cursor per visited page, never the earlier tag result sets.
  const cursors=[''];
  let next='',shown='';
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>host.querySelector<T>(selector)!;
  host.innerHTML=`<div class="diary-line">
      <strong>关联与反链</strong><span data-tag-progress role="status"></span>
      ${today?'<button type="button" data-tag-run>提炼标签</button><button type="button" data-tag-settings>设置</button>':''}
      <span role="status" data-tag-notice></span><button type="button" data-tag-refresh>刷新</button><button type="button" data-tag-fold aria-expanded="true">收起</button>
    </div><div data-tag-detail><div class="diary-line" data-native-tags></div>
    <div class="diary-line" role="group" aria-label="关联类型">${Object.entries(tabs).map(([key,label])=>'<button type="button" data-tag-tab="'+key+'">'+label+'</button>').join('')}
      <span data-tag-help></span><button type="button" data-tag-more aria-expanded="false" hidden>查看全部</button></div>
    <div class="diary-line" data-tag-tools hidden>
      <input data-tag-search type="search" placeholder="搜索文档名" aria-label="搜索关联文档名" maxlength="128" autocomplete="off">
      <button type="button" data-tag-prev>上一页</button><span data-tag-page role="status"></span><button type="button" data-tag-next>下一页</button>
    </div>
    <div class="diary-line" data-tag-anchors></div><div data-tag-list></div></div>`;
  const progress=find('[data-tag-progress]'),list=find('[data-tag-list]'),detail=find('[data-tag-detail]');
  const input=find<HTMLInputElement>('[data-tag-search]'),anchors=find('[data-tag-anchors]');
  const more=find<HTMLButtonElement>('[data-tag-more]'),prev=find<HTMLButtonElement>('[data-tag-prev]'),forward=find<HTMLButtonElement>('[data-tag-next]');
  const warn=()=>{if(!closed)progress.textContent=fail;};
  const notice=find('[data-tag-notice]'),refreshButton=find('[data-tag-refresh]');
  refreshButton.onmousedown=e=>{
    if(e.button===0&&detail.contains(host.ownerDocument.activeElement))e.preventDefault();
  };
  function markBusy(busy:boolean){
    list.setAttribute('aria-busy',String(busy));
    refreshButton.textContent=busy?'刷新中':'刷新';
  }
  // Compare just the mounted buttons, never the unpaged association index.
  // Restore the current focus at commit time, not where the request began.
  function replace(box:HTMLElement,nodes:Node[],keep=true){
    if(keep&&box.childNodes.length===nodes.length&&nodes.every((n,i)=>n.isEqualNode(box.childNodes[i])))return;
    const focus=host.ownerDocument.activeElement as HTMLElement|null;
    const index=focus&&keep?[...box.children].indexOf(focus):-1;
    const key=focus?.dataset.jump??focus?.dataset.nativeTag;
    const top=keep?box.scrollTop:0;
    box.replaceChildren(...nodes);
    box.scrollTop=top;
    if(index>=0){
      const buttons=[...box.querySelectorAll('button')];
      const same=key&&buttons.find(b=>(b.dataset.jump??b.dataset.nativeTag)===key);
      (same||buttons[Math.min(index,buttons.length-1)]||(expanded?input:find('[data-tag-tab='+tab+']'))).focus({preventScroll:true});
    }
  }
  function heading(){
    const tags=find('[data-native-tags]');
    if(data.tags)replace(tags,data.tags.map(name=>{
      const button=host.ownerDocument.createElement('button');
      button.type='button';button.dataset.nativeTag=name;button.textContent='#'+name;
      button.setAttribute('aria-pressed',String(tab==='similar'&&filter===name));
      return button;
    }));
    else if(!loading&&!tags.childElementCount)tags.textContent='当前无法读取原生标签。';
    for(const button of host.querySelectorAll<HTMLButtonElement>('[data-tag-tab]')){
      const key=button.dataset.tagTab as Group,rows=data[key];
      button.setAttribute('aria-pressed',String(tab===key));
      button.textContent=tabs[key]+(rows?' '+rows.length:'');
    }
    find('[data-tag-help]').textContent=hints[tab];
  }
  function jump(id:string,title:string){
    const button=host.ownerDocument.createElement('button');
    button.type='button';button.dataset.jump=id;button.textContent=title+'  ›';
    return button;
  }
  function locate(keep=false){
    anchor?.abort();
    if(!keep||!filter)anchors.replaceChildren();
    if(!filter||loading||detail.hidden)return;
    const task=anchor=new AbortController(),tag=filter;
    void service.anchors(ref.id,tag,task.signal).then(ids=>{
      if(task.signal.aborted)return;
      replace(anchors,ids.length?[host.ownerDocument.createTextNode('本篇定位'),
        ...ids.map((id,i)=>jump(id,'#'+tag+(ids.length>1?' · '+(i+1):'')))]:[]);
    }).catch(()=>{if(!task.signal.aborted)anchors.textContent='暂时无法定位本篇段落，请刷新重试。';});
  }
  const pageKey=()=>JSON.stringify([tab,filter,expanded,input.value.trim()]);
  const samePage=(key=pageKey())=>shown===key&&list.dataset.page===String(cursors.length);
  function show(rows?:DiaryLink[]){
    const busy=loading||!!lookup,size=expanded?diaryPageSize:diaryPreviewSize;
    const key=pageKey(),keep=samePage(key);
    const restore=keep||shown===key&&!!list.querySelector(':focus');
    const message='暂时无法读取'+tabs[tab]+'。';
    markBusy(busy);
    if(host.ownerDocument.activeElement?.matches('[data-tag-retry]')&&host.contains(host.ownerDocument.activeElement))
      refreshButton.focus({preventScroll:true});
    const retained=keep&&!rows,partial=data.partialTags;
    const warning=busy?'':(partial?'部分标签未能读取。':'')+
      (retained&&(!partial||tab!=='similar')?message:'')+(retained?'保留上次结果。':'');
    notice.innerHTML=warning?warning+'<button type="button" data-tag-retry>重试</button>':'';
    if(keep&&(!rows||busy))return;
    shown=rows?key:'';
    list.dataset.page=String(cursors.length);
    next=rows&&rows.length>size?rows[size-1].id:'';
    more.hidden=!expanded&&!rows?.length;
    more.textContent=expanded?'收起列表':next?'查看全部':'搜索';
    more.setAttribute('aria-expanded',String(expanded));
    find('[data-tag-tools]').hidden=!expanded;
    prev.disabled=busy||cursors.length===1;
    forward.disabled=busy||!next;
    find('[data-tag-page]').textContent='第 '+cursors.length+' 页';
    if(busy||!rows?.length){
      const status=host.ownerDocument.createElement('span');
      status.setAttribute('role','status');
      status.textContent=busy?'正在读取思源关联…':!rows?message:
        input.value.trim()?'没有匹配的文档。':'暂无'+tabs[tab]+'。';
      replace(list,[status],restore);
      if(!busy&&!rows&&!warning)list.insertAdjacentHTML('beforeend','<button type="button" data-tag-retry>重试</button>');
    }else replace(list,rows.slice(0,size).map(row=>jump(row.id,row.title+(row.tag?'  #'+row.tag:''))),restore);
  }
  function cancelPage(){
    clearTimeout(timer);lookup?.abort();lookup=undefined;
  }
  function page(wait=false){
    cancelPage();
    if(detail.hidden){markBusy(loading);return;}
    if(loading){show();return;}
    const search=input.value.trim(),limit=(expanded?diaryPageSize:diaryPreviewSize)+1;
    if(tab!=='similar'){
      const source=data[tab];
      if(!source){show();return;}
      if(!search){
        cursors.length=Math.min(cursors.length,Math.ceil(source.length/diaryPageSize)||1);
        const start=(cursors.length-1)*diaryPageSize;
        show(source.slice(start,start+limit));return;
      }
      // Keep only one page when filtering, including the nearest nonempty
      // page if a refresh removed the last entries.
      const term=search.toLowerCase(),rows:DiaryLink[]=[];
      let index=1;
      for(const row of source){
        if(!row.title.toLowerCase().includes(term))continue;
        if(rows.length===diaryPageSize&&index<cursors.length){rows.length=0;index++;}
        rows.push(row);
        if(rows.length===limit)break;
      }
      cursors.length=index;
      show(rows);return;
    }
    if(!data.tags){show();return;}
    const names=filter||data.tags;
    if(!names.length){cursors.length=1;show([]);return;}
    const task=lookup=new AbortController();
    show();
    const load=async()=>{
      const signal=AbortSignal.any([task.signal,AbortSignal.timeout(8000)]);
      const read=(index:number)=>service.native.forTag(ref.id,names,signal,
        {after:cursors[index-1],search,limit}).catch(()=>undefined);
      let index=cursors.length,rows=await read(index);
      // Keyset cursors are ordered. Bisect a disappearing tail rather
      // than issuing a query for every page the user previously saw.
      if(rows?.length===0&&index>1){
        let low=0,high=index;
        while(high-low>1&&!signal.aborted){
          const probe=Math.floor((low+high)/2),found=await read(probe);
          if(!found){rows=undefined;break;}
          if(found.length){low=probe;rows=found;}else high=probe;
        }
        index=low||1;
      }
      if(task.signal.aborted)return;
      if(signal.aborted)rows=undefined;
      if(rows)cursors.length=index;
      lookup=undefined;show(rows);
    };
    if(wait)timer=setTimeout(load,180);else void load();
  }
  function first(wait=false){cursors.length=1;page(wait);}
  function choose(tag:string){
    filter=tag;expanded=false;input.value='';
    heading();locate();first();
  }
  async function refresh(){
    controller?.abort();
    const task=controller=new AbortController();
    loading=true;anchor?.abort();cancelPage();show();
    const result=await service.native.related(ref.id,AbortSignal.any([task.signal,AbortSignal.timeout(12000)]),'index').catch(()=>({partialTags:true} as DiaryRelated));
    if(closed||task.signal.aborted)return;
    // A missing source cannot confirm that a tag was removed. Keep the
    // mounted page and anchors until both document and inline tags arrive.
    data=result.partialTags&&data.tags?{...result,tags:data.tags}:result;loading=false;
    if(data.partialTags&&tab==='similar'&&samePage()){show();return;}
    if(!data.partialTags&&filter&&data.tags&&!data.tags.includes(filter)){filter='';cursors.length=1;}
    heading();locate(true);page();
  }
  function sync(){
    if(closed)return;
    const busy=service.busy===ref.id;
    if(today){
      const run=find<HTMLButtonElement>('[data-tag-run]');
      run.textContent=busy?'取消提炼':!service.settings.model?'选择提炼模型':'提炼标签';
      run.title=busy?'停止当前请求':service.settings.model?'仅发送今天变化的段落给 '+service.settings.model.label:'打开今日笔记设置';
      run.disabled=!!service.busy&&!busy;
      find('[data-tag-settings]').hidden=!service.settings.model;
    }
    progress.textContent=service.status(ref.id);
    if(wasBusy&&!busy)void refresh();
    wasBusy=busy;
  }
  const stop=service.observe(sync);
  const search=()=>first(true);
  input.addEventListener('compositionend',search);
  input.oninput=e=>{if((e as InputEvent).isComposing)cancelPage();else search();};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();first();}};
  host.onclick=event=>{
    const button=(event.target as Element).closest('button');
    if(!button)return;
    const d=button.dataset;
    if(d.tagTab){tab=d.tagTab as Group;choose('');}
    if(d.nativeTag){tab='similar';choose(filter===d.nativeTag?'':d.nativeTag);}
    if(d.jump)void port.open(d.jump).catch(()=>{if(!closed&&host.contains(button))progress.textContent='无法打开原文，请刷新关联。';});
    if('tagMore' in d){
      expanded=!expanded;input.value='';first();
      if(expanded)input.focus();
    }
    if('tagPrev' in d&&cursors.length>1){cursors.pop();page();}
    if('tagNext' in d&&next){cursors.push(next);page();}
    if('tagRetry' in d){if(tab==='similar'&&data.tags&&!data.partialTags)page();else void refresh();}
    if('tagRefresh' in d)void refresh();
    if('tagFold' in d){
      detail.hidden=!detail.hidden;button.textContent=detail.hidden?'展开':'收起';
      button.setAttribute('aria-expanded',String(!detail.hidden));
      locate(true);page();
    }
    if('tagSettings' in d||'tagRun' in d&&!service.settings.model)port.settings(button);
    else if('tagRun' in d){
      if(service.busy===ref.id)service.cancel(ref.id);
      else void service.run(ref).catch(warn);
    }
  };
  sync();void refresh();
  if(today)void service.opened(ref,flush).then(sync).catch(warn);
  return {
    changed(){if(today)void service.changed(ref).catch(warn);},
    dispose(flushed:boolean){
      closed=true;stop();controller?.abort();anchor?.abort();cancelPage();data={};cursors.length=1;
      input.removeEventListener('compositionend',search);input.oninput=null;input.onkeydown=null;
      refreshButton.onmousedown=null;host.onclick=null;host.replaceChildren();
      if(today)void service.closed(ref,flushed).catch(()=>report('日记已退出，未能确认标签队列，请重新打开后核对。'));
    }
  };
}

export function mountDiarySettings(host:HTMLElement,service:DiaryTags,assistant:TodoAssistant){
  let closed=false,stop:(()=>void)|undefined;
  host.textContent='正在读取设置…';
  void service.start().then(()=>{
    if(closed)return;
    let saved=service.settings;
    const el=<T extends HTMLElement=HTMLElement>(selector:string)=>host.querySelector<T>(selector)!;
    const input=(field:string)=>el<HTMLInputElement>('[name='+field+']');
    host.innerHTML=`<form class="diary-options">
      <h3>提炼标签</h3>
      <p>仅将今天新增或修改的段落发送给所选模型。首次手动提炼会处理今天的正文。原生反链与同标签检索始终在本地运行。</p>
      <div data-diary-model></div>
      <label>提炼粒度<select name="scope"><option value="doc">整篇日记</option><option value="block">按内容块定位</option></select></label>
      <p data-scope-note></p>
      <label><input name="enabled" type="checkbox">开启自动提炼</label>
      <div data-auto-options>
        <label><input name="trigger" value="time" type="radio">每天定时处理</label>
        <input type="time" aria-label="提炼时间" name="time">
        <label><input name="trigger" value="leave" type="radio">离开日记后处理</label>
        <p>离开时先排队。应用未运行时，下次启动核对已保存的版本后补处理。</p>
      </div>
      <p data-queue-note></p>
      <div><button type="submit" data-diary-save>保存设置</button> <span role="status"></span></div>
    </form><div data-diary-jobs></div>`;
    const select=el<HTMLSelectElement>('[name=scope]'),status=el('[role=status]:not(.dx-warning)');
    const submit=el<HTMLButtonElement>('[data-diary-save]');
    let saving=false;
    const picker=textModelPicker(el('[data-diary-model]'),'提炼模型',assistant,()=>{
      status.textContent='';display();
    });
    picker.set(saved.model);
    const form=el<HTMLFormElement>('form');
    input('enabled').checked=saved.enabled;
    const timed=el<HTMLInputElement>('[value=time]'),leave=el<HTMLInputElement>('[value=leave]');
    timed.checked=saved.timed;leave.checked=!saved.timed;
    input('time').value=saved.time;select.value=saved.scope;
    function display(){
      submit.disabled=saving||input('enabled').checked&&picker.unavailable();
      el('[data-auto-options]').hidden=!input('enabled').checked;
      input('time').disabled=!timed.checked;
      el('[data-scope-note]').textContent=select.value==='block'?'标签追加到思源文档。点标签可跳到对应段落，保留原文和手动标签。':'最多追加 3 个思源文档标签，保留手动标签和正文。';
      el('[data-queue-note]').textContent=service.jobs.length&&(!input('enabled').checked||picker.selected()?.key!==saved.model?.key||select.value!==saved.scope)?
        '保存将取消旧的待处理队列，保留日记原文。':'';
    }
    form.onchange=()=>{status.textContent='';display();};display();
    form.onsubmit=event=>{
      event.preventDefault();
      if(submit.disabled)return;
      saving=true;display();status.textContent='正在保存…';
      void service.configure({enabled:input('enabled').checked,timed:timed.checked,time:input('time').value,
        leave:leave.checked,scope:select.value==='block'?'block':'doc',model:picker.unavailable()?saved.model:picker.selected()},saved).then(()=>{
        if(closed)return;
        saved=service.settings;status.textContent='设置已保存。';
      }).catch(e=>{status.textContent=e instanceof Error&&/^(请|设置)/.test(e.message)?e.message:fail;})
        .finally(()=>{saving=false;if(!closed)display();});
    };
    const jobs=el('[data-diary-jobs]');
    const paint=()=>{
      jobs.replaceChildren();
      for(const job of service.jobs){
        const line=host.ownerDocument.createElement('div');
        line.className='diary-line';line.textContent=job.day+' · '+(service.status(job.id)||'待处理');
        if(job.failed){
          for(const label of ['重试','移出队列']){
            const action=host.ownerDocument.createElement('button');action.type='button';action.textContent=label;
            action.disabled=!!service.busy;
            action.onclick=()=>void (label==='重试'?service.run(job):service.forget(job.id)).catch(()=>{status.textContent=fail;});
            line.append(action);
          }
        }
        jobs.append(line);
      }
    };
    const unwatch=service.observe(paint);paint();
    stop=()=>{unwatch();picker.dispose();};
  }).catch(()=>{if(!closed)host.textContent=fail;});
  return ()=>{closed=true;stop?.();host.replaceChildren();};
}
