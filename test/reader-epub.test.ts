import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import {JSDOM} from 'jsdom';
import {readEpub, epubMarkdown} from '../src/reader/epub.ts';

import {bookFile} from './helpers/reader-epub-fixture.ts';
const dom=new JSDOM('').window.document;
test('EPUB reads the OPF spine, preserves Chinese chapters/images and never imports active markup or remote links',async()=>{
  const book=await readEpub(await bookFile(),dom);
  assert.equal(book.title,'合成电子书');assert.deepEqual(book.authors,['测试作者']);
  assert.deepEqual(book.chapters.map(c=>c.title),['第一章','第二章']);
  assert.equal(book.images.length,1);
  const md=epubMarkdown(book,new Map([['OPS/p.png','assets/test.png']]));
  assert.ok(md.indexOf('# 第一章')<md.indexOf('# 第二章'));
  assert.match(md,/中文正文/);assert.match(md,/!\[实验图\]\(assets\/test.png\)/);
  assert.doesNotMatch(md,/DO_NOT_EXECUTE|https:|<script|onerror/);
  assert.equal(book.sha256.length,64);
});
test('encrypted EPUB, missing spine resources and malformed XML fail before an importer can write',async()=>{
  for(const edit of [(z:JSZip)=>z.file('META-INF/encryption.xml','<encrypted/>'),(z:JSZip)=>z.remove('OPS/first.xhtml'),
    (z:JSZip)=>z.file('OPS/first.xhtml','<html><body>&unknown;</body></html>')])
    await assert.rejects(readEpub(await bookFile(edit),dom));
});
test('archive traversal, external chapter resources and unsupported image formats cannot become local assets',async()=>{
  await assert.rejects(readEpub(await bookFile(z=>z.file('../outside','forbidden')),dom));
  await assert.rejects(readEpub(await bookFile(z=>z.file('OPS/first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><img src="https://example.test/x.png"/></body></html>')),dom));
  await assert.rejects(readEpub(await bookFile(z=>z.file('OPS/p.png','<script>bad</script>')),dom));
});
test('EPUB2 simple public DOCTYPE and text-only links remain readable; internal entities are rejected',async()=>{
  const good=await readEpub(await bookFile(z=>z.file('OPS/first.xhtml','<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.1//EN" "http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd"><html xmlns="http://www.w3.org/1999/xhtml"><body><p>正文 <a href="#note">注释</a></p></body></html>')),dom);
  assert.match(epubMarkdown(good,new Map()),/正文 注释/);
  await assert.rejects(readEpub(await bookFile(z=>z.file('OPS/first.xhtml','<!DOCTYPE html [<!ENTITY x "payload">]><html><body>&x;</body></html>')),dom));
});
test('incorrect ZIP entry sizes and checksums fail closed instead of returning a partial chapter',async()=>{
  for(const field of [16,24]){
    const original=await bookFile(),bytes=new Uint8Array(await original.arrayBuffer()),view=new DataView(bytes.buffer);
    for(let p=0;p<bytes.length-46;p++)if(view.getUint32(p,true)===0x02014b50){
      const len=view.getUint16(p+28,true),name=new TextDecoder().decode(bytes.slice(p+46,p+46+len));
      if(name==='OPS/first.xhtml'){view.setUint32(p+field,1,true);break;}
    }
    await assert.rejects(readEpub(new File([bytes],'damaged.epub'),dom));
  }
});
test('books beyond Reader heading capacity are rejected before any source creation, with no silent truncation',async()=>{
  const file=await bookFile(z=>z.file('OPS/first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body>'+Array.from({length:500},(_,i)=>'<h2>章节 '+i+'</h2><p>正文完整保留</p>').join('')+'</body></html>'));
  await assert.rejects(readEpub(file,dom),/499|不完整/);
});
test('a long EPUB keeps every chapter and its final evidence rather than applying a PDF page or AI context limit during import',async()=>{
  const file=await bookFile(z=>z.file('OPS/first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body>'+Array.from({length:400},(_,i)=>'<h2>章节 '+i+'</h2><p>'+('这是一段独立合成正文，用来检查导入覆盖。'.repeat(12))+' END_'+i+'</p>').join('')+'</body></html>'));
  const book=await readEpub(file,dom),markdown=epubMarkdown(book,new Map());
  assert.ok(markdown.length>60000);assert.equal((markdown.match(/END\\_\d+/g)||[]).length,400);
  assert.match(markdown,/END\\_399/);assert.match(markdown,/第二章论据/);
});
