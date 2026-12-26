import test from 'node:test';
import assert from 'node:assert/strict';
import { D as targetWork, W as originalWork, fixture, tick } from './shared-ui-fixture.ts';
import type { WorkPageRoute } from '../src/work/page.ts';

async function pickWorkspace(root: HTMLElement) {
  root.querySelector<HTMLButtonElement>('[data-action="work-picker"]')!.click();
  await tick();
  const menu = root.querySelector<HTMLElement>('[data-work-quick-menu]')!;
  const enter = menu.querySelector<HTMLButtonElement>(`[data-quick-action="enter"][data-work-id="${targetWork}"]`);
  assert.ok(enter);
  enter.click();
  return menu;
}

test('quick picker enters the selected Work page while the original document, chat and draft stay available', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.p.workStore.registerWork(targetWork);
  const pages: WorkPageRoute[] = [];
  f.p.openWorkPage = async (page: WorkPageRoute) => { pages.push(page); };

  const menu = await pickWorkspace(f.root);
  await tick();

  assert.deepEqual(pages, [{kind: 'detail', workId: targetWork}]);
  assert.equal(menu.hidden, true);
  assert.equal(f.p.workController.currentWorkId, originalWork);
  assert.equal(f.p.currentDocumentId(), originalWork);
  assert.equal(f.p.activeThreadId, f.chat);
  assert.equal(f.input.value, '原 Chat 草稿');
  assert.equal(f.p.floatingPanel, undefined);
});

test('successful creation waits for the explicit entry action before opening the new Work page', async t => {
  const f = await fixture();
  t.after(f.close);
  const pages: WorkPageRoute[] = [];
  f.p.openWorkPage = async (page: WorkPageRoute) => { pages.push(page); };
  const notebook = '20261008120002-ccccccc';
  f.p.workHost.listNotebooks = async () => [{id: notebook, name: '工作本'}];
  f.p.workHost.getDocumentNotebook = async () => notebook;
  f.p.workCreator.submit = async () => {
    await f.p.workStore.registerWork(targetWork);
    return {kind: 'complete', operationId: 'new', message: '工作区已建立', work: await f.p.workService.readWork(targetWork)};
  };

  f.doc.querySelector<HTMLButtonElement>('[data-page-action="create"]')!.click();
  await tick();
  const title = f.doc.querySelector<HTMLInputElement>('[name="title"]')!;
  title.value = '新工作区';
  title.dispatchEvent(new f.dom.window.Event('input', {bubbles: true}));
  f.doc.querySelector<HTMLButtonElement>('[data-create-action="submit"]')!.click();
  await tick();
  const enter = f.doc.querySelector<HTMLButtonElement>('[data-create-action="enter"]');
  assert.ok(enter);
  assert.deepEqual(pages, []);
  assert.equal(f.p.workController.currentWorkId, originalWork);

  enter.click();
  await tick();

  assert.deepEqual(pages, [{kind: 'detail', workId: targetWork}]);
  assert.equal(enter.textContent, '进入工作区');
  assert.equal(f.doc.querySelector('.sac-create-overlay'), null);
  assert.equal(f.p.workController.currentWorkId, originalWork);
  assert.equal(f.p.currentDocumentId(), originalWork);
  assert.equal(f.p.activeThreadId, f.chat);
  assert.equal(f.input.value, '原 Chat 草稿');
});

test('floating picker reveals the Work page only while its own navigation is still current', async t => {
  const f = await fixture();
  t.after(f.close);
  await f.p.workStore.registerWork(targetWork);
  f.p.workController.refreshFromEditor = async () => {};
  f.p.toggleFloatingPanel();
  const floating = f.p.floatingPanel as HTMLElement;
  const input = floating.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;
  input.value = '浮窗草稿';
  input.dispatchEvent(new f.dom.window.Event('input', {bubbles: true}));
  let finishOpening: (() => void) | undefined;
  f.p.openWorkPage = () => new Promise<void>(resolve => { finishOpening = resolve; });

  const menu = await pickWorkspace(floating);
  assert.ok(finishOpening);
  menu.querySelector<HTMLButtonElement>('[data-quick-action="close"]')!.click();
  finishOpening();
  await tick();
  assert.equal(floating.hidden, false);

  await pickWorkspace(floating);
  finishOpening();
  await tick();
  assert.equal(floating.hidden, true);
  assert.equal(f.p.activeThreadId, f.chat);
  assert.equal(input.value, '浮窗草稿');
});

for(const action of ['browse','settings'])test('浮窗只在本次导航成功后收起，保留对话草稿 · '+action,async t=>{
  const f=await fixture();t.after(f.close);
  f.p.workController.refreshFromEditor=async()=>{};
  f.p.toggleFloatingPanel();
  const root=f.p.floatingPanel as HTMLElement;
  const input=root.querySelector<HTMLTextAreaElement>('[data-composer] textarea')!;
  input.value='切换页面前的草稿';
  input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.input.value,input.value);
  const pages:WorkPageRoute[]=[];
  let done!:()=>void;
  f.p.openWorkPage=async(route:WorkPageRoute)=>{
    pages.push(route);await new Promise<void>(resolve=>done=resolve);
  };
  const go=async()=>{
    root.querySelector<HTMLButtonElement>('[data-action=work-picker]')!.click();
    await tick();
    root.querySelector<HTMLButtonElement>('[data-quick-action='+action+']')!.click();
  };
  await go();
  root.querySelector<HTMLButtonElement>('[data-quick-action=close]')!.click();
  done();await tick();assert.equal(root.hidden,false);
  await go();done();await tick();
  assert.equal(root.hidden,true);assert.equal(f.p.activeThreadId,f.chat);
  assert.equal(f.input.value,'切换页面前的草稿');assert.equal(input.value,f.input.value);
  const route=action==='browse'?{kind:'home',area:'works'}:{kind:'detail',workId:originalWork,section:'settings'};
  assert.deepEqual(pages,[route,route]);
});
