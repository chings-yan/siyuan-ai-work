import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentTaskLinks, type DocumentTaskLink } from '../src/task/document-links.ts';
import type { TaskLookup } from '../src/task/reader.ts';
import { WorkCatalog, type CatalogPorts } from '../src/work/catalog.ts';
import { WorkStore, type TaskLink } from '../src/work/store.ts';

const WORK = '20991130000000-aaaaaaa', OTHER = '20991130000001-bbbbbbb';
const CHILD = '20991130000002-ccccccc', SHARED = '20991130000003-ddddddd';
const OUTSIDE = '20991130000004-eeeeeee', DELETED = '20991130000005-fffffff';
const KEY = 'ai-work-document-task-links-v1', NATIVE = 'siyuan-native-local';
const link = (documentId: string, taskId: string): DocumentTaskLink => ({ documentId, taskId, connectionId: NATIVE });
const owner = (workId: string, taskId: string, connectionId = NATIVE): TaskLink => ({ workId, taskId, connectionId });

function fixture() {
  const formal = { schema: 2, works: [WORK, OTHER], chats: [], pins: {}, tasks: [
    owner(WORK, 'primary'), owner(WORK, 'gone'), owner(WORK, 'mismatch'), owner(WORK, 'offline'),
    owner(WORK, 'foreign', 'another-connection'), owner(OTHER, 'other'),
  ] };
  const stored = { schema: 1, links: [
    link(CHILD, 'primary'), link(SHARED, 'primary'), link(SHARED, 'other'), link(CHILD, 'other'),
    link(OTHER, 'primary'), link(OUTSIDE, 'primary'), link(DELETED, 'primary'), link(CHILD, 'gone'),
    link(CHILD, 'mismatch'), link(CHILD, 'offline'), link(CHILD, 'foreign'), link(CHILD, 'unowned'),
  ] };
  const disk = new Map<string, unknown>([['work-formal-v2', formal], [KEY, stored]]);
  const reads: string[] = [], requests: string[][] = [];
  const storage = {
    loadData: async (key: string) => { reads.push(key); return structuredClone(disk.get(key)); },
    saveData: async () => assert.fail('catalog navigation wrote plugin storage'),
  };
  const links = new DocumentTaskLinks(storage);
  const ports: CatalogPorts = {
    store: new WorkStore(storage),
    host: {
      getDocumentPath: async id => id === DELETED ? null : '/' + id + '.sy',
      getDocumentTitle: async id => id === DELETED ? '' : '测试资料 ' + id,
      listDescendantDocuments: async id => id === WORK ? [CHILD] : [],
    },
    service: {
      readWork: async id => ({ id, title: '测试工作区', goal: '', status: 'active' }),
      listExternalDocuments: async id => id === WORK ? [CHILD, SHARED, DELETED] : [SHARED],
    },
    rooms: { listForWork: async () => [] },
    taskReader: {
      listRecent: async () => ({kind: 'found', value: []}),
      getTask: async (id): Promise<TaskLookup> => {
        if (id === 'gone') return {kind: 'missing'};
        if (id === 'offline') return {kind: 'unavailable', reason: '离线'};
        return {kind: 'found', value: {id: id === 'mismatch' ? 'wrong-id' : id, title: '测试任务', completed: false,
          documentId: id === 'primary' ? CHILD : null, createdAt: '', projectId: null}};
      },
    },
    readSupplementalTaskLinks: ids => { requests.push([...ids]); return links.listForDocuments(ids); },
  };
  return { formal, disk, reads, requests, ports, catalog: new WorkCatalog(ports) };
}

test('global catalog reads supplemental storage once and joins only confirmed task and material identities within each Work', async () => {
  const f = fixture();
  const {works} = await f.catalog.load();
  assert.deepEqual(works.map(work => work.supplementalTaskLinks), [
    {value: [link(CHILD, 'primary'), link(SHARED, 'primary')]},
    {value: [link(SHARED, 'other')]},
  ]);
  const task = works[0].tasks.value!.find(row => row.taskId === 'primary')!.lookup;
  assert.equal(task.kind === 'found' && task.value.documentId, CHILD);
  assert.deepEqual(f.requests, [[WORK, CHILD, SHARED, OTHER]]);
  assert.equal(f.reads.filter(key => key === KEY).length, 1);
});

test('detail catalog reads only the selected Work’s materials and keeps tasks with no primary document linkable by explicit supplement', async () => {
  const f = fixture();
  const {works} = await f.catalog.load(OTHER);
  assert.deepEqual(works.map(work => work.supplementalTaskLinks), [{value: [link(SHARED, 'other')]}]);
  assert.deepEqual(f.requests, [[OTHER, SHARED]]);
  assert.equal(f.reads.filter(key => key === KEY).length, 1);
});

for (const canOpen of [true, false]) test('managed descendants keep their native row and only verified original materials get task links when Reader opening is ' + canOpen, async () => {
  const f = fixture(), checked: string[][] = [];
  f.ports.canOpenReader = () => canOpen;
  f.ports.readableDocuments = async ids => { checked.push(ids); return new Set([WORK, SHARED]); };
  const [work] = (await f.catalog.load(WORK)).works;
  assert.deepEqual(work.documents.value?.map(doc => [doc.id, doc.sourceState, doc.readerEligible]), [
    [WORK, 'verified', canOpen], [CHILD, 'excluded', false], [SHARED, 'verified', canOpen], [DELETED, 'excluded', false],
  ]);
  assert.deepEqual(work.supplementalTaskLinks, {value: [link(SHARED, 'primary')]});
  assert.deepEqual(checked, [[WORK, CHILD, SHARED, DELETED]]);
  assert.deepEqual(f.requests, [[WORK, SHARED]]);
});

