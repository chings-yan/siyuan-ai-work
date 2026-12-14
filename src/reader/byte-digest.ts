// @noble/hashes v1.8.0, MIT. The package builder includes its complete license.
import {sha256} from '@noble/hashes/sha2';
import {bytesToHex} from '@noble/hashes/utils';

const WINDOW=64*1024;

export function incrementalHash(){
  // SiYuan desktop already provides Node. Only request the built-in digest,
  // never a file path or a renderer-to-main transfer of the book.
  const host=typeof window==='undefined'?undefined:window as Window&{
    require?:(id:string)=>typeof import('node:crypto');siyuan?:unknown
  };
  if(host?.siyuan&&typeof host.require==='function'){
    try{return host.require('node:crypto').createHash('sha256');}
    catch{/* The same SHA-256 runs locally in sandboxed web frontends. */}
  }
  return sha256.create();
}
const mismatch=()=>Error('PDF 原件读取不完整或字节大小已变化。');

/** Consume one verified stream. Only PDF.js consumers need a full destination.
 * Chromium transfers ownership of a BYOB buffer on every read, so recycle the
 * returned buffer, never the detached one. Older hosts supply their own chunks. */
export async function digestPdfStream(body:ReadableStream<Uint8Array>,length:number,
    destination?:Uint8Array,signal?:AbortSignal,observe?:(part:Uint8Array)=>void):Promise<string>{
  if(destination&&destination.byteLength!==length)throw mismatch();
  const hash=incrementalHash(),header=new Uint8Array(8);
  let byob:ReadableStreamBYOBReader|undefined,plain:ReadableStreamDefaultReader<Uint8Array>|undefined;
  try{byob=body.getReader({mode:'byob'});}catch{plain=body.getReader();}
  const reader=byob??plain!;
  const stop=()=>{void reader.cancel().catch(()=>{});};
  signal?.addEventListener('abort',stop,{once:true});
  let offset=0,finished=false;
  try{
    let window=byob?new Uint8Array(WINDOW):undefined;
    let deadline=performance.now()+16;
    for(;;){
      signal?.throwIfAborted();
      const chunk=byob?await byob.read(window!):await plain!.read();
      signal?.throwIfAborted();
      if(chunk.done){finished=true;break;}
      const view=chunk.value;
      if(offset+view.byteLength>length)throw mismatch();
      if(offset<header.length)header.set(view.subarray(0,header.length-offset),offset);
      destination?.set(view,offset);
      for(let start=0;start<view.length;start+=WINDOW){
        const part=view.subarray(start,start+WINDOW);
        hash.update(part);observe?.(part);
        // Cached streams can deliver hundreds of chunks without a macrotask.
        if(performance.now()>deadline){
          await new Promise<void>(resolve=>setTimeout(resolve,0));
          signal?.throwIfAborted();deadline=performance.now()+16;
        }
      }
      offset+=view.byteLength;
      if(byob)window=new Uint8Array(view.buffer as ArrayBuffer);
    }
    if(offset!==length)throw mismatch();
    if(!/^%PDF-[12]\.\d$/.test(String.fromCharCode(...header)))throw Error('PDF 原件格式损坏，无法解析文字。');
    return bytesToHex(hash.digest());
  }finally{
    signal?.removeEventListener('abort',stop);
    if(!finished)stop();
    reader.releaseLock();
    hash.destroy();
  }
}

/** Hash an existing EPUB archive without asking WebCrypto to clone the book. */
export async function digestArchive(bytes:Uint8Array):Promise<string>{
  const hash=incrementalHash();
  try{
    let deadline=performance.now()+16;
    for(let start=0;start<bytes.length;start+=WINDOW){
      hash.update(bytes.subarray(start,start+WINDOW));
      if(performance.now()>deadline){
        await new Promise<void>(resolve=>setTimeout(resolve,0));deadline=performance.now()+16;
      }
    }
    return bytesToHex(hash.digest());
  }finally{hash.destroy();}
}
