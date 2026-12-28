import { createHmac, randomUUID } from 'node:crypto';
import { MapFault, configuration, discover, rpc, mapPrompt, mapSourceKinds, reviewPrompt, checkTask, taskOutput, digest, sha256, isObject, slug, taskKey } from './reader-map-a2a-protocol.mjs';
import { operationFiles } from './reader-map-a2a-store.mjs';
import { checkedPdfMapScope, checkedPdfPageSpans, mapPassages, isReviewVersion, reviewUsesNotes, reviewVersions } from './reader-map-passages.mjs';
import { codexConnection, codexId, codexMedia, createReadingCodex, ReaderCodexFault, validCodexModel } from './reader-codex.mjs';
import { loopbackAddress } from './model-api-wire.mjs';
import { apiConnectionId } from './reader-api-identity.mjs';
import {analysisPlans,checkedAnalysisInput,documentAnalysisPrompt,checkedWholeContext} from './reader-document-analysis.mjs';
import { apiCatalogChoices, readApiCatalog, readApiSecrets, readCompletionResult, ReaderApiFault, ReaderHermesFault, safeReadingText, selectApiAgent, sendCompletion } from './reader-model-completions.mjs';

const AGENTS = '/reader/map-agents';
const apiCatalogMedia = 'application/vnd.hermes-workbench.reader-model-api+json';
const providersCatalogMedia = 'application/vnd.hermes-workbench.reader-model-providers+json';
const generationCatalogMedia = 'application/vnd.hermes-workbench.reader-generation+json';
const documentCatalogMedia = 'application/vnd.hermes-workbench.reader-document+json';
const hermesConnection = 'reader-hermes';
const nativeKind = id => /^hermes-(studio|serve)-[a-f0-9]{32}$/.exec(id)?.[1];
const validNativeId = (id, identity) => Boolean(nativeKind(id)) && sha256(identity) && id.endsWith('-' + identity.slice(0, 32));
export function readerCatalogState(states) {
  return ['ready', 'unauthorized', 'invalid', 'unreachable', 'empty', 'unsupported', 'unknown', 'unconfigured']
    .find(state => states.includes(state)) ?? 'unconfigured';
}
function a2aAvailability(error) {
  if (error?.code === 'reader_map_upstream_auth') return 'unauthorized';
  if (error?.code === 'reader_map_config_invalid' || error?.code === 'reader_map_protocol') return 'invalid';
  return 'unreachable';
}
function acceptsCatalog(media, accept = '') {
  return accept.toLowerCase().split(',').some(range => {
    const [type, ...parameters] = range.trim().split(/\s*;\s*/);
    if (type !== media) return false;
    const quality = parameters.find(p => /^q\s*=/.test(p));
    if (quality === undefined) return true;
    const match = /^q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/.exec(quality);
    return match !== null && Number(match[1]) > 0;
  });
}
const articleRequestLimit = 400_000;
const runRoutes = new Map([
  ['/reader/document-runs', { review: false, document: true, submit: true }],
  ['/reader/document-runs/inspect', { review: false, document: true, submit: false }],
  ['/reader/map-runs', { review: false, submit: true }],
  ['/reader/map-runs/inspect', { review: false, submit: false }],
  ['/reader/review-runs', { review: true, submit: true }],
  ['/reader/review-runs/inspect', { review: true, submit: false }],
]);
const idFields = ['operationId', 'sourceId', 'sourceDigest', 'agentId', 'agentIdentity'];
const docId = value => typeof value === 'string' && /^\d{14}-[a-z0-9]{7}$/.test(value);
const hasSecret = (value, secrets) => secrets.some(secret => secret && value.includes(secret));
const noteBinding = value => reviewUsesNotes(value.reviewVersion) ? { notesDigest: value.notesDigest } : {};
const mapSourceBinding = value => value.sourceKind === undefined ? {} : { sourceKind: value.sourceKind, scopeDigest: value.scopeDigest, ...(['pdf-pages','pdf-document'].includes(value.sourceKind)?{pdfPagesDigest:value.pdfPagesDigest}:{}) };
const documentBinding = value => value.documentVersion===undefined?{}:{documentVersion:value.documentVersion,documentStage:value.documentStage,documentDigest:value.documentDigest};
const evidenceBinding = value => ({ ...noteBinding(value), ...mapSourceBinding(value),...documentBinding(value) });
const sameEvidence = (left, right) => left.notesDigest === right.notesDigest && left.sourceKind === right.sourceKind && left.scopeDigest === right.scopeDigest && left.pdfPagesDigest === right.pdfPagesDigest &&
  left.documentVersion===right.documentVersion&&left.documentStage===right.documentStage&&left.documentDigest===right.documentDigest;
