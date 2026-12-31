import { isValidDocumentRootId, normalizeForReadback } from '../core.ts';
import { WORK_ATTR_BATCH_SIZE, type WorkHost } from './service.ts';
import type { ExistingDocument, Notebook } from './create.ts';
import { assertWorkTemplateSnapshot, type WorkTemplateSnapshot } from './templates.ts';

const creationMarker = '项目创建记录';
const legacyCreationMarker = 'Work 创建记录';

export type SiYuanApi = (path: string, body: Record<string, unknown>) => Promise<unknown>;
function row(value: unknown): Record<string, unknown> | null { return Array.isArray(value) && value[0] && typeof value[0] === 'object' ? value[0] as Record<string, unknown> : null; }
function requireId(id: string): void { if (!isValidDocumentRootId(id)) throw new Error('无效的思源文档 ID'); }
function blockAttrs(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.values(value).some(v => typeof v !== 'string')) throw new Error('块属性读取返回格式错误，请重试');
  return value as Record<string,string>;
}
function nativeKramdown(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length) return nativeKramdown(value[0]);
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    for (const key of ['kramdown', 'markdown', 'content']) if (key in record) return nativeKramdown(record[key]);
  }
  throw new Error('块正文读取返回格式错误，请重试');
}

export class SiYuanWorkHost implements WorkHost {
  constructor(private readonly api: SiYuanApi, private readonly creationTimeoutMs = 12000) {}
  private async creationRead<T>(promise: Promise<T>, timeoutMessage = '创建接口超时，结果未知；请核对，不要重新提交', timeoutMs=this.creationTimeoutMs): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try { return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error(timeoutMessage)),timeoutMs);})]); }
    finally { if(timer)clearTimeout(timer); }
  }
  async getAttrs(id: string): Promise<Record<string, string>> {
    return blockAttrs(await this.api('/api/attr/getBlockAttrs', { id }));
  }
  async getAttrsBatch(ids: string[]): Promise<Map<string, Record<string,string>>> {
    const requested = new Set(ids);
    if (!ids.length || ids.length > WORK_ATTR_BATCH_SIZE || requested.size !== ids.length) throw new Error('块属性读取范围无效');
    ids.forEach(requireId);
    const value = await this.api('/api/attr/batchGetBlockAttrs', { ids });
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('批量块属性读取返回格式错误，请重试');
    const result = new Map<string, Record<string,string>>();
    for (const [id, entry] of Object.entries(value)) {
      const attrs = blockAttrs(entry);
      if (!requested.has(id) || (Object.hasOwn(attrs,'id') && attrs.id !== id)) throw new Error('批量块属性与请求不符，请重试');
      result.set(id, attrs);
    }
    return result;
  }
  async setAttrs(id: string, attrs: Record<string, string>): Promise<void> { await this.api('/api/attr/setBlockAttrs', { id, attrs }); }
  async getChildren(id: string): Promise<string[]> {
    const value = await this.api('/api/block/getChildBlocks', { id });
    if (!Array.isArray(value) || value.some(x => !isValidDocumentRootId(x?.id))) throw new Error('子块读取返回格式错误，请重试');
    return value.map(x => x.id);
  }
  async getBlockMarkdown(id: string): Promise<string> { return nativeKramdown(await this.api('/api/block/getBlockKramdown', { id })); }
  async prependMarkdown(parentId: string, markdown: string): Promise<void> {
    requireId(parentId);
    await this.api('/api/block/prependBlock', { dataType: 'markdown', data: markdown, parentID: parentId });
  }
  async appendMarkdown(parentId: string, markdown: string): Promise<void> {
    requireId(parentId);
    await this.api('/api/block/appendBlock', { dataType: 'markdown', data: markdown, parentID: parentId });
  }
  async getDocumentPath(id: string): Promise<string | null> {
    requireId(id);
    const value = await this.api('/api/query/sql', { stmt: `select path from blocks where id = '${id}' and type = 'd' limit 1` });
    // Only a successful empty SQL result proves absence; malformed reads must remain retryable.
    if (!Array.isArray(value)) throw new Error('文档路径读取返回格式错误，请重试');
    if (value.length === 0) return null;
    const found = row(value);
    const path = found?.path;
    if (value.length !== 1 || typeof path !== 'string' || !path.startsWith('/') || !path.endsWith(`/${id}.sy`) ||
        !path.slice(1, -3).split('/').every(isValidDocumentRootId)) throw new Error('文档路径读取返回格式错误，请重试');
    return path;
  }
  /** Only the already registered IDs are eligible. Older kernels may lack
   * batch attrs, so degrade per item with a bounded number of requests. */
  async selectableWorks(ids:readonly string[], signal?:AbortSignal, details=false) {
    type Choice={id:string;title:string;unavailable?:boolean;completed?:boolean;closed?:boolean;group?:string};
    const choice=(id:string,title:string,attrs?:Record<string,string>):Choice=>({
      id,title,...attrs?.['custom-ai-work-status']==='completed'&&{completed:true},
      ...details&&{closed:attrs?.['custom-ai-work-status']==='closed',group:attrs?.['custom-ai-work-group']||''}
    });
    const choices:Choice[]=[];
    const unavailable=(id:string):Choice=>({id,title:'暂不可读取的项目 · '+id,unavailable:true});
    const single=async(id:string):Promise<Choice>=>{
      try{
        requireId(id);
        const attrs=await this.getAttrs(id);
        if(!signal?.aborted&&attrs['custom-ai-work-v0']==='1'){
          const title=await this.getDocumentTitle(id);
          if(title)return choice(id,title,attrs);
        }
      }catch{/* Keep the remaining registered choices usable. */}
      return unavailable(id);
    };
    for(let offset=0;offset<ids.length;offset+=WORK_ATTR_BATCH_SIZE){
      if(signal?.aborted)break;
      const batch=ids.slice(offset,offset+WORK_ATTR_BATCH_SIZE);
      if(batch.length>2){
        try{
          const attrs=await this.getAttrsBatch(batch);
          if(signal?.aborted)break;
          const active=batch.filter(id=>attrs.get(id)?.['custom-ai-work-v0']==='1');
          const titles=new Map<string,string>();
          if(active.length){
            const rows=await this.api('/api/query/sql',{stmt:`select id, content from blocks where id in (${active.map(id=>"'"+id+"'").join(',')}) and type = 'd' limit ${active.length+1}`});
            if(!Array.isArray(rows)||rows.length>active.length)throw Error('项目标题读取失败');
            const requested=new Set(active);
            for(const row of rows){
              if(!row||!requested.delete(row.id)||typeof row.content!=='string')throw Error('项目标题与请求不符');
              if(row.content)titles.set(row.id,row.content);
            }
          }
          for(const id of batch){
            if(signal?.aborted)break;
            const title=titles.get(id);
            choices.push(title?choice(id,title,attrs.get(id)):attrs.has(id)?unavailable(id):await single(id));
          }
          continue;
        }catch{/* Retry validated IDs individually on old or incompatible hosts. */}
      }
      for(let i=0;i<batch.length&&!signal?.aborted;i+=4){
        choices.push(...await Promise.all(batch.slice(i,i+4).map(single)));
      }
    }
    return choices;
  }
  async getDocumentTitle(id: string): Promise<string> {
    requireId(id);
    const found = row(await this.api('/api/query/sql', { stmt: `select content from blocks where id = '${id}' and type = 'd' limit 1` }));
    return typeof found?.content === 'string' ? found.content : '';
  }
  async searchDocuments(query: string, notebooks: string[]): Promise<ExistingDocument[]> {
    const phrase = query.trim();
    if (!phrase || phrase.length > 100 || !notebooks.length) return [];
    for (const notebook of notebooks) requireId(notebook);
    const quoted = phrase.replace(/'/g,"''");
    const boxes = [...new Set(notebooks)].map(id=>`'${id}'`).join(',');
    const value = await this.creationRead(this.api('/api/query/sql', {stmt:`select id, content, box from blocks where type = 'd' and box in (${boxes}) and instr(content, '${quoted}') > 0 order by updated desc limit 30`}), '文档搜索超时，请检查思源连接后重试');
    if (!Array.isArray(value) || value.length > 30 || value.some(r=>!isValidDocumentRootId(r?.id)||typeof r?.content!=='string'||!notebooks.includes(r?.box))) throw new Error('现有文档搜索结果格式错误');
    return value.map(r=>({id:r.id,title:r.content,notebookId:r.box}));
  }
  async getDocumentMarkdown(id: string): Promise<string> {
    requireId(id);
    const value = await this.api('/api/export/exportMdContent', { id });
    if (!value || typeof value !== 'object' || typeof (value as Record<string, unknown>).content !== 'string') throw new Error('无法读取完整文档');
    return (value as { content: string }).content;
  }
  async getDocumentRoot(id: string): Promise<string | null> {
    if (!isValidDocumentRootId(id)) return null;
    const found = row(await this.api('/api/query/sql', { stmt: `select root_id from blocks where id = '${id}' limit 1` }));
    return typeof found?.root_id === 'string' ? found.root_id : null;
  }
  async listDescendantDocuments(workId: string): Promise<string[]> {
    requireId(workId);
    const path = await this.getDocumentPath(workId);
    if (!path || !path.endsWith('.sy')) throw new Error('项目路径暂不可读取');
    const prefix = path.slice(0, -3).replace(/'/g, "''") + '/';
    const value = await this.api('/api/query/sql', { stmt: `select id from blocks where type = 'd' and path like '${prefix}%' order by path limit 201` });
    if (!Array.isArray(value) || value.some(item => !isValidDocumentRootId(item?.id))) throw new Error('文档目录读取格式错误');
    if (value.length > 200) throw new Error('文档目录过多，暂不能完整读取或统计');
    return value.map(item => item.id);
  }
  async listNotebooks(): Promise<Notebook[]> {
    const value = await this.creationRead(this.api('/api/notebook/lsNotebooks', {})) as { notebooks?: unknown };
    if (!Array.isArray(value?.notebooks) || value.notebooks.some(n => !isValidDocumentRootId(n?.id) || typeof n.name !== 'string' || typeof n.closed !== 'boolean')) throw new Error('笔记本列表读取格式错误');
    return value.notebooks.filter(n => !n.closed).map(n => ({id:n.id,name:n.name}));
  }
  async getDocumentNotebook(id: string): Promise<string> {
    requireId(id);
    const value = await this.creationRead(this.api('/api/query/sql', {stmt:`select box from blocks where id = '${id}' and type = 'd' limit 1`}));
    if (!Array.isArray(value) || value.length !== 1 || !isValidDocumentRootId(value[0]?.box)) throw new Error('文档所在笔记本暂不可读取');
    return value[0].box;
  }
  async getDocumentIdsByPath(notebook: string, title: string): Promise<string[]> {
    requireId(notebook);
    const value = await this.creationRead(this.api('/api/filetree/getIDsByHPath', {notebook,path:`/${title}`}));
    if (!Array.isArray(value) || value.some(id => !isValidDocumentRootId(id))) throw new Error('同名文档检查返回格式错误');
    return value;
  }
  async createDocument(notebook: string, title: string, operation: string, template?: WorkTemplateSnapshot): Promise<string> {
    requireId(notebook);
    if (!/^work-create:[a-f0-9-]+$/u.test(operation)) throw new Error('无效的创建操作标记');
    if (template !== undefined) assertWorkTemplateSnapshot(template);
    const markdown = `${creationMarker}\n{: custom-ai-work-create-op="${operation}"}` + (template ? `\n\n${template.markdown}` : '');
    const value = await this.creationRead(this.api('/api/filetree/createDocWithMd', {notebook,path:`/${title}`,markdown}));
    if (!isValidDocumentRootId(value)) throw new Error('原生创建未返回有效文档 ID，结果未知');
    return value;
  }
  async verifyCreatedTemplate(documentId: string, notebook: string, operation: string, template: WorkTemplateSnapshot): Promise<void> {
    requireId(documentId); requireId(notebook); assertWorkTemplateSnapshot(template);
    if (!/^work-create:[a-f0-9-]+$/u.test(operation)) throw new Error('无效的创建操作标记');
    const expected = [creationMarker, ...template.markdown.split('\n\n')];
    const readIdentity = async (id: string) => {
      const value = await this.creationRead(this.api('/api/block/getBlockInfo', { id }));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('模板文档身份读取不完整');
      const info = value as Record<string, unknown>, path = info.path;
      if (info.rootID !== documentId || info.box !== notebook || typeof path !== 'string' ||
          !path.startsWith('/') || !path.endsWith(`/${documentId}.sy`) || !path.slice(1, -3).split('/').every(isValidDocumentRootId))
        throw new Error('模板块与创建文档身份不一致');
      return path;
    };
    const readChildren = async () => {
      const children = await this.creationRead(this.api('/api/block/getChildBlocks', { id: documentId }));
      if (!Array.isArray(children) || children.length !== expected.length || children.some(child => !isValidDocumentRootId(child?.id)))
        throw new Error('模板正文未完整读回，请稍后核对');
      const ids: string[] = children.map(child => child.id);
      if (new Set(ids).size !== ids.length || ids.includes(documentId)) throw new Error('模板子块身份重复或冲突');
      return ids;
    };
    const documentPath = await readIdentity(documentId), ids = await readChildren();
    // These templates contain only flat headings/paragraphs. Read every expected
    // block from the native tree; a creation receipt or SQL index is not body proof.
    for (const [index, id] of ids.entries()) {
      if (await readIdentity(id) !== documentPath) throw new Error('模板文档位置已变化，请重新核对');
      const attrs = await this.creationRead(this.getAttrs(id));
      if (index === 0 ? attrs['custom-ai-work-create-op'] !== operation : attrs['custom-ai-work-create-op'] !== undefined)
        throw new Error('模板创建标记与原操作不一致');
      const value = await this.creationRead(this.api('/api/block/getBlockKramdown', { id }));
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('模板正文读取格式错误');
      const block = value as Record<string, unknown>;
      // An in-flight creation from an older version still has the original first block.
      // Its document, block identity and operation attribute must match just as for a new project.
      const text = typeof block.kramdown === 'string' ? normalizeForReadback(block.kramdown) : undefined;
      if (block.id !== id || (text !== expected[index] && !(index === 0 && text === legacyCreationMarker)))
        throw new Error('模板正文或块身份尚未完整核验');
    }
    // A changed tree during the bounded read stays pending, never triggers repair.
    if (await readIdentity(documentId) !== documentPath || JSON.stringify(await readChildren()) !== JSON.stringify(ids))
      throw new Error('模板文档在核验期间发生变化，请重新核对');
  }
  async findCreatedDocuments(notebook: string, operation: string, receipt?:string): Promise<string[]> {
    requireId(notebook);
    if (!/^work-create:[a-f0-9-]+$/u.test(operation)) throw new Error('无效的创建操作标记');
    // SiYuan 3.8.5 exports omit custom IAL attributes; use persisted attrs, never exported Markdown.
    if(receipt!==undefined)requireId(receipt);
    const stmt=`select block_id, root_id from attributes where box = '${notebook}' and name = 'custom-ai-work-create-op' and value = '${operation}' limit 101`;
    const query=async(timeout=this.creationTimeoutMs)=>{
      const rows=await this.creationRead(this.api('/api/query/sql',{stmt}),'读取创建记录超时，请稍后核对',timeout);
      if (!Array.isArray(rows) || rows.length > 100 || rows.some(r => !isValidDocumentRootId(r?.block_id) || !isValidDocumentRootId(r?.root_id))) throw new Error('创建标记读取格式错误或结果过多');
      return rows;
    };
    let value=await query();
    // createDocWithMd can return the ID several seconds before the index
    // sees the operation marker. Only re-read, never submit a second create.
    if(receipt && !value.length){
      const deadline=Date.now()+Math.min(5200,this.creationTimeoutMs);
      try{
        await this.creationRead(this.api('/api/sqlite/flushTransaction',{}),'等待思源索引超时',Math.min(1200,this.creationTimeoutMs));
      }catch{/* Older hosts can still publish the index without a flush. */}
      for(const delay of [0,150,350,700,1100,1100,1200]){
        if(Date.now()+delay>=deadline)break;
        if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
        const left=deadline-Date.now();
        if(left<=0)break;
        value=await query(left);
        if(value.length)break;
      }
    }
    const roots = [...new Set<string>(value.map(r => r.root_id))];
    if (roots.length !== 1) return roots;
    for (const r of value) {
      if ((await this.creationRead(this.getAttrs(r.block_id)))['custom-ai-work-create-op'] !== operation || await this.creationRead(this.getDocumentRoot(r.block_id)) !== r.root_id || await this.getDocumentNotebook(r.root_id) !== notebook) throw new Error('创建标记与文档直接读回不一致，请稍后核对');
    }
    return roots;
  }
}
