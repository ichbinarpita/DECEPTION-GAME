import type {
  AvatarId,
  ChaosPreset,
  ClueCard,
  ClueLink,
  ClueReaction,
  ClientMatchSnapshot,
  CompanionPetId,
  CosmeticHeadgearId,
  CustomMatchRules,
  DialogueMood,
  EmoteKind,
  MapId,
  Phase,
  RoomId,
  SabotageKind,
  TechDoorLogEntry,
  TruthTimelinePayload,
  VisorTintId,
} from './types.js';
import type { ArenaPlayerPosition, DataShard3D } from './facilityLayout3D.js';

export type BotDifficulty = 'CASUAL' | 'SHARP';
export type RoomVisibility = 'PRIVATE' | 'PUBLIC';

export interface PublicLobbySnapshot {
  roomId: string;
  roomCode: string;
  hostUserId: string;
  preset: ChaosPreset;
  mapId: MapId;
  wildcardsEnabled: boolean;
  customRules: CustomMatchRules;
  botDifficulty: BotDifficulty;
  visibility: RoomVisibility;
  autoFillBots: boolean;
  targetPlayers: number;
  matchmakingCountdownSec: number | null;
  maxPlayers: number;
  status: 'LOBBY' | 'IN_MATCH' | 'ENDED';
  matchId: string | null;
  players: Array<{
    userId: string;
    displayName: string;
    isReady: boolean;
    isConnected: boolean;
    isHost: boolean;
    isBot: boolean;
    avatarId: AvatarId;
    avatarColor: string;
    headgear: CosmeticHeadgearId;
    visorTint: VisorTintId;
    pet: CompanionPetId;
  }>;
}

export interface ClientToServerEvents {
  'room:reconnect': (p: { reconnectToken: string; lastAckSeq: number }) => void;
  'action:move': (p: { clientActionId: string; targetRoom: RoomId }) => void;
  'action:task_submit': (p: {
    clientActionId: string;
    missionId: string;
    solutionHash: string;
    elapsedMs: number;
  }) => void;
  'action:sabotage': (p: {
    clientActionId: string;
    kind: SabotageKind;
    targetRoom?: RoomId;
  }) => void;
  'action:diagnostic_ping': (p: { clientActionId: string; targetRoom: RoomId }) => void;
  'action:medic_shield': (p: { clientActionId: string; targetPlayerId: string }) => void;
  'action:analyst_audit': (p: { clientActionId: string; clueId: string }) => void;
  'clue:share': (p: {
    clientActionId: string;
    clueId: string;
    redactField?: 'actor' | 'room' | 'timeWindow';
  }) => void;
  'clue:forge': (p: {
    clientActionId: string;
    clueId: string;
    field: 'actor' | 'room';
    fakeValue: string;
  }) => void;
  'clue:react': (p: {
    clientActionId: string;
    clueId: string;
    reaction: ClueReaction;
  }) => void;
  'chat:message': (p: {
    clientActionId: string;
    text: string;
    mood?: DialogueMood;
    targetPlayerId?: string;
  }) => void;
  'voice:state': (p: { speaking: boolean; micEnabled: boolean }) => void;
  'voice:clip': (p: {
    audioBase64: string;
    mimeType: string;
    durationMs: number;
  }) => void;
  'chat:whisper': (p: {
    clientActionId: string;
    targetPlayerId: string;
    text: string;
  }) => void;
  'vote:cast': (p: { clientActionId: string; targetPlayerId: string | 'SKIP' }) => void;
  'discussion:ready_to_vote': (p: { clientActionId: string }) => void;
  'chat:emote': (p: { clientActionId: string; emote: EmoteKind }) => void;
  'chat:typing': (p: { activity: string; isActive: boolean }) => void;
  'arena:move_pos': (p: { x: number; z: number; yaw: number; moving: boolean }) => void;
  'arena:cctv_toggle': (p: { active: boolean; camRoomId?: RoomId }) => void;
  'action:emergency_meeting': (p: { clientActionId: string }) => void;
  'action:vent': (p: { clientActionId: string; targetRoom: RoomId }) => void;
  'action:scan_shard': (p: { clientActionId: string; shardId: string }) => void;
  'action:tech_logs': (p: { clientActionId: string }) => void;
  'pinboard:link_clues': (p: {
    clientActionId: string;
    clueAId: string;
    clueBId: string;
    label: 'CONTRADICTS' | 'CORROBORATES';
  }) => void;
}

export interface ServerToClientEvents {
  'lobby:updated': (lobby: PublicLobbySnapshot) => void;
  'match:snapshot': (snapshot: ClientMatchSnapshot) => void;
  'arena:positions': (positions: ArenaPlayerPosition[]) => void;
  'arena:cctv_status': (p: { activeCams: RoomId[] }) => void;
  'arena:shards': (shards: DataShard3D[]) => void;
  'arena:vent_alert': (p: { roomId: RoomId; message: string; sentAtMs: number }) => void;
  'pinboard:links_updated': (links: ClueLink[]) => void;
  'tech:door_logs': (logs: TechDoorLogEntry[]) => void;
  'match:phase_change': (p: { phase: Phase; round: number; endsAtMs: number }) => void;
  'match:ticker': (p: {
    id: string;
    kind: 'MISSION' | 'SABOTAGE' | 'ALERT' | 'PING' | 'VOTE';
    text: string;
    sentAtMs: number;
  }) => void;
  'clue:received': (clue: ClueCard) => void;
  'pinboard:updated': (pinnedClue: ClueCard) => void;
  'chat:broadcast': (p: {
    senderId: string;
    text: string;
    sentAtMs: number;
    mood?: DialogueMood;
    targetPlayerId?: string;
  }) => void;
  'voice:state': (p: { playerId: string; speaking: boolean }) => void;
  'voice:clip': (p: {
    playerId: string;
    displayName: string;
    audioBase64: string;
    mimeType: string;
    durationMs: number;
  }) => void;
  'chat:whisper_received': (p: {
    fromPlayerId: string;
    text: string;
    sentAtMs: number;
  }) => void;
  'chat:emote_received': (p: {
    senderId: string;
    displayName: string;
    emote: EmoteKind;
    color?: string;
    sentAtMs: number;
  }) => void;
  'chat:typing_update': (p: {
    playerId: string;
    displayName: string;
    activity: string;
    isActive: boolean;
  }) => void;
  'match:error': (p: { clientActionId?: string; code: string; message: string }) => void;
  'match:truth_timeline': (p: TruthTimelinePayload) => void;
}
