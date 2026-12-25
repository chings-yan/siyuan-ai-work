import type { HermesBotRoomPort } from './hermes-bot-room-panel.ts';
import { validBotRoomText, type BotRoomChoice, type BotRoomDetail, type BotRoomEvent, type BotRoomMember, type BotRoomTarget,
  type RoomControl, type RoomSkill } from './hermes-bot-rooms.ts';

type Composer = {
  field:HTMLTextAreaElement; submit:HTMLButtonElement; hint:HTMLElement; destination:HTMLElement;
  port:HermesBotRoomPort; room:BotRoomChoice; detail:BotRoomDetail;
  current:()=>boolean; reopen:(notice?:string)=>void;
  post:(text:string,targets?:BotRoomTarget[])=>void;
};
type Row = {title:string;description:string;token:string;group:string};
const target = ({id,handle,profile}:BotRoomMember):BotRoomTarget=>({id,handle,profile});
const reserved = new Set(['all','everyone']);
const handlePattern = /@([a-z0-9][a-z0-9._:-]*)/ig;

// A slash is special only in command position. Preserve paths, pasted
// documents, inline fractions and the user's ordinary multiline drafts.
function command(text:string){
  const head=/^\s*((?:@[a-z0-9][a-z0-9._:-]*\s+)*)\/([\p{L}\p{N}_-]*)(?=\s|$)/iu.exec(text);
  if(!head)return;
  return {prefix:head[1],name:head[2].toLowerCase(),arg:text.slice(head[0].length).trimStart()};
}
function memberAtCaret(field:HTMLTextAreaElement){
  const end=field.selectionStart;
  if(end!==field.selectionEnd)return;
  const match=/(?:^|[^\w@.])@([^\s@/，。！？、；：<>]{0,128})$/u.exec(field.value.slice(Math.max(0,end-132),end));
  if(!match)return;
  const tail=/^[\w.:-]*/.exec(field.value.slice(end,end+128))![0];
  return {query:match[1].toLowerCase(),start:end-match[1].length-1,end:end+tail.length};
}
function selection(value:string,members:BotRoomMember[],byHandle:ReadonlyMap<string,BotRoomMember>){
  if(!value.includes('@'))return {};
  const handles=new Set<string>();
  for(const match of value.matchAll(handlePattern)){
    const name=match[1].toLowerCase();
    if(reserved.has(name))return {targets:members.map(target)};
    if(byHandle.has(name))handles.add(name);
    else if(!match.index || /\s/.test(value[match.index-1]))return {error:'群里没有 @'+match[1]+'，请从名单中重新选择。'};
  }
  if(/(?:^|\s)@(?:[\p{Script=Han}]|\s|$)/u.test(value))return {error:'请用 @ 从名单中选择成员。'};
  const targets=members.filter(m=>handles.has(m.handle.toLowerCase())).map(target);
  return targets.length?{targets}:{};
}
function actions(detail:BotRoomDetail){
  const rows:Row[]=[];
  const add=(token:string,title:string,description:string)=>rows.push({group:'群聊',token,title,description});
  add('/members','点名成员','搜索本群成员或全体成员');
  add('/skills','浏览技能','查看当前 Hermes 档案的技能');
  if(detail.controls?.stop)add('/stop','停止讨论','停止本群正在进行的任务');
  if(detail.controls?.resume)add('/continue','继续讨论','为暂停的讨论再开放一轮');
  add('/refresh','刷新群聊','更新消息、成员和讨论状态');
  add('/help','输入帮助','查看点名和使用技能的方法');
  return rows;
}

