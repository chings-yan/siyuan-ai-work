import type {CanvasMode,CanvasPoint} from './map-canvas-state.ts';
export interface LayoutCard {id:string;parent?:string;height:number}
export const CARD_WIDTH=296;
/** Measured card sizes reserve entire subtrees, including long definitions. */
export function mapLayout(cards:LayoutCard[],root:string,mode:CanvasMode):Map<string,CanvasPoint> {
  const byId=new Map(cards.map(c=>[c.id,c])),children=new Map<string,LayoutCard[]>();
  for(const c of cards)if(c.parent){
    const siblings=children.get(c.parent);
    if(siblings)siblings.push(c);else children.set(c.parent,[c]);
  }
  const positions=new Map<string,CanvasPoint>(),sizes=new Map<string,number>(),heights:number[]=[];
  const measure=(id:string,depth:number):number=>{
    const c=byId.get(id)!,kids=children.get(id)??[];heights[depth]=Math.max(heights[depth]??0,c.height);
    const span=kids.reduce((sum,k)=>sum+measure(k.id,depth+1),0)+Math.max(0,kids.length-1)*44;
    const size=Math.max(mode==='tree'?CARD_WIDTH:c.height,span);sizes.set(id,size);return size;
  };measure(root,0);
  const levels:number[]=[0];heights.forEach((h,d)=>levels[d+1]=levels[d]+h+88);
  let row=0;
  const place=(id:string,depth:number,start:number)=>{
    const c=byId.get(id)!,kids=children.get(id)??[],size=sizes.get(id)!;
    if(mode==='outline'){positions.set(id,{x:depth*40,y:row});row+=c.height+24;}
    else positions.set(id,mode==='tree'?{x:start+(size-CARD_WIDTH)/2,y:levels[depth]}:{x:depth*(CARD_WIDTH+88),y:start+(size-c.height)/2});
    const span=kids.reduce((sum,k)=>sum+sizes.get(k.id)!,0)+Math.max(0,kids.length-1)*44;
    let cursor=start+(size-span)/2;for(const child of kids){place(child.id,depth+1,cursor);cursor+=sizes.get(child.id)!+44;}
  };place(root,0,0);return positions;
}
