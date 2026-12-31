'use strict';
// Runs in a sandboxed, offline renderer. Only user events are returned to
// the main process. Never interpolate model output in HTML or a window URL.
module.exports=function surface(crop){
  const queue=[];
  let waiter,locked=false,closePicker;
  window.nextAction=()=>queue.length?Promise.resolve(queue.shift()):new Promise(resolve=>{waiter=resolve});
  const send=action=>{
    if(waiter){const resolve=waiter;waiter=null;resolve(action)}
    else if(!queue.length)queue.push(action);
  };
  const root=document.body;
  function add(tag,text='',parent=root,cls=''){
    const el=document.createElement(tag);
    el.className=cls;el.textContent=text;parent.appendChild(el);
    return el;
  }
  function cancel(){if(!locked)send({type:'cancel'})}
  const style=add('style',`
    :root{color-scheme:light;--bg:#fffcfd;--ink:#302f37;--line:#e9e4e8;--light:#f6f3f6;--muted:#746f77;--accent:#d6543d}
    @media(prefers-color-scheme:dark){:root{color-scheme:dark;--bg:#29282c;--ink:#f3edf1;--line:#45444b;--light:#38373b;--muted:#c8c1c9;--accent:#e57d68}}
    *{box-sizing:border-box}body{margin:0;color:var(--ink);font:14px/1.55 "Segoe UI","Microsoft YaHei",sans-serif;accent-color:var(--accent);background:var(--bg);display:flex;flex-direction:column;height:100vh;overflow:hidden}
    .crop{cursor:crosshair;background:#0001;user-select:none}.guide{background:#2a272cee;color:white;position:absolute;top:15px;left:50%;padding:6px 14px;transform:translateX(-50%);border-radius:9px}
    .rect{position:absolute;border:2px solid #ff8169;box-shadow:0 0 0 250vmax #0004;pointer-events:none}
    header,footer,.line,.receipt{display:flex;align-items:center;gap:9px}header{padding:11px 14px 4px}footer{padding:8px 14px}
    h1{font-size:16px;margin:0;flex:1}p{font-size:12px;margin:0 14px 8px;color:var(--muted);overflow-wrap:anywhere}
    main{overflow:auto;padding:0 14px;min-height:0;flex:1}article{border-top:1px solid var(--line);padding:12px 0 8px}
    input,textarea,select,button{min-width:0;color:inherit;font:inherit;background:var(--light);border:1px solid transparent;border-radius:7px;padding:5px}
    input::placeholder,textarea::placeholder{color:var(--muted);opacity:1}
    :focus-visible{outline:2px solid var(--accent)}input[type=checkbox]{width:17px;height:17px;flex:none;margin:0}input[type=text]{flex:1}
    section{display:flex;gap:10px;margin:6px 0 0 26px;color:var(--muted);font-size:12px}section label{flex:1;min-width:0}
    section input,select,textarea{display:block;width:100%;color:var(--ink);font-size:13px;line-height:19px}textarea{resize:vertical}
    .tag{display:flex;align-items:center;gap:7px;width:100%;color:var(--ink);font-size:13px;line-height:19px;text-align:left;padding:5px 8px}
    .tag::before{content:'';width:10px;height:10px;flex:none;background:var(--tag-color,transparent);border-radius:50%;box-shadow:inset 0 0 0 1px #80808050}
    .tag span{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .tag[aria-haspopup]::after{content:'';width:5px;height:5px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:rotate(45deg);margin:-3px 2px 0 0}
    .tag[aria-invalid=true]{border-color:var(--accent)}
    dialog{width:min(320px,calc(100vw - 24px));max-height:calc(100vh - 24px);padding:0;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 40px #0003}
    dialog[open]{display:flex;flex-direction:column}dialog::backdrop{background:#14121855}dialog h2{font-size:15px;margin:0;flex:1}
    dialog input{margin:6px 14px;padding:6px 9px}.tags{overflow:auto;min-height:0;max-height:232px;padding:4px 14px}
    .tags button{background:transparent;padding:7px 8px}.tags button:hover,.tags [aria-pressed=true]{background:var(--light)}
    .tags [aria-pressed=true]::after{content:'✓';color:var(--accent)}dialog footer{border-top:1px solid var(--line)}
    button{cursor:pointer;padding:4px 10px}button:hover{opacity:.8}button:disabled,article.off section{opacity:.55}button.ok{color:white;background:#d95741;font-weight:600}
    .close{background:transparent;font-size:19px;line-height:22px}.grow{flex:1;min-width:0}.evidence{margin:5px 0 0 26px;font-size:12px;color:var(--muted);overflow-wrap:anywhere}
    summary{cursor:pointer}.receipt{padding:12px 0;border-top:1px solid var(--line)}.receipt span,.receipt small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .receipt small{white-space:normal;overflow-wrap:anywhere}.receipt button{max-width:48%}.receipt button[aria-disabled]{cursor:wait}
    .receipt small,footer .grow{color:var(--muted);font-size:12px}
  `,document.head);
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.repeat)return;
    if(e.key==='Escape'){e.preventDefault();if(closePicker)closePicker();else cancel()}
  });
  if(crop){
    root.className='crop';
    const guide=add('div','拖动框选要处理的区域　',root,'guide');
    add('button','取消 Esc',guide).onclick=cancel;
    const box=add('div','',root,'rect');
    box.hidden=true;
    let start;
    root.onpointerdown=e=>{
      if(e.target.closest('button')||e.button!==0||start||locked)return;
      root.setPointerCapture(e.pointerId);
      start=[e.clientX,e.clientY];guide.hidden=true;
    };
    function area(e){
      const x=Math.min(innerWidth,Math.max(0,e.clientX)),y=Math.min(innerHeight,Math.max(0,e.clientY));
      return {x:Math.min(start[0],x),y:Math.min(start[1],y),width:Math.abs(x-start[0]),height:Math.abs(y-start[1])};
    }
    root.onpointermove=e=>{
      if(!start)return;
      box.hidden=false;
      for(const [name,value] of Object.entries(area(e)))box.style[name]=value+'px';
    };
    root.onpointercancel=cancel;
    root.onpointerup=e=>{
      if(!start)return;
      const rect=area(e);start=null;
      if(rect.width<8||rect.height<8){box.hidden=true;guide.hidden=false;return}
      locked=true;send({type:'crop',rect});
    };
    return;
  }
  const header=add('header'),heading=add('h1','正在读取选区…',header);
  const close=add('button','×',header,'close');
  close.setAttribute('aria-label','取消');close.onclick=cancel;
  const status=add('p');status.setAttribute('role','status');
  const main=add('main'),footer=add('footer');
  let confirm,refreshTags,opening;
  function field(parent,type,value,label){
    const el=add('input','',parent);
    el.type=type;el.value=value||'';el.setAttribute('aria-label',label);
    return el;
  }
  function select(parent,items,label){
    const el=add('select','',add('label',label,parent));
    el.setAttribute('aria-label',label);
    for(const [id,name] of items)el.add(new Option(name,id));
    return el;
  }
  function dates(parent,day,time,dayLabel,timeLabel){
    const line=add('section','',parent);
    const date=field(add('label',dayLabel,line),'date',day,dayLabel);
    const clock=field(add('label',timeLabel,line),'time',time,timeLabel);
    date.onchange=()=>{if(!date.value)clock.value=''};
    return [date,clock];
  }
  function busy(flag){
    locked=flag;
    for(const el of document.querySelectorAll('button,input,select,textarea'))el.disabled=flag;
  }
  document.addEventListener('keydown',e=>{
    if(!e.isComposing&&!e.repeat&&e.key==='Enter'&&e.target.type==='text'&&confirm?.isConnected){
      e.preventDefault();confirm.click();
    }
  });
  window.paint=state=>{
    if(state.type==='view-result'){
      if(!opening||opening.dataset.viewTask!==state.taskId)return;
      opening.textContent=state.failed?'暂时无法查看，请重试':'查看任务';
      for(const el of main.querySelectorAll('[data-view-task]'))el.removeAttribute('aria-disabled');
      opening=null;
      return;
    }
    if(state.type==='invalid'||state.type==='tags'){
      busy(false);status.textContent=state.message;
      refreshTags(state);
      return;
    }
    closePicker?.();opening=null;
    heading.textContent=state.title;status.textContent=state.message||'';
    busy(false);main.replaceChildren();footer.replaceChildren();confirm=null;refreshTags=null;
    if(state.type==='result'){
      close.setAttribute('aria-label','关闭');
      for(const receipt of state.receipts||[]){
        const line=add('div','',main,'receipt'),text=add('div','',line,'grow');
        add('span',receipt.title,text).title=receipt.title;
        add('small',receipt.destination,text).title=receipt.destination;
        const view=add('button','查看任务',line);
        view.dataset.viewTask=receipt.id;
        view.setAttribute('aria-live','polite');
        view.onclick=()=>{
          if(opening)return;
          opening=view;view.textContent='查看中…';
          for(const el of main.querySelectorAll('[data-view-task]'))el.setAttribute('aria-disabled','true');
          send({type:'view',taskId:receipt.id});
        };
      }
      add('div','',footer,'grow');add('button','关闭',footer).onclick=cancel;
      return;
    }
    if(state.type!=='review')return;
    const projects=[['',state.unassigned],...state.projects.map(p=>[p.id,p.name+(p.group?' · '+p.group:'')])];
    let palette,managed;
    const fields=state.rows.map(row=>{
      const wrap=add('article','',main),line=add('div','',wrap,'line');
      wrap.dataset.taskCreate='';
      const pick=field(line,'checkbox','','添加此任务');pick.checked=true;
      const title=field(add('label','任务名称',line,'line grow'),'text',row.title,'任务名称');
      title.maxLength=500;title.dataset.title='';title.autocomplete='off';
      const meta=add('section','',wrap);
      const project=select(meta,projects,'所属项目'),tag=add('button','',add('label','任务标签',meta),'tag');
      project.dataset.addWork='';tag.name='category';
      tag.setAttribute('aria-label','任务标签');tag.setAttribute('aria-haspopup','dialog');
      tag.onclick=()=>openTags(tag);
      const [pd,pt]=dates(wrap,row.plannedDate,row.plannedTime,'计划日期','开始时间');
      const [dd,dt]=dates(wrap,row.dueDate,row.dueTime,'截止日期','截止时间');
      pd.name='day';pt.name='clock';dd.name='deadlineDay';dt.name='deadlineClock';
      const note=add('textarea','',add('label','备注',add('section','',wrap)));
      note.setAttribute('aria-label','备注');note.name='note';note.maxLength=500;note.rows=2;note.placeholder='选填，仅显示在工作台';
      const details=add('details','',wrap,'evidence');
      add('summary','核对原文',details);add('div',row.evidence,details);
      pick.onchange=()=>{wrap.classList.toggle('off',!pick.checked);count()};
      title.oninput=()=>count();
      return {pick,title,tag,read:()=>({id:row.id,approved:pick.checked,title:title.value.trim(),projectId:project.value||null,
        category:tag.value,note:note.value.trim(),plannedDate:pd.value||null,plannedTime:pt.value||null,dueDate:dd.value||null,dueTime:dt.value||null})};
    });
    const counter=add('div','',footer,'grow');
    add('button','取消',footer).onclick=cancel;
    confirm=add('button','添加',footer,'ok');
    function count(){
      const rows=fields.filter(f=>f.pick.checked);
      confirm.disabled=!rows.length||rows.some(f=>!f.title.value.trim()||f.tag.hasAttribute('aria-invalid'));
      counter.textContent='已选 '+rows.length+' 项';
    }
    function paintTag(button,name){
      button.value=name;
      const text=name?'#'+name:'无标签';
      button.title=text;button.replaceChildren();add('span',text,button);
      const color=palette.get(name);
      if(/^#[0-9a-f]{6}$/i.test(color))button.style.setProperty('--tag-color',color);
      else button.style.removeProperty('--tag-color');
    }
    // Build only the active list, even when reviewing many tasks.
    function openTags(tag){
      if(locked||closePicker)return;
      const picker=add('dialog');
      picker.setAttribute('aria-label','选择任务标签');
      const head=add('header','',picker);
      add('h2','选择任务标签',head);
      const dismiss=add('button','×',head,'close');
      dismiss.setAttribute('aria-label','关闭标签选择');
      const search=field(picker,'search','','搜索标签');
      search.placeholder='搜索标签';search.autocomplete='off';
      const list=add('div','',picker,'tags'),actions=add('footer','',picker);
      function done(){
        picker.remove();closePicker=null;tag.focus({preventScroll:true});
      }
      function choose(name){
        tag.removeAttribute('aria-invalid');paintTag(tag,name);done();count();
      }
      function render(){
        const query=search.value.trim().replace(/^#/,'').normalize('NFC').toLowerCase();
        list.replaceChildren();
        for(const name of palette.keys()){
          if(!name.toLowerCase().includes(query))continue;
          const button=add('button','',list,'tag');
          paintTag(button,name);
          button.setAttribute('aria-pressed',String(name===tag.value));
          button.onclick=()=>choose(name);
        }
        if(!list.childElementCount)add('p',query?'没有匹配的标签':'暂无标签',list);
        list.scrollTop=0;
      }
      closePicker=done;dismiss.onclick=done;
      picker.oncancel=e=>{e.preventDefault();done()};
      add('button','无标签',actions).onclick=()=>choose('');
      if(state.canManageTags){
        add('div','',actions,'grow');
        const manage=add('button','管理标签…',actions);
        manage.dataset.manageTags='';
        manage.onclick=()=>{
          done();managed=tag;busy(true);status.textContent='正在管理标签…';
          send({type:'manageTags'});
        };
      }
      search.oninput=render;
      search.onkeydown=e=>{
        if(e.isComposing||e.keyCode===229)return;
        if(e.key==='ArrowDown'){e.preventDefault();list.querySelector('button')?.focus()}
        if(e.key==='Enter'&&list.childElementCount===1){e.preventDefault();list.querySelector('button')?.click()}
      };
      render();
      if(picker.showModal)picker.showModal();else picker.open=true;
      search.focus();
    }
    refreshTags=update=>{
      if(update.tags){
        palette=new Map(update.tags.map((name,i)=>[name,update.tagColors?.[i]]));
        for(const {tag} of fields){
          if(!tag.hasAttribute('aria-invalid')&&(!tag.value||palette.has(tag.value)))paintTag(tag,tag.value);
          else{
            paintTag(tag,'');tag.textContent='请重新选择';tag.removeAttribute('title');
            tag.setAttribute('aria-invalid','true');
            status.textContent='标签已变更，请重新选择任务标签。';
          }
        }
      }
      count();
      managed?.focus({preventScroll:true});managed=null;
    };
    confirm.onclick=()=>{
      if(locked||confirm.disabled)return;
      const bad=[...main.querySelectorAll('article:not(.off) input')].find(el=>!el.validity.valid);
      if(bad){bad.reportValidity();return}
      busy(true);status.textContent='正在核对并添加…';
      send({type:'confirm',rows:fields.map(f=>f.read())});
    };
    refreshTags(state);
  };
};
