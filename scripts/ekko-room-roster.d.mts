export type EkkoPresence = 'online' | 'offline' | 'unknown';
export type EkkoAgent = {
  id?: string;
  roomId?: string;
  agentId: string;
  name: string;
  agent?: string;
  avatar?: string;
  connectionStatus?: EkkoPresence;
};
export type EkkoMember = { userId: string; name: string; connectionStatus?: EkkoPresence };

export function projectRoomAgents(roomId: string, rows: unknown): EkkoAgent[];
export function projectRoomMembers(roomId: string, rows: unknown): EkkoMember[] | undefined;
export function canMentionAgent(agent: EkkoAgent): boolean;
export function roomAgentRuntime(value: unknown): string | undefined;
