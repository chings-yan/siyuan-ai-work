import { discoverChannel, nativeChannel } from './hermes-native-channel.mjs';
import { createGatewayClient } from './hermes-gateway-client.mjs';

const connection = Object.freeze({id:'hermes-local',kind:'serve',profile:'default',displayName:'本机 Hermes'});
const invalid = () => Object.assign(Error('无法核验本机 Hermes 身份'),{localState:'incompatible'});
const localIssues = new Set(['launcher_missing','launcher_failed','package_query_failed','package_alias_missing','gateway_offline','gateway_read','timeout',
  'gateway_elevated','gateway_other_session','authorization','profile_mismatch','protocol']);
const wsProtocol = 'hermes-gateway-v1';
const allowed = /^\/api\/(?:model\/auxiliary|sessions\/[^/]+(?:\/(?:messages|mutation-snapshot))?)$/;

export function localHermesGateway({ launcher, channel = launcher ? nativeChannel(launcher) : discoverChannel(),
  socketFactory = (url, protocols) => new WebSocket(url, protocols), fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  if (!channel) return null;
  // Only the companion's owner process holds the channel. No credential or
  // localhost location is copied into a stored chat or returned by /connections.
  async function open(expected, signal) {
    signal?.throwIfAborted();
    const {endpoint,ticket} = await channel.grant('interactive');
    signal?.throwIfAborted();
    const http = async (input,init) => {
      const url = new URL(input);
      if (url.origin !== endpoint.origin || url.username || url.password || !allowed.test(url.pathname) ||
          init.method !== 'GET' || url.searchParams.get('profile') !== connection.profile) throw invalid();
      init.signal?.throwIfAborted();
      const grant = await channel.grant('native-http',endpoint);
      init.signal?.throwIfAborted();
      return fetchImpl(url,{method:'GET', redirect:'error',credentials:'omit',signal:init.signal,
        headers:{Accept:'application/json','X-Hermes-Gateway-Ticket':grant.ticket}});
    };
    const client = createGatewayClient({ native:endpoint, profile:connection.profile, timeoutMs, fetchImpl:http,
      socketFactory:url=>socketFactory(url,[wsProtocol,'hermes-gateway-ticket.'+ticket]) });
    const close = () => client.close();
    signal?.addEventListener('abort',close,{once:true});
    try {
      const owner = await client.describe(signal);
      if (owner?.instance_id !== endpoint.instance || owner?.profile_id !== endpoint.profile ||
          !Array.isArray(owner.capabilities) || !owner.capabilities.includes('durable-admission-v1')) throw invalid();
      const roster = await client.readerProfiles(signal);
      const matches = roster?.profiles?.filter(p=>p?.name === connection.profile);
      const id = roster?.install_id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9._~-]{1,128}$/.test(id) || matches?.length !== 1 ||
          typeof matches[0].path !== 'string' || !matches[0].path || expected && expected !== id) throw invalid();
      signal?.throwIfAborted();
      return {client, installId:id, profilePath:matches[0].path, origin:endpoint.origin, http};
    } catch (error) {
      close();
      throw error;
    } finally { signal?.removeEventListener('abort',close); }
  }

  let inFlight;
  async function inspect() {
    const controller = new AbortController();
    const timer = setTimeout(()=>controller.abort(),timeoutMs);
    const {signal} = controller;
    let live;
    try {
      live = await open(null,signal);
      const stop = () => live.client.close();
      signal.addEventListener('abort',stop,{once:true});
      const [ping,list] = await Promise.all([live.client.ping(),live.client.list(signal)]);
      if (!ping?.ok || !Array.isArray(list?.sessions) || signal.aborted) throw invalid();
      return {state:'ready',installId:live.installId};
    } catch(error) {
      if (error.localState === 'offline') channel.close();
      if (error.settingsFailure==='unsupported') return {state:'incompatible',localIssue:'protocol'};
      if (error.settingsFailure==='auth_failed') return {state:'auth_failed',localIssue:'authorization'};
      if (error.settingsFailure==='source_mismatch') return {state:'auth_failed',localIssue:'profile_mismatch'};
      const state = ['auth_failed','incompatible'].includes(error.localState) ? error.localState : 'offline';
      const localIssue = signal.aborted ? 'timeout' : localIssues.has(error.localIssue) ? error.localIssue :
        state==='incompatible' ? 'protocol' : state==='auth_failed' ? 'authorization' : 'gateway_read';
      return {state,localIssue};
    } finally { clearTimeout(timer);live?.client.close(); }
  }
  return {connection,open,probe:()=>inFlight ??= inspect().finally(()=>{inFlight=undefined;}),close:()=>channel.close()};
}
