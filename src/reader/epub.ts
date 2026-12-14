import {flatBookLevels} from './note-structure.ts';
import {digestArchive} from './byte-digest.ts';
import type JSZip from 'jszip';

/** EPUB is structured text, not PDF pages. Nothing in a publication is executed or fetched. */
export interface EpubChapter {path:string;title:string;navigationLevel?:number;parts:({kind:'text';text:string;level:number}|{kind:'image';path:string;alt:string})[]}
export interface EpubBook {title:string;authors:string[];sha256:string;bytes:number;fileName:string;chapters:EpubChapter[];images:{path:string;mime:string;bytes:Uint8Array}[]}
const MiB=1024*1024;
const bad=(why:string)=>Error('无法导入 EPUB：'+why);
export const isEpubName=(name:unknown):name is string=>typeof name==='string'&&name.length<=255&&/\.epub$/i.test(name)&&!!name.slice(0,-5).trim()&&!/[\\/\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(name);
const escapeMd=(s:string)=>s.replace(/[\\`*_{}\[\]<>#!|~$]/g,'\\$&').replace(/\(/g,'&#40;').replace(/\)/g,'&#41;');
const clean=(s:string)=>s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replace(/\s+/g,' ').trim();
function localPath(base:string,href:string):string {
  if(!href||/^[a-z][\w+.-]*:|^[\/\\]|[\\\x00-\x1f\x7f]|\?/.test(href))throw bad('书内资源不是本地相对路径');
  let raw:string;try{raw=decodeURIComponent(href.split('#')[0]);}catch{throw bad('资源路径编码无效');}
  if(/^[a-z][\w+.-]*:|^[\/\\]|[\\\x00-\x1f\x7f?#]/i.test(raw))throw bad('资源路径无效');
  const segments=base?base.split('/').slice(0,-1):[];
  for(const part of raw.split('/')){
    if(part==='..'){if(!segments.length)throw bad('资源路径越界');segments.pop();}
    else if(part&&part!=='.')segments.push(part);
  }
  return segments.join('/');
}
function archiveIndex(bytes:Uint8Array):Map<string,{size:number;crc:number}> {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50&&i+22+view.getUint16(i+20,true)===bytes.length){end=i;break;}
  if(end<0||view.getUint16(end+4,true)||view.getUint16(end+6,true))throw bad('ZIP 容器不完整或为多卷文件');
  const count=view.getUint16(end+10,true),length=view.getUint32(end+12,true),start=view.getUint32(end+16,true);
  if(!count||count>5000||count!==view.getUint16(end+8,true)||start+length!==end)throw bad('ZIP 目录过大或不完整');
  let offset=start,total=0;const result=new Map<string,{size:number;crc:number}>(),decoder=new TextDecoder('utf-8',{fatal:true});
  for(let i=0;i<count;i++){
    if(offset+46>end||view.getUint32(offset,true)!==0x02014b50)throw bad('ZIP 目录格式错误');
    const flags=view.getUint16(offset+8,true),method=view.getUint16(offset+10,true),size=view.getUint32(offset+24,true),crc=view.getUint32(offset+16,true);
    const n=view.getUint16(offset+28,true),extra=view.getUint16(offset+30,true),comment=view.getUint16(offset+32,true),next=offset+46+n+extra+comment;
    if(flags&1||![0,8].includes(method)||next>end||size>16*MiB||(total+=size)>128*MiB)throw bad('加密、压缩方式或展开大小不受支持');
    const path=decoder.decode(bytes.subarray(offset+46,offset+46+n));
    if(!path||path.length>2048||/^[\/]|[\\\x00-\x1f\x7f:]|(?:^|\/)\.\.?\//.test(path)||path.split('/').some(p=>p==='..'||p==='.')||result.has(path))throw bad('ZIP 存在重复或不安全的资源路径');
    result.set(path,{size,crc});offset=next;
  }
  if(offset!==end)throw bad('ZIP 目录范围不符');return result;
}
const crcTable=Array.from({length:256},(_,n)=>{let c=n;for(let i=0;i<8;i++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
async function entry(zip:JSZip,index:ReturnType<typeof archiveIndex>,path:string):Promise<Uint8Array> {
  const meta=index.get(path),file=zip.file(path);if(!meta||!file)throw bad('缺少书内资源：'+path);
  return new Promise((resolve,reject)=>{
    let count=0,crc=0xffffffff,failed=false;const result=new Uint8Array(meta.size);
    // JSZip 3.10.1 documents this streaming method but omits it from JSZipObject's declarations.
    const streaming=file as unknown as {internalStream(type:'uint8array'):JSZip.JSZipStreamHelper<Uint8Array>};
    if(typeof streaming.internalStream!=='function'){reject(bad('ZIP 流式读取能力不可用'));return;}
    const stream=streaming.internalStream('uint8array');
    stream.on('data',(chunk:Uint8Array)=>{
      if(failed)return;count+=chunk.length;
      if(count>meta.size||count>16*MiB){failed=true;stream.pause();reject(bad('展开数据超过已声明大小'));return;}
      for(const n of chunk)crc=crcTable[(crc^n)&255]^(crc>>>8);result.set(chunk,count-chunk.length);
    }).on('error',reject).on('end',()=>{
      if(failed)return;
      if(count!==meta.size||((crc^0xffffffff)>>>0)!==meta.crc){reject(bad('资源大小或校验和不符'));return;}
      resolve(result);
    }).resume();
  });
}
function xml(text:string,dom:Document):Document {
  if(/<!DOCTYPE[^>]*\[/i.test(text)||/<!ENTITY/i.test(text))throw bad('不支持内部实体声明');
  text=text.replace(/<!DOCTYPE[^>]*>/gi,'');
  const Parser=dom.defaultView?.DOMParser;if(!Parser)throw bad('当前宿主没有 XML 读取能力');
  const parsed=new Parser().parseFromString(text,'application/xml');
  if(parsed.getElementsByTagName('parsererror').length)throw bad('XML 内容不完整');return parsed;
}
const elements=(root:Document|Element,name:string)=>Array.from(root.getElementsByTagNameNS('*',name));
interface Navigation {path:string;anchor:string;title:string;level:number}
function navigation(doc:Document,path:string,ncx:boolean):Navigation[]{
  const result:Navigation[]=[];
  const add=(href:string,title:string,level:number)=>{
    let anchor:string;try{anchor=decodeURIComponent(href.split('#').slice(1).join('#'));}catch{throw bad('目录锚点编码无效');}
    const target=href.startsWith('#')?path:localPath(path,href);
    if(!title||title.length>4096||result.length>=499)throw bad('目录标题超出当前 Reader 容量');
    result.push({path:target,anchor,title,level:Math.min(3,level)});
  };
  if(ncx){
    const walk=(root:Element,depth:number)=>{if(depth>12)throw bad('目录层级过深');for(const point of Array.from(root.children).filter(e=>e.localName==='navPoint')){
      const label=Array.from(point.children).find(e=>e.localName==='navLabel'),content=Array.from(point.children).find(e=>e.localName==='content');
      if(!content)throw bad('目录目标缺失');add(content.getAttribute('src')||'',clean(label?.textContent||''),depth);walk(point,depth+1);
    }};
    const root=elements(doc,'navMap')[0];if(!root)throw bad('目录内容缺失');walk(root,1);
  }else{
    const root=elements(doc,'nav').find(e=>(e.getAttributeNS('http://www.idpf.org/2007/ops','type')||e.getAttribute('epub:type')||'').split(/\s+/).includes('toc'));
    if(!root)throw bad('未找到电子书正式目录');
    for(const a of elements(root,'a')){
      let depth=0;for(let p=a.parentElement;p&&p!==root;p=p.parentElement)if(p.localName==='ol')depth++;
      if(depth>12)throw bad('目录层级过深');add(a.getAttribute('href')||'',clean(a.textContent||''),Math.max(1,depth));
    }
  }
  if(!result.length)throw bad('电子书正式目录为空');return result;
}
export async function readEpub(file:File,dom:Document=globalThis.document):Promise<EpubBook> {
  if(!file||!isEpubName(file.name)||!Number.isSafeInteger(file.size)||file.size<22||file.size>64*MiB)throw bad('请选择 64 MiB 以内的 EPUB 文件');
  const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length!==file.size)throw bad('文件未完整读回');
  const index=archiveIndex(bytes);
  const {default:Archive}=await import('jszip');
  const zip=await Archive.loadAsync(bytes),decoder=new TextDecoder('utf-8',{fatal:true});
  const read=async(path:string)=>decoder.decode(await entry(zip,index,path));
  if(await read('mimetype')!=='application/epub+zip')throw bad('缺少 EPUB 文件标识');
  if(index.has('META-INF/encryption.xml'))throw bad('暂不支持加密或含加密资源的电子书');
  const container=xml(await read('META-INF/container.xml'),dom),roots=elements(container,'rootfile').filter(e=>e.getAttribute('media-type')==='application/oebps-package+xml');
  if(roots.length!==1)throw bad('需要唯一的 EPUB 内容包');
  const opfPath=localPath('',roots[0].getAttribute('full-path')||''),opf=xml(await read(opfPath),dom);
  const title=clean(elements(opf,'title')[0]?.textContent||file.name.slice(0,-5)).slice(0,512),authors=elements(opf,'creator').map(e=>clean(e.textContent||''));
  const manifest=new Map<string,{path:string;mime:string;nav:boolean}>();
  for(const item of elements(opf,'item')){
    const id=item.getAttribute('id')||'';if(!id||manifest.has(id))throw bad('内容包标识重复');
    manifest.set(id,{path:localPath(opfPath,item.getAttribute('href')||''),mime:item.getAttribute('media-type')||'',nav:(item.getAttribute('properties')||'').split(/\s+/).includes('nav')});
  }
  const spine=elements(opf,'itemref');if(!spine.length||spine.length>1000)throw bad('章节数量不受支持');
  const navItems=[...manifest.values()].filter(m=>m.nav);if(navItems.length>1)throw bad('电子书正式目录不唯一');
  const ncxId=elements(opf,'spine')[0]?.getAttribute('toc'),navItem=navItems[0]??(ncxId?manifest.get(ncxId):undefined);
  if(ncxId&&!navItem)throw bad('缺少电子书目录资源');
  const toc=navItem?navigation(xml(await read(navItem.path),dom),navItem.path,!navItem.nav):[];
  let chapters:EpubChapter[]=[];const positions=new Map<string,Map<string,number>>(),imagePaths=new Set<string>(),seen=new Set<string>();let textSize=0;
  for(const ref of spine){
    const item=manifest.get(ref.getAttribute('idref')||'');
    if(!item||item.mime!=='application/xhtml+xml'||seen.has(item.path))throw bad('章节缺失、重复或格式不受支持');seen.add(item.path);
    const doc=xml(await read(item.path),dom),body=elements(doc,'body')[0];if(!body)throw bad('章节没有正文');
    const chapter:EpubChapter={path:item.path,title:'',parts:[]},anchors=new Map<string,number>();positions.set(item.path,anchors);let pending='';
    const flush=(level=0)=>{const text=clean(pending);pending='';if(text){textSize+=text.length;if(textSize>4*MiB)throw bad('正文超过本次导入预算');chapter.parts.push({kind:'text',text,level});}};
    const walk=(node:Node)=>{
      if(node.nodeType===3){pending+=node.textContent||'';return;}if(node.nodeType!==1)return;
      const e=node as Element,tag=e.localName.toLowerCase();
      if(['script','style','iframe','object','embed','form','audio','video'].includes(tag))return;
      const anchor=e.getAttribute('id')||e.getAttribute('name');
      if(anchor&&toc.some(n=>n.path===item.path&&n.anchor===anchor)){flush();if(anchors.has(anchor))throw bad('目录锚点重复');anchors.set(anchor,chapter.parts.length);}
      if(tag==='img'||tag==='image'){
        flush();const href=e.getAttribute('src')||e.getAttribute('href')||e.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';
        const path=localPath(item.path,href);imagePaths.add(path);chapter.parts.push({kind:'image',path,alt:clean(e.getAttribute('alt')||'书内插图')});return;
      }
      const level=/^h[1-6]$/.test(tag)?Number(tag[1]):0,block=!!level||['p','div','section','article','li','blockquote','pre','tr','dt','dd','figure','figcaption'].includes(tag);
      if(block)flush();if(tag==='br')pending+='\n';if(tag==='td'||tag==='th')pending+=' | ';
      for(const child of Array.from(e.childNodes))walk(child);
      if(block)flush(level);
    };
    walk(body);flush();const heading=chapter.parts.find(p=>p.kind==='text'&&p.level>0);
    chapter.title=(heading?.kind==='text'?heading.text:'')||clean(elements(doc,'title')[0]?.textContent||'')||'第 '+(chapters.length+1)+' 章';
    if(!chapter.parts.length)throw bad('章节没有可导入的正文或图片');chapters.push(chapter);
  }
  if(toc.length){
    const entries=toc.map(n=>{const file=chapters.findIndex(c=>c.path===n.path),at=n.anchor?positions.get(n.path)?.get(n.anchor):0;
      if(file<0||at===undefined)throw bad('目录目标或锚点不在正文中');return {...n,file,at};});
    if(entries.some((e,i)=>i>0&&(e.file<entries[i-1].file||e.file===entries[i-1].file&&e.at<entries[i-1].at)))throw bad('目录与正文阅读顺序不一致');
    const joined:EpubChapter[]=[];let active:EpubChapter|undefined,index=0;
    chapters.forEach((chapter,file)=>{
      for(let at=0;at<=chapter.parts.length;at++){
        while(entries[index]?.file===file&&entries[index]?.at===at){const n=entries[index++];active={path:n.path,title:n.title,navigationLevel:n.level,parts:[]};joined.push(active);}
        const part=chapter.parts[at];if(!part)continue;
        if(!active){active={path:chapter.path,title:'书前资料',navigationLevel:1,parts:[]};joined.push(active);}
        active.parts.push(part);
      }
    });
    chapters=joined;
  }
  const images:EpubBook['images']=[];
  const headings=chapters.flatMap(c=>c.parts.filter(p=>p.kind==='text'&&p.level>0));
  const headingCount=chapters.reduce((n,c)=>n+(c.navigationLevel?1+c.parts.filter((p,i)=>p.kind==='text'&&p.level>0&&!(i===0&&p.text===c.title)).length:
    Math.max(1,c.parts.filter(p=>p.kind==='text'&&p.level>0).length)),0);
  if(headings.some(p=>p.kind==='text'&&p.text.length>4096)||headingCount>499)
    throw bad('章节标题超出当前 Reader 大纲容量（499 个标题）；未导入不完整正文');
  for(const path of imagePaths){
    const data=await entry(zip,index,path),mime=Array.from(manifest.values()).find(m=>m.path===path)?.mime;
    const png=data.length>=8&&[137,80,78,71,13,10,26,10].every((b,i)=>data[i]===b),jpeg=data[0]===255&&data[1]===216&&data[2]===255;
    const gif=String.fromCharCode(...data.slice(0,6)).startsWith('GIF8');
    if(!(mime==='image/png'&&png||mime==='image/jpeg'&&jpeg||mime==='image/gif'&&gif))throw bad('插图格式不受支持：'+path);
    images.push({path,mime,bytes:data});
  }
  const sha256=await digestArchive(bytes);
  return {title,authors,sha256,bytes:file.size,fileName:file.name,chapters,images};
}
export function epubMarkdown(book:EpubBook,assets:Map<string,string>):string {
  const inferred=book.chapters.every(c=>c.navigationLevel===1)?flatBookLevels(book.chapters.map(c=>c.title)):undefined;
  return book.chapters.map((chapter,i)=>{
    const depth=inferred?.[i]??chapter.navigationLevel;
    if(depth){
      const parts=chapter.parts.filter((p,i)=>!(i===0&&p.kind==='text'&&p.text===chapter.title));
      return '#'.repeat(depth)+' '+escapeMd(chapter.title)+'\n\n'+parts.map(part=>{
        if(part.kind==='image'){
          const path=assets.get(part.path);if(!path||!/^assets\/[a-zA-Z0-9/_-]+\.(?:png|jpg|jpeg|gif)$/.test(path))throw bad('插图未完成思源资源核验');
          return '!['+escapeMd(part.alt)+']('+path+')';
        }
        return (part.level?'#'.repeat(Math.min(3,depth+1))+' ':'')+escapeMd(part.text);
      }).join('\n\n');
    }
    let hasTitle=false;
    const body=chapter.parts.map(part=>{
      if(part.kind==='image'){
        const path=assets.get(part.path);if(!path||!/^assets\/[a-zA-Z0-9/_-]+\.(?:png|jpg|jpeg|gif)$/.test(path))throw bad('插图未完成思源资源核验');
        return '!['+escapeMd(part.alt)+']('+path+')';
      }
      const level=part.level?(!hasTitle?1:Math.min(3,part.level+1)):0;if(level)hasTitle=true;
      return (level?'#'.repeat(level)+' ':'')+escapeMd(part.text);
    }).join('\n\n');
    return (hasTitle?'':'# '+escapeMd(chapter.title)+'\n\n')+body;
  }).join('\n\n');
}
