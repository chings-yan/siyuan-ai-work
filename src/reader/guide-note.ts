import {learningSections} from './learning-answer.ts';
import {adoptionDigest} from '../work/answer-adoption.ts';
import type {ChapterGuide} from './document-analysis-service.ts';
import type {ReaderReviewResponse} from './contracts.ts';

/** Reuse verified analysis; no extra model request and no invented reader response. */
export async function guideNote(workId:string,jobId:string,title:string,chapter:ChapterGuide):Promise<ReaderReviewResponse>{
  if(!/^[a-f0-9]{64}$/.test(jobId)||!chapter.id.startsWith(jobId+'-')||!chapter.ready||!chapter.questions.length)throw Error('本章导读尚未完成，请先准备并核对。');
  const digest=await adoptionDigest(JSON.stringify(['reader-guide-note-v1',jobId,chapter.id]));
  const operationId=[digest.slice(0,8),digest.slice(8,12),digest.slice(12,16),digest.slice(16,20),digest.slice(20,32)].join('-');
  const lines=['AI 章节导读底稿','资料：'+title.slice(0,160),'章节：'+chapter.title.slice(0,200),'以下为 AI 整理的原文理解，请结合引句核对。','', '概念与核心问题'];
  // A short, editable starting point. Complete questions remain in the guide.
  for(const [i,q] of chapter.questions.slice(0,2).entries()){
    const parts=learningSections(q.answer);
    lines.push(String(i+1)+'. '+q.question,...(parts.length?parts.map(p=>p.label+'　'+p.text):['原文解释：'+q.answer]));
    for(const s of q.support)lines.push('原文依据：'+s.quote);
    lines.push('');
  }
  const reflection=chapter.questions.slice(0,2).find(q=>q.reflection)?.reflection;
  lines.push('我的理解','用自己的话回答上面的核心问题：','',...(reflection?['换个条件想一想',reflection,'']:[]), '我的疑问或应用','还有什么依据需要核对？它与我的经验有什么联系？','', '闭卷回忆','合上原文，解释一个核心概念和一条论证，再回导读里抽卡核对。');
  const content=lines.join('\n');if(content.length>4000)throw Error('本章导读过长，请选择较短章节，未截断原文依据。');
  return {workId,operationId,cardIndex:0,content};
}
