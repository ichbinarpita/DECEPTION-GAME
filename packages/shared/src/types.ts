export type RoomId = 'HUB' | 'CONTROL' | 'POWER' | 'SECURITY' | 'LAB' | 'MEDICAL';

export type Phase =
  | 'LOBBY'
  | 'BRIEFING'
  | 'MISSION'
  | 'EVIDENCE'
  | 'DISCUSSION'
  | 'VOTING'
  | 'RESOLUTION'
  | 'ENDED';

export type ClueType = 'VERIFIED' | 'INCOMPLETE' | 'CONTEXTUAL' | 'ALTERED' | 'PRIVATE';

export type Team = 'CREW' | 'SABOTEUR' | 'NEUTRAL';

export type RoleId =
  | 'INVESTIGATOR'
  | 'ENGINEER'
  | 'SECURITY'
  | 'MEDIC'
  | 'ANALYST'
  | 'SABOTEUR'
  | 'WHISTLEBLOWER'
  | 'SCAPEGOAT';

export type ChaosPreset =
  | 'STANDARD'
  | 'PARANOIA'
  | 'SPEED_RUN'
  | 'DOUBLE_AGENT'
  | 'GLASS_HOUSE';

export type SabotageKind = 'SENSOR_BLACKOUT' | 'TIMESTAMP_DRIFT' | 'BULKHEAD_LOCK';

export type ClueReaction = 'VOUCH' | 'DOUBT' | 'CONTRADICTS';

export type GroundTruthEventType =
  | 'TRANSIT'
  | 'TASK_COMPLETE'
  | 'SABOTAGE'
  | 'WHISPER'
  | 'CLUE_FORGED'
  | 'VOTE_CAST'
  | 'CONTAINED'
  | 'DIAGNOSTIC_PING';

// 1. Immutable Ground Truth (Stored on server/Postgres; NEVER sent until phase === 'ENDED')
export interface GroundTruthEvent {
  seq: number;
  eventId: string;
  round: number;
  timestampMs: number;
  type: GroundTruthEventType;
  actorId: string;
  roomId?: RoomId;
  doorId?: string;
  meta: Record<string, unknown>;
}

// 2. Client-Safe Clue Card (Victims NEVER see trueType === 'ALTERED')
export interface ClueCard {
  clueId: string;
  round: number;
  visibleType: Exclude<ClueType, 'ALTERED'> | 'UNVERIFIED';
  headline: string;
  fields: {
    actor?: string | 'REDACTED';
    room?: RoomId | 'REDACTED';
    timeWindow?: string | 'REDACTED';
  };
  provenance: {
    ownerId: string;
    sharedBy?: string;
    isRedactedByPlayer: boolean;
    auditedStatus?: 'CONFIRMED_TRUE' | 'EXPOSED_FORGERY'; // Set only if Analyst audits
  };
  reactions: Record<ClueReaction, string[]>;
}

// 3. Server-Only Extension (Stripped by projectForPlayer before serialization)
export interface ServerClueRecord extends ClueCard {
  sourceEventId: string;
  trueType: ClueType;
  forgedBy?: string;
  originalFields?: ClueCard['fields'];
}

// 4. Zero-Leak Client Snapshot (Single hydration payload for ticks & reconnects)
export interface ClientMatchSnapshot {
  matchId: string;
  seq: number;
  round: number;
  maxRounds: number;
  phase: Phase;
  phaseEndsAtMs: number;
  preset: ChaosPreset;
  facilityProgress: number; // 0 to 100
  activeSabotages: Array<{ kind: SabotageKind; targetRoom?: RoomId; endsAtMs: number }>;
  myState: {
    playerId: string;
    role: RoleId;
    team: Team;
    currentRoom: RoomId;
    transitTargetRoom: RoomId | null;
    transitEndsAtMs: number | null;
    isContained: boolean;
    diagnosticPingAvailable: boolean;
    forgeCharges: number;
    disruptionEnergy?: number; // Populated only for SABOTEUR team
    whisperTargetsAvailable: string[]; // Players met in-room >= 4s this round
    privateClues: ClueCard[];
    assignedMissionIds: string[];
  };
  publicPlayers: Array<{
    playerId: string;
    displayName: string;
    isConnected: boolean;
    isContained: boolean;
    visibleRoom?: RoomId; // Only populated if same room, Glass House, or Lockdown
  }>;
  pinnedClues: ClueCard[];
}

export interface TruthTimelinePayload {
  winningTeam: Team;
  winReason: string;
  roles: Record<string, RoleId>;
  groundTruthLog: GroundTruthEvent[];
  forgeriesExposed: Array<{
    clueId: string;
    forgedBy: string;
    fakeValue: string;
    actualValue: string;
  }>;
  awards: Array<{ playerId: string; title: string; reason: string }>;
}

export const ROLE_TO_TEAM: Record<RoleId, Team> = {
  INVESTIGATOR: 'CREW',
  ENGINEER: 'CREW',
  SECURITY: 'CREW',
  MEDIC: 'CREW',
  ANALYST: 'CREW',
  SABOTEUR: 'SABOTEUR',
  WHISTLEBLOWER: 'NEUTRAL',
  SCAPEGOAT: 'NEUTRAL',
};
