import {askDecision} from '../decision.ts';
import type {GuideChange} from './guide-revisions.ts';
import type {AnalysisDocument,GuideSnapshot,ReaderDocumentAnalysisService,ReadingFocus} from './document-analysis-service.ts';

export function preparationLabel(value?:GuideSnapshot,failed=false){
  if(value?.revisions?.pending)return '';
  if(value?.complete&&value.jobId)return value.learningVersion==='guided-v3'?'更新导读':'';
  if(failed)return '核对并继续';
  if(value?.jobId)return value.readyBatches===value.totalBatches?'继续整合':'继续准备';
  return '生成全篇导读和题卡';
}

/** Both entry points use the same journal. Only a version upgrade needs
 * a separate capability check. Ordinary preparation negotiates once in start. */
export async function prepareGuide(analysis:ReaderDocumentAnalysisService,document:AnalysisDocument,
  value:GuideSnapshot|undefined,focus:ReadingFocus,current:()=>boolean,origin:HTMLElement,change?:GuideChange){
  if(!current())return;
  if(change){
    if(!value?.complete||!value.jobId||change.current!==(value.revisions?.current??value.jobId))throw Error('导读已变化，请重新选择。');
    await analysis.changeGuide(document,change);
    return;
  }
  if(!preparationLabel(value))return;
  if(value?.complete&&value.learningVersion==='guided-v3'){
    const plan=await analysis.describe(document,true);
    if(!current())return;
    if(!('plan' in plan)||plan.plan!=='learning-v4'&&plan.plan!=='outline-v5')throw Error('当前连接还未提供新版导读，请更新配套 Bridge。已有导读与题卡可继续使用。');
    if(!await askDecision(origin,{title:'更新导读和题卡？',accept:'确认更新',
      message:'将再次把全文交给阅读模型生成导读和题卡，可能产生费用。原有结果会保留，不会发送笔记。'})||!current())return false;
  }
  await analysis.start(document,true,focus,value?.complete?undefined:value?.jobId);
}
