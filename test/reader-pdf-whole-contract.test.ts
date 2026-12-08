import test from 'node:test';
import assert from 'node:assert/strict';
import {checkedPdfMapScope} from '../scripts/reader-map-passages.mjs';
import {readingGenerationPrompt} from '../scripts/reader-map-a2a-protocol.mjs';
import {isReaderPdfQuestionMaterial,pdfQuestionEvidence} from '../src/reader/pdf-question.ts';
const scope={kind:'pdf-document',attachmentDocumentId:'20261204000000-pdf0001',assetPath:'assets/synthetic.pdf',fileDigest:'a'.repeat(64),totalPages:2,fromPage:1,toPage:2,analysisDigest:'b'.repeat(64)};
test('whole PDF scopes keep analysis identity and cannot masquerade as selected-page scopes',()=>{
 assert.deepEqual(checkedPdfMapScope(scope,'20261204000000-source1'),scope);
 assert.throws(()=>checkedPdfMapScope({...scope,fromPage:2},'20261204000000-source1'));
 assert.throws(()=>checkedPdfMapScope({...scope,kind:'pdf-pages'},'20261204000000-source1'));
});
test('whole QA material preserves synthesis separately from original physical page evidence',()=>{
 const text='[PDF 第 1 页]\n原句\n\n[PDF 第 2 页]\n';
 const v={kind:'pdf-document',attachmentDocumentId:scope.attachmentDocumentId,sha256:scope.fileDigest,fromPage:1,toPage:2,analysisDigest:scope.analysisDigest,documentId:'20261204000000-source1',title:'合成全文',digest:'c'.repeat(64),pageCount:2,text,pages:[{page:1,start:12,end:14},{page:2,start:text.length,end:text.length}],documentContext:'{"summary":"合成概要"}'};
 // Use the marker's real UTF-16 length rather than a handwritten offset.
 v.pages[0].start=text.indexOf('原句');v.pages[0].end=v.pages[0].start+2;
 assert.ok(isReaderPdfQuestionMaterial(v));assert.equal(pdfQuestionEvidence(v as any).kind,'pdf-document');
 assert.ok(!isReaderPdfQuestionMaterial({...v,analysisDigest:'invalid'}));
 assert.ok(!isReaderPdfQuestionMaterial({...v,kind:'pdf-pages'}));
});
test('whole-map prompt explicitly separates merged synthesis from original quotation evidence',()=>{
 const text='[PDF 第 1 页]\n原文条件。';
 const p=readingGenerationPrompt({sourceTitle:'合成全文',text,qualityVersion:2,sourceKind:'pdf-document',pdfPages:[{page:1,start:text.indexOf('原文'),end:text.length}],documentContext:'{"summary":"不作为逐字引文"}'} as any);
 assert.match(p.instructions,/整份|全文/);assert.match(p.instructions,/概要|概括/);
 assert.match(p.material,/documentContext/);assert.doesNotMatch(p.instructions,/不能声称已阅读整本书/);
});
