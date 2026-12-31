import {encodeTags,readTags,tagsAttribute} from './work-tags.ts';
import {encodeGroup, groupAttribute, groupName, readGroup} from './work-group.ts';
import {encodePeriod,periodAttribute,readPeriod,type WorkPeriod} from './work-period.ts';
import { isValidDocumentRootId, normalizeForReadback } from '../core.ts';
import { WorkStore } from './store.ts';

export type WorkStatus = 'active' | 'planned' | 'paused' | 'completed' | 'closed';
const plannedAttribute = 'custom-ai-work-planned';
const isStoredStatus = (status: string): status is Exclude<WorkStatus, 'planned'> =>
  status === 'active' || status === 'paused' || status === 'completed' || status === 'closed';

// Older releases reject unknown status values. They can open planned work as paused.
function statusAttributes(status: WorkStatus): Record<string, string> {
  return {'custom-ai-work-status': status === 'planned' ? 'paused' : status, [plannedAttribute]: status === 'planned' ? '1' : ''};
}
export const bookImportAttribute='custom-ai-work-book-import';
export const bookSourceAttribute='custom-ai-work-book-source';
export function validBookImport(value:string){return /^(pdf|epub):[a-f0-9]{64}$/.test(value);}
export type WorkRecord = { bookSourceId?:string; id: string; title: string; goal: string; group?:string; tags?:readonly string[]; period?:WorkPeriod; status: WorkStatus };
export class WorkGoalError extends Error {
  constructor(readonly workId: string, readonly goalCount: number) { super('主文档有多个目标块，已停止更新'); }
}
export const WORK_ATTR_BATCH_SIZE = 100;
export type WorkHost = {
  getAttrs(id: string): Promise<Record<string, string>>;
  getAttrsBatch?(ids: string[]): Promise<Map<string, Record<string, string>>>;
  setAttrs(id: string, attrs: Record<string, string>): Promise<void>;
  getChildren(id: string): Promise<string[]>;
  getBlockMarkdown(id: string): Promise<string>;
  prependMarkdown(parentId: string, markdown: string): Promise<void>;
  appendMarkdown(parentId: string, markdown: string): Promise<void>;
  getDocumentPath(id: string): Promise<string | null>;
  getDocumentTitle(id: string): Promise<string>;
};

// Avoid a native request and its entire response graph for every row at
// once. Preserve the catalog order even when requests finish out of order.
export async function readWorkRows<T,R>(items: T[], limit: number, load: (item:T)=>Promise<R>): Promise<R[]> {
  const rows = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({length:Math.min(limit,items.length)},async()=>{
    while(next<items.length){
      const i=next++;
      try{rows[i]=await load(items[i]);}catch(error){next=items.length;throw error;}
    }
  }));
  return rows;
}

// Web Locks coordinate SiYuan windows. The fallback only retains in-flight
// writes for this JS context and drops its entry on success or failure.
const localWrites=new Map<string,Promise<void>>();
function writeMetadata(id:string,run:()=>Promise<void>){
  const locks=globalThis.navigator?.locks;
  // Keep the existing lock name for windows running the previous version.
  if(locks)return locks.request('siyuan-ai-collab:work-group:'+id,run);
  const previous=localWrites.get(id)??Promise.resolve();
  const pending=previous.then(run,run);
  localWrites.set(id,pending);
  const done=()=>{if(localWrites.get(id)===pending)localWrites.delete(id);};
  void pending.then(done,done);
  return pending;
}

