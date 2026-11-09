import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {insertReferenceAtCaret,renumberReferenceMarkers} from '../src/reference-composer.ts';
import type {Reference} from '../src/references.ts';
const ref=(id:string):Reference=>({id,blockId:id,documentRootId:'fictional-doc',documentTitle:'虚构来源',selectedText:'保留上方原文',startOffset:null,endOffset:null,capturedBlockKramdown:'原文',expectedOriginal:'原文',createdAt:'now'});
test('explicit insertion preserves selected prose and includes only compact reference number',()=>{
 const dom=new JSDOM('<textarea>前文 后文</textarea>');try{const input=dom.window.document.querySelector('textarea')!;input.setSelectionRange(2,3);assert.deepEqual(insertReferenceAtCaret(input,ref('a'),2),{text:'前文 【引用2】后文',cursor:8});}finally{dom.window.close();}
});
test('deletion renumbers complete compact markers in one pass and preserves legacy free text and cursor',()=>{
 const dom=new JSDOM('<textarea></textarea>');try{const input=dom.window.document.querySelector('textarea')!;input.value='【引用1】【引用2】【引用3】 普通引用2 【引用2：旧原文】 【引用20】';input.setSelectionRange(15,15);const a=ref('a'),b=ref('b'),c=ref('c');assert.deepEqual(renumberReferenceMarkers(input,[a,b,c],[b,c]),{text:'【引用1】【引用2】 普通引用2 【引用2：旧原文】 【引用20】',cursor:10,end:10});}finally{dom.window.close();}
});
