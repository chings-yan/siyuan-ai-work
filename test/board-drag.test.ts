import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {bindBoardDrag} from '../src/todos/board-drag.ts';

function board(){
  const {window}=new JSDOM(`<main data-results>
    <section data-lane="open"><article data-id="a" draggable="true">
      <button data-grip></button><button data-edit></button><input>
    </article></section>
    <section data-lane="hidden" hidden></section>
    <section data-lane="today"><p>Today</p></section>
    <section data-lane="done"></section>
  </main>`);
  const doc=window.document;
  const get=(s:string)=>doc.querySelector<HTMLElement>(s)!;
  const root=get('main'),card=get('article'),lane=get('[data-lane=today]');
  const moves:string[][]=[];
  let enabled=true;
  const dispose=bindBoardDrag(root,()=>enabled,(id,to)=>moves.push([id,to]));
  const fire=(node:EventTarget,type:string,extra:object={})=>{
    const event=new window.Event(type,{bubbles:true,cancelable:true});
    Object.assign(event,extra);
    node.dispatchEvent(event);
    return event.defaultPrevented;
  };
  const key=(key:string,target=get('[data-grip]'),extra:object={})=>fire(target,'keydown',{key,altKey:true,...extra});
  const clean=()=>{
    assert.equal(card.hasAttribute('data-dragging'),false);
    assert.equal(root.querySelector('[data-drop]'),null);
  };
  return {doc,get,root,card,lane,moves,dispose,fire,key,clean,disable:()=>{enabled=false;}};
}

test('native drag is local to one board and commits once, only across lanes',()=>{
  const {get,card,lane,moves,fire,clean}=board();
  const dataTransfer=new Map<string,string>();
  const data={dataTransfer:{setData:dataTransfer.set.bind(dataTransfer),getData:dataTransfer.get.bind(dataTransfer)}};
  assert.equal(fire(lane,'dragover',data),false);
  fire(lane,'drop',data);
  fire(card,'dragstart',data);
  fire(card,'drop',data);
  clean();
  fire(card,'dragstart',data);
  fire(lane,'drop',{dataTransfer:{getData:()=>''}});
  clean();
  assert.deepEqual(moves,[]);
  fire(card,'dragstart',data);
  assert.ok(card.hasAttribute('data-dragging'));
  assert.ok(fire(get('p'),'dragover',data));
  assert.ok(lane.hasAttribute('data-drop'));
  fire(lane,'dragleave');
  assert.equal(lane.hasAttribute('data-drop'),false);
  fire(get('p'),'dragover',data);
  fire(get('p'),'drop',data);
  fire(lane,'drop',data);
  clean();
  assert.deepEqual(moves,[['a','today']]);
});

test('escape, drag end, replacement, disabled state and disposal invalidate a pending move',()=>{
  for(const action of ['escape','end','replaced','renamed','disabled','dispose']){
    const {doc,card,lane,moves,dispose,fire,disable,clean}=board();
    fire(card,'dragstart');
    fire(lane,'dragover');
    switch(action){
      case 'escape':fire(doc,'keydown',{key:'Escape'});break;
      case 'end':fire(card,'dragend');break;
      case 'replaced':card.replaceWith(card.cloneNode(true));break;
      case 'renamed':card.dataset.id='b';break;
      case 'disabled':disable();break;
      case 'dispose':dispose();fire(card,'dragstart');break;
    }
    fire(lane,'drop');
    clean();
    assert.deepEqual(moves,[],action);
  }
});

test('Alt arrows skip hidden lanes, editable fields, repeats and the edge of the board',()=>{
  const {get,key,moves,dispose}=board();
  assert.ok(key('ArrowLeft'));
  assert.ok(key('ArrowRight',get('[data-edit]')));
  key('ArrowRight',get('input'));
  key('ArrowRight',undefined,{repeat:true});
  key('ArrowRight',undefined,{shiftKey:true});
  dispose();
  key('ArrowRight');
  assert.deepEqual(moves,[['a','today']]);
});

test('touch dragging starts on the handle only and uses the release position',()=>{
  const {doc,get,root,card,lane,moves,fire,clean}=board();
  const grip=get('[data-grip]');
  let captured:number|undefined;
  root.setPointerCapture=id=>{captured=id;};
  root.hasPointerCapture=id=>captured===id;
  root.releasePointerCapture=()=>{captured=undefined;};
  doc.elementFromPoint=x=>x>100?lane:card;
  const touch=(type:string,x:number,target=root)=>fire(target,type,{
    pointerId:3,pointerType:'touch',button:0,isPrimary:true,clientX:x,clientY:20
  });
  let taps=0;
  grip.onclick=()=>taps++;
  touch('pointerdown',20,grip);
  assert.equal(captured,undefined);
  touch('pointerup',22);
  assert.equal(taps,0); // No synthetic second click.
  grip.click();
  assert.equal(taps,1);
  assert.equal(touch('pointerdown',20,get('[data-edit]')),false);
  assert.ok(touch('pointerdown',20,grip));
  touch('pointermove',23);
  clean();
  touch('pointermove',120);
  assert.equal(captured,3);
  touch('lostpointercapture',120,grip);
  assert.ok(lane.hasAttribute('data-drop'));
  touch('pointercancel',120);
  clean();
  assert.equal(captured,undefined);
  touch('pointerdown',20,grip);
  touch('pointermove',80);
  touch('pointerup',120);
  clean();
  assert.equal(captured,undefined);
  assert.equal(taps,1);
  assert.deepEqual(moves,[['a','today']]);
});

test('窄窗口分区纵向排列时，拖到面板边缘只在拖动期间向下滚动',()=>{
  const {doc,root,card,lane,moves,fire,dispose}=board();
  const win=doc.defaultView!;
  let frame:FrameRequestCallback|undefined;
  win.requestAnimationFrame=fn=>{frame=fn;return 1;};
  win.cancelAnimationFrame=()=>{frame=undefined;};
  doc.elementFromPoint=()=>lane;
  Object.defineProperties(root,{clientHeight:{value:300},scrollHeight:{value:900}});
  root.getBoundingClientRect=()=>new win.DOMRect(0,0,320,300);
  fire(card,'dragstart');
  fire(lane,'dragover',{clientX:150,clientY:285});
  assert.ok(frame);
  frame(0);
  assert.ok(root.scrollTop>0);
  fire(lane,'drop');
  assert.equal(frame,undefined);
  assert.deepEqual(moves,[['a','today']]);
  dispose();
});
