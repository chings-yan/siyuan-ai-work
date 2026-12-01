import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {readerTemplateDialog} from '../src/reader/template-dialog.ts';

const headings = [
  {id:'a',text:'第一章',sourceHeadingId:null},
  {id:'b',text:'第二章 <引用>',sourceHeadingId:null},
];
const tick = () => new Promise<void>(resolve => setImmediate(resolve));

test('the reader displays the selected note, chapter and three insertable paragraphs before writing', async () => {
  const dom = new JSDOM('<button>写作提示</button>');
  const doc = dom.window.document;
  const inserted:string[] = [];
  let closes = 0;
  const overlay = readerTemplateDialog({
    document:doc, noteTitle:'<img src=x> 我自己的笔记', headings, selected:'b',
    close:()=>{closes++;}, insert:async (id:string)=>{inserted.push(id);},
  });
  doc.body.append(overlay);
  const choose = overlay.querySelector<HTMLSelectElement>('[data-reader-template-heading]')!;
  const preview = overlay.querySelector('[data-reader-template-preview]')!;
  assert.equal(choose.value,'b');
  assert.match(choose.labels?.[0]?.textContent ?? '',/章节/);
  assert.match(overlay.textContent ?? '',/目标笔记/);
  assert.match(overlay.textContent ?? '',/<img src=x> 我自己的笔记/);
  assert.equal(overlay.querySelector('img'), null);
  assert.deepEqual([...preview.querySelectorAll('p')].map(p => p.textContent),[
    '核心观点 作者最想说明什么？哪条依据最关键？',
    '我的理解 用自己的话解释，这和你已有的认识有什么联系？',
    '摘录 哪句原文值得保留？记下出处和选择它的理由。',
  ]);
  choose.value = 'a';
  choose.dispatchEvent(new dom.window.Event('change'));
  assert.deepEqual(inserted, []);
  overlay.querySelector<HTMLButtonElement>('[data-reader-template-confirm]')!.click();
  await tick();
  assert.deepEqual(inserted, ['a']);
  assert.equal(closes, 1);
  dom.window.close();
});

test('keyboard navigation, recovery and retry keep the displayed destination until the insert succeeds', async () => {
  const dom = new JSDOM();
  const doc = dom.window.document;
  let rejectWrite!:(e:Error)=>void, attempts = 0, closes = 0;
  const overlay = readerTemplateDialog({
    document:doc, noteTitle:'合成笔记', headings, selected:'b', close:()=>{closes++;overlay.remove();},
    insert:async (id:string)=>{
      assert.equal(id,'b');
      if (++attempts === 1) await new Promise<void>((_, reject)=>{rejectWrite=reject;});
    },
  });
  doc.body.append(overlay);
  const choose = overlay.querySelector<HTMLSelectElement>('[data-reader-template-heading]')!;
  const confirm = overlay.querySelector<HTMLButtonElement>('[data-reader-template-confirm]')!;
  const cancel = overlay.querySelector<HTMLButtonElement>('[data-reader-template-cancel]')!;
  const key = (name:string, shiftKey=false) => doc.activeElement!.dispatchEvent(
    new dom.window.KeyboardEvent('keydown',{key:name,bubbles:true,cancelable:true,shiftKey}),
  );
  choose.focus();
  key('Tab',true);
  assert.equal(doc.activeElement,confirm);
  key('Tab');
  assert.equal(doc.activeElement,choose);
  confirm.focus();
  confirm.click();
  confirm.click();
  assert.equal(attempts,1);
  assert.ok(choose.disabled && cancel.disabled && confirm.disabled);
  key('Escape');
  assert.equal(closes,0);
  rejectWrite(Error('<b>笔记章节已变化</b>'));
  await tick();
  const status = overlay.querySelector('[data-reader-template-status]')!;
  assert.equal(status.textContent,'<b>笔记章节已变化</b>');
  assert.equal(status.querySelector('b'),null);
  assert.equal(choose.value,'b');
  assert.ok(!choose.disabled && !cancel.disabled && !confirm.disabled);
  assert.equal(doc.activeElement,confirm);
  confirm.click();
  await tick();
  assert.equal(attempts,2);
  assert.equal(closes,1);
  assert.equal(overlay.isConnected,false);
  dom.window.close();
});

test('escape dismisses an idle preview with no matching saved chapter without inserting', () => {
  const dom = new JSDOM();
  const doc = dom.window.document;
  const overlay = readerTemplateDialog({
    document:doc, noteTitle:'合成笔记', headings, selected:'removed',
    close:()=>overlay.remove(), insert:async ()=>{assert.fail('preview must not write');},
  });
  doc.body.append(overlay);
  const choose = overlay.querySelector<HTMLSelectElement>('[data-reader-template-heading]')!;
  assert.equal(choose.value,'');
  assert.equal(overlay.querySelector<HTMLButtonElement>('[data-reader-template-confirm]')!.disabled,true);
  choose.focus();
  choose.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(overlay.isConnected,false);
  dom.window.close();
});
