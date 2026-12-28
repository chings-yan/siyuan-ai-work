import { isValidDocumentRootId as isId } from '../core.ts';
import { inboxId, UnconfirmedAppend } from './inbox-id.ts';
import { inboxDocumentTitle, isInboxReservationTitle, type NativeTodo, type TodoKernel, type TodoQuery, type TodoRef } from './types.ts';

type Row = Record<string, unknown>;
const isRow = (value: unknown): value is Row => !!value && typeof value === 'object' && !Array.isArray(value);
function id(value: unknown): string {
  if (!isId(value)) throw Error('无效的思源块或笔记本 ID');
  return value;
}
function text(value: unknown): string {
  if (typeof value !== 'string') throw Error('思源返回的文字格式异常');
  return value;
}

// fcontent is the item's first content block. content and markdown also include every descendant.
const taskSelect = `select b.id,b.root_id,b.box,b.updated,substr(b.fcontent,1,512) as title,
    substr(b.markdown,1,5) as marker,coalesce(p.id,'') as todo_parent
  from blocks b
  left join blocks l on l.id=b.parent_id and l.type='l'
  left join blocks p on p.id=l.parent_id and p.type='i' and p.subtype='t'
  where b.type='i' and b.subtype='t'`;

function nativeTodo(row: Row): NativeTodo {
  const marker = /^[-+*] \[([^\]])\]$/.exec(text(row.marker));
  if (!marker) throw Error('思源任务标记无法识别，请打开原文核对');
  // Match SiYuan's checkbox click semantics, including the in-progress marker.
  return {
    id:id(row.id), rootId:id(row.root_id), box:id(row.box), updated:text(row.updated),
    title:text(row.title).trim() || '无标题任务', marker:marker[1], done:marker[1] !== ' ' && marker[1] !== '/',
    ...(row.todo_parent === '' ? {} : {parentId:id(row.todo_parent)}),
  };
}

export class SiyuanTodoKernel implements TodoKernel {
  constructor(private readonly request: typeof fetch = (input, init) => globalThis.fetch(input, init)) {}

  private async post(path: string, body: Row = {}): Promise<unknown> {
    const response = await this.request(path, {
      method:'POST', mode:'same-origin', credentials:'same-origin', redirect:'error', cache:'no-store',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(12000),
    });
    if (!response.ok || response.redirected) throw Error('思源原生接口不可用，请刷新核对');
    const result: unknown = await response.json();
    if (!isRow(result) || result.code !== 0 || !Object.hasOwn(result, 'data')) {
      throw Error(isRow(result) && result.msg ? `思源操作失败：${result.msg}` : '思源原生接口返回异常');
    }
    if (path === '/api/query/sql' && result.truncated !== false) throw Error('思源索引结果不完整，请刷新核对');
    return result.data;
  }

  private async rows(stmt: string, limit: number): Promise<Row[]> {
    const rows = await this.post('/api/query/sql', {stmt:`${stmt} limit ${limit}`, mode:'readonly'});
    if (!Array.isArray(rows) || rows.length > limit || !rows.every(isRow)) throw Error('思源索引响应异常');
    return rows;
  }

  async notebooks(): Promise<TodoRef[]> {
    const data = await this.post('/api/notebook/lsNotebooks');
    if (!isRow(data) || !Array.isArray(data.notebooks)) throw Error('无法读取思源笔记本列表');
    return data.notebooks.flatMap(n => {
      if (!isRow(n) || typeof n.closed !== 'boolean') throw Error('思源笔记本信息异常');
      return n.closed || (n.encrypted && !n.unlocked) ? [] : [{id:id(n.id), title:text(n.name)}];
    });
  }

  async document(blockId: string): Promise<TodoRef|null> {
    const [doc] = await this.rows(`select d.id,d.box,d.content from blocks b
      join blocks d on d.id=b.root_id and d.type='d' where b.id='${id(blockId)}'`, 1);
    return doc ? {id:id(doc.id), box:id(doc.box), title:text(doc.content)} : null;
  }

  async createInbox(notebook: string, reservedId?:string, title:string=inboxDocumentTitle): Promise<TodoRef> {
    id(notebook);
    if(!isInboxReservationTitle(title) || (!reservedId && title!==inboxDocumentTitle)) throw Error('请核对收集箱名称');
    // SiYuan 3.8.4 and 3.8.10 reject an existing .sy path. Never address a document by its title.
    const docId = id(reservedId ?? inboxId());
    if (await this.post('/api/block/checkBlockExist', {id:docId}) !== false) {
      if(reservedId) {
        const existing=await this.document(docId);
        if(existing?.id===docId && existing.box===notebook && existing.title===title) return existing;
      }
      throw Error('收集箱位置已被使用');
    }
    const created = await this.post('/api/filetree/createDoc', {
      notebook, path:`/${docId}.sy`, title, md:'',
    });
    if (!isRow(created) || created.id !== docId) throw Error('收集箱创建结果未确认，请核对笔记本');
    await this.post('/api/sqlite/flushTransaction');
    const doc = await this.document(docId);
    if (doc?.id !== docId || doc.box !== notebook || doc.title !== title) throw Error('请先核对新建的收集箱');
    return doc;
  }

