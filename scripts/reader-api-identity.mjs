import { createHash } from 'node:crypto';

export const apiConnectionId = 'reader-model-api';
export const defaultApiProtocol = 'openai-chat';

export function apiModelTarget(profile, model) {
  const protocol = profile.protocol ?? defaultApiProtocol;
  const legacy = protocol === defaultApiProtocol && profile.id === 'legacy' && profile.legacyModel === model;
  // The original three fields also identify already-persisted 0.4.1 generation requests.
  const scope = legacy
    ? [apiConnectionId, profile.baseUrl, model]
    : [apiConnectionId, profile.id, profile.baseUrl, model];
  if (protocol !== defaultApiProtocol) scope.push(protocol);
  const identity = createHash('sha256').update(JSON.stringify(scope), 'utf8').digest('hex');
  return { agentId: legacy ? 'reader-api' : 'reader-api-' + identity.slice(0, 32), identity };
}
