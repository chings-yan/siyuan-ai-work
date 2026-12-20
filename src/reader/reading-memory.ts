import type {StoragePort} from '../work/store.ts';
import {changeLocal,journalId,readLocal} from '../work/local-journal.ts';
import {isValidDocumentRootId} from '../core.ts';

export type ReadingPlace={book:string; title:string; chapter:string; section:string};
export type ReadingKind='原文'|'导读'|'笔记'|'导图'|'群聊'|'问答'|'我的想法'|'自测';
export type ReadingSeed=ReadingPlace & {
  kind:ReadingKind; topic:string; quote:string; thought:string; question:string;
  room?:string; turn?:string; by?:string; previous?:string; compared?:string; anchor?:string;
};
export type ReadingItem=ReadingSeed & {
  id:string; created:number; personal:boolean; due:number; interval:number; reviews:number;
};
type Journal={schema:1; work:string; items:ReadingItem[]};
export type Discussion=ReadingPlace & {room:string; name:string; turn:string};
export type RoomVisit={schema:1; work:string; book:string; recent:Discussion[]};
export const day=86400000;
const kinds=new Set<ReadingKind>(['原文','导读','笔记','导图','群聊','问答','我的想法','自测']);
const short=(s:unknown,n:number)=>typeof s==='string'&&s.length<=n&&!/[\u0000\p{Cs}]/u.test(s);
const hash=(s:string)=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0;
const invalid=()=>Error('回顾记录不完整，已保留原文件。请重新打开核对。');
function validPlace(r:ReadingPlace){
  return !!r&&isValidDocumentRootId(r.book)&&short(r.title,512)&&short(r.section,512)&&
    (r.chapter===''||isValidDocumentRootId(r.chapter)||/^pdf-[1-9]\d{0,6}$/.test(r.chapter));
}
function validSeed(r:ReadingSeed){
  return validPlace(r)&&kinds.has(r.kind)&&short(r.topic,160)&&!!r.topic.trim()&&
    short(r.quote,3200)&&short(r.thought,2000)&&short(r.question,640)&&!!(r.quote.trim()||r.thought.trim())&&
    (r.previous===undefined||hash(r.previous))&&(r.room===undefined||hash(r.room))&&
    (r.compared===undefined||hash(r.compared)&&!!r.previous&&r.compared!==r.previous)&&
    (r.by===undefined||short(r.by,512))&&(r.turn===undefined||short(r.turn,512))&&
    (r.anchor===undefined||isValidDocumentRootId(r.anchor));
}
function validItem(r:ReadingItem){
  return validSeed(r)&&hash(r.id)&&integer(r.created)&&integer(r.due)&&integer(r.reviews)&&
    integer(r.interval)&&r.interval<=90&&typeof r.personal==='boolean'&&(!r.personal||!!r.thought.trim());
}
function decode(raw:unknown,work:string):Journal{
  if(raw===undefined||raw===''||raw===null)return {schema:1,work,items:[]};
  const value=raw as Journal;
  if(value.schema!==1||value.work!==work||!Array.isArray(value.items)||!value.items.every(validItem)||
     new Set(value.items.map(r=>r.id)).size!==value.items.length)throw invalid();
  return value;
}

export function nextReview(item:ReadingItem,known:boolean,now=Date.now()):ReadingItem{
  // A lapse brings the card back later today. Subsequent successful recalls
  // advance through 1, 3, 7, 14, 28, 56 and 90 days.
  const prev=item.interval;
  const interval=!known?0:prev===0?1:prev===1?3:prev===3?7:Math.min(90,prev*2);
  return {...item,reviews:item.reviews+1,interval,due:now+(interval?day*interval:10*60000)};
}
export function dueToday(items:ReadingItem[],now=Date.now()){
  return items.filter(i=>i.due>0&&i.due<=now).sort((a,b)=>a.due-b.due).slice(0,5);
}
export function recordId(seed:ReadingSeed){
  return journalId([seed.book,seed.chapter,seed.kind,seed.topic,seed.quote,seed.thought,seed.question,seed.room,seed.turn,seed.by,seed.previous,seed.anchor,...(seed.compared?[seed.compared]:[])]);
}
export function noteText(row:ReadingItem){
  return [row.topic,'《'+row.title+'》'+(row.section?' · '+row.section:''),row.question,
    row.quote&&[row.kind,row.by].filter(Boolean).join(' · ')+'　'+row.quote,
    row.thought&&'我的理解　'+row.thought].filter(Boolean).join('\n');
}

