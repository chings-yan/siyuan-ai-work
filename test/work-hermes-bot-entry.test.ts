import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {WorkPage} from '../src/work/page.ts';
import type {CatalogWork} from '../src/work/catalog.ts';
const W='20261130120000-aaaaaaa';
const row:CatalogWork={id:W,record:{value:{id:W,title:'合成项目',goal:'',status:'active'}},resume:{value:null},
  documents:{value:[]},tasks:{value:[]},chats:{value:[]},rooms:{value:[]}};
test('Work conversations opens two separately owned group routes; navigation and tab disposal close the scoped panel',async()=>{
  const dom=new JSDOM('<body><main></main></body>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!, loaded:string[]=[];
  const none=async()=>{};
  const page=new WorkPage(root,{context:null,catalog:{load:async()=>({works:[row],continueWorks:[],recentTasks:{kind:'found',value:[]}})},
    actions:{enter:none,resume:none,openDocument:none,task:none,create:none,linkDocument:none,associateRoom:none},
    botRooms:(id)=>({listLinked:async()=>{loaded.push(id);return [];},discover:async()=>[],open:async()=>{throw Error('unexpected');},link:none,unlink:none,send:none})});
  try{
    page.show({kind:'detail',workId:W,section:'sessions'});await page.refresh();
    const click=(selector:string)=>{const control=root.querySelector<HTMLButtonElement>(selector);assert.ok(control,selector);control.click();};
    assert.match(root.querySelector('[data-session-kind="ekko"]')?.textContent||'',/Ekko|EKKO/);
    const groups=root.querySelector('[data-session-kind="hermes-bots"]')!;
    assert.equal(groups.getAttribute('aria-label'),'Hermes 群聊');
    assert.equal(groups.querySelector('h3')?.textContent,'Hermes 群聊');
    assert.equal(groups.querySelector('button')?.textContent,'管理 Hermes 群聊');
    click('[data-page-action="bot-rooms"]');await new Promise(r=>setTimeout(r,0));
    assert.ok(root.querySelector('[role="dialog"]'));assert.deepEqual(loaded,[W]);
    page.show({kind:'detail',workId:W,section:'documents'});assert.equal(dom.window.document.querySelector('[role="dialog"]'),null);
    page.show({kind:'detail',workId:W,section:'sessions'});click('[data-page-action="bot-rooms"]');
    page.dispose();assert.equal(dom.window.document.querySelector('[role="dialog"]'),null);
  } finally{page.dispose();dom.window.close();}
});

test('opening from a visible cached Work during a catalog refresh preserves the panel and its focused control',async()=>{
  const dom=new JSDOM('<body><main></main></body>',{pretendToBeVisual:true});
  const root=dom.window.document.querySelector('main')!;
  let gate:Promise<void>|undefined, finish:()=>void=()=>{};
  const load=async()=>{await gate;return {works:[row],continueWorks:[],recentTasks:{kind:'found' as const,value:[]}};};
  const none=async()=>{};
  const page=new WorkPage(root,{context:null,catalog:{load},
    actions:{enter:none,resume:none,openDocument:none,task:none,create:none,linkDocument:none},
    botRooms:()=>({listLinked:async()=>[],discover:async()=>[],open:async()=>{throw Error('unexpected');},link:none,unlink:none,send:none})});
  try{
    page.show({kind:'detail',workId:W,section:'sessions'});await page.refresh();
    gate=new Promise<void>(r=>{finish=r;});const loading=page.refresh();
    root.querySelector<HTMLButtonElement>('[data-page-action="bot-rooms"]')!.click();
    await new Promise(r=>setTimeout(r,0));
    const button=root.querySelector<HTMLButtonElement>('[data-bot-room-action="discover"]');assert.ok(button);
    button.focus();finish();await loading;
    assert.equal(root.querySelector('[data-bot-room-action="discover"]'),button);assert.equal(dom.window.document.activeElement,button);
    root.querySelector<HTMLButtonElement>('[data-bot-room-action="close"]')!.click();
    assert.equal(dom.window.document.activeElement,root.querySelector('[data-page-action="bot-rooms"]'));
  }finally{finish();page.dispose();dom.window.close();}
});
