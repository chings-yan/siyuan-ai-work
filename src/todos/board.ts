import {taskLabels} from './labels.ts';
import {LANES,readLanes,type Lane} from './lanes.ts';
import type {TodoFilter,TodoPage,TodoState} from './service.ts';
import type {TodoKernel} from './types.ts';

const laneHelp={
  unscheduled:'没有计划日期，包括只设了截止时间的任务',
  today:'今天及之前计划、仍未完成的任务',
  later:'明天及以后计划的任务',
  done:'已完成的任务',
};
const emptyText={unscheduled:'暂无待安排任务',today:'今天还没有安排',later:'暂无未来计划',done:'暂无已完成任务'};
const gripLabel='拖动卡片，点按选择分区，或用 Alt 加左右方向键移动';
export const boardGrip='<button type="button" data-to="move-card" data-grip aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="'+gripLabel+'" aria-label="'+gripLabel+'">'+
  '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" stroke-linecap="round" stroke-width="2.6"><path d="M6 4h.01M6 8h.01M6 12h.01M10 4h.01M10 8h.01M10 12h.01"/></svg></button>';

export const boardSwitch='<div data-layout-switch role="group" aria-label="任务视图">'+
  '<button type="button" data-to="layout" data-layout="board">分区</button>'+
  '<button type="button" data-to="layout" data-layout="list">列表</button></div>'+
  '<small data-board-basis hidden title="没有计划日期的任务在待安排，错过计划日的任务留在今天">按计划日</small>';

export function isLane(value?:string):value is Lane{return LANES.some(l=>l===value);}

// Store only page boundaries and counts. Cards reuse the panel's rows and handlers.
export class TaskBoard {
  private readonly history:Record<Lane,string[]>={unscheduled:[],today:[],later:[],done:[]};
  private readonly next:Partial<Record<Lane,string>>={};
  private readonly count:Record<Lane,number>={unscheduled:0,today:0,later:0,done:0};
  turn(lane:Lane,forward:boolean){
    const stack=this.history[lane],next=this.next[lane];
    if(forward&&next&&next!==stack.at(-1))stack.push(next);
    if(!forward)stack.pop();
  }
  async load(kernel:TodoKernel,state:TodoState,filters:TodoFilter & {search?:string},current:()=>boolean){
    const cursors:Partial<Record<Lane,string>>={};
    for(const lane of LANES)cursors[lane]=this.history[lane].at(-1);
    const pages=await readLanes(kernel,state,filters,cursors,current);
    if(!current())return [];
    return LANES.flatMap(lane=>{
      const page:TodoPage=pages[lane];
      this.next[lane]=page.next;
      this.count[lane]=page.rows.length;
      return page.rows;
    });
  }
  markup(cards:string[],filtered:boolean){
    let offset=0;
    return LANES.map(lane=>{
      const page=this.history[lane].length+1,more=this.next[lane],n=this.count[lane];
      const items=cards.slice(offset,offset+n).join('');
      offset+=n;
      const label=taskLabels[lane];
      const arrow=(next:boolean,enabled:boolean)=>'<button type="button" data-to="lane-page" data-step="'+(next?'next':'prev')+
        '" aria-label="'+label+(next?'下一页':'上一页')+'" '+(enabled?'':'disabled')+'>'+(next?'›':'‹')+'</button>';
      const pager=page>1||more?'<span data-lane-pages>'+arrow(false,page>1)+'第 '+page+' 页'+arrow(true,!!more)+'</span>':'<small>'+n+'</small>';
      const hint=more?'本页暂无匹配，可继续翻页':page>1?'本页暂无任务，可返回上一页':filtered?'没有匹配的任务':emptyText[lane];
      return '<section data-lane="'+lane+'" aria-label="'+label+'"><div data-lane-title title="'+laneHelp[lane]+'">'+
        '<strong>'+label+'</strong>'+pager+'</div><div data-cards>'+
        (items||'<p>'+hint+'</p>')+'</div></section>';
    }).join('');
  }
}
