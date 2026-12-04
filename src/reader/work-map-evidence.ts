import type {ReaderAiMap, ReaderTreeNode} from './contracts.ts';
import {summarizeMapRoles} from './map-quality.ts';
import {readerMapRoleLabels} from './mindmap.ts';
import type {SavedWorkMap, WorkMapPreview} from './work-map-types.ts';
import {mapScopeLabel} from './map-scope.ts';

type SourceRef = ReaderTreeNode['sourceRefs'][number];
export type MapLocation = (ref:SourceRef, isCurrent:()=>boolean) => void|Promise<void>;
export type MapNodeLocation = (ref:SourceRef, isCurrent:()=>boolean, node?:ReaderTreeNode) => void|Promise<void>;

/** ReaderLibrary rejects Work identity fields unless the native Work archive verified them. */
export function hasSavedWorkMapQuality(map:ReaderAiMap):map is SavedWorkMap {
  const saved = map as Partial<SavedWorkMap>;
  return !!saved.workId && !!saved.operationId && !!saved.sourceTitle && !!saved.agentIdentity && saved.quality?.version === 2;
}

const detailsMarkup = [
  '<details><summary data-reader-work-map-source></summary><p data-reader-work-map-provenance></p></details>',
  '<details data-reader-work-map-quality hidden><summary>证据概览</summary>',
  '<p data-reader-work-map-recorded-focus hidden></p><p data-reader-work-map-roles></p>',
  '<p data-reader-work-map-coverage></p><p data-reader-work-map-uncited hidden></p></details>',
  '<div data-reader-work-map-quote role="status" aria-label="所选节点与原文证据" tabindex="0" hidden></div>'
].join('');
const reviewHintText = {
  causality:'原文附近有限制归因的表述，请核对这个因果判断',
  numbers:'节点的数字写法未在所引原句出现，请核对数字或换算',
  'thin-evidence':'引文很短，请对照上下文核对它能否支撑整条观点'
} as const;

export class WorkMapEvidence {
  private readonly element:HTMLElement;

  constructor(picker:HTMLElement) {
    this.element = picker.ownerDocument.createElement('div');
    this.element.className = 'reader-work-map-details reader-map-caption';
    this.element.innerHTML = detailsMarkup;
    this.element.hidden = true;
    picker.after(this.element);
  }
  private field<T extends HTMLElement = HTMLElement>(name:string):T {
    return this.element.querySelector<T>('[data-reader-work-map-' + name + ']')!;
  }
  private say(name:string, text='') {
    const field=this.field(name);
    field.textContent=text;
    field.hidden=!text;
  }
  hide() {
    this.element.hidden = true;
    this.say('quote');
    this.field('quality').hidden = true;
  }
  show(map:WorkMapPreview|SavedWorkMap, sourceId:string, locate:MapLocation, name?:string) {
    const proof=map.generatedBy, sameSource=map.sourceDocumentId===sourceId;
    const scope=map.scope,position=scope?.kind==='selection'?'\n生成时的原文块 '+scope.blockId+' · 起始偏移 '+scope.offset+' · '+scope.length+' 字符':
      scope?.kind==='chapter'?'\n生成时的原文标题块 '+scope.headingId:
      scope?.kind==='pdf-pages'?'\n生成范围为 PDF 文件物理页，仅使用可提取文字层；不含图片、扫描内容和图表视觉信息。':'';
    const nativeService=proof.agent.connectionId==='reader-hermes'
      ? (proof.agent.agentId.startsWith('hermes-studio-')?'Hermes Studio':'Hermes Serve')+' · '+proof.agent.profile : '';
    this.field('source').textContent = (sameSource ? '当前原文' : '其他资料') + ' · ' + map.sourceTitle + ' · ' + mapScopeLabel(map.scope) + ' · ' + (name || nativeService || proof.agent.agentId);
    this.field('provenance').textContent = '生成来源标识 ' + proof.agent.agentId + ' · Profile ' + proof.agent.profile +
      '\n此次导图的上下文 ' + proof.originChatId + '\n运行 ' + proof.runId + '\n生成时间 ' + proof.generatedAt +position+
      (map.quality ? '' : '\n旧版导图未记录节点类型与段落上下文。');
    this.showQuality(map);
    this.element.hidden = false;
    const select:MapNodeLocation = (ref,current,node) => {
      if (!current()) return;
      const foreign = !sameSource || ref.documentId !== sourceId;
      this.showEvidence(map,node,ref,foreign);
      if (foreign || (ref.kind === 'document' && ref.quote)) return;
      return locate(ref,current);
    };
    return {select, unreferenced:(node?:ReaderTreeNode) => this.showEvidence(map,node)};
  }

