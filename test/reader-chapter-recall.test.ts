import test from 'node:test';
import assert from 'node:assert/strict';
import {RecallDeck,recallScope} from '../src/reader/chapter-recall.ts';

const headings=['第1章 决策','假设','成本','第2章 方法','假设'].map((text,i)=>({
  id:'h'+i,text,level:i%3?2:1,parentId:i%3?'h'+(i<3?0:3):null
}));
const context={title:'书',headings,notes:[],currentId:'h1',sourceReady:true,noteReady:true,pdf:false};
const rows=headings.map((h,i)=>({
  id:'s'+i,title:(h.parentId?headings[i<3?0:3].text+' › ':'')+h.text,unit:10+i,ready:true,
  questions:[0,1,2].map(j=>({id:'q'+j,question:'问题'+i+j,answer:'观点'+i+j,support:[]}))
}));
test('a shuffled deck spans sections without replacement, excludes other chapters and drills only mistakes',()=>{
 const scope=recallScope(context,rows,rows[1]);
 assert.equal(scope.title,'第1章 决策');assert.equal(scope.cards.length,9);
 assert.equal(scope.related?.id,'s3');
 const deck=new RecallDeck(scope,()=>0.1),first=deck.card;
 deck.rate(true);assert.equal(deck.completed,0);
 const seen=new Set();
 for(let i=0;i<3;i++){
   const sections=new Set();
   for(let j=0;j<3;j++){
     sections.add(deck.card.sourceId);seen.add(deck.card.question.question);
     assert.equal(deck.revealed,false);deck.reveal();deck.rate(i!==0||j!==0);
   }
   assert.deepEqual(sections,new Set(['h0','h1','h2']));assert.equal(deck.card,undefined);
   if(i===0){
     assert.equal(deck.retryCount,1);deck.draw(true);
     assert.equal(deck.count,1);assert.equal(deck.card,first);deck.reveal();deck.rate(true);assert.equal(deck.retryCount,0);
   }
   if(i<2)deck.draw();
 }
 assert.equal(deck.remaining,0);assert.equal(seen.size,9);
 deck.draw();assert.equal(deck.count,3);
});
test('only prepared distinct cards, no guessed chapters or article headings for PDF',()=>{
 const copy=structuredClone(rows);
 copy[0].ready=false;copy[2].questions[0]=copy[1].questions[0];
 assert.equal(recallScope(context,copy,copy[0]).cards.length,5);
 assert.equal(recallScope({...context,pdf:true},copy,copy[1]).cards.length,3);
 copy[1].title='假设';
 const scope=recallScope(context,copy,copy[1]);
 assert.equal(scope.cards.length,3);assert.equal(scope.cards[0].sourceId,undefined);
});
