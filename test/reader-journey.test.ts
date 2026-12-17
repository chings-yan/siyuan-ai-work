import test from 'node:test';
import assert from 'node:assert/strict';
import {ReadingRoute,guideBindings} from '../src/reader/reading-route.ts';
import type {ChapterGuide} from '../src/reader/document-analysis-service.ts';

const headings=[{id:'p',parentId:null,level:1,text:'第一部分'},
 {id:'a',parentId:'p',level:2,text:'第一章'}, {id:'b',parentId:'a',level:3,text:'案例'},
 {id:'p2',parentId:null,level:1,text:'第二部分'},
 {id:'c',parentId:'p2',level:2,text:'第二章'},{id:'d',parentId:'c',level:3,text:'案例'}];
const chapter=(title:string,unit:number,ready=true):ChapterGuide=>({id:'job-'+unit,title,unit,ready,questions:[{
 id:'q'+unit,question:'问题'+unit,answer:'概念｜学习。\n边界｜条件'+unit,reflection:'开放追问',support:[{id:'D'+unit,quote:'原句'+unit}]
}]});

test('previous and next chapter traverse parts without swallowing intervening material in section mode',()=>{
 const route=new ReadingRoute(headings);
 assert.equal(route.at('b').targets.next.id,'p2');assert.equal(route.at('b').targets['next-chapter']?.id,'c');
 assert.equal(route.at('d').targets['previous-chapter']?.id,'a');
 assert.equal(route.at('d').targets.next,undefined);
});

test('a duplicated leaf can bind by hierarchy, never by index, conflicting paths or bare title',()=>{
 const full=chapter('第一部分 › 第一章 › 案例',7);
 const matches=guideBindings(headings,[full,chapter('案例',6),chapter('外部章节 › 第一章',22)]);
 assert.equal(matches.bySource.get('b'),full);
 assert.equal(matches.bySource.has('d'),false);
 assert.equal(matches.bySource.has('a'),false);
 assert.equal(guideBindings(headings,[full,chapter(full.title,9)]).bySource.size,0);
});

test('a local graph preserves checked quotes, excludes pending answers and isolates PDF from article headings',async()=>{
 const {buildGuideGraph}=await import('../src/reader/guide-graph.ts');
 const chapters=[chapter('第一部分 › 第一章 › 案例',7),chapter('第二章',10,false)];
 const graph=buildGuideGraph('书',headings,chapters,false);
 assert.equal(graph.sections.get('job-7')?.id,'section-7');assert.equal(graph.owners.get('section-7')?.id,'a');
 const data=JSON.stringify(graph.tree);
 assert.match(data,/原句7/);assert.match(data,/开放追问/);assert.doesNotMatch(data,/原句10|条件10/);
 const pdf=buildGuideGraph('PDF',headings,[chapter('PDF 第 1–20 页',1)],true);
 assert.equal(pdf.owners.size,0);assert.doesNotMatch(JSON.stringify(pdf.tree),/案例/);
});
