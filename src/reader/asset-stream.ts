const WINDOW=64*1024;

/** Read the same immutable Blob for hashing and post-upload verification.
 * BYOB keeps large files bounded and reuses each transferred backing buffer.
 * Older hosts may only have Blob.slice and arrayBuffer. */
function blobReader(blob:Blob,signal:AbortSignal){
  let reader:ReadableStreamBYOBReader|undefined;
  if(typeof blob.stream==='function'){
    let stream:ReadableStream<Uint8Array>|undefined;
    try{
      stream=blob.stream();
      reader=stream.getReader({mode:'byob'});
    }catch{void stream?.cancel().catch(()=>{});}
  }
  const cancel=()=>{if(reader)void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  let offset=0,buffer=reader?new Uint8Array(WINDOW):undefined;
  return {
    async read(){
      const bytes=reader?(await reader.read(buffer!)).value:
        new Uint8Array(await blob.slice(offset,offset+WINDOW).arrayBuffer());
      signal.throwIfAborted();
      if(!bytes?.length||bytes.length>blob.size-offset)throw Error('本地文件未完整读回。');
      offset+=bytes.length;
      if(reader)buffer=new Uint8Array(bytes.buffer as ArrayBuffer);
      return bytes;
    },
    close(){signal.removeEventListener('abort',cancel);cancel();reader?.releaseLock();}
  };
}

/** Check bytes, not just lengths or digests. A response may have completely
 * different chunk boundaries than the local file. Stop on first mismatch. */
export async function verifyAssetStream(body:ReadableStream<Uint8Array>,file:Blob,signal:AbortSignal,
    errors:{size:string;content:string;short:string}){
  const reader=body.getReader(),source=blobReader(file,signal);
  let offset=0,expected:Uint8Array=new Uint8Array(0),cursor=0;
  const cancel=()=>{void reader.cancel().catch(()=>{});};
  signal.addEventListener('abort',cancel,{once:true});
  try{
    for(;;){
      signal.throwIfAborted();
      const chunk=await reader.read();
      signal.throwIfAborted();
      if(chunk.done)break;
      const bytes=chunk.value;
      if(bytes.length>file.size-offset)throw Error(errors.size);
      for(let i=0;i<bytes.length;){
        if(cursor===expected.length){expected=await source.read();cursor=0;signal.throwIfAborted();}
        const end=Math.min(bytes.length,i+expected.length-cursor);
        while(i<end)if(bytes[i++]!==expected[cursor++])throw Error(errors.content);
      }
      offset+=bytes.length;
    }
    if(offset!==file.size)throw Error(errors.short);
  }finally{signal.removeEventListener('abort',cancel);cancel();reader.releaseLock();source.close();}
}

export async function readAssetWindows(file:Blob,signal:AbortSignal,consume:(bytes:Uint8Array)=>void){
  const source=blobReader(file,signal);
  try{
    let deadline=performance.now()+16;
    for(let offset=0;offset<file.size;){
      signal.throwIfAborted();
      const bytes=await source.read();signal.throwIfAborted();
      consume(bytes);offset+=bytes.length;
      if(performance.now()>deadline){
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        signal.throwIfAborted();deadline=performance.now()+16;
      }
    }
  }finally{source.close();}
}
