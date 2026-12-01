import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
// @ts-expect-error The runtime module exposes the bridge HTTP server.
import { createBridgeServer } from '../../scripts/bridge.mjs';

export const WORK = '20261120083000-abcdefg';
export const SOURCE = '20261120083001-abcdefg';
export const OTHER = '20261120083002-abcdefg';
export const CAP = 'private-bridge-'.repeat(6);
export const BEARER = 'private-synthetic-a2a-token';
export const TEXT = '雨落下来。\n第二行保留 🌧️ 与空格。 ';
export const TITLE = '合成原文标题';
export const OUTPUT = JSON.stringify({ title: '雨', root: { text: '原文', children: [{ text: '降雨', quote: '雨落下来。', children: [] }] } });
export const hash = (s: string) => createHash('sha256').update(s).digest('hex');

type Task = { id: string; contextId: string; scope: string };
type Rpc = { id: string; jsonrpc: string; method: string; params: Record<string, any> };
type HttpCall = { path: string; auth?: string; bridgeCapability?: string; version?: string; rpc?: Rpc };
type Fixtures = { topology?: (rows: any[]) => any[]; health?: (res: ServerResponse) => void; summary: (rows: any[]) => any[]; card: (card: any) => any; send: (task: any) => any; get: (task: any) => any; list: (rows: any[]) => any[]; dropSend: boolean };

export async function listen(server: Server) {
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return 'http://127.0.0.1:' + address.port;
}
export async function close(server: Server) {
  server.closeAllConnections();
  await new Promise<void>(done => server.close(() => done()));
}
async function jsonBody(req: IncomingMessage) {
  const bytes: Buffer[] = [];
  for await (const chunk of req) bytes.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(bytes).toString());
}
export function send(res: ServerResponse, value: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(value));
}
function taskView(task: Task, output: string) {
  return { id: task.id, contextId: task.contextId, status: { state: 'TASK_STATE_COMPLETED', timestamp: new Date().toISOString(),
    message: { role: 'ROLE_AGENT', contextId: task.contextId, messageId: randomUUID(), parts: [{ mediaType: 'text/plain', text: output }] } },
    artifacts: [{ artifactId: randomUUID(), parts: [{ mediaType: 'text/plain', text: output }] }] };
}
export async function setup(t: TestContext, output = OUTPUT) {
  const directory = await mkdtemp(join(tmpdir(), 'reader-map-bridge-'));
  const calls: HttpCall[] = [], tasks: Task[] = [];
  const fixtures: Fixtures = { summary: value => value, card: value => value, send: value => value, get: value => value, list: value => value, dropSend: false };
  let upstream: string;
  const server = createServer(async (req, res) => {
    const path = req.url!;
    const rpc = req.method === 'POST' ? await jsonBody(req) as Rpc : undefined;
    calls.push({ path, rpc, auth: req.headers.authorization, bridgeCapability: req.headers['x-siyuan-collab-token'] as string, version: req.headers['a2a-version'] as string });
    if (req.headers.authorization !== 'Bearer ' + BEARER) return send(res, { diagnostic: CAP }, 401);
    let rows = [
      { slug: 'default', name: 'Local Hermes', profile: 'default', tenant: null, local: true, url: upstream + '/' },
      { slug: 'reader', name: '合成 Reader', profile: 'source-only', tenant: 'books', local: false, url: upstream + '/research/' },
    ];
    if (fixtures.topology) rows = fixtures.topology(rows);
    if (path === '/health' && fixtures.health) return fixtures.health(res);
    if (path === '/health') return send(res, { status: 'ok', agent: 'Local Hermes', served_agents: fixtures.summary(rows) });
    const row = rows.find(row => path === new URL(row.url).pathname + '.well-known/agent-card.json');
    if (row) return send(res, fixtures.card({ name: row.name, url: row.url, version: '1.0.0', description: 'synthetic',
      provider: { organization: 'Hermes Agent', url: row.url }, supportedInterfaces: [{ url: row.url, protocolBinding: 'JSONRPC', protocolVersion: '1.0', ...(row.tenant ? { tenant: row.tenant } : {}) }],
      capabilities: { streaming: row.local, pushNotifications: true }, defaultInputModes: ['text/plain'], defaultOutputModes: ['text/plain'], skills: [],
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, security: [{ bearer: [] }] }));
    if (!rpc || !rows.some(row => new URL(row.url).pathname === path) || rpc.jsonrpc !== '2.0' || rpc.params.tenant !== (path === '/' ? undefined : 'books') || req.headers['a2a-version'] !== '1.0') return send(res, { diagnostic: BEARER }, 400);
    const result = (value: unknown) => send(res, { jsonrpc: '2.0', id: rpc.id, result: value });
    if (rpc.method === 'SendMessage') {
      const task = { id: 'task-' + randomUUID(), contextId: rpc.params.message.contextId, scope: path };
      tasks.push(task);
      if (fixtures.dropSend) { res.destroy(); return; }
      return result({ task: fixtures.send(taskView(task, output)) });
    }
    if (rpc.method === 'ListTasks') {
      const listed = fixtures.list(tasks.filter(task => task.contextId === rpc.params.contextId && (path === '/' || task.scope === path)).map(task => taskView(task, output)));
      return result({ tasks: listed, totalSize: listed.length, nextPageToken: '', pageSize: rpc.params.pageSize });
    }
    if (rpc.method === 'GetTask') {
      const task = tasks.find(task => task.id === rpc.params.id && (path === '/' || task.scope === path));
      return task ? result(fixtures.get(taskView(task, output))) : send(res, { jsonrpc: '2.0', id: rpc.id, error: { code: -32001, message: BEARER } });
    }
    return send(res, {}, 404);
  });
  upstream = await listen(server);
  const bridges: Server[] = [];
  t.after(async () => { for (const bridge of bridges) await close(bridge); await close(server); await rm(directory, { force: true, recursive: true }); });
  async function bridge(allowed = 'reader', url = upstream, token = BEARER, cap = CAP, probeTimeoutMs = 5000) {
    const cfg = { HERMES_READER_A2A_URL: url, HERMES_READER_A2A_TOKEN: token, HERMES_READER_A2A_AGENTS: allowed };
    const old = Object.fromEntries(Object.keys(cfg).map(key => [key, process.env[key]]));
    let instance: Server;
    try {
      Object.assign(process.env, cfg);
      instance = createBridgeServer({ capability: cap, probeTimeoutMs, bindingsFile: join(directory, 'bindings.json'), bindingsV2File: join(directory, 'bindings-v2.json') }).server;
    } finally {
      for (const [key, val] of Object.entries(old)) if (val === undefined) delete process.env[key]; else process.env[key] = val;
    }
    bridges.push(instance);
    const base = await listen(instance);
    const call = async (path: string, body?: unknown, work = WORK, capability = cap) => {
      const res = await fetch(base + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json',
        'X-Siyuan-Collab-Token': capability, 'X-Siyuan-Document-Root': work }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: res.status, body: await res.json() as any };
    };
    return Object.assign(call, { base });
  }
  return { directory, upstream, tasks, calls, fixtures, bridge, call: await bridge() };
}
