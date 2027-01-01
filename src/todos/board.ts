import {taskLabels} from './labels.ts';
import {LANES,type Lane} from './lanes.ts';
import type {TaskResults} from './task-results.ts';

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
  '<button type="button" data-to="layout" data-layout="board" title="按计划日期分区，只有截止日期的任务列在待安排">计划分区</button>'+
  '<button type="button" data-to="layout" data-layout="list">列表</button>'+
  '<button type="button" data-to="layout" data-layout="plan">按计划日</button></div>';

export const statusLabels={open:taskLabels.open,done:taskLabels.done,all:'全部'} as const;
export const statusSwitch='<span data-task-status role="group" aria-label="任务状态">'+
  Object.entries(statusLabels).map(([value,label])=>
    '<button type="button" data-to="status" data-status="'+value+'">'+label+' <small></small></button>').join('')+'</span>';

export function isLane(value?:string):value is Lane{return LANES.some(l=>l===value);}

const size=12;
const pending=LANES.filter(lane=>lane!=='done');
export class TaskBoard {
  private lanes:readonly Lane[]=pending;
  private readonly pages:Record<Lane,number>={unscheduled:0,today:0,later:0,done:0};
  private readonly counts:Record<Lane,number>={unscheduled:0,today:0,later:0,done:0};
  turn(lane:Lane,forward:boolean){this.pages[lane]+=forward?1:-1;}
  slice(results:TaskResults,reveal?:string){
    this.lanes=results.status==='all'?LANES:pending;
    return this.lanes.flatMap(lane=>{
      const ids=results.lanes[lane],at=reveal?ids.indexOf(reveal):-1;
      this.counts[lane]=ids.length;
      const page=this.pages[lane]=at>=0?Math.floor(at/size):Math.max(0,Math.min(this.pages[lane],Math.ceil(ids.length/size)-1));
      return ids.slice(page*size,(page+1)*size);
    });
  }
  markup(cards:string[],filtered:boolean){
    let offset=0;
    return this.lanes.map(lane=>{
      const page=this.pages[lane]+1,count=this.counts[lane],more=page*size<count,n=Math.min(size,count-(page-1)*size);
      const items=cards.slice(offset,offset+n).join('');
      offset+=n;
      const label=lane==='today'?'今天及以前':taskLabels[lane];
      const arrow=(next:boolean,enabled:boolean)=>'<button type="button" data-to="lane-page" data-step="'+(next?'next':'prev')+
        '" aria-label="'+label+(next?'下一页':'上一页')+'" '+(enabled?'':'disabled')+'>'+(next?'›':'‹')+'</button>';
      const pager=page>1||more?'<span data-lane-pages>'+arrow(false,page>1)+page+' / '+Math.ceil(count/size)+arrow(true,more)+'</span>':'';
      const hint=filtered?'没有匹配的任务':emptyText[lane];
      return '<section data-lane="'+lane+'" aria-label="'+label+'"><div data-lane-title title="'+laneHelp[lane]+'">'+
        '<strong>'+label+'</strong><small>'+count+'</small>'+pager+'</div><div data-cards>'+
        (items||'<p>'+hint+'</p>')+'</div></section>';
    }).join('');
  }
}
