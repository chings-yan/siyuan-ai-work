export const NOTE_TEMPLATE_ATTR = 'custom-hermes-reader-template-key';

export const NOTE_TEMPLATE = [
  { key: 'core', label: '核心观点', guide: '作者最想说明什么？哪条依据最关键？' },
  { key: 'understanding', label: '我的理解', guide: '用自己的话解释，这和你已有的认识有什么联系？' },
  { key: 'quotes', label: '摘录', guide: '哪句原文值得保留？记下出处和选择它的理由。' },
] as const;

/** Input is native inline plain text, with formatting marks already decoded. */
export function authoredTemplateText(key: string | undefined, text: string): string {
  const template = NOTE_TEMPLATE.find(item => item.key === key);
  const value = text.trim();
  if (!template) {
    const standard = NOTE_TEMPLATE.some(({label, guide}) =>
      value === guide || (value.startsWith(label) && value.slice(label.length).trimStart() === guide));
    return standard ? '' : text;
  }
  const {label, guide} = template;
  if (value === label) return '';
  let body = text.trimStart();
  if (body.startsWith(label)) {
    const tail = body.slice(label.length);
    if (tail.startsWith(guide) || /^[\s：:]/u.test(tail)) body = tail.replace(/^[\s：:]+/u,'');
  }
  if (body.startsWith(guide)) return body.slice(guide.length).trimStart();
  return body === text.trimStart() ? text : body;
}
