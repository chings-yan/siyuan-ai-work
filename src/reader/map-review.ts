import type {StoragePort} from '../work/store.ts';
import {annotationProjection, type MapNoteSnapshot} from './map-annotations.ts';
import type {AnnotatableMap} from './work-map-types.ts';

const key=(map:AnnotatableMap)=>'reader-map-review-v1-'+map.mapDocumentId;
const record=(map:AnnotatableMap,ids:string[])=>({schemaVersion:1,workId:map.workId,mapDocumentId:map.mapDocumentId,
  sourceDocumentId:map.sourceDocumentId,operationId:map.operationId,ids});
const invalid=()=>Error('图上题卡与当前导图无法核对，已保留原记录。');

// Persist references only. Native map annotations remain the single source of answers.
export async function marked(storage:StoragePort,map:AnnotatableMap):Promise<string[]>{
  return checkedIds(await storage.loadData(key(map)),map);
}
function checkedIds(raw:unknown,map:AnnotatableMap):string[]{
  if(raw===undefined)return [];
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw invalid();
  const r=raw as Record<string,unknown>,{ids}=r;
  if(!Array.isArray(ids)||ids.length>500||new Set(ids).size!==ids.length||
    ids.some(id=>typeof id!=='string'||!/^note-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)))throw invalid();
  const ref=record(map,ids);
  if(Object.keys(r).length!==Object.keys(ref).length||Object.entries(ref).some(([k,v])=>r[k]!==v))throw invalid();
  return [...ids];
}
export function recallCards(map:AnnotatableMap,snapshot:MapNoteSnapshot,ids:string[]){
  if(snapshot.workId!==map.workId||snapshot.sourceDocumentId!==map.sourceDocumentId||snapshot.mapDocumentId!==map.mapDocumentId)throw invalid();
  const {nodes}=annotationProjection(map,snapshot.notes),notes=new Map(snapshot.notes.map(n=>[n.id,n]));
  return ids.flatMap(id=>{
    const n=notes.get(id);if(!n)return [];
    const parent=nodes.get(n.parentId)!;
    return [{id,subject:parent.text,personal:notes.has(parent.id),answer:n.text}];
  });
}
export async function markForReview(storage:StoragePort,map:AnnotatableMap,id:string,add:boolean,verify:()=>Promise<MapNoteSnapshot>){
  const write=async()=>{
    const snapshot=await verify();
    if(!recallCards(map,snapshot,[id]).length)throw invalid();
    const ids=new Set(await marked(storage,map));
    if(add)ids.add(id);else ids.delete(id);
    if(ids.size>500)throw invalid();
    const value=record(map,[...ids]);
    await storage.saveData(key(map),value);
    const check=await storage.loadData(key(map));
    if(check===undefined||JSON.stringify(checkedIds(check,map))!==JSON.stringify(value.ids))throw Error('题卡保存尚未确认，请重新打开导图核对。');
    return value.ids;
  };
  return globalThis.navigator?.locks?navigator.locks.request(key(map),write):write();
}

export class RecallOverlay {
  readonly root:HTMLElement;
  // Only a detour to the canvas can be resumed. The panel closes the
  // overlay on map changes, and revalidates the deck before every open.
  private resume?:{id:string;round:number};
  constructor(viewport:HTMLElement,private readonly back:HTMLButtonElement){
    this.root=viewport.ownerDocument.createElement('section');this.root.hidden=true;this.root.dataset.mapReview='';
    this.root.setAttribute('aria-label','图上题卡');viewport.append(this.root);
    this.root.onkeydown=e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();this.close();}};
  }
  close(returnFocus=true){this.resume=undefined;this.root.hidden=true;this.root.replaceChildren();if(returnFocus)this.back.focus();}
  open(cards:ReturnType<typeof recallCards>,title:string,locate:(id:string)=>void){
    const resume=this.resume;
    this.resume=undefined;
    const match=resume?cards.findIndex(card=>card.id===resume.id):-1;
    let index=Math.max(0,match),round=Math.min(index,resume?.round??0);
    const el=(tag:string,text='')=>{const node=this.root.ownerDocument.createElement(tag);node.textContent=text;return node;};
    const button=(name:string,text:string,act:()=>void)=>{
      const b=this.root.ownerDocument.createElement('button');b.type='button';b.className='reader-button';
      b.setAttribute('data-map-review-'+name,'');b.textContent=text;b.onclick=act;return b;
    };
    const render=(show=false)=>{
      const box=el('article'),row=el('header'),actions=el('footer'),item=cards[index];
      const finish=round===3||!item;
      row.append(el('span','图上题卡  /  '+indexLabel(index,cards.length,finish)),button('close','回到画布',()=>this.close()));
      box.append(row,el('small',title));
      let primary:HTMLButtonElement;
      if(finish){
        box.append(el('h3','本轮完成'),el('p','回顾了 '+round+' 条想法。'+(item?'还有 '+(cards.length-index)+' 条，准备好再继续。':'已回顾这张图的全部题卡。')));
        primary=item?button('continue','下一轮',()=>{round=0;render();}):button('done','完成',()=>this.close());
      }else{
        box.append(el('h3',item.personal?'顺着这个想法，我还想到了什么？':'读到这个观点时，我想到了什么？'),el('blockquote',item.subject));
        if(show)box.append(el('strong','我写下的想法'),el('p',item.answer));
        else box.append(el('small','先回忆，再翻面核对。只在本地复习。'));
        if(show)actions.append(button('locate','定位到分支',()=>{
          if(!this.root.contains(box))return;
          this.close(false);this.resume={id:item.id,round};locate(item.id);
        }));
        primary=show?button('next',index+1===cards.length||round===2?'结束本轮':'下一张',()=>{index++;round++;render();}):button('reveal','翻面看想法',()=>render(true));
      }
      actions.append(primary);box.append(actions);this.root.replaceChildren(box);this.root.hidden=false;
      this.root.scrollTop=0;primary.focus({preventScroll:true});
    };
    render(match>=0);
  }
}
function indexLabel(index:number,total:number,finish:boolean){return (finish?index:index+1)+' / '+total;}
