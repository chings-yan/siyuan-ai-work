import { ReferenceBasket } from '../references.ts';
import type { ChatThread } from '../chat.ts';
import type { ContextChoice } from './controller.ts';
import type { ChatLink } from './store.ts';

export type SessionChat = ChatLink & { title?: string; local?: boolean };
export type SessionChoice = { kind: 'hermes'; link: SessionChat };
export function sessionKey({link}: SessionChoice): string {
  return JSON.stringify(['hermes', link.workId, link.documentRootId, link.connectionId, link.profile, link.installId, link.chatId]);
}
export function sessionChoices(workId: string | null, chats: SessionChat[]): SessionChoice[] {
  return chats.filter(link => link.workId === workId).map(link => ({ kind: 'hermes', link }));
}
export function sessionLabel({link}: SessionChoice): string {
  return `Hermes · ${link.title || stableChatTitle(link.chatId)}${link.local ? '（本地）' : ` · ${link.adapter==='serve'?'Hermes 服务':link.adapter==='studio'?'Studio':link.adapter==='legacy-api'?'旧 API':'待确认来源'}`}`;
}
export function stableChatTitle(id:string):string { return `对话 · ${id.slice(-8)}`; }
export function sessionDetails(choice:SessionChoice):string {
 const link=choice.link;
 return `Hermes · ${link.adapter} · ${link.connectionId} · ${link.profile} · ${link.installId||'无安装标识'} · ${link.chatId} · ${link.storedSessionId||'持久会话待确认'} · ${link.state}`;
}
export type HermesDraft = { text: string; references: ReferenceBasket; context: ContextChoice; pending?: { kind:'unknown'|'stop-pending'; message:string } };
/** All state is scoped to one plugin lifetime. Credentials are compared privately, never used as UI keys. */
export class SessionMemory {
  private connections: { url: string; token: string; id: string }[] = [];
  private drafts = new Map<string, HermesDraft>();
  private scopes = new Map<string, { threads: ChatThread[]; selected: string }>();
  connection(url: string, token: string): string {
    let found = this.connections.find(item => item.url === url && item.token === token);
    if (!found) { found = { url, token, id: `connection-${this.connections.length + 1}` }; this.connections.push(found); }
    return found.id;
  }
  draft(workId: string, connection: string, chatId: string): HermesDraft {
    const key = JSON.stringify([workId, connection, chatId]);
    let draft = this.drafts.get(key);
    if (!draft) { draft = { text: '', references: new ReferenceBasket(), context: { mode: 'document', documentIds: [] } }; this.drafts.set(key, draft); }
    return draft;
  }
  // Showing chat titles in a catalog must not create one permanent session
  // scope per work. Only opening a scope needs mutable state.
  peekThreads(workId: string, connection: string): readonly ChatThread[] {
    return this.scopes.get(JSON.stringify([workId, connection]))?.threads ?? [];
  }
  scope(workId: string, connection: string) {
    const key = JSON.stringify([workId, connection]);
    let scope = this.scopes.get(key);
    if (!scope) { scope = { threads: [], selected: '' }; this.scopes.set(key, scope); }
    return scope;
  }
}
