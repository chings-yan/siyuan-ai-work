import { SiYuanReaderHost } from './host.ts';
import type { ReaderReadHost } from './types.ts';
import {MissingPdfAsset,pdfAssetUrl} from './pdf-attachment.ts';

export interface ReaderKernelPort {
  read: ReaderReadHost;
  call(path: string, body?: Record<string, unknown>): Promise<unknown>;
  uploadPdf?(sourceId:string,file:File,uploadName:string):Promise<unknown>;
  verifyPdf?(assetPath:string,file:File):Promise<void>;
  uploadAsset?(sourceId:string,file:File,uploadName:string):Promise<unknown>;
  verifyAsset?(assetPath:string,file:File):Promise<void>;
}
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);

/** Native operations only. No Bridge, model, filesystem grant or external URL access. */
export class ReaderKernel implements ReaderKernelPort {
  readonly read: SiYuanReaderHost;
  private readonly timeoutMs: number;
  constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init), private readonly options: {timeoutMs?: number;maxResponseBytes?:number} = {}) {
    this.timeoutMs = options.timeoutMs ?? 10000;
    if (!Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || this.timeoutMs > 60000) throw Error('无效的 Reader 请求时限');
    this.read = new SiYuanReaderHost(request, options);
  }
  async call(path: string, body: Record<string, unknown> = {}): Promise<unknown> {
    if (!/^\/api\/[a-zA-Z]+\/[a-zA-Z]+$/.test(path)) throw Error('无效的思源原生接口');
    return this.post(path,{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  }
  uploadPdf(sourceId:string,file:File,uploadName:string):Promise<unknown> {
    const form=new FormData();
    form.append('id',sourceId);form.append('file[]',file,uploadName);
    return this.post('/api/asset/upload',{body:form},file.size);
  }
  uploadAsset(sourceId:string,file:File,uploadName:string):Promise<unknown> {
    return this.uploadPdf(sourceId,file,uploadName);
  }
  async verifyAsset(assetPath:string,file:File):Promise<void> {
    if(!/^assets\/[a-zA-Z0-9/_-]+\.(?:epub|png|jpg|gif)$/.test(assetPath)||assetPath.includes('//'))throw Error('电子书资源路径无效');
    await this.timed(file.size,async signal=>{
      const response=await this.request('/'+assetPath,{method:'GET',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal});
      if(response.status!==200||response.redirected||!response.body)throw Error('电子书资源尚未完整读回');
      const reader=response.body.getReader();let offset=0;
      try{for(;;){const part=await reader.read();if(part.done)break;if(signal.aborted||offset+part.value.length>file.size)throw Error('电子书资源大小不符');
        const expected=new Uint8Array(await file.slice(offset,offset+part.value.length).arrayBuffer());
        if(expected.some((byte,i)=>byte!==part.value[i]))throw Error('电子书资源内容不符');offset+=part.value.length;}
        if(offset!==file.size)throw Error('电子书资源尚未完整读回');
      }finally{try{void reader.cancel().catch(()=>{});reader.releaseLock();}catch{/* aborted stream */}}
    });
  }
  async verifyPdf(assetPath:string,file:File):Promise<void> {
    const url=pdfAssetUrl(assetPath);
    await this.timed(file.size,async signal=>{
      const response=await this.request(url,{method:'GET',credentials:'same-origin',mode:'same-origin',redirect:'error',cache:'no-store',signal});
      if(response.status===404&&!response.redirected&&response.type!=='opaqueredirect')throw new MissingPdfAsset(assetPath);
      if(response.status!==200||response.redirected||!response.body)throw Error('未能读取思源已上传的 PDF 资源。');
      const reader=response.body.getReader();let offset=0;
      try{
        for(;;){
          const chunk=await reader.read();
          if(signal.aborted)throw Error('PDF 资源核验已过期。');
          if(chunk.done)break;
          const end=offset+chunk.value.length;
          if(end>file.size)throw Error('思源 PDF 与所选文件大小不符。');
          const expected=new Uint8Array(await file.slice(offset,end).arrayBuffer());
          if(expected.length!==chunk.value.length||expected.some((byte,i)=>byte!==chunk.value[i]))throw Error('思源 PDF 与所选文件内容不符。');
          offset=end;
        }
        if(offset!==file.size)throw Error('思源 PDF 资源尚未完整读回。');
      }finally{try{void reader.cancel().catch(()=>{});reader.releaseLock();}catch{/* aborted read */}}
    });
  }
  private async timed<T>(bytes:number,run:(signal:AbortSignal)=>Promise<T>):Promise<T>{
    const controller = new AbortController(); let timer: ReturnType<typeof setTimeout>;
    const timeout=Math.min(2_147_483_647,this.timeoutMs+Math.floor(bytes/(128*1024))*1000);
    const deadline = new Promise<never>((_, reject) => { timer = setTimeout(() => {controller.abort(); reject(Error('原生请求超时；写入结果待核验，请恢复原操作'));}, timeout); });
    try{return await Promise.race([run(controller.signal),deadline]);}finally{clearTimeout(timer!);controller.abort();}
  }
  private post(path:string,init:Pick<RequestInit,'body'|'headers'>,bytes=0):Promise<unknown>{
    return this.timed(bytes,async signal=>{
      const r = await this.request(path, {...init,method:'POST',credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal});
      if(r.status!==200 || r.redirected || !r.body || Number(r.headers.get('content-length'))>(this.options.maxResponseBytes??2*1024*1024))throw Error('思源原生响应不可用；未将其当作空数据');
      const reader=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});let text='',bytes=0;
      try {
        while(true){const chunk=await reader.read();if(signal.aborted)throw Error('原生请求已失效');if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>(this.options.maxResponseBytes??2*1024*1024))throw Error('原生响应超出完整性预算');text+=decoder.decode(chunk.value,{stream:true});}
        text+=decoder.decode();const value:unknown=JSON.parse(text);
        if(!object(value)||value.code!==0||!Object.hasOwn(value,'data'))throw Error(object(value)&&typeof value.msg==='string'?`思源拒绝操作：${value.msg}`:'思源原生响应格式错误');
        if(path==='/api/query/sql'&&(value.truncated!==false||typeof value.limit!=='number'||!Number.isSafeInteger(value.limit)||value.limit<0||!Array.isArray(value.data)||value.limit>0&&value.data.length>value.limit))throw Error('思源索引结果不完整，已停止操作');
        return value.data;
      } finally {try{void reader.cancel().catch(()=>{});reader.releaseLock();}catch{/* timeout may leave a read pending */}}
    });
  }
}
