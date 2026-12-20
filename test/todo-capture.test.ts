import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import type {ICommand, Plugin} from 'siyuan';
import {bindTodoCapture} from '../src/todos/capture.ts';
import type {TodoSeed} from '../src/todos/types.ts';

const name = 'siyuan-hermes-workbench';
const documentId = '20261218000000-doc0001', workId = '20261218000000-work001';
const taskId = '20261218000000-task001', blockId = '20261218000000-text001';
const paragraph = `<div data-type="NodeParagraph" data-node-id="${blockId}">
  <div contenteditable="true">明天 <strong>回电话</strong>\u200b</div>
  <div class="protyle-attr" contenteditable="false">其他属性</div></div>`;

function host(html = paragraph) {
  const dom = new JSDOM(`<section><div class="protyle"><div class="protyle-wysiwyg">${html}</div></div></section>`);
  const doc = dom.window.document;
  const find = (selector:string) => doc.querySelector<HTMLElement>(selector)!;
  const protyle = {element:find('.protyle'), block:{rootID:documentId}, wysiwyg:{element:find('.protyle-wysiwyg')}};
  const scope = find('section');
  const opened:TodoSeed[] = [];
  const bus = new dom.window.EventTarget();
  const commands:ICommand[] = [];
  const dispose = bindTodoCapture({
    name, addCommand:(command:ICommand) => commands.push(command),
    eventBus:{on:bus.addEventListener.bind(bus), off:bus.removeEventListener.bind(bus)},
  } as unknown as Plugin, seed => { opened.push(seed); });
  function menu(event:string, detail:object) {
    const items:{label:string; click:()=>void}[] = [];
    bus.dispatchEvent(new dom.window.CustomEvent(event, {detail:{...detail, protyle, menu:{addItem:items.push.bind(items)}}}));
    return items;
  }
  const command = (range?:Range) => (commands[0].callback as (detail:object)=>void)({protyle, range});
  function select(selector:string) {
    const range = doc.createRange();
    range.selectNodeContents(find(selector));
    return range;
  }
  return {dom, doc, scope, find, protyle, opened, select, menu, command, commands, dispose};
}

test('block menu seeds one editable paragraph on request without touching the editor', t => {
  const h = host(); t.after(() => h.dom.window.close());
  const block = h.find('[data-node-id]');
  const before = block.outerHTML;
  const [item] = h.menu('click-blockicon', {blockElements:[block]});
  assert.equal(item.label, '添加到收集箱…');
  assert.deepEqual(h.opened, []);
  item.click();
  assert.deepEqual(h.opened, [{documentId, blockId, text:'明天 回电话'}]);
  assert.equal(block.outerHTML, before);
  assert.equal(h.menu('click-blockicon', {blockElements:[block,block]}).length, 0);
});

test('task block and its child paragraph collect the native item, never a nested or duplicate checkbox', t => {
  const h = host(`<div data-type="NodeListItem" data-subtype="t" data-node-id="${taskId}">
    <div class="protyle-action"></div>${paragraph}
    <div data-type="NodeList"><div data-type="NodeListItem" data-subtype="t" data-node-id="20261218000000-task002">另一个</div></div></div>`);
  t.after(() => h.dom.window.close());
  for (const block of [h.find('[data-type="NodeListItem"]'), h.find('[data-type="NodeParagraph"]')]) {
    const [item] = h.menu('click-blockicon', {blockElements:[block]});
    assert.equal(item.label, '收集此待办');
    item.click();
    assert.deepEqual(h.opened.pop(), {documentId, blockId:taskId, bind:true});
  }
});

test('native menu and command preserve the selected text and Work of this Reader pane', t => {
  const h = host(); t.after(() => h.dom.window.close());
  h.scope.dataset.hermesPlugin = name;
  h.scope.dataset.readerWorkId = workId;
  const range = h.select('strong');
  const [item] = h.menu('open-menu-content', {range, element:h.find('strong')});
  assert.equal(item.label, '添加到收集箱…');
  h.doc.getSelection()!.removeAllRanges();
  item.click();
  h.command(range);
  const expected = {text:'回电话', documentId, blockId, workId};
  assert.deepEqual(h.opened, [expected, expected]);
  range.collapse(true);
  assert.deepEqual(h.menu('open-menu-content', {range, element:h.find('strong')}), []);
  h.command(range);
  assert.deepEqual(h.opened.at(-1), {});
});

test('command accepts selected chat and map text only in the current installation and ignores unrelated editor context', t => {
  const h = host(); t.after(() => h.dom.window.close());
  h.scope.dataset.hermesPlugin = name;
  h.scope.insertAdjacentHTML('beforeend','<div class="sac-message-body">提醒我</div><div class="reader-canvas-card-text">查依据</div><div class="settings">密钥</div>');
  h.command(h.select('.sac-message-body'));
  h.command(h.select('.reader-canvas-card-text'));
  h.command(h.select('.settings'));
  h.scope.dataset.hermesPlugin = 'other';
  h.command(h.select('.sac-message-body'));
  assert.deepEqual(h.opened, [{text:'提醒我'}, {text:'查依据'}, {}, {}]);
});