function runScope(value) {
  if(value.documentVersion!==undefined)return documentBinding(value);
  if (value.reviewVersion !== undefined) return { reviewVersion: value.reviewVersion, ...noteBinding(value) };
  if (value.qualityVersion === 2) return { qualityVersion: 2, focusDigest: value.focusDigest, ...mapSourceBinding(value) };
  return {};
}

async function requestBody(req, { review, submit, document=false }) {
  // Up to 90,000 UTF-16 code units of article and notes may arrive as JSON Unicode escapes.
  const limit = !submit ? 4096 : review ? 600_000 : articleRequestLimit;
  if (Number(req.headers['content-length']) > limit) throw new MapFault('reader_map_too_large');
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) { req.resume(); throw new MapFault('reader_map_too_large'); }
    chunks.push(chunk);
  }
  let body;
  try { body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))); }
  catch { throw new MapFault(bytes > articleRequestLimit ? 'reader_map_too_large' : 'reader_map_invalid'); }
  const withNotes = review && reviewUsesNotes(body?.reviewVersion);
  if (!withNotes && bytes > articleRequestLimit) throw new MapFault('reader_map_too_large');
  if (!isObject(body)) throw new MapFault('reader_map_invalid');
  const quality = !review && body.qualityVersion === 2;
  const fields = submit ? [...idFields, 'sourceTitle', 'text'] : [...idFields];
  if (Object.hasOwn(body, 'connectionId')) {
    const api = body.connectionId === apiConnectionId && (body.agentId === 'reader-api' ||
      sha256(body.agentIdentity) && body.agentId === 'reader-api-' + body.agentIdentity.slice(0, 32));
    if (body.connectionId === codexConnection) {
      if (!sha256(body.agentIdentity) || body.agentId !== codexId(body.agentIdentity) || !validCodexModel(body.codexModel)) throw new MapFault('reader_map_invalid');
      fields.push('codexModel');
    } else if (!api && !(body.connectionId === hermesConnection && validNativeId(body.agentId, body.agentIdentity))) throw new MapFault('reader_map_invalid');
    fields.push('connectionId');
  }
  if(document){
    if(![1,2].includes(body.documentVersion)||!['section','merge'].includes(body.documentStage)||!sha256(body.documentDigest))throw new MapFault('reader_map_invalid');
    fields.push('documentVersion','documentStage','documentDigest');
  }else if (review) {
    if (!isReviewVersion(body.reviewVersion)) throw new MapFault('reader_map_invalid');
    fields.push('reviewVersion');
    if(submit&&[6,7].includes(body.reviewVersion))fields.push('documentContext');
    if (withNotes) {
      if (!sha256(body.notesDigest)) throw new MapFault('reader_map_invalid');
      fields.push('notesDigest');
      if (submit) fields.push('notesText');
    }
  } else if (quality) {
    fields.push('qualityVersion', 'focusDigest');
    if (Object.hasOwn(body, 'sourceKind')) {
      if (!(mapSourceKinds.includes(body.sourceKind)||['pdf-document','article-document'].includes(body.sourceKind)) || !sha256(body.scopeDigest)) throw new MapFault('reader_map_invalid');
      fields.push('sourceKind', 'scopeDigest');
      if(body.sourceKind==='article-document'&&submit)fields.push('articleScope','documentContext');
      if(body.sourceKind==='article-document'&&submit){
      try{const s=body.articleScope;if(!isObject(s)||Object.keys(s).length!==3||s.kind!==body.sourceKind||!sha256(s.sourceDigest)||!sha256(s.analysisDigest)||
        checkedWholeContext(body.documentContext).version!==2||digest(body.documentContext)!==s.analysisDigest||digest(JSON.stringify([body.sourceId,body.sourceDigest,s]))!==body.scopeDigest)throw Error();}
      catch{throw new MapFault('reader_map_invalid');}
    }
    if(['pdf-pages','pdf-document'].includes(body.sourceKind)){
        if(!sha256(body.pdfPagesDigest))throw new MapFault('reader_map_invalid');
        fields.push('pdfPagesDigest');
        if(submit){fields.push('pdfScope','pdfPages');if(body.sourceKind==='pdf-document')fields.push('documentContext');}
      }
    }
    if (submit) fields.push('focus');
  }
  if (Object.keys(body).length !== fields.length || !fields.every(key => Object.hasOwn(body, key)) || quality && !sha256(body.focusDigest) ||
      !taskKey(body.operationId) || !docId(body.sourceId) || !sha256(body.sourceDigest) || !slug(body.agentId) || !sha256(body.agentIdentity)) throw new MapFault('reader_map_invalid');
  if (submit) {
    if (typeof body.text !== 'string' || !body.text.trim() || typeof body.sourceTitle !== 'string' || !body.sourceTitle.trim()) throw new MapFault('reader_map_invalid');
    if (body.text.length > 60000 || body.sourceTitle.length > 512) throw new MapFault('reader_map_too_large');
    if (!body.text.isWellFormed() || !body.sourceTitle.isWellFormed()) throw new MapFault('reader_map_invalid');
    if (digest([6,7].includes(body.reviewVersion)?JSON.stringify([body.text,body.documentContext]):body.text) !== body.sourceDigest) throw new MapFault('reader_map_digest_mismatch');
    if([6,7].includes(body.reviewVersion)){try{checkedWholeContext(body.documentContext);}catch{throw new MapFault('reader_map_invalid');}}
    if(document){
      try{const analysis=checkedAnalysisInput(body.text,body.documentStage);if(analysis.documentDigest!==body.documentDigest||analysis.version!==body.documentVersion)throw Error();}
      catch{throw new MapFault('reader_map_invalid');}
    }
    if(['pdf-pages','pdf-document'].includes(body.sourceKind)){
      try{
        const scope=checkedPdfMapScope(body.pdfScope,body.sourceId),pages=checkedPdfPageSpans(body.text,body.pdfPages,scope);
        mapPassages(body.text,pages);
        if(scope.kind!==body.sourceKind)throw Error();
        if(scope.kind==='pdf-document'&&(typeof body.documentContext!=='string'||!body.documentContext.trim()||!body.documentContext.isWellFormed()||body.documentContext.length>16000||digest(body.documentContext)!==scope.analysisDigest))throw Error();
        if(digest(JSON.stringify([body.sourceId,body.sourceDigest,scope]))!==body.scopeDigest||digest(JSON.stringify(pages))!==body.pdfPagesDigest)throw Error();
      }catch{throw new MapFault('reader_map_invalid');}
    }
    if (withNotes) {
      if (typeof body.notesText !== 'string' || !body.notesText.trim() || !body.notesText.isWellFormed()) throw new MapFault('reader_map_invalid');
      if (body.notesText.length > 30000) throw new MapFault('reader_map_too_large');
      if (digest(body.notesText) !== body.notesDigest) throw new MapFault('reader_map_digest_mismatch');
    }
    if (quality) {
      // UTF-8 hashing must address the same characters that JSON sends to the model.
      if (typeof body.focus !== 'string' || !body.focus.isWellFormed() || body.focus !== body.focus.trim() ||
          /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(body.focus)) throw new MapFault('reader_map_invalid');
      if (body.focus.length > 400) throw new MapFault('reader_map_too_large');
      if (digest(body.focus) !== body.focusDigest) throw new MapFault('reader_map_focus_mismatch');
    }
  }
  return body;
}

