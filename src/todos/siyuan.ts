import { isValidDocumentRootId as isId } from '../core.ts';
import { inboxId, UnconfirmedAppend } from './inbox-id.ts';
import { inboxDocumentTitle, inTodoIdRange, isInboxReservationTitle, sameNative, type NativeTodo, type TodoKernel, type TodoLink, type TodoQuery, type TodoRef } from './types.ts';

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

function plainTitle(title:string){
    title = title.replace(/\u200b/g, '').trim();
    if (!title || [...title].length > 500 || /[\x00-\x1f\x7f\u2028\u2029]/.test(title)) {
      throw Error('请填写单行任务名称，最多 500 字');
    }
    return title;
}

// fcontent is the item's first content block. content and markdown also include every descendant.
const taskColumns = `b.id,b.root_id,b.box,substr(b.markdown,1,5) as marker,coalesce(p.id,'') as todo_parent
  from blocks b
  left join blocks l on l.id=b.parent_id and l.type='l'
  left join blocks p on p.id=l.parent_id and p.type='i' and p.subtype='t'
  where b.type='i' and b.subtype='t'`;

const taskSelect = `select b.updated,substr(b.fcontent,1,512) as title,${taskColumns}`;

function taskLink(row:Row) {
  const marker = /^[-+*] \[([^\]])\]$/.exec(text(row.marker));
  if (!marker) throw Error('思源任务标记无法识别，请打开原文核对');
  // Match SiYuan's checkbox click semantics, including the in-progress marker.
  return {
    id:id(row.id), rootId:id(row.root_id), box:id(row.box), marker:marker[1], done:marker[1] !== ' ' && marker[1] !== '/',
    ...(row.todo_parent === '' ? {} : {parentId:id(row.todo_parent)}),
  };
}

