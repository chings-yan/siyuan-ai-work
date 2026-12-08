import {createHash} from 'node:crypto';

// These are explicit OpenAI-wire request values, not a claim that every model
// implements them. A rejected value is terminal; never retry at a lower effort.
export const readerEfforts = ['low', 'medium', 'high', 'xhigh'];
export function readerReasoningChoices(base) {
  if (!['openai-chat', 'openai-responses'].includes(base.config?.protocol ?? 'openai-chat')) return [base];
  return [base, ...readerEfforts.map(effort => {
    const identity = createHash('sha256').update(JSON.stringify(['reader-reasoning-v1', base.identity, effort])).digest('hex');
    const prefix = base.descriptor.connectionId === 'reader-hermes' ? 'hermes-studio-' : 'reader-api-';
    return {...base, identity, descriptor: {...base.descriptor, agentId: prefix + identity.slice(0,32),
      name: base.descriptor.name + ' · 思考 ' + effort}, config: {...base.config, reasoningEffort: effort},
      reasoning: {modelIdentity: base.identity, effort}};
  })];
}