test('a failed original-document classification preserves native materials and makes relationship provenance uncertain', async () => {
  const f = fixture();
  f.ports.readableDocuments = async () => { throw new Error('索引不可核验'); };
  const [work] = (await f.catalog.load(WORK)).works;
  const child = work.documents.value?.find(doc => doc.id === CHILD);
  assert.equal(child?.title.value, '测试资料 ' + CHILD);
  assert.equal(child?.sourceState, 'unverified');
  assert.equal(child?.readerEligible, false);
  assert.match(work.supplementalTaskLinks?.error ?? '', /核验|核对/);
  assert.deepEqual(f.requests, []);
});

test('unknown supplemental storage is surfaced without claiming zero links or losing valid primary task data', async () => {
  const f = fixture();
  f.disk.set(KEY, {schema: 1, links: [link(CHILD, 'primary'), link(OUTSIDE, 'unowned'), link(OUTSIDE, 'unowned')]});
  const [work] = (await f.catalog.load(WORK)).works;
  assert.match(work.supplementalTaskLinks?.error ?? '', /无法读取/);
  assert.equal(work.supplementalTaskLinks?.value, undefined);
  assert.equal(work.tasks.value![0].lookup.kind, 'found');
  assert.equal(f.reads.filter(key => key === KEY).length, 1);
});

test('empty or unverifiable Work scopes skip supplemental storage and preserve the cause of a failed inventory', async () => {
  const f = fixture();
  f.formal.tasks = [owner(WORK, 'foreign', 'other-connection')];
  assert.deepEqual((await f.catalog.load(WORK)).works[0].supplementalTaskLinks, {value: []});
  f.formal.tasks = [owner(WORK, 'primary')];
  f.ports.host.listDescendantDocuments = async () => { throw new Error('目录读取失败'); };
  assert.match((await f.catalog.load(WORK)).works[0].supplementalTaskLinks?.error ?? '', /目录读取失败/);
  assert.deepEqual(f.requests, []);
  assert.equal(f.reads.includes(KEY), false);
});

test('the formal store rejects a native task claimed by two works before the catalog can infer a supplemental relationship', async () => {
  const f = fixture();
  f.formal.tasks.push(owner(OTHER, 'primary'));
  for (const id of [undefined, WORK]) {
    const result = await f.catalog.load(id);
    assert.deepEqual(result.works, []);
    assert.match(result.error ?? '', /正式关系数据损坏/);
  }
  assert.equal(f.reads.includes(KEY), false);
});

test('document batch reads deduplicate the scope and use the supplied read-only source for fresh data and failures', async () => {
  const fallback = {loadData: async () => assert.fail('fallback storage used'), saveData: async () => assert.fail('storage written')};
  const links = new DocumentTaskLinks(fallback);
  const reads: string[] = [];
  const stored = {schema: 1, links: [link(OUTSIDE, 'unowned'), link(SHARED, 'other'), link(CHILD, 'primary')]};
  const disk = {loadData: async (key: string) => { reads.push(key); return stored; }};
  assert.deepEqual(await links.listForDocuments([], disk), []);
  await assert.rejects(links.listForDocuments([SHARED, 'invalid-id'], disk), /标识无效/);
  assert.deepEqual(reads, []);
  assert.deepEqual(await links.listForDocuments([CHILD, SHARED, CHILD], disk), [link(SHARED, 'other'), link(CHILD, 'primary')]);
  assert.deepEqual(reads, [KEY]);
  await assert.rejects(links.listForDocuments([SHARED], {loadData: async () => { throw Error('disk offline'); }}), /disk offline/);
});

test('the paused task integration leaves formal and supplemental relations on disk and reads documents for both home and Work', async () => {
  const f=fixture(), before=structuredClone(f.disk), taskReads:string[]=[];
  const ports:CatalogPorts={...f.ports,taskIntegration:false,
    store:{listWorks:()=>f.ports.store.listWorks(),getResume:id=>f.ports.store.getResume(id),
      listChats:id=>f.ports.store.listChats(id),listTasks:async id=>{taskReads.push('formal '+id);return [];}},
    taskReader:{listRecent:async()=>{taskReads.push('recent');return {kind:'found',value:[]};},
      getTask:async id=>{taskReads.push('lookup '+id);return {kind:'missing'};}}};
  const catalog=new WorkCatalog(ports);
  for(const id of [undefined,WORK]){
    const snapshot=await catalog.load(id,true);
    assert.equal(snapshot.works[0]?.record.value?.id,WORK);
    assert.ok(snapshot.works[0]?.documents.value?.some(doc=>doc.id===CHILD));
    assert.equal(snapshot.works[0]?.supplementalTaskLinks,undefined);
  }
  assert.deepEqual(taskReads,[]);
  assert.deepEqual(f.requests,[]);
  assert.deepEqual(f.disk,before);
});
