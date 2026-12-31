'use strict';
const fs=require('node:fs/promises');
const {join}=require('node:path');
const {execFile}=require('node:child_process');
const {Worker}=require('node:worker_threads');
const {randomUUID}=require('node:crypto');
const surface=require('./surface.cjs');

function validCombo(key){
  return typeof key==='string'&&/^(?:Ctrl\+Alt\+(?:Shift\+)?|Ctrl\+Shift\+|Alt\+Shift\+)(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/.test(key)&&!key.endsWith('+F4');
}
function region(screen,display,rect){
  const b=display.bounds,s=display.scaleFactor;
  const {x,y,width,height}=rect;
  if(![x,y,width,height].every(Number.isFinite)||x<0||y<0||width<8||height<8||x+width>b.width||y+height>b.height)throw Error('CROP');
  const origin=screen.dipToScreenPoint({x:b.x,y:b.y});
  const r={x:origin.x+Math.round(x*s),y:origin.y+Math.round(y*s),
    width:Math.round((x+width)*s)-Math.round(x*s),height:Math.round((y+height)*s)-Math.round(y*s)};
  if(!Object.values(r).every(Number.isSafeInteger)||r.width*r.height>16000000||r.width>8192||r.height>8192)throw Error('SIZE');
  return r;
}
function corner(work,h){
  const width=Math.min(420,work.width-24),height=Math.min(h,work.height-24);
  return {x:work.x+work.width-width-12,y:work.y+work.height-height-12,width,height};
}
function journal(dir){
  const file=k=>{
    if(!/^[a-f0-9]{64}$/.test(k))throw Error('KEY');
    return join(dir,k);
  };
  async function load(k){
    try{
      const path=file(k),info=await fs.lstat(path);
      if(!info.isFile()||info.size>64||!info.size)throw Error('CLAIM');
      return await fs.readFile(path,'utf8');
    }catch(e){if(e.code==='ENOENT')return null;throw e}
  }
  async function reserve(k,v){
    if(!/^(?:[a-f0-9]{64}|[0-9]{14}-[a-z0-9]{7})$/.test(v))throw Error('VALUE');
    await fs.mkdir(dir,{recursive:true,mode:0o700});
    const out=await fs.open(file(k),'wx',0o600);
    try{await out.writeFile(v);await out.sync()}finally{await out.close()}
    if(await load(k)!==v)throw Error('RECEIPT');
  }
  return {load,reserve};
}
// Only bounded integer coordinates from the crop, never text or file names,
// reach this fixed command. Pixel bytes go directly to the pipe, without
// clipboard or temporary image files.
function grab(rect,signal){
  const {x,y,width,height}=rect;
  if(![x,y,width,height].every(Number.isSafeInteger))throw Error('CROP');
  const script=[
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Drawing",
    'Add-Type -TypeDefinition \'using System;using System.Runtime.InteropServices;public static class Dpi{[DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr mode);}\'',
    '$null=[Dpi]::SetThreadDpiAwarenessContext([IntPtr](-4))',
    '$b=[System.Drawing.Bitmap]::new('+width+','+height+')',
    '$g=[System.Drawing.Graphics]::FromImage($b)',
    '$m=[System.IO.MemoryStream]::new()',
    'try {$g.CopyFromScreen('+x+','+y+',0,0,$b.Size);$b.Save($m,[System.Drawing.Imaging.ImageFormat]::Png);$m.WriteTo([Console]::OpenStandardOutput())} finally {$m.Dispose();$g.Dispose();$b.Dispose()}'
  ].join('\n');
  return new Promise((resolve,reject)=>{
    const exe=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],
      {encoding:'buffer',windowsHide:true,maxBuffer:10*1024*1024,timeout:12000,signal},(error,bytes)=>{
        if(error||bytes.length<24||bytes.readUInt32BE(0)!==0x89504e47||
            bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height)reject(Error('CAPTURE'));
        else resolve(bytes);
      });
  });
}
function localOcr(session){
  if(!session.bytes||session.worker)return Promise.reject(Error('NO_IMAGE'));
  return new Promise((resolve,reject)=>{
    const worker=new Worker(join(__dirname,'ocr.cjs'),{workerData:session.bytes,execArgv:[]});
    session.worker=worker;
    const timer=setTimeout(()=>finish(),50000);
    const finish=value=>{
      if(session.worker!==worker)return;
      clearTimeout(timer);session.worker=null;
      void worker.terminate().catch(()=>{});
      if(value?.text)resolve({text:value.text});
      else reject(Error('OCR_FAILED'));
    };
    worker.once('message',finish);
    worker.once('error',()=>finish());worker.once('exit',()=>finish());
  });
}
const page='data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'unsafe-inline\';base-uri \'none\';form-action \'none\'"><body></body>');
function attach(electron,ownerId,key,notify,capture=grab){
  const {app,webContents,screen,BrowserWindow,globalShortcut:keys}=electron;
  const owner=webContents.fromId(ownerId);
  if(!owner||!validCombo(key))throw Error('INVALID');
  let session,closed=false;
  function destroy(win){
    if(win&&!win.isDestroyed())win.destroy();
  }
  function finish(s){
    if(!s||session!==s)return;
    session=null;s.aborter.abort();
    s.bytes=null;
    if(s.worker)void s.worker.terminate().catch(()=>{});
    s.windows.forEach(destroy);s.windows.clear();
    try{notify({type:'cancel',id:s.id})}catch{}
  }
  function makeWindow(s,bounds,crop){
    const w=new BrowserWindow({...bounds,show:false,frame:false,transparent:crop,alwaysOnTop:true,skipTaskbar:true,
      resizable:false,movable:false,hasShadow:!crop,fullscreenable:false,autoHideMenuBar:true,
      backgroundColor:crop?'#00000000':'#fffcfd',webPreferences:{nodeIntegration:false,contextIsolation:true,
        sandbox:true,webSecurity:true,devTools:false,backgroundThrottling:false,partition:'duxing-shot-sandbox'}});
    s.windows.add(w);
    w.setAlwaysOnTop(true,'screen-saver');
    w.setBounds(bounds);
    w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    w.webContents.on('will-navigate',e=>e.preventDefault());
    w.webContents.on('will-attach-webview',e=>e.preventDefault());
    w.webContents.once('render-process-gone',()=>finish(s));
    w.once('closed',()=>{if(s.windows.delete(w))finish(s)});
    return w;
  }
  async function init(w,crop){
    await w.loadURL(page);
    await w.webContents.executeJavaScript('('+surface.toString()+')('+crop+')');
  }
  function paint(s,state){
    const w=s.popup;
    if(!w||w.isDestroyed())return;
    if(state.type!=='invalid'&&state.type!=='tags'&&state.type!=='view-result'){
      const height=state.type==='review'?Math.min(670,138+state.rows.length*344):
        state.type==='result'?Math.min(480,152+(state.receipts?.length||0)*68):112;
      w.setBounds(corner(s.display.workArea,height));
      if(state.type==='review'||state.type==='result')s.bytes=null;
    }
    void w.webContents.executeJavaScript('window.paint('+JSON.stringify(state)+')').catch(()=>finish(s));
  }
  function focusOwner(){
    const host=owner.getOwnerBrowserWindow?.();
    if(host&&!host.isDestroyed()){host.show();host.focus()}
  }
  async function listen(s,w,display){
    try{
      while(session===s&&s.windows.has(w)){
        const action=await w.webContents.executeJavaScript('window.nextAction()');
        if(session!==s||!s.windows.has(w))return;
        if(action?.type==='cancel')return finish(s);
        if(action?.type==='crop'&&s.phase==='crop')return void select(s,display,action.rect);
        if(action?.type==='confirm'&&s.phase==='review'&&w===s.popup){
          s.phase='writing';
          notify({type:'confirm',id:s.id,rows:action.rows});
        }
        if(action?.type==='manageTags'&&s.phase==='review'&&s.canManageTags&&w===s.popup){
          // Keep the review renderer alive. Only the owner opens the shared tag manager.
          s.phase='managing';w.hide();focusOwner();
          notify({type:'manageTags',id:s.id});
        }
        if(action?.type==='view'&&s.phase==='result'&&w===s.popup&&s.receipts?.has(action.taskId)){
          focusOwner();
          notify({type:'view',id:s.id,taskId:action.taskId});
        }
      }
    }catch{if(s.windows.has(w))finish(s)}
  }
  async function select(s,display,rect){
    s.phase='capture';s.display=display;
    const windows=[...s.windows];s.windows.clear();
    for(const w of windows){w.hide();destroy(w)}
    try{
      let failure=false;
      try{
        const selected=region(screen,display,rect);
        await new Promise(resolve=>setTimeout(resolve,70));
        if(session!==s)return;
        s.bytes=await capture(selected,s.aborter.signal);
      }catch{failure=true}
      if(session!==s)return;
      const w=s.popup=makeWindow(s,corner(display.workArea,112),false);
      await init(w,false);
      if(session!==s)return;
      w.show();void listen(s,w,display);
      if(failure){
        s.phase='result';
        paint(s,{type:'result',title:'无法读取选区',message:'请缩小选区，确认屏幕权限和 Windows PowerShell 可用。'});
        return;
      }
      s.phase='analyze';
      notify({type:'capture',id:s.id,png:s.bytes.toString('base64')});
    }catch{finish(s)}
  }
  async function start(){
    // Leave verified receipts accessible until dismissal or the next capture.
    if(session?.phase==='result')finish(session);
    if(session||closed)return;
    const s=session={id:randomUUID(),windows:new Set(),phase:'crop',aborter:new AbortController()};
    try{
      const displays=screen.getAllDisplays(),focus=screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      if(!displays.length)throw Error('DISPLAY');
      await Promise.all(displays.map(async d=>{
        const w=makeWindow(s,d.bounds,true);
        await init(w,true);
        if(session!==s||s.phase!=='crop')return;
        w.showInactive();void listen(s,w,d);
        if(d.id===focus.id)w.focus();
      }));
    }catch{
      if(session===s)try{notify({type:'failed',id:s.id})}finally{finish(s)}
    }
  }
  function onNavigation(_,url,same,main){if(main&&!same)close()}
  function close(){
    if(closed)return;
    closed=true;
    keys.unregister(key);
    owner.off('destroyed',close);owner.off('did-start-navigation',onNavigation);owner.off('render-process-gone',close);
    app.off('before-quit',close);app.off('will-quit',close);
    screen?.off?.('display-metrics-changed',displayChanged);screen?.off?.('display-removed',displayChanged);
    finish(session);
  }
  function displayChanged(){if(session?.phase==='crop'||session?.phase==='capture')finish(session)}
  if(keys.isRegistered(key)||!keys.register(key,start))throw Error('CONFLICT');
  owner.once('destroyed',close);owner.once('render-process-gone',close);owner.on('did-start-navigation',onNavigation);
  app.once('before-quit',close);app.once('will-quit',close);
  screen?.on?.('display-metrics-changed',displayChanged);screen?.on?.('display-removed',displayChanged);
  return {close,ocr(id){
    if(!session||session.id!==id||session.phase!=='analyze')throw Error('EXPIRED');
    return localOcr(session);
  },update(id,state){
    if(!session||session.id!==id||!session.popup)return;
    if(state.type==='view-result'){
      if(session.phase!=='result'||!session.receipts?.has(state.taskId))return;
      paint(session,state);
      if(state.failed)session.popup.focus();
      return;
    }
    if(state.type==='tags'){
      if(session.phase!=='managing')return;
      session.phase='review';
      paint(session,state);
      session.popup.show();session.popup.focus();
      return;
    }
    if(state.type==='review')session.canManageTags=state.canManageTags===true;
    if(state.type==='review'||state.type==='invalid')session.phase='review';
    if(state.type==='result'){
      session.phase='result';
      session.receipts=new Set(state.receipts?.map(row=>row.id));
    }
    paint(session,state);
  }};
}
function install(ownerId,key,scope,notify){
  if(process.platform!=='win32'||!/^[a-f0-9]{64}$/.test(scope))throw Error('WINDOWS');
  const electron=require('electron');
  const storage=journal(join(electron.app.getPath('userData'),'duxing-shot',scope));
  const binding=attach(electron,ownerId,key,notify);
  return {...binding,...storage};
}
module.exports={install,attach,journal,region,corner,validCombo};