function nativeTodo(row: Row): NativeTodo {
  return {...taskLink(row),updated:text(row.updated),title:text(row.title).trim() || '无标题任务'};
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

  // Resolve only direct, unfinished children of this native item. The caller
  // checks collection/project membership before reading any titles.
  async openChildren(task:NativeTodo):Promise<string[]>{
    return (await this.openBranches(task,[task.id])).map(link=>link.id);
  }

  async openBranches(task:NativeTodo,parents:string[]){
    if(!parents.length||parents.length>128)throw Error('子任务查询范围无效。');
    const links:{id:string;parentId:string}[]=[],owners=new Set(parents);
    for(;;){
      const cursor=links.length?" and b.id>'"+links[links.length-1].id+"'":'';
      const rows=await this.rows(`select b.id,l.parent_id as parent from blocks l join blocks b on b.parent_id=l.id
        where l.parent_id in (${parents.map(p=>"'"+id(p)+"'").join(',')}) and l.type='l' and b.type='i' and b.subtype='t'
        and b.box='${id(task.box)}' and b.root_id='${id(task.rootId)}'
        and substr(b.markdown,4,1) in (' ','/')${cursor} order by b.id`,128);
      for(const row of rows){
        const key=id(row.id),parentId=id(row.parent);
        if(key===task.id||!owners.has(parentId)||links.length&&key<=links[links.length-1].id)throw Error('子任务列表已变化，请刷新后核对。');
        links.push({id:key,parentId});
      }
      if(rows.length<128)return links;
    }
  }

  // Large projects only need ancestry and checkbox state until a row is visible.
  async links(ids:readonly string[]):Promise<TodoLink[]> {
    if(!ids.length)return [];
    if(ids.length>256)throw Error('任务查询范围过大。');
    return (await this.rows(`select ${taskColumns} and b.id in (${ids.map(k=>"'"+id(k)+"'").join(',')})`,ids.length)).map(taskLink);
  }

  list(query:TodoQuery):Promise<NativeTodo[]> {
    return this.queryTasks(query,taskSelect,nativeTodo);
  }

  scan(query:TodoQuery):Promise<TodoLink[]> {
    // No titles, descendants or joins when counting tasks or selecting page IDs.
    return this.queryTasks(query,`select b.id,b.root_id,b.box,substr(b.markdown,1,5) as marker,'' as todo_parent
      from blocks b where b.type='i' and b.subtype='t'`,taskLink);
  }

  private async queryTasks<T extends TodoLink>({ids = [], scopes = [], idRange, cursor, done, limit, search}: TodoQuery,
      select:string,parse:(row:Row)=>T):Promise<T[]> {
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
    const range = idRange === undefined ? '' : ` and b.id>='${id(idRange.from)}' and b.id<'${id(idRange.before)}'`;
    if (!filters.length) return [];
    const status = done === undefined ? '' : ` and substr(b.markdown,4,1) ${done ? 'not in' : 'in'} (' ','/')`;
    // Match the displayed title before limiting the page. A UTF-8 hex literal keeps
    // punctuation out of the SQL syntax and instr treats % and _ as plain text.
    const bytes=search && Array.from(new TextEncoder().encode(search),b=>b.toString(16).padStart(2,'0')).join('');
    const match=bytes ? ` and instr(lower(substr(b.fcontent,1,512)),lower(cast(x'${bytes}' as text)))>0` : '';
    const rows = await this.rows(`${select} and (${filters.join(' or ')})${range}${before}${status}${match} order by b.id desc`, limit);
    const tasks = rows.map(parse);
    let previous = cursor;
    for (const task of tasks) {
      const included = ids.includes(task.id) || scopes.some(s => s.kind === 'notebook'
        ? s.id === task.box : s.id === task.rootId && (!s.box || s.box === task.box));
      if (!included || !inTodoIdRange(task.id,idRange) || (done !== undefined && task.done !== done) || (previous && task.id >= previous)) {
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
    title=plainTitle(title);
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

  // fcontent is a projection, never an editable copy of a whole list item.
  // Limit a rename to one plain paragraph. Nested lists are independent blocks.
  async prepareRename(task:NativeTodo,title:string,doc:Document){
    title=plainTitle(title);
    const key=id(task.id),root=id(task.rootId),box=id(task.box);
    const stale=()=>Error('原任务已变化，请刷新后再修改名称。');
    const complex=()=>Error('任务名包含格式、引用或多段内容。请保留原名，或在任务原文中修改。');
    const read=async()=>{
      await this.post('/api/sqlite/flushTransaction');
      const [current,parts]=await Promise.all([this.get(key),this.rows(
        `select id,type from blocks where parent_id='${key}' and root_id='${root}' and box='${box}' and type!='l'`,2)]);
      if(!sameNative(task,current))throw stale();
      if(parts.length!==1||parts[0].type!=='p')throw complex();
      const pid=id(parts[0].id);
      const raw=await this.post('/api/block/getBlockDOM',{id:pid,notebook:box});
      if(!isRow(raw)||raw.id!==pid||typeof raw.dom!=='string'||raw.dom.length>32768)throw complex();
      const template=doc.createElement('template');
      template.innerHTML=raw.dom;
      const node=template.content.firstElementChild,edit=node?.firstElementChild;
      if(template.content.childElementCount!==1||node?.getAttribute('data-node-id')!==pid||
         node.getAttribute('data-type')!=='NodeParagraph'||node.children.length!==2||
         !node.lastElementChild?.classList.contains('protyle-attr')||edit?.getAttribute('contenteditable')!=='true'||
         edit.childNodes.length!==1||edit.firstChild?.nodeType!==3||edit.textContent!==task.title)throw complex();
      edit.textContent=title;
      return {id:pid,data:node.outerHTML};
    };
    // Validate before saving other fields and again after any schedule review.
    const before=await read();
    return async()=>{
      const latest=await read();
      if(latest.id!==before.id||latest.data!==before.data)throw stale();
      await this.post('/api/block/updateBlock',{...latest,dataType:'dom',lockType:true});
      await this.post('/api/sqlite/flushTransaction');
      const after=await this.get(key);
      if(!after||!sameNative({...task,title,updated:after.updated},after))throw stale();
    };
  }

  // Only read structural IDs below the selected item. A partial traversal cannot
  // rule out a cycle or a child belonging to another project, so fail closed.
  private async branch(task:NativeTodo) {
    const cap=256,root=id(task.rootId),box=id(task.box);
    const rows=await this.rows(`select * from (
      with recursive branch(id,parent_id,type,subtype) as (
        select id,parent_id,type,subtype from blocks where parent_id='${id(task.id)}' and root_id='${root}' and box='${box}'
        union all select b.id,b.parent_id,b.type,b.subtype from branch s join blocks b on b.parent_id=s.id
        where b.root_id='${root}' and b.box='${box}'
        limit ${cap+1}
      ) select id,parent_id,type,subtype from branch order by id)`,cap+1);
    if(rows.length>cap)throw Error('这项任务下的内容较多，请在思源原文中调整层级。');
    const seen=new Set([task.id]);
    return rows.map(row=>{
      const block=id(row.id);
      if(seen.has(block))throw Error('任务层级异常，请在原文中核对。');
      seen.add(block);
      return {id:block,parent:id(row.parent_id),task:text(row.type)==='i'&&text(row.subtype)==='t'};
    });
  }

  async reparent(task:NativeTodo,parent:NativeTodo|null,checkChild?:(id:string)=>void):Promise<NativeTodo>{
    const item=id(task.id),root=id(task.rootId),box=id(task.box),owner=parent?id(parent.id):root;
    if(parent&&(parent.rootId!==root||parent.box!==box))throw Error('只能移动同一文档中的任务。');
    if(owner===item)throw Error('不能移到自己下方。');
    if(task.parentId===parent?.id)throw Error('任务已在这个位置。');
    const scope=`root_id='${root}' and box='${box}'`;
    const read=async(list?:string)=>{
      const targets=list?`b.id='${item}' and l.id='${id(list)}' and l.parent_id='${owner}'`
        :`b.id in ('${item}'${parent?",'"+owner+"'":''})`;
      const rows=await this.rows(`${taskSelect} and ${targets} and l.subtype='t' and
        b.root_id='${root}' and b.box='${box}' and b.root_id=l.root_id and b.box=l.box`,2);
      return rows.map(nativeTodo);
    };
    await this.post('/api/sqlite/flushTransaction');
    const [before,children,lists]=await Promise.all([
      read(),this.branch(task),
      // A promotion gets a dedicated top-level list, never an unrelated list in the document.
      parent?this.rows(`select id from blocks where parent_id='${owner}' and ${scope}
        and type='l' and subtype='t' order by id desc`,1):[]
    ]);
    if(!sameNative(task,before.find(row=>row.id===item))||
        parent&&!sameNative(parent,before.find(row=>row.id===owner)))throw Error('任务已变化，请刷新后再移动。');
    if(children.some(row=>row.id===owner))throw Error('不能移到自己的子任务下。');
    for(const child of children)if(child.task)checkChild?.(child.id);

    // SiYuan requires ListItem > List > ListItem (treenode.CheckListItemNesting).
    // Insert only the empty list and move the existing item in one transaction,
    // following the editor's list.ts. Never copy or delete task content.
    const list=lists.length?id(lists[0].id):inboxId();
    const move={id:item,parentID:list};
    try{
      if(lists.length)await this.post('/api/block/moveBlock',move);
      else{
        const data=`<div data-subtype="t" data-node-id="${list}" data-type="NodeList" class="list" updated="${list.slice(0,14)}"><div class="protyle-attr" contenteditable="false">&#8203;</div></div>`;
        // SiYuan's transaction_decode.go requires numeric reqId. app/session
        // identify an editor to exclude from the broadcast. We have no such editor.
        await this.post('/api/transactions',{reqId:Date.now(),transactions:[{doOperations:[
          {action:'appendInsert',id:list,parentID:owner,data},{action:'move',...move}
        ]}]});
      }
      // A successful response may still mean a skipped move. Flush the SQL
      // index after the native transaction before checking the original IDs.
      await this.post('/api/sqlite/flushTransaction');
      const [[saved],after]=await Promise.all([read(list),this.branch(task)]);
      if(!saved||!sameNative({...task,parentId:parent?.id,updated:saved.updated},saved)||
          children.length!==after.length||children.some((row,i)=>row.id!==after[i].id||
            row.parent!==after[i].parent||row.task!==after[i].task))throw Error();
      return saved;
    }catch{throw Error('未能确认移动结果，请在思源原文中核对，勿重复移动。');}
  }

  async toggle(task: NativeTodo, done: boolean, strict=false,restoreMarker?:'/'|' '): Promise<NativeTodo> {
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
    if (current.done === done && (done||!restoreMarker||current.marker===restoreMarker)) return current;
    await this.post('/api/block/updateTaskListItemMarker', {id:task.id, marker:done ? 'X' : restoreMarker==='/'?'/':' '});
    await this.post('/api/sqlite/flushTransaction');
    const saved = await read();
    if (saved.done !== done || (!done&&restoreMarker&&saved.marker!==restoreMarker)) throw Error('任务状态未确认，请先检查原文');
    return saved;
  }
}
