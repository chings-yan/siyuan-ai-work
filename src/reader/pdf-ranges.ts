import {digestPdfStream,incrementalHash} from './byte-digest.ts';
import {bytesToHex} from '@noble/hashes/utils';

export const RANGE_SIZE=256*1024;
// A page dictionary can be hundreds of KB away from the next one when
// scanned images sit between pages. Asking PDF.js for verification-sized
// ranges would load every image just to walk the page tree.
const PART=8192;
const MAX_HINTS=4*1024*1024/PART;
function objectMarker(bytes:Uint8Array){
  // A hint for retention only. Parsing and page ordering stay with PDF.js.
  for(let i=bytes.indexOf(111);i>=0;i=bytes.indexOf(111,i+1)){
    if(bytes[i+1]===98&&bytes[i+2]===106&&(bytes[i-1]===32||bytes[i-1]===100))return true;
  }
  return false;
}
export interface PdfTransport {
  requestDataRange(start:number,end:number):void;
  onDataRange(start:number,bytes:Uint8Array):void;
  abort():void;
}
export type PdfTransportFactory=new(length:number,initial:Uint8Array)=>PdfTransport;

const changed=()=>Error('PDF 原件分段与已核验内容不符，请重新读取。');
const options:RequestInit={credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store'};

/** Only used after the caller verifies the entire SHA-256. The host can replace
 * a file between requests. Never give PDF.js an unchecked byte, even for a
 * partial first/last block. No block or digest is persisted across operations. */
export class PdfRangeIndex {
  private readonly hints=new Map<number,Uint8Array>();
  private readonly digests:string[]=[];
  private readonly block=new Uint8Array(RANGE_SIZE);
  private used=0;
  private received=0;
  constructor(private readonly length:number){}
  private digest(bytes:Uint8Array){
    const hash=incrementalHash();
    try{hash.update(bytes);return bytesToHex(hash.digest());}finally{hash.destroy();}
  }
  append=(bytes:Uint8Array)=>{
    let at=0;
    while(at<bytes.length){
      const size=Math.min(bytes.length-at,RANGE_SIZE-this.used);
      this.block.set(bytes.subarray(at,at+size),this.used);
      this.received+=size;this.used+=size;at+=size;
      if(this.used===RANGE_SIZE||this.received===this.length){
        const begin=this.received-this.used;
        for(let pos=0;pos<this.used&&this.hints.size<MAX_HINTS;pos+=PART){
          const piece=this.block.subarray(pos,Math.min(this.used,pos+PART));
          if(objectMarker(piece))this.hints.set(begin+pos,piece.slice());
        }
        this.digests.push(this.digest(this.block.subarray(0,this.used)));
        this.used=0;
      }
    }
  };
  open(factory:PdfTransportFactory,url:string,sha256:string,request:typeof fetch,signal:AbortSignal){
    if(this.received!==this.length||this.used)throw changed();
    this.block.fill(0);
    const range=new factory(this.length,new Uint8Array(0));
    const local=new AbortController();
    let recent:{offset:number;bytes:Uint8Array}|undefined;
    let fallback:Uint8Array|undefined;
    const close=()=>{
      local.abort();signal.removeEventListener('abort',close);
      this.hints.clear();recent=undefined;fallback=undefined;
    };
    signal.throwIfAborted();
    signal.addEventListener('abort',close,{once:true});
    let fail!:(error:unknown)=>void;
    const failure=new Promise<never>((_,reject)=>{fail=reject;});
    const load=async(start:number,end:number)=>{
      local.signal.throwIfAborted();
      if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||end>this.length)throw changed();
      if(fallback)return fallback.slice(start,end);
      // Never transfer ownership of the retained buffer into the PDF worker.
      if(recent&&start>=recent.offset&&end<=recent.offset+recent.bytes.length){
        return recent.bytes.slice(start-recent.offset,end-recent.offset);
      }
      const hint=this.hints.get(start);
      if(hint&&end-start<=hint.length)return hint.slice(0,end-start);
      const first=Math.floor(start/RANGE_SIZE)*RANGE_SIZE;
      const last=Math.min(Math.ceil(end/RANGE_SIZE)*RANGE_SIZE,this.length);
      const response=await request(url,{...options,signal:local.signal,headers:{Range:'bytes='+first+'-'+(last-1)}});
      if(!response.body||response.redirected||response.type==='opaqueredirect')throw changed();
      // A server which ignores Range may return the entire file. Verify it
      // again and serve slices of that single copy until PDF.js is destroyed.
      if(response.status===200){
        const all=new Uint8Array(this.length);
        if(await digestPdfStream(response.body,this.length,all,local.signal)!==sha256)throw changed();
        fallback=all;return all.slice(start,end);
      }
      if(response.status!==206||response.headers.get('content-range')!=='bytes '+first+'-'+(last-1)+'/'+this.length)throw changed();
      const reader=response.body.getReader(),bytes=new Uint8Array(last-first);
      let pos=0;
      try{
        for(;;){
          const part=await reader.read();local.signal.throwIfAborted();
          if(part.done)break;
          if(pos+part.value.length>bytes.length)throw changed();
          bytes.set(part.value,pos);pos+=part.value.length;
        }
      }finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
      if(pos!==bytes.length)throw changed();
      for(let offset=0;offset<bytes.length;offset+=RANGE_SIZE){
        if(this.digest(bytes.subarray(offset,offset+RANGE_SIZE))!==this.digests[(first+offset)/RANGE_SIZE])throw changed();
      }
      if(first===start&&last===end)return bytes;
      if(bytes.length<=RANGE_SIZE)recent={offset:first,bytes};
      return bytes.slice(start-first,end-first);
    };
    let queue=Promise.resolve();
    range.requestDataRange=(start,end)=>{
      // A bounded queue prevents parallel responses from rebuilding the book in RAM.
      queue=queue.then(async()=>{
        if(local.signal.aborted)return;
        const bytes=await load(start,end);
        if(!local.signal.aborted)range.onDataRange(start,bytes);
      }).catch(error=>{if(!local.signal.aborted){close();fail(error);}});
    };
    range.abort=close;
    return {source:{range,rangeChunkSize:PART,disableStream:true,disableAutoFetch:true},failure,close};
  }
}
