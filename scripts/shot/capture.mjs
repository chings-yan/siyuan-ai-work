const PNG=[137,80,78,71,13,10,26,10];
const MAX_BYTES=10*1024*1024, MAX_PIXELS=16000000;
const fail=code=>Object.assign(new Error(code),{code});
const eq=(a,b,o=0)=>b.every((v,i)=>a[i+o]===v);
const ascii=(b,o,n)=>String.fromCharCode(...b.subarray(o,o+n));
function dimensions(bytes,mime){
 const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 if(mime==='image/png'&&bytes.length>=24&&ascii(bytes,12,4)==='IHDR')return [v.getUint32(16),v.getUint32(20)];
 if(mime==='image/jpeg'){
  let i=2;while(i+4<bytes.length){if(bytes[i++]!==255)break;while(bytes[i]===255)i++;const m=bytes[i++];if(m===0xd9||m===0xda)break;if(m>=0xd0&&m<=0xd7)continue;const len=v.getUint16(i);if(len<2||i+len>bytes.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(m)&&len>=7)return [v.getUint16(i+5),v.getUint16(i+3)];i+=len}
 }
 if(mime==='image/webp'&&bytes.length>=30){const a=ascii(bytes,12,4);if(a==='VP8X')return [1+bytes[24]+(bytes[25]<<8)+(bytes[26]<<16),1+bytes[27]+(bytes[28]<<8)+(bytes[29]<<16)];if(a==='VP8 '&&eq(bytes,[0x9d,0x01,0x2a],23))return [v.getUint16(26,true)&0x3fff,v.getUint16(28,true)&0x3fff];if(a==='VP8L'&&bytes[20]===0x2f)return [1+(bytes[21]|(bytes[22]&0x3f)<<8),1+((bytes[22]>>6)|bytes[23]<<2|(bytes[24]&15)<<10)]}
 throw fail('IMAGE_DIMENSIONS_INVALID');
}
export function validateImage(capture){
 const bytes=capture?.bytes;if(!(bytes instanceof Uint8Array)||bytes.length<24||bytes.length>MAX_BYTES)throw fail('IMAGE_SIZE_INVALID');
 const actual=eq(bytes,PNG)?'image/png':eq(bytes,[255,216,255])?'image/jpeg':ascii(bytes,0,4)==='RIFF'&&ascii(bytes,8,4)==='WEBP'?'image/webp':'';
 if(!actual||actual!==capture.mime)throw fail('IMAGE_FORMAT_INVALID');
 const [width,height]=dimensions(bytes,actual);if(width<8||height<8||width*height>MAX_PIXELS||width>8192||height>8192)throw fail('IMAGE_DIMENSIONS_INVALID');
 // Do not retain File names/paths, metadata or clipboard contents beyond user's selection.
 return {id:typeof capture.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(capture.id)?capture.id:crypto.randomUUID(),mime:actual,bytes,width,height};
}
export async function fileToCapture(file){
 if(!file||typeof file.arrayBuffer!=='function'||file.size>MAX_BYTES)throw fail('IMAGE_SIZE_INVALID');
 return validateImage({mime:file.type,bytes:new Uint8Array(await file.arrayBuffer())});
}
export function bindCaptureSources({zone,input,onFiles,onError,signal}) {
 const accept=async files=>{try{if(files.length>8)throw fail('TOO_MANY_IMAGES');const captures=await Promise.all(Array.from(files).map(fileToCapture));if(signal?.aborted)return;onFiles(captures)}catch(e){onError(e.code||'IMAGE_READ_FAILED')}};
 input.addEventListener('change',()=>{if(input.files?.length)void accept(input.files);input.value=''}, {signal});
 zone.addEventListener('paste',e=>{const imgs=Array.from(e.clipboardData?.items??[]).filter(i=>i.kind==='file'&&i.type.startsWith('image/')).map(i=>i.getAsFile()).filter(Boolean);if(!imgs.length)return;e.preventDefault();void accept(imgs)}, {signal});
 zone.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()}, {signal});
 zone.addEventListener('drop',e=>{if(e.dataTransfer?.files?.length){e.preventDefault();void accept(e.dataTransfer.files)}}, {signal});
}