export class ReadingMemory {
  private readonly key:string;
  constructor(private readonly store:StoragePort,readonly work:string){
    if(!isValidDocumentRootId(work))throw Error('请先打开工作区。');
    this.key='reader-recall-v1-'+work;
  }
  async list(){return decode(await readLocal(this.store,this.key),this.work).items;}
  private async update(fn:(items:ReadingItem[])=>ReadingItem[]){
    const journal=await changeLocal(this.store,this.key,raw=>{
      const value=decode(raw,this.work);
      const items=fn(value.items);
      const next={...value,items};
      if(items.length>3000||new TextEncoder().encode(JSON.stringify(next)).length>4*1024*1024)
        throw Error('工作区回顾已满，请先移除不需要的摘录。原记录已保留。');
      return next;
    });
    return journal.items;
  }
  save(seed:ReadingSeed,personal:boolean,review:boolean,now=Date.now()){
    if(!validSeed(seed)||personal&&!seed.thought.trim())throw Error('请写下主题和摘录或想法，再保存。');
    const id=recordId(seed);
    return this.update(items=>{
      const old=items.find(i=>i.id===id);
      if(old)return items.map(i=>i===old?{...i,personal:personal||i.personal,due:i.due||(review?now:0)}:i);
      if([seed.previous,seed.compared].some(ref=>ref&&!items.some(i=>i.id===ref)))
        throw Error('原观点已经移除，请重新打开。');
      const row={...seed,id,created:now,personal,interval:0,reviews:0,due:review?now:0};
      if(!validItem(row))throw invalid();
      // A revision retires the old cue. Only explicit opt-in activates the new one.
      return [row,...items.map(i=>i.id===seed.previous&&i.personal?{...i,personal:false}:i)];
    });
  }
  change(row:ReadingItem,action:'known'|'again'|'remove'|'personal'|'review',now=Date.now()){
    return this.update(items=>{
      const prior=items.find(i=>i.id===row.id);
      if(!prior||prior.reviews!==row.reviews||prior.created!==row.created||prior.due!==row.due||prior.personal!==row.personal)
        throw Error('记录已在其他窗口更新，请重新打开。');
      if(action==='remove')return items.filter(i=>i!==prior);
      const next=action==='personal'?{...prior,personal:!prior.personal}:
        action==='review'?{...prior,due:prior.due?0:now,interval:0}:nextReview(prior,action==='known',now);
      if(!validItem(next))throw invalid();
      return items.map(i=>i===prior?next:i);
    });
  }
  rateChapter(seed:ReadingSeed,known:boolean,now=Date.now()){
    if(!validSeed(seed))throw Error('题卡太长，请在回顾中摘录重点。');
    return this.update(items=>{
      const id=recordId(seed),old=items.find(i=>i.id===id);
      const row=old??{...seed,id,created:now,personal:false,interval:0,reviews:0,due:now};
      return [nextReview(row,known,now),...items.filter(i=>i.id!==id)];
    });
  }
  private visits(raw:unknown,book:string):RoomVisit{
    if(raw===undefined||raw===''||raw===null)return {schema:1,work:this.work,book,recent:[]};
    const value=raw as RoomVisit;
    if(value.schema!==1||value.work!==this.work||value.book!==book||!Array.isArray(value.recent)||
      value.recent.length>120||!value.recent.every(r=>validPlace(r)&&r.book===book&&hash(r.room)&&short(r.name,512)&&short(r.turn,512)))throw invalid();
    return value;
  }
  async discussions(book:string){
    return this.visits(await readLocal(this.store,'reader-turns-v1-'+this.work+'-'+book),book).recent;
  }
  visit(row:Discussion){
    const key='reader-turns-v1-'+this.work+'-'+row.book;
    return changeLocal(this.store,key,raw=>{
      const data=this.visits(raw,row.book),last=data.recent[0];
      if(last?.room===row.room&&last.chapter===row.chapter&&last.turn===row.turn&&
        last.title===row.title&&last.name===row.name&&last.section===row.section)return data;
      return this.visits({...data,recent:[row,...data.recent.filter(r=>r.chapter!==row.chapter||r.room!==row.room)].slice(0,120)},row.book);
    });
  }
}

export const caption=(text:string,max=100)=>sample(text.trim().replace(/\s+/gu,' '),max);
export function sample(text:string,max:number){
  return text.length<=max?text:text.slice(0,max-1).replace(/[\uD800-\uDBFF]$/,'')+'…';
}
export function readingMatcher(query:string) {
  const tokens=query.toLowerCase().trim().split(/\s+/u);
  return (item:ReadingSeed)=>{
    const fields=[item.topic,item.thought,item.quote,item.title,item.section,item.kind,item.question,item.by];
    return tokens.every(t=>fields.some(v=>v?.toLowerCase().includes(t)));
  };
}
export function matchReading(item:ReadingSeed,query:string) {
  return readingMatcher(query)(item);
}

// Traverse the previous/next links in linear time. The second comparison
// source is a reference only and must not merge two distinct histories.
export function revisions(items:ReadingItem[],id:string){
  const links=new Map<string,string[]>();
  const edge=(from:string,to:string)=>{
    const list=links.get(from);
    if(list)list.push(to);else links.set(from,[to]);
  };
  for(const r of items)if(r.previous){edge(r.previous,r.id);edge(r.id,r.previous);}
  const chain=new Set([id]);
  for(const item of chain)for(const next of links.get(item)??[])chain.add(next);
  return items.filter(r=>r.id!==id&&chain.has(r.id));
}
// Only the reader's opted-in judgement is eligible. Never promote a copied
// answer or a group member's words to a belief attributed to the reader.
export function personalPrompt(items:ReadingItem[],place:ReadingPlace,question:string) {
  const candidates=items.filter(i=>i.personal&&i.thought.trim());
  const lower=question.toLowerCase();
  const match=candidates.find(i=>i.topic.length>=2&&lower.includes(i.topic.toLowerCase()))
    ?? candidates.find(i=>i.book===place.book&&i.chapter&&i.chapter===place.chapter);
  if(!match)return;
  return {item:match,prompt:'你在《'+match.title+'》写过「'+sample(match.thought,140)+'」。'+
    (match.book!==place.book?'把两本书的证据放在一起看。它们基于同样的条件吗？换个场景，哪个结论更可靠？':
      '用这个判断回答本节问题，哪条原文依据最有力？改变哪个条件，你会改口？')};
}