test('hidden, foreign, mismatched and embedded selections do not leak into the inbox', t => {
  const h = host(); t.after(() => h.dom.window.close());
  const range = h.select('strong');
  const menu = () => h.menu('open-menu-content', {range, element:h.find('strong')});
  h.scope.dataset.hermesPlugin = 'other';
  assert.deepEqual(menu(), []);
  h.command(range);
  delete h.scope.dataset.hermesPlugin;
  h.scope.hidden = true;
  assert.deepEqual(menu(), []);
  h.scope.hidden = false;
  h.find('[data-node-id]').dataset.type = 'NodeBlockQueryEmbed';
  assert.deepEqual(menu(), []);
  h.find('[data-node-id]').dataset.type = 'NodeParagraph';
  h.protyle.element = h.doc.createElement('div');
  assert.deepEqual(menu(), []);
  assert.deepEqual(h.opened, [{}]);
});

test('one configurable command opens an empty inbox without selection, clips long drafts safely, and expires with menus', t => {
  const h = host(); t.after(() => h.dom.window.close());
  assert.equal(h.commands.length, 1);
  assert.ok(h.commands[0].langKey.startsWith(name));
  h.command();
  h.find('strong').textContent = '测'.repeat(498) + '📗'.repeat(10);
  const range = h.select('strong');
  h.command(range);
  const draft = h.opened[1].text!;
  assert.deepEqual(h.opened[0], {});
  assert.ok(draft.length <= 500 && draft.endsWith('…'));
  assert.doesNotMatch(draft, /[\ud800-\udfff]/u);
  const [item] = h.menu('open-menu-content', {range, element:h.find('strong')});
  h.dispose();
  item.click();
  h.command(range);
  assert.equal(h.opened.length, 2);
  assert.deepEqual(h.menu('open-menu-content', {range}), []);
  assert.deepEqual(h.menu('click-blockicon', {blockElements:[h.find('[data-node-id]')]}), []);
});

test('multi-paragraph selections preserve spacing and omit attributes, nested controls and hidden text', t => {
  const h = host(paragraph + '<div data-node-id="20261218000000-text002" data-type="NodeParagraph"><div contenteditable="true">完成<br>周报<span hidden>隐藏内容</span><button>操作</button></div></div>');
  t.after(() => h.dom.window.close());
  const range = h.doc.createRange();
  range.setStart(h.find('strong').firstChild!, 0);
  const last = h.find('[data-node-id="20261218000000-text002"]');
  range.setEnd(last, 1);
  const [item] = h.menu('open-menu-content', {range, element:h.find('strong')});
  item.click();
  h.command(range);
  const expected = {documentId, blockId, text:'回电话 完成 周报'};
  assert.deepEqual(h.opened, [expected, expected]);
});

test('menu callbacks expire when the document, block or plugin owner changes', t => {
  const h = host(); t.after(() => h.dom.window.close());
  const block = h.find('[data-node-id]');
  const blockMenu = () => h.menu('click-blockicon', {blockElements:[block]})[0];
  const first = blockMenu();
  block.dataset.nodeId = '20261218000000-text003';
  first.click();
  const second = blockMenu();
  h.protyle.block.rootID = '20261218000000-doc0002';
  second.click();
  const [third] = h.menu('open-menu-content', {range:h.select('strong'), element:h.find('strong')});
  h.scope.dataset.hermesPlugin = 'other';
  third.click();
  assert.deepEqual(h.opened, []);
});

test('ordinary list item captures only its own text and preserves its native ID', t => {
  const h = host(`<div data-type="NodeListItem" data-subtype="u" data-node-id="${taskId}">
    <div class="protyle-action"></div>${paragraph}<div data-type="NodeList">不是本条</div></div>`);
  t.after(() => h.dom.window.close());
  h.menu('click-blockicon', {blockElements:[h.find('[data-type="NodeListItem"]')]})[0].click();
  assert.deepEqual(h.opened, [{documentId, blockId:taskId, text:'明天 回电话'}]);
});

test('a caret in a checkbox offers collection, an explicit excerpt offers a separate draft', t => {
  const h = host(`<div data-type="NodeListItem" data-subtype="t" data-node-id="${taskId}">${paragraph}</div>`);
  t.after(() => h.dom.window.close());
  const element = h.find('strong');
  const range = h.doc.createRange();
  range.setStart(element.firstChild!, 1);
  range.setEnd(element.firstChild!, 3);
  const [text] = h.menu('open-menu-content', {range, element});
  assert.equal(text.label, '添加到收集箱…');
  range.collapse(true);
  text.click();
  const [task] = h.menu('open-menu-content', {range, element});
  assert.equal(task.label, '收集此待办');
  task.click();
  assert.deepEqual(h.opened, [{documentId, blockId, text:'电话'}, {documentId, blockId:taskId, bind:true}]);
});

test('older hosts can use the current selection without inventing a document or reading form text', t => {
  const h = host();
  const saved = globalThis.document;
  t.after(() => { globalThis.document = saved; h.dom.window.close(); });
  globalThis.document = h.doc;
  h.doc.getSelection()!.addRange(h.select('strong'));
  h.commands[0].callback!();
  h.doc.getSelection()!.removeAllRanges();
  h.doc.getSelection()!.addRange(h.select('.protyle-attr'));
  h.commands[0].callback!();
  assert.deepEqual(h.opened, [{blockId, text:'回电话'}, {}]);
});
