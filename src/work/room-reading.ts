import type { BotRoomEvent } from './hermes-bot-rooms.ts';

/** Use Gateway discussion links when present. Older logs only support chronological grouping. */
export function readingTurns(events: readonly BotRoomEvent[]) {
  const turns: BotRoomEvent[][] = [];
  const byStart = new Map<string,BotRoomEvent[]>();
  let current: BotRoomEvent[] | undefined;
  for (const event of events) {
    if (!['message.user','message.member','message'].includes(event.kind) || !event.text.trim()) continue;
    if (event.kind === 'message.member' && event.discussionId) {
      const replies = byStart.get(event.discussionId);
      if (replies) replies.push(event);
      else {
        // The original post can predate the recent log. Keep its replies apart from the current question.
        const partial = [event];
        turns.push(partial); byStart.set(event.discussionId,partial);
      }
      continue;
    }
    if (!current || event.kind === 'message.user') {
      current = [];
      turns.push(current);
      if (event.kind === 'message.user') byStart.set(event.id,current);
    }
    current.push(event);
  }
  return turns;
}

function unstyle(line: string) {
  return line.replace(/^#{1,6}\s+/, '').replace(/\*\*([^*\n]+)\*\*/g, '$1').trim();
}

// A coach may put the reader's question in the middle, then hand off to another member.
// Only use explicit wording in this post. Exclude mentions, quotations, code and instructions.
function readerQuestion(line: string, last: boolean) {
  if (!last && !/^\*\*[^*]+\*\*$/.test(line)) return;
  if (/^>|[@＠\p{Cc}\p{Cf}]|请.{0,10}(?:接手|成员|继续|评审|接力)|下一位/u.test(line)) return;
  return unstyle(line).match(/(?:^|[。！？!?])\s*([^。！？!?]{2,180}[？?])$/u)?.[1];
}

function cells(line: string) {
  if (!line.startsWith('|') || !line.endsWith('|') || line.includes('\\|')) return [];
  return line.slice(1,-1).split('|').map(cell => unstyle(cell.trim()));
}

/** Accept only rectangular, small Markdown tables. Leave other syntax readable as text. */
function comparison(doc: Document, lines: string[], start: number) {
  const headings = cells(lines[start]);
  if (headings.length < 2 || headings.length > 6) return;
  const divider = cells(lines[start + 1] || '');
  if (divider.length !== headings.length || !divider.every(s => /^:?-{3,}:?$/.test(s))) return;
  let end = start + 2;
  const rows: string[][] = [];
  while (lines[end]?.startsWith('|')) {
    const row = cells(lines[end++]);
    if (row.length !== headings.length || rows.length >= 40) return;
    rows.push(row);
  }
  if (!rows.length) return;
  const frame = doc.createElement('div');
  frame.className = 'sac-bot-comparison';
  const table = doc.createElement('table');
  const head = table.createTHead().insertRow();
  for (const text of headings) {
    const th = doc.createElement('th'); th.scope = 'col'; th.textContent = text; head.append(th);
  }
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    for (const text of row) tr.insertCell().textContent = text;
  }
  frame.append(table);
  return {frame,end};
}

/** Render group posts as selectable text. Room markup cannot introduce links, images or actions. */
function readingPost(doc: Document, event: BotRoomEvent, lines: string[], quote?: (text: string) => HTMLButtonElement) {
  const item = doc.createElement('article');
  if (event.kind === 'message.user') item.dataset.readerPost = '';
  const label = doc.createElement('strong');
  label.textContent = event.author;
  item.append(label);
  if (!lines.length) {
    const block = doc.createElement('p'); block.textContent = event.text; item.append(block);
    return item;
  }
  let fence = '';
  const quoted = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const marker = line.match(/^(~{3,}|\x60{3,})/)?.[1];
    if (marker || fence) {
      if (!fence) fence = marker!;
      else if (marker?.startsWith(fence)) fence = '';
      const code = doc.createElement('p'); code.textContent = line; item.append(code); continue;
    }
    if (line.startsWith('|')) {
      const table = comparison(doc,lines,i);
      if (table) { item.append(table.frame); i = table.end - 1; continue; }
    }
    const heading = /^#{1,6}\s|^\*\*[^*]+\*\*$/u.test(line);
    const block = doc.createElement(heading ? 'h5' : 'p');
    block.textContent = unstyle(line); item.append(block);
    if (quote && event.kind === 'message.member' && quoted.size < 3) {
      const question = readerQuestion(line,i === lines.length-1);
      if (question && !quoted.has(question)) {
        quoted.add(question); item.append(quote(question));
      }
    }
  }
  return item;
}

/** Long discussions get a single in-panel navigator. No global anchors or room-supplied URLs. */
export function renderReadingTurn(view: HTMLElement, events: readonly BotRoomEvent[], quote?: (text: string) => HTMLButtonElement) {
  const doc = view.ownerDocument;
  const posts = doc.createElement('div'); posts.dataset.readingTurn = '';
  let budget = 1200, length = 0;
  for (const event of events) {
    length += event.text.length;
    // Bound the markup cost across a turn, including pasted transcripts. Keep the full text.
    const lines = event.text.trim().split(/\r?\n/,budget+1);
    const format = lines.length <= budget;
    if (format) budget -= lines.length;
    posts.append(readingPost(doc,event,format ? lines.map(s => s.trim()) : [],quote));
  }
  view.replaceChildren(posts);
  if (events[0]?.discussionId) {
    const note = doc.createElement('small'); note.textContent = '本轮的起始发言不在近期记录里。'; view.prepend(note);
  }
  if (length < 600) return;
  const targets = Array.from(posts.querySelectorAll<HTMLElement>('article>strong,article>h5'));
  if (targets.length < 2) return;
  const nav = doc.createElement('select');
  nav.setAttribute('aria-label','跳到发言或小节'); nav.className = 'sac-bot-jump';
  const title = doc.createElement('option'); title.textContent = '跳到发言或小节…'; nav.append(title);
  for (const target of targets) {
    const option = doc.createElement('option');
    const text = target.textContent || '';
    option.textContent = (target.tagName === 'H5' ? '　' : '') + (text.length > 60 ? text.slice(0,60)+'…' : text);
    nav.append(option);
  }
  nav.onchange = () => {
    const target = targets[nav.selectedIndex-1];
    if (!target) return;
    target.tabIndex = -1;
    view.scrollTop += target.getBoundingClientRect().top - view.getBoundingClientRect().top - 6;
    target.focus({preventScroll:true}); nav.selectedIndex = 0;
  };
  return nav;
}