  async list({ids = [], scopes = [], cursor, done, limit, search}: TodoQuery): Promise<NativeTodo[]> {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 256 ||
        !Array.isArray(ids) || !Array.isArray(scopes) || ids.length > 1024 || scopes.length > 64 ||
        (search !== undefined && (typeof search !== 'string' || search.length>120 || /[\x00-\x1f\x7f]/.test(search))) ||
        (done !== undefined && typeof done !== 'boolean')) throw Error('任务查询参数无效');
    const filters: string[] = [];
    if (ids.length) filters.push(`b.id in (${ids.map(value => `'${id(value)}'`).join(',')})`);
    for (const scope of scopes) {
      if (scope.kind === 'notebook') filters.push(`b.box='${id(scope.id)}'`);
      else if (scope.kind === 'document') {
        const box = scope.box === undefined ? '' : ` and b.box='${id(scope.box)}'`;
        filters.push(`(b.root_id='${id(scope.id)}'${box})`);
      } else throw Error('无效的任务来源');
    }
    const before = cursor === undefined ? '' : ` and b.id<'${id(cursor)}'`;
    if (!filters.length) return [];
    const status = done === undefined ? '' : ` and substr(b.markdown,4,1) ${done ? 'not in' : 'in'} (' ','/')`;
    // Match the displayed title before limiting the page. A UTF-8 hex literal keeps
    // punctuation out of the SQL syntax and instr treats % and _ as plain text.
    const bytes=search && Array.from(new TextEncoder().encode(search),b=>b.toString(16).padStart(2,'0')).join('');
    const match=bytes ? ` and instr(lower(substr(b.fcontent,1,512)),lower(cast(x'${bytes}' as text)))>0` : '';
    const rows = await this.rows(`${taskSelect} and (${filters.join(' or ')})${before}${status}${match} order by b.id desc`, limit);
    const tasks = rows.map(nativeTodo);
    let previous = cursor;
    for (const task of tasks) {
      const included = ids.includes(task.id) || scopes.some(s => s.kind === 'notebook'
        ? s.id === task.box : s.id === task.rootId && (!s.box || s.box === task.box));
      if (!included || (done !== undefined && task.done !== done) || (previous && task.id >= previous)) {
        throw Error('任务范围或顺序异常，请刷新核对');
      }
      previous = task.id;
    }
    return tasks;
  }

  async get(blockId: string): Promise<NativeTodo|null> {
    // The editor usually supplies the paragraph ID inside a list item.
    const [row] = await this.rows(`${taskSelect} and b.id=(
      with recursive ancestors(id,parent_id,type,subtype,depth) as (
        select id,parent_id,type,subtype,0 from blocks where id='${id(blockId)}'
        union all select a.id,a.parent_id,a.type,a.subtype,t.depth+1
        from ancestors t join blocks a on a.id=t.parent_id
        where t.depth<32 and not (t.type='i' and t.subtype='t')
      ) select id from ancestors where type='i' and subtype='t' order by depth limit 1)`, 1);
    return row ? nativeTodo(row) : null;
  }

  async create(parentId: string, title: string, box?: string, expectedRoot?:string): Promise<NativeTodo> {
    title = title.replace(/\u200b/g, '').trim();
    if (!title || [...title].length > 500 || /[\x00-\x1f\x7f\u2028\u2029]/.test(title)) {
      throw Error('请填写单行任务名称，最多 500 字');
    }
    if (box !== undefined) id(box);
    const [parent] = await this.rows(`select id,root_id,box,type from blocks where id='${id(parentId)}'
      and (type='d' or (type='i' and subtype='t'))`, 1);
    if (!parent || parent.id !== parentId || !isId(parent.root_id) || !isId(parent.box) ||
        (expectedRoot !== undefined && (parent.root_id !== expectedRoot || parent.type !== (parentId===expectedRoot?'d':'i'))) ||
        (box !== undefined && parent.box !== box)) throw Error('任务位置已变更或不可用，请重新选择');
    // Escape all ASCII punctuation, including SiYuan block refs, tags and inline attributes.
    const plain = title.replace(/[!-/:-@\[-`{-~]/g, '\\$&');
    try {
      const tx = await this.post('/api/block/appendBlock', {parentID:parentId, dataType:'markdown', data:'- [ ] ' + plain});
      const op = Array.isArray(tx) && tx.length === 1 && tx[0]?.doOperations?.[0];
      if (!op || op.action !== 'insert' || op.parentID !== parentId || !isId(op.id)) throw new UnconfirmedAppend();
      await this.post('/api/sqlite/flushTransaction');
      // appendBlock returns the new NodeList. Bind the only NodeListItem in that list.
      const rows = await this.rows(`${taskSelect} and b.root_id='${parent.root_id}' and b.parent_id='${op.id}'`, 2);
      if (rows.length !== 1) throw new UnconfirmedAppend();
      const task = nativeTodo(rows[0]);
      if (task.done || task.title !== title || task.box !== parent.box ||
          task.parentId !== (parent.type === 'i' ? parentId : undefined)) throw new UnconfirmedAppend();
      return task;
    } catch { throw new UnconfirmedAppend(); }
  }

  async toggle(task: NativeTodo, done: boolean, strict=false,restoreMarker?:'/'): Promise<NativeTodo> {
    if (typeof done !== 'boolean') throw Error('无效的任务状态');
    const read = async () => {
      const [current] = await this.list({ids:[task.id], limit:1});
      if (!current || current.rootId !== task.rootId || current.box !== task.box || current.title !== task.title) {
        throw Error('原任务已变化，请刷新核对');
      }
      return current;
    };
    const current = await read();
    if(strict && (task.updated!==current.updated || task.done!==current.done || task.marker!==current.marker ||
        task.parentId!==current.parentId))throw Error('原任务已变化，请刷新后再操作。');
    if (current.done === done) return current;
    await this.post('/api/block/updateTaskListItemMarker', {id:task.id, marker:done ? 'X' : restoreMarker==='/'?'/':' '});
    await this.post('/api/sqlite/flushTransaction');
    const saved = await read();
    if (saved.done !== done || (!done&&restoreMarker&&saved.marker!==restoreMarker)) throw Error('任务状态未确认，请先检查原文');
    return saved;
  }
}
