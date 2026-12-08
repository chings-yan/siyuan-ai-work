import assert from 'node:assert/strict';
import test from 'node:test';
import {JSDOM} from 'jsdom';
import JSZip from 'jszip';
import {bookFile} from './helpers/reader-epub-fixture.ts';
import {readEpub,epubMarkdown} from '../src/reader/epub.ts';
const dom=new JSDOM('').window.document;
async function navigationBook(nav3=false,badAnchor=false){
 return bookFile(z=>{
  z.file('OPS/book.opf',`<package xmlns="http://www.idpf.org/2007/opf" version="${nav3?'3.0':'2.0'}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>合成书名</dc:title></metadata><manifest><item id="a" href="first.xhtml" media-type="application/xhtml+xml"/><item id="b" href="continuation.xhtml" media-type="application/xhtml+xml"/><item id="c" href="second.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="${nav3?'nav.xhtml':'toc.ncx'}" media-type="${nav3?'application/xhtml+xml':'application/x-dtbncx+xml'}" ${nav3?'properties="nav"':''}/></manifest><spine toc="nav"><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>`);
  z.file('OPS/first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>合成书名</title></head><body><p>版权页正文</p><a id="intro"/><p>序言</p><p>序言证据甲。</p></body></html>');
  z.file('OPS/continuation.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>合成书名</title></head><body><p>序言续文证据乙。</p></body></html>');
  z.file('OPS/second.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><head><title>合成书名</title></head><body><p id="one">第一章</p><p>章节证据丙。</p><p id="two">第二章</p><p>末尾证据丁。</p></body></html>');
  const rows=[['序言',`first.xhtml#${badAnchor?'missing':'intro'}`],['第一章','second.xhtml#one'],['第二章','second.xhtml#two']];
  if(nav3)z.file('OPS/nav.xhtml','<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>'+rows.map(([label,url])=>`<li><a href="${url}">${label}</a></li>`).join('')+'</ol></nav></body></html>');
  else z.file('OPS/toc.ncx','<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/"><navMap>'+rows.map(([label,url],i)=>`<navPoint id="n${i}"><navLabel><text>${label}</text></navLabel><content src="${url}"/></navPoint>`).join('')+'</navMap></ncx>');
 });
}
for(const nav3 of [false,true])test(`EPUB ${nav3?3:2} navigation joins split fragments and separates anchors without duplicating book titles`,async()=>{
 const book=await readEpub(await navigationBook(nav3),dom),md=epubMarkdown(book,new Map());
 assert.deepEqual([...md.matchAll(/^#+ (.+)$/gm)].map(m=>m[1]),['书前资料','序言','第一章','第二章']);
 for(const text of ['版权页正文','序言证据甲。','序言续文证据乙。','章节证据丙。','末尾证据丁。'])assert.equal(md.split(text).length-1,1);
 assert.ok(md.indexOf('序言证据甲')<md.indexOf('序言续文证据乙'));assert.ok(md.indexOf('序言续文证据乙')<md.indexOf('# 第一章'));
 assert.equal(book.chapters.find(c=>c.title==='序言')?.parts.some(p=>p.kind==='text'&&p.text==='序言续文证据乙。'),true);
});
test('a broken navigation anchor cannot silently assign content to the wrong chapter',async()=>{
 await assert.rejects(readEpub(await navigationBook(false,true),dom),/目录|锚点/);
});
test('formal navigation headings and in-body subheadings share the Reader heading budget',async()=>{
 const file=await navigationBook(),zip=await JSZip.loadAsync(await file.arrayBuffer());
 const original=await zip.file('OPS/first.xhtml')!.async('string');
 zip.file('OPS/first.xhtml',original.replace('</body>',Array.from({length:496},(_,i)=>'<h2>Subsection '+i+'</h2>').join('')+'</body>'));
 await assert.rejects(readEpub(new File([new Uint8Array(await zip.generateAsync({type:'uint8array'}))],'synthetic.epub'),dom),/499|容量/);
});