function boundCredential(intent, config, capability) {
  // A keyed, per-context binding detects a changed peer or pairing after restart.
  // The local journal never stores a bridge or A2A credential.
  // A native choice includes its verified service, account/installation, profile and route in agentIdentity.
  // Its signed completion is local and remains inspectable when the native service is offline.
  const route = intent.connectionId === codexConnection ? [codexConnection, null] :
    intent.connectionId === hermesConnection ? [hermesConnection, intent.installId] : [config.origin, config.token];
  const identity = [...route, intent.contextId, intent.workId, ...idFields.map(k => intent[k]), intent.profile];
  // Preserve the shipped review and map MAC layouts when opening an older journal.
  if (intent.reviewVersion !== undefined) identity.push('review', intent.reviewVersion);
  else if (intent.qualityVersion === 2) identity.push(intent.qualityVersion, intent.focusDigest);
  if (intent.sourceKind !== undefined) identity.push('map-source', intent.sourceKind, intent.scopeDigest);
  if (['pdf-pages','pdf-document'].includes(intent.sourceKind)) identity.push(intent.sourceKind,intent.pdfPagesDigest);
  if (reviewUsesNotes(intent.reviewVersion)) identity.push(intent.notesDigest);
  if (intent.connectionId === apiConnectionId) identity.push('reader-api-connection', intent.connectionId);
  if (intent.documentVersion!==undefined)identity.push('document-analysis',intent.documentVersion,intent.documentStage,intent.documentDigest);
  return createHmac('sha256', capability).update(JSON.stringify(identity)).digest('hex');
}
function checkIntent(intent, body, workId, config, capability) {
  const hasQuality = Object.hasOwn(intent, 'qualityVersion') || Object.hasOwn(intent, 'focusDigest');
  const invalidReview = Object.hasOwn(intent, 'reviewVersion') && (!isReviewVersion(intent.reviewVersion) || hasQuality);
  const invalidNotes = reviewUsesNotes(intent.reviewVersion) ? !sha256(intent.notesDigest) : Object.hasOwn(intent, 'notesDigest');
  const scoped = Object.hasOwn(intent, 'sourceKind') || Object.hasOwn(intent, 'scopeDigest');
  const invalidPdf = ['pdf-pages','pdf-document'].includes(intent.sourceKind)?!sha256(intent.pdfPagesDigest):Object.hasOwn(intent,'pdfPagesDigest');
  const documentFields=['documentVersion','documentStage','documentDigest'];
  const document=documentFields.some(k=>Object.hasOwn(intent,k));
  const invalidDocument=document&&(![1,2].includes(intent.documentVersion)||!['section','merge'].includes(intent.documentStage)||!sha256(intent.documentDigest)||hasQuality||Object.hasOwn(intent,'reviewVersion')||scoped);
  if (intent.version !== 1 || !taskKey(intent.contextId) || typeof intent.profile !== 'string' || !sha256(intent.binding) || invalidReview || invalidNotes || invalidPdf || invalidDocument ||
      scoped && (intent.qualityVersion !== 2 || !((mapSourceKinds.includes(intent.sourceKind)||intent.sourceKind==='article-document')||intent.sourceKind==='pdf-document') || !sha256(intent.scopeDigest)) ||
      Object.hasOwn(intent, 'connectionId') && ![apiConnectionId, hermesConnection, codexConnection].includes(intent.connectionId) ||
      intent.connectionId === codexConnection && (!sha256(intent.agentIdentity) || intent.agentId!==codexId(intent.agentIdentity) || !validCodexModel(intent.profile)) ||
      (intent.connectionId === hermesConnection ? !validNativeId(intent.agentId, intent.agentIdentity) ||
        (nativeKind(intent.agentId) === 'studio' ? intent.installId !== null : typeof intent.installId !== 'string' || !intent.installId) : Object.hasOwn(intent, 'installId')) ||
      hasQuality && (intent.qualityVersion !== 2 || !sha256(intent.focusDigest))) throw new MapFault('reader_map_storage');
  if (intent.workId !== workId || idFields.some(k => intent[k] !== body[k]) || intent.connectionId !== body.connectionId ||
      intent.connectionId === codexConnection && intent.profile !== body.codexModel || intent.reviewVersion !== body.reviewVersion ||
      !sameEvidence(intent, body) || intent.qualityVersion !== body.qualityVersion || intent.focusDigest !== body.focusDigest ||
      boundCredential(intent, config, capability) !== intent.binding) throw new MapFault('reader_map_scope');
}
function pending(intent, taskId = null) {
  const { workId, operationId, sourceId, sourceDigest, agentIdentity, agentId, profile, contextId } = intent;
  return { state: 'pending', workId, operationId, sourceId, sourceDigest, agentIdentity, contextId, taskId, ...runScope(intent),
    agent: { agentId, profile, connectionId: intent.connectionId ?? 'hermes-a2a-local', installId: intent.installId ?? null } };
}
async function bindTask(files, intent, taskId) {
  const { value } = await files.publish('task', { contextId: intent.contextId, taskId, ...evidenceBinding(intent) });
  if (value.contextId !== intent.contextId || value.taskId !== taskId || !sameEvidence(value,intent)) throw new MapFault('reader_map_unverified');
}

