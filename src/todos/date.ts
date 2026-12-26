const pad = (n:number) => String(n).padStart(2, '0');

export function todayKey(now = new Date()):string {
  return `${String(now.getFullYear()).padStart(4, '0')}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

const dayPrefix = /^(今天|明天|后天|下?周[一二三四五六日天]|\d{4}-\d{2}-\d{2}(?![\dA-Za-z_.\/-]))/;
const periodPrefix = /^(早上|上午|中午|下午|晚上)\s*/;
const timePrefix = /^(\d{1,2}|十[一二]?|[零一二两三四五六七八九])(?:[:：](\d{2})|点(?:半|钟|(\d{1,2})分?)?)/;
const hourWords = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'];

function dueDay(day:string, now:Date):string | undefined {
  if (/^\d/.test(day)) {
    // 日期字符串单独传给 Date 会按 UTC 解析。校验本地日期，拒绝自动进位的无效日期。
    return todayKey(new Date(day + 'T12:00')) === day ? day : undefined;
  }
  const date = new Date(now);
  let offset = ['今天', '明天', '后天'].indexOf(day);
  if (offset < 0) {
    const target = '一二三四五六日'.indexOf(day.replace('天', '日').slice(-1));
    const current = (date.getDay() + 6) % 7;
    offset = target - current;
    if (day.startsWith('下') || offset < 0) offset += 7;
  }
  date.setDate(date.getDate() + offset);
  return todayKey(date);
}

export function parseTodoInput(input:string, now = new Date()):{title:string; due?:string; important?:boolean} {
  const text = input.trim();
  const plain = /^[!！](?!\[|=)/.test(text) ? { title:text.slice(1).trimStart(), important:true } : { title:text };
  const day = plain.title.match(dayPrefix)?.[0];
  if (!day) return plain;
  let due = dueDay(day, now);
  if (!due) return plain;

  let title = plain.title.slice(day.length).trimStart();
  const period = title.match(periodPrefix);
  const clock = title.slice(period?.[0].length ?? 0);
  const time = clock.match(timePrefix);
  if (time) {
    const [raw, hours, minutes, pointMinutes] = time;
    let hour = /^\d/.test(hours) ? Number(hours) : hourWords.indexOf(hours.replace('两', '二'));
    const minute = raw.endsWith('半') ? 30 : Number(minutes ?? pointMinutes ?? 0);
    if (minute > 59 || hour > 23 || (period && (hour < 1 || hour > 12))) return plain;
    const part = period?.[1];
    if (part === '晚上' && hour === 12) return plain;
    if (part === '下午' || part === '晚上' || (part === '中午' && hour < 11)) {
      if (hour < 12) hour += 12;
    }
    due += `T${pad(hour)}:${pad(minute)}`;
    title = clock.slice(raw.length);
    if (/^[\d:：]/.test(title)) return plain;
    title = title.trimStart();
  } else if (/^\d+[:：点]/.test(clock)) return plain;

  if (!title || /^(?:到|至|或|和|[-~～、])\s*(?:下?周|今天|明天|后天|\d)/.test(title)) return plain;
  return { ...plain, title, due };
}

export function dayOffset(days:number,from=todayKey()){
  const date=new Date(from+'T12:00');
  date.setDate(date.getDate()+days);
  return todayKey(date);
}
