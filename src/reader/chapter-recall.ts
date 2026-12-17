import type {ChapterGuide} from './document-analysis-service.ts';
import type {KnowledgeContext} from './knowledge-outline.ts';
import {guideBindings,ReadingRoute} from './reading-route.ts';

export interface RecallCard {
  section:string;
  sourceId?:string;
  title:string;
  question:ChapterGuide['questions'][number];
}
export interface RecallScope {
  title:string;
  cards:RecallCard[];
  related?:{label:string;id:string};
}

/** Only use an unambiguous source path to expand beyond the chosen guide.
 * A PDF range, preface or unresolved duplicate stays a self-contained deck. */
export function recallScope(c:KnowledgeContext|undefined,rows:readonly ChapterGuide[],selected:ChapterGuide):RecallScope{
  const scope:RecallScope={title:selected.title,cards:[]};
  const seen=new Set<string>();
  const add=(row:ChapterGuide,sourceId?:string)=>{
    if(!row.ready)return;
    for(const question of row.questions){
      const key=question.question.trim().replace(/\s+/gu,' ');
      if(!key||seen.has(key))continue;
      seen.add(key);
      scope.cards.push({section:row.id,sourceId,title:row.title,question});
    }
  };
  if(!c?.sourceReady||c.pdf){add(selected);return scope;}
  const bindings=guideBindings(c.headings,rows),current=bindings.byGuide.get(selected.id);
  if(!current){add(selected);return scope;}
  const route=new ReadingRoute(c.headings),{owner,targets}=route.at(current.id);
  scope.title=owner?.text??current.text;
  for(const h of c.headings){
    if(owner?route.chapter(h.id)!==owner:h.id!==current.id)continue;
    const row=bindings.bySource.get(h.id);
    if(row)add(row,h.id);
  }
  for(const dir of ['next-chapter','previous-chapter'] as const){
    const adjacent=targets[dir];if(!adjacent)continue;
    const h=c.headings.find(h=>route.chapter(h.id)===adjacent&&bindings.bySource.get(h.id)?.ready&&bindings.bySource.get(h.id)?.questions.length);
    if(!h)continue;
    const next=bindings.bySource.get(h.id)!;
    scope.related={label:(dir==='next-chapter'?'下一章':'上一章')+' · '+next.questions[0].question,id:next.id};
    break;
  }
  return scope;
}

function shuffle<T>(items:T[],random:()=>number){
  for(let i=items.length-1;i>0;i--){
    const j=Math.floor(random()*(i+1));
    [items[i],items[j]]=[items[j],items[i]];
  }
  return items;
}

/** Shuffle within sections and alternate sections. Exhaust unseen questions
 * before another pass. Only the explicit retry action repeats missed cards. */
export class RecallDeck {
  private unseen:RecallCard[]=[];
  private round:RecallCard[]=[];
  private missed:RecallCard[]=[];
  private index=0;
  private flipped=false;
  constructor(readonly scope:RecallScope,private readonly random:()=>number=Math.random){
    this.draw();
  }
  get card(){return this.round[this.index];}
  get count(){return this.round.length;}
  get completed(){return this.index;}
  get remaining(){return this.unseen.length;}
  get retryCount(){return this.missed.length;}
  get revealed(){return this.flipped;}
  reveal(){if(this.card)this.flipped=true;}
  rate(known:boolean){
    if(!this.card||!this.flipped)return;
    if(!known)this.missed.push(this.card);
    this.index++;this.flipped=false;
  }
  draw(retry=false){
    if(retry&&this.missed.length)this.round=shuffle(this.missed,this.random);
    else{
      if(!this.unseen.length){
        const bySection=new Map<string,RecallCard[]>();
        for(const card of this.scope.cards){
          if(!bySection.has(card.section))bySection.set(card.section,[]);
          bySection.get(card.section)!.push(card);
        }
        const sections=shuffle([...bySection.values()],this.random);
        for(const group of sections)shuffle(group,this.random);
        for(let i=0;this.unseen.length<this.scope.cards.length;i++){
          for(const group of sections)if(group[i])this.unseen.push(group[i]);
        }
      }
      this.round=this.unseen.splice(0,3);
    }
    this.index=0;this.flipped=false;this.missed=[];
  }
}
