import JSZip from 'jszip';
export async function bookFile(change?:(zip:JSZip)=>void) {
  const zip=new JSZip();
  zip.file('mimetype','application/epub+zip');
  zip.file('META-INF/container.xml','<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
  zip.file('OPS/book.opf','<package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>合成电子书</dc:title><dc:creator>测试作者</dc:creator></metadata><manifest><item id="a" href="second.xhtml" media-type="application/xhtml+xml"/><item id="b" href="first.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="p.png" media-type="image/png"/></manifest><spine><itemref idref="b"/><itemref idref="a"/></spine></package>');
  zip.file('OPS/second.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第二章</h1><p>第二章论据。</p></body></html>');
  zip.file('OPS/first.xhtml','<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>第一章</h1><p>中文正文 &amp; 证据。</p><img src="p.png" alt="实验图"/><script>DO_NOT_EXECUTE()</script><a href="https://untrusted.example/">参考文字</a></body></html>');
  zip.file('OPS/p.png',new Uint8Array([137,80,78,71,13,10,26,10,0]));
  change?.(zip);
  return new File([new Uint8Array(await zip.generateAsync({type:'uint8array',compression:'DEFLATE'}))],'合成.epub',{type:'application/epub+zip'});
}