  private showQuality(map:WorkMapPreview|SavedWorkMap) {
    const details = this.field<HTMLDetailsElement>('quality'), quality = map.quality;
    details.open = false;
    details.hidden = !quality;
    if (!quality) {
      for (const field of ['recorded-focus','roles','coverage','uncited']) this.say(field);
      return;
    }
    const counts = summarizeMapRoles(map.tree);
    this.say('recorded-focus', quality.focus ? '生成时记录的关注点 · ' + quality.focus : '');
    this.say('roles', '原文主张 ' + counts.claim + ' · 条件与局限 ' + counts.caveat + ' · AI 推论 ' + counts.inference);
    const pdf=map.scope?.kind==='pdf-pages'?map.scope:undefined;
    const sections = pdf ? '原文观点与局限所引物理页 '+quality.citedSectionCount+' / '+quality.sectionCount+' 个有文字页 · 所选范围 '+(pdf.toPage-pdf.fromPage+1)+' 页' : quality.sectionCount ? '原文观点与局限所引小节 ' + quality.citedSectionCount + ' / ' + quality.sectionCount : '此次快照未区分章节';
    this.say('coverage', sections + ' · 生成时原文共 ' + quality.passageCount + ' 个片段');
    this.say('uncited', quality.uncitedSections.length ? (pdf?'观点与局限尚未引用的物理页（示例） · ':'观点与局限尚未引用的小节（示例） · ') + quality.uncitedSections.join('、') : '');
  }

  private showEvidence(map:WorkMapPreview|SavedWorkMap, node?:ReaderTreeNode, ref?:SourceRef, foreign=false) {
    const box = this.field('quote'), doc = box.ownerDocument;
    box.replaceChildren();
    const line = (text:string) => {
      const p = doc.createElement('p');
      p.textContent = text;
      box.append(p);
      return p;
    };
    if (map.quality && node?.readingRole) {
      const role = doc.createElement('strong');
      role.dataset.readerWorkMapRole = node.readingRole;
      role.textContent = readerMapRoleLabels[node.readingRole];
      line('').append(role, ' · ' + node.text);
    }
    if (ref?.quote) {
      const passage = map.quality && ref.passage, quote = ref.quote;
      if (passage && passage.context.slice(passage.quoteOffset, passage.quoteOffset + quote.length) === quote) {
        line('生成时的原文快照 · ' + passage.id + (passage.section ? ' · ' + passage.section : '')).dataset.readerWorkMapPassage = '';
        const context = line(''), mark = doc.createElement('mark');
        context.dataset.readerWorkMapContext = '';
        mark.textContent = quote;
        context.append(passage.context.slice(0,passage.quoteOffset), mark, passage.context.slice(passage.quoteOffset + quote.length));
      } else {
        line('生成时的原文摘录：“' + quote + '”');
      }
    } else if (!ref) {
      line('该节点未定位到原文引文。');
    }
    if (map.quality && node?.reviewHints?.length) {
      line([...new Set(node.reviewHints)].map(hint => reviewHintText[hint]).join('。\n') + '。').dataset.readerWorkMapReviewHints = '';
    }
    if (foreign) line('来源为《' + map.sourceTitle + '》，可通过“选择资料”打开。');
    box.hidden = !box.childElementCount;
    box.scrollTop = 0;
  }
}