let menuId=0;
export function mountRoomCommands(options:Composer){
  const {field,submit,hint,destination,port,room,detail,current,post,reopen}=options;
  const doc=field.ownerDocument, members=detail.room.members;
  const box=field.closest('label')!;
  const byHandle=new Map(members.map(m=>[m.handle.toLowerCase(),m]));
  const footer=doc.createElement('div');footer.className='sac-room-tools';
  const button=(label:string,title:string,click:()=>void)=>{
    const b=doc.createElement('button');b.type='button';b.textContent=label;b.title=title;b.setAttribute('aria-label',title);
    b.onclick=()=>{if(current()&&!busy)click();};return b;
  };
  const menu=doc.createElement('div');menu.id='sac-room-suggest-'+(++menuId);menu.hidden=true;
  menu.className='sac-room-menu';menu.setAttribute('role','listbox');
  field.placeholder='输入消息，@ 点名，/ 使用群操作或技能';
  field.setAttribute('aria-autocomplete','list');field.setAttribute('aria-controls',menu.id);
  hint.setAttribute('role','status');
  const reply=doc.createElement('section');reply.hidden=true;reply.className='sac-room-result';
  let busy=false,composing=false,active=0,rows:Row[]=[],choose:(row:Row)=>void=()=>{};
  let catalog:{key:string;skills?:RoomSkill[];error?:string}|undefined;
  let dismissed=false,restore:{draft:string;value:string;cursor:number}|undefined;
  const live=()=>current()&&field.isConnected;
  const describe=(e:unknown)=>e instanceof Error?e.message:'暂时无法访问 Hermes，请刷新后再试。';
  function hide(){
    menu.hidden=true;menu.replaceChildren();rows=[];active=0;choose=()=>{};
    field.removeAttribute('aria-activedescendant');field.setAttribute('aria-expanded','false');
  }
  function edit(text:string,start=0,end=field.value.length,caret=start+text.length){
    if(busy||!live())return;
    if(field.value.length-end+start+text.length>field.maxLength){hint.textContent='草稿太长，请先缩短。';return;}
    field.setRangeText(text,start,end,'end');field.setSelectionRange(caret,caret);
    field.focus({preventScroll:true});field.dispatchEvent(new doc.defaultView!.Event('input',{bubbles:true}));
  }
  function highlight(next:number){
    if(!rows.length)return;
    menu.querySelector('[aria-selected=true]')?.setAttribute('aria-selected','false');
    active=(next+rows.length)%rows.length;
    const item=menu.querySelector<HTMLElement>('[data-choice="'+active+'"]')!;
    item.setAttribute('aria-selected','true');field.setAttribute('aria-activedescendant',item.id);
    if(active===0)menu.scrollTop=0;
    else if(item.offsetTop<menu.scrollTop)menu.scrollTop=item.offsetTop;
    else if(item.offsetTop+item.offsetHeight>menu.scrollTop+menu.clientHeight)
      menu.scrollTop=item.offsetTop+item.offsetHeight-menu.clientHeight;
  }
  function show(label:string,items:Row[],pick:(row:Row)=>void,status=''){
    const selected=rows[active]?.token;
    hide();rows=items;choose=pick;
    const fragment=doc.createDocumentFragment();
    let group='';
    items.forEach((row,i)=>{
      if(row.group!==group){
        group=row.group;const heading=doc.createElement('small');heading.textContent=group;fragment.append(heading);
      }
      const item=doc.createElement('div');item.setAttribute('role','option');item.id=menu.id+'-'+i;
      item.dataset.choice=String(i);item.dataset.token=row.token;
      const title=doc.createElement('strong'),desc=doc.createElement('span');
      title.textContent=row.title;
      desc.textContent=row.group==='群聊'?row.token:row.description;
      item.className=row.group==='群聊'||row.group==='点名成员'?'sac-room-shortcut':'sac-room-skill';
      item.title=row.title+' · '+row.description;
      item.append(title,desc);item.setAttribute('aria-selected','false');
      item.onclick=()=>{if(live()&&!busy)pick(row);};fragment.append(item);
    });
    if(status){const note=doc.createElement('small');note.textContent=status;fragment.append(note);}
    menu.setAttribute('aria-label',label);menu.append(fragment);menu.hidden=false;
    field.setAttribute('aria-expanded','true');menu.scrollTop=0;
    const next=items.findIndex(row=>row.token===selected);
    highlight(next<0?0:next);
  }
  function load(member:BotRoomMember|undefined){
    const key=member?.id??'';
    if(catalog?.key===key)return catalog;
    const request:NonNullable<typeof catalog>={key};
    catalog=request;
    if(!port.skills||!port.skill){request.error='当前连接不支持技能，请更新配套 Bridge。';return request;}
    if(member?.target?.kind==='peer'){request.error='远端成员的技能目录只在对方设备上可用。';return request;}
    void port.skills(room,member?target(member):null,live).then(
      skills=>{request.skills=skills;},err=>{request.error=describe(err);}
    ).then(()=>{if(live()&&request===catalog&&!busy&&!composing)update();});
    return request;
  }
  function mention(){
    const cursor=field.selectionStart;
    const prefix=cursor&&!/\s/.test(field.value[cursor-1])?' @':'@';
    edit(prefix,cursor,field.selectionEnd);
  }
  function slash(){
    if(catalog?.error)catalog=undefined;
    const draft=field.value,cursor=field.selectionStart;
    const parsed=command(draft);
    if(parsed){
      const pos=draft.indexOf('/')+1+parsed.name.length;
      field.focus();field.setSelectionRange(pos,pos);dismissed=false;update();return;
    }
    const prefix=/^\s*(?:@[a-z0-9][a-z0-9._:-]*\s+)*/i.exec(field.value)![0];
    const rest=field.value.slice(prefix.length);
    edit(prefix+'/'+(rest?' '+rest:''),0,field.value.length,prefix.length+1);
    if(draft&&field.value!==draft)restore={draft,value:field.value,cursor};
  }
  const at=button('@','点名群成员',mention),slashButton=button('/','群聊操作和 Hermes 技能',slash);
  footer.append(at,slashButton,submit);
  box.before(reply,menu);hint.after(footer);
  menu.onmousedown=e=>e.preventDefault();

  function update(){
    if(busy||composing)return;
    const text=field.value,cmd=command(text),address=memberAtCaret(field);
    const valid=Boolean(validBotRoomText(text));
    submit.disabled=!valid;
    submit.textContent='发送消息';
    hint.textContent=!valid&&text.trim()?'请检查字符编码，并将消息缩短至 64 KiB 以内。':'';
    let run=()=>{};
    const setAction=(label:string,help:string,action?:()=>void)=>{
      submit.textContent=label;submit.disabled=!action||!valid;hint.textContent=help;
      if(action)run=action;
    };
    let palette=false;
    let heading='发送到“'+detail.room.name+'”';
    if(!cmd){
      const {targets,error}=selection(text,members,byHandle);
      if(error)setAction('发送消息',address&&!dismissed?'':error);
      else if(valid){
        const names=targets?.slice(0,2).map(m=>byHandle.get(m.handle.toLowerCase())!.name).join('、');
        const suffix=targets&&targets.length>2?'等 '+targets.length+' 位成员':'';
        setAction('发送消息',targets?'点名 '+names+suffix+' · 群内可见':'',()=>post(text,targets));
      }
    }else{
      heading='群聊操作与 Hermes 技能';
      const controls=actions(detail);
      const {prefix,name,arg}=cmd;
      const handles=prefix.trim().toLowerCase().split(/\s+/);
      const member=prefix?byHandle.get(handles[0].slice(1)):undefined;
      const verb=controls.find(row=>row.token==='/'+name);
      const invalidTarget=prefix&&(!member||handles.length!==1);
      const browsing=name==='skills';
      const cur=field.selectionStart;
      const inName=cur<=text.indexOf('/')+name.length+1;
      const selected=member?'@'+member.handle:'本人 · '+room.ref.profile;
      const visible=!dismissed&&!address&&field.selectionEnd===cur&&(inName||browsing);
      if(invalidTarget)setAction('选择成员','一次只能请一名本群成员使用技能。');
      else if(verb&&!browsing){
        if(prefix||arg)setAction(verb.title,'群聊操作请单独输入，不带成员和正文。');
        else if(name==='refresh')setAction('刷新群聊','更新本群的消息和状态。',()=>{edit('');reopen();});
        else if(name==='members')setAction('选择成员','选择要点名的群成员。',()=>edit('@'));
        else if(name==='help')setAction('查看帮助','',help);
        else if(port.control){
          const control:RoomControl=name==='stop'?{action:'stop'}:{action:'continue',...detail.controls!.resume!};
          setAction(verb.title,name==='stop'?'将停止本群所有正在进行的任务。':'将继续本群最近暂停的讨论。',()=>void perform(control));
        }
      }else if((name==='stop'||name==='continue')&&!arg&&!prefix){
        setAction('刷新状态','当前没有可'+(name==='stop'?'停止':'继续')+'的讨论。',()=>{edit('');reopen();});
      }else setAction('选择技能','');
      if(field.isConnected&&!invalidTarget&&(visible||(!verb&&name!=='stop'&&name!=='continue'&&name))){
        const catalog=load(member);
        const {skills,error}=catalog;
        const found=skills?.find(row=>row.name===name);
        if(found){
          heading=member?'请 '+member.name+' 使用技能':'Hermes 新会话 · 不发到群里';
          if(/^\s*\//.test(arg))setAction('选择技能','每次运行一个技能，请在技能名后输入任务。');
          else setAction(member?'预览群消息':'运行技能',member?
            '先生成可编辑的群消息，由你确认发送。':
            '只提交技能后的内容，结果可放入群聊草稿。',()=>void skill(member,found,arg));
        }else if(!verb&&name&&name!=='stop'&&name!=='continue'){
          setAction('选择技能',error||(skills?'没有匹配的命令，请选择技能或群操作。':'正在读取 Hermes 技能…'));
        }
        if(visible){
          palette=true;
          const query=browsing?arg.trim().toLowerCase():name;
          const matches=(r:Row)=>!query||(r.title+' '+r.description+' '+r.token).toLowerCase().includes(query);
          const rows:Row[]=!arg&&!browsing&&!member?controls.filter(matches):[];
          const list=(skills??[]).filter(s=>!query||s.name.includes(query)||s.description.toLowerCase().includes(query));
          list.sort((a,b)=>Number(b.name===query)-Number(a.name===query)||Number(b.name.startsWith(query))-Number(a.name.startsWith(query)));
          rows.push(...list.slice(0,36).map(s=>({group:'Hermes 技能 · '+selected,title:'/'+s.name,token:'/'+s.name,description:s.description})));
          const status=error||(!skills?'正在读取 Hermes 技能…':list.length>36?'继续输入，筛选 '+list.length+' 项技能':
            !skills.length?'此档案没有可用的技能。':!rows.length?'没有匹配项。':'');
          show('群聊操作和技能',rows,row=>{
            const action=controls.includes(row);
            if(row.token==='/members'&&!arg){edit('@');return;}
            if(row.token==='/help'&&!arg){help();return;}
            const next=prefix+row.token+(action&&row.token!=='/skills'&&!arg?'':' ')+(browsing?'':arg);
            edit(next);
            if(action&&row.token!=='/skills'){hide();dismissed=true;}
          },status);
        }
      }
    }
    if(address&&!dismissed){
      palette=true;
      const {query,start,end}=address;
      const matches=members.map(m=>({group:'点名成员',token:'@'+m.handle,title:m.name,description:'@'+m.handle,
        search:[m.name,m.handle,m.profile].join(' ').toLowerCase()}));
      if(members.length)matches.push({group:'点名成员',token:'@all',title:'全体成员',description:'@all',search:'全体成员 all everyone'});
      const choices=matches.filter(row=>row.search.includes(query));
      show('点名成员',choices,row=>{
        const space=/^\s/.test(text.slice(end))?'':' ';
        edit(row.token+space,start,end,start+row.token.length+1);
      },choices.length?'':'本群没有匹配的成员。');
    }
    if(destination.textContent!==heading)destination.textContent=heading;
    if(!palette)hide();
    submit.onclick=()=>{
      if(!live()||busy||composing||field.readOnly||submit.disabled||field.value!==text)return;
      hide();dismissed=true;run();
    };
  }
  function lock(message:string){
    hide();busy=true;
    field.readOnly=true;at.disabled=slashButton.disabled=submit.disabled=true;
    hint.textContent=message;
  }
  function unlock(){
    busy=false;field.readOnly=false;at.disabled=slashButton.disabled=false;
    dismissed=true;update();
  }
  async function perform(action:RoomControl){
    lock('正在核对本群讨论状态…');
    try{
      const message=await port.control!(room,action,live);
      if(!live())return;
      unlock();edit('');reopen(message);
    }catch(e){if(live()){unlock();hint.textContent=describe(e);}}
  }
  function panel(title:string,text:string,insert?:string){
    reply.replaceChildren();
    const head=doc.createElement('strong'),content=doc.createElement('p');
    head.textContent=title;content.textContent=text;content.tabIndex=0;
    const close=()=>{reply.hidden=true;reply.replaceChildren();field.focus();};
    const bar=doc.createElement('div');bar.append(head,button('关闭','关闭'+title,close));
    if(insert&&validBotRoomText(insert))bar.append(button('放入草稿','放入群消息草稿，确认后再发送',()=>{
      const draft=[field.value,insert].filter(Boolean).join('\n\n');
      if(!validBotRoomText(draft)){hint.textContent='请先缩短草稿。';return;}
      close();edit(draft);
    }));
    reply.append(bar,content);reply.hidden=false;content.focus({preventScroll:true});
  }
  function help(){
    edit('');
    panel('群聊输入帮助','@ 成员名可点名，@all 邀请全体。消息对全群可见。\n/ 查看群操作和技能。单独使用技能会新建 Hermes 会话，结果可以放入草稿。\n@成员 /技能 任务会生成一条请该成员使用技能的草稿。按发送键后才会发进群。');
  }
  async function skill(member:BotRoomMember|undefined,row:RoomSkill,instruction:string){
    lock(member?'正在核对此成员的技能…':'Hermes 正在运行 /'+row.name+'，结果也会保存在新会话。');
    try{
      const result=await port.skill!(room,{name:row.name,member:member?target(member):null,instruction},live);
      if(!live())return;
      unlock();
      if(result.kind==='member'&&member){
        const draft='@'+member.handle+' 请用「'+result.name+'」技能处理，先通过 skill_view 读取技能说明。'+(instruction?'\n'+instruction:'');
        if(!validBotRoomText(draft)){hint.textContent='任务太长，请缩短后重试。';return;}
        edit(draft);
      }else if(result.kind==='private'&&!member){
        edit('');panel('/'+row.name+' · 未发到群里',result.text,result.text);
      }
    }catch(e){if(live()){unlock();hint.textContent=describe(e);}}
  }

  field.addEventListener('input',()=>{
    if(busy||composing)return;
    restore=undefined;dismissed=false;update();
  });
  field.addEventListener('room-status',()=>{if(command(field.value))update();});
  field.addEventListener('compositionstart',()=>{composing=true;hide();});
  field.addEventListener('compositionend',()=>{composing=false;dismissed=false;update();});
  field.onblur=()=>{hide();dismissed=true;};
  field.onfocus=()=>{if(dismissed&&field.value){dismissed=false;update();}};
  field.onclick=()=>{dismissed=false;update();};
  field.onkeydown=e=>{
    if(composing||e.isComposing||e.keyCode===229){e.stopPropagation();return;}
    if(busy)return;
    if(!menu.hidden&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&!e.shiftKey){
      if(e.key==='Escape'||rows.length&&['ArrowDown','ArrowUp','Enter','Tab'].includes(e.key)){
        e.preventDefault();e.stopPropagation();
        if(e.key==='Escape'){
          if(restore&&restore.value===field.value)edit(restore.draft,0,field.value.length,restore.cursor);
          hide();dismissed=true;
        }
        else if(e.key==='ArrowDown'||e.key==='ArrowUp')highlight(active+(e.key==='ArrowDown'?1:-1));
        else if(live())choose(rows[active]);
        return;
      }
    }
    if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!command(field.value)){
      e.preventDefault();e.stopPropagation();submit.click();
    }
  };
  field.onkeyup=e=>{if(!busy&&!composing&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){dismissed=false;update();}};
  dismissed=true;update();

  // A quote is a local, cancellable edit. Its text is never a command and
  // never a source of recipients, including when Gateway parses the message.
  let closeRelay:(()=>void)|undefined;
  return function relay(event:BotRoomEvent,excerpt?:string){
    if(!live()||composing)return;
    closeRelay?.();
    if(busy||field.readOnly)return;
    const draft=field.value;
    if(command(draft)){
      hint.textContent='请先完成或移除草稿中的 / 命令，再引用消息。';
      return;
    }
    const addressed=selection(draft,members,byHandle);
    const hasAddress=!!(addressed.error||addressed.targets);
    const author=event.author.trim().replace(/\s+/g,' ')||'群消息';
    const card=doc.createElement('section'),head=doc.createElement('div'),bar=doc.createElement('div');
    card.className='sac-room-relay';card.setAttribute('aria-label','引用回复');
    const title=doc.createElement('strong');title.textContent='引用 · '+author;
    const quote=doc.createElement('textarea');
    quote.setAttribute('aria-label','引用原文，可删减');quote.rows=3;quote.value=excerpt||event.text.trim();
    const who=doc.createElement('select');
    who.setAttribute('aria-label','选择接力成员，消息对全群可见');
    const option=(label:string)=>{
      const item=doc.createElement('option');item.textContent=label;who.append(item);
    };
    option(hasAddress?'沿用草稿点名':'群内讨论 · 可选成员接力');
    // Only offer unambiguous, individually addressable members.
    const duplicates=new Set<string>();
    if(members.length!==byHandle.size)for(const member of members){
      const key=member.handle.toLowerCase();
      if(byHandle.get(key)!==member)duplicates.add(key);
    }
    const roster=hasAddress?[]:members.filter(m=>!reserved.has(m.handle.toLowerCase())&&!duplicates.has(m.handle.toLowerCase()));
    for(const member of roster)option(member.name+' · @'+member.handle);
    who.disabled=!roster.length;
    const selected=()=>roster[who.selectedIndex-1];
    const close=()=>{
      card.remove();box.hidden=footer.hidden=false;closeRelay=undefined;unlock();
    };
    const cancel=()=>{close();field.focus();};
    const action=(name:string,label:string,run:()=>void)=>{
      const control=doc.createElement('button');control.type='button';control.textContent=label;
      control.dataset.botRoomAction=name;
      control.onclick=()=>{if(card.isConnected&&live()&&!control.disabled&&!control.hidden)run();};
      return control;
    };
    function insert(withSkill:boolean){
      const member=selected();
      if(field.value!==draft||withSkill&&!member)return;
      if(!quote.value.trim()){hint.textContent='请保留要引用的原文。';quote.focus();return;}
      const attribution=('引用 '+author+'：\n> '+quote.value.trim().replace(/\n/g,'\n> ')).replace(/@/g,'＠');
      const message=(member?'@'+member.handle+' ':'')+(draft?draft+'\n\n':'')+attribution+'\n\n';
      if(!validBotRoomText(withSkill?message+'/ ':message)){
        hint.textContent='消息超过 64 KiB，请缩短引用或草稿。';quote.focus();return;
      }
      close();
      edit(message);
      if(withSkill)slash();
    }
    const skills=action('quote-skill','选用技能',()=>insert(true));
    const accept=action('insert-quote','放入草稿',()=>insert(false));
    const refresh=()=>{
      const member=selected();
      skills.hidden=!member||member.target?.kind==='peer'||!port.skills||!port.skill;
      hint.textContent=(member?'将点名 '+member.name+'，':'')+'全群可见。确认发送前可以继续编辑。';
    };
    who.onchange=refresh;
    card.onkeydown=e=>{
      if(e.key==='Escape'&&!e.isComposing){
        e.preventDefault();e.stopPropagation();
        if(card.isConnected&&live())cancel();
      }
    };
    head.append(title,action('cancel-quote','取消',cancel));
    bar.append(who,skills,accept);
    card.append(head,quote,bar);
    lock('');box.hidden=footer.hidden=true;closeRelay=close;
    hint.before(card);refresh();
    (who.disabled?quote:who).focus();
  };
}