export function createReaderRunRoutes({ directory, capability, fetchImpl, timeoutMs = 5000, env = process.env, apiSettings, apiTimeoutMs = 180_000, getCodexRuntime,
  nativeCatalog = async () => ({ state: 'unconfigured', agents: [] }) }) {
  const rawUrl = env.HERMES_READER_A2A_URL, agentList = env.HERMES_READER_A2A_AGENTS, token = env.HERMES_READER_A2A_TOKEN;
  const privateCredentials = [capability, token];
  const codexReader = createReadingCodex(getCodexRuntime);
  const protectedAgent = (descriptor, secrets) => [descriptor.agentId, descriptor.name, descriptor.profile].some(s => hasSecret(s, secrets));
  const checkedAgent = async (config, body, secrets) => {
    const [agent] = await discover(config, fetchImpl, body.agentId, timeoutMs);
    if (agent.identity !== body.agentIdentity || protectedAgent(agent.descriptor, secrets)) throw new MapFault('reader_map_agent_changed');
    return agent;
  };
  async function readback(config, agent, intent, files, taskId, secrets) {
    if (hasSecret(taskId, secrets)) throw new MapFault('reader_map_unverified');
    const task = await rpc(config, fetchImpl, agent, 'GetTask', { id: taskId }, timeoutMs);
    if (!task) return pending(intent, taskId);
    checkTask(task, intent.contextId, taskId);
    const ack = await files.read('ack');
    if (ack && (ack.contextId !== intent.contextId || ack.taskId !== taskId || !sameEvidence(ack,intent) || ack.state === 'unverified' ||
        !['TASK_STATE_SUBMITTED', 'TASK_STATE_WORKING'].includes(ack.state) && ack.state !== task.status?.state)) throw new MapFault('reader_map_unverified');
    const output = taskOutput(task);
    if (output === null) return pending(intent, taskId);
    const outputDigest = digest(output);
    if (!safeReadingText(output, secrets) || ack?.state === 'TASK_STATE_COMPLETED' && ack.outputDigest !== outputDigest) throw new MapFault('reader_map_unverified');
    const { value } = await files.publish('receipt', { contextId: intent.contextId, taskId, outputDigest, generatedAt: new Date().toISOString(), ...evidenceBinding(intent) });
    if (value.contextId !== intent.contextId || value.taskId !== taskId || value.outputDigest !== outputDigest || !sameEvidence(value,intent) ||
        typeof value.generatedAt !== 'string' || !Number.isFinite(Date.parse(value.generatedAt))) throw new MapFault('reader_map_unverified');
    return { ...pending(intent, taskId), state: 'complete', generatedAt: value.generatedAt, output };
  }
  async function inspect(config, agent, intent, files, secrets) {
    const known = await files.read('task') ?? await files.read('ack');
    if (known && (known.contextId !== intent.contextId || !taskKey(known.taskId) || !sameEvidence(known,intent))) throw new MapFault('reader_map_storage');
    // The official task store treats the empty root slug and tenant as wildcards.
    // A root task is attributable only when its own SendMessage acknowledged that exact id.
    if (agent.tenant === null) return known ? readback(config, agent, intent, files, known.taskId, secrets) : pending(intent);
    const result = await rpc(config, fetchImpl, agent, 'ListTasks', { contextId: intent.contextId, pageSize: 2 }, timeoutMs);
    if (!Array.isArray(result.tasks) || result.nextPageToken !== '' || result.totalSize !== result.tasks.length || result.tasks.length > 1) throw new MapFault('reader_map_unverified');
    if (!result.tasks.length) return pending(intent, known?.taskId);
    const candidate = result.tasks[0];
    checkTask(candidate, intent.contextId, known?.taskId);
    if (!known) await bindTask(files, intent, candidate.id);
    return readback(config, agent, intent, files, candidate.id, secrets);
  }
  async function run(config, body, workId, submit, apiCatalog, secrets, signal) {
    const codex = body.connectionId === codexConnection;
    const native = body.connectionId === hermesConnection;
    if (!codex && !native && !apiCatalog && !config) throw new MapFault('reader_map_unconfigured');
    if (!codex && !native && !apiCatalog && !config.allowed.has(body.agentId)) throw new MapFault('reader_map_agent_denied');
    if (submit && [body.operationId, body.sourceTitle, body.text, body.focus ?? '', body.notesText ?? ''].some(s => !safeReadingText(s, secrets))) throw new MapFault('reader_map_invalid');
    const files = operationFiles(directory, body.operationId);
    let intent = await files.read('intent');
    if (!intent && submit && (await files.read('ack') || await files.read('task') || await files.read('receipt') ||
        await files.read('api-result') || await files.read('hermes-result') || await files.read('codex-result'))) {
      // A concurrent first caller may have published the intent since our initial read.
      intent = await files.read('intent');
      if (!intent) throw new MapFault('reader_map_storage');
    }
    const apiAgent = apiCatalog ? selectApiAgent(apiCatalog, body, intent) : null;
    if (apiAgent) config = apiAgent.config;
    if (intent) checkIntent(intent, body, workId, config, capability);
    else if (!submit) throw new MapFault('reader_map_not_found');
    const localResult = original => readCompletionResult(files, original, capability, pending(original), secrets);
    if (intent && (native || codex)) return localResult(intent);
    if (codex && (hasSecret(body.codexModel,secrets) || !safeReadingText(body.documentContext ?? '',secrets))) throw new MapFault('reader_map_invalid');
    let agent = codex ? { descriptor:{profile:body.codexModel} } : apiAgent;
    if (native) {
      const catalog = await nativeCatalog(nativeKind(body.agentId), secrets);
      agent = catalog.agents.find(item => item.descriptor.agentId === body.agentId && item.identity === body.agentIdentity);
      if (!agent) {
        if (catalog.state === 'unauthorized') throw new ReaderHermesFault('reader_hermes_auth');
        if (catalog.state === 'unsupported') throw new ReaderHermesFault('reader_hermes_unsupported');
        if (catalog.state !== 'ready' && catalog.state !== 'empty') throw new ReaderHermesFault('reader_hermes_unavailable');
        throw new MapFault('reader_map_agent_changed');
      }
      secrets = [...secrets, agent.config.token].filter(Boolean);
      if ([body.operationId, body.sourceTitle, body.text, body.focus ?? '', body.notesText ?? ''].some(s => !safeReadingText(s, secrets))) throw new MapFault('reader_map_invalid');
    }
    if (!agent) agent = await checkedAgent(config, body, secrets);
    const recover = original => codex || native || apiAgent ? localResult(original) : inspect(config, agent, original, files, secrets);
    if (intent) return recover(intent);

    const review = body.reviewVersion !== undefined;
    intent = { version: 1, workId, ...Object.fromEntries(idFields.map(k => [k, body[k]])), ...runScope(body),
      ...(codex ? {connectionId:codexConnection} : native ? { connectionId: hermesConnection, installId: agent.descriptor.installId } : apiAgent ? { connectionId: apiConnectionId } : {}),
      profile: agent.descriptor.profile, contextId: (codex ? 'reader-codex-' : native ? 'reader-hermes-' : apiAgent ? 'reader-api-' : '') +
        (body.documentVersion!==undefined?'reader-document-':review ? 'reader-review-' : 'reader-map-') + randomUUID() };
    intent.binding = boundCredential(intent, config, capability);
    const claim = await files.publish('intent', intent);
    if (!claim.fresh) {
      checkIntent(claim.value, body, workId, config, capability);
      return recover(claim.value);
    }
    if (codex || native || apiAgent) return sendCompletion({ files, intent, codexReader, signal, capability, pending: pending(intent), fetchImpl, agent, body, timeoutMs: apiTimeoutMs, secrets });

    let sent;
    try {
      const documentPrompt=body.documentVersion!==undefined?documentAnalysisPrompt(body):null;
      const prompt = documentPrompt?documentPrompt.instructions+'\n'+documentPrompt.material:review ? reviewPrompt(body.sourceTitle, body.text, body.reviewVersion, body.notesText,body.documentContext) :
        mapPrompt(body.sourceTitle, body.text, { qualityVersion: body.qualityVersion, focus: body.focus, sourceKind: body.sourceKind, pdfPages: body.pdfPages, documentContext:body.documentContext });
      sent = await rpc(config, fetchImpl, agent, 'SendMessage', {
        message: { role: 'ROLE_USER', messageId: randomUUID(), contextId: intent.contextId,
          parts: [{ mediaType: 'text/plain', text: prompt }] },
      }, 20_000);
    } catch (error) {
      // Synchronous SendMessage can continue in Hermes after the HTTP connection drops.
      if (error instanceof MapFault && error.code === 'reader_map_unavailable') return pending(intent);
      throw error;
    }
    if (!isObject(sent.task) || Object.hasOwn(sent, 'message')) throw new MapFault('reader_map_protocol');
    checkTask(sent.task, intent.contextId);
    const taskId = sent.task.id;
    if (hasSecret(taskId, secrets)) throw new MapFault('reader_map_unverified');
    const ack = { contextId: intent.contextId, taskId, state: sent.task.status?.state, outputDigest: null, ...evidenceBinding(intent) };
    try {
      const reported = taskOutput(sent.task);
      if (reported !== null) ack.outputDigest = digest(reported);
    } catch (error) {
      if (!(error instanceof MapFault && error.code === 'reader_map_task_failed')) ack.state = 'unverified';
    }
    const { value } = await files.publish('ack', ack);
    if (value.contextId !== ack.contextId || value.taskId !== taskId || value.state !== ack.state || value.outputDigest !== ack.outputDigest ||
        !sameEvidence(value,intent)) throw new MapFault('reader_map_unverified');
    await bindTask(files, intent, taskId);
    if (ack.state === 'unverified') throw new MapFault('reader_map_unverified');
    const readAgent = await checkedAgent(config, body, secrets);
    return readback(config, readAgent, intent, files, taskId, secrets);
  }
  return async (req, url, workId, reply, res) => {
    const path = url.pathname;
    const route = runRoutes.get(path);
    if (path !== AGENTS && !route) return false;
    let cancel;
    const abort = () => cancel.abort();
    try {
      if (url.search || req.method !== (path === AGENTS ? 'GET' : 'POST')) throw new MapFault('reader_map_invalid');
      const body = route ? await requestBody(req, route) : null;
      const codex = body?.connectionId === codexConnection || (path === AGENTS && acceptsCatalog(codexMedia,req.headers.accept));
      if (codex) {
        if (!getCodexRuntime || !loopbackAddress(req.socket.remoteAddress)) throw new MapFault('reader_map_agent_denied');
        if (res?.destroyed) return true;
        cancel = new AbortController();
        res?.once('close',abort);
      }
      let apiCatalog, apiFailure, secrets;
      if (codex) {
        secrets = await readApiSecrets(apiSettings, privateCredentials);
        if (cancel.signal.aborted) return true;
      } else {
        try { apiCatalog = await readApiCatalog(apiSettings, privateCredentials, true); }
        catch (error) { apiFailure = error; }
        secrets = apiCatalog?.secrets ?? privateCredentials;
      }
      const hermes = () => configuration(rawUrl, agentList, token, capability);
      let data;
      if (path === AGENTS) {
        const withReasoning=acceptsCatalog('application/vnd.hermes-workbench.reader-reasoning+json',req.headers.accept);
        const withDetails=acceptsCatalog('application/vnd.hermes-workbench.reader-model-details+json',req.headers.accept);
        const withDocument=acceptsCatalog(documentCatalogMedia,req.headers.accept);
        const withNative = withDocument||acceptsCatalog(generationCatalogMedia, req.headers.accept);
        const allProviders = withNative || acceptsCatalog(providersCatalogMedia, req.headers.accept);
        const includeApi = allProviders || acceptsCatalog(apiCatalogMedia, req.headers.accept);
        let apiChoices = [];
        if (!codex && includeApi && apiCatalog) {
          try { apiChoices = apiCatalogChoices(apiCatalog, allProviders, withReasoning); } catch (error) { apiFailure = error; }
        }
        const a2aChoices = async () => {
          const config = hermes();
          const entries = config ? await discover(config, fetchImpl, null, timeoutMs) : [];
          return entries.map(({ descriptor, identity }) => {
            if (protectedAgent(descriptor, secrets)) throw new MapFault('reader_map_protocol');
            return { ...descriptor, identity };
          });
        };
        let agents = [], sources, diagnostics, localAgentIdentity, localModel;
        if (codex) {
          // Explicit Codex requests never probe Hermes, A2A or API models.
          ({agents,sources} = await codexReader.catalog(secrets,withDetails,cancel.signal));
        } else if (withNative) {
          const [a2a, native] = await Promise.allSettled([a2aChoices(), nativeCatalog(null, secrets, withDetails)]);
          let a2aState = rawUrl || agentList || token ? 'invalid' : 'unconfigured';
          if (a2a.status === 'fulfilled') {
            agents = a2a.value;
            if (rawUrl && agentList?.trim()) a2aState = agents.length ? 'ready' : 'empty';
          } else a2aState = a2aAvailability(a2a.reason);
          if (native.status === 'fulfilled') {
            const choices = native.value.agents.filter(a=>withReasoning||!a.reasoning);
            const local = choices.filter(agent=>agent.local===true);
            if (local.length===1) {
              localAgentIdentity=local[0].identity;
              if (withDetails) localModel=local[0].localModel;
            }
            agents.push(...choices.map(({ descriptor, identity, reasoning }) => ({ ...descriptor, identity, ...(reasoning?{reasoning}:{}) })));
          }
          sources = { hermes: readerCatalogState([a2aState, native.status === 'fulfilled' ? native.value.state : 'unknown']),
            api: apiFailure ? 'invalid' : apiChoices.length ? 'ready' : apiCatalog?.profiles.length ? 'empty' : 'unconfigured' };
          if (native.status === 'fulfilled' && native.value.diagnostics?.length) diagnostics = { version: 1, hermes: native.value.diagnostics };
        } else {
          try { agents = await a2aChoices(); } catch (error) { if (!apiChoices.length) throw error; }
          if (includeApi && !agents.length && apiFailure) throw apiFailure;
        }
        agents.push(...apiChoices);
        data = { agents, ...(codex?{codexVersion:1}:{}), defaultAgentId: agents.some(a => a.agentId === 'default') ? 'default' : null, qualityVersions: [2], mapSourceKinds:withDocument?[...mapSourceKinds,'pdf-document','article-document']:mapSourceKinds, reviewVersions,
          ...(withDocument?{documentVersions:[1,2],analysisPlans,guideDiscussion:1}:{}),
          ...(localAgentIdentity ? { localAgentIdentity } : {}), ...(localModel ? { localModel } : {}),
          ...(sources ? { sources } : {}), ...(diagnostics ? { diagnostics } : {}) };
      } else if (body.connectionId === apiConnectionId) {
        if (apiFailure) throw apiFailure;
        data = await run(null, body, workId, route.submit, apiCatalog, secrets);
      } else {
        data = await run(codex || body.connectionId === hermesConnection ? null : hermes(), body, workId, route.submit, null, secrets, cancel?.signal);
      }
      if (!cancel?.signal.aborted) reply(200, { data });
    } catch (err) {
      const failure = err instanceof MapFault || err instanceof ReaderApiFault || err instanceof ReaderHermesFault || err instanceof ReaderCodexFault ? err : new MapFault('reader_map_unavailable');
      if (!cancel?.signal.aborted) reply(failure.status, { error: { code: failure.code, message: failure.message } });
    } finally { if (cancel) res?.off('close', abort); }
    return true;
  };
}

export { createReaderRunRoutes as createReaderMapRoutes };
