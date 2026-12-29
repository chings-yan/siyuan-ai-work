import {hasVerifiedReadback} from '../work/plugin-storage.ts';
import {PdfJobWatch} from './pdf-job-watch.ts';
import {aiTaskChanged} from './ai-task-labels.ts';
import type {StoragePort} from '../work/store.ts';
import {isValidDocumentRootId} from '../core.ts';
import {pdfAssetUrl,isPdfFileName} from './pdf-attachment.ts';
import type {ReaderPdfTextService,ReaderPdfTextInfo,ReaderPdfOcrProgress} from './pdf-text.ts';

export const PDF_JOBS_KEY='reader-pdf-jobs-v1';
export type PdfJobState='queued'|'running'|'paused'|'error'|'completed';
export interface PdfJob {
  info:ReaderPdfTextInfo;state:PdfJobState;runId:string;completed:number;page:number;
  stage:NonNullable<ReaderPdfOcrProgress['stage']>;cached:number;ocr:number;
  elapsedMs:number;updatedAt:number;error:string;
}
type Ledger={schema:1;jobs:PdfJob[]};
type Options={pdf:ReaderPdfTextService;storage:StoragePort;namespace:string;locks?:LockManager};
const invalid=()=>Error('资料处理记录损坏或版本不兼容，已保留原记录。');
const obj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).sort().join()===keys.sort().join();
const uint=(v:unknown):v is number=>Number.isSafeInteger(v)&&Number(v)>=0;
const key=(w:string,s:string)=>w+':'+s;
const id=(j:PdfJob)=>key(j.info.workId,j.info.sourceDocumentId);
export function samePdfJobOriginal(a:ReaderPdfTextInfo,b:ReaderPdfTextInfo){
  return (['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','primary','sha256','bytes','pageCount'] as const).every(k=>a[k]===b[k]);
}
function ledger(value:unknown):Ledger {
  if(value===undefined)return {schema:1,jobs:[]};
  if(!obj(value)||!exact(value,['schema','jobs'])||value.schema!==1||!Array.isArray(value.jobs)||value.jobs.length>512)throw invalid();
  for(const row of value.jobs){
    if(!obj(row)||!exact(row,['info','state','runId','completed','page','stage','cached','ocr','elapsedMs','updatedAt','error'])||!obj(row.info))throw invalid();
    const p=row.info;
    if(!exact(p,['workId','sourceDocumentId','attachmentDocumentId','assetPath','fileName','sha256','bytes','pageCount',...(p.primary===undefined?[]:['primary'])])||
      ![p.workId,p.sourceDocumentId,p.attachmentDocumentId].every(v=>typeof v==='string'&&isValidDocumentRootId(v))||
      typeof p.assetPath!=='string'||typeof p.fileName!=='string'||!isPdfFileName(p.fileName)||typeof p.sha256!=='string'||!/^[a-f0-9]{64}$/.test(p.sha256)||
      !uint(p.bytes)||p.bytes<1||p.bytes>128*1024*1024||!uint(p.pageCount)||p.pageCount<1||p.pageCount>1000||p.primary!==undefined&&typeof p.primary!=='boolean')throw invalid();
    try{pdfAssetUrl(p.assetPath);}catch{throw invalid();}
    if(!['queued','running','paused','error','completed'].includes(String(row.state))||typeof row.runId!=='string'||!/^[a-f0-9-]{36}$/.test(row.runId)||
      ![row.completed,row.page,row.cached,row.ocr,row.elapsedMs,row.updatedAt].every(uint)||Number(row.completed)>p.pageCount||Number(row.page)>p.pageCount||
      Number(row.cached)>p.pageCount||Number(row.ocr)>p.pageCount||!['cache','text','render','ocr','save','ready'].includes(String(row.stage))||
      typeof row.error!=='string'||row.error.length>1000||row.state==='completed'&&row.completed!==p.pageCount)throw invalid();
  }
  const result=value as unknown as Ledger;
  if(new Set(result.jobs.map(id)).size!==result.jobs.length)throw invalid();
  return structuredClone(result);
}
/** Plugin-owned OCR queue. Persisted states are progress, never authority to publish AI evidence. */
export class ReaderPdfJobs {
  private state:Ledger={schema:1,jobs:[]};
  private readonly changes=new Set<()=>void>();
  private readonly listeners=new Set<(jobs:readonly PdfJob[])=>void>();
  private readonly lifetime=new AbortController();
  private readonly locks:LockManager|undefined;
  private startup?:Promise<void>;private worker?:Promise<void>;private watch?:PdfJobWatch;
  private paint?:ReturnType<typeof setTimeout>;
  private active?:{job:PdfJob;controller:AbortController;started:number;baseElapsed:number;cached:Set<number>;ocr:Set<number>};
  private closed=false;private failure?:Error;private readonly writes=new Set<Promise<void>>();private refreshing=false;
  private hostExiting=false;private workerCancel?:AbortController;
  constructor(private readonly options:Options){this.locks=options.locks??globalThis.navigator?.locks;}
  get error(){return this.failure?.message;}
  get suspended(){return this.hostExiting;}
  setHostExiting(exiting:boolean){
    if(this.closed||this.hostExiting===exiting)return;this.hostExiting=exiting;
    if(exiting){this.workerCancel?.abort();this.active?.controller.abort();this.emit();}
    else void this.refresh().then(()=>{if(!this.closed){this.failure=undefined;this.kick();}}).catch(e=>this.fail(e));
  }
  get(workId:string,sourceId:string){
    const row=this.state.jobs.find(j=>id(j)===key(workId,sourceId));
    return row?this.snapshot(row):undefined;
  }
  private snapshot(j:PdfJob){
    const a=this.active;
    return structuredClone(a&&id(j)===id(a.job)&&j.runId===a.job.runId&&j.state==='running'?{...a.job,elapsedMs:this.elapsed(a)}:j);
  }
  private hasWork(){return this.state.jobs.some(j=>j.state==='queued'||j.state==='running');}
  list(recentCompleted?:number):readonly PdfJob[]{
    const jobs=this.state.jobs;
    if(recentCompleted===undefined||jobs.length<=recentCompleted)return jobs.map(j=>this.snapshot(j));
    // Keep the complete ledger in the PDF panel. The central status view only
    // needs recent results, so trim before cloning any worker metadata.
    const active=jobs.filter(j=>j.state!=='completed');
    const recent=jobs.filter(j=>j.state==='completed').sort((a,b)=>b.updatedAt-a.updatedAt).slice(0,recentCompleted);
    return [...active,...recent].map(j=>this.snapshot(j));
  }
  subscribe(listener:(jobs:readonly PdfJob[])=>void){this.listeners.add(listener);listener(this.list());return ()=>{this.listeners.delete(listener);};}
  // Task overview requests its own projection only when visible. Don't
  // clone a second copy of the entire ledger just to signal invalidation.
  observeChanges(fn:()=>void){this.changes.add(fn);return ()=>{this.changes.delete(fn);};}
  private progress(){
    // The worker updates its snapshot synchronously. Only the UI is sampled.
    if(!this.listeners.size&&!this.changes.size||this.closed||this.paint!==undefined)return;
    this.paint=setTimeout(()=>this.emit(),120);this.paint.unref?.();
  }
  private emit(){
    clearTimeout(this.paint);this.paint=undefined;
    for(const fn of this.changes)try{fn();}catch{/* observer only */}
    for(const fn of this.listeners){try{fn(this.list());}catch{/* A detached view must not kill the worker. */}}}
  private elapsed(a:NonNullable<ReaderPdfJobs['active']>){return a.baseElapsed+Math.max(0,Date.now()-a.started);}
  private fail(e:unknown){this.failure=e instanceof Error?e:Error(String(e));this.active?.controller.abort();this.emit();}
  private async read(){return ledger(await this.options.storage.loadData(PDF_JOBS_KEY));}
  private mutate(fn:(state:Ledger)=>void){
    if(!this.locks)return Promise.reject(Error('当前宿主缺少资料处理写入锁。'));
    const run=Promise.resolve(this.locks.request('hermes-pdf-jobs-store:'+this.options.namespace,async()=>{
      const state=await this.read();const before=JSON.stringify(state);fn(state);ledger(state);
      const changed=JSON.stringify(state)!==before;
      if(changed){try{await this.options.storage.saveData(PDF_JOBS_KEY,state);if(!hasVerifiedReadback(this.options.storage)&&JSON.stringify(await this.read())!==JSON.stringify(state))throw Error('资料处理记录保存后核验失败。');}catch(e){this.fail(e);throw e;}}
      this.state=state;
      if(changed)this.watch?.published(this.hasWork());
      this.emit();
    }));
    // Drain operations on unload; a caller's rejected validation is not an outstanding write.
    this.writes.add(run);
    const done=()=>{this.writes.delete(run);};
    void run.then(done,done);return run;
  }
  start():Promise<void>{
    return this.startup??=this.refresh().then(()=>{
      if(this.closed)return;
      this.watch=new PdfJobWatch(this.options.namespace,()=>this.refresh().catch(e=>this.fail(e)));
      this.watch.start(this.hasWork());this.kick();
    }).catch(e=>{this.fail(e);throw e;});
  }
  async refresh(){
    if(this.closed||this.refreshing)return;this.refreshing=true;
    try{
      if(!this.locks)throw Error('当前宿主缺少资料处理写入锁。');
      // Read under the same lock as writes so a slow read cannot roll back local state.
      await this.locks.request('hermes-pdf-jobs-store:'+this.options.namespace,async()=>{
        this.state=await this.read();this.watch?.reschedule(this.hasWork());const a=this.active;
        if(a){const row=this.state.jobs.find(j=>id(j)===id(a.job));if(!row||row.runId!==a.job.runId||row.state!=='running')a.controller.abort();}
        this.emit();
      });
      this.kick();
    }finally{this.refreshing=false;}
  }
  async enqueue(workId:string,sourceId:string,expectedRun?:string){
    await this.start();if(this.closed)throw Error('资料处理已关闭。');if(this.failure)throw this.failure;
    // Always verify the original and Work membership on an explicit (re)start.
    const info=await this.options.pdf.inspect(workId,sourceId,{signal:this.lifetime.signal});if(this.closed)throw Error('资料处理已关闭。');
    await this.mutate(state=>{
      const old=state.jobs.find(j=>id(j)===key(workId,sourceId));
      if(expectedRun&&(old?.runId!==expectedRun||old.state!=='paused'&&old.state!=='error'))throw Error(aiTaskChanged());
      if(old&&!samePdfJobOriginal(old.info,info))throw Error('PDF 原件或归属已变化，原处理记录已保留，请重新核对资料。');
      if(old&&(old.state==='running'||old.state==='queued'))return;
      if(!old&&state.jobs.length>=512)throw Error('本地资料处理记录已达上限，原记录已保留。');
      const row:PdfJob={info:{...info},runId:crypto.randomUUID(),state:'queued',completed:old?.completed??0,page:0,stage:'cache',cached:0,ocr:0,elapsedMs:old?.elapsedMs??0,updatedAt:Date.now(),error:''};
      if(old)state.jobs[state.jobs.indexOf(old)]=row;else state.jobs.push(row);
    });this.kick();
  }
  async pause(workId:string,sourceId:string,expectedRun?:string){
    await this.start();if(this.closed)throw Error('资料处理已关闭。');
    await this.mutate(state=>{
      const j=state.jobs.find(j=>id(j)===key(workId,sourceId));
      if(expectedRun&&j?.runId!==expectedRun)throw Error(aiTaskChanged());
      if(j&&(j.state==='queued'||j.state==='running')){const a=this.active;if(a&&id(a.job)===id(j)&&a.job.runId===j.runId)Object.assign(j,a.job,{elapsedMs:this.elapsed(a)});j.state='paused';j.updatedAt=Date.now();}});
    if(this.active&&id(this.active.job)===key(workId,sourceId)&&(!expectedRun||expectedRun===this.active.job.runId))this.active.controller.abort();
  }
  private kick(){
    if(this.closed||this.hostExiting||this.failure||this.worker||!this.locks||!this.hasWork())return;
    const cancel=this.workerCancel=new AbortController();
    const promise=this.locks.request('hermes-pdf-jobs-worker:'+this.options.namespace,{signal:cancel.signal},async()=>{
      while(!this.closed&&!this.hostExiting&&!this.failure&&!cancel.signal.aborted){
        let picked:PdfJob|undefined;
        await this.mutate(s=>{const j=s.jobs.find(j=>j.state==='running'||j.state==='queued');if(j){j.state='running';j.updatedAt=Date.now();picked=structuredClone(j);}});
        if(!picked||this.closed||this.hostExiting||cancel.signal.aborted)break;await this.run(picked);
      }
    });
    this.worker=promise.then(()=>{},e=>{if(!this.closed&&!cancel.signal.aborted)this.fail(e);}).finally(()=>{this.worker=undefined;this.kick();});
  }
  private async run(job:PdfJob){
    const a=this.active={job,controller:new AbortController(),started:Date.now(),baseElapsed:job.elapsedMs,cached:new Set<number>(),ocr:new Set<number>()};
    let lastSave=Date.now();
    const persist=()=>this.mutate(s=>{const row=s.jobs.find(j=>id(j)===id(job));if(row?.runId===job.runId&&row.state==='running')Object.assign(row,a.job,{elapsedMs:this.elapsed(a),updatedAt:Date.now()});});
    try{
      await this.locks!.request('hermes-pdf-prepare:'+job.info.sourceDocumentId,{signal:a.controller.signal},async()=>{
        if(this.closed||a.controller.signal.aborted)throw Error('已暂停');
        const doc=await this.options.pdf.prepareDocument(job.info.workId,job.info.sourceDocumentId,{expected:job.info,signal:a.controller.signal,onProgress:p=>{
          if(a.controller.signal.aborted||this.closed)return;
          if(p.total!==job.info.pageCount)throw Error('PDF 页数已变化。');
          if(p.stage==='ready'&&p.cached)a.cached.add(p.page);if(p.stage==='ocr')a.ocr.add(p.page);
          Object.assign(a.job,{page:p.page,completed:p.completed,stage:p.stage??'text',cached:a.cached.size,ocr:a.ocr.size});this.progress();
          // Page caches are the recovery authority. Only checkpoint small progress metadata periodically.
          if(p.stage==='ready'&&Date.now()-lastSave>=5000){lastSave=Date.now();void persist().catch(e=>this.fail(e));}
        }});
        if(this.closed||a.controller.signal.aborted)return;
        if(!samePdfJobOriginal(job.info,doc))throw Error('PDF 原件已变化，未发布准备完成状态。');
        await this.mutate(s=>{const row=s.jobs.find(j=>id(j)===id(job));if(row?.runId===job.runId&&row.state==='running')Object.assign(row,a.job,{state:'completed',completed:doc.pageCount,page:doc.pageCount,stage:'ready',elapsedMs:this.elapsed(a),updatedAt:Date.now()});});
      });
    }catch(e){
      if(!this.closed&&!a.controller.signal.aborted)await this.mutate(s=>{const row=s.jobs.find(j=>id(j)===id(job));if(row?.runId===job.runId&&row.state==='running')Object.assign(row,a.job,{state:'error',error:(e instanceof Error?e.message:String(e)).slice(0,1000),elapsedMs:this.elapsed(a),updatedAt:Date.now()});});
    }finally{if(this.active===a)this.active=undefined;this.emit();}
  }
  async dispose(){
    if(this.closed){await this.worker;await Promise.allSettled(this.writes);return;}
    this.closed=true;this.watch?.dispose();clearTimeout(this.paint);this.lifetime.abort();this.workerCancel?.abort();this.active?.controller.abort();this.listeners.clear();this.changes.clear();
    // Keep running/queued intent. Native cache writes already completed remain the resume checkpoints.
    await this.worker;await Promise.allSettled(this.writes);
  }
}