export class WorkService {
  private externalLinks: Promise<void> = Promise.resolve();
  constructor(private readonly host: WorkHost, private readonly store: WorkStore) {}
  private async roleBlocks(workId: string, ...roles: string[]) {
    const ids = await this.host.getChildren(workId);
    const matches: {id:string; attrs:Record<string,string>}[] = [];
    // Consume one native batch at a time. Only retain matched roles, and never
    // reuse attributes across the separate checks before and after a write.
    for (let start = 0; start < ids.length; start += WORK_ATTR_BATCH_SIZE) {
      const batch = ids.slice(start, start + WORK_ATTR_BATCH_SIZE);
      const observed = batch.length > 2 && this.host.getAttrsBatch
        ? await this.host.getAttrsBatch(batch) : new Map<string, Record<string,string>>();
      // SiYuan may omit individual unmarked blocks from the batch.
      const missing = batch.filter(id => !observed.has(id));
      if (missing.length) await readWorkRows(missing, 8, async id => {
        const attrs = await this.host.getAttrs(id);
        if (Object.hasOwn(attrs,'id') && attrs.id !== id) throw new Error('块属性与原文档不符，请重试');
        observed.set(id, attrs);
      });
      for (const id of batch) {
        const attrs = observed.get(id)!;
        if (roles.includes(attrs['custom-ai-work-role'])) matches.push({id,attrs});
      }
    }
    return matches;
  }
  async readWork(workId: string, indexedTitle?:()=>Promise<string|undefined>): Promise<WorkRecord | null> {
    return (await this.readCatalogWork(workId,indexedTitle)).work;
  }
  /** The catalog uses a single role scan for both the work and its references. */
  async readCatalogWork(workId:string,indexedTitle?:()=>Promise<string|undefined>):Promise<{work:WorkRecord|null;external:string[]}> {
    if (!isValidDocumentRootId(workId)) return {work:null,external:[]};
    const attrs = await this.host.getAttrs(workId);
    if (attrs['custom-ai-work-v0'] !== '1') return {work:null,external:[]};
    const rows = await this.roleBlocks(workId, 'goal','external-ref');
    const goals = rows.filter(row=>row.attrs['custom-ai-work-role']==='goal');
    if (goals.length > 1) throw new WorkGoalError(workId, goals.length);
    const markdown = goals.length ? await this.host.getBlockMarkdown(goals[0].id) : '';
    const goal = markdown.replace(/\n\{:[^}]*\}\s*$/u, '').replace(/^\*\*目标\*\*：/u, '').trim();
    if (goals.length && !goal) throw new Error('主文档的目标块内容为空，请先在文档中核对该块');
    const stored = attrs['custom-ai-work-status'] || 'active';
    if (!isStoredStatus(stored)) throw new Error('项目状态未知，请核对原文档属性');
    const status = stored === 'paused' && attrs[plannedAttribute] === '1' ? 'planned' : stored;
    const external=rows.filter(row=>row.attrs['custom-ai-work-role']==='external-ref')
      .map(row=>row.attrs['custom-ai-work-document-id']).filter(isValidDocumentRootId);
    // A selected Reader root already has a title in its verified path row.
    const title=await indexedTitle?.()??await this.host.getDocumentTitle(workId);
    const group=readGroup(attrs),period=readPeriod(attrs),tags=readTags(attrs);
    const bookSourceId=attrs[bookSourceAttribute];
    return {work:{id:workId,title,goal,status,...isValidDocumentRootId(bookSourceId)&&{bookSourceId},...group&&{group},...period&&{period},...tags&&{tags}},external};
  }
  // A file import creates the native project before the source document.
  // Only the same import may complete this reservation, including on retry.
  async finishBook(workId:string,sourceId:string,file:string):Promise<void>{
    if(!isValidDocumentRootId(workId)||!isValidDocumentRootId(sourceId)||sourceId===workId||!validBookImport(file))
      throw Error('阅读项目与原文不符');
    await writeMetadata(workId,async()=>{
      const read=async()=>{
        const attrs=await this.host.getAttrs(workId);
        if((attrs.id&&attrs.id!==workId)||attrs['custom-ai-work-v0']!=='1'||attrs[bookImportAttribute]!==file||
           attrs[bookSourceAttribute]&&attrs[bookSourceAttribute]!==sourceId)throw Error('阅读项目或文件已变化，请重新核对');
        return attrs[bookSourceAttribute];
      };
      if(await read()===sourceId)return;
      await this.host.setAttrs(workId,{[bookSourceAttribute]:sourceId});
      if(await read()!==sourceId)throw Error('主读资料尚未确认，请重试同一文件');
    });
  }
  async createFromDocument(input: { book?:string; documentId: string; goal: string; group?:string; period?:WorkPeriod; approved: boolean }): Promise<WorkRecord> {
    if (!input.approved) throw new Error('请先确认将当前文档设为项目');
    if (!isValidDocumentRootId(input.documentId)) throw new Error('需要有效的思源根文档');
    const group=groupName(input.group),period=encodePeriod(input.period);
    const goal = input.goal.trim().replace(/\s+/g, ' ');
    if (!(await this.host.getDocumentPath(input.documentId))) throw new Error('文档不存在或无法读取');
    const existing = await this.readWork(input.documentId);
    if (existing) {
      // A previous attempt may have written the native marker but not yet
      // registered this Work. Preserve metadata changed in the meantime.
      if (goal && !existing.goal) throw new Error('这篇文档已经是项目，请在「目标与计划」中添加目标');
      await this.store.registerWork(input.documentId); return existing;
    }
    const goalBlocks = await this.roleBlocks(input.documentId, 'goal');
    if (goalBlocks.length > 1) throw new Error('检测到多个项目目标块，请人工核对');
    if (!goalBlocks.length && goal) {
      await this.host.prependMarkdown(input.documentId, `**目标**：${goal}\n{: custom-ai-work-role="goal"}`);
      if ((await this.roleBlocks(input.documentId, 'goal')).length !== 1) throw new Error('目标块未能读回角色标记；已停止创建，请核对原文档');
    }
    const mark:Record<string,string>={ 'custom-ai-work-v0': '1', ...statusAttributes('active') };
    if(input.book!==undefined){
      if(input.book==='root')mark[bookSourceAttribute]=input.documentId;
      else if(validBookImport(input.book))mark[bookImportAttribute]=input.book;
      else throw Error('阅读项目的原文身份无效');
    }
    if(group||period||input.book){
      const attrs=await this.host.getAttrs(input.documentId);
      if((Object.hasOwn(attrs,'id')&&attrs.id!==input.documentId)||attrs['custom-ai-work-v0']==='1')
        throw Error('项目已变化，请重新核对。');
      if(input.book&&(attrs[bookSourceAttribute]||attrs[bookImportAttribute]))throw Error('已有阅读项目标记，请核对原文');
      // An unfamiliar value may be from another version. Leave it intact.
      if(group&&!attrs[groupAttribute])mark[groupAttribute]=encodeGroup(group);
      if(period&&!attrs[periodAttribute])mark[periodAttribute]=period;
    }
    await this.host.setAttrs(input.documentId,mark);
    const work = await this.readWork(input.documentId);
    // An optional metadata mismatch is reported by WorkCreator, not a reason
    // to leave a verified document outside the catalog and block all creation.
    if (!work) throw new Error('项目标记写入后未能读回，请核对文档');
    await this.store.registerWork(input.documentId);
    return work;
  }
  async repairMissingGoal(workId: string, pendingGoal: string, approved: boolean, beforeWrite?: () => Promise<void>): Promise<WorkRecord> {
    if (!approved) throw new Error('请先确认修复这个项目的目标');
    if (!isValidDocumentRootId(workId)) throw new Error('需要有效的思源根文档');
    const goal = pendingGoal.trim().replace(/\s+/g, ' ');
    if (!goal) throw new Error('旧创建记录没有可恢复的项目目标，请人工核对');
    if (!(await this.host.getDocumentPath(workId))) throw new Error('问题文档不存在或暂不可读取');
    const rootAttrs = await this.host.getAttrs(workId);
    if (rootAttrs['custom-ai-work-v0'] !== '1') throw new Error('原文档已没有项目标记，请使用核对并继续');
    const marked = await this.roleBlocks(workId, 'goal');
    if (marked.length > 1) throw new WorkGoalError(workId, marked.length);
    if (marked.length === 1) {
      const recovered = (await this.readWork(workId))!;
      if (recovered.goal !== goal) throw new Error('项目目标已变化，请先核对文档和旧创建记录');
      return recovered;
    }

    // An unmarked target may be an incomplete earlier write. Preserve it for review.
    const children = await this.host.getChildren(workId);
    for (const child of children) {
      const text = normalizeForReadback(await this.host.getBlockMarkdown(child));
      const comparable = text.replace(/\s+/gu, ' ');
      if (comparable.includes(goal) || /(?:^|\n)\s*(?:#{1,6}\s*|[-*]\s+)?(?:\*\*|__)?(?:工作目标|项目目标|目标)(?:\*\*|__)?\s*(?:[：:]|$)/mu.test(text))
        throw new Error('文档可能已有未标记的目标内容，请先人工核对，避免重复写入');
    }
    await beforeWrite?.();
    await this.host.prependMarkdown(workId, `**目标**：${goal}\n{: custom-ai-work-role="goal"}`);
    const after = await this.roleBlocks(workId, 'goal');
    if (after.length !== 1 || (await this.host.getChildren(workId))[0] !== after[0].id) throw new Error('目标块写入后未能确认位于文档顶部，请核对原文档');
    const work = await this.readWork(workId);
    if (!work || work.goal !== goal) throw new Error('目标块写入后读回不一致，请核对原文档');
    return work;
  }
  async setGroup(workId:string,value:string,expected:string|undefined,current:()=>boolean):Promise<void>{
    await this.updateMetadata(workId,groupAttribute,encodeGroup(groupName(value)),encodeGroup(expected??''),current);
  }
  async setPeriod(workId:string,value:WorkPeriod|undefined,expected:WorkPeriod|undefined,current:()=>boolean):Promise<void>{
    await this.updateMetadata(workId,periodAttribute,encodePeriod(value),encodePeriod(expected),current);
  }
  async setTags(workId:string,value:readonly string[],expected:readonly string[]|undefined,current:()=>boolean):Promise<void>{
    await this.updateMetadata(workId,tagsAttribute,encodeTags(value),encodeTags(expected),current);
  }
  private async updateMetadata(workId:string,key:typeof groupAttribute|typeof periodAttribute|typeof tagsAttribute,next:string,expected:string,current:()=>boolean):Promise<void>{
    if(!isValidDocumentRootId(workId)||!current())throw Error('请选择当前项目。');
    const label=key===groupAttribute?'分组':key===tagsAttribute?'标签':'计划周期';
    const valid=(attrs:Record<string,string>)=>attrs['custom-ai-work-v0']==='1'&&(!Object.hasOwn(attrs,'id')||attrs.id===workId);
    await writeMetadata(workId,async()=>{
      if(!current())throw Error('请选择当前项目。');
      const attrs=await this.host.getAttrs(workId);
      if(!valid(attrs)||!current()||(attrs[key]||'')!==expected){
        throw Error('项目或'+label+'已变化，请刷新后重试。');
      }
      if(next===expected)return;
      await this.host.setAttrs(workId,{[key]:next});
      const actual=await this.host.getAttrs(workId);
      if(!valid(actual)||(actual[key]||'')!==next)throw Error(label+'保存结果未能确认，请刷新核对。');
    });
  }
  async setStatus(workId: string, status: WorkStatus, approved: boolean, guard:{expectedStatus?:WorkStatus;isCurrent?:()=>boolean;beforeComplete?:()=>Promise<void>}={}): Promise<void> {
    if (!approved) throw new Error('请先确认修改项目状态');
    if (status !== 'planned' && !isStoredStatus(status)) throw new Error('项目状态无效');
    if(guard.isCurrent && !guard.isCurrent())throw new Error('页面或操作状态已变化，请重新确认');
    const work=await this.readWork(workId);
    if (!work) throw new Error('项目不存在');
    if(guard.isCurrent && !guard.isCurrent())throw new Error('页面或操作状态已变化，请重新确认');
    if(guard.expectedStatus && work.status!==guard.expectedStatus)throw new Error('项目状态已变化，请刷新后重新确认');
    if(status==='completed'&&guard.beforeComplete){
      await guard.beforeComplete();
      if(guard.isCurrent&&!guard.isCurrent())throw Error('页面或操作状态已变化，请重新确认');
    }
    await this.host.setAttrs(workId, statusAttributes(status));
    if ((await this.readWork(workId))?.status !== status) throw new Error('未能确认项目状态，请刷新后查看');
  }
  async listExternalDocuments(workId: string): Promise<string[]> {
    return (await this.readCatalogWork(workId)).external;
  }
  async linkExternalDocument(workId: string, documentId: string, approved: boolean, checkCurrent:()=>void=()=>{}, validateTarget?:()=>Promise<void>): Promise<void> {
    const next = this.externalLinks.then(() => this.writeExternalDocumentLink(workId,documentId,approved,checkCurrent,validateTarget));
    this.externalLinks = next.catch(() => undefined);
    await next;
  }
  private async writeExternalDocumentLink(workId: string, documentId: string, approved: boolean, checkCurrent:()=>void, validateTarget?:()=>Promise<void>): Promise<void> {
    checkCurrent();
    if (!approved) throw new Error('请先确认关联资料');
    if (!isValidDocumentRootId(documentId)) throw new Error('需要有效文档 ID');
    if (!(await this.readWork(workId))) throw new Error('项目不存在');
    checkCurrent();
    if (!(await this.host.getDocumentPath(documentId))) throw new Error('关联文档不存在或无法读取');
    checkCurrent();
    if ((await this.listExternalDocuments(workId)).includes(documentId)) return;
    const title = (await this.host.getDocumentTitle(documentId)).replace(/["\n\r]/g, ' ').trim();
    checkCurrent();
    await validateTarget?.();checkCurrent();
    await this.host.appendMarkdown(workId, `**关联资料**：((${documentId} "${title}"))\n{: custom-ai-work-role="external-ref" custom-ai-work-document-id="${documentId}"}`);
    if (!(await this.listExternalDocuments(workId)).includes(documentId)) throw new Error('关联资料未能读回；请核对文档后再试');
  }
}
